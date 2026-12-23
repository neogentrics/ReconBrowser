import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-sync-'));
// The window's channels are answered in index.js and in the modules that register their own (the voices).
const main = read('src/main/index.js') + read('src/main/voice-service.js');
const renderer = read('src/renderer/renderer.js');

// The real modules, with a stand-in for Electron
const load = Module._load;
let SyncManager, PasswordVault, HistoryManager;
let userData = dir;
before(() => {
  Module._load = function (request, ...rest) {
    return request === 'electron'
      ? { app: { getPath: () => userData, getVersion: () => '1.10.1' }, safeStorage: { isEncryptionAvailable: () => false } }
      : load.call(this, request, ...rest);
  };
  ({ SyncManager } = require('../src/main/sync.js'));
  ({ PasswordVault } = require('../src/main/vault.js'));
  ({ HistoryManager } = require('../src/main/history.js'));
});
after(() => {
  Module._load = load;
  fs.rmSync(dir, { recursive: true, force: true });
});
const fresh = () => (userData = fs.mkdtempSync(path.join(dir, 'profile-')));

const PASS = 'correct-horse';
const login = (name, over = {}) => ({ id: `v_${name}`, domain: `${name}.example`, username: name, password: `${name}-pw`, updatedAt: 100, ...over });
const visit = (name, timestamp) => ({ id: `h_${name}`, url: `https://${name}.example/`, title: name, timestamp });
const everything = (name) => ({
  bookmarks: [{ url: `https://${name}.example/`, title: name }],
  vault: [login(name)],
  history: [visit(name, 1000)],
  settings: { theme: 'sepia', aspect: null, engine: undefined }
});

/** One device with its own settings, sharing one sync folder. */
function device(folder, options = {}) {
  const sync = new SyncManager(path.join(fresh(), 'sync.json'));
  sync.saveConfig({ syncFolderPath: folder, ...options });
  return sync;
}
const syncFolder = () => fs.mkdtempSync(path.join(dir, 'shared-'));
const stored = (folder) => fs.readFileSync(path.join(folder, '.recon_sync/sync_payload.enc'), 'utf8');
const contents = (folder) => new SyncManager(path.join(dir, 'x.json')).decryptPayload(JSON.parse(stored(folder)), PASS).data;

describe('Issue #33: every request from the window is answered', () => {
  it('has a handler in the main process for each channel the window calls', () => {
    const invoked = [...renderer.matchAll(/ipcRenderer\.invoke\(\s*'([^']+)'/g)].map(m => m[1]);
    assert.ok(invoked.includes('history:get-all'));
    for (const channel of new Set(invoked)) {
      assert.ok(main.includes(`ipcMain.handle('${channel}'`), channel);
    }
    const sent = [...renderer.matchAll(/ipcRenderer\.send\(\s*'([^']+)'/g)].map(m => m[1]);
    for (const channel of new Set(sent)) assert.ok(main.includes(`ipcMain.on('${channel}'`), channel);
  });
});

describe('Issue #33: folder sync never destroys data', () => {
  it('leaves the folder untouched when the passphrase is wrong', () => {
    const folder = syncFolder();
    device(folder).executeFolderSync(PASS, everything('first'));
    const before = stored(folder);
    assert.throws(() => device(folder).executeFolderSync('a-typo-here', everything('second')), /Nothing was changed/);
    assert.equal(stored(folder), before);
  });

  it('also stops at a damaged file, with or without the manifest', () => {
    const folder = syncFolder();
    device(folder).executeFolderSync(PASS, everything('first'));
    fs.rmSync(path.join(folder, '.recon_sync/sync_manifest.json'));
    assert.throws(() => device(folder).executeFolderSync('a-typo-here', everything('second')), /Nothing was changed/);
    fs.writeFileSync(path.join(folder, '.recon_sync/sync_payload.enc'), '{ half a fi');
    assert.throws(() => device(folder).executeFolderSync(PASS, everything('second')), /Nothing was changed/);
    assert.equal(stored(folder), '{ half a fi');
  });

  it('refuses a short passphrase', () => {
    assert.throws(() => device(syncFolder()).executeFolderSync('abc', everything('a')), /at least 6/);
  });

  it('brings two devices together', () => {
    const folder = syncFolder();
    const a = device(folder, { syncHistory: true });
    a.executeFolderSync(PASS, everything('a'));
    const { mergedData } = device(folder, { syncHistory: true }).executeFolderSync(PASS, everything('b'));
    for (const kind of ['bookmarks', 'vault', 'history']) assert.equal(mergedData[kind].length, 2, kind);
  });

  it('neither sends nor takes history unless it is ticked', () => {
    const folder = syncFolder();
    const first = device(folder).executeFolderSync(PASS, everything('a'));
    assert.equal(first.mergedData.history, undefined);
    assert.deepEqual(contents(folder).history, []);
  });

  it('keeps what is in the folder when a category is unticked, without sending or taking it', () => {
    const folder = syncFolder();
    device(folder).executeFolderSync(PASS, everything('a'));
    const result = device(folder, { syncVault: false, syncBookmarks: false, syncSettings: false })
      .executeFolderSync(PASS, everything('b'));
    assert.deepEqual(result.mergedData, {});
    assert.deepEqual(contents(folder).vault.map(l => l.username), ['a']);
    assert.deepEqual(contents(folder).bookmarks.map(b => b.title), ['a']);
  });

  it('lets a setting this device never made come from the folder', () => {
    const merged = new SyncManager(path.join(dir, 'y.json')).mergeData(
      { settings: { theme: 'red', aspect: null } }, { settings: { theme: 'sepia', aspect: 'glass' } });
    assert.deepEqual(merged.settings, { theme: 'red', aspect: 'glass' });
  });
});

describe('Issue #33: backup and restore', () => {
  it('returns everything that was backed up, and says plainly when it cannot', () => {
    const sync = new SyncManager(path.join(dir, 'z.json'));
    const file = path.join(dir, 'a.reconbackup');
    sync.createBackup(file, PASS, everything('a'));
    assert.deepEqual(sync.restoreBackup(file, PASS).vault, [login('a')]);
    assert.throws(() => sync.restoreBackup(file, 'a-typo-here'), /Check the passphrase\. Nothing was changed/);
  });

  it('adds logins without removing any, keeping the newer password', () => {
    fresh();
    const vault = new PasswordVault();
    vault.mergeIn([login('keep', { updatedAt: 500 }), login('shared', { password: 'old', updatedAt: 100 })]);
    const result = vault.mergeIn([
      login('keep', { password: 'stale', updatedAt: 100 }),
      login('shared', { domain: 'www.SHARED.example', password: 'newer', updatedAt: 900 }),
      login('new', { id: 'v_keep' }),
      { domain: 'incomplete.example' }
    ]);
    assert.deepEqual(result, { added: 1, updated: 1 });
    const byName = Object.fromEntries(new PasswordVault().getAll().map(l => [l.username, l]));
    assert.equal(byName.keep.password, 'keep-pw');
    assert.equal(byName.shared.password, 'newer');
    assert.equal(byName.shared.updatedAt, 900);
    assert.notEqual(byName.new.id, byName.keep.id);
  });

  it('will not write over a vault or history it cannot read', () => {
    const where = fresh();
    fs.writeFileSync(path.join(where, 'recon_vault.enc'), 'not readable');
    fs.writeFileSync(path.join(where, 'recon_history.json'), 'not readable');
    assert.throws(() => new PasswordVault().mergeIn([login('a')]), /could not be read/);
    assert.throws(() => new HistoryManager().merge([visit('a', 1)]), /could not be read/);
    assert.equal(fs.readFileSync(path.join(where, 'recon_vault.enc'), 'utf8'), 'not readable');
    assert.equal(fs.readFileSync(path.join(where, 'recon_history.json'), 'utf8'), 'not readable');
  });

  it('adds history once, newest first, leaving out what history never keeps', () => {
    fresh();
    const history = new HistoryManager();
    history.merge([visit('old', 1000)]);
    const incoming = [visit('old', 1000), visit('new', 2000), { url: 'about:blank', timestamp: 3 }, { url: 'https://x.example/' }];
    assert.deepEqual(history.merge(incoming), { added: 1 });
    assert.deepEqual(history.merge(incoming), { added: 0 });
    assert.deepEqual(new HistoryManager().getAll().map(v => v.title), ['new', 'old']);
  });

  it('puts logins and history back in the main process, and never removes bookmarks', () => {
    for (const channel of ['sync:execute-now', 'sync:restore-backup']) {
      const handler = main.slice(main.indexOf(`ipcMain.handle('${channel}'`));
      assert.match(handler.slice(0, handler.indexOf('\n});')), /takeIn\(/, channel);
    }
    assert.match(main, /vault\.mergeIn\(data\.vault\)[\s\S]{0,80}historyManager\.merge\(data\.history\)/);
    assert.doesNotMatch(renderer, /saveBookmarks\((res\.mergedData\.bookmarks|d\.bookmarks)\)/);
    assert.match(renderer, /await saveSyncSettings\(\);[^\n]*\n\s*showToast\('🔄/);
  });
});
