import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { createLookalike, loadTopSites, oneEditApart } = require('../src/main/lookalike.js');
const { BadSites, FEEDS, isBlockable, parseHostList, snapshotDate, SHARED_SUFFIXES, SNAPSHOT_LASTS_MS, REFRESH_AFTER_MS } = require('../src/main/bad-sites.js');
const { createShieldsGuard } = require('../src/main/shields-guard.js');
const { warningText, wayBack, SENT_AWAY_MS } = require('../src/renderer/site-warning.js');
const { DEFAULT_CHOICE } = require('../src/main/doh.js');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const safety = (name) => path.join(root, 'config', 'safety', name);
const TOP = loadTopSites(safety('top-sites.txt'));
const WELL_KNOWN = new Set(TOP);
const BUNDLED = [safety('bad-sites-recon.txt'), safety('bad-sites-cert-pl.txt')];
const look = createLookalike(TOP);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-safety-'));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));
const home = () => fs.mkdtempSync(path.join(scratch, 'p-'));
const SNAPSHOT = snapshotDate(fs.readFileSync(safety('bad-sites-cert-pl.txt'), 'utf8'));

describe('#67: look-alike addresses', () => {
  it('asks about the three examples', () => {
    for (const [typed, real] of [['crunchyrol.com', 'crunchyroll.com'], ['gooogle.com', 'google.com'], ['youtub.com', 'youtube.com']]) {
      assert.deepEqual(look.suggest(typed), { domain: real, instead: real }, typed);
    }
    assert.equal(look.suggest('www.crunchyrol.com').instead, 'www.crunchyroll.com');
    assert.equal(look.suggest('CRUNCHYROL.COM.').domain, 'crunchyroll.com');
  });

  it('counts a missing, extra, swapped or changed letter, and no more', () => {
    for (const [a, b] of [['gogle', 'google'], ['googlee', 'google'], ['googel', 'google'], ['g0ogle', 'google'], ['ogogle', 'google']]) {
      assert.equal(oneEditApart(a, b), true, a);
    }
    for (const [a, b] of [['google', 'google'], ['gogel', 'google'], ['g00gle', 'google'], ['goolge1', 'google'], ['elgoog', 'google'], ['googleaa', 'google']]) {
      assert.equal(oneEditApart(a, b), false, a);
    }
  });

  it('never asks about a listed site, with or without www, or a name under one', () => {
    assert.ok(TOP.length >= 1000 && TOP.length <= 1100, `${TOP.length} sites`);
    for (const domain of TOP) {
      assert.equal(look.suggest(domain), null, domain);
      assert.equal(look.suggest(`www.${domain}`), null, `www.${domain}`);
    }
    for (const host of ['docs.google.com', 'gooogle.google.com', 'a.b.crunchyroll.com']) assert.equal(look.suggest(host), null, host);
  });

  it('keeps quiet about short names, other endings, numbers, local names and other alphabets', () => {
    const short = createLookalike(['ebay.com', 'apple.com', 'google.com', 'google.de', 'amazon.de', 'bbc.co.uk']);
    for (const host of [
      'ebey.com', 'ebayy.com', 'aple.com', 'bbd.co.uk', // under five letters, on either side
      'google.co', 'google.be', 'amazon.ae', 'google.net', 'googl.net', // another ending is another site
      'localhost', 'google', '192.168.1.1', '[::1]', 'xn--ggle-55da.com', 'www.xn--80ak6aa92e.com'
    ]) {
      assert.equal(short.suggest(host), null, host);
    }
    assert.equal(short.suggest('google.de'), null, 'both listed');
    for (const slip of ['google.cm', 'google.con', 'google.om', 'google.comm']) {
      assert.equal(short.suggest(slip)?.domain, 'google.com', slip);
    }
    assert.equal(short.suggest('amazom.de').domain, 'amazon.de');
  });

  it('offers the same page on the real site, without a port or sign-in details', () => {
    assert.deepEqual(look.check('https://crunchyrol.com/watch?a=1#b'),
      { typed: 'crunchyrol.com', suggestion: 'crunchyroll.com', address: 'https://crunchyroll.com/watch?a=1#b' });
    assert.equal(look.check('http://user:secret@gooogle.com:8080/x').address, 'http://google.com/x');
    for (const other of ['file:///gooogle.com', 'gemini://gooogle.com', 'not an address', '', null, 42]) {
      assert.equal(look.check(other), null, String(other));
    }
  });

  it('is asked only from the address bar, and only on this computer', () => {
    const renderer = read('src/renderer/renderer.js');
    assert.equal(renderer.match(/await warnBeforeTyped\(/g).length, 1);
    const omnibar = renderer.slice(renderer.indexOf("omnibar.addEventListener('keydown'"), renderer.indexOf('// Navigation Controls'));
    assert.match(omnibar, /if \(isAddress && await warnBeforeTyped\(activeTab, input, targetUrl\)\) return;/);
    assert.equal(renderer.match(/'protection:check-typed'/g).length, 1);
    assert.doesNotMatch(read('src/main/lookalike.js'), /fetch|https?\.request|require\('(electron|http|https|net|dns)'\)/);
  });
});

describe('#67: the lists', () => {
  it('bundles a small starter list that blocks no well-known site and no whole service', () => {
    const bad = new BadSites({ dir: home(), bundled: BUNDLED, wellKnown: WELL_KNOWN, now: () => SNAPSHOT });
    bad.load();
    assert.ok(bad.bundled.size > 1000 && bad.bundled.size < 5000, `${bad.bundled.size}`);
    assert.equal(bad.match('scam-test.invalid'), 'scam-test.invalid');
    assert.equal(bad.match('newowlll-27mbph05.on-forge.com'), 'newowlll-27mbph05.on-forge.com');
    assert.equal(bad.match('on-forge.com'), null);
    assert.equal(bad.match('another-site.on-forge.com'), null);
    for (const domain of TOP) assert.equal(bad.match(domain) || bad.match(`www.${domain}`), null, domain);
    for (const suffix of SHARED_SUFFIXES) assert.equal(bad.match(suffix), null, suffix);
  });

  it('stops using the copied CERT Polska entries after six months, and keeps our own', () => {
    const bad = new BadSites({ dir: home(), bundled: BUNDLED, wellKnown: WELL_KNOWN, now: () => SNAPSHOT + SNAPSHOT_LASTS_MS + 1 });
    bad.load();
    assert.deepEqual([...bad.bundled].sort(), ['newowlll-27mbph05.on-forge.com', 'scam-test.invalid']);
  });

  it('credits the lists it copies', () => {
    assert.match(read('config/safety/top-sites.txt'), /Majestic Million[\s\S]*CC BY 3\.0/);
    assert.match(read('config/safety/bad-sites-cert-pl.txt'), /cert\.pl\/en\/warning-list/);
    assert.match(read('README.md'), /Majestic Million.*CC BY 3\.0/);
  });

  it('refuses entries that would block a well-known site, a whole service or a whole ending', () => {
    const refused = [
      'google.com', 'www.google.com', 'drive.google.com', 'storage.googleapis.com', 's3.amazonaws.com', 's3.us-east-1.amazonaws.com',
      'pages.dev', 'github.io', 'on-forge.com', 'co.uk', 'com.au', 'com', 'localhost', '10.0.0.1', 'bad host.com', 'a..com', 'x.com/path'
    ];
    for (const host of refused) assert.equal(isBlockable(host, WELL_KNOWN), false, host);
    for (const host of [
      'one-bad-page.pages.dev', 'bad.github.io', 'bucket.storage.googleapis.com', 'bucket.s3.amazonaws.com',
      'bucket.s3-website-us-east-1.amazonaws.com', 'acct.blob.core.windows.net', 'acct.z19.web.core.windows.net', 'plain-scam.example'
    ]) {
      assert.equal(isBlockable(host, WELL_KNOWN), true, host);
    }
  });

  it('reads one name per line and hosts-file lines, with Windows line ends', () => {
    const text = '# comment\r\n0.0.0.0 One.Example\r\n127.0.0.1\ttwo.example # why\r\nthree.example.\r\n\r\ngoogle.com\r\n1.2.3.4 four.example\r\n<html>\r\n';
    assert.deepEqual([...parseHostList(text, WELL_KNOWN)], ['one.example', 'two.example', 'three.example']);
  });
});

describe('#67: blocking and its two switches', () => {
  const FEED_TEXT = ['listed.example', ...Array.from({ length: 150 }, (_, i) => `n${i}.example`)].join('\n');
  function setup({ dir = home(), text = FEED_TEXT, ok = true, url = FEEDS[0].url, fail = false } = {}) {
    const asked = [];
    let time = SNAPSHOT;
    const state = { text, fail };
    const bad = new BadSites({
      dir, bundled: BUNDLED, wellKnown: WELL_KNOWN, now: () => time,
      fetch: async (address, options) => {
        asked.push({ address, options });
        if (state.fail) throw new Error('offline');
        return { ok, status: ok ? 200 : 500, url, headers: { get: () => null }, text: async () => state.text };
      }
    });
    bad.load();
    return { bad, asked, dir, state, pass: (ms) => { time += ms; } };
  }

  it('starts with blocking on and updating off, and then asks nothing of the network', async () => {
    const { bad, asked } = setup();
    assert.deepEqual([bad.state().blockBadSites, bad.state().updateLists, bad.state().downloaded], [true, false, 0]);
    assert.equal(bad.isDue(), false);
    await bad.refresh();
    await bad.refresh({ force: true });
    for (const host of ['crunchyroll.com', 'listed.example', 'scam-test.invalid']) bad.match(host);
    assert.deepEqual(asked, []);
  });

  it('covers a listed name and names under it, until allowed or switched off', () => {
    const { bad, dir } = setup();
    assert.equal(bad.match('Sub.Scam-Test.invalid.'), 'scam-test.invalid');
    assert.equal(bad.match('not-scam-test.invalid'), null);
    bad.allow('scam-test.invalid');
    assert.equal(bad.match('sub.scam-test.invalid'), null);
    assert.equal(setup({ dir }).bad.match('scam-test.invalid'), 'scam-test.invalid', 'allowing lasts until closed only');
    bad.save({ blockBadSites: false });
    assert.equal(bad.match('newowlll-27mbph05.on-forge.com'), null);
    assert.equal(setup({ dir }).bad.state().blockBadSites, false, 'remembered');
  });

  it('downloads the whole list with nothing about the user in the request', async () => {
    const { bad, asked } = setup();
    bad.save({ updateLists: true });
    assert.equal(await bad.refresh(), true);
    assert.equal(bad.match('www.listed.example'), 'listed.example');
    assert.equal(bad.state().downloaded, 151);
    assert.equal(asked.length, 1);
    assert.equal(asked[0].address, 'https://hole.cert.pl/domains/v2/domains.txt');
    assert.deepEqual([asked[0].options.credentials, asked[0].options.method, asked[0].options.body, asked[0].options.headers], ['omit', undefined, undefined, undefined]);
    for (const feed of FEEDS) assert.match(feed.url, /^https:\/\/[^?#]+$/, 'no key or query');
  });

  it('waits six hours between downloads, and uses the saved copy after a restart', async () => {
    const one = setup();
    one.bad.save({ updateLists: true });
    await one.bad.refresh();
    await one.bad.refresh();
    assert.equal(one.asked.length, 1);
    const two = setup({ dir: one.dir });
    assert.equal(two.bad.match('listed.example'), 'listed.example');
    await two.bad.refresh();
    assert.equal(two.asked.length, 0);
    two.pass(REFRESH_AFTER_MS + 1);
    await two.bad.refresh();
    assert.equal(two.asked.length, 1);
  });

  it('keeps the copy it has when a download is wrong or fails, and waits before retrying', async () => {
    for (const trouble of [{ text: '<!doctype html><p>sorry</p>' }, { text: 'only.example\nfew.example' }, { fail: true }]) {
      const one = setup();
      one.bad.save({ updateLists: true });
      await one.bad.refresh();
      Object.assign(one.state, trouble);
      one.pass(REFRESH_AFTER_MS + 1);
      assert.equal(await one.bad.refresh(), false);
      assert.equal(one.bad.match('listed.example'), 'listed.example');
      assert.match(one.bad.state().error, /CERT Polska Warning List could not be downloaded/);
      assert.equal(one.bad.isDue(), false, 'no hammering');
    }
    for (const trouble of [{ url: 'http://hole.cert.pl/x' }, { ok: false }]) {
      const one = setup(trouble);
      one.bad.save({ updateLists: true });
      assert.equal(await one.bad.refresh(), false);
      assert.equal(one.bad.state().downloaded, 0);
    }
  });

  it('forgets the download when updating is turned off', async () => {
    const one = setup();
    one.bad.save({ updateLists: true });
    await one.bad.refresh();
    one.bad.save({ updateLists: false });
    assert.equal(one.bad.match('listed.example'), null);
    assert.equal(fs.existsSync(path.join(one.dir, 'bad-site-lists')), false);
    assert.equal(setup({ dir: one.dir }).bad.match('listed.example'), null);
  });

  it('does not download while blocking is off, and ignores a damaged settings file', async () => {
    const one = setup();
    one.bad.save({ blockBadSites: false, updateLists: true });
    await one.bad.refresh({ force: true });
    assert.equal(one.asked.length, 0);
    const dir = home();
    fs.writeFileSync(path.join(dir, 'recon_protection.json'), '{ broken');
    assert.deepEqual([setup({ dir }).bad.state().blockBadSites, setup({ dir }).bad.state().updateLists], [true, false]);
  });
});

describe('#67: in the request filter', () => {
  function filter({ paused = [], shields = true, page = '' } = {}) {
    const blocked = [];
    const allowed = new Set();
    const guard = createShieldsGuard({
      rules: [], isEnabled: () => shields, pausedHosts: new Set(paused), pageUrlOf: () => page,
      knownBad: (host) => (/(^|\.)bad\.example$/.test(host) && !allowed.has('bad.example') ? 'bad.example' : null),
      onKnownBad: (details, host, listed) => blocked.push([details.resourceType, host, listed]),
      cleanNavigation: () => 'https://cleaned.example/'
    });
    const ask = (url, resourceType = 'mainFrame', referrer = '') => {
      let answer;
      guard.handle({ url, resourceType, referrer, webContentsId: 1 }, (result) => { answer = result; });
      return answer;
    };
    return { ask, blocked, allowed };
  }

  it('stops a listed page the user opens, a redirect to one, and what a page loads from one', () => {
    const { ask, blocked } = filter();
    for (const type of ['mainFrame', 'subFrame', 'image', 'script', 'xhr', 'webSocket']) {
      assert.equal(ask(type === 'webSocket' ? 'wss://www.bad.example/a' : 'https://www.bad.example/a', type).cancel, true, type);
    }
    assert.deepEqual(blocked[0], ['mainFrame', 'www.bad.example', 'bad.example']);
    assert.equal(ask('https://good.example/', 'image').cancel, false);
  });

  it('works with Shields off as a whole: it has its own switch', () => {
    assert.equal(filter({ shields: false }).ask('https://bad.example/').cancel, true);
  });

  it('respects a per-site pause', () => {
    assert.equal(filter({ paused: ['bad.example'] }).ask('https://bad.example/').cancel, false);
    assert.equal(filter({ paused: ['news.example'], page: 'https://news.example/a' }).ask('https://bad.example/x.js', 'script').cancel, false);
    assert.equal(filter({ paused: ['news.example'] }).ask('https://bad.example/x.js', 'script', 'https://news.example/').cancel, false);
    // A paused site cannot send the tab to a listed one
    assert.equal(filter({ paused: ['news.example'], page: 'https://news.example/a' }).ask('https://bad.example/', 'mainFrame', 'https://news.example/').cancel, true);
    assert.equal(filter({ paused: ['other.example'], page: 'https://news.example/a' }).ask('https://bad.example/x.js', 'script').cancel, true);
  });

  it('lets the site through once the user has chosen to continue', () => {
    const { ask, allowed } = filter();
    allowed.add('bad.example');
    assert.equal(ask('https://bad.example/').cancel, false);
  });

  it('is connected to the app, and downloads only through the setting', () => {
    const main = read('src/main/index.js');
    assert.match(main, /knownBad: \(host\) => badSites\.match\(host\),/);
    assert.ok(main.indexOf('badSites.load();') < main.indexOf('const first = createWindow();'));
    assert.match(main, /if \(!badSites\.settings\.updateLists \|\| !badSites\.settings\.blockBadSites\) \{/);
    const preload = read('src/preload/ui.js');
    for (const channel of ['protection:allow', 'protection:check-typed', 'protection:get', 'protection:save', 'protection-changed', 'bad-site-blocked']) {
      assert.ok(preload.includes(`'${channel}'`), channel);
    }
  });
});

describe('#67: the warnings', () => {
  it('asks "Did you mean …?" with the three choices', () => {
    const text = warningText({ kind: 'lookalike', url: 'https://crunchyrol.com', typed: 'crunchyrol.com', suggestion: 'crunchyroll.com' });
    assert.equal(text.title, 'Did you mean crunchyroll.com?');
    assert.deepEqual(text.buttons.map(b => b.label), ['Go to crunchyroll.com', 'Continue to the address I typed', 'Search instead']);
  });

  it('says a listed site is known for scams or malware, with the two choices', () => {
    const text = warningText({ kind: 'blocked', url: 'https://bad.example/', host: 'bad.example' });
    assert.equal(text.title, 'This site is known for scams or malware');
    assert.deepEqual(text.buttons.map(b => b.label), ['Go back', 'Continue anyway for this site']);
    assert.deepEqual(text.buttons.filter(b => b.primary).map(b => b.id), ['back']);
  });

  it('goes back past a page that only just sent the tab there, and otherwise stays put', () => {
    const blocked = (pageAge) => ({ kind: 'blocked', url: 'https://bad.example/', pageAge });
    assert.equal(wayBack(blocked(200), 'https://sender.example/', false), 'back');
    assert.equal(wayBack(blocked(SENT_AWAY_MS + 1), 'https://good.example/', false), 'stay');
    assert.equal(wayBack(blocked(null), 'https://good.example/', false), 'stay');
    assert.equal(wayBack(blocked(100), 'file:///app/startpage.html', true), 'stay');
    assert.equal(wayBack(blocked(60000), 'https://bad.example/', false), 'back');
    assert.equal(wayBack({ kind: 'lookalike', url: 'https://gooogle.com' }, 'https://good.example/', false), 'stay');
  });

  it('has both switches in Settings, with updating unticked, and says updating is a network request', () => {
    const html = read('src/renderer/index.html');
    assert.match(html, /<input type="checkbox" id="toggle-bad-sites" class="recon-checkbox" checked \/>/);
    assert.match(html, /<input type="checkbox" id="toggle-list-updates" class="recon-checkbox" \/>/);
    assert.match(html, /Block known scam and malware sites/);
    assert.match(html, /Off unless you turn it on, because it is a network request\./);
    assert.match(read('README.md'), /Updating the list from a public feed is \*\*off\*\* until you turn it on, because it is a network request/);
  });
});

describe('#67: Quad9 is the main DNS provider by default', () => {
  it('uses Quad9 first, then Cloudflare', () => assert.equal(DEFAULT_CHOICE, 'quad9-cloudflare'));
});
