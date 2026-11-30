'use strict';

/**
 * Which filter lists are on, and their downloaded copies. Nothing is downloaded
 * until a list is turned on. Has no Electron import: `fetch` is passed in.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseList, FilterEngine } = require('./filter-lists');

const BUILT_IN = {
  easyprivacy: 'https://v.firebog.net/hosts/Easyprivacy.txt',
  fanboyAnnoyances: 'https://secure.fanboy.co.nz/fanboy-annoyance.txt'
};

const REFRESH_AFTER_MS = 4 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 15 * 1024 * 1024;
const TIMEOUT_MS = 30000;
const MAX_CUSTOM_LISTS = 20;

/** https, or http for a list served from this computer. */
function isListAddress(address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

class FilterSubscriptions {
  constructor({ dir, fetch, now = Date.now }) {
    this.file = path.join(dir, 'recon_filter_subscriptions.json');
    this.cacheDir = path.join(dir, 'filter-lists');
    this.fetch = fetch;
    this.now = now;
    this.choices = this.readChoices();
    this.status = {}; // address -> { state, rules, updatedAt, error }
    this.parsed = new Map(); // address -> parsed list
    this.downloads = new Map(); // address -> promise
    this.engine = new FilterEngine();
  }

  readChoices() {
    const choices = { easyprivacy: false, fanboyAnnoyances: false, customLists: [], updated: {} };
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      // Versions up to 1.10.1 saved a fixed list that no switch could change, so
      // it records no choice
      if (saved && !Array.isArray(saved)) {
        choices.easyprivacy = saved.easyprivacy === true;
        choices.fanboyAnnoyances = saved.fanboyAnnoyances === true;
        if (Array.isArray(saved.customLists)) choices.customLists = saved.customLists.filter(isListAddress);
        if (saved.updated && typeof saved.updated === 'object') choices.updated = saved.updated;
      }
    } catch {}
    return choices;
  }

  writeChoices() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.choices, null, 2), 'utf8');
      fs.renameSync(`${this.file}.tmp`, this.file);
      return true;
    } catch (err) {
      console.error('[Recon Shields] Failed to save filter list choices:', err.message);
      return false;
    }
  }

  wanted() {
    const { choices } = this;
    return [
      ...Object.keys(BUILT_IN).filter(name => choices[name]).map(name => BUILT_IN[name]),
      ...choices.customLists
    ];
  }

  cachePath(address) {
    return path.join(this.cacheDir, `${crypto.createHash('sha256').update(address).digest('hex').slice(0, 32)}.txt`);
  }

  /** What the Settings panel shows. */
  state() {
    const { easyprivacy, fanboyAnnoyances, customLists } = this.choices;
    const status = {};
    for (const address of this.wanted()) {
      status[address] = this.status[address] || { state: 'waiting' };
    }
    return { easyprivacy, fanboyAnnoyances, customLists: [...customLists], addresses: { ...BUILT_IN }, status };
  }

  rebuild() {
    this.engine = new FilterEngine(this.wanted().map(a => this.parsed.get(a)).filter(Boolean));
  }

  /** Loads the saved copies of the lists that are on. No network. */
  loadSaved() {
    for (const address of this.wanted()) {
      try {
        const list = parseList(fs.readFileSync(this.cachePath(address), 'utf8'));
        this.parsed.set(address, list);
        this.status[address] = { state: 'on', rules: list.used, updatedAt: this.choices.updated[address] || 0 };
      } catch {}
    }
    this.rebuild();
  }

  /** Downloads one list. A failure keeps the copy already in use. */
  download(address) {
    if (this.downloads.has(address)) return this.downloads.get(address);
    const before = this.status[address];
    this.status[address] = { ...before, state: 'downloading' };

    const job = (async () => {
      try {
        const text = await this.fetchText(address);
        const list = parseList(text);
        if (/^\s*</.test(text) || list.used === 0) throw new Error('That address did not return a filter list');
        if (!this.wanted().includes(address)) return; // turned off while downloading
        fs.mkdirSync(this.cacheDir, { recursive: true });
        fs.writeFileSync(this.cachePath(address), text, 'utf8');
        const updatedAt = this.now();
        this.choices.updated[address] = updatedAt;
        this.writeChoices();
        this.parsed.set(address, list);
        this.status[address] = { state: 'on', rules: list.used, updatedAt };
        this.rebuild();
      } catch (err) {
        console.warn(`[Recon Shields] Could not download ${address}: ${err.message}`);
        const kept = this.parsed.get(address);
        this.status[address] = {
          state: kept ? 'on' : 'failed',
          rules: kept ? kept.used : 0,
          updatedAt: this.choices.updated[address] || 0,
          error: err.message
        };
      } finally {
        this.downloads.delete(address);
      }
    })();
    this.downloads.set(address, job);
    return job;
  }

  async fetchText(address) {
    if (!isListAddress(address)) throw new Error('Filter list addresses must start with https://');
    const response = await this.fetch(address, { credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.url && !isListAddress(response.url)) throw new Error('The list moved to an address that is not https');
    if (!response.ok) throw new Error(`The server answered ${response.status}`);
    if (Number(response.headers?.get('content-length')) > MAX_BYTES) throw new Error('The list is too large');
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new Error('The list is too large');
    return text;
  }

  /** Applies the choices from Settings, downloading whatever is newly on. */
  async save(next = {}) {
    const before = new Set(this.wanted());
    for (const name of Object.keys(BUILT_IN)) {
      if (typeof next[name] === 'boolean') this.choices[name] = next[name];
    }
    if (Array.isArray(next.customLists)) {
      this.choices.customLists = [...new Set(next.customLists.filter(isListAddress))].slice(0, MAX_CUSTOM_LISTS);
    }
    const wanted = new Set(this.wanted());
    for (const address of before) {
      if (wanted.has(address)) continue;
      this.parsed.delete(address);
      delete this.status[address];
      delete this.choices.updated[address];
      try { fs.rmSync(this.cachePath(address), { force: true }); } catch {}
    }
    this.writeChoices();
    this.rebuild(); // a list turned off stops at once
    await Promise.all([...wanted].filter(a => !this.parsed.has(a)).map(a => this.download(a)));
    return this.state();
  }

  /** Downloads lists that are missing or a few days old. */
  refreshStale() {
    const due = this.wanted().filter(address =>
      !this.parsed.has(address) || this.now() - (this.choices.updated[address] || 0) > REFRESH_AFTER_MS);
    return Promise.all(due.map(a => this.download(a)));
  }
}

module.exports = { FilterSubscriptions, isListAddress, BUILT_IN };
