'use strict';
/**
 * A saved tunnel configuration is only ever kept locked with a passphrase.
 *
 * It is not locked with the system's own key store (Electron's safeStorage): that key belongs to one Windows
 * account on one computer, so a configuration saved on the portable drive could not be opened on the next PC.
 * A passphrase goes with the person.
 *
 * Format: "RTUN1" | salt (16) | nonce (12) | tag (16) | ciphertext. The key comes from scrypt over the passphrase and
 * a fresh salt every time a file is written, so a nonce is never used twice with one key.
 */
const crypto = require('crypto');

const MAGIC = Buffer.from('RTUN1');
const SALT = 16;
const NONCE = 12;
const TAG = 16;
const MIN_PASSPHRASE = 8;
// Costly enough to slow a guesser, quick enough to wait for (about a quarter of a second)
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

function keyFor(passphrase, salt) {
  return crypto.scryptSync(String(passphrase).normalize('NFKC'), salt, 32, SCRYPT);
}

function seal(text, passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) {
    throw new Error(`The passphrase needs at least ${MIN_PASSPHRASE} characters.`);
  }
  const salt = crypto.randomBytes(SALT);
  const nonce = crypto.randomBytes(NONCE);
  const cipher = crypto.createCipheriv('chacha20-poly1305', keyFor(passphrase, salt), nonce, { authTagLength: TAG });
  cipher.setAAD(MAGIC);
  const body = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return Buffer.concat([MAGIC, salt, nonce, cipher.getAuthTag(), body]);
}

function open(file, passphrase) {
  const bad = new Error('That passphrase does not open the saved tunnel, or the file is damaged.');
  const data = Buffer.from(file);
  if (data.length < MAGIC.length + SALT + NONCE + TAG || !data.subarray(0, MAGIC.length).equals(MAGIC)) throw bad;
  let at = MAGIC.length;
  const salt = data.subarray(at, at += SALT);
  const nonce = data.subarray(at, at += NONCE);
  const tag = data.subarray(at, at += TAG);
  try {
    const decipher = crypto.createDecipheriv('chacha20-poly1305', keyFor(passphrase || '', salt), nonce, { authTagLength: TAG });
    decipher.setAAD(MAGIC);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data.subarray(at)), decipher.final()]).toString('utf8');
  } catch {
    throw bad;
  }
}

module.exports = { seal, open, MIN_PASSPHRASE };
