// How one download is drawn, in the toolbar panel and on the Downloads tab.
(function (root) {
  const size = (bytes) => {
    if (!(bytes > 0)) return '';
    const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
    const n = Math.min(units.length - 1, Math.floor(Math.log2(bytes) / 10));
    const value = bytes / 1024 ** n;
    return `${value >= 10 || n === 0 ? Math.round(value) : value.toFixed(1)} ${units[n]}`;
  };
  const left = (seconds) => {
    if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s left`;
    if (seconds < 3600) return `${Math.round(seconds / 60)} min left`;
    return `${Math.round(seconds / 3600)} h left`;
  };
  const describe = (d) => {
    if (d.state === 'progressing') {
      const parts = [d.total ? `${size(d.received) || '0 bytes'} of ${size(d.total)}` : size(d.received)];
      if (d.speed) parts.push(`${size(d.speed)}/s`);
      if (d.speed && d.total > d.received) parts.push(left((d.total - d.received) / d.speed));
      return parts.filter(Boolean).join(' · ') || 'Starting…';
    }
    if (d.state === 'paused') return `Paused · ${size(d.received) || '0 bytes'}${d.total ? ` of ${size(d.total)}` : ''}`;
    if (d.state === 'cancelled') return 'Cancelled';
    if (d.state === 'interrupted') return 'Did not finish';
    if (d.missing) return 'Moved or deleted';
    return size(d.received || d.total) || 'Done';
  };
  const actions = (d) => {
    if (d.state === 'progressing') return [['pause', 'Pause'], ['cancel', 'Cancel']];
    if (d.state === 'paused') return [['resume', 'Resume'], ['cancel', 'Cancel']];
    const rest = [['remove', 'Remove from list']];
    if (d.state === 'interrupted') return d.canRetry ? [['retry', 'Retry'], ...rest] : rest;
    if (d.state !== 'completed' || d.missing) return rest;
    if (d.needsKeep) return [['keep', 'Keep'], ['delete', 'Delete'], ['show', 'Show in folder']];
    return [['open', 'Open'], ['show', 'Show in folder'], ...rest];
  };
  /** Draws `list` into `box`. Everything from a download is set as text. */
  function draw(box, list, empty) {
    const make = (tag, className, text) => {
      const el = document.createElement(tag);
      el.className = className;
      if (text !== undefined) el.textContent = text;
      return el;
    };
    if (!list.length) return box.replaceChildren(make('div', 'dl-empty', empty));
    box.replaceChildren(...list.map((d) => {
      const row = make('div', 'dl-row');
      row.append(make('span', 'dl-name', d.name), make('span', 'dl-meta', describe(d)));
      if (d.state === 'progressing' || d.state === 'paused') {
        const bar = make('div', 'dl-bar');
        const fill = document.createElement('i');
        fill.style.width = `${d.total ? Math.min(100, 100 * d.received / d.total) : 0}%`;
        bar.append(fill);
        row.append(bar);
      }
      if (d.needsKeep) row.append(make('div', 'dl-warn', d.unsafe ? 'This came from a site on the scam and malware list. Keep it only if you are sure.' : 'This kind of file can run programs on your computer. Keep it only if you meant to download it.'));
      const buttons = make('div', 'dl-actions');
      for (const [action, label] of actions(d)) {
        const b = make('button', '', label);
        b.type = 'button';
        b.dataset.dlAction = action;
        b.dataset.dlId = d.id;
        buttons.append(b);
      }
      row.append(buttons);
      return row;
    }));
  }
  const api = { size, describe, actions, draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.downloadRows = api;
})(globalThis);
