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

  const api = { warningText, wayBack, SENT_AWAY_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.siteWarning = api;
})(globalThis);
