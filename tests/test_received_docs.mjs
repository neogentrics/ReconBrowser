import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ReceivedDocs, readSent, MOST_KEPT } = require('../src/main/received-docs');
const { pageHandler } = require('../src/main/app-pages');

const get = (handler, address) => handler(new Request(`recon-app://app${address}`));

test('a sent document is shown as text only, and saved only when asked', async () => {
  const received = new ReceivedDocs();
  const id = received.add({ from: 'RT <Reader>', name: 'No"tes.md', text: '# Hi\n<script>alert(1)</script>\n' });
  const handler = pageHandler({ received });

  const page = await get(handler, `/received/${id}`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /^default-src 'none'/);
  const html = await page.text();
  assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>'), 'the text is not run');
  assert.ok(html.includes('Sent by RT &lt;Reader&gt;'));
  assert.ok(html.includes(`href="/received/${id}/file"`));

  const file = await get(handler, `/received/${id}/file`);
  assert.match(file.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''No%22tes\.md$/);
  assert.equal(await file.text(), '# Hi\n<script>alert(1)</script>\n');
});

test('an unknown document says so, and only so many are kept', async () => {
  const received = new ReceivedDocs();
  const handler = pageHandler({ received });
  const first = received.add({ from: 'a', name: 'first.md', text: '1' });
  for (let i = 0; i < MOST_KEPT; i++) received.add({ from: 'a', name: `${i}.md`, text: 'x' });
  assert.equal((await get(handler, `/received/${first}`)).status, 404);
  assert.equal((await get(handler, `/received/${first}/file`)).status, 404);
  assert.equal((await get(pageHandler(), '/received/abc')).status, 404);
});

test('a file named by another app is read only if it is a text file on this computer', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-sent-'));
  const note = path.join(folder, 'note.md');
  fs.writeFileSync(note, '\uFEFFhello');
  fs.writeFileSync(path.join(folder, 'secret.key'), 'no');
  assert.deepEqual(readSent(note), { name: 'note.md', text: 'hello' });
  for (const bad of ['note.md', path.join(folder, 'secret.key'), path.join(folder, 'missing.md'), folder, '\\\\server\\share\\a.md', '//server/share/a.md', 7]) {
    assert.equal(readSent(bad), null, String(bad));
  }
  fs.rmSync(folder, { recursive: true, force: true });
});

test('a sent document is left out of history and of the tabs kept for next time', () => {
  const HistoryManager = require('../src/main/history').HistoryManager || require('../src/main/history');
  const kept = HistoryManager.prototype.keptAddress.call({ settings: { exceptions: [], searches: true } }, 'recon-app://app/received/abc');
  assert.equal(kept, null);
});
