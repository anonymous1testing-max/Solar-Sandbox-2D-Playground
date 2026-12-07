// Solar Sandbox 2D — local persistence (saves, autosave, progress, settings).
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Everything lives in the browser's localStorage under the "ssb2d." prefix.
// The backend is injectable so this module can be unit tested in Node.

const PREFIX = 'ssb2d.';

export class MemoryBackend {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

function defaultBackend() {
  try {
    const ls = globalThis.localStorage;
    const probe = PREFIX + 'probe';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return new MemoryBackend(); // private mode / disabled storage
  }
}

export class Storage {
  constructor(backend = defaultBackend()) {
    this.backend = backend;
  }

  getRaw(key) {
    try { return this.backend.getItem(PREFIX + key); } catch { return null; }
  }

  setRaw(key, value) {
    try {
      this.backend.setItem(PREFIX + key, value);
      return true;
    } catch {
      return false; // quota exceeded
    }
  }

  get(key, fallback = null) {
    const raw = this.getRaw(key);
    if (raw === null) return fallback;
    try { return JSON.parse(raw); } catch { return fallback; }
  }

  set(key, value) {
    return this.setRaw(key, JSON.stringify(value));
  }

  remove(key) {
    try { this.backend.removeItem(PREFIX + key); } catch { /* ignore */ }
  }

  // ---------------------------------------------------------------- saves
  listSaves() {
    const list = this.get('saves', []);
    return Array.isArray(list) ? list.sort((a, b) => (b.modified || '').localeCompare(a.modified || '')) : [];
  }

  /**
   * Save a contraption file. Pass `id` to overwrite. Returns the save id,
   * or null if storage is full.
   */
  saveContraption({ id, name, fileText, thumb = null, environment = 'meadow', challenge = null, parts = 0 }) {
    const list = this.listSaves();
    const saveId = id || `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    if (!this.setRaw(`save.${saveId}`, fileText)) return null;
    const entry = { id: saveId, name: name || 'Untitled', environment, challenge, parts, thumb, modified: new Date().toISOString() };
    const i = list.findIndex((s) => s.id === saveId);
    if (i >= 0) list[i] = entry;
    else list.push(entry);
    if (!this.set('saves', list)) {
      // retry without thumbnails if the index is too big
      for (const s of list) s.thumb = null;
      if (!this.set('saves', list)) return null;
    }
    return saveId;
  }

  loadSave(id) {
    return this.getRaw(`save.${id}`);
  }

  deleteSave(id) {
    this.remove(`save.${id}`);
    this.set('saves', this.listSaves().filter((s) => s.id !== id));
  }

  renameSave(id, name) {
    const list = this.listSaves();
    const s = list.find((x) => x.id === id);
    if (!s) return false;
    s.name = name;
    this.set('saves', list);
    return true;
  }

  // ---------------------------------------------------------------- autosave
  autosave(data) {
    return this.set('autosave', data);
  }

  loadAutosave() {
    return this.get('autosave', null);
  }

  /** Remember the last attempt for each challenge. */
  saveChallengeAttempt(challengeId, fileText) {
    return this.setRaw(`attempt.${challengeId}`, fileText);
  }

  loadChallengeAttempt(challengeId) {
    return this.getRaw(`attempt.${challengeId}`);
  }

  // ---------------------------------------------------------------- progress
  progress() {
    return this.get('progress', { completed: {} });
  }

  markComplete(challengeId, time) {
    const p = this.progress();
    const prev = p.completed[challengeId];
    if (!prev || time < prev.best) {
      p.completed[challengeId] = { best: Math.round(time * 100) / 100, date: new Date().toISOString() };
    }
    this.set('progress', p);
    return p.completed[challengeId];
  }

  isComplete(challengeId) {
    return !!this.progress().completed[challengeId];
  }

  // ---------------------------------------------------------------- settings
  loadSettings(defaults) {
    return { ...defaults, ...(this.get('settings', {}) || {}) };
  }

  saveSettings(settings) {
    this.set('settings', settings);
  }
}
