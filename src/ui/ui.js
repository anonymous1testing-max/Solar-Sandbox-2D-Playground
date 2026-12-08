// Solar Sandbox 2D — DOM user interface (top bar, palette, property sheet,
// test-mode controls, toasts and modals).
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { PART_TYPES, CONNECTOR_TYPES, CHANNEL_LABELS } from '../data/partTypes.js';
import { MATERIALS } from '../data/materials.js';
import { drawPart, drawJoint } from '../render/partArt.js';
import { contraptionCost } from '../data/challenges.js';
import { ICONS } from './icons.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const PART_TOOL_ORDER = ['beam', 'block', 'wedge', 'wheel', 'ball', 'thruster'];
const JOINT_TOOL_ORDER = ['hinge', 'motor', 'weld', 'axle', 'rope', 'spring'];

const TOOL_HINTS = {
  hinge: 'Tap where two parts overlap. One part alone pins it to the background.',
  motor: 'Tap a wheel on top of a body. The wheel becomes the spinning part.',
  weld: 'Tap where two parts overlap to bolt them rigidly together.',
  axle: 'Tap a wheel on a chassis: a sprung, motorized axle.',
  rope: 'Tap the first end, then the second end. Empty space pins to the background.',
  spring: 'Tap the first end, then the second end. Springs push and pull.',
};

/** Draw a palette icon for a part or connector type. */
function toolIcon(kind, type) {
  const canvas = document.createElement('canvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = 48 * dpr;
  canvas.height = 36 * dpr;
  const ctx = canvas.getContext('2d');
  const scale = 22 * dpr;
  ctx.setTransform(scale, 0, 0, -scale, canvas.width / 2, canvas.height / 2);
  const px = 1 / scale * dpr * 0.7;
  if (kind === 'part') {
    const sample = {
      beam: { id: 1, type: 'beam', w: 1.8, h: 0.24, material: 'wood' },
      block: { id: 2, type: 'block', w: 1, h: 1, material: 'wood' },
      wedge: { id: 3, type: 'wedge', w: 1.3, h: 1, material: 'wood' },
      wheel: { id: 4, type: 'wheel', r: 0.62, material: 'rubber' },
      ball: { id: 5, type: 'ball', r: 0.5, material: 'steel' },
      thruster: { id: 6, type: 'thruster', w: 0.5, h: 1.1, material: 'steel', power: 40 },
    }[type];
    drawPart(ctx, sample, { x: 0, y: type === 'thruster' ? 0.15 : 0, angle: type === 'beam' ? 0.35 : 0 }, { px, firing: type === 'thruster', time: 0.3 });
  } else {
    const def = CONNECTOR_TYPES[type];
    if (def.points === 2) {
      drawJoint(ctx, { type, a: 1, b: 2, length: type === 'rope' ? 1.9 : 1.2 }, [{ x: -0.75, y: 0.35 }, { x: 0.75, y: -0.35 }], { px: px * 1.4 });
    } else {
      // two faint beams behind the connector
      ctx.globalAlpha = 0.45;
      drawPart(ctx, { id: 9, type: 'beam', w: 1.6, h: 0.22, material: 'wood' }, { x: -0.25, y: 0, angle: 0.4 }, { px });
      drawPart(ctx, { id: 8, type: 'beam', w: 1.6, h: 0.22, material: 'steel' }, { x: 0.25, y: 0, angle: -0.4 }, { px });
      ctx.globalAlpha = 1;
      ctx.scale(2.2, 2.2);
      drawJoint(ctx, { type }, [{ x: 0, y: 0 }], { px: px / 2.2 });
    }
  }
  return canvas;
}

function fmt(v, step) {
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return Number(v).toFixed(decimals);
}

export class UI {
  constructor(app, root) {
    this.app = app;
    this.root = root;
    this.tab = 'parts';
    this.sheetCollapsed = false;
    this.build();
  }

  // ---------------------------------------------------------------- construction
  build() {
    const app = this.app;
    this.topbar = h('header', { id: 'topbar' },
      // Play / pause: starts a test from the editor, pauses and resumes during one.
      h('button', { id: 'btn-run', class: 'float-btn', 'aria-label': 'Test', title: 'Test (Space)', html: ICONS.play,
        onclick: () => (app.mode === 'build' ? app.play() : app.togglePause()) }),
      // Toolbox: shows or hides the parts tray; during a test it goes back to building.
      h('button', { id: 'btn-tools', class: 'float-btn', 'aria-label': 'Parts', title: 'Parts', html: ICONS.toolbox,
        onclick: () => (app.mode === 'build' ? this.togglePalette() : app.stop()) }),
      h('button', { id: 'title', onclick: () => app.openMenu('project') },
        h('span', { id: 'title-name' }, 'Untitled'),
        h('span', { id: 'title-sub' }, '')),
      h('button', { id: 'btn-menu', class: 'float-btn', 'aria-label': 'Menu and settings', title: 'Menu and settings', html: ICONS.gear,
        onclick: () => app.openMenu() }),
    );

    this.goalbar = h('div', { id: 'goalbar', class: 'panel', hidden: true },
      h('span', { id: 'goal-label' }, ''),
      h('span', { id: 'goal-progress' }, h('i')),
      h('span', { id: 'goal-budget' }, ''));

    this.sideTools = h('div', { id: 'side-tools' },
      h('button', { id: 'btn-undo', class: 'float-btn small', title: 'Undo', 'aria-label': 'Undo', html: ICONS.undo, onclick: () => app.undo() }),
      h('button', { id: 'btn-redo', class: 'float-btn small', title: 'Redo', 'aria-label': 'Redo', html: ICONS.redo, onclick: () => app.redo() }),
      h('button', { id: 'btn-snap', class: 'float-btn small', title: 'Snap to grid', 'aria-label': 'Snap to grid', onclick: () => app.toggleSetting('snap') }, '⌗'),
      h('button', { id: 'btn-fit', class: 'float-btn small', title: 'Zoom to fit', 'aria-label': 'Zoom to fit', onclick: () => app.fitView() }, '⤢'),
      h('button', { id: 'btn-selall', class: 'float-btn small', title: 'Select everything', 'aria-label': 'Select everything', onclick: () => app.editor.selectAll() }, '⬚'),
    );

    this.paletteItems = h('div', { class: 'items' });
    this.palette = h('nav', { id: 'palette', class: 'panel' },
      h('div', { class: 'tabs' },
        h('button', { class: 'tab', 'data-tab': 'parts', onclick: () => this.setTab('parts') }, 'Parts'),
        h('button', { class: 'tab', 'data-tab': 'connect', onclick: () => this.setTab('connect') }, 'Connect')),
      this.paletteItems);

    this.toolhint = h('div', { id: 'toolhint', class: 'panel', hidden: true },
      h('span', { id: 'toolhint-text' }, ''),
      h('button', { onclick: () => app.editor.setTool({ kind: 'select' }) }, 'Done'));

    this.sheet = h('section', { id: 'sheet', class: 'panel', hidden: true });

    this.hudTop = h('div', { id: 'hud-top', hidden: true },
      h('button', { id: 'btn-slow', class: 'float-btn small', title: 'Slow motion', 'aria-label': 'Slow motion', onclick: () => app.toggleSlow() }, '½'),
      h('button', { id: 'btn-follow', class: 'float-btn small on', title: 'Follow camera', 'aria-label': 'Follow camera', onclick: () => app.setFollow(!app.follow) }, '◎'),
      h('button', { id: 'btn-stress', class: 'float-btn small', title: 'Show stress', 'aria-label': 'Show stress', onclick: () => app.toggleSetting('stress') }, '⚡'),
      h('button', { id: 'btn-restart', class: 'float-btn small', title: 'Restart', 'aria-label': 'Restart', onclick: () => app.restart() }, '⟲'),
    );
    this.hudTime = h('div', { id: 'hud-time', hidden: true }, '0.0 s');
    this.pad = h('div', { id: 'pad', hidden: true });
    this.toastEl = h('div', { id: 'toast', role: 'status' });
    this.modal = h('div', { id: 'modal', hidden: true, onclick: (e) => { if (e.target === this.modal) this.closeModal(); } });
    this.result = h('div', { id: 'result', class: 'panel', hidden: true });

    this.root.append(this.topbar, this.goalbar, this.sideTools, this.palette, this.toolhint, this.sheet,
      this.hudTop, this.hudTime, this.pad, this.result, this.toastEl, this.modal);
    this.setTab('parts');
    this.refreshToggles();
  }

  setTab(tab) {
    this.tab = tab;
    for (const t of this.palette.querySelectorAll('.tab')) t.classList.toggle('on', t.dataset.tab === tab);
    this.paletteItems.replaceChildren();
    const editor = this.app.editor;
    this.paletteItems.append(h('button', {
      class: 'tool', 'data-tool': 'select', onclick: () => editor.setTool({ kind: 'select' }),
    }, h('span', { class: 'glyph' }, '☝'), 'Select'));
    const allowed = this.app.challenge?.rules?.parts;
    if (tab === 'parts') {
      for (const type of PART_TOOL_ORDER) {
        if (allowed && !allowed.includes(type)) continue;
        this.paletteItems.append(h('button', {
          class: 'tool', 'data-tool': `part:${type}`, 'aria-label': PART_TYPES[type].label,
          onclick: () => editor.setTool(editor.tool.kind === 'part' && editor.tool.type === type ? { kind: 'select' } : { kind: 'part', type }),
        }, toolIcon('part', type), PART_TYPES[type].label));
      }
    } else {
      for (const type of JOINT_TOOL_ORDER) {
        this.paletteItems.append(h('button', {
          class: 'tool', 'data-tool': `joint:${type}`, 'aria-label': CONNECTOR_TYPES[type].label,
          onclick: () => editor.setTool(editor.tool.kind === 'joint' && editor.tool.type === type ? { kind: 'select' } : { kind: 'joint', type }),
        }, toolIcon('joint', type), CONNECTOR_TYPES[type].label));
      }
    }
    this.refreshTool();
  }

  // ---------------------------------------------------------------- refreshers
  refreshTool() {
    const t = this.app.editor.tool;
    const key = t.kind === 'select' ? 'select' : `${t.kind}:${t.type}`;
    for (const b of this.paletteItems.querySelectorAll('.tool')) b.classList.toggle('on', b.dataset.tool === key);
    const hint = t.kind === 'joint' ? TOOL_HINTS[t.type] : t.kind === 'part' ? `Tap the world to place a ${PART_TYPES[t.type].label}.` : '';
    this.toolhint.hidden = !hint || this.app.mode !== 'build';
    this.toolhint.querySelector('#toolhint-text').textContent = hint;
    if (t.kind === 'joint' && this.tab !== 'connect') this.setTab('connect');
  }

  refreshTitle() {
    const app = this.app;
    this.topbar.querySelector('#title-name').textContent = app.meta.name || 'Untitled';
    const env = app.env;
    const sub = app.challenge ? `Challenge · ${app.challenge.name}` : `${env.label} · ${env.planet} · ${env.gravity} m/s²`;
    this.topbar.querySelector('#title-sub').textContent = sub;
  }

  /** Play icon while building; pause / resume icon while testing. */
  refreshRun() {
    const run = this.topbar.querySelector('#btn-run');
    const build = this.app.mode === 'build';
    const showPlay = build || this.app.paused;
    const label = build ? 'Test' : this.app.paused ? 'Resume' : 'Pause';
    if (run.dataset.state !== label) {
      run.dataset.state = label;
      run.innerHTML = showPlay ? ICONS.play : ICONS.pause;
      run.setAttribute('aria-label', label);
      run.title = build ? 'Test (Space)' : `${label} (P)`;
    }
  }

  /** Show or hide the parts tray to see more of the world while building. */
  togglePalette() {
    this.paletteHidden = !this.paletteHidden;
    this.refreshMode();
    this.app.invalidate();
  }

  refreshUndo() {
    this.sideTools.querySelector('#btn-undo').disabled = !this.app.history.canUndo() || this.app.mode !== 'build';
    this.sideTools.querySelector('#btn-redo').disabled = !this.app.history.canRedo() || this.app.mode !== 'build';
  }

  refreshToggles() {
    const s = this.app.settings;
    this.sideTools.querySelector('#btn-snap').classList.toggle('on', !!s.snap);
    this.hudTop.querySelector('#btn-stress').classList.toggle('on', !!s.stress);
    this.hudTop.querySelector('#btn-follow').classList.toggle('on', !!this.app.follow);
    this.refreshRun();
    this.hudTop.querySelector('#btn-slow').classList.toggle('on', this.app.timeScale < 1);
  }

  refreshMode() {
    const build = this.app.mode === 'build';
    this.sideTools.hidden = !build;
    this.hudTop.hidden = build;
    this.hudTime.hidden = build;
    this.pad.hidden = build;
    this.result.hidden = true;
    this.palette.hidden = !build || this.paletteHidden;
    const tools = this.topbar.querySelector('#btn-tools');
    tools.setAttribute('aria-label', build ? 'Parts' : 'Back to building');
    tools.title = build ? 'Parts' : 'Back to building (Esc)';
    tools.classList.toggle('on', build && !this.paletteHidden);
    this.refreshRun();
    this.refreshUndo();
    this.refreshTool();
    this.refreshSheet();
    this.refreshGoal();
    this.refreshToggles();
    if (!build) this.buildPad();
  }

  refreshGoal() {
    const ch = this.app.challenge;
    this.goalbar.hidden = !ch;
    this.root.classList.toggle('has-goal', !!ch);
    if (!ch) return;
    this.goalbar.querySelector('#goal-label').textContent = '🏁 ' + ch.goal.label;
    const budget = this.goalbar.querySelector('#goal-budget');
    if (ch.rules?.budget) {
      const cost = contraptionCost(this.app.contraption);
      budget.textContent = `$${cost} / ${ch.rules.budget}`;
      budget.classList.toggle('over', cost > ch.rules.budget);
      budget.hidden = false;
    } else {
      budget.hidden = true;
    }
    this.setGoalProgress(this.app.goal ? this.app.goal.progress() : 0);
  }

  setGoalProgress(p) {
    this.goalbar.querySelector('#goal-progress > i').style.width = `${Math.round(p * 100)}%`;
  }

  setTime(t) {
    this.hudTime.textContent = `${t.toFixed(1)} s`;
  }

  // ---------------------------------------------------------------- property sheet
  refreshSheet() {
    const app = this.app;
    const ed = app.editor;
    const sel = ed.selection;
    if (app.mode !== 'build' || (!sel.parts.size && !sel.joint)) {
      this.sheet.hidden = true;
      return;
    }
    this.sheet.hidden = false;
    this.sheet.classList.toggle('collapsed', this.sheetCollapsed);
    const c = app.contraption;
    const header = h('header');
    const actions = h('div', { class: 'actions' });
    const body = h('div', { class: 'body' });
    const toggle = h('button', { class: 'icon-btn', 'aria-label': 'Collapse', onclick: () => { this.sheetCollapsed = !this.sheetCollapsed; this.refreshSheet(); } }, this.sheetCollapsed ? '▴' : '▾');
    const close = h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => ed.clearSelection() }, '✕');
    const act = (label, glyph, onclick, cls) => h('button', { class: `act ${cls || ''}`, onclick, 'aria-label': label, title: label }, h('b', {}, glyph), label);

    if (sel.joint) {
      const j = c.getJoint(sel.joint);
      if (!j) { this.sheet.hidden = true; return; }
      const def = CONNECTOR_TYPES[j.type];
      const ends = [j.a, j.b].map((id) => (id === null ? 'background' : PART_TYPES[c.getPart(id)?.type]?.label || '?'));
      header.append(h('h3', {}, def.label, h('small', {}, `${ends[0]} ↔ ${ends[1]}`)), toggle, close);
      actions.append(act('Delete', '🗑', () => ed.deleteSelection(), 'danger'));
      this.fillProps(body, def.props, j, 'joint');
      if (j.type === 'motor' || j.type === 'axle') body.append(h('div', { class: 'info' }, `Hold ▶ / ◀ for ${CHANNEL_LABELS[j.channel] || j.channel} while testing.`));
    } else {
      const parts = ed.selectedParts();
      if (parts.length === 1) {
        const p = parts[0];
        const def = PART_TYPES[p.type];
        header.append(h('h3', {}, def.label, h('small', {}, MATERIALS[p.material]?.label || '')), toggle, close);
        actions.append(
          act('Rotate left', '⟲', () => ed.rotateSelection(15)),
          act('Rotate right', '⟳', () => ed.rotateSelection(-15)),
          act('Copy', '⧉', () => ed.duplicateSelection()),
          act('Group', '⛓', () => ed.selectConnected()),
          act('Front', '⬆', () => ed.arrange('front')),
          act('Back', '⬇', () => ed.arrange('back')),
          act('Delete', '🗑', () => ed.deleteSelection(), 'danger'),
        );
        this.fillProps(body, def.props, p, 'part');
        const joints = c.jointsOfPart(p.id).length;
        body.append(h('div', { class: 'info' }, `Angle ${Math.round((p.angle * 180) / Math.PI)}° · ${joints} connector${joints === 1 ? '' : 's'} · id ${p.id}`));
      } else {
        header.append(h('h3', {}, `${parts.length} parts selected`), toggle, close);
        actions.append(
          act('Rotate left', '⟲', () => ed.rotateSelection(15)),
          act('Rotate right', '⟳', () => ed.rotateSelection(-15)),
          act('Copy', '⧉', () => ed.duplicateSelection()),
          act('Group', '⛓', () => ed.selectConnected()),
          act('Delete', '🗑', () => ed.deleteSelection(), 'danger'),
        );
        body.append(h('div', { class: 'field' }, h('label', {}, h('span', {}, 'Material for all')), this.materialChips(null, (m) => {
          const before = c.toJSON();
          for (const part of parts) c.updatePart(part.id, { material: m });
          app.commit(before);
        })));
        body.append(h('div', { class: 'info' }, 'Drag any selected part to move them together.'));
      }
    }
    this.sheet.replaceChildren(header, actions, body);
  }

  materialChips(current, onPick) {
    const wrap = h('div', { class: 'chips' });
    for (const [id, m] of Object.entries(MATERIALS)) {
      wrap.append(h('button', {
        class: `chip ${current === id ? 'on' : ''}`, 'aria-label': m.label,
        onclick: () => onPick(id),
      }, h('i', { style: `background:${m.colors.fill}` }), m.label));
    }
    return wrap;
  }

  fillProps(body, props, obj, target) {
    const ed = this.app.editor;
    for (const prop of props) {
      const value = obj[prop.key];
      if (prop.kind === 'range') {
        const out = h('output', {}, `${fmt(value, prop.step)} ${prop.unit || ''}`);
        const input = h('input', { type: 'range', min: prop.min, max: prop.max, step: prop.step, value, 'aria-label': prop.label });
        input.addEventListener('input', () => {
          const v = Number(input.value);
          ed.livePatch(target, obj.id, { [prop.key]: v });
          out.textContent = `${fmt(v, prop.step)} ${prop.unit || ''}`;
        });
        input.addEventListener('change', () => {
          ed.commitLive();
          this.app.rememberProps?.(obj, { [prop.key]: Number(input.value) });
        });
        body.append(h('div', { class: 'field' }, h('label', {}, h('span', {}, prop.label), out), input));
      } else if (prop.kind === 'bool') {
        const sw = h('button', { class: 'switch', 'aria-pressed': String(!!value), 'aria-label': prop.label, onclick: () => ed.patch(target, obj.id, { [prop.key]: !value }) });
        body.append(h('div', { class: 'switch-row' }, h('span', {}, prop.label), sw));
      } else if (prop.kind === 'select') {
        const seg = h('div', { class: 'seg' });
        for (const opt of prop.options) {
          const label = prop.key === 'channel' ? (opt === 'always' ? 'Always' : opt) : opt[0].toUpperCase() + opt.slice(1);
          seg.append(h('button', { class: value === opt ? 'on' : '', onclick: () => ed.patch(target, obj.id, { [prop.key]: opt }) }, label));
        }
        body.append(h('div', { class: 'field' }, h('label', {}, h('span', {}, prop.label)), seg));
      } else if (prop.kind === 'material') {
        body.append(h('div', { class: 'field' }, h('label', {}, h('span', {}, prop.label)),
          this.materialChips(value, (m) => ed.patch(target, obj.id, { material: m }))));
      }
    }
  }

  // ---------------------------------------------------------------- test-mode pad
  buildPad() {
    const app = this.app;
    const used = app.sim ? app.sim.usedChannels() : [];
    this.pad.replaceChildren();
    if (!used.length) {
      const always = app.contraption.joints.some((j) => (j.type === 'motor' || j.type === 'axle') && j.channel === 'always')
        || app.contraption.parts.some((p) => p.type === 'thruster' && p.channel === 'always');
      this.pad.append(h('div', { id: 'pad-empty' }, always ? 'Running on autopilot. Drag parts with your finger!' : 'Drag parts with your finger. Add Motors or Thrusters for controls.'));
      return;
    }
    for (const { channel, kinds } of used) {
      const group = h('div', { class: 'ch panel', 'data-channel': channel }, h('span', { class: 'lbl' }, channel));
      const onlyThrust = kinds.length === 1 && kinds[0] === 'thruster';
      if (!onlyThrust) group.append(this.padButton(channel, -1, '◀'));
      group.append(this.padButton(channel, 1, onlyThrust ? '🔥' : '▶', onlyThrust));
      this.pad.append(group);
    }
  }

  padButton(channel, value, label, fire = false) {
    const app = this.app;
    const btn = h('button', { class: `pad-btn ${fire ? 'fire' : ''}`, 'aria-label': `Control ${channel} ${value > 0 ? 'forward' : 'back'}` }, label);
    const press = (e) => {
      e.preventDefault();
      app.unlockAudio?.();
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      btn.classList.add('down');
      app.setChannel(channel, value);
    };
    const release = (e) => {
      e.preventDefault();
      if (!btn.classList.contains('down')) return;
      btn.classList.remove('down');
      app.setChannel(channel, 0, value);
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    return btn;
  }

  /** Reflect keyboard-driven input on the pad buttons. */
  showPadState(channel, value) {
    for (const b of this.pad.querySelectorAll(`.ch[data-channel="${channel}"] .pad-btn`)) {
      const isFwd = b.textContent === '▶' || b.textContent === '🔥';
      b.classList.toggle('down', value !== 0 && ((value > 0) === isFwd));
    }
  }

  // ---------------------------------------------------------------- toast / modal / result
  toast(msg, ms = 2600) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  openModal(title, content, { onClose } = {}) {
    this.modalOnClose = onClose;
    const card = h('div', { class: 'card', role: 'dialog', 'aria-label': title },
      h('header', {}, h('h2', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: () => this.closeModal() }, '✕')),
      h('div', { class: 'content' }, content));
    this.modal.replaceChildren(card);
    this.modal.hidden = false;
  }

  closeModal() {
    if (this.modal.hidden) return;
    this.modal.hidden = true;
    this.modal.replaceChildren();
    const cb = this.modalOnClose;
    this.modalOnClose = null;
    cb?.();
  }

  showResult({ success, title, lines = [], buttons = [] }) {
    this.result.replaceChildren(
      success ? h('div', { class: 'stars' }, '★ ★ ★') : null,
      h('h2', {}, title),
      ...lines.map((l) => h('p', {}, l)),
      h('div', { class: 'btn-row' }, ...buttons.map((b) => h('button', { class: `btn ${b.primary ? 'go' : ''}`, onclick: b.onClick }, b.label))),
    );
    this.result.hidden = false;
  }

  hideResult() {
    this.result.hidden = true;
  }

  /** Palette + sheet heights, so the camera can frame content above them. */
  insets() {
    const top = 64;
    let bottom = 0;
    const vh = window.innerHeight;
    if (!this.palette.hidden) bottom = vh - this.palette.getBoundingClientRect().top + 8;
    if (!this.sheet.hidden) {
      const r = this.sheet.getBoundingClientRect();
      if (r.width > window.innerWidth * 0.6) bottom = Math.max(bottom, vh - r.top + 8);
    }
    return { top, bottom };
  }
}
