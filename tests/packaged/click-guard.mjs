// Clicks and keys on a page that behaves like the sites in issue 128, in the packaged app.
// Two local names stand for two sites: 127.0.0.1 is the site, localhost the advert.
//
//   npx electron-builder --dir --publish never
//   node tests/packaged/click-guard.mjs
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';
import { root, describeApp, start, tempFolder, until, wait } from './app.mjs';

const unpacked = {
  win32: ['win-unpacked', 'Recon Browser.exe'],
  linux: ['linux-unpacked', 'recon-browser'],
  darwin: [process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'Recon Browser.app']
}[process.platform];

const seen = [];
let other = '';
const site = () => `<!doctype html><title>Site</title>
<style>body{margin:20px}button,a,input,#box{display:block;margin:10px;width:220px;height:30px;background:#ddd}</style>
<div id="box">looks like a search box</div>
<form id="search" action="/results"><input id="q" name="q"></form>
<button id="move">search the other way</button>
<a id="link" href="${other}/linked">an ordinary link</a>
<a id="blank" href="${other}/blank" target="_blank">opens a tab</a>
<button id="signin">sign in</button>
<button id="empty">empty window first</button>
<script>
box.onclick = () => window.open('${other}/advert-tab');
search.onsubmit = (e) => { e.preventDefault(); location.replace('${other}/advert-replace'); };
move.onclick = () => { location.href = '${other}/advert-href'; };
signin.onclick = () => window.open('${other}/oauth?client_id=1&redirect_uri=back', 'in', 'width=400,height=400');
empty.onclick = () => { const w = window.open('', 'w', 'width=300,height=300'); w.location = '${other}/advert-window'; };
</script>`;

const server = http.createServer((req, res) => {
  seen.push(req.url);
  res.setHeader('Content-Type', 'text/html');
  res.end(req.url === '/site' ? site() : `<!doctype html><title>${req.url}</title><p>${req.url}</p>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const origin = `http://127.0.0.1:${port}`;
other = `http://localhost:${port}`;

/** One debugging command to a page. */
function cdp(socketUrl, method, params) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(socketUrl);
    const late = setTimeout(() => method.startsWith('Input.') ? (console.log(`..   no answer to ${params.type}`), done(resolve)) : done(reject, new Error(`no answer to ${method} ${JSON.stringify(params).slice(0, 80)}`)), 5000);
    const done = (fn, value) => { clearTimeout(late); socket.close(); fn(value); };
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method, params }));
    socket.onerror = () => reject(new Error('debug socket failed'));
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id !== 1) return;
      if (message.error) done(reject, new Error(message.error.message));
      else done(resolve, message.result);
    };
  });
}

const app = describeApp(path.join(root, 'release', ...unpacked));
const browser = start(app, { userData: tempFolder('click-guard') });
let failed = false;
try {
  const run = await browser.window();
  const tabUrls = () => run('[...tabs.values()].map(t => t.url)');
  const shownUrl = () => run('tabs.get(activeTabId).webviewEl.getURL()');
  const notice = () => run(`getComputedStyle(document.getElementById('held-banner')).display === 'none' ? '' : document.getElementById('held-text').textContent`);

  const page = () => until('the test page', async () => (await browser.targets()).find(t => t.url === `${origin}/site`));
  // A page that has only just arrived may not be ready to answer yet, so it is asked again
  const inPage = (expression) => until('an answer from the page', async () => {
    const socket = (await page()).webSocketDebuggerUrl;
    const answer = await cdp(socket, 'Runtime.evaluate', { expression, returnByValue: true }).catch(() => null);
    // A question the page could not answer (its button is not there yet) is asked again too
    return answer && !answer.exceptionDetails && { value: answer.result.value };
  }).then(a => a.value);
  async function click(id, modifiers = 0) {
    const socket = (await page()).webSocketDebuggerUrl;
    const [x, y] = await inPage(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [r.x + 40, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp(socket, 'Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, modifiers });
    }
    await wait(1500);
    if (process.env.RB_TRACE) console.log('..  ', JSON.stringify({ seen, notice: await notice(), tabs: await tabUrls() }));
  }
  async function pressEnter() {
    const socket = (await page()).webSocketDebuggerUrl;
    const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
    await cdp(socket, 'Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key });
    await cdp(socket, 'Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    await wait(1500);
  }
  /** The test page again in the one tab, fresh. */
  async function reset() {
    await run(`(async () => { for (const id of [...tabs.keys()].filter(i => i !== activeTabId)) closeTab(id, { remember: false }); goInTab(tabs.get(activeTabId), 'about:blank'); })()`);
    await wait(500);
    await run(`goInTab(tabs.get(activeTabId), '${origin}/site'), true`);
    await until('the page', async () => (await inPage('document.readyState')) === 'complete');
    await wait(500);
  }
  const asked = (address) => seen.includes(address);

  const step = async (name, work) => {
    if (process.env.RB_TRACE) console.log(`..   ${name}`);
    await reset();
    if (process.env.RB_TRACE) console.log('..   reset done');
    seen.length = 0;
    await work();
    console.log(`ok   ${name}`);
  };

  await step('a click that opens an advert is held, and the page stays', async () => {
    await click('box');
    assert.equal(asked('/advert-tab'), false, 'the advert was loaded');
    assert.deepEqual(await tabUrls(), [`${origin}/site`]);
    assert.match(await notice(), /stopped a new tab to localhost/);
  });

  await step('a search that sends the page to an advert with location.replace is held', async () => {
    await inPage(`document.getElementById('q').focus()`);
    await pressEnter();
    assert.equal(asked('/advert-replace'), false, 'the advert was loaded');
    assert.equal(await shownUrl(), `${origin}/site`);
    assert.match(await notice(), /stopped this page from going to localhost/);
  });

  await step('the same with location.href, and "Open it" goes there with Back working', async () => {
    await click('move');
    assert.equal(await shownUrl(), `${origin}/site`);
    assert.match(await notice(), /stopped this page from going to localhost/);
    await run(`document.getElementById('btn-held-open').click(), true`);
    await until('the page asked for', async () => (await shownUrl()) === `${other}/advert-href`);
    assert.equal(await notice(), '');
    await run('tabs.get(activeTabId).webviewEl.goBack(), true');
    await until('the first page again', async () => (await shownUrl()) === `${origin}/site`);
  });

  await step('a window opened empty and then sent to an advert is closed', async () => {
    await click('empty');
    await until('the empty window to close', async () => (await browser.targets()).every(t => !t.url.includes('/advert-window') && t.url !== 'about:blank'));
    assert.equal(asked('/advert-window'), false, 'the advert was loaded');
  });

  await step('an ordinary link to another site is followed', async () => {
    await click('link');
    await until('the linked page', async () => (await shownUrl()) === `${other}/linked`);
    assert.equal(await notice(), '');
  });

  await step('Ctrl+click opens the link in a tab behind', async () => {
    await click('link', process.platform === 'darwin' ? 4 : 2);
    await until('the second tab', async () => (await tabUrls()).includes(`${other}/linked`));
    assert.equal(await shownUrl(), `${origin}/site`);
    assert.equal(await notice(), '');
  });

  await step('a link that opens a tab opens it', async () => {
    await click('blank');
    await until('the new tab', async () => (await tabUrls()).includes(`${other}/blank`));
  });

  await step('a sign-in window opens', async () => {
    await click('signin');
    await until('the sign-in window', () => asked('/oauth?client_id=1&redirect_uri=back'));
  });

  await step('turned off in Settings, the page does as it likes', async () => {
    await run(`document.getElementById('toggle-click-guard').click(), true`);
    await wait(300);
    await click('box');
    await until('the tab', async () => (await tabUrls()).includes(`${other}/advert-tab`));
    await run(`document.getElementById('toggle-click-guard').click(), true`);
  });

  await step('"Always allow on this site" opens it and stops asking', async () => {
    await click('box');
    assert.match(await notice(), /stopped a new tab/);
    await run(`document.getElementById('btn-held-allow').click(), true`);
    await until('the tab', async () => (await tabUrls()).includes(`${other}/advert-tab`));
    await reset();
    await click('box');
    await until('the tab again', async () => (await tabUrls()).includes(`${other}/advert-tab`));
    await run(`document.querySelector('#click-allowed-list button').click(), true`);
  });
} catch (err) {
  failed = true;
  console.error(`FAIL ${err.stack || err.message}`);
  console.error(browser.output().slice(-2000));
} finally {
  browser.kill();
  server.close();
}
console.log(failed ? '\nFAILED' : '\nAll pop-up and redirect checks passed');
process.exit(failed ? 1 : 0);
