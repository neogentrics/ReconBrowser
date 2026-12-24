'use strict';

/**
 * What "Fill in my details" puts into a form. Kept on this computer only, encrypted
 * the way the passwords are. `safe` is the system's encryption. Has no Electron import.
 */

const fs = require('fs');
const path = require('path');

const FIELDS = ['name', 'givenName', 'familyName', 'email', 'phone', 'street', 'city', 'region', 'postcode', 'country', 'company', 'website'];

/** Only the known fields, as short text; an empty one is left out. */
function clean(details) {
  const kept = {};
  for (const key of FIELDS) {
    const value = details?.[key];
    if (typeof value === 'string' && value.trim()) kept[key] = value.trim().slice(0, 200);
  }
  return kept;
}

function createMyDetails({ userData, safe }) {
  const file = path.join(userData, 'my_details.enc');

  // The system's keyring is asked only once there is something saved
  const read = () => {
    if (!fs.existsSync(file)) return {};
    const stored = fs.readFileSync(file);
    return clean(JSON.parse(safe.available() ? safe.decrypt(stored) : stored.toString('utf8')));
  };

  return {
    get() {
      try {
        return { details: read(), problem: '' };
      } catch {
        return { details: {}, problem: 'Your details on this computer could not be read, so they were left as they are.' };
      }
    },
    /** Throws when what is saved cannot be read: it is not written over. */
    set(details) {
      read();
      const kept = clean(details);
      if (!Object.keys(kept).length) {
        fs.rmSync(file, { force: true });
        return kept;
      }
      const text = JSON.stringify(kept);
      fs.writeFileSync(`${file}.tmp`, safe.available() ? safe.encrypt(text) : Buffer.from(text, 'utf8'));
      fs.renameSync(`${file}.tmp`, file);
      return kept;
    }
  };
}

module.exports = { createMyDetails, clean, FIELDS };
