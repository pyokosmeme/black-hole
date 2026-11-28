/**
 * StudioBraille Spacetime Manifold & Schwarzschild Null-Geodesic Renderer
 * Shared 2D canvas isoline/BH engine paired with SpaceBrailleBH (WebGL2).
 */
(function () {
  'use strict';

  var RAMP = [' ', '\u2802', '\u2812', '\u2832', '\u2836', '\u2876', '\u28F6', '\u28FE'];
  var RAMP_BH = [' ', '\u2802', '\u2812', '\u2832', '\u2836', '\u2876', '\u28F6', '\u28FE', '\u28FF'];
  var DEG = Math.PI / 180;
  var TWO_PI = Math.PI * 2;
  var INK_PRESETS = {
    'slop-loom': {
      dark: ['#b54cff', '#75fbfd', '#8cfdff'],
      light: ['#7c3aed', '#1d4ed8', '#0284c7']
    },
    'cobalt-cyan': {
      dark: ['#3b82f6', '#38bdf8', '#67e8f9'],
      light: ['#0f2966', '#1d4ed8', '#0284c7']
    },
    'cobalt-violet': {
      dark: ['#6d28d9', '#38bdf8', '#c084fc'],
      light: ['#6d28d9', '#1d4ed8', '#0891b2']
    }
  };

  /* 4-tier thermal color/alpha layering for the 2x4 sub-dot BH across all 3 presets */
  var BH_THERMAL = {
    'slop-loom': {
      dark: [
        { color: '#a600ff', alpha: 0.52, blur: 0 },
        { left: '#56c6fb', right: '#8c6eff', alpha: 0.84, blur: 0 },
        { color: '#75fbfd', alpha: 0.95, blur: 0 },
        { color: '#9ef9ff', alpha: 0.98, blur: 2.5, glow: '#75fbfd' }
      ],
      light: [
        { color: '#7c3aed', alpha: 0.50, blur: 0 },
        { left: '#0284c7', right: '#4f46e5', color: '#1d4ed8', alpha: 0.84, blur: 0 },
        { color: '#0284c7', alpha: 0.96, blur: 0 },
        { color: '#0ea5e9', alpha: 1.00, blur: 2.4, glow: '#38bdf8' }
      ]
    },
    'cobalt-cyan': {
      dark: [
        { color: '#2563eb', alpha: 0.52, blur: 0 },
        { left: '#67e8f9', right: '#3b82f6', alpha: 0.84, blur: 0 },
        { color: '#67e8f9', alpha: 0.95, blur: 0 },
        { color: '#99f6ff', alpha: 0.98, blur: 2.5, glow: '#38bdf8' }
      ],
      light: [
        { color: '#1e3a8a', alpha: 0.50, blur: 0 },
        { left: '#0284c7', right: '#1d4ed8', color: '#1d4ed8', alpha: 0.84, blur: 0 },
        { color: '#0284c7', alpha: 0.96, blur: 0 },
        { color: '#0ea5e9', alpha: 1.00, blur: 2.4, glow: '#38bdf8' }
      ]
    },
    'cobalt-violet': {
      dark: [
        { color: '#6d28d9', alpha: 0.52, blur: 0 },
        { left: '#7dd3fc', right: '#a855f7', alpha: 0.84, blur: 0 },
        { color: '#93c5fd', alpha: 0.95, blur: 0 },
        { color: '#a5e3fc', alpha: 0.98, blur: 2.5, glow: '#c084fc' }
      ],
      light: [
        { color: '#6d28d9', alpha: 0.50, blur: 0 },
        { left: '#0369a1', right: '#6d28d9', color: '#4338ca', alpha: 0.84, blur: 0 },
        { color: '#0369a1', alpha: 0.96, blur: 0 },
        { color: '#0ea5e9', alpha: 1.00, blur: 2.4, glow: '#60a5fa' }
      ]
    }
  };

  /* Continuous RGB thermal stops for Smooth Luminous BH mode */
  var BH_RGB = {
    'slop-loom': {
      dark: [[166, 0, 255], [122, 114, 255], [96, 232, 252], [136, 248, 255]],
      light: [[124, 58, 237], [29, 78, 216], [2, 132, 199], [56, 189, 248]]
    },
    'cobalt-cyan': {
      dark: [[37, 99, 235], [56, 189, 248], [94, 224, 248], [138, 240, 252]],
      light: [[30, 58, 138], [29, 78, 216], [2, 132, 199], [56, 189, 248]]
    },
    'cobalt-violet': {
      dark: [[109, 40, 217], [147, 112, 248], [118, 206, 250], [156, 224, 252]],
      light: [[109, 40, 217], [67, 56, 202], [3, 105, 161], [56, 189, 248]]
    }
  };

  var MOTION_SPEED = {
    calm: 0.42,
    low: 0.11,
    active: 1.10,
    paused: 0
  };
  var READER_EXTRA_CALM_SPEED = 0.11;

  var state = {
    field: 'braille',
    core: 'bh',
    ink: 'slop-loom',
    motion: 'calm',
    lowMotion: false,
    readerIsolines: 'calm',
    theme: 'space'
  };
  var opts = {};
  var reducedQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  var canvas = null;
  var ctx = null;
  var spaceRenderer = null;
  var mjxFallbackTried = false;
  var W = 1280;
  var H = 720;
  var cw = 8;
  var ch = 13;
  var cols = 160;
  var rows = 56;
  var rafId = null;
  var lastTime = 0;
  var lastDraw = 0;
  var simTime = 0;

  /* Schwarzschild Null-Geodesic Camera & Spacetime Manifold Constants (r_s = 1.0) */
  var R_CAM = 32.0;
  var U0 = 1.0 / R_CAM;
  var SQRT_F0 = Math.sqrt(1.0 - U0);
  var BC = 1.5 * Math.sqrt(3.0);
  var ALPHA_CAM = 21.5 * DEG;
  var CA = Math.cos(ALPHA_CAM);
  var SA = Math.sin(ALPHA_CAM);
  var ROLL_CAM = -3.5 * DEG;
  var CR = Math.cos(ROLL_CAM);
  var SR = Math.sin(ROLL_CAM);
  var R_DISK_IN = 2.15;
  var R_DISK_OUT = 9.80;
  /* Shared prograde CCW angular speed & initial phase locking disk streamers to sheet spiral arms */
  var OMEGA_ARM = 1.38;
  var SP_PHASE0 = -0.66;

  /* Precomputed flat typed-array geodesic ray maps keyed by viewport geometry */
  var geodesicMaps = {
    braille: null,
    vector: null
  };

  /* Reusable corner/pixel scalar-field buffers for isotropic sub-dot calligraphic contours */
  var sheetGridBuf = {
    n: 0,
    phi: null,
    elev: null,
    vis: null,
    arm: null
  };

  var vecGridBuf = {
    n: 0,
    phi: null,
    elev: null,
    vis: null,
    arm: null
  };

  /* Offscreen canvas for Smooth Shader ImageData blitting */
  var vecBuf = {
    canvas: null,
    ctx: null,
    imgData: null,
    w: 0,
    h: 0
  };

  var apertureMetrics = {
    centerY: 235,
    height: 240
  };

  var avatarStop = null;

  function clamp(x, a, b) {
    return x < a ? a : (x > b ? b : x);
  }

  function smoothstep(a, b, x) {
    var t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function wrapAngle(a) {
    var w = ((a + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
    return w;
  }

  /* Exact Loom StudioBraille hash + smoothstep value noise (vnoise) */
  function hash2(x, y) {
    var h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function vnoise(x, y) {
    var xi = Math.floor(x);
    var yi = Math.floor(y);
    var xf = x - xi;
    var yf = y - yi;
    var u = xf * xf * (3 - 2 * xf);
    var v = yf * yf * (3 - 2 * yf);
    var a = hash2(xi, yi);
    var b = hash2(xi + 1, yi);
    var c = hash2(xi, yi + 1);
    var d = hash2(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }


  function isLightTheme() {
    return opts.isLight ? Boolean(opts.isLight()) : false;
  }

  function isReaderLight() {
    return opts.isReaderLight ? Boolean(opts.isReaderLight()) : isLightTheme();
  }

  function isEffectiveLowMotion() {
    return opts.isLowMotion ? Boolean(opts.isLowMotion()) : Boolean(state.lowMotion || state.motion === 'low' || reducedQuery.matches);
  }

  function isOrbitActive() {
    return opts.isOrbitActive ? Boolean(opts.isOrbitActive()) : false;
  }

  function measureAperture() {
    var ap = document.querySelector('.well-aperture');
    if (ap && ap.offsetHeight > 0) {
      var rect = ap.getBoundingClientRect();
      var docTop = rect.top + (window.scrollY || window.pageYOffset || 0);
      apertureMetrics.height = rect.height;
      apertureMetrics.centerY = docTop + rect.height * 0.5;
    } else {
      var fallbackH = W <= 640 ? clamp(H * 0.34, 200, 280) : clamp(H * 0.44, 280, 420);
      apertureMetrics.height = fallbackH;
      apertureMetrics.centerY = H * 0.46;
    }
  }

  /* ── Opaque Curved Spacetime Manifold & Embedded Accretion Disk Surfaces ── */
  function evalZSheet(r) {
    var well = smoothstep(7.4, 3.4, r);
    var farBowl = 0.22 * Math.max(0.0, r - 20.0) * smoothstep(18.0, 48.0, r);
    return -4.6 / Math.sqrt(r * r + 9.0) - 3.8 * well * Math.sqrt(well) + farBowl;
  }

  function evalZDisk(r) {
    /* Flat equatorial Gargantua plane (z = 0) prevents sagging underside funnel arcs */
    return r * 0.0;
  }


  function ensureVecBuffer(gw, gh) {
    if (vecBuf.canvas && vecBuf.w === gw && vecBuf.h === gh) return;
    vecBuf.w = gw;
    vecBuf.h = gh;
    if (!vecBuf.canvas) vecBuf.canvas = document.createElement('canvas');
    vecBuf.canvas.width = gw;
    vecBuf.canvas.height = gh;
    vecBuf.ctx = vecBuf.canvas.getContext('2d', { alpha: true });
    vecBuf.imgData = vecBuf.ctx ? vecBuf.ctx.createImageData(gw, gh) : null;
  }

  function ensureScalarBuffers(buf, n) {
    if (buf.n === n && buf.phi && buf.arm && buf.tMod) return;
    buf.n = n;
    buf.phi = new Float32Array(n);
    buf.elev = new Float32Array(n);
    buf.vis = new Float32Array(n);
    buf.arm = new Float32Array(n);
    buf.tMod = new Float32Array(n);
  }

  function resize() {
    if (!canvas) return;
    W = window.innerWidth || 1280;
    H = window.innerHeight || 720;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx = canvas.getContext('2d', { alpha: true });
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    cw = 8;
    ch = 14;
    cols = Math.ceil(W / cw);
    rows = Math.ceil(H / ch);
    measureAperture();
  }

  /* ── Precompute Fixed-Camera 3D RK4 Schwarzschild Null-Geodesic Ray Map ── */
  function buildGeodesicMap(gridW, gridH, key, bhScalePx, focalPx, throatX, throatY) {
    var n = gridW * gridH;
    var impactB = new Float32Array(n);
    var captured = new Uint8Array(n);
    var sheetHit = new Uint8Array(n);
    var sheetX = new Float32Array(n);
    var sheetY = new Float32Array(n);
    var sheetFw = new Float32Array(n);
    var sheetWrap = new Float32Array(n);
    var lzArr = new Float32Array(n);

    var d0r = new Float32Array(n);
    var d0a = new Float32Array(n);
    var d0g = new Float32Array(n);
    var d0t = new Float32Array(n);

    var d1r = new Float32Array(n);
    var d1a = new Float32Array(n);
    var d1g = new Float32Array(n);
    var d1t = new Float32Array(n);

    var e1y = -CA;
    var e1z = SA;
    var camY = R_CAM * e1y;
    var camZ = R_CAM * e1z;
    var rCamXY = Math.abs(camY);
    var fSheetInit = camZ - evalZSheet(rCamXY);
    var fDiskInit = camZ - evalZDisk(rCamXY);

    for (var gy = 0; gy < gridH; gy++) {
      var py = ((gy + 0.5) / gridH) * H;
      var dyR = (throatY - py) / focalPx;
      var rowBase = gy * gridW;

      for (var gx = 0; gx < gridW; gx++) {
        var idx = rowBase + gx;
        var px = ((gx + 0.5) / gridW) * W;
        var dxR = (px - throatX) / focalPx;

        var sx = dxR * CR - dyR * SR;
        var sy = dxR * SR + dyR * CR;
        var tanLen2 = sx * sx + sy * sy;
        var tanLen = Math.sqrt(tanLen2);
        var sinPsi = tanLen / Math.sqrt(1.0 + tanLen2);
        var b = (R_CAM * sinPsi) / SQRT_F0;
        impactB[idx] = b;

        if (tanLen < 1e-5) {
          captured[idx] = 1;
          continue;
        }

        var invT = 1.0 / tanLen;
        var psi = Math.atan(tanLen);
        var e2x = sx * invT;
        var e2y = (sy * SA) * invT;
        var e2z = (sy * CA) * invT;
        var lz = b * e2x * CA;
        lzArr[idx] = lz;

        var u = U0;
        var du = (U0 * SQRT_F0) * invT;
        var phi = 0.0;

        var x0 = 0.0;
        var y0 = camY;
        var z0 = camZ;
        var fSheet0 = fSheetInit;
        var fDisk0 = fDiskInit;
        var arcLen = 0.0;
        var dCount = 0;
        var sheetOccluded = false;
        var escaped = false;
        var phiInf = Math.PI - psi;

        for (var step = 0; step < 280; step++) {
          var h = u > 0.35 ? 0.016 : (u > 0.14 ? 0.032 : (u > 0.06 ? 0.068 : 0.105));
          var k1u = du;
          var k1v = 1.5 * u * u - u;
          var u2 = u + 0.5 * h * k1u;
          var v2 = du + 0.5 * h * k1v;
          var k2u = v2;
          var k2v = 1.5 * u2 * u2 - u2;
          var u3 = u + 0.5 * h * k2u;
          var v3 = du + 0.5 * h * k2v;
          var k3u = v3;
          var k3v = 1.5 * u3 * u3 - u3;
          var u4 = u + h * k3u;
          var v4 = du + h * k3v;
          var k4u = v4;
          var k4v = 1.5 * u4 * u4 - u4;

          var uNext = u + (h / 6.0) * (k1u + 2.0 * k2u + 2.0 * k3u + k4u);
          var duNext = du + (h / 6.0) * (k1v + 2.0 * k2v + 2.0 * k3v + k4v);

          if (uNext >= 1.0) {
            if (!sheetOccluded) captured[idx] = 1;
            break;
          }

          var phiNext = phi + h;

          if (!sheetOccluded && uNext > 0.004) {
            var rNext = 1.0 / uNext;
            var cNext = Math.cos(phiNext);
            var sNext = Math.sin(phiNext);
            var x1 = rNext * (sNext * e2x);
            var y1 = rNext * (cNext * e1y + sNext * e2y);
            var z1 = rNext * (cNext * e1z + sNext * e2z);
            var stepLen = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
            var rPlane1 = Math.hypot(x1, y1);

            /* Check crossing of continuous equatorial/flared accretion disk Z_disk(R) */
            var fDisk1 = z1 - evalZDisk(rPlane1);
            if (dCount < 2 && ((fDisk0 >= 0.0 && fDisk1 < 0.0) || (fDisk0 <= 0.0 && fDisk1 > 0.0))) {
              var fracD = fDisk0 / (fDisk0 - fDisk1);
              var xd = x0 + fracD * (x1 - x0);
              var yd = y0 + fracD * (y1 - y0);
              var rd = Math.hypot(xd, yd);
              if (rd >= R_DISK_IN && rd <= R_DISK_OUT) {
                var angD = Math.atan2(yd, xd);
                var omK = Math.sqrt(0.5 / (rd * rd * rd));
                var gD = Math.sqrt(Math.max(0.04, 1.0 - 1.5 / rd)) / Math.max(0.28, 1.0 + omK * lz);
                var tRet = Math.min(25.0, (arcLen + fracD * stepLen) * 0.06);
                if (dCount === 0) {
                  d0r[idx] = rd;
                  d0a[idx] = angD;
                  d0g[idx] = gD;
                  d0t[idx] = tRet;
                } else {
                  d1r[idx] = rd;
                  d1a[idx] = angD;
                  d1g[idx] = gD;
                  d1t[idx] = tRet;
                }
                dCount++;
              }
            }

            /* Opaque foreground sheet occlusion prevents any protruding funnel cone beneath disk */
            var fSheet1 = z1 - evalZSheet(rPlane1);
            if ((fSheet0 >= 0.0 && fSheet1 < 0.0) || (fSheet0 <= 0.0 && fSheet1 > 0.0)) {
              sheetOccluded = true;
            }

            x0 = x1;
            y0 = y1;
            z0 = z1;
            fDisk0 = fDisk1;
            fSheet0 = fSheet1;
            arcLen += stepLen;
          }

          /* Past periapsis in weak exterior field: recover exact asymptotic deflection angle */
          if (uNext <= 0.004 || (duNext < 0.0 && uNext < 0.028)) {
            phiInf = phiNext + Math.atan2(Math.max(0.0, uNext), Math.max(1e-6, -duNext));
            escaped = true;
            break;
          }

          if (phiNext > 3.1 * Math.PI) {
            phiInf = phiNext;
            escaped = true;
            break;
          }

          u = uNext;
          du = duNext;
          phi = phiNext;
        }

        /* Map escaped ray's Schwarzschild deflection into isotropic 1:1 lensed manifold coords */
        if (!captured[idx] && escaped) {
          var deflect = Math.max(0.0, phiInf - (Math.PI - psi));
          var deflectEff = deflect / (1.0 + 0.15 * deflect);
          var rScr = tanLen * (R_CAM / SQRT_F0);
          var rLens = rScr - 2.85 * deflectEff;
          var swirl = -1.45 / Math.pow(b + 1.1, 1.30);
          var cs = Math.cos(swirl);
          var ss = Math.sin(swirl);
          var uBase = (sx * invT) * rLens;
          var vBase = (sy * invT) * rLens;

          sheetHit[idx] = 1;
          sheetX[idx] = uBase * cs - vBase * ss;
          sheetY[idx] = uBase * ss + vBase * cs;
          sheetWrap[idx] = smoothstep(BC + 0.16, BC + 0.72, b) * smoothstep(2.75 * Math.PI, 1.65 * Math.PI, phiInf);
        }
      }
    }

    /* Precompute local Jacobian footprint of (u_lens, v_lens) for photon-ring anti-moiré damping */
    for (var jy = 0; jy < gridH; jy++) {
      var rOff = jy * gridW;
      for (var jx = 0; jx < gridW; jx++) {
        var jIdx = rOff + jx;
        if (!sheetHit[jIdx]) continue;
        var baseX = sheetX[jIdx];
        var baseY = sheetY[jIdx];
        var maxD = 0.06;
        if (jx + 1 < gridW && sheetHit[jIdx + 1]) {
          var dRight = Math.hypot(sheetX[jIdx + 1] - baseX, sheetY[jIdx + 1] - baseY);
          if (dRight < 12.0 && dRight > maxD) maxD = dRight;
        }
        if (jy + 1 < gridH && sheetHit[jIdx + gridW]) {
          var dDown = Math.hypot(sheetX[jIdx + gridW] - baseX, sheetY[jIdx + gridW] - baseY);
          if (dDown < 12.0 && dDown > maxD) maxD = dDown;
        }
        sheetFw[jIdx] = maxD;
      }
    }

    var sinPsiC = (BC * SQRT_F0) / R_CAM;
    var rShadowPx = focalPx * (sinPsiC / Math.sqrt(Math.max(1e-6, 1.0 - sinPsiC * sinPsiC)));

    return {
      key: key,
      w: gridW,
      h: gridH,
      bhScalePx: bhScalePx,
      rShadowPx: rShadowPx,
      throatX: throatX,
      throatY: throatY,
      impactB: impactB,
      captured: captured,
      sheetHit: sheetHit,
      sheetX: sheetX,
      sheetY: sheetY,
      sheetFw: sheetFw,
      sheetWrap: sheetWrap,
      lz: lzArr,
      d0r: d0r,
      d0a: d0a,
      d0g: d0g,
      d0t: d0t,
      d1r: d1r,
      d1a: d1a,
      d1g: d1g,
      d1t: d1t
    };
  }

  function ensureGeodesicMap(isVector) {
    var bhScalePx = clamp(Math.min(apertureMetrics.height * 0.098, W * 0.044), 13.5, 26.0);
    var focalPx = (bhScalePx * R_CAM) / SQRT_F0;
    var throatX = W * 0.50;
    var throatY = clamp(apertureMetrics.centerY + bhScalePx * 0.14, 120, H * 0.62);

    var gridW = isVector ? Math.min(1080, Math.max(240, Math.ceil(W * 0.78))) : Math.max(2, cols * 2);
    var gridH = isVector ? Math.max(120, Math.round(gridW * (H / Math.max(1, W)))) : Math.max(4, rows * 4);
    var slot = isVector ? 'vector' : 'braille';
    var key = gridW + '|' + gridH + '|' + Math.round(bhScalePx * 10) + '|' + Math.round(throatX) + '|' + Math.round(throatY) + '|' + W + '|' + H;

    var cached = geodesicMaps[slot];
    if (cached && cached.key === key) return cached;

    var built = buildGeodesicMap(gridW, gridH, key, bhScalePx, focalPx, throatX, throatY);
    geodesicMaps[slot] = built;
    return built;
  }
  var phiSampleScratch = { phi: 0, elev: 0, arm: 0, tMod: 1.0 };

  /* Shared sweeping prograde logarithmic spiral phase locking disk streamers to outer isolines */
  function evalSpiralPhase(r, ang, t) {
    return (ang - OMEGA_ARM * t) + 2.55 * Math.log(Math.max(1.4, r) * 0.25 + 0.42) + SP_PHASE0;
  }

  /* ── Unified Coupled Scalar Field: Delicate Slop Loom + 2-Arm Continuous Radiating Disk Spirals ── */
  function evalSheetPhi(x, y, t, useBh, out) {
    var rIso = Math.hypot(x, y);
    var ellBlend = smoothstep(14.5, 5.2, rIso);
    var rCorr = rIso + 0.72 * ellBlend;
    var rRatio = rCorr / Math.max(1e-4, rIso);
    var yScale = 1.0 + 0.55 * ellBlend;
    var xArm = x * rRatio;
    var yArm = y * rRatio * yScale;
    var rArm = Math.hypot(xArm, yArm);
    /* Compensate inner Kerr swirl so sheet spiral phase aligns cleanly with 3D disk azimuth at rim */
    var angArm = Math.atan2(yArm, xArm) + 0.11 * smoothstep(13.5, 5.0, rIso);

    /* F_bg: Rotated 3-octave StudioBraille vnoise + smooth curl warp (airy sweeping curves, zero H/V flats) */
    var sw = 0.048;
    var td = t * 0.075;
    var bx = x * sw;
    var by = y * sw;
    var wx = bx + 0.28 * Math.sin(by * 1.60 + td * 0.52 + 1.15);
    var wy = by + 0.28 * Math.cos(bx * 1.50 - td * 0.46 + 2.35);

    var x1 = wx * 0.8988 - wy * 0.4384;
    var y1 = wx * 0.4384 + wy * 0.8988;
    var x2 = (wx * 0.7986 + wy * 0.6018) * 2.08;
    var y2 = (-wx * 0.6018 + wy * 0.7986) * 2.08;
    var x3 = (wx * 0.4695 - wy * 0.8829) * 4.12;
    var y3 = (wx * 0.8829 + wy * 0.4695) * 4.12;

    var e1 = vnoise(x1 + td * 0.46 + 5.2, y1 + td * 0.26 + 3.4);
    var e2 = vnoise(x2 - td * 0.30 + 14.3, y2 + td * 0.20 + 9.7) * 0.44;
    var e3 = vnoise(x3 + td * 0.15 + 26.8, y3 - td * 0.22 + 19.5) * 0.10;
    var elev = (e1 + e2 + e3) / 1.54;
    var fBg = 3.0 + (elev - 0.50) * 8.6;

    /* F_radiate: Outward-propagating 2-arm log-spiral + well ramp colliding into fBg */
    var sp = evalSpiralPhase(rArm, angArm, t);
    var bhMul = useBh ? 1.0 : 0.0;
    var rimAnchor = useBh ? (0.64 * smoothstep(12.2, 5.6, rArm)) : 0.0;
    var fWell = (useBh ? 1.15 : 0.35) * smoothstep(16.5, 5.5, rArm);
    var armDecay = bhMul * smoothstep(3.2, 5.4, rArm) * smoothstep(20.5, 9.0, rArm);
    var fBgAnchored = fBg * (1.0 - rimAnchor) + 3.0 * rimAnchor;
    var radRipple = bhMul * 0.20 * Math.sin(0.56 * rArm - 1.85 * t) * smoothstep(5.8, 8.8, rArm) * smoothstep(18.0, 9.5, rArm);
    var fRadiate = armDecay * 0.92 * Math.sin(sp) + radRipple;

    var armRidge = Math.max(
      Math.exp(-Math.pow(wrapAngle(sp) / 0.34, 2.0)),
      0.92 * Math.exp(-Math.pow(wrapAngle(sp - Math.PI) / 0.36, 2.0))
    );
    /* Orthogonal rotated low-frequency tangential wave uncorrelated with fBg */
    var tx = x * 0.062 + t * 0.036;
    var ty = y * 0.062 - t * 0.028;
    var tr1 = vnoise(tx * 0.6018 + ty * 0.7986 + 41.7, -tx * 0.7986 + ty * 0.6018 + 19.3);
    var tr2 = vnoise(tx * 1.54 - ty * 1.18 + 73.1, tx * 1.18 + ty * 1.54 + 58.4) * 0.38;
    var tRaw = (tr1 + tr2) / 1.38;
    var tSmooth = smoothstep(0.26, 0.74, tRaw);

    out.phi = fBgAnchored + fWell + fRadiate;
    out.elev = elev;
    out.arm = armRidge * bhMul * smoothstep(4.2, 6.0, rArm) * smoothstep(17.0, 9.0, rArm);
    out.tMod = 0.18 + 0.82 * Math.pow(tSmooth, 1.12);
  }

  function evalContourLum(phi, elev, gPx, vis, halfWMinor, halfWIndex, armBoost, bandOut, tMod) {
    if (vis <= 0.02) {
      if (bandOut) bandOut.bandAlpha = 0.0;
      return 0.0;
    }
    var k = Math.round(phi);
    var dist = Math.abs(phi - k);
    var mod3 = ((k % 3) + 3) % 3;
    var isIndex = mod3 === 0;
    var halfWPx = (isIndex ? halfWIndex : halfWMinor) * (1.0 + 0.20 * (armBoost || 0));
    /* Pure Euclidean pixel distance with smooth gradient floor keeps uniform ribbon width without open-space dropouts */
    var dPx = dist / Math.max(0.0085, gPx);
    if (dPx > halfWPx) {
      if (bandOut) bandOut.bandAlpha = 0.0;
      return 0.0;
    }
    var closeness = 1.0 - (dPx / halfWPx);
    var hasTMod = typeof tMod === 'number';
    var tWave = hasTMod ? tMod : 1.0;
    var bandAlpha = isIndex ? 1.0 : (mod3 === 1 ? 0.78 : 0.62);
    if (bandOut) bandOut.bandAlpha = bandAlpha * (hasTMod ? tWave : (0.62 + 0.38 * elev));
    var baseLum = (isIndex ? 0.94 : 0.86) + (isIndex ? 0.10 : 0.05) * (armBoost || 0);
    var dotGain = hasTMod ? (0.54 + 0.46 * tWave) : (0.78 + 0.22 * elev);
    return clamp(baseLum * Math.pow(closeness, hasTMod ? 1.05 : 1.32) * dotGain, 0.0, 1.0) * vis;
  }

  /* ── Co-Rotating Keplerian Gas & Relativistic Accretion Disk (raytracer-neon Model) ── */
  function diskGas(r, ang, dtEpoch, seed) {
    var omega = OMEGA_ARM * Math.pow(4.1 / Math.max(2.0, r), 0.44);
    var a = ang - omega * dtEpoch;
    var ca = Math.cos(a);
    var sa = Math.sin(a);
    var logR = Math.log(r);
    var n1 = vnoise(ca * 2.1 + seed, sa * 2.1 + logR * 5.2);
    var a2 = a * 2.0 + (n1 - 0.5) * 1.25;
    var n2 = vnoise(Math.cos(a2) * 3.1 + logR * 8.2, Math.sin(a2) * 3.1 + seed * 1.73);
    return n1 * 0.64 + n2 * 0.46;
  }

  function evalDiskRelativistic(r, ang, g, tRet, t, lumOut) {
    lumOut.lum = 0.0;
    lumOut.temp = 0.0;
    if (r <= R_DISK_IN || r >= R_DISK_OUT) return 0.0;

    var innerEdge = smoothstep(R_DISK_IN, R_DISK_IN + 0.55, r);
    var rNorm = r / R_DISK_IN;
    var nt = Math.max(0.0, 1.0 - Math.sqrt(1.0 / rNorm)) / Math.pow(rNorm, 1.24);
    var baseEmis = clamp(nt * 19.5, 0.0, 1.48) * innerEdge;

    /* Coherent prograde CCW rotation (~40 deg over 1.2s calm) locked pixel-for-pixel to sheet spiral arms */
    var tauDisk = t - tRet * 0.10;
    var tauArm = t - tRet * 0.03;
    var spDisk = evalSpiralPhase(r, ang, tauArm);
    var EPOCH = 18.0;
    var c1 = tauDisk / EPOCH;
    var c2 = c1 + 0.5;
    var f1 = c1 - Math.floor(c1);
    var f2 = c2 - Math.floor(c2);
    var w1 = 1.0 - Math.abs(2.0 * f1 - 1.0);
    var w2 = 1.0 - w1;
    var g1 = diskGas(r, ang, f1 * EPOCH, 13.1 * Math.floor(c1));
    var g2 = diskGas(r, ang, f2 * EPOCH, 13.1 * Math.floor(c2) + 57.0);
    var gGas = 0.62 + ((g1 - 0.62) * w1 + (g2 - 0.62) * w2) / Math.max(1e-4, Math.hypot(w1, w2));

    /* Slender twin outer spiral streamers (sp=0 & sp=pi) matched in width & tone to k=3 sheet ribbons */
    var armA = Math.exp(-Math.pow(wrapAngle(spDisk) / 0.24, 2.0));
    var armB = Math.exp(-Math.pow(wrapAngle(spDisk - Math.PI) / 0.25, 2.0));
    var armEnv = Math.max(armA, 0.95 * armB);

    var bodyOuter = smoothstep(6.35, 4.35, r);
    var bodyEdge = bodyOuter * Math.pow(Math.max(0.0, bodyOuter), 0.28);
    var wingFactor = 0.10 + 0.90 * Math.pow(Math.abs(Math.cos(ang)), 1.50);
    var streamerReach = smoothstep(4.4, 5.5, r) * smoothstep(8.5, 5.9, r) * wingFactor;
    var streamerFlux = streamerReach * armEnv * 0.90;

    if (bodyEdge <= 0.005 && streamerFlux <= 0.015) return 0.0;

    var clump = smoothstep(0.24, 0.88, gGas);
    /* Organic spiral-following Keplerian dark shear channels (zero concentric spaghetti rings) */
    var spiralLane = 0.5 + 0.5 * Math.cos(2.0 * spDisk + 1.55 * Math.log(r) + 0.65 * (gGas - 0.5));
    var darkChannel = 0.14 + 0.86 * Math.pow(spiralLane, 1.75);
    var rGap = 3.68 + 0.42 * Math.sin(spDisk + 0.80);
    var midGap = 1.0 - 0.62 * Math.exp(-Math.pow((r - rGap) / 0.44, 2.0));
    var shearCut = darkChannel * midGap;

    /* Single high-contrast trackable CCW orbiting GRAVITY flare (10:00 -> 8:30 -> 7:30 across 01/01b/01c) */
    var dA0 = wrapAngle(ang - (1.85 + OMEGA_ARM * tauDisk));
    var dr0 = (r - 3.85) / 0.34;
    var ds0 = (dA0 * 3.85) / 1.15;
    var flare = 1.75 * Math.exp(-(dr0 * dr0 + ds0 * ds0));

    var texWeight = (0.24 + 1.55 * Math.pow(clump, 1.15)) * shearCut;
    var bodyFlux = baseEmis * bodyEdge * texWeight;

    /* Calibrated filmic Doppler beaming: lush curved cyan-left & violet-right belts + balanced twin outer arms */
    var beam = Math.pow(g, 0.92);
    var preFlux = bodyFlux * (0.60 + 0.46 * beam) + streamerFlux * (0.78 + 0.28 * beam);
    var flux = (preFlux / (1.0 + 0.58 * preFlux)) * 1.24 + flare * innerEdge * bodyEdge * 0.58;

    lumOut.lum = flux;
    lumOut.temp = clamp(0.06 + g * 0.50 + innerEdge * (1.0 - smoothstep(2.2, 4.2, r)) * 0.07 + flare * 0.18, 0.0, 0.94);
    var alphaBody = (0.20 + 0.80 * bodyFlux + flare * 0.46) * innerEdge * bodyEdge;
    var alphaStream = streamerFlux * 0.65;
    return clamp(Math.max(alphaBody, alphaStream), 0.0, 0.92);
  }


  /* ── Shared RGB Gradient Helper for Smooth Shader ── */
  function sampleThermalRgb(stops, tVal) {
    var x = clamp(tVal, 0, 1) * (stops.length - 1);
    var i0 = Math.floor(x);
    var i1 = Math.min(stops.length - 1, i0 + 1);
    var f = x - i0;
    return [
      Math.round(stops[i0][0] + (stops[i1][0] - stops[i0][0]) * f),
      Math.round(stops[i0][1] + (stops[i1][1] - stops[i0][1]) * f),
      Math.round(stops[i0][2] + (stops[i1][2] - stops[i0][2]) * f)
    ];
  }

  var diskSampleScratch = { lum: 0, temp: 0 };
  var sheetBandScratch = { bandAlpha: 0.0 };

  /* ── Unified Frame: Per-Subpixel Schwarzschild Geodesic Shader (Braille OR Smooth Shader) ── */
  function drawFrame(t) {
    if (!ctx || cols === 0 || rows === 0) return;
    var isReader = document.body.classList.contains('reader-open');
    if (isOrbitActive()) return;
    if (isReader && state.readerIsolines === 'off') {
      ctx.clearRect(0, 0, W, H);
      return;
    }
    ctx.clearRect(0, 0, W, H);

    var isLow = isEffectiveLowMotion();
    var useBh = !isReader && !isLow && state.core !== 'well';
    var isLight = isReader ? isReaderLight() : isLightTheme(state.theme);
    var isVector = state.field === 'vector';
    var gMap = ensureGeodesicMap(isVector);

    var gw = gMap.w;
    var gh = gMap.h;
    var impactB = gMap.impactB;
    var captured = gMap.captured;
    var sheetHit = gMap.sheetHit;
    var sheetX = gMap.sheetX;
    var sheetY = gMap.sheetY;
    var sheetFw = gMap.sheetFw;
    var sheetWrap = gMap.sheetWrap;
    var lzArr = gMap.lz;
    var d0r = gMap.d0r;
    var d0a = gMap.d0a;
    var d0g = gMap.d0g;
    var d0t = gMap.d0t;
    var d1r = gMap.d1r;
    var d1a = gMap.d1a;
    var d1g = gMap.d1g;
    var d1t = gMap.d1t;

    var ringW = isVector ? Math.max(0.22, 1.85 / gMap.bhScalePx) : 0.29;

    if (isVector) {
      ensureVecBuffer(gw, gh);
      var imgData = vecBuf.imgData;
      var vCtx = vecBuf.ctx;
      if (!imgData || !vCtx) return;
      var pxData = imgData.data;

      var vTotal = gw * gh;
      ensureScalarBuffers(vecGridBuf, vTotal);
      var vPhi = vecGridBuf.phi;
      var vElev = vecGridBuf.elev;
      var vVis = vecGridBuf.vis;
      var vArm = vecGridBuf.arm;

      for (var vi = 0; vi < vTotal; vi++) {
        if (!captured[vi] && sheetHit[vi]) {
          var vDens = 1.0 - smoothstep(0.62, 1.55, sheetFw[vi]);
          var vv = sheetWrap[vi] * vDens;
          vVis[vi] = vv;
          if (vv > 0.02) {
            evalSheetPhi(sheetX[vi], sheetY[vi], t, useBh, phiSampleScratch);
            vPhi[vi] = phiSampleScratch.phi;
            vElev[vi] = phiSampleScratch.elev;
            vArm[vi] = phiSampleScratch.arm;
          } else {
            vPhi[vi] = 0.0;
            vElev[vi] = 0.0;
            vArm[vi] = 0.0;
          }
        } else {
          vVis[vi] = 0.0;
          vPhi[vi] = 0.0;
          vElev[vi] = 0.0;
          vArm[vi] = 0.0;
        }
      }

      var invStepX = gw / Math.max(1.0, W);
      var invStepY = gh / Math.max(1.0, H);
      var rgbSet = BH_RGB[state.ink] || BH_RGB['slop-loom'];
      var rgbStops = isLight ? rgbSet.light : rgbSet.dark;
      var shadowRgb = isLight ? [11, 22, 48] : [7, 6, 13];
      var aaB = 2.0 / gMap.bhScalePx;

      for (var gy = 0; gy < gh; gy++) {
        var yFrac = gy / Math.max(1, gh - 1);
        var rowBase = gy * gw;
        for (var gx = 0; gx < gw; gx++) {
          var idx = rowBase + gx;
          var cap = captured[idx];
          var bVal = impactB[idx];
          var shadowMix = smoothstep(BC + aaB, BC - aaB, bVal);
          var trans = 1.0;
          var accumLum = 0.0;
          var hotTemp = 0.0;
          var hotWeight = 0.0;

          if (useBh) {
            if (d0r[idx] > 0) {
              var a0 = evalDiskRelativistic(d0r[idx], d0a[idx], d0g[idx], d0t[idx], t, diskSampleScratch);
              var l0 = diskSampleScratch.lum;
              accumLum += trans * l0;
              hotTemp += trans * l0 * diskSampleScratch.temp;
              hotWeight += trans * l0;
              trans *= (1.0 - a0);
            }
            if (!cap && d1r[idx] > 0 && d1r[idx] < 5.6 && trans > 0.02) {
              var d1Fade = smoothstep(5.6, 3.0, d1r[idx]) * 0.80;
              var a1 = evalDiskRelativistic(d1r[idx], d1a[idx], d1g[idx], d1t[idx], t, diskSampleScratch) * d1Fade;
              var l1 = diskSampleScratch.lum * d1Fade;
              accumLum += trans * l1;
              hotTemp += trans * l1 * diskSampleScratch.temp;
              hotWeight += trans * l1;
              trans *= (1.0 - a1);
            }
            var dB = bVal - BC;
            if (dB >= -aaB && dB < ringW * 2.6) {
              var ringTransV = Math.max(trans, 0.55);
              var ringDopp = clamp(0.92 - 0.14 * lzArr[idx], 0.62, 1.28);
              var ringMaskV = smoothstep(BC - aaB * 0.85, BC + aaB * 0.35, bVal);
              var rPulse = Math.exp(-Math.pow(Math.max(0.0, dB) / ringW, 1.5)) * ringDopp * ringMaskV;
              accumLum += ringTransV * rPulse * 0.84;
              hotTemp += ringTransV * rPulse * 0.82;
              hotWeight += ringTransV * rPulse * 0.84;
            }
          }

          var sheetL = 0.0;
          var sheetTransV = (useBh && d0r[idx] > 0) ? Math.max(trans, smoothstep(4.2, 6.0, d0r[idx])) : trans;
          if (shadowMix < 0.99 && vVis[idx] > 0.02 && sheetTransV > 0.02) {
            var pC = vPhi[idx];
            var pL = (gx > 0 && vVis[idx - 1] > 0.02) ? vPhi[idx - 1] : pC;
            var pR = (gx + 1 < gw && vVis[idx + 1] > 0.02) ? vPhi[idx + 1] : pC;
            var pU = (gy > 0 && vVis[idx - gw] > 0.02) ? vPhi[idx - gw] : pC;
            var pD = (gy + 1 < gh && vVis[idx + gw] > 0.02) ? vPhi[idx + gw] : pC;
            var dX = (gx > 0 && gx + 1 < gw && vVis[idx - 1] > 0.02 && vVis[idx + 1] > 0.02) ? 0.5 * (pR - pL) : (pR - pL);
            var dY = (gy > 0 && gy + 1 < gh && vVis[idx - gw] > 0.02 && vVis[idx + gw] > 0.02) ? 0.5 * (pD - pU) : (pD - pU);
            var gPxV = Math.hypot(dX * invStepX, dY * invStepY);
            sheetL = evalContourLum(pC, vElev[idx], gPxV, vVis[idx], 3.2, 4.2, vArm[idx]);
          }

          var outOff = idx * 4;
          var totalL = accumLum + (1.0 - shadowMix) * sheetTransV * sheetL * (useBh ? 0.80 : 0.94);

          if (shadowMix > 0.01) {
            var diskR = hotWeight > 0.01 ? sampleThermalRgb(rgbStops, hotTemp / hotWeight) : shadowRgb;
            var sColMix = sampleThermalRgb(rgbStops, clamp(0.15 + yFrac * 0.55, 0.0, 0.72));
            var outerC = hotWeight > 0.01
              ? [
                sColMix[0] * (1.0 - clamp(accumLum / (totalL + 1e-4), 0.0, 1.0)) + diskR[0] * clamp(accumLum / (totalL + 1e-4), 0.0, 1.0),
                sColMix[1] * (1.0 - clamp(accumLum / (totalL + 1e-4), 0.0, 1.0)) + diskR[1] * clamp(accumLum / (totalL + 1e-4), 0.0, 1.0),
                sColMix[2] * (1.0 - clamp(accumLum / (totalL + 1e-4), 0.0, 1.0)) + diskR[2] * clamp(accumLum / (totalL + 1e-4), 0.0, 1.0)
              ]
              : sColMix;
            var outerA = clamp(totalL * (isLight ? 235 : 225), 0, 255);
            var shDiskA = clamp(accumLum * 0.92, 0.0, 0.96);
            var shBgW = clamp(trans * 0.92, 0.0, 1.0);
            var shR = clamp(shadowRgb[0] * shBgW + diskR[0] * shDiskA, 0, 255);
            var shG = clamp(shadowRgb[1] * shBgW + diskR[1] * shDiskA, 0, 255);
            var shB = clamp(shadowRgb[2] * shBgW + diskR[2] * shDiskA, 0, 255);
            pxData[outOff] = Math.round(outerC[0] * (1.0 - shadowMix) + shR * shadowMix);
            pxData[outOff + 1] = Math.round(outerC[1] * (1.0 - shadowMix) + shG * shadowMix);
            pxData[outOff + 2] = Math.round(outerC[2] * (1.0 - shadowMix) + shB * shadowMix);
            pxData[outOff + 3] = Math.round(outerA * (1.0 - shadowMix) + 242.0 * shadowMix);
            continue;
          }

          if (totalL <= 0.008) {
            pxData[outOff + 3] = 0;
            continue;
          }

          var sCol = sampleThermalRgb(rgbStops, clamp(0.15 + yFrac * 0.55, 0.0, 0.72));
          var dCol = hotWeight > 0.01 ? sampleThermalRgb(rgbStops, hotTemp / hotWeight) : sCol;
          var mixD = clamp(accumLum / (totalL + 1e-4), 0.0, 1.0);
          pxData[outOff] = Math.round(sCol[0] * (1.0 - mixD) + dCol[0] * mixD);
          pxData[outOff + 1] = Math.round(sCol[1] * (1.0 - mixD) + dCol[1] * mixD);
          pxData[outOff + 2] = Math.round(sCol[2] * (1.0 - mixD) + dCol[2] * mixD);
          pxData[outOff + 3] = Math.round(clamp(totalL * (isLight ? 235 : 225), 0, 255));
        }
      }

      vCtx.putImageData(imgData, 0, 0);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(vecBuf.canvas, 0, 0, W, H);
      ctx.restore();
      return;
    }

    /* ── Layer 1: Authentic Character-Cell StudioBraille RAMP Isolines + 7-Bucket Bright Falloff
       ── Layer 2: Rotating Character-Cell RAMP_BH Relativistic Accretion Disk & Photon Ring ── */
    var cCols = cols + 1;
    var cRows = rows + 1;
    var nCorners = cCols * cRows;
    ensureScalarBuffers(sheetGridBuf, nCorners);
    var sPhi = sheetGridBuf.phi;
    var sElev = sheetGridBuf.elev;
    var sVis = sheetGridBuf.vis;
    var sArm = sheetGridBuf.arm;
    var sTMod = sheetGridBuf.tMod;

    for (var gyC = 0; gyC < cRows; gyC++) {
      var scBy = Math.min(gh - 1, gyC * 4);
      var scRow = gyC * cCols;
      for (var gxC = 0; gxC < cCols; gxC++) {
        var scBx = Math.min(gw - 1, gxC * 2);
        var scGIdx = scBy * gw + scBx;
        var scIdx = scRow + gxC;
        if (!captured[scGIdx] && sheetHit[scGIdx]) {
          var scDens = 1.0 - smoothstep(0.62, 1.55, sheetFw[scGIdx]);
          var scV = sheetWrap[scGIdx] * scDens;
          sVis[scIdx] = scV;
          if (scV > 0.02) {
            evalSheetPhi(sheetX[scGIdx], sheetY[scGIdx], t, useBh, phiSampleScratch);
            sPhi[scIdx] = phiSampleScratch.phi;
            sElev[scIdx] = phiSampleScratch.elev;
            sArm[scIdx] = phiSampleScratch.arm;
            sTMod[scIdx] = phiSampleScratch.tMod;
          } else {
            sPhi[scIdx] = 0.0;
            sElev[scIdx] = 0.0;
            sArm[scIdx] = 0.0;
            sTMod[scIdx] = 0.0;
          }
        } else {
          sVis[scIdx] = 0.0;
          sPhi[scIdx] = 0.0;
          sElev[scIdx] = 0.0;
          sArm[scIdx] = 0.0;
          sTMod[scIdx] = 0.0;
        }
      }
    }

    var sheetBuckets = [[], [], [], [], [], [], [], []];
    var bhBuckets = [[], [], [], [], [], []];
    var invCw = 1.0 / cw;
    var invCh = 1.0 / ch;

    for (var cy = 0; cy < rows; cy++) {
      var py = cy * ch;
      var by0 = cy * 4;
      var cRow0 = cy * cCols;
      var cRow1 = (cy + 1) * cCols;
      for (var cx = 0; cx < cols; cx++) {
        var px = cx * cw;
        var bx0 = cx * 2;

        var i00 = cRow0 + cx;
        var i10 = i00 + 1;
        var i01 = cRow1 + cx;
        var i11 = i01 + 1;
        var v00 = sVis[i00];
        var v10 = sVis[i10];
        var v01 = sVis[i01];
        var v11 = sVis[i11];
        var cellAllSheet = (v00 > 0.02 && v10 > 0.02 && v01 > 0.02 && v11 > 0.02);
        var cellAnySheet = cellAllSheet || (v00 > 0.02 || v10 > 0.02 || v01 > 0.02 || v11 > 0.02);

        var p00 = 0.0;
        var p10 = 0.0;
        var p01 = 0.0;
        var p11 = 0.0;
        var e00 = 0.0;
        var e10 = 0.0;
        var e01 = 0.0;
        var e11 = 0.0;
        var a00 = 0.0;
        var a10 = 0.0;
        var a01 = 0.0;
        var a11 = 0.0;
        var t00 = 0.0;
        var t10 = 0.0;
        var t01 = 0.0;
        var t11 = 0.0;
        var gPxC = 0.024;
        if (cellAllSheet) {
          p00 = sPhi[i00];
          p10 = sPhi[i10];
          p01 = sPhi[i01];
          p11 = sPhi[i11];
          e00 = sElev[i00];
          e10 = sElev[i10];
          e01 = sElev[i01];
          e11 = sElev[i11];
          a00 = sArm[i00];
          a10 = sArm[i10];
          a01 = sArm[i01];
          a11 = sArm[i11];
          t00 = sTMod[i00];
          t10 = sTMod[i10];
          t01 = sTMod[i01];
          t11 = sTMod[i11];
          var cdx = 0.5 * ((p10 - p00) + (p11 - p01));
          var cdy = 0.5 * ((p01 - p00) + (p11 - p10));
          gPxC = Math.hypot(cdx * invCw, cdy * invCh);
        }

        var dLumSum = 0.0;
        var bhPeakLum = 0.0;
        var sumTemp = 0.0;
        var sumWeight = 0.0;
        var hasCrispRing = false;
        var cellTransSum = 0.0;
        var cellSamples = 0;

        for (var sy = 0; sy < 4; sy++) {
          var by = by0 + sy;
          if (by >= gh) continue;
          var rBase = by * gw;
          for (var sx = 0; sx < 2; sx++) {
            var bx = bx0 + sx;
            if (bx >= gw) continue;
            var sIdx = rBase + bx;
            var sCap = captured[sIdx];
            var sTrans = 1.0;
            var dLum = 0.0;
            var dTempAcc = 0.0;
            var dWeightAcc = 0.0;
            var ringHit = 0.0;

            if (useBh) {
              if (d0r[sIdx] > 0) {
                var da0 = evalDiskRelativistic(d0r[sIdx], d0a[sIdx], d0g[sIdx], d0t[sIdx], t, diskSampleScratch);
                var dl0 = diskSampleScratch.lum;
                dLum += sTrans * dl0;
                dTempAcc += sTrans * dl0 * diskSampleScratch.temp;
                dWeightAcc += sTrans * dl0;
                sTrans *= (1.0 - da0);
              }
              if (!sCap && d1r[sIdx] > 0 && d1r[sIdx] < 5.6 && sTrans > 0.04) {
                var sd1Fade = smoothstep(5.6, 3.0, d1r[sIdx]) * 0.80;
                var da1 = evalDiskRelativistic(d1r[sIdx], d1a[sIdx], d1g[sIdx], d1t[sIdx], t, diskSampleScratch) * sd1Fade;
                var dl1 = diskSampleScratch.lum * sd1Fade;
                dLum += sTrans * dl1;
                dTempAcc += sTrans * dl1 * diskSampleScratch.temp;
                dWeightAcc += sTrans * dl1;
                sTrans *= (1.0 - da1);
              }
              if (isLight && sCap) {
                dLum = 0.0;
                ringHit = 0.0;
              } else if (!sCap) {
                var brRingW = isLight ? 0.42 : 0.29;
                var sdB = impactB[sIdx] - BC;
                if (sdB >= -0.04 && sdB < (isLight ? 0.85 : 0.64)) {
                  var ringTrans = Math.max(sTrans, 0.55);
                  var rDopp = clamp(0.92 - 0.14 * lzArr[sIdx], isLight ? 0.82 : 0.62, 1.28);
                  ringHit = Math.exp(-Math.pow(Math.max(0.0, sdB) / brRingW, 1.6)) * rDopp;
                  dLum += ringTrans * ringHit * 0.88;
                  dTempAcc += ringTrans * ringHit * 0.84;
                  dWeightAcc += ringTrans * ringHit * 0.88;
                }
              }

              var ringCut = isLight ? 0.18 : 0.28;
              dLumSum += dLum;
              if (dLum > bhPeakLum) bhPeakLum = dLum;
              if (ringHit > ringCut) hasCrispRing = true;
              if (dLum > 0.05 && dWeightAcc > 0.01) {
                sumTemp += dTempAcc / dWeightAcc;
                sumWeight += 1.0;
              }
            }

            var sheetTransS = (useBh && d0r[sIdx] > 0) ? Math.max(sTrans, smoothstep(4.2, 6.0, d0r[sIdx])) : sTrans;
            cellTransSum += sheetTransS;
            cellSamples++;
          }
        }

        var bhIdx = 0;
        if (useBh) {
          var cellBhLum = clamp((dLumSum * 0.125) * 0.42 + bhPeakLum * 0.68, 0.0, 1.35);
          if (cellBhLum > 0.09 || hasCrispRing) {
            bhIdx = hasCrispRing
              ? Math.max(6, Math.min(8, Math.floor(Math.min(0.999, cellBhLum) * 8) + 1))
              : Math.min(8, Math.max(1, Math.floor(Math.min(0.999, cellBhLum * 0.96) * 8) + 1));
            var meanT = sumWeight > 0 ? (sumTemp / sumWeight) : 0.42;
            var bhTier;
            if ((hasCrispRing && meanT > 0.66) || (bhPeakLum > 0.88 && meanT > 0.66)) {
              bhTier = 5;
            } else if ((bhPeakLum > 0.62 && meanT > 0.53) || (hasCrispRing && meanT > 0.50)) {
              bhTier = 4;
            } else if (bhPeakLum <= 0.24) {
              bhTier = 0;
            } else if (meanT <= 0.45 && bhPeakLum <= 0.54) {
              bhTier = 1;
            } else if (meanT <= 0.51) {
              bhTier = 2;
            } else {
              bhTier = 3;
            }
            bhBuckets[bhTier].push(px, py, RAMP_BH[bhIdx]);
          }
        }

        var cellTrans = cellSamples > 0 ? (cellTransSum / cellSamples) : 1.0;
        if (bhIdx === 0 && cellAnySheet && cellTrans > 0.05) {
          var cBy = Math.min(gh - 1, by0 + 2);
          var cBx = Math.min(gw - 1, bx0);
          var cIdx = cBy * gw + cBx;
          if (!captured[cIdx]) {
            var cellVal = 0.0;
            sheetBandScratch.bandAlpha = 0.0;
            if (cellAllSheet) {
              var phiC = 0.25 * (p00 + p10 + p01 + p11);
              var elevC = 0.25 * (e00 + e10 + e01 + e11);
              var visC = 0.25 * (v00 + v10 + v01 + v11);
              var armC = 0.25 * (a00 + a10 + a01 + a11);
              var tModC = 0.25 * (t00 + t10 + t01 + t11);
              cellVal = evalContourLum(phiC, elevC, gPxC, visC, 11.5, 14.5, armC, sheetBandScratch, tModC) * cellTrans;
            } else if (sheetHit[cIdx]) {
              var subDens = 1.0 - smoothstep(0.62, 1.55, sheetFw[cIdx]);
              var subVis = sheetWrap[cIdx] * subDens;
              if (subVis > 0.02) {
                evalSheetPhi(sheetX[cIdx], sheetY[cIdx], t, useBh, phiSampleScratch);
                cellVal = evalContourLum(phiSampleScratch.phi, phiSampleScratch.elev, 0.032, subVis, 11.5, 14.5, phiSampleScratch.arm, sheetBandScratch, phiSampleScratch.tMod) * cellTrans;
              }
            }
            var eff = clamp(cellVal * (0.34 + 0.66 * sheetBandScratch.bandAlpha) * 1.42, 0.0, 1.0);
            if (eff > 0.055) {
              var sBucket = Math.min(7, Math.max(1, Math.floor(Math.min(0.999, eff) * 7) + 1));
              sheetBuckets[sBucket].push(px, py, RAMP[sBucket]);
            }
          }
        }
      }
    }

    ctx.textBaseline = 'top';

    var preset = INK_PRESETS[state.ink] || INK_PRESETS['slop-loom'];
    var stops = isLight ? preset.light : preset.dark;
    var vGrad = ctx.createLinearGradient(0, 0, 0, H);
    for (var s = 0; s < stops.length; s++) {
      vGrad.addColorStop(s / Math.max(1, stops.length - 1), stops[s]);
    }
    var thermalSet = BH_THERMAL[state.ink] || BH_THERMAL['slop-loom'];
    var tiers = isLight ? thermalSet.light : thermalSet.dark;

    ctx.font = "13px 'JetBrains Mono', 'Share Tech Mono', ui-monospace, monospace";

    /* Layer 1: Exact 7-Bucket StudioBraille Alpha Falloff over vertical gradient */
    var readerFade = (isReader || isLow) ? 0.82 : 0.92;
    ctx.fillStyle = vGrad;
    for (var k = 1; k < 8; k++) {
      var sList = sheetBuckets[k];
      if (!sList.length) continue;
      var frac = (k - 1) / 6;
      ctx.globalAlpha = clamp((0.18 + 0.78 * Math.pow(frac, 1.18)) * (isLight ? 0.96 : 1.0) * readerFade, 0.12, 0.90);
      for (var bi = 0; bi < sList.length; bi += 3) {
        ctx.fillText(sList[bi + 2], sList[bi], sList[bi + 1]);
      }
    }

    /* Solid opaque carved event-horizon silhouette matching background (#eef4fb Light / #07060d Dark) behind Layer 2 front belt */
    if (!isReader && !isLow && (isLight || useBh)) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(gMap.throatX, gMap.throatY, gMap.rShadowPx * (isLight ? 0.94 : 0.985), 0, TWO_PI);
      ctx.fillStyle = isLight ? '#eef4fb' : '#07060d';
      ctx.globalAlpha = isLight ? (useBh ? 0.98 : 0.74) : 0.96;
      ctx.fill();
      ctx.restore();
    }

    /* Layer 2: 6-Tier Doppler-Split Rotating Relativistic Accretion Disk & Photon Ring */
    var bhDim = isReader ? 0.84 : 0.92;
    for (var ti = 0; ti < 6; ti++) {
      var list = bhBuckets[ti];
      if (!list.length) continue;
      if (ti === 0) {
        ctx.fillStyle = vGrad;
        ctx.globalAlpha = (isLight ? 0.30 : 0.32) * bhDim;
      } else if (ti === 1) {
        ctx.fillStyle = tiers[0].color;
        ctx.globalAlpha = 0.62 * bhDim;
      } else if (ti === 2) {
        ctx.fillStyle = tiers[1].right || tiers[1].color;
        ctx.globalAlpha = (isLight ? 0.82 : 0.84) * bhDim;
      } else if (ti === 3) {
        ctx.fillStyle = tiers[1].left || tiers[2].color;
        ctx.globalAlpha = 0.88 * bhDim;
      } else if (ti === 4) {
        ctx.fillStyle = tiers[2].color;
        ctx.globalAlpha = 0.96 * bhDim;
      } else {
        ctx.fillStyle = tiers[3].color;
        ctx.globalAlpha = 0.98 * bhDim;
        ctx.shadowColor = tiers[3].glow || '#38bdf8';
        ctx.shadowBlur = isLight ? 2.6 : 2.2;
      }
      for (var i = 0; i < list.length; i += 3) {
        ctx.fillText(list[i + 2], list[i], list[i + 1]);
      }
      if (ti === 5) {
        ctx.shadowBlur = 0;
        ctx.shadowColor = 'transparent';
      }
    }
    ctx.globalAlpha = 1;
  }

  function stopAvatarSeal() {
    if (avatarStop) {
      avatarStop();
      avatarStop = null;
    }
  }

  function stopBrailleLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function getActiveSpeedAndCadence() {
    if (reducedQuery.matches) return { mult: 0, interval: 60 };
    if (document.body.classList.contains('reader-open')) {
      if (state.readerIsolines !== 'calm') return { mult: 0, interval: 60 };
      return { mult: READER_EXTRA_CALM_SPEED, interval: 54 };
    }
    if (state.lowMotion || state.motion === 'low') {
      return { mult: state.motion === 'paused' ? 0 : READER_EXTRA_CALM_SPEED, interval: 54 };
    }
    return { mult: MOTION_SPEED[state.motion] || 0, interval: 32 };
  }

  function startLoop() {
    if (isOrbitActive()) return;
    if (rafId !== null) return;
    lastTime = performance.now();
    lastDraw = 0;

    function tick(now) {
      if (isOrbitActive()) {
        rafId = null;
        return;
      }
      var cfg = getActiveSpeedAndCadence();
      if (cfg.mult === 0) {
        rafId = null;
        return;
      }
      rafId = requestAnimationFrame(tick);
      if (document.hidden) {
        lastTime = now;
        return;
      }
      if (now - lastDraw < cfg.interval) return;
      var dt = Math.min(0.08, Math.max(0.001, (now - lastTime) * 0.001));
      lastTime = now;
      lastDraw = now;

      simTime += dt * cfg.mult;
      drawFrame(simTime);
    }

    rafId = requestAnimationFrame(tick);
  }

  /* ── Synchronized Mini Hexagonal Feathered Braille Seal ── */
  function mountHexSeal(el) {
    if (!el) return function () {};
    var running = true;
    var id = 0;
    var last = 0;

    function draw(now) {
      if (!running || document.body.classList.contains('reader-open')) {
        id = 0;
        return;
      }
      id = requestAnimationFrame(draw);
      if (now - last < 55) return;
      last = now;

      var size = 66;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (el.width !== Math.round(size * dpr)) {
        el.width = Math.round(size * dpr);
        el.height = Math.round(size * dpr);
      }
      var c = el.getContext('2d');
      if (!c) return;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, size, size);

      var cellW = 5;
      var cellH = 9;
      var nC = Math.floor(size / cellW);
      var nR = Math.floor(size / cellH);
      var phase = (reducedQuery.matches || state.motion === 'paused') ? 0 : (simTime * 0.9);

      var preset = INK_PRESETS[state.ink] || INK_PRESETS['slop-loom'];
      var stops = isLightTheme(state.theme) ? preset.light : preset.dark;
      var grad = c.createLinearGradient(0, 0, 0, size);
      for (var s = 0; s < stops.length; s++) {
        grad.addColorStop(s / Math.max(1, stops.length - 1), stops[s]);
      }

      if (state.field === 'vector') {
        var cxS = size * 0.5;
        var cyS = size * 0.5;
        c.save();
        c.translate(cxS, cyS);
        c.rotate(-0.14);
        c.strokeStyle = grad;
        for (var rIdx = 0; rIdx < 3; rIdx++) {
          var rxE = 15 + rIdx * 6.5;
          var ryE = 4.6 + rIdx * 2.2;
          c.lineWidth = rIdx === 0 ? 1.4 : 0.85;
          c.globalAlpha = 0.78 - rIdx * 0.20;
          c.beginPath();
          c.ellipse(0, 0, rxE, ryE, 0, 0, TWO_PI);
          c.stroke();
        }
        /* Event horizon disc & glowing photon ring */
        c.fillStyle = isLightTheme(state.theme) ? '#eef4fb' : '#07060d';
        c.globalAlpha = 1;
        c.beginPath();
        c.arc(0, 0, 8.6, 0, TWO_PI);
        c.fill();
        c.strokeStyle = stops[2] || '#75fbfd';
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(0, 0, 9.4, 0, TWO_PI);
        c.stroke();
        /* Orbiting foreground plasma highlight */
        c.strokeStyle = stops[2] || '#75fbfd';
        c.lineWidth = 1.6;
        c.globalAlpha = 0.92;
        c.beginPath();
        c.ellipse(0, 0, 16, 4.8, 0, 0.15 + Math.sin(phase) * 0.12, Math.PI - 0.15 + Math.sin(phase) * 0.12);
        c.stroke();
        c.restore();
      } else {
        c.fillStyle = grad;
        c.font = "9px 'JetBrains Mono', monospace";
        c.textBaseline = 'top';

        for (var ry = 0; ry < nR; ry++) {
          var ny = (ry / (nR - 1) - 0.5) * 2.15;
          for (var rx = 0; rx < nC; rx++) {
            var nx = (rx / (nC - 1) - 0.5) * 2.15;
            var r = Math.hypot(nx, ny);
            var rDisk = Math.hypot(nx, ny * 2.1);
            if (r < 0.34 || r > 1.18) continue;
            var u = 2.4 * Math.log(rDisk + 0.25) + phase;
            var d = Math.abs(u - Math.round(u));
            var l = d < 0.34 ? (1 - d / 0.34) * 0.82 : 0;
            if (Math.abs(r - 0.42) < 0.13) l = Math.max(l, 0.96);
            if (l <= 0.12) continue;
            var idx = Math.min(7, Math.max(1, Math.floor(l * 8)));
            c.globalAlpha = 0.22 + 0.76 * (idx / 7);
            c.fillText(RAMP[idx], rx * cellW + 1, ry * cellH + 1);
          }
        }
      }
      c.globalAlpha = 1;

      if (reducedQuery.matches || state.motion === 'paused') {
        cancelAnimationFrame(id);
        id = 0;
      }
    }

    id = requestAnimationFrame(draw);
    return function () {
      running = false;
      if (id) cancelAnimationFrame(id);
    };
  }

  function createEngine(options) {
    opts = options || {};
    canvas = opts.canvas || document.getElementById('braille-well-canvas');
    if (canvas) ctx = canvas.getContext('2d', { alpha: true });
    return {
      setState: function (nextState) {
        state = Object.assign({}, state, nextState || {});
      },
      resize: resize,
      measureAperture: measureAperture,
      drawFrame: function () { drawFrame(simTime); },
      clear: function () { if (ctx) ctx.clearRect(0, 0, W, H); },
      startLoop: startLoop,
      stopLoop: stopBrailleLoop,
      mountAvatarSeal: function (el) {
        stopAvatarSeal();
        avatarStop = mountHexSeal(el);
        return avatarStop;
      },
      stopAvatarSeal: stopAvatarSeal,
      getSimTime: function () { return simTime; }
    };
  }

  window.SignalBraille = {
    INK_PRESETS: INK_PRESETS,
    BH_THERMAL: BH_THERMAL,
    BH_RGB: BH_RGB,
    MOTION_SPEED: MOTION_SPEED,
    READER_EXTRA_CALM_SPEED: READER_EXTRA_CALM_SPEED,
    createEngine: createEngine
  };
})();
