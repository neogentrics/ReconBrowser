// #86: shortcuts keep an old icon after updates. What the installer does to real
// shortcuts is checked on Windows, in tests/packaged/windows-installer.mjs.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = fs.readFileSync(path.join(root, 'build', 'installer.nsh'), 'utf8').replace(/\r\n/g, '\n');
const macro = (name) => new RegExp(`!macro ${name}\\n([\\s\\S]*?)\\n!macroend`).exec(script)?.[1] ?? '';

describe('#86: shortcut icons follow the app icon', () => {
  it('names the icon file after the art, so changed art gets a new name', () => {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'build', 'icon.ico'))).digest('hex').slice(0, 8);
    const named = /!define RB_ICON_FILE "\$\{RB_ICON_PREFIX\}([0-9a-f]+)\.ico"/.exec(script)?.[1];
    assert.equal(named, hash, `build/icon.ico changed: set RB_ICON_FILE to "\${RB_ICON_PREFIX}${hash}.ico" in build/installer.nsh`);
  });

  it('refreshes them on every install and update', () => {
    assert.match(macro('customInstall'), /!insertmacro rbRefreshShortcuts/);
    assert.doesNotMatch(macro('customInstall').split('rbRefreshShortcuts')[0], /isUpdated/);
  });

  it('edits only shortcuts that exist, and never makes or removes one', () => {
    const repoint = macro('rbRepointShortcut');
    assert.match(repoint, /\$\{if\} \$\{FileExists\} "\$3"/);
    for (const text of [repoint, macro('rbRefreshShortcuts')]) {
      assert.doesNotMatch(text, /^\s*(CreateShortCut|Delete|Rename|WinShell::)/m);
    }
  });
});
