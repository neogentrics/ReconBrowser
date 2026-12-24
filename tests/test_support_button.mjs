// About has a "Support us on Patreon" button that opens the page in a tab (issue 123)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const read = (p) => fs.readFileSync(path.join(import.meta.dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');

test('About offers Support us on Patreon, and it opens that page in a new tab', () => {
  const html = read('src/renderer/index.html');
  const about = html.slice(html.indexOf('id="panel-about"'), html.indexOf('id="about-dlg"'));
  assert.match(about, /<button id="settings-about-patreon" class="btn-secondary tb-btn"[^>]*>Support us on Patreon<\/button>/);

  const renderer = read('src/renderer/renderer.js');
  const from = renderer.indexOf("document.getElementById('settings-about-patreon')");
  const handler = renderer.slice(from, renderer.indexOf('\n});', from) + 4);
  const done = [];
  let click;
  vm.runInNewContext(handler, {
    document: { getElementById: () => ({ addEventListener: (_type, listener) => { click = listener; } }) },
    btnCloseSettingsModal: { click: () => done.push('settings closed') },
    createTab: (url, show) => done.push([url, show])
  });
  click();
  assert.deepEqual(done, ['settings closed', ['https://www.patreon.com/ReconTowersSoftware', true]]);
});
