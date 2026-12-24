import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { match, script, FIELDS } = require('../src/renderer/quick-fill.js');
const details = require('../src/main/my-details.js');

test('a box is matched by what the page says it is for, then by its type and words', () => {
  assert.equal(match({ autocomplete: 'shipping address-level2' }), 'city');
  assert.equal(match({ autocomplete: 'off', texts: ['First Name *'] }), 'givenName');
  assert.equal(match({ texts: ['email_address'] }), 'email');
  assert.equal(match({ texts: ['Street address'] }), 'street');
  assert.equal(match({ type: 'tel' }), 'phone');
  assert.equal(match({ texts: ['name'] }), 'name');
  assert.equal(match({ texts: ['company name'] }), 'company');
});

test('passwords, cards, user names, searches and second address lines are never matched', () => {
  for (const autocomplete of ['cc-name', 'cc-number', 'current-password', 'username', 'one-time-code', 'address-line2']) {
    assert.equal(match({ autocomplete, texts: ['name'] }), null, autocomplete);
  }
  for (const text of ['username', 'Card number', 'name on card', 'account name', 'search', 'address2', 'Address line 2', 'file name', 'password']) {
    assert.equal(match({ texts: [text] }), null, text);
  }
});

test('the settings ask for every field the file keeps, and the page script stands on its own', () => {
  assert.deepEqual(FIELDS.map(f => f.key), details.FIELDS);
  const code = script({ email: 'a@example.com' });
  assert.doesNotThrow(() => new Function(`return ${code}`));
});

test('details are kept encrypted, cleaned, and never written over when unreadable', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-details-'));
  let asked = 0;
  const safe = {
    available: () => { asked++; return true; },
    encrypt: (text) => Buffer.from(Buffer.from(text).toString('base64')),
    decrypt: (data) => Buffer.from(data.toString(), 'base64').toString()
  };
  const store = details.createMyDetails({ userData: dir, safe });
  assert.deepEqual(store.get(), { details: {}, problem: '' });
  assert.equal(asked, 0, 'the keyring is not asked while nothing is saved');
  store.set({ email: ' a@example.com ', nonsense: 'x', city: '' });
  assert.deepEqual(store.get().details, { email: 'a@example.com' });
  const file = path.join(dir, 'my_details.enc');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('example.com'));
  fs.writeFileSync(file, 'not readable');
  assert.ok(store.get().problem);
  assert.throws(() => store.set({ email: 'b@example.com' }));
  assert.equal(fs.readFileSync(file, 'utf8'), 'not readable');
  fs.rmSync(dir, { recursive: true, force: true });
});
