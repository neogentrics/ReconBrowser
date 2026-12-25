# Roadmap

A short summary of where Recon Browser is and where it is going. The long, detailed plan is in
[docs/ROADMAP.md](docs/ROADMAP.md), and every release is listed in the [changelog](CHANGELOG.md).
Anything that sends data off your computer, or connects to an account, is meant to be **opt-in**.

## Released

The latest release is [v1.20.2](https://github.com/neogentrics/ReconBrowser/releases/tag/v1.20.2).

- Tabs with isolated sessions, native Shields and DNS-over-HTTPS, DuckDuckGo search
- Recon themes with Solid, Metallic, Glass and Crystal finishes
- Reader View and Read Aloud
- Encrypted password vault with opt-in autofill, bookmarks and history
- Zero-knowledge folder sync, bookmark and password import and export, offline research archives
- App Link: send research clips to RT Story Tracker and RT Markdown Reader
- Recon Spotlight (`Ctrl+K`) and named project workspaces
- Several windows with shared settings, and an update system that works like the other Recon Towers apps (1.10.1)
- Fixes: Shields in every tab, a clean user agent, offline archives, the fingerprint and WebRTC protections, a sandboxed browser window, history, aborted loads (1.10.1)
- Container proxies after a restart, folder sync and backup, filter lists, Electron 45, a DNS provider choice, and menus and first-run fixes (1.10.7)
- Right-click menus on tabs and bookmarks, empty bookmark folders, a stricter release build, browser registration in the Windows installer, and privacy fixes for private tabs and proxied containers (1.10.8)
- A look-alike address warning, blocking of known scam and malware sites with Quad9 as the main DNS provider, renaming and deleting bookmark folders, stricter loading of the app's own pages, fixes for container proxies blocked on first use and for a Shields pause carrying over to the next page, and a new app icon (1.10.9)
- The shared Recon Towers themes, 26 in all, readability fixes in every theme, and Reader View keeping to a container's proxy (1.10.10)
- Claude link: Claude and your terminal can read the tabs you share, read-only and off by default (1.11.0)
- Crystal, a fourth look beside Solid, Metallic and Glass (1.11.1)
- Signing in to Google works again: a tab on Google sign-in names itself and sends no client hints (1.11.2)
- Metallic, Glass and Crystal reach the whole browser, through the shared looks (1.11.3)
- A simpler Start page, clearer Containers page, shared read-aloud voices, readable text in every look, and fixes from testing, among them links, pop-ups, tab reordering and a start-up stall with a locked password store (1.12.0)
- Windows and tabs come back next time, closing asks before unsent text, a form or a download is lost, notes save themselves, and a Fedora package (1.13.0)
- A What’s new window after each update, and setup that stops on a Windows it does not support (1.14.0)
- Every tab reachable, tabs that move between windows, and bookmarks to the publishing sites (1.15.0)
- An optional button that fills in your details (1.16.0)
- Open File, and CSV files shown as a table; pictures, PDF, sound, video and JSON already opened in a tab (1.17.0)
- Audio Grabber fixes: previews and saved clips play, and the list keeps to the open page (1.17.2)
- Documents other Recon Towers apps send over App Link now open (1.17.3)
- Find in page, zoom and print; shortcuts that work while a page has the keyboard (1.18.0)
- Light, Dark or Auto, colour families and the redrawn looks of the shared theme (1.19.0)
- A Support us on Patreon button in About, and Settings at the shared window size (1.20.0)
- On Windows, Make Default opens Windows Settings and reports the real default browser (1.20.1)
- A right-click menu with Cut, Copy and Paste in the address bar and other text boxes (1.20.1)
- Tabs and moves to other sites that no click asked for are held, with a notice (1.20.2)

## In progress

- A review of every button and setting, to remove duplicates and anything nobody asked for

## Planned

The main job of Recon Browser is keeping your logins secure and coordinated for publishing, in a browser that is also fine for everyday use.

- Edge-style workspaces and Chrome-style tab groups
- One settings store shared by every window
- App Link parity with the other apps: an apps panel, app status, and handling the files an app sends back
- Optional Claude and Gemini AI sign-in
- The `gemini://` viewer, renamed Capsule Reader, and off unless you turn it on

## On hold

- Sending grabbed audio to RT Audio Studio (until Audio Studio exists)
- The companion rail, hidden until it is decided what it is for
- Neural local read aloud, a research canvas, home-server sync and a hardware-key vault (not scheduled)
- Native IPFS support is being removed, because nothing in the suite uses it
