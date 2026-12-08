// Solar Sandbox 2D — glossy toolbar icons.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Original icons in a glossy mobile-game style: gradient fills, a dark rim,
// a soft drop shadow and a white gloss highlight. Each is a 32×32 inline SVG,
// so the standalone build needs no image files. Gradient ids are unique per
// icon because several icons share one document.

function grad(id, top, bottom) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`;
}

/**
 * A glossy shape: drop shadow, gradient body with a dark rim, then a gloss
 * highlight clipped to the top part of the shape.
 */
function glossy(id, d, top, bottom, rim) {
  return `<path d="${d}" fill="#000" opacity="0.32" transform="translate(0.6 1.6)"/>`
    + `<path d="${d}" fill="url(#${id})" stroke="${rim}" stroke-width="1.3" stroke-linejoin="round"/>`
    + `<clipPath id="${id}-c"><path d="${d}"/></clipPath>`
    + `<ellipse cx="16" cy="5" rx="17" ry="9.5" fill="#fff" opacity="0.38" clip-path="url(#${id}-c)"/>`;
}

function svg(name, defs, body) {
  return `<svg viewBox="0 0 32 32" width="34" height="34" aria-hidden="true" data-icon="${name}"><defs>${defs}</defs>${body}</svg>`;
}

const PLAY_D = 'M9 5.2Q9 3.6 10.4 4.4L26.2 14.6Q27.6 15.6 26.2 16.6L10.4 27Q9 27.8 9 26.2Z';
const PLAY = svg('play', grad('gi-play', '#a6f07a', '#2b9a2c'), glossy('gi-play', PLAY_D, '', '', '#1b5a1a'));

const BAR_L = 'M7.5 6.5Q7.5 4.5 9.5 4.5H12.5Q14.5 4.5 14.5 6.5V25.5Q14.5 27.5 12.5 27.5H9.5Q7.5 27.5 7.5 25.5Z';
const BAR_R = 'M17.5 6.5Q17.5 4.5 19.5 4.5H22.5Q24.5 4.5 24.5 6.5V25.5Q24.5 27.5 22.5 27.5H19.5Q17.5 27.5 17.5 25.5Z';
const PAUSE = svg('pause', grad('gi-pause', '#8fdcff', '#1c6fc4'),
  glossy('gi-pause', BAR_L + BAR_R, '', '', '#123f72'));

const BOX_D = 'M3.5 14Q3.5 12 5.5 12H26.5Q28.5 12 28.5 14V25.5Q28.5 27.5 26.5 27.5H5.5Q3.5 27.5 3.5 25.5Z';
const TOOLBOX = svg('toolbox',
  grad('gi-box', '#ff8a6e', '#c4291b') + grad('gi-handle', '#f4f7fa', '#8f9aa6') + grad('gi-latch', '#ffe58a', '#d49a17'),
  // handle behind the box
  '<path d="M10.5 12.5V9.5Q10.5 6.5 13.5 6.5H18.5Q21.5 6.5 21.5 9.5V12.5" fill="none" stroke="#3b434c" stroke-width="4.2" stroke-linecap="round"/>'
  + '<path d="M10.5 12.5V9.5Q10.5 6.5 13.5 6.5H18.5Q21.5 6.5 21.5 9.5V12.5" fill="none" stroke="url(#gi-handle)" stroke-width="2.4" stroke-linecap="round"/>'
  + glossy('gi-box', BOX_D, '', '', '#6d140c')
  // lid seam and latch
  + '<path d="M3.8 17.6H28.2" stroke="#6d140c" stroke-width="1.1" opacity="0.7"/>'
  + '<rect x="13.6" y="15.4" width="4.8" height="4.8" rx="1" fill="url(#gi-latch)" stroke="#7a5208" stroke-width="0.9"/>');

/** An eight-tooth gear outline with rounded corners. */
function gearPath() {
  const teeth = 8, pts = [];
  for (let i = 0; i < teeth * 4; i++) {
    const a = (i / (teeth * 4)) * Math.PI * 2 - Math.PI / 2 - Math.PI / (teeth * 4);
    const outer = i % 4 === 1 || i % 4 === 2;
    const r = outer ? 14 : 10.4;
    pts.push(`${(16 + Math.cos(a) * r).toFixed(2)} ${(16 + Math.sin(a) * r).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}
const GEAR = svg('gear', grad('gi-gear', '#ffe98c', '#c9860e'),
  glossy('gi-gear', gearPath(), '', '', '#6b4505')
  + '<circle cx="16" cy="16" r="4.6" fill="#4a3205" stroke="#6b4505" stroke-width="1"/>'
  + '<circle cx="16" cy="16.8" r="3" fill="#2a1c03"/>');

const UNDO_D = 'M12 5.5L3.5 12.5L12 19.5V15Q20 14.2 24.5 21.5Q25.2 13.5 19 10.6Q16 9.3 12 9.6Z';
const UNDO = svg('undo', grad('gi-undo', '#fff3c4', '#f0a028'), glossy('gi-undo', UNDO_D, '', '', '#7a4a06'));
const REDO = svg('redo', grad('gi-redo', '#fff3c4', '#f0a028'),
  `<g transform="translate(32 0) scale(-1 1)">${glossy('gi-redo', UNDO_D, '', '', '#7a4a06')}</g>`);

export const ICONS = { play: PLAY, pause: PAUSE, toolbox: TOOLBOX, gear: GEAR, undo: UNDO, redo: REDO };
