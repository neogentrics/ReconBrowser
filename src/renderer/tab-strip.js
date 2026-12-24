// The tab strip with many tabs and more than one window: scrolling, the list of all
// tabs, and dragging tabs about. Loaded after renderer.js and right-click.js.

const TAB_DRAG = 'application/x-recon-tab';
const TAB_DRAG_PINNED = 'application/x-recon-tab-pinned';
const tabStripEl = document.getElementById('tab-strip');
const btnAllTabs = document.getElementById('btn-all-tabs');
let draggedTab = null; // { tabEl, token } while a tab of this window is being dragged

// ---- a strip that scrolls -----------------------------------------------------

/** Scrolls the strip, and nothing else, so this tab can be seen. */
function showTabInStrip(tabEl) {
  const strip = tabsContainer.getBoundingClientRect();
  const box = tabEl.getBoundingClientRect();
  if (box.left < strip.left) tabsContainer.scrollLeft -= strip.left - box.left;
  else if (box.right > strip.right) tabsContainer.scrollLeft += box.right - strip.right;
}

/** The list button is there only when the tabs do not all fit. */
function updateAllTabsButton() {
  const room = tabsContainer.clientWidth + (btnAllTabs.hidden ? 0 : btnAllTabs.offsetWidth);
  const over = tabsContainer.scrollWidth > room + 1;
  if (over) btnAllTabs.textContent = `All ${shownTabs().length} ▾`;
  btnAllTabs.hidden = !over;
}

const showActiveTab = () => {
  const active = tabs.get(activeTabId);
  if (active) showTabInStrip(active.tabEl);
};

/** Keeps the button right. The strip stays where it was scrolled to, unless the button coming or going changed its width. */
function tabStripChanged() {
  const was = btnAllTabs.hidden;
  updateAllTabsButton();
  if (btnAllTabs.hidden !== was) showActiveTab();
}

// An ordinary mouse wheel only turns up and down
tabStripEl.addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
  tabsContainer.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 40 : 1);
  e.preventDefault();
}, { passive: false });

let stripFrame = 0;
const stripSoon = () => {
  if (!stripFrame) stripFrame = requestAnimationFrame(() => { stripFrame = 0; tabStripChanged(); });
};
// Tabs added, removed or hidden by a workspace, and titles that change their width
new MutationObserver((changes) => {
  if (changes.some(c => c.type === 'childList' || c.attributeName === 'style')) stripSoon();
}).observe(tabsContainer, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
window.addEventListener('resize', () => { updateAllTabsButton(); showActiveTab(); });

btnAllTabs.addEventListener('click', async () => {
  const box = btnAllTabs.getBoundingClientRect();
  const list = shownTabs().map(tab => ({ id: tab.id, title: tab.title, active: tab.id === activeTabId }));
  const choice = await pickFromMenu('all-tabs', { tabs: list }, { x: box.left, y: box.bottom });
  if (choice && tabs.has(choice.value)) switchTab(choice.value);
});

// ---- moving a tab -------------------------------------------------------------

/** Holds a tab out for another window, under a name only this drag carries. */
function offerTab(tab) {
  const token = crypto.randomUUID();
  ipcRenderer.send('tab-move:offer', { token, tab: {
    tabId: tab.id, url: currentTabAddress(tab), containerId: tab.containerId, isEphemeral: tab.isEphemeral,
    partitionKey: tab.partitionKey, pinned: Boolean(tab.pinned), muted: Boolean(tab.muted), typed: hasUnsentText(tab)
  } });
  return token;
}

/** Sends a tab to a window of its own; `at` is where on the screen it was let go. */
function moveTabToNewWindow(token, at = null) {
  return ipcRenderer.invoke('tab-move:detach', { token, at });
}

/** Opens a tab that came from another window, before the tab numbered `index` or at the end. */
function adoptTab(moved, index = null) {
  const [first] = tabs.values();
  // A window just opened for this tab does not also need its untouched start tab
  const spare = index === null && tabs.size === 1 && first.url.includes('startpage.html') && !first.isEphemeral ? first : null;
  const before = index === null ? null : shownTabs()[index];
  const id = createTab(moved.url, true, moved.containerId, moved.isEphemeral, null, moved.partitionKey);
  const tab = tabs.get(id);
  if (before) tabsContainer.insertBefore(tab.tabEl, before.tabEl);
  if (moved.pinned) setTabPinned(tab, true);
  else keepPinnedTabsFirst();
  if (moved.muted) setTabMuted(tab, true);
  if (spare) closeTab(spare.id, { remember: false });
  stripSoon();
  return id;
}

ipcRenderer.on('adopt-tab', (_event, moved) => adoptTab(moved));
ipcRenderer.on('tab-moved-away', (_event, { tabId }) => closeTab(tabId, { remember: false, moved: true, sure: true }));

tabsContainer.addEventListener('dragstart', (e) => {
  const tabEl = e.target.closest?.('.tab');
  const tab = tabEl && tabs.get(Number(tabEl.getAttribute('data-tab-id')));
  if (!tab) return;
  draggedTab = { tabEl, token: offerTab(tab) };
  tabEl.classList.add('tab-dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData(TAB_DRAG, draggedTab.token);
  if (tab.pinned) e.dataTransfer.setData(TAB_DRAG_PINNED, '1');
});

const clearLandingMarks = () => document.querySelectorAll('.tab').forEach(t => t.classList.remove('tab-drag-over-left', 'tab-drag-over-right'));

/** Which tab this drag would land before, among the tabs on screen. */
function landing(e) {
  const list = shownTabs();
  const at = tabOrder.landingIndex(list.map(t => t.tabEl.getBoundingClientRect()), e.clientX,
    list.map(isPinnedTab), e.dataTransfer.types.includes(TAB_DRAG_PINNED));
  return { list, at };
}

// Going from a tab's title to its close button enters a new element, which has to accept the drag too
tabStripEl.addEventListener('dragenter', (e) => {
  if (e.dataTransfer.types.includes(TAB_DRAG)) e.preventDefault();
});

tabStripEl.addEventListener('dragover', (e) => {
  if (!e.dataTransfer.types.includes(TAB_DRAG)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  // Near an end, the strip moves along so any place can be reached
  const strip = tabsContainer.getBoundingClientRect();
  if (e.clientX < strip.left + 48) tabsContainer.scrollLeft -= 24;
  else if (e.clientX > strip.right - 48) tabsContainer.scrollLeft += 24;
  clearLandingMarks();
  const { list, at } = landing(e);
  if (at < list.length) list[at].tabEl.classList.add('tab-drag-over-left');
  else list.at(-1)?.tabEl.classList.add('tab-drag-over-right');
});

tabStripEl.addEventListener('dragleave', (e) => {
  if (!tabStripEl.contains(e.relatedTarget)) clearLandingMarks();
});

tabStripEl.addEventListener('drop', async (e) => {
  const token = e.dataTransfer.getData(TAB_DRAG);
  if (!token) return;
  e.preventDefault();
  clearLandingMarks();
  const { list, at } = landing(e);
  if (draggedTab?.token === token) {
    const before = list[at]?.tabEl || null;
    if (before !== draggedTab.tabEl) tabsContainer.insertBefore(draggedTab.tabEl, before);
    keepPinnedTabsFirst();
    return;
  }
  const moved = await ipcRenderer.invoke('tab-move:take', { token });
  if (moved) adoptTab(moved, Math.min(at, shownTabs().length));
});

tabsContainer.addEventListener('dragend', (e) => {
  clearLandingMarks();
  const drag = draggedTab;
  draggedTab = null;
  if (!drag) return;
  drag.tabEl.classList.remove('tab-dragging');
  // Let go away from any strip: outside the window, or well down into the page
  const outside = e.screenX < window.screenX || e.screenX > window.screenX + window.outerWidth ||
    e.screenY < window.screenY || e.screenY > window.screenY + window.outerHeight;
  const below = e.clientY > tabStripEl.getBoundingClientRect().bottom + 60;
  const cancelled = e.screenX === 0 && e.screenY === 0;
  if (e.dataTransfer.dropEffect === 'none' && !cancelled && (outside || below) && tabs.size > 1) {
    moveTabToNewWindow(drag.token, { x: e.screenX, y: e.screenY });
  } else {
    ipcRenderer.send('tab-move:end', { token: drag.token });
  }
});

stripSoon();
