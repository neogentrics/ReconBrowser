'use strict';

/**
 * Session preload for web pages: says what the person's own click or key asked for, so that
 * a page opening or going somewhere else can be told apart from it (#128). Only the address
 * of the clicked link or the sent form is passed on. It runs sandboxed in the isolated
 * world, before the page's own scripts, and a sandboxed preload cannot require local files.
 */
const { ipcRenderer } = require('electron');

if (['http:', 'https:'].includes(window.location.protocol)) {
  // Waited for, so that it arrives before what the click goes on to do
  const tell = (kind, url = '') => ipcRenderer.sendSync('click:note', { kind, url });

  const resolve = (address) => {
    try {
      return new URL(address, document.baseURI).href;
    } catch {
      return '';
    }
  };

  // A see-through link laid over the page is not a link anybody chose
  const covers = (link) => {
    const box = link.getBoundingClientRect();
    return box.width * box.height > 0.5 * window.innerWidth * window.innerHeight &&
      !String(link.textContent).trim() && !link.querySelector('img, svg, video, picture, canvas');
  };

  const clicked = (event) => {
    if (!event.isTrusted) return; // a script clicking is not the person
    const link = event.composedPath().find(n => (n.localName === 'a' || n.localName === 'area') && n.hasAttribute('href'));
    if (link && !covers(link)) tell('link', resolve(link.getAttribute('href')));
    else tell('touch');
  };
  window.addEventListener('click', clicked, true);
  window.addEventListener('auxclick', clicked, true);
  window.addEventListener('pointerdown', (event) => { if (event.isTrusted) tell('touch'); }, true);
  window.addEventListener('keydown', (event) => {
    if (event.isTrusted && (event.key === 'Enter' || event.key === ' ')) tell('touch');
  }, true);

  window.addEventListener('submit', (event) => {
    if (!event.isTrusted) return;
    const form = event.target;
    // Read as attributes: a field named "action" hides the property
    const action = event.submitter?.getAttribute('formaction') ?? form.getAttribute?.('action');
    tell('form', resolve(action || window.location.href));
  }, true);
}
