// Holds what a click did not ask for (#128): a new tab or window a page opens, and a page
// sending itself to another site. The page the person is on stays where it is, and the
// window says what was stopped.
//
// These sites open the advert during a real click, so "was there a click" is not enough:
// what opens has to be where the clicked link or the sent form said it would go.
// Has no Electron import, so it can be tested with plain objects.
const fs = require('fs');
const path = require('path');

const INTENT_MS = 5000; // how long a clicked link or a sent form explains what follows
const SETTLING_MS = 5000; // a page nobody has touched may pass you on this soon after loading

// Sign-in and payment services, where pages send people by script
const PROVIDERS = [
  'accounts.google.com', 'accounts.youtube.com', 'pay.google.com', 'payments.google.com',
  'appleid.apple.com', 'idmsa.apple.com', 'login.microsoftonline.com', 'login.live.com', 'login.microsoft.com',
  'account.live.com', 'okta.com', 'okta-emea.com', 'auth0.com', 'onelogin.com', 'amazoncognito.com',
  'github.com', 'gitlab.com', 'facebook.com', 'api.twitter.com', 'discord.com', 'steamcommunity.com',
  'id.twitch.tv', 'accounts.spotify.com',
  'paypal.com', 'stripe.com', 'squareup.com', 'checkout.square.site', 'adyen.com', 'adyenpayments.com',
  'braintreegateway.com', 'klarna.com', 'afterpay.com', 'clearpay.co.uk', 'affirm.com', 'shop.app',
  'pay.shopify.com', 'checkout.shopify.com', 'payments.amazon.com', 'cardinalcommerce.com', 'paddle.com'
];

const webAddress = (address) => {
  try {
    const url = new URL(address);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
};

// Without the public suffix list: the last two labels, or three under names such as co.uk
const SECOND_LEVEL = new Set(['co', 'com', 'net', 'org', 'gov', 'ac', 'edu']);
function siteOf(address) {
  const url = webAddress(address);
  if (!url) return '';
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (/^[\d.]+$/.test(host) || host.startsWith('[')) return host;
  const labels = host.split('.');
  const keep = labels.length > 2 && labels.at(-1).length === 2 && SECOND_LEVEL.has(labels.at(-2)) ? 3 : 2;
  return labels.slice(-keep).join('.');
}

function isSignInOrPayment(address) {
  const url = webAddress(address);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  if (PROVIDERS.some(p => host === p || host.endsWith('.' + p))) return true;
  // Sign-in with any other service (OAuth and SAML) says so in the address
  const has = (name) => url.searchParams.has(name);
  return (has('client_id') && has('redirect_uri')) || has('SAMLRequest');
}

/**
 * @param {object} options
 * @param {string} options.file  where the setting and the allowed sites are kept
 * @param {() => boolean} [options.shieldsOn]
 * @param {(host: string) => boolean} [options.isPaused]  Shields paused for this site
 * @param {(url: string, from: string) => boolean} [options.isListed]  on an advert list
 */
function createClickGuard({ file, shieldsOn = () => true, isPaused = () => false, isListed: onList = () => false, now = Date.now }) {
  // window.open waits for the answer, so a fault in a list must not stop one being given
  const isListed = (url, from) => {
    try {
      return onList(url, from);
    } catch (err) {
      console.warn('[Recon Shields] Advert list check failed:', err.message);
      return false;
    }
  };
  const settings = { on: true, allowed: [] };
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    settings.on = saved.on !== false;
    if (Array.isArray(saved.allowed)) settings.allowed = saved.allowed.filter(s => typeof s === 'string' && s);
  } catch {}

  function write() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(settings, null, 2), 'utf8');
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) {
      console.error('[Recon Shields] Failed to save the pop-up settings:', err.message);
    }
  }

  const pages = new Map(); // web contents id -> what was done on the page it shows
  const pageOf = (id) => pages.get(id) || pages.set(id, { touched: false, loadedAt: now(), intents: [] }).get(id);

  /** A click, key, link or form the person made: told by the page's preload. */
  function note(id, { kind, url } = {}) {
    const page = pageOf(id);
    page.touched = true;
    const site = siteOf(url);
    if ((kind !== 'link' && kind !== 'form') || !site) return;
    page.intents = page.intents.filter(i => now() - i.at < INTENT_MS);
    page.intents.push({ kind, site, at: now() });
  }

  const loaded = (id) => { pages.set(id, { touched: false, loadedAt: now(), intents: [] }); };
  const forget = (id) => { pages.delete(id); };

  // A clicked link speaks for itself over a form sent to the same place
  const asked = (id, url) => {
    const fresh = pageOf(id).intents.filter(i => i.site === siteOf(url) && now() - i.at < INTENT_MS);
    return fresh.find(i => i.kind === 'link') || fresh[0];
  };

  /** Whether the page at `from` is one to watch at all. */
  function watched(from) {
    const url = webAddress(from);
    return Boolean(url) && settings.on && shieldsOn() && !isPaused(url.hostname) &&
      !settings.allowed.includes(siteOf(from)) && !isSignInOrPayment(from);
  }

  /** May this page open a new tab or window at `url`? `sendsForm`: it carries what a form sends. */
  function mayOpen({ id, from, url, sendsForm = false }) {
    if (!watched(from) || !webAddress(url) || siteOf(url) === siteOf(from)) return true;
    const chosen = asked(id, url);
    // A link the person clicked opens even if a list names it. Anything else listed does not.
    if (chosen?.kind === 'link') return true;
    if (isListed(url, from)) return false;
    return sendsForm || Boolean(chosen) || isSignInOrPayment(url);
  }

  /** May this page take itself to `url`? `visited`: addresses already in this tab's history. */
  function mayMove({ id, from, url, visited = [] }) {
    if (!watched(from) || !webAddress(url) || siteOf(url) === siteOf(from)) return true;
    const chosen = asked(id, url);
    if (chosen?.kind === 'link') return true;
    // Going back to where a sign-in or a bank check came from
    if (visited.some(address => siteOf(address) === siteOf(url))) return true;
    if (isListed(url, from)) return false;
    if (chosen || isSignInOrPayment(url)) return true;
    const page = pageOf(id);
    return !page.touched && now() - page.loadedAt < SETTLING_MS;
  }

  return {
    note, loaded, forget, mayOpen, mayMove,
    state: () => ({ on: settings.on, allowed: [...settings.allowed] }),
    setOn(on) { settings.on = on === true; write(); },
    allow(from) {
      const site = siteOf(from);
      if (site && !settings.allowed.includes(site)) { settings.allowed.push(site); write(); }
    },
    remove(site) { settings.allowed = settings.allowed.filter(s => s !== site); write(); }
  };
}

module.exports = { createClickGuard, siteOf, isSignInOrPayment };
