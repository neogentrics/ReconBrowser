'use strict';
/**
 * What the About page says about the software inside Recon Browser, and under what licence.
 *
 * Electron and Chromium come with their own full notices (LICENSE.electron.txt and LICENSES.chromium.html, beside the
 * program), which the licences require to travel with it: the About page opens them. The rest are the libraries and
 * data the app itself carries. When something new is bundled, it is added here, and a test checks the list matches
 * package.json and the shared code's lock files.
 */
const fs = require('fs');
const path = require('path');

const LICENCES = [
  { name: 'Electron', licence: 'MIT', url: 'https://github.com/electron/electron/blob/main/LICENSE' },
  { name: 'Chromium and its libraries', licence: 'BSD-3-Clause and others (full list in LICENSES.chromium.html)', url: 'https://chromium.googlesource.com/chromium/src/+/main/LICENSE' },
  { name: 'Node.js', licence: 'MIT', url: 'https://github.com/nodejs/node/blob/main/LICENSE' },
  { name: 'electron-updater', licence: 'MIT', url: 'https://github.com/electron-userland/electron-builder/blob/master/LICENSE' },
  { name: 'ONNX Runtime Web (natural voices)', licence: 'MIT', url: 'https://github.com/microsoft/onnxruntime/blob/main/LICENSE' },
  { name: 'Supertonic voice model (downloaded when you ask)', licence: 'OpenRAIL-M', url: 'https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE' },
  { name: 'Typefaces that come with the app (Atkinson Hyperlegible Next, Lexend, OpenDyslexic, Inter, Literata, JetBrains Mono)', licence: 'SIL Open Font Licence 1.1', url: 'https://openfontlicense.org/' },
  { name: 'Shared Recon Towers code and themes (recon-core, recon-theme)', licence: 'The licence of this project (see LICENSE)', url: 'https://github.com/neogentrics/ReconBrowser/blob/main/LICENSE' }
];

/** The tag a lock file records, or '' when there is none (a lock file that is missing or damaged is not an error here). */
function lockTag(root, file) {
  try { return String(JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')).tag || ''); } catch { return ''; }
}

/** The notices that come with the program, where they are. */
function bundledNoticeFiles({ execPath = process.execPath, exists = fs.existsSync } = {}) {
  const dir = path.dirname(execPath);
  return ['LICENSE.electron.txt', 'LICENSES.chromium.html'].map(name => path.join(dir, name)).filter(file => exists(file));
}

module.exports = { LICENCES, lockTag, bundledNoticeFiles };
