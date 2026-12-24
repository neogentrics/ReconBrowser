// Finds the packaged app and drives it from outside. The Node inspector is switched
// off in a release build, so this uses Chromium's remote debugging port.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * The packaged app: `{ dir, executable, fuseTarget, resources }`. RB_APP can name
 * another executable. Fails when there is none: these tests never pass by skipping.
 */
export function findApp() {
  return findApps()[0];
}

/** Every packaged app that was built. A macOS release builds one per processor. */
export function findApps() {
  const release = path.join(root, 'release');
  const named = process.env.RB_APP;
  const places = {
    linux: [['linux-unpacked', 'recon-browser']],
    win32: [['win-unpacked', 'Recon Browser.exe']],
    darwin: [['mac-arm64', 'Recon Browser.app'], ['mac', 'Recon Browser.app']]
  }[process.platform];
  const found = (named ? [named] : places.map(parts => path.join(release, ...parts))).filter(p => fs.existsSync(p));
  if (!found.length) {
    throw new Error('No packaged app found. Build one first: npx electron-builder --dir --publish never');
  }
  return found.map(describeApp);
}

export function describeApp(target) {
  if (target.endsWith('.app')) {
    return {
      dir: target,
      executable: path.join(target, 'Contents', 'MacOS', 'Recon Browser'),
      fuseTarget: target,
      resources: path.join(target, 'Contents', 'Resources')
    };
  }
  const dir = path.dirname(target);
  return { dir, executable: target, fuseTarget: target, resources: path.join(dir, 'resources') };
}

/** A throwaway copy of the app, to change without touching the build. */
export function copyApp(app, into) {
  const mac = app.dir.endsWith('.app');
  const dir = path.join(into, mac ? path.basename(app.dir) : 'app');
  fs.cpSync(app.dir, dir, { recursive: true, verbatimSymlinks: true });
  return describeApp(mac ? dir : path.join(dir, path.basename(app.executable)));
}

export const tempFolder = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `rb-${name}-`));
export const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export async function until(what, check, ms = 30000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await wait(200);
  }
}

/** Fails rather than waits for ever. */
export function within(ms, what, work) {
  let timer;
  return Promise.race([
    work,
    new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`Timed out: ${what}`)), ms); })
  ]).finally(() => clearTimeout(timer));
}

/** Evaluates code in one page, over the debugging port. */
const evaluate = (socketUrl, expression) => within(20000, 'a page did not answer', ask(socketUrl, expression));

async function ask(socketUrl, expression) {
  const socket = new WebSocket(socketUrl);
  try {
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('debug socket failed')); });
    const answer = new Promise((resolve, reject) => {
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.id === 1) resolve(message);
      };
      socket.onclose = () => reject(new Error('the page closed'));
    });
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    const { result, error } = await answer;
    if (error || result.exceptionDetails) throw new Error(error?.message || result.exceptionDetails.exception?.description || 'evaluation failed');
    return result.result.value;
  } finally {
    socket.close();
  }
}

/**
 * Starts the app with its own profile folder, and its own App Link folder. That folder is
 * where other Recon Towers apps look for this one, so a test run must not leave a copy of
 * the app there for the real ones to find. `linkDir` on the result is its path.
 */
export function start(app, { userData, args = [], env = {} } = {}) {
  const linkDir = env.NMR_LINK_DIR || tempFolder('app-link');
  const portFile = path.join(userData, 'DevToolsActivePort');
  fs.rmSync(portFile, { force: true });
  // On macOS the real Keychain can stop to ask permission, which nobody can answer here
  const sandbox = process.platform === 'linux' ? ['--no-sandbox']
    : process.platform === 'darwin' ? ['--use-mock-keychain'] : [];
  const child = spawn(app.executable, [...sandbox, `--user-data-dir=${userData}`, '--remote-debugging-port=0', ...args], {
    env: { ...process.env, NMR_LINK_DIR: linkDir, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32'
  });
  let output = '';
  child.stdout.on('data', d => { output += d; });
  child.stderr.on('data', d => { output += d; });
  const exited = new Promise(resolve => child.on('exit', (code, signal) => resolve({ code, signal })));
  const gone = () => child.exitCode !== null || child.signalCode !== null;

  const targets = async () => {
    try {
      const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
      return await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    } catch {
      return [];
    }
  };
  const windows = async () => (await targets()).filter(t => t.type === 'page' && t.url.endsWith('/renderer/index.html'));

  const kill = () => {
    if (gone()) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
  };

  return {
    child, exited, gone, targets, windows, kill, linkDir,
    /** Every browser window there is, each as something to run code in. */
    async allWindows() {
      return (await windows()).map(page => (code) => evaluate(page.webSocketDebuggerUrl, code));
    },
    output: () => output,
    /** The first browser window, ready to use. */
    async window() {
      const page = await until('the browser window', async () => {
        if (gone()) throw new Error(`The app stopped while starting:\n${output.slice(-2000)}`);
        return (await windows())[0];
      }, 60000);
      const run = (code) => evaluate(page.webSocketDebuggerUrl, code);
      await until('the first tab', () => run('typeof createTab === "function" && tabs.size > 0').catch(() => false));
      return run;
    },
    /** Closes the browser the way a person would, so it saves what it holds. */
    async quit(run) {
      await run('setTimeout(() => window.close(), 50), true').catch(() => {});
      // A Mac app stays running with no window, so it is asked to quit
      if (process.platform === 'darwin') setTimeout(() => child.kill('SIGTERM'), 2000);
      const ended = await Promise.race([exited, wait(20000).then(() => null)]);
      if (!ended) {
        kill();
        throw new Error('The app did not quit');
      }
    }
  };
}
