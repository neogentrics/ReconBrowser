'use strict';

/**
 * Documents another Recon Towers app sends over App Link. Each is shown in a tab of
 * its own. It is held in memory only: nothing is written to disk until the person
 * saves it. No Electron import.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MOST_BYTES = 8 * 1024 * 1024;
const MOST_KEPT = 20;
const TEXT_FILE = /\.(md|markdown|txt|text)$/i;

const safe = (text) => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * The text of a file another app named. Only a text or Markdown file on this computer:
 * a network address (\\server\share) is refused, as asking for it would sign in there.
 */
function readSent(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || /^[\\/]{2}/.test(file) || !TEXT_FILE.test(file)) return null;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > MOST_BYTES) return null;
    return { name: path.basename(file), text: fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '') };
  } catch {
    return null;
  }
}

class ReceivedDocs {
  constructor() {
    this.docs = new Map();
  }

  /** Keeps a document and answers the id of its page. The oldest goes first when full. */
  add({ from, name, text }) {
    const id = crypto.randomBytes(16).toString('hex');
    this.docs.set(id, { from: String(from), name: String(name), text: String(text) });
    while (this.docs.size > MOST_KEPT) this.docs.delete(this.docs.keys().next().value);
    return id;
  }

  get(id) {
    return this.docs.get(id) || null;
  }

  /** The page for one document: its text, who sent it, and a way to save it. */
  page(id) {
    const doc = this.get(id);
    const title = doc ? doc.name : 'Document gone';
    const body = doc
      ? `<header><p><strong>${safe(doc.name)}</strong><br>Sent by ${safe(doc.from)}. Not saved on this computer by Recon Browser.</p><p><a href="/received/${id}/file">Save a copy</a></p></header><pre>${safe(doc.text)}</pre>`
      : '<p>This document is no longer here. Send it again from the other app.</p>';
    return {
      status: doc ? 200 : 404,
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${safe(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`
    };
  }
}

const STYLE = `:root{color-scheme:light dark}
body{margin:0;background:Canvas;color:CanvasText;font:14px/1.5 system-ui,sans-serif}
header,body>p{display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:0;padding:0 16px}
header{border-bottom:1px solid GrayText}
a{color:LinkText;border:1px solid currentColor;border-radius:6px;padding:6px 14px;text-decoration:none}
pre{margin:0;padding:16px;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.6 ui-monospace,monospace}`;

module.exports = { ReceivedDocs, readSent, MOST_BYTES, MOST_KEPT };
