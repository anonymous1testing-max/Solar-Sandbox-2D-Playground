// Solar Sandbox 2D — menu screens (modal).
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { h } from './ui.js';
import { ENVIRONMENTS } from '../data/environments.js';
import { CHALLENGES } from '../data/challenges.js';
import { EXAMPLES } from '../data/examples.js';
import { fileNameFor, FILE_EXTENSION, APP_NAME, APP_VERSION } from '../io/format.js';
import { exportFile, pickFile, copyText } from '../io/files.js';

/**
 * Two-tap confirmation for destructive buttons. Native confirm() dialogs are
 * blocked in embedded and sandboxed browsers, and look out of place on phones.
 * The first tap arms the button; a second tap within 3 s runs the action.
 */
function confirmTap(btn, armedLabel, action) {
  if (btn.classList.contains('armed')) {
    clearTimeout(btn._disarm);
    btn.classList.remove('armed');
    btn.textContent = btn._label;
    action();
    return;
  }
  btn._label = btn.textContent;
  btn.textContent = armedLabel;
  btn.classList.add('armed');
  btn._disarm = setTimeout(() => {
    btn.classList.remove('armed');
    btn.textContent = btn._label;
  }, 3000);
}

const menuBtn = (title, sub, onclick, attrs = {}) => h('button', { class: 'menu-btn', onclick, ...attrs }, h('b', {}, title), h('span', {}, sub));

export function openMenu(app, section = 'main') {
  if (app.mode === 'test' && section === 'main') app.setPaused(true);
  const screens = { main, project, save, saves, challenges, examples, environment, file, settings, help, about };
  (screens[section] || main)(app);
}

function main(app) {
  const ui = app.ui;
  const go = (s) => () => openMenu(app, s);
  const content = h('div', {},
    h('div', { class: 'menu-grid' },
      menuBtn('🏁 Challenges', `${Object.keys(app.storage.progress().completed).length} / ${CHALLENGES.length} complete`, go('challenges'), { 'data-menu': 'challenges' }),
      menuBtn('🧪 New sandbox', 'Pick a world', go('environment'), { 'data-menu': 'environment' }),
      menuBtn('💾 Save', 'Keep this creation', go('save'), { 'data-menu': 'save' }),
      menuBtn('📂 My creations', `${app.storage.listSaves().length} saved`, go('saves'), { 'data-menu': 'saves' }),
      menuBtn('📦 Examples', 'Ready-made machines', go('examples'), { 'data-menu': 'examples' }),
      menuBtn('⇅ Import / Export', `${FILE_EXTENSION} files`, go('file'), { 'data-menu': 'file' }),
      menuBtn('⚙ Settings', 'Sound, snapping, physics', go('settings'), { 'data-menu': 'settings' }),
      menuBtn('❓ How to play', 'Controls & tips', go('help'), { 'data-menu': 'help' }),
    ),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: go('about') }, `About ${APP_NAME}`)),
  );
  ui.openModal('Menu', content, { onClose: () => app.mode === 'test' && app.setPaused(false) });
}

function project(app) {
  if (app.mode === 'test') return;
  const name = h('input', { class: 'text-input', value: app.meta.name || '', maxlength: 80, 'aria-label': 'Name' });
  const author = h('input', { class: 'text-input', value: app.meta.author || '', maxlength: 80, placeholder: 'Your name (optional)', 'aria-label': 'Author' });
  const desc = h('textarea', { class: 'text-input', maxlength: 400, placeholder: 'Description (optional)', 'aria-label': 'Description', style: 'height:80px;font:inherit' });
  desc.value = app.meta.description || '';
  const c = app.contraption;
  const apply = () => {
    app.meta.name = name.value.trim() || 'Untitled contraption';
    app.meta.author = author.value.trim();
    app.meta.description = desc.value.trim();
    app.ui.refreshTitle();
    app.scheduleAutosave();
    app.ui.closeModal();
  };
  app.ui.openModal('Project', h('div', {},
    h('div', { class: 'field' }, h('label', {}, h('span', {}, 'Name')), name),
    h('div', { class: 'field' }, h('label', {}, h('span', {}, 'Author')), author),
    h('div', { class: 'field' }, h('label', {}, h('span', {}, 'Description')), desc),
    h('p', { class: 'info' }, `${c.parts.length} parts · ${c.joints.length} connectors · ${c.totalMass().toFixed(1)} kg · ${app.env.label}`),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: () => openMenu(app, 'environment') }, 'Change world'),
      h('button', { class: 'btn primary', onclick: apply }, 'Done')),
  ));
}

function save(app) {
  if (app.mode === 'test') app.stop();
  const name = h('input', { class: 'text-input', value: app.meta.name || 'Untitled contraption', maxlength: 80, 'aria-label': 'Save name' });
  const doSave = (asNew) => {
    app.meta.name = name.value.trim() || 'Untitled contraption';
    const id = app.storage.saveContraption({
      id: asNew ? null : app.meta.saveId,
      name: app.meta.name,
      fileText: app.fileText(),
      thumb: app.thumbnail(),
      environment: app.env.id,
      challenge: app.meta.challenge,
      parts: app.contraption.parts.length,
    });
    if (!id) {
      app.toast('Storage is full. Export to a file or delete old saves.', 4000);
      return;
    }
    app.meta.saveId = id;
    app.ui.refreshTitle();
    app.scheduleAutosave();
    app.ui.closeModal();
    app.toast(`Saved "${app.meta.name}"`);
    app.sfx.play('snap');
  };
  app.ui.openModal('Save creation', h('div', {},
    h('div', { class: 'field' }, h('label', {}, h('span', {}, 'Name')), name),
    h('div', { class: 'btn-row' },
      app.meta.saveId ? h('button', { class: 'btn', onclick: () => doSave(true) }, 'Save as new') : null,
      h('button', { class: 'btn primary', 'data-action': 'confirm-save', onclick: () => doSave(false) }, app.meta.saveId ? 'Save (overwrite)' : 'Save')),
    h('p', { class: 'info' }, 'Saves are kept in this browser. Use Import / Export to back them up or share them.'),
  ));
  setTimeout(() => name.focus(), 50);
}

function saves(app) {
  const list = app.storage.listSaves();
  const wrap = h('div', { class: 'list' });
  if (!list.length) wrap.append(h('p', { class: 'prose' }, 'Nothing saved yet. Build something and choose Save.'));
  for (const s of list) {
    const row = h('div', { class: 'row' },
      s.thumb ? h('img', { src: s.thumb, alt: '' }) : h('div', { class: 'thumb' }),
      h('div', { class: 'meta' }, h('b', {}, s.name), h('span', {}, `${s.parts} parts · ${ENVIRONMENTS[s.environment]?.label || s.environment}`), h('span', {}, new Date(s.modified).toLocaleString())),
      h('button', { class: 'mini', 'aria-label': `Export ${s.name}`, title: 'Export', onclick: (e) => { e.stopPropagation(); const t = app.storage.loadSave(s.id); if (t) exportFile(t, fileNameFor(s.name), { preferShare: true }); } }, '⇪'),
      h('button', { class: 'mini danger', 'aria-label': `Delete ${s.name}`, title: 'Delete', onclick: (e) => {
        e.stopPropagation();
        confirmTap(e.currentTarget, 'Delete?', () => {
          app.storage.deleteSave(s.id);
          if (app.meta.saveId === s.id) app.meta.saveId = null;
          app.toast(`Deleted "${s.name}"`);
          saves(app);
        });
      } }, '🗑'),
    );
    row.style.cursor = 'pointer';
    row.addEventListener('click', () => {
      const text = app.storage.loadSave(s.id);
      if (text && app.loadFileText(text, s.name)) {
        app.meta.saveId = s.id;
        app.ui.closeModal();
      }
    });
    wrap.append(row);
  }
  app.ui.openModal('My creations', wrap);
}

function challenges(app) {
  const done = app.storage.progress().completed;
  const wrap = h('div', { class: 'list' });
  CHALLENGES.forEach((ch, i) => {
    const rec = done[ch.id];
    const env = ENVIRONMENTS[ch.environment];
    wrap.append(h('button', { class: 'row', 'data-challenge': ch.id, onclick: () => { app.ui.closeModal(); app.loadChallenge(ch.id); } },
      h('div', { class: 'mini', style: 'display:grid;place-items:center;font-weight:800' }, String(i + 1)),
      h('div', { class: 'meta' }, h('b', {}, ch.name), h('span', {}, ch.brief), h('span', {}, `${env.label} · g = ${env.gravity}${ch.rules?.budget ? ` · budget ${ch.rules.budget}` : ''}`)),
      h('span', { class: 'star' }, rec ? `★ ${rec.best.toFixed(1)}s` : '☆'),
    ));
  });
  const content = h('div', {}, wrap);
  if (app.challenge) {
    content.append(h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: () => { app.ui.closeModal(); app.loadChallenge(app.challenge.id, { fresh: true }); } }, `Restart "${app.challenge.name}" from scratch`)));
  }
  app.ui.openModal('Challenges', content);
}

function examples(app) {
  const wrap = h('div', { class: 'list' });
  for (const ex of EXAMPLES) {
    wrap.append(h('button', { class: 'row', 'data-example': ex.id, onclick: () => { app.ui.closeModal(); app.loadExample(ex.id); } },
      h('div', { class: 'meta' }, h('b', {}, ex.name), h('span', {}, ex.description), h('span', {}, ENVIRONMENTS[ex.environment].label)),
      h('span', { class: 'star' }, '›')));
  }
  app.ui.openModal('Examples', h('div', {}, h('p', { class: 'info', style: 'margin-top:0' }, 'Loading an example replaces the current build. Save first if you want to keep it.'), wrap));
}

function environment(app) {
  const wrap = h('div', { class: 'list' });
  for (const env of Object.values(ENVIRONMENTS)) {
    const swatch = h('div', { class: 'mini', style: `background:linear-gradient(${env.sky[0]},${env.sky[1]} 60%,${env.ground.top} 60%,${env.ground.fill})` });
    wrap.append(h('button', { class: 'row', 'data-env': env.id, onclick: () => { app.ui.closeModal(); app.newSandbox(env.id); } },
      swatch,
      h('div', { class: 'meta' }, h('b', {}, env.label), h('span', {}, `${env.planet} · gravity ${env.gravity} m/s²`)),
      h('span', { class: 'star' }, '›')));
  }
  const content = h('div', {}, h('p', { class: 'info', style: 'margin-top:0' }, 'Start a fresh sandbox in a world:'), wrap);
  if (!app.challenge && !app.contraption.isEmpty()) {
    const move = h('div', { class: 'seg' });
    for (const env of Object.values(ENVIRONMENTS)) {
      move.append(h('button', { class: app.meta.environment === env.id ? 'on' : '', onclick: () => { app.setEnvironment(env.id); app.ui.closeModal(); app.toast(`Moved to ${env.label}`); } }, env.label));
    }
    content.append(h('div', { class: 'section-title' }, 'Or move this creation to'), move);
  }
  app.ui.openModal('Worlds', content);
}

function file(app) {
  const area = h('textarea', { class: 'text-input', placeholder: `Paste ${FILE_EXTENSION} JSON here`, 'aria-label': 'Paste file contents' });
  app.ui.openModal('Import / Export', h('div', {},
    h('div', { class: 'section-title' }, 'Export'),
    h('div', { class: 'menu-grid' },
      menuBtn('⇪ Share / Download', fileNameFor(app.meta.name), () => exportFile(app.fileText(), fileNameFor(app.meta.name), { preferShare: true })),
      menuBtn('⧉ Copy as text', 'To clipboard', async () => app.toast((await copyText(app.fileText())) ? 'Copied to clipboard' : 'Copy failed')),
    ),
    h('div', { class: 'section-title' }, 'Import'),
    h('div', { class: 'menu-grid' },
      menuBtn('📄 Open file…', `${FILE_EXTENSION} or .json`, async () => {
        const res = await pickFile();
        if (!res) return;
        if (res.error) { app.toast(res.error); return; }
        if (app.loadFileText(res.text, res.name)) app.ui.closeModal();
      }),
      menuBtn('📋 Load pasted text', 'From the box below', () => { if (app.loadFileText(area.value, 'pasted text')) app.ui.closeModal(); }),
    ),
    h('div', { class: 'field' }, area),
    h('p', { class: 'info' }, `${FILE_EXTENSION} files are plain JSON in Solar Sandbox's own documented format, so you can version them or edit them by hand.`),
  ));
}

function settings(app) {
  const s = app.settings;
  const row = (key, label, sub) => h('div', { class: 'switch-row' },
    h('span', {}, label, sub ? h('div', { class: 'info', style: 'padding:0' }, sub) : null),
    h('button', { class: 'switch', 'aria-pressed': String(!!s[key]), 'aria-label': label, onclick: (e) => { app.toggleSetting(key); e.currentTarget.setAttribute('aria-pressed', String(!!app.settings[key])); } }));
  app.ui.openModal('Settings', h('div', {},
    row('sound', 'Sound effects'),
    row('snap', 'Snap to grid', 'Positions snap to 10 cm, rotation to 15°'),
    row('grid', 'Show grid'),
    row('breakable', 'Breakable connectors', 'Overloaded joints snap and glass shatters'),
    row('stress', 'Show joint stress', 'Highlights connectors close to breaking'),
    row('haptics', 'Vibration'),
    row('battery', 'Battery saver', 'Renders at a lower resolution'),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: (e) => confirmTap(e.currentTarget, 'Tap again to reset', () => { app.storage.set('progress', { completed: {} }); app.toast('Progress reset'); }) }, 'Reset progress')),
  ));
}

function help(app) {
  app.ui.openModal('How to play', h('div', { class: 'prose' },
    h('p', {}, h('b', {}, 'Build: '), 'pick a part from the palette and tap the world to place it. Drag parts to move them. Use the ⟳ handle to rotate and the ↔ handles to resize.'),
    h('p', {}, h('b', {}, 'Connect: '), 'parts do not stick together on their own. Use the Connect tab: Hinge (free pivot), Motor (powered pivot, the wheel spins), Bolt (rigid), Shock axle (sprung, powered wheel), Rope and Spring (tap two ends).'),
    h('p', {}, h('b', {}, 'Select: '), 'tap a part to edit its material and size. Tap again to pick the part underneath. Long-press a part to select everything connected to it.'),
    h('p', {}, h('b', {}, 'Camera: '), 'drag empty space to pan, and pinch with two fingers to zoom.'),
    h('p', {}, h('b', {}, 'Test: '), 'press ▶ Test. Hold the on-screen ◀ ▶ buttons for each control channel. Drag parts with your finger to throw them around. ■ Edit restores your design.'),
    h('p', {}, h('b', {}, 'Keyboard: '), 'Space test/edit · arrows/WASD controls 1–2 · J/L and K/I controls 3–4 · R rotate · Del delete · Ctrl+Z undo · Ctrl+D duplicate · F fit view.'),
    h('p', {}, h('b', {}, 'Tips: '), 'Own parts pass through each other unless "Collides with own parts" is on. Steel is strong but heavy, foam is light but weak, and glass and ice shatter on hard hits.'),
  ));
}

function about(app) {
  app.ui.openModal(`About ${APP_NAME}`, h('div', { class: 'prose' },
    h('p', {}, h('b', {}, `${APP_NAME} ${APP_VERSION}`)),
    h('p', {}, 'An original 2D physics construction sandbox.'),
    h('p', {}, 'Created by ', h('b', {}, 'WPCons-fan'), '. All game code, graphics and sound effects are original to this project. Graphics are drawn procedurally with canvas paths and sounds are synthesized live with the Web Audio API.'),
    h('p', {}, 'Physics: ', h('b', {}, 'planck.js'), ' (MIT License, © Erin Catto, Ali Shakiba). A JavaScript rewrite of the Box2D engine.'),
    h('p', {}, `Contraption files use the documented ${FILE_EXTENSION} JSON format.`),
    h('p', { class: 'info' }, 'Copyright © 2026 WPCons-fan. All rights reserved.'),
  ));
}
