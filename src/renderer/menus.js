// The toolbar's drop-down menus. One rule for all of them: only one is open, and
// anything done outside it closes it. Loaded as a plain script before renderer.js.
(function (root) {
  /**
   * @param {{name: string, parts: () => any[], isOpen: () => boolean, close: () => void}[]} menus
   *        `parts` are the elements that belong to a menu: its panel and its button.
   */
  function createMenus(menus) {
    const holds = (menu, target) => menu.parts().some(part => part && part.contains(target));

    /** Closes every open menu but the one named. Returns true if one was closed. */
    function closeAll(except = null) {
      let closed = false;
      for (const menu of menus) {
        if (menu.name !== except && menu.isOpen()) {
          menu.close();
          closed = true;
        }
      }
      return closed;
    }

    /** Something was clicked: keep only the menu it was in, or whose button it was. */
    function clicked(target) {
      closeAll(menus.find(menu => holds(menu, target))?.name ?? null);
    }

    return { closeAll, clicked };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { createMenus };
  root.createMenus = createMenus;
})(globalThis);
