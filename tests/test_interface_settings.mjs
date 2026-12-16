import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
const panel = html.slice(html.indexOf('id="panel-interface"'), html.indexOf('id="panel-privacy"'));

describe('Interface & Layout', () => {
  it('is in groups with plain names', () => {
    assert.deepEqual([...panel.matchAll(/<h5 class="subpanel-heading">([^<]+)</g)].map(m => m[1]),
      ['Home and new tab', 'Toolbar', 'Tabs', 'Default browser']);
  });

  it('says that the Start Page choice is a blank tab', () => {
    assert.match(panel, />Recon Start Page \(blank tab\)</);
  });

  it('says what each Recon Apps switch hides', () => {
    assert.match(panel, /Off hides the cards\. The Recon Apps button in the top bar stays\./);
    assert.match(panel, /Off hides that button and nothing else\./);
  });
});
