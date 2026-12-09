'use strict';

/**
 * What the user must do before Claude link is turned on. Turning it off asks
 * nothing. Runs in the main process, so no page can answer for the user.
 *
 * Windows: the PIN or password of the signed-in account (see win-confirm.js).
 * macOS and Linux: a system dialog. There is no password check there.
 *
 * Only `{ ok: true }` turns it on.
 */

const { askWindows } = require('./win-confirm');

const SAYS = {
  failed: 'Windows didn’t accept that sign-in, so Claude link stays off.',
  nopassword: 'This Windows account has no PIN or password, so Claude link can’t be turned on. Add one in Windows Settings → Accounts → Sign-in options.',
  unavailable: 'Windows couldn’t ask for your PIN or password, so Claude link stays off.'
};

const QUESTION = {
  type: 'warning',
  title: 'Claude link',
  message: 'Turn on Claude link?',
  detail: 'Programs you give a key to can then read the tabs you share.\n\n' +
    'Recon Browser sends nothing itself, but what Claude reads goes to Claude, and Claude’s apps may keep copies.',
  buttons: ['Turn On', 'Cancel'],
  defaultId: 1,
  cancelId: 1,
  noLink: true
};

/**
 * @param {object} o
 * @param {string} o.platform
 * @param {(win, options) => Promise<{response: number}>} o.ask
 * @param {typeof askWindows} [o.windowsCheck]
 * @returns {(win, o: {signal?: AbortSignal}) => Promise<{ok: boolean, message?: string}>}
 */
function turnOnCheck({ platform, ask, windowsCheck = askWindows }) {
  if (platform === 'win32') {
    return async (win, { signal } = {}) => {
      const verdict = await windowsCheck(win, { signal });
      if (verdict === 'verified') return { ok: true };
      // A cancel needs no message: the user knows
      return { ok: false, message: verdict === 'cancelled' ? null : SAYS[verdict] || SAYS.unavailable };
    };
  }
  return async (win) => {
    const { response } = await ask(win, QUESTION);
    return { ok: response === 0 };
  };
}

module.exports = { turnOnCheck, SAYS, QUESTION };
