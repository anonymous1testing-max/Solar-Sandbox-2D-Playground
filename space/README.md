# Solar Sandbox: Space

An original physics game by **WPCons-fan**: the real Solar System at true scale.
Fly between worlds, land on them, walk on their terrain and build your own planets and stars.

Open `dist/space.html` in any modern browser. It is one self-contained file that needs no
internet connection. It is designed for phones held either way up (tested at Galaxy S23+ size).

## What is real

- **Sizes, masses and gravity.** Every world uses NASA/JPL values for GM (from which mass follows),
  equatorial radius, rotation period and axial tilt. Surface gravity is g = GM/R², with no fudge
  factor. For example, Earth is 9.80 m/s², the Moon 1.62, Mars 3.71 and Jupiter 24.8 at its cloud tops.
  A unit test compares these with the published values.
- **Orbits.** The Sun, 8 planets, 8 major moons and 4 dwarf planets start from J2000 orbital elements
  and then move under full N-body gravity, where every body pulls on every other. The step size adapts
  to the tightest orbit, so Io still circles Jupiter in 1.77 days at high time warp. Tests check the
  month, Io's period, the year and energy conservation.
- **Distances.** Worlds are tiny compared with the gaps between them. At system zoom they show as a
  dot and a name so you can find them.
- **Collisions.** When two worlds touch they merge, conserving momentum and volume.

## Surfaces

Each solid world has one height field. Large-scale shapes (continents, basins, Earth's oceans and
roughly 71% sea cover) come from 3D noise on the sphere. Below that come fractal hills down to under a
metre, and craters of every size on airless worlds. The globe texture you see from space is made from
the same field as the ground you walk on.

From far away each world is a perfect sphere drawn by a WebGL shader. It is lit from the true direction
of the Sun, spins with its real day length and axial tilt, and shows relief shading, Earth's clouds,
ocean glint and night-side city lights. Saturn's and Uranus's rings cast and catch shadows. As you
zoom in, the real terrain profile takes over and stays seamless down to the astronaut's boots.

## The astronaut

A 100 kg astronaut with two engines:

- **Jetpack:** 1.5 g of thrust.
- **Rocket:** 4 g of thrust, enough to reach orbit.

What happens to them:

- On the ground, walking turns with the planet. In the air, drag is ½ρv²·Cd·A through air that
  rotates with the world. Earth's air follows the US Standard Atmosphere 1976 layer table; other
  worlds use an exponential with their own scale height. The drag coefficient rises through the
  sound barrier (each world's own speed of sound, √(γp/ρ)), and CdA is set so a belly-down skydiver
  falls at ~54 m/s at sea level. A 39 km stratosphere jump goes just supersonic.
- Re-entry heating: Sutton–Graves stagnation flux (k for N₂, CO₂ or H₂ air) with a hot-wall
  correction heats the suit's outer skin, which radiates the heat away (εσT⁴). From low orbit the
  skin peaks near 1,200 °C at ~60 km with ~8 g of deceleration lower down, like a ballistic capsule.
  A real spacesuit chars through at about 430 °C, which happens near 90 km on a fall from orbit.
  The astronaut glows, and a plasma sheath and wake trail behind him.
- Time warp is kept when you throw or fly near the ground: the astronaut's steps shrink on their
  own, so the result is the same at any speed. Astronaut → Time → "Slow to 1× for low flights" brings
  back the old automatic slow-down.
- Close up, the ground shows soil and subsoil, flat bedrock strata cut by hills, stones in the soil,
  and on the surface pebbles, rocks, boulders and, on Earth, grass, shrubs and woods. Every world has
  its own ground: rocky Mars, regolith on the Moon, sulfur on Io, ice blocks on Europa, rounded ice
  pebbles on Titan. Everything is placed from fixed spots on the world, so it never shifts.
- Gas and ice giants have no surface: you can dive into them. Near the top, the interior is an ideal-gas atmosphere on a dry adiabat (Jupiter: 1.7 K/km). Deeper down it is an n = 1 polytrope, giving pressure, density, temperature and the gravity of the mass below you. The astronaut sinks through the cloud decks and the supercritical and metallic hydrogen, slowed by implicit drag and held up by buoyancy, until the fluid is as dense as he is (about 700 kg/m³) and he floats. The default dive suit survives anything. The real spacesuit (Astronaut → Suit) burns up on a fast entry and is crushed at 100 bar.
- Jump heights follow v²/2g, about 0.5 m on Earth and 3.2 m on the Moon.
- When the astronaut flies into another world's sphere of influence, that world takes over.
- The HUD shows altitude, speed, local gravity, felt g-force, temperature, air pressure and the
  current orbit (periapsis and apoapsis).

## Controls

| Control | What it does |
|---|---|
| Pinch, drag, double-tap | Zoom, pan; double-tap a world to glide down to its surface (again to go closer) |
| Top bar | Slower, pause and faster time (real time up to about 4 months per second) |
| **Worlds** | Every body grouped as Sun, inner planets, moons, giant planets, dwarf planets and your creations |
| **Create** | Opens build mode: a tray of 17 real-looking worlds along the bottom (each icon is that world's own generated map on a lit sphere). Pick one and tap anywhere. It appears there standing still (no orbit is set for you) and time pauses while the creation panel is open. See *Building worlds* below |
| 🌐 (left, mid-height) | World editor for the selected world or star: name and colour, upload a picture as its surface map, atmosphere pressure and glow colour, clouds, oceans, mountains and craters, rings, day length and axial tilt, flattening, star temperature |
| Sliders (right, mid-height) | A drop-down list of the same edits, plus *Alter planet* and *Orbit helper* |
| **Astronaut** | Land on any world, go back to the astronaut, switch engine |
| **View** | 3D tilt, labels and orbit lines |
| **Menu** | Three save slots, autosave, export and import of `.json` files, reset |

## Building worlds

- **Creation panel**: type (any template, or a copy of a real world), mass in Earths with a live
  density readout, radius, and starting velocity relative to whatever pulls hardest there. Below the
  sliders it says the orbit this would fly (period, closest and farthest distance) or that it will fall
  straight in. *Adjust position* and *Adjust direction* let you drag the world or aim its arrow.
  *Launch!* adds it.
- **Orbit helper**: parent body, an optional 2nd parent for a binary (the orbit is then around the
  pair's barycentre), orbital period, prograde or retrograde, tidal lock (yes: it spins once per orbit
  facing its parent; forced: it keeps facing it whatever happens), *Physical* (it is given the right
  start speed and real N-body gravity flies it) or *Locked* (it rides that exact Kepler ellipse), and
  eccentricity. The world is put at periapsis, with v = √(μ(1+e)/r). The orbit line appears at once,
  with periapsis and apoapsis. After you use the helper once, every new world you place gets its orbit
  straight away. Inclination is always 0°: this sandbox is flat, so all orbits share one plane.
- **Dragging planets**: in build mode, select a planet and drag it. Its moons come with it, time pauses,
  and the orbit it will get is drawn live. Let go and it is put in orbit around whatever it was dropped
  beside. Its temperatures follow its new distance from the star.
- **Alter planet / star**: the same panel for a world that already exists. Changes show live; *Cancel*
  puts everything back.



```sh
npm install
npm run build:space        # -> dist/space.html
npm run test:space         # physics and terrain unit tests
npm run test:space:e2e     # browser tests on an S23+-sized screen (screenshots in test-results/space)
```

| Path | What it holds |
|---|---|
| `src/core/units.js` | Constants and number formatting |
| `src/data/bodies.js` | The Solar System catalogue and the build-tray templates |
| `src/data/design.js` | Turning build choices into bodies: air, scale height, climate from distance |
| `src/physics/orbits.js` | Orbit helper, Kepler elements, locked orbits, tidal lock |
| `src/render/thumbs.js` | The realistic tray icons |
| `src/ui/build.js` | Build mode, creation panel, orbit helper, world editor and edit list |
| `src/physics/system.js` | N-body gravity, merges and the sphere-of-influence hierarchy |
| `src/physics/explorer.js` | The astronaut |
| `src/world/noise.js`, `src/world/terrain.js` | Height fields, colours and atmospheres |
| `src/world/features.js`, `src/render/ground.js` | Ground layers, rocks and plants, and drawing them |
| `src/render/` | Camera, globe textures, WebGL globe shader and the 2D overlay |
| `src/ui/` | The interface |

All code, terrain and textures are original and generated procedurally, and there are no
third-party runtime libraries. Copyright (c) 2026 WPCons-fan. All rights reserved.
