'use strict';

/**
 * Reads downloaded filter lists (Adblock Plus syntax, hosts files and plain domain
 * lists) and answers two questions: should this request be blocked, and which
 * elements should be hidden on this site.
 *
 * A list is somebody else's data. A rule that cannot be followed exactly is
 * skipped, never applied more widely than written, and a selector that could
 * break out of its style rule is dropped.
 * Has no Electron import, so it can be tested with plain objects.
 */

const HOSTNAME = /^(?=.{4,253}$)([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

// Adblock Plus type names, and what Electron calls the same requests
const TYPES = {
  script: 'script', image: 'image', stylesheet: 'stylesheet', object: 'object', font: 'font',
  media: 'media', ping: 'ping', websocket: 'webSocket', xmlhttprequest: 'xhr',
  subdocument: 'subFrame', popup: 'popup', other: 'other'
};

const isWithin = (host, domain) => host === domain || host.endsWith('.' + domain);

/** `a.b.example.com` -> itself, `b.example.com`, `example.com`, `com` */
function suffixes(host) {
  const labels = host.split('.');
  return labels.map((_, i) => labels.slice(i).join('.'));
}

// Without the public suffix list, the last two labels stand for "the same site".
// Where that is wrong (two sites under co.uk) a third-party rule does not apply.
const siteOf = (host) => host.split('.').slice(-2).join('.');

/** True when quotes and brackets close and nothing could end the style rule early. */
function isSafeSelector(selector) {
  if (!selector || selector.length > 1000 || /[{}<@\\\n\r]|\/\*|\*\//.test(selector)) return false;
  const open = [];
  let quote = '';
  for (const char of selector) {
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '(' || char === '[') {
      open.push(char === '(' ? ')' : ']');
    } else if (char === ')' || char === ']') {
      if (open.pop() !== char) return false;
    }
  }
  return !quote && open.length === 0;
}

/** The options after `$`, or null if any of them cannot be honoured. */
function parseOptions(text) {
  const rule = {};
  for (const raw of text.split(',')) {
    const option = raw.trim().toLowerCase();
    const negated = option.startsWith('~');
    const name = negated ? option.slice(1) : option;
    if (Object.hasOwn(TYPES, name)) {
      const key = negated ? 'notTypes' : 'types';
      (rule[key] ||= []).push(TYPES[name]);
    } else if (name === 'third-party') {
      rule.thirdParty = !negated;
    } else if (!negated && name.startsWith('domain=')) {
      for (const entry of name.slice('domain='.length).split('|')) {
        const exclude = entry.startsWith('~');
        const domain = exclude ? entry.slice(1) : entry;
        if (!HOSTNAME.test(domain)) return null;
        (rule[exclude ? 'notDomains' : 'domains'] ||= []).push(domain);
      }
    } else if (!negated && (name === 'generichide' || name === 'elemhide')) {
      rule[name] = true;
    } else {
      return null;
    }
  }
  return rule;
}

/** What follows the domain in `||domain...`, as a test of the path and query. */
function pathPattern(rest) {
  if (rest === '' || rest === '^') return undefined; // any address on the domain
  if (rest[0] !== '/' && rest[0] !== '^') return null; // a port, a wildcard host and the like
  const end = rest.endsWith('|') ? '$' : '';
  const body = (end ? rest.slice(0, -1) : rest)
    .replace(/[.+?${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    // Adblock's separator: the end, or anything that is not part of a name
    .replace(/\^/g, '(?:[^a-zA-Z0-9_.%-]|$)');
  return new RegExp('^' + body + end);
}

function emptyList() {
  return {
    block: new Map(), // domain -> true (everything) or an array of conditional rules
    allow: new Map(),
    hide: new Set(), // selectors for every site
    siteHide: new Map(), // domain -> Set
    siteShow: new Map(), // domain -> Set of selectors not to hide there
    showEverywhere: new Set(),
    noGenericHide: new Set(),
    noHide: new Set(),
    used: 0,
    skipped: 0
  };
}

const addTo = (map, key, value) => (map.get(key) || map.set(key, new Set()).get(key)).add(value);

function addNetworkRule(map, domain, rule) {
  const conditional = rule && Object.keys(rule).length > 0;
  const current = map.get(domain);
  if (current === true) return;
  if (!conditional) map.set(domain, true);
  else if (current) current.push(rule);
  else map.set(domain, [rule]);
}

function readCosmetic(list, line, marker) {
  const at = line.indexOf(marker);
  const selector = line.slice(at + marker.length).trim();
  const sites = line.slice(0, at).split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!isSafeSelector(selector) || selector.startsWith('+js') || selector.startsWith('^')) return false;
  // Exclusions (~site) and wildcard sites would need rules this does not have
  if (sites.some(s => !HOSTNAME.test(s))) return false;
  if (marker === '#@#') {
    if (sites.length === 0) list.showEverywhere.add(selector);
    for (const site of sites) addTo(list.siteShow, site, selector);
  } else if (sites.length === 0) {
    list.hide.add(selector);
  } else {
    for (const site of sites) addTo(list.siteHide, site, selector);
  }
  return true;
}

function readNetwork(list, line, adblockSyntax) {
  const hosts = line.match(/^(?:0\.0\.0\.0|127\.0\.0\.1|::1?)\s+([^\s#]+)/);
  if (hosts) {
    const domain = hosts[1].toLowerCase();
    if (!HOSTNAME.test(domain)) return false;
    list.block.set(domain, true);
    return true;
  }
  // In a plain list a bare name is a domain. In Adblock syntax it matches any
  // address containing the text, which is far wider, so it is skipped.
  if (!adblockSyntax && HOSTNAME.test(line.toLowerCase())) {
    list.block.set(line.toLowerCase(), true);
    return true;
  }

  const exception = line.startsWith('@@');
  let body = exception ? line.slice(2) : line;
  if (!body.startsWith('||')) return false;
  let options = {};
  const dollar = body.lastIndexOf('$');
  if (dollar !== -1) {
    options = parseOptions(body.slice(dollar + 1));
    if (!options) return false;
    body = body.slice(0, dollar);
  }
  const match = body.slice(2).match(/^([a-zA-Z0-9_.-]+)(.*)$/);
  if (!match) return false;
  const domain = match[1].toLowerCase();
  if (!HOSTNAME.test(domain)) return false;
  const path = pathPattern(match[2]);
  if (path === null) return false;

  const { generichide, elemhide, ...conditions } = options;
  if (generichide || elemhide) {
    // Only as a plain "leave this site alone"
    if (!exception || path || Object.keys(conditions).length > 0) return false;
    (elemhide ? list.noHide : list.noGenericHide).add(domain);
    return true;
  }
  addNetworkRule(exception ? list.allow : list.block, domain, path ? { ...conditions, path } : conditions);
  return true;
}

function parseList(text) {
  const list = emptyList();
  const lines = String(text).split(/\r?\n/);
  const adblockSyntax = lines.slice(0, 5).some(l => /^\[Adblock/i.test(l.trim()));
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('!') || line.startsWith('[')) continue;
    if (line.startsWith('#') && !line.startsWith('##') && !line.startsWith('#@#')) continue;
    let used;
    if (/#[?$%]#|#@[?$%]#/.test(line)) used = false; // extended syntax
    else if (line.includes('#@#')) used = readCosmetic(list, line, '#@#');
    else if (line.includes('##')) used = readCosmetic(list, line, '##');
    else used = readNetwork(list, line, adblockSyntax);
    list[used ? 'used' : 'skipped']++;
  }
  return list;
}

function ruleApplies(rule, request) {
  if (rule.path && !rule.path.test(request.path)) return false;
  if (rule.types && !rule.types.includes(request.type)) return false;
  if (rule.notTypes && rule.notTypes.includes(request.type)) return false;
  if (rule.thirdParty !== undefined && rule.thirdParty !== request.thirdParty) return false;
  if (rule.notDomains && rule.notDomains.some(d => isWithin(request.pageHost, d))) return false;
  if (rule.domains && !rule.domains.some(d => isWithin(request.pageHost, d))) return false;
  return true;
}

/** The domain of the first rule in `map` that applies, or null. */
function findRule(map, request) {
  for (const domain of request.suffixes) {
    const rules = map.get(domain);
    if (rules === true || (rules && rules.some(r => ruleApplies(r, request)))) return domain;
  }
  return null;
}

class FilterEngine {
  constructor(lists = []) {
    this.lists = lists;
    this.genericCss = null;
  }

  get isEmpty() {
    return this.lists.length === 0;
  }

  /** True when a list blocks this request and no list makes an exception for it. */
  blocks({ url, resourceType, pageHost = '' }) {
    if (this.isEmpty) return false;
    const host = url.hostname.toLowerCase();
    const request = {
      suffixes: suffixes(host),
      path: url.pathname + url.search,
      type: resourceType,
      pageHost,
      thirdParty: pageHost !== '' && siteOf(host) !== siteOf(pageHost)
    };
    const blocked = this.lists.some(list => {
      const domain = findRule(list.block, request);
      // A site you are on may load its own files
      return domain !== null && !(pageHost && isWithin(pageHost, domain));
    });
    return blocked && !this.lists.some(list => findRule(list.allow, request) !== null);
  }

  /** A style sheet hiding what the lists hide on this site, or ''. */
  cssFor(pageHost) {
    if (this.isEmpty || !pageHost) return '';
    const sites = suffixes(pageHost.toLowerCase());
    const any = (pick) => this.lists.some(list => sites.some(site => pick(list).has(site)));
    if (any(list => list.noHide)) return '';

    const shown = new Set();
    const own = new Set();
    for (const list of this.lists) {
      for (const site of sites) {
        for (const selector of list.siteShow.get(site) || []) shown.add(selector);
        for (const selector of list.siteHide.get(site) || []) own.add(selector);
      }
    }
    // One style rule each: a selector the browser rejects then costs only itself
    const style = (selectors) => selectors.map(s => `${s}{display:none!important}`).join('\n');
    const everywhere = () => {
      const all = new Set();
      for (const list of this.lists) for (const s of list.hide) all.add(s);
      for (const list of this.lists) for (const s of list.showEverywhere) all.delete(s);
      return [...all];
    };

    let generic = '';
    if (!any(list => list.noGenericHide)) {
      if (shown.size === 0) generic = this.genericCss ??= style(everywhere());
      else generic = style(everywhere().filter(s => !shown.has(s)));
    }
    const forSite = style([...own].filter(s => !shown.has(s)));
    return [generic, forSite].filter(Boolean).join('\n');
  }
}

module.exports = { parseList, isSafeSelector, FilterEngine };
