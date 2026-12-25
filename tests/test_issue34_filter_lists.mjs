import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const { parseList, isSafeSelector, FilterEngine } = require('../src/main/filter-lists.js');
const { FilterSubscriptions, isListAddress, BUILT_IN } = require('../src/main/filter-subscriptions.js');
const { createShieldsGuard } = require('../src/main/shields-guard.js');

const engine = (...lines) => new FilterEngine([parseList(['[Adblock Plus 2.0]', ...lines].join('\n'))]);
const blocks = (e, address, resourceType = 'script', pageHost = 'news.example') =>
  e.blocks({ url: new URL(address), resourceType, pageHost });

describe('Issue #34: network rules', () => {
  it('reads domain lists and hosts files', () => {
    const e = new FilterEngine([parseList('# a plain list\nads.example\n0.0.0.0 track.example\n127.0.0.1 localhost\n')]);
    assert.ok(blocks(e, 'https://ads.example/x') && blocks(e, 'https://cdn.ads.example/x') && blocks(e, 'https://track.example/'));
    assert.ok(!blocks(e, 'https://notads.example/x'));
  });

  it('does not treat a bare word in Adblock syntax as a whole domain', () => {
    assert.ok(!blocks(engine('ads.example'), 'https://ads.example/x'));
  });

  it('matches paths, wildcards and separators no more widely than written', () => {
    const e = engine('||a.example/banner^', '||b.example/ads/*/pixel.gif', '||c.example/exact.js|');
    assert.ok(blocks(e, 'https://a.example/banner?x=1') && blocks(e, 'https://a.example/banner/2'));
    assert.ok(!blocks(e, 'https://a.example/bannerad') && !blocks(e, 'https://a.example/'));
    assert.ok(blocks(e, 'https://b.example/ads/7/pixel.gif'));
    assert.ok(!blocks(e, 'https://b.example/ads/pixel.gifx') && !blocks(e, 'https://b.example/other/pixel.gif'));
    assert.ok(blocks(e, 'https://c.example/exact.js'));
    assert.ok(!blocks(e, 'https://c.example/exact.js.map'));
  });

  it('honours type, third-party and domain options', () => {
    const e = engine('||t.example^$script', '||n.example^$~image', '||p.example^$third-party', '||d.example^$domain=news.example|~sport.news.example');
    assert.ok(blocks(e, 'https://t.example/', 'script') && !blocks(e, 'https://t.example/', 'image'));
    assert.ok(blocks(e, 'https://n.example/', 'xhr') && !blocks(e, 'https://n.example/', 'image'));
    assert.ok(blocks(e, 'https://p.example/', 'script', 'news.test'));
    assert.ok(!blocks(e, 'https://cdn.p.example/', 'script', 'www.p.example'));
    assert.ok(blocks(e, 'https://d.example/', 'script', 'www.news.example'));
    assert.ok(!blocks(e, 'https://d.example/', 'script', 'sport.news.example'));
    assert.ok(!blocks(e, 'https://d.example/', 'script', 'other.test'));
  });

  it('skips a rule it cannot follow exactly', () => {
    const list = parseList(['[Adblock Plus 2.0]', '||a.example^$redirect=noop', '||b.example^$popunder', '||c.example^$domain=google.*',
      '||www.d.*/x.js', '||e.example*/y.js', '||f.example:8080^', '/banner-ad.', '@@||g.example^$csp'].join('\n'));
    assert.equal(list.used, 0);
    assert.equal(list.skipped, 8);
  });

  it('lets any list’s exception win, and lets a site load its own files', () => {
    const e = new FilterEngine([parseList('ads.example'), parseList('[Adblock Plus 2.0]\n@@||ads.example/ok/')]);
    assert.ok(blocks(e, 'https://ads.example/bad.js'));
    assert.ok(!blocks(e, 'https://ads.example/ok/a.js'));
    assert.ok(!blocks(e, 'https://ads.example/bad.js', 'script', 'www.ads.example'));
  });

  it('reaches tabs through the Shields guard, and never cancels a page being opened', () => {
    const e = engine('||ads.example^');
    const log = [];
    const guard = createShieldsGuard({
      rules: [], isListed: (r) => e.blocks(r), isEnabled: () => true, pausedHosts: new Set(),
      pageUrlOf: () => 'https://news.example/', log: (_id, entry) => log.push(entry.reason)
    });
    const ask = (resourceType) => { let a; guard.handle({ url: 'https://ads.example/', method: 'GET', resourceType, webContentsId: 1 }, (x) => { a = x; }); return a.cancel; };
    assert.equal(ask('script'), true);
    assert.equal(log.at(-1), 'Filter List');
    assert.equal(ask('mainFrame'), false);
  });
});

describe('Issue #34: hiding elements', () => {
  const e = engine('##.ad', '##.keep', 'news.example###wall', 'news.example#@#.keep', '@@||plain.example^$generichide', '@@||quiet.example^$elemhide', 'quiet.example##.x');

  it('hides general and per-site elements, one style rule each', () => {
    const css = e.cssFor('www.news.example').split('\n');
    assert.deepEqual(css, ['.ad{display:none!important}', '#wall{display:none!important}']);
    assert.deepEqual(e.cssFor('other.test').split('\n'), ['.ad{display:none!important}', '.keep{display:none!important}']);
  });

  it('leaves excepted sites alone', () => {
    assert.equal(e.cssFor('plain.example'), '');
    assert.equal(e.cssFor('quiet.example'), '');
    assert.equal(new FilterEngine().cssFor('news.example'), '');
  });

  it('refuses selectors that could add style of their own', () => {
    for (const bad of ['x{}body', 'a}html{background:url(//leak)', '.a/*', '.a*/', 'a[title="', "a[title='x]", '.a:not(.b', '.a)', '[x', '@import url(x)', '.a\\']) {
      assert.equal(isSafeSelector(bad), false, bad);
      assert.equal(parseList(`##${bad}`).hide.size, 0, bad);
    }
    for (const good of ['.ad', '#a > .b', 'a[href^="https://x.example/?a=1"]', 'div:has(> .ad)', 'a[title="(x]"]']) {
      assert.equal(isSafeSelector(good), true, good);
    }
  });

  it('skips extended syntax', () => {
    assert.equal(parseList('a.example#?#.x:has-text(Ad)\na.example##+js(foo)\na.example#$#log\namazon.*##.x').used, 0);
  });
});

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-lists-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function store({ body = 'ads.example\n', answer, home = fs.mkdtempSync(path.join(dir, 'p-')), now } = {}) {
  const asked = [];
  const fetch = async (address, options) => {
    asked.push([address, options]);
    if (answer) return answer(address);
    return { ok: true, status: 200, url: address, text: async () => body };
  };
  return { home, asked, lists: new FilterSubscriptions({ dir: home, fetch, ...(now ? { now } : {}) }) };
}

describe('Issue #34: choosing lists', () => {
  it('has everything off at first and contacts nobody', async () => {
    const { lists, asked } = store();
    lists.loadSaved();
    await lists.refreshStale();
    const state = lists.state();
    assert.deepEqual([state.easyprivacy, state.fanboyAnnoyances, state.customLists], [false, false, []]);
    assert.equal(asked.length, 0);
    assert.ok(lists.engine.isEmpty);
  });

  it('treats the list saved by earlier versions as no choice', () => {
    const { home } = store();
    fs.writeFileSync(path.join(home, 'recon_filter_subscriptions.json'), JSON.stringify([{ id: 'sub_easyprivacy', enabled: true }]));
    assert.equal(store({ home }).lists.state().easyprivacy, false);
  });

  it('downloads a list when turned on, without cookies, and remembers it', async () => {
    const { lists, asked, home } = store();
    const state = await lists.save({ easyprivacy: true });
    assert.deepEqual(asked.map(a => a[0]), [BUILT_IN.easyprivacy]);
    assert.equal(asked[0][1].credentials, 'omit');
    assert.equal(state.status[BUILT_IN.easyprivacy].state, 'on');
    assert.ok(blocks(lists.engine, 'https://ads.example/'));
    const again = store({ home });
    again.lists.loadSaved();
    assert.equal(again.lists.state().easyprivacy, true);
    assert.ok(blocks(again.lists.engine, 'https://ads.example/'), 'from the saved copy');
    assert.equal(again.asked.length, 0);
  });

  it('stops using a list as soon as it is turned off, and deletes its copy', async () => {
    const { lists, home } = store();
    await lists.save({ customLists: ['https://lists.example/a.txt'] });
    await lists.save({ customLists: [] });
    assert.ok(!blocks(lists.engine, 'https://ads.example/'));
    assert.deepEqual(fs.readdirSync(path.join(home, 'filter-lists')), []);
  });

  it('keeps the copy in use when an update fails, and refreshes only old ones', async () => {
    let time = 1_000_000_000_000;
    let broken = false;
    const { lists, asked } = store({
      now: () => time,
      answer: (address) => broken
        ? { ok: true, status: 200, url: address, text: async () => '<html>Sign in to the Wi-Fi</html>' }
        : { ok: true, status: 200, url: address, text: async () => 'ads.example\n' }
    });
    await lists.save({ easyprivacy: true });
    await lists.refreshStale();
    assert.equal(asked.length, 1);
    time += 5 * 24 * 60 * 60 * 1000;
    broken = true;
    await lists.refreshStale();
    assert.equal(asked.length, 2);
    assert.ok(blocks(lists.engine, 'https://ads.example/'));
    assert.match(lists.state().status[BUILT_IN.easyprivacy].error, /did not return a filter list/);
  });

  it('says why a download failed', async () => {
    const { lists } = store({ answer: () => ({ ok: false, status: 404 }) });
    const state = await lists.save({ fanboyAnnoyances: true });
    assert.deepEqual([state.status[BUILT_IN.fanboyAnnoyances].state, state.status[BUILT_IN.fanboyAnnoyances].error], ['failed', 'The server answered 404']);
  });

  it('takes https addresses only, or http from this computer, even after a redirect', async () => {
    for (const good of ['https://a.example/l.txt', 'http://127.0.0.1:8000/l.txt', 'http://localhost/l.txt']) assert.ok(isListAddress(good), good);
    for (const bad of ['http://a.example/l.txt', 'file:///etc/hosts', 'ftp://a/l', 'javascript:1', 'nonsense']) assert.ok(!isListAddress(bad), bad);
    const { lists } = store({ answer: () => ({ ok: true, status: 200, url: 'http://elsewhere.example/l.txt', text: async () => 'ads.example' }) });
    const state = await lists.save({ customLists: ['http://evil.example/x', 'https://a.example/l.txt'] });
    assert.deepEqual(state.customLists, ['https://a.example/l.txt']);
    assert.equal(state.status['https://a.example/l.txt'].state, 'failed');
  });

  it('is wired in, with switches that start off', () => {
    const main = read('src/main/index.js');
    assert.match(main, /isListed: \(request\) => filterLists\.engine\.blocks\(request\)/);
    assert.match(main, /'shields:save-subscriptions', \(event, choices\) => filterLists\.save\(choices\)/);
    const startup = main.slice(main.indexOf('const startup = app.whenReady()'));
    assert.ok(startup.indexOf('filterLists.loadSaved()') < startup.indexOf('createWindow();'));
    assert.match(main, /'dom-ready'[\s\S]{0,400}insertCSS\(css, \{ cssOrigin: 'user' \}\)/);
    const html = read('src/renderer/index.html');
    for (const id of ['toggle-sub-easyprivacy', 'toggle-sub-fanboy']) {
      assert.doesNotMatch(html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))[0], /checked/);
    }
    for (const host of ['v.firebog.net', 'secure.fanboy.co.nz']) {
      assert.ok(html.includes(host) && read('README.md').includes(host), host);
    }
  });
});
