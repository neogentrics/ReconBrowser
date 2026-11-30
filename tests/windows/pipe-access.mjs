// Windows release test for Claude link: who can open its named pipe.
//
//   node tests/windows/pipe-access.mjs                 from a checkout
//   node tests/windows/pipe-access.mjs --second-user   also as a second local account
//                                                      (administrator; the account is
//                                                      made for the test and removed)
//   node tests/windows/pipe-access.mjs --live [--second-user]
//                                                      against the running app, with
//                                                      Claude link turned on
//   node tests/windows/pipe-access.mjs --remote COMPUTER PIPE-NAME
//                                                      run on ANOTHER computer
//
// It needs Node.js (tested with 24) and no packages. Exit code 0 means every check
// that ran passed. Read the SKIPPED and INCONCLUSIVE lines: they were not proven.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { powershellEnv } = require('../../src/main/local-control/win-pipe');
const here = path.dirname(fileURLToPath(import.meta.url));
const probeScript = path.join(here, 'pipe-probe.ps1');
const PREFIX = '\\\\.\\pipe\\';
const NETWORK = 'S-1-5-2';
const SYSTEM = 'S-1-5-18';

if (process.platform !== 'win32') {
  console.log('SKIPPED: this test is only for Windows.');
  process.exit(0);
}

const args = process.argv.slice(2);
const secondUser = args.includes('--second-user');
let failures = 0;
const line = (verdict, what, detail = '') => console.log(`${verdict.padEnd(12)} ${what}${detail ? `  [${detail}]` : ''}`);
const check = (ok, what, detail) => {
  if (!ok) failures++;
  line(ok ? 'PASS' : 'FAIL', what, detail);
};

function probe(mode, name, { server = '.', allowAccount = false } = {}) {
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve) => {
    const child = spawn(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', probeScript,
      '-Mode', mode, '-Name', name, '-Server', server, ...(allowAccount ? ['-AllowAccount'] : [])],
      { windowsHide: true, env: powershellEnv(process.env) });
    let out = '';
    let err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('close', () => {
      const lines = out.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const ways = {}; // label -> { InOut, In, Out }
      for (const l of lines) {
        const found = /^([A-Z-]+) (InOut|In|Out) (.+)$/.exec(l);
        if (found) (ways[found[1]] ??= {})[found[2]] = found[3];
      }
      resolve({
        done: lines.includes('DONE'),
        skipped: lines.find(l => l.startsWith('SKIPPED '))?.slice(8) || null,
        user: lines.find(l => l.startsWith('USER '))?.slice(5) || null,
        notes: lines.filter(l => l.startsWith('NOTE ')).map(l => l.slice(5)),
        rules: lines.filter(l => l.startsWith('RULE ')).map((l) => {
          const [, type, sid, ...rights] = l.split(' ');
          return { type, sid, rights: rights.join(' ') };
        }),
        ways,
        error: err.trim().split(/\r?\n/)[0] || ''
      });
    });
  });
}

const show = (opens) => (opens ? Object.entries(opens).map(([d, v]) => `${d}: ${v}`).join(', ') : 'no result');
const showResult = (result, label) => (result.ways[label] ? show(result.ways[label]) : result.error || 'no result');
const anyOpened = (opens) => Object.values(opens || {}).includes('opened');
const allDenied = (opens) => Object.values(opens || {}).length === 3 && Object.values(opens).every(v => v === 'denied');
const showRules = (result) => result.rules.map(r => `${r.type} ${r.sid}`).join('; ') || result.error || 'no result';

// The two ways to reach a pipe through Windows' file sharing, signed in as yourself
const networkNames = ['127.0.0.1', os.hostname()];

function checkRules(result, label) {
  const allowed = result.rules.filter(r => r.type === 'Allow').map(r => r.sid);
  check(result.done && result.rules.some(r => r.type === 'Deny' && r.sid === NETWORK),
    `${label}: network sign-ins are denied`, showRules(result));
  check(result.done && allowed.includes(result.user) && allowed.every(s => s === result.user || s === SYSTEM),
    `${label}: only this account and the system are allowed`, showRules(result));
}

/**
 * Reported, never judged. On the Windows tested so far, reaching your own pipe
 * by this computer's network name or loopback address succeeds even though
 * network sign-ins are denied. This most likely means Windows signs you in
 * locally here, which has not been proven. Either way it says nothing about
 * another computer: the account tests below and --remote do that.
 */
async function showOwnLoopback(name, label) {
  for (const server of networkNames) {
    const result = await probe('open', name, { server });
    line('INFO', `${label}: as yourself through \\\\${server}\\pipe\\... (not a test of another computer)`, showResult(result, 'OPEN'));
  }
}

/** Must be refused. Anything but a plain "denied" or "opened" proves nothing. */
function mustRefuse(result, way, what, control) {
  const opens = result.ways[way];
  if (anyOpened(opens)) return check(false, what, show(opens));
  if (!allDenied(opens)) return line('INCONCLUSIVE', what, showResult(result, way));
  if (control === false) return line('INCONCLUSIVE', what, 'the same way did not open the comparison pipe either');
  check(true, what, show(opens));
}

/**
 * A second local account. `plain` is the same account against a plain Node pipe,
 * which shows whether each way of signing in can reach a pipe at all.
 */
async function checkAccounts(name, label, { plain = null, allowAccount = false } = {}) {
  if (!secondUser) return line('SKIPPED', `${label}: a second local account`, 'run with --second-user, as administrator');
  const result = await probe('accounts', name, { allowAccount });
  if (result.skipped) return line('SKIPPED', `${label}: a second local account`, result.skipped);
  for (const note of result.notes) line('INFO', note);
  if (!result.done) return check(false, `${label}: the account test ran to the end`, result.error);
  const reached = (way) => (plain ? anyOpened(plain.ways[way]) : null);
  mustRefuse(result, 'LOCAL', `${label}: another account, signed in here, can’t open it`, reached('LOCAL'));
  mustRefuse(result, 'NETLOGON', `${label}: another account, with a network sign-in, can’t open it`, reached('NETLOGON'));
  mustRefuse(result, 'SHARE', `${label}: another account, through file sharing, can’t open it`, reached('SHARE'));
  if (!allowAccount) return;
  // Now only the rule against network sign-ins is left to keep the account out
  const control = result.ways['ALLOWED-LOCAL'];
  check(control?.InOut === 'opened', `${label}: control: put on the list, it can open it with an ordinary sign-in`, show(control));
  const opened = control?.InOut === 'opened';
  mustRefuse(result, 'ALLOWED-NETLOGON', `${label}: even when on the list, a network sign-in is refused`, opened);
  mustRefuse(result, 'ALLOWED-SHARE', `${label}: even when on the list, it is refused through file sharing`,
    opened && reached('SHARE') !== false);
}

async function remote(computer, name) {
  console.log(`From this computer to \\\\${computer}\\pipe\\${name}`);
  const result = await probe('open', name, { server: computer });
  const opens = result.ways.OPEN;
  if (anyOpened(opens)) check(false, 'another computer can’t open the pipe', show(opens));
  else if (allDenied(opens)) check(true, 'another computer can’t open the pipe', show(opens));
  else line('INCONCLUSIVE', 'another computer can’t open the pipe', showResult(result, 'OPEN'));
  console.log('\nA "no-answer" or "failed" here can also mean the two computers can’t share files at all.\n' +
    `Confirm that they can (for example, dir \\\\${computer}\\IPC$ or a shared folder), and run this once\n` +
    'signed in to that computer with the SAME account, which is the case the pipe’s deny rule is for.');
}

async function live() {
  const profile = path.join(process.env.APPDATA, 'Recon Browser');
  const file = path.join(profile, 'local-control', 'endpoint.json');
  let endpoint;
  try {
    ({ endpoint } = JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    console.error(`No running Recon Browser with Claude link on (${file} can't be read).`);
    process.exit(2);
  }
  const name = endpoint.slice(PREFIX.length);
  console.log(`The running app's pipe: ${name}\nFor the second-computer test:  node pipe-access.mjs --remote ${os.hostname()} ${name}\n`);
  checkRules(await probe('rules', name), 'running app');
  await showOwnLoopback(name, 'running app');
  // The running app's access list is only read, never changed
  await checkAccounts(name, 'running app');
  const local = await probe('open', name);
  check(local.ways.OPEN?.InOut === 'opened', 'running app: this account can open it', showResult(local, 'OPEN'));
}

async function selfTest() {
  const { LocalControlServer } = require('../../src/main/local-control/server');
  const { Connections } = require('../../src/main/local-control/connections');
  const { ActivityLog } = require('../../src/main/local-control/activity-log');
  const { connect } = require('../../src/cli/client');

  console.log(`Windows ${os.release()}, Node ${process.versions.node}, libuv ${process.versions.uv}\n`);

  // 1. What Node gives by itself. This shows that the probes can find an open pipe.
  const plainName = `rb-plain-pipe-test-${process.pid}`;
  const plain = net.createServer((socket) => { socket.on('error', () => {}); });
  await new Promise(r => plain.listen(PREFIX + plainName, r));
  console.log('A plain Node pipe, for comparison (not part of the verdict):');
  line('INFO', 'plain pipe: access rules', showRules(await probe('rules', plainName)));
  for (const server of networkNames) {
    line('INFO', `plain pipe, as yourself through \\\\${server}\\pipe\\...`, showResult(await probe('open', plainName, { server }), 'OPEN'));
  }
  let plainAccounts = null;
  if (secondUser) {
    const result = await probe('accounts', plainName);
    if (result.skipped) line('INFO', 'plain pipe, a second local account', result.skipped);
    else {
      plainAccounts = result;
      for (const way of ['LOCAL', 'NETLOGON', 'SHARE']) line('INFO', `plain pipe, a second account: ${way}`, showResult(result, way));
      for (const note of result.notes) line('INFO', note);
    }
  }
  plain.close();

  // 2. The real server, locked down the way the app does it
  console.log('\nClaude link’s pipe:');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-pipe-'));
  const connections = new Connections({ folder, safe: { available: () => false } });
  const { key } = connections.add('pipe test');
  const server = new LocalControlServer({
    folder, connections, log: new ActivityLog({ folder }), api: async () => ({ result: { ok: true } })
  });
  try {
    await server.start();
    check(true, 'it starts, and the lock is confirmed');
    const name = server.endpoint.slice(PREFIX.length);
    checkRules(await probe('rules', name), 'at the start');

    const works = async () => {
      const session = await connect({ key, profile: path.dirname(folder), endpoint: server.endpoint });
      const reply = await session.call('status');
      session.close();
      return reply.ok === true;
    };
    check(await works(), 'this account can sign in and call it');
    await showOwnLoopback(name, 'at the start');
    await checkAccounts(name, 'at the start', { plain: plainAccounts });

    // Node makes a new pipe instance for each connection: the rules must carry over
    let all = true;
    for (let i = 0; i < 25; i++) all = (await works().catch(() => false)) && all;
    check(all, '25 more connections work');
    checkRules(await probe('rules', name), 'after them');
    // Last, because it changes this test pipe's access list
    await checkAccounts(name, 'after them', { plain: plainAccounts, allowAccount: true });
  } catch (err) {
    check(false, 'the test ran to the end', err.message);
  } finally {
    server.stopNow();
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

if (args[0] === '--remote') {
  if (args.length < 3) {
    console.error('Use: node pipe-access.mjs --remote COMPUTER PIPE-NAME');
    process.exit(2);
  }
  await remote(args[1], args[2]);
} else if (args.includes('--live')) {
  await live();
} else {
  await selfTest();
}

console.log(failures ? `\n${failures} check(s) FAILED.` : '\nEvery check that ran passed. Check the SKIPPED and INCONCLUSIVE lines above.');
process.exit(failures ? 1 : 0);
