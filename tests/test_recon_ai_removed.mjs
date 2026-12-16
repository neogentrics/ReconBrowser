// Recon AI is out of the product for now (its code is on the recon-ai-parked
// branch). Nothing that ships may show it or talk to Ollama.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src', import.meta.url));
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(c?js|mjs|html|css|json)$/.test(name)) files.push(path);
  }
})(src);

for (const [what, pattern] of [
  ['Ollama', /ollama/i],
  ['its port', /11434/],
  ['its name', /recon[- ]ai/i],
  ['its palette action', /open-ai/],
]) {
  test(`nothing in src mentions ${what}`, () => {
    assert.deepEqual(files.filter((f) => pattern.test(readFileSync(f, 'utf8'))), []);
  });
}
