---
title: "Design: the shared themes and Looks, and this browser's names"
subtitle: How Recon Browser's class names, ids, colour names and extra themes map to the ones in recon-theme
author: Recon Towers Dev Department
date: 2026-12-01
tags: [design, themes, looks]
---

# The shared themes and Looks: this browser's names

Recon Browser is to move to the shared themes in `recon-theme`, the suite's theme repository (planned for v0.3.0).
All of the browser's themes are kept. This page is the first step: it says which of the browser's names match which
shared ones, and gives the colours of the browser's own themes, so they can be added there.

**Nothing in the app changes with this page.** Today the browser loads none of the shared files. It has its own themes
and its own Solid, Metallic and Glass rules in `src/renderer/style.css`.

Compared with `recon-theme` **v0.2.0** (its `theme.css`, `glass.css`, `metallic.css` and README). Reader's names are the
ones that README lists.

## How a theme is chosen

| | Browser today | Shared |
|---|---|---|
| Where it is set | Classes on `<body>`: `theme-<id> aspect-<look>` | Attributes on `<html>`: `data-theme`, `data-tone`, `data-surface`, `data-colors` |
| Saved as | `recon_theme` and `recon_aspect` in the window's storage | Each app's own settings |
| Looks | `aspect-solid`, `aspect-metallic`, `aspect-glass` | `data-surface="solid"`, `"metallic"`, `"glass"` |
| Colour-safe | Two separate themes | `data-colors="safe"` or `"normal"` |
| App name | None | `data-app`, which Story Tracker uses for its own selectors. `recon-browser` is proposed here |

| Browser theme id | Name in the browser's menu today | Shared `data-theme` |
|---|---|---|
| `cyber` (default) | Recon Cyber Dark | `cyber` (new) |
| `obsidian` | Pure Obsidian | `obsidian` (new) |
| `slate` | Recon Slate | `slate` (new) |
| `ocean` | Cobalt Abyss | `ocean` (new) |
| `azure` | Glacial Azure | `azure` (new) |
| `scarlet` | Scarlet Blaze | `scarlet` (new) |
| `solar` | Solar Flare | `solar` (new) |
| `evergreen` | Evergreen | `evergreen` (new) |
| `dark` | Classic Recon Dark | `dark` (Night) |
| `sepia`, `mist`, `forest`, `dusk`, `red`, `yellow`, `contrast` | Warm Sepia, Nordic Mist, Deep Forest, Midnight Dusk, Crimson Horizon, Amber Sunset, High Contrast | The same ids |
| none | none | `light` (Paper) and `blue` (Blue) are new to the browser |
| `colorblind-blue-orange`, `colorblind-cyan-magenta` | The two colour-blind themes | Kept as themes (see below) |
| `aero` | Not in the menu since 1.2.0; can still be a saved choice | Kept as a theme (see below) |

The eight new ids are the same as the browser's, so nobody's saved choice has to change for them. All eight are dark,
so `data-tone` is `dark`. The names are plain, so other apps can use them.

## Selector map

The shared Looks style Reader's names. **A part with another name gets no finish.** `.tab` is the only one of those
names the browser already uses, for the same part, so adding shared rules cannot catch another part by accident.
"Own Look today" says which of the browser's own rules style the part now: S (Solid), M (Metallic), G (Glass).

### Bars, tabs and buttons

| Reader's | Browser's, for the same part | Own Look today | Note |
|---|---|---|---|
| `.toolbar` | `header#recon-navbar` | S M G | The row with the navigation buttons and the address bar |
| `.tabstrip` | `#tab-strip` | none | Tabs sit in `#tabs-container`; `#btn-new-tab` adds one |
| `.tab`, `.tab.active` | `.tab`, `.tab.active` | S M G | Same names. Tabs also use `.tab-pinned`, `.tab-sleeping`, `.tab-ephemeral` and a container colour strip |
| `.tb-btn` | `.nav-controls button`, `.nav-icon-btn`, `#shields-widget` (`.shields-widget`) | S M G (`.nav-controls button`: disabled ones in S only) | |
| `.tb-btn` | `.omnibar-action-btn` | none | Small buttons inside the address bar. They may be better left plain |
| `.tb-btn.tb-primary` | `#btn-ecosystem` | S M G | The Recon Apps button, filled with the accent. It is not at the end of the bar, so `.tb-right.named .tb-apps` does not fit it |
| No match | `#bookmarks-bar` (`.bookmarks-bar`) | none | A second bar under the toolbar. `.toolbar` would suit it |

### Address bar and search boxes

| Reader's | Browser's | Own Look today | Note |
|---|---|---|---|
| `input` (the shared rule for text boxes) | `input#omnibar` | S M G | The address bar. Reader has no part like it. The browser also sets a lighter version for four light themes |
| No match | `.omnibar-container`, `#omnibar-container-badge` | none | The frame round the address bar and the container label in it |
| `.side-filter` | `#input-history-search`, `#input-vault-search`, `#input-archive-search` | none | Search boxes in Settings |

### Find bar

| Reader's | Browser's | Note |
|---|---|---|
| `.find-bar` | **none** | The browser has no find-in-page bar today |

### Pop-ups and menus

| Reader's | Browser's | Own Look today |
|---|---|---|
| `.popover` | `#shields-popover` | S M G |
| `.popover` | `#bookmarks-dropdown`, `#ecosystem-dropdown`, `#vault-dropdown`, `#container-picker-menu`, `#workspace-dropdown-menu` | none |
| `.palette` | `#recon-spotlight-modal .spotlight-dialog` | none |

The browser's `.popover-header`, `.popover-body` and `.popover-footer` are parts inside the Shields pop-up. It has no
element with the plain class `.popover`. Right-click menus are the system's own and cannot be styled.

### Dialogs

| Reader's | Browser's | Own Look today |
|---|---|---|
| `dialog.shortcuts` | `dialog#settings-modal.settings-modal` | S M G |
| `dialog.shortcuts` | `#input-dlg`, `#confirm-dlg`, `#bookmark-dlg` (all `.settings-modal.input-dialog`) | S M G |
| `dialog.shortcuts` | `dialog#about-dlg.about-modal`, `dialog#modal-research-clip.research-clip-modal`, `dialog#modal-add-login.vault-modal` | none |
| `.big-btn` | `.btn-primary` inside a dialog | none (it takes the accent) |

`.btn-primary` is also used for small buttons outside dialogs, so the shared class is better added to the dialogs' main
buttons than mapped to the whole name. `.btn-subtle` has no shared match. The browser's rules also name
`#settings-drawer`, which no longer exists.

### Settings

Settings is one dialog (`#settings-modal`) with a list of sections down the side.

| Reader's | Browser's | Note |
|---|---|---|
| `dialog.shortcuts` | `.settings-modal` | Header `.settings-modal-header`, footer `.settings-modal-footer` |
| No match | `nav.settings-nav` with `.settings-nav-btn` (and `.active`) | The list of sections |
| No match | `.settings-content`, `.settings-panel` (and `.active`), `.setting-row` | The section shown |
| `select`, `input` (shared rules) | `select.settings-select`, `input.settings-input` | |
| No match | `input.recon-checkbox` | Shared rules leave check boxes alone |
| `.hint` | `.setting-label-group small`, `.setting-hint` | Quiet text under a setting |

### Other parts

| Reader's | Browser's | Own Look today | Note |
|---|---|---|---|
| `.sidebar` | `aside#companion-rail` | none | A side panel, hidden unless turned on |
| `.side-foot` | No match | | |
| `.seg` (its buttons, `.active`) | `.rail-mode-buttons` with `.rail-mode-btn.active` | none | Edit and Preview in the side panel |
| `.speak-bar` | `#read-aloud-bar` | G | |
| `.speak-play` | `#btn-speech-pause` | none | Play and pause |
| `.audio-job` | No match | | |
| `.page` | `#reader-overlay .reader-article` | none | Reader View's text. Web pages are drawn by the sites and are never styled |
| No match | `.reader-header-bar` | G | The bar over Reader View. `.toolbar` would suit it |
| No match | `#network-inspector-drawer`, `#audio-grabber-drawer`, `#recon-ai-drawer` | none | Drawers |
| No match | `#site-warning .site-warning-card`, `#load-error .load-error-card` | none | Warnings and errors shown in place of a page. Best kept plain and easy to read |
| No match | `#toast`, `#update-banner`, `#default-browser-banner` | none | Notices |

The start page (`startpage.html`), History (`history.html`) and the `gemini://` viewer (`gemini-viewer.html`) are
separate pages with their own styles. They also set `theme-<id> aspect-<look>` on `<body>`.

## Colour names

The browser has twelve colour names.

| Browser | Shared | Note |
|---|---|---|
| `--bg-primary` | `--desk` | The window behind. Also used for some panels in Settings |
| `--bg-secondary` | `--chrome` on bars (with `--toolbar-fill`, `--tabstrip-fill`); `--page` elsewhere | Depends on where it is used |
| `--bg-hover` | **missing** | The browser's is a solid surface. `--btn-hover` is a see-through tint |
| `--card-bg` | `--page` | Dialogs, cards, the current tab |
| `--popover-bg` | `--page` | |
| `--input-bg` | **missing** | The surface of a text box |
| `--border-color` | `--rule-strong`; `--chrome-border` on bars | |
| `--text-main` | `--text` (`--heading` for headings) | |
| `--text-muted` | `--muted`; `--text-soft` for small text on bars and brushed panels | |
| `--accent-purple` | `--accent`, with `--on-accent` for text on it | The name is not the colour: it is each theme's accent |
| `--accent-cyan` | `--accent-2` or `--link` | By use |
| `--accent-green` | **missing** | "On" and "good". `--add-text` means "added", which is not the same |

**Missing from the shared file,** with proposed names: `--field-bg` (text boxes), `--hover-bg` (solid hover surface), and
the status colours `--ok`, `--warn` and `--danger`. The browser also writes red `#ef4444` directly in several places.
`data-colors="safe"` should change the status colours too; today it changes only the colours for added and removed text.

**Shared names the browser has no use for yet** stay defined: `--heading`, `--link`, `--text-soft`, `--on-accent`,
`--accent-soft`, `--rule`, `--sel`, `--mark`, `--desk-grain`, the `--*-fill` names, `--glass-desk`, `--page-shadow`,
`--chrome-border`, and the names for code, tables, quotes, changes and inverse bars.

Other names in the browser's own pages: `--start-bg` and `--app-card-bg` (start page), and `--btn-bg`, `--btn-hover` and
`--accent-color` (the `gemini://` viewer). `--tab-container-color` is a container's colour, set by the app, not by a theme.

## The eight extra themes

The values in `src/renderer/style.css` today. `--bg-primary` is the window behind, `--bg-secondary` the bars,
`--card-bg` dialogs and the current tab, and `--input-bg` text boxes. Every other shared colour has still to be designed.

| Browser name | Cyber | Obsidian | Slate | Ocean | Azure | Scarlet | Solar | Evergreen |
|---|---|---|---|---|---|---|---|---|
| `--bg-primary` | `#090b10` | `#000000` | `#1a2028` | `#070e1c` | `#06151e` | `#1f0507` | `#161205` | `#0a1c15` |
| `--bg-secondary` | `#121520` | `#0a0a0a` | `#222a34` | `#0f1c35` | `#0c2a3b` | `#3b0d12` | `#2d240c` | `#134232` |
| `--bg-hover` | `#1c2234` | `#171717` | `#2e3846` | `#182b52` | `#133e56` | `#57141b` | `#453612` | `#1b5944` |
| `--card-bg` | `#141926` | `#0d0d0d` | `#2b3440` | `#0c172d` | `#0a2230` | `#2d090d` | `#221b08` | `#164736` |
| `--popover-bg` | `#141926` | `#0d0d0d` | `#2b3440` | `#0f1c35` | `#0c2a3b` | `#3b0d12` | `#2d240c` | `#164736` |
| `--input-bg` | `#090b10` | `#000000` | `#151a21` | `#040913` | `#030d14` | `#140204` | `#0c0a02` | `#0b221a` |
| `--border-color` | `#242c42` | `#2e2e2e` | `#3f4e60` | `#2b4d91` | `#23678e` | `#96212d` | `#795d1f` | `#338768` |
| `--text-main` | `#f8fafc` | `#ffffff` | `#f1f5f9` | `#f0f7ff` | `#f0fdff` | `#fff1f2` | `#fffbeb` | `#f0fdf4` |
| `--text-muted` | `#94a3b8` | `#a3a3a3` | `#b0c0d4` | `#b8d4f6` | `#b2dff5` | `#f8c0c8` | `#eddca8` | `#a8dcc5` |
| `--accent-purple` | `#7c3aed` | `#9333ea` | `#8fb3d9` | `#3b82f6` | `#06b6d4` | `#f43f5e` | `#f59e0b` | `#50c878` |
| `--accent-cyan` | `#06b6d4` | `#06b6d4` | `#38bdf8` | `#60a5fa` | `#38bdf8` | `#fb7185` | `#fbbf24` | `#2dd4bf` |
| `--accent-green` | `#22c55e` | `#22c55e` | `#4ade80` | `#10b981` | `#34d399` | `#22c55e` | `#10b981` | `#4ade80` |

The start page keeps its own copy of the themes, and a few values differ. The table above is the one to follow, unless
the shared file is meant to match the start page.

| Theme | Start page values that differ (start page, then window) |
|---|---|
| Cyber | `--card-bg` `rgba(18, 22, 34, 0.75)` / `#141926`; `--border-color` `#28314e` / `#242c42` |
| Obsidian | `--border-color` `#262626` / `#2e2e2e`; `--text-main` `#fafafa` / `#ffffff` |
| Slate | `--card-bg` `#222a34` / `#2b3440`; `--border-color` `#3b4756` / `#3f4e60`; `--text-main` `#e4e9ef` / `#f1f5f9` |
| Ocean | `--border-color` `#24417a` / `#2b4d91` |
| Azure | `--border-color` `#1e5a7d` / `#23678e` |
| Scarlet | `--border-color` `#821c27` / `#96212d` |
| Solar | `--border-color` `#6b531c` / `#795d1f` |
| Evergreen | `--border-color` `#2e7a5e` / `#338768` |

### Contrast, against 4.7:1

"Lowest" is the weakest pairing of that text with any of the six surfaces. These are worked out from the colour values.
The Metallic and Glass figures are estimates from the layers in today's rules (the lightest and darkest stop of each),
not measurements of pictures; the real check has to measure the screen. **Bold** is under 4.7.

| Theme | Main text, lowest (on) | Muted text, lowest (on) | Metallic, estimate | Glass, estimate | White on the accent | Accent text that reaches 4.7 |
|---|---|---|---|---|---|---|
| Cyber | 15.12 (bg-hover) | 6.17 (bg-hover) | 4.71 | 4.74 | 5.70 | white |
| Obsidian | 17.93 (bg-hover) | 7.11 (bg-hover) | 5.51 | 5.55 | 5.38 | white |
| Slate | 10.83 (bg-hover) | 6.40 (bg-hover) | **4.67** | 4.74 | **2.18** | `#151a21` (8.00) |
| Ocean | 12.92 (bg-hover) | 9.15 (bg-hover) | 7.29 | 7.51 | **3.68** | `#040913` (5.42) |
| Azure | 10.91 (bg-hover) | 7.98 (bg-hover) | 6.79 | 7.19 | **2.43** | `#030d14` (8.07) |
| Scarlet | 12.57 (bg-hover) | 8.79 (bg-hover) | 7.21 | 7.45 | **3.67** | `#140204` (5.50) |
| Solar | 11.32 (bg-hover) | 8.61 (bg-hover) | 7.24 | 7.63 | **2.15** | `#0c0a02` (9.23) |
| Evergreen | 7.84 (bg-hover) | 5.36 (bg-hover) | 4.87 | 5.35 | **2.13** | `#0b221a` (7.85) |

- **White text on the accent is under 4.7 in six of the eight.** The browser writes white on the accent today (the Recon
  Apps button and main buttons). So `--on-accent` cannot be white for those six. The last column is a dark value the theme
  already has that reaches 4.7. Using it changes how those buttons look.
- Slate's quieter text in Metallic dialogs is estimated at 4.67, just under.

## Slate and Evergreen are also names in Author Desk

RT Author Desk has themes with these two names (`src/shared/themes.js`), due to join the shared set in a later release.
They need to be settled before either name is added. Author Desk describes a theme with different parts, so the rows are
the nearest match. Its top bar and panels are gradients.

**Slate** is close: the window, dialog and accent colours are the same. The top bar, lines, text and text on the accent
differ.

| Part | Browser | Author Desk | Same? |
|---|---|---|---|
| Window | `#1a2028` | `#1a2028` | yes |
| Top bar | `#222a34` | `#232b36` to `#3a4756` | no |
| Side panels | `#222a34` | `#2b3440` to `#222a34` | one end only (theirs is a gradient) |
| Dialogs and cards | `#2b3440` | `#2b3440` | yes |
| Lines | `#3f4e60` | `#46525f` | no |
| Text | `#f1f5f9` | `#e4e9ef` | no |
| Quieter text | `#b0c0d4` | `#b4c0cc` | no |
| Accent | `#8fb3d9` | `#8fb3d9` | yes |
| Text on the accent | `#ffffff` | `#10181f` | no |

**Evergreen** is not the same theme: **every surface differs**, as do the lines and text. Only the accent matches.

| Part | Browser | Author Desk | Same? |
|---|---|---|---|
| Window | `#0a1c15` | `#122a20` | no |
| Top bar | `#134232` | `#19352a` to `#315c4b` | no |
| Side panels | `#134232` | `#2a4b3d` to `#19352a` | no |
| Dialogs and cards | `#164736` | `#2a4b3d` | no |
| Lines | `#338768` | `#44705c` | no |
| Text | `#f0fdf4` | `#eaf4ee` | no |
| Quieter text | `#a8dcc5` | `#c2d8cb` | no |
| Accent | `#50c878` | `#50c878` | yes |
| Text on the accent | `#ffffff` | `#0c2018` | no |

## Aero and the two colour-blind themes stay themes

The condition for replacing them was that the shared Glass Look or Colour-safe setting give **identical** looks and
contrast. They cannot:

- **Colour-safe** changes only four colours, for added and removed text and its highlight. It cannot change a theme's
  window, bars, panels or accent.
- **Glass** is a finish drawn over a theme's colours. It does not supply a theme's colours.
- So an identical result would need another theme that already has the same colours, and none does. The closest of the
  shared ten and the eight extras to each is below. The numbers say how different each colour is (OKLab distance x 100:
  0 is the same, about 2 is just noticeable).

| Theme | Closest other theme | Window | Bars | Panels | Accent |
|---|---|---|---|---|---|
| Aero | shared mist | 13 | 7 | 2 | 12 |
| Colour-blind blue and orange | Ocean | 2 | 4 | 11 | 12 |
| Colour-blind cyan and magenta | shared dusk | 0 | 3 | 7 | 13 |

Their values:

| Browser name | Aero | Colour-blind blue and orange | Colour-blind cyan and magenta |
|---|---|---|---|
| `--bg-primary` | `#9ec0df` | `#0c131c` | `#110e19` |
| `--bg-secondary` | `#d3e4f5` | `#182638` | `#211a30` |
| `--bg-hover` | `#bdd7ef` | `#243954` | `#2f2545` |
| `--card-bg` | `#eaf2fb` | `#20334a` | `#2c2340` |
| `--popover-bg` | `#d3e4f5` | `#182638` | `#211a30` |
| `--input-bg` | `#ffffff` | `#0a1017` | `#0d0b14` |
| `--border-color` | `#82a8c7` | `#3d5e88` | `#55427a` |
| `--text-main` | `#08131e` | `#f8fafc` | `#fbf7fc` |
| `--text-muted` | `#1c364e` | `#b8cde8` | `#d0c4dc` |
| `--accent-purple` | `#1d4ed8` | `#0072b2` | `#cc79a7` |
| `--accent-cyan` | `#0284c7` | `#56b4e9` | `#009e73` |
| `--accent-green` | `#0d9488` | `#e69f00` | `#f0e442` |

## Still open

Not decided here:

- **Which Metallic and Glass the browser uses:** its own rules, or the shared ones. The selector map above is needed for
  the shared ones. With the browser's own rules, only the themes and colour names are shared.
- **Auto,** which follows the system's light or dark setting. The browser has no such choice today.

## What recon-theme is asked to add

1. The eight themes, with ids `cyber`, `obsidian`, `slate`, `ocean`, `azure`, `scarlet`, `solar`, `evergreen`, each with
   every shared name and its block for `.toolbar, .tabstrip, .sidebar`, so they look as they do here.
2. One agreed Slate and one agreed Evergreen.
3. `--field-bg`, `--hover-bg`, `--ok`, `--warn` and `--danger`, and Colour-safe values for the last three.
4. An `--on-accent` for each theme that reaches 4.7:1.
5. The new themes in its contrast tests and its Looks test, at 4.7:1 or better.
6. If the shared Looks are chosen for the browser: the selectors above, only under `data-app="recon-browser"`, added
   beside Reader's so nothing Reader's copy produces changes.

An alias in the browser such as `--text-main: var(--text)` must be declared on `:root` **and** on
`.toolbar, .tabstrip, .sidebar`. Declared on `:root` alone it keeps the root's value, even inside a bar that sets its
own `--text`.
