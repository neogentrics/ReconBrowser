import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const main = read('src/main/index.js');
const renderer = read('src/renderer/renderer.js');
const piece = (source, from, to) => {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start, end);
};

/** The real history hooks, attached to a stand-in tab. */
function visit({ persistent }) {
  const listeners = {};
  const written = [];
  const context = vm.createContext({
    contents: {
      session: { isPersistent: () => persistent },
      on: (name, fn) => { listeners[name] = fn; },
      getTitle: () => 'Title',
      getURL: () => 'https://example.com/page'
    },
    historyManager: {
      add: (entry) => written.push(['add', entry.url]),
      setTitle: (url) => written.push(['title', url])
    }
  });
  vm.runInContext(piece(main, '    // A private tab\'s session is kept in memory only', '    // Elements the filter lists hide.'), context);
  listeners['did-navigate']?.({}, 'https://example.com/page');
  listeners['did-navigate-in-page']?.({}, 'https://example.com/page#part', true);
  listeners['page-title-updated']?.({}, 'New title');
  return written;
}

describe('#60: private tabs leave no history', () => {
  it('writes nothing for a private tab: no visit, no in-page visit, no title', () => {
    assert.deepEqual(visit({ persistent: false }), []);
  });

  it('records other tabs as before', () => {
    assert.deepEqual(visit({ persistent: true }), [
      ['add', 'https://example.com/page'], ['add', 'https://example.com/page#part'], ['title', 'https://example.com/page']
    ]);
  });

  it('has no other way in: the window cannot add history', () => {
    assert.doesNotMatch(read('src/preload/ui.js'), /'history:add'/);
    assert.equal(main.split('historyManager.add(').length - 1, 3, 'two visit hooks and the unused handler');
  });

  it('gives private tabs a session that is not kept on disk', () => {
    assert.match(renderer, /partitionKey = `recon_ephemeral_\$\{Date\.now\(\)\}_\$\{ephemRand\}`;/);
  });
});

describe('#60/#61: Open Link in New Tab stays in the same kind of tab', () => {
  function open(message, from) {
    const created = [];
    const handlers = {};
    const context = vm.createContext({
      createTab: (...args) => created.push(args),
      containerFor: (_url, id) => id, // no site is kept for another container here
      tabByWebContentsId: (id) => (id === 7 ? from : null),
      ipcRenderer: { on: (channel, fn) => { handlers[channel] = fn; } }
    });
    vm.runInContext(piece(renderer, '/** A tab like the one a link was on', "ipcRenderer.on('open-link-ephemeral'"), context);
    handlers['open-link-new-tab'](null, message);
    return JSON.parse(JSON.stringify(created));
  }
  const url = 'https://example.com/next';

  it('keeps a private tab’s link private', () => {
    assert.deepEqual(open({ url, contentsId: 7 }, { containerId: 'ephemeral', isEphemeral: true }), [[url, true, 'ephemeral', true]]);
  });

  it('keeps a container tab’s link in that container', () => {
    assert.deepEqual(open({ url, contentsId: 7 }, { containerId: 'research', isEphemeral: false }), [[url, true, 'research', false]]);
  });

  it('opens nothing when the tab it came from is gone', () => {
    assert.deepEqual(open({ url, contentsId: 99 }, null), []);
  });

  it('opens a link from the browser window itself as before', () => {
    assert.deepEqual(open({ url }, null), [[url, true]]);
  });

  it('is told which tab the link was on, including links in the Gemini viewer', () => {
    assert.match(main, /sendToHost\('open-link-new-tab', \{ url: params\.linkURL, contentsId: contents\.id \}\)/);
    assert.match(renderer, /openLinkLike\(tabData, targetUrl\);/);
  });
});
