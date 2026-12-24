import nodeTest from 'node:test';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TabMoves, cleanTab } = require('../src/main/tab-move.js');
const tabOrder = require('../src/renderer/tab-order.js');
const { menuTemplate } = require('../src/main/context-menus.js');
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

const tab = { tabId: 3, url: 'https://example.org/', containerId: 'default', pinned: true };

describe('tabs: moving one to another window', () => {
  it('hands an offered tab to another window, once', () => {
    const moves = new TabMoves();
    assert.ok(moves.offer('A', 'name', tab));
    assert.equal(moves.take('name', 'A'), null, 'its own window only reorders it');
    const taken = moves.take('name', 'B');
    assert.equal(taken.from, 'A');
    assert.deepEqual([taken.tab.url, taken.tab.pinned, taken.tab.muted], [tab.url, true, false]);
    assert.equal(moves.take('name', 'B'), null);
  });

  it('keeps one offer per window and drops it when the drag ends', () => {
    const moves = new TabMoves();
    moves.offer('A', 'first', tab);
    moves.offer('A', 'second', tab);
    assert.equal(moves.take('first', 'B'), null);
    moves.end('second');
    assert.equal(moves.take('second', 'B'), null);
  });

  it('takes nothing that is not a tab, and only a private tab keeps its storage', () => {
    for (const bad of [null, {}, { ...tab, url: '' }, { ...tab, tabId: 'x' }, { ...tab, containerId: 7 }]) assert.equal(cleanTab(bad), null);
    assert.equal(cleanTab({ ...tab, partitionKey: 'recon_ephemeral_1' }).partitionKey, null);
    assert.equal(cleanTab({ ...tab, isEphemeral: true, partitionKey: 'persist:recon_default' }).partitionKey, null);
    assert.equal(cleanTab({ ...tab, isEphemeral: true, partitionKey: 'recon_ephemeral_1' }).partitionKey, 'recon_ephemeral_1');
  });

  it('does not burn a private tab that moved, and closes a window left with none', () => {
    const renderer = read('src/renderer/renderer.js');
    assert.match(renderer, /tab\.isEphemeral && tab\.partitionKey && !moved/);
    assert.match(renderer, /if \(moved\) keepClosedTabsForNextWindow\(\)\.then\(\(\) => window\.close\(\)\);/);
  });
});

describe('tabs: where a dragged tab lands, and the list of all tabs', () => {
  const boxes = [0, 1, 2].map(i => ({ left: i * 100, width: 100 }));
  const none = [false, false, false];

  it('goes before the tab whose left half it is over, or at the end', () => {
    assert.deepEqual([10, 60, 160, 900].map(x => tabOrder.landingIndex(boxes, x, none, false)), [0, 1, 2, 3]);
  });

  it('keeps pinned tabs together', () => {
    assert.equal(tabOrder.landingIndex(boxes, 10, [true, false, false], false), 1);
    assert.equal(tabOrder.landingIndex(boxes, 900, [true, false, false], true), 1);
  });

  it('accepts a drag on every element it enters, or a drop on a tab’s title is lost', () => {
    assert.match(read('src/renderer/tab-strip.js'), /addEventListener\('dragenter', \(e\) => \{\n  if \(e\.dataTransfer\.types\.includes\(TAB_DRAG\)\) e\.preventDefault\(\);/);
  });

  it('lists every tab with the one on screen ticked', () => {
    const chosen = [];
    const menu = menuTemplate('all-tabs', { tabs: [{ id: 1, title: 'A & B' }, { id: 2, title: 'x'.repeat(200), active: true }, { id: 'no' }] }, c => chosen.push(c));
    assert.deepEqual(menu.map(i => [i.label.length > 80, i.checked]), [[false, false], [false, true]]);
    assert.equal(menu[0].label, 'A && B');
    menu[1].click();
    assert.deepEqual(chosen, [{ action: 'show', value: 2 }]);
  });
});

nodeTest('moving a tab asks first only when text was typed and not sent', async () => {
  const require_ = (await import('node:module')).createRequire(import.meta.url);
  const { mayLeave, cleanTab } = require_('../src/main/tab-move.js');
  let asked = 0;
  const answer = (response) => async () => { asked++; return { response }; };
  assert.equal(await mayLeave({ from: {}, tab: { typed: false } }, answer(1)), true);
  assert.equal(asked, 0);
  assert.equal(await mayLeave({ from: {}, tab: { typed: true } }, answer(1)), false, 'kept');
  assert.equal(await mayLeave({ from: {}, tab: { typed: true } }, answer(0)), true, 'moved anyway');
  assert.equal(asked, 2);
  assert.equal(cleanTab({ tabId: 1, url: 'https://example.com/', containerId: 'default', typed: true }).typed, true);
});
