// Issue #51: Reader View keeps to a container's proxy.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const { readerPictures, loadPictures, proxyDiffers, LIMITS } = require('../src/main/reader-pictures');
const { keepToProxy } = require('../src/renderer/reader-media');

function fakeSession(proxy = 'DIRECT', answers = {}) {
  const fetched = [];
  return {
    fetched,
    resolveProxy: async () => proxy,
    fetch: async (url) => {
      fetched.push(url);
      const answer = answers[url] || { type: 'image/png', body: 'png-bytes' };
      if (answer.fail) throw new Error('proxy unreachable');
      return new Response(answer.body, { status: answer.status || 200, headers: { 'content-type': answer.type } });
    }
  };
}

const tabWith = (session, host = 1) => ({ session, hostWebContents: { id: host }, isDestroyed: () => false });

describe('Issue #51: which tabs need their pictures fetched for them', () => {
  const windowSession = fakeSession('DIRECT');

  it('leaves a tab that connects as the window does alone', async () => {
    for (const same of ['DIRECT', 'PROXY corp.example:8080']) {
      const tab = fakeSession(same);
      const answer = await readerPictures({ contents: tabWith(tab), ownerId: 1, windowSession: fakeSession(same), addresses: ['https://a.example/p.png'] });
      assert.deepEqual(answer, { proxied: false, pictures: {} });
      assert.deepEqual(tab.fetched, []);
    }
  });

  it('fetches through the tab when its proxy differs, even for one kind of address', async () => {
    const tab = fakeSession('SOCKS5 127.0.0.1:9050');
    const answer = await readerPictures({ contents: tabWith(tab), ownerId: 1, windowSession, addresses: ['https://a.example/p.png'] });
    assert.equal(answer.proxied, true);
    assert.equal(answer.pictures['https://a.example/p.png'], `data:image/png;base64,${Buffer.from('png-bytes').toString('base64')}`);
    assert.deepEqual(tab.fetched, ['https://a.example/p.png']);
    assert.deepEqual(windowSession.fetched, []);
    const half = { resolveProxy: async (u) => (u.startsWith('https') ? 'PROXY p:1' : 'DIRECT') };
    assert.equal(await proxyDiffers(half, windowSession), true);
  });

  it('counts anything unexpected as proxied, and fetches nothing', async () => {
    const closed = { ...tabWith(fakeSession()), isDestroyed: () => true };
    for (const contents of [null, closed, tabWith(fakeSession(), 2)]) {
      assert.deepEqual(await readerPictures({ contents, ownerId: 1, windowSession, addresses: ['https://a.example/'] }),
        { proxied: true, pictures: {} });
    }
    assert.equal(await proxyDiffers({ resolveProxy: async () => { throw new Error('no'); } }, windowSession), true);
  });

  it('takes only pictures from the web, within limits, and skips what fails', async () => {
    const tab = fakeSession('PROXY p:1', {
      'https://a.example/page': { type: 'text/html', body: '<p>' },
      'https://a.example/odd': { type: 'image/png"><x', body: 'x' },
      'https://a.example/missing': { type: 'image/png', body: 'x', status: 404 },
      'https://a.example/broken': { fail: true },
      'https://a.example/big': { type: 'image/png', body: 'x'.repeat(200) },
      'https://a.example/ok': { type: 'image/JPEG; charset=x', body: 'ok' }
    });
    const found = await loadPictures(tab, ['file:///etc/passwd', 'data:text/html,x', 'nonsense', 5,
      'https://a.example/page', 'https://a.example/odd', 'https://a.example/missing', 'https://a.example/broken',
      'https://a.example/big', 'https://a.example/ok', 'https://a.example/ok'], { ...LIMITS, each: 100 });
    assert.deepEqual(Object.keys(found), ['https://a.example/ok']);
    assert.match(found['https://a.example/ok'], /^data:image\/jpeg;base64,/);
    assert.equal(tab.fetched.every(u => u.startsWith('https://')), true);
    const many = Array.from({ length: 100 }, (_, i) => `https://a.example/${i}`);
    assert.equal(Object.keys(await loadPictures(fakeSession(), many)).length, LIMITS.count);
    assert.equal(Object.keys(await loadPictures(fakeSession(), many, { ...LIMITS, total: 27 })).length, 3);
  });
});

/** Just enough of an element tree for keepToProxy. */
function article(...elements) {
  const content = {
    all: [],
    querySelectorAll: (names) => content.all.filter(e => names.split(', ').includes(e.localName))
  };
  const make = (localName, attributes = {}) => ({
    localName,
    attributes: { ...attributes },
    parentNode: content,
    ownerDocument: { createElement: (n) => make(n) },
    getAttribute(n) { return this.attributes[n] ?? null; },
    setAttribute(n, v) { this.attributes[n] = v; },
    removeAttribute(n) { delete this.attributes[n]; },
    replaceWith(other) { content.all.splice(content.all.indexOf(this), 1, other); this.parentNode = null; },
    remove() { content.all.splice(content.all.indexOf(this), 1); }
  });
  content.all = elements.map(([n, a]) => make(n, a));
  return content;
}

const sample = () => article(
  ['img', { src: 'https://a.example/1.png', alt: 'one' }],
  ['img', { src: 'https://a.example/2.png', alt: 'two' }],
  ['img', { src: 'data:image/png;base64,AAAA' }],
  ['video', { src: 'https://a.example/v.mp4', poster: 'https://a.example/poster.png' }],
  ['audio', { src: 'https://a.example/a.mp3' }],
  ['source', { src: 'https://a.example/v.webm' }]
);

const remote = (content) => content.all.flatMap(e => ['src', 'poster'].map(a => e.attributes[a])).filter(v => /^https?:/.test(v || ''));

describe('Issue #51: what Reader View puts in the window', () => {
  it('is unchanged for a tab without a proxy of its own', async () => {
    const content = sample();
    assert.equal(await keepToProxy(content, async () => ({ proxied: false, pictures: {} })), false);
    assert.equal(remote(content).length, 6);
  });

  it('holds no web address the window would fetch for a proxied tab', async () => {
    const asked = [];
    const content = sample();
    await keepToProxy(content, async (addresses) => {
      asked.push(...addresses);
      return { proxied: true, pictures: { 'https://a.example/1.png': 'data:image/png;base64,ONE' } };
    });
    assert.deepEqual(asked, ['https://a.example/1.png', 'https://a.example/2.png', 'https://a.example/poster.png']);
    assert.deepEqual(remote(content), []);
    assert.equal(content.all[0].attributes.src, 'data:image/png;base64,ONE');
    assert.deepEqual(content.all[1].attributes, { alt: 'two' });
    assert.deepEqual(content.all.filter(e => ['video', 'audio', 'source'].includes(e.localName)), []);
  });

  it('holds none either when the answer fails or makes no sense', async () => {
    for (const load of [async () => { throw new Error('x'); }, async () => null, async () => ({})]) {
      const content = sample();
      await keepToProxy(content, load);
      assert.deepEqual(remote(content), []);
    }
  });

  it('is built where nothing loads, and links stay in the tab’s container', () => {
    const renderer = read('src/renderer/renderer.js');
    const view = renderer.slice(renderer.indexOf('async function toggleReaderView'), renderer.indexOf('function openReaderLink'));
    assert.match(view, /createHTMLDocument\(''\)[\s\S]*sanitizeArticle\([^)]*staging[\s\S]*await window\.readerMedia\.keepToProxy[\s\S]*readerBody\.replaceChildren\(document\.importNode/);
    assert.doesNotMatch(view, /sanitizeArticle\([^)]*activeTab\.url, document/);
    assert.match(renderer, /createTab\(link\.href, true, tab\.containerId, tab\.isEphemeral\)/);
    assert.match(renderer, /readerBody\.addEventListener\('auxclick', openReaderLink\)/);
    const page = read('src/renderer/index.html');
    assert.ok(page.indexOf('src="reader-media.js"') < page.indexOf('src="renderer.js"'));
  });
});
