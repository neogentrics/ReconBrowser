import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { tableFile, separatorOf, parse, tablePage, MOST_ROWS } = require('../src/main/table-page.js');
const { pageHandler, ORIGIN } = require('../src/main/app-pages.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-table-'));
const write = (name, text) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return pathToFileURL(file).href;
};

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('only CSV and TSV files on this computer are tables', () => {
  assert.ok(tableFile(write('a.CSV', 'x')));
  assert.ok(tableFile(write('a.tsv', 'x')));
  assert.strictEqual(tableFile(write('a.txt', 'x')), null);
  assert.strictEqual(tableFile('https://example.com/a.csv'), null);
  assert.strictEqual(tableFile('not an address'), null);
});

test('quoted cells keep separators, quotes and line breaks', () => {
  assert.deepStrictEqual(parse('a,b\r\n"c,d","say ""hi""\nagain"\r\n', ','), [['a', 'b'], ['c,d', 'say "hi"\nagain']]);
  assert.deepStrictEqual(parse('a,', ','), [['a', '']]);
});

test('semicolon and tab files are read as such', () => {
  assert.strictEqual(separatorOf('a;b;c\n1;2;3\n', 'x.csv'), ';');
  assert.strictEqual(separatorOf('a,b\n', 'x.csv'), ',');
  assert.strictEqual(separatorOf('"a;b;c",d\n', 'x.csv'), ',');
  assert.strictEqual(separatorOf('a,b\n', 'x.tsv'), '\t');
});

test('what is in the file is shown as text, never as markup', () => {
  const { status, html } = tablePage(write('<bad>.csv'.replace(/[<>]/g, ''), 'name\n<img src=x onerror=alert(1)>\n'));
  assert.strictEqual(status, 200);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!html.includes('<img'));
});

test('a long file is cut, and says so', () => {
  const { html } = tablePage(write('long.csv', 'n\n'.repeat(MOST_ROWS + 50)));
  assert.ok(html.includes(`Showing the first ${MOST_ROWS} rows`));
  assert.strictEqual(html.split('<tr>').length - 1, MOST_ROWS);
});

test('a file that has gone says so', () => {
  const { status, html } = tablePage(pathToFileURL(path.join(dir, 'gone.csv')).href);
  assert.strictEqual(status, 404);
  assert.ok(html.includes('could not be read'));
});

test('a tab’s page server shows the table, and runs nothing from it', async () => {
  const handle = pageHandler({});
  const address = `${ORIGIN}/table?file=${encodeURIComponent(write('s.csv', 'a,b\n1,2\n'))}`;
  const response = await handle(new Request(address));
  assert.strictEqual(response.status, 200);
  assert.match(response.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(await response.text(), /<td>1<\/td><td>2<\/td>/);
});
