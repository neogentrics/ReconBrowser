'use strict';

/**
 * The local control protocol (Claude link in the app): one JSON object per line
 * over a unix socket or a Windows named pipe. Shared by the browser, the terminal
 * tool and the MCP adapter. Uses only Node's own modules, so src/cli also runs
 * outside the app.
 */

const crypto = require('node:crypto');
const path = require('node:path');

const PROTOCOL = 1;
const APP = 'recon-browser';

/** The whole API. Anything else is `unknown_method`. */
const METHODS = Object.freeze(['status', 'tabs.list', 'tab.read', 'tab.screenshot']);

const MAX_LINE = 8 * 1024 * 1024;     // what a client accepts from the browser
const MAX_REQUEST_LINE = 64 * 1024;   // what the browser accepts from a client
const READ_LIMIT = 100_000;           // characters of page text in one reply

/** A refusal with a code programs can act on. */
class LinkError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// --------------------------------------------------------------------- Keys

const KEY_FORMAT = /^rbl1_([0-9a-f]{12})_([0-9a-f]{64})$/;

function newKey() {
  const id = crypto.randomBytes(6).toString('hex');
  const secret = crypto.randomBytes(32).toString('hex');
  return { id, secret, key: `rbl1_${id}_${secret}` };
}

function parseKey(text) {
  const found = KEY_FORMAT.exec(String(text || '').trim());
  return found ? { id: found[1], secret: found[2] } : null;
}

const newNonce = () => crypto.randomBytes(32).toString('hex');
const validNonce = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/**
 * Shows that `side` holds the key without sending it. `first` is the other end's
 * nonce, so a proof cannot be reused on another connection or bounced back.
 */
function proof(secret, side, first, second) {
  return crypto.createHmac('sha256', Buffer.from(secret, 'hex')).update(`${side}\n${first}\n${second}`).digest('hex');
}

function sameProof(given, expected) {
  if (typeof given !== 'string' || given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

// ------------------------------------------------------------------- Framing

/** Calls onLine for each complete line. Calls onTooBig once, then reads nothing more. */
function readLines(socket, limit, onLine, onTooBig) {
  let buffer = '';
  let dead = false;
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    if (dead) return;
    buffer += chunk;
    for (let at = buffer.indexOf('\n'); at >= 0 && !dead; at = buffer.indexOf('\n')) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      if (line.length > limit) { dead = true; onTooBig(); return; }
      onLine(line);
    }
    if (!dead && buffer.length > limit) { dead = true; onTooBig(); }
  });
}

/** Only a local pipe or an absolute socket path. Never a host and port. */
function validEndpoint(endpoint, platform = process.platform) {
  if (typeof endpoint !== 'string' || !endpoint || endpoint.length > 1024) return false;
  if (platform === 'win32') return /^\\\\\.\\pipe\\[^\\/]+$/.test(endpoint);
  return path.posix.isAbsolute(endpoint);
}

// ------------------------------------------------------------------ Cleaning

/**
 * Removes control characters (which include terminal escape sequences) and
 * invisible or direction-changing characters. Self-contained: the browser also
 * runs its source inside the page's isolated world.
 */
function cleanText(value) {
  return String(value == null ? '' : value)
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    // Control characters other than tab and newline
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
    // Direction marks and invisible characters. U+200C and U+200D stay: some
    // scripts and emoji need them.
    .replace(/[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff9-\ufffb]/g, '')
    // Tag characters and extra variation selectors, which can carry hidden text
    .replace(/[\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu, '');
}

/** One line of text, for titles and names. */
function cleanLine(value, max = 300) {
  return cleanText(value).replace(/\s+/g, ' ').trim().slice(0, max);
}

module.exports = {
  PROTOCOL, APP, METHODS, MAX_LINE, MAX_REQUEST_LINE, READ_LIMIT, LinkError,
  newKey, parseKey, newNonce, validNonce, proof, sameProof, readLines, validEndpoint, cleanText, cleanLine
};
