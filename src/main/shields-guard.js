'use strict';

/**
 * Recon Shields request blocking. Every tab has its own session partition and
 * Electron's webRequest handlers belong to one session, so `attach` is called for
 * each session as it is created.
 * Has no Electron import, so it can be tested with plain objects.
 */

const WEB_PROTOCOLS = new Set(['http:', 'https:', 'ws:', 'wss:']);
const MEDIA_FILE = /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)(\?.*)?$/i;

/** Reads `||domain^` and `||domain/path` rules. A path rule blocks only that path. */
function parseFilterList(text) {
  const rules = [];
  for (const line of String(text).split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || /^[!#[@]/.test(trimmed)) continue;
    const body = trimmed.replace(/^\|\|/, '').replace(/\$.*$/, '').replace(/\^.*$/, '');
    const slash = body.indexOf('/');
    const domain = (slash === -1 ? body : body.slice(0, slash)).trim().toLowerCase();
    const path = slash === -1 ? '' : body.slice(slash).replace(/\*.*$/, '').trim();
    if (domain) rules.push({ domain, path: path === '/' ? '' : path });
  }
  return rules;
}

const isWithin = (host, domain) => host === domain || host.endsWith('.' + domain);

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** True when the request, its referrer or the tab's page is on a site the user paused. */
function isPaused(pausedHosts, hosts) {
  if (!pausedHosts || pausedHosts.size === 0) return false;
  const strip = (h) => h.replace(/^www\./, '');
  for (const host of hosts) {
    if (!host) continue;
    for (const paused of pausedHosts) {
      const a = strip(host);
      const b = strip(paused.toLowerCase().trim());
      if (a === b || a.endsWith('.' + b) || b.endsWith('.' + a)) return true;
    }
  }
  return false;
}

/**
 * What each tab has started to load and does not show yet. `watch` is given every
 * web contents as it is made.
 */
function createPageHeadings() {
  const headings = new Map();
  function watch(contents) {
    const id = contents.id;
    const note = (details) => {
      if (details.isMainFrame && !details.isSameDocument) headings.set(id, details.url);
    };
    contents.on('did-start-navigation', note);
    contents.on('did-redirect-navigation', note);
    // An earlier page can arrive after a later one has started, which it must not undo
    contents.on('did-navigate', (_event, url) => {
      if (headings.get(id) === url) headings.delete(id);
    });
    // Downloads, empty answers and stopped loads end without a page
    contents.on('did-stop-loading', () => headings.delete(id));
    contents.once('destroyed', () => headings.delete(id));
  }
  return { watch, of: (id) => headings.get(id) || '' };
}

/**
 * @param {object} options
 * @param {{domain: string, path: string}[]} options.rules  from parseFilterList
 * @param {(host: string) => boolean} [options.isDomainBlocked]  the extra Shields 2.0 list
 * @param {(request: object) => boolean} [options.isListed]  the downloaded filter lists
 * @param {() => boolean} options.isEnabled  the global switch
 * @param {Set<string>} options.pausedHosts  sites the user paused
 * @param {(webContentsId: number) => string} [options.pageUrlOf]  the page a tab is showing
 * @param {(webContentsId: number) => string} [options.headingOf]  the page it has started to load, until it shows it
 * @param {(host: string) => string|null} [options.knownBad]  the listed name covering a known bad host
 * @param {(request: object, host: string, listed: string) => void} [options.onKnownBad]
 */
function createShieldsGuard({
  rules,
  isDomainBlocked = () => false,
  isListed = () => false,
  isEnabled,
  pausedHosts,
  pageUrlOf = () => '',
  headingOf = () => '',
  cleanNavigation = () => null,
  log = () => {},
  onBlocked = () => {},
  onMedia = () => {},
  knownBad = () => null,
  onKnownBad = () => {}
}) {
  const attached = new WeakSet();

  /**
   * The page behind a request. A tab's address changes a moment after a new page
   * starts asking for things, so until then it names the page before. When it
   * differs from what the tab has started to load, neither is taken on its own:
   * the page a request came from settles it, and a pause on the page counts only
   * if it covers both.
   */
  function pageBehind(details) {
    const id = details.webContentsId;
    const shown = id ? hostOf(pageUrlOf(id)) : '';
    const heading = id ? hostOf(headingOf(id)) : '';
    const referrer = hostOf(details.referrer);
    const either = [shown, heading].filter(Boolean);
    const agreed = either.every(h => h === either[0]) ? either[0] : '';
    return {
      referrer,
      host: agreed || referrer || heading || shown,
      isPaused: either.length > 0 && either.every(h => isPaused(pausedHosts, [h]))
    };
  }

  /** Whether the user's pause lets this request through: the address, what asked for it, or the page. */
  const excused = (host, page) => page.isPaused || isPaused(pausedHosts, [host, page.referrer]);

  /** Why a request should be blocked, or null to let it through. */
  function blockReason(url, pageHost, resourceType) {
    const host = url.hostname.toLowerCase();
    const rule = rules.find(r => isWithin(host, r.domain) && url.pathname.startsWith(r.path));
    if (rule) {
      // A site you are on may load its own files
      return isWithin(pageHost, rule.domain) ? null : 'Suffix Tracker Filter';
    }
    if (isDomainBlocked(host) && !isWithin(pageHost, host)) return 'Shields 2.0 Subscription';
    return isListed({ url, resourceType, pageHost }) ? 'Filter List' : null;
  }

  function decide(details) {
    let url;
    try {
      url = new URL(details.url);
    } catch {
      return {};
    }
    if (!WEB_PROTOCOLS.has(url.protocol)) return {};

    const entry = {
      url: details.url,
      host: url.hostname.toLowerCase(),
      method: details.method,
      resourceType: details.resourceType
    };
    const allow = (reason) => {
      log(details.webContentsId, { ...entry, blocked: false, reason });
      if (details.resourceType === 'media' || MEDIA_FILE.test(details.url)) onMedia(details);
      return {};
    };

    // Known scam and malware sites have their own switch, so this comes before the
    // global one. It covers pages the user opens too. A paused site is left alone:
    // for a page, the site being opened; for what a page loads, the page as well.
    const listed = knownBad(entry.host);
    if (listed) {
      const paused = details.resourceType === 'mainFrame'
        ? isPaused(pausedHosts, [entry.host])
        : excused(entry.host, pageBehind(details));
      if (!paused) {
        log(details.webContentsId, { ...entry, blocked: true, reason: 'Known scam or malware site' });
        onKnownBad(details, entry.host, listed);
        return { cancel: true };
      }
    }

    if (!isEnabled()) return allow('Shields Global Disabled');

    // A page the user opens is never cancelled, only what pages load. Its address
    // may lose tracking parameters.
    if (details.resourceType === 'mainFrame') {
      const redirectURL = cleanNavigation(details);
      if (!redirectURL) return allow('Allowed');
      log(details.webContentsId, { ...entry, blocked: false, reason: 'Tracking Parameters Removed' });
      return { redirectURL };
    }

    const page = pageBehind(details);
    if (excused(entry.host, page)) return allow('Site Shield Paused');

    const reason = blockReason(url, page.host, details.resourceType);
    if (!reason) return allow('Allowed');

    log(details.webContentsId, { ...entry, blocked: true, reason });
    onBlocked(details, entry.host);
    return { cancel: true };
  }

  function handle(details, callback) {
    let result = {};
    try {
      result = decide(details);
    } catch (err) {
      console.warn('[Recon Shields] Request check failed:', err.message);
    }
    callback({ cancel: false, ...result });
  }

  /** Safe to call more than once: a session keeps only one onBeforeRequest handler. */
  function attach(ses) {
    if (!ses || attached.has(ses)) return false;
    attached.add(ses);
    ses.webRequest.onBeforeRequest(handle);
    return true;
  }

  return { attach, handle };
}

module.exports = { createShieldsGuard, createPageHeadings, parseFilterList, isPaused, hostOf };
