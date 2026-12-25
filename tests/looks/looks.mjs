// The looks, measured on the browser's own screens: every theme in the shared list, in Solid,
// Metallic and Glass. A checker that only compares colour values can't judge words over a
// gradient, so this does what the shared theme's own test does: it hides the words, takes a
// picture, and tests each text's real colour against the worst pixel behind it.
// Words need 4.7:1. Icons and large text need 3.2:1.
//
//   npm run test:looks                       (on Linux without a screen: xvfb-run -a npm run test:looks)
//   LOOKS_THEMES=cyber,slate LOOKS_SURFACES=glass npm run test:looks
//   LOOKS_REPORT=short.json                  also writes every shortfall to a file
//   LOOKS_JOBS=1                             how many copies of the app share the themes
//
// It starts the unpacked app with a profile of its own, which it deletes afterwards.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { start, tempFolder, until, wait, within } from '../packaged/app.mjs';

const root = process.env.LOOKS_APP_ROOT || path.join(import.meta.dirname, '..', '..');
const require = createRequire(path.join(root, 'package.json'));
const listFile = path.join(root, 'src/renderer/shared/theme/themes.json');
const LIST = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, 'utf8')).themes : [];
const only = (name) => (process.env[name] ? process.env[name].split(',') : null);
const THEMES = only('LOOKS_THEMES') || LIST.map(t => t.id);
const SURFACES = only('LOOKS_SURFACES') || ['solid', 'metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon'];
const isFlat = (id) => LIST.find(t => t.id === id)?.flat;
const JOBS = Number(process.env.LOOKS_JOBS) || Math.max(2, Math.min(3, Math.floor(os.availableParallelism() / 2)));
const TEXT = 4.7;
const LARGE = 3.2;

/** One connection to a page, over the debugging port. */
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('debug socket failed')); });
  const waiting = new Map();
  let last = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  };
  const send = (method, params = {}) => within(30000, `${method} did not answer`, new Promise((resolve, reject) => {
    const id = ++last;
    waiting.set(id, ({ result, error }) => (error ? reject(new Error(error.message)) : resolve(result)));
    socket.send(JSON.stringify({ id, method, params }));
  }));
  const run = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(`${result.exceptionDetails.exception?.description || 'evaluation failed'}\n${expression.slice(0, 200)}`);
    return result.result.value;
  };
  return { send, run, shot: async () => (await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).data, close: () => socket.close() };
}

// ---- what runs in the page being measured ----

/** Marks the words and icons that can be seen under `roots`, and returns how many. */
function mark(roots) {
  document.querySelectorAll('[data-looks]').forEach(e => e.removeAttribute('data-looks'));
  // Emoji and other pictures keep their own colours, so only letters and figures count as words
  const words = (text) => /[\p{L}\p{N}]/u.test(text);
  let n = 0;
  for (const root of document.querySelectorAll(roots)) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (el.hasAttribute('data-looks') || el.closest('svg, option, webview') || el.disabled || el.closest(':disabled, [aria-disabled="true"]')) continue;
      const own = [...el.childNodes].filter(c => c.nodeType === 3 && words(c.textContent));
      const field = el.matches('select, textarea, input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=hidden])');
      const icon = el.matches('button, [role=button]') && !words(el.textContent) && el.querySelector('svg');
      if (!own.length && !icon && !(field && words(el.value || el.placeholder || el.selectedOptions?.[0]?.text || ''))) continue;
      const style = getComputedStyle(el);
      if (style.visibility !== 'visible') continue;
      let seen = 1;
      for (let e = el; e; e = e.parentElement) seen *= Number(getComputedStyle(e).opacity);
      if (seen === 0) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 6 || box.height < 6) continue;
      // In the window, and not scrolled out of sight or under something else
      const x = Math.min(Math.max(box.left + Math.min(box.width / 2, 12), 0), innerWidth - 1);
      const y = box.top + box.height / 2;
      if (y < 0 || y >= innerHeight || box.left >= innerWidth || box.right <= 0) continue;
      const top = document.elementFromPoint(x, y);
      if (!top || !(el === top || el.contains(top))) continue;
      el.setAttribute('data-looks', String(n++));
    }
  }
  return n;
}

/**
 * Moves one scrolling area under `roots` on by most of its height, and says whether any
 * could move. `reset` puts them all back at the top.
 */
function scrollOn(roots, reset = false) {
  for (const root of document.querySelectorAll(roots)) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (el.scrollHeight - el.clientHeight < 8 || !el.clientHeight || el.matches('select, textarea, pre')) continue;
      const style = getComputedStyle(el);
      const page = el === document.body || el === document.documentElement;
      if (!page && !/auto|scroll/.test(style.overflowY)) continue;
      if (reset) el.scrollTop = 0;
      else if (el.scrollTop + el.clientHeight < el.scrollHeight - 2) {
        el.scrollTop += Math.max(40, el.clientHeight - 40);
        return true;
      }
    }
  }
  return false;
}

function hideWords() {
  const style = document.createElement('style');
  style.id = 'looks-hide';
  style.textContent = '*, *::before, *::after { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }'
    + ' svg, svg * { stroke: transparent !important; fill: transparent !important; }'
    // Outweighs the app's own placeholder rules, even ones that name an id
    + ' *:not(#_):not(#__):not(#___)::placeholder { color: transparent !important; }';
  document.head.append(style);
  // Two frames, so the words are gone from the picture. A page that is not drawing gets no frames.
  return new Promise(r => { setTimeout(r, 500); requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))); });
}

/**
 * Compares each marked text with the picture taken while the words were hidden. `inside` is
 * where this page is drawn in the picture, when the picture is of the whole window.
 */
async function judge(picture, TEXT, LARGE, inside) {
  document.getElementById('looks-hide')?.remove();
  const bytes = Uint8Array.from(atob(picture), c => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  const scale = bitmap.width / (inside ? inside.windowWidth : innerWidth);
  const g = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, inside ? -inside.left * scale : 0, inside ? -inside.top * scale : 0);
  const dot = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  const rgba = (css) => {
    dot.clearRect(0, 0, 1, 1); dot.fillStyle = css; dot.fillRect(0, 0, 1, 1);
    const d = dot.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const lum = ([r, g2, b]) => { const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g2) + 0.0722 * f(b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const label = (el) => {
    const name = (e) => (e.id ? `#${e.id}` : `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : ''}`);
    return el.id ? name(el) : `${el.parentElement ? `${name(el.parentElement)} ` : ''}${name(el)}`;
  };
  const short = [];
  for (const el of document.querySelectorAll('[data-looks]')) {
    const style = getComputedStyle(el);
    const icon = el.matches('button, [role=button]') && !/[\p{L}\p{N}]/u.test(el.textContent) && el.querySelector('svg');
    const field = el.matches('select, input, textarea');
    const empty = field && el.matches('input, textarea') && !el.value;
    const shape = icon && el.querySelector('svg *');
    const paint = icon ? (getComputedStyle(shape || icon).stroke !== 'none' ? getComputedStyle(shape || icon).stroke : getComputedStyle(shape || icon).fill)
      : empty ? getComputedStyle(el, '::placeholder').color : style.color;
    const ink = rgba(paint);
    let alpha = ink[3];
    for (let e = el; e; e = e.parentElement) alpha *= Number(getComputedStyle(e).opacity);
    const size = parseFloat(style.fontSize), bold = Number(style.fontWeight) >= 700;
    const need = icon || size >= 24 || (size >= 18.66 && bold) ? LARGE : TEXT;
    const whole = el.getBoundingClientRect();
    const boxes = [];
    if (icon) boxes.push(icon.getBoundingClientRect());
    else if (field) {
      // Where its text goes: inside the border and padding, not the rounded rim or a resize handle
      const edge = (side) => parseFloat(style[`border${side}Width`]) + parseFloat(style[`padding${side}`]);
      const line = parseFloat(style.lineHeight) || size * 1.3;
      const top = el.matches('textarea') ? whole.top + edge('Top') : whole.top + Math.max(0, (whole.height - line) / 2);
      boxes.push({ left: whole.left + edge('Left'), right: whole.right - edge('Right'), top, bottom: Math.min(top + line, whole.bottom - 2) });
    }
    else {
      for (const node of el.childNodes) {
        if (node.nodeType !== 3 || !/[\p{L}\p{N}]/u.test(node.textContent)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        boxes.push(...range.getClientRects());
      }
    }
    const inset = field ? 0 : 1;
    // What can be seen of it: a scrolling area cuts off what is past its edge
    const view = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    for (let a = el.parentElement; a && a !== document.documentElement && a !== document.body; a = a.parentElement) {
      if (getComputedStyle(a).overflowY === 'visible' && getComputedStyle(a).overflowX === 'visible') continue;
      const r = a.getBoundingClientRect();
      view.left = Math.max(view.left, r.left + a.clientLeft); view.right = Math.min(view.right, r.left + a.clientLeft + a.clientWidth);
      view.top = Math.max(view.top, r.top + a.clientTop); view.bottom = Math.min(view.bottom, r.top + a.clientTop + a.clientHeight);
    }
    let worst = Infinity, behind = null;
    for (const box of boxes) {
      // Only the part of the words inside their own control, and inside the window
      const left = Math.max(box.left, whole.left, view.left) + inset, right = Math.min(box.right, whole.right, view.right) - inset;
      const upper = Math.max(box.top, whole.top, view.top) + inset, lower = Math.min(box.bottom, whole.bottom, view.bottom) - inset;
      if (right - left < 1 || lower - upper < 1) continue;
      const px = g.getImageData(Math.round(left * scale), Math.round(upper * scale), Math.max(1, Math.round((right - left) * scale)), Math.max(1, Math.round((lower - upper) * scale))).data;
      for (let i = 0; i < px.length; i += 4 * Math.max(1, Math.floor(px.length / 4 / 500))) {
        const ground = [px[i], px[i + 1], px[i + 2]];
        const shown = [0, 1, 2].map(k => alpha * ink[k] + (1 - alpha) * ground[k]);
        const now = ratio(shown, ground);
        if (now < worst) { worst = now; behind = ground; }
      }
    }
    if (worst < need) {
      short.push({ part: label(el), words: (el.textContent || el.value || el.placeholder || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 40), ratio: Math.round(worst * 100) / 100, need, ink: paint, behind: `rgb(${behind})` });
    }
  }
  return short;
}

/** What can be read under `roots`, a screenful at a time, to the end of anything that scrolls. */
async function measureAll(page, roots, inside = null, camera = page) {
  const all = { count: 0, short: [] };
  const reported = new Set();
  await page.run(`(${scrollOn})(${JSON.stringify(roots)}, true)`);
  for (let screenful = 0; screenful < 15; screenful++) {
    const found = await measure(page, roots, inside, camera);
    all.count += found.count;
    // Screenfuls overlap, so one text can be seen twice
    for (const s of found.short) {
      if (!reported.has(`${s.part}|${s.words}`)) all.short.push(s);
      reported.add(`${s.part}|${s.words}`);
    }
    if (!(await page.run(`(${scrollOn})(${JSON.stringify(roots)})`))) break;
  }
  await page.run(`(${scrollOn})(${JSON.stringify(roots)}, true)`);
  return all;
}

/**
 * A picture taken before the window has redrawn reads as low contrast that is not there,
 * so only what is short in two of them counts. What is really hard to read is short both times.
 */
async function measure(page, roots, inside = null, camera = page) {
  const first = await measureOnce(page, roots, inside, camera);
  if (!first.short.length) return first;
  await wait(500);
  const key = (s) => `${s.part}|${s.words}`;
  const again = new Set((await measureOnce(page, roots, inside, camera)).short.map(key));
  return { count: first.count, short: first.short.filter(s => again.has(key(s))) };
}

async function measureOnce(page, roots, inside, camera) {
  // A test computer has a pointer too, and a button it rests on is drawn in its hover colour
  await camera.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
  const count = await page.run(`(${mark})(${JSON.stringify(roots)})`);
  if (!count) return { count, short: [] };
  await page.run(`(${hideWords})()`);
  // A tab draws in its own time. Its words are gone once two pictures of the window agree.
  let picture = await camera.shot();
  if (inside) {
    for (let tries = 0, agreed = 0; tries < 20 && agreed < 2; tries++) {
      await wait(150);
      const next = await camera.shot();
      agreed = next === picture ? agreed + 1 : 0;
      picture = next;
    }
  }
  const short = await page.run(`(${judge})(${JSON.stringify(picture)}, ${TEXT}, ${LARGE}, ${JSON.stringify(inside)})`);
  return { count, short };
}

const STILL = `(() => {
  const style = document.createElement('style');
  style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; scroll-behavior: auto !important; }';
  document.head.append(style);
})()`;

// ---- the browser's screens ----

const SETTINGS_TABS = ['appearance', 'interface', 'privacy', 'history', 'downloads', 'vault', 'containers', 'sync', 'archive', 'readaloud', 'applink', 'claudelink', 'studio', 'gateway', 'workspaces', 'about'];

// Claude link just after a connection is added: the key and setup commands, every warning
// box, and a refused line in the activity list
const NEW_CONNECTION = `openSettingsModal('claudelink');
  return (async () => {
    const byId = (id) => document.getElementById(id);
    const until = async (done) => { for (let i = 0; i < 100 && !done(); i++) await new Promise(r => setTimeout(r, 100)); if (!done()) throw new Error('Claude link did not answer'); };
    await new Promise(r => setTimeout(r, 200));
    byId('input-local-control-name').value = 'Another program';
    byId('btn-local-control-add').click();
    await until(() => !byId('local-control-new-key').hidden);
    await new Promise(r => setTimeout(r, 200));
    for (const [id, words] of [['local-control-error', 'Windows did not accept that sign-in, so Claude link stays off.'], ['local-control-install-note', 'This copy is not supported yet.'], ['local-control-no-store', null]]) {
      byId(id).hidden = false;
      if (words) byId(id).textContent = words;
    }
    const row = document.createElement('tr');
    row.className = 'refused';
    for (const words of ['Today', 'Another program', 'tab.read', 'https://example.com', 'refused: not shared']) row.append(Object.assign(document.createElement('td'), { textContent: words }));
    byId('local-control-activity').prepend(row);
  })()`;
// Put back as it was, or the activity list would grow with every theme
const DROP_CONNECTION = `document.getElementById('settings-modal').close();
  return (async () => {
    const state = await ipcRenderer.invoke('local-control:get');
    for (const c of state.connections.filter(c => c.name === 'Another program')) await ipcRenderer.invoke('local-control:revoke', c.id);
    await ipcRenderer.invoke('local-control:clear-activity');
  })()`;

// One of each way a button is drawn, on the Settings window, whether or not a page
// happens to be showing one just now
const BUTTON_STYLES = `openSettingsModal('about');
  const box = document.createElement('div');
  box.id = 'looks-buttons';
  box.style.cssText = 'display: flex; flex-wrap: wrap; gap: 8px; padding: 8px;';
  for (const cls of ['btn-primary', 'btn-primary big-btn', 'btn-subtle', 'btn-subtle tb-btn', 'tb-btn', 'btn-danger-quiet']) {
    const b = document.createElement('button');
    b.className = cls;
    b.textContent = 'Delete ' + cls;
    box.append(b);
  }
  document.querySelector('#settings-modal .settings-panel.active').prepend(box)`;

const shown = (id, display = 'block') => ({
  open: `document.getElementById('${id}').style.display = '${display}'`,
  close: `document.getElementById('${id}').style.display = 'none'`
});

/**
 * What is out of line in the two top bars: anything whose middle is more than a pixel and
 * a half from the middle of the first tab, or of the address bar.
 */
function outOfLine() {
  const middle = (el) => { const r = el.getBoundingClientRect(); return r.height ? r.top + r.height / 2 : null; };
  const out = [];
  const against = (line, selector) => {
    for (const el of document.querySelectorAll(selector)) {
      const at = middle(el);
      if (at !== null && Math.abs(at - line) > 1.5) out.push(`${el.id || el.className} is ${Math.round((at - line) * 10) / 10}px off`);
    }
  };
  const tab = [...document.querySelectorAll('#tabs-container .tab')].find(t => t.offsetHeight);
  against(middle(tab), '#workspace-pill, #btn-new-tab, #btn-share-tab, #local-control-pill');
  against(middle(document.getElementById('omnibar')), '.nav-controls button, #shields-widget, #btn-ecosystem, .nav-icon-btn');
  return out;
}

/** Each screen of the window: how to open it, what to measure, how to put it away. */
const SCREENS = [
  // The tab strip, both bars and what is on them
  { name: 'bars', roots: '#tab-strip, #recon-navbar, #bookmarks-bar' },
  { name: 'workspace menu', roots: '#workspace-dropdown-menu', ...shown('workspace-dropdown-menu') },
  { name: 'container menu', roots: '#container-picker-menu', open: `document.getElementById('omnibar-container-badge').click()`, close: `document.getElementById('container-picker-menu').style.display = 'none'` },
  { name: 'apps menu', roots: '#ecosystem-dropdown', ...shown('ecosystem-dropdown') },
  { name: 'bookmarks menu', roots: '#bookmarks-dropdown', open: `document.getElementById('btn-bookmarks-toggle').click()`, close: `document.getElementById('bookmarks-dropdown').style.display = 'none'` },
  { name: 'logins menu', roots: '#vault-dropdown', open: `document.getElementById('btn-vault-toggle').click()`, close: `document.getElementById('vault-dropdown').style.display = 'none'` },
  { name: 'Shields pop-up', roots: '#shields-popover', open: `document.getElementById('shields-widget').click()`, close: `document.getElementById('shields-popover').classList.add('popover-hidden')` },
  { name: 'button styles', roots: '#looks-buttons', open: BUTTON_STYLES, close: `document.getElementById('looks-buttons').remove(); document.getElementById('settings-modal').close()` },
  ...SETTINGS_TABS.map(tab => ({ name: `Settings: ${tab}`, roots: '#settings-modal', open: `openSettingsModal('${tab}')`, close: `document.getElementById('settings-modal').close()` })),
  ...['about-dlg', 'modal-research-clip', 'modal-add-login'].map(id => ({ name: id, roots: `#${id}`, open: `document.getElementById('${id}').showModal(); document.activeElement.blur()`, close: `document.getElementById('${id}').close()` })),
  { name: 'text dialog', roots: '#input-dlg', open: `void askForText(document.getElementById('input-dlg'), { title: 'Rename folder', label: 'Folder name', value: 'Reading' }); const field = document.getElementById('input-dlg-field'); field.setSelectionRange(0, 0); field.blur()`, close: `document.getElementById('input-dlg').close()` },
  { name: 'Claude link: new connection', roots: '#settings-modal', open: NEW_CONNECTION, close: DROP_CONNECTION },
  { name: 'network inspector', roots: '#network-inspector-drawer', open: `openNetworkInspector()`, close: `closeNetworkInspector()` },
  { name: 'Audio Grabber', roots: '#audio-grabber-drawer', open: `document.getElementById('btn-audio-grabber').click()`, close: `document.getElementById('btn-close-audio-drawer').click()` },
  { name: 'spotlight', roots: '#recon-spotlight-modal', open: `openSpotlight()`, close: `closeSpotlight()` },
  { name: 'what’s new', roots: '#whatsNew', open: `showWhatsNew(false).then(() => { document.getElementById('whatsNewMore').click(); document.activeElement.blur(); return null; })`, close: `document.getElementById('whatsNew').close()` },
  { name: 'toast', roots: '#toast', open: `toastEl.textContent = 'A short notice about something saved'; toastEl.classList.remove('toast-hidden')`, close: `document.getElementById('toast').classList.add('toast-hidden')` },
  { name: 'held notice', roots: '#held-banner', open: `showHeld({ held: { url: 'https://adverts.example/x', how: 'tab', keep: true } })`, close: `showHeld(null)` },
  { name: 'update notice', roots: '.rt-update-notice, #default-browser-banner', open: `updateNotice.update({ state: 'ready', version: '9.9.9' }); const e = document.getElementById('default-browser-banner'); e.hidden = false; e.style.display = 'flex';`, close: `updateNotice.update({ state: 'idle', version: '' }); const e = document.getElementById('default-browser-banner'); e.hidden = true; e.style.display = 'none';` }
];

/** One copy of the app, with a profile of its own, measuring `themes`. */
async function worker(themes, origin, { failures, empty, counted }) {
  const profile = tempFolder('looks');
  // Claude link starts on, as a user who turned it on left it, so its parts are on screen too
  fs.mkdirSync(path.join(profile, 'local-control'));
  fs.writeFileSync(path.join(profile, 'local-control', 'settings.json'), '{"enabled":true}\n');
  // A window behind another must keep drawing, or its picture is an old one
  const app = start({ executable: require('electron') }, {
    userData: profile,
    args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion', root]
  });
  try {
    await app.window();
    const target = (await app.windows())[0];
    const win = await connect(target.webSocketDebuggerUrl);
    await win.run(STILL);
    // Made-up bookmarks, a second and a pinned tab, so there is something on every bar
    await win.run(`(() => {
      localStorage.setItem('recon_bookmarks', JSON.stringify([{ title: 'Example reading list', url: '${origin}/a', folder: 'Reading' }, { title: 'Example page', url: '${origin}/b' }]));
      setBookmarksBarVisibility(true);
      renderBookmarks();
      createTab('${origin}/second', false);
    })()`);
    // A container of the person's own, so the buttons on its row are there to be measured
    await win.run(`ipcRenderer.invoke('containers:save', { name: 'Shopping', color: '#f59e0b', icon: '🛒' }).then(() => null)`);
    await wait(1500);
    // The first tab is the start page; the history page gets one of its own. One tab each, so
    // that the page being measured is the one in the picture.
    const pages = {};
    for (const [name, file] of [['start page', 'startpage.html'], ['history page', 'history.html']]) {
      if (file === 'history.html') await win.run(`openHistoryTab()`);
      const found = await until(`the ${name}`, async () => (await app.targets()).find(t => t.type === 'webview' && t.url.includes(file)));
      pages[name] = await connect(found.webSocketDebuggerUrl);
      // A tab is listed before its page has loaded, which takes longer on a slow computer
      await until(`the ${name} to load`, () => pages[name].run(`document.readyState === 'complete' && typeof window.applyReconTheme === 'function'`).catch(() => false), 60000);
      await wait(300);
      await pages[name].run(STILL);
    }

    // A connection, and a Claude tab, which is shared without asking: the Share button,
    // the pill and the mark on a tab are all there
    await until('Claude link to be on', () => win.run(`!document.getElementById('btn-share-tab').hidden`), 60000);
    await win.run(`(async () => { await ipcRenderer.invoke('local-control:add-connection', 'Claude Code'); createTab(null, false, 'claude'); })()`);
    await until('a shared tab', () => win.run(`!document.getElementById('local-control-pill').hidden && Boolean(document.querySelector('.tab-share-mark'))`), 60000);

    for (const theme of themes) {
      for (const surface of SURFACES) {
        if (surface !== 'solid' && isFlat(theme)) continue;
        const before = failures.length;
        await win.run(`applyThemeAndAspect(${JSON.stringify(theme)}, ${JSON.stringify(surface)})`);
        await wait(150);
        const note = (screen, found) => {
          if (process.env.LOOKS_TRACE) console.log(`  ${screen}: ${found.count} measured, ${found.short.length} short`);
          counted.total += found.count;
          failures.push(...found.short.map(s => ({ theme, surface, screen, ...s })));
        };
        const level = await win.run(`(${outOfLine})()`);
        failures.push(...level.map(words => ({ theme, surface, screen: 'top bars', part: 'alignment', words, ratio: 0 })));
        for (const screen of SCREENS) {
          if (screen.open) await win.run(`(() => { ${screen.open}; })()`);
          await wait(screen.name.startsWith('Settings') || screen.name === 'spotlight' ? 120 : 60);
          // A page measured before its list has arrived has none of the list's buttons
          if (screen.name === 'Settings: workspaces') await until('the workspaces to be listed', () => win.run(`Boolean(document.querySelector('.btn-del-workspace'))`), 15000);
          if (screen.name === 'Settings: containers') await until('the containers to be listed', () => win.run(`Boolean(document.querySelector('.btn-delete-container'))`), 15000);
          if (screen.name.startsWith("what")) await until("the notes of this version", () => win.run(`document.getElementById('whatsNewNotes').dataset.view === 'all' && document.getElementById('whatsNew').open`), 15000);
          const found = await measureAll(win, screen.roots);
          empty.set(screen.name, empty.get(screen.name) + found.count);
          note(screen.name, found);
          if (screen.close) await win.run(`(() => { ${screen.close}; })()`);
        }
        for (const [name, file] of [['start page', 'startpage.html'], ['history page', 'history.html']]) {
          // A tab that is not showing is not drawn, so show it before taking its picture
          const showing = await win.run(`(() => { for (const [id, tab] of tabs) { let at = ''; try { at = tab.webviewEl.getURL(); } catch {} if (at.includes('${file}')) { switchTab(id); return true; } } return false; })()`);
          if (!showing) throw new Error(`No tab shows the ${name}`);
          await wait(250);
          // A page left in another theme would be measured as if it were this one
          const wearing = await pages[name].run('document.documentElement.dataset.theme');
          if (wearing !== theme) throw new Error(`The ${name} is in ${wearing}, not ${theme}`);
          const inside = await win.run(`(() => { const r = tabs.get(activeTabId).webviewEl.getBoundingClientRect(); return { left: r.left, top: r.top, windowWidth: innerWidth }; })()`);
          const found = await measureAll(pages[name], 'html', inside, win);
          empty.set(name, (empty.get(name) || 0) + found.count);
          note(name, found);
        }
        process.stdout.write(`${failures.length === before ? 'ok  ' : 'LOW '} ${theme} ${surface}${failures.length === before ? '' : ` (${failures.length - before})`}\n`);
      }
    }
    for (const page of Object.values(pages)) page.close();
    win.close();
  } finally {
    app.kill();
    await wait(500);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

const main = async () => {
  const site = http.createServer((_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<title>A made-up page</title><p>Example text.</p>'); });
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${site.address().port}`;
  const failures = [];
  const counted = { total: 0 };
  const empty = new Map(SCREENS.map(s => [s.name, 0]));
  try {
    // Dealt out one at a time, so each copy gets a mix
    const copies = Math.min(JOBS, THEMES.length);
    const shares = Array.from({ length: copies }, (_, i) => THEMES.filter((_t, n) => n % copies === i));
    // Every copy is waited for, so that none is left running when another fails
    const ended = await Promise.allSettled(shares.map(themes => worker(themes, origin, { failures, empty, counted })));
    const broken = ended.find(e => e.status === 'rejected');
    if (broken) throw broken.reason;
  } finally {
    site.close();
  }

  if (process.env.LOOKS_REPORT) fs.writeFileSync(process.env.LOOKS_REPORT, JSON.stringify(failures, null, 1));
  // A screen with nothing to measure means the test is looking at nothing
  const blind = [...empty].filter(([, count]) => !count).map(([name]) => name);
  console.log(`\n${counted.total} texts and icons measured; ${failures.length} short of the mark (${TEXT}:1, large text and icons ${LARGE}:1)`);
  if (blind.length) console.log(`Nothing was measured on: ${blind.join(', ')}`);
  const seen = new Map();
  for (const f of failures) {
    const key = `${f.screen} | ${f.part} | "${f.words}"`;
    const worst = seen.get(key) || { n: 0, ratio: Infinity };
    worst.n++;
    if (f.ratio < worst.ratio) Object.assign(worst, { ratio: f.ratio, where: `${f.theme} ${f.surface}`, ink: f.ink, behind: f.behind });
    seen.set(key, worst);
  }
  for (const [key, w] of [...seen].sort((a, b) => b[1].n - a[1].n).slice(0, 60)) console.log(`  ${w.n}x ${key} worst ${w.ratio} in ${w.where} (${w.ink} on ${w.behind})`);
  if (seen.size > 60) console.log(`  ... and ${seen.size - 60} more places`);
  process.exitCode = failures.length || blind.length ? 1 : 0;
};

await main();
