'use strict';

/**
 * The user agent Electron builds names this app and Electron. Sites use those
 * tokens to treat the browser as a bot, so send what plain Chrome would.
 */
function cleanUserAgent(userAgent) {
  return String(userAgent)
    .replace(/\s(?:Electron|Recon ?Browser|recon-browser)\/\S+/gi, '')
    // Chrome itself reports only the major version
    .replace(/\bChrome\/(\d+)(?:\.\d+)+/, 'Chrome/$1.0.0.0');
}

/**
 * Google's rule for sign-in: a browser must name itself clearly in the User-Agent on
 * accounts.google.com and must not pass as another browser there. So on that host, and
 * only that host, a tab says what it is, Chrome's user agent plus this app's name.
 * https://developers.googleblog.com/en/guidance-to-developers-affected-by-our-effort-to-block-less-secure-browsers-and-applications/
 */
const HONEST_HOSTS = ['accounts.google.com'];

function needsAppToken(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && HONEST_HOSTS.includes(hostname);
  } catch {
    return false;
  }
}

function withAppToken(cleanAgent, version) {
  return `${cleanUserAgent(cleanAgent)} ReconBrowser/${version}`;
}

/**
 * Keeps one tab's user agent right for where it is going: the honest one on a sign-in
 * host, the clean one anywhere else. `contents` needs loadURL, setUserAgent and on().
 * The user agent is set before the request goes out, so the header and
 * navigator.userAgent agree. Going back or forward to a sign-in page is the one way in
 * that is caught only as it starts, so its first request can still carry the old one.
 */
function followHost(contents, { cleanAgent, version }) {
  let honest = false;
  let attached = Promise.resolve();
  const hold = (work) => { attached = attached.then(work).catch(() => {}); return attached; };
  const follow = (url) => {
    const want = needsAppToken(url);
    if (want === honest) return attached;
    honest = want;
    const agent = want ? withAppToken(cleanAgent, version) : cleanAgent;
    contents.setUserAgent(agent);
    // Chromium sends brand hints (sec-ch-ua, navigator.userAgentData) of its own that
    // Google reads next to the user agent. Say the user agent and nothing more here.
    return hold(async () => {
      const dbg = contents.debugger;
      if (want) {
        if (!dbg.isAttached()) dbg.attach('1.3');
        await dbg.sendCommand('Emulation.setUserAgentOverride', { userAgent: agent });
      } else if (dbg.isAttached()) {
        dbg.detach();
      }
    });
  };
  const loadURL = contents.loadURL.bind(contents);
  contents.loadURL = async (url, options) => {
    await follow(url);
    return loadURL(url, options);
  };
  contents.on('will-navigate', (_event, url) => follow(url));
  contents.on('will-redirect', (_event, url) => follow(url));
  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) follow(details.url);
  });
  return follow;
}

module.exports = { cleanUserAgent, needsAppToken, withAppToken, followHost, HONEST_HOSTS };
