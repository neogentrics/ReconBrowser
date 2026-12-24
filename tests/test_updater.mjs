// The updater is the shared one (recon-core/updater, taken in with core-sync), and its own behaviour is tested there.
// What is checked here is what is this app's: where its releases are, how it is wired, and that it works as the
// browser uses it, with stand-ins for Electron, electron-updater and GitHub. Nothing here touches the network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const { Updater, canSelfUpdate } = require('../src/main/core/updater/updater.js');

// The system check is passed by: the tests run on Windows Server too, which it turns away
const NSIS = { platform: 'win32', env: { RECON_SYSTEM_CHECK: 'skip' } };
const APPIMAGE = { platform: 'linux', env: { APPIMAGE: '/x/ReconBrowser.AppImage' } };
const PORTABLE = { platform: 'win32', env: { PORTABLE_EXECUTABLE_DIR: 'C:\\x', RECON_SYSTEM_CHECK: 'skip' } };
const OPTIONS = { owner: 'neogentrics', repo: 'ReconBrowser', userAgent: 'ReconBrowser', disableEnv: 'RB_DISABLE_UPDATES' };

function fakeAutoUpdater(latest) {
  const au = new EventEmitter();
  au.installed = [];
  au.checkForUpdates = async () => {
    au.emit('update-available', { version: latest });
    return { updateInfo: { version: latest } };
  };
  au.quitAndInstall = (...args) => au.installed.push(args);
  return au;
}

function make(system, { autoUpdater, tag = 'v1.11.0', packaged = true } = {}) {
  const seen = [];
  const fetched = [];
  const app = Object.assign(new EventEmitter(), { isPackaged: packaged, getVersion: () => '1.10.0', quits: 0, releaseSingleInstanceLock() {} });
  app.quit = () => { app.quits++; };
  const net = { fetch: async (url, options) => { fetched.push({ url, options }); return { ok: true, status: 200, json: async () => ({ tag_name: tag, html_url: `https://github.com/neogentrics/ReconBrowser/releases/tag/${tag}` }) }; } };
  const updater = new Updater((s) => seen.push(s), { ...OPTIONS, electron: { app, net }, loadAutoUpdater: () => autoUpdater, system, firstCheckMs: 1e9, checkEveryMs: 1e9 });
  return { updater, seen, fetched, app };
}

test('electron-updater is a runtime dependency, and the releases are this project’s', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.dependencies?.['electron-updater']);
  assert.equal(typeof require.resolve('electron-updater/package.json', { paths: [root] }), 'string', 'run npm ci first');
  assert.deepEqual(pkg.build.publish.map(p => [p.provider, p.owner, p.repo]), [['github', 'neogentrics', 'ReconBrowser']]);
});

test('the browser creates the shared updater with its own releases and its own off switch', () => {
  const main = read('src/main/index.js');
  assert.match(main, /require\('\.\/core\/updater\/updater'\)/);
  assert.match(main, /owner: 'neogentrics',\s*repo: 'ReconBrowser'/);
  assert.match(main, /disableEnv: 'RB_DISABLE_UPDATES'/);
  assert.ok(!fs.existsSync(path.join(root, 'src/main/updater.js')), 'the browser’s own copy is gone');
});

test('this app never downloads or launches an installer itself', () => {
  const source = read('src/main/core/updater/updater.js');
  assert.doesNotMatch(source, /child_process|spawn|createWriteStream|chmod|browser_download_url/);
});

test('only the Windows installer and the Linux AppImage update themselves', () => {
  assert.equal(canSelfUpdate(NSIS), true);
  assert.equal(canSelfUpdate(APPIMAGE), true);
  for (const system of [PORTABLE, { platform: 'linux', env: {} }, { platform: 'darwin', env: {} }]) assert.equal(canSelfUpdate(system), false);
});

test('on a Windows that isn’t supported nothing is asked for, and a check says why', async () => {
  const old = make({ platform: 'win32', env: { RECON_TEST_WINDOWS_BUILD: '19044', RECON_TEST_WINDOWS_TYPE: 'Client' } }, { autoUpdater: fakeAutoUpdater('1.11.0') });
  old.updater.start();
  const answer = await old.updater.check({ silent: false });
  assert.equal(answer.state, 'unsupported');
  assert.match(answer.message, /needs Windows 10 version 22H2/);
  assert.equal(old.updater.autoUpdater ?? null, null);
  assert.equal(old.fetched.length, 0);
});

test('the installer and the portable file turn away an unsupported computer', () => {
  assert.match(read('build/installer.nsh'), /!macro preInit\s+!insertmacro reconSystemCheck/);
  assert.match(read('src/main/index.js'), /if \(refusePortable\(\{ app, dialog, name: 'Recon Browser' \}\)\) return;/);
});

test('nothing is checked in a development run, or when RB_DISABLE_UPDATES is set', () => {
  const dev = make(NSIS, { autoUpdater: fakeAutoUpdater('1.11.0'), packaged: false });
  dev.updater.start();
  assert.equal(dev.updater.autoUpdater, null);
  const off = make({ ...NSIS, env: { ...NSIS.env, RB_DISABLE_UPDATES: '1' } }, { autoUpdater: fakeAutoUpdater('1.11.0') });
  off.updater.start();
  assert.equal(off.updater.autoUpdater, null);
});

test('installed: downloading, then ready, and Restart to update quits first, then installs silently', async () => {
  const au = fakeAutoUpdater('1.11.0');
  const { updater, seen, app } = make(NSIS, { autoUpdater: au });
  updater.start();
  assert.deepEqual(await updater.check({ silent: true }), { state: 'downloading', version: '1.11.0' });
  au.emit('update-downloaded', { version: '1.11.0' });
  assert.deepEqual(seen.map(s => s.state), ['downloading', 'ready']);
  assert.equal(updater.installNow(), true);
  assert.equal(au.installed.length, 0, 'the installer does not start before the app has quit');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.quits, 1);
  app.emit('will-quit');
  assert.deepEqual(au.installed, [[true, true]]);
});

test('portable, .deb and Mac copies are told and linked to the release page, and download nothing', async () => {
  const { updater, seen, fetched } = make(PORTABLE);
  updater.start();
  const status = await updater.check({ silent: true });
  assert.equal(status.state, 'available');
  assert.equal(status.version, '1.11.0');
  assert.equal(status.url, 'https://github.com/neogentrics/ReconBrowser/releases/tag/v1.11.0');
  assert.match(fetched[0].url, /api\.github\.com\/repos\/neogentrics\/ReconBrowser\/releases\/latest$/);
  assert.match(fetched[0].options.headers['User-Agent'], /^ReconBrowser\/1\.10\.0$/);
  assert.equal(seen.length, 1);
});

test('the window shows only an update that can be acted on, with the suite wording', () => {
  const renderer = read('src/renderer/renderer.js');
  const main = read('src/main/index.js');
  // The card and its words are the shared ones (recon-core update-notice); the window only feeds it the updater's state.
  const { DEFAULT_TEXT } = require('../src/main/core/update-notice/update-notice.js');
  assert.equal(DEFAULT_TEXT.ready, 'Version {version} is ready to install.');
  assert.equal(DEFAULT_TEXT.restart, 'Restart to update');
  assert.equal(DEFAULT_TEXT.later, 'Later');
  assert.match(renderer, /createUpdateNotice\(/);
  assert.doesNotMatch(renderer, /Checking GitHub for updates/);
  assert.match(main, /You’re up to date/);
  assert.match(main, /Couldn’t check for updates/);
  const help = main.slice(main.indexOf("label: 'Help',"), main.indexOf('const menu = Menu.buildFromTemplate(template)'));
  const order = ["'Help Center'", "'Check for Updates…'", '`About Recon Browser ${app.getVersion()}`'].map(l => help.indexOf(l));
  assert.ok(order.every((at, i) => at > -1 && (i === 0 || at > order[i - 1])), `Help menu order: ${order}`);
});
