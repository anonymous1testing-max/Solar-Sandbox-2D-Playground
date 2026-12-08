# Architecture

Solar Sandbox 2D by WPCons-fan. This document explains how the game is put together, so it can be maintained and extended.

## Principles

* **The design is data.** What the player builds is a `Contraption`: plain parts and connectors with numbers, no physics objects. Building, saving, undo and rendering all work on this data. Pressing Test creates a fresh physics world from it, and pressing Edit throws that world away, so a test can never damage the design.
* **One direction of dependencies.** `core` → `data` → `model` → `physics` / `io` → `render` / `ui` → `main.js`. The model, data, format, storage and physics modules have no DOM code, so they run in Node and are unit tested there.
* **Units:** meters, kilograms, seconds and radians. Y points up. Angles are counter-clockwise.
* **Everything original:** parts are drawn procedurally with Canvas 2D, and sounds are synthesized with Web Audio. There are no image or audio files.

## Modules

| Module | Responsibility |
|---|---|
| `core/math.js` | Vectors, rotation, local↔world frames, polygon area and centroid, point-in-polygon, segment distance, snapping, and a seeded RNG (mulberry32) for repeatable terrain. |
| `data/materials.js` | Material table: density, friction, restitution, strength (scales connector break force) and shatter threshold, plus colors. |
| `data/partTypes.js` | `PART_TYPES` and `CONNECTOR_TYPES`: defaults, limits and property schemas. The property sheet UI is generated from these schemas, so a new property only needs to be declared here. Also part geometry (`partLocalPolygon`, `partArea`, snap points). |
| `data/environments.js` | Worlds: gravity, sky and ground palettes, and terrain generators (heightfields and rectangles). |
| `data/challenges.js` | Challenges (world, spawn objects, goal, rules), the cost model, and `checkRules`, which reports problems with the part or connector to highlight. |
| `data/examples.js` | Example machines, built in code. |
| `model/contraption.js` | `Contraption`: add, update, move, rotate, duplicate and remove parts and connectors; hit testing; anchor snapping; connected groups; bounds; validation. Connector anchors are stored in the part's local frame, so they follow the part when it moves or rotates. |
| `model/history.js` | Undo/redo stack of JSON snapshots (120 steps). |
| `physics/simulation.js` | `Simulation`: turns a contraption, world and challenge into a planck.js world and steps it. Details below. |
| `physics/goals.js` | `GoalTracker`: zone, hold-time, fail-below and time-limit logic for challenges. |
| `render/camera.js` | Pan and zoom, world↔screen conversion, fit to bounds with UI insets, follow. |
| `render/renderer.js` | Draws a frame from an explicit state object (mode, design or simulation, selection, handles, overlays). Also renders the save thumbnails. |
| `render/partArt.js`, `background.js`, `particles.js` | Procedural art for parts, connectors, objects, sky, terrain, goal zones and flags, plus flame, dust, spark and shard particles. |
| `ui/editor.js` | Build tools: select, place part, place connector. Gestures: move, rotate and resize handles, long-press to select a whole machine. Snapping and pin rules. All edits go through `App.commit` for undo. |
| `ui/input.js` | Pointer routing (mouse, pen, touch), two-finger pinch and pan, wheel zoom, ghost-click suppression; `TestHandler` grabs parts during a test. |
| `ui/ui.js`, `ui/menus.js` | DOM UI: top bar, palette, property sheet, test HUD and control pad, toasts, modals, result card, and every menu screen. |
| `audio/sfx.js` | Web Audio synthesizer: one-shot effects plus continuous motor and thruster loops. |
| `io/format.js` | The `.solarbox` file format: serialize, parse, validate, migrate. See [FILE_FORMAT.md](FILE_FORMAT.md). |
| `io/storage.js` | localStorage wrapper (keys prefixed `ssb2d.`): saves index with thumbnails, autosave, last attempt per challenge, best times, settings. The backend is injectable, so it is tested with an in-memory store. |
| `io/files.js` | Export through the share sheet or a download, file picker, clipboard. |
| `main.js` | `App`: owns the state and the frame loop, switches between build and test modes, and wires the editor, UI, renderer, simulation, audio and storage together. Exposed as `window.solarSandbox` for tests. |

## Simulation

`new Simulation({ contraption, environment, challenge, settings })` builds the world:

1. **Terrain.** The world's terrain polygons plus any challenge `extraTerrain` become static fixtures. **Endless worlds** (`env.endless`: Sketchbook, Meadow, Moon, Mars) instead stream their ground from `env.groundAt`: 32 m chain chunks are added ahead of every moving part and object and dropped far behind (`streamTerrain`). Each chunk's ghost vertices reach into its neighbours, so wheels roll over the joins without a bump. The renderer likewise samples one ground polygon just past the edges of the view each frame, so the drawn ground has no seams.
2. **Bodies.** Parts joined by a *rigid* Bolt are merged with union-find into one compound body, one fixture per part. This is far more stable than chains of weld joints. A rigid bolt to the background (or a part marked *Fixed*) makes its whole group static. Mass comes from material density × area.
3. **Collision filtering.** Categories are TERRAIN, PART, PART_SELF, OBJECT and DEBRIS. A player's own parts pass through each other unless *Collides with own parts* is on, so overlapping designs don't explode on start.
4. **Connectors** map to Box2D joints:

   | Connector | planck.js joint |
   |---|---|
   | Hinge | `RevoluteJoint` |
   | Motor | `RevoluteJoint` with motor; the rotor is part `b` |
   | Bolt (breakable) | `WeldJoint` |
   | Shock axle | `WheelJoint` (spring + motor along an axis) |
   | Rope | `RopeJoint` (max length) |
   | Spring | `DistanceJoint` with frequency and damping |

5. **Challenge objects** (carts, crates, balls) are created. A challenge can force bolts to be breakable.

Each step runs at a fixed **120 Hz** with 10 velocity and 6 position iterations. `update(dt)` uses an accumulator capped at 10 substeps per frame, so a slow frame drops time instead of spiraling. Per step:

* **Controls:** motors read their channel (`always` or `1`–`4`). An idle motor either holds or spins freely. Thrusters push along their local axis while on.
* **Breaking:** each breakable connector's reaction force is smoothed (`load = 0.6·load + 0.4·force`; bolts add 2× their reaction torque). The connector breaks when the load exceeds `breakForce × min(material strength of its parts) × multiplier`.
* **Shattering:** glass and ice listen to post-solve contact impulses. A part shatters when an impulse exceeds `shatter × max(0.5, area)`: its connectors break, its fixture is removed, and short-lived debris shards are spawned.
* Objects are tracked, and parts below the world's kill height are culled.
* Gameplay events (`break`, `shatter`, `impact`) are queued and drained by the app for sound and particles.

The simulation is deterministic for the same input sequence. The unit tests rely on that to check that every challenge stays solvable (`tests/unit/solutions.test.mjs`).

## Frame loop and modes

* **Build mode** renders only when something changes (the edit, camera or UI marks the frame dirty), which saves battery.
* **Test mode** runs every animation frame: simulation update, goal tracking, events to sound and particles, camera follow, render.
* Battery saver caps the canvas resolution at 1.5× instead of 2.5× device pixels.

## Mobile UI

Layout is mobile-first CSS: a top bar, a bottom palette and a bottom property sheet in portrait, and a right-side panel in landscape (≤520 px tall). Safe-area insets are respected and buttons are at least 46 px. `UI.insets()` reports the space the panels cover, so "fit view" and "keep selection visible" frame the machine in the visible part of the canvas. Touch handlers call `preventDefault`, so a tap that places a part cannot also fire a "ghost click" on a button that appears under the finger.

## Build

`scripts/build.mjs` bundles `src/main.js` and `styles.css` with esbuild (ES2020, minified) and inlines both into `src/index.html`, producing one self-contained `dist/index.html`. The script banner carries the project copyright and the full planck.js MIT license text. `--serve` rebuilds on change and serves on port 8080.

## Tests

* **Unit tests** (`npm test`, `node:test`): the contraption model and undo; file format round trips and malformed-input handling; physics (motors, compound bolts, ropes, springs, suspension, breaking, shattering, thrusters, grab, a 40-link chain and 300-part stability and speed); environments, challenge rules and goal tracking; a known solution for every challenge; storage.
* **End-to-end tests** (`npm run test:e2e`): Playwright drives the real build in Chromium on a Galaxy S23+ viewport with real touch events. They cover placing, dragging, rotating, resizing, materials, connectors, pinch zoom, test-mode controls, grabbing, save/load, export/import, winning a challenge, every example, frame rate, landscape layout, autosave and console errors.

## Extending

* **New part or connector:** add it to `PART_TYPES` or `CONNECTOR_TYPES` (the schema drives the property sheet), add drawing in `partArt.js`, a palette icon in `ui.js`, and the physics mapping in `simulation.js`. Then add tests.
* **New world:** add an entry to `ENVIRONMENTS` with a terrain generator and a palette.
* **New challenge:** add it to `CHALLENGES`, then add a known solution to `tests/unit/solutions.test.mjs` so it is proven solvable.
* **File format change:** bump `FORMAT_VERSION` and add a step to `migrate()` so older files still load.
