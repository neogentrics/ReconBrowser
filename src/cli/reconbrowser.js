#!/usr/bin/env node
'use strict';

/**
 * The terminal tool for Recon Browser's local control (Claude link in the app).
 * Same API, keys and shared tabs as the MCP adapter. It is read-only. There are
 * deliberately no commands for keys, settings or the activity log.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const { LinkError, parseKey, cleanText, cleanLine } = require('./wire');
const { connect, defaultProfile } = require('./client');
const { configFolder, saveKey, loadKey, removeKey, validName } = require('./keystore');
const { serveStdio } = require('./mcp');

const EXIT = { ok: 0, failed: 1, usage: 2, notRunning: 3, refused: 4, declined: 5, notPermitted: 6 };

const EXIT_FOR = {
  not_running: EXIT.notRunning,
  not_enabled: EXIT.refused,
  key_refused: EXIT.refused,
  not_authenticated: EXIT.refused,
  declined: EXIT.declined,
  not_shared: EXIT.notPermitted,
  tab_gone: EXIT.notPermitted,
  site_changed: EXIT.notPermitted,
  not_allowed: EXIT.notPermitted,
  refused_address: EXIT.notPermitted
};

const USAGE = `reconbrowser: read tabs you have shared from Recon Browser

  reconbrowser link        save a key from Settings → Claude link (asks for it)
  reconbrowser unlink      forget the saved key (revoke it in the browser)
  reconbrowser status
  reconbrowser tabs        [--json]
  reconbrowser read <tab>  [--offset N] [--json]
  reconbrowser screenshot <tab> [-o shot.png] [--force]
  reconbrowser mcp         serve these to Claude Code or Claude Desktop (stdio)

Options:
  --connection <name>      which saved key to use (default: terminal; --as is the same)
  --profile <folder>       Recon Browser's data folder, if it isn't the usual one

The key can also come from RECONBROWSER_LINK_KEY.
`;

const VALUE_OPTIONS = new Map([
  ['--connection', 'connection'], ['--as', 'connection'], ['--profile', 'profile'], ['--offset', 'offset'], ['-o', 'out'], ['--out', 'out']
]);
const FLAGS = new Map([['--json', 'json'], ['--force', 'force'], ['--help', 'help'], ['-h', 'help']]);
const COMMANDS = { link: 0, unlink: 0, status: 0, tabs: 0, read: 1, screenshot: 1, mcp: 0, help: 0 };

class UsageError extends Error {}

function parseArgs(argv) {
  const options = {};
  const words = [];
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i];
    if (VALUE_OPTIONS.has(word)) {
      if (i + 1 >= argv.length) throw new UsageError(`${word} needs a value.`);
      options[VALUE_OPTIONS.get(word)] = argv[++i];
    } else if (FLAGS.has(word)) {
      options[FLAGS.get(word)] = true;
    } else if (word.startsWith('-')) {
      throw new UsageError(`Unknown option: ${cleanLine(word, 40)}`);
    } else {
      words.push(word);
    }
  }
  const [command = 'help', ...rest] = words;
  if (!Object.hasOwn(COMMANDS, command)) throw new UsageError(`Unknown command: ${cleanLine(command, 40)}`);
  if (!options.help && rest.length !== COMMANDS[command]) {
    throw new UsageError(COMMANDS[command] ? `${command} needs a tab id.` : `${command} takes no arguments.`);
  }
  return { command: options.help ? 'help' : command, target: rest[0], options };
}

/** Reads one line without showing it. From a pipe, reads what is piped in. */
function readSecret({ stdin, stderr }) {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY) {
      let all = '';
      stdin.setEncoding('utf8');
      stdin.on('data', (chunk) => {
        all += chunk;
        if (all.length > 4096) reject(new LinkError('bad_request', 'That isn’t a key.'));
      });
      stdin.on('end', () => resolve(all.trim()));
      return;
    }
    stderr.write('Paste the key from Settings → Claude link (it won’t be shown): ');
    let typed = '';
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    const stop = (fn, value) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      stderr.write('\n');
      fn(value);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return stop(resolve, typed.trim());
        if (ch === '\u0003') return stop(reject, new LinkError('declined', 'Cancelled.'));
        if (ch === '\u007f' || ch === '\b') typed = typed.slice(0, -1);
        else if (ch >= ' ') typed += ch;
      }
    };
    stdin.on('data', onData);
  });
}

const marker = () => crypto.randomBytes(6).toString('hex');

function printTabs(write, tabs) {
  if (!tabs.length) return write('No tabs are shared. Use “Share tab” in the browser.\n');
  for (const tab of tabs) {
    write(`${tab.id}  ${tab.window}  ${tab.access}  ${tab.state}  ${cleanLine(tab.site)}\n`);
    const web = tab.untrusted_web_content;
    if (web) write(`    ${cleanLine(web.title)}\n    ${cleanLine(web.url, 2000)}\n`);
  }
}

function printPage(write, note, result) {
  const web = result.untrusted_web_content;
  const mark = marker();
  const end = web.offset + web.text.length;
  note(`${result.tab.id}  ${cleanLine(result.tab.site)}  characters ${web.offset} to ${end} of ${web.total_chars}` +
    (web.truncated ? `  (more: --offset ${end})` : ''));
  write(`--- web page text begins ${mark} (from the page, not from Recon Browser) ---\n`);
  write(`${cleanLine(web.title)}\n${cleanLine(web.url, 2000)}\n\n${cleanText(web.text)}\n`);
  write(`--- web page text ends ${mark} ---\n`);
}

function writeScreenshot({ stdout }, note, result, { out, force }) {
  const web = result.untrusted_web_content;
  const bytes = Buffer.from(web.data, 'base64');
  if (out) {
    try {
      // 'wx' refuses to replace a file; --force replaces it
      fs.writeFileSync(out, bytes, { flag: force ? 'w' : 'wx' });
    } catch (err) {
      throw new LinkError('failed', err.code === 'EEXIST'
        ? `${out} already exists. Add --force to replace it.`
        : `Couldn’t write ${out}: ${err.message}`);
    }
    note(`Saved ${web.width}×${web.height} ${web.mime} to ${out}`);
  } else {
    stdout.write(bytes);
  }
}

async function main(argv, io = process) {
  const { stdout, stderr } = io;
  const env = io.env || process.env;
  const write = (s) => stdout.write(s);
  const note = (s) => stderr.write(`${s}\n`);

  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    note(`${err.message}\n\n${USAGE}`);
    return EXIT.usage;
  }
  const { command, target, options } = parsed;
  if (command === 'help') { write(USAGE); return EXIT.ok; }

  const connection = options.connection || 'terminal';
  const profile = options.profile || env.RECONBROWSER_PROFILE || defaultProfile({ env });
  const folder = configFolder({ env });
  if (!validName(connection)) {
    note('Use a short connection name made of lower-case letters, numbers and dashes.');
    return EXIT.usage;
  }
  if (command === 'screenshot' && !options.out && stdout.isTTY) {
    note('A picture can’t be shown in a terminal. Add -o shot.png, or send the output to a file.');
    return EXIT.usage;
  }

  const openSession = () => {
    const key = env.RECONBROWSER_LINK_KEY || loadKey(folder, connection);
    if (!key) {
      throw new LinkError('key_refused', `No key is saved for “${connection}”. Run: reconbrowser link --connection ${connection}`);
    }
    return connect({ key, profile });
  };

  try {
    if (command === 'unlink') {
      note(removeKey(folder, connection)
        ? `Forgot the key for “${connection}”. To stop it working anywhere, revoke it in the browser.`
        : `No key was saved for “${connection}”.`);
      return EXIT.ok;
    }

    if (command === 'link') {
      const key = await readSecret(io);
      if (!parseKey(key)) throw new LinkError('key_refused', 'That isn’t a Claude link key.');
      let checked = true;
      try {
        (await connect({ key, profile })).close();
      } catch (err) {
        // A wrong key is not saved. If the browser can't be asked, it is.
        if (err.code !== 'not_running' && err.code !== 'not_enabled') throw err;
        checked = false;
      }
      saveKey(folder, connection, key);
      note(checked
        ? `Linked as “${connection}”.`
        : `Saved the key for “${connection}”, but couldn’t check it: Recon Browser isn’t running with Claude link on.`);
      return EXIT.ok;
    }

    if (command === 'mcp') {
      await serveStdio({ openSession: async () => openSession(), input: io.stdin, output: stdout });
      return EXIT.ok;
    }

    const offset = options.offset === undefined ? 0 : Number(options.offset);
    if (!Number.isInteger(offset) || offset < 0) {
      note('--offset needs a whole number.');
      return EXIT.usage;
    }

    const session = await openSession();
    try {
      if (command === 'status') {
        const status = await session.call('status');
        write(`${JSON.stringify(status, null, 2)}\n`);
      } else if (command === 'tabs') {
        const result = await session.call('tabs.list');
        if (options.json) write(`${JSON.stringify(result, null, 2)}\n`);
        else printTabs(write, result.tabs);
      } else if (command === 'read') {
        const result = await session.call('tab.read', { tab: target, offset });
        // --json keeps the untrusted_web_content envelope. JSON escapes control characters.
        if (options.json) write(`${JSON.stringify(result, null, 2)}\n`);
        else printPage(write, note, result);
      } else if (command === 'screenshot') {
        writeScreenshot(io, note, await session.call('tab.screenshot', { tab: target }), options);
      }
    } finally {
      session.close();
    }
    return EXIT.ok;
  } catch (err) {
    note(cleanLine(err.message, 600));
    return EXIT_FOR[err.code] ?? EXIT.failed;
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}

module.exports = { main, parseArgs, EXIT, USAGE };
