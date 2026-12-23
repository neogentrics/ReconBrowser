import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Windows checkouts use CRLF; browsers read both the same way
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const { lockBrowserWindow, lockWebviewPreferences, popupDecision, wantsTab, controlPopups } = require('../src/main/web-security.js');
const { internalPageName, isAllowedTabMessage, hasScheme } = require('../src/renderer/tab-messages.js');
const { sanitizeArticle } = require('../src/renderer/reader-sanitize.js');
const main = read('src/main/index.js');
const renderer = read('src/renderer/renderer.js');

/** The bridge the real preload exposes to a page at `address`, plus what reaches IPC. */
function loadBridge(address = 'recon-app://app/renderer/index.html') {
  const calls = [];
  const exposed = {};
  const ipcRenderer = {
    invoke: (...a) => calls.push(['invoke', ...a]),
    send: (...a) => calls.push(['send', ...a]),
    on: (channel, fn) => calls.push(['on', channel, fn]),
    sendSync: (channel) => ({ asked: channel })
  };
  const url = new URL(address);
  vm.runInNewContext(read('src/preload/ui.js'), {
    require: () => ({ ipcRenderer, contextBridge: { exposeInMainWorld: (k, v) => { exposed[k] = v; } } }),
    window: { location: { protocol: url.protocol, host: url.host, pathname: url.pathname } }
  });
  return { bridge: exposed.recon, themes: exposed.reconThemes, calls };
}

describe('Issue #14: the browser window has no Node', () => {
  it('turns Node off, isolation and the sandbox on', () => {
    const create = main.slice(main.indexOf('function createWindow()'), main.indexOf('function openWindow()'));
    assert.match(create, /nodeIntegration: false,\s*contextIsolation: true,\s*sandbox: true,\s*preload:/);
    assert.match(create, /lockBrowserWindow\(win\.webContents/);
    assert.match(create, /will-attach-webview[\s\S]{0,80}lockWebviewPreferences/);
    for (const file of ['renderer.js', 'tab-messages.js', 'reader-sanitize.js']) {
      assert.doesNotMatch(read(`src/renderer/${file}`), /\brequire\(['"]|__dirname|\bprocess\./, file);
    }
  });

  it('lists every channel the window uses', () => {
    const { bridge, calls } = loadBridge();
    const used = (kind) => [...renderer.matchAll(new RegExp(`ipcRenderer\\.${kind}\\(\\s*'([^']+)'`, 'g'))].map(m => m[1]);
    const extra = {};
    for (const kind of ['invoke', 'send', 'on']) {
      const channels = [...used(kind), ...(extra[kind] || [])];
      assert.ok(channels.length > 0);
      for (const channel of channels) {
        assert.doesNotThrow(() => bridge[kind](channel, () => {}), `${kind} ${channel}`);
      }
    }
    assert.ok(calls.length > 100);
    // A channel written some other way would slip past this test
    const unchecked = [...renderer.matchAll(/ipcRenderer\.(?:invoke|send|on)\(\s*(?!')([^,)]*)/g)].map(m => m[1]);
    assert.deepEqual(unchecked, []);
  });

  it('refuses other channels, keeps the IPC event back, and serves only the app window', () => {
    const { bridge, calls } = loadBridge();
    for (const kind of ['invoke', 'send', 'on']) {
      assert.throws(() => bridge[kind]('anything-else', () => {}), /not allowed/);
    }
    const got = [];
    bridge.on('open-link-new-tab', (...args) => got.push(args));
    calls.at(-1)[2]({ sender: 'ipcRenderer' }, { url: 'u' });
    assert.deepEqual(got, [[null, { url: 'u' }]]);
    // The one thing asked for at once is the theme list, and only the app window gets it
    assert.deepEqual({ ...loadBridge().themes }, { asked: 'themes:list' });
    assert.equal(loadBridge('https://evil.example/src/renderer/index.html').themes, undefined);
    assert.equal(loadBridge('https://evil.example/src/renderer/index.html').bridge, undefined);
    assert.equal(loadBridge('file:///tmp/other.html').bridge, undefined);
    assert.equal(loadBridge('file:///tmp/renderer/index.html').bridge, undefined);
    assert.equal(loadBridge('recon-app://other/renderer/index.html').bridge, undefined);
  });

  it('keeps the window on its own page and sends web links to a tab', () => {
    const handlers = {};
    const opened = [];
    let popup;
    lockBrowserWindow({ on: (n, f) => { handlers[n] = f; }, setWindowOpenHandler: (f) => { popup = f; } }, (u) => opened.push(u));
    for (const url of ['https://a.example/', 'file:///etc/passwd', 'javascript:alert(1)']) {
      let prevented = false;
      handlers['will-navigate']({ preventDefault: () => { prevented = true; } }, url);
      assert.ok(prevented, url);
      assert.deepEqual(popup({ url }), { action: 'deny' });
    }
    assert.deepEqual(opened, ['https://a.example/', 'https://a.example/']);
  });
});

describe('Issue #14: tabs and popups', () => {
  it('overrides whatever a webview asks for', () => {
    const prefs = lockWebviewPreferences({ nodeIntegration: true, contextIsolation: false, sandbox: false, preload: '/x.js', preloadURL: 'file:///x.js', nodeIntegrationInSubFrames: true, partition: 'p' });
    assert.equal(prefs.transparent, false, 'a page with no background of its own is not see-through');
    assert.equal(prefs.nodeIntegration, false);
    assert.equal(prefs.contextIsolation, true);
    assert.equal(prefs.sandbox, true);
    assert.ok(!('preload' in prefs) && !('preloadURL' in prefs));
    assert.equal(prefs.nodeIntegrationInSubFrames, true, 'left for the session preload in frames');
    assert.equal(prefs.partition, 'p');
  });

  it('lets web and sign-in popups open, locked down, and refuses the rest', () => {
    for (const url of ['https://a.example/', 'http://a.example/', 'about:blank', '', 'blob:https://a.example/1']) {
      const answer = popupDecision({ url }, 'https://a.example/');
      assert.equal(answer.action, 'allow', url);
      assert.equal(answer.overrideBrowserWindowOptions.webPreferences.nodeIntegration, false);
      // #12's preload must keep reaching frames: this handler replaces the one #12 sets
      assert.equal(answer.overrideBrowserWindowOptions.webPreferences.nodeIntegrationInSubFrames, true);
    }
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'chrome://gpu', 'ms-msdt:x']) {
      assert.equal(popupDecision({ url }, 'https://a.example/').action, 'deny', url);
    }
    assert.equal(popupDecision({ url: 'file:///b.html' }, 'file:///a.html').action, 'allow');
  });

  it('keeps control of popups opened by popups', () => {
    const fake = () => {
      const c = { handlers: {}, on: (n, f) => { c.handlers[n] = f; }, setWindowOpenHandler: (f) => { c.open = f; }, getURL: () => 'https://a.example/' };
      return c;
    };
    const tab = fake();
    controlPopups(tab);
    const child = fake();
    tab.handlers['did-create-window']({ webContents: child });
    assert.equal(child.open({ url: 'file:///etc/passwd' }).action, 'deny');
    assert.match(main, /contents\.getType\(\) === 'webview'\) \{\s*const contentsId = contents\.id;\s*controlPopups\(contents, /);
  });

  it('opens a new-tab link as a tab, and leaves a sized sign-in window a window', () => {
    const url = 'https://a.example/';
    assert.equal(wantsTab({ url, disposition: 'foreground-tab', features: '' }), true);
    assert.equal(wantsTab({ url, disposition: 'background-tab', features: '' }), true);
    assert.equal(wantsTab({ url, disposition: 'new-window', features: '' }), true, 'Shift and click');
    assert.equal(wantsTab({ url, disposition: 'new-window', features: 'width=500,height=600' }), false);
    assert.equal(wantsTab({ url, disposition: 'foreground-tab', postBody: {} }), false, 'a form keeps what it sends');
    for (const other of ['about:blank', '', 'file:///etc/passwd', 'javascript:alert(1)', 'recon-app://app/renderer/history.html']) {
      assert.equal(wantsTab({ url: other, disposition: 'foreground-tab' }), false, other);
    }
  });

  it('keeps the window when there is no tab to open beside, and names a popup by its site', () => {
    const fake = () => {
      const c = { handlers: {}, on: (n, f) => { c.handlers[n] = f; }, setWindowOpenHandler: (f) => { c.open = f; }, getURL: () => 'https://a.example/' };
      return c;
    };
    const link = { url: 'https://b.example/', disposition: 'foreground-tab', features: '' };
    const asked = [];
    let tabThere = true;
    const tab = fake();
    controlPopups(tab, (url, background) => { asked.push([url, background]); return tabThere; });
    assert.equal(tab.open(link).action, 'deny');
    assert.deepEqual(asked, [[link.url, false]]);
    tabThere = false;
    assert.equal(tab.open(link).action, 'allow');

    const child = fake();
    const win = fake();
    let title = '';
    win.webContents = child;
    win.setTitle = (text) => { title = text; };
    tab.handlers['did-create-window'](win);
    win.handlers['page-title-updated']({ preventDefault() {} }, 'Sign in');
    assert.equal(title, 'a.example — Sign in');
  });
});

describe('A popup in front', () => {
  const { WindowManager } = require('../src/main/window-manager.js');

  it('is what Close and Reload act on, not the tab behind it', () => {
    const sent = [];
    const browser = { webContents: { send: (channel) => sent.push(channel) } };
    const popup = {};
    const windows = Object.create(WindowManager.prototype);
    windows.all = () => [browser];
    windows.active = () => browser;
    const acted = [];
    const click = windows.onPage('menu-close-tab', (win) => acted.push(win));
    click({}, popup);
    assert.deepEqual([acted, sent], [[popup], []]);
    click({}, browser);
    click({}, undefined);
    assert.deepEqual([acted.length, sent], [1, ['menu-close-tab', 'menu-close-tab']]);
    for (const item of [/'CmdOrCtrl\+W',\s*click: windows\.onPage\('menu-close-tab'/, /'CmdOrCtrl\+R',\s*click: windows\.onPage\('menu-reload'/]) assert.match(main, item);
  });
});

describe('Issue #14: what a tab may ask the window to do', () => {
  const base = 'file:///app/src/renderer/index.html';
  const page = (name) => `file:///app/src/renderer/${name}`;

  it('knows its own pages by full address only', () => {
    assert.equal(internalPageName(page('history.html') + '?q=1#x', base), 'history.html');
    for (const other of ['https://evil.example/history.html', 'https://evil.example/?history.html', 'file:///tmp/history.html', 'file:///app/src/renderer/index.html', '', 'nonsense']) {
      assert.equal(internalPageName(other, base), null, other);
    }
  });

  const messages = {
    'startpage.html': ['RECON_ACTION:OPEN_PRIVACY_SETTINGS'],
    'history.html': ['RECON_HISTORY_REQ:LOAD:', 'RECON_HISTORY_NAV:https://a/', 'RECON_HISTORY_DEL:1', 'RECON_HISTORY_CLEAR:all', 'RECON_HISTORY_CLEAR_QUIT:true'],
    'gemini-viewer.html': ['RECON_GEMINI_REQ:LOAD:gemini://a', 'RECON_GEMINI_NAV:gemini://a'],
    'downloads.html': ['RECON_DL_ACT:load']
  };

  it('accepts each message from its own page and from nowhere else', () => {
    for (const [owner, list] of Object.entries(messages)) {
      for (const message of list) {
        assert.equal(isAllowedTabMessage(message, page(owner), base), true, message);
        assert.equal(isAllowedTabMessage(message, 'https://evil.example/', base), false, message);
        for (const other of Object.keys(messages).filter(p => p !== owner)) {
          assert.equal(isAllowedTabMessage(message, page(other), base), false, `${message} from ${other}`);
        }
      }
    }
  });

  it('covers every message the handler knows and every one the pages send', () => {
    const handled = [...renderer.matchAll(/msg(?: === |\.startsWith\()'(RECON_[^']+)'/g)].map(m => m[1]).filter(m => !['RECON_', 'RECON_ZAP:'].includes(m));
    assert.deepEqual(handled.sort(), Object.values(messages).flat().map(m => m.replace(/^(RECON_(?!ACTION)[A-Z_]+(?::LOAD)?:).*/, '$1')).sort());
  });

  it('takes a zap only while the user has the zapper open, and only a plain selector', () => {
    assert.equal(isAllowedTabMessage('RECON_ZAP:.ad', 'https://a.example/', base, { zapperArmed: true }), true);
    assert.equal(isAllowedTabMessage('RECON_ZAP:.ad', 'https://a.example/', base, {}), false);
    for (const bad of ['', 'p{} body', 'a} * {display:none', '@import "x"']) {
      assert.equal(isAllowedTabMessage(`RECON_ZAP:${bad}`, 'https://a.example/', base, { zapperArmed: true }), false, bad);
    }
    assert.match(renderer, /if \(isZapMessage\(msg\)\) tabData\.zapperArmed = false/);
    assert.match(renderer, /tab\.zapperArmed = true;\s*tab\.webviewEl\.executeJavaScript\(zapperCode\)/);
  });

  it('limits where a message can send the browser, and where replies go', () => {
    assert.equal(hasScheme('https://a/', ['https:']), true);
    assert.equal(hasScheme('javascript:alert(1)', ['http:', 'https:']), false);
    assert.equal((renderer.match(/webviewEl\.executeJavaScript\(`if \(typeof window\.(renderHistoryData|__renderGeminiResponse)/g) || []).length, 0);
    assert.match(renderer, /if \(!webviewEl \|\| !internalPageName\(webviewAddress\(webviewEl\), window\.location\.href\)\) return;/);
  });
});

// A few lines of DOM, enough to run the real sanitiser
const text = (value) => ({ nodeType: 3, nodeValue: value, childNodes: [] });
const el = (localName, attrs = {}, ...childNodes) => ({
  nodeType: 1, localName, attrs, childNodes,
  getAttribute: (n) => (Object.hasOwn(attrs, n) ? attrs[n] : null),
  setAttribute: (n, v) => { attrs[n] = String(v); },
  appendChild: (c) => { childNodes.push(c); }
});
function sanitize(...nodes) {
  const doc = { createElement: (n) => el(n, {}), createTextNode: text, createDocumentFragment: () => el('#fragment') };
  const parser = { parseFromString: () => ({ body: el('body', {}, ...nodes) }) };
  return sanitizeArticle('x', 'https://site.example/story/one', doc, parser);
}
const html = (n) => n.nodeType === 3 ? n.nodeValue
  : n.localName === '#fragment' ? n.childNodes.map(html).join('')
  : `<${n.localName}${Object.entries(n.attrs).map(([k, v]) => ` ${k}="${v}"`).join('')}>${n.childNodes.map(html).join('')}</${n.localName}>`;

describe('Issue #14: Reader View rebuilds article markup', () => {
  it('drops event handlers, ids, classes and styles, whatever their spelling', () => {
    const out = html(sanitize(el('img', { src: '/a.png', onerror: 'x()', ONLOAD: 'y()', id: 'omnibar', class: 'tab', style: 'position:fixed', srcset: 'z' })));
    assert.equal(out, '<img src="https://site.example/a.png"></img>');
  });

  it('removes active and form elements with their contents', () => {
    for (const name of ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'input', 'button', 'meta', 'base', 'link', 'template']) {
      assert.equal(html(sanitize(el(name, {}, text('inside')), text('after'))), 'after', name);
    }
  });

  it('keeps the text of elements it does not list', () => {
    assert.equal(html(sanitize(el('font', {}, el('custom-box', { onclick: 'x' }, text('words'))))), 'words');
  });

  it('allows only web links and pictures', () => {
    for (const href of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x']) {
      assert.equal(html(sanitize(el('a', { href }, text('t')))), '<a>t</a>', href);
    }
    assert.equal(html(sanitize(el('a', { href: '../two' }))), '<a href="https://site.example/two"></a>');
    assert.match(html(sanitize(el('img', { src: 'data:image/png;base64,AA' }))), /src="data:image/);
    assert.equal(html(sanitize(el('img', { src: 'data:text/html,x' }))), '<img></img>');
    assert.equal(html(sanitize(el('video', { src: 'https://v.example/a.mp4', autoplay: '' }))), '<video src="https://v.example/a.mp4" controls=""></video>');
  });

  it('never assigns page markup to innerHTML', () => {
    assert.doesNotMatch(renderer, /innerHTML = article\./);
    // The only thing ever put in Reader View's body is what the sanitizer built
    assert.match(renderer, /const content = window\.sanitizeArticle\(article\.contentHtml,/);
    assert.deepEqual(renderer.match(/readerBody\.(replaceChildren|append\w*|prepend|insert\w+|innerHTML\s*=|outerHTML\s*=)[^;]*/g),
      ['readerBody.replaceChildren(document.importNode(content, true))']);
  });
});

describe('Issue #14: Content-Security-Policy', () => {
  const policyOf = (source) => {
    const found = source.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
    assert.ok(found, 'has a policy');
    return Object.fromEntries(found[1].split(';').map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  };

  it('lets the window run its own script files only', () => {
    const source = read('src/renderer/index.html');
    const policy = policyOf(source);
    assert.deepEqual(policy['default-src'], ["'none'"]);
    assert.deepEqual(policy['script-src'], ["'self'"]);
    for (const name of ['connect-src', 'object-src', 'base-uri', 'form-action']) assert.deepEqual(policy[name], ["'none'"], name);
    assert.doesNotMatch(source, /<script(?![^>]*\ssrc=)[^>]*>|\son[a-z]+="/i);
    assert.doesNotMatch(renderer, /\son(click|error|load|change|input)="/);
  });

  for (const name of ['startpage.html', 'history.html', 'gemini-viewer.html', 'downloads.html']) {
    it(`${name} runs its one script, matched by hash`, () => {
      const source = read(`src/renderer/${name}`);
      const scripts = [...source.matchAll(/<script>([\s\S]*?)<\/script>/g)];
      assert.equal(scripts.length, 1);
      const hash = crypto.createHash('sha256').update(scripts[0][1]).digest('base64');
      assert.deepEqual(policyOf(source)['script-src'], [`'sha256-${hash}'`], `update the policy to sha256-${hash}`);
      assert.doesNotMatch(source, /\son(click|error|load|change|input)="/);
    });
  }
});
