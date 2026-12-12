# Signing in to Google

Google blocks sign-in from browsers it cannot trust, and shows "This browser or app may not be secure" on the email step. Its published rules for browsers
(<https://developers.googleblog.com/en/guidance-to-developers-affected-by-our-effort-to-block-less-secure-browsers-and-applications/>) say the browser must
name itself clearly in the User-Agent on `accounts.google.com`, must not use another browser's User-Agent there, must not rewrite headers or proxy traffic,
and must not offer automation.

## What Recon Browser does

- Everywhere except Google sign-in, tabs send the plain Chrome user agent (issue #10): no `Electron` or app tokens.
- On `accounts.google.com` over https, a tab sends the same user agent plus ` ReconBrowser/<version>`, in the request and in `navigator.userAgent`.
  The tab also sends no brand hints there (`sec-ch-ua`, `navigator.userAgentData`), because Chromium's own hints name "Chromium" next to the app's name, and the
  user agent alone passes where the user agent with those hints did not. The tab moves back to normal as soon as it goes anywhere else.
  The code is `followHost` in `src/main/user-agent.js`; it uses the tab's debugger to set the agent without hints.
- Nothing is faked: no `window.chrome` objects, no client-hint brands, no header rewriting.

## What it cannot promise

Google also says it does not allow sign-in from embedded frameworks such as CEF, and it does not mention Electron by name. It may change its checks at any time.
`npm run check:google-signin` (by hand, one run, never in CI) loads the sign-in page with a made-up address and prints `ok`, `BLOCKED` or `CHALLENGED`.
A CAPTCHA means Google has seen too many visits from one address: stop and try later.
