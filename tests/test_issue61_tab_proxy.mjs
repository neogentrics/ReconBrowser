import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const route = require('../src/main/tab-route.js');
const { AudioGrabberManager } = require('../src/main/audio-grabber.js');
const main = read('src/main/index.js');
const renderer = read('src/renderer/renderer.js');

/** A ContainerManager over stand-in sessions, one per partition. */
async function containers(run) {
  const sessions = new Map();
  const session = {
    fromPartition(name) {
      if (!sessions.has(name)) {
        let rules = '';
        sessions.set(name, {
          setProxy: async (config) => { rules = config.proxyRules || ''; },
          resolveProxy: async () => (rules.startsWith('blocked:') ? '' : rules ? 'PROXY p:1' : 'DIRECT'),
          closeAllConnections: async () => {},
          clearStorageData: async () => {},
          clearCache: async () => {}
        });
      }
      return sessions.get(name);
    }
  };
  const load = Module._load;
  Module._load = function (request, ...rest) {
    return request === 'electron' ? { session } : load.call(this, request, ...rest);
  };
  try {
    const { ContainerManager } = require('../src/main/containers.js');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rb-containers-')), 'containers.json');
    await run(new ContainerManager(file), (id) => session.fromPartition(id === 'default' ? 'persist:recon_default' : `persist:recon_container_${id}`));
  } finally {
    Module._load = load;
  }
}

const tab = (ses, { host = 1, destroyed = false } = {}) =>
  ({ session: ses, hostWebContents: { id: host }, isDestroyed: () => destroyed });

describe('#61: which sessions are on a container’s proxy', () => {
  it('knows them, and follows a proxy being added, changed and removed', async () => {
    await containers(async (manager, sessionOf) => {
      assert.equal(manager.hasProxy(sessionOf('research')), false);
      manager.saveContainer({ id: 'research', name: 'Research', proxy: 'socks5://127.0.0.1:9050' });
      await manager.proxiesApplied();
      assert.equal(manager.hasProxy(sessionOf('research')), true);
      assert.equal(manager.hasProxy(sessionOf('work')), false);
      manager.saveContainer({ id: 'research', name: 'Research', proxy: '' });
      await manager.proxiesApplied();
      assert.equal(manager.hasProxy(sessionOf('research')), false);
    });
  });

  it('still counts a tab left open after its container is deleted', async () => {
    await containers(async (manager, sessionOf) => {
      manager.saveContainer({ id: 'work', name: 'Work', proxy: 'http://127.0.0.1:8080' });
      await manager.proxiesApplied();
      manager.deleteContainer('work');
      assert.equal(manager.hasProxy(sessionOf('work')), true);
    });
  });
});

describe('#61: Gemini and audio previews', () => {
  const proxied = { isPersistent: () => true };
  const plain = { isPersistent: () => true };
  const priv = { isPersistent: () => false };
  const list = { hasProxy: (ses) => ses === proxied };

  it('accepts only a live tab of the window that asks', () => {
    assert.ok(route.tabOfWindow(tab(plain), 1));
    assert.equal(route.tabOfWindow(tab(plain), 2), null);
    assert.equal(route.tabOfWindow(tab(plain, { destroyed: true }), 1), null);
    assert.equal(route.tabOfWindow({ isDestroyed: () => false }, 1), null, 'not a tab at all');
    assert.equal(route.tabOfWindow(null, 1), null);
  });

  it('does not connect to a Gemini server for a proxied or unknown tab', () => {
    assert.match(route.geminiRefusal(tab(proxied), list), /proxy/);
    assert.match(route.geminiRefusal(null, list), /could not be found/);
    assert.equal(route.geminiRefusal(tab(plain), list), null);
    assert.equal(route.geminiRefusal(tab(priv), list), null);
  });

  it('asks before the Gemini client connects', () => {
    const handler = main.slice(main.indexOf("ipcMain.handle('gemini:fetch'"));
    assert.match(handler.slice(0, handler.indexOf('\n});')),
      /geminiRefusal\(askedTab\(event, contentsId\), containerManager\);\s*if \(refusal\) return[^\n]*\n\s*try \{\s*return await geminiManager\.fetch\(url\);/);
    assert.match(renderer, /invoke\('gemini:fetch', \{ url: gUrl, contentsId: webviewEl\.getWebContentsId\(\) \}\)/);
  });

  it('plays a preview only for a tab with no proxy that is not private', () => {
    assert.equal(route.previewAllowed(tab(plain), list), true);
    assert.equal(route.previewAllowed(tab(proxied), list), false);
    assert.equal(route.previewAllowed(tab(priv), list), false);
    assert.equal(route.previewAllowed(null, list), false);
  });

  it('draws no player unless it is allowed', () => {
    const start = renderer.indexOf('function renderDetectedAudioStreams');
    const source = renderer.slice(start, renderer.indexOf('async function loadSavedAudioClips', start));
    const draw = (from) => {
      const list = { innerHTML: '' };
      const context = vm.createContext({
        audioStreamsList: list, railAudioList: null, escapeHtml: (s) => String(s),
        document: { querySelectorAll: () => [] }
      });
      vm.runInContext(source, context);
      context.renderDetectedAudioStreams([{ url: 'https://a.example/x.mp3', title: 'x' }], from);
      return list.innerHTML;
    };
    assert.match(draw({ contentsId: 3, canPreview: true }), /<audio controls preload="none" src=/);
    for (const from of [{ contentsId: 3, canPreview: false }, undefined]) {
      assert.doesNotMatch(draw(from), /<audio/);
      assert.match(draw(from), /No preview for this tab/);
    }
  });

  it('saves through the tab the list came from, not whichever is showing', () => {
    assert.match(renderer, /invoke\('audio-grabber:download-clip', \{\s*contentsId: from\.contentsId,/);
    assert.match(main, /downloadClip\(params, fetchAsTab\(askedTab\(event, params\?\.contentsId\)\)\)/);
  });
});

describe('#61: audio downloads use the tab’s connection only', () => {
  const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rb-audio-'));
  const body = (...chunks) => (async function* () { for (const c of chunks) yield Buffer.from(c); })();
  const ok = (...chunks) => ({ ok: true, status: 200, body: body(...chunks) });

  it('has no network code of its own', () => {
    assert.doesNotMatch(read('src/main/audio-grabber.js'), /require\('(node:)?(http|https|net|tls)'\)|\bfetch\(/);
  });

  it('saves what the tab’s session returns', async () => {
    const asked = [];
    const manager = new AudioGrabberManager(folder());
    const saved = await manager.downloadClip({ url: 'https://media.example/a.mp3', title: 'A' },
      route.fetchAsTab(tab({ fetch: async (url) => { asked.push(url); return ok('abc', 'def'); } })));
    assert.deepEqual(asked, ['https://media.example/a.mp3']);
    assert.equal(fs.readFileSync(saved.filePath, 'utf8'), 'abcdef');
    assert.equal(saved.sizeBytes, 6);
    assert.equal(manager.getSavedClips().length, 1);
  });

  it('refuses without a tab, and for addresses that are not on the web', async () => {
    const manager = new AudioGrabberManager(folder());
    assert.throws(() => route.fetchAsTab(null), /tab this audio was found in is closed/);
    await assert.rejects(manager.downloadClip({ url: 'https://media.example/a.mp3' }), /No tab/);
    let asked = 0;
    for (const url of ['file:///etc/hostname', 'data:audio/mpeg;base64,AA==', 'not an address']) {
      await assert.rejects(manager.downloadClip({ url }, async () => { asked++; return ok('x'); }));
    }
    assert.equal(asked, 0);
  });

  it('keeps nothing when the download fails, part way or at the start', async () => {
    const dir = folder();
    const manager = new AudioGrabberManager(dir);
    await assert.rejects(manager.downloadClip({ url: 'https://m.example/a.mp3' }, async () => ({ ok: false, status: 404 })), /404/);
    const broken = (async function* () { yield Buffer.from('half'); throw new Error('connection lost'); })();
    await assert.rejects(manager.downloadClip({ url: 'https://m.example/a.mp3' }, async () => ({ ok: true, status: 200, body: broken })), /connection lost/);
    assert.deepEqual(fs.readdirSync(manager.clipsDir), []);
    assert.deepEqual(manager.getSavedClips(), []);
  });

  it('gives up when no data arrives', async () => {
    const manager = new AudioGrabberManager(folder());
    await assert.rejects(manager.downloadClip({ url: 'https://m.example/a.mp3' }, (url, { signal }) =>
      new Promise((_resolve, reject) => {
        const wait = setTimeout(() => {}, 1000);
        signal.addEventListener('abort', () => { clearTimeout(wait); reject(new Error('aborted')); });
      }), { idleMs: 20 }), /timed out/);
  });
});
