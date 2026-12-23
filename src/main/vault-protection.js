'use strict';
/**
 * What the Password Vault page may truthfully say about how the vault file is protected, per system.
 *
 * Electron's safeStorage asks the operating system for a key and encrypts with it:
 *  - Windows: DPAPI. The key belongs to your Windows account, so the file cannot be read on another computer or
 *    by another Windows account. A program running as you can read it, and it is not tied to a TPM chip.
 *  - macOS: the key is kept in your login Keychain, which is locked with your account.
 *  - Linux: the key is in the desktop's secret service (GNOME Keyring, KWallet) when there is one. Without one the
 *    app falls back to a fixed built-in password ("basic_text"), which does not protect the file from anyone who
 *    can read it. This says so.
 * None of these is "hardware-backed" in itself, so the page does not say that.
 */
function vaultProtection({ platform = process.platform, available = true, backend = '' } = {}) {
  if (!available) {
    return { level: 'none', title: 'Not protected: saving passwords is off', text: 'This computer did not give the browser a way to lock the vault file, so the browser will not save passwords.' };
  }
  const where = 'The vault file stays on this computer. It leaves only if you export it or choose a folder to sync or back up to, and the sync and backup files are locked with your own passphrase.';
  if (platform === 'win32') {
    return { level: 'ok', title: 'Locked with your Windows account', text: `Logins are encrypted with Windows (DPAPI), using a key that belongs to your Windows account, so the file cannot be read on another computer or by another Windows account. A program running as you could still ask Windows to open it. ${where}` };
  }
  if (platform === 'darwin') {
    return { level: 'ok', title: 'Locked with your Mac login Keychain', text: `Logins are encrypted with a key kept in your login Keychain, which is locked with your account. ${where}` };
  }
  if (platform === 'linux') {
    if (!backend || backend === 'basic_text' || backend === 'unknown') {
      return { level: 'weak', title: 'Weakly protected: no password store was found', text: `Linux did not give the browser a secret store (GNOME Keyring or KWallet), so the vault is locked only with a fixed password built into the app. That does not stop anyone who can read your files. Install and unlock a keyring to fix this. ${where}` };
    }
    return { level: 'ok', title: `Locked with your desktop’s password store (${backend.replace(/_/g, ' ')})`, text: `Logins are encrypted with a key kept in your desktop’s secret service. ${where}` };
  }
  return { level: 'ok', title: 'Locked with your system’s password store', text: where };
}

module.exports = { vaultProtection };
