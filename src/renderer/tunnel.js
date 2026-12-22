// The private tunnel's settings page and the badge in the toolbar.
// The key is typed or chosen here, goes to the main process once, and the box is emptied.
(function () {
  const ipc = window.recon;
  if (!ipc) return;
  const $ = (id) => document.getElementById(id);
  const badge = $('btn-tunnel-badge');
  const line = $('tunnel-status-line');
  const config = $('tunnel-config');
  const save = $('tunnel-save');
  const passphrase = $('tunnel-passphrase');
  const connect = $('tunnel-connect');
  const disconnect = $('tunnel-disconnect');
  const forget = $('tunnel-forget');
  const pick = $('tunnel-pick-file');
  const note = $('tunnel-note');
  if (!line || !connect) return;

  let current = { state: 'off', available: true, hasSaved: false };

  const clock = (seconds) => (seconds ? new Date(seconds * 1000).toLocaleTimeString() : '');

  // What each state says, in the words the person needs
  function describe(s) {
    if (!s.available) return { icon: '⚪', head: 'Not available', body: 'The private tunnel is not part of this copy of Recon Browser.' };
    switch (s.state) {
      case 'starting':
      case 'connecting':
        return { icon: '⏳', head: 'Connecting', body: 'Nothing loads until your home server answers. If this takes more than a few seconds, the network may be blocking the connection (try a server port the network allows, such as UDP 443).' };
      case 'connected':
        return { icon: '🔒', head: 'Connected', body: `Everything this browser loads goes through your home server.${s.handshake ? ` The server last answered at ${clock(s.handshake)}.` : ''}${s.coversEverything === false ? ' This configuration sends only part of the traffic home, so other sites are blocked.' : ''}` };
      case 'lost':
        return { icon: '⛔', head: 'Blocked: the server stopped answering', body: 'Nothing loads, on purpose, so nothing goes out the ordinary way. It continues by itself when the server answers again, or press Disconnect to browse the ordinary way.' };
      case 'error':
        return { icon: '⛔', head: 'Blocked: the tunnel is not working', body: `${s.message || 'The tunnel stopped.'} Nothing loads, on purpose. Connect again, or press Disconnect to browse the ordinary way.` };
      default:
        return { icon: '⚪', head: 'Off', body: 'The browser connects the ordinary way.' };
    }
  }

  function draw(s) {
    current = s;
    const d = describe(s);
    line.textContent = '';
    const head = document.createElement('strong');
    head.textContent = `${d.icon} ${d.head}`;
    const body = document.createElement('div');
    body.textContent = d.body;
    line.append(head, body);

    const active = s.state !== 'off';
    connect.disabled = !s.available || s.state === 'starting' || s.state === 'connecting';
    connect.textContent = active ? 'Reconnect' : (s.hasSaved && !config.value.trim() ? 'Unlock and connect' : 'Connect');
    disconnect.hidden = !active;
    forget.hidden = !s.hasSaved;
    passphrase.placeholder = s.hasSaved && !config.value.trim() ? 'Passphrase for the saved tunnel' : 'Passphrase (at least 8 characters)';
    $('tunnel-save-row').hidden = Boolean(s.hasSaved && !config.value.trim());

    if (badge) {
      badge.hidden = !active;
      badge.textContent = d.icon;
      badge.title = `Private tunnel: ${d.head}`;
      badge.setAttribute('aria-label', `Private tunnel: ${d.head}`);
      badge.dataset.state = s.state;
    }
  }

  const say = (text) => { note.textContent = text || ''; };

  connect.addEventListener('click', async () => {
    say('');
    const wantsSave = save.checked && !$('tunnel-save-row').hidden;
    if (wantsSave && passphrase.value.length < 8) { say('The passphrase needs at least 8 characters.'); return; }
    connect.disabled = true;
    const result = await ipc.invoke('tunnel:connect', { config: config.value, save: wantsSave, passphrase: passphrase.value });
    config.value = '';          // the key does not stay in the page
    passphrase.value = '';
    save.checked = false;
    if (result.error) say(result.error);
    draw(result);
  });

  disconnect.addEventListener('click', async () => { say(''); draw(await ipc.invoke('tunnel:disconnect')); });
  forget.addEventListener('click', async () => { say('The saved tunnel is deleted.'); draw(await ipc.invoke('tunnel:forget')); });
  pick.addEventListener('click', async () => {
    say('');
    const file = await ipc.invoke('tunnel:read-file');
    if (file.error) say(file.error);
    else if (file.text) { config.value = file.text; say(`Loaded ${file.name}. It is not kept unless you save it with a passphrase.`); draw(current); }
  });
  config.addEventListener('input', () => draw(current));
  if (badge) badge.addEventListener('click', () => document.dispatchEvent(new CustomEvent('recon:open-settings', { detail: 'tunnel' })));

  ipc.on('tunnel-status', (status) => draw(status));
  ipc.invoke('tunnel:status').then(draw);
})();
