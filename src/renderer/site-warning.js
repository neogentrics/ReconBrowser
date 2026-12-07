// What the two warnings say, and what "Go back" means. Loaded as a plain script
// before renderer.js.
(function (root) {
  /** A warning is `{ kind: 'lookalike', … }` or `{ kind: 'blocked', … }`. */
  function warningText(warning) {
    if (warning.kind === 'lookalike') {
      return {
        title: `Did you mean ${warning.suggestion}?`,
        message: `The address you typed, ${warning.typed}, is one letter away from ${warning.suggestion}, a well-known site. Look-alike addresses are often used for scams. Nothing has been loaded yet.`,
        address: warning.url,
        note: 'Checked on this computer. Nothing was sent anywhere.',
        buttons: [
          { id: 'go', label: `Go to ${warning.suggestion}`, primary: true },
          { id: 'continue', label: 'Continue to the address I typed' },
          { id: 'search', label: 'Search instead' }
        ]
      };
    }
    return {
      title: 'This site is known for scams or malware',
      message: `Recon Browser did not load ${warning.host}, because it is on a list of known scam, phishing and malware sites.`,
      address: warning.url,
      note: 'Checked on this computer. The address was not sent anywhere. Lists can be wrong: continue only if you are sure of this site.',
      buttons: [
        { id: 'back', label: 'Go back', primary: true },
        { id: 'continue', label: 'Continue anyway for this site' }
      ]
    };
  }

  // A page that sends the tab somewhere bad this soon after opening is not a page to return to
  const SENT_AWAY_MS = 3000;

  /**
   * How to leave a warning: 'stay' keeps the page under it, and 'back' goes to the
   * one before. `shown` is the address the tab is really at, `isOwnPage` whether
   * that is one of the browser's own pages.
   */
  function wayBack(warning, shown, isOwnPage) {
    if (warning.kind !== 'blocked') return 'stay';
    if (shown === warning.url) return 'back'; // the browser's blank error page is showing
    const justOpened = typeof warning.pageAge === 'number' && warning.pageAge < SENT_AWAY_MS;
    return justOpened && !isOwnPage ? 'back' : 'stay';
  }

  // A warning can go up while the tab is still loading something else, and news of
  // that load (its page, title or failure) can arrive afterwards. Each tab keeps
  // note of what it is on the way to, so such news is not taken for a new page.
  const written = (address) => {
    try {
      return new URL(address).href;
    } catch {
      return String(address || '');
    }
  };

  /** The tab is on its way to an address: a new tab's first one, a new load, or a redirect. */
  function headingTo(tab, address) {
    (tab.heading || (tab.heading = new Set())).add(written(address));
  }

  /** A redirect. If something was loading under the warning, this may be where it leads. */
  function redirectedTo(tab, address) {
    headingTo(tab, address);
    if (tab.warning?.older?.size) tab.warning.older.add(written(address));
  }

  /** Nothing is loading any more. */
  function doneLoading(tab) {
    tab.heading?.clear();
  }

  /** Notes on a warning, as it goes up, what the tab was already on the way to. */
  function noteWhatIsLoading(tab, warning) {
    warning.older = new Set(tab.heading);
    return warning;
  }

  /**
   * A load has ended, in a page or a failure. True when the tab's warning stays up:
   * the news is of the warning's own address, or of a load that was already on its
   * way when it went up. Each of those is excused once.
   */
  function staysUp(tab, address) {
    const ended = written(address);
    tab.heading?.delete(ended);
    const warning = tab.warning;
    if (!warning) return false;
    return Boolean(warning.older?.delete(ended)) || ended === written(warning.url);
  }

  const api = {
    warningText, wayBack, SENT_AWAY_MS,
    headingTo, redirectedTo, doneLoading, noteWhatIsLoading, staysUp
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.siteWarning = api;
})(globalThis);
