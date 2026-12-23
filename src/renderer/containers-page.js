// Settings > Containers. Everything shown is built from text, never markup: names and site lists are what a person typed.
(function (root) {
  const STARTERS = [
    { name: 'Personal', icon: '👤', color: '#f59e0b' },
    { name: 'Work', icon: '💼', color: '#3b82f6' },
    { name: 'Shopping', icon: '🛒', color: '#ec4899' },
    { name: 'Banking', icon: '🏦', color: '#10b981' }
  ];
  const TEST_WORDS = {
    ok: 'It connects: duckduckgo.com loaded through this proxy.',
    setting: 'The browser cannot use this as a proxy setting. Check the type, host and port.',
    connect: 'It did not connect. Check that the proxy is running, and the type, host and port.'
  };

  function createContainersPage({ doc, rules, invoke, toast, confirm, loaded, mayReplace = async () => true, shown = () => {} }) {
    const $ = (id) => doc.getElementById(id);
    let containers = [];

    const make = (tag, className, text) => {
      const element = doc.createElement(tag);
      if (className) element.className = className;
      if (text !== undefined) element.textContent = text;
      return element;
    };
    const button = (text, className, onClick, label) => {
      const element = make('button', className, text);
      element.type = 'button';
      if (label) element.setAttribute('aria-label', label);
      element.addEventListener('click', onClick);
      return element;
    };

    function detailLines(container) {
      const lines = [];
      if (container.isDefault) lines.push('Tabs open here unless you choose another container.');
      lines.push(container.proxy ? `Uses the proxy ${container.proxy}` : 'No proxy of its own.');
      const sites = container.sites || [];
      if (sites.length) lines.push(`Always opens: ${sites.slice(0, 6).join(', ')}${sites.length > 6 ? ` and ${sites.length - 6} more` : ''}`);
      return lines;
    }

    function row(container) {
      const element = make('div', 'container-setting-row');
      element.dataset.id = container.id;
      const info = make('div', 'container-setting-info');
      const dot = make('span', 'container-color-dot');
      dot.style.backgroundColor = container.color;
      const words = make('div', 'container-setting-words');
      words.append(make('strong', 'container-setting-name', container.name), ...detailLines(container).map(line => make('div', 'container-setting-detail', line)));
      info.append(dot, make('span', 'container-setting-icon', container.icon), words);

      const actions = make('div', 'container-setting-actions');
      actions.append(
        button('Clear data', 'btn-secondary tb-btn btn-clear-container-data', async () => {
          if (!confirm(`Clear the cookies, sign-ins, site storage and cache of "${container.name}"? Sites in it will sign you out. History, bookmarks and saved passwords stay.`)) return;
          await invoke('containers:clear-data', container.id);
          toast(`Cleared the data of ${container.name}`);
        }, `Clear the data of ${container.name}`),
        button('Edit', 'btn-secondary tb-btn btn-edit-container', () => openForm(container), `Edit ${container.name}`)
      );
      if (!container.isDefault) {
        actions.append(button('Delete', 'btn-danger-quiet btn-delete-container', async () => {
          if (!confirm(`Delete "${container.name}"? Its open tabs close, and its cookies, sign-ins, site storage and cache are erased. History, bookmarks and saved passwords stay.`)) return;
          await invoke('containers:delete', container.id);
          toast(`Deleted ${container.name}`);
          await load();
        }, `Delete ${container.name}`));
      }
      element.append(info, actions);
      return element;
    }

    function draw() {
      $('containers-settings-list').replaceChildren(...containers.map(row));
      // Nothing but the default one: say what containers are for, and offer a start
      $('containers-empty').hidden = containers.some(c => !c.isDefault);
    }

    async function load() {
      const list = await invoke('containers:get-all');
      if (Array.isArray(list) && list.length) containers = list;
      loaded(containers);
      draw();
    }

    async function addStarters() {
      const have = new Set(containers.map(c => c.name.toLowerCase()));
      for (const starter of STARTERS) {
        if (!have.has(starter.name.toLowerCase())) await invoke('containers:save', { ...starter, proxy: '', sites: [] });
      }
      await load();
      toast('Added the starter containers');
    }

    function drawProxyFields() {
      const type = $('input-proxy-type').value;
      $('proxy-server-fields').hidden = type === 'none' || type === 'other';
      $('proxy-other-fields').hidden = type !== 'other';
      $('btn-test-proxy').hidden = type === 'none';
      $('proxy-test-result').textContent = '';
    }

    function showForm(container = null) {
      $('container-form-title').textContent = container ? `Edit container: ${container.name}` : 'New container';
      $('input-container-id').value = container ? container.id : '';
      $('input-container-name').value = container ? container.name : '';
      $('input-container-icon').value = container ? container.icon : '📦';
      $('input-container-color').value = container ? container.color : '#06b6d4';
      $('input-container-sites').value = (container?.sites || []).join('\n');
      const proxy = rules.parseProxy(container?.proxy);
      $('input-proxy-type').value = proxy.type;
      $('input-proxy-host').value = proxy.host || '';
      $('input-proxy-port').value = proxy.port || '';
      $('input-proxy-rules').value = proxy.rules || '';
      drawProxyFields();
      $('container-form-card').hidden = false;
      shown();
      $('input-container-name').focus();
    }

    /** As asked for by a button: not over what is being typed there. */
    async function openForm(container = null) {
      if (!$('container-form-card').hidden && !(await mayReplace())) return;
      showForm(container);
    }

    const hideForm = () => { $('container-form-card').hidden = true; };

    const typedProxy = () => rules.buildProxy({
      type: $('input-proxy-type').value,
      host: $('input-proxy-host').value,
      port: $('input-proxy-port').value,
      rules: $('input-proxy-rules').value
    });

    async function testProxy() {
      const out = $('proxy-test-result');
      const proxy = typedProxy();
      if (!proxy) { out.textContent = 'Fill in the host and a port from 1 to 65535 first.'; return; }
      out.textContent = 'Testing…';
      let answer;
      try {
        answer = await invoke('containers:test-proxy', proxy);
      } catch {
        answer = { ok: false, reason: 'connect' };
      }
      out.textContent = answer?.ok ? TEST_WORDS.ok : (TEST_WORDS[answer?.reason] || TEST_WORDS.connect);
    }

    async function save() {
      const name = $('input-container-name').value.trim();
      if (!name) { toast('Give the container a name'); $('input-container-name').focus(); return; }
      const proxy = typedProxy();
      // Never save a half-filled proxy as "no proxy": the pages would load directly
      if (proxy === null) { toast('The proxy is not filled in. Complete it, or choose No proxy.'); return; }
      const typed = $('input-container-sites').value.split(/[\s,]+/).filter(Boolean);
      const unknown = typed.filter(entry => !rules.siteName(entry));
      if (unknown.length) { toast(`Not a website: ${unknown[0]}`); $('input-container-sites').focus(); return; }
      await invoke('containers:save', {
        id: $('input-container-id').value || undefined,
        name,
        icon: $('input-container-icon').value.trim() || '📦',
        color: $('input-container-color').value,
        proxy,
        sites: rules.cleanSites(typed)
      });
      toast(`Saved ${name}`);
      hideForm();
      await load();
    }

    $('btn-show-add-container').addEventListener('click', () => openForm());
    $('btn-add-starters').addEventListener('click', addStarters);
    $('btn-cancel-container-form').addEventListener('click', hideForm);
    $('btn-save-container').addEventListener('click', save);
    $('btn-test-proxy').addEventListener('click', testProxy);
    $('input-proxy-type').addEventListener('change', drawProxyFields);
    $('btn-preset-tor-proxy').addEventListener('click', () => {
      $('input-proxy-type').value = 'socks5';
      $('input-proxy-host').value = '127.0.0.1';
      $('input-proxy-port').value = '9050';
      drawProxyFields();
    });

    return { load, showForm, save, addStarters, testProxy };
  }

  const api = { createContainersPage, STARTERS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.containersPage = api;
})(globalThis);
