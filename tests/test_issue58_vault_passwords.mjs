import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const appAddresses = require('../src/renderer/app-addresses.js');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const renderer = read('src/renderer/renderer.js');
const main = read('src/main/index.js');
const piece = (from, to) => {
  const start = renderer.indexOf(from);
  const end = renderer.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return renderer.slice(start, end);
};

const SECRET = 'correct-horse-battery-staple';
const login = { id: 'vault_1', domain: 'example.com', username: 'sam', password: SECRET, notes: '' };

let PasswordVault;
let withoutPasswords;
before(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-vault-'));
  const electron = { app: { getPath: () => dir }, safeStorage: { isEncryptionAvailable: () => false } };
  const load = Module._load;
  Module._load = function (request, ...rest) {
    return request === 'electron' ? electron : load.call(this, request, ...rest);
  };
  try {
    ({ PasswordVault, withoutPasswords } = require('../src/main/vault.js'));
  } finally {
    Module._load = load;
  }
});

describe('#58: what the window is given', () => {
  it('lists logins without passwords and leaves the vault as it was', () => {
    const listed = withoutPasswords([login]);
    assert.deepEqual(listed, [{ id: 'vault_1', domain: 'example.com', username: 'sam', notes: '' }]);
    assert.equal(login.password, SECRET);
  });

  it('gives one password for one login, and nothing for an unknown one', () => {
    const vault = new PasswordVault();
    const saved = vault.addOrUpdate(login);
    assert.equal(vault.passwordFor(saved.id), SECRET);
    assert.equal(vault.passwordFor('vault_nope'), null);
    assert.equal(vault.passwordFor(undefined), null);
  });

  it('strips passwords on every list the main process sends', () => {
    assert.match(main, /ipcMain\.handle\('vault:get-all', \(\) => withoutPasswords\(vault\.getAll\(\)\)\)/);
    assert.match(main, /ipcMain\.handle\('vault:get-for-domain', \(event, domain\) => withoutPasswords\(vault\.getForDomain\(domain\)\)\)/);
    assert.match(main, /ipcMain\.handle\('vault:save', \(event, cred\) => withoutPasswords\(\[vault\.addOrUpdate\(cred\)\]\)\[0\]\)/);
  });

  it('adds the vault to a backup or sync itself, so the window never collects it', () => {
    assert.match(main, /executeFolderSync\(passphrase, \{ \.\.\.localData, vault: vault\.getAll\(\) \}\)/);
    assert.match(main, /createBackup\(res\.filePath, passphrase, \{ \.\.\.data, vault: vault\.getAll\(\) \}\)/);
    assert.doesNotMatch(renderer, /vault: await ipcRenderer\.invoke/);
  });
});

describe('#58: nothing keeps a password in the page', () => {
  it('draws neither list with a password or an attribute that holds one', () => {
    const lists = piece('async function loadAndRenderVault', 'let vaultSearchTimer') +
      piece('async function renderVaultDropdown', '/** The hostname showing in a tab');
    assert.doesNotMatch(lists, /data-pass|\.password\b/);
    assert.doesNotMatch(renderer, /data-pass=|getAttribute\('data-pass'\)/);
  });

  it('copies in the main process, and empties the edit form when it closes', () => {
    assert.match(renderer, /ipcRenderer\.invoke\('vault:copy-password'/);
    assert.match(renderer, /modalAddLogin\?\.addEventListener\('close'[\s\S]{0,120}vaultFormPassword\.value = '';/);
    assert.match(renderer, /settingsModal\.addEventListener\('close', \(\) => maskAllPasswords\(\)\)/);
    assert.doesNotMatch(renderer, /pw\.slice\(0, 4\)/);
  });

  it('can only reach the new channels through the bridge', () => {
    const preload = read('src/preload/ui.js');
    for (const channel of ['vault:get-password', 'vault:copy-password']) assert.ok(preload.includes(`'${channel}'`), channel);
  });
});

describe('#58: Autofill fetches the one password it needs', () => {
  function autofill({ password = SECRET, hostAfter = 'example.com', tabAfter = 1 } = {}) {
    const asked = [];
    const filled = [];
    const toasts = [];
    let address = 'https://example.com/login';
    const tabs = new Map([[1, { id: 1, url: address, webviewEl: {} }]]);
    const context = vm.createContext({
      URL, tabs, activeTabId: 1,
      siteOf: appAddresses.siteOf,
      webviewAddress: () => address,
      showToast: (text) => toasts.push(text),
      injectAutofillCredentials: (...args) => filled.push(args),
      ipcRenderer: {
        invoke: async (...args) => {
          asked.push(args);
          address = `https://${hostAfter}/login`; // what the tab shows by the time the answer is back
          context.activeTabId = tabAfter;
          return password;
        }
      }
    });
    vm.runInContext(piece('/** The hostname showing in a tab', 'function injectAutofillCredentials'), context);
    return context.autofillLogin('vault_1', 'sam', 'example.com').then(() => ({ asked, filled, toasts }));
  }

  it('asks for that login only, then fills it in', async () => {
    const { asked, filled } = await autofill();
    assert.deepEqual(asked, [['vault:get-password', 'vault_1']]);
    assert.deepEqual(filled, [['sam', SECRET]]);
  });

  it('fills nothing when the page has moved to another site or the tab changed', async () => {
    for (const changed of [{ hostAfter: 'other.example' }, { tabAfter: 2 }]) {
      const { filled, toasts } = await autofill(changed);
      assert.deepEqual(filled, []);
      assert.match(toasts[0], /nothing was filled in/);
    }
  });

  it('fills nothing for a login that is gone', async () => {
    assert.deepEqual((await autofill({ password: null })).filled, []);
  });
});
