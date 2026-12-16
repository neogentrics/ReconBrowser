// Pages in tabs talk to the browser window through console messages. Any website
// can print any text, so a message counts only when the browser page that sends
// it is the one showing in the tab. Loaded as a plain script before renderer.js.
(function (root) {
  const PAGE_MESSAGES = {
    'startpage.html': ['RECON_ACTION:TOGGLE_SHIELDS', 'RECON_ACTION:TOGGLE_DOH', 'RECON_ACTION:SHOW_TELEMETRY_INFO'],
    'history.html': ['RECON_HISTORY_REQ:LOAD:', 'RECON_HISTORY_NAV:', 'RECON_HISTORY_DEL:', 'RECON_HISTORY_CLEAR:', 'RECON_HISTORY_CLEAR_QUIT:'],
    'gemini-viewer.html': ['RECON_GEMINI_REQ:LOAD:', 'RECON_GEMINI_NAV:'],
    'downloads.html': ['RECON_DL_ACT:']
  };

  /** Which of the browser's own pages an address is, or null. `base` is the window's address. */
  function internalPageName(address, base) {
    let url;
    try {
      url = new URL(address);
    } catch {
      return null;
    }
    url.search = '';
    url.hash = '';
    return Object.keys(PAGE_MESSAGES).find(name => url.href === new URL(name, base).href) || null;
  }

  /** The zapper is the one message that comes from a website, after the user starts it. */
  const isZapMessage = (message) => message.startsWith('RECON_ZAP:');
  // The selector goes into a style rule, so nothing that could end it
  const isPlainSelector = (selector) => Boolean(selector) && !/[{}<;@]/.test(selector);

  function isAllowedTabMessage(message, address, base, { zapperArmed = false } = {}) {
    if (isZapMessage(message)) return zapperArmed && isPlainSelector(message.slice('RECON_ZAP:'.length).trim());
    const page = internalPageName(address, base);
    if (!page) return false;
    return PAGE_MESSAGES[page].some(known =>
      known.endsWith(':') ? message.startsWith(known) : message === known);
  }

  /** Whether an address asked for in a message may be opened. */
  function hasScheme(address, schemes) {
    try {
      return schemes.includes(new URL(address).protocol);
    } catch {
      return false;
    }
  }

  const api = { internalPageName, isAllowedTabMessage, isZapMessage, hasScheme };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.tabMessages = api;
})(globalThis);
