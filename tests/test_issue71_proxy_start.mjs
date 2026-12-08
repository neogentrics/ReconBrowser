import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-proxy-start-'));
const BOX = 'persist:recon_container_';
const BLOCKED = 'blocked://proxy-unusable';
const GOOD = 'http://127.0.0.1:8080';
const PARTLY_DIRECT = 'https=127.0.0.1:8080';

/** What lookups answer once a setting is in use. `before` is the machine's own setting. */
function answerFor(config, url, before) {
  if (!config || config.mode === 'system') return before;
  const rules = config.proxyRules;
  if (rules.startsWith('blocked:') || rules.startsWith('nowhere:')) return '';
  if (rules === 'direct://') return 'DIRECT';
  if (rules === PARTLY_DIRECT) return url.startsWith('https:') ? 'PROXY 127.0.0.1:8080' : 'DIRECT';
  if (rules.endsWith(',direct://')) return 'PROXY 127.0.0.1:8080;DIRECT';
  return 'PROXY 127.0.0.1:8080';
}

// Like Chromium: setProxy() resolves at once, and lookups answer from the old
// setting until the new one arrives, here after `lag` more of them
let world;
const sessions = new Map();
function fakeSession() {
  let live = null;
  const waiting = [];
  const ses = {
    set: [], closed: 0,
    get live() { return live; },
    setProxy: async (config) => {
      ses.set.push(config.proxyRules ?? config.mode);
      if (config.proxyRules === 'rejected') throw new Error('bad rules');
      waiting.push({ config, left: world.lag });
    },
    resolveProxy: async (url) => {
      while (waiting.length && waiting[0].left <= 0) live = waiting.shift().config;
      const answer = world.deaf ? world.before : answerFor(live, url, world.before);
      if (waiting.length) waiting[0].left--;
      return answer;
    },
    closeAllConnections: async () => { ses.closed++; }
  };
  return ses;
}
const electron = {
  app: { getPath: () => dir },
  session: { fromPartition: (key) => sessions.get(key) || sessions.set(key, fakeSession()).get(key) }
};

const load = Module._load;
const realError = console.error;
let ContainerManager, logged;
before(() => {
  Module._load = function (request, ...rest) {
    return request === 'electron' ? electron : load.call(this, request, ...rest);
  };
  console.error = (...line) => logged.push(line.join(' '));
  ({ ContainerManager } = require('../src/main/containers.js'));
});
after(() => {
  Module._load = load;
  console.error = realError;
  fs.rmSync(dir, { recursive: true, force: true });
});

function managerWith({ lag = 1, before = 'DIRECT', deaf = false, settleMs = 2000 } = {}) {
  world = { lag, before, deaf };
  sessions.clear();
  logged = [];
  const file = path.join(dir, `c-${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(file, JSON.stringify([{ id: 'default', name: 'Default', proxy: '' }, { id: 'box', name: 'Box', proxy: '' }]));
  return new ContainerManager(file, { settleMs });
}
async function save(manager, proxy) {
  manager.saveContainer({ id: 'box', name: 'Box', proxy });
  await manager.proxiesApplied();
  return sessions.get(BOX + 'box');
}
// A machine with no system proxy, and one with a system proxy
const MACHINES = ['DIRECT', 'PROXY system:3128'];

describe('Issue #71: a good proxy is not blocked by an early answer', () => {
  for (const lag of [0, 1, 2, 7, 40]) {
    it(`accepts it when ${lag} lookups still answer with the old setting`, async () => {
      for (const before of MACHINES) {
        const ses = await save(managerWith({ lag, before }), GOOD);
        assert.deepEqual(ses.live, { mode: 'fixed_servers', proxyRules: GOOD });
        assert.deepEqual(ses.set, [BLOCKED, GOOD]);
        assert.deepEqual(logged, []);
      }
    });
  }

  it('has the proxy in use by the time it reports the setting applied', async () => {
    const ses = await save(managerWith({ lag: 12 }), GOOD);
    assert.equal(await ses.resolveProxy('http://anything.test/'), 'PROXY 127.0.0.1:8080');
  });
});

describe('Issue #71: an early answer cannot pass a bad setting either', () => {
  const bad = [PARTLY_DIRECT, 'direct://', `${GOOD},direct://`, 'nowhere://x', 'rejected'];
  for (const rules of bad) {
    it(`blocks ${rules}, and the container is never given it`, async () => {
      for (const before of MACHINES) {
        for (const lag of [0, 1, 2, 7]) {
          const ses = await save(managerWith({ lag, before, settleMs: 100 }), rules);
          await ses.resolveProxy('http://anything.test/');
          assert.equal(ses.set.includes(rules), false, `lag ${lag}, ${before}`);
          assert.deepEqual([...new Set(ses.set)], [BLOCKED]);
          assert.match(logged.join('\n'), /Blocking persist:recon_container_box/);
          assert.ok(ses.closed > 0);
        }
      }
    });
  }

  it('is not fooled by the trial session still answering for the last good proxy', async () => {
    const manager = managerWith({ lag: 5, settleMs: 100 });
    const ses = await save(manager, GOOD);
    await save(manager, PARTLY_DIRECT);
    assert.equal(ses.set.at(-1), BLOCKED);
    assert.equal(ses.set.includes(PARTLY_DIRECT), false);
    await save(manager, GOOD);
    assert.equal(ses.set.at(-1), GOOD);
  });

  it('blocks, within the time limit, when lookups never show a change', async () => {
    const manager = managerWith({ deaf: true, before: 'PROXY system:3128', settleMs: 60 });
    const started = Date.now();
    const ses = await save(manager, GOOD);
    assert.ok(Date.now() - started < 1500);
    assert.deepEqual([...new Set(ses.set)], [BLOCKED]);
    assert.match(logged.join('\n'), /did not confirm the block/);
    assert.ok(ses.closed > 0, 'open connections are closed all the same');
  });

  it('never puts a tab’s session on the trial setting', async () => {
    const manager = managerWith();
    await save(manager, GOOD);
    assert.ok(sessions.has('recon_proxy_trial'));
    assert.equal('recon_proxy_trial'.startsWith('persist:'), false);
    assert.equal(manager.hasProxy(sessions.get('recon_proxy_trial')), false);
  });
});
