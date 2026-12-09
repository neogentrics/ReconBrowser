'use strict';

/**
 * Reader View shows an article inside the browser window, which has its own
 * connection settings. For a tab whose proxy differs from the window's, the
 * pictures are fetched here through the tab's own session instead.
 * Has no Electron import: the sessions are passed in.
 */

const PROBES = ['http://proxy-check.invalid/', 'https://proxy-check.invalid/'];
const LIMITS = { count: 60, each: 5_000_000, total: 25_000_000, timeout: 15_000, atOnce: 6 };
const IMAGE_TYPE = /^image\/[a-z0-9.+-]+$/;

/** True unless the tab certainly connects the same way the window does. */
async function proxyDiffers(tabSession, windowSession) {
  try {
    for (const probe of PROBES) {
      if (await tabSession.resolveProxy(probe) !== await windowSession.resolveProxy(probe)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

async function fetchPicture(tabSession, address, room, timeout) {
  const url = new URL(address);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const response = await tabSession.fetch(url.href, { signal: AbortSignal.timeout(timeout) });
  const type = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!response.ok || !IMAGE_TYPE.test(type) || Number(response.headers.get('content-length') || 0) > room) {
    response.body?.cancel().catch(() => {});
    return null;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > room) return null; // leaving the loop stops the download
    chunks.push(chunk);
  }
  return { size, data: `data:${type};base64,${Buffer.concat(chunks).toString('base64')}` };
}

/** { address: data: URL } for those that could be fetched through the tab. */
async function loadPictures(tabSession, addresses, limits = LIMITS) {
  const queue = [...new Set((Array.isArray(addresses) ? addresses : []).filter(a => typeof a === 'string'))].slice(0, limits.count);
  const found = {};
  let used = 0;
  const worker = async () => {
    for (let address = queue.shift(); address !== undefined; address = queue.shift()) {
      try {
        const picture = await fetchPicture(tabSession, address, Math.min(limits.each, limits.total - used), limits.timeout);
        if (picture && used + picture.size <= limits.total) {
          used += picture.size;
          found[address] = picture.data;
        }
      } catch {
        // A picture that can't be fetched through the tab is left out. Never fetched another way.
      }
    }
  };
  await Promise.all(Array.from({ length: limits.atOnce }, worker));
  return found;
}

/**
 * What Reader View may do for a tab: `proxied: false` means load as usual.
 * Anything unexpected counts as proxied, so nothing is loaded directly by mistake.
 * `ownRules` marks a session with request rules the window doesn't have (the
 * Claude container refuses local addresses): its pictures go through it too.
 */
async function readerPictures({ contents, ownerId, windowSession, addresses, ownRules = () => false }) {
  if (!contents || contents.isDestroyed() || contents.hostWebContents?.id !== ownerId) return { proxied: true, pictures: {} };
  if (!ownRules(contents.session) && !await proxyDiffers(contents.session, windowSession)) return { proxied: false, pictures: {} };
  return { proxied: true, pictures: await loadPictures(contents.session, addresses) };
}

module.exports = { readerPictures, loadPictures, proxyDiffers, LIMITS };
