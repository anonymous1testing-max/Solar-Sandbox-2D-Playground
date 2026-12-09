// Solar Sandbox: Space — tiny DOM helpers shared by the interface modules.
// Copyright (c) 2026 WPCons-fan. All rights reserved.

import { ICONS } from './icons.js';

export const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
};

export const btn = (label, icon, onclick, cls = '', id) => h('button', { class: `btn ${cls}`, id, onclick, type: 'button', 'aria-label': label },
  icon ? h('span', { class: 'ico', html: ICONS[icon] }) : null, label ? h('span', { class: 'lbl' }, label) : null);

export function seg(options, value, onchange, name) {
  return h('div', { class: 'seg', role: 'radiogroup', 'data-seg': name },
    options.map(([v, label]) => h('button', {
      type: 'button', class: v === value ? 'on' : '', role: 'radio', 'aria-checked': v === value ? 'true' : 'false', 'data-value': String(v),
      onclick: () => onchange(v),
    }, label)));
}

/**
 * A labelled range slider. opts: { min, max, value, log, fmt, oninput, onchange, id, step, right }
 * `right` is an extra live readout on the right of the label (a function of the value).
 */
export function slider(label, opts) {
  const { min, max, log = false, fmt = (v) => String(v), id } = opts;
  const toS = (v) => (log ? Math.log10(v) : v);
  const fromS = (s) => (log ? 10 ** s : s);
  const inp = h('input', { type: 'range', min: toS(min), max: toS(max), step: opts.step ?? (log ? 0.001 : (max - min) / 400), value: toS(opts.value), id });
  const out = h('b', {}, fmt(opts.value));
  const right = opts.right ? h('span', { class: 'right' }, opts.right(opts.value)) : null;
  const read = () => fromS(+inp.value);
  inp.addEventListener('input', () => {
    const v = read();
    out.textContent = fmt(v);
    if (right) right.textContent = opts.right(v);
    opts.oninput?.(v);
  });
  inp.addEventListener('change', () => opts.onchange?.(read()));
  const el = h('label', { class: 'field slider' }, h('span', { class: 'lab' }, h('span', {}, `${label}: `, out), right), inp);
  el.set = (v) => { inp.value = toS(v); out.textContent = fmt(v); if (right) right.textContent = opts.right(v); };
  return el;
}
