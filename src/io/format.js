// Solar Sandbox 2D — the ".solarbox" contraption file format.
// Copyright (c) 2026 WPCons-fan. All rights reserved.
//
// An original, documented, human-readable JSON format. See docs/FILE_FORMAT.md.
//
// {
//   "format": "solar-sandbox-contraption",
//   "version": 1,
//   "meta":   { "name", "author", "description", "environment", "challenge", "created", "modified", "app" },
//   "parts":  [ { "id", "type", "x", "y", "angle", "material", ... } ],
//   "joints": [ { "id", "type", "a", "b", "pa": {x,y}, "pb"?: {x,y}, ... } ]
// }

import { Contraption } from '../model/contraption.js';
import { PART_TYPES, CONNECTOR_TYPES } from '../data/partTypes.js';
import { isFiniteNumber } from '../core/math.js';

export const FORMAT_ID = 'solar-sandbox-contraption';
export const FORMAT_VERSION = 1;
export const FILE_EXTENSION = '.solarbox';
export const APP_NAME = 'Solar Sandbox 2D';
export const APP_VERSION = '0.1.0';

export const LIMITS = { maxParts: 2000, maxJoints: 4000, maxBytes: 5 * 1024 * 1024, maxText: 400 };

export class FormatError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FormatError';
  }
}

function cleanText(v, max = LIMITS.maxText) {
  if (typeof v !== 'string') return '';
  // Strip control characters, keep it short.
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

/** Build the file object for a contraption. */
export function serialize(contraption, meta = {}) {
  const now = new Date().toISOString();
  const data = contraption instanceof Contraption ? contraption.toJSON() : contraption;
  return {
    format: FORMAT_ID,
    version: FORMAT_VERSION,
    meta: {
      name: cleanText(meta.name, 80) || 'Untitled contraption',
      author: cleanText(meta.author, 80),
      description: cleanText(meta.description),
      environment: cleanText(meta.environment, 40) || 'meadow',
      challenge: cleanText(meta.challenge, 40) || undefined,
      created: meta.created || now,
      modified: now,
      app: `${APP_NAME} ${APP_VERSION}`,
    },
    parts: data.parts,
    joints: data.joints,
  };
}

export function stringify(contraption, meta = {}) {
  return JSON.stringify(serialize(contraption, meta), null, 1);
}

/**
 * Upgrade older file versions to the current one. Version 1 is the first
 * release; future versions add steps here, e.g.
 *   if (obj.version === 1) { ...transform...; obj.version = 2; }
 */
export function migrate(obj, warnings) {
  if (obj.version === undefined) {
    warnings.push('File has no version number; assuming version 1.');
    obj.version = 1;
  }
  if (obj.version > FORMAT_VERSION) {
    warnings.push(`File was made with a newer version (${obj.version}); some features may be missing.`);
  }
  return obj;
}

const POINT_OK = (p) => p && isFiniteNumber(p.x) && isFiniteNumber(p.y);

/**
 * Parse and validate a .solarbox file (string or object).
 * Returns { contraption, meta, warnings }. Throws FormatError when unusable.
 */
export function parse(input) {
  let obj = input;
  if (typeof input === 'string') {
    if (input.length > LIMITS.maxBytes) throw new FormatError('File is too large.');
    try {
      obj = JSON.parse(input);
    } catch (e) {
      throw new FormatError('This is not a valid Solar Sandbox file (could not read JSON).');
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new FormatError('This is not a valid Solar Sandbox file.');
  }
  if (obj.format !== FORMAT_ID) {
    throw new FormatError('This file is not a Solar Sandbox contraption.');
  }
  const warnings = [];
  migrate(obj, warnings);
  if (!Array.isArray(obj.parts)) throw new FormatError('The file has no parts list.');
  const rawJoints = Array.isArray(obj.joints) ? obj.joints : [];
  if (obj.parts.length > LIMITS.maxParts) throw new FormatError(`Too many parts (limit ${LIMITS.maxParts}).`);
  if (rawJoints.length > LIMITS.maxJoints) throw new FormatError(`Too many connectors (limit ${LIMITS.maxJoints}).`);

  const c = new Contraption();
  const idMap = new Map();
  let skipped = 0;

  for (const raw of obj.parts) {
    if (!raw || typeof raw !== 'object' || !PART_TYPES[raw.type] || !isFiniteNumber(raw.x) || !isFiniteNumber(raw.y)) {
      skipped++;
      continue;
    }
    const { id, type, x, y, ...rest } = raw;
    const props = {};
    for (const [k, v] of Object.entries(rest)) {
      if (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length < 40)) props[k] = v;
    }
    const part = c.addPart(type, x, y, props);
    if (isFiniteNumber(id) && !idMap.has(id)) idMap.set(id, part.id);
    else if (isFiniteNumber(id)) warnings.push(`Duplicate part id ${id} was renumbered.`);
  }
  if (skipped) warnings.push(`${skipped} unreadable part(s) were skipped.`);

  let jSkipped = 0;
  for (const raw of rawJoints) {
    if (!raw || typeof raw !== 'object' || !CONNECTOR_TYPES[raw.type] || !POINT_OK(raw.pa)) { jSkipped++; continue; }
    const def = CONNECTOR_TYPES[raw.type];
    const a = raw.a === null || raw.a === undefined ? null : idMap.get(raw.a);
    const b = raw.b === null || raw.b === undefined ? null : idMap.get(raw.b);
    if (a === undefined || b === undefined) { jSkipped++; continue; }
    if (def.points === 2 && !POINT_OK(raw.pb)) { jSkipped++; continue; }
    if ((a === null && b === null) || (a !== null && a === b)) { jSkipped++; continue; }
    const props = {};
    for (const [k, v] of Object.entries(raw)) {
      if (['id', 'type', 'a', 'b', 'pa', 'pb'].includes(k)) continue;
      if (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length < 40)) props[k] = v;
    }
    // Anchors are stored part-local; convert to world for addJoint, which converts back.
    const wa = a !== null || def.points === 2 ? c.anchorToWorld(a, raw.pa) : null;
    if (def.points === 1) {
      if (a === null) {
        // One-point connector stored with a background `a`: re-anchor on b.
        const wb = c.anchorToWorld(b, raw.pa);
        c.addJoint(raw.type, b, null, wb, props);
      } else {
        c.addJoint(raw.type, a, b, wa, props);
      }
    } else {
      const wb = c.anchorToWorld(b, raw.pb);
      const j = c.addJoint(raw.type, a, b, wa, props, wb);
      if (isFiniteNumber(raw.length)) c.updateJoint(j.id, { length: raw.length });
    }
  }
  if (jSkipped) warnings.push(`${jSkipped} invalid connector(s) were skipped.`);

  const m = obj.meta && typeof obj.meta === 'object' ? obj.meta : {};
  const meta = {
    name: cleanText(m.name, 80) || 'Imported contraption',
    author: cleanText(m.author, 80),
    description: cleanText(m.description),
    environment: cleanText(m.environment, 40) || 'meadow',
    challenge: cleanText(m.challenge, 40) || undefined,
    created: typeof m.created === 'string' ? m.created.slice(0, 40) : undefined,
    modified: typeof m.modified === 'string' ? m.modified.slice(0, 40) : undefined,
  };
  return { contraption: c, meta, warnings };
}

/** Make a safe file name from a contraption name. */
export function fileNameFor(name) {
  const base = (name || 'contraption').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return (base || 'contraption') + FILE_EXTENSION;
}
