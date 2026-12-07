// Renaming and deleting bookmark folders, and carrying that to backups and other
// computers. A list of folder changes travels with the bookmarks, so that sync or
// a restore can't bring back a folder that has since gone. Loaded as a plain
// script after bookmark-folders.js; the main process uses it for folder sync.
//
// A "state" is { bookmarks, folders, order, changes, synced }:
//   folders  names kept so that a folder can be empty
//   order    the order folders are listed in, kept once one has been renamed
//   changes  { id, type: 'create'|'rename'|'delete', name, to, at, marks }
//   synced   this computer's folders that have been through folder sync. It is
//            not sent anywhere.
(function (root) {
  const { DEFAULT_FOLDER, folderOf, keepFolders, newFolderName } = typeof module !== 'undefined' && module.exports
    ? require('./bookmark-folders.js')
    : root.bookmarkFolders;

  const MOST_CHANGES = 1000;
  const MOST_HOPS = 50;

  /** A short fingerprint of an address, so the change list holds no addresses. */
  function mark(url) {
    let a = 0x811c9dc5;
    let b = 0x01000193;
    for (let i = 0; i < String(url).length; i++) {
      const c = String(url).charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c, 0x85ebca6b);
    }
    return [a, b].map(n => (n >>> 0).toString(16).padStart(8, '0')).join('');
  }

  const isName = (value) => typeof value === 'string' && value !== '';

  /** The changes in a list that make sense. Anything else, as from a damaged file, is left out. */
  function readChanges(list) {
    return (Array.isArray(list) ? list : []).filter(change => change && isName(change.id) && isName(change.name) &&
      Number.isFinite(change.at) && ['create', 'rename', 'delete'].includes(change.type) &&
      // Favorites can never be renamed or deleted, whatever a file says
      (change.type === 'create' || change.name !== DEFAULT_FOLDER) &&
      (change.type !== 'rename' || (isName(change.to) && change.to !== change.name)));
  }

  function readStored(text) {
    try {
      return readChanges(JSON.parse(text || '[]'));
    } catch {
      return [];
    }
  }

  const inTime = (a, b) => a.at - b.at || a.id.localeCompare(b.id);

  /** Both lists, each change once, oldest first. */
  function joinChanges(...lists) {
    const byId = new Map();
    for (const list of lists) {
      for (const change of list) byId.set(change.id, change);
    }
    return [...byId.values()].sort(inTime).slice(-MOST_CHANGES);
  }

  function newChange(type, name, { to, urls, now = Date.now(), random = Math.random } = {}) {
    const change = { id: `fc_${now}_${random().toString(36).slice(2, 8)}`, type, name, at: now };
    if (to !== undefined) change.to = to;
    if (urls) change.marks = urls.map(mark);
    return change;
  }

  // Whether a change leaves a folder of this name in being
  const makes = (change, name) => (change.type === 'create' && change.name === name) || (change.type === 'rename' && change.to === name);
  const ends = (change, name) => change.type !== 'create' && change.name === name;
  const last = (list) => list[list.length - 1];

  /**
   * Where something filed under `name` belongs now: that folder, the one it was
   * renamed to, or Favorites if it was deleted. `alive` are folders that exist here.
   */
  function whereNow(name, changes, alive = new Set()) {
    const sorted = [...changes].sort(inTime);
    let current = name;
    let since = -Infinity;
    for (let hop = 0; hop < MOST_HOPS; hop++) {
      if (current === DEFAULT_FOLDER || alive.has(current)) return current;
      const latest = last(sorted.filter(c => c.at >= since && (makes(c, current) || ends(c, current))));
      if (!latest) return current;
      if (makes(latest, current)) {
        if (latest.type === 'create') return current;
        // Two computers renamed one folder differently: the later change counts
        const from = latest.name;
        const later = last(sorted.filter(c => c.at > latest.at && ends(c, from)));
        const remade = later && sorted.some(c => c.at > latest.at && c.at < later.at && makes(c, from));
        if (!later || remade || later.to === current) return current;
        if (later.type === 'delete') return DEFAULT_FOLDER;
        current = later.to;
        since = later.at;
        continue;
      }
      if (latest.type === 'delete') return DEFAULT_FOLDER;
      current = latest.to;
      since = latest.at;
    }
    return current;
  }

  const everyFolder = (state) => keepFolders(state.folders, state.bookmarks);

  /** Names in the order they are listed: by `order` where it has them, others in A to Z places. */
  function inOrder(names, order = []) {
    const wanted = new Set(names);
    const listed = [...new Set(order)].filter(name => wanted.has(name));
    const rest = names.filter(name => !listed.includes(name)).sort((a, b) => a.localeCompare(b));
    if (!listed.length) return rest;
    for (const name of rest) {
      const at = listed.findIndex(other => other.localeCompare(name) > 0);
      listed.splice(at < 0 ? listed.length : at, 0, name);
    }
    return listed;
  }

  /** Every folder there is, as listed. */
  const listFolders = (saved, bookmarks, order) => inOrder(keepFolders(saved, bookmarks), order);

  /** Gives `from`'s bookmarks to `to` (or, with `remove`, to Favorites) and drops `from`. */
  function moveFolder(state, from, to, remove) {
    const listed = inOrder(everyFolder(state), state.order);
    const bookmarks = state.bookmarks.map(b => (folderOf(b) === from ? { ...b, folder: to } : b));
    const folders = [...new Set(state.folders.flatMap(name => (name !== from ? [name] : remove ? [] : [to])))];
    if (!remove && !folders.includes(to)) folders.push(to);
    // A renamed folder keeps its place. A deletion alone needs no new order.
    let order = state.order;
    if (!remove) order = [...new Set(listed.map(name => (name === from ? to : name)))];
    else if (order.length) order = order.filter(name => name !== from);
    // A synced folder stays one under its new name; the old name is free again
    const synced = (state.synced || []).filter(name => name !== from);
    if (!remove && state.synced?.includes(from)) synced.push(to);
    return { ...state, bookmarks, folders, order, synced };
  }

  const urlsIn = (state, name) => state.bookmarks.filter(b => folderOf(b) === name).map(b => b.url);

  /** Whether a folder can be renamed or deleted: a problem, or ''. */
  function fixedFolder(state, name) {
    if (name === DEFAULT_FOLDER) return `${DEFAULT_FOLDER} is the default folder and stays as it is.`;
    return everyFolder(state).includes(name) ? '' : 'That folder is no longer there.';
  }

  /** { state, changed } or { problem }. Every bookmark in the folder follows its new name. */
  function renameFolder(state, from, typed, options) {
    const problem = fixedFolder(state, from);
    if (problem) return { problem };
    // Only the case of its own name may match
    const others = [DEFAULT_FOLDER, ...everyFolder(state).filter(name => name !== from)];
    const checked = newFolderName(typed, others);
    if (checked.problem) return checked;
    if (checked.name === from) return { state, changed: false };
    const change = newChange('rename', from, { ...options, to: checked.name, urls: urlsIn(state, from) });
    const moved = moveFolder(state, from, checked.name, false);
    return { state: { ...moved, changes: joinChanges(state.changes, [change]) }, changed: true, name: checked.name };
  }

  /** { state, moved } or { problem }. No bookmark is deleted: they go to Favorites. */
  function deleteFolder(state, name, options) {
    const problem = fixedFolder(state, name);
    if (problem) return { problem };
    const urls = urlsIn(state, name);
    const change = newChange('delete', name, { ...options, urls });
    const next = moveFolder(state, name, DEFAULT_FOLDER, true);
    return { state: { ...next, changes: joinChanges(state.changes, [change]) }, moved: urls.length };
  }

  /** What the question before deleting says. */
  function deleteQuestion(name, count) {
    return {
      title: `Delete the folder “${name}”?`,
      message: count === 0
        ? 'This folder is empty. It will be removed.'
        : `${count === 1 ? 'The 1 bookmark in it is' : `The ${count} bookmarks in it are`} not deleted. ${count === 1 ? 'It moves' : 'They move'} to ${DEFAULT_FOLDER}.`
    };
  }

  /**
   * Another computer renamed a folder after it was deleted here, so the later
   * change counts: its own bookmarks, where still in Favorites, go back under it.
   */
  function bringBack(state, change) {
    const theirs = new Set(change.marks || []);
    const goesBack = (b) => folderOf(b) === DEFAULT_FOLDER && theirs.has(mark(b.url));
    if (!state.bookmarks.some(goesBack)) return { state };
    const bookmarks = state.bookmarks.map(b => (goesBack(b) ? { ...b, folder: change.to } : b));
    const folders = state.folders.includes(change.to) ? state.folders : [...state.folders, change.to];
    return { state: { ...state, bookmarks, folders }, done: { type: 'rename', name: change.name, to: change.to } };
  }

  /**
   * Another computer's rename or deletion, applied to the folders here. A folder
   * here is the same one if it has been through sync, holds a bookmark the other
   * did, or holds nothing. A different folder that happens to share the name, and
   * has not been synced, is left alone.
   */
  function follow(state, change, now) {
    if (state.changes.some(c => c.at > change.at && makes(c, change.name))) return { state };
    if (state.changes.some(c => c.at > change.at && ends(c, change.name))) return { state };
    let source = change.name;
    for (let hop = 0; hop < MOST_HOPS && !everyFolder(state).includes(source); hop++) {
      // It was renamed here first, so the later change applies to the new name
      const mine = last(state.changes.filter(c => c.at < change.at && ends(c, source)));
      if (mine?.type === 'delete' && change.type === 'rename') return bringBack(state, change);
      if (mine?.type !== 'rename') return { state };
      source = mine.to;
    }
    if (!everyFolder(state).includes(source)) return { state };
    const target = change.type === 'rename' ? change.to : DEFAULT_FOLDER;
    if (source === target) return { state };
    const here = urlsIn(state, source);
    const theirs = new Set(change.marks || []);
    if (here.length && !state.synced?.includes(source) && !here.some(url => theirs.has(mark(url)))) {
      // Noted as a folder of its own, so that the change never takes it later
      return { state: { ...state, changes: joinChanges(state.changes, [newChange('create', source, { now })]) } };
    }
    return {
      state: moveFolder(state, source, target, change.type === 'delete'),
      done: { type: change.type, name: source, to: target }
    };
  }

  /**
   * Takes in the bookmarks and folders of a backup ('restore') or of the other
   * computers ('sync'). Nothing is removed or put in another order. With 'sync',
   * their renames and deletions are applied here too; a restore never moves what
   * is already here.
   * Returns { state, added, applied }.
   */
  function takeIn(mine, theirs, { mode, now = Date.now() }) {
    const incoming = {
      bookmarks: (theirs.bookmarks || []).filter(b => b && b.url),
      folders: (theirs.folders || []).filter(isName),
      order: (theirs.order || []).filter(isName),
      changes: readChanges(theirs.changes)
    };
    let state = { ...mine, changes: readChanges(mine.changes) };
    const applied = [];
    const known = new Set(state.changes.map(c => c.id));
    let news = incoming.changes.filter(c => !known.has(c.id)).sort(inTime);

    if (mode === 'sync') {
      for (const change of news) {
        if (change.type !== 'create') {
          const result = follow(state, change, now);
          state = result.state;
          if (result.done) applied.push(result.done);
        }
        state = { ...state, changes: joinChanges(state.changes, [change]) };
      }
    } else {
      // A restore must not set up a later sync to take away a folder in use here
      const inUse = new Set(everyFolder(state));
      news = news.filter(c => c.type === 'create' || !inUse.has(c.name));
      state = { ...state, changes: joinChanges(state.changes, news) };
    }

    const alive = new Set(everyFolder(state));
    const have = new Set(state.bookmarks.map(b => b.url));
    const added = [];
    for (const bookmark of incoming.bookmarks) {
      if (have.has(bookmark.url)) continue;
      have.add(bookmark.url);
      const folder = whereNow(folderOf(bookmark), state.changes, alive);
      added.push(folder === folderOf(bookmark) ? bookmark : { ...bookmark, folder });
    }
    const folders = [...state.folders];
    for (const name of incoming.folders) {
      if (!folders.includes(name) && whereNow(name, state.changes, alive) === name) folders.push(name);
    }
    const bookmarks = added.length ? [...state.bookmarks, ...added] : state.bookmarks;
    // A computer with no order of its own takes theirs, as when restoring to a new one
    const order = state.order.length ? state.order : incoming.order;
    // After a sync, the folders here are the ones the other computers have too
    const synced = mode === 'sync' ? keepFolders(folders, bookmarks) : state.synced || [];
    return { state: { bookmarks, folders, order, changes: state.changes, synced }, added: added.length, applied };
  }

  const folderHistory = {
    mark, readChanges, readStored, joinChanges, newChange, whereNow, inOrder, listFolders,
    renameFolder, deleteFolder, deleteQuestion, takeIn
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = folderHistory;
  root.folderHistory = folderHistory;
})(globalThis);
