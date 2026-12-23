import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const { launchTargets } = require('../src/main/launch-targets.js');
const nsh = read('build/installer.nsh');
const pkg = JSON.parse(read('package.json'));
const main = read('src/main/index.js');
const renderer = read('src/renderer/renderer.js');

const section = (name) => nsh.slice(nsh.indexOf(`!macro ${name}`), nsh.indexOf('!macroend', nsh.indexOf(`!macro ${name}`)));

describe('#56: the installer registers a browser', () => {
  const install = section('customInstall');

  it('is part of the installer', () => {
    assert.equal(pkg.build.nsis.include, 'build/installer.nsh');
  });

  it('declares http, https and HTML files, and lists itself for Default apps', () => {
    for (const [group, name, type] of [
      ['URLAssociations', 'http', 'URL'], ['URLAssociations', 'https', 'URL'],
      ['FileAssociations', '.htm', 'HTML'], ['FileAssociations', '.html', 'HTML']
    ]) {
      assert.ok(install.includes(`"\${RB_CLIENT}\\Capabilities\\${group}" "${name}" "\${RB_${type}_TYPE}"`), `${group} ${name}`);
    }
    assert.match(install, /"Software\\RegisteredApplications" "\$\{RB_ID\}" "\$\{RB_CLIENT\}\\Capabilities"/);
    assert.match(install, /"URL Protocol" ""/);
  });

  it('opens what Windows passes only as an address or a file, never as an option', () => {
    assert.match(nsh, /shell\\open\\command" "" '"\$\{RB_EXE\}" -- "%1"'/);
    assert.equal(nsh.split('%1').length - 1, 1);
  });

  it('never makes itself the default', () => {
    const code = nsh.split('\n').filter(line => !line.trim().startsWith(';')).join('\n');
    assert.doesNotMatch(code, /UserChoice|ms-settings|SetAsDefault|FileAssoc.*APP_ASSOCIATE/i);
    // The only thing written under .htm and .html is the "Open with" list: never their default
    for (const line of code.split('\n').filter(l => /Software\\Classes\\\.html?/.test(l))) {
      // Or the removal of a key that is left with nothing in it
      assert.match(line, /\\OpenWithProgids" "\$\{RB_HTML_TYPE\}"|^\s*!insertmacro rbDeleteIfBare /, line);
    }
    // "/ifempty" deletes a key that still has values, such as another program's default
    assert.doesNotMatch(code, /\/ifempty/i);
    assert.match(section('rbDeleteIfBare'), /EnumRegValue[^\n]*\n\s*\$\{if\} \$\{Errors\}\s*EnumRegKey[^\n]*\n\s*\$\{if\} \$R9 == ""\s*DeleteRegKey/);
    assert.doesNotMatch(code, /Software\\Classes\\https?["\\]/);
  });

  it('removes everything it wrote on uninstall, but not during an update', () => {
    const uninstall = section('customUnInstall');
    assert.match(uninstall, /\$\{ifNot\} \$\{isUpdated\}[\s\S]*\$\{endIf\}/);
    for (const key of ['${RB_CLIENT}', 'Software\\Classes\\${RB_URL_TYPE}', 'Software\\Classes\\${RB_HTML_TYPE}']) {
      assert.ok(uninstall.includes(`DeleteRegKey SHELL_CONTEXT "${key}"`), key);
    }
    for (const key of ['Software\\RegisteredApplications" "${RB_ID}"', '.htm\\OpenWithProgids" "${RB_HTML_TYPE}"', '.html\\OpenWithProgids" "${RB_HTML_TYPE}"']) {
      assert.ok(uninstall.includes(key), key);
    }
  });

  it('uses the hive of the kind of install, never a fixed one', () => {
    assert.doesNotMatch(nsh.split('\n').filter(l => !l.startsWith(';')).join('\n'), /\bHK(CU|LM|CR)\b/);
  });
});

describe('#56: what the system asks the browser to open', () => {
  const cwd = path.resolve('/work');
  const there = path.resolve(cwd, 'page.html');
  const open = (...args) => launchTargets(['ReconBrowser.exe', ...args], { cwd, exists: (f) => f === there });

  it('opens web addresses, after "--" too', () => {
    assert.deepEqual(open('--', 'https://example.com/a?b=1#c'), ['https://example.com/a?b=1#c']);
    assert.deepEqual(open('--some-switch=1', 'HTTP://Example.com'), ['http://example.com/']);
  });

  it('opens an HTML file that exists, by path or file address', () => {
    assert.deepEqual(open('page.html'), [pathToFileURL(there).href]);
    assert.deepEqual(open(there), [pathToFileURL(there).href]);
    assert.deepEqual(open('file:///tmp/x.htm'), ['file:///tmp/x.htm']);
  });

  it('ignores everything else', () => {
    for (const arg of [
      '.', '--inspect', '--', '/some/thing', 'missing.html', 'notes.txt', 'javascript:alert(1)', 'data:text/html,hi',
      'chrome://settings', 'file:///etc/hostname', 'ms-settings:x', 'recon:anything.html', 'http://', '', '-x=http://a.example'
    ]) {
      assert.deepEqual(open(arg), [], arg);
    }
    assert.deepEqual(launchTargets(['https://not-an-argument.example']), [], 'the first entry is the program');
    assert.deepEqual(launchTargets(undefined), []);
  });

  it('opens each once, and not an unlimited number', () => {
    const many = Array.from({ length: 30 }, (_, i) => `https://e.example/${i}`);
    assert.equal(open(...many).length, 10);
    assert.equal(open(many[0], many[0]).length, 1);
  });

  it('is acted on at the first launch and later ones', () => {
    assert.match(main, /const asked = launchTargets\(process\.argv\);\s*if \(asked\.length\) showTargets\(first, asked, \{ fresh: true \}\);/);
    assert.match(main, /app\.on\('second-instance', \(_event, argv, cwd\) => \{\s*startup\.then\(\(\) => openAsked\(argv, cwd\) \|\| openWindow\(\)\);/);
    assert.match(read('src/preload/ui.js'), /'open-external-links'/);
  });
});

describe('#56: the window opens them', () => {
  function receive(openTabs, message) {
    const tabs = new Map(openTabs.map(t => [t.id, t]));
    const done = [];
    const handlers = {};
    const context = vm.createContext({
      tabs,
      createTab: (url) => done.push(['open', url]),
      containerFor: (_url, id) => id,
      closeTab: (id) => done.push(['close', id]),
      ipcRenderer: { on: (channel, fn) => { handlers[channel] = fn; } }
    });
    const start = renderer.indexOf('// Links and files the system asked the browser to open');
    vm.runInContext(renderer.slice(start, renderer.indexOf("ipcRenderer.on('open-link-ephemeral'", start)), context);
    handlers['open-external-links'](null, message);
    return done;
  }
  const start = { id: 1, url: 'file:///app/startpage.html' };

  it('replaces the untouched start tab of a window opened for them', () => {
    assert.deepEqual(receive([start], { urls: ['https://a.example/'], replaceStartTab: true }), [['open', 'https://a.example/'], ['close', 1]]);
  });

  it('closes no tab in a window that was already open', () => {
    assert.deepEqual(receive([start], { urls: ['https://a.example/'], replaceStartTab: false }), [['open', 'https://a.example/']]);
    assert.deepEqual(receive([{ id: 1, url: 'https://mine.example/' }], { urls: ['https://a.example/'], replaceStartTab: true }), [['open', 'https://a.example/']]);
  });
});
