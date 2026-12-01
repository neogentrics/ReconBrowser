'use strict';

/**
 * DNS-over-HTTPS: who answers the app's address lookups.
 *
 * Measured with Chromium 130 and 156 (Electron 33 and 45), in secure mode:
 * - the first server in the list answers every lookup; the others only get
 *   Chromium's availability check (a lookup of www.gstatic.com);
 * - when it stops answering, the next one takes over, and keeps answering after
 *   the first returns, until it fails in turn or the app restarts;
 * - when none answers, lookups fail. Nothing is sent as unencrypted DNS.
 * So a pair is a main provider and a backup, in that order.
 *
 * Addresses are IP addresses. With a name such as dns.google, Chromium first has
 * to ask the system's DNS where that is: an unencrypted lookup, which a network
 * can also answer wrongly to switch DNS-over-HTTPS off.
 *
 * Has no Electron import, so it can be tested with plain objects.
 */

const fs = require('fs');
const path = require('path');

const PROVIDERS = {
  cloudflare: { name: 'Cloudflare', servers: ['https://1.1.1.1/dns-query', 'https://1.0.0.1/dns-query'] },
  google: { name: 'Google', servers: ['https://8.8.8.8/dns-query', 'https://8.8.4.4/dns-query'] },
  // Quad9's standard filtered service: the same one dns.quad9.net names
  quad9: { name: 'Quad9', servers: ['https://9.9.9.9/dns-query', 'https://149.112.112.112/dns-query'] }
};

// In a pair the first named is the main provider. Never all three, and never
// Quad9 with Google.
const CHOICES = {
  cloudflare: ['cloudflare'],
  google: ['google'],
  quad9: ['quad9'],
  'quad9-cloudflare': ['quad9', 'cloudflare'],
  'cloudflare-google': ['cloudflare', 'google'],
  // The default up to 1.10.8. Kept only for someone who picked it themselves.
  'cloudflare-quad9': ['cloudflare', 'quad9']
};
// The five offered to everyone
const OFFERED = ['cloudflare', 'google', 'quad9', 'quad9-cloudflare', 'cloudflare-google'];
// Quad9 first, so that its blocking of known bad domains is used
const DEFAULT_CHOICE = 'quad9-cloudflare';
const QUAD9_BLOCKS = 'Quad9 blocks known malware domains, and may occasionally block a harmless site.';

const isChoice = (id) => Object.hasOwn(CHOICES, id);
const namesOf = (id) => CHOICES[id].map(p => PROVIDERS[p].name);

const labelOf = (id) => (CHOICES[id].length === 1 ? `${namesOf(id)[0]} only` : namesOf(id).join(', then '));

const serversFor = (id) => CHOICES[isChoice(id) ? id : DEFAULT_CHOICE].flatMap(p => PROVIDERS[p].servers);

/** What the setting says about a choice. */
function describe(id) {
  const [main, backup] = namesOf(id);
  const text = [];
  if (!backup) {
    text.push(`${main} answers every lookup. If it can’t be reached, pages don’t load.`);
    if (main === 'Quad9') text.push(QUAD9_BLOCKS);
  } else {
    text.push(`Not shared between them: ${main} is the main provider and answers every lookup.`);
    if (main === 'Quad9') text.push(QUAD9_BLOCKS);
    text.push(`${backup} is the backup. It takes over only if ${main} stops answering, and can then go on answering until you restart the browser or it stops too.`);
    if (main === 'Quad9') text.push(`While ${backup} is answering, Quad9’s blocking is not used.`);
    text.push(`Otherwise ${backup} only gets a routine availability check, so it sees your IP address but not the sites you visit.`);
    if (backup === 'Quad9') text.push(`${QUAD9_BLOCKS} It does so only in lookups it answers, so not while ${main} is answering.`);
    text.push('If neither can be reached, pages don’t load.');
  }
  return text.join(' ');
}

/** What to say when lookups fail because no provider answers. */
function unreachableMessage(id) {
  const who = namesOf(id).join(' and ');
  return `Addresses can’t be looked up because ${who} can’t be reached. ` +
    'Recon Browser did not fall back to unencrypted DNS. Check your connection, or choose another ' +
    'DNS-over-HTTPS provider in Settings → Privacy & Shields.';
}

/** The saved provider and on/off switch, shared by every window. */
class DnsSettings {
  constructor(dir) {
    this.file = path.join(dir, 'recon_dns.json');
    this.provider = DEFAULT_CHOICE;
    this.enabled = true;
    this.chosen = false;
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (isChoice(saved.provider)) {
        this.provider = saved.provider;
        this.chosen = saved.chosen === true;
      }
      // Only a choice the user made is kept; anyone else follows the default
      if (!this.chosen) this.provider = DEFAULT_CHOICE;
      this.enabled = saved.enabled !== false;
    } catch {}
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const data = { provider: this.provider, chosen: this.chosen, enabled: this.enabled };
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (err) {
      console.error('[Recon Network] Failed to save DNS settings:', err.message);
    }
  }

  /** True when the choice changed. Anything but the five choices is ignored. */
  choose(id) {
    if (!isChoice(id)) return false;
    const changed = id !== this.provider;
    this.provider = id;
    this.chosen = true;
    this.save();
    return changed;
  }

  setEnabled(on) {
    if (this.enabled === Boolean(on)) return;
    this.enabled = Boolean(on);
    this.save();
  }

  /** Everything the window shows. */
  state() {
    return {
      provider: this.provider,
      label: labelOf(this.provider),
      description: describe(this.provider),
      main: CHOICES[this.provider][0],
      choices: [...OFFERED, ...(OFFERED.includes(this.provider) ? [] : [this.provider])]
        .map(id => ({ id, label: labelOf(id) }))
    };
  }
}

// ==========================================================================
// Test DoH: one real lookup sent to each provider of the choice (RFC 8484)
// ==========================================================================
const TEST_NAME = 'example.com';
const TEST_TIMEOUT_MS = 5000;

/** A DNS question for the IPv4 address of `name`. */
function buildQuery(name) {
  const header = Buffer.from([0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0]); // id 0, recursion wanted, 1 question
  const labels = name.split('.').map(label => Buffer.concat([Buffer.from([label.length]), Buffer.from(label, 'ascii')]));
  return Buffer.concat([header, ...labels, Buffer.from([0, 0, 1, 0, 1])]); // type A, class IN
}

/** The byte after a name in a DNS message. A pointer to an earlier name is 2 bytes. */
function skipName(message, at) {
  while (at < message.length) {
    const length = message[at];
    if (length === 0) return at + 1;
    if ((length & 0xc0) === 0xc0) return at + 2;
    at += length + 1;
  }
  throw new Error('the answer was cut short');
}

/** The IPv4 addresses in a DNS answer. Throws when it is not a usable answer. */
function readAnswer(message) {
  if (message.length < 12 || !(message[2] & 0x80)) throw new Error('the reply was not a DNS answer');
  const code = message[3] & 0x0f;
  if (code !== 0) throw new Error(`it answered with DNS error ${code}`);
  let at = 12;
  for (let q = message.readUInt16BE(4); q > 0; q--) at = skipName(message, at) + 4;
  const addresses = [];
  for (let a = message.readUInt16BE(6); a > 0; a--) {
    at = skipName(message, at);
    if (at + 10 > message.length) throw new Error('the answer was cut short');
    const type = message.readUInt16BE(at);
    const length = message.readUInt16BE(at + 8);
    at += 10;
    if (at + length > message.length) throw new Error('the answer was cut short');
    if (type === 1 && length === 4) addresses.push([...message.subarray(at, at + 4)].join('.'));
    at += length;
  }
  if (!addresses.length) throw new Error('the answer had no address in it');
  return addresses;
}

async function askServer(server, fetchIt, timeoutMs) {
  const started = Date.now();
  const response = await fetchIt(`${server}?dns=${buildQuery(TEST_NAME).toString('base64url')}`, {
    headers: { accept: 'application/dns-message' },
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`HTTP status ${response.status}`);
  const addresses = readAnswer(Buffer.from(await response.arrayBuffer()));
  return { addresses, ms: Date.now() - started };
}

/**
 * Asks each provider in a choice, trying its second address if the first does not
 * answer. Returns, for each: { name, answered, server, ms, addresses } or
 * { name, answered: false, tried: [{ server, reason }] }.
 */
async function checkChoice(id, { fetchIt, timeoutMs = TEST_TIMEOUT_MS }) {
  const providers = CHOICES[isChoice(id) ? id : DEFAULT_CHOICE].map(key => PROVIDERS[key]);
  return Promise.all(providers.map(async ({ name, servers }) => {
    const tried = [];
    for (const url of servers) {
      const server = new URL(url).hostname;
      try {
        return { name, answered: true, server, ...await askServer(url, fetchIt, timeoutMs) };
      } catch (err) {
        tried.push({ server, reason: err.name === 'TimeoutError' ? 'no answer in time' : err.message });
      }
    }
    return { name, answered: false, tried };
  }));
}

/** The result in words, one line each. */
function checkReport({ results, enabled, ownLookup }) {
  const lines = results.map(r => r.answered
    ? `✓ ${r.name} answered from ${r.server} in ${r.ms} ms: ${TEST_NAME} is ${r.addresses.join(', ')}`
    : `✗ ${r.name} did not answer (${r.tried.map(t => `${t.server}: ${t.reason}`).join('; ')})`);
  if (!enabled) {
    lines.push('DNS-over-HTTPS is switched off, so the browser is using your system’s DNS, not these providers.');
  } else if (ownLookup) {
    // Secure mode never falls back, so a lookup that works went through DNS-over-HTTPS.
    // Chromium does not say which provider of a pair answered it.
    lines.push('✓ The browser’s own lookup worked over DNS-over-HTTPS.');
  } else {
    lines.push('✗ The browser’s own lookup failed, so pages may not load.');
  }
  return lines;
}

/** The options for app.configureHostResolver. */
function resolverConfig({ enabled, provider }) {
  return enabled
    // "secure" never falls back to unencrypted DNS
    ? { enableBuiltInResolver: true, secureDnsMode: 'secure', secureDnsServers: serversFor(provider) }
    : { enableBuiltInResolver: false, secureDnsMode: 'off', secureDnsServers: [] };
}

module.exports = {
  DnsSettings, resolverConfig, serversFor, describe, unreachableMessage, labelOf,
  buildQuery, readAnswer, checkChoice, checkReport,
  PROVIDERS, CHOICES, OFFERED, DEFAULT_CHOICE
};
