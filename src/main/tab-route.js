'use strict';

/**
 * What the browser may do for a tab outside the page itself. A tab keeps to its
 * session: its container's proxy, and for a private tab, nothing kept on disk.
 * Has no Electron import: contents and sessions are passed in.
 */

/** The contents, when they are a tab of the window asking. Otherwise null. */
function tabOfWindow(contents, windowContentsId) {
  return contents && !contents.isDestroyed() && contents.hostWebContents?.id === windowContentsId ? contents : null;
}

const GEMINI_NEEDS_DIRECT = 'Gemini pages can’t go through this container’s proxy, so this one was not loaded. ' +
  'To read it, open it in a tab whose container has no proxy.';

/**
 * The Gemini viewer connects by itself and cannot use a proxy. Returns why it must
 * not connect for this tab, or null when it may. An unknown tab may not.
 */
function geminiRefusal(contents, containers) {
  if (!contents) return 'The tab asking for this page could not be found, so it was not loaded.';
  return containers.hasProxy(contents.session) ? GEMINI_NEEDS_DIRECT : null;
}

/**
 * An audio preview plays inside the browser window, over the window's own
 * connection and cache. Not for a proxied or private tab.
 */
function previewAllowed(contents, containers) {
  return Boolean(contents && contents.session.isPersistent() && !containers.hasProxy(contents.session));
}

/** Fetches through the tab's own session, so its proxy and cookies apply. */
function fetchAsTab(contents) {
  if (!contents) throw new Error('The tab this audio was found in is closed. Open the page again to save it.');
  return (url, options) => contents.session.fetch(url, options);
}

module.exports = { tabOfWindow, geminiRefusal, previewAllowed, fetchAsTab, GEMINI_NEEDS_DIRECT };
