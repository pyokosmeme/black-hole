/**
 * XenoGenome — Xenolithodes morphology genome schema (GEN 31), XP1 share-code codec,
 * JSON single/library import/export, and localStorage vault ('xenolithodes.saved.v1').
 */
(function (global) {
  'use strict';

  var GEN = 31;
  var STORAGE_KEY = 'xenolithodes.saved.v1';
  var FORMAT = 'xenolithodes-individual';

  var ARCHS = ['spumellarian', 'concentric', 'tripod', 'cyrtoid', 'spindle', 'stout'];

  var PLANS = [
    { arch: '', code: 'RAND', label: 'RANDOM' },
    { arch: 'spumellarian', code: 'BEAD', label: 'BEAD CHAIN' },
    { arch: 'concentric', code: 'SPHR', label: 'NESTED SPHERES' },
    { arch: 'tripod', code: 'TRPD', label: 'TRIPOD HELMET' },
    { arch: 'cyrtoid', code: 'HELM', label: 'STACKED HELM' },
    { arch: 'spindle', code: 'SPND', label: 'SPINDLE' },
    { arch: 'stout', code: 'BRL', label: 'BARREL' }
  ];

  var PLAN_MAP = {
    spumellarian: 'bead chain',
    concentric: 'nested spheres',
    tripod: 'tripod helmet',
    cyrtoid: 'stacked helmet',
    spindle: 'spindle',
    stout: 'barrel'
  };

  var DIAL_KEYS = ['orn', 'geo', 'scl', 'rad', 'len', 'neck', 'flare', 'taper'];

  function mulberry32(seed) {
    var a = seed | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp01(v, fallback) {
    var n = Number(v);
    if (!Number.isFinite(n)) return fallback === undefined ? 0.5 : fallback;
    return Math.min(1, Math.max(0, n));
  }

  function clampSeed(s) {
    var n = Math.floor(Number(s));
    if (!Number.isFinite(n)) return 442;
    var m = ((n % 2147483647) + 2147483647) % 2147483647;
    return m || 442;
  }

  var DEFAULT_GENOME = {
    format: FORMAT,
    v: 1,
    gen: GEN,
    name: 'Specimen 442',
    seed: 442,
    P: {
      orn: 0.5,
      geo: 0.5,
      scl: 0.4,
      rad: 0.5,
      len: 0.5,
      neck: 0.5,
      flare: 0.5,
      taper: 0.5
    }
  };

  function normalize(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid individual');
    var seed = Math.floor(Number(raw.seed));
    if (!Number.isFinite(seed)) throw new Error('Missing seed');
    seed = clampSeed(seed);

    var P0 = raw.P && typeof raw.P === 'object' ? raw.P : {};
    var P = {
      orn: clamp01(P0.orn, 0.5),
      geo: clamp01(P0.geo, 0.5),
      scl: clamp01(P0.scl, 0.4),
      rad: clamp01(P0.rad, 0.5),
      len: clamp01(P0.len, 0.5),
      neck: clamp01(P0.neck, 0.5),
      flare: clamp01(P0.flare, 0.5),
      taper: clamp01(P0.taper, 0.5)
    };
    if (ARCHS.indexOf(P0.arch) >= 0) {
      P.arch = P0.arch;
    }

    var gen = Number.isFinite(Number(raw.gen)) ? Math.floor(Number(raw.gen)) : GEN;
    var name = String(raw.name || ('Seed ' + seed)).trim().slice(0, 60) || ('Seed ' + seed);

    return {
      format: FORMAT,
      v: 1,
      gen: gen,
      name: name,
      seed: seed,
      P: P
    };
  }

  function safeNormalize(raw) {
    try {
      return normalize(raw);
    } catch (_) {
      return normalize(DEFAULT_GENOME);
    }
  }

  function clone(g) {
    return safeNormalize(g);
  }

  function random(seedInput, preserveShapeP) {
    var seed = seedInput !== undefined ? clampSeed(seedInput) : clampSeed(Math.floor(Math.random() * 999983) + 1);
    var r = mulberry32(seed + 7);
    var P = {
      orn: Number(r().toFixed(2)),
      geo: Number(r().toFixed(2)),
      scl: Number(r().toFixed(2)),
      rad: preserveShapeP && preserveShapeP.rad !== undefined ? clamp01(preserveShapeP.rad, 0.5) : 0.5,
      len: preserveShapeP && preserveShapeP.len !== undefined ? clamp01(preserveShapeP.len, 0.5) : 0.5,
      neck: preserveShapeP && preserveShapeP.neck !== undefined ? clamp01(preserveShapeP.neck, 0.5) : 0.5,
      flare: preserveShapeP && preserveShapeP.flare !== undefined ? clamp01(preserveShapeP.flare, 0.5) : 0.5,
      taper: preserveShapeP && preserveShapeP.taper !== undefined ? clamp01(preserveShapeP.taper, 0.5) : 0.5
    };
    if (preserveShapeP && ARCHS.indexOf(preserveShapeP.arch) >= 0) {
      P.arch = preserveShapeP.arch;
    } else if (!preserveShapeP) {
      // For quarry NPCs without explicit shape lock, give subtle natural variety in proportions too
      var rq = mulberry32(seed + 911);
      P.rad = Number((0.36 + rq() * 0.44).toFixed(2));
      P.len = Number((0.28 + rq() * 0.52).toFixed(2));
      P.neck = Number((0.22 + rq() * 0.58).toFixed(2));
      P.flare = Number((0.18 + rq() * 0.68).toFixed(2));
      P.taper = Number((0.2 + rq() * 0.62).toFixed(2));
      if (rq() < 0.72) {
        P.arch = ARCHS[Math.floor(rq() * ARCHS.length)];
      }
    }
    return {
      format: FORMAT,
      v: 1,
      gen: GEN,
      name: 'Seed ' + seed,
      seed: seed,
      P: P
    };
  }

  function encode(genome) {
    var g = safeNormalize(genome);
    var Pout = {
      orn: Number(g.P.orn.toFixed(3)),
      geo: Number(g.P.geo.toFixed(3)),
      scl: Number(g.P.scl.toFixed(3))
    };
    if (g.P.rad !== 0.5) Pout.rad = Number(g.P.rad.toFixed(3));
    if (g.P.len !== 0.5) Pout.len = Number(g.P.len.toFixed(3));
    if (g.P.neck !== 0.5) Pout.neck = Number(g.P.neck.toFixed(3));
    if (g.P.flare !== 0.5) Pout.flare = Number(g.P.flare.toFixed(3));
    if (g.P.taper !== 0.5) Pout.taper = Number(g.P.taper.toFixed(3));
    if (g.P.arch) Pout.arch = g.P.arch;

    var json = JSON.stringify({ n: g.name, s: g.seed, g: g.gen, P: Pout });
    var b64 = btoa(unescape(encodeURIComponent(json)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    return 'XP1.' + b64;
  }

  function decode(code) {
    if (typeof code !== 'string') return null;
    var trimmed = code.trim();
    if (!/^XP1\./.test(trimmed)) return null;
    try {
      var b = trimmed.slice(4).replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      var json = decodeURIComponent(escape(atob(b)));
      var obj = JSON.parse(json);
      return normalize({ name: obj.n, seed: obj.s, gen: obj.g, P: obj.P });
    } catch (_) {
      return null;
    }
  }

  function slug(name) {
    return (name || 'individual')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'individual';
  }

  var memVault = [];

  function readVault() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return memVault.slice();
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return memVault.slice();
      var out = [];
      for (var i = 0; i < parsed.length; i++) {
        try {
          out.push(normalize(parsed[i]));
        } catch (_) {}
      }
      memVault = out.slice();
      return out;
    } catch (_) {
      return memVault.slice();
    }
  }

  function writeVault(list) {
    memVault = list.slice();
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        return true;
      }
    } catch (_) {}
    return false;
  }

  function saveItems(items) {
    var list = readVault();
    for (var i = 0; i < items.length; i++) {
      var g = normalize(items[i]);
      var idx = -1;
      for (var j = 0; j < list.length; j++) {
        if (list[j].name === g.name) {
          idx = j;
          break;
        }
      }
      if (idx >= 0) list[idx] = g;
      else list.push(g);
    }
    var persisted = writeVault(list);
    return { list: list, persisted: persisted };
  }

  function deleteVaultAt(index) {
    var list = readVault();
    if (index < 0 || index >= list.length) return list;
    list.splice(index, 1);
    writeVault(list);
    return list;
  }

  function parseImportJson(text) {
    var parsed = JSON.parse(text);
    var arr = Array.isArray(parsed)
      ? parsed
      : (parsed && Array.isArray(parsed.individuals) ? parsed.individuals : [parsed]);
    var valid = [];
    var skipped = 0;
    for (var i = 0; i < arr.length; i++) {
      try {
        valid.push(normalize(arr[i]));
      } catch (_) {
        skipped += 1;
      }
    }
    return { items: valid, skipped: skipped };
  }

  global.XenoGenome = {
    GEN: GEN,
    STORAGE_KEY: STORAGE_KEY,
    FORMAT: FORMAT,
    ARCHS: ARCHS,
    PLANS: PLANS,
    PLAN_MAP: PLAN_MAP,
    DIAL_KEYS: DIAL_KEYS,
    DEFAULT_GENOME: DEFAULT_GENOME,
    mulberry32: mulberry32,
    normalize: normalize,
    safeNormalize: safeNormalize,
    clone: clone,
    random: random,
    encode: encode,
    decode: decode,
    slug: slug,
    readVault: readVault,
    writeVault: writeVault,
    saveItems: saveItems,
    deleteVaultAt: deleteVaultAt,
    parseImportJson: parseImportJson
  };
})(window);
