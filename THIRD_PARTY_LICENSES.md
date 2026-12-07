# Third-party software

Solar Sandbox 2D is created by WPCons-fan. Its source code, procedural graphics and synthesized sound effects are original to this project. It uses the third-party software listed below, all under permissive open-source licenses.

## Shipped in the game

### planck.js 1.5.1

* Purpose: 2D rigid-body physics (a JavaScript port of the Box2D engine). Bundled into `dist/index.html`.
* Source: https://github.com/piqnt/planck.js
* License: MIT. The notice below is also embedded at the top of the standalone build's script.

```
The MIT License
Copyright (c) Erin Catto, Ali Shakiba

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Development only (not shipped)

These are installed by `npm install` to build and test the game. None of their code is part of `dist/index.html`.

| Package | Version | License | Role |
|---|---|---|---|
| [esbuild](https://github.com/evanw/esbuild) | 0.28.2 | MIT, Copyright (c) 2020 Evan Wallace | Bundles `src/` into the single-file build. |
| [stage-js](https://github.com/piqnt/stage.js) | 1.0.1 | MIT | Installed as a dependency of planck.js for its optional testbed; not imported by the game and not bundled. |
| [Playwright](https://playwright.dev) + Chromium | as installed on the test machine | Apache-2.0 (Playwright); BSD-style (Chromium) | Runs the end-to-end tests in `tests/e2e/`; not a project dependency. |

## Assets

There are no third-party images, fonts, sounds or music. All visuals are drawn with the Canvas 2D API in `src/render/`, the favicon is an inline SVG drawn for this project, sound effects are synthesized at runtime with the Web Audio API in `src/audio/sfx.js`, and the UI uses the device's system font.
