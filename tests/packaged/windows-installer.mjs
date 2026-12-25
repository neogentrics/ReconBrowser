// Installs the built installer, checks what it registered, opens links through the
// installed app, and uninstalls. Windows only.
//
// IT INSTALLS AND UNINSTALLS RECON BROWSER. Meant for a throwaway machine such as a
// CI runner. It does nothing unless RB_ALLOW_INSTALL=1, and stops if Recon Browser
// is already installed, so it can't replace or remove anyone's own copy.
//
//   npx electron-builder --win nsis --x64 --publish never
//   RB_ALLOW_INSTALL=1 node tests/packaged/windows-installer.mjs [--all-users]
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { root, describeApp, start, tempFolder, until, wait } from './app.mjs';

if (process.platform !== 'win32') throw new Error('Windows only');
if (process.env.RB_ALLOW_INSTALL !== '1') {
  throw new Error('This installs and uninstalls Recon Browser. Set RB_ALLOW_INSTALL=1 on a throwaway machine.');
}

const allUsers = process.argv.includes('--all-users');
const HIVE = allUsers ? 'HKLM' : 'HKCU';
const OTHER = allUsers ? 'HKCU' : 'HKLM';
const CLIENT = 'Software\\Clients\\StartMenuInternet\\ReconBrowser';
const CAPABILITIES = `${CLIENT}\\Capabilities`;

const reg = (...args) => spawnSync('reg', [...args, '/reg:64'], { encoding: 'utf8' });
/** A registry value as text, or null. `name` null means the key's default value. */
function value(key, name = null) {
  const out = reg('query', key, ...(name === null ? ['/ve'] : ['/v', name]));
  if (out.status !== 0) return null;
  const line = out.stdout.split(/\r?\n/).find(l => /\sREG_[A-Z_]+/.test(l));
  const match = line && /\sREG_[A-Z_]+(?:\s{4}(.*))?$/.exec(line);
  const text = match ? (match[1] || '') : null;
  // How reg.exe shows a key that exists but has no default value
  return name === null && text === '(value not set)' ? null : text;
}
const keyExists = (key) => reg('query', key).status === 0;

/** What decides the default programs. The installer must leave all of it alone. */
const defaults = () => JSON.stringify([
  ...['http', 'https'].map(p => value(`HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\${p}\\UserChoice`, 'ProgId')),
  ...['.htm', '.html'].map(e => value(`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\${e}\\UserChoice`, 'ProgId')),
  ...['HKCU', 'HKLM'].flatMap(h => ['.htm', '.html', 'http\\shell\\open\\command', 'https\\shell\\open\\command']
    .map(k => value(`${h}\\Software\\Classes\\${k}`)))
]);

// The file other Recon Towers apps read to list this one as installed. It is in the real App
// Data folder, which this test can't move, so it stops if one is already there.
const linkFile = path.join(process.env.APPDATA, 'Recon Towers', 'app-link', 'installed', 'recon-browser.json');
assert.equal(fs.existsSync(linkFile), false, `${linkFile} already exists. Stopping without touching it.`);
// The temporary folder is spelled the short way here (RUNNER~1) and Windows may answer with the long one
const spelledOut = (file) => { try { return fs.realpathSync.native(file).toLowerCase(); } catch { return file.toLowerCase(); } };
function installedFile(file = linkFile) {
  const info = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { ...info, launch: spelledOut(path.normalize(info.launch)) };
}

const registered = (hive) => value(`${hive}\\Software\\RegisteredApplications`, 'ReconBrowser');
for (const hive of ['HKCU', 'HKLM']) {
  assert.equal(registered(hive), null, `Recon Browser is already registered in ${hive}. Stopping without touching it.`);
  assert.equal(keyExists(`${hive}\\${CLIENT}`), false, `${hive}\\${CLIENT} already exists. Stopping.`);
}
const installedElsewhere = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'recon-browser'),
  process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Recon Browser')].filter(p => p && fs.existsSync(p));
assert.deepEqual(installedElsewhere, [], 'Recon Browser seems to be installed. Stopping without touching it.');

const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const installer = path.join(root, 'release', `ReconBrowser-${version}-Setup.exe`);
assert.ok(fs.existsSync(installer), `Build the installer first: ${installer}`);

const folder = path.join(tempFolder('installed'), 'ReconBrowser');
const exe = path.join(folder, 'Recon Browser.exe');
const uninstaller = path.join(folder, 'Uninstall Recon Browser.exe');
// A file type key that holds a value and nothing else, as another program might leave
// one. Cleaning up must not take it. Made only where there is no such key.
const CANARY = `${HIVE}\\Software\\Classes\\.htm`;
const ownCanary = !keyExists(CANARY);
if (ownCanary) assert.equal(reg('add', CANARY, '/ve', '/d', 'SomeOtherProgram.test', '/f').status, 0, 'could not add the test key');

const before = defaults();
// Keys for file types that were not there before must not be left behind
const typeKeys = () => ['HKCU', 'HKLM'].flatMap(h => ['.htm', '.html'].flatMap(e =>
  [`${h}\\Software\\Classes\\${e}`, `${h}\\Software\\Classes\\${e}\\OpenWithProgids`])).filter(keyExists);
const typeKeysBefore = typeKeys();

// GitHub's runners are Windows Server, which the installer turns away: stand in for a supported Windows
delete process.env.RECON_SYSTEM_CHECK;
process.env.RECON_TEST_WINDOWS_TYPE = 'Client';
process.env.RECON_TEST_WINDOWS_BUILD = '19045';

/** A silent install on a computer that isn't supported ends with 1633 and writes nothing. */
function refuses(standIn) {
  const out = spawnSync(installer, ['/S', allUsers ? '/allusers' : '/currentuser', `/D=${folder}`],
    { windowsVerbatimArguments: true, timeout: 300000, env: { ...process.env, ...standIn } });
  assert.equal(out.status, 1633, `the installer ended with ${out.status} ${out.error || ''}`);
  assert.equal(fs.existsSync(exe), false, 'the app was installed all the same');
  assert.equal(registered(HIVE), null, 'it was registered all the same');
}

function run(file, args) {
  // /D and _? must come last and unquoted, which is how NSIS reads them
  const out = spawnSync(file, args, { windowsVerbatimArguments: true, timeout: 300000 });
  assert.equal(out.status, 0, `${path.basename(file)} ${args.join(' ')} ended with ${out.status} ${out.error || ''}`);
}
const install = (...extra) => run(installer, ['/S', allUsers ? '/allusers' : '/currentuser', ...extra, `/D=${folder}`]);
const uninstall = () => run(uninstaller, ['/S', allUsers ? '/allusers' : '/currentuser', `_?=${folder}`]);

function checkRegistered() {
  const command = (type) => value(`${HIVE}\\Software\\Classes\\${type}\\shell\\open\\command`);
  assert.equal(registered(HIVE), CAPABILITIES);
  assert.equal(registered(OTHER), null, `nothing belongs in ${OTHER}`);
  assert.equal(value(`${HIVE}\\${CLIENT}`), 'Recon Browser');
  assert.equal(value(`${HIVE}\\${CAPABILITIES}`, 'ApplicationName'), 'Recon Browser');
  assert.equal(value(`${HIVE}\\${CLIENT}\\shell\\open\\command`), `"${exe}"`);
  for (const protocol of ['http', 'https']) {
    assert.equal(value(`${HIVE}\\${CAPABILITIES}\\URLAssociations`, protocol), 'ReconBrowserURL');
  }
  for (const extension of ['.htm', '.html']) {
    assert.equal(value(`${HIVE}\\${CAPABILITIES}\\FileAssociations`, extension), 'ReconBrowserHTML');
    assert.equal(value(`${HIVE}\\Software\\Classes\\${extension}\\OpenWithProgids`, 'ReconBrowserHTML'), '');
  }
  for (const type of ['ReconBrowserURL', 'ReconBrowserHTML']) {
    assert.equal(command(type), `"${exe}" -- "%1"`);
  }
  assert.equal(value(`${HIVE}\\Software\\Classes\\ReconBrowserURL`, 'URL Protocol'), '');
}

// What "Make Default" wrote up to 1.20.0, for someone who pressed it then
const OLD = ['http', 'https'].map(p => ({ protocol: p, key: `HKCU\\Software\\Classes\\${p}` }));
function oldDefaultKeys() {
  for (const { protocol, key } of OLD) {
    assert.equal(keyExists(`${key}\\shell`), false, `${key}\\shell is already there. Stopping.`);
    for (const args of [[key, '/ve', '/d', `URL:${protocol}`], [key, '/v', 'URL Protocol', '/d', ''],
      [`${key}\\shell\\open\\command`, '/ve', '/d', `"${exe}" "%1"`]]) {
      assert.equal(reg('add', ...args, '/f').status, 0, `could not write ${args[0]}`);
    }
  }
}

function checkRemoved() {
  assert.equal(fs.existsSync(linkFile), false, 'the installed file is still there');
  for (const hive of ['HKCU', 'HKLM']) {
    assert.equal(registered(hive), null, `${hive} is still registered`);
    for (const key of [CLIENT, 'Software\\Classes\\ReconBrowserURL', 'Software\\Classes\\ReconBrowserHTML']) {
      assert.equal(keyExists(`${hive}\\${key}`), false, `${hive}\\${key} is still there`);
    }
    for (const extension of ['.htm', '.html']) {
      assert.equal(value(`${hive}\\Software\\Classes\\${extension}\\OpenWithProgids`, 'ReconBrowserHTML'), null);
    }
  }
}

// The shortcuts, where this kind of install puts them
const menu = allUsers
  ? path.join(process.env.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Recon Browser.lnk')
  : path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Recon Browser.lnk');
const desktop = path.join(allUsers ? process.env.PUBLIC : process.env.USERPROFILE, 'Desktop', 'Recon Browser.lnk');
const pins = path.join(process.env.APPDATA, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');
// Stand-ins for taskbar pins: one of this app under another name, one of another program
const pin = path.join(pins, 'RB test pin.lnk');
const otherPin = path.join(pins, 'RB test other program.lnk');
const notepad = path.join(process.env.SystemRoot, 'System32', 'notepad.exe');
const ownIcon = () => path.join(folder, fs.readdirSync(folder).find(f => /^recon-browser-icon-[0-9a-f]+\.ico$/.test(f)) || 'no-icon-file');

function powershell(script, env) {
  const out = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; ${script}`],
    { encoding: 'utf8', env: { ...process.env, ...env }, timeout: 60000 });
  assert.equal(out.status, 0, out.stderr);
  return out.stdout;
}
// The temporary folder is spelled the short way here (RUNNER~1) and Windows may answer
// with the long one, so paths are compared spelled in full
const full = (file) => { try { return fs.realpathSync.native(file).toLowerCase(); } catch { return file.toLowerCase(); } };
const fullIcon = (location) => location.replace(/^(.*)(,-?\d+)$/, (_, file, index) => full(file) + index);
/** { target, icon, id } of a shortcut, paths spelled in full and lower case */
function shortcut(file) {
  const [target, icon, id] = powershell(
    "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:RB_LNK); $s.TargetPath; $s.IconLocation; " +
    "$f = (New-Object -ComObject Shell.Application).Namespace((Split-Path $env:RB_LNK)).ParseName((Split-Path $env:RB_LNK -Leaf)); " +
    "[string]$f.ExtendedProperty('System.AppUserModel.ID')", { RB_LNK: file }).split(/\r?\n/);
  return { target: full(target), icon: fullIcon(icon), id };
}
const setShortcut = (file, { target = null, icon }) => powershell(
  "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:RB_LNK); if ($env:RB_TARGET) { $s.TargetPath = $env:RB_TARGET }; $s.IconLocation = $env:RB_ICON; $s.Save()",
  { RB_LNK: file, RB_TARGET: target || '', RB_ICON: icon });
const APP_ID = 'com.neogentrics.reconbrowser';
const shows = (file, icon, what) => assert.equal(shortcut(file).icon, `${full(icon)},0`, what);

const seen = [];
const site = http.createServer((req, res) => {
  seen.push(req.url);
  res.setHeader('Content-Type', 'text/html');
  res.end('<title>From another program</title><p>ok</p>');
});
await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${site.address().port}`;

const step = async (name, work) => {
  await work();
  console.log(`ok   ${name}`);
};

let browser = null;
let installed = false;
let failed = false;
try {
  await step('turns away Windows before 10 22H2', () => refuses({ RECON_TEST_WINDOWS_BUILD: '19044' }));
  await step('turns away Windows Server', () => refuses({ RECON_TEST_WINDOWS_TYPE: 'Server' }));
  await step(`installs silently for ${allUsers ? 'all users' : 'this user'}`, () => {
    install();
    installed = true;
    assert.ok(fs.existsSync(exe), 'the app was not installed');
  });
  await step(`registers http, https, .htm and .html in ${HIVE}`, checkRegistered);
  await step('tells other Recon Towers apps that it is installed', () => {
    const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    assert.deepEqual(installedFile(), {
      id: 'recon-browser', name: 'Recon Browser', version, launch: spelledOut(exe), protocol: 1
    });
  });
  await step('leaves the default programs as they were', () => assert.equal(defaults(), before));

  await step('makes Start menu and desktop shortcuts that show the icon file', () => {
    for (const file of [menu, desktop]) {
      const made = shortcut(file);
      assert.equal(made.target, full(exe), file);
      shows(file, ownIcon(), file);
      assert.equal(made.id, APP_ID, `${file}: AppUserModelID`);
    }
  });

  // The registered command is "<exe>" -- "<address>". The test's own options go before "--".
  const app = describeApp(exe);
  const profile = tempFolder('installed-profile');
  const urls = (run) => run('[...tabs.values()].map(t => t.url)');
  // A launch while the browser is running, which hands over and exits. Started plainly,
  // so the running browser's debugging details are left where the test reads them.
  const launchAgain = (...args) => spawn(app.executable, [`--user-data-dir=${profile}`, ...args], { stdio: 'ignore' });

  await step('opens the address it is first started with, in place of the start tab', async () => {
    browser = start(app, { userData: profile, args: ['--', `${origin}/first-launch`] });
    const window = await browser.window();
    await until('the page', () => seen.includes('/first-launch'));
    await wait(1000);
    assert.deepEqual(await urls(window), [`${origin}/first-launch`]);
  });

  await step('the installed app writes the same file when it starts', () => {
    // In the App Link folder the test gave it, so the installer's file stays where it was
    assert.deepEqual(installedFile(path.join(browser.linkDir, 'installed', 'recon-browser.json')), installedFile());
  });

  await step('opens an address from a second launch as a tab in the same window', async () => {
    launchAgain('--', `${origin}/second-launch`);
    await until('the second page', () => seen.includes('/second-launch'));
    assert.equal((await browser.windows()).length, 1, 'no second window');
  });

  await step('opens an HTML file from a second launch', async () => {
    const file = path.join(tempFolder('page'), 'saved page.html');
    fs.writeFileSync(file, '<title>A file on disk</title>');
    launchAgain('--', file);
    const window = await browser.window();
    await until('the file', async () => (await urls(window)).includes(pathToFileURL(file).href));
  });

  await step('"Make Default" leaves the choice to Windows Settings and writes nothing', async () => {
    const window = await browser.window();
    assert.equal(await window(`ipcRenderer.invoke('default-browser:status')`), false, 'it says it is the default already');
    const result = await window(`ipcRenderer.invoke('default-browser:set')`);
    console.log(`     the button answered: ${result}`);
    assert.ok(['settings', 'failed'].includes(result), result);
    await wait(2000);
    assert.equal(defaults(), before);
  });

  await step('reads nothing after "--" as an option', async () => {
    const free = await new Promise(resolve => {
      const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
    });
    browser.kill();
    await browser.exited;
    // No debugging port of the test's own this time: only the one after "--"
    const child = spawn(exe, [`--user-data-dir=${tempFolder('after-dashes')}`, '--', `--remote-debugging-port=${free}`, `${origin}/after-dashes`], { stdio: 'ignore' });
    try {
      await wait(8000);
      const open = await new Promise(resolve => {
        const s = net.connect(free, '127.0.0.1');
        s.on('connect', () => { s.destroy(); resolve(true); });
        s.on('error', () => resolve(false));
      });
      assert.equal(open, false, 'an option after "--" was obeyed');
    } finally {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    }
  });

  await step('an update does not remove the installed file', () => {
    // What the old version's uninstaller does on the way to an update, without the install after it
    const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    fs.writeFileSync(linkFile, fs.readFileSync(linkFile, 'utf8').replace(version, 'marker'));
    // As the installer runs it: a copy of the uninstaller, which can't be inside the folder it clears
    const copy = path.join(tempFolder('old-uninstaller'), 'old-uninstaller.exe');
    fs.copyFileSync(uninstaller, copy);
    run(copy, ['/S', '/KEEP_APP_DATA', allUsers ? '/allusers' : '/currentuser', '--updated', `_?=${folder}`]);
    assert.equal(JSON.parse(fs.readFileSync(linkFile, 'utf8')).version, 'marker', 'an update took the installed file away');
    install();
    assert.equal(installedFile().version, version, 'installing again did not write it');
  });

  await step('keeps the registration through an update', () => {
    install('--updated');
    checkRegistered();
    assert.equal(defaults(), before);
  });

  await step('an update gives existing shortcuts and the taskbar pin the icon, keeping their ID', () => {
    // As an earlier version left them: the icon taken from the program itself
    setShortcut(menu, { icon: `${exe},0` });
    assert.equal(shortcut(menu).id, APP_ID, 'preparing the test lost the ID');
    fs.mkdirSync(pins, { recursive: true });
    fs.copyFileSync(menu, pin);
    setShortcut(otherPin, { target: notepad, icon: `${notepad},0` });
    fs.rmSync(desktop);
    install('--updated');
    for (const file of [menu, pin]) {
      shows(file, ownIcon(), file);
      assert.equal(shortcut(file).target, full(exe), file);
      assert.equal(shortcut(file).id, APP_ID, `${file}: AppUserModelID`);
    }
    shows(otherPin, notepad, 'another program’s pin was changed');
    assert.equal(fs.existsSync(desktop), false, 'a deleted desktop shortcut came back');
  });

  await step('an update leaves an icon the person chose', () => {
    setShortcut(menu, { icon: `${notepad},0` });
    install('--updated');
    shows(menu, notepad);
  });

  await step('removes everything it registered on uninstall, and changes no default', () => {
    oldDefaultKeys();
    uninstall();
    installed = false;
    checkRemoved();
    assert.equal(fs.existsSync(menu), false, 'the Start menu shortcut is still there');
    assert.equal(fs.existsSync(folder) && fs.readdirSync(folder).some(f => f.endsWith('.ico')), false, 'the icon file is still there');
    assert.equal(defaults(), before);
    assert.deepEqual(typeKeys(), typeKeysBefore, 'no key made for the installation is left behind');
    if (ownCanary) assert.equal(value(CANARY), 'SomeOtherProgram.test', 'a key holding another program’s value was removed');
  });
} catch (err) {
  failed = true;
  console.error(`FAIL ${err.stack || err.message}`);
  if (browser) console.error(browser.output().slice(-2000));
} finally {
  browser?.kill();
  site.close();
  fs.rmSync(linkFile, { force: true });
  if (installed && fs.existsSync(uninstaller)) {
    try { uninstall(); } catch (err) { console.error(`Cleanup failed: ${err.message}`); }
  }
  if (ownCanary) reg('delete', CANARY, '/f');
  for (const file of [pin, otherPin]) fs.rmSync(file, { force: true });
}
console.log(failed ? '\nFAILED' : '\nAll installer checks passed');
process.exit(failed ? 1 : 0);
