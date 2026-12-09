// The file that tells other Recon Towers apps "Recon Browser is installed here", so their
// apps panels show it and can start it. What the Windows installer does with it is checked
// in tests/packaged/windows-installer.mjs; the packaged app writing it, in launch.mjs.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchPathFor, recordInstalled, writeInstalled } from '../src/main/installed-file.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rb-installed-'));
const exe = path.resolve('/opt/Recon Browser/recon-browser');
const packaged = (version = '1.2.3') => ({ isPackaged: true, getVersion: () => version });

describe('the installed file', () => {
  it('has what the other apps read, in the file the apps panel looks for', () => {
    const shared = temp();
    assert.equal(recordInstalled({ app: packaged(), shared, execPath: exe, env: {}, platform: 'linux' }), true);
    const file = path.join(shared, 'installed', 'recon-browser.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
      id: 'recon-browser', name: 'Recon Browser', version: '1.2.3', launch: exe, protocol: 1
    });
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['recon-browser.json'], 'no temporary file is left');
  });

  it('is left untouched by a second start, and follows an update', () => {
    const shared = temp();
    const file = path.join(shared, 'installed', 'recon-browser.json');
    const options = { shared, execPath: exe, env: {}, platform: 'linux' };
    recordInstalled({ app: packaged('1.0.0'), ...options });
    const old = new Date(2020, 0, 1);
    fs.utimesSync(file, old, old);
    recordInstalled({ app: packaged('1.0.0'), ...options });
    assert.equal(fs.statSync(file).mtimeMs, old.getTime());
    recordInstalled({ app: packaged('1.1.0'), ...options });
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).version, '1.1.0');
  });

  it('is not written for a run from the source, which has no program to start', () => {
    const shared = temp();
    assert.equal(recordInstalled({ app: { isPackaged: false, getVersion: () => '1.0.0' }, shared, execPath: exe }), false);
    assert.equal(fs.existsSync(path.join(shared, 'installed')), false);
  });

  it('never stops the browser starting', () => {
    const shared = temp();
    fs.writeFileSync(path.join(shared, 'installed'), 'a file where the folder should be');
    assert.equal(recordInstalled({ app: packaged(), shared, execPath: exe, env: {}, platform: 'linux' }), false);
  });

  it('names what starts each kind of copy', () => {
    assert.equal(launchPathFor({ execPath: 'C:\\Apps\\Recon Browser.exe', env: {}, platform: 'win32' }), 'C:\\Apps\\Recon Browser.exe');
    assert.equal(launchPathFor({ execPath: 'C:\\Temp\\x\\Recon Browser.exe', env: { PORTABLE_EXECUTABLE_FILE: 'D:\\ReconBrowser-1.0.0-Portable.exe' }, platform: 'win32' }),
      'D:\\ReconBrowser-1.0.0-Portable.exe');
    assert.equal(launchPathFor({ execPath: '/tmp/.mount_x/recon-browser', env: { APPIMAGE: '/home/a/ReconBrowser.AppImage' }, platform: 'linux' }), '/home/a/ReconBrowser.AppImage');
    assert.equal(launchPathFor({ execPath: '/opt/Recon Browser/recon-browser', env: {}, platform: 'linux' }), '/opt/Recon Browser/recon-browser');
    assert.equal(launchPathFor({ execPath: '/Applications/Recon Browser.app/Contents/MacOS/Recon Browser', env: {}, platform: 'darwin' }), '/Applications/Recon Browser.app');
    // A portable variable means nothing off Windows, and an AppImage one nothing on a Mac
    assert.equal(launchPathFor({ execPath: exe, env: { PORTABLE_EXECUTABLE_FILE: 'D:\\x.exe', APPIMAGE: '/y' }, platform: 'darwin' }), exe);
  });

  it('writes only a path another app would accept', () => {
    const shared = temp();
    assert.equal(writeInstalled(shared, { version: '1', launch: 'recon-browser' }), false, 'relative');
    assert.equal(writeInstalled(shared, { version: '1', launch: exe + 'x'.repeat(1100) }), false, 'too long');
    assert.equal(writeInstalled(shared, { version: '1', launch: 'C:\\Apps\\recon-browser' }, { platform: 'win32' }), false, 'a Windows path must end in .exe');
    assert.equal(fs.existsSync(path.join(shared, 'installed')), false);
  });

  it('is written at each start, after App Link is set up', () => {
    const index = read('src/main/index.js');
    assert.match(index, /await initAppLink\(\);\n\s*\/\/[^\n]*\n\s*recordInstalled\(\{ app, shared: sharedFolder\(\{ home: app\.getPath\('home'\) \}\) \}\);/);
  });

  it('is written and removed by the Windows installer, but not removed by an update', () => {
    const script = read('build/installer.nsh');
    const macro = (name) => new RegExp(`!macro ${name}\\n([\\s\\S]*?)\\n!macroend`).exec(script)?.[1] ?? '';
    assert.match(macro('customInstall'), /!insertmacro rbWriteInstalledFile/);
    const uninstall = macro('customUnInstall');
    const deleted = uninstall.indexOf('Delete "$APPDATA\\${RB_LINK_FILE}"');
    assert.ok(deleted > 0, 'the uninstaller removes the file');
    assert.ok(uninstall.lastIndexOf('${ifNot} ${isUpdated}', deleted) >= 0, 'only when not updating');
    assert.ok(uninstall.indexOf('${endIf}', uninstall.lastIndexOf('${ifNot} ${isUpdated}', deleted)) > deleted, 'inside that block');
  });
});
