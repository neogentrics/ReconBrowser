import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('src/renderer/index.html');
const css = read('src/renderer/style.css');
const pages = read('src/main/app-pages.js');

// Measured with the audit in docs/design/looks-selectors.md: Metallic and Glass were the browser's
// own rules and reached only the toolbar, the active tab, the pop-up and Settings. The three
// looks are now the shared files, which paint by the shared names, so a surface gets a look by wearing its name.
describe('Looks: Metallic, Glass and Crystal reach every surface', () => {
  it('loads all three shared look files in the window and serves them', () => {
    for (const file of ['metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon']) {
      assert.match(html, new RegExp(`href="shared/theme/${file}\\.css"`), file);
      assert.ok(pages.includes(`/renderer/shared/theme/${file}.css`), `${file} is served to the window`);
    }
  });

  it('has no look of its own left to disagree with the shared ones', () => {
    assert.doesNotMatch(css, /body\.aspect-(metallic|glass)/);
  });

  const worn = [
    ['workspace-dropdown-menu', 'popover'], ['container-picker-menu', 'popover'], ['ecosystem-dropdown', 'popover'],
    ['bookmarks-dropdown', 'popover'], ['vault-dropdown', 'popover'], ['shields-popover', 'popover'], ['toast', 'popover'],
    ['companion-rail', 'sidebar'], ['read-aloud-bar', 'speak-bar'], ['settings-modal', 'shortcuts']
  ];
  for (const [id, name] of worn) {
    it(`#${id} wears the shared name .${name}`, () => {
      const tag = html.match(new RegExp(`<[a-z]+[^>]*\\bid="${id}"[^>]*>`))?.[0] || '';
      assert.match(tag, new RegExp(`class="[^"]*\\b${name}\\b`), tag.slice(0, 120));
    });
  }

  it('paints no menu box inline, where a look cannot reach it', () => {
    for (const id of ['bookmarks-dropdown', 'vault-dropdown']) {
      const tag = html.match(new RegExp(`<div[^>]*\\bid="${id}"[^>]*>`))[0];
      assert.doesNotMatch(tag, /background|box-shadow|border:/, id);
    }
  });
});

describe('Looks: the strips under the address bar', () => {
  for (const id of ['default-browser-banner', 'bookmarks-bar']) {
    it(`#${id} is a toolbar with no fill of its own inline`, () => {
      const tag = html.match(new RegExp(`<div[^>]*\\bid="${id}"[^>]*>`))[0];
      assert.match(tag, /class="[^"]*\btoolbar\b/);
      assert.doesNotMatch(tag, /background/);
    });
  }

  it('Neon Glow lights the address bar and the other controls on the frame', () => {
    assert.match(css, /data-surface="neon"\] body :is\(#omnibar, \.workspace-pill, \.shields-widget/);
  });
});

describe('Settings pages scroll once', () => {
  it('no list inside a Settings page has a short scrolling box of its own', () => {
    const settings = html.slice(html.indexOf('id="settings-modal"'), html.indexOf('id="about-dlg"'));
    assert.doesNotMatch(settings, /max-height:\s*\d+px;\s*overflow-y:\s*auto/);
  });
});
