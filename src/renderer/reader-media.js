// Pictures, video and sound in Reader View, for a tab with a proxy of its own,
// or a Claude tab, which has rules of its own about where it may connect.
// The article is built in a document that loads nothing; this decides what its
// media may load before it is moved into the window. Loaded before renderer.js.
(function (root) {
  const WEB = /^https?:/i;
  const NOTE = 'Video and sound aren’t shown in Reader View on a tab with a proxy or on a Claude tab. Exit Reader View to play them on the page.';

  /**
   * @param {DocumentFragment} content  sanitized, and not yet in the window
   * @param {(addresses: string[]) => Promise<{proxied: boolean, pictures: object}>} load
   * @returns {Promise<boolean>} true when the article was changed to keep to the proxy
   */
  async function keepToProxy(content, load) {
    const pictures = [...content.querySelectorAll('img, video')].flatMap((element) => {
      const attribute = element.localName === 'img' ? 'src' : 'poster';
      const address = element.getAttribute(attribute);
      return address && WEB.test(address) ? [{ element, attribute, address }] : [];
    });
    let answer = null;
    try {
      answer = await load(pictures.map(p => p.address));
    } catch {
      // Not knowing is treated as proxied
    }
    if (answer?.proxied === false) return false;

    for (const { element, attribute, address } of pictures) {
      const data = answer?.pictures?.[address];
      if (data) element.setAttribute(attribute, data);
      else element.removeAttribute(attribute); // a picture then shows its description
    }
    // The window would fetch these itself when played
    for (const media of content.querySelectorAll('audio, video')) {
      if (!media.parentNode) continue;
      const note = media.ownerDocument.createElement('p');
      note.textContent = NOTE;
      media.replaceWith(note);
    }
    for (const source of content.querySelectorAll('source')) source.remove();
    return true;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { keepToProxy, NOTE };
  root.readerMedia = { keepToProxy };
})(globalThis);
