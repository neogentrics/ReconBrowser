// The shared themes (recon-theme): the copies are what theme.lock says, the picker and the
// menu come from the shared list, and a theme saved by an earlier version keeps working.
// Nothing here reaches for the other repository: it's private, and CI has no access.
// `npm run test:looks` measures the words on the app's own screens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { THEME, sync, verify } from '../scripts/theme-sync.mjs';
import { themeColours, contrast, mix } from './theme-colours.mjs';

const require = createRequire(import.meta.url);
const choice = require('../src/renderer/theme-choice.js');
const { themeMenuItems } = require('../src/main/theme-menu.js');

const root = path.join(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const lock = JSON.parse(read(THEME.lock));
const list = JSON.parse(read(`${THEME.into}/theme/themes.json`));
const ids = list.themes.map(t => t.id);

test('the shared files here are exactly what theme.lock says, taken in at a tag', () => {
  assert.deepEqual(verify(root), []);
  assert.equal(lock.source, 'neogentrics/recon-theme');
  assert.match(lock.tag, /^v\d+\.\d+\.\d+$/);
  assert.match(lock.commit, /^[0-9a-f]{40}$/);
  const taken = Object.keys(lock.pieces.theme.files);
  for (const name of ['backdrop.css', 'brand.js', 'buttons.css', 'fonts.css', 'fonts.json', 'fonts-folder.mjs', 'fonts-user.js', 'looks.json', 'picker.css', 'picker.js', 'theme.css', 'themes.json']) {
    assert.ok(taken.includes(name), `${name} is taken in`);
  }
  // Every family of typeface comes with its stylesheet, its font files and its licence
  for (const family of JSON.parse(read(`${THEME.into}/theme/fonts.json`)).families) {
    for (const file of ['font.css', 'LICENSE.txt']) assert.ok(taken.includes(`fonts/${family.id}/${file}`), `${family.id}/${file}`);
    assert.ok(taken.some((name) => name.startsWith(`fonts/${family.id}/`) && name.endsWith('.woff2')), `${family.id} has its font files`);
  }
  assert.match(read('.gitattributes'), /^src\/renderer\/shared\/\*\* -text$/m, 'no system may change their line endings');
});

test('an edited, missing or added file is caught', (t) => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-drift-'));
  t.after(() => fs.rmSync(copy, { recursive: true, force: true }));
  fs.cpSync(path.join(root, THEME.into), path.join(copy, THEME.into), { recursive: true });
  for (const f of [THEME.lock, 'package.json']) fs.cpSync(path.join(root, f), path.join(copy, f));
  assert.deepEqual(verify(copy), []);
  const file = path.join(copy, THEME.into, 'theme', 'theme.css');
  const original = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, `${original}\n:root { --accent: red; }\n`);
  assert.ok(verify(copy).some(p => /theme\.css was changed here: change it in neogentrics\/recon-theme/.test(p)));
  fs.rmSync(file);
  assert.ok(verify(copy).some(p => /theme\.css is missing/.test(p)));
  fs.writeFileSync(file, original);
  fs.writeFileSync(path.join(copy, THEME.into, 'theme', 'mine.css'), '.toolbar {}');
  assert.ok(verify(copy).some(p => p.includes(`theme/mine.css isn’t in ${THEME.lock}`)));
});

test('theme-sync copies a tag and writes theme.lock, and refuses a branch or a moved tag', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-script-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const repo = path.join(dir, 'recon-theme');
  const app = path.join(dir, 'app');
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { stdio: 'pipe' });
  fs.mkdirSync(path.join(repo, 'theme'), { recursive: true });
  // The theme folder is several groups in one: the theme itself, the shared font files and each family's own folder
  const groups = { theme: { files: ['theme.css'] }, fonts: { files: ['fonts.css'] } };
  for (const family of THEME.merge.theme.filter((g) => g.startsWith('font-'))) groups[family] = { files: [`fonts/${family.slice(5)}/font.css`] };
  fs.writeFileSync(path.join(repo, 'modules.json'), JSON.stringify(groups));
  fs.writeFileSync(path.join(repo, 'theme', 'theme.css'), ':root {}\n');
  fs.writeFileSync(path.join(repo, 'theme', 'fonts.css'), '/* fonts */\n');
  for (const group of Object.values(groups)) {
    for (const file of group.files.filter((f) => f.includes('/'))) {
      fs.mkdirSync(path.dirname(path.join(repo, 'theme', file)), { recursive: true });
      fs.writeFileSync(path.join(repo, 'theme', file), '/* family */\n');
    }
  }
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'first');
  git('tag', 'v1.0.0');
  git('branch', 'v9.0.0');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(path.join(app, 'package.json'), '{}');

  assert.deepEqual(sync({ root: app, tag: 'v1.0.0', source: repo }).problems, []);
  assert.equal(fs.readFileSync(path.join(app, THEME.into, 'theme', 'theme.css'), 'utf8'), ':root {}\n');
  assert.equal(JSON.parse(fs.readFileSync(path.join(app, THEME.lock), 'utf8')).source, 'neogentrics/recon-theme');
  assert.throws(() => sync({ root: app, tag: 'v9.0.0', source: repo }), /isn’t a tag/);
  assert.throws(() => sync({ root: app, tag: 'main', source: repo }), /isn’t a tag like/);
  fs.writeFileSync(path.join(repo, 'theme', 'theme.css'), ':root { color: red }\n');
  git('commit', '-q', '-am', 'second');
  git('tag', '-f', 'v1.0.0');
  assert.throws(() => sync({ root: app, tag: 'v1.0.0', source: repo }), /has moved/);
});

test('the browser has no theme blocks of its own left', () => {
  const files = fs.readdirSync(path.join(root, 'src/renderer')).filter(f => /\.(css|html|js)$/.test(f));
  for (const file of files) assert.doesNotMatch(read(`src/renderer/${file}`), /body\.theme-|class="theme-|`theme-\$\{/, file);
  for (const page of ['index.html', 'startpage.html', 'history.html', 'gemini-viewer.html']) {
    const loaded = [...read(`src/renderer/${page}`).matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m => m[1]);
    // The window also loads the typefaces (fonts.css) straight after the theme
    const expected = page === 'index.html' ? ['shared/theme/theme.css', 'shared/theme/fonts.css', 'theme-map.css'] : ['shared/theme/theme.css', 'theme-map.css'];
    assert.deepEqual(loaded.slice(0, expected.length), expected, `${page} loads the themes, then the browser’s names for them`);
    assert.match(read(`src/renderer/${page}`), /<html lang="en" data-theme="cyber" data-tone="dark"/, page);
  }
  assert.match(read('src/renderer/index.html'), /data-app="recon-browser"/);
  assert.match(read('src/renderer/index.html'), /<div id="tab-strip" class="tabstrip">[\s\S]*<header id="recon-navbar" class="toolbar">/);
});

test('the start and history pages take the theme the window hands them', () => {
  for (const page of ['startpage.html', 'history.html']) {
    const source = read(`src/renderer/${page}`);
    const from = source.indexOf('window.applyReconTheme = function');
    const receiver = source.slice(from, source.indexOf('\n    };', from) + 7);
    const root = { dataset: { theme: 'cyber', tone: 'dark' } };
    const body = { className: 'aspect-solid' };
    const window = {};
    vm.runInNewContext(receiver, { window, document: { documentElement: root, body } });
    window.applyReconTheme('sepia', 'glass', 'light');
    assert.deepEqual([root.dataset.theme, root.dataset.tone, body.className], ['sepia', 'light', 'aspect-glass'], page);
    window.applyReconTheme();
    assert.equal(root.dataset.theme, 'sepia', `${page} stays as it is when no theme is named`);
    // A tab's storage is not the window's: reading a theme from it would always give the default
    assert.doesNotMatch(source, /localStorage\.getItem\('recon_(theme|aspect)/, page);
  }
});

test('every theme in the list has colours, and the window needs no theme named in its code', () => {
  const css = read(`${THEME.into}/theme/theme.css`);
  for (const id of ids) assert.ok(css.includes(`:root[data-theme="${id}"] {`), id);
  const html = read('src/renderer/index.html');
  // The shared picker draws the colours, the looks and the typefaces from the lists: nothing is written out by hand
  assert.match(html, /<div id="theme-picker"><\/div>/);
  assert.doesNotMatch(html, /data-look="|id="theme-grid"|id="look-grid"/);
  assert.deepEqual(JSON.parse(read(`${THEME.into}/theme/looks.json`)).looks.map((l) => l.id), choice.ASPECTS, 'the looks the browser knows are the looks in the list');
  const renderer = read('src/renderer/renderer.js');
  assert.match(renderer, /mountPicker\(document\.getElementById\('theme-picker'\)/);
  // The default is the one id the code may name, apart from earlier names and the two status colours
  for (const [name, code] of [['renderer.js', renderer], ['main/index.js', read('src/main/index.js')], ['theme-menu.js', read('src/main/theme-menu.js')]]) {
    for (const id of ids.filter(i => i.includes('-') || ['obsidian', 'slate', 'sepia', 'crimson', 'scarlet', 'solar', 'evergreen'].includes(i))) {
      assert.ok(!new RegExp(`['"\`]${id}['"\`]`).test(code), `${name} names ${id}`);
    }
  }
  const mapped = [...read('src/renderer/theme-map.css').matchAll(/\[data-theme\^="([\w-]+)"\]/g)].map(m => m[1]);
  assert.deepEqual(mapped, ['colour-blind-blue-orange', 'colour-blind-cyan-magenta']);
});

test('the View menu offers Light, Dark and Auto, then every colour family in the list’s order', () => {
  const picked = [];
  const items = themeMenuItems(list, (value, win) => picked.push([value, win]));
  assert.deepEqual(items.slice(0, 3).map(i => i.label), ['Light', 'Dark', 'Auto (as the computer is)']);
  assert.equal(items.filter(i => i.type === 'separator').length, list.groups.length);
  const families = items.filter(i => !i.type).slice(3);
  assert.equal(families.length, list.families.length);
  assert.ok(families.some(i => i.label === 'Cyber (Default)'));
  for (const item of items.filter(i => !i.type)) item.click(null, 'the window');
  assert.deepEqual(picked.slice(0, 3).map(p => p[0]), ['mode:light', 'mode:dark', 'mode:auto']);
  assert.deepEqual(picked.slice(3), list.groups.flatMap(g => list.families.filter(f => f.group === g.id)).map(f => [`family:${f.id}`, 'the window']));
});

// Every name an earlier version could save, and the theme it must still mean
const EARLIER = {
  cyber: 'cyber', obsidian: 'cyber', slate: 'slate', ocean: 'ocean', azure: 'aurora-dark', scarlet: 'crimson', solar: 'blue-orange', evergreen: 'forest',
  dark: 'dark', sepia: 'sepia', mist: 'mist', forest: 'forest', dusk: 'plum', contrast: 'contrast', yellow: 'yellow',
  red: 'crimson', aero: 'blue', 'colorblind-blue-orange': 'colour-blind-blue-orange', 'colorblind-cyan-magenta': 'colour-blind-cyan-magenta'
};

const storage = (values = {}) => ({
  values,
  getItem: (key) => (Object.hasOwn(values, key) ? values[key] : null),
  setItem: (key, value) => { values[key] = String(value); }
});

test('each of the earlier version’s themes is carried over', () => {
  assert.equal(Object.keys(EARLIER).length, 19);
  for (const [saved, expected] of Object.entries(EARLIER)) {
    const kept = storage({ recon_theme: saved });
    choice.migrate(kept, list);
    assert.equal(kept.values.recon_theme, expected, saved);
    assert.ok(ids.includes(expected), expected);
  }
});

test('the renaming happens once, so the new Red and Aero can be chosen and stay', () => {
  const kept = storage({ recon_theme: 'red' });
  choice.migrate(kept, list);
  assert.equal(kept.values.recon_theme, 'crimson');
  for (const picked of ['red', 'mist']) {
    kept.setItem('recon_theme', picked);
    choice.migrate(kept, list);
    assert.equal(kept.values.recon_theme, picked);
    assert.equal(choice.findTheme(list, picked).id, picked);
  }
});

test('an unknown or odd saved name falls back to the default, never to nothing', () => {
  for (const odd of ['nonsense', '', 'constructor', '__proto__', "');alert(1);//"]) {
    const kept = storage({ recon_theme: odd });
    choice.migrate(kept, list);
    assert.equal(kept.values.recon_theme, 'cyber', odd);
  }
  const fresh = storage();
  choice.migrate(fresh, list);
  assert.equal(fresh.values.recon_theme, undefined);
  assert.equal(fresh.values.recon_theme_names, '2');
});

test('backups and folder sync read both namings, and write both', () => {
  // From an earlier version: its own names
  for (const [saved, expected] of Object.entries(EARLIER)) assert.equal(choice.fromSettings(list, { theme: saved }), expected, saved);
  assert.equal(choice.fromSettings(list, {}), null);
  assert.equal(choice.fromSettings(list, { theme: null }), null);
  // From this one: the shared id decides, so the new Red stays Red
  for (const id of ids) assert.equal(choice.fromSettings(list, choice.toSettings(list, id)), id, id);
  assert.deepEqual(choice.toSettings(list, 'crimson'), { theme: 'red', themeId: 'crimson' });
  assert.deepEqual(choice.toSettings(list, 'colour-blind-blue-orange'), { theme: 'colorblind-blue-orange', themeId: 'colour-blind-blue-orange' });
  assert.deepEqual(choice.toSettings(list, null), { theme: null, themeId: undefined });
  const renderer = read('src/renderer/renderer.js');
  assert.equal(renderer.match(/\.\.\.themeChoice\.toSettings\(themeList, localStorage\.getItem\('recon_theme'\), localStorage\.getItem\('recon_theme_mode'\)\),/g).length, 2, 'sync and backup');
});

test('a flat theme takes no finish, and the saved finish is kept for the others', () => {
  const contrastTheme = choice.findTheme(list, 'contrast');
  assert.equal(contrastTheme.flat, true);
  for (const finish of choice.ASPECTS) assert.equal(choice.surfaceFor(contrastTheme, finish), 'solid');
  assert.equal(choice.surfaceFor(choice.findTheme(list, 'cyber'), 'glass'), 'glass');
  assert.equal(choice.surfaceFor(choice.findTheme(list, 'cyber'), 'chrome'), 'solid');
});

test('words on the accent are never written in a fixed white', () => {
  for (const file of ['style.css', 'startpage.css', 'index.html', 'history.html', 'gemini-viewer.html']) {
    const source = read(`src/renderer/${file}`).replace(/\/\*[\s\S]*?\*\//g, '');
    const blocks = [...source.matchAll(/\{([^{}]*)\}/g), ...source.matchAll(/style="([^"]*)"/g)].map(m => m[1]);
    const white = blocks.filter(b => /background[^;]*var\(--accent-purple\)/.test(b) && !/background[^;]*color-mix/.test(b) && /(?<![-\w])color\s*:\s*(#fff\b|#ffffff|white)/i.test(b));
    assert.deepEqual(white, [], file);
  }
});

// A quick check on the colour values. `npm run test:looks` is the real one.
test('every theme’s words reach 4.7:1 on its page, its bars and their buttons', () => {
  const short = [];
  const need = (id, what, ink, ground) => {
    const ratio = contrast(ink, ground);
    if (ratio < 4.7) short.push(`${id}: ${what} ${ratio.toFixed(2)}`);
  };
  for (const id of ids) {
    const { page, bar } = themeColours(id);
    // The page's words are never laid on the bar colour: a bar has words of its own, checked below
    for (const ground of ['--page']) {
      need(id, `text on ${ground}`, page['--text'], page[ground]);
      need(id, `quiet text on ${ground}`, page['--muted'], page[ground]);
    }
    need(id, 'words on the accent', page['--on-accent'], page['--accent']);
    need(id, 'words on the accent in a bar', bar['--on-accent'], bar['--accent']);
    const face = mix(bar['--chrome'], bar['--text'], 0.94);
    for (const [name, ground] of [['the bar', bar['--chrome']], ['a bar button', face]]) {
      need(id, `text on ${name}`, bar['--text'], ground);
      need(id, `quiet text on ${name}`, bar['--text-soft'], ground);
    }
  }
  assert.deepEqual(short, []);
});

test('Auto follows the computer within the chosen colours, and Light and Dark stay put', () => {
  const at = (saved, mode, dark) => { const now = choice.shown(list, saved, mode, dark); return [now.entry.id, now.mode]; };
  // What a version before 1.19 saved to follow the computer
  assert.deepEqual(at('system', null, false), ['light', 'auto']);
  assert.deepEqual(at('system', null, true), ['dark', 'auto']);
  assert.deepEqual(at('plum', 'auto', false), ['plum-light', 'auto']);
  assert.deepEqual(at('plum-light', 'auto', true), ['plum', 'auto']);
  assert.deepEqual(at('forest', 'light', true), ['forest-light', 'light']);
  // A theme saved without a mode keeps the version it had
  assert.deepEqual(at('sepia', null, true), ['sepia', 'light']);
  assert.deepEqual(at('dusk', null, false), ['plum', 'dark']);
  assert.deepEqual(at('nonsense', 'odd', false), ['cyber', 'dark']);
  assert.deepEqual(choice.toSettings(list, choice.AUTO), { theme: 'system', themeId: 'system' });
  assert.equal(choice.fromSettings(list, { themeId: 'system' }), 'system');
  assert.deepEqual(choice.toSettings(list, 'plum', 'auto'), { theme: 'system', themeId: 'plum', themeMode: 'auto' });
  assert.deepEqual(choice.toSettings(list, 'plum', 'dark'), { theme: 'plum', themeId: 'plum', themeMode: 'dark' });
  assert.deepEqual(choice.toSettings(list, 'cyber'), { theme: 'cyber', themeId: 'cyber' });
});

test('a theme that was taken out is named once, with what replaces it', () => {
  assert.match(choice.replacedNotice(list, 'dusk'), /^Dusk is now Plum\./);
  assert.match(choice.replacedNotice(list, 'solar'), /^Solar has new colours\./);
  assert.equal(choice.replacedNotice(list, 'plum'), null);
  assert.equal(choice.replacedNotice(list, null), null);
});
