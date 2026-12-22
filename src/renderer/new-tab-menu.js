// The menu beside the "+" button: a normal tab, an ephemeral tab that burns when closed, or a tab in one of the person's containers.
// A plain click on "+" still opens a normal tab. This menu opens from the small arrow, from a right-click on "+", or from holding "+".
// Loaded as a plain script before renderer.js, and by the tests, which give it a document.
(function (root) {
  const LONG_PRESS_MS = 500;

  /** How a shortcut is written on this computer. */
  const shortcut = (keys, mac = /Mac/i.test(root.navigator?.platform || '')) => (mac ? `Cmd+${keys}` : `Ctrl+${keys}`);

  /** The containers to offer: every one but the default, which is what a normal tab already is. */
  const offered = (containers) => (Array.isArray(containers) ? containers : []).filter(c => c && c.id && c.id !== 'default' && c.id !== 'ephemeral');

  /**
   * @param {object} o
   * @param {HTMLElement} o.plus     the "+" button
   * @param {HTMLElement} o.arrow    the arrow button
   * @param {HTMLElement} o.menu     the (empty) menu element, role="menu"
   * @param {() => object[]} o.containers  the person's containers, now
   * @param {{newTab: Function, newEphemeral: Function, newContainer: (id: string) => void, manage: Function}} o.actions
   * @param {boolean} [o.mac]
   */
  function createNewTabMenu({ plus, arrow, menu, containers, actions, mac }) {
    const doc = menu.ownerDocument;
    const make = (tag, props = {}, ...kids) => {
      const node = doc.createElement(tag);
      for (const [k, v] of Object.entries(props)) {
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'style') Object.assign(node.style, v);
        else node.setAttribute(k, v);
      }
      node.append(...kids);
      return node;
    };

    let sub = null;       // the list of containers, when it is open
    let long = false;     // the last press on "+" was a long one: its click is not a new tab

    const isOpen = () => !['', 'none'].includes(menu.style.display);
    const items = () => [...menu.querySelectorAll('[role="menuitem"]')].filter(el => !el.closest('[hidden]'));

    function close({ focus = false } = {}) {
      menu.style.display = 'none';
      arrow.setAttribute('aria-expanded', 'false');
      if (sub) sub.hidden = true;
      menu.querySelector('[data-kind="container"]')?.setAttribute('aria-expanded', 'false');
      if (focus) arrow.focus();
    }

    const run = (action) => () => { close(); action(); };

    const entry = (kind, title, hint, keys, onPick) => {
      const row = make('button', { type: 'button', role: 'menuitem', class: 'new-tab-item', 'data-kind': kind, tabindex: '-1' },
        make('span', { class: 'new-tab-item-title', text: title }),
        make('span', { class: 'new-tab-item-keys', text: keys || '', 'aria-hidden': keys ? 'false' : 'true' }),
        make('span', { class: 'new-tab-item-hint', text: hint }));
      if (keys) row.setAttribute('aria-keyshortcuts', keys.replace('Ctrl', 'Control'));
      row.addEventListener('click', onPick);
      return row;
    };

    function fill() {
      menu.replaceChildren();
      menu.append(
        entry('normal', 'New tab', 'A normal tab.', shortcut('T', mac), run(actions.newTab)),
        entry('ephemeral', 'New ephemeral tab (burns when closed)', 'Nothing is kept: history, cookies, cache and form data are wiped when the tab closes.', shortcut('Shift+N', mac), run(actions.newEphemeral))
      );
      const list = offered(containers());
      const parent = entry('container', 'New container tab', 'Opens in one of your containers, which keeps its own logins and cookies apart.', '', () => toggleContainers());
      parent.setAttribute('aria-haspopup', 'true');
      parent.setAttribute('aria-expanded', 'false');
      parent.append(make('span', { class: 'new-tab-item-more', text: '▸', 'aria-hidden': 'true' }));
      sub = make('div', { class: 'new-tab-sub', role: 'group', 'aria-label': 'Containers' });
      sub.hidden = true;
      for (const c of list) {
        const row = make('button', { type: 'button', role: 'menuitem', class: 'new-tab-item new-tab-container', 'data-container': c.id, tabindex: '-1' },
          make('span', { class: 'new-tab-dot', style: { backgroundColor: c.color || 'currentColor' }, 'aria-hidden': 'true' }),
          make('span', { class: 'new-tab-item-title', text: c.name }));
        row.addEventListener('click', run(() => actions.newContainer(c.id)));
        sub.append(row);
      }
      if (!list.length) sub.append(make('span', { class: 'new-tab-item-hint', text: 'You have no containers yet.' }));
      sub.append(entry('manage', 'Manage containers…', '', '', run(actions.manage)));
      menu.append(parent, sub);
    }

    function toggleContainers(open = sub.hidden) {
      sub.hidden = !open;
      menu.querySelector('[data-kind="container"]').setAttribute('aria-expanded', String(open));
      if (open) sub.querySelector('[role="menuitem"]')?.focus();
    }

    function openAt(anchor) {
      fill();
      menu.style.display = 'block';
      arrow.setAttribute('aria-expanded', 'true');
      const rect = anchor.getBoundingClientRect();
      const width = menu.offsetWidth || 300;
      const left = Math.max(4, Math.min(rect.left, (root.innerWidth || 1024) - width - 4));
      Object.assign(menu.style, { left: `${left}px`, top: `${rect.bottom + 4}px` });
      items()[0]?.focus();
    }

    arrow.addEventListener('click', (e) => { e.stopPropagation(); if (isOpen()) close(); else openAt(plus); });
    arrow.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); openAt(plus); }
    });
    plus.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); openAt(plus); }
    });
    plus.addEventListener('contextmenu', (e) => { e.preventDefault(); openAt(plus); });

    // Holding "+" opens the menu; letting go afterwards does not also open a tab
    let timer = null;
    plus.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      long = false;
      timer = root.setTimeout(() => { long = true; openAt(plus); }, LONG_PRESS_MS);
    });
    const cancel = () => { root.clearTimeout(timer); timer = null; };
    plus.addEventListener('pointerup', cancel);
    plus.addEventListener('pointerleave', cancel);
    plus.addEventListener('pointercancel', cancel);
    plus.addEventListener('click', (e) => {
      if (long) { long = false; e.preventDefault(); e.stopImmediatePropagation(); return; }
      close();
    }, true);

    menu.addEventListener('keydown', (e) => {
      const list = items();
      const at = list.indexOf(doc.activeElement);
      const move = (to) => { e.preventDefault(); list[(to + list.length) % list.length]?.focus(); };
      if (e.key === 'ArrowDown') move(at + 1);
      else if (e.key === 'ArrowUp') move(at - 1);
      else if (e.key === 'Home') move(0);
      else if (e.key === 'End') move(list.length - 1);
      else if (e.key === 'ArrowRight' && doc.activeElement?.dataset.kind === 'container') { e.preventDefault(); toggleContainers(true); }
      else if (e.key === 'ArrowLeft' && sub && !sub.hidden) { e.preventDefault(); toggleContainers(false); menu.querySelector('[data-kind="container"]').focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close({ focus: true }); }
      else if (e.key === 'Tab') close();
    });

    return { close, isOpen, openAt: () => openAt(plus) };
  }

  const api = { createNewTabMenu, shortcut, offered, LONG_PRESS_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.newTabMenu = api;
})(globalThis);
