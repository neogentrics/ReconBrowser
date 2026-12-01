'use strict';

/**
 * Bookmarks, bookmark folders and settings live in the browser window's storage,
 * which belongs to the address of the window's page. That address changed from a
 * local file to recon-app://, so they are copied across before the first window
 * opens. The old copy is left exactly as it was.
 *
 * The copy ends with a note in the new storage. Only when a later start finds
 * that note, which shows the copy reached the disk, is the move recorded as
 * finished. Until then a start without the note copies again.
 */

const fs = require('fs');
const path = require('path');

const NOTE_KEY = 'recon_storage_moved';
const MARKER_FILE = 'window-storage.json';
const FOLDER = 'storage-move';
const LIMIT_MS = 30000;

/**
 * `openNew()` resolves to the new storage: `{ read(), write(entries), flush(), close() }`.
 * `readOld()` resolves to the old storage as `[key, value]` pairs.
 */
async function moveWindowStorage({ userData, openNew, readOld }) {
  const marker = path.join(userData, MARKER_FILE);
  if (fs.existsSync(marker)) return { state: 'finished' };

  const target = await openNew();
  try {
    if (new Map(await target.read()).has(NOTE_KEY)) {
      fs.writeFileSync(marker, JSON.stringify({ confirmed: new Date().toISOString() }));
      return { state: 'confirmed' };
    }
    const old = (await readOld()).filter(([key]) => key !== NOTE_KEY);
    // The note goes last: if it is there, everything before it is too
    await target.write([...old, [NOTE_KEY, new Date().toISOString()]]);
    const now = new Map(await target.read());
    const missing = old.filter(([key, value]) => now.get(key) !== value);
    if (missing.length) throw new Error(`${missing.length} of ${old.length} stored items did not arrive`);
    await target.flush();
    return { state: 'copied', items: old.length };
  } finally {
    await target.close();
  }
}

function within(work, what) {
  let timer;
  return Promise.race([
    work,
    new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`${what} took too long`)), LIMIT_MS); })
  ]).finally(() => clearTimeout(timer));
}

/** A hidden window that shows one of our own empty pages and nothing else. */
function hiddenWindow(BrowserWindow, extra = {}) {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, ...extra }
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return win;
}

/** The two ends of the move, in the app. */
function electronStorage({ BrowserWindow, session, userData, blankPage }) {
  return {
    async readOld() {
      const folder = path.join(userData, FOLDER);
      const blank = path.join(folder, 'blank.html');
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(blank, '<!doctype html><meta charset="utf-8"><title>Recon Browser</title>');
      // Local files are no longer allowed any storage, so this one window, which
      // only ever shows the empty page written above, has web security off to
      // reach what earlier versions stored.
      const win = hiddenWindow(BrowserWindow, { webSecurity: false });
      try {
        await within(win.loadFile(blank), 'Opening the old settings');
        return await within(win.webContents.executeJavaScript('Object.entries(localStorage)'), 'Reading the old settings');
      } finally {
        win.destroy();
        fs.rmSync(folder, { recursive: true, force: true });
      }
    },

    async openNew() {
      const win = hiddenWindow(BrowserWindow);
      await within(win.loadURL(blankPage), 'Opening the new settings');
      const run = (code) => within(win.webContents.executeJavaScript(code), 'Writing the new settings');
      return {
        read: () => run('Object.entries(localStorage)'),
        write: (entries) => run(`for (const [key, value] of ${JSON.stringify(entries)}) localStorage.setItem(key, value); true`),
        flush: async () => {
          session.defaultSession.flushStorageData();
        },
        close: async () => win.destroy()
      };
    }
  };
}

module.exports = { moveWindowStorage, electronStorage, NOTE_KEY, MARKER_FILE };
