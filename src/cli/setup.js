'use strict';

/**
 * The exact commands and config that connect Claude Code, Claude Desktop and the
 * terminal. Settings shows these with this computer's real paths.
 *
 * The adapter runs on the user's own Node.js. The browser's own program can't be
 * used for that: its RunAsNode fuse is off in a release build.
 */

/** A path as one argument, for PowerShell and cmd on Windows or a POSIX shell. */
function quote(value, platform) {
  const s = String(value);
  if (platform === 'win32') return `"${s.replace(/"/g, '')}"`;
  return /["\\$`!]/.test(s) ? `'${s.replace(/'/g, `'\\''`)}'` : `"${s}"`;
}

const slug = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'terminal';

const DESKTOP_CONFIG = {
  win32: '%APPDATA%\\Claude\\claude_desktop_config.json',
  darwin: '~/Library/Application Support/Claude/claude_desktop_config.json',
  linux: '~/.config/Claude/claude_desktop_config.json'
};

/**
 * @param {object} o
 * @param {string} o.cliPath     reconbrowser.js on this computer
 * @param {string} o.name        which saved key the commands use
 * @param {string} [o.profile]   the browser's data folder, when it isn't the usual one
 */
function setupText({ cliPath, name, profile = null, platform = process.platform }) {
  const connection = slug(name);
  const extra = profile ? ['--profile', profile] : [];
  const line = (...args) => ['node', quote(cliPath, platform), ...args, ...extra.map((a, i) => (i % 2 ? quote(a, platform) : a))].join(' ');
  const mcpArgs = [cliPath, 'mcp', '--connection', connection, ...extra];
  return {
    connection,
    link: line('link', '--connection', connection),
    terminal: line('tabs', '--connection', connection),
    claudeCode: `claude mcp add --scope user --transport stdio recon-browser -- ${line('mcp', '--connection', connection)}`,
    claudeCodeRemove: 'claude mcp remove --scope user recon-browser',
    claudeDesktop: JSON.stringify({ mcpServers: { 'recon-browser': { command: 'node', args: mcpArgs } } }, null, 2),
    claudeDesktopFile: DESKTOP_CONFIG[platform] || DESKTOP_CONFIG.linux
  };
}

module.exports = { setupText, quote, slug, DESKTOP_CONFIG };
