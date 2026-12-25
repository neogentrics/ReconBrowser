// Which theme a saved name means. The list of themes is the shared one,
// shared/theme/themes.json: no theme needs to be named anywhere else.
// Loaded as a plain script before renderer.js, and by the main process.
(function (root) {
  const DEFAULT_THEME = 'cyber';

  // Colours come in families, each with a light and a dark theme, and Light, Dark or Auto is a choice of its own.
  // AUTO is what versions before 1.19 saved instead of a theme to follow the computer. It is still understood.
  const AUTO = 'system';
  const MODES = ['light', 'dark', 'auto'];
  const ASPECTS = ['solid', 'metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon'];

  // Names this browser saved before the shared themes that now mean another
  // theme. The shared list has its own "red" and "aero", so these apply only to
  // a name saved the old way. Other old names are aliases in the list.
  const RENAMED = { red: 'crimson', aero: 'aero-sky' };

  // Marks a saved name as one of the shared ids
  const NAMING_KEY = 'recon_theme_names';
  const NAMING = '2';

  // The names versions before 1.19 know, so that a backup or a synced folder they read keeps the theme
  const KNEW = new Set(['light', 'sepia', 'mist', 'dark', 'forest', 'dusk', 'blue', 'red', 'yellow', 'contrast', 'cyber', 'obsidian', 'slate', 'plum', 'ocean', 'azure', 'evergreen', 'evergreen-soft', 'crimson', 'scarlet', 'solar', 'aero', 'aero-sky', 'blue-orange', 'colour-blind-blue-orange', 'colour-blind-cyan-magenta']);

  /** The list's entry for a saved name; the default theme's for an unknown one. */
  function findTheme(list, saved, { earlier = false } = {}) {
    const name = earlier && Object.hasOwn(RENAMED, saved) ? RENAMED[saved] : saved;
    return list.themes.find(t => t.id === name || t.aliases.includes(name))
      || list.themes.find(t => t.id === DEFAULT_THEME);
  }

  const familyOf = (list, entry) => list.families.find(f => f.id === entry.family);

  /**
   * The theme to draw for a saved name and mode, `{ entry, mode }`. On auto it is
   * the light or dark theme of the saved one's family, as the computer is now.
   * A name saved without a mode keeps the version it had.
   */
  function shown(list, saved, mode, dark) {
    const base = saved === AUTO ? findTheme(list, 'dark') : findTheme(list, saved);
    const now = saved === AUTO ? 'auto' : (MODES.includes(mode) ? mode : base.tone);
    const version = now === 'auto' ? (dark ? 'dark' : 'light') : now;
    return { entry: findTheme(list, familyOf(list, base)[version]), mode: now };
  }

  /** For a saved theme that the shared list took out: what to tell the person, once. Otherwise null. */
  function replacedNotice(list, saved) {
    const now = list.themes.find(t => t.replaces?.includes(saved));
    if (!now) return null;
    const old = saved.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    const family = familyOf(list, now).label;
    return old === family
      ? `${family} has new colours. You can change them under Settings, Appearance.`
      : `${old} is now ${family}. You can change it under Settings, Appearance.`;
  }

  const validAspect = (aspect) => (ASPECTS.includes(aspect) ? aspect : ASPECTS[0]);

  /** The finish to draw. A flat theme (High Contrast) takes none. */
  const surfaceFor = (entry, aspect) => (entry.flat ? 'solid' : validAspect(aspect));

  /** Renames a theme saved before the shared themes. Does it once. */
  function migrate(storage, list) {
    if (storage.getItem(NAMING_KEY) === NAMING) return;
    const saved = storage.getItem('recon_theme');
    if (saved !== null && saved !== AUTO) storage.setItem('recon_theme', findTheme(list, saved, { earlier: true }).id);
    storage.setItem(NAMING_KEY, NAMING);
  }

  /**
   * What a backup or folder sync carries. `theme` is the name an earlier version
   * knows, where it has one. `themeId` is the shared id.
   */
  function toSettings(list, saved, mode) {
    if (!saved) return { theme: saved, themeId: undefined };
    if (saved === AUTO) return { theme: AUTO, themeId: AUTO };
    const entry = findTheme(list, saved);
    const { id, aliases } = entry;
    const extra = MODES.includes(mode) ? { themeMode: mode } : {};
    if (mode === 'auto') return { theme: AUTO, themeId: id, ...extra };
    const renamed = Object.keys(RENAMED).find(name => RENAMED[name] === id || aliases.includes(RENAMED[name]));
    const spelt = aliases.find(a => a.startsWith('colorblind-'));
    const theme = renamed || spelt || (KNEW.has(id) ? id : aliases.find(a => KNEW.has(a)) || id);
    return { theme, themeId: id, ...extra };
  }

  /** The theme in a backup or in synced settings, or null if they name none. */
  function fromSettings(list, settings = {}) {
    if (settings.themeId === AUTO) return AUTO;
    if (settings.themeId) return findTheme(list, settings.themeId).id;
    return settings.theme ? findTheme(list, settings.theme, { earlier: true }).id : null;
  }

  const api = { DEFAULT_THEME, AUTO, MODES, ASPECTS, findTheme, shown, replacedNotice, validAspect, surfaceFor, migrate, toSettings, fromSettings };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.themeChoice = api;
})(globalThis);
