import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const doh = require('../src/main/doh.js');
const { DnsSettings, resolverConfig, serversFor, describe: explain, unreachableMessage, CHOICES, OFFERED } = doh;
const main = read('src/main/index.js');
const html = read('src/renderer/index.html');
const renderer = read('src/renderer/renderer.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-dns-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const home = () => fs.mkdtempSync(path.join(dir, 'p-'));
const hosts = (id) => serversFor(id).map(s => new URL(s).hostname);

describe('Issue #36: exactly five choices', () => {
  const LABELS = ['Cloudflare only', 'Google only', 'Quad9 only', 'Quad9, then Cloudflare', 'Cloudflare, then Google'];

  it('offers these five and no others', () => {
    assert.deepEqual(new DnsSettings(home()).state().choices.map(c => c.label), LABELS);
    const select = html.slice(html.indexOf('id="select-doh-provider"'), html.indexOf('</select>', html.indexOf('id="select-doh-provider"')));
    const options = [...select.matchAll(/<option value="([^"]+)"[^>]*>([^<]+)<\/option>/g)];
    assert.deepEqual(options.map(o => o[1]), OFFERED);
    assert.deepEqual(options.map(o => o[2]), LABELS);
  });

  it('never pairs Quad9 with Google, and never uses all three', () => {
    for (const [id, providers] of Object.entries(CHOICES)) {
      assert.ok(providers.length <= 2, id);
      assert.ok(!(providers.includes('quad9') && providers.includes('google')), id);
    }
  });

  it('lists a pair’s main provider first, both of its addresses before the backup’s', () => {
    assert.deepEqual(hosts('quad9-cloudflare'), ['9.9.9.9', '149.112.112.112', '1.1.1.1', '1.0.0.1']);
    assert.deepEqual(hosts('cloudflare-quad9'), ['1.1.1.1', '1.0.0.1', '9.9.9.9', '149.112.112.112']);
    assert.deepEqual(hosts('cloudflare-google'), ['1.1.1.1', '1.0.0.1', '8.8.8.8', '8.8.4.4']);
    assert.deepEqual(hosts('quad9'), ['9.9.9.9', '149.112.112.112']);
    assert.deepEqual(hosts('google'), ['8.8.8.8', '8.8.4.4']);
  });

  it('uses IP addresses only, and Quad9’s filtered service', () => {
    for (const id of Object.keys(CHOICES)) {
      for (const host of hosts(id)) assert.match(host, /^\d+\.\d+\.\d+\.\d+$/, host);
      assert.ok(!hosts(id).includes('9.9.9.10'), 'the unfiltered Quad9 service');
    }
  });

  it('never falls back to unencrypted DNS while on', () => {
    for (const id of Object.keys(CHOICES)) {
      assert.equal(resolverConfig({ enabled: true, provider: id }).secureDnsMode, 'secure');
    }
    assert.deepEqual(resolverConfig({ enabled: false, provider: 'quad9' }), { enableBuiltInResolver: false, secureDnsMode: 'off', secureDnsServers: [] });
    assert.doesNotMatch(main + read('src/main/doh.js'), /secureDnsMode: 'automatic'/);
  });
});

describe('Issue #36: what the setting says', () => {
  it('says that Quad9 blocks malware domains, and when', () => {
    for (const id of ['quad9', 'quad9-cloudflare']) {
      assert.match(explain(id), /Quad9 blocks known malware domains, and may occasionally block a harmless site\./);
    }
    assert.match(explain('quad9-cloudflare'), /While Cloudflare is answering, Quad9’s blocking is not used/);
    assert.match(explain('cloudflare-quad9'), /Quad9 blocks known malware domains, and may occasionally block a harmless site\. It does so only in lookups it answers, so not while Cloudflare is answering/);
    for (const id of ['cloudflare', 'google', 'cloudflare-google']) assert.doesNotMatch(explain(id), /malware/);
  });

  it('says how a pair really behaves, and that outages stop pages', () => {
    for (const [id, who] of [['quad9-cloudflare', 'Quad9'], ['cloudflare-google', 'Cloudflare'], ['cloudflare-quad9', 'Cloudflare']]) {
      assert.match(explain(id), new RegExp(`Not shared between them: ${who} is the main provider and answers every lookup`));
      assert.match(explain(id), new RegExp(`takes over only if ${who} stops answering, and can then go on answering`));
      assert.match(explain(id), /availability check/);
    }
    for (const id of Object.keys(CHOICES)) assert.match(explain(id), /pages don’t load/);
    assert.match(unreachableMessage('cloudflare-quad9'), /Cloudflare and Quad9 can’t be reached.*did not fall back to unencrypted DNS/);
  });
});

describe('Issue #36: the saved choice', () => {
  it('gives anyone who never chose the default', () => {
    const settings = new DnsSettings(home());
    assert.deepEqual([settings.provider, settings.chosen, settings.enabled], ['quad9-cloudflare', false, true]);
  });

  it('moves someone who never chose to the new default, and leaves a picked earlier default alone', () => {
    const saved = (data) => {
      const where = home();
      fs.writeFileSync(path.join(where, 'recon_dns.json'), JSON.stringify(data));
      return new DnsSettings(where);
    };
    assert.equal(saved({ provider: 'cloudflare-quad9', chosen: false, enabled: true }).provider, 'quad9-cloudflare');
    const picked = saved({ provider: 'cloudflare-quad9', chosen: true, enabled: true });
    assert.equal(picked.provider, 'cloudflare-quad9');
    assert.deepEqual(picked.state().choices.map(c => c.label).slice(5), ['Cloudflare, then Quad9']);
    picked.choose('quad9-cloudflare');
    assert.equal(picked.state().choices.length, 5, 'the earlier default goes once they move off it');
  });

  it('keeps a choice and the on/off switch across restarts', () => {
    const where = home();
    const first = new DnsSettings(where);
    assert.equal(first.choose('google'), true);
    first.setEnabled(false);
    const second = new DnsSettings(where);
    assert.deepEqual([second.provider, second.chosen, second.enabled], ['google', true, false]);
  });

  it('does not freeze a default nobody picked, so a later default can reach them', () => {
    const where = home();
    new DnsSettings(where).setEnabled(false);
    fs.writeFileSync(path.join(where, 'recon_dns.json'), JSON.stringify({ provider: 'google', chosen: false, enabled: true }));
    assert.equal(new DnsSettings(where).provider, 'quad9-cloudflare');
  });

  it('ignores anything that is not one of the five', () => {
    const settings = new DnsSettings(home());
    for (const bad of ['quad9-google', 'all', '', undefined, '__proto__', 'toString']) assert.equal(settings.choose(bad), false, String(bad));
    assert.equal(settings.provider, 'quad9-cloudflare');
    const where = home();
    fs.writeFileSync(path.join(where, 'recon_dns.json'), '{ broken');
    assert.equal(new DnsSettings(where).provider, 'quad9-cloudflare');
  });
});

describe('Issue #36: wiring', () => {
  it('applies the saved choice before anything uses the network', () => {
    const startup = main.slice(main.indexOf('const startup = app.whenReady()'));
    const apply = startup.indexOf('applyDohConfig();');
    assert.ok(apply > -1 && apply < startup.indexOf('initAppLink()') && apply < startup.indexOf('createWindow()'));
  });

  it('tells every window about a change', () => {
    assert.match(main, /'dns:set-provider'[\s\S]{0,200}applyDohConfig\(\);\s*windows\.broadcast\('dns-changed'/);
    assert.match(renderer, /ipcRenderer\.on\('dns-changed'/);
  });

  it('blames the provider only when a lookup through it also fails', () => {
    const handler = main.slice(main.indexOf("ipcMain.handle('dns:explain-failure'"));
    assert.match(handler, /if \(!dnsSettings\.enabled\) return null;/);
    assert.match(handler.slice(0, handler.indexOf('\n});')), /if \(!await ownLookupWorks\(\)\) return \{ reason: unreachableMessage/);
    // The lookup goes to the resolver itself, not to a cached answer, and only a failure counts
    const lookup = main.slice(main.indexOf('async function ownLookupWorks()'));
    assert.match(lookup.slice(0, lookup.indexOf('\n}')), /resolveHost\('example\.com', \{ cacheUsage: 'disallowed' \}\)[\s\S]*return true;\s*\} catch \{\s*return false;/);
    assert.match(renderer, /if \(!dns \|\| tab\.loadError !== failure\) return;/);
  });
});
