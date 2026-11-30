import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const { PROVIDERS, CHOICES, DEFAULT_CHOICE, serversFor } = require('../src/main/doh.js');
const readme = read('README.md');
const html = read('src/renderer/index.html');

const hostOf = (server) => new URL(server).hostname;

// What the README and the app say about DNS must match what the code does (#16, #36)
describe('Issue #16: the DNS providers are stated truthfully', () => {
  it('names every address of every provider next to its company in the README', () => {
    for (const { name, servers } of Object.values(PROVIDERS)) {
      const row = readme.split('\n').find(line => line.startsWith(`| ${name} only |`));
      assert.ok(row, name);
      for (const server of servers) assert.ok(row.includes(`\`${hostOf(server)}\``), `${name} ${hostOf(server)}`);
    }
  });

  it('states the default, and that Google is used only by choice', () => {
    assert.equal(DEFAULT_CHOICE, 'cloudflare-quad9');
    assert.ok(!serversFor(DEFAULT_CHOICE).some(s => PROVIDERS.google.servers.includes(s)));
    assert.match(readme, /\*\*Cloudflare \+ Quad9\*\* \(default\)/);
    assert.match(readme, /Google's DNS is used only if you choose it/);
    assert.match(readme, /\*\*Encrypted DoH by Default\*\* \| \*\*Yes \(Cloudflare \+ Quad9, or your choice\)\*\*/);
  });

  it('keeps the resolver list in one place', () => {
    assert.doesNotMatch(read('src/main/index.js'), /dns-query|secureDnsServers/);
    const config = JSON.parse(read('config/shields-config.json')).dns_over_https;
    assert.deepEqual([config.provider, ...config.fallbacks].sort(), [...serversFor(DEFAULT_CHOICE)].sort());
  });

  it('labels the setting without naming providers that may not be in use', () => {
    assert.doesNotMatch(html, /DNS-over-HTTPS \(Cloudflare/);
    assert.doesNotMatch(read('src/renderer/renderer.js'), /Encrypted \((Cloudflare|Google|Quad9)/);
    assert.equal(Object.keys(CHOICES).length, 5);
  });
});
