// Changes made to one bookmark from its menu. Each returns a new list in which
// every other bookmark is the very same object. Loaded before renderer.js.
(function (root) {
  const ADDRESS_TYPES = ['http:', 'https:', 'file:', 'ftp:', 'gemini:', 'ipfs:', 'ipns:'];

  /**
   * Where the clicked bookmark is now, or -1. Another window may have changed the
   * list while the menu was open, so it is looked up again by what it is.
   */
  const findBookmark = (list, { id, url }) => list.findIndex(b => b.id === id && b.url === url);

  /** A typed address: { url } or { problem }. Without "https://", it is added. */
  function bookmarkAddress(typed) {
    let url = String(typed || '').trim();
    if (!url) return { problem: 'A bookmark needs an address.' };
    // "example.com:8080/x" has a port, not a scheme
    if (!/^[a-z][a-z0-9+.-]*:/i.test(url) || /^[^/?#:]+:\d+([/?#]|$)/.test(url)) url = `https://${url}`;
    try {
      if (!ADDRESS_TYPES.includes(new URL(url).protocol)) {
        return { problem: 'That kind of address can’t be bookmarked.' };
      }
    } catch {
      return { problem: 'That is not an address.' };
    }
    return { url };
  }

  /** New name and address for one bookmark: { list } or { problem }. */
  function editBookmark(list, key, { title, url }) {
    const at = findBookmark(list, key);
    if (at < 0) return { problem: 'That bookmark is no longer there.' };
    const changed = { ...list[at] };
    changed.title = String(title || '').trim() || changed.title;
    // An address that was not touched is kept exactly, whatever it is
    if (String(url).trim() !== changed.url) {
      const address = bookmarkAddress(url);
      if (address.problem) return address;
      if (list.some((other, i) => i !== at && other.url === address.url)) {
        return { problem: 'Another bookmark already has that address.' };
      }
      changed.url = address.url;
    }
    return { list: list.map((b, i) => (i === at ? changed : b)) };
  }

  function moveBookmark(list, key, folder) {
    const at = findBookmark(list, key);
    if (at < 0) return { problem: 'That bookmark is no longer there.' };
    return { list: list.map((b, i) => (i === at ? { ...b, folder } : b)) };
  }

  function removeBookmark(list, key) {
    const at = findBookmark(list, key);
    if (at < 0) return { problem: 'That bookmark is no longer there.' };
    return { list: list.filter((_, i) => i !== at) };
  }

  const bookmarkEdits = { findBookmark, bookmarkAddress, editBookmark, moveBookmark, removeBookmark };
  if (typeof module !== 'undefined' && module.exports) module.exports = bookmarkEdits;
  root.bookmarkEdits = bookmarkEdits;
})(globalThis);
