'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');

// How long a download may go without any data
const IDLE_TIMEOUT_MS = 30000;

function getUserDataPath() {
  try {
    const electron = require('electron');
    if (electron && electron.app && typeof electron.app.getPath === 'function') {
      return electron.app.getPath('userData');
    }
  } catch {}
  return process.env.APPDATA ? path.join(process.env.APPDATA, 'recon-browser') : path.join(os.tmpdir(), 'recon-browser');
}

class AudioGrabberManager {
  constructor(customBaseDir = null) {
    const baseDir = customBaseDir || getUserDataPath();
    this.clipsDir = path.join(baseDir, 'audio_studio_clips');
    this.catalogPath = path.join(baseDir, 'recon_audio_clips.json');
    this.tabDetectedMedia = new Map(); // tabId -> Map(url -> mediaItem)
    this.ensureDir();
    this.memoryCatalog = null;
  }

  ensureDir() {
    if (!fs.existsSync(this.clipsDir)) {
      try { fs.mkdirSync(this.clipsDir, { recursive: true }); } catch {}
    }
  }

  loadCatalog() {
    if (this.memoryCatalog !== null) return this.memoryCatalog;
    if (!fs.existsSync(this.catalogPath)) {
      this.memoryCatalog = [];
      return this.memoryCatalog;
    }
    try {
      const raw = fs.readFileSync(this.catalogPath, 'utf8');
      this.memoryCatalog = JSON.parse(raw || '[]');
      if (!Array.isArray(this.memoryCatalog)) this.memoryCatalog = [];
    } catch {
      this.memoryCatalog = [];
    }
    return this.memoryCatalog;
  }

  saveCatalog(items) {
    this.memoryCatalog = items;
    try {
      const tmp = `${this.catalogPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(items, null, 2), 'utf8');
      fs.renameSync(tmp, this.catalogPath);
      return true;
    } catch (err) {
      console.error('[Audio Grabber] Failed to save catalog:', err);
      return false;
    }
  }

  // Live Detection Buffer (Per-Tab)
  // True when this is an address the tab's list did not have yet
  recordDetectedMedia(tabId, mediaItem) {
    if (!tabId || !mediaItem || !mediaItem.url) return false;
    if (!this.tabDetectedMedia.has(tabId)) {
      this.tabDetectedMedia.set(tabId, new Map());
    }
    const tabMap = this.tabDetectedMedia.get(tabId);
    if (!tabMap.has(mediaItem.url)) {
      tabMap.set(mediaItem.url, {
        id: `media_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        url: mediaItem.url,
        title: mediaItem.title || 'Audio Stream',
        // Left empty when the address does not say: the server does, when it is saved
        mimeType: mediaItem.mimeType || (/\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)([?#]|$)/i.test(mediaItem.url) ? this.inferMimeType(mediaItem.url) : ''),
        duration: mediaItem.duration || 0,
        foundAt: Date.now()
      });
      return true;
    }
    return false;
  }

  getDetectedMedia(tabId) {
    if (!tabId || !this.tabDetectedMedia.has(tabId)) return [];
    return Array.from(this.tabDetectedMedia.get(tabId).values());
  }

  clearDetectedMedia(tabId) {
    if (tabId && this.tabDetectedMedia.has(tabId)) {
      this.tabDetectedMedia.delete(tabId);
    }
  }

  inferMimeType(url) {
    const u = url.toLowerCase();
    if (u.includes('.mp3')) return 'audio/mpeg';
    if (u.includes('.wav')) return 'audio/wav';
    if (u.includes('.ogg')) return 'audio/ogg';
    if (u.includes('.m4a') || u.includes('.aac')) return 'audio/aac';
    if (u.includes('.flac')) return 'audio/flac';
    if (u.includes('.opus')) return 'audio/opus';
    if (u.includes('.webm')) return 'audio/webm';
    return 'audio/mpeg';
  }

  inferExtension(mimeType, url) {
    if (mimeType.includes('wav')) return '.wav';
    if (mimeType === 'video/mp4') return '.mp4';
    if (mimeType === 'audio/mp4') return '.m4a';
    if (mimeType.includes('ogg')) return '.ogg';
    if (mimeType.includes('aac') || mimeType.includes('m4a')) return '.m4a';
    if (mimeType.includes('flac')) return '.flac';
    if (mimeType.includes('opus')) return '.opus';
    if (mimeType.includes('webm')) return '.webm';
    if (url) {
      const match = url.match(/\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)(\?.*)?$/i);
      if (match) return `.${match[1].toLowerCase()}`;
    }
    return '.mp3';
  }

  // Download & Save to Audio Studio Library. `fetchIt` is the fetch of the tab the
  // audio came from, so the download keeps to that tab's proxy. There is no other way
  // to connect from here.
  async downloadClip({ url, title, pageUrl, domain }, fetchIt, { idleMs = IDLE_TIMEOUT_MS } = {}) {
    if (typeof fetchIt !== 'function') throw new Error('No tab to download this audio through');
    let address;
    try { address = new URL(url); } catch { throw new Error('That is not an audio address'); }
    if (address.protocol !== 'http:' && address.protocol !== 'https:') {
      throw new Error('Only web addresses can be downloaded');
    }

    this.ensureDir();
    const id = `clip_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const safeTitle = (title || 'Audio Sample').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
    let mime;
    let filename;
    let filePath;

    const abort = new AbortController();
    let timer;
    const waitAgain = () => {
      clearTimeout(timer);
      timer = setTimeout(() => abort.abort(new Error('Audio download timed out')), idleMs);
    };

    let bytes = 0;
    let file = null;
    try {
      waitAgain();
      const response = await fetchIt(address.href, { signal: abort.signal });
      if (!response.ok) {
        response.body?.cancel().catch(() => {});
        throw new Error(`HTTP status ${response.status} downloading audio clip`);
      }
      // What the server says it is, so an address with no ending is not saved as .mp3
      const served = String(response.headers?.get('content-type') || '').split(';')[0].trim().toLowerCase();
      mime = /^(audio|video)\//.test(served) ? served : this.inferMimeType(url);
      filename = `${safeTitle}_${id}${this.inferExtension(mime, url)}`;
      filePath = path.join(this.clipsDir, filename);
      file = await fs.promises.open(filePath, 'w');
      for await (const chunk of response.body) {
        waitAgain();
        await file.write(chunk);
        bytes += chunk.length;
      }
      await file.close();
    } catch (err) {
      if (file) {
        await file.close().catch(() => {});
        await fs.promises.unlink(filePath).catch(() => {});
      }
      throw abort.signal.aborted ? abort.signal.reason : err;
    } finally {
      clearTimeout(timer);
    }

    const record = {
      id,
      title: title || 'Audio Sample',
      filename,
      filePath,
      url,
      pageUrl: pageUrl || '',
      domain: domain || '',
      mimeType: mime,
      sizeBytes: bytes,
      createdAt: Date.now()
    };
    const catalog = this.loadCatalog();
    catalog.unshift(record);
    this.saveCatalog(catalog);
    return record;
  }

  getSavedClips() {
    return this.loadCatalog();
  }

  deleteClip(id) {
    const catalog = this.loadCatalog();
    const item = catalog.find(c => c.id === id);
    if (item && fs.existsSync(item.filePath)) {
      try { fs.unlinkSync(item.filePath); } catch {}
    }
    const filtered = catalog.filter(c => c.id !== id);
    this.saveCatalog(filtered);
    return true;
  }
}

module.exports = {
  AudioGrabberManager
};
