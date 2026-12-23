import { describe, it, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { DownloadManager, freePath, isRisky } = require('../src/main/downloads.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-downloads-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));

function fakeItem(name, { url = `https://files.example/${name}`, total = 1000 } = {}) {
  const item = new EventEmitter();
  Object.assign(item, {
    received: 0, paused: false, savePath: '', dialog: null,
    getFilename: () => name, getURL: () => url, getTotalBytes: () => total,
    getReceivedBytes: () => item.received, getSavePath: () => item.savePath,
    setSavePath: (p) => { item.savePath = p; }, setSaveDialogOptions: (o) => { item.dialog = o; },
    isPaused: () => item.paused, canResume: () => true,
    pause: () => { item.paused = true; }, resume: () => { item.paused = false; },
    cancel: () => item.emit('done', {}, 'cancelled')
  });
  return item;
}
function fakeSession(persistent = true) {
  const ses = new EventEmitter();
  ses.isPersistent = () => persistent;
  ses.asked = [];
  ses.downloadURL = (url) => ses.asked.push(url);
  return ses;
}

describe('Downloads', () => {
  let dir, folder, clock, manager, ses, opened;
  const make = (extra = {}) => new DownloadManager({
    dir, systemFolder: () => folder, now: () => clock,
    shell: { openPath: async (p) => { opened.push(p); return ''; }, showItemInFolder: (p) => opened.push(p) },
    ...extra
  });
  const start = (name, options, session = ses, contents = { id: 7 }) => {
    const item = fakeItem(name, options);
    session.emit('will-download', {}, item, contents);
    return item;
  };
  const finish = (item, state = 'completed') => {
    if (state === 'completed' && item.savePath) fs.writeFileSync(item.savePath, 'x');
    item.emit('done', {}, state);
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(root, 'profile-'));
    folder = fs.mkdtempSync(path.join(root, 'files-'));
    clock = 1000;
    opened = [];
    manager = make();
    ses = fakeSession();
    manager.attach(ses);
  });

  it('saves into the system Downloads folder, or the folder chosen', () => {
    assert.equal(start('a.txt').savePath, path.join(folder, 'a.txt'));
    const chosen = fs.mkdtempSync(path.join(root, 'chosen-'));
    manager.setSettings({ folder: chosen });
    assert.equal(start('b.txt').savePath, path.join(chosen, 'b.txt'));
    manager.setSettings({ folder: null });
    assert.equal(start('c.txt').savePath, path.join(folder, 'c.txt'));
  });

  it('opens the save dialog when asked to ask', () => {
    manager.setSettings({ ask: true });
    const item = start('a.txt');
    assert.equal(item.savePath, '');
    assert.deepEqual(item.dialog, { defaultPath: path.join(folder, 'a.txt') });
  });

  it('never writes over a file that is there, or one still arriving', () => {
    fs.writeFileSync(path.join(folder, 'a.txt'), 'mine');
    assert.equal(start('a.txt').savePath, path.join(folder, 'a (1).txt'));
    assert.equal(start('a.txt').savePath, path.join(folder, 'a (2).txt'));
    assert.equal(fs.readFileSync(path.join(folder, 'a.txt'), 'utf8'), 'mine');
  });

  it('keeps a name from climbing out of the folder', () => {
    assert.equal(freePath(folder, '../../evil.txt'), path.join(folder, 'evil.txt'));
    assert.equal(freePath(folder, '..'), path.join(folder, 'download'));
  });

  it('reports progress and speed', () => {
    const item = start('big.bin', { total: 8 * 1024 ** 3 });
    clock += 1000;
    item.received = 5 * 1024 ** 2;
    item.emit('updated', {}, 'progressing');
    const [row] = manager.list();
    assert.equal(row.state, 'progressing');
    assert.equal(row.total, 8 * 1024 ** 3);
    assert.equal(row.received, 5 * 1024 ** 2);
    assert.equal(row.speed, 5 * 1024 ** 2);
  });

  it('pauses and resumes', async () => {
    const item = start('a.bin');
    const { id } = manager.list()[0];
    assert.ok(await manager.act('pause', id));
    assert.equal(item.paused, true);
    assert.equal(manager.list()[0].state, 'paused');
    assert.ok(await manager.act('resume', id));
    assert.equal(item.paused, false);
  });

  it('cancels, and a cancelled download is not waiting to be seen', async () => {
    start('a.bin');
    assert.ok(await manager.act('cancel', manager.list()[0].id));
    assert.equal(manager.list()[0].state, 'cancelled');
    assert.equal(manager.list()[0].seen, true);
  });

  it('a failure is unseen, and retries through the same session', async () => {
    finish(start('a.bin'), 'interrupted');
    const [row] = manager.list();
    assert.equal(row.state, 'interrupted');
    assert.equal(row.seen, false);
    assert.equal(row.canRetry, true);
    assert.ok(await manager.act('retry', row.id));
    assert.deepEqual(ses.asked, ['https://files.example/a.bin']);
  });

  it('a finished download is unseen until the list is looked at', async () => {
    finish(start('a.txt'));
    assert.equal(manager.list()[0].seen, false);
    await manager.act('seen');
    assert.equal(manager.list()[0].seen, true);
  });

  it('looking at the list does not mark a running one as seen', async () => {
    const item = start('a.txt');
    await manager.act('seen');
    finish(item);
    assert.equal(manager.list()[0].seen, false);
  });

  it('handles many at once', () => {
    const items = Array.from({ length: 60 }, () => start('photo.jpg'));
    assert.equal(new Set(items.map(i => i.savePath)).size, 60);
    items.forEach(i => finish(i));
    assert.equal(manager.list().filter(r => r.state === 'completed').length, 60);
  });

  it('knows which files can run', () => {
    for (const name of ['a.exe', 'a.MSI', 'a.bat', 'a.ps1', 'a.scr', 'a.js', 'a.vbs', 'a.jar', 'a.dmg', 'a.pkg', 'invoice.pdf.exe', 'a.exe.']) assert.ok(isRisky(name), name);
    for (const name of ['a.pdf', 'a.txt', 'a.jpg', 'exe']) assert.ok(!isRisky(name), name);
  });

  it('will not open a program until the person says Keep', async () => {
    finish(start('setup.exe'));
    const { id, needsKeep } = manager.list()[0];
    assert.equal(needsKeep, true);
    assert.equal(await manager.act('open', id), false);
    assert.deepEqual(opened, []);
    assert.ok(await manager.act('keep', id));
    assert.ok(await manager.act('open', id));
    assert.deepEqual(opened, [path.join(folder, 'setup.exe')]);
  });

  it('opens nothing by itself', () => {
    finish(start('a.txt'));
    finish(start('setup.exe'));
    assert.deepEqual(opened, []);
  });

  it('Delete removes the file and the row', async () => {
    finish(start('setup.exe'));
    assert.ok(await manager.act('delete', manager.list()[0].id));
    assert.equal(fs.existsSync(path.join(folder, 'setup.exe')), false);
    assert.deepEqual(manager.list(), []);
  });

  it('marks a file from a listed site, whatever its type', async () => {
    manager = make({ unsafe: (host) => host === 'bad.example' });
    ses = fakeSession();
    manager.attach(ses);
    finish(start('notes.txt', { url: 'https://bad.example/notes.txt' }));
    assert.equal(manager.list()[0].unsafe, true);
    assert.equal(await manager.act('open', manager.list()[0].id), false);
  });

  it('a private tab’s downloads leave the list with the tab, and are never written down', () => {
    const secret = fakeSession(false);
    manager.attach(secret);
    finish(start('secret.txt', {}, secret, { id: 99 }));
    finish(start('plain.txt'));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'recon_downloads.json'), 'utf8')).map(r => r.name), ['plain.txt']);
    manager.forget(99);
    assert.deepEqual(manager.list().map(r => r.name), ['plain.txt']);
    assert.ok(fs.existsSync(path.join(folder, 'secret.txt')), 'the file itself stays');
  });

  it('remembers finished downloads between launches, unless history is off', () => {
    finish(start('a.txt'));
    assert.deepEqual(make().list().map(r => r.name), ['a.txt']);
    manager.remembers = () => false;
    manager.persist();
    assert.deepEqual(make().list(), []);
  });

  it('Clear list leaves what is still running', async () => {
    finish(start('a.txt'));
    start('b.txt');
    await manager.act('clear');
    assert.deepEqual(manager.list().map(r => r.name), ['b.txt']);
  });
});

describe('Downloads tab', () => {
  it('draws its rows with the same code as the toolbar panel', () => {
    // The page may run one script, matched by hash, so the shared code is inside it
    const read = (name) => fs.readFileSync(new URL(`../src/renderer/${name}`, import.meta.url), 'utf8');
    assert.ok(read('downloads.html').includes(read('download-rows.js')), 'copy download-rows.js into downloads.html again');
  });
});
