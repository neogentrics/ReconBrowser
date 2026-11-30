'use strict';

/**
 * Known scam, phishing and malware sites: a small list bundled with the app and,
 * only if the user turns it on, a downloaded copy of a public list. Addresses are
 * checked here, on this computer. A list is downloaded whole, so nothing about
 * what is visited is sent to anyone. Has no Electron import: `fetch` is passed in.
 */

const fs = require('fs');
const path = require('path');

// Public lists that need no account or key, and whose terms allow this use
const FEEDS = [
  {
    id: 'cert-pl',
    name: 'CERT Polska Warning List',
    url: 'https://hole.cert.pl/domains/v2/domains.txt'
  }
];

const REFRESH_AFTER_MS = 6 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 60 * 60 * 1000;
const MAX_BYTES = 25 * 1024 * 1024;
const MIN_ENTRIES = 100;
const TIMEOUT_MS = 60000;
// CERT Polska takes a name off its list after six months, so a bundled copy of
// that list stops being used by then
const SNAPSHOT_LASTS_MS = 183 * 24 * 60 * 60 * 1000;

/**
 * Services where anyone can publish under their own name. One name there can be
 * listed, never the whole service.
 */
const SHARED_SUFFIXES = [
  'azureedge.net', 'azurewebsites.net', 'b-cdn.net', 'blogspot.com', 'canva.site', 'cloudfront.net', 'de.com',
  'duckdns.org', 'eu.com', 'firebaseapp.com', 'framer.app', 'github.io', 'gitlab.io', 'glitch.me', 'godaddysites.com',
  'herokuapp.com', 'it.com', 'jimdofree.com', 'lovable.app', 'myshopify.com', 'netlify.app', 'on-forge.com', 'onrender.com',
  'pages.dev', 'r2.dev', 'replit.app', 'sakura.ne.jp', 'square.site', 'storage.googleapis.com', 'surge.sh',
  'trycloudflare.com', 'uk.com', 'us.com', 'vercel.app', 'web.app', 'webflow.io', 'weebly.com', 'wixsite.com',
  'wordpress.com', 'workers.dev', 'wpengine.com'
];
// Cloud storage, where the owner's name comes before a part naming the service
const SHARED_SHAPES = [
  /^[a-z0-9_.-]+\.s3[a-z0-9.-]*\.amazonaws\.com$/,
  /^[a-z0-9-]+\.blob\.core\.windows\.net$/,
  /^[a-z0-9-]+\.z\d+\.web\.core\.windows\.net$/
];

const HOST_NAME = /^(?:[a-z0-9_-]{1,63}\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const ENDING_PAIR = /^(ac|co|com|edu|gov|net|org)\.[a-z]{2}$/;

/** `name`, then each shorter name it is part of, down to two labels. */
function* namesIn(host) {
  const labels = host.split('.');
  for (let from = 0; from < labels.length - 1; from++) yield labels.slice(from).join('.');
}

const SHARED = new Set(SHARED_SUFFIXES);

// A whole feed is checked as it loads, so these only slice and look up
function isOnSharedService(host) {
  for (let dot = host.indexOf('.'); dot !== -1; dot = host.indexOf('.', dot + 1)) {
    if (SHARED.has(host.slice(dot + 1))) return true;
  }
  return (host.endsWith('.amazonaws.com') || host.endsWith('.windows.net')) && SHARED_SHAPES.some(shape => shape.test(host));
}

/**
 * Whether a list may block this host. A mistaken or tampered list must not be
 * able to block a well-known site, a whole shared service or a whole ending.
 */
function isBlockable(host, wellKnown = new Set()) {
  if (host.length > 253 || !HOST_NAME.test(host) || SHARED.has(host)) return false;
  if (host.length < 12 && ENDING_PAIR.test(host)) return false;
  if (isOnSharedService(host)) return true;
  if (wellKnown.has(host)) return false;
  for (let dot = host.indexOf('.'); dot !== -1 && host.indexOf('.', dot + 1) !== -1; dot = host.indexOf('.', dot + 1)) {
    if (wellKnown.has(host.slice(dot + 1))) return false;
  }
  return true;
}

/** One host per line, or hosts-file lines such as `0.0.0.0 name`. `#` starts a comment. */
function parseHostList(text, wellKnown) {
  const hosts = new Set();
  for (const raw of String(text).split('\n')) {
    let line = raw.trim();
    if (line.includes('#')) line = line.slice(0, line.indexOf('#')).trim();
    // Most lines are just a name; only the others are worth taking apart
    if (line.includes(' ') || line.includes('\t')) {
      const words = line.split(/\s+/);
      line = words.length === 2 && (words[0] === '0.0.0.0' || words[0] === '127.0.0.1') ? words[1] : '';
    }
    if (line.endsWith('.')) line = line.slice(0, -1);
    if (!line) continue;
    const host = line.toLowerCase();
    if (isBlockable(host, wellKnown)) hosts.add(host);
  }
  return hosts;
}

/** The date in a `# snapshot: YYYY-MM-DD` line, in milliseconds, or null. */
function snapshotDate(text) {
  const found = /^#\s*snapshot:\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(String(text));
  const time = found ? Date.parse(found[1]) : NaN;
  return Number.isNaN(time) ? null : time;
}

class BadSites {
  /** `bundled` is a list of files that come with the app. */
  constructor({ dir, bundled = [], wellKnown = new Set(), fetch, now = Date.now, feeds = FEEDS, minEntries = MIN_ENTRIES }) {
    this.file = path.join(dir, 'recon_protection.json');
    this.cacheDir = path.join(dir, 'bad-site-lists');
    this.bundledFiles = bundled;
    this.wellKnown = wellKnown;
    this.fetch = fetch;
    this.now = now;
    this.feeds = feeds;
    this.minEntries = minEntries;
    this.settings = this.readSettings();
    this.bundled = new Set();
    this.downloaded = new Map(); // feed id -> Set
    this.allowed = new Set(); // for this run only
    this.error = '';
    this.triedAt = 0;
    this.running = null;
  }

  readSettings() {
    // Blocking is on unless turned off. Downloading is off unless turned on.
    const settings = { blockBadSites: true, updateLists: false, updatedAt: 0 };
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      settings.blockBadSites = saved.blockBadSites !== false;
      settings.updateLists = saved.updateLists === true;
      settings.updatedAt = Number(saved.updatedAt) || 0;
    } catch {}
    return settings;
  }

  writeSettings() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.settings, null, 2), 'utf8');
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (err) {
      console.error('[Recon Protection] Failed to save settings:', err.message);
    }
  }

  cachePath(feed) {
    return path.join(this.cacheDir, `${feed.id}.txt`);
  }

  /** Reads the bundled lists, and the saved downloads if updating is on. No network. */
  load() {
    this.bundled = new Set();
    for (const file of this.bundledFiles) {
      try {
        const text = fs.readFileSync(file, 'utf8');
        const dated = snapshotDate(text);
        if (dated !== null && this.now() - dated > SNAPSHOT_LASTS_MS) continue;
        for (const host of parseHostList(text, this.wellKnown)) this.bundled.add(host);
      } catch (err) {
        console.warn('[Recon Protection] Could not read a bundled list:', err.message);
      }
    }
    this.downloaded.clear();
    if (!this.settings.updateLists) return;
    for (const feed of this.feeds) {
      try {
        this.downloaded.set(feed.id, parseHostList(fs.readFileSync(this.cachePath(feed), 'utf8'), this.wellKnown));
      } catch {}
    }
  }

  /** The listed name that covers this host, or null when it may be loaded. */
  match(hostname) {
    if (!this.settings.blockBadSites) return null;
    const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
    for (const name of namesIn(host)) {
      if (this.allowed.has(name)) return null;
      if (this.bundled.has(name)) return name;
      for (const list of this.downloaded.values()) {
        if (list.has(name)) return name;
      }
    }
    return null;
  }

  /** "Continue anyway for this site": until the browser is closed. */
  allow(name) {
    if (typeof name === 'string' && name) this.allowed.add(name.toLowerCase());
  }

  /** What the Settings panel shows. */
  state() {
    return {
      blockBadSites: this.settings.blockBadSites,
      updateLists: this.settings.updateLists,
      bundled: this.bundled.size,
      downloaded: [...this.downloaded.values()].reduce((sum, list) => sum + list.size, 0),
      updatedAt: this.settings.updatedAt,
      updating: this.running !== null,
      error: this.error,
      feeds: this.feeds.map(({ name, url }) => ({ name, host: new URL(url).hostname }))
    };
  }

  /** Applies the switches in Settings. */
  save(next = {}) {
    if (typeof next.blockBadSites === 'boolean') this.settings.blockBadSites = next.blockBadSites;
    if (typeof next.updateLists === 'boolean') this.settings.updateLists = next.updateLists;
    if (!this.settings.updateLists) {
      this.downloaded.clear();
      this.settings.updatedAt = 0;
      this.error = '';
      this.triedAt = 0;
      try { fs.rmSync(this.cacheDir, { recursive: true, force: true }); } catch {}
    }
    this.writeSettings();
    return this.state();
  }

  /** Whether a download is wanted and due. */
  isDue() {
    const { blockBadSites, updateLists, updatedAt } = this.settings;
    if (!blockBadSites || !updateLists) return false;
    const complete = this.feeds.every(feed => this.downloaded.has(feed.id));
    if (complete && this.now() - updatedAt < REFRESH_AFTER_MS) return false;
    return !this.error || this.now() - this.triedAt >= RETRY_AFTER_MS;
  }

  /** Downloads the lists when due, or at once with `force`. A failure keeps what there is. */
  refresh({ force = false } = {}) {
    if (this.running) return this.running;
    if (!this.settings.blockBadSites || !this.settings.updateLists || !(force || this.isDue())) {
      return Promise.resolve(false);
    }
    this.triedAt = this.now();
    const job = (async () => {
      let failed = '';
      for (const feed of this.feeds) {
        try {
          const text = await this.fetchText(feed.url);
          const hosts = parseHostList(text, this.wellKnown);
          if (/^\s*</.test(text) || hosts.size < this.minEntries) throw new Error('the reply was not the list');
          if (!this.settings.updateLists) return false; // turned off while downloading
          fs.mkdirSync(this.cacheDir, { recursive: true });
          fs.writeFileSync(`${this.cachePath(feed)}.tmp`, text, 'utf8');
          fs.renameSync(`${this.cachePath(feed)}.tmp`, this.cachePath(feed));
          this.downloaded.set(feed.id, hosts);
        } catch (err) {
          failed = `${feed.name} could not be downloaded: ${err.message}`;
          console.warn(`[Recon Protection] ${failed}`);
        }
      }
      this.error = failed;
      if (!failed) {
        this.settings.updatedAt = this.now();
        this.writeSettings();
      }
      return !failed;
    })().finally(() => { this.running = null; });
    this.running = job;
    return job;
  }

  async fetchText(address) {
    // No cookies and no query: the same request whoever asks
    const response = await this.fetch(address, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.url && !response.url.startsWith('https://')) throw new Error('it moved to an address that is not https');
    if (!response.ok) throw new Error(`the server answered ${response.status}`);
    if (Number(response.headers?.get('content-length')) > MAX_BYTES) throw new Error('it is too large');
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new Error('it is too large');
    return text;
  }
}

module.exports = {
  BadSites, FEEDS, isBlockable, parseHostList, snapshotDate,
  SHARED_SUFFIXES, SNAPSHOT_LASTS_MS, REFRESH_AFTER_MS
};
