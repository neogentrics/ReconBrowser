# Changelog

All notable changes to **Recon Browser** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.21.0] - 2026-12-28
### In short
- **One colour on the bars.** Each theme now keeps to its own colour across the top bars, and Storm (dark) is a plain grey.
- **A second window keeps up.** A Settings change made in one window now shows in the others.

### Changed
- Shared theme 0.14.1: one colour per theme on the bars, the Theme window sized like the other windows, and clearer hint text in empty boxes.

### Fixed
- With two windows open, the other window’s Settings still showed the old home page, tab sleep time, gateway, Capsule Reader home and companion rail choices.
- The update check says it could not check just now when GitHub is busy.
- The closed What’s New window could show over the app (shared code 0.11.2).

## [1.20.2] - 2026-12-24
### In short
- **Advert tabs and redirects are held.** A page can no longer open a tab or take you to another site when that isn’t where your click said it would go.
- **You stay on your page.** A notice says what was stopped, with Open it and Always allow on this site.

### Fixed
- With Shields on, sites could open advert tabs on a click and send your own tab to an advert (#128). New tabs and moves to another site are now held unless they match the link you clicked or the form you sent. Sign-in and payment services, Ctrl+click and “open in new tab” work as before. Turn it off under Settings > Privacy.
- Filter list rules marked `$popup` are now used.

## [1.20.1] - 2026-12-24
### In short
- **Right-click works in the address bar.** It and the browser's other text boxes now have Cut, Copy and Paste.
- **Make Default tells the truth on Windows.** It opens Windows Settings for you to choose, and Recon Browser only says it is your default when it is.

### Fixed
- Right-clicking the address bar, Find in page or any other text box of the browser's own window did nothing (#127). It now opens Undo, Redo, Cut, Copy, Paste and Select All, also from the Menu key and Shift+F10. Password boxes don't offer Cut or Copy.
- On Windows, **Make Default** said it had worked when the default browser had not changed (#56). Windows lets only you change it, so the button now opens Default apps at Recon Browser. The portable copy isn't listed there and asks you to install the Setup version.
- Uninstalling removes the unused entries the old button left behind.

## [1.20.0] - 2026-12-24

### In short

- **Support us on Patreon.** A button in About opens our Patreon page in a new tab. Nothing in the browser depends on it, and it never pops up.
- **Settings fills more of the window.** It takes its size from the browser window, as in the other Recon Towers apps.

### Added

- A "Support us on Patreon" button under Settings, About.

### Changed

- The shared Recon Towers theme is now v0.13.0. Settings has its window size, long text in it keeps to a readable column, and a computer set to ask for more contrast gets plain buttons under Neon Glow and Retro CRT.

## [1.19.0] - 2026-12-24

### In short

- **Light, Dark or Auto is its own choice.** Auto follows your computer, whatever colours you pick.
- **14 colour families.** Each has a light and a dark version. Nine themes that looked alike are gone; if you used one, the browser says once what took its place.
- **The looks are drawn again.** Metallic, Neon Glow, Retro CRT, Holographic, Carbon and Matte look quite different, and corners are round.

### Changed

- The shared Recon Towers theme is now v0.12.0. High Contrast comes in light as well as dark.
- View > Themes lists Light, Dark and Auto, then the colour families.
- A theme you saved is kept: it becomes the same colours in its light or dark version.

## [1.18.0] - 2026-12-24

### In short

- **Find in page.** Press Ctrl+F (Command+F on a Mac) to search the page you are on.
- **Zoom.** Ctrl and plus, minus or 0, or Ctrl and the mouse wheel. The address bar shows the size.
- **Print.** Ctrl+P prints the page, or saves it as a PDF where your system offers that.
- **Shortcuts work while you are reading.** Ctrl+L, Ctrl+D, Ctrl+B and the other bookmark and vault keys did nothing when the page had been clicked.

### Added

- Find in page, zoom and print, in the Edit, View and File menus too. Zoom is kept for each site.
- A pop-up window can be zoomed and printed.

### Fixed

- Shortcuts for the address bar, bookmarking, the bookmarks panel and bar, and the password vault work while the page has the keyboard. They are in the View menu too.

## [1.17.3] - 2026-12-24

### In short

- **Documents sent from your other Recon Towers apps now open.** Before, the browser said it had opened them and showed nothing.

### Fixed

- A text or Markdown document sent over App Link now opens in a new tab and the browser comes to the front. It is not saved unless you press **Save a copy**.

## [1.17.2] - 2026-12-24

### In short

- **The Audio Grabber works.** Previews and saved clips play, and the list shows only what the open page played.

### Fixed

- Audio Grabber previews and saved clips did not play: the list redrew itself over and over until no more players could be made.
- The list kept the sounds of pages you had already left, and of other tabs.
- A sound at an address with no file ending was saved as .mp3 whatever it was.
- A saved clip could not be got at outside the browser. It now has a "Show in folder" button.
- Deleting a saved clip asks first.
- Settings > Studio: turning "Auto-Sniff Media Streams" off now stops the detection.

## [1.17.1] - 2026-12-24

### In short

- **The start page wears your look.** Crystal, Neon, Matte, Retro, Holographic and Carbon now dress its cards and search box, not only the bars.

### Fixed

- The start page stayed flat under the newer looks.
- So did the box for adding a login to the vault and the two panels along the bottom (network inspector, Audio Grabber).
- The password vault’s help said “your Windows user account key” on Mac and Linux too.

## [1.17.0] - 2026-12-24

### In short

- **Open File.** File > Open File (Ctrl+O) opens a page, document, picture, sound or video from your computer in a tab.
- **CSV files open as a table.** A .csv or .tsv file on your computer is shown in a tab instead of being downloaded again.

### Added

- File > Open File (Ctrl+O) opens one or more files from this computer, each in its own tab.
- A .csv or .tsv file on this computer is shown as a table. Up to 4 MB, 5,000 rows and 200 columns are shown.

## [1.16.0] - 2026-12-24

### In short
- **Fill in my details.** An optional button fills a form's empty boxes with the details you saved. It is off until you turn it on.

### Added

- Settings > Vault has your details (name, email, address and the like) and a switch for a toolbar button that fills them into the page when you press it. Only empty boxes you can see are filled, never passwords or card numbers. They are kept on this computer, encrypted as your passwords are, and are not part of sync or backups.

## [1.15.0] - 2026-12-23

### In short
- **Reach every tab.** With many tabs open the strip scrolls and an All tabs button lists them.
- **Move tabs between windows.** Drag a tab out to its own window, or onto another one.
- **Publishing sites are bookmarked.** KDP, Lulu, IngramSpark and others are in a Publishing folder.

### Added

- With more tabs than fit, an “All tabs” button lists them.
- Bookmarks to Amazon KDP, Lulu, IngramSpark, Draft2Digital, Barnes & Noble Press, Kobo Writing Life, Google Play Books and Apple Books, in a Publishing folder. They are added once, to new and existing profiles; a site you already have bookmarked is not added again, and what you delete stays deleted.
- A tab can be dragged out to a window of its own, or onto another window’s tabs, and its menu has “Move to new window”. The page loads again where it lands, so Back history is lost. A page with text typed and not sent asks before it moves.

### Fixed

- With many tabs, the mouse wheel now scrolls the tab strip, and the tab you switch to is brought into view.
- A tab can be dragged to the empty space after the last tab, or past the edge of the strip, which scrolls.

## [1.14.0] - 2026-12-23

### In short
- **See what changed.** After an update the browser shows what is new, once. Help > What’s New opens it again.
- **Older Windows is turned away.** Setting up the browser now needs Windows 10 version 22H2 or later. A copy already installed keeps working.

### Added

- A What’s new window. The first time the browser opens after an update it lists what changed, in a few plain points with every change one press away. It does not open on a first run. Help > What’s New and Settings > About open it again.

### Changed

- The Windows installer and the portable file stop on Windows older than 10 version 22H2 (build 19045), on 32-bit Windows and on Windows Server, and say why. Nothing is written there, and a copy already installed keeps working; it is no longer offered updates, and Check for Updates says why.

### Not tried

- The refusals have been tried on a Windows build server with made-up version numbers, not on an old or 32-bit Windows computer.

## [1.13.0] - 2026-12-23

### Added

- A Fedora package (.rpm) beside the .deb. Like the .deb, it does not update itself.
- Closing asks first when something would be lost. Text you typed into a web page and have not sent: the tab, the window or quitting asks, and offers “Close anyway”. The text is never saved. A tab holding it is not put to sleep. Quitting with downloads running asks before stopping them.
- In the browser’s own forms (saved logins, bookmarks, folder names, research clips, containers), Esc and Cancel ask before throwing away what you typed.
- The switches under Settings > Sync save as you switch them.
- Your windows and tabs come back the next time you start the browser, pinned, muted and in their containers and workspaces. A tab loads when you first look at it. Settings > Interface > Tabs has “Reopen my tabs when the browser starts”, on to begin with; it keeps the addresses and titles of open tabs on this computer. Private tabs and Claude tabs are never kept, nor is anything History is set to leave out, and nothing is kept while History is off or cleared when the browser closes.

### Changed

- The Linux AppImage no longer needs libfuse2 installed by hand. It now keeps the browser sandbox on wherever the system allows it; before, opening it from the desktop menu turned the sandbox off.

### Fixed

- The updater uses a newer version of the semver library, which closes a security advisory.
- Author Desk notes save themselves. Text that had not been saved with the button was lost by hiding the panel, choosing another note or closing the window. If a note cannot be saved, the window stays open and says so.

### Not tried

- On Windows, the question asked when you sign out or shut down with something unsent is written but has not been tried.
- On Linux, signing out does not wait for the browser, so there is no question there. Notes save themselves; text typed into a web page and not sent, or into a dialog and not saved, is lost.

## [1.12.0] - 2026-12-23

### Changed

- The Containers page is rewritten in plain words, and says what containers keep apart and what they share. A proxy is now set with type, host and port, with a button that tests it. Four starter containers are offered when there are none.
- A container can keep sites: going to one of them from another tab opens it in that container. Private and Claude tabs are never moved.
- Deleting a container closes its open tabs first.
- The Start page is a way to get somewhere. Under the search box it shows the sites you visited last and most, and your bookmarks, as tiles (the visited sites are left out when History is off, and searches are never shown). The three cards with marketing wording are replaced by a plain status: whether the shields are on and how many trackers they blocked this session, and whether secure DNS is on. Each opens the privacy settings.
- The icons at the right end of the address bar, the shield counter and the Share tab button say in words what they do.
- Closing the last tab closes the window, as other browsers do (the browser quits with its last window; on a Mac it stays open with no window). Settings > Interface > Tabs has "When I close the last tab" to open a new Start page instead. Tabs you closed can still be brought back with Ctrl+Shift+T in the next window, as long as your History settings keep what you visit; ephemeral tabs are never kept.
- Updates work the same as in the other Recon Towers apps. The update message is the shared card at the bottom of the window (Restart to update, or Open the download page for a portable, .deb or Mac copy, and Later), Help has Restart to Update when one is ready, and the updater itself is the shared one. Restart to update quits the ordinary way first, and installing over a copy that is still running no longer fails.
- Interface & Layout is grouped into Home and new tab, Toolbar, Tabs and Default browser, and each switch says what it shows or hides.
- Appearance is one picker for colours, look and typeface, the same as in the other Recon Towers apps (recon-theme 0.7.0). Each look now also sits behind the Settings screen, not only the bars. Your saved colours and looks stay as they were; the typeface starts as "The theme's own".

### Added

- A small arrow beside "+" (also a right-click on "+", or holding it) opens a menu: New tab, New ephemeral tab (burns when closed), and New container tab with your containers listed by colour, plus Manage containers. Each line says what it does and shows its shortcut, and the menu works with the keyboard and a screen reader. A plain click on "+" still opens a normal tab.
- Typefaces. Appearance offers Atkinson Hyperlegible Next, Lexend and OpenDyslexic (easier to read for some people), Inter, Literata and JetBrains Mono, and you can add a font file of your own (woff2, woff, ttf or otf). Your own fonts are kept in the browser's data folder and are never sent anywhere; you are responsible for the licence of a font you add. The typeface is used for the browser's own text and Reader View.
- Read Aloud uses the same natural voices as RT Markdown Reader. Settings > Read Aloud downloads them once (about 400 MB, after asking, and they work offline), and offers the same voices and blended voices, pace, quality, warmth, breathing and a pronunciation list. Until they are downloaded, or on a page in a language they do not speak, your computer's own voice reads and says so. The voices come from the shared recon-core code, taken in at v0.7.0.
- Settings explains in plain words what Gemini and IPFS are, with something safe to try, and the Gemini viewer shows a short introduction until you close it.
- Ephemeral tabs open on their own start page, which says what is wiped when the tab closes, what is kept, and what sites and your network can still see.
- Downloads. A button appears in the toolbar while something is downloading, with its progress, and stays until you have looked at what arrived. Ctrl+J opens it at any time, and there is a Downloads tab for the full list. Choose the folder, or be asked each time, in Settings > Downloads. Files that can run programs wait for you to say Keep before the browser will open them.
- History settings: keep history or not, leave out searches or chosen sites, how long and how many pages to keep, and what to clear when you close the browser. The list of pages itself is in the History tab (Ctrl+H).

### Fixed

- Pages that set no background of their own, plain text files among them, showed black text on the dark window. They have a white background again, or a dark one when the page asks for dark.
- The Start page gives RT Markdown Reader and RT Story Tracker their full names.
- With the system’s password store locked (Linux with automatic login), the window could stay black for over a minute. The store is now only asked when something is saved in it.
- Dropping a dragged tab on another tab’s title or close button did nothing, so tabs often would not reorder.
- A link that asks for a new tab (such as “See more results” on a Bing search) now opens a tab. It opened a bare window with no address bar, Back or Shields button. A sign-in window with its own size is still a window, and its title now starts with the site it shows.
- With such a window in front, ⌘W / Ctrl+W closes it and Reload reloads it. Both acted on the tab behind it.
- A container with a proxy no longer lets WebRTC go around it when Shields are off, which could show sites this computer's own address.
- Clearing cookies or cache (from History, or on quitting) failed with an error and cleared nothing.
- About: Check for Updates shows its answer on the page (up to date, available with a download link, ready to restart, or a plain error) and when it last checked. The description no longer claims things that are not true. It lists the open-source licences, opens the full Electron and Chromium notices, and Copy Version Details includes the system and the shared theme version.
- Password Vault: the page no longer calls the encryption hardware-backed. It says what is true for your system (Windows account, Mac Keychain, or the Linux password store, with a warning when Linux has none), and exporting to CSV warns first that the file is not encrypted.
- An ephemeral tab's label no longer covers the address bar text. In a narrow window the label shows as its icon, and the bar gives the whole width to what you type.
- In the History tab, clearing the "Last 4 weeks" deleted all of your history. It now deletes only the last four weeks.
- Lists in Settings use the window's height and scroll with the page, not in a short box of their own.
- An empty bookmarks bar says what it is for, with a hint you can dismiss.
- The Gemini viewer says Connecting until it is connected, then shows what the connection was, including a warning if a server's certificate has changed. A server that does not answer gets a plain message, Try Again and other places to start. The home page is one that answers, and you can change it.
- Neon Glow now reaches the address bar, the workspace button and the strips under the address bar, so the window matches Settings.
- The Main workspace button and Share tab are level with the tabs, and the Spotlight button no longer sits on top of the search icon.
- Delete buttons in Settings (Workspaces, Containers) were unreadable on some looks.
- Settings pages opened from a menu or Spotlight now load their lists, as they do when opened from the side list.

### Removed

- Recon AI removed for now. The robot button, its Settings page and its drawer are gone, and the browser no longer contacts Ollama on this computer at all. The code is kept on the `recon-ai-parked` branch.

## [1.11.3] - 2026-12-15

### Added
- **Five more looks**, from the shared theme v0.6.0: Neon Glow, Matte, Retro CRT, Holographic and Carbon. Pick one in Settings under Theme Aspect (Finish), or in the View menu.

### Fixed
- **Metallic, Glass and Crystal now reach the whole browser.** Metallic and Glass were the browser's own rules and changed only the toolbar, the active tab, the shields pop-up and Settings. They are now the shared looks, like Crystal, so the Recon Apps, workspace, container, bookmarks and vault menus, the companion rail, the read-aloud bar and the toast take them too.

## [1.11.2] - 2026-12-11

### Fixed
- **Signing in to Google works again.** Google was refusing sign-in here with "This browser or app may not be secure". Google's own rules say a browser must say what it is on its sign-in page, and this one was presenting itself as plain Chrome. Now, only on Google's sign-in page (`accounts.google.com`), a tab tells Google it is Chrome plus `ReconBrowser` and its version, and sends no extra browser-brand details (Firefox sends none either). It goes back to normal as soon as the tab leaves that page, and every other site sees what it saw before. Nothing is faked: no pretend Chrome objects and no claim to be Google Chrome. Google can change its rules at any time; `docs/google-signin.md` says how we check and what we do if it does.
- A tester who drives the browser through its debugging port must give it a fixed port: Google refused the same build when the port was left to be chosen at random. People using the browser normally are not affected.
- `npm run check:google-signin` tests the sign-in page by hand with a made-up address. It never signs in to anything.

## [1.11.1] - 2026-12-09

### Added
- **Crystal**, a fourth look from the shared theme v0.5.0, beside Solid, Metallic and Glass: bars cut into bright facets, buttons like cut plates, and the Recon Apps button cut across its middle. Pick it in Settings under Theme Aspect (Finish), or in the View menu. It works over every theme except High Contrast. The start and history pages stay Solid.

## [1.11.0] - 2026-12-09

### Added
- **Claude link**, off by default and read-only: Claude Code, Claude Desktop and your own terminal can read the tabs you share, over a local socket or pipe. See [docs/CLAUDE-LINK.md](docs/CLAUDE-LINK.md).
  - You share one tab at a time, and sharing pauses if the tab changes site. A signed-out Claude container is emptied on quit.
  - Private tabs, the browser's own pages and local-network addresses are never available, and an activity log shows every call.
  - **Connecting needs [Node.js](https://nodejs.org) installed.** The Windows portable copy and the Linux AppImage aren't supported yet.
  - Turning it on asks for your Windows Hello PIN or your account password. On macOS and Linux it asks you to confirm in a dialog, with no password check.
  - What Claude reads goes to Claude.
- **Buttons that stand apart** (#91), from the shared theme v0.5.0. In Settings and the dialogs, buttons take a colour from across the wheel from the theme's own, in every theme and in Solid, Metallic and Glass. The main button keeps the theme's accent. The toolbar's icon buttons are unchanged.

### Changed
- **A new app icon**: a small satellite on a purple-to-teal tile, in the app, the installers and the start page. On Windows, shortcuts and pins show it after the update (#86).
- The installed app can no longer be run as a plain Node.js program, which closes a way for other software to run code as Recon Browser.

### Fixed
- Other Recon Towers apps, such as RT Story Tracker, now show Recon Browser as installed when it isn't running, and can open it (#89).
- Windows: Start menu, desktop and taskbar shortcuts now show the current app icon after an update (#86).

## [1.10.10] - 2026-12-07

### Added
- **Themes shared across the Recon apps** (#82), from the shared theme set v0.4.0, with eight more to choose from: Paper, Blue, Red, Plum, Evergreen Soft, Aero, Aero Sky and Blue/Orange, for 26 in all.

### Changed
- Theme names are shorter, and your saved theme is carried over. Crimson Horizon is now **Crimson**, and Classic Recon Dark is **Night**.
- Text on accent buttons is now dark on 15 of the 19 earlier themes, **including Cyber, the default**. It stays white on Sepia, Mist, Yellow and Aero Sky.
- Some accent colours are lighter: Cyber, Obsidian, Ocean, Scarlet and Evergreen a little, and Blue-Orange (colour-blind) clearly.
- The top bar and tabs take the shared colours. On most dark themes the difference is small. **Sepia now has a dark brown top bar** over a cream page. Night, Forest, Dusk, Mist and Yellow take the shared colours throughout. In High Contrast the yellow lines are now white and the yellow is warmer.
- High Contrast no longer takes the Metallic or Glass finish. Your finish returns with the next theme.
- Metallic and Glass use much less black on light themes. Glass dialogs are a little more solid on every theme, and the start page's Glass has less colour behind its words.
- Status colours and button text now suit the surface behind them (the green on dark themes is lighter). Scroll bars and check boxes follow the theme.
- If you go back to an earlier version, a theme it doesn't know shows as Cyber until you pick another.

### Fixed
- **Reader View keeps to a container's proxy** (#51). On a tab with a proxy, its pictures are now loaded through that tab, and a link opened from Reader View stays in the same container. Video and sound aren't shown in Reader View on such a tab; play them on the page.
- The History page now follows your theme (#82). It always showed Cyber.
- Text that was hard to read in many places, mostly on light themes and under Glass (#82).

## [1.10.9] - 2026-12-01

### Added
- **Look-alike warning** (#67): if an address you type is one letter from a well-known site, you're asked *Did you mean …?* before it loads. Checked on your computer.
- **Known scam and malware sites are blocked** with a warning page (#67), from a small built-in list. You can turn on updates from CERT Polska's public warning list; they are off until you do.
- **Rename and delete bookmark folders** (#69), from a new folder list in the bookmarks menu, by right-click or keyboard. Deleting a folder never deletes its bookmarks: they move to Favorites.

### Security
- **Stricter loading of the app's own pages** (#65): they no longer load as local files, and the matching extra file privileges are turned off in the release build.

### Changed
- **The default DNS provider is now Quad9, with Cloudflare as backup** (#67), so Quad9's blocking of known malware domains is used. It may occasionally block a harmless site. If you never chose a provider, you get the new default.
- HTML files opened from your computer can no longer use `localStorage` or `sessionStorage` (#65).
- After updating, going back to an earlier version shows bookmarks and settings as they were when you updated (#65).
- A renamed folder keeps its place in the list (#69).
- Backup and folder sync carry renamed and deleted folders, so they don't come back (#69). Update every computer that syncs.
- **New app icon** (#73).

### Fixed
- A container's working proxy could be blocked when the browser first used it, most often after a restart with the proxy already saved (#71). The check of proxy settings is also stricter, and a container stays blocked while its setting is being checked.
- After leaving a site you had paused Shields for, the next page's first requests could still be let through (#79).
- Late news from an earlier page could remove the new page warnings, for example in a just-opened tab. This was fixed before release, so no released version had this fault (#75).

## [1.10.8] - 2026-11-30

### Added
- **Right-click menus** (#59) for tabs, bookmarks and the bookmarks bar, also from the keyboard with Shift+F10 or the Menu key. Tabs can be pinned, muted, duplicated and reopened. Bookmarks can be edited, moved between folders and deleted.

### Security
- **Stricter release build** (#55): cookies are encrypted on disk, the app loads only its own packaged code (on Windows and macOS it also checks that the code hasn't changed), and Node's debugging options are off. Cookies you already have keep working. If you go back to an earlier version afterwards, expect to be signed out of sites.

### Changed
- A bookmark opened in a new tab uses the same container as the tab you're on, and stays private from a private tab.

### Fixed
- **+ Folder creates an empty folder** (#54). It no longer moves the current page's bookmark. A folder can be empty, and stays when its last bookmark leaves it.
- **The Windows installer registers Recon Browser as a browser** (#56), so you can choose it under Default apps. It doesn't change your default. Links and HTML files opened with it now open in a tab.
- **Test DoH tests the provider you chose** (#57) and shows what each one answered.
- **The password vault keeps passwords out of the window's page** (#58) until you use one.
- **Private tabs leave no history** (#60). Open Link in New Tab keeps the same container, and stays private from a private tab. Visits already in your history aren't removed.
- **Proxied containers** (#61): saved audio is downloaded through the proxy. The audio preview and the Gemini viewer are turned off where they can't use it.

## [1.10.7] - 2026-11-30

This release contains the patches built as 1.10.2 to 1.10.7. They were not published separately.

### Changed
- **DNS-over-HTTPS now defaults to Cloudflare + Quad9. This is a visible change for existing users:** if you never chose a provider, which until now nobody could, your lookups can no longer go to Google. Cloudflare answers them, and Quad9 takes over only if Cloudflare stops answering. Pick another option under *Settings → Privacy & Shields → DNS-over-HTTPS provider*: Cloudflare only, Google only, Quad9 only (blocks known malware domains), Cloudflare + Quad9, or Cloudflare + Google ([#36](https://github.com/neogentrics/ReconBrowser/issues/36)).
- The DNS providers are now contacted by IP address, so no unencrypted lookup is needed to find them. When none can be reached, pages say so; nothing falls back to unencrypted DNS.
- **Updated to Electron 45** (#35), which clears the known dependency alerts and keeps recently set cookies after a quick quit. macOS 13 or newer is now required.

### Fixed
- **Container proxies apply after a restart** (#32). A container whose proxy is down or cannot be used now loads nothing, where it could connect directly, and saving a container without a proxy no longer skips your system proxy. Proxies that need a username and password are not supported.
- **Folder sync and encrypted backup work** (#33). Restore brings back bookmarks, passwords, history and settings and removes nothing. A wrong passphrase no longer overwrites the sync folder, and unticked categories are neither sent nor taken.
- **Filter lists work** (#34): EasyPrivacy, Fanboy's Annoyance List and your own lists are downloaded and applied when you turn them on. They are off by default.
- **Menus and first run** (#43, #45, #46, #47, #48): toolbar menus close when you click elsewhere or press Esc, and only one opens at a time. New installs start with no bookmarks; yours are unchanged. Settings grows with the window, and the Send Research Clip row fits on one line.

## [1.10.1] - 2026-11-30

### Added
- **Multiple windows**: File &rarr; New Window (`Ctrl+N` / `Cmd+N`), and File &rarr; Close Window (`Ctrl+Shift+W` / `Cmd+Shift+W`). Menu commands act on the window they are used in, and theme, finish, bookmarks and global shield settings stay in step across windows. Each window keeps its own tabs and active workspace.

- **Update message**: &ldquo;Version X is ready to install&rdquo; with a *Restart to update* button. Portable, macOS and `.deb` copies get a *Download* button that opens the release page in a tab.
- **App update nudge**: the App Link panel shows *Update available*, with both version numbers, when a running Recon Towers app is older than the version listed at `recontowers.com/apps/versions.json`. The app reads that file when it starts and when the panel opens. Until the site publishes it, nothing is shown.

### Changed
- The About item in the Help menu now includes the version number.
- **DNS wording corrected** (#16): DNS-over-HTTPS uses Cloudflare and Google. The README and Settings now say so.

### Security
- Removed the updater that downloaded an installer from GitHub into the temp folder and ran it without checking it. Updates now go through `electron-updater`, which checks each download against the hash published with the release.
- **Security hardening** (#14): the browser window runs sandboxed without Node access, its pages have a Content-Security-Policy, and what web pages and popups can ask the browser to do is much more limited. Recommended for all users.

### Fixed
- **Self-update never ran**: `electron-updater` was missing from the app's dependencies, so every copy fell back to the updater above. This takes effect from the first release that includes it; version 1.10.0 still updates the old way.
- Scheduled update checks no longer show a &ldquo;Checking GitHub for updates&hellip;&rdquo; message.
- **Starting Recon Browser while it is already running** ([#18](https://github.com/neogentrics/ReconBrowser/issues/18)) now opens another window from the running app, offset from the current one. Before, it started a second process on the same profile, which came up without your saved settings, in a window placed over the first one.
- **Recon Shields now block trackers in tabs** (#9), including container and private tabs. Pages you open yourself are never cancelled, a site may load its own files, and rules with a path block only that path.
- **Clean user agent now reaches tabs** (#10): sites see a plain Chrome user agent, with no `Electron` or `ReconBrowser` tokens.
- **Save to Offline Archive works** (#11), saved pages open again as pages instead of raw text, show their date, size and site, and appear in Spotlight.
- **The fingerprint, WebRTC and tracking-parameter switches now work** (#12). Each stands down when Shields are off or the site is paused. Anti-fingerprinting covers canvas, offline audio and the core count, not web workers, WebGL or empty frames a page creates itself.
- **New bookmark folder** and **Add workspace** work again (#13), with an in-app dialog in place of `prompt()`.
- **History stays clean** (#15): the browser's own pages and bot-check addresses are no longer recorded, frames no longer add entries, and entries show page titles.
- **Interrupted loads no longer raise errors** (#17). A page that fails to load now says why, with a Try again button, where it used to be blank.

## [1.10.0] - 2026-11-19

### Added
- **Unified Recon Spotlight (`Ctrl+K` / `Cmd+K`)**:
  - Modal search and command palette launched globally via `Ctrl+K`, top omnibar button (`🔍`), or Edit &rarr; Recon Spotlight menu item.
  - Multi-domain fuzzy search across open tabs, saved bookmarks, daily browsing history, offline archives, and system actions.
  - Smart prefix filtering:
    - `>` or `/command`: system commands & actions (toggle shields, password vault, hibernate tabs, dedicated history, new ephemeral tab, settings).
    - `@` or `/tab`: live open tabs across all workspaces with instant focus switching.
    - `*` or `/bm`: saved bookmarks library with direct navigation.
    - `?` or `h:`: full historical visits archive.
  - Keyboard navigation (`ArrowUp`, `ArrowDown`, `Enter`, `Escape`) with selected item highlighting and category chips.
- **Named Project Workspaces**:
  - Segment browser tabs into isolated, named project workspaces with persistent state.
  - Built-in templates: Main (`🌐`), Research (`🔬`), Lore & Story (`📚`), and Studio (`✍️`).
  - Interactive workspace pill in tab strip with dropdown switcher, badge tab counts, and active workspace indicator.
  - Workspaces manager panel in Recon Settings (`#panel-workspaces`) with custom workspace creation (name, emoji icon, color accent), rename, color picker, and safe deletion (with automatic tab migration to Main).
  - Integration with Tab Suspender and Zero-Data-Loss Migration audit (`workspaces.json`).
- **Dynamic Version Binding in About Panels**:
  - Runtime version binding (`app.getVersion()`) for both Settings About panel and standalone About dialog, ensuring version numbers stay synchronized with releases automatically.

## [1.9.0] - 2026-11-19

### Added
- **Decentralized Gateway Suite**:
  - **Native IPFS & IPNS Support (`ipfs://`, `ipns://`)**:
    - Backend `IPFSManager` (`src/main/ipfs.js`) resolving decentralized CIDs and paths without third-party extensions.
    - Automatic detection and probing of local IPFS daemons on `127.0.0.1:5001` / `:8080`.
    - Resilient fallback cascade to high-availability public gateways (`ipfs.io`, `dweb.link`, `cloudflare-ipfs`, `pinata`).
    - Configurable preferred gateway selector and daemon health monitoring in Recon Settings (`#panel-gateway`).
  - **Native Gemini Protocol Client & Gemtext Reader (`gemini://`)**:
    - Pure Node.js TLS Gemini client (`src/main/gemini.js`) operating on port 1965 with SNI and TOFU (Trust On First Use) certificate tracking.
    - Status code handling across all Gemini responses (1x Input prompts, 2x Success, 3x Redirects, 4x/5x Error handling).
    - Cyber Gemtext (`text/gemini`) HTML renderer (`src/renderer/gemini-viewer.html`) with headings, link navigation, blockquotes, preformatted code, and theme variable inheritance.
  - **Omnibar Native Decentralized Routing**:
    - Direct entry of `ipfs://`, `ipns://`, and `gemini://` addresses with instant gateway routing.
- **Generation 1 Hardening & Tab Memory Suspender (< 250MB RAM)**:
  - Intelligent background tab memory suspender (`src/renderer/renderer.js`): automatically unloads dormant `<webview>` processes after idle threshold (15m, 30m, 1h, or manual trigger).
  - Preserves complete tab session state (URL, title, container partition) and displays `💤` sleep badge.
  - Instant one-click wake restores the exact webview and page state without navigation loss.
  - "💤 Hibernate Background Tabs Now" one-click action and live RAM savings statistics.
- **Zero-Data-Loss Migration & Store Health Verifier**:
  - Backend `MigrationManager` (`src/main/migration.js`) automatically validates, backs up, and verifies integrity across all 7 user stores (Bookmarks, History, Vault, Containers, Archives, Sync, Companion Notes) on startup.
  - Interactive "Verify Stores" integrity audit tool in Settings.

## [1.8.0] - 2026-11-19

### Added
- **Recon AI — Local Intelligence Bridge** (`🤖` / `Ctrl+Shift+I`):
  - Zero-cloud AI integration via a local **Ollama** instance at `localhost:11434`. No data ever leaves your machine.
  - New backend module `src/main/ollama.js` — `OllamaManager` class using Node.js built-in `http` module for full Electron compatibility (no fetch, no axios).
  - **Summarize**: paste or select page text, choose 50/100/200/500 word targets, receive concise AI-generated summaries.
  - **Extract Claims**: extract numbered factual claims from any article or document.
  - **Ask AI**: provide context (page text) and ask a free-form research question — the local model answers based on your context only.
  - **Rewrite**: rewrite selected text with preset instructions ("Make it more concise", "Make it formal", "Simplify for a general audience") or custom instructions.
  - **Copy** and **Send to Companion Rail** output buttons on every AI result panel.
  - Live model selector auto-populated from connected Ollama instance.
  - 🟢 / 🔴 connection status pill with live model count.
  - Recon AI Settings panel (`panel-ai`) in Settings → Recon AI: connection status, endpoint display, model list, test button, and privacy guarantee notice.
  - 6 new IPC handlers: `ollama:check`, `ollama:list-models`, `ollama:summarize`, `ollama:extract-claims`, `ollama:ask`, `ollama:rewrite`.

## [1.7.1] - 2026-11-19

### Fixed
- **Universal High-Contrast Theme & Text Legibility Overhaul**:
  - Resolved theme contrast blur and color clashes across all 19 themes (Warm Sepia, Mist, Cyber, Aero, Solar, Cobalt Ocean, Dusk, etc.) and all 3 visual finishes (Solid, Metallic, Glass).
  - Upgraded palette text contrast ratios to exceed WCAG AA (4.5:1) and AAA (7:1+) standards:
    - `Warm Sepia` (`theme-sepia`): increased main text contrast to 14.8:1 (`#1f150e`) and muted text to 7.4:1 (`#4d3826`), eliminating washed-out brown blur.
    - `Cobalt Abyss` (`theme-ocean`): increased muted label & tagline contrast to 9.5:1 (`#b8d4f6`), resolving dark navy illegibility.
    - `Nordic Mist`, `Solar Flare`, `Golden Amber`, `Aero Glass`, and other light/dark themes upgraded with matching high-contrast ratios.
  - Eliminated dark sludge metallic gradient overlay (`rgba(0,0,0,0.32)`) on light themes: replaced with clean specular sheen and dedicated light theme metallic/glass overrides.
  - Fixed `#btn-ecosystem` ("Recon Apps") styling in Metallic and Glass aspects so it always renders crisp white text on purple accent, eliminating low-contrast beige-on-beige.
  - Added explicit, high-contrast `::placeholder` styling for the Omnibar (`#omnibar`) and Start Page search input (`#start-search`), eliminating faint 54% opacity browser default wash.
  - Enhanced visibility of tab titles, close buttons, navigation controls (back/forward/refresh/home), and shields pill badges.
  - Added automated WCAG 2.1 contrast verification test suite (`tests/test_v171_contrast.mjs`) validating 75/75 contrast ratios across all themes and aspects.

## [1.7.0] - 2026-11-19

### Added
- **Recon Containers & Isolated Persona Jars**:
  - Full partition-level isolation for cookies, localStorage, indexedDB, and cache across distinct persona jars.
  - Six pre-configured containers with color palettes and custom icons: **Research** (`🔬` cyan), **Work** (`💼` blue), **Personal** (`👤` amber), **Finance** (`💳` emerald), **Social** (`💬` pink), and **Default** (`🌐` purple).
  - Custom container creation: user-defined names, emojis/icons, color swatches, and independent proxy routing.
  - Zero cross-jar leakage: logging into accounts in one container persona leaves other containers completely untracked.
- **Ephemeral Disposable Tabs (`Ctrl+Shift+N`)**:
  - In-memory volatile partitions (`recon_ephemeral_*`) with zero footprint written to disk.
  - Automatic cryptographic wipe: closing the tab instantly executes `clearStorageData()` and `clearCache()`, incinerating cookies, DOM storage, and memory assets.
  - Distinct visual presentation: glowing red/orange top border, flame badge (`🔥`), and status indicator.
- **Per-Container SOCKS5 / Tor Proxy Routing**:
  - Independent proxy configuration per container persona via Electron session proxy API.
  - 1-click **Tor SOCKS5 Preset** (`socks5://127.0.0.1:9050`) for immediate onion routing in dedicated darknet or research containers without affecting other browser tabs.
  - Support for SOCKS5, HTTP, and HTTPS proxy rules.
- **Container UI, Omnibar Badge & Switching Suite**:
  - **Omnibar Container Persona Pill**: live display of the active container persona next to the search icon.
  - **Quick Container Switcher Dropdown**: 1-click menu to switch the active tab into another container persona, open a new tab in any container, or spawn an ephemeral tab.
  - Tab color strips (`.tab-container-strip`) visually identifying each tab's container persona at a glance.
  - Link context menu integration: `Open Link in Ephemeral Tab` and `Open Link in Container...`.
  - Page navigation context menu integration: `Reopen in Container...` and `Reopen in Ephemeral Session`.
  - Application menu shortcuts: `Ctrl+Shift+N` (New Ephemeral Tab) and `Ctrl+Alt+T` (Container Tab / Picker).
  - Settings *Containers & Proxies* panel (`panel-containers`): full CRUD management, container data wipe / purge buttons, proxy configuration, and ephemeral tab launcher.

## [1.6.0] - 2026-11-19

### Added
- **Docked Author Desk Companion Rail (`Ctrl+Shift+D` / Omnibar `✍️`)**:
  - Split-screen companion panel docked right alongside active browsing tabs for simultaneous research and drafting.
  - Multi-note drafting canvas with live Markdown rendering, note switcher, and word/character counters.
  - Quick "Clip to Rail" button and keyboard shortcut (`Ctrl+Shift+E` / context menu) to append highlighted web text with formatted blockquotes and source attribution (`[Title](URL) — accessed Date`).
  - Customizable dock position: toggle seamlessly between docking on the Right or Left (`↔️`), with draggable split-view resizer.
  - 1-click **Export to Markdown** (`.md`) and direct **Send to RT Author Desk** via App Link protocol.
- **RT Audio Studio Media & Stream Grabber (`Ctrl+Shift+G` / Omnibar `🎙️`)**:
  - In-page media sniffer automatically detecting audio streams, podcast episodes, and media files (`.mp3`, `.wav`, `.ogg`, `.m4a`, `.aac`, `.flac`, `.opus`, `.webm`).
  - Sliding **Audio Studio Grabber Drawer** with per-tab detected streams counter, in-browser audio preview player, and 1-click download directly into RT Audio Studio's project library (`userData/audio_studio_clips/`).
  - Mini audio reference player embedded in the bottom of the Companion Rail for quick scrubbing and playback while writing.
  - Saved clips catalog management with 1-click deletion and direct file paths.
- **Recon Studio Dispatch Hub & Studio Menu**:
  - Dedicated top-level **Studio** application menu with accelerators for toggling the Companion Rail (`Ctrl+Shift+D`), clipping active text (`Ctrl+Shift+E`), opening the Audio Grabber (`Ctrl+Shift+G`), and saving offline archives (`Ctrl+S`).
  - Webview context menu integration for instant text appending and audio capture.
  - Settings *Studio Suite* tab (`panel-studio`) for companion rail preferences, auto-sniffing toggles, and direct drawer access.

## [1.5.0] - 2026-11-19

### Added
- **Zero-Knowledge Sync & Encrypted Vault / Backup Suite**:
  - Accountless folder-based sync encrypted via authenticated `AES-256-GCM` with `scrypt` key derivation.
  - Sync across any user directory: Syncthing, Nextcloud, local network share, or USB drive with zero accounts and zero remote cloud trust.
  - Multi-device union merging for bookmarks, password vault, history, and preferences.
  - **Universal Netscape Bookmarks HTML Import & Export**:
    - Full 1-click import and export support for bookmarks from **Brave**, Google Chrome, Mozilla Firefox, Microsoft Edge, Safari, and Opera.
    - Preserves nested `<H3>` folder structures, timestamps (`ADD_DATE`), and URLs with automatic deduplication.
  - **Universal Passwords CSV Import & Export**:
    - Full import and export compatibility with **Brave**, Bitwarden, 1Password, Chrome, and Firefox CSV formats.
    - Handles multiline quotes, comma-escaping, and domain normalization.
  - **Encrypted Complete System Backup & Restore (`.reconbackup`)**:
    - 1-click encrypted snapshot generation protecting bookmarks, logins, history, and settings under a user-defined master passphrase.
- **Recon Shields 2.0 & Live Network Inspector**:
  - Custom filter list subscription manager (`EasyPrivacy`, `Fanboy's Annoyance List`, and custom external URL subscriptions).
  - Sliding **Live Network Inspector Drawer** (`🔍 Live Inspector`):
    - Real-time logging of network requests per tab (status, HTTP method, resource type, block reason, and target URL).
    - Granular filters: All, Blocked, Allowed.
    - Visual status badges for blocked trackers vs allowed assets.
  - **Cosmetic Element Zapper (`⚡ Zap Element on Page`)**:
    - Interactive element picker via right-click context menu or Shields popover button.
    - Real-time hover outline and 1-click removal with instant DOM removal and persistent per-domain CSS rule injection.
    - Persistent rule manager in Settings *Privacy* panel with 1-click rule removal.
- **Offline Research Archives (`.reconarchive` / MHTML)**:
  - 1-click webpage preservation into self-contained single-file MHTML archives bundling complete DOM, stylesheets, and images (`Ctrl+S` or omnibar `📦` button).
  - Built-in **Offline Research Library** in Settings with real-time search, file sizes, creation dates, domain tags, 1-click tab launch, and archive deletion.

## [1.4.0] - 2026-11-19

### Added
- **Native Bookmarks System & Toolbar**:
  - Optional Bookmarks Bar right below the navigation bar (`Ctrl+Shift+B` or Settings toggle).
  - Dedicated navbar Bookmarks button (`★` / `Ctrl+B`) for 1-click access even when the bar is hidden.
  - Multi-folder organization (Favorites, Recon Apps, Search, and custom user folders).
  - Sorting support: Recent, Alphabetical (A-Z), and Grouped by Folder.
  - Webview right-click context menu "★ Bookmark Link" action to save links without needing to open them.
  - Keyboard shortcut `Ctrl+D` to bookmark the active page.
- **Daily-Sorted Browsing History Tracker**:
  - Local history tracker recorded automatically on page navigation without telemetry (`userData/recon_history.json`).
  - History viewer grouped and sorted chronologically by day (*Today*, *Yesterday*, or full date).
  - Dedicated navbar History button (`🕒` / `Ctrl+H`) and Settings *Browsing History* tab.
  - Instant live search filtering across titles and URLs with debouncing.
  - Granular history clearing by time range (*Last hour*, *Last 24 hours*, *Last 7 days*, *All time*).
  - Optional "Clear on browser exit" setting with background execution on quit.
  - Individual item deletion (`×`) and 1-click navigation.
- **Encrypted Password Vault & Opt-In Autofill**:
  - Local hardware-backed encryption via Electron `safeStorage` (Windows DPAPI / macOS Keychain) stored at `userData/recon_vault.enc`.
  - Dedicated navbar Password Vault button (`🔑` / `Ctrl+Shift+L`) and Settings *Password Vault* tab.
  - Strictly opt-in autofill: detects active tab host and suggests matching logins, with click-to-autofill DOM injection without auto-submitting forms.
  - Built-in cryptographically secure random password generator (`crypto.randomInt`) with customizable length (8-64), uppercase, lowercase, numbers, and symbols.
  - Vault management: search credentials, masked password with reveal toggle (👁️/🙈), 1-click copy username/password, edit, and delete.
  - Add/Edit Credential dialog modal with pre-filled domain from active tab.
- **Native In-App Background Updater & Default Browser**:
  - True background binary downloading of installers via `net.fetch()` streamed to `%TEMP%`.
  - 1-click "Install & Restart" launching installer with native Windows UAC elevation, zero external browser redirects.
  - First-run Default Browser notice banner with 1-click setup.
  - Settings *Interface* Default Browser row with system status indicator and toggle (`app.setAsDefaultProtocolClient`).

### Fixed & Polished
- **Startup Black Screen / Tab Creation Fix**:
  - Resolved `btnOpenAbout` reference guard and eliminated `loadBookmarks` recursion to guarantee clean first tab creation on initial launch.
- **Shields Widget Redundancy Cleanup**:
  - Removed redundant "Shields:" word from the top-right navbar widget, streamlining it to `🛡️ ON [0]` to accommodate Bookmarks, History, and Vault icons.
- **DoH Fortification**:
  - Upgraded DNS-over-HTTPS resolvers to direct IP endpoints (`https://1.1.1.1/dns-query`, `https://1.0.0.1/dns-query`, `https://dns.google/dns-query`) to prevent DNS bootstrap leak loops.
- **Draggable Settings Modal**:
  - Added header drag handle with `grab`/`grabbing` cursor states.

## [1.3.3] - 2026-11-18

### Added
- **Centered Tabbed Settings Modal**:
  - Replaced sliding sidebar drawer with a centered pop-up window `<dialog id="settings-modal">`.
  - 6 dedicated tab navigation panels: *Appearance*, *Interface & Layout*, *Search & Privacy*, *Read Aloud*, *Recon App Link*, and *About*.
  - Outside backdrop click dismiss and `Esc` key support to avoid blocking web interaction.
- **View Menu Quick Themes & Finishes**:
  - Direct theme switching under application menu `View → Themes` for all 15 color palettes.
  - Quick finish switching under `View → Theme Finishes & Aspects` (Solid, Metallic, Glass).
- **Recon Apps Hub Start Page Toggle**:
  - Added `Show Apps on Start Page` quick switch in both the `⚡ Recon Apps` dropdown menu and Settings modal with two-way real-time synchronization.

### Fixed
- **Start Page & Site Shields Bidirectional Sync**:
  - Resolved issue where Start Page badge displayed "Active" while site shields were paused.
  - Clicking the Start Page badge when paused unpauses the site.
- **Precise Site Shields Bypass for Media Streams**:
  - Fixed request matching in main process `onBeforeRequest` using webContents URL and base host comparison so media streaming (e.g. YouTube Music) functions without false tracker increments when paused.
  - Reset active blocked count to 0 when shields are paused for a site to eliminate confusing status indicators.
- **Start Page Ultra Badge Interactivity**:
  - Clicking the center `Ultra / Zero Telemetry Overhead` badge now opens directly to the *Search & Privacy* tab with detailed zero-telemetry architecture explanations.

## [1.3.2] - 2026-11-18

### Added
- **Tab Dragging & Rearranging**:
  - Full HTML5 drag-and-drop tab reordering across the tab strip with visual drop indicators.
  - Keyboard navigation dynamically updates to reflect custom tab arrangements.
- **Spectrum Theme Pairs**:
  - Added 4 new rich color themes to balance the palette spectrum:
    - **Blue Pair**: Cobalt Abyss (`ocean`) and Glacial Azure (`azure`).
    - **Red Pair**: Crimson Horizon (`red`) and Scarlet Blaze (`scarlet`).
    - **Yellow Pair**: Amber Sunset (`yellow`) and Solar Flare (`solar`).
    - **Green Pair**: Deep Forest (`forest`) and Evergreen (`evergreen`).
    - **Purple Pair**: Recon Cyber Dark (`cyber`) and Midnight Dusk (`dusk`).

### Fixed
- **In-App Auto-Updater & Manifest Publishing**:
  - Configured `build.publish` with GitHub Releases provider so `electron-builder` generates update manifests.
  - Added `latest.yml`, `latest-linux.yml`, and blockmaps to release workflow assets for automatic background downloading and "Restart to update".
  - Interactive "Check for Updates" modal displaying direct download and install actions.

## [1.3.1] - 2026-11-18

### Added
- **App Link Protocol v1 Integration**:
  - Implemented `recon-browser` App Link presence file registration in shared directory (`%APPDATA%\Recon Towers\app-link` / `~/.config/Recon Towers/app-link`).
  - Automatic discovery and secure pairing with **RT Story Tracker** (`rt-story-tracker`) and **RT Markdown Reader** (`rt-markdown-reader`).
  - Encrypted key storage via Electron `safeStorage` (in-memory fallback when encryption backend is unavailable).
  - Document transmission using `open_document` with `kind: "research"`.
- **Research Clips & Pre-Send Review Modal** (`Ctrl+Shift+C`):
  - "Send Research Clip..." action in omnibar, ecosystem dropdown, Edit menu, and webview right-click context menu.
  - Review dialog displaying Title, Category (`lore`, `character`, `setting`, `historical`, `science`, `general`), Tags, Citation metadata, and Excerpt preview.
  - Front matter formatting with `source_url`, `source_title`, `source_author`, `source_date`, `accessed`, and citation trailer.
  - Clean Markdown conversion stripping scripts, styles, iframes, and tracking tags.
  - 1 MB safety guardrail with automatic truncation marker and warning.
  - Safe filename generation slugifying clip titles without leaking URLs or body excerpts.
  - "Copy as Markdown" fallback for offline/unlinked workflows.
- **Recon App Link Drawer Card**:
  - Live listing of discovered companion apps, running status, and pairing state in Settings Drawer.
- **Interactive Telemetry Badge**:
  - Start page center badge provides click feedback confirming zero telemetry architecture.

### Fixed
- **Shields & DoH State Persistence**:
  - Global shields and DNS-over-HTTPS settings now persist across browser restarts ([#5](https://github.com/neogentrics/ReconBrowser/issues/5)).
- **Bidirectional Shields Synchronization**:
  - Toggling shields on the start page synchronizes immediately with top bar indicator, settings drawer, and webview filtering ([#2](https://github.com/neogentrics/ReconBrowser/issues/2)).
- **Bidirectional DNS-over-HTTPS Synchronization**:
  - Start page DoH badge and settings drawer toggle stay in sync; added Cloudflare resolver diagnostics button ([#3](https://github.com/neogentrics/ReconBrowser/issues/3)).
- **Theme Finishes Visual Contrast**:
  - Distinct directional gradients, brushed metallic sheen, and frosted glass blur layers across all 14 palettes ([#4](https://github.com/neogentrics/ReconBrowser/issues/4)).
- **Middle Telemetry Badge**:
  - Added interactive affordance and confirmation for zero telemetry overhead ([#6](https://github.com/neogentrics/ReconBrowser/issues/6)).

## [1.2.0] - 2026-11-18
### Added
- Reader View overlay (`Ctrl+Alt+R`) with font scaling controls.
- Read Aloud (`Ctrl+Shift+A`, stop `Ctrl+Shift+X`) using local speech synthesis and active line highlighting.
- 14 Theme Palettes including high contrast and ADA-compliant colorblind modes.
- Solid (Matte), Metallic (Brushed Sheen), and Glass (Frosted Acrylic) finishes.
- Configurable Home URL (Recon Towers, Start Page, or Custom).

## [1.1.0] - 2026-11-18
### Added
- Multi-tab isolation architecture with independent webviews.
- Anchored Shields Popover and separate Settings Drawer.
- Auto-updater engine with GitHub Releases polling.
- About Recon Browser dialog.

## [1.0.0] - 2026-11-18
### Added
- Initial stable release.
- Native Recon Shields tracker and ad blocking.
- DuckDuckGo default omnibar with search bangs (`!g`, `!b`).
- Multi-platform installers for Windows, macOS, and Linux.
