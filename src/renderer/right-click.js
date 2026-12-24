// Right-click menus on tabs, bookmarks, folders and the bookmarks bar, from the mouse or the
// keyboard (Shift+F10 or the Menu key). The menus themselves are native, from the
// main process. Only functions here: renderer.js, loaded next, calls
// wireRightClickMenus() once everything they use exists.
/* global localControl, localControlUI, tabs, activeTabId, currentActiveWorkspaceId, closedTabs:writable, activeContainers,
   tabsContainer, bookmarksBar, bookmarksList, bookmarkFolderList, bookmarksDropdown, inputDlg */

// ---- keyboard: moving between items with the arrow keys -----------------------

/** One item in a group can be reached with Tab; the arrow keys move between them. */
function setTabStop(items, current = items[0]) {
  for (const item of items) item.tabIndex = item === current ? 0 : -1;
}

function wireArrowKeys(container, selector, [back, forward]) {
  container.addEventListener('keydown', (event) => {
    if (!event.target.matches?.(selector)) return; // not a button inside an item
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.target.click();
      return;
    }
    const items = [...container.querySelectorAll(selector)].filter(el => el.style.display !== 'none');
    const at = items.indexOf(event.target);
    const to = { [back]: at - 1, [forward]: at + 1, Home: 0, End: items.length - 1 }[event.key];
    if (to === undefined || at < 0) return;
    event.preventDefault();
    const next = items[(to + items.length) % items.length];
    setTabStop(items, next);
    next.focus();
  });
}

// ---- opening a menu -----------------------------------------------------------

// Chromium sends the same "contextmenu" event for the mouse and for the keyboard
let menuKeyPressed = false;
let menuOpen = false;

function onMenuRequest(container, open) {
  container.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    const fromKeyboard = menuKeyPressed;
    menuKeyPressed = false;
    let at = null;
    if (fromKeyboard) {
      const box = event.target.getBoundingClientRect();
      at = { x: box.left, y: box.bottom };
    }
    open(event.target, at);
  });
}

/** Shows a native menu and resolves with what was chosen, or null. */
async function pickFromMenu(kind, state, at) {
  if (menuOpen) return null;
  menuOpen = true;
  try {
    return await ipcRenderer.invoke('menu:show', { kind, state, at });
  } finally {
    menuOpen = false;
  }
}

// ---- the tab menu -------------------------------------------------------------

/** The tabs on screen, left to right. Other workspaces' tabs are not among them. */
const shownTabs = () => [...tabsContainer.querySelectorAll('.tab')]
  .filter(el => el.style.display !== 'none')
  .map(el => tabs.get(Number(el.getAttribute('data-tab-id'))))
  .filter(Boolean);

const isPinnedTab = (tab) => Boolean(tab.pinned);

function duplicateTab(tab) {
  const copy = createTab(currentTabAddress(tab), true, tab.containerId, tab.isEphemeral);
  placeTabAfter(copy, tab.id);
}

function closeSeveralTabs(list, keep) {
  // Move to the tab that stays before any other is closed
  if (list.some(t => t.id === activeTabId)) switchTab(keep.id);
  // Right to left, so reopening brings them back in their places
  for (const tab of [...list].reverse()) closeTab(tab.id);
}

function reopenClosedTab() {
  const entry = tabOrder.lastClosedIn(closedTabs, currentActiveWorkspaceId);
  if (!entry) return;
  closedTabs = closedTabs.filter(other => other !== entry);
  const claudeProblem = localControl.reopenProblem(entry.containerId);
  if (claudeProblem) {
    showToast(claudeProblem);
    return;
  }
  // Without its container it would open without that container's proxy
  const known = entry.containerId === 'default' || entry.containerId === localControlUI.CONTAINER.id ||
    activeContainers.some(c => c.id === entry.containerId);
  if (!known) {
    showToast('That tab’s container has been deleted, so it was not reopened');
    return;
  }
  const id = createTab(entry.url, true, entry.containerId, false);
  const tab = tabs.get(id);
  const at = tabsContainer.querySelectorAll('.tab')[entry.position];
  if (at && at !== tab.tabEl) tabsContainer.insertBefore(tab.tabEl, at);
  if (entry.pinned) setTabPinned(tab, true);
  else keepPinnedTabsFirst();
  if (entry.muted) setTabMuted(tab, true);
}

async function showTabMenu(tab, at) {
  const shown = shownTabs();
  const choice = await pickFromMenu('tab', {
    pinned: Boolean(tab.pinned),
    muted: Boolean(tab.muted),
    canMove: tabs.size > 1,
    canCloseOthers: tabOrder.tabsToClose('close-others', shown, tab, isPinnedTab).length > 0,
    canCloseRight: tabOrder.tabsToClose('close-right', shown, tab, isPinnedTab).length > 0,
    canReopen: Boolean(tabOrder.lastClosedIn(closedTabs, currentActiveWorkspaceId))
  }, at);
  if (!choice || !tabs.has(tab.id)) return;
  const actions = {
    'new': () => placeTabAfter(createTab(null, true), tab.id),
    'duplicate': () => duplicateTab(tab),
    'pin': () => setTabPinned(tab, !tab.pinned),
    'mute': () => setTabMuted(tab, !tab.muted),
    'move-window': () => moveTabToNewWindow(offerTab(tab)),
    'close': () => closeTab(tab.id),
    'close-others': () => closeSeveralTabs(tabOrder.tabsToClose('close-others', shownTabs(), tab, isPinnedTab), tab),
    'close-right': () => closeSeveralTabs(tabOrder.tabsToClose('close-right', shownTabs(), tab, isPinnedTab), tab),
    'reopen': () => reopenClosedTab()
  };
  actions[choice.action]?.();
  // From the keyboard, stay in the tab strip
  if (at && choice.action !== 'new') (tabs.get(tab.id) || tabs.get(activeTabId))?.tabEl.focus();
}

// ---- the bookmark menus -------------------------------------------------------

/** The bookmark an item on the bar or in the list stands for. */
function bookmarkOf(element) {
  const list = loadBookmarks();
  const url = element.getAttribute('data-url');
  const at = list[Number(element.getAttribute('data-bm'))];
  return at && at.url === url ? at : list.find(b => b.url === url) || null;
}

/** Applies a change from bookmark-edits.js, or says why it can't be made. */
function applyBookmarkChange(result, done) {
  if (result.problem) {
    showToast(result.problem);
    return false;
  }
  saveBookmarks(result.list);
  showToast(done);
  return true;
}

/** Resolves with { title, url } once `check` accepts them, or null when cancelled. */
function askForBookmark(dialog, current, check) {
  if (dialog.open) return Promise.resolve(null);
  const part = (name) => dialog.querySelector(`[data-bookmark-dialog="${name}"]`);
  const form = part('form');
  const title = part('title');
  const url = part('url');
  const problem = part('problem');
  const cancel = part('cancel');
  title.value = current.title || '';
  url.value = current.url || '';
  problem.textContent = '';
  dialog.returnValue = '';
  return new Promise((resolve) => {
    const onSubmit = (event) => {
      event.preventDefault();
      const wrong = check({ title: title.value, url: url.value });
      if (wrong) problem.textContent = wrong;
      else dialog.close('ok');
    };
    const onCancel = () => dialog.close();
    // What was wrong may not be wrong any more
    const onInput = () => { problem.textContent = ''; };
    const onClose = () => {
      form.removeEventListener('input', onInput);
      form.removeEventListener('submit', onSubmit);
      cancel.removeEventListener('click', onCancel);
      dialog.removeEventListener('close', onClose);
      resolve(dialog.returnValue === 'ok' ? { title: title.value, url: url.value } : null);
    };
    form.addEventListener('input', onInput);
    form.addEventListener('submit', onSubmit);
    cancel.addEventListener('click', onCancel);
    dialog.addEventListener('close', onClose);
    dialog.showModal();
    title.focus();
    title.select();
  });
}

async function showBookmarkMenu(bookmark, at) {
  const key = { id: bookmark.id, url: bookmark.url };
  const choice = await pickFromMenu('bookmark', {
    folder: bookmarkFolders.folderOf(bookmark),
    folders: allFolders()
  }, at);
  if (!choice) return;
  if (choice.action === 'open') {
    openBookmark(key.url);
    bookmarksDropdown.style.display = 'none';
  } else if (choice.action === 'open-new') {
    openBookmarkInNewTab(key.url);
  } else if (choice.action === 'edit') {
    const typed = await askForBookmark(document.getElementById('bookmark-dlg'), bookmark,
      (values) => bookmarkEdits.editBookmark(loadBookmarks(), key, values).problem);
    if (typed) applyBookmarkChange(bookmarkEdits.editBookmark(loadBookmarks(), key, typed), 'Bookmark saved');
  } else if (choice.action === 'move' && allFolders().includes(choice.value)) {
    applyBookmarkChange(bookmarkEdits.moveBookmark(loadBookmarks(), key, choice.value), `Moved to ${choice.value}`);
  } else if (choice.action === 'delete') {
    applyBookmarkChange(bookmarkEdits.removeBookmark(loadBookmarks(), key), 'Bookmark removed');
  }
}

/** Resolves true only when the confirm button is chosen. Cancel has the keyboard first. */
function askToConfirm(dialog, { title, message, confirmLabel, cancelLabel = 'Cancel' }) {
  if (dialog.open) return Promise.resolve(false);
  const part = (name) => dialog.querySelector(`[data-confirm-dialog="${name}"]`);
  part('title').textContent = title;
  part('message').textContent = message;
  part('confirm').textContent = confirmLabel;
  part('cancel').textContent = cancelLabel;
  dialog.returnValue = '';
  return new Promise((resolve) => {
    const onConfirm = () => dialog.close('ok');
    const onCancel = () => dialog.close();
    const onClose = () => {
      part('confirm').removeEventListener('click', onConfirm);
      part('cancel').removeEventListener('click', onCancel);
      dialog.removeEventListener('close', onClose);
      resolve(dialog.returnValue === 'ok');
    };
    part('confirm').addEventListener('click', onConfirm);
    part('cancel').addEventListener('click', onCancel);
    dialog.addEventListener('close', onClose);
    dialog.showModal();
    part('cancel').focus();
  });
}

async function showFolderMenu(name, at) {
  const canChange = name !== bookmarkFolders.DEFAULT_FOLDER;
  const choice = await pickFromMenu('folder', { canChange }, at);
  if (!choice || !canChange || !allFolders().includes(name)) return;
  if (choice.action === 'rename') {
    const typed = await askForText(inputDlg, {
      title: `Rename the folder “${name}”`, label: 'Folder name', confirmLabel: 'Rename', value: name,
      // A name that can't be used is said in the dialog, which stays open
      check: (text) => folderHistory.renameFolder(folderState(), name, text).problem
    });
    if (typed) renameBookmarkFolder(name, typed);
  } else if (choice.action === 'delete') {
    const count = loadBookmarks().filter(b => bookmarkFolders.folderOf(b) === name).length;
    const yes = await askToConfirm(document.getElementById('confirm-dlg'), {
      ...folderHistory.deleteQuestion(name, count), confirmLabel: 'Delete folder'
    });
    if (yes) deleteBookmarkFolder(name);
  }
}

async function showBookmarksBarMenu(at) {
  const tab = tabs.get(activeTabId);
  const choice = await pickFromMenu('bookmarks-bar', { canBookmark: Boolean(tab) }, at);
  if (!choice) return;
  if (choice.action === 'bookmark-page') {
    const showing = tabs.get(activeTabId);
    if (showing) addBookmark(showing.url, showing.title);
  } else if (choice.action === 'new-folder') {
    const typed = await askForText(inputDlg, { title: 'New bookmark folder', label: 'Folder name', confirmLabel: 'Create folder' });
    if (typed) createFolder(typed);
  } else if (choice.action === 'hide-bar') {
    setBookmarksBarVisibility(false);
  }
}

// ---- wiring -------------------------------------------------------------------

function wireRightClickMenus() {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) menuKeyPressed = true;
  }, true);
  document.addEventListener('mousedown', () => { menuKeyPressed = false; }, true);

  onMenuRequest(tabsContainer, (target, at) => {
    const element = target.closest('.tab');
    const tab = element && tabs.get(Number(element.getAttribute('data-tab-id')));
    if (tab) showTabMenu(tab, at);
  });
  onMenuRequest(bookmarksBar, (target, at) => {
    const element = target.closest('.bookmark-bar-item');
    if (!element) {
      showBookmarksBarMenu(at);
      return;
    }
    const bookmark = bookmarkOf(element);
    if (bookmark) showBookmarkMenu(bookmark, at);
  });
  onMenuRequest(bookmarkFolderList, (target, at) => {
    const row = target.closest('.bookmark-folder-row');
    if (row) showFolderMenu(row.dataset.folder, at);
  });
  onMenuRequest(bookmarksList, (target, at) => {
    const header = target.closest('.bookmark-folder-header');
    if (header) {
      showFolderMenu(header.dataset.folder, at);
      return;
    }
    const element = target.closest('.bookmark-dropdown-item');
    const bookmark = element && bookmarkOf(element);
    if (bookmark) showBookmarkMenu(bookmark, at);
  });

  wireArrowKeys(tabsContainer, '.tab', ['ArrowLeft', 'ArrowRight']);
  wireArrowKeys(bookmarksBar, '.bookmark-bar-item', ['ArrowLeft', 'ArrowRight']);
  wireArrowKeys(bookmarksList, '.bookmark-dropdown-item', ['ArrowUp', 'ArrowDown']);
  wireArrowKeys(bookmarkFolderList, '.bookmark-folder-row', ['ArrowUp', 'ArrowDown']);
}
