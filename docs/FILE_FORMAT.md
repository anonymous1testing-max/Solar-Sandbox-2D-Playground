# The `.solarbox` contraption format (version 1)

The `.solarbox` format is the file format of Solar Sandbox 2D, designed by WPCons-fan for this game. One file holds one contraption: its parts, its connectors and some information about it. It is plain UTF-8 JSON, so files are human-readable, diff well in version control and can be pasted as text (the game's **Paste** import accepts the same JSON).

* Extension: `.solarbox`
* Media type when shared: `application/json`
* Reference implementation: `src/io/format.js` (`serialize`, `parse`, `migrate`)

## Conventions

* Units are **meters** for lengths and positions, **radians** for angles, **N** for thrust, **N·m** for torque and **rad/s** for motor speed.
* The world's **y axis points up**, and positive angles turn counter-clockwise.
* `id`s are positive integers, unique within the file. The game numbers parts and connectors from one shared counter, but readers only need part ids to be unique; connector ids are reassigned on load.

## Top level

```json
{
  "format": "solar-sandbox-contraption",
  "version": 1,
  "meta": { ... },
  "parts": [ ... ],
  "joints": [ ... ]
}
```

| Key | Required | Meaning |
|---|---|---|
| `format` | yes | Always `"solar-sandbox-contraption"`. Identifies the file. |
| `version` | yes | Format version, currently `1`. If missing, version 1 is assumed (with a warning). |
| `meta` | no | Information about the contraption (below). |
| `parts` | yes | Array of parts. |
| `joints` | no | Array of connectors. |

### `meta`

| Key | Type | Meaning |
|---|---|---|
| `name` | string ≤ 80 | Display name. |
| `author` | string ≤ 80 | Who built it. |
| `description` | string ≤ 400 | Free text. |
| `environment` | string | World to open it in: `meadow`, `canyon`, `moon`, `mars`, `orbit` or `workshop`. |
| `challenge` | string, optional | Challenge it was built for, e.g. `mind-the-gap`. |
| `created`, `modified` | ISO 8601 string | Timestamps. |
| `app` | string | The app and version that wrote the file, e.g. `"Solar Sandbox 2D 0.1.0"`. |

## Parts

Every part has these keys:

| Key | Type | Meaning |
|---|---|---|
| `id` | integer | Referenced by connectors. |
| `type` | string | `beam`, `block`, `wedge`, `wheel`, `ball` or `thruster`. |
| `x`, `y` | number | Center position in the world. |
| `angle` | number | Rotation in radians. |
| `material` | string | `wood`, `steel`, `rubber`, `foam`, `ice` or `glass`. |
| `fixed` | boolean | Static: does not move during a test. |
| `selfCollide` | boolean | Collides with the player's other self-colliding parts (normally a player's parts pass through each other). |

Type-specific keys (values are clamped to these ranges on load):

| Type | Keys |
|---|---|
| `beam` | `w` length 0.2–16, `h` thickness 0.08–1.2 |
| `block` | `w` 0.2–10, `h` 0.2–10 |
| `wedge` | `w` 0.2–10, `h` 0.2–10, `flip` (boolean, mirrors the slope) |
| `wheel` | `r` radius 0.1–4 |
| `ball` | `r` radius 0.08–4 |
| `thruster` | `w` 0.2–1.5, `h` 0.3–2.5, `power` thrust 0–2000 N, `channel` (`"always"`, `"1"`–`"4"`). It pushes along its local +y axis, so its flame comes out of the −y end. |

## Connectors (`joints`)

| Key | Type | Meaning |
|---|---|---|
| `id` | integer | Connector id. |
| `type` | string | `hinge`, `motor`, `weld` (shown as "Bolt"), `axle` (shown as "Shock axle"), `rope` or `spring`. |
| `a`, `b` | integer or `null` | The two connected part ids. `null` means the fixed background ("pinned to the world"). |
| `pa` | `{x, y}` | Anchor point on `a`, **in `a`'s local frame** (relative to its center, before its rotation). If `a` is `null`, the point is in world coordinates. |
| `pb` | `{x, y}` | Rope and spring only: the second end, in `b`'s local frame, or world coordinates if `b` is `null`. |

Storing anchors in the part's local frame means a connector stays attached at the same spot on the part however the part was moved or rotated.

**One-point connectors** (hinge, motor, bolt, axle) join `a` and `b` at the single point `pa`. `a` must be a part; `b` may be `null`. For `motor` and `axle`, `b` is the **rotor** (the wheel or arm that is driven) and `a` is the frame it is mounted on. If `b` is `null`, `a` itself turns against the background. A reader that finds a one-point connector with `a: null` swaps it onto `b`.

Type-specific keys:

| Type | Keys |
|---|---|
| `hinge` | `unbreakable` |
| `motor` | `speed` 0–40, `torque` 0–4000, `channel`, `reverse` (boolean), `idle` (`"hold"` brakes when the control is released, `"free"` coasts), `unbreakable` |
| `weld` | `rigid`: `true` merges the two parts into one solid body that never breaks; `false` is a breakable bolt |
| `axle` | `frequency` spring stiffness 0.5–15 Hz, `damping` 0–1.5, `axis` suspension direction in radians in `a`'s frame (default π/2, "up" from the chassis), plus all the motor keys |
| `rope` | `length` maximum length 0.1–60, `unbreakable` |
| `spring` | `length` rest length 0.1–30, `frequency` 0.2–20 Hz, `damping` 0–1.5, `unbreakable` |

`channel` is `"always"` or `"1"`–`"4"`: which on-screen control drives the motor or thruster during a test.

## Example

A beam with a motorized wheel and a ball hanging from a rope:

```json
{
 "format": "solar-sandbox-contraption",
 "version": 1,
 "meta": {
  "name": "Tiny cart",
  "author": "WPCons-fan",
  "description": "",
  "environment": "meadow",
  "created": "2026-12-07T23:10:03.189Z",
  "modified": "2026-12-07T23:10:03.189Z",
  "app": "Solar Sandbox 2D 0.1.0"
 },
 "parts": [
  { "id": 1, "type": "beam", "x": 0, "y": 1, "angle": 0, "fixed": false, "selfCollide": false, "w": 3, "h": 0.2, "material": "wood" },
  { "id": 2, "type": "wheel", "x": 1.2, "y": 0.5, "angle": 0, "fixed": false, "selfCollide": false, "r": 0.5, "material": "rubber" },
  { "id": 4, "type": "ball", "x": -1, "y": 3, "angle": 0, "fixed": false, "selfCollide": false, "r": 0.3, "material": "steel" }
 ],
 "joints": [
  { "id": 3, "type": "motor", "a": 1, "b": 2, "speed": 8, "torque": 120, "channel": "1", "reverse": false, "idle": "hold", "unbreakable": false, "pa": { "x": 1.2, "y": -0.5 } },
  { "id": 5, "type": "rope", "a": 1, "b": 4, "length": 2, "pa": { "x": -1, "y": 0 }, "pb": { "x": 0, "y": 0 } }
 ]
}
```

The motor's `pa` is `(1.2, -0.5)` in the beam's frame, which is the world point `(1.2, 0.5)`: the wheel's center.

## Reading rules

Readers are lenient with damaged files and strict about safety:

* Files over 5 MB, or with more than 2000 parts or 4000 connectors, are rejected.
* Non-JSON input, a missing or wrong `format`, or a missing `parts` array is an error.
* A part with an unknown `type` or a non-numeric position is skipped with a warning. A connector that names a missing part, connects a part to itself, connects the background to itself, or lacks its anchor points is skipped with a warning.
* Numeric properties are clamped to the ranges above. Unknown keys are ignored. Text is stripped of control characters and truncated.
* Part ids are remapped on load, so files can be merged and edited by hand safely.

## Versioning

`version` increases only when old readers could misread a new file. Adding an optional key does not change the version: old readers ignore it. Readers migrate older versions step by step in `migrate()`. A file from a newer version is still loaded where possible, with a warning that some features may be missing.
