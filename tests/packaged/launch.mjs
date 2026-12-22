// Starts the packaged app and checks what the hardening changes in practice.
//   npx electron-builder --dir --publish never && node tests/packaged/launch.mjs
// On Linux without a screen, run it under xvfb-run.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { findApp, copyApp, start, tempFolder, until, wait, within, root } from './app.mjs';

const require = createRequire(import.meta.url);
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
// Electron checks the app file against its recorded hashes on these only
const CHECKS_INTEGRITY = process.platform === 'win32' || process.platform === 'darwin';
const app = findApp();
const scratch = tempFolder('packaged');
const results = [];
const running = new Set();

async function check(name, run) {
  try {
    const note = await within(180000, name, run());
    results.push(['ok  ', name, note]);
  } catch (err) {
    results.push(['FAIL', name, err.stack || err.message]);
  } finally {
    for (const one of running) one.kill();
    running.clear();
  }
  const [state, , note] = results.at(-1);
  console.log(`${state} ${name}${note ? `\n     ${note}` : ''}`);
}

const launch = (which, options) => {
  const one = start(which, options);
  running.add(one);
  return one;
};

/** A local site that sets a cookie, and notes which cookies come back. */
const seen = [];
const site = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  seen.push({ path: url.pathname, query: url.search, cookie: req.headers.cookie || '' });
  const set = url.searchParams.get('set');
  if (set) res.setHeader('Set-Cookie', `${set}=value-of-${set}; Max-Age=86400; Path=/`);
  res.setHeader('Content-Type', 'text/html');
  res.end('<title>Packaged test</title><p>ok</p>');
});
await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${site.address().port}`;

/** How each cookie in the default container is stored: 'plain' or 'encrypted'. */
function readCookies(profile) {
  const folder = path.join(profile, 'Partitions', 'recon_default');
  const file = [path.join(folder, 'Network', 'Cookies'), path.join(folder, 'Cookies')].find(f => fs.existsSync(f));
  assert.ok(file, 'no cookie file found');
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = database.prepare('select name, length(value) as plain, length(encrypted_value) as sealed from cookies order by name').all();
    return Object.fromEntries(rows.map(r => [r.name, r.sealed > 0 && r.plain === 0 ? 'encrypted' : r.plain > 0 && r.sealed === 0 ? 'plain' : 'unexpected']));
  } finally {
    database.close();
  }
}

/** Opens an address in a new tab and returns the cookies that came with the request. */
async function visit(run, address) {
  const before = seen.length;
  await run(`createTab(${JSON.stringify(address)}), true`);
  const wanted = new URL(address);
  const request = await until(`a request for ${wanted.search}`, () =>
    seen.slice(before).find(r => r.path === wanted.pathname && r.query === wanted.search));
  return request.cookie.split('; ').filter(Boolean).map(c => c.split('=')[0]).sort();
}

const freePort = () => new Promise(resolve => {
  const server = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});
const listening = (port) => new Promise(resolve => {
  const socket = net.connect(port, '127.0.0.1');
  socket.on('connect', () => { socket.destroy(); resolve(true); });
  socket.on('error', () => resolve(false));
});

/** The packaged app with some fuses set differently, to compare against. */
async function variant(name, fuses) {
  const copy = copyApp(app, fs.mkdtempSync(path.join(scratch, `${name}-`)));
  await flipFuses(copy.fuseTarget, { version: FuseVersion.V1, resetAdHocDarwinSignature: process.platform === 'darwin', ...fuses });
  return copy;
}

await check('the release build starts and loads a page', async () => {
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  assert.equal(await run('typeof window.recon.invoke'), 'function');
  await visit(run, `${origin}/first?n=1`);
  await browser.quit(run);
});

await check('the natural voices speak from the build (a tone stands in for the model)', async () => {
  const browser = launch(app, { userData: tempFolder('profile'), env: { RECON_FAKE_TTS: '1' } });
  const run = await browser.window();
  const call = async (channel, ...args) => JSON.parse(await run(`recon.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(args)}).then((r) => JSON.stringify(r, (k, v) => (ArrayBuffer.isView(v) ? { samples: v.length } : v)))`));
  assert.equal((await call('voice:status')).installed, false);
  assert.equal((await call('voice:install')).installed, true);
  await call('voice:set-settings', { voice: 'F1' });
  const plan = await call('voice:begin', ['The quick brown fox jumps over the lazy dog and then runs off into the quiet woods.', 'It was the best of times, it was the worst of times.']);
  assert.equal(plan.natural, true, JSON.stringify(plan));
  const sound = await call('voice:speak', { i: 0, fresh: true });
  assert.ok(!sound.error, sound.error);
  assert.ok(sound.sampleRate > 8000 && sound.samples.samples > 1000, JSON.stringify(sound));
  await browser.quit(run);
});

await check('the private tunnel carries a page, blocks when it stops, and lets go when told', async () => {
  const osName = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
  const fakeHome = path.join(root, 'tunnel-helper', 'bin', `${osName}-${process.arch === 'arm64' ? 'arm64' : 'x64'}`, process.platform === 'win32' ? 'fakehome.exe' : 'fakehome');
  if (!fs.existsSync(fakeHome)) return 'skipped: fakehome is not built (node scripts/build-tunnel.mjs --fake)';
  // A stand-in home server, and a site on this computer's own network address that nothing may reach around the tunnel
  const home = spawn(fakeHome, [], { stdio: ['pipe', 'pipe', 'inherit'] });
  running.add({ kill: () => { home.stdin.end(); home.kill(); } });
  const { conf } = await new Promise(resolve => {
    let text = '';
    home.stdout.on('data', d => { text += d; if (text.includes('\n')) resolve(JSON.parse(text.split('\n')[0])); });
  });
  const lan = Object.values((await import('node:os')).networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal);
  if (!lan) return 'skipped: this computer has no network address other than its own';
  const canaryHits = [];
  const canary = http.createServer((req, res) => { canaryHits.push(req.url); res.end('<title>canary</title>canary'); });
  await new Promise(resolve => canary.listen(0, lan.address, resolve));
  const canaryUrl = `http://${lan.address}:${canary.address().port}/`;

  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  const call = async (channel, ...args) => JSON.parse(await run(`recon.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(args)}).then((r) => JSON.stringify(r))`));
  const inTab = (code) => run(`tabs.get(activeTabId).webviewEl.executeJavaScript(${JSON.stringify(code)})`).catch(() => null);
  const status = async () => (await call('tunnel:status')).state;
  assert.equal((await call('tunnel:status')).available, true, 'the helper is not in the build');

  // 1. Off: the ordinary way works
  await run(`createTab(${JSON.stringify(canaryUrl)}), true`);
  await until('the site on this computer to answer when the tunnel is off', () => canaryHits.length > 0);
  canaryHits.length = 0;

  // 2. Connect: nothing may load until the server has answered, then the home address works
  await call('tunnel:connect', { config: conf });
  await until('the tunnel to connect', async () => (await status()) === 'connected');
  await run(`createTab('http://10.77.0.1/'), true`);
  await until('a page that only exists at home', async () => /hello from home/.test(await inTab('document.body.innerText') || ''));
  // 3. The site on this computer is not reached around the tunnel
  await run(`createTab(${JSON.stringify(canaryUrl)}), true`);
  await wait(4000);
  assert.deepEqual(canaryHits, [], 'a request went around the tunnel');

  // 4. The helper dies: blocked, not open
  if (process.platform === 'win32') spawnSync('taskkill', ['/IM', 'recon-tunnel.exe', '/F']);
  else spawnSync('pkill', ['-f', 'resources/tunnel/recon-tunnel']);
  await until('the browser to notice', async () => (await status()) === 'error');
  await run(`createTab(${JSON.stringify(canaryUrl + '?after-stop')}), true`);
  await wait(4000);
  assert.deepEqual(canaryHits, [], 'a request went out after the tunnel stopped');

  // 5. Disconnect: the ordinary way again
  await call('tunnel:disconnect');
  await run(`createTab(${JSON.stringify(canaryUrl + '?after-disconnect')}), true`);
  await until('the site on this computer to answer after Disconnect', () => canaryHits.some(u => u.includes('after-disconnect')));
  canary.close();
  await browser.quit(run);
});

await check('the app’s pages come from their own address, and work', async () => {
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  assert.equal(await run('location.href'), 'recon-app://app/renderer/index.html');
  const inTab = (code) => run(`tabs.get(activeTabId).webviewEl.executeJavaScript(${JSON.stringify(code)})`).catch(() => null);
  await until('the start page', () => inTab(`location.protocol === 'recon-app:' && typeof window.applyReconDohState === 'function' && document.styleSheets.length > 0`));
  await visit(run, `${origin}/for-history?n=1`);
  await wait(1000);
  await run('openHistoryTab(), true');
  await until('the history page to list the visit', () => inTab(`typeof window.renderHistoryData === 'function' && document.getElementById('history-page-list').innerText.includes('Packaged test')`));
  await run(`openGeminiTab('gemini://127.0.0.1:1/'), true`);
  await until('the Gemini viewer to answer', () => inTab(`typeof window.__renderGeminiResponse === 'function' && !/Connecting|Loading/i.test(document.getElementById('capsule-body').textContent)`));
  await browser.quit(run);
});

await check('it says it is installed, in the App Link folder other Recon Towers apps read', async () => {
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const userData = tempFolder('profile');
  const shared = tempFolder('shared-link');
  const file = path.join(shared, 'installed', 'recon-browser.json');
  const expected = {
    id: 'recon-browser', name: 'Recon Browser', version, protocol: 1,
    launch: process.platform === 'darwin' ? app.executable.slice(0, app.executable.search(/\.app\//i) + 4) : app.executable
  };
  let browser = launch(app, { userData, env: { NMR_LINK_DIR: shared } });
  let run = await browser.window();
  await until('the installed file', () => fs.existsSync(file));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), expected);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['recon-browser.json'], 'a temporary file was left');
  await browser.quit(run);
  // Starting again leaves it as it is, and puts it back if it was taken away
  const before = fs.statSync(file).mtimeMs;
  browser = launch(app, { userData, env: { NMR_LINK_DIR: shared } });
  run = await browser.window();
  await wait(1000);
  assert.equal(fs.statSync(file).mtimeMs, before, 'a second start rewrote the file');
  await browser.quit(run);
  fs.rmSync(file);
  browser = launch(app, { userData, env: { NMR_LINK_DIR: shared } });
  run = await browser.window();
  await until('the installed file, again', () => fs.existsSync(file));
  await browser.quit(run);
});

await check('bookmarks and settings saved by an earlier version come across, once', async () => {
  const profile = tempFolder('profile');
  const bookmarks = [
    { id: 'bm_1', title: 'Café “quotes” 😀', url: 'https://a.example/', folder: 'Work', favicon: '★', createdAt: 1 },
    { id: 'bm_2', title: 'Second', url: 'https://b.example/?q=1&r=%20', folder: 'Favorites', favicon: '★', createdAt: 2 }
  ];
  const earlier = [
    ['recon_bookmarks', JSON.stringify(bookmarks)],
    ['recon_bookmark_folders', JSON.stringify(['Work', 'Empty folder'])],
    ['recon_theme', 'sepia'],
    ['recon_default_engine', 'bing']
  ];
  const dataFile = path.join(fs.mkdtempSync(path.join(scratch, 'earlier-')), 'entries.json');
  fs.writeFileSync(dataFile, JSON.stringify(earlier));
  const flags = process.platform === 'linux' ? ['--no-sandbox'] : process.platform === 'darwin' ? ['--use-mock-keychain'] : [];
  const seeded = spawnSync(require('electron'), [...flags, path.join(root, 'tests', 'packaged', 'earlier-storage.cjs'), profile, dataFile], { encoding: 'utf8', timeout: 60000 });
  assert.match(seeded.stdout || '', /stored 4/, `could not store the earlier data: ${seeded.stderr || seeded.error}`);

  const marker = path.join(profile, 'window-storage.json');
  const stored = (run) => run(`JSON.stringify(${JSON.stringify(earlier.map(([key]) => key))}.map(key => [key, localStorage.getItem(key)]))`).then(JSON.parse);
  const once = async (steps) => {
    const browser = launch(app, { userData: profile });
    const run = await browser.window();
    const result = await steps(run);
    await wait(1500);
    await browser.quit(run);
    running.delete(browser);
    return result;
  };

  await once(async (run) => {
    assert.deepEqual(await stored(run), earlier);
    assert.equal(await run('document.documentElement.dataset.theme'), 'sepia', 'the theme was not applied');
    // The shared theme list is in the build: the picker is drawn from it
    assert.deepEqual(await run(`[document.querySelectorAll('#theme-grid [data-theme-id]:not([data-theme-id="system"])').length, window.reconThemes.themes.length]`), [26, 26]);
    // As the bookmarks list reads them
    assert.deepEqual(await run('loadBookmarks()'), bookmarks);
    assert.deepEqual(await run('loadFolders()'), ['Work', 'Empty folder']);
    assert.equal(await run(`document.body.textContent.includes('Second')`), true, 'the bookmarks are not shown');
  });
  assert.equal(fs.existsSync(marker), false);
  await once(async (run) => {
    assert.deepEqual(await stored(run), earlier);
    await run(`localStorage.setItem('recon_theme', 'slate'), true`);
  });
  assert.equal(fs.existsSync(marker), true, 'the second start did not find the copy on disk');
  const theme = await once((run) => run(`localStorage.getItem('recon_theme')`));
  assert.equal(theme, 'slate', 'the old value came back over a newer one');
});

await check('--inspect opens no debugger, though it does with that fuse on', async () => {
  const tryOn = async (which) => {
    const port = await freePort();
    const browser = launch(which, { userData: tempFolder('profile'), args: [`--inspect=${port}`] });
    await browser.window();
    await wait(1500);
    const open = await listening(port);
    browser.kill();
    await browser.exited;
    return open;
  };
  assert.equal(await tryOn(app), false, 'the release build listened for a debugger');
  const control = await variant('inspect', { [FuseV1Options.EnableNodeCliInspectArguments]: true });
  assert.equal(await tryOn(control), true, 'the comparison build should have listened, or this check proves nothing');
});

await check('the app’s program can’t run scripts as Node, though it can with that fuse on', async () => {
  const runsScript = async (which) => {
    const folder = fs.mkdtempSync(path.join(scratch, 'as-node-'));
    const marker = path.join(folder, 'script-ran');
    const script = path.join(folder, 'script.js');
    fs.writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran');`);
    // The script first: run as Node, what follows it is the script's own business. The release
    // build ignores that and starts as the browser, so it gets its own App Link folder: it must
    // not leave the real installed file behind (the installer test stops when one is there).
    const flags = process.platform === 'linux' ? ['--no-sandbox'] : process.platform === 'darwin' ? ['--use-mock-keychain'] : [];
    const child = spawn(which.executable, [script, `--user-data-dir=${tempFolder('profile')}`, ...flags], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NMR_LINK_DIR: tempFolder('app-link') }, stdio: 'ignore', detached: process.platform !== 'win32'
    });
    const kill = () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
      else { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
    };
    running.add({ kill });
    await Promise.race([new Promise(resolve => child.once('exit', resolve)), wait(12000)]);
    kill();
    return fs.existsSync(marker);
  };
  assert.equal(await runsScript(app), false, 'the release build ran a script as Node');
  const control = await variant('as-node', { [FuseV1Options.RunAsNode]: true });
  assert.equal(await runsScript(control), true, 'the comparison build should have run it, or this check proves nothing');
});

await check('Claude link: off in a new profile; once on, the shipped adapter works on an ordinary Node', async () => {
  const userData = tempFolder('profile');
  const folder = path.join(userData, 'local-control');
  let browser = launch(app, { userData });
  let run = await browser.window();
  assert.equal(await run(`window.recon.invoke('local-control:get').then(s => s.enabled)`), false);
  assert.equal(fs.existsSync(folder), false, 'a new profile already had a Claude link folder');
  await browser.quit(run);

  // As a user who turned it on left it. The question asked on turning it on is a
  // system dialog, which nothing here can answer.
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'settings.json'), '{"enabled":true}\n');
  browser = launch(app, { userData });
  run = await browser.window();
  await until('Claude link to be on', () => run(`window.recon.invoke('local-control:get').then(s => { if (s.error) throw new Error(s.error); return s.enabled; })`), 60000);
  const made = await run(`window.recon.invoke('local-control:add-connection', 'Packaged test')`);
  const cli = path.join(app.resources, 'cli', 'reconbrowser.js');
  assert.ok(made.setup.terminal.startsWith('node ') && made.setup.terminal.includes(cli), made.setup.terminal);
  const tool = spawnSync(process.execPath, [cli, 'status', '--profile', userData], {
    env: { ...process.env, RECONBROWSER_LINK_KEY: made.key, RECONBROWSER_CLI_DIR: fs.mkdtempSync(path.join(scratch, 'cli-')) },
    encoding: 'utf8', timeout: 30000
  });
  assert.equal(tool.status, 0, `${tool.stdout}${tool.stderr}`);
  let note = '';
  if (process.platform === 'win32') {
    // The pipe the packaged app itself made, looked at from outside
    const pipe = spawnSync(process.execPath, [path.join(root, 'tests', 'windows', 'pipe-access.mjs'), '--live', '--second-user'], {
      env: { ...process.env, RB_PROFILE: userData }, encoding: 'utf8', timeout: 120000
    });
    note = pipe.stdout.replace(/\n/g, '\n     ');
    assert.equal(pipe.status, 0, `${pipe.stdout}${pipe.stderr}`);
  }
  await browser.quit(run);
  assert.equal(fs.existsSync(path.join(folder, 'endpoint.json')), false, 'quitting left the endpoint file');
  return note;
});

await check('only the app file is loaded: a folder of code is ignored, though it runs with that fuse off', async () => {
  const runsLooseFolder = async (which) => {
    const marker = path.join(fs.mkdtempSync(path.join(scratch, 'marker-')), 'loose-code-ran');
    const loose = path.join(which.resources, 'app');
    fs.mkdirSync(loose, { recursive: true });
    fs.writeFileSync(path.join(loose, 'package.json'), JSON.stringify({ name: 'loose', main: 'main.js' }));
    fs.writeFileSync(path.join(loose, 'main.js'), `require('fs').writeFileSync(${JSON.stringify(marker)}, 'ran'); require('electron').app.quit();`);
    // With the app file gone, a build that allows loose folders runs this one
    fs.renameSync(path.join(which.resources, 'app.asar'), path.join(which.resources, 'app.asar.moved'));
    const browser = launch(which, { userData: tempFolder('profile') });
    await Promise.race([browser.exited, wait(10000)]);
    browser.kill();
    return fs.existsSync(marker);
  };
  const release = copyApp(app, fs.mkdtempSync(path.join(scratch, 'folder-')));
  assert.equal(await runsLooseFolder(release), false, 'the release build ran a loose folder');
  const control = await variant('loose', {
    [FuseV1Options.OnlyLoadAppFromAsar]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false
  });
  assert.equal(await runsLooseFolder(control), true, 'the comparison build should have run it, or this check proves nothing');
});

await check('a changed app file does not run', async () => {
  const copy = copyApp(app, fs.mkdtempSync(path.join(scratch, 'tamper-')));
  const file = path.join(copy.resources, 'app.asar');
  const bytes = fs.readFileSync(file);
  // One letter of a comment in the main process: the code still means the same
  const at = bytes.indexOf('// One process per profile.');
  assert.ok(at > 0, 'could not find the text to change');
  bytes[at + 3] = 'o'.charCodeAt(0);
  fs.writeFileSync(file, bytes);
  const browser = launch(copy, { userData: tempFolder('profile') });
  const outcome = await Promise.race([
    browser.exited.then(() => 'stopped'),
    browser.window().then(() => 'ran', () => 'stopped')
  ]);
  if (!CHECKS_INTEGRITY) {
    return `not enforced on ${process.platform} (Electron checks this on Windows and macOS only): the changed app ${outcome}`;
  }
  assert.equal(outcome, 'stopped', 'the changed app ran');
});

await check('the bundled safety lists are in the build and work', async () => {
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  // Neither address is loaded: one is asked about first, the other is stopped
  const type = (text) => run(`(() => { const bar = document.getElementById('omnibar'); bar.value = ${JSON.stringify(text)}; bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true })()`);
  const showing = (wanted) => run(`!document.getElementById('site-warning').hidden && document.getElementById('site-warning-title').textContent === ${JSON.stringify(wanted)}`);
  // A warning must come up and stay: late news of an earlier page once removed it
  const title = async (wanted) => {
    await until(`the warning "${wanted}"`, () => showing(wanted));
    await wait(1500);
    assert.ok(await showing(wanted), `the warning "${wanted}" did not stay`);
  };
  await type('crunchyrol.com');
  await title('Did you mean crunchyroll.com?');
  await type('scam-test.invalid');
  await title('This site is known for scams or malware');
  // The same in tabs that are only just opening, their first page still on its way
  for (const pause of [0, 10, 20, 40, 80]) {
    await run(`(async () => { createTab(); await new Promise(r => setTimeout(r, ${pause})); return true })()`);
    await type('scam-test.invalid');
    await title('This site is known for scams or malware');
  }
  const dns = await run(`ipcRenderer.invoke('dns:get').then(s => s.label)`);
  assert.equal(dns, 'Quad9, then Cloudflare');
  const { bundled, updateLists } = await run(`ipcRenderer.invoke('protection:get')`);
  assert.ok(bundled > 1000, `only ${bundled} bundled entries`);
  assert.equal(updateLists, false);
  await browser.quit(run);
  return `${bundled} bundled entries`;
});

await check('cookies saved by an unencrypted build are still sent', async () => {
  // The same app as an earlier version had it: cookies not encrypted
  const earlier = await variant('earlier', { [FuseV1Options.EnableCookieEncryption]: false });
  const profile = tempFolder('profile');
  const session = async (which, steps) => {
    const browser = launch(which, { userData: profile });
    const run = await browser.window();
    const sent = [];
    for (const step of steps) sent.push(await visit(run, `${origin}/${step}`));
    await wait(1000);
    await browser.quit(run);
    running.delete(browser);
    return sent;
  };
  await session(earlier, ['a?set=from_earlier']);
  const [afterUpdate] = await session(app, ['b?n=2']);
  assert.deepEqual(afterUpdate, ['from_earlier'], 'the cookie saved before the change was not sent');

  const onDisk = () => readCookies(profile);
  assert.equal(onDisk().from_earlier, 'plain', 'before the change the cookie was stored as plain text');
  await session(app, ['c?set=from_new']);
  assert.deepEqual(onDisk(), { from_earlier: 'plain', from_new: 'encrypted' });
  const [again] = await session(app, ['d?n=3']);
  assert.deepEqual(again, ['from_earlier', 'from_new'], 'a cookie was lost on a later start');

  const [afterGoingBack] = await session(earlier, ['e?n=4']);
  return `after updating, the old cookie was sent (it stays unencrypted until the site sets it again). Going back to an unencrypted build, it was sent: [${afterGoingBack.join(', ') || 'none'}]`;
});

await check('a container’s proxy is used from the first time, and again after a restart', async () => {
  // A proxy that notes what it is asked for. The site's name leads to this computer,
  // so a request sent without the proxy would reach the site and be noted there.
  const asked = [];
  const proxy = http.createServer((req, res) => { asked.push(req.url); res.end('<title>Via proxy</title>'); });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  const through = `127.0.0.1:${proxy.address().port}`;
  const host = 'proxy-check-site.test';
  const profile = tempFolder('profile');
  const open = async () => {
    const browser = launch(app, { userData: profile, args: [`--host-resolver-rules=MAP ${host} 127.0.0.1`] });
    return { browser, run: await browser.window() };
  };
  const save = (run, rules) => run(`window.recon.invoke('containers:save', { id: 'research', name: 'Research', icon: 'R', color: '#06b6d4', proxy: ${JSON.stringify(rules)} }).then(() => true)`);
  /** Opens a page in the container. Says where its request arrived, if anywhere. */
  const goes = async (run, tag, expected) => {
    await run(`createTab(${JSON.stringify(`http://${host}:${site.address().port}/${tag}`)}, true, 'research'), true`);
    const arrived = () => [
      ...(asked.some(a => a.endsWith(`/${tag}`)) ? ['proxy'] : []),
      ...(seen.some(r => r.path === `/${tag}`) ? ['direct'] : [])
    ].join(' and ');
    if (expected) await until(`${tag} to arrive`, arrived);
    await wait(expected ? 500 : 4000);
    assert.equal(arrived(), expected, `where ${tag} arrived`);
  };

  try {
    let { browser, run } = await open();
    await save(run, `http://${through}`);
    await goes(run, 'first-time', 'proxy');
    await browser.quit(run);
    running.delete(browser);

    ({ browser, run } = await open());
    await goes(run, 'after-restart', 'proxy');
    assert.doesNotMatch(browser.output(), /\[Containers\] Blocking/);
    await save(run, `http://127.0.0.1:${await freePort()}`);
    await goes(run, 'proxy-down', '');
    await save(run, `https=${through}`); // would leave plain http pages without it
    await goes(run, 'refused-setting', '');
    await save(run, `http://${through}`);
    await goes(run, 'good-again', 'proxy');
    await browser.quit(run);
  } finally {
    proxy.closeAllConnections();
    proxy.close();
  }
});

site.close();
fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
const failed = results.filter(([state]) => state === 'FAIL').length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
