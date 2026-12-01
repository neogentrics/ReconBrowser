import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const { buildQuery, readAnswer, checkChoice, checkReport, CHOICES, DnsSettings } = require('../src/main/doh.js');

/** A DNS answer to the test question: a CNAME first, then the given addresses. */
function answer(addresses, { code = 0 } = {}) {
  const query = buildQuery('example.com');
  const header = Buffer.from(query.subarray(0, 12));
  header[2] = 0x81;
  header[3] = 0x80 | code;
  header.writeUInt16BE(addresses.length ? addresses.length + 1 : 0, 6);
  const record = (type, data) => {
    const head = Buffer.from([0xc0, 12, 0, type, 0, 1, 0, 0, 0, 60, 0, data.length]);
    return Buffer.concat([head, data]);
  };
  const records = addresses.length
    ? [record(5, Buffer.from([1, 97, 0])), ...addresses.map(a => record(1, Buffer.from(a.split('.').map(Number))))]
    : [];
  return Buffer.concat([header, query.subarray(12), ...records]);
}

const reply = (body, status = 200) => ({ ok: status === 200, status, arrayBuffer: async () => body });

describe('#57: the lookup the test sends', () => {
  it('asks for the IPv4 address of example.com', () => {
    assert.equal(buildQuery('example.com').toString('hex'),
      '000001000001000000000000076578616d706c6503636f6d0000010001');
  });

  it('reads the addresses out of an answer', () => {
    assert.deepEqual(readAnswer(answer(['93.184.216.34', '10.0.0.7'])), ['93.184.216.34', '10.0.0.7']);
  });

  it('rejects what is not a usable answer', () => {
    assert.throws(() => readAnswer(buildQuery('example.com')), /not a DNS answer/);
    assert.throws(() => readAnswer(answer([], { code: 2 })), /DNS error 2/);
    assert.throws(() => readAnswer(answer([])), /no address/);
    assert.throws(() => readAnswer(answer(['1.2.3.4']).subarray(0, 40)), /cut short/);
    assert.throws(() => readAnswer(Buffer.from('<html>blocked</html>')), /DNS|cut short/);
  });
});

describe('#57: the test checks the chosen providers', () => {
  for (const [choice, expected] of Object.entries({
    cloudflare: ['Cloudflare'], google: ['Google'], quad9: ['Quad9'],
    'quad9-cloudflare': ['Quad9', 'Cloudflare'], 'cloudflare-google': ['Cloudflare', 'Google'],
    'cloudflare-quad9': ['Cloudflare', 'Quad9']
  })) {
    it(`asks exactly ${expected.join(' and ')} for “${choice}”`, async () => {
      const asked = [];
      const results = await checkChoice(choice, {
        fetchIt: async (url, options) => { asked.push({ url, options }); return reply(answer(['1.2.3.4'])); }
      });
      assert.deepEqual(results.map(r => r.name), expected);
      assert.ok(results.every(r => r.answered));
      assert.equal(asked.length, CHOICES[choice].length);
      for (const { url, options } of asked) {
        assert.match(url, /^https:\/\/(1\.1\.1\.1|8\.8\.8\.8|9\.9\.9\.9)\/dns-query\?dns=[\w-]+$/);
        assert.equal(options.credentials, 'omit');
        assert.equal(options.headers.accept, 'application/dns-message');
      }
    });
  }

  it('says which answered and which did not, trying each provider’s second address', async () => {
    const results = await checkChoice('cloudflare-quad9', {
      fetchIt: async (url) => {
        if (url.includes('1.1.1.1')) throw new Error('connection refused');
        if (url.includes('1.0.0.1')) return reply(answer(['1.2.3.4']));
        return reply(Buffer.alloc(0), 503);
      }
    });
    assert.equal(results[0].server, '1.0.0.1');
    assert.equal(results[1].answered, false);
    assert.deepEqual(results[1].tried.map(t => t.server), ['9.9.9.9', '149.112.112.112']);
    const lines = checkReport({ results, enabled: true, ownLookup: true });
    assert.match(lines[0], /✓ Cloudflare answered from 1\.0\.0\.1 in \d+ ms: example\.com is 1\.2\.3\.4/);
    assert.match(lines[1], /✗ Quad9 did not answer \(9\.9\.9\.9: HTTP status 503; 149\.112\.112\.112: HTTP status 503\)/);
    assert.match(lines[2], /own lookup worked/);
  });

  it('gives up on a provider that never answers', async () => {
    const results = await checkChoice('google', {
      timeoutMs: 20,
      fetchIt: (url, { signal }) => new Promise((_resolve, reject) => {
        const wait = setTimeout(() => {}, 1000);
        signal.addEventListener('abort', () => { clearTimeout(wait); reject(signal.reason); });
      })
    });
    assert.equal(results[0].answered, false);
    assert.equal(results[0].tried[0].reason, 'no answer in time');
  });

  it('says when DNS-over-HTTPS is off, or the browser’s own lookup fails', () => {
    assert.match(checkReport({ results: [], enabled: false, ownLookup: true })[0], /switched off/);
    assert.match(checkReport({ results: [], enabled: true, ownLookup: false })[0], /own lookup failed/);
  });
});

describe('#57: the button', () => {
  const renderer = read('src/renderer/renderer.js');
  const html = read('src/renderer/index.html');

  it('names no provider until the saved choice is known, then names that choice', () => {
    assert.doesNotMatch(html, /Test DoH Status \(Cloudflare\)/);
    assert.match(html, /id="btn-verify-doh"[^>]*>🔍 Test DoH</);
    assert.match(renderer, /btnVerifyDoh\.textContent = `🔍 Test DoH \(\$\{state\.label\}\)`/);
    assert.equal(new DnsSettings('/nonexistent').state().label, 'Quad9, then Cloudflare');
  });

  it('runs the test and shows each line as text, keeping the status pages', () => {
    assert.match(renderer, /ipcRenderer\.invoke\('dns:test'\)/);
    assert.match(read('src/preload/ui.js'), /'dns:test'/);
    assert.match(renderer, /line\.textContent = text/);
    assert.match(renderer, /one\.one\.one\.one\/help/);
    assert.match(renderer, /on\.quad9\.net/);
    assert.match(html, /id="doh-test-result"/);
  });

  it('is not offered as greyed out for any provider', () => {
    assert.doesNotMatch(renderer, /btnVerifyDoh\.disabled = !check/);
  });
});
