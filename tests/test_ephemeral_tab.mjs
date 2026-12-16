import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const read = (name) => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
const require = createRequire(import.meta.url);
const renderer = read('renderer/renderer.js');
const page = read('renderer/ephemeral-startpage.html');

describe('ephemeral tabs', () => {
  it('open on their own start page, which a tab may load', () => {
    assert.match(renderer, /getStartPageURL\(isEphemeral \|\| containerId === 'ephemeral'\)/);
    assert.match(renderer, /ephemeral \? 'ephemeral-startpage\.html' : 'startpage\.html'/);
    const { pageFile } = require('../src/main/app-pages.js');
    assert.ok(pageFile('/renderer/ephemeral-startpage.html', { forWindow: false }));
  });

  it('say what is wiped, what is kept and what others still see', () => {
    for (const words of ['History', 'Cookies', 'cache', 'forms', 'Downloads list',
      'Files you download stay on your computer', 'IP address', 'not a VPN']) assert.ok(page.includes(words), words);
  });

  it('use a page that runs nothing and loads nothing', () => {
    assert.doesNotMatch(page, /<script|<link|src=/);
    assert.match(page, /default-src 'none'/);
  });

  it('start the address text after the badge, whatever its width', () => {
    assert.match(renderer, /omnibar\.style\.paddingLeft = `\$\{badge\.offsetLeft \+ badge\.offsetWidth \+ 8\}px`/);
    assert.match(renderer, /watcher\.observe\(badge\);\n\s+watcher\.observe\(omnibar\);/);
  });
});
