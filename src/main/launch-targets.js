'use strict';

/**
 * What the system asked the browser to open: the web addresses and HTML files on
 * its command line, as when a link is clicked in another program or a page is
 * opened from a file manager. Everything else there is ignored.
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const PAGE_FILE = /\.html?$/i;
const MOST = 10;

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** One argument as an address to open, or null. */
function targetOf(arg, cwd, exists) {
  if (arg.startsWith('-')) return null;
  // Two characters or more before the colon, so a drive letter is not a scheme
  const scheme = /^([a-z][a-z0-9+.-]+):/i.exec(arg)?.[1].toLowerCase();
  if (scheme) {
    if (!['http', 'https', 'file'].includes(scheme)) return null;
    try {
      const url = new URL(arg);
      return scheme !== 'file' || PAGE_FILE.test(url.pathname) ? url.href : null;
    } catch {
      return null;
    }
  }
  if (!PAGE_FILE.test(arg)) return null;
  const file = path.resolve(cwd, arg);
  return exists(file) ? pathToFileURL(file).href : null;
}

/** `argv` as a process receives it: the program first. `cwd` is where it was started. */
function launchTargets(argv, { cwd = process.cwd(), exists = isFile } = {}) {
  const found = new Set();
  for (const arg of (Array.isArray(argv) ? argv.slice(1) : [])) {
    const target = typeof arg === 'string' && arg ? targetOf(arg, cwd, exists) : null;
    if (target) found.add(target);
    if (found.size === MOST) break;
  }
  return [...found];
}

module.exports = { launchTargets };
