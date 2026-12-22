// The real helper against a stand-in home server (tunnel-helper/fakehome), both built by `node scripts/build-tunnel.mjs --fake`.
// Skipped, with the reason, where they are not built: the ordinary test run does not need Go.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { TunnelManager, findHelper } = require('../src/main/tunnel/manager.js');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const os = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
const dir = path.join(root, 'tunnel-helper', 'bin', `${os}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`);
const helper = findHelper({ resourcesPath: '', root });
const fake = path.join(dir, process.platform === 'win32' ? 'fakehome.exe' : 'fakehome');
const built = Boolean(helper) && existsSync(fake);
const skip = built ? false : 'the helper and fakehome are not built (node scripts/build-tunnel.mjs --fake)';

function startHome() {
  return new Promise((resolve, reject) => {
    const child = spawn(fake, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    let text = '';
    child.stdout.on('data', d => {
      text += d;
      if (text.includes('\n')) resolve({ child, ...JSON.parse(text.split('\n')[0]) });
    });
    child.on('error', reject);
  });
}

const until = async (test, ms = 30000) => {
  const end = Date.now() + ms;
  while (!(await test())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise(r => setTimeout(r, 100));
  }
};

/** One request through the proxy; the answer, or the reason it failed. */
function viaProxy(port, { url = 'http://10.77.0.1/', auth = 'recon:PASS' } = {}) {
  return new Promise(resolve => {
    const u = new URL(url);
    const req = http.request({ host: '127.0.0.1', port, method: 'GET', path: url, headers: { Host: u.host, ...(auth ? { 'Proxy-Authorization': 'Basic ' + Buffer.from(auth).toString('base64') } : {}) }, timeout: 20000 }, res => {
      let body = '';
      res.on('data', d => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', err => resolve({ error: err.code || err.message }));
    req.on('timeout', () => { req.destroy(); resolve({ error: 'timeout' }); });
    req.end();
  });
}

describe('the helper and the browser side, with a stand-in home server', { skip }, () => {
  let home, manager, rules, password;
  before(async () => {
    home = await startHome();
    rules = [];
    manager = new TunnelManager({ helperPath: helper, applyRule: async rule => { rules.push(rule); } });
    // The login the manager made for this run is on it; take it from the helper's first line of input
    const spawnReal = manager.spawn;
    manager.spawn = (...args) => {
      const child = spawnReal(...args);
      const write = child.stdin.write.bind(child.stdin);
      child.stdin.write = (chunk, ...rest) => {
        try { const first = JSON.parse(String(chunk)); if (first.password) password = first.password; } catch {}
        return write(chunk, ...rest);
      };
      return child;
    };
    await manager.connect(home.conf);
    await until(() => manager.status().state === 'connected');
  });
  after(async () => {
    await manager.disconnect();
    home.child.stdin.end();
    home.child.kill();
  });

  it('reaches the home server through the proxy, and only after it answered', async () => {
    assert.deepEqual(rules.map(r => r.kind), ['block', 'proxy']);
    const port = Number(new URL(rules[1].rules).port);
    const answer = await viaProxy(port, { auth: `recon:${password}` });
    assert.equal(answer.status, 200);
    assert.match(answer.body, /^hello from home/);
  });

  it('asks for the password, and takes no other', async () => {
    const port = Number(new URL(rules[1].rules).port);
    assert.equal((await viaProxy(port, { auth: null })).status, 407);
    assert.equal((await viaProxy(port, { auth: 'recon:not-it' })).status, 407);
  });

  it('does not reach a computer-local server by another way', async () => {
    const port = Number(new URL(rules[1].rules).port);
    let hit = false;
    const canary = net.createServer(socket => { hit = true; socket.destroy(); });
    await new Promise(r => canary.listen(0, '127.0.0.1', r));
    const target = `127.0.0.1:${canary.address().port}`;
    const answer = await viaProxy(port, { url: `http://${target}/`, auth: `recon:${password}` });
    canary.close();
    assert.equal(answer.status, 403, 'refused at once, not tried');
    assert.equal(hit, false, 'the proxy connected to this computer directly');
  });

  it('listens on this computer only', async () => {
    const port = Number(new URL(rules[1].rules).port);
    const addresses = Object.values((await import('node:os')).networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal);
    for (const { address } of addresses) {
      const refused = await new Promise(resolve => {
        const s = net.connect({ host: address, port, timeout: 2000 }, () => { s.destroy(); resolve(false); });
        s.on('error', () => resolve(true));
        s.on('timeout', () => { s.destroy(); resolve(true); });
      });
      assert.ok(refused, `the proxy answered on ${address}`);
    }
  });

  it('closes the proxy when the person disconnects, and goes back to normal', async () => {
    const port = Number(new URL(rules[1].rules).port);
    await manager.disconnect();
    assert.equal(rules.at(-1).kind, 'off');
    const answer = await viaProxy(port, { auth: `recon:${password}` });
    assert.ok(answer.error, 'nothing answers on the old port');
  });
});

describe('the helper alone', { skip: helper ? false : 'the helper is not built' }, () => {
  function run(input) {
    return new Promise(resolve => {
      const child = spawn(helper, [], { stdio: ['pipe', 'pipe', 'ignore'] });
      let out = '';
      child.stdout.on('data', d => (out += d));
      child.on('exit', code => resolve({ code, lines: out.split('\n').filter(Boolean).map(l => JSON.parse(l)) }));
      child.stdin.end(input);
    });
  }

  it('says what is wrong with a configuration in words, and never repeats a key', async () => {
    const result = await run(JSON.stringify({ config: '[Interface]\nPrivateKey = AAAA-this-is-secret\n', user: 'u', password: 'p' }) + '\n');
    assert.equal(result.code, 1);
    assert.equal(result.lines[0].event, 'error');
    assert.ok(!JSON.stringify(result.lines).includes('this-is-secret'));
  });

  it('ends when its input closes', async () => {
    const result = await run('');
    assert.equal(result.code, 1);
  });
});
