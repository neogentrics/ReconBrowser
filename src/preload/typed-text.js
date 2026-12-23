'use strict';

/**
 * Session preload for web pages: says whether the person has typed something that has
 * not been sent, so that closing the tab can ask first. Only ever yes or no: what was
 * typed is not passed on, kept or saved. It runs sandboxed in the isolated world, and
 * a sandboxed preload cannot require local files, so this file stands alone.
 */
const { ipcRenderer } = require('electron');

if (['http:', 'https:', 'file:'].includes(window.location.protocol)) {
  const TYPED_INPUTS = ['text', 'email', 'url', 'tel', 'password', 'number']; // a search box is not worth asking about
  const typed = new Set();
  const sent = new WeakMap();
  let told = false;
  let timer = null;

  const holdsText = (el) => Boolean(el) && (el.tagName === 'TEXTAREA' || el.isContentEditable ||
    (el.tagName === 'INPUT' && TYPED_INPUTS.includes(el.type)));
  const textOf = (el) => (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? el.value : el.textContent);
  const unsent = (el) => el.isConnected && textOf(el).trim() !== '' &&
    textOf(el) !== (sent.has(el) ? sent.get(el) : el.defaultValue);

  const report = () => {
    const waiting = [...typed].some(unsent);
    // A page can empty a box or take it away without a word, so look again while something is there
    if (waiting && !timer) timer = setInterval(report, 1000);
    if (!waiting && timer) {
      clearInterval(timer);
      timer = null;
    }
    if (waiting === told) return;
    told = waiting;
    ipcRenderer.send('typed:state', waiting);
  };

  window.addEventListener('input', (event) => {
    if (!event.isTrusted) return; // a script filling a box in is not the person typing
    const el = event.composedPath()[0];
    if (!holdsText(el)) return;
    typed.add(el);
    report();
  }, true);

  window.addEventListener('submit', (event) => {
    for (const el of typed) if (el.form === event.target || event.target.contains?.(el)) sent.set(el, textOf(el));
    report();
  }, true);

  window.addEventListener('reset', () => setTimeout(report), true);
}
