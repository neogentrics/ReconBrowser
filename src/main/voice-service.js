'use strict';
// Read Aloud with the natural voices (recon-core/read-aloud). The model is downloaded once, after asking, and speaks on
// this computer. This file is the Browser's side of it: the saved choices, and the channels the window uses.
// The window sends a page's sentences once (voice:begin), then asks for them one at a time (voice:speak).
const fs = require('fs');
const path = require('path');
const { VoiceStore, VOICES, LICENSE_URL } = require('./core/read-aloud/voices');
const { LANGS, BLENDS, voiceLabel, applyPronunciation, breathAt, withBreath, guessLang, modelLang } = require('./core/read-aloud/voice-text');
const { DEFAULT_READING, cleanReading, stepGovernor, QUALITY, QUICK_STEPS } = require('./core/read-aloud/voice-tone');

const ALL_VOICES = [...VOICES, ...Object.keys(BLENDS)];
const MAX_SENTENCES = 5000;
const MAX_SAY = 200;

/** What is saved: which voice ('' is the computer’s own), how it is read, the pronunciation list, the highlight. */
function cleanSettings(input = {}) {
  const say = Array.isArray(input.say) ? input.say : [];
  return {
    voice: ALL_VOICES.includes(input.voice) ? input.voice : '',
    reading: cleanReading(input.reading),
    say: say
      .filter((r) => r && typeof r.word === 'string' && typeof r.say === 'string' && r.word.trim() && r.word.length <= 80 && r.say.length <= 160)
      .slice(0, MAX_SAY)
      .map((r) => ({ word: r.word.trim(), say: r.say.trim() })),
    highlight: input.highlight !== false,
    speed: [0.75, 1, 1.25, 1.5].includes(Number(input.speed)) ? Number(input.speed) : 1,
  };
}

class ReadAloud {
  /**
   * @param {object} o
   * @param {string} o.dir          where the settings (read-aloud.json) and the voices folder live
   * @param {object} o.store        a VoiceStore, or anything with its status/install/remove/speak/cancelSpeech
   * @param {(status:object)=>void} [o.onProgress]
   * @param {(options:object)=>Promise<number>} [o.ask]  a question with buttons; resolves to the button’s index
   * @param {(url:string)=>void} [o.openLicense]
   */
  constructor({ dir, store, onProgress = () => {}, ask = async () => 0, openLicense = () => {} }) {
    this.file = path.join(dir, 'read-aloud.json');
    this.store = store;
    this.onProgress = onProgress;
    this.ask = ask;
    this.openLicense = openLicense;
    try { this.settings = cleanSettings(JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch { this.settings = cleanSettings(); }
    this.items = [];
    this.lang = 'en';
    this.governor = stepGovernor();
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.settings, null, 2), 'utf8');
    fs.renameSync(`${this.file}.tmp`, this.file);
  }

  getSettings() { return JSON.parse(JSON.stringify(this.settings)); }

  setSettings(patch = {}) {
    this.settings = cleanSettings({ ...this.settings, ...patch, reading: { ...this.settings.reading, ...(patch.reading || {}) } });
    this.save();
    return this.getSettings();
  }

  /** The menu: every voice by name, with the blends marked. */
  status() {
    const s = this.store.status();
    return { ...s, labels: Object.fromEntries(ALL_VOICES.map((id) => [id, voiceLabel(id)])), voices: ALL_VOICES, settings: this.getSettings() };
  }

  async install() {
    const now = this.store.status();
    if (now.installed) return this.status();
    const mb = Math.round(now.total / 1e6 / 10) * 10;
    for (;;) {
      const pick = await this.ask({
        title: 'Natural voices',
        message: 'Download the natural voices?',
        detail: `About ${mb} MB, downloaded once. After that they work offline: nothing you read is ever sent anywhere.\n\nThe voices are Supertonic 3 by Supertone, under the OpenRAIL-M license, which forbids using them to impersonate people, to deceive, or to harm anyone.`,
        buttons: ['Download', 'Read the License', 'Cancel'],
      });
      if (pick === 1) { this.openLicense(LICENSE_URL); continue; }
      if (pick !== 0) return { ...this.status(), canceled: true };
      break;
    }
    await this.store.install((s) => this.onProgress({ ...s, voices: ALL_VOICES }));
    return this.status();
  }

  cancelDownload() { this.store.cancel(); return this.status(); }

  async remove() {
    const pick = await this.ask({
      title: 'Natural voices',
      message: 'Remove the natural voices?',
      detail: 'This frees the space they use. Your computer’s own voices stay, and you can download the natural ones again at any time.',
      buttons: ['Remove', 'Cancel'],
    });
    if (pick !== 0) return this.status();
    await this.store.remove();
    return this.status();
  }

  /** The page’s sentences, once. Says whether the natural voice can read them (it’s on, downloaded, and speaks the language). */
  begin(sentences) {
    const list = (Array.isArray(sentences) ? sentences : []).slice(0, MAX_SENTENCES).filter((t) => typeof t === 'string').map((t) => t.slice(0, 2000));
    this.items = list.map((text) => ({ text, block: 0, heading: false }));
    this.governor.reset();
    this.lang = guessLang(list.slice(0, 200).join(' ')) || 'en';
    const natural = !!this.settings.voice && this.store.status().installed && !!modelLang(this.lang) && LANGS.includes(this.lang);
    return { natural, lang: this.lang, voice: this.settings.voice, count: this.items.length };
  }

  /** Sentence i as sound: { sampleRate, samples, ms, steps } or { error }. */
  async speak({ i, fresh = false, speed = 1 } = {}) {
    const item = this.items[i];
    if (!item) return { error: 'invalid' };
    const reading = this.settings.reading;
    const text = withBreath(applyPronunciation(item.text, this.settings.say), breathAt(reading.breathing, this.items, i, fresh));
    const wanted = this.governor.cap(QUALITY[reading.quality]);
    const steps = fresh ? Math.min(wanted, QUICK_STEPS) : wanted;
    const pace = Math.min(3, Math.max(0.5, reading.pace * (Number(speed) || 1)));
    try {
      const out = await this.store.speak({ text, lang: this.lang, voice: this.settings.voice, speed: pace, steps, warmth: reading.warmth, head: 0.1, tail: 0.3 });
      this.governor.note(out.ms, out.samples.length / out.sampleRate, steps);
      return { sampleRate: out.sampleRate, samples: out.samples, ms: out.ms, steps };
    } catch (err) {
      return { error: String(err.message || err).slice(0, 200) };
    }
  }

  cancel() { this.store.cancelSpeech(); }
}

/** The channels the window uses. `electron` is what main process has: ipcMain, dialog, BrowserWindow, shell, net, utilityProcess, app. */
function registerVoices({ ipcMain, dialog, BrowserWindow, shell, net, utilityProcess, app, appRoot, broadcast, fake = false }) {
  const dir = app.getPath('userData');
  const store = new VoiceStore({
    root: path.join(dir, 'voices'),
    fetch: (url, opts) => net.fetch(url, opts),
    fork: (script) => utilityProcess.fork(script, [], { serviceName: 'Recon Browser voices', stdio: 'ignore' }),
    worker: path.join(appRoot, 'dist', 'voice-worker.cjs'),
    fake,
  });
  const voices = new ReadAloud({
    dir,
    store,
    onProgress: (s) => broadcast('voice-progress', s),
    openLicense: (url) => shell.openExternal(url),
    ask: fake ? async () => 0 : async (o) => {
      const win = BrowserWindow.getFocusedWindow() || undefined;
      const { response } = await dialog.showMessageBox(win, { type: 'question', title: o.title, noLink: true, buttons: o.buttons, defaultId: 0, cancelId: o.buttons.length - 1, message: o.message, detail: o.detail });
      return response;
    },
  });
  ipcMain.handle('voice:status', () => voices.status());
  ipcMain.handle('voice:install', () => voices.install());
  ipcMain.handle('voice:cancel-download', () => voices.cancelDownload());
  ipcMain.handle('voice:remove', () => voices.remove());
  ipcMain.handle('voice:get-settings', () => voices.getSettings());
  ipcMain.handle('voice:set-settings', (_e, patch) => voices.setSettings(patch && typeof patch === 'object' ? patch : {}));
  ipcMain.handle('voice:begin', (_e, sentences) => voices.begin(sentences));
  ipcMain.handle('voice:speak', (_e, job) => voices.speak(job && typeof job === 'object' ? job : {}));
  ipcMain.handle('voice:cancel', () => voices.cancel());
  return voices;
}

module.exports = { ReadAloud, registerVoices, cleanSettings, ALL_VOICES };
