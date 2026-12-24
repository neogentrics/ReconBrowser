// Find in page, zoom and printing for the showing tab. The menu calls these, so the
// shortcuts work while the page itself has the keyboard.
((root) => {
  const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

  /** The next zoom up (1) or down (-1) from here, or back to actual size (0). */
  function nextZoom(current, direction) {
    if (!direction) return 1;
    if (direction > 0) return STEPS.find(step => step > current + 0.005) ?? STEPS[STEPS.length - 1];
    return [...STEPS].reverse().find(step => step < current - 0.005) ?? STEPS[0];
  }

  function attach({ document, activeTab, toast }) {
    const bar = document.getElementById('find-bar');
    const input = document.getElementById('find-input');
    const count = document.getElementById('find-count');
    const badge = document.getElementById('btn-zoom');
    const wrap = badge.parentElement;
    let searched = null; // the page being searched
    let lastText = '';

    const page = () => activeTab()?.webviewEl || null;
    // A page that is not ready yet answers none of these
    const onPage = (work) => { try { return work(); } catch { return undefined; } };

    function showZoom() {
      const factor = onPage(() => page()?.getZoomFactor()) || 1;
      const zoomed = Math.abs(factor - 1) > 0.005;
      badge.hidden = !zoomed;
      badge.textContent = `${Math.round(factor * 100)}%`;
      wrap.classList.toggle('zoomed', zoomed);
    }

    function zoom(direction) {
      const view = page();
      if (!view) return;
      onPage(() => view.setZoomFactor(nextZoom(view.getZoomFactor(), direction)));
      showZoom();
    }

    const found = ({ result }) => {
      if (!input.value) return;
      count.textContent = result.matches ? `${result.activeMatchOrdinal} of ${result.matches}` : 'No matches';
    };

    function search(forward = true) {
      const view = page();
      const text = input.value;
      if (!view) return;
      if (!text) {
        onPage(() => view.stopFindInPage('clearSelection'));
        count.textContent = '';
        lastText = '';
        return;
      }
      onPage(() => view.findInPage(text, { forward, findNext: text !== lastText }));
      lastText = text;
    }

    function closeFind({ toPage = true } = {}) {
      if (bar.hidden) return;
      bar.hidden = true;
      const view = searched;
      searched = null;
      lastText = '';
      count.textContent = '';
      if (!view) return;
      view.removeEventListener('found-in-page', found);
      onPage(() => view.stopFindInPage('keepSelection'));
      if (toPage) onPage(() => view.focus());
    }

    function openFind() {
      const view = page();
      if (!view || document.querySelector('dialog:modal')) return;
      if (activeTab().readerActive) return toast('Leave Reader View to search the page.');
      if (searched !== view) {
        closeFind({ toPage: false });
        searched = view;
        view.addEventListener('found-in-page', found);
      }
      const area = view.getBoundingClientRect();
      bar.style.top = `${area.top + 8}px`;
      bar.style.right = `${Math.max(8, document.documentElement.clientWidth - area.right + 16)}px`;
      bar.hidden = false;
      onPage(() => view.blur());
      input.focus();
      input.select();
      lastText = '';
      search();
    }

    function findAgain(forward) {
      if (bar.hidden) return openFind();
      search(forward);
    }

    function print() {
      const view = page();
      if (!view) return;
      // Closing the system's print window is not a fault
      Promise.resolve(onPage(() => view.print())).catch((err) => {
        if (!/cancel/i.test(err?.message || '')) toast(`The page could not be printed: ${err.message}`);
      });
    }

    input.addEventListener('input', () => search());
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); search(!e.shiftKey); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
    });
    document.getElementById('find-previous').addEventListener('click', () => search(false));
    document.getElementById('find-next').addEventListener('click', () => search(true));
    document.getElementById('find-close').addEventListener('click', () => closeFind());
    badge.addEventListener('click', () => zoom(0));

    return {
      openFind,
      closeFind,
      findAgain,
      zoom,
      print,
      /** Another tab is showing, or this one went somewhere else. */
      pageChanged() {
        closeFind({ toPage: false });
        showZoom();
        // A site's kept zoom is applied a moment after its page arrives
        setTimeout(showZoom, 400);
      }
    };
  }

  const pageTools = { STEPS, nextZoom, attach };
  if (typeof module !== 'undefined' && module.exports) module.exports = pageTools;
  root.pageTools = pageTools;
})(globalThis);
