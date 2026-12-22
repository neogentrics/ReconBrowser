// Read Aloud with the natural voices: what is saved, when the natural voice is used and when the computer's own is,
// what is said (pronunciation, breathing) and how the download asks first. The model itself is replaced by a stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ReadAloud, cleanSettings, ALL_VOICES } = require('../src/main/voice-service.js');

function standIn({ installed = true } = {}) {
  const calls = { speak: [], installed: 0, removed: 0, cancelled: 0 };
  let ready = installed;
  return {
    calls,
    status: () => ({ installed: ready, downloading: false, done: ready ? 400e6 : 0, total: 400e6, error: null, voices: ['F1', 'M1'], licenseUrl: 'https://example.test/license' }),
    install: async (progress) => { calls.installed++; ready = true; progress({ installed: true }); },
    cancel: () => { calls.cancelled++; },
    remove: async () => { calls.removed++; ready = false; },
    speak: async (job) => { calls.speak.push(job); return { sampleRate: 1000, samples: new Float32Array(2000), ms: 100 }; },
    cancelSpeech: () => { calls.cancelled++; },
  };
}
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'read-aloud-'));
const english = ['The quick brown fox jumps over the lazy dog and then runs off into the quiet green woods.', 'It was the best of times, it was the worst of times, and the people were not sure which.'];

test('what is saved is made safe: an unknown voice, pace or a huge pronunciation list cannot get in', () => {
  const s = cleanSettings({ voice: 'nobody', reading: { pace: 99, quality: 'ludicrous', warmth: -3, breathing: 'always' }, say: [{ word: 'Nginx', say: 'engine X' }, { word: '', say: 'x' }, { word: 'a'.repeat(200), say: 'x' }, 'junk'], speed: 7 });
  assert.equal(s.voice, '');
  assert.equal(s.reading.quality, 'balanced');
  assert.equal(s.reading.breathing, 'off');
  assert.deepEqual(s.say, [{ word: 'Nginx', say: 'engine X' }]);
  assert.equal(s.speed, 1);
  assert.equal(s.highlight, true);
  assert.ok(ALL_VOICES.includes('F1') && ALL_VOICES.includes('B1'), 'the single voices and the blends are all offered');
  assert.equal(cleanSettings({ say: Array.from({ length: 500 }, (_, i) => ({ word: `w${i}`, say: 'x' })) }).say.length, 200);
});

test('settings are kept on disk, and a damaged file starts again from the defaults', () => {
  const dir = temp();
  const a = new ReadAloud({ dir, store: standIn() });
  a.setSettings({ voice: 'F1', reading: { warmth: 0 } });
  const b = new ReadAloud({ dir, store: standIn() });
  assert.equal(b.getSettings().voice, 'F1');
  assert.equal(b.getSettings().reading.warmth, 0);
  fs.writeFileSync(path.join(dir, 'read-aloud.json'), '{ not json');
  assert.equal(new ReadAloud({ dir, store: standIn() }).getSettings().voice, '');
});

test('the natural voice reads only when it is chosen, downloaded and speaks the page\u2019s language', () => {
  const chosen = new ReadAloud({ dir: temp(), store: standIn() });
  assert.equal(chosen.begin(english).natural, false, 'the computer\u2019s own voice is the default');
  chosen.setSettings({ voice: 'F1' });
  assert.equal(chosen.begin(english).natural, true);
  const missing = new ReadAloud({ dir: temp(), store: standIn({ installed: false }) });
  missing.setSettings({ voice: 'F1' });
  const plan = missing.begin(english);
  assert.equal(plan.natural, false, 'not downloaded yet: the computer\u2019s voice, and the page is told which voice was wanted');
  assert.equal(plan.voice, 'F1');
});

test('a sentence is said the way the pronunciation list says, at the chosen pace and warmth', async () => {
  const store = standIn();
  const voices = new ReadAloud({ dir: temp(), store });
  voices.setSettings({ voice: 'M1', reading: { pace: 1.25, warmth: 0.9 }, say: [{ word: 'quick', say: 'kwick' }] });
  voices.begin(english);
  const out = await voices.speak({ i: 0, speed: 1.5 });
  assert.equal(out.sampleRate, 1000);
  const job = store.calls.speak[0];
  assert.match(job.text, /The kwick brown fox/);
  assert.equal(job.voice, 'M1');
  assert.equal(job.speed, 1.25 * 1.5);
  assert.equal(job.warmth, 0.9);
  assert.equal(job.lang, 'en');
  assert.deepEqual(await voices.speak({ i: 99 }), { error: 'invalid' });
});

test('breathing is a breath before the first sentence and a sigh after the last, only when it is on', async () => {
  const store = standIn();
  const voices = new ReadAloud({ dir: temp(), store });
  voices.setSettings({ voice: 'F1' });
  voices.begin(english);
  await voices.speak({ i: 0, fresh: true });
  assert.doesNotMatch(store.calls.speak[0].text, /<breath>/);
  voices.setSettings({ reading: { breathing: 'reading' } });
  await voices.speak({ i: 0, fresh: true });
  await voices.speak({ i: 1 });
  assert.match(store.calls.speak[1].text, /^<breath> /);
  assert.match(store.calls.speak[2].text, / <sigh>$/);
});

test('the first sentence is made quickly so a voice starts at once, and later ones get the chosen quality', async () => {
  const store = standIn();
  const voices = new ReadAloud({ dir: temp(), store });
  voices.setSettings({ voice: 'F1', reading: { quality: 'best' } });
  voices.begin(english);
  await voices.speak({ i: 0, fresh: true });
  await voices.speak({ i: 1 });
  assert.equal(store.calls.speak[0].steps, 5);
  assert.equal(store.calls.speak[1].steps, 16);
});

test('a voice that fails answers with an error the page can show, and never throws', async () => {
  const store = standIn();
  store.speak = async () => { throw new Error('The natural voices aren\u2019t downloaded'); };
  const voices = new ReadAloud({ dir: temp(), store });
  voices.setSettings({ voice: 'F1' });
  voices.begin(english);
  assert.match((await voices.speak({ i: 0 })).error, /aren\u2019t downloaded/);
});

test('the download asks first, shows the size and the licence, and does nothing on Cancel', async () => {
  const store = standIn({ installed: false });
  const asked = [];
  const opened = [];
  const answers = [1, 0];                                       // Read the License, then Download
  const voices = new ReadAloud({ dir: temp(), store, ask: async (o) => { asked.push(o); return answers.shift(); }, openLicense: (u) => opened.push(u) });
  const done = await voices.install();
  assert.equal(done.installed, true);
  assert.equal(asked.length, 2);
  assert.match(asked[0].detail, /About 400 MB/);
  assert.match(asked[0].detail, /OpenRAIL-M/);
  assert.equal(opened.length, 1);
  assert.match(opened[0], /^https:\/\/huggingface\.co\/.*LICENSE$/, 'the licence page that the model is published under');

  const cancelled = standIn({ installed: false });
  const refused = new ReadAloud({ dir: temp(), store: cancelled, ask: async () => 2 });
  const answer = await refused.install();
  assert.equal(answer.canceled, true);
  assert.equal(cancelled.calls.installed, 0, 'nothing was downloaded');
});

test('removing the voices asks first, and only a yes removes them', async () => {
  const store = standIn();
  const no = new ReadAloud({ dir: temp(), store, ask: async () => 1 });
  assert.equal((await no.remove()).installed, true);
  assert.equal(store.calls.removed, 0);
  const yes = new ReadAloud({ dir: temp(), store, ask: async () => 0 });
  assert.equal((await yes.remove()).installed, false);
  assert.equal(store.calls.removed, 1);
});
