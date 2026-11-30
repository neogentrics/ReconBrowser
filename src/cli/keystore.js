'use strict';

/**
 * Keys the terminal tool and the MCP adapter have been given, so that no key has
 * to sit in a shell command or a Claude config file. The file is plain text that
 * only your account can read.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LinkError, parseKey } = require('./wire');

const validName = (name) => typeof name === 'string' && /^[a-z0-9][a-z0-9-]{0,40}$/.test(name);

function configFolder({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (env.RECONBROWSER_CLI_DIR) return env.RECONBROWSER_CLI_DIR;
  if (platform === 'win32') return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Recon Browser CLI');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Recon Browser CLI');
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'reconbrowser-cli');
}

const fileIn = (folder) => path.join(folder, 'connections.json');

function readAll(folder) {
  let raw;
  try {
    raw = fs.readFileSync(fileIn(folder), 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw new LinkError('failed', `The saved keys can’t be read: ${fileIn(folder)}`);
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {}
  // Never written over: it may hold keys that can be recovered by hand
  throw new LinkError('failed', `The saved keys file is damaged: ${fileIn(folder)}`);
}

function writeAll(folder, keys) {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const target = fileIn(folder);
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(keys, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporary, target);
}

function saveKey(folder, name, key) {
  if (!validName(name)) throw new LinkError('bad_request', 'Use a short name made of letters, numbers and dashes.');
  if (!parseKey(key)) throw new LinkError('key_refused', 'That isn’t a Claude link key.');
  writeAll(folder, { ...readAll(folder), [name]: key.trim() });
}

function loadKey(folder, name) {
  const keys = readAll(folder);
  return Object.hasOwn(keys, name) ? keys[name] : null;
}

function removeKey(folder, name) {
  const keys = readAll(folder);
  if (!Object.hasOwn(keys, name)) return false;
  delete keys[name];
  writeAll(folder, keys);
  return true;
}

module.exports = { configFolder, saveKey, loadKey, removeKey, validName, fileIn };
