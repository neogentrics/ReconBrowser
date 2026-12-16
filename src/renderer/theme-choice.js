// Which theme a saved name means. The list of themes is the shared one,
// shared/theme/themes.json: no theme needs to be named anywhere else.
// Loaded as a plain script before renderer.js, and by the main process.
(function (root) {
  const DEFAULT_THEME = 'cyber';

  // Saved instead of a theme's id when the theme follows the computer's light or dark mode
  const AUTO = 'system';
  const resolve = (saved, dark) => (saved === AUTO ? (dark ? 'dark' : 'light') : saved);
  const ASPECTS = ['solid', 'metallic', 'glass', 'crystal', 'neon', 'matte', 'retro', 'holographic', 'carbon'];

  // Names this browser saved before the shared themes that now mean another
  // theme. The shared list has its own "red" and "aero", so these apply only to
  // a name saved the old way. Other old names are aliases in the list.
  const RENAMED = { red: 'crimson', aero: 'aero-sky' };

  // Marks a saved name as one of the shared ids
  const NAMING_KEY = 'recon_theme_names';
  const NAMING = '2';

  /** The list's entry for a saved name; the default theme's for an unknown one. */
  function findTheme(list, saved, { earlier = false } = {}) {
    const name = earlier && Object.hasOwn(RENAMED, saved) ? RENAMED[saved] : saved;
    return list.themes.find(t => t.id === name || t.aliases.includes(name))
      || list.themes.find(t => t.id === DEFAULT_THEME);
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
  function toSettings(list, saved) {
    if (!saved) return { theme: saved, themeId: undefined };
    if (saved === AUTO) return { theme: AUTO, themeId: AUTO };
    const id = findTheme(list, saved).id;
    const renamed = Object.keys(RENAMED).find(name => RENAMED[name] === id);
    const alias = findTheme(list, id).aliases[0];
    return { theme: renamed || alias || id, themeId: id };
  }

  /** The theme in a backup or in synced settings, or null if they name none. */
  function fromSettings(list, settings = {}) {
    if (settings.themeId === AUTO) return AUTO;
    if (settings.themeId) return findTheme(list, settings.themeId).id;
    return settings.theme ? findTheme(list, settings.theme, { earlier: true }).id : null;
  }

  const api = { DEFAULT_THEME, AUTO, resolve, ASPECTS, findTheme, validAspect, surfaceFor, migrate, toSettings, fromSettings };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.themeChoice = api;
})(globalThis);
