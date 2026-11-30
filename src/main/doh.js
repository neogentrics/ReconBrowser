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

// The only choices offered. In a pair the first named is the main provider.
const CHOICES = {
  cloudflare: ['cloudflare'],
  google: ['google'],
  quad9: ['quad9'],
  'cloudflare-quad9': ['cloudflare', 'quad9'],
  'cloudflare-google': ['cloudflare', 'google']
};
const DEFAULT_CHOICE = 'cloudflare-quad9';

const isChoice = (id) => Object.hasOwn(CHOICES, id);
const namesOf = (id) => CHOICES[id].map(p => PROVIDERS[p].name);

const labelOf = (id) => (CHOICES[id].length === 1 ? `${namesOf(id)[0]} only` : namesOf(id).join(' + '));

const serversFor = (id) => CHOICES[isChoice(id) ? id : DEFAULT_CHOICE].flatMap(p => PROVIDERS[p].servers);

/** What the setting says about a choice. */
function describe(id) {
  const [main, backup] = namesOf(id);
  const text = [];
  if (!backup) {
    text.push(`${main} answers every lookup. If it can’t be reached, pages don’t load.`);
    if (main === 'Quad9') text.push('Quad9 blocks known malware domains.');
  } else {
    text.push(`Not shared between them: ${main} answers every lookup.`);
    text.push(`${backup} takes over only if ${main} stops answering, and can then go on answering until you restart the browser or it stops too.`);
    text.push(`Otherwise ${backup} only gets a routine availability check, so it sees your IP address but not the sites you visit.`);
    if (backup === 'Quad9') text.push('Quad9 blocks known malware domains, but only in lookups it answers, so not while Cloudflare is answering.');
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
      choices: Object.keys(CHOICES).map(id => ({ id, label: labelOf(id) }))
    };
  }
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
  PROVIDERS, CHOICES, DEFAULT_CHOICE
};
