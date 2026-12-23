// Asking before something typed into one of the window's own forms is thrown away.
// Loaded as a plain script before renderer.js.
(function (root) {
  // `dialog` forms close on Esc; `attribute` is what changes when one is shown or put away
  const FORMS = [
    { root: '#modal-research-clip', dismiss: '#clip-modal-close, #btn-clip-cancel', dialog: true },
    { root: '#modal-add-login', dismiss: '#btn-vault-modal-cancel, #btn-vault-modal-close', dialog: true },
    { root: '#input-dlg', dismiss: '[data-input-dialog="cancel"]', dialog: true },
    { root: '#bookmark-dlg', dismiss: '[data-bookmark-dialog="cancel"]', dialog: true },
    { root: '#container-form-card', dismiss: '#btn-cancel-container-form', dialog: false }
  ];
  const FIELDS = 'input:not([type="hidden"]):not([type="button"]):not([type="submit"]), textarea, select';

  /**
   * `ask()` resolves true to throw the changes away. `changed(bool)` is told whether
   * any open form holds changes, for when the whole window is closed.
   */
  function createFormGuard({ doc, win, ask, changed }) {
    const forms = FORMS.map(form => ({ ...form, element: doc.querySelector(form.root) })).filter(form => form.element);
    const before = new Map(); // element -> what it held when shown
    let told = false;
    let timer = null;
    let passing = null;
    let asking = false;

    const values = (element) => JSON.stringify([...element.querySelectorAll(FIELDS)]
      .map(field => (field.type === 'checkbox' || field.type === 'radio' ? field.checked : field.value)));
    const shown = (form) => (form.dialog ? form.element.open : !form.element.hidden);
    const dirty = (element) => before.has(element) && before.get(element) !== values(element);

    function tell() {
      const now = [...before.keys()].some(dirty);
      if (now === told) return;
      told = now;
      changed(now);
    }

    /** What the form holds now is what it started with: it was just filled in by the browser. */
    function rebase(element) {
      const form = forms.find(f => f.element === element);
      if (form && shown(form)) before.set(element, values(element));
      else before.delete(element);
      // A button can fill a field without a word, so look now and then while a form is open
      if (before.size && !timer) timer = setInterval(tell, 500);
      if (!before.size && timer) {
        clearInterval(timer);
        timer = null;
      }
      tell();
    }

    for (const form of forms) {
      new MutationObserver(() => rebase(form.element))
        .observe(form.element, { attributes: true, attributeFilter: [form.dialog ? 'open' : 'hidden'] });
      form.element.addEventListener('input', tell);
      form.element.addEventListener('change', tell);
    }

    async function discard(button) {
      if (asking) return;
      asking = true;
      const yes = await ask();
      asking = false;
      if (!yes) return;
      passing = button;
      button.click();
      passing = null;
    }

    doc.addEventListener('click', (event) => {
      for (const form of forms) {
        const button = event.target.closest?.(form.dismiss);
        if (!button || button === passing || !dirty(form.element)) continue;
        event.preventDefault();
        event.stopImmediatePropagation();
        discard(button);
        return;
      }
    }, true);

    // Before anything else hears Escape, so that nothing else closes the form underneath
    win.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const question = doc.getElementById('confirm-dlg');
      const form = forms.find(f => f.dialog && shown(f) && dirty(f.element));
      if (!question.open && !form) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (question.open) question.close();
      else discard(form.element.querySelector(form.dismiss));
    }, true);

    return { dirty, rebase };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { createFormGuard, FORMS };
  root.formGuard = { createFormGuard };
})(globalThis);
