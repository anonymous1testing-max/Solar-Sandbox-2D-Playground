# Solar Sandbox 2D

*Physics sandbox game playground: build, create and destroy.*

**Created by WPCons-fan.** Solar Sandbox 2D is an original 2D physics construction game for the browser, designed mobile-first (tuned for the Samsung Galaxy S23+). Build cars, bridges, cranes, rockets and robots from beams, wheels and connectors, then press **Test** and watch them work (or fall apart) on Earth, the Moon, Mars and in orbit.

All code, graphics (procedurally drawn on canvas) and sound effects (synthesized with Web Audio) are original to this project. It does not contain code, artwork, branding, sounds or levels from any other game. The only runtime dependency is the MIT-licensed [planck.js](https://github.com/piqnt/planck.js) physics engine, a JavaScript port of Box2D (see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)).

## Play

* **Standalone build:** open [`dist/index.html`](dist/index.html) in any modern browser. It is a single self-contained file (no server, no internet, no install), so you can copy it to a phone and open it from the Files app.
* **Development server:** `npm install`, then `npm run dev` and open http://localhost:8080. It rebuilds on every save.

### Features

| Area | What's in it |
|---|---|
| Parts | Beam, block, wedge, wheel, ball, thruster. Every part can be moved, rotated, resized, duplicated, deleted and made of any material. |
| Connectors | Hinge, motor, bolt (rigid or breakable), shock axle (suspension + drive), rope, spring. Each can be pinned to the background. |
| Materials | Wood, steel, rubber, foam, ice, glass, each with its own density, friction, bounce and strength. Ice and glass shatter. |
| Physics | Box2D-compatible rigid-body physics via planck.js at a fixed 120 Hz. Gravity per world, friction, restitution, motors, thrusters, suspension, breakable connectors, shattering parts. Rigid bolts merge into compound bodies for stable large builds. |
| Worlds | Endless, seamless ground in Sketchbook, Meadow, Moon and Mars: drive as far as you like either way. Sketchbook (a lined notebook page with pencil-hatched ground) is the default for new sandboxes. Worlds: Green Meadow, Dusty Canyon, Lunar Highlands (1.62 m/s²), Red Dunes (Mars, 3.71 m/s²), Orbital Lab (zero gravity), Workshop. |
| Challenges | First Drive, Mind the Gap, Hill Climber, Moon Hop, Crate Lift, Mars Express, Zero-G Docking. Each has build zones, budgets and part rules, and best times are recorded. |
| Examples | Rover, Shock Buggy, Truss Bridge, Lunar Hopper, Swing Crane, Wrecking Chain, Crank Walker. |
| Saving | Unlimited named saves with thumbnails, autosave, undo/redo, and export/import of `.solarbox` files (share sheet, download, clipboard). |
| Mobile UI | Floating clear buttons with glossy icons (play/pause, toolbox, menu; undo, redo and view tools down the right side, or across the top in landscape). Touch-first: tap to place, drag to move, handles to rotate and resize, pinch to zoom, two-finger pan, long-press to select a whole machine, an on-screen control pad while testing. Portrait and landscape layouts. Battery-saver mode. |

### How to play

1. Pick a part from the **Parts** tab at the bottom and tap the world to place it. Drag it to move it. Use the round handle to rotate it and the square handles to resize it. The property sheet changes its material and settings.
2. Open the **Connect** tab and tap where two parts overlap to join them: a **hinge** to pivot, a **motor** to drive (tap the wheel's center), a **bolt** to fix, a **shock axle** for suspension. For **ropes** and **springs**, tap the two ends. Connecting a part to empty space pins it to the background.
3. Press the **▶ play** button (top-left). It turns into **pause** during a test. Use the on-screen pad (or the keyboard) to drive motors and fire thrusters on Controls 1–4. Drag parts with your finger to poke them. Tap the **toolbox** next to it to go back to building: your design is restored exactly. While building, the toolbox shows or hides the parts tray.
4. Use the **gear** (top-right) for challenges, examples, worlds, saves, export/import and settings.

Keyboard (desktop): `Space` test/stop, `←/→` or `A/D` Control 1, `↑/↓` or `W/S` Control 2, `J/L` Control 3, `I/K` Control 4, `R` rotate (in test mode: restart), `P` pause, `F` fit view, `G` snap, `Ctrl+Z / Ctrl+Y` undo/redo, `Ctrl+D` duplicate, `Ctrl+A` select all, `Ctrl+S` save, `Delete` delete, arrows nudge.

## Also in this repository: Solar Sandbox: Space

A second game, built from scratch: the real Solar System at true scale with accurate surface gravity, N-body orbits, lit 3D globes and walkable terrain. Build it with `npm run build:space` and open `dist/space.html`. See [space/README.md](space/README.md).

## Develop

Requirements: Node.js 22 or newer and npm. (planck.js 1.5 asks for Node 24 in its metadata, but builds and tests run fine on 22.)

```sh
npm install          # planck (runtime) + esbuild (build tool)
npm run dev          # watch + serve on http://localhost:8080
npm run build        # write the standalone dist/index.html
npm test             # unit tests (node:test): model, format, physics, challenges, solutions, storage
npm run test:e2e     # build, then drive the game in headless Chromium on a Galaxy S23+ viewport
npm run test:all     # both
```

The end-to-end tests need Playwright and Chromium available to Node. They emulate the S23+ (384×832 CSS px, DPR 2.8125, touch), send real touch events, and write screenshots to `test-results/`.

### Project layout

```
src/
  core/math.js          vector/geometry helpers, seeded RNG
  data/                 materials, part & connector types, environments, challenges, examples
  model/                Contraption (the editable design) and undo History
  physics/              Simulation (design → planck world) and GoalTracker
  render/               Camera, Renderer, procedural part art, backgrounds, particles
  ui/                   Editor (build tools), touch/mouse input, DOM UI, menus
  audio/sfx.js          synthesized sound effects
  io/                   .solarbox format, localStorage saves, file import/export
  main.js               App: wires everything together, game loop, modes
  index.html, styles.css
scripts/build.mjs       esbuild bundle → single-file dist/index.html (+ dev server)
tests/unit/             node:test unit tests
tests/e2e/run.mjs       Playwright touch tests on the S23+ viewport
docs/                   ARCHITECTURE.md, FILE_FORMAT.md
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit together and [docs/FILE_FORMAT.md](docs/FILE_FORMAT.md) for the `.solarbox` file format.

## Credits and license

* **Creator, owner and developer:** WPCons-fan.
* **Physics:** planck.js © Erin Catto, Ali Shakiba, MIT License.
* **Build tool (development only, not shipped):** esbuild © Evan Wallace, MIT License.

Copyright © 2026 WPCons-fan. All rights reserved. See [LICENSE](LICENSE). Third-party notices are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md); the planck.js license text is also embedded at the top of the standalone build's script.
