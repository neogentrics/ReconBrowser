// Does Google let this build sign in? Loads Google's sign-in page in a tab, types a MADE-UP
// address and presses Next, then reads what Google says. It never types a real address or any
// password, and never signs in to anything.
//
//   RESULT  Google says                                              Exit
//   ok      "Couldn't find this account": the browser is accepted     0
//   BLOCKED "This browser or app may not be secure"                   1
//   CHALLENGED a CAPTCHA: Google wants proof of a person; try later  2
//   UNKNOWN anything else (the page text is printed)                  2
//
// Run it by hand, rarely: every run is a request to Google, and a few close together bring a
// CAPTCHA. It is not part of `npm test` or CI. Needs a packaged build (or RB_APP):
//   npx electron-builder --dir --publish never && npm run check:google-signin
import { findApp, start, tempFolder, until, wait } from '../packaged/app.mjs';

const app = findApp();
const browser = start(app, { userData: tempFolder('profile') });
let code = 2;
try {
  const run = await browser.window();
  const inTab = (script) => run(`tabs.get(activeTabId).webviewEl.executeJavaScript(${JSON.stringify(script)})`).catch(() => null);
  await run(`(() => { const o = document.getElementById('omnibar'); o.focus(); o.value = 'https://accounts.google.com/signin/v2/identifier?hl=en'; o.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })(), true`);
  await until('Google’s email box', () => inTab(`!!document.querySelector('#identifierId')`), 45000);
  const made = `recon.browser.check.${Math.random().toString(36).slice(2, 10)}@gmail.com`;
  await inTab(`(() => { const i = document.querySelector('#identifierId'); i.focus(); i.value = ${JSON.stringify(made)}; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#identifierNext button, #identifierNext').click(); })(), true`);
  let text = '';
  const verdict = () => {
    if (/may not be secure/i.test(text)) return 'BLOCKED';
    if (/find this account|find your google account/i.test(text)) return 'ok';
    if (/type the text you hear or see|captcha/i.test(text)) return 'CHALLENGED';
    return null;
  };
  for (let i = 0; i < 30 && !verdict(); i += 1) { await wait(1000); text = (await inTab(`document.body.innerText.slice(0, 600)`)) || ''; }
  const result = verdict() || 'UNKNOWN';
  code = { ok: 0, BLOCKED: 1 }[result] ?? 2;
  console.log(`${result}  ${result === 'UNKNOWN' ? text.replace(/\s+/g, ' ') : ''}`.trim());
  await browser.quit(run);
} catch (err) {
  console.error(err.message);
  browser.kill();
}
process.exit(code);
