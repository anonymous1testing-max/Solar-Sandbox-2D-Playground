// Solar Sandbox 2D — application entry point.
// Created by WPCons-fan. Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Wires together the model, physics, renderer, editor, UI, audio and storage.

import './styles.css';
import { Contraption } from './model/contraption.js';
import { History } from './model/history.js';
import { Simulation } from './physics/simulation.js';
import { GoalTracker } from './physics/goals.js';
import { Renderer, renderThumbnail } from './render/renderer.js';
import { Camera } from './render/camera.js';
import { Particles } from './render/particles.js';
import { Editor } from './ui/editor.js';
import { InputController, TestHandler } from './ui/input.js';
import { UI, h } from './ui/ui.js';
import { openMenu } from './ui/menus.js';
import { Sfx } from './audio/sfx.js';
import { Storage } from './io/storage.js';
import { parse, stringify } from './io/format.js';
import { getEnvironment } from './data/environments.js';
import { getChallenge, checkRules, terrainFor, CHALLENGES } from './data/challenges.js';
import { getExample } from './data/examples.js';
import { getMaterial } from './data/materials.js';

const DEFAULT_SETTINGS = {
  snap: true,
  sound: true,
  breakable: true,
  stress: false,
  haptics: true,
  battery: false,
  grid: true,
};

const KEY_CHANNELS = {
  ArrowRight: ['1', 1], ArrowLeft: ['1', -1], d: ['1', 1], a: ['1', -1],
  ArrowUp: ['2', 1], ArrowDown: ['2', -1], w: ['2', 1], s: ['2', -1],
  l: ['3', 1], j: ['3', -1],
  i: ['4', 1], k: ['4', -1],
};

export class App {
  constructor(root) {
    this.root = root;
    this.storage = new Storage();
    this.settings = this.storage.loadSettings(DEFAULT_SETTINGS);
    this.contraption = new Contraption();
    this.meta = { name: 'Untitled contraption', environment: 'meadow', challenge: null };
    this.history = new History();
    this.camera = new Camera();
    this.particles = new Particles();
    this.sfx = new Sfx();
    this.sfx.setEnabled(this.settings.sound);
    this.mode = 'build';
    this.sim = null;
    this.goal = null;
    this.paused = false;
    this.timeScale = 1;
    this.follow = true;
    this.needsRender = true;
    this.recentProps = new Map();
    this.invalidParts = new Set();
    this.invalidJoints = new Set();
    this.channelState = {};

    this.canvas = h('canvas', { id: 'view', 'aria-label': 'Game view' });
    root.append(this.canvas);
    this.renderer = new Renderer(this.canvas);
    this.editor = new Editor(this);
    this.testHandler = new TestHandler(this);
    this.ui = new UI(this, root);
    this.input = new InputController(this.canvas, this);
    this.terrain = terrainFor('meadow', null);

    this.applyQuality();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.sfx.stopLoops(); if (this.mode === 'test') this.setPaused(true); }
    });
    window.addEventListener('pagehide', () => this.autosaveNow());

    this.restore();
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---------------------------------------------------------------- accessors
  get env() {
    return getEnvironment(this.challenge?.environment || this.meta.environment);
  }

  get challenge() {
    return this.meta.challenge ? getChallenge(this.meta.challenge) : null;
  }

  handler() {
    return this.mode === 'build' ? this.editor : this.testHandler;
  }

  invalidate() {
    this.needsRender = true;
  }

  haptic(ms = 12) {
    if (this.settings.haptics && navigator.vibrate) {
      try { navigator.vibrate(ms); } catch { /* ignore */ }
    }
  }

  toast(msg, ms) {
    this.ui.toast(msg, ms);
  }

  unlockAudio() {
    this.sfx.unlock();
  }

  // ---------------------------------------------------------------- layout
  resize() {
    const r = this.root.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)), hgt = Math.max(1, Math.round(r.height));
    this.renderer.resize(w, hgt, window.devicePixelRatio || 1);
    this.camera.resize(w, hgt);
    this.invalidate();
  }

  applyQuality() {
    this.renderer.maxDpr = this.settings.battery ? 1.5 : 2.5;
    this.resize?.();
  }

  fitView() {
    const ch = this.challenge;
    const b = this.contraption.bounds();
    const insets = this.ui.insets();
    if (b) {
      const pad = 2;
      let box = { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad };
      if (ch?.buildZone) {
        const z = ch.buildZone;
        box = { x0: Math.min(box.x0, z.x0), y0: Math.min(box.y0, z.y0), x1: Math.max(box.x1, z.x1), y1: Math.max(box.y1, z.y1) };
      }
      this.camera.fit(box, 24, insets);
    } else if (ch?.buildZone) {
      this.camera.fit(ch.buildZone, 24, insets);
    } else {
      const s = this.env.spawn;
      this.camera.fit({ x0: s.x - 5, y0: s.y - 3, x1: s.x + 5, y1: s.y + 4 }, 16, insets);
    }
    this.invalidate();
  }

  // ---------------------------------------------------------------- model changes
  commit(before) {
    this.history.push(before);
    this.invalidParts.clear();
    this.invalidJoints.clear();
    this.editor.pruneSelection();
    this.onModelChanged();
  }

  onModelChanged() {
    this.ui.refreshSheet();
    this.ui.refreshUndo();
    this.ui.refreshGoal();
    this.scheduleAutosave();
    this.invalidate();
  }

  onSelectionChanged() {
    this.ui.refreshSheet();
    const sel = this.editor.selection;
    if (sel.parts.size) this.ensureVisible(this.contraption.bounds([...sel.parts]));
    else if (sel.joint) {
      const j = this.contraption.getJoint(sel.joint);
      const pts = j ? this.contraption.jointWorldPoints(j) : [];
      if (pts.length) this.ensureVisible({ x0: pts[0].x, y0: pts[0].y, x1: pts[0].x, y1: pts[0].y });
    }
  }

  /** Pan so a world rectangle is not hidden behind the top bar, palette or property sheet. */
  ensureVisible(b) {
    if (!b || this.mode !== 'build') return;
    const cam = this.camera;
    const vw = cam.width, vh = cam.height;
    let top = 70, bottom = vh, left = 0, right = vw;
    const pal = this.ui.palette.getBoundingClientRect();
    if (!this.ui.palette.hidden) bottom = Math.min(bottom, pal.top);
    if (!this.ui.sheet.hidden) {
      const r = this.ui.sheet.getBoundingClientRect();
      if (r.width > vw * 0.6) bottom = Math.min(bottom, r.top);
      else right = Math.min(right, r.left);
    }
    const margin = 16;
    const a = cam.worldToScreen(b.x0, b.y1), z = cam.worldToScreen(b.x1, b.y0);
    let dx = 0, dy = 0;
    if (z.y > bottom - margin) dy = Math.min(z.y - (bottom - margin), a.y - (top + margin));
    else if (a.y < top + margin) dy = a.y - (top + margin);
    if (z.x > right - margin) dx = Math.min(z.x - (right - margin), a.x - (left + margin));
    else if (a.x < left + margin) dx = a.x - (left + margin);
    if (dx || dy) {
      cam.x += dx / cam.zoom;
      cam.y -= dy / cam.zoom;
      this.invalidate();
    }
  }

  onToolChanged() {
    this.ui.refreshTool();
  }

  undo() {
    if (this.mode !== 'build') return;
    const prev = this.history.undo(this.contraption.toJSON());
    if (!prev) return;
    this.contraption.load(prev);
    this.editor.pruneSelection();
    this.onModelChanged();
    this.sfx.play('click');
  }

  redo() {
    if (this.mode !== 'build') return;
    const next = this.history.redo(this.contraption.toJSON());
    if (!next) return;
    this.contraption.load(next);
    this.editor.pruneSelection();
    this.onModelChanged();
    this.sfx.play('click');
  }

  /** Remember the last-used properties per type so new parts match. */
  rememberProps(obj, patch) {
    if (!obj) return;
    const keep = ['material', 'w', 'h', 'r', 'power', 'channel', 'speed', 'torque', 'reverse', 'idle', 'frequency', 'damping', 'unbreakable', 'rigid'];
    const prev = this.recentProps.get(obj.type) || {};
    for (const [k, v] of Object.entries(patch)) if (keep.includes(k)) prev[k] = v;
    this.recentProps.set(obj.type, prev);
  }

  lastProps(type) {
    return { ...(this.recentProps.get(type) || {}) };
  }

  toggleSetting(key) {
    this.settings[key] = !this.settings[key];
    this.storage.saveSettings(this.settings);
    if (key === 'sound') this.sfx.setEnabled(this.settings.sound);
    if (key === 'battery') this.applyQuality();
    if (key === 'snap') this.toast(this.settings.snap ? 'Snapping on' : 'Snapping off', 1200);
    this.ui.refreshToggles();
    this.invalidate();
  }

  // ---------------------------------------------------------------- scenes
  /** Replace the current scene. */
  loadScene(contraption, meta, { fit = true, keepHistory = false } = {}) {
    if (this.mode === 'test') this.stop();
    this.contraption = contraption;
    this.meta = { name: 'Untitled contraption', environment: 'meadow', challenge: null, ...meta };
    if (this.meta.challenge && !getChallenge(this.meta.challenge)) this.meta.challenge = null;
    if (!keepHistory) this.history.clear();
    this.terrain = terrainFor(this.env.id, this.challenge);
    this.editor.pending = null;
    this.editor.clearSelection();
    this.editor.setTool({ kind: 'select' });
    this.invalidParts.clear();
    this.invalidJoints.clear();
    this.ui.setTab(this.ui.tab);
    this.ui.refreshTitle();
    this.ui.refreshGoal();
    this.ui.refreshUndo();
    if (fit) {
      if (this.challenge?.camera && contraption.isEmpty()) {
        const cam = this.challenge.camera;
        this.camera.x = cam.x; this.camera.y = cam.y; this.camera.zoom = cam.zoom;
        if (this.challenge.buildZone) this.camera.fit(this.challenge.buildZone, 24, this.ui.insets());
      } else {
        this.fitView();
      }
    }
    this.scheduleAutosave();
    this.invalidate();
  }

  newSandbox(environment = 'sketchbook') {
    this.loadScene(new Contraption(), { name: 'Untitled contraption', environment, challenge: null });
    this.toast(`New sandbox: ${getEnvironment(environment).label}`);
  }

  setEnvironment(environment) {
    if (this.challenge) return;
    this.meta.environment = environment;
    this.terrain = terrainFor(environment, null);
    this.ui.refreshTitle();
    this.scheduleAutosave();
    this.invalidate();
  }

  loadExample(id) {
    const ex = getExample(id);
    if (!ex) return;
    this.loadScene(ex.build(), { name: ex.name, environment: ex.environment, challenge: ex.challenge || null, description: ex.description });
    this.toast(ex.description, 4000);
  }

  loadChallenge(id, { fresh = false } = {}) {
    const ch = getChallenge(id);
    if (!ch) return;
    let contraption = new Contraption();
    const saved = fresh ? null : this.storage.loadChallengeAttempt(id);
    if (saved) {
      try { contraption = parse(saved).contraption; } catch { /* ignore broken attempt */ }
    }
    this.loadScene(contraption, { name: ch.name, environment: ch.environment, challenge: id });
    this.toast(`${ch.brief}`, 4500);
  }

  loadFileText(text, sourceName = 'file') {
    try {
      const { contraption, meta, warnings } = parse(text);
      this.loadScene(contraption, meta);
      this.toast(warnings.length ? `Loaded with notes: ${warnings[0]}` : `Loaded "${meta.name}"`, 3500);
      return true;
    } catch (e) {
      this.toast(e.message || `Could not open ${sourceName}`, 4000);
      this.sfx.play('error');
      return false;
    }
  }

  fileText() {
    return stringify(this.contraption, this.meta);
  }

  thumbnail() {
    try {
      return renderThumbnail(this.contraption, this.env.id, 192, 120, this.challenge);
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- persistence
  scheduleAutosave() {
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => this.autosaveNow(), 500);
  }

  autosaveNow() {
    const text = this.fileText();
    this.storage.autosave({ file: text, camera: this.mode === 'build' ? this.camera.toJSON() : this.savedCamera });
    if (this.meta.challenge) this.storage.saveChallengeAttempt(this.meta.challenge, text);
  }

  restore() {
    const auto = this.storage.loadAutosave();
    if (auto?.file) {
      try {
        const { contraption, meta } = parse(auto.file);
        this.loadScene(contraption, meta, { fit: !auto.camera });
        if (auto.camera) Object.assign(this.camera, auto.camera);
        this.invalidate();
        return;
      } catch { /* fall through to first run */ }
    }
    // First run: start with a ready-to-drive example.
    this.loadExample('rover');
    setTimeout(() => this.toast('Welcome! Press ▶ Test and hold ▶ to drive. Open ☰ for challenges.', 5000), 400);
  }

  // ---------------------------------------------------------------- test mode
  play() {
    if (this.mode !== 'build') return;
    this.editor.commitLive();
    this.editor.pending = null;
    const ch = this.challenge;
    if (ch) {
      const problems = checkRules(this.contraption, ch);
      if (problems.length) {
        this.invalidParts = new Set(problems.filter((p) => p.partId).map((p) => p.partId));
        this.invalidJoints = new Set(problems.filter((p) => p.jointId).map((p) => p.jointId));
        this.toast(`⚠ ${problems[0].message}${problems.length > 1 ? ` (+${problems.length - 1} more)` : ''}`, 4000);
        this.sfx.play('error');
        this.haptic(40);
        this.invalidate();
        return;
      }
    } else if (this.contraption.isEmpty()) {
      this.toast('Add some parts first: pick one from the palette and tap the world.');
      return;
    }
    this.savedCamera = this.camera.toJSON();
    this.mode = 'test';
    this.startSim();
    this.sfx.play('start');
    this.ui.refreshMode();
  }

  startSim() {
    this.sim?.destroy();
    this.sim = new Simulation({
      contraption: this.contraption,
      environment: this.meta.environment,
      challenge: this.challenge,
      settings: { breakable: this.settings.breakable },
    });
    this.goal = this.challenge ? new GoalTracker(this.challenge) : null;
    this.goalReported = false;
    this.paused = false;
    this.timeScale = 1;
    this.follow = true;
    this.channelState = {};
    this.particles.clear();
    this.ui.hideResult();
    this.ui.buildPad();
    this.ui.refreshToggles();
    this.invalidate();
  }

  restart() {
    if (this.mode !== 'test') return;
    this.startSim();
    if (this.savedCamera) Object.assign(this.camera, this.savedCamera);
    this.sfx.play('start');
  }

  stop() {
    if (this.mode !== 'test') return;
    this.sim?.release();
    this.sim?.destroy();
    this.sim = null;
    this.goal = null;
    this.mode = 'build';
    this.sfx.stopLoops();
    this.sfx.play('stop');
    this.particles.clear();
    if (this.savedCamera) Object.assign(this.camera, this.savedCamera);
    this.ui.refreshMode();
    this.invalidate();
  }

  setPaused(p) {
    this.paused = p;
    if (p) this.sfx.stopLoops();
    this.ui.refreshToggles();
  }

  togglePause() {
    this.setPaused(!this.paused);
  }

  toggleSlow() {
    this.timeScale = this.timeScale < 1 ? 1 : 0.3;
    this.ui.refreshToggles();
  }

  setFollow(on) {
    this.follow = on;
    this.ui.refreshToggles();
  }

  /** Control input from the pad or keyboard. `released` is the value being let go. */
  setChannel(channel, value, released) {
    if (!this.sim) return;
    const cur = this.channelState[channel] || 0;
    if (value === 0 && released !== undefined && cur !== released) return; // other direction still held
    this.channelState[channel] = value;
    this.sim.setInput(channel, value);
    this.ui.showPadState(channel, value);
    if (value !== 0) this.haptic(8);
  }

  onGoalResult(status) {
    const ch = this.challenge;
    if (!ch) return;
    if (status === 'success') {
      const rec = this.storage.markComplete(ch.id, this.sim.time);
      this.sfx.play('win');
      this.haptic(60);
      const idx = CHALLENGES.findIndex((c) => c.id === ch.id);
      const next = CHALLENGES[idx + 1];
      this.ui.showResult({
        success: true,
        title: 'Challenge complete!',
        lines: [`${ch.name} solved in ${this.sim.time.toFixed(1)} s`, `Best: ${rec.best.toFixed(1)} s`],
        buttons: [
          { label: 'Keep testing', onClick: () => this.ui.hideResult() },
          next ? { label: `Next: ${next.name}`, primary: true, onClick: () => this.loadChallenge(next.id) } : { label: 'Edit', primary: true, onClick: () => this.stop() },
        ],
      });
    } else {
      this.sfx.play('fail');
      this.ui.showResult({
        success: false,
        title: this.goal.message || 'Not quite!',
        lines: [ch.hint],
        buttons: [
          { label: 'Retry', onClick: () => this.restart() },
          { label: 'Edit', primary: true, onClick: () => this.stop() },
        ],
      });
    }
  }

  // ---------------------------------------------------------------- frame loop
  frame(t) {
    const dt = Math.min(0.05, Math.max(0, (t - this.last) / 1000));
    this.last = t;
    this.time = t / 1000;
    if (this.mode === 'test' && this.sim) this.updateTest(dt);
    const animate = this.mode === 'test' || !!this.challenge || (this.editor.pending && this.editor.cursor);
    if (this.needsRender || animate) {
      this.renderer.render({
        mode: this.mode,
        env: this.env,
        terrain: this.sim ? this.sim.terrain : this.terrain,
        contraption: this.contraption,
        sim: this.sim,
        challenge: this.challenge,
        camera: this.camera,
        time: this.time,
        selection: this.editor.selection,
        invalidParts: this.invalidParts,
        invalidJoints: this.invalidJoints,
        handles: this.mode === 'build' ? this.editor.handles() : null,
        pending: this.editor.pending ? { ...this.editor.pending, cursor: this.editor.cursor } : null,
        showGrid: this.settings.grid,
        showStress: this.settings.stress,
        particles: this.particles,
        goalDone: this.goal?.status === 'success',
      });
      this.needsRender = false;
    }
    requestAnimationFrame((tt) => this.frame(tt));
  }

  updateTest(dt) {
    const sim = this.sim;
    if (!this.paused) {
      const sdt = dt * this.timeScale;
      sim.update(sdt);
      for (const e of sim.drainEvents()) this.onSimEvent(e);
      // thruster exhaust
      for (const p of sim.contraption.parts) {
        if (p.type !== 'thruster' || p.power <= 0 || !sim.isThrusterOn(p)) continue;
        const pose = sim.partPose(p.id);
        if (!pose) continue;
        const s = Math.sin(pose.angle), c = Math.cos(pose.angle);
        this.particles.flame(pose.x + s * p.h / 2, pose.y - c * p.h / 2, s, -c, Math.min(2, p.power / 60));
      }
      this.particles.update(sdt);
      if (this.goal) {
        const status = this.goal.update(sim, sdt);
        if (status !== 'running' && !this.goalReported) {
          this.goalReported = true;
          this.onGoalResult(status);
        }
        this.ui.setGoalProgress(this.goal.progress());
      }
      this.sfx.setMotor(sim.motorActivity());
      this.sfx.setThrust(sim.thrustActivity());
    }
    if (this.follow) {
      const target = sim.grabJoint ? null : sim.contraptionCenter();
      if (target) this.camera.follow(target, dt, 3);
    }
    this.hudTimer = (this.hudTimer || 0) + dt;
    if (this.hudTimer > 0.1) {
      this.hudTimer = 0;
      this.ui.setTime(sim.time);
    }
  }

  onSimEvent(e) {
    if (e.type === 'break') {
      this.particles.sparks(e.x, e.y, 14);
      this.sfx.play('break');
      this.haptic(25);
    } else if (e.type === 'shatter') {
      this.particles.shards(e.x, e.y, getMaterial(e.material).colors.edge, 14);
      this.sfx.play('shatter');
      this.haptic(20);
    } else if (e.type === 'impact') {
      this.sfx.play('impact', { strength: e.strength });
      if (e.strength > 25) this.particles.dust(e.x, e.y - 0.3, 4);
    }
  }

  // ---------------------------------------------------------------- keyboard
  onKey(e, down) {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (!this.ui.modal.hidden) {
      if (down && e.key === 'Escape') this.ui.closeModal();
      return;
    }
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (this.mode === 'test') {
      const map = KEY_CHANNELS[key];
      if (map && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (e.repeat) return;
        if (down) this.setChannel(map[0], map[1]);
        else this.setChannel(map[0], 0, map[1]);
        return;
      }
      if (!down) return;
      if (key === 'Escape' || key === ' ') { e.preventDefault(); this.stop(); }
      else if (key === 'r') this.restart();
      else if (key === 'p') this.togglePause();
      return;
    }
    if (!down) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); }
    else if (mod && key === 'y') { e.preventDefault(); this.redo(); }
    else if (mod && key === 'd') { e.preventDefault(); this.editor.duplicateSelection(); }
    else if (mod && key === 'a') { e.preventDefault(); this.editor.selectAll(); }
    else if (mod && key === 's') { e.preventDefault(); this.openMenu('save'); }
    else if (key === 'Delete' || key === 'Backspace') { e.preventDefault(); this.editor.deleteSelection(); }
    else if (key === 'Escape') {
      if (this.editor.tool.kind !== 'select' || this.editor.pending) this.editor.setTool({ kind: 'select' });
      else this.editor.clearSelection();
    } else if (key === ' ') { e.preventDefault(); this.play(); }
    else if (key === 'r') this.editor.rotateSelection(e.shiftKey ? -15 : 15);
    else if (key === 'f') this.fitView();
    else if (key === 'g') this.toggleSetting('snap');
    else if (key.startsWith('Arrow')) {
      e.preventDefault();
      const step = e.shiftKey ? 1 : 0.1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[key];
      this.editor.nudge(d[0], d[1]);
    }
  }

  // ---------------------------------------------------------------- menus
  openMenu(section) {
    openMenu(this, section);
  }
}

// Boot
if (typeof window !== 'undefined' && document.getElementById('app')) {
  const start = () => {
    window.solarSandbox = new App(document.getElementById('app'));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}
