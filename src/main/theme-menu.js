'use strict';

const { DEFAULT_THEME } = require('../renderer/theme-choice');

/**
 * The View > Themes menu: Light, Dark and Auto, then every colour family in the
 * shared list, in its order, with a line between its groups. `choose(value,
 * window)` gets 'mode:dark' or 'family:plum'.
 */
function themeMenuItems(list, choose) {
  const item = (label, value) => ({ label, click: (_item, win) => choose(value, win) });
  const usual = list.themes.find(t => t.id === DEFAULT_THEME).family;
  return [
    item('Light', 'mode:light'),
    item('Dark', 'mode:dark'),
    item('Auto (as the computer is)', 'mode:auto'),
    ...list.groups.flatMap(group => [
      { type: 'separator' },
      ...list.families.filter(f => f.group === group.id).map(f => item(f.id === usual ? `${f.label} (Default)` : f.label, `family:${f.id}`))
    ])
  ];
}

module.exports = { themeMenuItems };
