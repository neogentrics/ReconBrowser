// Addresses of the browser's own pages. Loaded as a plain script before renderer.js.
(function (root) {
  const isAppAddress = (address) => String(address || '').toLowerCase().startsWith('recon-app:');

  // Where an installed earlier version had these pages. Bookmarks may still say so.
  const EARLIER = /^file:\/\/[^?#]*\/app\.asar\/src\/renderer\/(startpage|history|gemini-viewer)\.html((?:[?#].*)?)$/i;

  /**
   * An earlier version's address for one of these pages, as it is now; any other
   * address unchanged. What is stored is not rewritten. `base` is the window's address.
   */
  function upToDate(address, base) {
    const found = EARLIER.exec(String(address || ''));
    return found ? new URL(`${found[1].toLowerCase()}.html${found[2]}`, base).href : address;
  }

  /** The website in an address, or '' for the browser's own pages and anything without one. */
  function siteOf(address) {
    if (isAppAddress(address)) return '';
    try {
      return new URL(address).hostname;
    } catch {
      return '';
    }
  }

  const api = { isAppAddress, upToDate, siteOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.appAddresses = api;
})(globalThis);
