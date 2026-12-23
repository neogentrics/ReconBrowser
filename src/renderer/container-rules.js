// Which sites are kept for which container, and the proxy fields of the Containers page. Used by the browser window (a plain
// script, loaded before renderer.js) and by the main process.
(function (root) {
  const PROXY_TYPES = ['socks5', 'http', 'https'];

  /** "https://www.Example.com/path" or "example.com" becomes "example.com". Null for anything that is not a website. */
  function siteName(text) {
    let raw = String(text || '').trim().toLowerCase();
    if (!raw) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//.test(raw)) raw = `https://${raw}`;
    let url;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
    return /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/.test(host) ? host : null;
  }

  /** A list, or what was typed (lines, commas or spaces between), as site names without repeats. */
  function cleanSites(value) {
    const list = Array.isArray(value) ? value : String(value || '').split(/[\s,]+/);
    return [...new Set(list.map(siteName).filter(Boolean))].slice(0, 200);
  }

  /** The id of the container an address is kept for, or null. The most exact entry wins, and an entry covers its subdomains. */
  function assignedContainer(containers, address) {
    if (!/^https?:\/\//i.test(String(address || ''))) return null;
    const host = siteName(address);
    if (!host) return null;
    let best = null;
    for (const container of containers || []) {
      for (const site of container.sites || []) {
        if ((host === site || host.endsWith(`.${site}`)) && (!best || site.length > best.site.length)) best = { site, id: container.id };
      }
    }
    return best ? best.id : null;
  }

  /** A saved proxy setting as the page's fields. Anything more than one server is kept as written. */
  function parseProxy(rules) {
    const text = String(rules || '').trim();
    if (!text) return { type: 'none' };
    const one = text.match(/^(socks5|http|https):\/\/(\[[0-9a-f:.]+\]|[^\s/:;,=@[\]]+):(\d{1,5})\/?$/i);
    if (one) return { type: one[1].toLowerCase(), host: one[2], port: one[3] };
    return { type: 'other', rules: text };
  }

  /** The fields as a proxy setting. Null when they cannot make one. */
  function buildProxy({ type, host, port, rules } = {}) {
    if (type === 'none') return '';
    if (type === 'other') return String(rules || '').trim() || null;
    const name = String(host || '').trim();
    const number = Number(port);
    if (!PROXY_TYPES.includes(type) || !/^(\[[0-9a-f:.]+\]|[a-z0-9_.-]+)$/i.test(name)) return null;
    if (!Number.isInteger(number) || number < 1 || number > 65535) return null;
    return `${type}://${name}:${number}`;
  }

  const api = { siteName, cleanSites, assignedContainer, parseProxy, buildProxy };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.containerRules = api;
})(globalThis);
