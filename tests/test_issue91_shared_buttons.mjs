// #91: recon-theme v0.5.0's buttons. theme/buttons.css only styles the class names it knows
// (.tb-btn, .big-btn, ...), and only when it is loaded after everything else. What it looks
// like in every theme and finish is measured by `npm run test:looks`.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const window = read('src/renderer/index.html');
const script = [read('src/renderer/renderer.js'), read('src/renderer/local-control.js')].join('\n');
/** Every class list (in an attribute or a JavaScript string) that names one of these buttons */
const classLists = (text, name) => [...text.matchAll(new RegExp(String.raw`(?:class="|className(?: =|:) '|class=\\?")([^"'$]*?)(?<![\w-])${name}(?![\w-])([^"']*)["']`, 'g'))]
  .map(match => `${match[1]}${name}${match[2]}`.split(/\s+/).filter(Boolean));

describe('#91: the shared buttons', () => {
  it('are loaded last, after the browser’s own styles, and only by the window', () => {
    const sheets = [...window.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]);
    assert.equal(sheets.at(-1), 'shared/theme/buttons.css');
    assert.ok(sheets.indexOf('style.css') < sheets.indexOf('shared/theme/buttons.css'));
    for (const page of ['startpage.html', 'history.html', 'gemini-viewer.html']) {
      assert.doesNotMatch(read(`src/renderer/${page}`), /buttons\.css/, `${page} is a tab page and doesn’t take them`);
    }
  });

  it('reach the main buttons, which are named in the shared stylesheet’s words', () => {
    const all = (name) => [window, script].flatMap(text => classLists(text, name));
    assert.ok(all('btn-primary').length > 10 && all('btn-subtle').length > 20 && all('btn-secondary').length > 5, 'the buttons were found');
    for (const text of [window, script]) {
      for (const list of classLists(text, 'btn-primary')) assert.ok(list.includes('big-btn'), `btn-primary without big-btn: ${list.join(' ')}`);
      for (const name of ['btn-subtle', 'btn-secondary', 'btn-subtle-full']) {
        for (const list of classLists(text, name)) assert.ok(list.includes('tb-btn'), `${name} without tb-btn: ${list.join(' ')}`);
      }
    }
    assert.match(script, /button\.className = primary \? 'btn-primary big-btn' : 'btn-subtle tb-btn'/);
  });

  it('leave the toolbar’s icon buttons with the browser’s own finish', () => {
    // Its Solid, Metallic and Glass rules set their colours with !important, which the shared rules can't override
    assert.match(read('src/renderer/style.css'), /body\.aspect-solid \.nav-icon-btn \{[^}]*!important/);
    assert.doesNotMatch(window, /nav-icon-btn[^"]*tb-btn|id="btn-(?:back|forward|reload|home)" class="tb-btn"/);
  });

  it('are served to the window, with the Crystal look; the Crystal numbers to nobody', () => {
    const pages = read('src/main/app-pages.js');
    assert.match(pages, /WINDOW_SHARED_STYLES = \['\/renderer\/shared\/theme\/metallic\.css', '\/renderer\/shared\/theme\/glass\.css', '\/renderer\/shared\/theme\/crystal\.css', '\/renderer\/shared\/theme\/neon\.css', '\/renderer\/shared\/theme\/matte\.css', '\/renderer\/shared\/theme\/retro\.css', '\/renderer\/shared\/theme\/holographic\.css', '\/renderer\/shared\/theme\/carbon\.css', '\/renderer\/shared\/theme\/buttons\.css'\]/);
    assert.doesNotMatch(pages, /crystal\.json|crystal-colors/);
  });
});
