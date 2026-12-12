# Signing in to Google

Google blocks sign-in from browsers it cannot trust, and shows "This browser or app may not be secure" on the email step. Its published rules for browsers
(<https://developers.googleblog.com/en/guidance-to-developers-affected-by-our-effort-to-block-less-secure-browsers-and-applications/>) say the browser must
name itself clearly in the User-Agent on `accounts.google.com`, must not use another browser's User-Agent there, must not rewrite headers or proxy traffic,
and must not offer automation.

## What Recon Browser does

- Everywhere except Google sign-in, tabs send the plain Chrome user agent (issue #10): no `Electron` or app tokens.
- On `accounts.google.com` over https, a tab sends the Chrome user agent plus ` ReconBrowser/<version>`, in the request and in
  `navigator.userAgent`, and sends **no client hints** (no `sec-ch-ua`, and `navigator.userAgentData` has no brands). Firefox sends none either.
  Chromium's own hints name "Chromium" and "Not A Brand" but not this app, and with them the token alone was still refused.
- It does this per tab, through the tab's debugger (`Emulation.setUserAgentOverride`, in `followHost` in `src/main/user-agent.js`),
  and removes it when the tab goes anywhere else, so every other site gets the plain Chrome user agent with its normal hints.
- It fakes nothing: no `window.chrome` objects, no "Google Chrome" brand, no header rewriting.

## How it was measured

One built Windows app, a made-up address typed into Google's email box, the result read from the page. Before the fix: "This browser or
app may not be secure". With the token alone (hints left in): the same. With the token and no hints: "Couldn't find this account", which
means Google accepted the browser.

**A tester must use a fixed debugging port.** The same fixed build was refused when launched with `--remote-debugging-port=0` and
accepted with a fixed port (`--remote-debugging-port=9400`, say). Google appears to react to that flag, so `npm run check:google-signin`
picks a fixed port, and any hand test through the debugging port should too. A person's own browser has neither flag.

## What it cannot promise

Google also says it does not allow sign-in from embedded frameworks such as CEF, and it does not mention Electron by name. It may change its checks at any time.
`npm run check:google-signin` (by hand, one run, never in CI) loads the sign-in page with a made-up address and prints `ok`, `BLOCKED` or `CHALLENGED`.
A CAPTCHA means Google has seen too many visits from one address: stop and try later.

## If Google blocks us again

**How we notice.** Someone reports "This browser or app may not be secure", or we run `npm run check:google-signin` before a release (one run; a CAPTCHA means stop and wait).
Later, a button in Settings > About may run the same check on request. It never runs in the background and never against Google without the person pressing it.

**What to try, in order.** Stop at the first that works, and record the result in this file.
1. Re-read Google's current rules (link above) and the sign-in help page <https://support.google.com/accounts/answer/7675428>. They may have changed what they ask.
2. Run the check with the user agent variants Google's rules allow: the app token in a different place or spelled differently, with and without the brand hints.
3. Move to a newer Electron (a newer Chromium). Google keys on Chromium's version and its hint brands, and old ones age out.
4. Use a different web view for Google sign-in only. On Windows that is WebView2 (the Edge engine the owner's small C# browser uses). It is a larger change, so it is the long-term option, not the first.
5. Last, tell the person plainly (below) and give them a way round.

**Never.** Fake `window.chrome`, claim to be Google Chrome, rewrite headers in transit, or script the sign-in. That is what Google blocks, and it would put the person's own Google accounts at risk.

**What the person sees when sign-in is blocked.** Google's own error shows inside the tab. Recon Browser should add one plain line under it, not hide it:
"Google is not letting this browser sign you in right now. Your other sites still work. You can sign in to this account in another browser, then use Recon Browser's account link where the site offers one, or try again after the next Recon Browser update."
