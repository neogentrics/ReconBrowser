// Reader View shows a web page's article inside the browser window, so the page's
// markup is never used as it is. It is parsed into an inert document and rebuilt
// from the elements and attributes listed here. Loaded before renderer.js.
(function (root) {
  const ELEMENTS = new Set((
    'a abbr article aside audio b blockquote br caption cite code col colgroup dd del details div dl dt em ' +
    'figcaption figure h1 h2 h3 h4 h5 h6 hr i img ins kbd li main mark ol p pre q s samp section small source ' +
    'span strong sub summary sup table tbody td tfoot th thead time tr u ul var video'
  ).split(' '));
  // Removed with everything inside them. Any other unlisted element keeps its content.
  const DROPPED = new Set((
    'applet base button canvas dialog embed form frame frameset iframe input link math meta noscript object ' +
    'option script select style svg template textarea title'
  ).split(' '));

  const WEB = ['http:', 'https:'];
  const ATTRIBUTES = {
    '*': ['dir', 'lang', 'title'],
    a: ['href'],
    img: ['alt', 'height', 'src', 'width'],
    audio: ['src'],
    video: ['poster', 'src'],
    source: ['src', 'type'],
    ol: ['start'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan'],
    time: ['datetime']
  };
  const ADDRESSES = new Set(['href', 'src', 'poster']);

  /** The full address, if its kind is allowed for this element and attribute. */
  function safeAddress(value, base, element, attribute) {
    let url;
    try {
      url = new URL(value, base);
    } catch {
      return null;
    }
    if (WEB.includes(url.protocol)) return url.href;
    if (element === 'img' && attribute === 'src' && /^data:image\//i.test(url.href)) return url.href;
    return null;
  }

  function rebuild(node, parent, doc, base) {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        parent.appendChild(doc.createTextNode(child.nodeValue));
        continue;
      }
      if (child.nodeType !== 1) continue;
      const name = String(child.localName).toLowerCase();
      if (DROPPED.has(name)) continue;
      if (!ELEMENTS.has(name)) {
        rebuild(child, parent, doc, base);
        continue;
      }
      const copy = doc.createElement(name);
      for (const attribute of [...ATTRIBUTES['*'], ...(ATTRIBUTES[name] || [])]) {
        let value = child.getAttribute(attribute);
        if (value === null) continue;
        if (ADDRESSES.has(attribute)) value = safeAddress(value, base, name, attribute);
        if (value !== null) copy.setAttribute(attribute, value);
      }
      if (name === 'audio' || name === 'video') copy.setAttribute('controls', '');
      parent.appendChild(copy);
      rebuild(child, copy, doc, base);
    }
  }

  /** A fragment of `doc` that is safe to insert. `parser` is a DOMParser. */
  function sanitizeArticle(html, base, doc, parser) {
    const parsed = parser.parseFromString(String(html || ''), 'text/html');
    const fragment = doc.createDocumentFragment();
    rebuild(parsed.body, fragment, doc, base);
    return fragment;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { sanitizeArticle };
  root.sanitizeArticle = sanitizeArticle;
})(globalThis);
