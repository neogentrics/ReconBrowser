'use strict';

/**
 * A CSV or TSV file from this computer, shown as a table in a tab instead of
 * being downloaded again. The file is only read: nothing in it is run, and a
 * website cannot send a tab here (see guardAppPages). No Electron import.
 */

const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');

const TABLE_FILE = /\.(csv|tsv)$/i;
const MOST_BYTES = 4 * 1024 * 1024;
const MOST_ROWS = 5000;
const MOST_COLUMNS = 200;

/** The path behind a file: address of a table file, or null. */
function tableFile(address) {
  try {
    const url = new URL(address);
    if (url.protocol !== 'file:') return null;
    const file = fileURLToPath(url);
    return TABLE_FILE.test(file) ? file : null;
  } catch {
    return null;
  }
}

/** Comma, unless the first line says the file uses semicolons or tabs. */
function separatorOf(text, file) {
  if (/\.tsv$/i.test(file)) return '\t';
  const first = text.slice(0, text.indexOf('\n') + 1 || text.length).replace(/"[^"]*"/g, '');
  const count = (mark) => first.split(mark).length - 1;
  return [';', '\t'].reduce((best, mark) => (count(mark) > count(best) ? mark : best), ',');
}

/** Rows of cells. Quoted cells may hold the separator, line breaks and doubled quotes. */
function parse(text, separator, most = MOST_ROWS) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => { if (row.length < MOST_COLUMNS) row.push(cell); cell = ''; };
  const endRow = () => { endCell(); rows.push(row); row = []; };
  for (let i = 0; i < text.length && rows.length < most; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === separator) endCell();
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if ((cell !== '' || row.length) && rows.length < most) endRow();
  return rows;
}

const safe = (text) => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const STYLE = `:root{color-scheme:light dark}
body{margin:0;background:Canvas;color:CanvasText;font:13px/1.45 system-ui,sans-serif}
p{margin:12px 16px}
table{border-collapse:collapse;margin:0 16px 16px}
th,td{border:1px solid GrayText;padding:4px 10px;text-align:left;vertical-align:top;white-space:pre-wrap;max-width:480px}
th{position:sticky;top:0;background:Canvas}`;

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${safe(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`;

/** The first part of a file, and whether there is more of it. */
function readStart(file) {
  const handle = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(handle).size;
    const bytes = Buffer.alloc(Math.min(size, MOST_BYTES));
    fs.readSync(handle, bytes, 0, bytes.length, 0);
    return { text: bytes.toString('utf8').replace(/^﻿/, ''), cut: size > MOST_BYTES };
  } finally {
    fs.closeSync(handle);
  }
}

/** The page for one file: a status and the HTML. */
function tablePage(address) {
  const file = tableFile(address);
  if (!file) return { status: 404, html: page('Not a table', '<p>This address is not a CSV or TSV file.</p>') };
  const name = path.basename(file);
  let read;
  try {
    read = readStart(file);
  } catch {
    return { status: 404, html: page(name, `<p>${safe(name)} could not be read. It may have been moved or deleted.</p>`) };
  }
  const rows = parse(read.text, separatorOf(read.text, file), MOST_ROWS + 1);
  const more = read.cut || rows.length > MOST_ROWS;
  const shown = rows.slice(0, MOST_ROWS);
  if (!shown.length) return { status: 200, html: page(name, `<p>${safe(name)} is empty.</p>`) };
  const line = (cells, tag) => `<tr>${cells.map(c => `<${tag}>${safe(c)}</${tag}>`).join('')}</tr>`;
  const note = more ? `<p>Showing the first ${shown.length} rows of a larger file.</p>` : '';
  return {
    status: 200,
    html: page(name, `${note}<table aria-label="${safe(name)}"><thead>${line(shown[0], 'th')}</thead><tbody>${shown.slice(1).map(r => line(r, 'td')).join('')}</tbody></table>`)
  };
}

module.exports = { tableFile, separatorOf, parse, tablePage, MOST_ROWS };
