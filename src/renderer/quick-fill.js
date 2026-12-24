// "Fill in my details": which box on a page takes which detail, and filling the empty
// ones. Loaded as a plain script before renderer.js. `kit` is also sent into the page
// as it is written, so it uses nothing from outside itself.
(function (root) {
  function kit() {
    // In the order they are tried: "email address" is an email, not a street
    const FIELDS = [
      { key: 'email', label: 'Email', tokens: ['email'], type: 'email', words: /e-?mail/ },
      { key: 'givenName', label: 'First name', tokens: ['given-name'], words: /first[ _-]?name|given[ _-]?name|^fname$/ },
      { key: 'familyName', label: 'Last name', tokens: ['family-name'], words: /last[ _-]?name|family[ _-]?name|surname|^lname$/ },
      { key: 'company', label: 'Company or pen name', tokens: ['organization'], words: /company|organi[sz]ation|pen[ _-]?name/ },
      { key: 'name', label: 'Full name', tokens: ['name'], words: /(full|your)[ _-]?name|^name$/ },
      { key: 'phone', label: 'Phone', tokens: ['tel', 'tel-national'], type: 'tel', words: /phone|mobile/ },
      { key: 'postcode', label: 'ZIP or postcode', tokens: ['postal-code'], words: /\bzip|post(al)?[ _-]?code/ },
      { key: 'city', label: 'City', tokens: ['address-level2'], words: /\bcity\b|\btown\b/ },
      { key: 'region', label: 'State or region', tokens: ['address-level1'], words: /\bstate\b|province|\bregion\b|county/ },
      { key: 'country', label: 'Country', tokens: ['country', 'country-name'], words: /country/ },
      { key: 'street', label: 'Street address', tokens: ['street-address', 'address-line1'], words: /street|address([ _-]?(line)?[ _-]?1)?$/ },
      { key: 'website', label: 'Website', tokens: ['url'], type: 'url', words: /website|homepage/ }
    ];
    // Never guessed at, whatever else the box says
    const NEVER = /pass|card|cvv|cvc|iban|account|routing|social|ssn|captcha|search|user[ _-]?name|login|coupon|promo/;

    /** The detail a box asks for, or null. `texts` are its name, id, placeholder and labels. */
    function match({ autocomplete = '', type = '', texts = [] }) {
      const token = autocomplete.toLowerCase().trim().split(/\s+/).pop();
      // A page that says what a box is for is believed, also when it is nothing kept here
      if (token && token !== 'on' && token !== 'off') return FIELDS.find(f => f.tokens.includes(token))?.key || null;
      const said = texts.map(t => String(t || '').toLowerCase().replace(/[*:]/g, '').trim()).filter(Boolean);
      if (said.some(t => NEVER.test(t))) return null;
      const byType = FIELDS.find(f => f.type && f.type === type);
      if (byType) return byType.key;
      return FIELDS.find(f => said.some(t => f.words.test(t)))?.key || null;
    }

    /** Fills empty, visible boxes and returns how many. */
    function fill(details) {
      const all = { ...details };
      if (!all.name && all.givenName && all.familyName) all.name = `${all.givenName} ${all.familyName}`;
      // A box a person cannot see is not one they are filling in
      const seen = (box) => {
        const place = box.getBoundingClientRect();
        return place.width > 2 && place.height > 2 && place.right + window.scrollX > 0 && place.bottom + window.scrollY > 0 &&
          place.left + window.scrollX < document.documentElement.scrollWidth &&
          box.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      };
      let filled = 0;
      for (const box of document.querySelectorAll('input, textarea, select')) {
        const type = (box.getAttribute('type') || '').toLowerCase();
        if (box.tagName === 'INPUT' && !['', 'text', 'email', 'tel', 'url'].includes(type)) continue;
        // What is already there stays; a list counts as empty while it shows its "choose" line
        if (box.disabled || box.readOnly || box.value !== '' || !seen(box)) continue;
        const value = all[match({
          autocomplete: box.getAttribute('autocomplete') || '',
          type,
          texts: [box.name, box.id, box.placeholder, box.getAttribute('aria-label'), ...[...(box.labels || [])].map(l => l.textContent)]
        })];
        if (!value) continue;
        let put = value;
        if (box.tagName === 'SELECT') {
          const wanted = value.toLowerCase();
          const choice = [...box.options].find(o => o.value.toLowerCase() === wanted || o.textContent.trim().toLowerCase() === wanted);
          if (!choice) continue;
          put = choice.value;
        }
        // The element's own setter, so a page that watches the value notices
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value').set.call(box, put);
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.dispatchEvent(new Event('change', { bubbles: true }));
        filled++;
      }
      return filled;
    }

    return { FIELDS, match, fill };
  }

  const { FIELDS, match } = kit();
  const script = (details) => `(${kit})().fill(${JSON.stringify(details)})`;
  // The order they are asked for in Settings
  const ORDER = ['name', 'givenName', 'familyName', 'email', 'phone', 'street', 'city', 'region', 'postcode', 'country', 'company', 'website'];
  const settingsFields = ORDER.map(key => FIELDS.find(f => f.key === key));

  const quickFill = { FIELDS: settingsFields, match, script };
  if (typeof module !== 'undefined' && module.exports) module.exports = quickFill;
  root.quickFill = quickFill;
})(globalThis);
