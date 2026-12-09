// Solar Sandbox: Space — entry point.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import './styles.css';
import { Game } from './game.js';
import { UI } from './ui/ui.js';
import { surfaceOf } from './physics/explorer.js';

const app = document.getElementById('app');
const game = new Game(document.getElementById('gl'), document.getElementById('overlay'));
const ui = new UI(app, game);

function resize() {
  const w = app.clientWidth, h = app.clientHeight;
  game.scene.resize(w, h, Math.min(window.devicePixelRatio || 1, 2.5));
}
window.addEventListener('resize', resize);
resize();
game.followBody(game.sys.get('earth'), true);
game.select(game.sys.get('earth'));

// Autosave, and restore on start if there is one.
try {
  const raw = localStorage.getItem('solarspace.autosave');
  if (raw && !location.hash.includes('fresh')) {
    game.load(JSON.parse(raw));
    ui.toast('Welcome back: your last session was restored');
  }
} catch { /* a broken autosave just means a fresh start */ }
const autosave = () => {
  try { localStorage.setItem('solarspace.autosave', JSON.stringify({ ...game.serialize(), savedAt: Date.now() })); } catch { /* storage full or blocked */ }
};
setInterval(autosave, 20000);
document.addEventListener('visibilitychange', () => { if (document.hidden) autosave(); });

let last = performance.now();
function loop(now) {
  const dt = (now - last) / 1000;
  last = now;
  game.frame(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

window.__space = { game, ui, surfaceOf }; // handy for testing and tinkering
