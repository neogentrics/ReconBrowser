'use strict';

const { DEFAULT_THEME, AUTO } = require('../renderer/theme-choice');

/**
 * The View > Themes menu: every theme in the shared list, in its order, with a
 * line between its groups. `choose(id, window)` is called for the one picked.
 */
function themeMenuItems(list, choose) {
  return list.groups.flatMap((group, i) => [
    ...(i ? [{ type: 'separator' }] : [{ label: 'Auto', click: (_item, win) => choose(AUTO, win) }]),
    ...list.themes.filter(t => t.group === group.id).map(t => ({
      label: t.id === DEFAULT_THEME ? `${t.label} (Default)` : t.label,
      click: (_item, win) => choose(t.id, win)
    }))
  ]);
}

module.exports = { themeMenuItems };
