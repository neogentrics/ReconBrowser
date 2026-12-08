import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = fs.readFileSync(path.join(root, 'src/main/index.js'), 'utf8').replace(/\r\n/g, '\n');
const { createShieldsGuard, createPageHeadings, parseFilterList } = require('../src/main/shields-guard.js');

const PAUSED = 'https://paused.example/page';
const NEXT = 'https://next.example/page';
const LISTED = 'listed.invalid';
const TRACKER = 'tracker.test';

/** A tab with what it shows and what it has started to load, and Shields paused for one site. */
function setUp() {
  const tab = { shown: '', heading: '' };
  const warned = [];
  const guard = createShieldsGuard({
    rules: parseFilterList(`||${TRACKER}^`),
    isEnabled: () => true,
    pausedHosts: new Set(['paused.example']),
    pageUrlOf: () => tab.shown,
    headingOf: () => tab.heading,
    knownBad: (host) => (host === LISTED ? LISTED : null),
    onKnownBad: (details) => warned.push(details.url)
  });
  const blocked = (host, { referrer = '', resourceType = 'image' } = {}) => {
    let answer;
    guard.handle({ url: `https://${host}/thing`, referrer, resourceType, webContentsId: 7 }, (a) => { answer = a; });
    return answer.cancel;
  };
  return { tab, blocked, warned, at: (shown, heading = '') => Object.assign(tab, { shown, heading }) };
}

describe('Issue #79: a pause does not carry over to the next page', () => {
  for (const [what, host] of [['a listed site', LISTED], ['a tracker', TRACKER]]) {
    it(`blocks ${what} for the next page while the tab still shows the paused one (the values recorded in the app)`, () => {
      const t = setUp();
      t.at(PAUSED, NEXT);
      for (const resourceType of ['image', 'script', 'subFrame', 'xhr']) {
        assert.equal(t.blocked(host, { referrer: 'https://next.example/', resourceType }), true, resourceType);
      }
    });

    it(`blocks ${what} for the next page even when it sends no referrer`, () => {
      const t = setUp();
      t.at(PAUSED, NEXT);
      assert.equal(t.blocked(host), true);
    });

    it(`blocks ${what} on an ordinary page, as before`, () => {
      const t = setUp();
      t.at(NEXT);
      assert.equal(t.blocked(host, { referrer: 'https://next.example/' }), true);
    });
  }
});

describe('Issue #79: the pause still covers the paused site', () => {
  it('lets its parts through while it is the page, with or without a referrer', () => {
    const t = setUp();
    t.at(PAUSED);
    for (const host of [LISTED, TRACKER]) {
      assert.equal(t.blocked(host, { referrer: 'https://paused.example/' }), false);
      assert.equal(t.blocked(host), false);
      // A frame from somewhere else inside it asks with its own address
      assert.equal(t.blocked(host, { referrer: 'https://frame.example/' }), false);
    }
  });

  it('covers it from its first request, while the tab still shows the page before', () => {
    const t = setUp();
    t.at(NEXT, PAUSED);
    assert.equal(t.blocked(LISTED, { referrer: 'https://paused.example/' }), false);
  });

  it('covers what the paused page still asks for after another page has been started', () => {
    const t = setUp();
    t.at(PAUSED, NEXT);
    assert.equal(t.blocked(LISTED, { referrer: 'https://paused.example/' }), false);
  });

  it('does not cover what the page before asks for while the paused site is loading', () => {
    const t = setUp();
    t.at(NEXT, PAUSED);
    assert.equal(t.blocked(LISTED, { referrer: 'https://next.example/' }), true);
    assert.equal(t.blocked(LISTED), true);
  });

  it('goes on covering it while it reloads or moves within its own site', () => {
    const t = setUp();
    t.at(PAUSED, 'https://paused.example/other');
    assert.equal(t.blocked(LISTED), false);
  });

  it('never lets a listed page itself open because of the page before it', () => {
    const t = setUp();
    t.at(PAUSED, `https://${LISTED}/thing`);
    assert.equal(t.blocked(LISTED, { resourceType: 'mainFrame', referrer: 'https://paused.example/' }), true);
    assert.equal(t.warned.length, 1);
  });
});

describe('Issue #79: a site may load its own files, judged the same way', () => {
  it('does not let the next page load them because the tab still shows that site', () => {
    const t = setUp();
    t.at(`https://${TRACKER}/home`, NEXT);
    assert.equal(t.blocked(TRACKER, { referrer: 'https://next.example/' }), true);
  });

  it('lets that site load them from its first request, and while it is the page', () => {
    const t = setUp();
    t.at(NEXT, `https://${TRACKER}/home`);
    assert.equal(t.blocked(TRACKER, { referrer: `https://${TRACKER}/` }), false);
    t.at(`https://${TRACKER}/home`);
    assert.equal(t.blocked(TRACKER), false);
  });
});

describe('Issue #79: knowing where a tab is going', () => {
  const contents = () => Object.assign(new EventEmitter(), { id: 7 });
  const start = (c, url, more = {}) => c.emit('did-start-navigation', { url, isMainFrame: true, isSameDocument: false, ...more });
  const watched = () => {
    const headings = createPageHeadings();
    const c = contents();
    headings.watch(c);
    return { c, heading: () => headings.of(7) };
  };

  it('notes a load from its start, follows its redirects, and drops it when the page shows', () => {
    const { c, heading } = watched();
    start(c, 'https://a.test/');
    assert.equal(heading(), 'https://a.test/');
    c.emit('did-redirect-navigation', { url: 'https://b.test/', isMainFrame: true, isSameDocument: false });
    assert.equal(heading(), 'https://b.test/');
    c.emit('did-navigate', {}, 'https://b.test/', 200, 'OK');
    assert.equal(heading(), '');
  });

  it('keeps the later load when an earlier page arrives late', () => {
    const { c, heading } = watched();
    start(c, 'https://first.test/');
    start(c, 'https://second.test/');
    c.emit('did-navigate', {}, 'https://first.test/', 200, 'OK');
    assert.equal(heading(), 'https://second.test/');
  });

  it('ignores frames and moves within a page, and forgets loads that end without a page', () => {
    const { c, heading } = watched();
    start(c, 'https://frame.test/', { isMainFrame: false });
    start(c, 'https://page.test/#part', { isSameDocument: true });
    assert.equal(heading(), '');
    start(c, 'https://page.test/download');
    c.emit('did-stop-loading');
    assert.equal(heading(), '');
    start(c, 'https://page.test/');
    c.emit('destroyed');
    assert.equal(heading(), '');
  });

  it('is given every web contents, and Shields asks it', () => {
    assert.match(main, /app\.on\('web-contents-created', \(_event, contents\) => \{[^}]*?pageHeadings\.watch\(contents\);/s);
    assert.match(main, /headingOf: \(id\) => pageHeadings\.of\(id\),/);
  });
});
