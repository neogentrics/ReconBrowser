// The update card (recon-core update-notice): the window loads it from the shared copy, tabs do not, the old banner
// is gone, and Help keeps a Restart to Update line while an update waits.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.join(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const { pageHandler } = require('../src/main/app-pages.js');

const get = (handler, pathname) => handler({ method: 'GET', url: `recon-app://app${pathname}`, headers: new Headers() });

test('the window is served the shared card, wrapped so a page can use it; a tab is served nothing', async () => {
  const window = await get(pageHandler({ forWindow: true }), '/renderer/core/update-notice.js');
  assert.equal(window.status, 200);
  assert.match(window.headers.get('content-type'), /javascript/);
  const code = await window.text();
  const page = { };
  vm.runInNewContext(code, { window: page, globalThis: {} });
  assert.equal(typeof page.ReconUpdateNotice.createUpdateNotice, 'function');
  assert.equal(typeof page.ReconUpdateNotice.compareVersions, 'function');

  const style = await get(pageHandler({ forWindow: true }), '/renderer/core/update-notice.css');
  assert.equal(style.status, 200);
  assert.match(style.headers.get('content-type'), /css/);
  assert.match(await style.text(), /\.rt-update-notice/);

  for (const file of ['update-notice.js', 'update-notice.css']) {
    assert.equal((await get(pageHandler({ forWindow: false }), `/renderer/core/${file}`)).status, 404, `a tab may not load ${file}`);
  }
  assert.equal((await get(pageHandler({ forWindow: true }), '/renderer/core/voices.js')).status, 404, 'only the card is served from the shared code');
  assert.equal((await get(pageHandler({ forWindow: true }), '/renderer/core/../../main/index.js')).status, 404);
});

test('the window loads the card before its own code, and the old banner is gone', () => {
  const html = read('src/renderer/index.html');
  assert.ok(html.indexOf('core/update-notice.js') > 0 && html.indexOf('core/update-notice.js') < html.indexOf('src="renderer.js"'));
  assert.match(html, /<link rel="stylesheet" href="core\/update-notice\.css">/);
  assert.doesNotMatch(html, /update-banner|btn-update-action|btn-update-dismiss/);
  assert.doesNotMatch(read('src/renderer/style.css'), /\.update-banner|#btn-update-action/);
  const script = read('src/renderer/renderer.js');
  assert.doesNotMatch(script, /update-banner|btnUpdateAction|dismissedUpdate/);
  assert.match(script, /ReconUpdateNotice\.createUpdateNotice\(/);
  assert.match(script, /dotTarget: '#btn-settings-toggle'/);
  assert.ok(html.includes('id="btn-settings-toggle"'), 'the dot has a button to sit on');
  assert.match(script, /onRestart: \(\) => ipcRenderer\.send\('install-update-now'\)/);
  assert.match(script, /onDownload: \(\) => ipcRenderer\.send\('update:open-page'\)/);
});

test('Help keeps Restart to Update (version) while an update is ready, and the menu is built again when that changes', () => {
  const main = read('src/main/index.js');
  assert.match(main, /label: `Restart to Update \(\$\{updater\.status\.version\}\)`/);
  assert.match(main, /updater = new Updater\(\(status\) => \{\s*windows\.broadcast\('updater-status', status\);\s*buildMenu\(\);/);
});
