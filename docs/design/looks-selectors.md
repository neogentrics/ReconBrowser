---
title: "Design: the shared themes and Looks, and this browser's names"
subtitle: How Recon Browser takes in recon-theme, and how its own names map to the shared ones
author: Recon Towers Dev Department
date: 2026-12-01
tags: [design, themes, looks]
---

# The shared themes and Looks: this browser's names

Recon Browser takes its themes from `recon-theme`, the suite's theme repository, at **v0.5.0**. Solid is the browser's own
matte finish. **Metallic, Glass and Crystal are the shared files**: `metallic.css`, `glass.css` and `crystal.css` are loaded
(by the browser window only), then `buttons.css` last of all. The browser's few extra rules for parts the shared files
have no name for are at the end of the `style.css` finishes (section 4).

A surface gets a look by wearing the shared name, not by a rule of the browser's own. Menus and toasts wear `.popover`,
the companion rail `.sidebar`, the read-aloud bar `.speak-bar`, dialogs `.shortcuts`, the search box `.palette`. Paint a
surface by hand (an inline `background:`, an ID rule with the `background` shorthand) and a look cannot reach it.
`tests/test_looks_reach_every_surface.mjs` keeps the names in place. Before 1.11.2 Metallic and Glass were the browser's own
rules and changed only the toolbar, the active tab, the shields pop-up and Settings (7 of 110 painted surfaces).

## Where the themes come from

| File | What it is |
|---|---|
| `src/renderer/shared/theme/` | Copies of the shared files. **Never edit them here.** Change them in `recon-theme`, tag it, and take the tag in |
| `theme.lock` | The tag, its commit and a fingerprint of each copy |
| `scripts/theme-sync.mjs` | `node scripts/theme-sync.mjs v0.4.0` copies a tag in and writes the lock. Needs access to `recon-theme` |
| `src/renderer/theme-map.css` | This browser's colour names, mapped to the shared ones |
| `src/renderer/theme-choice.js` | Which theme a saved name means |

`tests/test_issue82_shared_themes.mjs` fails if a copy is edited, removed or added to. The tests and the build need no
access to `recon-theme`. `.gitattributes` keeps every system from changing the copies' line endings.

The settings picker and the View menu are both built from `themes.json`, so a theme added in a later release appears
in both without a change here.

## How a theme is applied

| | |
|---|---|
| On `<html>` | `data-theme`, `data-tone`, `data-surface`, `data-colors`, and `data-app="recon-browser"` in the window |
| On `<body>` | `aspect-solid`, `aspect-metallic`, `aspect-glass` or `aspect-crystal`. The browser's own finish rules use the first three; Crystal's are the shared `crystal.css`, which goes by `data-surface` |
| Saved as | `recon_theme` and `recon_aspect` in the window's storage |
| Shared bar colours | `.toolbar` is on the top bar and the bookmarks bar, `.tabstrip` on the tab strip |
| Menus inside a bar | `.rb-page-colors` gives them the page's colours back |
| Flat themes | A theme the list marks `flat` (High Contrast) is drawn Solid. The saved finish is kept for the next theme |
| Start and history pages | A tab's storage is not the window's, so the window hands each page its theme. They have no Crystal and are drawn Solid when Crystal is chosen. The `gemini://` viewer stays Cyber |

*Colour-safe* and *Auto* (follow the system) are not offered. `data-colors` is always `normal`.

## Saved names from earlier versions

On the first start, a saved name is renamed once:

| Saved before | Now |
|---|---|
| `red` (Crimson Horizon) | `crimson`. The shared `red` is a different theme |
| `aero` | `aero-sky`. The shared `aero` is a different theme |
| `colorblind-blue-orange`, `colorblind-cyan-magenta` | `colour-blind-blue-orange`, `colour-blind-cyan-magenta` |
| Any other | The same id. A name nobody knows becomes `cyber`, the default |

It happens once because `red` and `aero` are also shared ids that can be chosen afterwards.

A backup or synced folder carries two names: `themeId`, the shared id, and `theme`, the name an earlier version knows
where there is one. With no `themeId`, `theme` is read the old way. A version from before this change that is handed a
name it does not know shows Cyber.

## Colour names

| Browser | On the page | In a bar |
|---|---|---|
| `--bg-primary` | `--code-bg` on light surfaces, `--desk` on dark | `--code-bg`; the tab strip uses `--tabstrip-fill` |
| `--bg-secondary` | `--chrome`, drawn solid | The same |
| `--card-bg`, `--popover-bg` | `--page` | The bar colour with a little of its text colour, so buttons stand out |
| `--bg-hover` | `--page` with a little text colour | The bar colour with a little text colour |
| `--input-bg` | `--code-bg` | `--code-bg` |
| `--border-color` | `--rule-strong` | `--chrome-border` |
| `--text-main` | `--text` | `--text` |
| `--text-muted` | `--muted`; `--text-soft` on brushed, frosted and light panels | `--text-soft` |
| `--accent-purple` | `--accent`, with `--on-accent` for words on it | The same |
| `--accent-ink` | The accent as words: `--accent` with some text colour | The same |
| `--accent-cyan` | `--link` on light surfaces, `--accent-2` lifted on dark | `--link` |

The shared themes have no names yet for the rest, so `theme-map.css` sets them, with one value for light surfaces and
one for dark (`light-dark()`): `--accent-green` (on, good), `--accent-red` (problems), `--accent-info` (links to the
web), `--accent-warn`, and `--shade` and `--shade-strong` for headers, footers and side lists. The two colour-blind
themes keep their own colour for "on" on dark surfaces, so that it does not rely on green. That is the only place a
theme is named in a stylesheet.

## The finishes on light surfaces

The browser's Metallic and Glass rules were drawn for dark themes. On a light surface their black layers are now much
fainter. On dark surfaces those layers are as before. Glass dialogs are a little more solid on every theme, light ones
most of all, so that small words can be read. The start page's Glass has less colour behind its words and more solid
cards.

## Checking that words can be read

`npm run test:looks` starts the app and, for every theme in the list in Solid, Metallic, Glass and Crystal, opens its bars,
menus, pop-ups, dialogs, every Settings section, the search palette, the start page and the history page, scrolling to
the end of anything that scrolls. It hides the words, takes a picture, and compares each text's colour with the worst
pixel behind it. Words need **4.7:1**; icons
and large text need 3.2:1. CI runs it on Windows, macOS and Linux.

It does not open Reader View, the read-aloud bar, the side panel, the drawers, the warning and error pages shown in
place of a web page, or the `gemini://` viewer, and it does not try hover states. Disabled controls and emoji are not
measured.

## Selector map for the shared Looks

Only Crystal uses these: the browser keeps its own Solid, Metallic and Glass. **A part with another name gets no shared
finish.** The names the browser carries are `.toolbar`, `.tabstrip`, `.tab`, `.popover` (on `#shields-popover`),
`.palette` (on the search palette), `dialog.shortcuts` (on every dialog), `.tb-btn` and `.big-btn`. The side panel,
`.seg` and the read-aloud bar are not named, so Crystal leaves them as they are. The browser's own address box, bar
buttons and Recon Apps button are drawn in `style.css` from Crystal's values (`--c-cut`, `--c-rim`, ...), because their ID
selectors out-rank the shared class selectors.

| Reader's | Browser's, for the same part |
|---|---|
| `.toolbar` | `header#recon-navbar`, `#bookmarks-bar` |
| `.tabstrip` | `#tab-strip` |
| `.tab`, `.tab.active` | The same names |
| `.tb-btn` | `.nav-controls button`, `.nav-icon-btn`, `.shields-widget` |
| `.tb-primary` | `#btn-ecosystem` |
| `.popover` | `#shields-popover` and the menus under the bars |
| `.palette` | `#recon-spotlight-modal .spotlight-dialog` |
| `dialog.shortcuts` | `dialog.settings-modal`, `.about-modal`, `.research-clip-modal`, `.vault-modal` |
| `.big-btn` | `.btn-primary` inside a dialog |
| `.side-filter` | The search boxes in Settings |
| `.sidebar` | `aside#companion-rail` |
| `.seg` | `.rail-mode-buttons` |
| `.speak-bar`, `.speak-play` | `#read-aloud-bar`, `#btn-speech-pause` |
| `.page` | `#reader-overlay .reader-article` |
| `.find-bar` | The browser has none |

## Wanted from the shared themes

Names for a solid hover surface and for the status colours (good, problem, information, warning), with *Colour-safe*
values for the status colours.
