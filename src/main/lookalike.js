'use strict';

/**
 * Typed addresses one letter away from a well-known site: a missing, extra,
 * swapped or changed letter. Checked against a bundled list, on this computer.
 * Has no Electron import, so it can be tested with plain objects.
 */

const fs = require('fs');

// Shorter names are one letter apart far too often to say anything
const SHORTEST_NAME = 5;
// When only the ending differs, just the usual slips of ".com" count. Many real
// sites have one name under endings a letter apart, such as .de and .be.
const COM_SLIPS = new Set(['cm', 'om', 'con', 'cmo', 'ocm', 'cim', 'vom', 'xom', 'cpm', 'comm', 'coom']);

/** True when one edit (Damerau-Levenshtein distance 1) turns `a` into `b`. */
function oneEditApart(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    // one changed letter, or two neighbours swapped
    return a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }
  const [longer, shorter] = a.length > b.length ? [a, b] : [b, a];
  return longer.slice(i + 1) === shorter.slice(i);
}

/** One domain per line; `#` starts a comment. */
function parseTopSites(text) {
  return [...new Set(String(text).split('\n')
    .map(line => line.replace(/#.*$/, '').trim().toLowerCase())
    .filter(Boolean))];
}

const isAddressOfNumbers = (host) => host.startsWith('[') || /^[\d.]+$/.test(host);

/** `sites` in order of how well known they are: the first match is suggested. */
function createLookalike(sites) {
  const known = new Set(sites);
  const split = sites.map(domain => {
    const labels = domain.split('.');
    return { domain, name: labels[0], ending: labels.slice(1).join('.'), parts: labels.length };
  }).filter(site => site.parts > 1);

  /** The site one letter from this host name, as { domain, instead }, or null. */
  function suggest(hostname) {
    const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
    if (!host.includes('.') || isAddressOfNumbers(host)) return null;
    const labels = host.split('.');
    // Names in other alphabets are not compared
    if (labels.some(label => label.startsWith('xn--'))) return null;
    // A listed site, or a name under one, never warns
    for (let from = 0; from < labels.length - 1; from++) {
      if (known.has(labels.slice(from).join('.'))) return null;
    }
    for (const site of split) {
      if (site.parts > labels.length || site.name.length < SHORTEST_NAME) continue;
      const tail = labels.slice(-site.parts);
      const name = tail[0];
      const ending = tail.slice(1).join('.');
      if (name.length < SHORTEST_NAME) continue;
      const close = ending === site.ending
        ? oneEditApart(name, site.name)
        : name === site.name && site.ending === 'com' && COM_SLIPS.has(ending);
      if (close) {
        // Whatever came before the site's name, such as www., is kept
        return { domain: site.domain, instead: [...labels.slice(0, -site.parts), site.domain].join('.') };
      }
    }
    return null;
  }

  /**
   * For a web address as typed. Returns { typed, suggestion, address }, where
   * `address` is the same page on the suggested site, or null.
   */
  function check(address) {
    let url;
    try {
      url = new URL(address);
    } catch {
      return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const found = suggest(url.hostname);
    if (!found) return null;
    const typed = url.hostname.replace(/\.$/, '');
    url.hostname = found.instead;
    url.port = '';
    url.username = '';
    url.password = '';
    return { typed, suggestion: found.domain, address: url.href };
  }

  return { suggest, check, size: known.size };
}

const loadTopSites = (file) => parseTopSites(fs.readFileSync(file, 'utf8'));

module.exports = { createLookalike, loadTopSites, parseTopSites, oneEditApart, SHORTEST_NAME, COM_SLIPS };
