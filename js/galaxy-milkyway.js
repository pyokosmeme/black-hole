/**
 * Photorealistic 3D Barred-Spiral Milky Way Renderer (Three.js r73 / WebGL1).
 *
 * Implements:
 *  - Shared analytical morphology (`sampleGalaxyMacro`) for 0 deg phase drift
 *    between volumetric slab, 3D particle cloud, and galactocentric landmarks:
 *      2 dominant primary arms anchored tangentially to pointed almond bar cusps,
 *      2 softer broken secondary arms, lifted slate-periwinkle exponential disk,
 *      fixed-sign concave dust shock, beaded H-II shock zones, & Orion Spur
 *  - Two fast 512x512 power-of-two DataTextures:
 *      uNoiseTex: seamless periodic Perlin FBM + ridged multifractal + Worley + grain
 *      uFieldTex: analytical spiral/OB/dust/H-II macro field
 *  - Single-pass 6-step jittered volumetric ray-slab shader with integrated 3D
 *    triaxial bar/bulge, Beer-Lambert dust reddening, ACES filmic tone mapping,
 *    and premultiplied alpha-preserving CustomBlending
 *  - 18,500-point 2x2 Sprite Atlas particle cloud (diffraction stars, OB clusters,
 *    rotated wispy H-II nebulae, bulge puffs) with far-side midplane extinction
 *  - Toggleable kLY astrolabe overlay & Orion Spur progressive beacon
 */
(function (global) {
  'use strict';

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function wrapPi(a) {
    a = (a + Math.PI) % (Math.PI * 2);
    if (a < 0) a += Math.PI * 2;
    return a - Math.PI;
  }

  function hashInt2(ix, iy, seed) {
    let n = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  // Tileable 2D periodic gradient Perlin noise in [0, 1] with exact period `per`
  function periodicPerlin(u, v, per, seed) {
    const x = u * per;
    const y = v * per;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;

    const ix0 = ((xi % per) + per) % per;
    const iy0 = ((yi % per) + per) % per;
    const ix1 = (ix0 + 1) % per;
    const iy1 = (iy0 + 1) % per;

    function gradDot(gx, gy, dx, dy) {
      const ang = hashInt2(gx, gy, seed) * Math.PI * 2;
      return Math.cos(ang) * dx + Math.sin(ang) * dy;
    }

    const ux = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const uy = yf * yf * yf * (yf * (yf * 6 - 15) + 10);

    const n00 = gradDot(ix0, iy0, xf, yf);
    const n10 = gradDot(ix1, iy0, xf - 1, yf);
    const n01 = gradDot(ix0, iy1, xf, yf - 1);
    const n11 = gradDot(ix1, iy1, xf - 1, yf - 1);

    const nx0 = n00 + (n10 - n00) * ux;
    const nx1 = n01 + (n11 - n01) * ux;
    return clamp(0.5 + 0.72 * (nx0 + (nx1 - nx0) * uy), 0, 1);
  }

  function periodicFbm(u, v, basePer, octaves, seed) {
    let val = 0;
    let amp = 0.5;
    let norm = 0;
    let p = basePer;
    for (let i = 0; i < octaves; i++) {
      val += amp * periodicPerlin(u, v, p, seed + i * 97);
      norm += amp;
      amp *= 0.5;
      p *= 2;
    }
    return val / norm;
  }

  function periodicRidged(u, v, basePer, octaves, seed) {
    let val = 0;
    let amp = 0.55;
    let norm = 0;
    let p = basePer;
    for (let i = 0; i < octaves; i++) {
      const n = periodicPerlin(u, v, p, seed + i * 131);
      const ridge = 1.0 - Math.abs(2.0 * n - 1.0);
      val += amp * (ridge * ridge);
      norm += amp;
      amp *= 0.5;
      p *= 2;
    }
    return clamp(Math.pow(val / norm, 1.35), 0, 1);
  }

  function periodicWorley(u, v, cells, seed) {
    const x = u * cells;
    const y = v * cells;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let minD2 = 9.0;

    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const cx = ((xi + ox) % cells + cells) % cells;
        const cy = ((yi + oy) % cells + cells) % cells;
        const fx = (xi + ox) + hashInt2(cx, cy, seed);
        const fy = (yi + oy) + hashInt2(cx, cy, seed + 53);
        const dx = x - fx;
        const dy = y - fy;
        const d2 = dx * dx + dy * dy;
        if (d2 < minD2) minD2 = d2;
      }
    }
    return clamp(1.0 - Math.sqrt(minD2), 0, 1);
  }

  function create(T, mwConfig) {
    const MW = mwConfig || {
      radiusLy: 52000,
      solXyzMw: [1500, 65, 26560],
      barHalfLenLy: 13500,
      barAngleRad: 0.49,
      unitsPerKLy: 10
    };

    const unitsPerLy = (MW.unitsPerKLy || 10) / 1000; // 0.01 units / LY -> 52 kLY = 520 units
    const diskWorldRadius = (MW.radiusLy || 52000) * unitsPerLy; // 520
    const planeSize = diskWorldRadius * 2.30; // 1196
    const halfWorldR = planeSize * 0.5; // 598
    const barAngle = MW.barAngleRad || 0.49;
    const barLenNorm = (MW.barHalfLenLy || 13500) / (MW.radiusLy || 52000); // ~0.2596
    const solMw = [
      (MW.solXyzMw[0] || 1500) * unitsPerLy,
      (MW.solXyzMw[1] || 65) * unitsPerLy,
      (MW.solXyzMw[2] || 26560) * unitsPerLy
    ];
    const solR_norm = Math.hypot(MW.solXyzMw[0], MW.solXyzMw[2]) / (MW.radiusLy || 52000);
    const solTheta = Math.atan2(MW.solXyzMw[2], MW.solXyzMw[0]);

    // Shared analytical arm geometry matching NASA/JPL-Caltech R. Hurt Milky Way:
    //  - Two dominant primary arms anchored tangentially to pointed bar tips
    //  - Two softer broken secondary arms
    //  - Fixed sign: logR grows outward -> dTheta > 0 is INNER / CONCAVE side!
    const PITCH_K = 0.275;
    const ARM_ANCHOR_R = 0.255;
    const ARM_DEFS = [
      { id: 'perseus',     phase: barAngle,                  weight: 1.00, width: 0.34, primary: true,  name: 'PERSEUS ARM',            rLabel: 318, color: '#8ad8ff' },
      { id: 'sagittarius', phase: barAngle + Math.PI,        weight: 1.00, width: 0.34, primary: true,  name: 'SAGITTARIUS-CARINA ARM', rLabel: 306, color: '#ffc88a' },
      { id: 'scutum',      phase: barAngle + Math.PI * 0.52, weight: 0.56, width: 0.27, primary: false, name: 'SCUTUM-CENTAURUS ARM', rLabel: 266, color: '#9ee8ff' },
      { id: 'norma',       phase: barAngle + Math.PI * 1.52, weight: 0.56, width: 0.27, primary: false, name: 'NORMA-OUTER ARM',      rLabel: 344, color: '#b4a8ff' }
    ];

    function sampleGalaxyMacro(nx, nz) {
      const r = Math.hypot(nx, nz);
      if (r > 1.14) return null;

      const theta = Math.atan2(nz, nx);
      const ca = Math.cos(-barAngle), sa = Math.sin(-barAngle);
      const bx = nx * ca - nz * sa;
      const bz = nx * sa + nz * ca;

      // Smooth pointed almond bar (no circular moat ring cutting the bar!)
      const bxN = bx / (barLenNorm * 1.06);
      const taper = Math.max(0.28, 1.0 - 0.52 * clamp(bxN * bxN, 0, 1));
      const barD = Math.hypot(bxN, bz / (barLenNorm * 0.37 * taper));
      const barCore = Math.exp(-Math.pow(barD, 1.75) * 1.55);

      const outerFade = 1.0 - smoothstep(0.68, 1.06, r);
      const diffuseDisk = Math.exp(-r * 2.05) * outerFade;

      let armLight = 0;
      let obRidge = 0;
      let dustLane = 0;
      let hiiKnot = 0;

      const armReveal = smoothstep(0.18, 0.31, r);
      const safeR = Math.max(0.22, r);
      const logR = Math.log(safeR / ARM_ANCHOR_R);

      for (let i = 0; i < ARM_DEFS.length; i++) {
        const arm = ARM_DEFS[i];
        const targetTheta = arm.phase + logR / PITCH_K;
        // +dTheta = INNER / CONCAVE arm edge; -dTheta = OUTER / CONVEX edge
        const dTheta = wrapPi(theta - targetTheta);
        const effWidth = arm.width * (0.80 + 0.44 * r);

        const profile = Math.exp(-(dTheta * dTheta) / (effWidth * effWidth));
        armLight = Math.max(armLight, profile * arm.weight * armReveal * outerFade);

        // OB young-star crest just outside shock boundary
        const dOb = dTheta + effWidth * 0.06;
        const obProf = Math.exp(-(dOb * dOb) / Math.pow(effWidth * 0.36, 2));
        obRidge += obProf * arm.weight * armReveal * outerFade;

        // FIXED SIGN: inner/concave shock dust lane (peaks at +dTheta!)
        const dDust = dTheta - effWidth * 0.21;
        const dustShock = Math.exp(-(dDust * dDust) / Math.pow(effWidth * 0.20, 2));
        const spurFeather = Math.exp(-(dTheta * dTheta) / Math.pow(effWidth * 0.58, 2)) * 0.46;
        const armDustMask = smoothstep(0.19, 0.33, r) * (1.0 - smoothstep(0.76, 0.98, r));
        dustLane = Math.max(dustLane, (dustShock + spurFeather) * arm.weight * armDustMask);

        // H-II ionization pockets hugging inner shock interface & bar-end cusps
        const dHii = dTheta - effWidth * 0.04;
        const hiiBand = Math.exp(-(dHii * dHii) / Math.pow(effWidth * 0.16, 2));
        hiiKnot = Math.max(hiiKnot, hiiBand * arm.weight * smoothstep(0.22, 0.34, r) * (1.0 - smoothstep(0.74, 0.95, r)));
      }

      // Bright star-forming knots at the two primary bar tips
      for (let tip = 0; tip < 2; tip++) {
        const tipAng = barAngle + tip * Math.PI;
        const tx = Math.cos(tipAng) * (barLenNorm * 0.96);
        const tz = Math.sin(tipAng) * (barLenNorm * 0.96);
        const dTip = Math.hypot(nx - tx, nz - tz);
        const cuspGlow = Math.exp(-(dTip * dTip) / 0.0045);
        obRidge += cuspGlow * 0.55;
        hiiKnot = Math.max(hiiKnot, cuspGlow * 0.85);
      }

      // Smooth dust filaments sweeping gently along bar edges without slicing across core
      if (r > 0.06 && r < 0.29) {
        for (let b = 0; b < 2; b++) {
          const bAng = barAngle + b * Math.PI - 0.16;
          const bDiff = wrapPi(theta - bAng);
          const barEdgeDust = Math.exp(-(bDiff * bDiff) / 0.05) * smoothstep(0.08, 0.15, r) * (1.0 - smoothstep(0.22, 0.29, r));
          dustLane = Math.max(dustLane, barEdgeDust * 0.42);
        }
      }

      // Orion Spur local arm passing right through Sol
      const orionAng = solTheta + Math.log(Math.max(0.28, r) / solR_norm) / 0.33;
      const dOrion = wrapPi(theta - orionAng);
      const orionEnv = Math.exp(-Math.pow((r - solR_norm) / 0.13, 2)) * Math.exp(-Math.pow(wrapPi(theta - solTheta) / 0.48, 2));
      const orionProf = Math.exp(-Math.pow(dOrion / 0.085, 2)) * orionEnv;
      obRidge += orionProf * 0.78;
      armLight = Math.max(armLight, orionProf * 0.68);
      dustLane = Math.max(dustLane, Math.exp(-Math.pow((dOrion - 0.032) / 0.045, 2)) * orionEnv * 0.52);
      hiiKnot = Math.max(hiiKnot, orionProf * 0.72);

      // Faint ragged outer-rim arc (right-side outer dust arm matching NASA ref)
      const outerAng = barAngle + 0.52 + Math.log(Math.max(0.45, r) / ARM_ANCHOR_R) / PITCH_K;
      const dOuter = wrapPi(theta - outerAng);
      const outerArc = Math.exp(-Math.pow((r - 0.88) / 0.075, 2)) * Math.exp(-Math.pow(dOuter / 0.20, 2));
      armLight = Math.max(armLight, outerArc * 0.42);
      obRidge += outerArc * 0.28;

      return {
        r: r,
        theta: theta,
        barCore: barCore,
        diffuseDisk: diffuseDisk,
        armLight: clamp(armLight, 0, 1.15),
        obRidge: clamp(obRidge, 0, 1.35),
        dustLane: clamp(dustLane, 0, 1.0),
        hiiKnot: clamp(hiiKnot, 0, 1.0)
      };
    }

    function buildNoiseAtlasTexture() {
      const size = 512;
      const data = new Uint8Array(size * size * 4);
      let hashSeed = 0x13579bdf;

      for (let py = 0; py < size; py++) {
        const v = py / size;
        for (let px = 0; px < size; px++) {
          const u = px / size;
          const idx = (py * size + px) * 4;

          const fbm = periodicFbm(u, v, 6, 4, 17);
          const ridge = periodicRidged(u, v, 8, 3, 211);
          const worley = clamp(periodicWorley(u, v, 14, 409) * 0.65 + periodicWorley(u, v, 28, 701) * 0.35, 0, 1);

          hashSeed = (Math.imul(hashSeed, 1664525) + 1013904223) >>> 0;
          const grain = (hashSeed >>> 24) / 255;

          data[idx]     = Math.round(clamp(fbm, 0, 1) * 255);
          data[idx + 1] = Math.round(clamp(ridge, 0, 1) * 255);
          data[idx + 2] = Math.round(clamp(worley, 0, 1) * 255);
          data[idx + 3] = Math.round(grain * 255);
        }
      }

      const tex = new T.DataTexture(data, size, size, T.RGBAFormat, T.UnsignedByteType);
      tex.flipY = false;
      tex.generateMipmaps = true;
      tex.wrapS = T.RepeatWrapping;
      tex.wrapT = T.RepeatWrapping;
      tex.magFilter = T.LinearFilter;
      tex.minFilter = T.LinearMipMapLinearFilter;
      tex.needsUpdate = true;
      return tex;
    }

    function buildMacroFieldTexture() {
      const size = 512;
      const data = new Uint8Array(size * size * 4);
      const scaleToDisk = halfWorldR / diskWorldRadius; // 598 / 520 = 1.15

      for (let py = 0; py < size; py++) {
        const nz = (((py + 0.5) / size) * 2 - 1) * scaleToDisk;
        for (let px = 0; px < size; px++) {
          const nx = (((px + 0.5) / size) * 2 - 1) * scaleToDisk;
          const idx = (py * size + px) * 4;

          const f = sampleGalaxyMacro(nx, nz);
          if (!f) {
            data[idx] = 0; data[idx + 1] = 0; data[idx + 2] = 0; data[idx + 3] = 0;
            continue;
          }

          data[idx]     = Math.round(clamp(f.armLight * 0.76 + f.diffuseDisk * 0.34, 0, 1) * 255);
          data[idx + 1] = Math.round(clamp(f.obRidge / 1.35, 0, 1) * 255);
          data[idx + 2] = Math.round(clamp(f.dustLane, 0, 1) * 255);
          data[idx + 3] = Math.round(clamp(f.hiiKnot, 0, 1) * 255);
        }
      }

      const tex = new T.DataTexture(data, size, size, T.RGBAFormat, T.UnsignedByteType);
      tex.flipY = false;
      tex.generateMipmaps = false;
      tex.wrapS = T.ClampToEdgeWrapping;
      tex.wrapT = T.ClampToEdgeWrapping;
      tex.magFilter = T.LinearFilter;
      tex.minFilter = T.LinearFilter;
      tex.needsUpdate = true;
      return tex;
    }

    function buildSpriteAtlasTexture() {
      const size = 128;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, size, size);

      function drawRadial(cx, cy, r, stops) {
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        stops.forEach(function (st) { g.addColorStop(st[0], st[1]); });
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Quadrant (0, 0): Pinpoint diffraction star (tight r^-2 halo + fine cross spikes)
      drawRadial(32, 32, 30, [
        [0.0, 'rgba(255,255,255,1.0)'],
        [0.10, 'rgba(255,255,255,0.92)'],
        [0.28, 'rgba(220,238,255,0.28)'],
        [0.62, 'rgba(180,210,255,0.05)'],
        [1.0, 'rgba(0,0,0,0.0)']
      ]);
      ctx.save();
      ctx.translate(32, 32);
      [0, Math.PI * 0.5].forEach(function (a) {
        ctx.save();
        ctx.rotate(a);
        const lg = ctx.createLinearGradient(-26, 0, 26, 0);
        lg.addColorStop(0.0, 'rgba(255,255,255,0)');
        lg.addColorStop(0.42, 'rgba(255,255,255,0.18)');
        lg.addColorStop(0.5, 'rgba(255,255,255,0.75)');
        lg.addColorStop(0.58, 'rgba(255,255,255,0.18)');
        lg.addColorStop(1.0, 'rgba(255,255,255,0)');
        ctx.fillStyle = lg;
        ctx.fillRect(-26, -0.8, 52, 1.6);
        ctx.restore();
      });
      ctx.restore();

      // Quadrant (1, 0): Asymmetric OB micro-cluster (4 tiny clustered pearls)
      [
        [96, 32, 16, 0.90],
        [86, 26, 12, 0.65],
        [105, 36, 13, 0.72],
        [92, 41, 10, 0.52]
      ].forEach(function (p) {
        drawRadial(p[0], p[1], p[2], [
          [0.0, 'rgba(255,255,255,' + p[3] + ')'],
          [0.25, 'rgba(210,235,255,' + (p[3] * 0.55) + ')'],
          [1.0, 'rgba(0,0,0,0.0)']
        ]);
      });

      // Quadrant (0, 1): Perturbed irregular wispy H-II nebula (not round bokeh!)
      [
        [28, 94, 20, 0.70],
        [38, 92, 17, 0.62],
        [33, 103, 15, 0.48],
        [23, 98, 13, 0.44],
        [34, 87, 12, 0.52]
      ].forEach(function (p) {
        drawRadial(p[0], p[1], p[2], [
          [0.0, 'rgba(255,245,250,' + p[3] + ')'],
          [0.36, 'rgba(255,155,195,' + (p[3] * 0.52) + ')'],
          [1.0, 'rgba(0,0,0,0.0)']
        ]);
      });

      // Quadrant (1, 1): Soft diffuse bulge / halo puff
      drawRadial(96, 96, 30, [
        [0.0, 'rgba(255,255,255,0.65)'],
        [0.40, 'rgba(255,236,195,0.26)'],
        [1.0, 'rgba(0,0,0,0.0)']
      ]);

      const tex = new T.Texture(canvas);
      tex.magFilter = T.LinearFilter;
      tex.minFilter = T.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      return tex;
    }

    const root = new T.Group();
    root.name = 'milkyway-root';

    const noiseTex = buildNoiseAtlasTexture();
    const fieldTex = buildMacroFieldTexture();
    const spriteAtlasTex = buildSpriteAtlasTexture();

    // ------------------------------------------------------------------
    // 1. Single-Pass 6-Step Volumetric Ray-Slab (Disk + 3D Bulge + Beer-Lambert Dust)
    // ------------------------------------------------------------------
    const CYL_RADIUS = 600.0;
    const SLAB_HALF_H = 29.0;
    const slabGeo = new T.CylinderGeometry(CYL_RADIUS, CYL_RADIUS, SLAB_HALF_H * 2, 48, 1);

    const slabUniforms = {
      uNoiseTex: { type: 't', value: noiseTex },
      uFieldTex: { type: 't', value: fieldTex },
      uOpacity:  { type: 'f', value: 1.0 },
      uCamLocal: { type: 'v3', value: new T.Vector3(0, 600, 700) },
      uBarAngle: { type: 'f', value: barAngle },
      uPitchK:   { type: 'f', value: PITCH_K }
    };

    const slabMat = new T.ShaderMaterial({
      uniforms: slabUniforms,
      vertexShader: [
        'varying vec3 vLocalPos;',
        'void main() {',
        '  vLocalPos = position;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uNoiseTex;',
        'uniform sampler2D uFieldTex;',
        'uniform float uOpacity;',
        'uniform vec3 uCamLocal;',
        'uniform float uBarAngle;',
        'uniform float uPitchK;',
        'varying vec3 vLocalPos;',
        '',
        'vec3 acesTone(vec3 x) {',
        '  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);',
        '}',
        '',
        'void main() {',
        '  if (uOpacity <= 0.004) discard;',
        '  vec3 ro = uCamLocal;',
        '  vec3 rd = normalize(vLocalPos - uCamLocal);',
        '',
        '  // Vertical slab y in [-29, +29]',
        '  float safeDy = abs(rd.y) > 0.0001 ? rd.y : (rd.y >= 0.0 ? 0.0001 : -0.0001);',
        '  float y0 = (-29.0 - ro.y) / safeDy;',
        '  float y1 = ( 29.0 - ro.y) / safeDy;',
        '  float tYMin = min(y0, y1);',
        '  float tYMax = max(y0, y1);',
        '',
        '  // Bounding cylinder x^2 + z^2 <= 600^2',
        '  float a = dot(rd.xz, rd.xz);',
        '  float b = dot(ro.xz, rd.xz);',
        '  float c = dot(ro.xz, ro.xz) - 360000.0;',
        '  float tCMin = -1e6;',
        '  float tCMax =  1e6;',
        '  if (a > 1e-6) {',
        '    float disc = b * b - a * c;',
        '    if (disc <= 0.0) discard;',
        '    float sd = sqrt(disc);',
        '    tCMin = (-b - sd) / a;',
        '    tCMax = (-b + sd) / a;',
        '  } else if (c > 0.0) {',
        '    discard;',
        '  }',
        '',
        '  float tStart = max(0.0, max(tYMin, tCMin));',
        '  float tEnd = min(tYMax, tCMax);',
        '  if (tEnd <= tStart + 0.05) discard;',
        '',
        '  float marchLen = min(tEnd - tStart, 560.0);',
        '  float stepLen = marchLen / 6.0;',
        '  float obliquity = mix(1.0, 0.28, 1.0 - smoothstep(0.06, 0.62, abs(rd.y)));',
        '  float effStep = stepLen * obliquity;',
        '',
        '  // Screen-space blue/hash dither removes slice banding completely',
        '  float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);',
        '  float ca = cos(-uBarAngle);',
        '  float sa = sin(-uBarAngle);',
        '',
        '  vec3 accumRgb = vec3(0.0);',
        '  vec3 trans = vec3(1.0);',
        '',
        '  for (int i = 0; i < 6; i++) {',
        '    float t = tStart + (float(i) + 0.15 + 0.70 * dither) * stepLen;',
        '    vec3 p = ro + rd * t;',
        '    float rWorld = length(p.xz);',
        '    float rNorm = rWorld / 520.0;',
        '    float radialRim = 1.0 - smoothstep(495.0, 598.0, rWorld);',
        '    if (radialRim > 0.002) {',
        '      float ang = atan(p.z, p.x);',
        '      float logR = log(max(0.20, rNorm) / 0.255);',
        '      // Spiral-sheared anisotropic flow UVs',
        '      vec2 suv = vec2((ang - logR / uPitchK) * 0.42, logR * 1.35) + p.y * vec2(0.006, -0.004);',
        '      vec3 flowN = texture2D(uNoiseTex, suv * vec2(1.35, 0.90)).rgb;',
        '      vec3 fineN = texture2D(uNoiseTex, suv * vec2(3.4, 2.1) + vec2(flowN.r * 0.15, -flowN.g * 0.12)).rgb;',
        '      vec3 spurN = texture2D(uNoiseTex, vec2((ang - logR * 1.65) * 1.15, rNorm * 2.2)).rgb;',
        '',
        '      // Domain-warped analytical macro field (0 deg drift)',
        '      vec2 fuv = (p.xz / 598.0) * 0.5 + 0.5 + (flowN.rg - 0.5) * 0.015;',
        '      vec4 fld = texture2D(uFieldTex, fuv);',
        '',
        '      // Vertical galactic stratification',
        '      float hDust = exp(-abs(p.y) / 1.95);',
        '      float hThin = exp(-(p.y * p.y) / 12.0);',
        '      float hThick = exp(-abs(p.y) / 9.2);',
        '',
        '      // Integrated 3D triaxial almond bar, central bulge, & Sgr A* cusp',
        '      float bx = p.x * ca - p.z * sa;',
        '      float bz = p.x * sa + p.z * ca;',
        '      float bxR = clamp(bx / 138.0, -1.2, 1.2);',
        '      float barTaper = max(0.32, 1.0 - 0.48 * bxR * bxR);',
        '      float barD = length(vec3(bx / 136.0, p.y / 21.0, bz / (50.0 * barTaper)));',
        '      float barGlow = exp(-pow(barD, 1.55) * 1.55);',
        '      float nucD = length(vec3(bx / 40.0, p.y / 14.0, bz / 27.0));',
        '      float nucGlow = exp(-nucD * nucD * 1.65);',
        '      float sgrD = length(p / vec3(11.0, 6.5, 11.0));',
        '      float sgrGlow = exp(-sgrD * sgrD * 1.5);',
        '',
        '      // Feathered spiral disk + soft slate-periwinkle inter-arm wash',
        '      float armMottle = 0.42 + 0.84 * (flowN.r * 0.58 + fineN.r * 0.42);',
        '      float baseWash = exp(-rNorm * 2.25) * 0.30 * (0.68 + 0.54 * flowN.r);',
        '      vec3 diskCol = vec3(0.22, 0.29, 0.52) * baseWash * hThick',
        '                   + vec3(0.38, 0.52, 0.84) * fld.r * armMottle * hThick * 0.90;',
        '',
        '      // Clumpy Worley OB young-star clouds',
        '      float obClump = smoothstep(0.34, 0.86, flowN.b * 0.54 + fineN.b * 0.46);',
        '      vec3 obCol = vec3(0.68, 0.86, 1.0) * fld.g * obClump * (0.52 + 0.92 * fineN.r) * hThin * 1.42;',
        '',
        '      // Pinpoint coral-rose H-II star-forming pearls',
        '      float hiiBead = smoothstep(0.66, 0.94, fineN.b * 0.66 + spurN.r * 0.34);',
        '      vec3 hiiCol = vec3(1.0, 0.35, 0.52) * fld.a * hiiBead * hThin * 1.85;',
        '',
        '      // Creamy golden bar & bulge',
        '      vec3 barCol = vec3(0.88, 0.64, 0.36) * barGlow * 0.92',
        '                  + vec3(1.0, 0.88, 0.62) * nucGlow * 1.10',
        '                  + vec3(1.0, 0.98, 0.90) * sgrGlow * 1.35;',
        '',
        '      // Beer-Lambert wavelength-dependent dark dust absorption',
        '      float ridgeDust = smoothstep(0.24, 0.84, fineN.g * 0.68 + spurN.g * 0.32);',
        '      float spurDust = fld.r * smoothstep(0.52, 0.88, spurN.g) * 0.58;',
        '      float barDust = barGlow * smoothstep(0.52, 0.88, fineN.g) * 0.38;',
        '      float dustRho = (fld.b * ridgeDust * 1.65 + spurDust + barDust) * hDust;',
        '',
        '      float tau = dustRho * effStep * 0.088;',
        '      vec3 stepTrans = exp(-tau * vec3(1.15, 1.85, 2.75));',
        '      // Subtle warm forward/backlit dust-rim scatter',
        '      vec3 dustWarm = vec3(0.09, 0.035, 0.015) * dustRho * (barGlow * 0.7 + fld.r * 0.5);',
        '      vec3 emit = (diskCol + obCol + hiiCol + barCol + dustWarm) * radialRim;',
        '      accumRgb += trans * (emit * effStep * 0.044);',
        '      trans *= stepTrans;',
        '    }',
        '  }',
        '',
        '  vec3 tm = acesTone(accumRgb);',
        '  float lumMax = max(tm.r, max(tm.g, tm.b));',
        '  float dustOpac = 1.0 - dot(trans, vec3(0.3333));',
        '  float outA = clamp((dustOpac * 0.96 + smoothstep(0.008, 0.62, lumMax) * 0.92) * uOpacity, 0.0, 1.0);',
        '  if (outA < 0.004) discard;',
        '  gl_FragColor = vec4(tm * uOpacity, outA);',
        '}'
      ].join('\n'),
      side: T.BackSide,
      transparent: true,
      depthWrite: false,
      blending: T.CustomBlending,
      blendEquation: T.AddEquation,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      blendSrcAlpha: T.OneFactor,
      blendDstAlpha: T.OneMinusSrcAlphaFactor
    });

    const slabMesh = new T.Mesh(slabGeo, slabMat);
    slabMesh.renderOrder = 12;
    slabMesh.frustumCulled = false;
    root.add(slabMesh);

    // ------------------------------------------------------------------
    // 2. Multi-Class 2x2 Sprite Atlas Particle Cloud (~18,500 Phase-Locked Pts)
    // ------------------------------------------------------------------
    const rng = mulberry32(0x79616b65);
    const positions = [];
    const colors = [];
    const sizes = [];
    const types = [];
    const rots = [];
    const dusts = [];

    function sampleDustDepthAt(x, z) {
      const f = sampleGalaxyMacro(x / diskWorldRadius, z / diskWorldRadius);
      return f ? clamp(f.dustLane * 0.85, 0, 1) : 0;
    }

    function pushPoint(x, y, z, r, g, b, sz, typeId, rotRad) {
      positions.push(x, y, z);
      colors.push(r, g, b);
      sizes.push(sz);
      types.push(typeId);
      rots.push(rotRad);
      dusts.push(sampleDustDepthAt(x, z));
    }

    // (a) 3,500 warm bar & galactic bulge stars + diffuse puffs
    for (let i = 0; i < 3500; i++) {
      const u = (rng() + rng() + rng() - 1.5) * barLenNorm * diskWorldRadius * 0.95;
      const taper = 1.0 - 0.55 * Math.min(1, Math.abs(u) / (barLenNorm * diskWorldRadius));
      const v = (rng() + rng() - 1) * (barLenNorm * diskWorldRadius * 0.36) * taper;
      const ca = Math.cos(barAngle), sa = Math.sin(barAngle);
      const x = u * ca - v * sa;
      const z = u * sa + v * ca;
      const y = (rng() + rng() + rng() - 1.5) * 14.5 * taper;
      const warm = rng();
      const isPuff = i % 9 === 0;
      pushPoint(
        x, y, z,
        1.0,
        0.80 + warm * 0.16,
        0.48 + warm * 0.32,
        isPuff ? (3.2 + rng() * 3.0) : (0.95 + Math.pow(rng(), 1.8) * 1.9),
        isPuff ? 3.0 : 0.0,
        rng() * 6.283
      );
    }

    // (b) 11,500 phase-locked spiral pinpoint stars & diffuse periwinkle stars
    // Primary arms sampled twice as often as secondary arms to match 2-arm dominance
    const weightedArmIndices = [0, 0, 1, 1, 2, 3];
    for (let j = 0; j < 11500; j++) {
      const arm = ARM_DEFS[weightedArmIndices[j % weightedArmIndices.length]];
      const radNorm = 0.20 + Math.pow(rng(), 0.78) * 0.80;
      const rWorld = radNorm * diskWorldRadius;
      const onArm = j % 4 !== 0;
      const spread = (rng() + rng() - 1) * (onArm ? arm.width * 0.42 : 1.1);
      // Shared ARM_ANCHOR_R = 0.255 -> 0 deg drift with macro shader!
      const logR = Math.log(Math.max(0.22, radNorm) / ARM_ANCHOR_R);
      const ang = arm.phase + logR / PITCH_K + spread;
      const x = rWorld * Math.cos(ang);
      const z = rWorld * Math.sin(ang);
      const y = (rng() + rng() - 1) * (onArm ? 3.8 : 8.5) * (1.0 - radNorm * 0.25);
      const t = rng();
      if (onArm && t > 0.35) {
        pushPoint(x, y, z, 0.72 + t * 0.25, 0.86 + t * 0.12, 1.0, 0.9 + Math.pow(rng(), 2.0) * 2.2, 0.0, rng() * 6.283);
      } else {
        pushPoint(x, y, z, 0.56 + t * 0.24, 0.68 + t * 0.20, 0.96, 0.8 + Math.pow(rng(), 2.2) * 1.6, 0.0, rng() * 6.283);
      }
    }

    // (c) 1,100 asymmetric OB young-star micro-clusters
    for (let m = 0; m < 1100; m++) {
      const arm = ARM_DEFS[weightedArmIndices[m % weightedArmIndices.length]];
      const radNorm = 0.23 + Math.pow(rng(), 0.84) * 0.70;
      const rWorld = radNorm * diskWorldRadius;
      const logR = Math.log(Math.max(0.22, radNorm) / ARM_ANCHOR_R);
      const ang = arm.phase + logR / PITCH_K + (rng() + rng() - 1) * arm.width * 0.24;
      const x = rWorld * Math.cos(ang);
      const z = rWorld * Math.sin(ang);
      const y = (rng() + rng() - 1) * 2.4;
      pushPoint(x, y, z, 0.72, 0.88, 1.0, 2.2 + rng() * 2.4, 1.0, rng() * 6.283);
    }

    // (d) 700 wispy rotated coral-rose H-II emission knots hugging CONCAVE shock (+dTheta)
    for (let k = 0; k < 700; k++) {
      const arm = ARM_DEFS[weightedArmIndices[k % weightedArmIndices.length]];
      const radNorm = 0.23 + Math.pow(rng(), 0.88) * 0.68;
      const rWorld = radNorm * diskWorldRadius;
      const logR = Math.log(Math.max(0.22, radNorm) / ARM_ANCHOR_R);
      const effWidth = arm.width * (0.80 + 0.44 * radNorm);
      // Center along inner/concave shock boundary (+0.04..+0.08*effWidth)
      const ang = arm.phase + logR / PITCH_K + effWidth * 0.05 + (rng() + rng() - 1) * effWidth * 0.16;
      const x = rWorld * Math.cos(ang);
      const z = rWorld * Math.sin(ang);
      const y = (rng() + rng() - 1) * 1.8;
      pushPoint(x, y, z, 1.0, 0.34 + rng() * 0.18, 0.52 + rng() * 0.20, 2.6 + rng() * 3.0, 2.0, rng() * 6.283);
    }

    // (e) 1,100 Orion Spur & Sol neighborhood stars + 600 outer halo stars
    for (let o = 0; o < 1100; o++) {
      const inLocalNeighborhood = o < 550;
      const dAng = inLocalNeighborhood ? ((rng() + rng() - 1) * 0.055) : ((rng() + rng() - 1) * 0.34);
      const radNorm = clamp(
        solR_norm + (inLocalNeighborhood ? (rng() + rng() - 1) * 0.035 : (rng() + rng() - 1) * 0.08 + dAng * 0.09),
        0.34, 0.68
      );
      const ang = solTheta + dAng;
      const rWorld = radNorm * diskWorldRadius;
      const y = (rng() + rng() - 1) * (inLocalNeighborhood ? 2.2 : 3.4);
      pushPoint(
        rWorld * Math.cos(ang),
        y,
        rWorld * Math.sin(ang),
        0.74 + rng() * 0.24, 0.88 + rng() * 0.12, 1.0,
        0.85 + Math.pow(rng(), 1.9) * 1.7,
        o % 6 === 0 ? 1.0 : 0.0,
        rng() * 6.283
      );
    }

    for (let h = 0; h < 600; h++) {
      const radNorm = 0.22 + Math.pow(rng(), 0.72) * 0.85;
      const ang = rng() * Math.PI * 2;
      const rWorld = radNorm * diskWorldRadius;
      pushPoint(
        rWorld * Math.cos(ang),
        (rng() + rng() - 1) * 24,
        rWorld * Math.sin(ang),
        0.58, 0.66, 0.90,
        0.85 + rng() * 1.3,
        0.0,
        rng() * 6.283
      );
    }

    const ptGeo = new T.BufferGeometry();
    ptGeo.addAttribute('position', new T.BufferAttribute(new Float32Array(positions), 3));
    ptGeo.addAttribute('aColor', new T.BufferAttribute(new Float32Array(colors), 3));
    ptGeo.addAttribute('aSize', new T.BufferAttribute(new Float32Array(sizes), 1));
    ptGeo.addAttribute('aType', new T.BufferAttribute(new Float32Array(types), 1));
    ptGeo.addAttribute('aRot', new T.BufferAttribute(new Float32Array(rots), 1));
    ptGeo.addAttribute('aDust', new T.BufferAttribute(new Float32Array(dusts), 1));

    const ptUniforms = {
      uMap:       { type: 't', value: spriteAtlasTex },
      uOpacity:   { type: 'f', value: 1.0 },
      uPixelRatio:{ type: 'f', value: Math.min(window.devicePixelRatio || 1, 2) },
      uCamLocal:  { type: 'v3', value: new T.Vector3(0, 600, 700) },
      uRadiusLy:  { type: 'f', value: 94000.0 }
    };

    const ptMat = new T.ShaderMaterial({
      uniforms: ptUniforms,
      vertexShader: [
        'attribute vec3 aColor;',
        'attribute float aSize;',
        'attribute float aType;',
        'attribute float aRot;',
        'attribute float aDust;',
        'uniform float uPixelRatio;',
        'uniform vec3 uCamLocal;',
        'uniform float uRadiusLy;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'varying float vType;',
        'varying float vRot;',
        'void main() {',
        '  vType = aType;',
        '  vRot = aRot;',
        '  // WebGL1-safe far-side midplane dust attenuation',
        '  float oppositeSide = step(0.0, -position.y * uCamLocal.y);',
        '  vec3 viewDir = normalize(uCamLocal - position);',
        '  float grazing = smoothstep(0.04, 0.50, abs(viewDir.y));',
        '  float ext = oppositeSide * grazing * aDust;',
        '  vec3 dustReddened = aColor * vec3(1.0, 0.72, 0.52);',
        '  vColor = mix(aColor, dustReddened, ext * 0.75);',
        '  float nearCamFade = smoothstep(14.0, 50.0, length(position - uCamLocal));',
        '  vAlpha = (1.0 - ext * 0.68) * nearCamFade;',
        '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);',
        '  // Convert camera-relative normalized depth into native MW units',
        '  float distMw = max(55.0, -mvPosition.z * max(1.0, uRadiusLy * 0.01));',
        '  gl_PointSize = clamp(aSize * uPixelRatio * (460.0 / distMw), 1.1, 14.0);',
        '  gl_Position = projectionMatrix * mvPosition;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uMap;',
        'uniform float uOpacity;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'varying float vType;',
        'varying float vRot;',
        'void main() {',
        '  vec2 uv = gl_PointCoord - 0.5;',
        '  float c = cos(vRot); float s = sin(vRot);',
        '  vec2 ruv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + 0.5;',
        '  ruv = clamp(ruv, 0.04, 0.96);',
        '  float colIdx = mod(floor(vType + 0.5), 2.0);',
        '  float rowIdx = floor((vType + 0.5) / 2.0);',
        '  // Note canvas Texture flipY defaults to true in r73: row 0 = top quadrant -> v in [0.5, 1.0]',
        '  vec2 atlasUv = vec2((colIdx + ruv.x) * 0.5, 1.0 - (rowIdx + ruv.y) * 0.5);',
        '  vec4 tex = texture2D(uMap, atlasUv);',
        '  float a = tex.a * vAlpha * uOpacity * 0.78;',
        '  if (a < 0.01) discard;',
        '  gl_FragColor = vec4(vColor * tex.rgb * a, a);',
        '}'
      ].join('\n'),
      transparent: true,
      depthWrite: false,
      blending: T.CustomBlending,
      blendEquation: T.AddEquation,
      blendSrc: T.OneFactor,
      blendDst: T.OneFactor,
      blendSrcAlpha: T.ZeroFactor,
      blendDstAlpha: T.OneFactor
    });

    const starCloud = new T.Points(ptGeo, ptMat);
    starCloud.renderOrder = 24;
    starCloud.frustumCulled = false;
    root.add(starCloud);

    // ------------------------------------------------------------------
    // 3. Galactocentric Astrolabe Overlay & Orion Spur Beacon
    // ------------------------------------------------------------------
    const gridGroup = new T.Group();
    gridGroup.name = 'milkyway-grid';
    root.add(gridGroup);

    const ringMaterials = [];
    const ringGeometries = [];
    for (let k = 10; k <= 50; k += 10) {
      const r = k * (MW.unitsPerKLy || 10);
      const rg = new T.Geometry();
      for (let s = 0; s <= 96; s++) {
        const a = (s / 96) * Math.PI * 2;
        rg.vertices.push(new T.Vector3(Math.cos(a) * r, 0.4, Math.sin(a) * r));
      }
      const isOuter = k === 50;
      const rm = new T.LineBasicMaterial({
        color: isOuter ? 0xbf00ff : 0x5ea8ff,
        transparent: true,
        opacity: isOuter ? 0.28 : 0.14,
        depthWrite: false
      });
      ringGeometries.push(rg);
      ringMaterials.push(rm);
      const line = new T.Line(rg, rm);
      line.renderOrder = 26;
      gridGroup.add(line);
    }

    const spokeGeo = new T.Geometry();
    for (let s = 0; s < 4; s++) {
      const a = (s / 4) * Math.PI * 2;
      spokeGeo.vertices.push(
        new T.Vector3(Math.cos(a) * 100, 0.4, Math.sin(a) * 100),
        new T.Vector3(Math.cos(a) * 500, 0.4, Math.sin(a) * 500)
      );
    }
    const spokeMat = new T.LineBasicMaterial({
      color: 0x62a8e8,
      transparent: true,
      opacity: 0.10,
      depthWrite: false
    });
    ringGeometries.push(spokeGeo);
    ringMaterials.push(spokeMat);
    const spokes = new T.LineSegments(spokeGeo, spokeMat);
    spokes.renderOrder = 26;
    gridGroup.add(spokes);

    // Sgr A* core diamond & Orion Spur Inhabited Space progressive beacon
    const beaconMats = [];
    const beaconGeos = [];

    const orionRingGeo = new T.RingGeometry(8.5, 11.5, 48);
    orionRingGeo.rotateX(-Math.PI * 0.5);
    const orionRingMat = new T.MeshBasicMaterial({
      color: 0x00ffff,
      transparent: true,
      opacity: 0.85,
      side: T.DoubleSide,
      depthWrite: false
    });
    const orionBeacon = new T.Mesh(orionRingGeo, orionRingMat);
    orionBeacon.position.set(solMw[0], solMw[1] + 1.0, solMw[2]);
    orionBeacon.renderOrder = 30;
    root.add(orionBeacon);
    beaconGeos.push(orionRingGeo);
    beaconMats.push(orionRingMat);

    const orionOuterGeo = new T.RingGeometry(15.5, 17.0, 48);
    orionOuterGeo.rotateX(-Math.PI * 0.5);
    const orionOuterMat = new T.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.48,
      side: T.DoubleSide,
      depthWrite: false
    });
    const orionOuter = new T.Mesh(orionOuterGeo, orionOuterMat);
    orionOuter.position.copy(orionBeacon.position);
    orionOuter.renderOrder = 30;
    root.add(orionOuter);
    beaconGeos.push(orionOuterGeo);
    beaconMats.push(orionOuterMat);

    const sgrGeo = new T.OctahedronGeometry(4.2, 0);
    const sgrMat = new T.MeshBasicMaterial({
      color: 0xffe49e,
      transparent: true,
      opacity: 0.90,
      depthWrite: false
    });
    const sgrMarker = new T.Mesh(sgrGeo, sgrMat);
    sgrMarker.position.set(0, 1.0, 0);
    sgrMarker.renderOrder = 30;
    root.add(sgrMarker);
    beaconGeos.push(sgrGeo);
    beaconMats.push(sgrMat);

    // Landmarks synchronized to shared ARM_ANCHOR_R = 0.255 & PITCH_K = 0.275 (0 deg drift)
    const landmarks = [
      { id: 'mw:sgr-a', label: 'SGR A* CORE', pos: new T.Vector3(0, 2, 0), kind: 'core' },
      { id: 'mw:orion-spur', label: 'INHABITED SPACE · ORION SPUR', pos: new T.Vector3(solMw[0], solMw[1] + 2, solMw[2]), kind: 'orion', primary: true }
    ];
    ARM_DEFS.forEach(function (arm) {
      const logR = Math.log((arm.rLabel / diskWorldRadius) / ARM_ANCHOR_R);
      const ang = arm.phase + logR / PITCH_K;
      landmarks.push({
        id: 'mw:arm:' + arm.id,
        label: arm.name,
        pos: new T.Vector3(arm.rLabel * Math.cos(ang), 1.5, arm.rLabel * Math.sin(ang)),
        kind: 'arm',
        color: arm.color
      });
    });

    let gridEnabled = true;

    function setVisibility(diskAlpha, beaconAlpha, camLocalVec, radiusLy) {
      const a = clamp(diskAlpha, 0, 1);
      const ba = clamp(beaconAlpha == null ? a : beaconAlpha, 0, 1);
      root.visible = a > 0.005 || ba > 0.005;
      if (!root.visible) return;

      slabUniforms.uOpacity.value = a;
      ptUniforms.uOpacity.value = a;
      if (camLocalVec) {
        slabUniforms.uCamLocal.value.copy(camLocalVec);
        ptUniforms.uCamLocal.value.copy(camLocalVec);
      }
      if (radiusLy != null && radiusLy > 0) {
        ptUniforms.uRadiusLy.value = radiusLy;
      }

      orionBeacon.visible = ba > 0.01;
      orionOuter.visible = ba > 0.01;
      orionRingMat.opacity = 0.85 * ba;
      orionOuterMat.opacity = 0.48 * ba;

      sgrMarker.visible = a > 0.01;
      sgrMat.opacity = 0.90 * a;

      ringMaterials.forEach(function (m, idx) {
        const base = idx === 4 ? 0.28 : idx === 5 ? 0.10 : 0.14;
        m.opacity = base * a;
      });
      gridGroup.visible = gridEnabled && a > 0.01;
    }

    function setGridVisible(on) {
      gridEnabled = !!on;
      gridGroup.visible = gridEnabled && root.visible;
    }

    function setPixelRatio(pr) {
      ptUniforms.uPixelRatio.value = pr || 1;
    }

    function dispose() {
      slabGeo.dispose();
      slabMat.dispose();
      ptGeo.dispose();
      ptMat.dispose();
      noiseTex.dispose();
      fieldTex.dispose();
      spriteAtlasTex.dispose();
      ringGeometries.forEach(function (g) { g.dispose(); });
      ringMaterials.forEach(function (m) { m.dispose(); });
      beaconGeos.forEach(function (g) { g.dispose(); });
      beaconMats.forEach(function (m) { m.dispose(); });
    }

    return {
      group: root,
      noiseTex: noiseTex,
      solPos: new T.Vector3(solMw[0], solMw[1], solMw[2]),
      landmarks: landmarks,
      setVisibility: setVisibility,
      setGridVisible: setGridVisible,
      setPixelRatio: setPixelRatio,
      dispose: dispose
    };
  }

  global.GalaxyMilkyWay = { create: create };
})(globalThis);
