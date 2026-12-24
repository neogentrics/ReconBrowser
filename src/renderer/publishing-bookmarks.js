// The publishing sites the browser comes with. They are added once, in a folder of
// their own, and what is then deleted stays deleted. Loaded as a plain script
// before renderer.js.
(function (root) {
  const FOLDER = 'Publishing';
  const SITES = [
    ['Amazon KDP', 'https://kdp.amazon.com/'],
    ['Lulu', 'https://www.lulu.com/'],
    ['IngramSpark', 'https://www.ingramspark.com/'],
    ['Draft2Digital', 'https://www.draft2digital.com/'],
    ['Barnes & Noble Press', 'https://press.barnesandnoble.com/'],
    ['Kobo Writing Life', 'https://www.kobo.com/writinglife'],
    ['Google Play Books Partner Center', 'https://play.google.com/books/publish/'],
    ['Apple Books for Authors', 'https://authors.apple.com/']
  ];

  const address = (url) => {
    try {
      const { hostname, pathname } = new URL(url);
      return { host: hostname.replace(/^www\./, ''), path: pathname };
    } catch {
      return null;
    }
  };

  /** Whether a saved bookmark is already this site, on that page or one below it. */
  function covers(bookmark, site) {
    const saved = address(bookmark.url);
    const wanted = address(site);
    return Boolean(saved) && saved.host === wanted.host && saved.path.startsWith(wanted.path.replace(/\/$/, ''));
  }

  /** The bookmarks to add to a list: each site it does not have yet. `createdAt` 0 keeps the person's own first. */
  function toAdd(bookmarks) {
    return SITES.filter(([, url]) => !bookmarks.some(bookmark => covers(bookmark, url)))
      .map(([title, url], index) => ({ id: `bm_publishing_${index}`, title, url, folder: FOLDER, favicon: '📚', createdAt: 0 }));
  }

  const publishingBookmarks = { FOLDER, SITES, toAdd };
  if (typeof module !== 'undefined' && module.exports) module.exports = publishingBookmarks;
  root.publishingBookmarks = publishingBookmarks;
})(globalThis);
