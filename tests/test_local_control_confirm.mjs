// Turning Claude link on: the user is asked first, in the main process, and anything
// but a clear yes leaves it off. The Windows dialogs themselves can't be answered by
// a test; tests/windows/confirm-check.mjs runs the Windows code that judges them.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { setUp, pause } from './helpers/local-control.mjs';

const require = createRequire(import.meta.url);
const { turnOnCheck, QUESTION } = require('../src/main/local-control/confirm');
const { askWindows, confirmScript, readVerdict, handleOf } = require('../src/main/local-control/win-confirm');
const { createLocalControl } = require('../src/main/local-control');

const isOff = (t) => {
  assert.equal(t.control.enabled, false);
  assert.equal(fs.existsSync(t.endpointFile), false, 'no endpoint file');
  assert.equal(t.control.parts.server.running, false);
};

/** What the window sends when the switch is clicked. */
const click = (t, on, win = t.win) => t.ipcHandlers.get('local-control:set-enabled')({ sender: win.webContents }, on);

describe('Claude link is turned on only after the user confirms', () => {
  it('stays off when the answer is no, whatever shape the answer takes', async () => {
    for (const answer of [{ ok: false }, { ok: 'true' }, { ok: 1 }, true, null, undefined]) {
      const t = setUp({ confirm: async () => answer });
      try {
        const state = await click(t, true);
        assert.equal(state.enabled, false, JSON.stringify(answer));
        isOff(t);
      } finally {
        await t.end();
      }
    }
  });

  it('stays off when the check breaks, and says why', async () => {
    const t = setUp({ confirm: async () => { throw new Error('no PowerShell'); } });
    try {
      const state = await click(t, true);
      assert.match(state.error, /stays off/);
      isOff(t);
    } finally {
      await t.end();
    }
  });

  it('turns on after a yes, and off without asking', async () => {
    let asked = 0;
    const t = setUp({ confirm: async () => { asked++; return { ok: true }; } });
    try {
      assert.equal((await click(t, true)).enabled, true);
      assert.equal((await click(t, true)).enabled, true);
      assert.equal((await click(t, false)).enabled, false);
      assert.equal(asked, 1);
      isOff(t);
    } finally {
      await t.end();
    }
  });

  it('asks once while a question is open, and a "turn off" cancels it', async () => {
    let answer;
    let signal;
    let asked = 0;
    const t = setUp({
      confirm: (_win, options) => { asked++; signal = options.signal; return new Promise(r => { answer = r; }); }
    });
    try {
      const first = click(t, true);
      await pause(10);
      assert.equal(t.control.parts.state(1).asking, true);
      await click(t, true, t.wins[1]);
      assert.equal(asked, 1);
      await click(t, false, t.wins[1]);
      assert.equal(signal.aborted, true);
      answer({ ok: true }); // too late to count
      await first;
      isOff(t);
    } finally {
      await t.end();
    }
  });

  it('does not turn on when the window that asked has closed, or the browser is quitting', async () => {
    for (const leave of [(t) => { t.win.isDestroyed = () => true; }, (t) => t.control.shutdown()]) {
      let answer;
      const t = setUp({ confirm: () => new Promise(r => { answer = r; }) });
      try {
        const asked = click(t, true);
        await pause(10);
        leave(t);
        answer({ ok: true });
        await asked;
        isOff(t);
      } finally {
        await t.end();
      }
    }
  });

  it('takes only a real "true" from the window, and nothing from a tab', async () => {
    let asked = 0;
    const t = setUp({ confirm: async () => { asked++; return { ok: true }; } });
    try {
      for (const value of ['true', 1, {}, undefined]) await click(t, value);
      assert.equal(asked, 0);
      assert.throws(() => t.ipcHandlers.get('local-control:set-enabled')({ sender: t.tab().hostWebContents }, true));
      isOff(t);
    } finally {
      await t.end();
    }
  });

  it('is built in by default, so leaving it out cannot skip it', async () => {
    // Nothing passed for `confirm`: macOS and Linux get the system dialog
    const t = setUp();
    try {
      const asked = [];
      const control = createLocalControl({
        userData: t.userData, platform: 'linux', safe: { available: () => false }, fromPartition: () => null,
        contentsFromId: () => null, windows: { all: () => [] }, cli: {},
        ask: async (_win, options) => { asked.push(options); return { response: 1 }; }
      });
      await control.setEnabled(true);
      assert.equal(control.enabled, false);
      assert.equal(asked[0].message, QUESTION.message);
    } finally {
      await t.end();
    }
  });
});

describe('What is asked on each system', () => {
  it('macOS and Linux: a system dialog where Enter and Escape cancel', async () => {
    for (const platform of ['darwin', 'linux']) {
      assert.deepEqual(await turnOnCheck({ platform, ask: async () => ({ response: 0 }) })(null), { ok: true });
      assert.deepEqual(await turnOnCheck({ platform, ask: async () => ({ response: 1 }) })(null), { ok: false });
    }
    assert.equal(QUESTION.defaultId, 1);
    assert.equal(QUESTION.cancelId, 1);
  });

  it('Windows: only "verified" turns it on, and a plain dialog is never enough', async () => {
    const ask = async () => assert.fail('no system dialog on Windows');
    for (const verdict of ['verified', 'cancelled', 'failed', 'nopassword', 'unavailable', 'nonsense']) {
      const answer = await turnOnCheck({ platform: 'win32', ask, windowsCheck: async () => verdict })(null);
      assert.equal(answer.ok, verdict === 'verified', verdict);
      if (verdict === 'cancelled') assert.equal(answer.message, null);
      else if (!answer.ok) assert.match(answer.message, /Claude link/);
    }
  });

  it('Windows: only a clean run saying one known word counts', async () => {
    assert.equal(readVerdict('RESULT verified\r\n', 0), 'verified');
    assert.equal(readVerdict('RESULT verified\r\n', 1), 'unavailable');
    assert.equal(readVerdict('RESULT verified\r\n', null), 'unavailable', 'stopped or timed out');
    assert.equal(readVerdict('RESULT failed\nRESULT verified\n', 0), 'unavailable');
    assert.equal(readVerdict('verified\n', 0), 'unavailable');
    assert.equal(readVerdict('RESULT maybe\n', 0), 'unavailable');
    assert.equal(readVerdict('', 0), 'unavailable');
    assert.equal(await askWindows(null, { run: async () => { throw new Error('no'); } }), 'unavailable');
    assert.equal(await askWindows(null, { run: async () => ({ out: 'RESULT cancelled', err: '', code: 0 }) }), 'cancelled');
  });

  it('Windows: the prompt is tied to the window, and the password is never unpacked', () => {
    const pointer = Buffer.alloc(8);
    pointer.writeBigUInt64LE(123456n);
    assert.equal(handleOf({ getNativeWindowHandle: () => pointer }), 123456n);
    assert.equal(handleOf(undefined), 0n);
    const script = confirmScript(123456n);
    assert.match(script, /\[IntPtr\]::new\(\[long\]123456\)/);
    assert.match(script, /CredUIPromptForWindowsCredentials/);
    assert.match(script, /LsaLogonUser/);
    // Nothing that would turn the sealed buffer into a name and password
    assert.doesNotMatch(script, /CredUnPackAuthenticationBuffer|PtrToString|SecureString|Get-Credential/);
    // The only password ever passed in is the empty one, to notice an account without one
    assert.deepEqual([...script.matchAll(/LogonUser\(name\[[^\n]*?, (""),/g)].map(m => m[1]), ['""']);
    assert.match(script, /Marshal\.WriteByte\(buffer, i, 0\)/);
    // Plain ASCII, whatever the console's code page
    assert.match(script, /^[\x09\x0a\x0d\x20-\x7e]*$/);
    assert.throws(() => confirmScript('1; calc'));
  });
});
