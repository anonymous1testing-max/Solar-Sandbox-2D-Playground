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

## Seas and waves

Close up, a sea is drawn and simulated as real water:

- **Waves:** a wind sea (Pierson–Moskowitz spectrum for the chosen sea state) plus long swell, each
  wave obeying the dispersion relation ω² = gk·tanh(kd). Crests and troughs follow the Gerstner form,
  with Stokes second-order steepening in shallow water.
- **Coasts:** swell is timed by its real travel over the shelf, so it slows and bunches up near the
  beach. Shoaling makes it taller (A ∝ √(c_g0/c_g)), and it breaks once it would be taller than
  0.78 × the depth, leaning and foaming as a bore. The rest runs up the beach as swash, and steep
  shores reflect part of it back.
- **Splashes:** anything hitting the water digs a crater and throws a crown of droplets that rain back.
  Fast impacts also send up a Worthington jet. A small wave simulation carries the rings outward and
  reflects them off the shore.
- **Look:** the water colour comes from Beer–Lambert absorption with depth (red goes first, then
  green), plus in-scattered blue, sky reflection, sun glints, foam and caustics on the sea bed.
  Whatever is in the water is seen through it.
- **Waves slider:** the world editor's ocean section has a *Waves* slider, from *Mirror calm* to
  *Storm*. Fast time warp calms the sea, because the waves would only flicker.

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
- Stars have no surface either: land on one (or tap its disk while placing the astronaut) and you start a little above the glowing photosphere and fall in. The interior is a radiative top layer on the star's own surface temperature over an n = 3 polytrope (the standard solar model shape, μ = 0.62): for the Sun, about 1.2 × 10⁷ K and 76 000 kg/m³ at the centre. The HUD names the zone you are in: photosphere, convection zone, radiative zone, core. The plasma glows in the star's own colour: a churning orange through the convection zone, whiter in the radiative zone, white-hot in the core. The dive suit survives it; the real spacesuit is vaporised the moment it goes under.
- In the sea, Archimedes holds him up by the water he pushes aside, and water drag moves with the
  waves' orbital flow. Hitting the water makes a splash sized by the impact. Left/Right swim and
  Jump kicks. The real spacesuit (700 kg/m³) floats with its head out. The dive suit
  (1,080 kg/m³) sinks at about 0.7 m/s, the speed where water drag balances its slight extra
  weight, and walks along the sea bed. At high time warp both are moved along analytically, at the
  same speed and turning with the world, so neither jumps. The HUD shows *Swimming*, *Underwater*, *Wading*
  or *On the sea bed*, and the depth.
- Jump heights follow v²/2g, about 0.5 m on Earth and 3.2 m on the Moon.
- When the astronaut flies into another world's sphere of influence, that world takes over.
- The HUD shows altitude, speed, local gravity, felt g-force, temperature, air pressure and the
  current orbit (periapsis and apoapsis).

## Controls

| Control | What it does |
|---|---|
| Pinch, drag, double-tap | Zoom, pan; double-tap a world to glide down to its surface (again to go closer) |
| **+ / −** (right, mid-height) | Zoom without pinching: tap for one step (×1.35), or hold to keep zooming, faster the longer you hold (from ×3 a second up to about ×150 a second). They sit just above the Throw / Sling / Look buttons or the sliders button when those show, and stay on the followed astronaut or world |
| Top bar | Slower, pause and faster time (real time up to about 4 months per second) |
| **Worlds** | Every body grouped as Sun, inner planets, moons, giant planets, dwarf planets and your creations |
| **Create** | Opens build mode: a tray with two tabs, *Worlds* (17 real-looking worlds, each icon that world's own generated map on a lit sphere) and *Models* (24 3D models). Every choice in a tab shows at once in a grid, with no sliding; the chevron folds the tray down to its top row for more map. While Create is open (and while altering a world or using the orbit helper) the camera looks straight down on the orbital plane at 90°, so worlds land exactly where you tap and orbits keep their true shape as you drag; the 3D tilt comes back when you press *Done*. Icons are drawn a few milliseconds at a time in idle moments, so the game never stutters while they are made. Pick one and tap anywhere (models: on the ground or the sea). It appears there standing still (no orbit is set for you) and time pauses while the creation panel is open. See *Building worlds* below |
| 🌐 (left, mid-height) | World editor for the selected world or star: name and colour, upload a picture as its surface map, atmosphere pressure and glow colour, clouds, oceans, mountains and craters, rings, day length and axial tilt, flattening, star temperature |
| Sliders (right, mid-height) | A drop-down list of the same edits, plus *Alter planet* and *Orbit helper* |
| **Astronaut** | Land on any world, go back to the astronaut, switch engine |
| **View** | 3D tilt, labels, orbit lines, impact sounds and *Light mode*. Light mode draws at 1.25 pixels per point (instead of up to 2) and 30 frames a second: it leaves the phone memory and GPU to spare, for a screen recorder for example, and is kept for next time |
| **Menu** | Three save slots, autosave, export and import of `.json` files, reset |

## 3D models

Create's tray also holds 24 low-poly 3D models: vehicles, spacecraft, buildings, nature and objects.
They were baked from the procedural models of the author's own *Globe Playground*, keeping their
colours and metal and roughness, with the Rainbow Rift's shifting colours and the Stellar Core's
churning plasma.

- **Placing:** pick one, then tap the ground or the sea near a world's surface. A model is placed at
  its real size, for example a 4.8 m car, a 9 m house or a 60 m research ship. When the view is too
  wide to see it, the model is enlarged evenly instead.
- **In space:** tap above a world's air (on an airless world, a little above its ground, or
  anywhere near a gas giant or a star) and the model is put on a circular orbit around what pulls
  hardest there; a toast says how long one turn takes. It then flies under the real gravity of
  every body, like a world does, with its own fine steps. Drag it and let go to throw it: it
  keeps a circular orbit plus your flick. Thrown up off a surface, a model that climbs above the air
  is handed over to space with its true speed (the ground's spin included); one that comes back
  down into the air is handed back to the ground physics and falls. Falling into a gas giant or a
  star, it burns up and is crushed (or vaporized); a stellar core at least half the size of the
  star or giant it touches is not: it goes critical right there. Each step in space is kept short
  enough that even a very fast model can't skip through a world between two steps. Saves keep
  models in space.
- **Physics:** a model falls and lands, tipping with the slope under its footprint. In the sea it
  floats or sinks by its density: houses, trees and ships float, while rocks and lighthouses go
  down. Cars, houses, capsules and other hollow things slowly fill with water and sink. Waves rock
  what floats, and a model hitting the water makes a splash. Models bump into each other: they push
  apart and trade momentum. A model flying under time warp is still stepped finely, so it lands
  and hits exactly as it would at 1×. In air a flying model feels quadratic drag (Cd ≈ 1) on its
  side or underside, and above about 400 m/s it heats like a meteor (toward the stagnation
  temperature v²/2cp), so a rock thrown in hard glows and can catch fire on the way down.
- **Hitting the ground** works as in *Globe Playground*. A real hit is one faster than about 0.6 × the
  model's size per second. It bounces back 35 %, keeps 80 % of its sideways speed and 70 % of its
  spin. On the ground friction slows it (×e^(−3.5 t)), its spin dies away (×e^(−2.5 t)) and it
  settles upright on its base.
  The impact uses the model's real mass: its own density and volume (as a ball of the same volume,
  for the crater sums), E = ½mv². So a granite boulder hits harder than a balloon of the same size.
  - *Gentle* (under 10 kg of TNT): a thud and a small puff of dust sized to its speed.
  - *Harder*: a crater is dug into the ground. Its size comes from the pi-scaling of Collins, Melosh
    and Marcus (2005): diameter 1.25 D_tc, and the depth from rim to floor is a fifth of that, with a
    raised rim. Craters are kept with the world in saves.
  - The dust cloud depends on the air. In thick air it billows and lingers; in thin air it is thrown
    far; with no air it flies in silent ballistic arcs. Rocks are thrown out and fall back.
  - From 42 GJ glowing cracks spread into the rock.
  - From 420 GJ there is also a fireball and a shock ring. Above 10 t of TNT the screen flashes.
  - Sound: see *Sound* below. *View → Impact sounds* turns it off.
- **Damage** (Globe Playground's model damage). Any impact over 1 t of TNT sends out a
  shockwave. Its overpressure follows Kinney and Graham, scaled for the world's air: there is none
  on airless worlds, and it is stronger in thick air. The shock is played six times faster than
  real. Models within the crater, or under its flying ejecta, take those hits instead, and a
  fireball's heat flash scorches first. A model's strength is 34 kPa, that of a wood-frame building.
  - Each hit scratches, scorches, cracks, dents and blows holes in a model. You see it on the model,
    and it rocks or hops. Hits add up.
  - A model shatters when one hit is four times what it can take, or when it has taken all it can.
    It is cut along its own triangles into up to about 120 pieces, more of them on the side the
    blast came from. The blast wind throws them out (weakly in still air, hard near a crater).
  - The pieces fly with air drag, glowing and trailing fire and smoke when hot and fast. They
    bounce, crash and come to rest. In the sea they float, or sink and are gone.
  - The thrown model takes the blast too, so a hard enough throw breaks it.
- **Heat and fire** (Globe Playground's burn model). Each model has a temperature, a skin and a body.
  - Heat comes from a star, from fragments and from its own flames.
  - Air cools it, more so when it moves. Water quenches it. With no air it cools only by glowing,
    slowly. Big things heat and cool slowly.
  - On Earth (oxygen) a hot model catches fire while it has fuel. It pours out flames, smoke and
    embers.
  - The skin chars and burns off for good, then the body is ablated. A model that burns right
    through is gone, in a last puff of ash. A hot model glows dull red to yellow and has a halo.
- **Stellar Core** (Globe Playground's critical star). Throw it at the ground faster than about
  0.6 × its size per second and it is destroyed and goes critical where it hit.
  - Its size slider goes up to the Sun's own diameter (1.39 million km); other models stop at 200 km.
  - It is drawn as a sphere of 81,920 triangles whose surface boils: the vertices heave with three
    octaves of noise, and the plasma shows two scales of granulation (cells and the dark lanes
    between them), dark spots and limb darkening.
  - A core as big as a world cooks it, even before it goes critical. The world's crust cracks into
    plates with glowing seams, then melts into a sea of magma that boils with convection cells,
    from deep red to white-hot, with a red haze round it. On the ground the land glows and magma
    bursts up. The heat rises in seconds and fades over about a minute once the star is gone.
    The cracks, seams and magma vents are pinned to the ground itself (over scales from 8 m to
    500 km that fade in as you zoom), so they slide with the land when you pan or zoom.
  - Red-hot ground heats what is on it: models standing on it (or just above) cook from below,
    char and, on Earth, catch fire; the astronaut's *Temp* reads the glowing ground and the air
    over it (up to about 1,900 K).
  - A world that ends up wholly inside the star boils away after a moment (faster the more the
    star dwarfs it), in a burst of glowing vapour. If that was the star's own world, the star
    floats free where the world was and falls on under real gravity (leapfrog steps, with every
    body where it was at that moment). A core that goes critical in space does the same.
  - A star bigger than another star it touches eats it, slowly: the smaller star loses mass and
    shrinks with it (radius ∝ mass^⅓, so the worlds round it loosen their orbits) while its
    plasma streams off the side facing the core. Up to 8 % of its mass goes each second, faster
    the deeper the overlap and the bigger the core; it is gone in a minute or two. A star as big
    as the core or bigger is left alone.
  - Over 24 s it swells to 150 times its size into a churning ball of plasma, with soft glowing shells and a
    corona. It boils the ground away into a growing pit, or boils a hollow into the sea with steam at
    the rim. Water can't stand in walls: the sea sags into a smooth bowl 1.5 times the boiled zone
    across, about 0.8 of the star's radius deep, its surface heaving and churned to foam, with a low
    swell of displaced water round it. Only where the bowl reaches the sea bed (shallow water) does
    the bed lie dry. It looks the same at every zoom, and its glow lies on the water in the bowl.
    A glowing disc spreads on the ground, and 18 glowing fragments are flung out.
  - It holds for 9 s, pulsing: it breathes in and out by 4 % (a fast rise, a slow fall, every
    2.4 s), and each time it swells out it throws off its outer layers as a thin, ragged shell of
    glowing gas, knotted and filamentary, that spreads out, thickens, reddens and fades. Then it
    collapses over 14 s with a shock ring racing out. A white flash ends it.
  - Bigger cores take longer. The swell is stretched by 1 + 0.5 log10(radius in m), the hold and
    collapse by 1 + 0.2 log10(radius in m): a 2 m core keeps the times above, a world-sized one
    swells for about 1¾ minutes and a Sun-sized one for over 2.
  - Anything near is heated by its radiance and by pulsing plasma jets aimed at it. It chars and
    catches fire on Earth. Engulfed, it is drawn inward, stripped into a stream of plasma and
    burned away.
  - The star is a gas: whatever touches its skin dents it, and the dent rings out like a bubble.
    Close to it or inside it, the whole view glows orange.
- **Sound.** Everything is synthesised live from noise and oscillators; nothing is recorded.
  - An impact is layered as the real thing is: the sharp crack of the first shock, the thump of
    the hit (a falling, slightly overdriven tone), a rumble of ground and air (lowpassed brown
    noise, with a second rolling swell for big ones) and debris pattering back down (dozens of tiny
    filtered clicks scattered over up to two seconds).
  - A splash has the slap of the surface, the "plop" of the air pocket ringing at its Minnaert
    pitch, the hiss of the spray, the wash of water falling back and droplets.
  - Distance takes the highs out (a lowpass that closes the further and smaller it is on screen).
    With air, big sounds echo off the land (a generated outdoor reverb). With no air you only feel
    a muffled thud through the ground; under water everything is a dull knock.
  - A stellar core going critical gives a deep whump that swells into a turbulent roar with plasma
    crackle and a throbbing sub-bass, louder the bigger and closer it is; a core as big as a world
    roars too. A world boiling away is a slow, rolling detonation with a fading hiss of vapour.
  - A compressor keeps the loudest moments from clipping.
  - Resting, the core has a flickering corona and slowly turning prominence loops.
- **Rainbow Rift** (Globe Playground's rift cube). The cube always turns. Throw it at the ground
  faster than 6 × its size per second (and √(8 g L)) and a rift opens.
  - For 3.2 s the cube rises and spins up to a glowing blur. A rainbow portal opens under it and
    pulls in, in a spiral, the models smaller than the cube. Ones about its size are tugged and let
    go, and bigger ones are left alone. A wind vortex whirls dust and pushes the rest round.
  - A pillar of light bursts into the sky, where a storm portal opens (30 km up and 100 km across on
    Earth) with a flaring rim and a spinning ring of gas.
  - For 11 s rainbow beams arc out up to 45 km, and chain from where they land, faster and faster.
  - For 30 s burning debris rains from the portal and starts fires where it lands, and lightning
    strikes. What stands under it chars and burns.
  - At the end the swallowed models are put back. The cube goes off in a blinding flash with a
    ring: a crater, a scorched patch of ground (it fades after 5 minutes) and charred, glowing
    models around it.
- **Meteor showers.** A rock or crystal hitting the ground at 200 m/s or more (with over 1 t of TNT),
  anything hitting at meteor speed (1.5 km/s and up), or a small world crashing into a bigger one
  with solid ground, blasts a cloud of rock out of the crater: from about 10 000 pieces for a thrown
  boulder to 200 000 for an asteroid. Every piece is followed on its own path.
  - Launch follows crater-ejecta scaling (Housen and Holsapple). The slowest pieces leave the rim
    at about √(g·Rc) and the fastest leave from near the middle at up to 0.6 of the impact speed. The
    mass falls off as v^(−3μ), μ = 0.55, and they fly out at about 45° (fast jets flatter) in a cone
    curtain. The fastest part of a km/s impact is shock-melted: glowing pieces and millimetre
    droplets.
  - In flight: the world's 1/r² gravity, so the fastest go round the world or escape. Each piece has
    air drag (Cd ≈ 1, rock 2600 kg/m³). A crater more than two scale heights wide blows a hole in the
    air that the fast ejecta leave through.
  - Coming back in, a piece heats toward the lower of its radiative balance, (ρv³/k)^¼, and the
    stagnation temperature. It glows dull red to white, and above 1700 K it ablates (8 MJ/kg). Small
    pieces burn up as meteors. In vacuum they only cool, so on the Moon nothing glows on the way
    down.
  - On landing, each piece carries its share of the ejected mass. What comes down is added up per
    m² of ground, spread round the ring it falls on, which focuses again on the far side of the
    world. That rain of rock and heat:
    - scorches the ground and lights fires where there is oxygen;
    - digs secondary craters for big chunks;
    - batters, heats, chars and shatters the models it falls on, and can knock down or kill the
      astronaut.
  - Hot pieces are drawn as glowing streaks the colour of their temperature, and cold rock as dark
    dashes, all of them in flight (WebGL). On a slow phone big showers get fewer pieces, and a
    flying one is thinned without changing the mass that comes down.
  - Under fast time warp a shower plays out at up to 20 s of game time per frame.
- **Light:** each model is lit by that world's sun and sky, and goes dark at night.
- **Moving:** press a model and drag it anywhere, even under water. Let go to drop it, or flick to
  throw it at your finger's speed (capped so a wild flick stays sane). It then flies, falls, lands
  or splashes down.
- **Menu:** tap a model without dragging to open a small menu over it with a *Size* slider. It is a
  re-centring (relative) slider: each time the menu opens, the thumb starts in the middle at the
  model's size now, with 100× smaller at the left end and 100× bigger at the right. Slide to the
  end, close the menu, tap the model again, and you can keep going. A model can be anything from
  1 cm to 200 km long; the label shows how many times its real size it is. Neither dragging nor
  the menu moves the camera. Models are kept in saves.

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
  Around every star the helper also draws its **habitable zone** (green band; Kopparapu et al. 2013,
  from the star's luminosity and temperature: 0.95–1.68 AU for the Sun, far closer in for a red dwarf),
  and a small badge at the top left shows the world's mean temperature, live as you drag it, with
  *Habitable zone* / *Too hot* / *Too cold* and whether water there would be frozen, liquid or boiling
  under the air it has.
- **Dragging planets**: in build mode, select a planet and drag it. Its moons come with it, time pauses,
  and the orbit it will get is drawn live. Let go and it is put in orbit around whatever it was dropped
  beside. Its temperatures follow its new distance from the star.
- **Alter planet / star**: the same panel for a world that already exists. Changes show live; *Cancel*
  puts everything back.
  The view can be pinched and zoomed with the world editor or this panel open, and *Adjust position*
  moves even a world on a locked orbit (it is let go while you move it and locked again on *Apply*).
- **Upload a picture** (world editor → *Upload texture*): a world map picture (twice as wide as tall)
  wraps round the globe, and the world is set up to suit what it shows. Pixels are read the way Globe
  Playground reads a map (blue beating red and green by 5 % is sea; bright grey is ice; the rest is land,
  sorted into plants, desert, lava and bare rock). Seas and plants give oceans, air, clouds and weather
  with few craters; mostly ice, a cold thin air; red desert, a thin Mars-like air; glowing lava, fresh
  ground; grey rock, no air and many craters. For worlds that should be warm or cold the air's greenhouse
  is tuned so the world is as warm as it looks at its distance from its star, and the editor says what
  it set and the temperature (and, if its seas would freeze or boil there, to move it into the habitable
  zone).
- **Generate from picture**: after uploading, this makes a generated version of the picture: its
  continents, seas and heights (land height from brightness, sea depth from how dark the blue is) with
  generated mountains, fractal coasts, shading and the picture's colours on top. The ground you walk on
  has the same coastline. It is saved with the world; *Random surface* goes back to a fully generated one.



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
| `src/world/habitable.js` | Star luminosity, habitable zone, temperature at a point |
| `src/world/picture.js` | Reading an uploaded map: conditions to match it and the land reference for *Generate from picture* |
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
