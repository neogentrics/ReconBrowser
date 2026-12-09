// Reads the fuses of the packaged app and fails if any of them changed.
//   npx electron-builder --dir --publish never && node tests/packaged/fuses.mjs
import { createRequire } from 'node:module';
import { findApps } from './app.mjs';

const { getCurrentFuseWire, FuseV1Options } = createRequire(import.meta.url)('@electron/fuses');
const ON = '1'.charCodeAt(0);
const OFF = '0'.charCodeAt(0);

/** What a release build must have. Change this only on purpose. */
export const EXPECTED = {
  // The app's own program can't be used to run scripts. Claude link's adapter
  // runs on the user's own Node.js.
  RunAsNode: OFF,
  EnableCookieEncryption: ON,
  EnableNodeOptionsEnvironmentVariable: OFF,
  EnableNodeCliInspectArguments: OFF,
  EnableEmbeddedAsarIntegrityValidation: ON,
  OnlyLoadAppFromAsar: ON,
  // The app's pages are not loaded as local files, so local files get nothing extra
  GrantFileProtocolExtraPrivileges: OFF,
  // Not changed from Electron's default
  LoadBrowserProcessSpecificV8Snapshot: OFF
};

const wrong = new Set();
for (const app of findApps()) {
  const wire = await getCurrentFuseWire(app.fuseTarget);
  console.log(`Fuses of ${app.fuseTarget}`);
  for (const [name, expected] of Object.entries(EXPECTED)) {
    const actual = wire[FuseV1Options[name]];
    const word = actual === ON ? 'on' : actual === OFF ? 'off' : `unknown (${actual})`;
    console.log(`${actual === expected ? 'ok  ' : 'FAIL'} ${name}: ${word}`);
    if (actual !== expected) wrong.add(name);
  }
}
if (wrong.size) {
  console.error(`Fuses differ from what a release must have: ${[...wrong].join(', ')}`);
  process.exit(1);
}
