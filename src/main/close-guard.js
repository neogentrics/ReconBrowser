'use strict';

/**
 * What would be lost if a window closed now: text typed into a web page and not sent,
 * a form in the window with changes in it, or, when the browser goes with it, downloads
 * still running. No Electron import, so it can be tested as it is.
 */
class CloseGuard {
  /** `downloads()` is the number still running. */
  constructor({ downloads = () => 0 } = {}) {
    this.downloads = downloads;
    this.typed = new Map(); // tab's contents id -> frames with unsent text
    this.forms = new Set(); // windows with a changed form open
    this.allowed = new Set(); // windows the person has said may close
    this.downloadsAllowed = false;
  }

  /** `alive()` says whether the frame that reported it still exists. */
  note(contentsId, frameKey, waiting, alive = () => true) {
    const frames = this.typed.get(contentsId) || new Map();
    if (waiting) frames.set(frameKey, alive);
    else frames.delete(frameKey);
    if (frames.size) this.typed.set(contentsId, frames);
    else this.typed.delete(contentsId);
  }

  hasTyped(contentsId) {
    const frames = this.typed.get(contentsId);
    if (!frames) return false;
    for (const [key, alive] of frames) if (!alive()) frames.delete(key);
    return frames.size > 0;
  }

  /** The page was left, or its tab closed: what was typed there is gone. */
  forget(contentsId) {
    this.typed.delete(contentsId);
  }

  setForm(window, changed) {
    if (changed) this.forms.add(window);
    else this.forms.delete(window);
  }

  /**
   * Why the window must ask before it closes, or null. `tabs` are the contents ids of
   * its tabs; `leaving` is true when the browser stops with it.
   */
  reasons(window, { tabs, leaving }) {
    if (this.allowed.has(window)) return null;
    const typed = tabs.filter(id => this.hasTyped(id)).length;
    const form = this.forms.has(window);
    const downloads = leaving && !this.downloadsAllowed ? this.downloads() : 0;
    return typed || form || downloads ? { typed, form, downloads } : null;
  }

  /** The person said "close anyway" to what `reasons` listed. */
  allow(window, reasons) {
    this.allowed.add(window);
    if (reasons?.downloads) this.downloadsAllowed = true;
  }

  /** The person kept it open: nothing said before still stands. */
  keep() {
    this.allowed.clear();
    this.downloadsAllowed = false;
  }

  closed(window) {
    this.allowed.delete(window);
    this.forms.delete(window);
  }
}

module.exports = { CloseGuard };
