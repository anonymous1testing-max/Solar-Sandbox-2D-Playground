// Solar Sandbox 2D — hand-drawn style toolbar icons.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// Original "pencil and marker" icons: a slightly wobbly ink outline over a
// marker fill that is printed a little off-register. Each icon is a 32×32
// inline SVG string, so the standalone build needs no image files.

const INK = '#2f2c28';

function svg(body, label) {
  return `<svg viewBox="0 0 32 32" width="30" height="30" role="img" aria-hidden="true"${label ? ` data-icon="${label}"` : ''}>`
    + `<g fill="none" stroke="${INK}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
}

/** Shape drawn as an off-register marker fill plus an ink outline traced twice. */
function inked(d, fill, dx = 0.9, dy = 0.7) {
  return `<path d="${d}" fill="${fill}" stroke="none" transform="translate(${dx} ${dy})"/>`
    + `<path d="${d}"/><path d="${d}" stroke-width="0.8" opacity="0.45" transform="translate(-0.35 0.3)"/>`;
}

const PAUSE = svg(
  inked('M8.6 6.3C9.9 5.8 12.2 5.9 13.1 6.4L13.3 25.6C12.1 26.2 9.9 26 8.9 25.7Z', '#7cc4f0')
  + inked('M18.8 6.1C20.1 5.9 22.4 6 23.2 6.5L23 25.8C21.9 26.2 19.8 26.2 18.9 25.6Z', '#7cc4f0'),
  'pause');

const PLAY = svg(
  inked('M9.2 5.8C14.6 8.6 20.4 12.3 25.6 15.9C20.6 19.6 14.9 23.2 9.5 26.3C8.8 19.4 8.8 12.6 9.2 5.8Z', '#7ccf6a'),
  'play');

const TOOLBOX = svg(
  // handle
  '<path d="M11.2 12.6C11 8.3 21.1 8 21.3 12.5"/>'
  + '<path d="M13.6 12.6C13.7 10.6 18.7 10.4 18.9 12.5" stroke-width="1.2"/>'
  // box body and lid seam
  + inked('M4.4 12.9L27.7 12.5L27.3 26.5L4.8 26.8Z', '#e8604c')
  + '<path d="M4.6 17.2C11 16.9 20 17.1 27.5 16.8"/>'
  // latch
  + inked('M14.4 15.4L17.6 15.3L17.7 19L14.5 19.1Z', '#f6c945', 0.5, 0.4),
  'toolbox');

/** A wobbly eight-tooth gear, generated once. */
function gearPath() {
  const pts = [];
  const teeth = 8;
  for (let i = 0; i < teeth * 4; i++) {
    const a = (i / (teeth * 4)) * Math.PI * 2 - Math.PI / 2;
    const outer = i % 4 === 1 || i % 4 === 2;
    const r = (outer ? 13.2 : 9.6) + Math.sin(i * 2.3) * 0.35;
    pts.push(`${(16 + Math.cos(a) * r).toFixed(2)} ${(16 + Math.sin(a) * r).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

const GEAR = svg(
  inked(gearPath(), '#f6c945')
  + '<circle cx="16" cy="16" r="3.8" fill="#fbf7ec"/>',
  'gear');

export const ICONS = { pause: PAUSE, play: PLAY, toolbox: TOOLBOX, gear: GEAR };
