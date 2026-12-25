// Right-click in the browser's own text boxes: the address bar, Find and the rest (issue 127)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { textTemplate, offerTextMenu } = createRequire(import.meta.url)('../src/main/context-menus.js');
const all = { canUndo: true, canRedo: true, canCut: true, canCopy: true, canPaste: true, canSelectAll: true };
const usable = (params) => textTemplate(params).filter(i => i.role && i.enabled).map(i => i.role);

test('a text box offers Undo, Redo, Cut, Copy, Paste and Select All, greyed out when not possible', () => {
  assert.deepEqual(textTemplate({ editFlags: all }).filter(i => i.role).map(i => i.role),
    ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll']);
  assert.deepEqual(usable({ editFlags: { canPaste: true, canSelectAll: true } }), ['paste', 'selectAll']);
});

test('a password box never offers Cut or Copy', () => {
  assert.deepEqual(usable({ editFlags: all, formControlType: 'input-password' }),
    ['undo', 'redo', 'paste', 'selectAll']);
});

test('the menu opens for text boxes only, at the box when a key asked for it', () => {
  let listener;
  const shown = [];
  const contents = { on: (name, fn) => { assert.equal(name, 'context-menu'); listener = fn; } };
  const Menu = { buildFromTemplate: () => ({ popup: (options) => shown.push(options) }) };
  offerTextMenu({ Menu, contents, windowOf: () => 'the window' });

  listener({}, { isEditable: false, editFlags: all, menuSourceType: 'mouse' });
  assert.equal(shown.length, 0);
  listener({}, { isEditable: true, editFlags: all, menuSourceType: 'mouse', x: 5, y: 6 });
  listener({}, { isEditable: true, editFlags: all, menuSourceType: 'keyboard', x: 5, y: 6 });
  assert.deepEqual(shown, [{ window: 'the window' }, { window: 'the window', x: 5, y: 6, sourceType: 'keyboard' }]);
});
