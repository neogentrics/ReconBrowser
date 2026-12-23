'use strict';

/**
 * The connections the user made, one key each. Keys are saved only through the
 * system's safe storage. Without one they last until the app quits. Has no
 * Electron import: the safe storage is passed in.
 */

const fs = require('node:fs');
const path = require('node:path');
const { newKey, cleanLine, LinkError } = require('../../cli/wire');

const MAX_CONNECTIONS = 20;
const PERMISSIONS = Object.freeze(['read']);

class Connections {
  /**
   * @param {object} o
   * @param {string} o.folder
   * @param {{available: () => boolean, encrypt: (s: string) => Buffer, decrypt: (b: Buffer) => string}} o.safe
   */
  constructor({ folder, safe, now = Date.now }) {
    this.file = path.join(folder, 'connections.bin');
    this.safe = safe;
    this.now = now;
    this.items = null;
    this.unreadable = false; // a file we couldn't open is never written over
  }

  get persistent() {
    return Boolean(this.safe.available()) && !this.unreadable;
  }

  load() {
    if (this.items) return this.items;
    this.items = [];
    let raw;
    try {
      raw = fs.readFileSync(this.file);
    } catch (err) {
      // Nothing saved: the key store is not asked, which can stall the whole app when it is locked
      if (err.code !== 'ENOENT') this.unreadable = true;
      return this.items;
    }
    if (!this.safe.available()) return this.items;
    try {
      const parsed = JSON.parse(this.safe.decrypt(raw));
      if (!Array.isArray(parsed)) throw new Error('not a list');
      this.items = parsed.filter(c => c && typeof c.id === 'string' && typeof c.secret === 'string');
    } catch {
      this.unreadable = true;
    }
    return this.items;
  }

  save() {
    if (!this.persistent) return false; // kept in memory, never in plain text
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
      const temporary = `${this.file}.tmp`;
      fs.writeFileSync(temporary, this.safe.encrypt(JSON.stringify(this.items)), { mode: 0o600 });
      fs.renameSync(temporary, this.file);
      return true;
    } catch (err) {
      console.error('[Claude link] Could not save the connections:', err.message);
      return false;
    }
  }

  /** What may be shown. Never the secrets. */
  list() {
    return this.load().map(({ id, name, permissions, created, lastUsed }) => ({ id, name, permissions, created, lastUsed }));
  }

  get count() {
    return this.load().length;
  }

  /** The new key is returned here and nowhere else. */
  add(name) {
    const shown = cleanLine(name, 60);
    if (!shown) throw new LinkError('bad_request', 'Give the connection a name.');
    if (this.load().length >= MAX_CONNECTIONS) throw new LinkError('bad_request', 'Revoke a connection you no longer use first.');
    const { id, secret, key } = newKey();
    this.items.push({ id, secret, name: shown, permissions: [...PERMISSIONS], created: this.now(), lastUsed: null });
    this.save();
    return { id, name: shown, key };
  }

  revoke(id) {
    const before = this.load().length;
    this.items = this.items.filter(c => c.id !== id);
    if (this.items.length === before) return false;
    this.save();
    return true;
  }

  /** For the handshake only. */
  find(id) {
    return this.load().find(c => c.id === id) || null;
  }

  touch(id) {
    const item = this.find(id);
    if (!item) return;
    const now = this.now();
    // Saved at most once a minute: it is only shown in Settings
    const stale = !item.lastUsed || now - item.lastUsed > 60_000;
    item.lastUsed = now;
    if (stale) this.save();
  }
}

module.exports = { Connections, PERMISSIONS, MAX_CONNECTIONS };
