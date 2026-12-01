import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const bytes = (file) => fs.readFileSync(path.join(root, file));
const text = (file) => bytes(file).toString('utf8').replace(/\r\n/g, '\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Width and height as a PNG file states them. */
function pngSize(file) {
  assert.ok(file.subarray(0, 8).equals(PNG), 'not a PNG');
  return [file.readUInt32BE(16), file.readUInt32BE(20)];
}

/** The pictures inside an .ico file, each with the size its picture really has. */
function icoEntries(file) {
  assert.equal(file.readUInt16LE(0), 0);
  assert.equal(file.readUInt16LE(2), 1, 'not an icon file');
  return Array.from({ length: file.readUInt16LE(4) }, (_, i) => {
    const at = 6 + 16 * i;
    const listed = [file[at] || 256, file[at + 1] || 256];
    const length = file.readUInt32LE(at + 8), offset = file.readUInt32LE(at + 12);
    assert.ok(offset + length <= file.length, 'an entry runs past the end of the file');
    const picture = file.subarray(offset, offset + length);
    // A bitmap entry states double its height, for the mask under the picture
    const real = picture.subarray(0, 8).equals(PNG)
      ? pngSize(picture)
      : [picture.readInt32LE(4), picture.readInt32LE(8) / 2];
    return { listed, real };
  });
}

describe('Issue #73: the app icon', () => {
  it('has a square build/icon.png of 512 pixels or more (the least a macOS icon is made from)', () => {
    const [width, height] = pngSize(bytes('build/icon.png'));
    assert.equal(width, height);
    assert.ok(width >= 512, `${width} pixels`);
  });

  it('has 16, 32, 48 and 256 pixel pictures in build/icon.ico, each the size it says', () => {
    const entries = icoEntries(bytes('build/icon.ico'));
    for (const { listed, real } of entries) assert.deepEqual(real, listed);
    const sizes = entries.map(e => e.listed[0]);
    for (const wanted of [16, 32, 48, 256]) assert.ok(sizes.includes(wanted), `no ${wanted} pixel picture in ${sizes}`);
  });

  it('leaves the builder to find the icons in build/, except for what the Mac needs', () => {
    const { build } = JSON.parse(text('package.json'));
    assert.equal(build.directories.buildResources, 'build');
    // An icon named for one system would leave that system on a different picture.
    // The exception: the Mac is given the same drawing at 1024 pixels, because its
    // largest Retina size cannot be made from the 512 pixel one. The builder gives
    // Linux the Mac's picture when Linux has none named, so Linux names the 512
    // pixel one: a 1024 pixel icon alone is not found by every Linux desktop
    const named = { 'mac.icon': 'build/icon-1024.png', 'linux.icon': 'build/icon.png' };
    for (const part of ['win', 'nsis', 'portable', 'mac', 'dmg', 'linux', 'appImage', 'deb']) {
      for (const key of ['icon', 'installerIcon', 'uninstallerIcon', 'installerHeaderIcon']) {
        assert.equal(build[part]?.[key], named[`${part}.${key}`], `build.${part}.${key}`);
      }
    }
  });

  it('gives the Mac a 1024 pixel picture, which only the build needs', () => {
    assert.deepEqual(pngSize(bytes('build/icon-1024.png')), [1024, 1024]);
    const { files } = JSON.parse(text('package.json')).build;
    assert.ok(files.indexOf('!build/icon-1024.png') > files.indexOf('build/**'), 'it is not packed into the app');
  });

  it('shows the same drawing on the start page as in build/icon.svg', () => {
    const squash = (s) => s.replace(/>\s+</g, '><').trim();
    const inner = (svg) => squash(svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>')));
    const page = text('src/renderer/startpage.html');
    const start = page.indexOf('<svg', page.indexOf('class="brand-logo"'));
    const shown = page.slice(start, page.indexOf('</svg>', start) + '</svg>'.length);
    const icon = text('build/icon.svg');
    assert.equal(inner(shown), inner(icon));
    assert.equal(shown.match(/viewBox="[^"]+"/)[0], icon.match(/viewBox="[^"]+"/)[0]);
  });
});
