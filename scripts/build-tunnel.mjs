#!/usr/bin/env node
// Builds the private tunnel's helper (tunnel-helper/, Go) into tunnel-helper/bin/<os>-<arch>/.
//
//   node scripts/build-tunnel.mjs              the helper for this computer
//   node scripts/build-tunnel.mjs --os win     both processors of one system (win, mac or linux)
//   node scripts/build-tunnel.mjs --all        all six
//   node scripts/build-tunnel.mjs --fake       also builds the test stand-in for the home server (fakehome)
//
// The helper has no C code, so Go builds every target from any computer. If Go is not installed, a build for this
// computer's own run is skipped with a note (the tunnel is then off in that copy); a packaging run (--os/--all) fails.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir, platform, arch } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'tunnel-helper');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

const NAMES = { win: 'windows', mac: 'darwin', linux: 'linux' };
const hostOs = { win32: 'win', darwin: 'mac', linux: 'linux' }[platform()];
const hostArch = arch() === 'arm64' ? 'arm64' : 'x64';

function findGo() {
  const exe = platform() === 'win32' ? 'go.exe' : 'go';
  const candidates = [process.env.GOROOT && path.join(process.env.GOROOT, 'bin', exe), path.join(homedir(), 'sdk', 'go', 'bin', exe), platform() === 'win32' ? 'C:\\Program Files\\Go\\bin\\go.exe' : '/usr/local/go/bin/go'];
  for (const c of candidates) if (c && existsSync(c)) return c;
  return exe; // on the PATH, or not at all
}

const go = findGo();
const probe = spawnSync(go, ['version'], { encoding: 'utf8' });
const packaging = flag('--all') || value('--os');
if (probe.error || probe.status !== 0) {
  const message = 'Go is not installed, so the private tunnel helper was not built (https://go.dev/dl/).';
  if (packaging) { console.error(message); process.exit(1); }
  console.warn(message + ' The private tunnel will be unavailable in this copy.');
  process.exit(0);
}

let targets;
if (flag('--all')) targets = Object.keys(NAMES).flatMap(os => ['x64', 'arm64'].map(a => [os, a]));
else if (value('--os')) {
  if (!NAMES[value('--os')]) { console.error(`--os must be win, mac or linux, not ${value('--os')}`); process.exit(1); }
  targets = ['x64', 'arm64'].map(a => [value('--os'), a]);
} else targets = [[hostOs, hostArch]];

function build(outFile, pkg, os, a) {
  mkdirSync(path.dirname(outFile), { recursive: true });
  const result = spawnSync(go, ['build', '-trimpath', '-ldflags', '-s -w', '-o', outFile, pkg], {
    cwd: dir, stdio: 'inherit',
    env: { ...process.env, CGO_ENABLED: '0', GOOS: NAMES[os], GOARCH: a === 'x64' ? 'amd64' : 'arm64', GOFLAGS: '-mod=mod' }
  });
  if (result.status !== 0) { console.error(`The ${os}-${a} helper did not build.`); process.exit(1); }
}

for (const [os, a] of targets) {
  const out = path.join(dir, 'bin', `${os}-${a}`, os === 'win' ? 'recon-tunnel.exe' : 'recon-tunnel');
  build(out, '.', os, a);
  console.log(`built ${path.relative(root, out)}`);
}
if (flag('--fake')) {
  const out = path.join(dir, 'bin', `${hostOs}-${hostArch}`, hostOs === 'win' ? 'fakehome.exe' : 'fakehome');
  build(out, './fakehome', hostOs, hostArch);
  console.log(`built ${path.relative(root, out)} (tests only)`);
}
