// What a click did not ask for is held (issue 128). The real clicks are in tests/packaged/click-guard.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createClickGuard, siteOf, isSignInOrPayment } = require('../src/main/click-guard.js');
const { parseList, FilterEngine } = require('../src/main/filter-lists.js');

const page = 'https://watch.example/home';
const advert = 'https://offers.advert.test/win';

function make(options = {}) {
  let time = 1000;
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rb-guard-')), 'guard.json');
  const guard = createClickGuard({ file, now: () => time, ...options });
  guard.loaded(1);
  return { guard, file, later: (ms) => { time += ms; },
    open: (url, more = {}) => guard.mayOpen({ id: 1, from: page, url, ...more }),
    move: (url, more = {}) => guard.mayMove({ id: 1, from: page, url, ...more }) };
}

test('sites are told apart, two-part endings included', () => {
  assert.equal(siteOf('https://a.b.example.com/x'), 'example.com');
  assert.equal(siteOf('https://shop.example.co.uk/'), 'example.co.uk');
  assert.equal(siteOf('http://127.0.0.1:80/'), '127.0.0.1');
  assert.equal(siteOf('file:///c/x.html'), '');
});

test('a click that opens or goes somewhere it did not say is held', () => {
  const { guard, open, move } = make();
  guard.note(1, { kind: 'touch' });
  assert.equal(open(advert), false);
  assert.equal(move(advert), false);
  // A link to one place does not excuse another, nor does a form
  guard.note(1, { kind: 'link', url: 'https://news.test/a' });
  assert.equal(open(advert), false);
  guard.note(1, { kind: 'form', url: page });
  assert.equal(move(advert), false);
});

test('the clicked link and the sent form go where they said, for a few seconds', () => {
  const { guard, open, move, later } = make();
  guard.note(1, { kind: 'link', url: 'https://news.test/story' });
  assert.equal(open('https://news.test/story'), true);
  assert.equal(move('https://www.news.test/story'), true);
  guard.note(1, { kind: 'form', url: 'https://search.test/find' });
  assert.equal(move('https://search.test/find?q=x'), true);
  later(6000);
  assert.equal(move('https://news.test/story'), false);
});

test('a page keeps to itself freely, and one nobody touched may pass you on as it loads', () => {
  const { guard, open, move, later } = make();
  assert.equal(open('https://cdn.watch.example/x'), true);
  assert.equal(move(advert), true);
  assert.equal(open(advert), false, 'a new tab nobody asked for is held all the same');
  later(6000);
  assert.equal(move(advert), false, 'a page you have been reading does not leave on its own');
  guard.loaded(1);
  guard.note(1, { kind: 'touch' });
  assert.equal(move(advert), false);
});

test('sign-in, payment and the way back from them keep working', () => {
  const { guard, open, move } = make();
  guard.note(1, { kind: 'touch' });
  for (const url of ['https://accounts.google.com/o/oauth2', 'https://checkout.stripe.com/c/pay',
    'https://www.paypal.com/checkoutnow', 'https://id.anyone.test/authorize?client_id=a&redirect_uri=b']) {
    assert.equal(open(url), true, url);
    assert.equal(move(url), true, url);
  }
  assert.equal(isSignInOrPayment('https://accounts.google.com.advert.test/'), false);
  assert.equal(guard.mayMove({ id: 1, from: 'https://appleid.apple.com/auth', url: advert }), true);
  assert.equal(move('https://bank.test/done', { visited: ['https://bank.test/start', page] }), true);
});

test('a listed advert is held even from a form, but a link the person clicked opens', () => {
  const { guard, open, move } = make({ isListed: (url) => url.includes('advert') });
  guard.note(1, { kind: 'form', url: advert });
  assert.equal(open(advert, { sendsForm: true }), false);
  assert.equal(move(advert), false);
  guard.note(1, { kind: 'link', url: advert });
  assert.equal(open(advert), true);
});

test('a list that fails never leaves a page without an answer', () => {
  const { open } = make({ isListed: () => { throw new Error('broken'); } });
  assert.equal(open(advert), false);
});

test('off, Shields off, a paused site and an allowed site all let it through, and the choice is kept', () => {
  for (const options of [{ shieldsOn: () => false }, { isPaused: (host) => host === 'watch.example' }]) {
    assert.equal(make(options).open(advert), true);
  }
  const { guard, file, open } = make();
  guard.allow(page);
  assert.equal(open(advert), true);
  assert.deepEqual(createClickGuard({ file }).state(), { on: true, allowed: ['watch.example'] });
  guard.remove('watch.example');
  assert.equal(open(advert), false);
  guard.setOn(false);
  assert.equal(open(advert), true);
  assert.equal(createClickGuard({ file }).state().on, false);
});

test('$popup list rules now count, and only for pages a page opens', () => {
  const engine = new FilterEngine([parseList('[Adblock Plus 2.0]\n||pop.test^$popup')]);
  const url = new URL('https://pop.test/x');
  assert.equal(engine.blocks({ url, resourceType: 'popup', pageHost: 'watch.example' }), true);
  assert.equal(engine.blocks({ url, resourceType: 'image', pageHost: 'watch.example' }), false);
});
