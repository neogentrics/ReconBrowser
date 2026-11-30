'use strict';

/**
 * What connected programs did, for the user to see and clear. It never holds page
 * text, pictures or keys. No part of the API or the terminal tool can reach it.
 */

const fs = require('node:fs');
const path = require('node:path');
const { cleanLine } = require('../../cli/wire');

const MAX_ENTRIES = 2000;
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;
const SPARE = 200; // the file is rewritten only after this many extra lines

/** A page for the log: its site and path, without the query or anything after #. */
function pageForLog(address) {
  try {
    const url = new URL(address);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '';
  }
}

const FIELDS = { connection: 60, action: 40, target: 2000, result: 20, reason: 200 };

class ActivityLog {
  constructor({ folder, now = Date.now }) {
    this.file = path.join(folder, 'activity.jsonl');
    this.now = now;
    this.entries = null;
    this.lines = 0;
  }

  load() {
    if (this.entries) return this.entries;
    let raw = '';
    try { raw = fs.readFileSync(this.file, 'utf8'); } catch {}
    const lines = raw.split('\n').filter(Boolean);
    this.lines = lines.length;
    this.entries = lines.map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    }).filter(e => e && Number.isFinite(e.at));
    this.trim();
    if (this.entries.length !== this.lines) this.rewrite();
    return this.entries;
  }

  trim() {
    const oldest = this.now() - MAX_AGE;
    this.entries = this.entries.filter(e => e.at >= oldest).slice(-MAX_ENTRIES);
  }

  rewrite() {
    try {
      if (!this.entries.length) {
        fs.rmSync(this.file, { force: true });
      } else {
        const temporary = `${this.file}.tmp`;
        fs.writeFileSync(temporary, this.entries.map(e => `${JSON.stringify(e)}\n`).join(''), { mode: 0o600 });
        fs.renameSync(temporary, this.file);
      }
      this.lines = this.entries.length;
    } catch (err) {
      console.error('[Claude link] Could not save the activity log:', err.message);
    }
  }

  /** Only the listed fields are kept, so content can't be logged by mistake. */
  add(event) {
    this.load();
    const entry = { at: this.now() };
    for (const [field, max] of Object.entries(FIELDS)) {
      if (event[field]) entry[field] = cleanLine(event[field], max);
    }
    if (Number.isInteger(event.size)) entry.size = event.size;
    this.entries.push(entry);
    this.trim();
    if (this.lines >= MAX_ENTRIES + SPARE) return this.rewrite();
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
      fs.appendFileSync(this.file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
      this.lines++;
    } catch (err) {
      console.error('[Claude link] Could not write the activity log:', err.message);
    }
  }

  /** Newest first. */
  list(limit = 200) {
    this.load();
    this.trim();
    return this.entries.slice(-limit).reverse();
  }

  clear() {
    this.entries = [];
    this.rewrite();
  }
}

module.exports = { ActivityLog, pageForLog, MAX_ENTRIES, MAX_AGE };
