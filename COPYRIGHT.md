---
---

# Copyright and license info

This repository (`lastnpcalex.agency`) uses separate licenses for original website code, creative worldbuilding/prose, and upstream third-party dependencies.

## 1. Website Code & Tooling (`MIT-0`)

Original software, HTML/CSS/JavaScript, GLSL modifications, Cloudflare Worker code, and tooling authored by **A.N. Alex (`lastnpcalex`)** are licensed under the **MIT No Attribution (`MIT-0`)** license. See [LICENSE](LICENSE).

## 2. Worldbuilding, Fiction & Site Prose (`CC BY 4.0`)

All original creative and worldbuilding material in this repository and on `lastnpcalex.agency` — including EXU maps, star & K-Tube network data (`js/galaxy-data.js`, `js/transit-map.js`), the Ya Ke System Atlas & reference artwork (`js/yake-data.js`, `img/yake/`), spacecraft & CHOMP schematics/models (`js/ship-catalog.js`, `maps/ships/`, `models/chomp/`), Xeno Rock ecology & lore (`js/xeno-*.js`), speculative µFiction (`futures/`), and website transmissions/essays (`author/`, `maps/`, `ams/` posts) — is licensed under **[Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)**. See [LICENSE-CONTENT](LICENSE-CONTENT).

- **Attribution:** Credit **A.N. Alex (lastnpcalex.agency)**, link to the CC BY 4.0 license, and indicate if changes were made.
- **Book rights excluded:** Full-book publication and commercial rights to the novel *A Mote in Shadow* are excluded and remain reserved by the author.

## 3. Upstream & Third-Party Licenses

 * [dat.GUI](http://code.google.com/p/dat-gui) (`js-libs/dat.gui.min.js`) licensed under the [Apache License, Version 2.0](http://www.apache.org/licenses/LICENSE-2.0)
 * Other JavaScript libraries in `js-libs/` (plus `js/chomp-three.js` and `surfaces/ising2/js/`) are licensed under the [MIT license](https://tldrlegal.com/license/mit-license):
   - [jQuery](https://jquery.org)
   - [three.js](https://threejs.org) + components `Detector.js`, `OrbitControls.js`, and post-processing passes
   - [stats.js](https://github.com/mrdoob/stats.js)
   - [mustache.js](https://github.com/janl/mustache.js)
   - [ShaderLoader.js](https://github.com/codecruzer/webgl-shader-loader-js)
 * Self-hosted vendor libraries in `js/vendor/` retain their original licenses:
   - [Marked](https://marked.js.org) (`js/vendor/marked-LICENSE`): MIT License
   - [DOMPurify](https://github.com/cure53/DOMPurify) (`js/vendor/purify-LICENSE`): Apache License 2.0
   - [Turndown](https://github.com/mixmark-io/turndown) (`js/vendor/turndown-LICENSE`): MIT License
   - [MathJax](https://www.mathjax.org/) (`js/vendor/mathjax-3.2.2/LICENSE`): Apache License 2.0
 * Bundled fonts (`neon/fonts/Teko.ttf` and `tests/fixtures/fonts/`) are licensed under the SIL Open Font License 1.1.
 * The Milky Way image `img/milkyway.jpg` is from [Stellarium](http://www.stellarium.org/wiki/index.php/Textures) and "based on Nick Risinger's [Photopic Sky Survey](http://skysurvey.org/) image under [CC-BY-NC 2.0](http://creativecommons.org/licenses/by-nc/2.0/)."
 * Upstream black-hole raytracer files from https://github.com/oseiskar/black-hole (`bh.html`, base `raytracer.glsl`, `three-js-monkey-patch.js`, and original viewer code) remain licensed under the MIT license:

       Copyright (c) 2015 Otto Seiskari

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
