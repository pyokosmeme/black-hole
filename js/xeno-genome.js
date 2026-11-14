/**
 * XenoGenome — procedural genome, body-plan presets, share-code codec,
 * and local specimen vault for Xeno Rock.
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'xeno_rock_vault_v1';

  var PLANS = [
    {
      id: 0,
      code: 'I · BEAD',
      chambers: [1.0, 0.72, 0.44],
      elongation: [1.18, 1.06, 0.92],
      tentacles: 8,
      fins: 4,
      petals: 8,
      hue: 0.50,
      coreHue: 0.92,
      lattice: 1.0
    },
    {
      id: 1,
      code: 'II · HELM',
      chambers: [1.22, 0.64, 0.36],
      elongation: [0.92, 1.24, 1.15],
      tentacles: 6,
      fins: 2,
      petals: 10,
      hue: 0.57,
      coreHue: 0.08,
      lattice: 1.25
    },
    {
      id: 2,
      code: 'III · TRIPOD',
      chambers: [0.95, 0.85, 0.58],
      elongation: [1.05, 1.05, 1.05],
      tentacles: 9,
      fins: 3,
      petals: 6,
      hue: 0.44,
      coreHue: 0.84,
      lattice: 0.9
    },
    {
      id: 3,
      code: 'IV · SHELL',
      chambers: [1.30, 0.92, 0.52],
      elongation: [0.84, 0.95, 1.12],
      tentacles: 7,
      fins: 5,
      petals: 12,
      hue: 0.74,
      coreHue: 0.48,
      lattice: 1.35
    },
    {
      id: 4,
      code: 'V · SPINDLE',
      chambers: [0.78, 0.58, 0.34],
      elongation: [1.55, 1.42, 1.30],
      tentacles: 6,
      fins: 6,
      petals: 6,
      hue: 0.36,
      coreHue: 0.54,
      lattice: 0.85
    },
    {
      id: 5,
      code: 'VI · BARREL',
      chambers: [1.12, 1.08, 0.74],
      elongation: [1.10, 1.10, 0.95],
      tentacles: 10,
      fins: 4,
      petals: 9,
      hue: 0.83,
      coreHue: 0.38,
      lattice: 1.15
    }
  ];

  var DEFAULT_GENOME = {
    plan: 0,
    seed: 4207,
    ornate: 0.58,
    geom: 0.55,
    plates: 0.48,
    length: 0.56,
    necks: 0.50,
    flare: 0.52,
    taper: 0.50,
    vanes: 0.55
  };

  var SLIDER_KEYS = [
    'ornate',
    'geom',
    'plates',
    'length',
    'necks',
    'flare',
    'taper',
    'vanes'
  ];

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function mulberry32(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function normalize(raw) {
    var src = raw || {};
    var out = {
      plan: clamp(Math.round(Number(src.plan) || 0), 0, PLANS.length - 1),
      seed: ((Number(src.seed) || DEFAULT_GENOME.seed) >>> 0) % 99991 + 1
    };
    if (src.seed !== undefined && !isNaN(Number(src.seed))) {
      var s = Math.abs(Math.floor(Number(src.seed)));
      out.seed = clamp(s || 1, 1, 99999);
    }
    for (var i = 0; i < SLIDER_KEYS.length; i++) {
      var k = SLIDER_KEYS[i];
      var val = Number(src[k]);
      out[k] = clamp(isNaN(val) ? DEFAULT_GENOME[k] : val, 0, 1);
    }
    return out;
  }

  function random(rngOrSeed) {
    var rng = typeof rngOrSeed === 'function'
      ? rngOrSeed
      : mulberry32(rngOrSeed !== undefined ? rngOrSeed : Math.floor(Math.random() * 99990) + 1);
    var g = {
      plan: Math.floor(rng() * PLANS.length),
      seed: Math.floor(rng() * 99990) + 1
    };
    for (var i = 0; i < SLIDER_KEYS.length; i++) {
      g[SLIDER_KEYS[i]] = Number((0.15 + rng() * 0.78).toFixed(2));
    }
    return normalize(g);
  }

  function deriveTraits(genome) {
    var g = normalize(genome);
    var p = PLANS[g.plan];
    var rng = mulberry32(g.seed + g.plan * 7919);

    var neckScale = 0.65 + g.necks * 0.85;
    var r0 = p.chambers[0] * (0.85 + g.flare * 0.35);
    var r1 = p.chambers[1] * (0.82 + (1 - g.taper * 0.45) * 0.32);
    var r2 = p.chambers[2] * (0.78 + (1 - g.taper * 0.55) * 0.34);

    var l0 = r0 * p.elongation[0] * (0.82 + g.length * 0.38);
    var l1 = r1 * p.elongation[1] * (0.82 + g.length * 0.44);
    var l2 = r2 * p.elongation[2] * (0.82 + g.length * 0.48);

    var gap01 = (l0 + l1) * (0.68 + 0.14 * neckScale);
    var gap12 = (l1 + l2) * (0.66 + 0.14 * neckScale);

    var hueJitter = (rng() - 0.5) * 0.16;
    var shellHue = (p.hue + hueJitter + 1) % 1;
    var coreHue = (p.coreHue + (rng() - 0.5) * 0.14 + 1) % 1;

    return {
      genome: g,
      plan: p,
      radii: [r0, r1, r2],
      lengths: [l0, l1, l2],
      centersZ: [0.35 * l0, -gap01 + 0.35 * l0, -gap01 - gap12 + 0.35 * l0],
      tentacleCount: clamp(Math.round(p.tentacles * (0.65 + g.ornate * 0.65)), 4, 12),
      tentacleLength: 2.2 + g.length * 3.8 + rng() * 0.6,
      tentacleRadius: 0.055 + (1 - g.taper) * 0.055,
      finCount: clamp(Math.round(p.fins * (0.6 + g.vanes * 0.7)), 2, 6),
      finSpan: 0.75 + g.vanes * 1.35,
      petalCount: clamp(Math.round(p.petals * (0.7 + g.ornate * 0.55)), 4, 14),
      petalSize: 0.45 + g.flare * 0.85,
      plateDensity: g.plates,
      spikeCount: clamp(Math.round(6 + g.geom * 18), 4, 24),
      poreScale: (4.0 + g.geom * 7.5) * p.lattice,
      shellHue: shellHue,
      coreHue: coreHue,
      magFreq: 14 + Math.round(rng() * 88),
      heatLevel: 0.55 + g.ornate * 0.35 + rng() * 0.25,
      rngSeed: g.seed
    };
  }

  /** Encode genome into a compact deterministic share string: XP1.<base36> */
  function encode(genome) {
    var g = normalize(genome);
    var parts = [
      g.plan.toString(36),
      g.seed.toString(36)
    ];
    var packed = 0;
    for (var i = 0; i < SLIDER_KEYS.length; i++) {
      var q = clamp(Math.round(g[SLIDER_KEYS[i]] * 99), 0, 99);
      parts.push((q < 10 ? '0' : '') + q.toString(10));
      packed ^= q << (i % 4);
    }
    var chk = (g.seed + g.plan * 13 + packed) % 1296;
    return 'XP1.' + parts[0] + '.' + parts[1] + '.' + parts.slice(2).join('') + '.' + chk.toString(36);
  }

  /** Decode XP1 share code, returning normalized genome or null if malformed. */
  function decode(str) {
    if (typeof str !== 'string') return null;
    var trimmed = str.trim();
    var m = /^XP1\.([0-9a-z]+)\.([0-9a-z]+)\.([0-9]{16})\.([0-9a-z]+)$/i.exec(trimmed);
    if (!m) return null;
    var plan = parseInt(m[1], 36);
    var seed = parseInt(m[2], 36);
    if (isNaN(plan) || isNaN(seed) || plan < 0 || plan >= PLANS.length) return null;
    var digits = m[3];
    var out = { plan: plan, seed: seed };
    var packed = 0;
    for (var i = 0; i < SLIDER_KEYS.length; i++) {
      var q = parseInt(digits.slice(i * 2, i * 2 + 2), 10);
      out[SLIDER_KEYS[i]] = clamp(q / 99, 0, 1);
      packed ^= q << (i % 4);
    }
    var expectedChk = ((seed + plan * 13 + packed) % 1296).toString(36);
    if (m[4].toLowerCase() !== expectedChk.toLowerCase()) return null;
    return normalize(out);
  }

  function defaultVault() {
    return [
      { id: 'xr-01', tag: 'XR-01', code: encode(DEFAULT_GENOME) },
      {
        id: 'xr-02',
        tag: 'XR-02',
        code: encode({
          plan: 3, seed: 8819, ornate: 0.78, geom: 0.82, plates: 0.85,
          length: 0.44, necks: 0.36, flare: 0.84, taper: 0.38, vanes: 0.72
        })
      },
      {
        id: 'xr-03',
        tag: 'XR-03',
        code: encode({
          plan: 4, seed: 1903, ornate: 0.42, geom: 0.35, plates: 0.25,
          length: 0.90, necks: 0.82, flare: 0.30, taper: 0.78, vanes: 0.88
        })
      }
    ];
  }

  function loadVault() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultVault();
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || !parsed.length) return defaultVault();
      return parsed.filter(function (entry) {
        return entry && typeof entry.code === 'string' && decode(entry.code);
      });
    } catch (_) {
      return defaultVault();
    }
  }

  function persistVault(list) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 16)));
      }
    } catch (_) {}
  }

  function saveToVault(genome, tag) {
    var code = encode(genome);
    var list = loadVault();
    var label = (tag || ('XR-' + String(list.length + 1).padStart(2, '0'))).slice(0, 14).toUpperCase();
    var item = { id: 'xr-' + Date.now().toString(36), tag: label, code: code };
    list.unshift(item);
    persistVault(list.slice(0, 16));
    return loadVault();
  }

  function removeFromVault(id) {
    var list = loadVault().filter(function (entry) { return entry.id !== id; });
    persistVault(list);
    return list;
  }

  global.XenoGenome = {
    PLANS: PLANS,
    SLIDER_KEYS: SLIDER_KEYS,
    DEFAULT_GENOME: normalize(DEFAULT_GENOME),
    mulberry32: mulberry32,
    normalize: normalize,
    random: random,
    deriveTraits: deriveTraits,
    encode: encode,
    decode: decode,
    loadVault: loadVault,
    saveToVault: saveToVault,
    removeFromVault: removeFromVault
  };
})(window);
