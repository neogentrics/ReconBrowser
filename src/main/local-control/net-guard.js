'use strict';

/**
 * Checks requests by where they really go, not only by the name in the address.
 * Has no Electron import: sessions are passed in.
 *
 * A session that uses a proxy is judged by name only. The proxy looks names up
 * and makes the connection, so the server address seen here is the proxy's, and
 * looking the name up here would send it around the proxy.
 */

const { isLocalIp, isLocalHost, localSubnets } = require('./addresses');

const WEB = new Set(['http:', 'https:', 'ws:', 'wss:']);
const REMEMBERED = 200; // sites kept per tab

const parse = (url) => {
  try {
    return new URL(url);
  } catch {
    return null;
  }
};

class NetGuard {
  /** @param {object} [o]  `subnets` returns this computer's networks (replaced in tests) */
  constructor({ subnets = localSubnets, resolveTimeout = 5_000 } = {}) {
    this.subnets = subnets;
    this.resolveTimeout = resolveTimeout;
    this.seen = new Map(); // webContents id -> Map(origin -> 'local' | 'public')
  }

  async proxied(ses, url) {
    try {
      return !/^\s*DIRECT\b/.test(await ses.resolveProxy(url));
    } catch {
      return false;
    }
  }

  async lookUp(ses, host) {
    let timer;
    try {
      const found = await Promise.race([
        ses.resolveHost(host),
        new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('timed out')), this.resolveTimeout); })
      ]);
      return (found?.endpoints || []).map(e => e.address);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Remembers where a tab's pages and files came from. */
  record(contentsId, origin, where) {
    if (!Number.isInteger(contentsId)) return;
    let map = this.seen.get(contentsId);
    if (!map) this.seen.set(contentsId, map = new Map());
    if (map.get(origin) === 'local') return; // once local, it stays local for this tab
    map.delete(origin);
    map.set(origin, where);
    if (map.size > REMEMBERED) {
      const oldest = [...map].find(([, w]) => w !== 'local');
      if (oldest) map.delete(oldest[0]);
    }
  }

  forget(contentsId) {
    this.seen.delete(contentsId);
  }

  /** Judges a response by the server it came from. 'local', 'public' or 'unknown'. */
  async judgeResponse(ses, details) {
    const url = parse(details.url);
    if (!url || !WEB.has(url.protocol) || !details.ip || details.fromCache) return 'unknown';
    if (await this.proxied(ses, details.url)) return 'unknown';
    const where = isLocalIp(details.ip, this.subnets()) ? 'local' : 'public';
    this.record(details.webContentsId, url.origin, where);
    return where;
  }

  /** Why a request from the Claude container must not be made, or null. */
  async requestRefusal(ses, address) {
    const url = parse(address);
    if (!url) return 'unreadable address';
    if (!WEB.has(url.protocol)) return null;
    const subnets = this.subnets();
    if (isLocalHost(url.hostname, subnets)) return 'local address';
    if (await this.proxied(ses, address)) return null;
    const found = await this.lookUp(ses, url.hostname);
    // A name that can't be looked up fails by itself, and the response is checked too
    return found?.some(ip => isLocalIp(ip, subnets)) ? 'name points to a local address' : null;
  }

  /** Why a tab showing this address must not be read, or null. */
  async pageRefusal(ses, contentsId, address) {
    const url = parse(address);
    if (!url) return 'unreadable address';
    const subnets = this.subnets();
    if (isLocalHost(url.hostname, subnets)) return 'local address';
    const known = this.seen.get(contentsId)?.get(url.origin);
    if (known === 'local') return 'served from a local address';
    if (await this.proxied(ses, address)) return null;
    const found = await this.lookUp(ses, url.hostname);
    if (found?.length) return found.some(ip => isLocalIp(ip, subnets)) ? 'name points to a local address' : null;
    return known === 'public' ? null : 'the address could not be checked';
  }

  /**
   * Why a picture of the tab must not be taken, or null. A picture shows embedded
   * frames too, so each one has to be a public page.
   */
  async framesRefusal(ses, contentsId, frameUrls) {
    const subnets = this.subnets();
    const refusal = 'the page shows something from a local address';
    const toLookUp = new Map(); // one address for each host
    for (const address of frameUrls) {
      const url = parse(address);
      if (!url || !WEB.has(url.protocol)) continue; // about:, data: and blob: hold what the page made
      if (isLocalHost(url.hostname, subnets) || this.seen.get(contentsId)?.get(url.origin) === 'local') return refusal;
      toLookUp.set(url.hostname, address);
    }
    const local = await Promise.all([...toLookUp].map(async ([host, address]) => {
      if (await this.proxied(ses, address)) return false;
      return Boolean((await this.lookUp(ses, host))?.some(ip => isLocalIp(ip, subnets)));
    }));
    return local.some(Boolean) ? refusal : null;
  }
}

module.exports = { NetGuard };
