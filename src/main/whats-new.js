'use strict';

/**
 * Whether the What's new window opens, and with what. The reader and the rule are
 * the shared ones (recon-core whats-new-notes); what is this browser's is where the
 * last seen version is kept, and how a first run is told from an update.
 */
const fs = require('fs');
const path = require('path');
const { due, VERSION } = require('./core/whats-new-notes/notes');

const SETTING = 'whats-new.json';
// What an earlier run leaves in the profile. Any one of them means this is not a first run.
const EARLIER = [SETTING, 'recon_containers.json', 'workspaces.json', 'window-storage.json'];

/**
 * Make this before anything writes into the profile: a first run is one that finds
 * nothing there. `ask({ onStart })` answers { version, notes }, where notes is
 * null when no window is to open.
 */
function createWhatsNew({ userData, appRoot, version }) {
  const file = path.join(userData, SETTING);
  const fresh = !EARLIER.some(name => fs.existsSync(path.join(userData, name)));
  let seen = '';
  try {
    const kept = JSON.parse(fs.readFileSync(file, 'utf8')).seenVersion;
    if (VERSION.test(kept)) seen = kept;
  } catch { /* nothing kept yet */ }

  function ask({ onStart = true } = {}) {
    let changelog = '';
    try { changelog = fs.readFileSync(path.join(appRoot, 'CHANGELOG.md'), 'utf8'); } catch { /* nothing to show */ }
    const { notes, remember } = due({ changelog, current: version, seen, fresh, onStart: onStart !== false });
    if (remember) {
      // Kept for this run even if the file can't be written, so it opens once
      seen = remember;
      try {
        fs.mkdirSync(userData, { recursive: true });
        fs.writeFileSync(file, JSON.stringify({ seenVersion: remember }));
      } catch (err) {
        console.warn('[Recon] Could not keep the last seen version:', err.message);
      }
    }
    return { version, notes };
  }

  return { ask };
}

module.exports = { createWhatsNew, SETTING };
