import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { AudioGrabberManager } = require('../src/main/audio-grabber.js');

const fresh = () => new AudioGrabberManager(fs.mkdtempSync(path.join(os.tmpdir(), 'rb-grab-')));

it('says whether a detected address is new, so the list is redrawn only then', () => {
  const grabber = fresh();
  assert.equal(grabber.recordDetectedMedia(7, { url: 'https://a.example/x.mp3' }), true);
  assert.equal(grabber.recordDetectedMedia(7, { url: 'https://a.example/x.mp3' }), false);
});

it('names a saved file after what the server says it is, not only the address', async () => {
  const grabber = fresh();
  for (const [served, ending] of [['audio/wav', '.wav'], ['audio/ogg; codecs=opus', '.ogg'], ['audio/mp4', '.m4a'], ['video/mp4', '.mp4'], ['application/octet-stream', '.mp3']]) {
    const clip = await grabber.downloadClip({ url: 'https://a.example/stream' }, async () => new Response('abc', { headers: { 'content-type': served } }));
    assert.equal(path.extname(clip.filename), ending, served);
    assert.equal(clip.sizeBytes, 3);
  }
});
