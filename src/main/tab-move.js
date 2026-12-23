'use strict';

/**
 * A tab on its way from one window to another. The window it leaves offers it under
 * a random name when a drag starts; the window it lands in asks for it by that name,
 * which is all the drag itself carries. A web page cannot ask: it has no way in here.
 * Has no Electron import.
 */

const text = (value, most) => typeof value === 'string' && value.length > 0 && value.length <= most;

/** What is kept of an offered tab, or null when it is not one. */
function cleanTab(tab) {
  if (!tab || typeof tab !== 'object' || !Number.isInteger(tab.tabId)) return null;
  if (!text(tab.url, 2000000) || !text(tab.containerId, 200)) return null;
  const isEphemeral = tab.isEphemeral === true;
  // A private tab keeps its own in-memory storage, so it stays signed in where it lands
  const partitionKey = isEphemeral && text(tab.partitionKey, 200) && tab.partitionKey.startsWith('recon_ephemeral_')
    ? tab.partitionKey : null;
  return {
    tabId: tab.tabId, url: tab.url, containerId: tab.containerId, isEphemeral, partitionKey,
    pinned: tab.pinned === true, muted: tab.muted === true
  };
}

class TabMoves {
  constructor() {
    this.offers = new Map(); // name -> { from, tab }
  }

  offer(from, token, tab) {
    const clean = cleanTab(tab);
    if (!clean || !text(token, 64)) return false;
    // One drag at a time in a window
    for (const [name, one] of this.offers) if (one.from === from) this.offers.delete(name);
    this.offers.set(token, { from, tab: clean });
    return true;
  }

  /** The offer, once. A window cannot take its own tab: that is only a reorder. */
  take(token, by = null) {
    const one = this.offers.get(token);
    if (!one || one.from === by) return null;
    this.offers.delete(token);
    return one;
  }

  end(token) {
    this.offers.delete(token);
  }
}

module.exports = { TabMoves, cleanTab };
