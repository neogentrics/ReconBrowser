'use strict';

/**
 * The browser's own pages have their own address type, recon-app://, and are not
 * loaded as local files. Only the files listed here are served. Has no Electron
 * import, so it can be tested with plain objects.
 */

const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { tablePage } = require('./table-page');

const SCHEME = 'recon-app';
const HOST = 'app';
const ORIGIN = `${SCHEME}://${HOST}`;
const WINDOW_PAGE = `${ORIGIN}/renderer/index.html`;
// An empty page, used to move stored settings across (see storage-move.js)
const BLANK_PAGE = `${ORIGIN}/blank`;

/** Passed to protocol.registerSchemesAsPrivileged before the app is ready. */
const SCHEME_PRIVILEGES = { scheme: SCHEME, privileges: { standard: true, secure: true, stream: true } };

const APP_ROOT = path.join(__dirname, '..', '..');
// What a tab may load. The browser window may load these and its own files.
const TAB_PAGES = ['startpage.html', 'ephemeral-startpage.html', 'startpage.css', 'theme-map.css', 'history.html', 'gemini-viewer.html', 'downloads.html'];
// The shared theme files a tab's pages load: the theme itself, and the newer looks that dress the start page's cards
const SHARED_STYLES = '/renderer/shared/theme/theme.css';
const TAB_LOOK_STYLES = ['crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon', 'shape'].map(name => `/renderer/shared/theme/${name}.css`);
// The tin foil Holographic is drawn on (recon-theme 0.12.0)
const TAB_LOOK_PICTURES = ['/renderer/shared/theme/foil.svg'];
// The browser window also loads the shared Crystal look and buttons (recon-theme 0.5.0).
const WINDOW_SHARED_STYLES = ['/renderer/shared/theme/metallic.css', '/renderer/shared/theme/glass.css', '/renderer/shared/theme/crystal.css', '/renderer/shared/theme/neon.css', '/renderer/shared/theme/matte.css', '/renderer/shared/theme/retro.css', '/renderer/shared/theme/holographic.css', '/renderer/shared/theme/carbon.css', '/renderer/shared/theme/buttons.css', '/renderer/shared/theme/backdrop.css', '/renderer/shared/theme/shape.css', '/renderer/shared/theme/shell.css', '/renderer/shared/theme/picker.css', '/renderer/shared/theme/fonts.css'];
// The picker and the code that keeps the fonts a person adds (recon-theme 0.7.0): the window only
const WINDOW_SHARED_SCRIPTS = ['/renderer/shared/theme/picker.js', '/renderer/shared/theme/fonts-user.js'];
// A family's own folder: its stylesheet and its font files, by plain names; the licence text stays in the folder and is not served
const FONT_FILE = /^\/renderer\/shared\/theme\/fonts\/[a-z0-9-]+\/[A-Za-z0-9][\w.-]*\.(?:css|woff2)$/;

// The shared update card (recon-core update-notice). Its code is plain DOM written as a Node module, so it is
// served wrapped, and the window finds it as ReconUpdateNotice. The What's new window (recon-core whats-new) is a
// plain script that sets RTWhatsNew, served as it is.
const CORE_FILES = {
  '/renderer/core/update-notice.js': ['src', 'main', 'core', 'update-notice', 'update-notice.js'],
  '/renderer/core/update-notice.css': ['src', 'main', 'core', 'update-notice', 'update-notice.css'],
  '/renderer/core/whats-new.js': ['src', 'main', 'core', 'whats-new', 'whats-new.js'],
  '/renderer/core/whats-new.css': ['src', 'main', 'core', 'whats-new', 'whats-new.css']
};
const wrapCore = (text) => `(function () {\nvar module = { exports: {} };\n${text}\n;window.ReconUpdateNotice = module.exports;\n})();\n`;

const PAGE_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml'
};
const SOUND_TYPES = {
  '.aac': 'audio/aac', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wav': 'audio/wav', '.webm': 'audio/webm'
};

const isAppAddress = (address) => String(address || '').toLowerCase().startsWith(`${SCHEME}:`);

/** The file behind an address, or null. Nothing outside the list can be named. */
function pageFile(pathname, { forWindow, root = APP_ROOT }) {
  if (forWindow && pathname === '/build/icon.png') return path.join(root, 'build', 'icon.png');
  if (forWindow && CORE_FILES[pathname]) return path.join(root, ...CORE_FILES[pathname]);
  if (forWindow && FONT_FILE.test(pathname) && !pathname.includes('..')) return path.join(root, 'src', ...pathname.slice(1).split('/'));
  if (pathname === SHARED_STYLES || TAB_LOOK_STYLES.includes(pathname) || TAB_LOOK_PICTURES.includes(pathname) || (forWindow && (WINDOW_SHARED_STYLES.includes(pathname) || WINDOW_SHARED_SCRIPTS.includes(pathname)))) return path.join(root, 'src', ...pathname.slice(1).split('/'));
  const name = /^\/renderer\/([a-z0-9-]+\.(?:html|js|css))$/.exec(pathname)?.[1];
  if (!name || (!forWindow && !TAB_PAGES.includes(name))) return null;
  return path.join(root, 'src', 'renderer', name);
}

/**
 * The saved audio clip with this id, if it is still a file in the clips folder.
 * Only the catalog's file name is used, so an entry cannot point anywhere else.
 */
function clipFile(id, clips) {
  const clip = (clips?.getSavedClips() || []).find(item => item.id === id);
  if (!clip) return null;
  const name = String(clip.filename || clip.filePath || '').split(/[\\/]/).pop();
  return name && name !== '.' && name !== '..' ? path.join(clips.clipsDir, name) : null;
}

const HEADERS = {
  'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY'
};

const answer = (status, body = null, headers = {}) => new Response(body, { status, headers: { ...HEADERS, ...headers } });

/** `bytes=a-b`, `bytes=a-` or `bytes=-n` within a file of `size` bytes. */
function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end && start < size ? { start, end } : { start: -1, end: -1 };
}

/** A sound file, whole or in part, so that the player can jump within it. */
function soundAnswer(file, rangeHeader) {
  let size;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return answer(404);
    size = stat.size;
  } catch {
    return answer(404);
  }
  const type = SOUND_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes' };
  const range = byteRange(rangeHeader, size);
  if (range && range.start < 0) return answer(416, null, { 'Content-Range': `bytes */${size}` });
  const { start, end } = range || { start: 0, end: size - 1 };
  headers['Content-Length'] = String(Math.max(0, end - start + 1));
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  const body = size ? Readable.toWeb(fs.createReadStream(file, { start, end })) : null;
  return answer(range ? 206 : 200, body, headers);
}

/**
 * The handler for one session. `forWindow` is true only for the session of the
 * browser window; `clips` is the audio library, which only the window may play.
 */
function pageHandler({ forWindow = false, clips = null, received = null, root = APP_ROOT } = {}) {
  return async (request) => {
    if (request.method !== 'GET') return answer(405);
    let url;
    try {
      url = new URL(request.url);
    } catch {
      return answer(400);
    }
    if (url.protocol !== `${SCHEME}:` || url.host !== HOST) return answer(404);

    if (forWindow && url.pathname === '/blank') {
      return answer(200, '<!doctype html><meta charset="utf-8"><title>Recon Browser</title>', { 'Content-Type': PAGE_TYPES['.html'] });
    }

    const clipId = forWindow && /^\/clips\/([A-Za-z0-9_-]+)$/.exec(url.pathname)?.[1];
    if (clipId) {
      const file = clipFile(clipId, clips);
      return file ? soundAnswer(file, request.headers.get('range')) : answer(404);
    }

    // A document another app sent over App Link: the page, and the copy a person may save. Text only.
    const sent = /^\/received\/([a-f0-9]+)(\/file)?$/.exec(url.pathname);
    if (sent) {
      if (!sent[2]) {
        const { status, html } = received?.page(sent[1]) || { status: 404, html: '' };
        return answer(status, html, { 'Content-Type': PAGE_TYPES['.html'], 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
      }
      const doc = received?.get(sent[1]);
      return doc ? answer(200, doc.text, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(doc.name)}`
      }) : answer(404);
    }

    // A CSV or TSV file from this computer, as a table. The page holds text only and may run nothing.
    if (url.pathname === '/table') {
      const { status, html } = tablePage(url.searchParams.get('file'));
      return answer(status, html, { 'Content-Type': PAGE_TYPES['.html'], 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
    }

    const file = pageFile(url.pathname, { forWindow, root });
    if (!file) return answer(404);
    try {
      // Reading with fs works inside the packaged app file
      const bytes = await fs.promises.readFile(file);
      const body = url.pathname === '/renderer/core/update-notice.js' ? wrapCore(bytes.toString('utf8')) : bytes;
      return answer(200, body, { 'Content-Type': PAGE_TYPES[path.extname(file)] });
    } catch {
      return answer(404);
    }
  };
}

/**
 * A website must not send a tab, or a frame, to the browser's own pages. Only
 * these pages may. Addresses the browser itself loads do not pass through here.
 */
function guardAppPages(contents) {
  contents.on('will-frame-navigate', (details) => {
    if (isAppAddress(details.url) && !isAppAddress(details.initiator?.url)) details.preventDefault();
  });
  contents.on('will-redirect', (details) => {
    if (isAppAddress(details.url)) details.preventDefault();
  });
}

module.exports = {
  SCHEME, ORIGIN, WINDOW_PAGE, BLANK_PAGE, SCHEME_PRIVILEGES, TAB_PAGES,
  isAppAddress, pageFile, clipFile, byteRange, pageHandler, guardAppPages
};
