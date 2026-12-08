// Bookmark folders. A bookmark names its folder; the list saved here is what lets a
// folder be empty. Loaded as a plain script before renderer.js.
(function (root) {
  const DEFAULT_FOLDER = 'Favorites';
  const MAX_NAME = 100;

  const folderOf = (bookmark) => bookmark.folder || DEFAULT_FOLDER;

  /** The saved list, from its stored text. Anything unreadable counts as empty. */
  function readFolders(stored) {
    try {
      const saved = JSON.parse(stored || '[]');
      return Array.isArray(saved) ? saved.filter(name => typeof name === 'string' && name) : [];
    } catch {
      return [];
    }
  }

  /**
   * The saved folders, plus every folder these bookmarks are in. Nothing is ever
   * dropped, so a folder stays when its last bookmark leaves it.
   */
  function keepFolders(saved, ...bookmarkLists) {
    const names = new Set(saved);
    for (const list of bookmarkLists) {
      for (const bookmark of list) names.add(folderOf(bookmark));
    }
    return [...names];
  }

  /** Every folder there is, in the order they are listed. */
  const folderNames = (saved, bookmarks) => keepFolders(saved, bookmarks).sort((a, b) => a.localeCompare(b));

  /** Whether a typed name can become a new folder: { name } or { problem }. */
  function newFolderName(typed, existing) {
    const name = String(typed || '').trim().slice(0, MAX_NAME);
    if (!name) return { problem: 'A folder needs a name.' };
    // "all" is what the folder filter uses to mean every folder
    if (name.toLowerCase() === 'all') return { problem: 'A folder can’t be called “all”.' };
    const same = existing.find(other => other.toLowerCase() === name.toLowerCase());
    return same ? { problem: `The folder “${same}” already exists.` } : { name };
  }

  const bookmarkFolders = { DEFAULT_FOLDER, folderOf, readFolders, keepFolders, folderNames, newFolderName };
  if (typeof module !== 'undefined' && module.exports) module.exports = bookmarkFolders;
  root.bookmarkFolders = bookmarkFolders;
})(globalThis);
