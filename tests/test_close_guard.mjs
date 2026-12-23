import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { CloseGuard } = require('../src/main/close-guard.js');

describe('Closing asks first', () => {
  it('about unsent text in this window’s tabs only, until the page is left', () => {
    const guard = new CloseGuard();
    guard.note(7, '1:1', true);
    assert.equal(guard.hasTyped(7), true);
    assert.deepEqual(guard.reasons(1, { tabs: [7, 8], leaving: false }), { typed: 1, form: false, downloads: 0 });
    assert.equal(guard.reasons(2, { tabs: [9], leaving: false }), null);
    guard.forget(7);
    assert.equal(guard.reasons(1, { tabs: [7, 8], leaving: false }), null);
  });

  it('per frame, and forgets a frame that has gone', () => {
    const guard = new CloseGuard();
    let there = true;
    guard.note(7, '1:1', true);
    guard.note(7, '1:2', true, () => there);
    guard.note(7, '1:1', false);
    assert.equal(guard.hasTyped(7), true);
    there = false;
    assert.equal(guard.hasTyped(7), false);
  });

  it('about downloads only when the browser goes with the window', () => {
    const guard = new CloseGuard({ downloads: () => 2 });
    assert.equal(guard.reasons(1, { tabs: [], leaving: false }), null);
    assert.deepEqual(guard.reasons(1, { tabs: [], leaving: true }), { typed: 0, form: false, downloads: 2 });
  });

  it('about a changed form', () => {
    const guard = new CloseGuard();
    guard.setForm(1, true);
    assert.equal(guard.reasons(1, { tabs: [], leaving: false }).form, true);
    guard.setForm(1, false);
    assert.equal(guard.reasons(1, { tabs: [], leaving: false }), null);
  });

  it('once per window after “close anyway”, and again after “keep open”', () => {
    const guard = new CloseGuard({ downloads: () => 1 });
    guard.note(7, '1:1', true);
    guard.note(9, '2:1', true);
    const first = guard.reasons(1, { tabs: [7], leaving: true });
    guard.allow(1, first);
    assert.equal(guard.reasons(1, { tabs: [7], leaving: true }), null);
    // The other window still asks about its text, not about the downloads again
    assert.deepEqual(guard.reasons(2, { tabs: [9], leaving: true }), { typed: 1, form: false, downloads: 0 });
    guard.keep();
    assert.equal(guard.reasons(1, { tabs: [7], leaving: true }).downloads, 1);
  });
});
