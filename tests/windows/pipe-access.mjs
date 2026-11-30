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

function probe(mode, name, server = '.') {
  const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve) => {
    const child = spawn(shell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', probeScript,
      '-Mode', mode, '-Name', name, '-Server', server], { windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('close', () => {
      const lines = out.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const opens = {};
      for (const l of lines.filter(x => x.startsWith('OPEN '))) {
        const [, direction, ...rest] = l.split(' ');
        opens[direction] = rest.join(' ');
      }
      resolve({
        done: lines.includes('DONE'),
        skipped: lines.find(l => l.startsWith('SKIPPED '))?.slice(8) || null,
        user: lines.find(l => l.startsWith('USER '))?.slice(5) || null,
        rules: lines.filter(l => l.startsWith('RULE ')).map((l) => {
          const [, type, sid, ...rights] = l.split(' ');
          return { type, sid, rights: rights.join(' ') };
        }),
        opens,
        error: err.trim().split(/\r?\n/)[0] || ''
      });
    });
  });
}

const showOpens = (result) => Object.entries(result.opens).map(([d, v]) => `${d}: ${v}`).join(', ') || result.error || 'no result';
const anyOpened = (result) => Object.values(result.opens).includes('opened');
const nothingOpened = (result) => result.done && Object.keys(result.opens).length === 3 && !anyOpened(result);
const showRules = (result) => result.rules.map(r => `${r.type} ${r.sid}`).join('; ') || result.error || 'no result';

// The two ways to reach a pipe through Windows' network file sharing
const networkNames = ['127.0.0.1', os.hostname()];

function checkRules(result, label) {
  const allowed = result.rules.filter(r => r.type === 'Allow').map(r => r.sid);
  check(result.done && result.rules.some(r => r.type === 'Deny' && r.sid === NETWORK),
    `${label}: network logons are denied`, showRules(result));
  check(result.done && allowed.includes(result.user) && allowed.every(s => s === result.user || s === SYSTEM),
    `${label}: only this account and the system are allowed`, showRules(result));
}

/** @param {boolean[]|null} meaningful  per network name: did the same probe open a plain pipe? */
async function checkNetwork(name, label, meaningful) {
  for (const [i, server] of networkNames.entries()) {
    const result = await probe('open', name, server);
    const what = `${label}: not reachable as \\\\${server}\\pipe\\...`;
    if (!nothingOpened(result)) check(false, what, showOpens(result));
    else if (meaningful && !meaningful[i]) {
      line('INCONCLUSIVE', what, `a plain pipe could not be opened that way either: ${showOpens(result)}`);
    } else check(true, what, showOpens(result));
  }
}

async function checkSecondUser(name, label, plainWasReachable) {
  if (!secondUser) return line('SKIPPED', `${label}: a second local account`, 'run with --second-user, as administrator');
  const result = await probe('open-as-new-user', name);
  if (result.skipped) return line('SKIPPED', `${label}: a second local account`, result.skipped);
  const what = `${label}: a second local account can’t open it for reading or writing`;
  if (!nothingOpened(result)) return check(false, what, showOpens(result));
  if (plainWasReachable === false) return line('INCONCLUSIVE', what, 'it could not open a plain pipe either');
  check(true, what, showOpens(result));
}

async function remote(computer, name) {
  console.log(`From this computer to \\\\${computer}\\pipe\\${name}`);
  const result = await probe('open', name, computer);
  check(nothingOpened(result), 'another computer can’t open the pipe', showOpens(result));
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
  await checkNetwork(name, 'running app', null);
  await checkSecondUser(name, 'running app');
  const local = await probe('open', name);
  check(local.opens.InOut === 'opened', 'running app: this account can open it', showOpens(local));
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
  const meaningful = [];
  for (const server of networkNames) {
    const result = await probe('open', plainName, server);
    meaningful.push(anyOpened(result));
    line('INFO', `plain pipe as \\\\${server}\\pipe\\...`, showOpens(result));
  }
  let plainSecondUser;
  if (secondUser) {
    const result = await probe('open-as-new-user', plainName);
    if (!result.skipped) plainSecondUser = anyOpened(result);
    line('INFO', 'plain pipe, a second local account', result.skipped || showOpens(result));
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
    await checkNetwork(name, 'at the start', meaningful);
    await checkSecondUser(name, 'at the start', plainSecondUser);

    // Node makes a new pipe instance for each connection: the rules must carry over
    let all = true;
    for (let i = 0; i < 25; i++) all = (await works().catch(() => false)) && all;
    check(all, '25 more connections work');
    checkRules(await probe('rules', name), 'after them');
    await checkNetwork(name, 'after them', meaningful);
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
