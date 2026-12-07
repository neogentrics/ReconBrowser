import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The settings that are built in. tests/packaged/fuses.mjs reads them back out of
// the packaged app, and runs in CI and in the release workflow.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(read('package.json'));

describe('#55: release hardening', () => {
  it('turns the three protections on and the two debugging doors off', () => {
    assert.deepEqual(pkg.build.electronFuses, {
      enableCookieEncryption: true,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      enableNodeCliInspectArguments: false,
      enableNodeOptionsEnvironmentVariable: false,
      grantFileProtocolExtraPrivileges: false,
      resetAdHocDarwinSignature: true
    });
  });

  it('leaves RunAsNode as it was, until the Claude link launcher is chosen', () => {
    assert.equal('runAsNode' in pkg.build.electronFuses, false);
    assert.match(read('tests/packaged/fuses.mjs'), /RunAsNode: ON,/);
  });

  it('keeps the app inside the app file that is checked', () => {
    assert.notEqual(pkg.build.asar, false);
    assert.equal(pkg.build.asarUnpack, undefined);
    assert.notEqual(pkg.build.disableAsarIntegrity, true);
  });

  it('reads the fuses of the packaged build in CI, and before a release is published', () => {
    assert.match(read('.github/workflows/ci.yml'), /run: node tests\/packaged\/fuses\.mjs/);
    const release = read('.github/workflows/release.yml');
    const check = release.indexOf('run: node tests/packaged/fuses.mjs');
    assert.ok(check > release.indexOf('npm run dist:') && check < release.indexOf('Publish Release Assets'));
  });
});
