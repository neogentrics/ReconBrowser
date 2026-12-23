'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const containerRules = require('../renderer/container-rules.js');

function getUserDataPath() {
  try {
    const electron = require('electron');
    if (electron && electron.app && typeof electron.app.getPath === 'function') {
      return electron.app.getPath('userData');
    }
  } catch {}
  return process.env.APPDATA ? path.join(process.env.APPDATA, 'recon-browser') : path.join(os.tmpdir(), 'recon-browser');
}

function getElectronSession() {
  try {
    const electron = require('electron');
    if (electron && electron.session) {
      return electron.session;
    }
  } catch {}
  return null;
}

const DEFAULT_CONTAINERS = [
  { id: 'default', name: 'Default', icon: '🌐', color: '#7c3aed', proxy: '', isDefault: true },
  { id: 'research', name: 'Research', icon: '🔬', color: '#06b6d4', proxy: '', isDefault: false },
  { id: 'work', name: 'Work', icon: '💼', color: '#3b82f6', proxy: '', isDefault: false },
  { id: 'personal', name: 'Personal', icon: '👤', color: '#f59e0b', proxy: '', isDefault: false },
  { id: 'finance', name: 'Finance', icon: '💳', color: '#10b981', proxy: '', isDefault: false },
  { id: 'social', name: 'Social', icon: '💬', color: '#ec4899', proxy: '', isDefault: false }
];

// A rule Chromium cannot use, so every request fails and nothing is contacted
const BLOCKED_PROXY = 'blocked://proxy-unusable';

// setProxy() can finish before lookups use the new setting, so the first answer
// afterwards may still describe the old one. The block above is the one setting
// that answers with nothing, which makes the change to and from it visible.
const TRIAL_PARTITION = 'recon_proxy_trial'; // in memory only, and no tab uses it
const PROBES = ['http://proxy-check.invalid/', 'https://proxy-check.invalid/'];
const SETTLE_MS = 5000;

// The page a proxy test loads (the Containers page says so), on a session no tab uses
const PROXY_TEST_URL = 'https://duckduckgo.com/';
const TEST_PARTITION = 'recon_proxy_test';

async function proxyAnswers(ses) {
  const answers = [];
  for (const probe of PROBES) answers.push((await ses.resolveProxy(probe)).trim());
  return answers;
}

/** Asks until the answers pass the test. False if they never do. */
async function settles(ses, passes, timeout) {
  const end = Date.now() + timeout;
  while (!passes(await proxyAnswers(ses))) {
    if (Date.now() >= end) return false;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  return true;
}

const isBlocked = (answers) => answers.every(a => !a);

/** True when an answer offers a direct connection, first or as a fallback. */
const offersDirect = (answer) => answer.split(';').some(way => way.trim().startsWith('DIRECT'));

/** Puts the block on a session, and returns once lookups show it. */
async function block(ses, timeout) {
  await ses.setProxy({ mode: 'fixed_servers', proxyRules: BLOCKED_PROXY });
  if (!await settles(ses, isBlocked, timeout)) throw new Error('the browser did not confirm the block');
}

/** Throws unless every web request would use the proxy. Leaves ses on the setting. */
async function tryProxy(ses, rules, timeout) {
  await block(ses, timeout);
  await ses.setProxy({ mode: 'fixed_servers', proxyRules: rules });
  // The block answers with nothing, so any other answer comes from the new setting
  if (!await settles(ses, answers => !isBlocked(answers), timeout)) throw new Error('it leads to no proxy');
  // Ask again: the change may have arrived between two of the lookups above
  if ((await proxyAnswers(ses)).some(offersDirect)) throw new Error('some requests would connect directly');
}

class ContainerManager {
  constructor(customPath = null, { settleMs = SETTLE_MS } = {}) {
    this.settleMs = settleMs;
    const baseDir = getUserDataPath();
    if (!fs.existsSync(baseDir)) {
      try { fs.mkdirSync(baseDir, { recursive: true }); } catch {}
    }
    this.containersPath = customPath || path.join(baseDir, 'recon_containers.json');
    this.containers = this.loadContainers();
    // Sessions cannot be used until the app is ready: see applyAllProxies()
    this.proxyWork = Promise.resolve();
    this.proxied = new WeakSet(); // sessions a container's proxy has been put on
    this.proxyTests = Promise.resolve();
  }

  loadContainers() {
    if (!fs.existsSync(this.containersPath)) {
      this.saveContainers(DEFAULT_CONTAINERS);
      return DEFAULT_CONTAINERS;
    }

    try {
      const raw = fs.readFileSync(this.containersPath, 'utf8');
      const parsed = JSON.parse(raw || '[]');
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch (err) {
      console.error('[Containers] Failed to load recon_containers.json:', err);
    }
    return DEFAULT_CONTAINERS;
  }

  saveContainers(items) {
    this.containers = items;
    try {
      const tmp = `${this.containersPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(items, null, 2), 'utf8');
      fs.renameSync(tmp, this.containersPath);
      return true;
    } catch (err) {
      console.error('[Containers] Failed to save containers:', err);
      return false;
    }
  }

  getAll() {
    return this.containers;
  }

  getContainer(id) {
    if (!id || id === 'ephemeral') {
      return { id: 'ephemeral', name: 'Ephemeral (Burn on Close)', icon: '🔥', color: '#ef4444', proxy: '', isEphemeral: true };
    }
    return this.containers.find(c => c.id === id) || this.containers[0];
  }

  getPartitionKey(containerId, isEphemeral = false, ephemeralId = null) {
    if (isEphemeral || containerId === 'ephemeral') {
      return `recon_ephemeral_${ephemeralId || Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
    }
    if (!containerId || containerId === 'default') {
      return 'persist:recon_default';
    }
    return `persist:recon_container_${containerId}`;
  }

  saveContainer({ id, name, icon, color, proxy, sites }) {
    const fields = {
      name: String(name || '').trim().slice(0, 40) || 'New Container',
      icon: Array.from(String(icon || '').trim()).slice(0, 8).join('') || '📦',
      color: /^#[0-9a-f]{6}$/i.test(color || '') ? color : '#7c3aed',
      proxy: String(proxy || '').trim()
    };
    // Left out means "as before", so that an older caller does not empty the list
    if (sites !== undefined) fields.sites = containerRules.cleanSites(sites);

    let saved = id ? this.containers.find(c => c.id === id) : null;
    if (saved) {
      Object.assign(saved, fields);
    } else {
      saved = { id: `custom_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`, ...fields, isDefault: false };
      this.containers.push(saved);
    }
    // A site is kept for one container only: the one saved last has it
    for (const other of this.containers) {
      if (other !== saved && other.sites && fields.sites) other.sites = other.sites.filter(site => !fields.sites.includes(site));
    }
    this.saveContainers(this.containers);
    this.applyProxyForContainer(saved);
    return saved;
  }

  deleteContainer(id) {
    if (!id || id === 'default') return false;
    this.clearContainerData(id).catch(() => {});
    this.containers = this.containers.filter(c => c.id !== id);
    this.saveContainers(this.containers);
    return true;
  }

  async clearContainerData(id) {
    const session = getElectronSession();
    if (!session) return true;
    const partitionKey = this.getPartitionKey(id);
    try {
      const ses = session.fromPartition(partitionKey);
      await ses.clearStorageData();
      await ses.clearCache();
      await ses.clearAuthCache?.(); // names and passwords a site asked for in its own box
      return true;
    } catch (err) {
      console.error(`[Containers] Error clearing data for partition ${partitionKey}:`, err);
      return false;
    }
  }

  async wipeEphemeralPartition(partitionKey) {
    if (!partitionKey || !partitionKey.startsWith('recon_ephemeral_')) return false;
    const session = getElectronSession();
    if (!session) return true;
    try {
      const ses = session.fromPartition(partitionKey);
      await ses.clearStorageData();
      await ses.clearCache();
      return true;
    } catch (err) {
      console.error(`[Containers] Error wiping ephemeral partition ${partitionKey}:`, err);
      return false;
    }
  }

  /**
   * The container a site is kept for, when this session belongs to a different one. Null when nothing has to move: the site is
   * not kept anywhere, the tab is already in the right place, or it is a private or Claude tab, which are never moved.
   */
  assignedElsewhere(ses, address) {
    const target = containerRules.assignedContainer(this.containers, address);
    const session = getElectronSession();
    if (!target || !session) return null;
    const here = this.containers.find(c => session.fromPartition(this.getPartitionKey(c.id)) === ses);
    return here && here.id !== target ? target : null;
  }

  /** Loads one small page through a proxy, to say whether it connects. One test at a time. */
  testProxy(rules, options = {}) {
    const run = this.proxyTests.then(() => this.runProxyTest(String(rules || '').trim(), options));
    this.proxyTests = run.catch(() => {});
    return run;
  }

  async runProxyTest(rules, { url = PROXY_TEST_URL, timeoutMs = 10000 } = {}) {
    const session = getElectronSession();
    if (!session || !rules) return { ok: false, reason: 'setting' };
    const ses = session.fromPartition(TEST_PARTITION);
    try {
      // Fails rather than go around: the same check a container's own proxy has to pass
      await tryProxy(ses, rules, this.settleMs);
    } catch {
      return { ok: false, reason: 'setting' };
    }
    try {
      await ses.closeAllConnections();
      await ses.fetch(url, { method: 'HEAD', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(timeoutMs) });
      return { ok: true };
    } catch {
      return { ok: false, reason: 'connect' };
    } finally {
      await ses.closeAllConnections();
    }
  }

  /**
   * Applies every saved proxy. Call once the app is ready and before any tab
   * opens. Containers without one are left on the system's own proxy settings.
   */
  applyAllProxies() {
    for (const c of this.containers) {
      if ((c.proxy || '').trim()) this.applyProxyForContainer(c);
    }
    return this.proxiesApplied();
  }

  /**
   * True when this session is on a container's proxy. It stays true for tabs left
   * open after their container is deleted, because their session keeps the proxy.
   */
  hasProxy(ses) {
    return this.proxied.has(ses);
  }

  /** Resolves when every proxy asked for so far is in place. */
  proxiesApplied() {
    return this.proxyWork;
  }

  applyProxyForContainer(container) {
    if (!container) return this.proxiesApplied();
    const partitionKey = this.getPartitionKey(container.id);
    const rules = container.proxy;
    this.proxyWork = this.proxyWork.then(() => this.applyProxyForPartition(partitionKey, rules));
    return this.proxyWork;
  }

  /**
   * A container with a proxy never connects directly. Its session is blocked until
   * the setting has passed on a trial session, and stays blocked if it does not.
   * Calls run one at a time (see applyProxyForContainer), so they share the trial.
   */
  async applyProxyForPartition(partitionKey, proxyRules) {
    const session = getElectronSession();
    if (!session || !partitionKey) return;
    const rules = (proxyRules || '').trim();
    try {
      const ses = session.fromPartition(partitionKey);
      if (rules) this.proxied.add(ses);
      else this.proxied.delete(ses);
      if (!rules) {
        // Not { proxyRules: '' }, which means "connect directly" and skips the system proxy
        await ses.setProxy({ mode: 'system' });
      } else {
        try {
          await block(ses, this.settleMs);
          await tryProxy(session.fromPartition(TRIAL_PARTITION), rules, this.settleMs);
          await ses.setProxy({ mode: 'fixed_servers', proxyRules: rules });
          if (!await settles(ses, answers => !isBlocked(answers), this.settleMs)) {
            throw new Error('the browser did not confirm it');
          }
        } catch (err) {
          console.error(`[Containers] Blocking ${partitionKey}: its proxy setting cannot be used (${err.message})`);
          // Unconfirmed or not, the block is set, and open connections are still closed below
          await block(ses, this.settleMs).catch(again => console.error(`[Containers] ${partitionKey}: ${again.message}`));
        }
      }
      // Connections already open would keep using the old setting
      await ses.closeAllConnections();
    } catch (err) {
      console.error(`[Containers] Failed to set proxy for ${partitionKey}:`, err.message);
    }
  }
}

module.exports = {
  ContainerManager,
  DEFAULT_CONTAINERS
};
