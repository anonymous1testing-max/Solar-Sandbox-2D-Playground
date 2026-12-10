// Solar Sandbox: Space — entry point.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import './styles.css';
import { Game } from './game.js';
import { UI } from './ui/ui.js';
import { surfaceOf } from './physics/explorer.js';

const app = document.getElementById('app');
const game = new Game(document.getElementById('gl'), document.getElementById('overlay'));
const ui = new UI(app, game);

// Light mode (View): fewer pixels and 30 frames a second, so the phone has
// memory and GPU to spare (for a screen recorder, say, or a long session).
try { game.lite = localStorage.getItem('solarspace.lite') === '1'; } catch { game.lite = false; }
function resize() {
  const w = app.clientWidth, h = app.clientHeight;
  game.scene.resize(w, h, Math.min(window.devicePixelRatio || 1, game.lite ? 1.25 : 2));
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
  if (game.lite && now - last < 30) { requestAnimationFrame(loop); return; }
  const dt = (now - last) / 1000;
  last = now;
  game.frame(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

window.__space = { game, ui, surfaceOf }; // handy for testing and tinkering
