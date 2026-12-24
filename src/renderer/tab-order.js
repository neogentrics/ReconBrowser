// What the tab menu works out about tabs, apart from the page: which tabs a command
// closes, where pinned tabs sit, and which closed tabs can be reopened.
// Loaded as a plain script before renderer.js.
(function (root) {
  const MOST_CLOSED = 25;

  /** The same tabs with the pinned ones first. Neither group changes its own order. */
  const pinnedFirst = (list, isPinned) => [...list.filter(isPinned), ...list.filter(t => !isPinned(t))];

  /**
   * Which tabs "Close other tabs" or "Close tabs to the right" closes. `shown` is the
   * tab strip as it appears, left to right. Pinned tabs are kept.
   */
  function tabsToClose(command, shown, clicked, isPinned) {
    const at = shown.indexOf(clicked);
    if (at < 0) return [];
    const from = command === 'close-right' ? shown.slice(at + 1) : shown.filter(t => t !== clicked);
    return from.filter(t => !isPinned(t));
  }

  /**
   * Closed tabs that can be brought back. A private tab is never remembered, and
   * there is nothing to bring back from an untouched start page.
   */
  function rememberClosed(closed, tab) {
    if (tab.isEphemeral || !tab.url || tab.url.includes('startpage.html')) return closed;
    return [...closed, tab].slice(-MOST_CLOSED);
  }

  /** The tab closed most recently in this workspace, or null. */
  function lastClosedIn(closed, workspaceId) {
    for (let i = closed.length - 1; i >= 0; i--) {
      if (closed[i].workspaceId === workspaceId) return closed[i];
    }
    return null;
  }

  /**
   * Where a dragged tab would land: the number of the tab it goes before, or the count
   * for the end. `boxes` are the tabs left to right. A pinned tab lands among the
   * pinned ones and any other after them.
   */
  function landingIndex(boxes, x, pinned, draggedPinned) {
    let at = boxes.findIndex(box => x < box.left + box.width / 2);
    if (at < 0) at = boxes.length;
    const count = pinned.filter(Boolean).length;
    return draggedPinned ? Math.min(at, count) : Math.max(at, count);
  }

  const tabOrder = { landingIndex, pinnedFirst, tabsToClose, rememberClosed, lastClosedIn, MOST_CLOSED };
  if (typeof module !== 'undefined' && module.exports) module.exports = tabOrder;
  root.tabOrder = tabOrder;
})(globalThis);
