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
  const follow = (url) => {
    const want = needsAppToken(url);
    if (want === honest) return;
    honest = want;
    contents.setUserAgent(want ? withAppToken(cleanAgent, version) : cleanAgent);
  };
  // A tab the browser itself sends somewhere (address bar, bookmark, first load) raises
  // no will-navigate, and did-start-navigation comes after the request is made, so the
  // address is looked at on the way in too
  const loadURL = contents.loadURL.bind(contents);
  contents.loadURL = (url, options) => {
    follow(url);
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
