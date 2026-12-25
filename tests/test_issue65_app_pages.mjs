import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const appPages = require('../src/main/app-pages.js');
const { moveWindowStorage, NOTE_KEY, MARKER_FILE } = require('../src/main/storage-move.js');
const { upToDate, siteOf, isAppAddress } = require('../src/renderer/app-addresses.js');
const { internalPageName } = require('../src/renderer/tab-messages.js');
const { popupDecision } = require('../src/main/web-security.js');
const { recordableAddress } = require('../src/main/history.js');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-pages-'));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

// The shared theme's stylesheet, which the pages load from beside their own
const SHARED_THEME = 'shared/theme/theme.css';
const { ORIGIN, WINDOW_PAGE, pageHandler, pageFile, byteRange, guardAppPages, TAB_PAGES } = appPages;
const get = (handler, address, headers = {}, method = 'GET') => handler(new Request(address, { method, headers }));

describe('#65: the build turns the extra file privileges off', () => {
  it('sets it in the build and expects it of the packaged app', () => {
    assert.equal(JSON.parse(read('package.json')).build.electronFuses.grantFileProtocolExtraPrivileges, false);
    assert.match(read('tests/packaged/fuses.mjs'), /GrantFileProtocolExtraPrivileges: OFF,/);
  });

  it('loads the window from the app address, declared before the app is ready', () => {
    const main = read('src/main/index.js');
    assert.match(main, /win\.loadURL\(WINDOW_PAGE\);/);
    assert.doesNotMatch(main, /\.loadFile\(/);
    const declared = main.indexOf('protocol.registerSchemesAsPrivileged([SCHEME_PRIVILEGES]);');
    assert.ok(declared > 0 && declared < main.indexOf('app.whenReady()'));
    assert.deepEqual(appPages.SCHEME_PRIVILEGES.privileges, { standard: true, secure: true, stream: true });
    assert.doesNotMatch(read('src/renderer/index.html'), /-src[^;"]*\bfile:/);
  });
});

const TAB_LOOKS = ['crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon', 'shape'].map(name => `shared/theme/${name}.css`);

describe('#65: only the app’s own files are served', () => {
  const forWindow = pageHandler({ forWindow: true });
  const forTab = pageHandler();

  it('serves the window everything its pages ask for', async () => {
    const page = await get(forWindow, WINDOW_PAGE);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
    const html = await page.text();
    const wanted = [...html.matchAll(/<(?:script|link|img)\b[^>]*?(?:src|href)="(?!https?:|data:)([^"]+)"/g)].map(m => m[1]);
    assert.ok(wanted.length >= 12, `found ${wanted.length}`);
    for (const reference of wanted) {
      assert.equal((await get(forWindow, new URL(reference, WINDOW_PAGE).href)).status, 200, reference);
    }
  });

  it('serves the tin foil Holographic is drawn on, to the window and to a tab', async () => {
    for (const handler of [forWindow, forTab]) {
      const foil = await get(handler, `${ORIGIN}/renderer/shared/theme/foil.svg`);
      assert.equal(foil.status, 200);
      assert.equal(foil.headers.get('content-type'), 'image/svg+xml');
    }
  });

  it('serves a tab the built-in pages and what they ask for, and nothing else', async () => {
    for (const name of TAB_PAGES) {
      const answer = await get(forTab, `${ORIGIN}/renderer/${name}?url=gemini%3A%2F%2Fa#b`);
      assert.equal(answer.status, 200, name);
      for (const [, reference] of (await answer.text()).matchAll(/<(?:script src|link [^>]*href)="(?!https?:)([^"]+)"/g)) {
        if (reference === SHARED_THEME || TAB_LOOKS.includes(reference)) assert.equal((await get(forTab, `${ORIGIN}/renderer/${reference}`)).status, 200, reference);
        else assert.ok(TAB_PAGES.includes(reference), `${name} asks for ${reference}`);
      }
    }
    // Of the shared theme's files, only the stylesheets the pages load are served
    const otherShared = ['themes.json', 'glass.css', 'metallic.css', 'brand.js', 'buttons.css', 'crystal.json', 'crystal-colors.json'].map(name => `renderer/shared/theme/${name}`);
    for (const refused of ['renderer/index.html', 'renderer/renderer.js', 'build/icon.png', 'blank', 'clips/clip_1', ...otherShared]) {
      assert.equal((await get(forTab, `${ORIGIN}/${refused}`)).status, 404, refused);
    }
  });

  it('cannot be asked for any other file', async () => {
    const refused = [
      '/renderer/../main/index.js', '/renderer/%2e%2e/main/index.js', '/renderer/..%2fmain%2findex.js',
      '/renderer/%2e%2e%2f%2e%2e%2fpackage.json', '/renderer/sub/index.html', '/renderer/.hidden.js',
      '/main/index.js', '/package.json', '/preload/ui.js', '/build/installer.nsh', '/renderer/', '/'
    ];
    for (const pathname of refused) {
      assert.equal((await get(forWindow, `${ORIGIN}${pathname}`)).status, 404, pathname);
    }
    assert.equal(pageFile('/renderer/..\\main\\index.js', { forWindow: true }), null);
    assert.equal((await get(forWindow, 'recon-app://other/renderer/index.html')).status, 404);
    assert.equal((await get(forWindow, WINDOW_PAGE, {}, 'POST')).status, 405);
  });

  it('tells other sites not to use or frame what it serves', async () => {
    const answer = await get(forTab, `${ORIGIN}/renderer/history.html`);
    assert.equal(answer.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(answer.headers.get('x-frame-options'), 'DENY');
    assert.equal(answer.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(answer.headers.get('access-control-allow-origin'), null);
  });
});

describe('#65: saved audio clips still play', () => {
  const clipsDir = path.join(scratch, 'clips');
  fs.mkdirSync(clipsDir);
  fs.writeFileSync(path.join(clipsDir, 'song.mp3'), '0123456789');
  fs.writeFileSync(path.join(scratch, 'outside.mp3'), 'not a clip');
  const clips = {
    clipsDir,
    getSavedClips: () => [
      { id: 'clip_1', filename: 'song.mp3' },
      { id: 'clip_out', filename: '../outside.mp3', filePath: path.join(scratch, 'outside.mp3') },
      { id: 'clip_gone', filename: 'gone.mp3' },
      { id: 'clip_dots', filename: '..' }
    ]
  };
  const handler = pageHandler({ forWindow: true, clips });
  const clip = (id, range) => get(handler, `${ORIGIN}/clips/${id}`, range ? { range } : {});

  it('serves a whole clip, and a part of one', async () => {
    const whole = await clip('clip_1');
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get('content-type'), 'audio/mpeg');
    assert.equal(whole.headers.get('accept-ranges'), 'bytes');
    assert.equal(await whole.text(), '0123456789');
    for (const [range, text, header] of [
      ['bytes=2-4', '234', 'bytes 2-4/10'], ['bytes=7-', '789', 'bytes 7-9/10'],
      ['bytes=-3', '789', 'bytes 7-9/10'], ['bytes=8-99', '89', 'bytes 8-9/10']
    ]) {
      const part = await clip('clip_1', range);
      assert.equal(part.status, 206, range);
      assert.equal(part.headers.get('content-range'), header);
      assert.equal(await part.text(), text);
    }
    assert.equal((await clip('clip_1', 'bytes=20-30')).status, 416);
    assert.equal(byteRange('items=1-2', 10), null);
  });

  it('serves nothing outside the clips folder', async () => {
    for (const id of ['clip_out', 'clip_gone', 'clip_dots', 'clip_unknown']) {
      assert.equal((await clip(id)).status, 404, id);
    }
    assert.equal((await get(handler, `${ORIGIN}/clips/..%2Foutside.mp3`)).status, 404);
  });

  it('is what the saved list plays', () => {
    const renderer = read('src/renderer/renderer.js');
    assert.match(renderer, /src="\/clips\/\$\{encodeURIComponent\(c\.id\)\}"/);
    assert.doesNotMatch(renderer, /file:\/\/\/\$\{/);
  });
});

describe('#65: websites cannot send a tab to the app’s pages', () => {
  function attempt(kind, url, initiator) {
    const listeners = {};
    guardAppPages({ on: (name, fn) => { listeners[name] = fn; } });
    let stopped = false;
    listeners[kind]({ url, initiator: initiator === undefined ? undefined : { url: initiator }, preventDefault: () => { stopped = true; } });
    return stopped;
  }
  const history = `${ORIGIN}/renderer/history.html`;

  it('stops a page, a frame or a redirect that is not the app’s own', () => {
    for (const from of ['https://site.example/', 'http://site.example/', 'file:///home/a/page.html', 'about:blank', 'data:text/html,x', undefined]) {
      assert.equal(attempt('will-frame-navigate', history, from), true, String(from));
    }
    assert.equal(attempt('will-frame-navigate', 'RECON-APP://app/renderer/history.html', 'https://site.example/'), true);
    assert.equal(attempt('will-redirect', history), true);
  });

  it('leaves the app’s own pages and ordinary browsing alone', () => {
    assert.equal(attempt('will-frame-navigate', history, `${ORIGIN}/renderer/startpage.html`), false);
    assert.equal(attempt('will-frame-navigate', 'https://b.example/', 'https://a.example/'), false);
    assert.equal(attempt('will-redirect', 'https://b.example/'), false);
  });

  it('is attached to every page, and no popup or link menu goes round it', () => {
    const main = read('src/main/index.js');
    assert.match(main, /app\.on\('web-contents-created'[\s\S]{0,200}guardAppPages\(contents\);/);
    assert.match(main, /if \(params\.linkURL && \(!isAppAddress\(params\.linkURL\) \|\| isAppAddress\(contents\.getURL\(\)\)\)\) \{/);
    assert.equal(popupDecision({ url: history }, 'https://site.example/').action, 'deny');
  });
});

describe('#65: the rest of the app knows the new address', () => {
  it('accepts messages from the built-in pages at it, and from nowhere else', () => {
    assert.equal(internalPageName(`${ORIGIN}/renderer/history.html?q=1`, WINDOW_PAGE), 'history.html');
    for (const other of ['recon-app://other/renderer/history.html', 'file:///app/src/renderer/history.html', 'https://app/renderer/history.html']) {
      assert.equal(internalPageName(other, WINDOW_PAGE), null, other);
    }
  });

  it('opens what an earlier version stored as one of these pages, and nothing else', () => {
    const now = (name) => `${ORIGIN}/renderer/${name}`;
    assert.equal(upToDate('file:///C:/Users/A%20B/AppData/Local/Programs/recon-browser/resources/app.asar/src/renderer/gemini-viewer.html?url=gemini%3A%2F%2Fa.example%2F', WINDOW_PAGE),
      `${now('gemini-viewer.html')}?url=gemini%3A%2F%2Fa.example%2F`);
    assert.equal(upToDate('file:///opt/Recon%20Browser/resources/app.asar/src/renderer/history.html', WINDOW_PAGE), now('history.html'));
    for (const own of [
      'file:///home/a/site/src/renderer/startpage.html', 'file:///x/app.asar/src/renderer/index.html',
      'https://a.example/app.asar/src/renderer/startpage.html', 'file:///a.html?x=/app.asar/src/renderer/startpage.html', ''
    ]) {
      assert.equal(upToDate(own, WINDOW_PAGE), own);
    }
  });

  it('gives the built-in pages no site name and no history entry', () => {
    assert.equal(siteOf(`${ORIGIN}/renderer/history.html`), '');
    assert.equal(siteOf('file:///a/b.html'), '');
    assert.equal(siteOf('nonsense'), '');
    assert.equal(siteOf('https://www.example.com/a'), 'www.example.com');
    assert.equal(isAppAddress('https://recon-app.example/'), false);
    assert.equal(recordableAddress(`${ORIGIN}/renderer/startpage.html`), null);
  });
});

describe('#65: bookmarks and settings come across to the new address', () => {
  const OLD = [
    ['recon_bookmarks', JSON.stringify([{ id: 'bm_1', title: 'Café “quotes” 😀\u2028</script>', url: 'https://a.example/', folder: 'Work' }])],
    ['recon_bookmark_folders', '["Work","Empty"]'],
    ['recon_theme', 'sepia'],
    ['__proto__', 'kept as a plain name']
  ];
  const profile = () => fs.mkdtempSync(path.join(scratch, 'profile-'));

  /** Storage that only keeps what was flushed, like a browser that may stop at any time. */
  function fakeStorage({ drop = [], failOldRead = false } = {}) {
    const disk = new Map();
    let memory = new Map();
    const log = [];
    return {
      disk, log,
      restart: () => { memory = new Map(disk); },
      openNew: async () => {
        log.push('open');
        return {
          read: async () => [...memory],
          write: async (entries) => { for (const [k, v] of entries) { log.push(`write ${k}`); if (!drop.includes(k)) memory.set(k, v); } },
          flush: async () => { for (const [k, v] of memory) disk.set(k, v); },
          close: async () => log.push('close')
        };
      },
      readOld: async () => {
        log.push('read old');
        if (failOldRead) throw new Error('could not read');
        return OLD;
      }
    };
  }

  it('copies everything exactly, with the note last', async () => {
    const userData = profile();
    const storage = fakeStorage();
    assert.deepEqual(await moveWindowStorage({ userData, ...storage }), { state: 'copied', items: 4 });
    for (const [key, value] of OLD) assert.equal(storage.disk.get(key), value, key);
    const writes = storage.log.filter(line => line.startsWith('write '));
    assert.equal(writes.at(-1), `write ${NOTE_KEY}`);
    assert.equal(fs.existsSync(path.join(userData, MARKER_FILE)), false, 'not finished until a later start sees it');
  });

  it('is finished once a later start finds the copy, and never copies again', async () => {
    const userData = profile();
    const storage = fakeStorage();
    await moveWindowStorage({ userData, ...storage });
    storage.restart();
    storage.log.length = 0;
    assert.deepEqual(await moveWindowStorage({ userData, ...storage }), { state: 'confirmed' });
    assert.deepEqual(storage.log, ['open', 'close']);
    storage.log.length = 0;
    assert.deepEqual(await moveWindowStorage({ userData, ...storage }), { state: 'finished' });
    assert.deepEqual(storage.log, [], 'later starts open nothing');
  });

  it('copies again if the first copy never reached the disk', async () => {
    const userData = profile();
    const storage = fakeStorage();
    const lost = { ...storage, openNew: async () => ({ ...(await storage.openNew()), flush: async () => {} }) };
    await moveWindowStorage({ userData, ...lost });
    storage.restart();
    assert.equal((await moveWindowStorage({ userData, ...storage })).state, 'copied');
    assert.equal(storage.disk.get('recon_bookmarks'), OLD[0][1]);
  });

  it('fails, and records nothing, when the old data can’t be read or does not all arrive', async () => {
    for (const trouble of [{ failOldRead: true }, { drop: ['recon_bookmarks'] }]) {
      const userData = profile();
      const storage = fakeStorage(trouble);
      await assert.rejects(moveWindowStorage({ userData, ...storage }));
      assert.equal(fs.existsSync(path.join(userData, MARKER_FILE)), false);
      assert.equal(storage.disk.size, 0);
      assert.equal(storage.log.at(-1), 'close');
    }
  });

  it('is done before any window opens, and offers to try again if it fails', () => {
    const main = read('src/main/index.js');
    const startup = main.slice(main.indexOf('const startup = app.whenReady()'));
    assert.ok(startup.indexOf('await bringStorageAcross()') < startup.indexOf('createWindow()'));
    assert.match(main, /buttons: \['Try again', 'Quit'\]/);
    assert.match(main, /if \(process\.platform !== 'darwin' && !starting\) app\.quit\(\);/);
    // The one window with web security off shows only the empty page written for it
    const move = read('src/main/storage-move.js');
    assert.equal(move.match(/webSecurity: false/g).length, 1);
    assert.doesNotMatch(main + read('src/main/web-security.js'), /webSecurity: false/);
    assert.match(move, /'will-navigate', \(event\) => event\.preventDefault\(\)/);
  });
});
