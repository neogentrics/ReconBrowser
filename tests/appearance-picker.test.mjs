// The shared picker (recon-theme 0.7.0): colours, look and typeface in Appearance, the typefaces served to the window, and the
// fonts a person adds, kept as plain files in the data folder and only reachable from the browser's own window.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { ORIGIN, pageHandler } = require('../src/main/app-pages.js');
const root = path.join(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const get = (handler, address) => handler(new Request(address));
const families = JSON.parse(read('src/renderer/shared/theme/fonts.json')).families.map((f) => f.id);

test('the window is served each typeface’s stylesheet and font files, the picker and its font code, and nothing outside them', async () => {
  const window = pageHandler({ forWindow: true });
  const tab = pageHandler();
  const shared = `${ORIGIN}/renderer/shared/theme`;
  for (const id of families) {
    const css = await get(window, `${shared}/fonts/${id}/font.css`);
    assert.equal(css.status, 200, id);
    assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');
    const file = /url\(["']?\.?\/?([^"')]+\.woff2)/.exec(await css.text())?.[1];
    assert.ok(file, `${id}'s stylesheet names a font file`);
    const font = await get(window, `${shared}/fonts/${id}/${file}`);
    assert.equal(font.status, 200, `${id}/${file}`);
    assert.equal(font.headers.get('content-type'), 'font/woff2');
    assert.equal((await get(tab, `${shared}/fonts/${id}/font.css`)).status, 404, 'a tab is not served the fonts');
    assert.equal((await get(window, `${shared}/fonts/${id}/LICENSE.txt`)).status, 404, 'the licence text stays in the folder');
  }
  for (const file of ['picker.js', 'fonts-user.js']) {
    const answer = await get(window, `${shared}/${file}`);
    assert.equal(answer.status, 200, file);
    assert.equal(answer.headers.get('content-type'), 'text/javascript; charset=utf-8');
    assert.equal((await get(tab, `${shared}/${file}`)).status, 404, `a tab is not served ${file}`);
  }
  // Only plain names inside a family's folder
  for (const bad of ['fonts/lexend/../../../../package.json', 'fonts/lexend/sub/x.woff2', 'fonts/Lexend/font.css', 'fonts/lexend/font.exe', 'fonts-folder.mjs', 'looks.json']) {
    const answer = await get(window, `${shared}/${bad}`);
    assert.ok([404, 400].includes(answer.status) || answer.url.endsWith('/theme.css') === false, bad);
    assert.notEqual(answer.status, 200, bad);
  }
});

test('the page puts the picker in Appearance and keeps the choice in the settings it already had', () => {
  const html = read('src/renderer/index.html');
  assert.match(html, /<div id="theme-picker"><\/div>/);
  const order = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  const at = (name) => order.indexOf(`shared/theme/${name}.css`);
  assert.ok(at('theme') < at('fonts') && at('fonts') < order.indexOf('style.css'), 'fonts.css comes right after the theme');
  assert.ok(at('backdrop') < at('shape'), 'the rounded corners come after the looks');
  assert.ok(at('carbon') < at('backdrop') && at('backdrop') < at('picker') && at('picker') < at('buttons'), 'the backdrop and the picker come after the looks');
  assert.equal(order.at(-1), 'shared/theme/buttons.css', 'buttons.css is last');
  assert.match(html, /<div class="settings-modal-wrapper screen">/, 'the settings screen gets the look’s background');
  const renderer = read('src/renderer/renderer.js');
  for (const key of ['recon_theme', 'recon_theme_mode', 'recon_aspect', 'recon_crystal', 'recon_font']) assert.ok(renderer.includes(`'${key}'`), key);
  assert.match(renderer, /applyThemeAndAspect\(c\.theme, c\.look, \{ mode: c\.mode \}\)/, 'light, dark or auto is kept as picked');
  assert.match(renderer, /userFonts\.loadAll\(\)/, 'the fonts a person added load at start');
});

test('the fonts a person adds can be listed, read, written and removed only from the browser’s own window', () => {
  const main = read('src/main/index.js');
  for (const channel of ['fonts:list', 'fonts:read', 'fonts:write', 'fonts:remove']) {
    assert.match(main, new RegExp(`ipcMain\\.handle\\('${channel}', \\(event[^)]*\\) => fontsFor\\(event,`), channel);
    assert.ok(read('src/preload/ui.js').includes(`'${channel}'`), `${channel} is a channel of the window`);
  }
  assert.match(main, /if \(!isBrowserUi\(event\.sender\)\) throw/, 'a tab cannot reach the fonts');
  assert.match(main, /path\.join\(app\.getPath\('userData'\), 'fonts'\)/, 'in the data folder');
  assert.match(read('src/preload/ui.js'), /exposeInMainWorld\('reconFonts'/);
});

test('a font file is kept, listed, read back and removed, and a bad one is refused', async (t) => {
  const { createFolderStorage } = await import(pathToFileURL(path.join(root, 'src/renderer/shared/theme/fonts-folder.mjs')).href);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-fonts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const storage = createFolderStorage(path.join(dir, 'fonts'));
  const woff2 = fs.readFileSync(path.join(root, 'src/renderer/shared/theme/fonts/lexend', fs.readdirSync(path.join(root, 'src/renderer/shared/theme/fonts/lexend')).find((f) => f.endsWith('.woff2'))));
  await storage.write({ id: 'MyFont.woff2' }, new Uint8Array(woff2));
  assert.equal((await storage.list()).length, 1);
  assert.deepEqual([...await storage.read('MyFont.woff2')], [...woff2], 'read back as it was kept');
  await assert.rejects(() => storage.write({ id: 'notes.ttf' }, new TextEncoder().encode('this is not a font')), 'a text file renamed .ttf is refused');
  await assert.rejects(() => storage.read('../../x'), 'a name with a path is refused');
  await storage.remove('MyFont.woff2');
  assert.equal((await storage.list()).length, 0);
});

test('every typeface that comes with the app is listed under its licence', () => {
  const notices = read('THIRD_PARTY_NOTICES.md');
  const licences = read('src/main/licences.js');
  assert.match(licences, /SIL Open Font Licence 1\.1/);
  for (const label of ['Atkinson Hyperlegible Next', 'Lexend', 'OpenDyslexic', 'Inter', 'Literata', 'JetBrains Mono']) {
    assert.ok(notices.includes(label), `${label} is in THIRD_PARTY_NOTICES.md`);
  }
});
