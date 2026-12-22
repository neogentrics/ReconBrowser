// The Password Vault page says only what is true about how the file is protected, on each system.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.join(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const { vaultProtection } = require('../src/main/vault-protection.js');

test('no system is called hardware-backed, and nothing is called zero-anything', () => {
  for (const platform of ['win32', 'darwin', 'linux', 'freebsd']) {
    for (const backend of ['', 'basic_text', 'gnome_libsecret', 'kwallet5']) {
      const { title, text } = vaultProtection({ platform, available: true, backend });
      assert.doesNotMatch(`${title} ${text}`, /hardware|zero|military|unbreakable/i, `${platform} ${backend}`);
    }
  }
  assert.doesNotMatch(read('src/renderer/index.html').match(/id="vault-protection"[\s\S]*?<\/div>\s*<\/div>/)[0], /hardware|zero cloud|zero telemetry/i);
});

test('each system is described as what it is', () => {
  assert.match(vaultProtection({ platform: 'win32' }).text, /Windows account/);
  assert.match(vaultProtection({ platform: 'win32' }).text, /program running as you/);
  assert.match(vaultProtection({ platform: 'darwin' }).title, /Keychain/);
  assert.equal(vaultProtection({ platform: 'linux', backend: 'gnome_libsecret' }).level, 'ok');
});

test('Linux without a secret store is called weak, and says how to fix it', () => {
  for (const backend of ['basic_text', '', 'unknown']) {
    const p = vaultProtection({ platform: 'linux', backend });
    assert.equal(p.level, 'weak');
    assert.match(p.text, /keyring|KWallet/);
  }
});

test('when the system gives no way to lock the file, the page says passwords are not saved', () => {
  const p = vaultProtection({ platform: 'win32', available: false });
  assert.equal(p.level, 'none');
  assert.match(p.text, /will not save passwords/);
});

test('what leaves the computer is said accurately: export and the chosen sync folder, locked with the passphrase', () => {
  assert.match(vaultProtection({ platform: 'win32' }).text, /export it or choose a folder to sync or back up to/);
});

test('exporting to CSV warns first that the file is not encrypted, and Cancel is the default', () => {
  const main = read('src/main/index.js');
  const handler = main.slice(main.indexOf("ipcMain.handle('sync:export-vault-csv'"));
  const warn = handler.indexOf('A CSV file is not encrypted');
  const save = handler.indexOf('showSaveDialog');
  assert.ok(warn > 0 && save > warn, 'the warning comes before the save dialog');
  assert.match(handler.slice(0, save), /defaultId: 1,\s*cancelId: 1/);
});
