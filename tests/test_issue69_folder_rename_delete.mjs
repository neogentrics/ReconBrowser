import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const history = require('../src/renderer/folder-history.js');
const { folderOf, newFolderName, keepFolders } = require('../src/renderer/bookmark-folders.js');
const { SyncManager } = require('../src/main/sync.js');
const { menuTemplate } = require('../src/main/context-menus.js');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-folders-'));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

let clock = 1000;
const at = () => ({ now: (clock += 1000) });
const bm = (name, folder, extra = {}) => ({ id: `bm_${name}`, title: name, url: `https://${name}.example/`, folder, createdAt: 1, ...extra });
const state = (bookmarks = [], folders = []) => ({ bookmarks, folders, order: [], changes: [] });
const names = (s) => history.listFolders(s.folders, s.bookmarks, s.order);
const where = (s) => Object.fromEntries(s.bookmarks.map(b => [b.title, folderOf(b)]));
const ok = (result) => {
  assert.equal(result.problem, undefined, result.problem);
  return result.state;
};
const rename = (s, from, to) => ok(history.renameFolder(s, from, to, at()));
const remove = (s, name) => ok(history.deleteFolder(s, name, at()));
function create(s, typed) {
  const { name } = newFolderName(typed, names(s));
  return { ...s, folders: [...s.folders, name], changes: history.joinChanges(s.changes, [history.newChange('create', name, at())]) };
}

const start = () => state(
  [bm('one', 'Work'), bm('two', 'Reading'), bm('three', 'Work'), bm('four', 'Favorites'), { ...bm('five'), folder: undefined }],
  ['Work', 'Reading', 'Empty']
);

describe('#69: rename', () => {
  it('moves every bookmark in the folder to the new name, and nothing else', () => {
    const before = start();
    const copy = structuredClone(before);
    const next = rename(before, 'Work', '  Job  ');
    assert.deepEqual(where(next), { one: 'Job', two: 'Reading', three: 'Job', four: 'Favorites', five: 'Favorites' });
    assert.deepEqual(next.bookmarks.map(b => b.title), copy.bookmarks.map(b => b.title), 'same order');
    for (const i of [1, 3, 4]) assert.equal(next.bookmarks[i], before.bookmarks[i], 'untouched bookmarks are the same objects');
    assert.deepEqual(before, copy, 'what was passed in is not changed');
    assert.deepEqual(next.folders, ['Job', 'Reading', 'Empty']);
  });

  it('keeps the folder where it was in the list, and the others where they were', () => {
    const before = start();
    assert.deepEqual(names(before), ['Empty', 'Favorites', 'Reading', 'Work']);
    assert.deepEqual(names(rename(before, 'Work', 'Aardvark')), ['Empty', 'Favorites', 'Reading', 'Aardvark']);
    const twice = rename(rename(before, 'Empty', 'Zebra'), 'Zebra', 'Mango');
    assert.deepEqual(names(twice), ['Mango', 'Favorites', 'Reading', 'Work']);
    assert.deepEqual(names(create(twice, 'Garden')).filter(n => n !== 'Garden'), names(twice), 'a new folder moves none');
  });

  it('leaves the list A to Z, as before, until a folder is renamed', () => {
    assert.deepEqual(history.inOrder(['b', 'C', 'a'], []), ['a', 'b', 'C']);
    assert.deepEqual(names(remove(start(), 'Reading')), ['Empty', 'Favorites', 'Work']);
    assert.deepEqual(remove(start(), 'Reading').order, []);
  });

  it('refuses a name in use in any case, “all”, Favorites and nothing', () => {
    for (const [typed, why] of [
      ['reading', /already exists/], ['EMPTY', /already exists/], ['favorites', /already exists/],
      ['all', /can’t be called/], [' All ', /can’t be called/], ['   ', /needs a name/]
    ]) {
      assert.match(history.renameFolder(start(), 'Work', typed).problem, why, typed);
    }
    // Favorites is taken even before any bookmark is in it
    assert.match(history.renameFolder(state([], ['Work']), 'Work', 'FAVORITES').problem, /already exists/);
  });

  it('allows a change of capitals only, and does nothing for the same name', () => {
    assert.deepEqual(where(rename(start(), 'Work', 'WORK')).one, 'WORK');
    const same = history.renameFolder(start(), 'Work', 'Work');
    assert.equal(same.changed, false);
    assert.deepEqual(same.state, start());
  });

  it('never renames or deletes Favorites, or a folder that has gone', () => {
    for (const act of [() => history.renameFolder(start(), 'Favorites', 'Other'), () => history.deleteFolder(start(), 'Favorites')]) {
      assert.match(act().problem, /default folder/);
    }
    assert.match(history.renameFolder(start(), 'Nowhere', 'x').problem, /no longer there/);
    assert.match(history.deleteFolder(start(), 'Nowhere').problem, /no longer there/);
  });
});

describe('#69: delete', () => {
  it('keeps every bookmark, in order, and moves the folder’s to Favorites', () => {
    const before = start();
    const result = history.deleteFolder(before, 'Work', at());
    assert.equal(result.moved, 2);
    assert.deepEqual(where(result.state), { one: 'Favorites', two: 'Reading', three: 'Favorites', four: 'Favorites', five: 'Favorites' });
    assert.deepEqual(result.state.bookmarks.map(b => b.url), before.bookmarks.map(b => b.url));
    assert.deepEqual(names(result.state), ['Empty', 'Favorites', 'Reading']);
  });

  it('simply removes an empty folder', () => {
    const before = start();
    const result = history.deleteFolder(before, 'Empty', at());
    assert.equal(result.moved, 0);
    assert.deepEqual(result.state.bookmarks, before.bookmarks);
    assert.deepEqual(result.state.folders, ['Work', 'Reading']);
  });

  it('asks first, saying exactly what will happen', () => {
    assert.deepEqual(history.deleteQuestion('Work', 3), {
      title: 'Delete the folder “Work”?', message: 'The 3 bookmarks in it are not deleted. They move to Favorites.'
    });
    assert.equal(history.deleteQuestion('Work', 1).message, 'The 1 bookmark in it is not deleted. It moves to Favorites.');
    assert.equal(history.deleteQuestion('Empty', 0).message, 'This folder is empty. It will be removed.');
  });

  it('keeps no addresses in the record of changes', () => {
    assert.doesNotMatch(JSON.stringify(remove(start(), 'Work').changes), /https?:|\.example/);
  });
});

/** A shared folder without the encryption, for the many runs below. */
function plainFolder() {
  const sync = new SyncManager(path.join(scratch, 'plain.json'));
  let held = null;
  return (local) => {
    const merged = sync.mergeData(JSON.parse(JSON.stringify(local)), held);
    held = JSON.parse(JSON.stringify(merged));
    return { mergedData: merged };
  };
}

/** The real, encrypted sync through a folder. */
function encryptedFolder(folder) {
  const sync = new SyncManager(path.join(fs.mkdtempSync(path.join(scratch, 'cfg-')), 'sync.json'));
  sync.config.syncFolderPath = folder;
  return (local) => sync.executeFolderSync('a long passphrase', local);
}

/** A computer: its window's bookmarks, synced the way the app does it. */
function computer(exchange, initial = state()) {
  const self = {
    s: structuredClone(initial),
    sync() {
      const s = self.s;
      const result = exchange({
        bookmarks: s.bookmarks, bookmarkFolders: s.folders, bookmarkFolderOrder: s.order, bookmarkFolderChanges: s.changes,
        bookmarkFoldersSynced: s.synced || []
      });
      const data = JSON.parse(JSON.stringify(result.mergedData));
      self.s = history.takeIn(self.s, {
        bookmarks: data.bookmarks, folders: data.bookmarkFolders, order: data.bookmarkFolderOrder, changes: data.bookmarkFolderChanges
      }, { mode: 'sync', ...at() }).state;
    }
  };
  return self;
}

/** Two computers that already share the same bookmarks. */
function pair({ encrypted = true } = {}) {
  const folder = encrypted ? fs.mkdtempSync(path.join(scratch, 'shared-')) : null;
  const shared = encrypted ? null : plainFolder();
  const connect = () => (encrypted ? encryptedFolder(folder) : shared);
  const a = computer(connect(), start());
  const b = computer(connect());
  a.sync();
  b.sync();
  return { a, b };
}
const rounds = (...computers) => { for (let i = 0; i < 3; i++) for (const c of computers) c.sync(); };
const same = (a, b) => {
  const view = (c) => ({ where: Object.entries(where(c.s)).sort(), folders: names(c.s).slice().sort() });
  assert.deepEqual(view(a), view(b));
};

describe('#69: folder sync carries renames and deletions', () => {
  it('renames on the other computer too, with no old folder left behind on either', () => {
    const { a, b } = pair();
    a.s = rename(a.s, 'Work', 'Job');
    rounds(a, b);
    same(a, b);
    assert.deepEqual(where(b.s), { one: 'Job', two: 'Reading', three: 'Job', four: 'Favorites', five: 'Favorites' });
    assert.ok(!names(a.s).includes('Work') && !names(b.s).includes('Work'));
    assert.deepEqual(b.s.bookmarks.map(x => x.title), ['one', 'two', 'three', 'four', 'five']);
  });

  it('deletes on the other computer too, keeping the bookmarks, full folder or empty', () => {
    const { a, b } = pair();
    a.s = remove(remove(a.s, 'Work'), 'Empty');
    rounds(a, b);
    same(a, b);
    assert.deepEqual(names(b.s), ['Favorites', 'Reading']);
    assert.equal(b.s.bookmarks.length, 5);
  });

  it('does not bring a deleted folder back from the computer that still had it', () => {
    const { a, b } = pair();
    a.s = remove(a.s, 'Work');
    a.sync();
    // The other computer hasn't heard yet, and adds to the folder it still has
    b.s.bookmarks.push(bm('six', 'Work'));
    rounds(b, a);
    same(a, b);
    assert.ok(!names(a.s).includes('Work'));
    assert.equal(where(a.s).six, 'Favorites');
  });

  it('follows a change to a synced folder even when it shares no bookmark with the other side yet', () => {
    const { a, b } = pair();
    a.s = remove(a.s, 'Empty'); // empty here when deleted
    b.s.bookmarks.push(bm('into-empty', 'Empty')); // added there before it heard
    rounds(b, a);
    same(a, b);
    assert.equal(where(a.s)['into-empty'], 'Favorites');
    assert.ok(!names(b.s).includes('Empty'));
  });

  it('does not send the other computers the list of what this one has synced', () => {
    const merged = new SyncManager(path.join(scratch, 'private.json')).mergeData(
      { bookmarks: [], bookmarkFolders: [], bookmarkFoldersSynced: ['Work'] }, null);
    assert.equal('bookmarkFoldersSynced' in merged, false);
  });

  it('leaves a different folder of the same name alone', () => {
    const folder = fs.mkdtempSync(path.join(scratch, 'shared-'));
    const a = computer(encryptedFolder(folder), state([bm('mine', 'Work')], ['Work']));
    a.s = remove(a.s, 'Work');
    const b = computer(encryptedFolder(folder), state([bm('theirs', 'Work')], ['Work']));
    rounds(a, b);
    same(a, b);
    assert.deepEqual(where(b.s), { mine: 'Favorites', theirs: 'Work' });
    assert.ok(names(a.s).includes('Work'));
  });

  it('keeps a folder made again after it was deleted', () => {
    const { a, b } = pair();
    a.s = create(remove(a.s, 'Work'), 'Work');
    a.s.bookmarks.push(bm('new', 'Work'));
    rounds(a, b);
    same(a, b);
    assert.deepEqual(where(b.s), { one: 'Favorites', two: 'Reading', three: 'Favorites', four: 'Favorites', five: 'Favorites', new: 'Work' });
  });

  it('follows several renames, and names swapped between two folders', () => {
    const chain = pair();
    chain.a.s = rename(rename(chain.a.s, 'Work', 'Job'), 'Job', 'Career');
    rounds(chain.a, chain.b);
    same(chain.a, chain.b);
    assert.equal(where(chain.b.s).one, 'Career');
    assert.deepEqual(names(chain.b.s), ['Empty', 'Favorites', 'Reading', 'Career']);

    const swap = pair();
    swap.a.s = rename(rename(rename(swap.a.s, 'Work', 'Spare'), 'Reading', 'Work'), 'Spare', 'Reading');
    rounds(swap.a, swap.b);
    same(swap.a, swap.b);
    assert.deepEqual([where(swap.b.s).one, where(swap.b.s).two], ['Reading', 'Work']);
  });

  it('settles two different renames, or a rename and a deletion, on the later one', () => {
    for (const [label, first, later, folderOfOne] of [
      ['rename, rename', (s) => rename(s, 'Work', 'Job'), (s) => rename(s, 'Work', 'Office'), 'Office'],
      ['rename, delete', (s) => rename(s, 'Work', 'Job'), (s) => remove(s, 'Work'), 'Favorites'],
      ['delete, rename', (s) => remove(s, 'Work'), (s) => rename(s, 'Work', 'Office'), 'Office']
    ]) {
      for (const order of [['a', 'b'], ['b', 'a']]) {
        const both = pair();
        both.a.s = first(both.a.s);
        both.b.s = later(both.b.s);
        rounds(both[order[0]], both[order[1]]);
        const run = `${label}, ${order.join(' then ')}`;
        assert.deepEqual([run, where(both.a.s), names(both.a.s).sort()], [run, where(both.b.s), names(both.b.s).sort()]);
        assert.equal(where(both.a.s).one, folderOfOne, run);
        assert.equal(both.a.s.bookmarks.length, 5);
        assert.ok(!names(both.a.s).includes('Work'));
      }
    }
  });

  it('is not undone by data written by an earlier version', () => {
    const { a } = pair();
    a.s = remove(a.s, 'Work');
    const merged = new SyncManager(path.join(scratch, 'old.json')).mergeData(
      { bookmarks: a.s.bookmarks, bookmarkFolders: a.s.folders, bookmarkFolderChanges: a.s.changes },
      { bookmarks: [bm('late', 'Work')], bookmarkFolders: ['Work'] });
    assert.ok(!merged.bookmarkFolders.includes('Work'));
    assert.equal(merged.bookmarks.find(x => x.title === 'late').folder, 'Favorites');
  });

  it('sends folder changes only when bookmarks are ticked, and leaves the others’ alone', () => {
    const sync = new SyncManager(path.join(scratch, 'ticks.json'));
    const all = { bookmarks: [], bookmarkFolders: [], bookmarkFolderOrder: [], bookmarkFolderChanges: [], history: [] };
    assert.deepEqual(Object.keys(sync.only(all, { bookmarks: true, history: false })),
      ['bookmarks', 'bookmarkFolders', 'bookmarkFolderOrder', 'bookmarkFolderChanges']);
    assert.deepEqual(Object.keys(sync.only(all, { bookmarks: false, history: true })), ['history']);
    const theirs = { bookmarks: [bm('x', 'Work')], bookmarkFolders: ['Work'], bookmarkFolderOrder: ['Work'], bookmarkFolderChanges: remove(start(), 'Work').changes };
    const merged = sync.mergeData({}, theirs);
    for (const key of Object.keys(theirs)) assert.deepEqual(merged[key], theirs[key], key);
  });
});

describe('#69: restoring a backup', () => {
  const backup = (s) => JSON.parse(JSON.stringify({ bookmarks: s.bookmarks, folders: s.folders, order: s.order, changes: s.changes }));
  const restore = (mine, data) => history.takeIn(mine, data, { mode: 'restore', ...at() }).state;

  it('does not bring back a folder deleted since the backup was made', () => {
    const then = backup(start());
    const now = remove(remove(start(), 'Work'), 'Empty');
    now.bookmarks = now.bookmarks.filter(b => b.title !== 'three'); // and one bookmark lost since
    const after = restore(now, then);
    assert.deepEqual(names(after), ['Favorites', 'Reading']);
    assert.equal(where(after).three, 'Favorites');
  });

  it('files what it brings back under the folder’s newer name', () => {
    const then = backup(start());
    const now = rename(start(), 'Work', 'Job');
    now.bookmarks = now.bookmarks.filter(b => b.title !== 'three');
    const after = restore(now, then);
    assert.equal(where(after).three, 'Job');
    assert.ok(!names(after).includes('Work'));
  });

  it('brings renames, order, empty folders and deletions to a new computer', () => {
    const made = remove(rename(start(), 'Empty', 'Spare'), 'Reading');
    const after = restore(state(), backup(made));
    assert.deepEqual(where(after), where(made));
    assert.deepEqual(names(after), names(made));
    assert.deepEqual(after.changes, made.changes);
    assert.ok(!history.takeIn(after, backup(start()), { mode: 'restore' }).state.folders.includes('Reading'));
  });

  it('never moves a bookmark that is already here, whatever the backup says', () => {
    // A backup from another computer that renamed and deleted folders of these names
    const theirs = backup(remove(rename(start(), 'Work', 'Job'), 'Reading'));
    const mine = start();
    const after = restore(mine, theirs);
    assert.deepEqual(after.bookmarks.slice(0, 5), mine.bookmarks);
    assert.ok(names(after).includes('Work') && names(after).includes('Reading'));
    // and a later sync doesn't take them either
    assert.ok(after.changes.every(c => !['Work', 'Reading'].includes(c.name) || c.type === 'create'));
  });

  it('keeps a folder made again since an old deletion', () => {
    const now = create(remove(start(), 'Work'), 'Work');
    const then = backup(start());
    then.bookmarks.push(bm('six', 'Work'));
    assert.equal(where(restore(now, then)).six, 'Work');
  });

  it('ignores changes that make no sense, and any aimed at Favorites', () => {
    const bad = [
      null, 7, { type: 'delete' }, { id: 'a', type: 'delete', name: 'Favorites', at: 1 },
      { id: 'b', type: 'rename', name: 'Favorites', to: 'x', at: 1 }, { id: 'c', type: 'rename', name: 'Work', at: 1 },
      { id: 'd', type: 'burn', name: 'Work', at: 1 }, { id: 'e', type: 'delete', name: 'Work', at: 'now' }
    ];
    assert.deepEqual(history.readChanges(bad), []);
    assert.deepEqual(history.readStored('{ broken'), []);
    const after = history.takeIn(start(), { changes: bad }, { mode: 'sync' }).state;
    assert.deepEqual(after.bookmarks, start().bookmarks);
  });
});

describe('#69: no bookmark is ever lost or reordered, over many mixed edits', () => {
  // A repeatable pseudo-random source, so a failure can be run again
  const source = (seed) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const NAMES = ['Work', 'Reading', 'Job', 'Spare', 'Music'];

  it('puts every bookmark where expected after one rename or deletion, whatever is added elsewhere', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const random = source(seed);
      const pick = (list) => list[Math.floor(random() * list.length)];
      const { a, b } = pair({ encrypted: false });
      const folder = pick(['Work', 'Reading', 'Empty']);
      const renaming = random() < 0.5;
      a.s = renaming ? rename(a.s, folder, 'Fresh') : remove(a.s, folder);
      const added = [];
      for (let n = Math.floor(random() * 5); n >= 0; n--) {
        if (random() < 0.3) pick([a, b]).sync();
        const into = pick(names(b.s));
        added.push([`s${seed}n${n}`, into]);
        b.s = { ...b.s, bookmarks: [...b.s.bookmarks, bm(`s${seed}n${n}`, into)] };
        if (random() < 0.3) b.sync();
      }
      rounds(...(random() < 0.5 ? [a, b] : [b, a]));
      rounds(a, b);
      same(a, b);
      for (const [title, into] of added) {
        const wanted = into !== folder ? into : renaming ? 'Fresh' : 'Favorites';
        // A folder already heard about is gone from the list, so nothing is added to it
        assert.equal(where(a.s)[title], wanted, `seed ${seed}: ${title}`);
      }
    }
  });

  it('holds for 500 runs of two computers editing and syncing in any order', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const random = source(seed);
      const pick = (list) => list[Math.floor(random() * list.length)];
      const { a, b } = pair({ encrypted: false });
      const everything = new Set(a.s.bookmarks.map(x => x.url));
      let n = 0;
      for (let step = 0; step < 30; step++) {
        const who = pick([a, b]);
        const act = pick(['sync', 'sync', 'rename', 'delete', 'create', 'add']);
        const before = who.s.bookmarks.map(x => x.url);
        if (act === 'sync') who.sync();
        else if (act === 'rename') who.s = history.renameFolder(who.s, pick(names(who.s)), pick(NAMES), at()).state || who.s;
        else if (act === 'delete') who.s = history.deleteFolder(who.s, pick(names(who.s)), at()).state || who.s;
        else if (act === 'create') {
          const typed = pick(NAMES);
          if (!newFolderName(typed, names(who.s)).problem) who.s = create(who.s, typed);
        } else {
          const added = bm(`s${seed}n${n++}`, pick(names(who.s)));
          everything.add(added.url);
          who.s = { ...who.s, bookmarks: [...who.s.bookmarks, added] };
        }
        assert.deepEqual(who.s.bookmarks.slice(0, before.length).map(x => x.url), before, `seed ${seed} step ${step} ${act}: order`);
      }
      rounds(a, b);
      for (const c of [a, b]) {
        assert.deepEqual(new Set(c.s.bookmarks.map(x => x.url)), everything, `seed ${seed}: a bookmark was lost or doubled`);
        assert.equal(c.s.bookmarks.length, everything.size, `seed ${seed}`);
      }
      // Once both have heard everything, syncing again changes nothing
      const settled = JSON.stringify([a.s.bookmarks, names(a.s), b.s.bookmarks, names(b.s)]);
      rounds(a, b);
      assert.equal(JSON.stringify([a.s.bookmarks, names(a.s), b.s.bookmarks, names(b.s)]), settled, `seed ${seed}: never settles`);
    }
  });
});

describe('#69: the menus', () => {
  const labels = (state_) => menuTemplate('folder', state_, () => {}).map(i => [i.label, i.enabled]);

  it('offers Rename and Delete, both greyed out for Favorites', () => {
    assert.deepEqual(labels({ canChange: true }), [['Rename…', true], ['Delete…', true]]);
    assert.deepEqual(labels({ canChange: false }), [['Rename…', false], ['Delete…', false]]);
    assert.deepEqual(labels({}), [['Rename…', false], ['Delete…', false]]);
  });

  it('is reached by right-click and the keyboard from the folder list and the folder headings', () => {
    const menus = read('src/renderer/right-click.js');
    assert.match(menus, /onMenuRequest\(bookmarkFolderList, /);
    assert.match(menus, /wireArrowKeys\(bookmarkFolderList, '\.bookmark-folder-row', \['ArrowUp', 'ArrowDown'\]\);/);
    assert.match(menus, /target\.closest\('\.bookmark-folder-header'\)/);
    assert.match(read('src/renderer/renderer.js'), /e\.target\.closest\('\.bookmark-folder-more'\)/);
  });

  it('asks in the app, never with a browser pop-up, with Cancel ready', () => {
    const menus = read('src/renderer/right-click.js');
    const html = read('src/renderer/index.html');
    assert.match(html, /<dialog id="confirm-dlg"/);
    assert.doesNotMatch(menus, /\bconfirm\(|\balert\(|\bprompt\(/);
    assert.match(menus, /part\('cancel'\)\.focus\(\);/);
    assert.ok(html.indexOf('src="bookmark-folders.js"') < html.indexOf('src="folder-history.js"'));
    assert.ok(html.indexOf('src="folder-history.js"') < html.indexOf('src="renderer.js"'));
  });

  it('draws the other windows again when the order changes', () => {
    assert.match(read('src/renderer/renderer.js'), /recon_bookmark_folder_order: \(\) => renderBookmarks\(\)/);
  });
});
