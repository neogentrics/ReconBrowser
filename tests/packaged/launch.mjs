// Starts the packaged app and checks what the hardening changes in practice.
//   npx electron-builder --dir --publish never && node tests/packaged/launch.mjs
// On Linux without a screen, run it under xvfb-run.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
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
  // A download that never finishes
  if (url.pathname === '/slow') {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="slow.bin"', 'Content-Length': '1000000' });
    res.write('x'.repeat(4096));
    return;
  }
  // A second of quiet, at an address with no ending
  if (url.pathname === '/tune') {
    const sound = Buffer.alloc(44 + 8000, 128);
    sound.write('RIFF', 0); sound.writeUInt32LE(36 + 8000, 4); sound.write('WAVEfmt ', 8); sound.writeUInt32LE(16, 16);
    sound.writeUInt16LE(1, 20); sound.writeUInt16LE(1, 22); sound.writeUInt32LE(8000, 24); sound.writeUInt32LE(8000, 28);
    sound.writeUInt16LE(1, 32); sound.writeUInt16LE(8, 34); sound.write('data', 36); sound.writeUInt32LE(8000, 40);
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': sound.length });
    return res.end(sound);
  }
  res.setHeader('Content-Type', 'text/html');
  if (url.pathname === '/sound') {
    res.end('<title>Sound</title><audio controls preload="auto" src="/tune"></audio>');
    return;
  }
  if (url.pathname === '/details') {
    res.end('<title>Details</title><label>First name <input name="fname"></label><input autocomplete="email"><input name="city" value="kept"><input name="username"><input type="password" name="name"><input name="name" style="opacity:0"><label>Country <select><option value="">Choose</option><option value="US">United States</option></select></label>');
    return;
  }
  if (url.pathname === '/form') {
    res.end('<title>Form</title><textarea id="t"></textarea><form onsubmit="event.preventDefault()"><input id="i"><button>Send</button></form><input type="search" id="s">');
    return;
  }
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

await check('closing the last tab closes the window and the browser, unless told to open a Start page; a closed tab comes back in the next window', async () => {
  const profile = tempFolder('profile');
  let browser = launch(app, { userData: profile });
  let run = await browser.window();
  // The setting that keeps the window: closing the last tab opens a new Start page
  await run(`localStorage.setItem('recon_last_tab', 'start-page'), true`);
  await run('closeTab(activeTabId), true');
  await until('a new Start page', async () => (await run('tabs.size')) === 1);
  // A tab the browser closes itself (a replaced tab, say) never ends the window
  await run(`localStorage.removeItem('recon_last_tab'), true`);
  await run('closeTab(activeTabId, { remember: false }), true');
  await until('a new Start page after a programmatic close', async () => (await run('tabs.size')) === 1);
  assert.equal(await run('document.getElementById("select-last-tab").value'), 'close');
  // The default: a page is visited, then its tab is the last one and is closed
  await visit(run, `${origin}/last-tab?n=1`);
  await run('closeTab(tabs.keys().next().value, { remember: false }), true');
  await until('only the visited page is open', async () => (await run('tabs.size')) === 1);
  // The window can be gone before it answers; what follows checks that it really closed
  await run('closeTab(activeTabId), true').catch(() => {});
  if (process.platform === 'darwin') {
    await wait(2000);
    assert.equal(browser.gone(), false, 'on a Mac the app stays open');
    await browser.quit(run);
  } else {
    const ended = await Promise.race([browser.exited, wait(20000).then(() => null)]);
    assert.ok(ended, 'the browser quit when its last window closed');
  }
  // Ctrl+Shift+T still brings the tab back in the next window
  browser = launch(app, { userData: profile });
  run = await browser.window();
  const closed = JSON.parse(await run('JSON.stringify(closedTabs)'));
  assert.ok(closed.some(tab => tab.url.includes('/last-tab?n=1')), JSON.stringify(closed));
  assert.equal(await run(`localStorage.getItem('recon_closed_tabs')`), null, 'handed over once');
  await browser.quit(run);
});

async function pressKey(socketUrl, text) {
  const socket = new WebSocket(socketUrl);
  await new Promise(resolve => { socket.onopen = resolve; });
  for (const [id, type] of [[1, 'keyDown'], [2, 'keyUp']]) {
    await new Promise(resolve => {
      socket.onmessage = resolve;
      socket.send(JSON.stringify({ id, method: 'Input.dispatchKeyEvent', params: { type, key: text, code: 'Digit1', text: type === 'keyDown' ? text : undefined, windowsVirtualKeyCode: 49 } }));
    });
  }
  socket.close();
}

await check('a note that was only typed is kept when the window closes, and the window stays open if it cannot be saved', async () => {
  const profile = tempFolder('profile');
  const notes = path.join(profile, 'companion_notes.json');
  let browser = launch(app, { userData: profile });
  let run = await browser.window();
  const type = (text) => run(`(() => { companionNoteContent.value = ${JSON.stringify(text)}; companionNoteContent.dispatchEvent(new Event('input')); return true; })()`);
  const box = () => run('companionNoteContent.value');
  await run('toggleCompanionRail(true), true');
  await until('the first note', async () => (await box()) !== '');
  await type('kept through hiding');
  await run('toggleCompanionRail(false), toggleCompanionRail(true), true');
  await wait(500);
  assert.equal(await box(), 'kept through hiding');
  await type('kept through closing');
  // Not called saved until it is: a window closing while the save is under way saves it itself
  assert.equal(await run('(() => { flushNote(); return noteDirty; })()'), true, 'unsaved until the file has it');
  await browser.quit(run);
  assert.match(fs.readFileSync(notes, 'utf8'), /kept through closing/);

  // A folder where the save writes first, so that it fails
  browser = launch(app, { userData: profile });
  run = await browser.window();
  await run('toggleCompanionRail(true), true');
  await until('the note', async () => (await box()) === 'kept through closing');
  fs.mkdirSync(`${notes}.tmp`);
  await type('cannot be saved yet');
  // A real key, as from the person typing: a window nobody has touched cannot ask to stay open
  await run('companionNoteContent.focus(), companionNoteContent.setSelectionRange(999, 999), true');
  await pressKey((await browser.windows())[0].webSocketDebuggerUrl, '!');
  await run('setTimeout(() => window.close(), 50), true');
  await wait(3000);
  assert.equal(browser.gone(), false, `the app is still running; it said: ${browser.output().slice(-1500)}`);
  assert.equal((await browser.windows()).length, 1, 'the window is still open');
  assert.equal(await box(), 'cannot be saved yet!');
  fs.rmdirSync(`${notes}.tmp`);
  await browser.quit(run);
  assert.match(fs.readFileSync(notes, 'utf8'), /cannot be saved yet!/);
});

await check('the arrow beside “+” opens a normal, an ephemeral or a container tab, from the mouse and the keyboard', async () => {
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  const last = () => run('(() => { const t = [...tabs.values()].at(-1); return JSON.stringify({ size: tabs.size, ephemeral: !!t.isEphemeral, container: t.containerId }); })()').then(JSON.parse);
  const shown = () => run(`getComputedStyle(document.getElementById('new-tab-menu')).display !== 'none'`);
  const open = async () => { await run(`document.getElementById('btn-new-tab-menu').click(), true`); assert.equal(await shown(), true, 'the menu opened'); };

  // A plain click on “+” is still a normal tab
  const before = (await last()).size;
  await run(`document.getElementById('btn-new-tab').click(), true`);
  assert.deepEqual(await last(), { size: before + 1, ephemeral: false, container: 'default' });

  // The menu lists the three kinds, each with its shortcut and a hint
  await open();
  assert.deepEqual(await run(`[...document.querySelectorAll('#new-tab-menu > [role="menuitem"]')].map(el => el.dataset.kind).join()`), 'normal,ephemeral,container');
  const text = await run(`document.getElementById('new-tab-menu').innerText`);
  const mod = process.platform === 'darwin' ? 'Cmd' : 'Ctrl';
  for (const words of ['New tab', 'New ephemeral tab (burns when closed)', 'New container tab', `${mod}+T`, `${mod}+Shift+N`]) assert.ok(text.includes(words), words);
  assert.equal(await run(`document.getElementById('btn-new-tab-menu').getAttribute('aria-expanded')`), 'true');

  // New ephemeral tab
  await run(`document.querySelector('#new-tab-menu [data-kind="ephemeral"]').click(), true`);
  assert.equal(await shown(), false, 'choosing closes the menu');
  assert.deepEqual(await last(), { size: before + 2, ephemeral: true, container: 'ephemeral' });

  // New container tab: the containers open under it, each with its colour dot
  await open();
  await run(`document.querySelector('#new-tab-menu [data-kind="container"]').click(), true`);
  assert.equal(await run(`document.querySelector('#new-tab-menu [data-kind="container"]').getAttribute('aria-expanded')`), 'true');
  const names = await run(`[...document.querySelectorAll('#new-tab-menu .new-tab-container')].map(el => el.dataset.container + ':' + !!el.querySelector('.new-tab-dot')).join()`);
  assert.ok(names.includes('work:true') && !names.includes('default'), names);
  assert.ok((await run(`document.getElementById('new-tab-menu').innerText`)).includes('Manage containers'), 'the list ends with Manage containers');
  await run(`document.querySelector('#new-tab-menu [data-container="work"]').click(), true`);
  assert.deepEqual(await last(), { size: before + 3, ephemeral: false, container: 'work' });

  // Right-click on “+” opens it too; Escape closes it and gives the focus back to the arrow
  await run(`document.getElementById('btn-new-tab').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })), true`);
  assert.equal(await shown(), true, 'right-click opens the menu');
  assert.equal(await run(`document.activeElement.dataset.kind`), 'normal', 'the first entry has the focus');
  await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })), true`);
  assert.equal(await run(`document.activeElement.dataset.kind`), 'ephemeral', 'the arrow keys move');
  await run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true`);
  assert.equal(await shown(), false);
  assert.equal(await run(`document.activeElement.id`), 'btn-new-tab-menu');

  // From the keyboard: the down arrow on the arrow button opens it, and Enter picks
  await run(`document.getElementById('btn-new-tab-menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })), true`);
  assert.equal(await shown(), true);
  await run(`document.activeElement.click(), true`);
  assert.deepEqual(await last(), { size: before + 4, ephemeral: false, container: 'default' });

  // Holding “+” opens it, and letting go does not also open a tab
  await run(`document.getElementById('btn-new-tab').dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true })), true`);
  await until('the menu to open on a long press', () => shown());
  await run(`document.getElementById('btn-new-tab').click(), true`);
  assert.equal((await last()).size, before + 4, 'the click that ends a long press opens nothing');
  await browser.quit(run);
});

await check('containers: a kept site moves into its container, a proxy is really used, and deleting closes its tabs', async () => {
  // Stands in for a proxy: it notes what it was asked to reach, and leads nowhere
  const asked = [];
  const proxy = http.createServer((req, res) => res.end());
  proxy.on('connect', (req, socket) => { asked.push(req.url); socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  const value = (id) => run(`document.getElementById('${id}').textContent`);
  const set = (id, text) => run(`(() => { const el = document.getElementById('${id}'); el.value = ${JSON.stringify(text)}; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click(), true`);
  const rows = () => run(`[...document.querySelectorAll('#containers-settings-list .container-setting-name')].map(el => el.textContent).join()`);
  const where = () => run(`JSON.stringify([...tabs.values()].map(t => t.containerId))`).then(JSON.parse);

  await run(`openSettingsModal('containers'), true`);
  await until('the list of containers', async () => (await rows()).includes('Work'));
  await click('#btn-show-add-container');
  await set('input-container-name', 'Kept <b>site</b>');
  await set('input-container-sites', '127.0.0.1');
  await click('#btn-save-container');
  await until('the new container', async () => (await rows()).includes('Kept <b>site</b>'));

  // The proxy button: the request really goes to the proxy typed in, and a failure is said plainly
  await click('#btn-show-add-container');
  await set('input-proxy-type', 'http');
  await set('input-proxy-host', '127.0.0.1');
  await set('input-proxy-port', String(proxy.address().port));
  await click('#btn-test-proxy');
  await until('the test to answer', async () => (await value('proxy-test-result')).includes('did not connect'));
  assert.ok(asked.includes('duckduckgo.com:443'), JSON.stringify(asked));
  await click('#btn-cancel-container-form');
  await run(`closeSettingsModal(), true`);

  // A link or a script taking a default tab to the kept site opens it in the container instead
  const elsewhere = origin.replace('127.0.0.1', 'localhost');
  await run(`createTab(${JSON.stringify(`${elsewhere}/from`)}), true`);
  await until('the page to start from', () => seen.some(r => r.path === '/from'));
  await wait(1000);
  await run(`[...tabs.values()].at(-1).webviewEl.executeJavaScript(${JSON.stringify(`location.href = '${origin}/kept?by=link'`)}), true`);
  await until('a tab in the kept site’s container', async () => (await where()).some(id => id.startsWith('custom_')));
  await until('the page to load there', () => seen.some(r => r.query === '?by=link'));
  assert.equal(seen.filter(r => r.query === '?by=link').length, 1, 'loaded once, in the container');

  // A private tab stays private
  await run(`createTab(null, true, 'ephemeral', true), true`);
  await wait(500);
  await run(`goInTab([...tabs.values()].at(-1), ${JSON.stringify(`${origin}/kept?by=private`)}), true`);
  await until('the private tab to load it', () => seen.some(r => r.query === '?by=private'));
  assert.equal((await where()).at(-1), 'ephemeral');

  // Deleting the container closes its tabs
  const before = await where();
  await run(`window.confirm = () => true, openSettingsModal('containers'), true`);
  await until('its row', async () => (await rows()).includes('Kept'));
  await click('#containers-settings-list .container-setting-row:last-child .btn-delete-container');
  await until('the row to go', async () => !(await rows()).includes('Kept'));
  assert.deepEqual(await where(), before.filter(id => !id.startsWith('custom_')));
  proxy.close();
  await browser.quit(run);
});

await check('a page can be zoomed and searched', async () => {
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  await visit(run, `${origin}/find?n=1`);
  const view = 'tabs.get(activeTabId).webviewEl';
  await until('the page', () => run(`${view}.executeJavaScript("document.readyState === 'complete'")`).catch(() => false));
  await run(`${view}.executeJavaScript("document.body.textContent = 'needle one needle two needle'")`);
  await run('pageControls.zoom(1), true');
  await until('the zoom', () => run(`document.getElementById('btn-zoom').textContent === '110%'`));
  await run('pageControls.zoom(0), true');
  await until('actual size', () => run(`document.getElementById('btn-zoom').hidden`));
  await run('pageControls.openFind(), true');
  await run(`document.getElementById('find-input').value = 'needle', document.getElementById('find-input').dispatchEvent(new Event('input')), true`);
  await until('three matches', () => run(`/of 3$/.test(document.getElementById('find-count').textContent)`));
  await run('pageControls.closeFind(), true');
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

  // What was there arrives as it was, followed by the publishing sites, which are added once
  const arrived = (now, theme = 'sepia') => {
    const [[, list], [, folders], ...rest] = now;
    const all = JSON.parse(list);
    assert.deepEqual(all.slice(0, bookmarks.length), bookmarks);
    assert.ok(all.length > bookmarks.length && all.slice(bookmarks.length).every(b => b.folder === 'Publishing'), list);
    assert.deepEqual(JSON.parse(folders), ['Work', 'Empty folder', 'Favorites', 'Publishing']);
    assert.deepEqual(rest, [['recon_theme', theme], earlier[3]]);
    return all.length;
  };
  let count;
  await once(async (run) => {
    count = arrived(await stored(run));
    assert.equal(await run('document.documentElement.dataset.theme'), 'sepia', 'the theme was not applied');
    // The shared theme list is in the build: the picker is drawn from it
    // (the picker is loaded a moment after the window, so give it time)
    let drawn = [];
    for (let tries = 0; tries < 20; tries++) {
      drawn = await run(`[document.querySelectorAll('#theme-picker [data-sec="colours"] .rt-colour').length, window.reconThemes.families.length, document.querySelectorAll('#theme-picker [data-sec="looks"] .rt-look').length, document.querySelectorAll('#theme-picker [data-sec="fonts"] .rt-font').length]`);
      if (drawn[0]) break;
      await wait(250);
    }
    assert.deepEqual(drawn.slice(0, 2), [14, 14]);
    assert.equal(drawn[2], 9, 'every look is offered');
    assert.ok(drawn[3] >= 9, 'the typefaces are offered');
    // As the bookmarks list reads them
    assert.deepEqual((await run('loadBookmarks()')).slice(0, bookmarks.length), bookmarks);
    assert.deepEqual(await run('loadFolders()'), ['Work', 'Empty folder', 'Favorites', 'Publishing']);
    assert.equal(await run(`document.body.textContent.includes('Second')`), true, 'the bookmarks are not shown');
  });
  assert.equal(fs.existsSync(marker), false);
  await once(async (run) => {
    assert.equal(arrived(await stored(run)), count, 'the publishing sites were added a second time');
    // Since 1.19 the choice is two entries: the theme, and light, dark or auto
    await run(`localStorage.setItem('recon_theme', 'slate'), localStorage.setItem('recon_theme_mode', 'dark'), true`);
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

await check('a new-tab link opens a tab, and a sized window stays a window named by its site', async () => {
  const userData = tempFolder('profile');
  const browser = launch(app, { userData });
  const run = await browser.window();
  await run(`createTab('${origin}/opener'), true`);
  await until('the page with the link', async () => (await browser.targets()).find(t => t.type === 'webview' && t.url.endsWith('/opener')));
  const before = await run('tabs.size');
  const opener = await run('activeTabId');
  const inPage = (code) => run(`tabs.get(${opener}).webviewEl.executeJavaScript(${JSON.stringify(code + '; true')}, true)`);
  const windowsOfPages = async () => (await browser.targets()).filter(t => t.type === 'page' && t.url.startsWith(origin));
  await until('the page to be loaded', () => inPage('document.readyState'));
  await inPage(`const a = document.createElement('a'); a.href = '/linked'; a.target = '_blank'; document.body.append(a); a.click()`);
  await until('the link to open a tab', async () => (await run('tabs.size')) === before + 1);
  await until('the tab to load', async () => (await browser.targets()).some(t => t.type === 'webview' && t.url.endsWith('/linked')));
  assert.equal((await windowsOfPages()).length, 0, 'the link also opened a bare window');
  await inPage(`window.open('/sized', '', 'width=420,height=500')`);
  await until('the sized window', async () => (await windowsOfPages()).some(t => t.url.endsWith('/sized')));
  assert.equal(await run('tabs.size'), before + 1, 'a sized window became a tab');
  await browser.quit(run);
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
    // A reopened tab would load its page again, and the page would set its cookie again
    await run(`window.recon?.invoke('session:set-reopen', false)`);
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

/** What the file of tabs to reopen holds, as each window's addresses. */
function keptTabs(profile) {
  try {
    const file = JSON.parse(fs.readFileSync(path.join(profile, 'recon_session.json'), 'utf8'));
    return file.windows.map(win => win.tabs.map(tab => tab.url));
  } catch {
    return null;
  }
}
const keptAs = (profile, expected) => until(`the kept tabs to be ${JSON.stringify(expected)}`,
  () => JSON.stringify(keptTabs(profile)) === JSON.stringify(expected)).catch(() => assert.deepEqual(keptTabs(profile), expected));
const asked = (at) => seen.filter(r => r.path === at).length;

await check('tabs come back next time, asleep until shown, unless private, switched off, or History keeps nothing', async () => {
  const profile = tempFolder('profile');
  const [one, two] = [`${origin}/reopen-one`, `${origin}/reopen-two`];
  let browser = launch(app, { userData: profile });
  let run = await browser.window();
  await run(`(() => {
    const start = tabs.keys().next().value;
    createTab('${one}');
    const second = createTab('${two}');
    createTab('${origin}/reopen-private', true, 'ephemeral', true);
    closeTab(start, { remember: false });
    setTabPinned(tabs.get(second), true);
    switchTab([...tabs.values()].find(tab => tab.url === '${one}').id);
    return true;
  })()`);
  await until('both pages', () => asked('/reopen-one') && asked('/reopen-two'));
  await keptAs(profile, [[two, one]]);
  await browser.quit(run);
  running.delete(browser);
  assert.deepEqual(keptTabs(profile), [[two, one]], 'kept through the quit');

  const state = `JSON.stringify([...tabsContainer.querySelectorAll('.tab')].map(el => {
    const tab = tabs.get(Number(el.dataset.tabId));
    return [currentTabAddress(tab), tab.pinned === true, tab.id === activeTabId, tab.isSleeping];
  }))`;
  const before = asked('/reopen-two');
  const loaded = asked('/reopen-one');
  browser = launch(app, { userData: profile });
  run = await browser.window();
  assert.deepEqual(JSON.parse(await run(state)), [[two, true, false, true], [one, false, true, false]]);
  await until('the shown tab to load', () => asked('/reopen-one') > loaded);
  await wait(1500);
  assert.equal(asked('/reopen-two'), before, 'a tab not yet shown loads nothing');
  await run('switchTab([...tabs.values()].find(tab => tab.isSleeping).id), true');
  await until('the other tab to load when shown', () => asked('/reopen-two') > before);

  // Ended without any goodbye, as by a crash or a sign-out: what was written is enough
  await wait(1500);
  browser.kill();
  await browser.exited;
  running.delete(browser);
  browser = launch(app, { userData: profile });
  run = await browser.window();
  assert.equal(await run('tabs.size'), 2, 'back after being killed');

  await run(`window.recon.invoke('history:set-settings', { enabled: false })`);
  await keptAs(profile, []);
  await run(`openSettingsModal('interface'), true`);
  await until('the switch to say why it is off', () => run(`document.getElementById('toggle-reopen-tabs').disabled
    && !document.getElementById('toggle-reopen-tabs').checked
    && document.getElementById('reopen-tabs-unavailable').textContent === 'Not available while History is off.'`));
  await browser.quit(run);
  running.delete(browser);

  browser = launch(app, { userData: profile });
  run = await browser.window();
  assert.equal(await run('tabs.size'), 1, 'nothing reopens with History off');
  await run(`window.recon.invoke('history:set-settings', { enabled: true })`);
  await run(`createTab('${one}'), openSettingsModal('interface'), true`);
  await until('the switch to be usable and on', () => run(`(() => {
    const box = document.getElementById('toggle-reopen-tabs');
    return !box.disabled && box.checked;
  })()`));
  await run(`document.getElementById('toggle-reopen-tabs').click(), true`);
  await keptAs(profile, []);
  await browser.quit(run);
  running.delete(browser);

  browser = launch(app, { userData: profile });
  run = await browser.window();
  assert.equal(await run('tabs.size'), 1, 'nothing reopens when switched off');
  assert.equal(await run(`window.recon.invoke('session:get-setting').then(s => s.reopen)`), false, 'the choice is remembered');
  await browser.quit(run);
});

await check('every window comes back after quitting, and a window closed by itself does not', async () => {
  const profile = tempFolder('profile');
  const marked = `${origin}/reopen-window`;
  const startPage = (list) => list.length === 1 && list[0].endsWith('/startpage.html');
  const two = () => keptTabs(profile)?.length === 2;
  let browser = launch(app, { userData: profile });
  let run = await browser.window();
  await run(`createTab('${marked}'), true`);
  await until('the marked tab to be kept', () => JSON.stringify(keptTabs(profile)).includes(marked));
  // Starting the app again while it runs opens a second window
  const again = launch(app, { userData: profile });
  await again.exited;
  running.delete(again);
  await until('a second window to be kept', two);

  // Quit with both open (on Windows: ended where it stands)
  if (process.platform === 'win32') browser.kill(); else browser.child.kill('SIGTERM');
  await browser.exited;
  running.delete(browser);
  assert.equal(keptTabs(profile).length, 2, 'both kept');

  browser = launch(app, { userData: profile });
  await until('both windows to reopen', async () => (await browser.windows()).length === 2);
  run = await browser.window();
  await wait(2000);
  assert.equal(keptTabs(profile).length, 2);
  // Close one by itself: whichever answered
  const own = JSON.parse(await run('JSON.stringify(openTabsNow().map(tab => tab.url))'));
  await run('setTimeout(() => window.close(), 50), true');
  await until('that window to be forgotten', () => keptTabs(profile)?.length === 1);
  const [left] = keptTabs(profile);
  assert.ok(own.includes(marked) ? startPage(left) : left.includes(marked), JSON.stringify({ own, left }));
});

/** Sends DevTools commands to one page, one after another. */
async function devtools(socketUrl, commands) {
  const socket = new WebSocket(socketUrl);
  await new Promise(resolve => { socket.onopen = resolve; });
  for (const [index, command] of commands.entries()) {
    await new Promise(resolve => {
      socket.onmessage = ({ data }) => { if (JSON.parse(data).id === index + 1) resolve(); };
      socket.send(JSON.stringify({ id: index + 1, ...command }));
    });
  }
  socket.close();
}
const evaluateIn = (expression) => ({ method: 'Runtime.evaluate', params: { expression } });
/** In the web page at `at`: runs `script`, or types `text` into the field as a person does. */
async function inPage(browser, at, { field, text, script }) {
  const page = await until(`the page ${at}`, async () => (await browser.targets()).find(t => t.type === 'webview' && t.url.includes(at)));
  await until('the field', async () => (await browser.targets()).some(t => t.id === page.id && t.title === 'Form'));
  // Keys go to a page only while the window has it in front
  if (!script) await (await browser.window())('tabs.get(activeTabId).webviewEl.focus(), true');
  await devtools(page.webSocketDebuggerUrl, script ? [evaluateIn(script)]
    : [evaluateIn(`document.querySelector('${field}').focus()`), { method: 'Input.insertText', params: { text } }]);
}
const pressEscape = async (browser) => devtools((await browser.windows())[0].webSocketDebuggerUrl, ['keyDown', 'keyUp']
  .map(type => ({ method: 'Input.dispatchKeyEvent', params: { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 } })));
const question = (run) => run(`(() => { const d = document.getElementById('confirm-dlg'); return d.open ? d.querySelector('[data-confirm-dialog="title"]').textContent : ''; })()`);
const asks = (run, title) => until(`the question “${title}”`, async () => (await question(run)) === title);
// A dialog says it has closed a frame later, and nobody answers twice within one
const answer = async (run, which) => {
  await run(`document.querySelector('#confirm-dlg [data-confirm-dialog="${which}"]').click(), true`).catch(() => {});
  await wait(300);
};
// A dialog's close event comes with the next frame. One opened again before that frame
// takes the old event for its own, so wait for two frames, not for a length of time.
const settled = (run) => run('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
// The way the title bar closes it: window.close() in the page would skip the question
const closeWindow = (run) => run('setTimeout(() => window.recon.send("close:window"), 50), true');

await check('unsent text in a web page: the tab, the window and quitting ask first, and it is never saved', async () => {
  const profile = tempFolder('profile');
  const marker = 'UnsentMarker7319';
  const browser = launch(app, { userData: profile });
  const run = await browser.window();
  const unsent = () => run('window.recon.hasTypedText(tabs.get(activeTabId).webviewEl.getWebContentsId())');
  const openForm = async (tag) => { await run(`createTab('${origin}/form?${tag}'), true`); await until('the form tab', () => run(`tabs.get(activeTabId).title === 'Form'`)); };
  await openForm('one');
  const first = await run('activeTabId');
  await inPage(browser, 'form?one', { field: '#t', text: marker });
  await until('the typed text to be noticed', unsent);

  await run(`createTab(), sleepTab(${first}), true`);
  assert.equal(await run(`tabs.get(${first}).isSleeping`), false, 'a tab with unsent text is not put to sleep');

  await run(`switchTab(${first}), closeTab(${first}), true`);
  await asks(run, 'Close this tab?');
  await answer(run, 'cancel');
  assert.equal(await run(`tabs.has(${first})`), true, 'kept');

  await closeWindow(run);
  await asks(run, 'Close with text not sent?');
  await answer(run, 'cancel');
  await wait(1000);
  assert.equal(browser.gone(), false, 'the window stayed');

  if (process.platform !== 'win32') {
    browser.child.kill('SIGTERM'); // as Quit does
    await asks(run, 'Close with text not sent?');
    await answer(run, 'cancel');
    await wait(1000);
    assert.equal(browser.gone(), false, 'quitting was held');
  }

  await run(`closeTab(${first}), true`);
  await asks(run, 'Close this tab?');
  await answer(run, 'confirm');
  await until('the tab to close', async () => !(await run(`tabs.has(${first})`)));

  // Sent, emptied, or only a search: nothing to ask about
  await openForm('two');
  await inPage(browser, 'form?two', { field: '#s', text: 'a search' });
  await wait(500);
  assert.equal(await unsent(), false, 'a search box');
  await inPage(browser, 'form?two', { field: '#i', text: 'sent text' });
  await until('text to be noticed', unsent);
  await inPage(browser, 'form?two', { script: `document.querySelector('button').click()` });
  await until('the sent form to count as sent', async () => !(await unsent()));
  await inPage(browser, 'form?two', { field: '#t', text: 'emptied by the page' });
  await until('text to be noticed again', unsent);
  await inPage(browser, 'form?two', { script: `document.getElementById('t').value = ''` });
  await until('an emptied box to count for nothing', async () => !(await unsent()));
  const second = await run('activeTabId');
  await run(`closeTab(${second}), true`);
  assert.equal(await run(`tabs.has(${second})`), false, 'closed without a question');

  await openForm('three');
  await inPage(browser, 'form?three', { field: '#t', text: marker });
  await until('the typed text to be noticed', unsent);
  await wait(1500);
  await closeWindow(run);
  await asks(run, 'Close with text not sent?');
  await answer(run, 'confirm');
  if (process.platform === 'darwin') await until('the window to close', async () => (await browser.windows()).length === 0);
  else assert.ok(await Promise.race([browser.exited, wait(20000).then(() => null)]), 'closed anyway');
  browser.kill();
  await browser.exited;

  const holding = fs.readdirSync(profile, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath, entry.name)).filter((file) => {
      try {
        const bytes = fs.readFileSync(file);
        return bytes.includes(marker) || bytes.includes(Buffer.from(marker, 'utf16le'));
      } catch {
        return false;
      }
    });
  assert.deepEqual(holding, [], 'the typed text is in no file');
});

await check('quitting with a download running asks before stopping it', async () => {
  const downloading = async () => {
    const browser = launch(app, { userData: tempFolder('profile') });
    const run = await browser.window();
    const folder = tempFolder('downloads');
    await run(`window.recon.invoke('downloads:set-settings', { ask: false, folder: ${JSON.stringify(folder)} })`);
    await run(`createTab('${origin}/slow'), true`);
    await until('the download to start', () => run(`window.recon.invoke('downloads:list').then(list => list.some(d => d.state === 'progressing'))`));
    // On a Mac closing the window leaves the browser and its downloads running
    const leave = async () => {
      if (process.platform === 'darwin') browser.child.kill('SIGTERM');
      else await closeWindow(run);
      await asks(run, 'Stop the downloads?');
    };
    return { browser, run, leave };
  };
  let { browser, run, leave } = await downloading();
  await leave();
  await answer(run, 'cancel');
  await wait(1000);
  assert.equal(browser.gone(), false, 'still running');
  // A second SIGTERM would end a Mac's process outright, without asking anything
  if (process.platform === 'darwin') {
    browser.kill();
    await browser.exited;
    ({ browser, run, leave } = await downloading());
  }
  await leave();
  await answer(run, 'confirm');
  assert.ok(await Promise.race([browser.exited, wait(20000).then(() => null)]), 'stopped and closed');
});

await check('Esc and Cancel ask before a form throws away what was typed', async () => {
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  const open = (id) => run(`document.getElementById('${id}').open`);
  const type = (id, text) => run(`(() => { const f = document.getElementById('${id}'); f.value = '${text}'; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const click = (selector) => run(`document.querySelector('${selector}').click(), true`);
  const DISCARD = 'Throw away what you changed?';
  const askName = () => run(`askForText(document.getElementById('input-dlg'), { title: 'Name', label: 'Name' }), true`);

  await askName();
  await pressEscape(browser);
  await until('an untouched dialog to close on Esc', async () => !(await open('input-dlg')));
  await settled(run);
  await askName();
  await type('input-dlg-field', 'half a name');
  await pressEscape(browser);
  await asks(run, DISCARD);
  assert.equal(await open('input-dlg'), true);
  await pressEscape(browser); // keep editing
  await until('the question to go', async () => !(await open('confirm-dlg')));
  await settled(run);
  assert.equal(await open('input-dlg'), true, 'still there');
  await click('[data-input-dialog="cancel"]');
  await asks(run, DISCARD);
  await answer(run, 'confirm');
  await until('the dialog to close', async () => !(await open('input-dlg')));

  await run('openAddLoginModal(), true');
  await wait(300);
  await type('vault-form-domain', 'example.org');
  await click('#btn-vault-modal-cancel');
  await asks(run, DISCARD);
  await answer(run, 'cancel');
  assert.equal(await open('modal-add-login'), true);
  await wait(700);
  await closeWindow(run);
  await asks(run, DISCARD);
  await answer(run, 'cancel');
  await wait(1000);
  assert.equal(browser.gone(), false, 'the window stayed for the form');
  await pressEscape(browser);
  await asks(run, DISCARD);
  await answer(run, 'confirm');
  await until('the login form to close', async () => !(await open('modal-add-login')));

  const card = () => run(`!document.getElementById('container-form-card').hidden`);
  await run(`openSettingsModal('containers'), true`);
  await click('#btn-show-add-container');
  await wait(200);
  await click('#btn-cancel-container-form');
  assert.equal(await card(), false, 'untouched: closed without a question');
  await click('#btn-show-add-container');
  await wait(200);
  await type('input-container-name', 'Half');
  await click('#btn-cancel-container-form');
  await asks(run, DISCARD);
  await answer(run, 'cancel');
  assert.equal(await card(), true);
  await click('#btn-cancel-container-form');
  await asks(run, DISCARD);
  await answer(run, 'confirm');
  await until('the container form to close', async () => !(await card()));
  await wait(700);
  await browser.quit(run);
});

await check('a sync switch is saved as it is switched', async () => {
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  await run(`openSettingsModal('sync'), true`);
  await wait(500);
  await run(`document.getElementById('sync-opt-history').click(), true`);
  await until('the switch to be saved', () => run(`window.recon.invoke('sync:get-config').then(c => c.syncHistory === true)`));
  await browser.quit(run);
});

await check('a note survives the browser being ended with no warning, as at a Linux sign-out', async () => {
  const profile = tempFolder('profile');
  const browser = launch(app, { userData: profile });
  const run = await browser.window();
  await run('toggleCompanionRail(true), true');
  await until('the first note', async () => (await run('companionNoteContent.value')) !== '');
  await run(`(() => { companionNoteContent.value = 'typed just before the end'; companionNoteContent.dispatchEvent(new Event('input')); return true; })()`);
  await wait(1500);
  browser.kill();
  await browser.exited;
  assert.match(fs.readFileSync(path.join(profile, 'companion_notes.json'), 'utf8'), /typed just before the end/);
});

await check('what’s new opens once after an update, not on a first run, and again from About', async () => {
  const isOpen = (run) => run(`Boolean(document.getElementById('whatsNew')?.open)`);
  // Long enough for the window to have asked and been answered
  const stays = async (run, words) => { await wait(1500); assert.equal(await isOpen(run), false, words); };

  let browser = launch(app, { userData: tempFolder('profile') });
  let run = await browser.window();
  await stays(run, 'nothing on a first run');
  await browser.quit(run);

  const profile = tempFolder('profile');
  fs.writeFileSync(path.join(profile, 'whats-new.json'), JSON.stringify({ seenVersion: '1.13.0' }));
  browser = launch(app, { userData: profile });
  run = await browser.window();
  await until('the window after an update', () => isOpen(run));
  assert.match(await run(`document.getElementById('whatsNewTitle').textContent`), /^What’s new in Recon Browser \d/);
  assert.ok(await run(`document.querySelectorAll('#whatsNewNotes .wn-points li').length`) > 0, 'the few plain points');
  await settled(run);
  await pressEscape(browser);
  await until('Esc to close it', async () => !(await isOpen(run)));
  await browser.quit(run);

  browser = launch(app, { userData: profile });
  run = await browser.window();
  await stays(run, 'not a second time');
  await run(`openSettingsModal('about'), true`);
  await run(`document.getElementById('settings-about-whats-new').click(), true`);
  await until('About to open it', () => isOpen(run));
  await run(`document.getElementById('whatsNewClose').click(), true`);
  await until('Close to close it', async () => !(await isOpen(run)));
  assert.equal(await run(`document.getElementById('settings-modal').open`), true, 'Settings stays open');
  await browser.quit(run);
});

await check('a tab moves to a window of its own, and arrives once', async () => {
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  await visit(run, `${origin}/moving?n=1`);
  await run(`moveTabToNewWindow(offerTab(tabs.get(activeTabId)))`);
  const holds = `[...tabs.values()].filter(t => currentTabAddress(t).includes('/moving')).length`;
  await until('two windows, the tab in the new one only', async () => {
    const counts = await Promise.all((await browser.allWindows()).map(one => one(holds).catch(() => -1)));
    return counts.sort().join() === '0,1';
  });
});

await check('fill in my details: off until turned on, and fills only empty boxes a person can see', async () => {
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  assert.equal(await run(`getComputedStyle(document.getElementById('btn-quick-fill')).display`), 'none', 'off at first');
  await run(`openSettingsModal('vault'), true`);
  await run(`(() => { for (const [key, value] of [['givenName', 'Sam'], ['email', 'sam@example.com'], ['city', 'Springfield'], ['name', 'Sam Lee'], ['country', 'united states']]) {
    const box = document.getElementById('my-details-' + key); box.value = value; box.dispatchEvent(new Event('change')); }
    document.getElementById('settings-quick-fill').click(); return true; })()`);
  await until('the details to be saved', () => run(`window.recon.invoke('details:get').then(a => Object.keys(a.details).length === 5)`));
  await run(`closeSettingsModal(), true`);
  await visit(run, `${origin}/details?n=1`);
  await wait(1000);
  await run(`document.getElementById('btn-quick-fill').click(), true`);
  const boxes = () => run(`tabs.get(activeTabId).webviewEl.executeJavaScript('[...document.querySelectorAll("input, select")].map(b => b.value)')`);
  await until('the boxes to be filled', async () => (await boxes())[0] === 'Sam');
  assert.deepEqual(await boxes(), ['Sam', 'sam@example.com', 'kept', '', '', '', 'US']);
  await browser.quit(run);
});

await check('a CSV file on this computer opens as a table, and is not downloaded again', async () => {
  const file = path.join(tempFolder('files'), 'sales.csv');
  fs.writeFileSync(file, 'book,sold\n"Night, the",12\n');
  const address = pathToFileURL(file).href;
  const browser = launch(app, { userData: tempFolder('profile') });
  const run = await browser.window();
  await run(`createTab(${JSON.stringify(address)}, true), true`);
  const cells = () => run(`tabs.get(activeTabId).webviewEl.executeJavaScript('[...document.querySelectorAll("th, td")].map(c => c.textContent)')`).catch(() => []);
  await until('the table to be shown', async () => (await cells()).length === 4);
  assert.deepEqual(await cells(), ['book', 'sold', 'Night, the', '12']);
  assert.equal(await run(`document.getElementById('omnibar-input') ? document.getElementById('omnibar-input').value : omnibar.value`), address);
  assert.equal(await run(`window.recon.invoke('downloads:list').then(l => (l.items || l).length)`), 0);
  await browser.quit(run);
});

await check('the Audio Grabber finds a sound, previews it, saves it, and drops it when the tab moves on', async () => {
  const userData = tempFolder('profile');
  const browser = launch(app, { userData });
  const run = await browser.window();
  await visit(run, `${origin}/sound?n=1`);
  await run(`document.getElementById('btn-audio-grabber').click(), true`);
  const listed = () => run(`document.querySelectorAll('#audio-streams-list .audio-stream-card').length`);
  await until('the sound to be listed', async () => (await listed()) === 1);
  await run(`window.firstPlayer = document.querySelector('#audio-streams-list audio'), firstPlayer.preload = 'auto', firstPlayer.load(), true`);
  await until('the preview to load', () => run('firstPlayer.readyState > 0'));
  await wait(2000);
  assert.equal(await run(`document.querySelector('#audio-streams-list audio') === firstPlayer`), true, 'the list was redrawn though nothing changed');
  await run(`document.querySelector('#audio-streams-list .btn-save-audio').click(), true`);
  const saved = () => run(`window.recon.invoke('audio-grabber:get-saved-clips')`);
  await until('the saved clip', async () => (await saved()).length === 1);
  assert.match((await saved())[0].filename, /\.wav$/);
  await run(`document.getElementById('btn-audio-tab-saved').click(), true`);
  await until('the saved clip to play', () => run(`(document.querySelector('#audio-saved-list audio')?.readyState || 0) > 0`));
  await run(`tabs.get(activeTabId).webviewEl.loadURL(${JSON.stringify(`${origin}/quiet`)}), true`);
  await until('the list to empty', async () => (await listed()) === 0);
  await browser.quit(run);
});

site.close();
site.closeAllConnections();
fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
const failed = results.filter(([state]) => state === 'FAIL').length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
