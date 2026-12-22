'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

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

  saveContainer({ id, name, icon, color, proxy }) {
    const cleanName = (name || 'New Container').trim();
    const cleanIcon = (icon || '📦').trim();
    const cleanColor = (color || '#7c3aed').trim();
    const cleanProxy = (proxy || '').trim();

    if (id) {
      const idx = this.containers.findIndex(c => c.id === id);
      if (idx !== -1) {
        this.containers[idx].name = cleanName;
        this.containers[idx].icon = cleanIcon;
        this.containers[idx].color = cleanColor;
        this.containers[idx].proxy = cleanProxy;
        this.saveContainers(this.containers);
        this.applyProxyForContainer(this.containers[idx]);
        return this.containers[idx];
      }
    }

    const newId = `custom_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
    const newContainer = {
      id: newId,
      name: cleanName,
      icon: cleanIcon,
      color: cleanColor,
      proxy: cleanProxy,
      isDefault: false
    };
    this.containers.push(newContainer);
    this.saveContainers(this.containers);
    this.applyProxyForContainer(newContainer);
    return newContainer;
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
    // While the private tunnel is on, its rule (the block, or its proxy) is the only one a session may have
    const forced = this.proxyOverride ? this.proxyOverride() : null;
    if (forced && this.applyRuleToSession) {
      await this.applyRuleToSession(session.fromPartition(partitionKey), forced).catch(err => console.error(`[Containers] ${partitionKey}: ${err.message}`));
      return;
    }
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
