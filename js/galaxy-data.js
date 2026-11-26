/**
 * Canonical EXU 2370 K-Tube Network, 3D Galactic Coordinates,
 * Subway Diagram Tracks, and Milky Way Structural Constants.
 *
 * Canonical station metrics, routes, COORD3 coordinates, LABEL_SPREAD,
 * and SUBWAY_TRACKS are preserved unaltered from js/transit-map.js.
 */
(function (global) {
  'use strict';

  const LINEAR_UNITS_PER_LY = 3.2;

  const STATIONS = {
    // UPLB Systems
    'Sol':        { dist: 0,     ang: 0,    real: 'Sol', spec: 'G-Type', pop: 10440, faction: 'UPLB', labelOffset: { x: 0, y: -28 } },
    'Gamov':      { dist: 41.0,  ang: -155, real: 'Copernicus (55 Cancri A)', spec: 'G-Type', pop: 630.6, faction: 'UPLB', labelOffset: { x: 0, y: -25 } },
    'Wolf':       { dist: 14.05, ang: -30,  real: 'Wolf 1061', spec: 'Red Dwarf', pop: 432, faction: 'UPLB', labelOffset: { x: 0, y: -25 } },
    'Luyten':     { dist: 12.2,  ang: 5,    real: "Luyten's Star", spec: 'Red Dwarf', pop: 322, faction: 'UPLB', labelOffset: { x: 60, y: 0 } },
    'Gowjin':     { dist: 15.2,  ang: 55,   real: 'Gliese 876', spec: 'Red Dwarf', pop: 317, faction: 'UPLB', labelOffset: { x: 0, y: 28 } },
    'Issetock':   { dist: 20.4,  ang: 30,   real: 'Gliese 581', spec: 'Red Dwarf', pop: 28.3, faction: 'UPLB', labelOffset: { x: 0, y: 28 } },
    'Nursia':     { dist: 40.7,  ang: 80,   real: 'TRAPPIST-1', spec: 'Red Dwarf', pop: 411, faction: 'UPLB', labelOffset: { x: 0, y: 28 } },
    'Bakunawa':   { dist: 48.8,  ang: 120,  real: 'LHS 1140', spec: 'Red Dwarf', pop: 215, faction: 'UPLB', labelOffset: { x: 0, y: 28 } },
    // SWI Systems
    'Vega':       { dist: 25.0,  ang: -75,  real: 'Vega', spec: 'A-Type (Blue Dwarf)', pop: 262, faction: 'SWI', labelOffset: { x: 60, y: 0 } },
    'Ya Ke':      { dist: 64.3,  ang: 175,  real: 'Nu2 Canis Majoris', spec: 'K-Type Giant', pop: 579.4, faction: 'SWI', hasAtlas: true, labelOffset: { x: -60, y: 0 } },
    'Zi Wei Yuan':{ dist: 68.2,  ang: -135, real: 'HD 33564', spec: 'Yellow-White Dwarf', pop: 258.6, faction: 'SWI', labelOffset: { x: 0, y: -25 } },
    'Sipapu':     { dist: 41.0,  ang: -20,  real: 'HD 69830 (285 G. Puppis)', spec: 'Yellow Dwarf', pop: 254, faction: 'SWI', labelOffset: { x: 60, y: 0 } },
    // Homeworlds Systems
    'Proxima':    { dist: 4.24,  ang: 85,   rn: 30, real: 'Proxima Centauri', spec: 'Red Dwarf', pop: 397, faction: 'HW', label: 'Proxima Astraeus', labelOffset: { x: 0, y: 28 } },
    'Toliman':    { dist: 4.37,  ang: 160,  rn: 30, real: 'Alpha Centauri B', spec: 'K-Type', pop: 7, faction: 'HW', labelOffset: { x: -60, y: 0 } },
    'Tartarus':   { dist: 11.0,  ang: 95,   real: 'Ross 128', spec: 'Red Dwarf', pop: 231, faction: 'HW', labelOffset: { x: -60, y: 0 } },
    'Tau Ceti':   { dist: 11.9,  ang: 155,  real: 'Tian Cang (Tau Ceti)', spec: 'G-Type', pop: 228.3, faction: 'HW', labelOffset: { x: -60, y: 0 } },
    'Barnard':    { dist: 5.96,  ang: 182,  rn: 8,  real: "Barnard's Star", spec: 'Red Dwarf', pop: 454.7, faction: 'HW', labelOffset: { x: -60, y: 10 } },
    // Rigil last so its marker draws on top of the Homeworlds knot
    'Rigil':      { dist: 4.37,  ang: 115,  rn: 36, real: 'Alpha Centauri A', spec: 'G-Type', pop: 649, faction: 'HW', labelOffset: { x: -55, y: 12 } }
  };

  const CLASSIC_XY = {
    'Sol': [800, 500], 'Gamov': [950, 300], 'Wolf': [650, 250],
    'Luyten': [500, 400], 'Gowjin': [500, 600], 'Issetock': [650, 700],
    'Nursia': [950, 700], 'Bakunawa': [800, 150], 'Vega': [1150, 450],
    'Ya Ke': [1400, 350], 'Zi Wei Yuan': [1400, 600], 'Sipapu': [1150, 700],
    'Proxima': [300, 700], 'Rigil': [400, 850], 'Toliman': [480, 820],
    'Tartarus': [250, 550], 'Tau Ceti': [550, 900], 'Barnard': [200, 850]
  };
  Object.keys(CLASSIC_XY).forEach(function (name) {
    STATIONS[name].x = CLASSIC_XY[name][0];
    STATIONS[name].y = CLASSIC_XY[name][1];
  });

  // Real heliocentric galactic coordinates in light years (x/z = galactic plane, y = galactic north).
  const COORD3 = {
    'Sol':         [0, 0, 0],
    'Rigil':       [3.03, -0.05, -3.15],
    'Toliman':     [3.20, -0.06, -3.05],
    'Proxima':     [2.93, 0.14, -3.06],
    'Barnard':     [-5.55, -1.30, 1.76],
    'Tau Ceti':    [-3.36, -11.41, 0.47],
    'Vega':        [4.63, 21.94, 11.15],
    'Gamov':       [-22.48, 32.49, -10.95],
    'Luyten':      [-8.03, 7.71, -4.97],
    'Wolf':        [-4.56, -0.48, -13.28],
    'Gowjin':      [5.06, -11.40, -8.69],
    'Issetock':    [-4.69, -17.16, 9.98],
    'Nursia':      [-9.50, -39.55, -1.45],
    'Bakunawa':    [-33.11, -34.07, -11.11],
    'Zi Wei Yuan': [-44.38, 28.68, 42.81],
    'Sipapu':      [-19.42, -14.37, -33.11],
    'Ya Ke':       [-30.04, -11.55, -55.33],
    'Tartarus':    [6.82, 7.68, -3.94]
  };

  // Compressed sqrt-display spread for the tight alpha-Centauri knot.
  const LABEL_SPREAD = {
    'Rigil':   [52, -3, -46],
    'Toliman': [32, 3, -58],
    'Proxima': [36, 12, -33]
  };

  const ROUTES = [
    // UPLB routes
    { from: 'Sol', to: 'Gamov', proper: 55.58, tau: 6.0, fdr: 24, type: 'uplb' },
    { from: 'Sol', to: 'Wolf', proper: 19.17, tau: 1.92, fdr: 24, type: 'uplb' },
    { from: 'Sol', to: 'Luyten', proper: 17.32, tau: null, fdr: 14.7, fdrEstimated: true, type: 'uplb' },
    { from: 'Sol', to: 'Gowjin', proper: 20.78, tau: null, fdr: 1.2, fdrEstimated: true, type: 'uplb' },
    { from: 'Sol', to: 'Issetock', proper: 28.48, tau: null, fdr: 7.8, fdrEstimated: true, type: 'uplb' },
    { from: 'Sol', to: 'Nursia', proper: 54.86, tau: null, fdr: 41.6, fdrEstimated: true, type: 'uplb' },
    { from: 'Sol', to: 'Bakunawa', proper: 56.8, tau: null, fdr: 10.7, fdrEstimated: true, type: 'uplb' },
    { from: 'Wolf', to: 'Gamov', proper: 31.55, tau: 3.128, fdr: 48, type: 'uplb' },

    // SWI internal routes
    { from: 'Ya Ke', to: 'Sipapu', proper: 45.45, tau: 4.51, fdr: 24, type: 'swi' },
    { from: 'Zi Wei Yuan', to: 'Vega', proper: 82.87, tau: 8.22, fdr: 10, type: 'swi' },
    { from: 'Sipapu', to: 'Vega', proper: 87.23, tau: 12.25, fdr: 48, type: 'swi' },
    // SWI to UPLB routes (via Gamov hub)
    { from: 'Gamov', to: 'Zi Wei Yuan', proper: 76.87, tau: 7.62, fdr: 24, type: 'inter' },

    // Homeworlds routes - Sol connections
    { from: 'Sol', to: 'Proxima', proper: 5.90, tau: 1.0, fdr: 20, type: 'inter' },
    { from: 'Sol', to: 'Rigil', proper: 5.90, tau: 1.0, fdr: 20, type: 'inter' },
    { from: 'Sol', to: 'Toliman', proper: 5.90, tau: 1.0, fdr: 20, type: 'inter' },
    { from: 'Sol', to: 'Tartarus', proper: 15.13, tau: 1.51, fdr: 24, type: 'inter' },
    { from: 'Sol', to: 'Tau Ceti', proper: 16.5, tau: null, fdr: 13.3, fdrEstimated: true, type: 'inter' },
    { from: 'Sol', to: 'Barnard', proper: 8.31, tau: null, fdr: 88.1, fdrEstimated: true, type: 'inter' },

    // Homeworlds internal routes - Rigil/Toliman
    { from: 'Rigil', to: 'Toliman', proper: 0.01, tau: 0.05, fdr: 0.1, type: 'hw' },

    // Homeworlds internal routes - Adeyemi Balanza-Llach cloud connections
    { from: 'Proxima', to: 'Rigil', proper: 0.8, tau: 0.15, fdr: 2, type: 'hw' },
    { from: 'Proxima', to: 'Toliman', proper: 0.8, tau: 0.15, fdr: 2, type: 'hw' },

    // Homeworlds internal routes - Federation interconnections
    { from: 'Proxima', to: 'Tartarus', proper: 12.4, tau: 1.2, fdr: 18, type: 'hw' },
    { from: 'Proxima', to: 'Tau Ceti', proper: 13.8, tau: 1.35, fdr: 20, type: 'hw' },
    { from: 'Rigil', to: 'Tartarus', proper: 12.4, tau: 1.2, fdr: 18, type: 'hw' },
    { from: 'Rigil', to: 'Tau Ceti', proper: 13.2, tau: 1.3, fdr: 18, type: 'hw' },
    { from: 'Toliman', to: 'Tartarus', proper: 12.4, tau: 1.2, fdr: 18, type: 'hw' },
    { from: 'Toliman', to: 'Tau Ceti', proper: 13.2, tau: 1.3, fdr: 18, type: 'hw' },
    { from: 'Tartarus', to: 'Tau Ceti', proper: 18.7, tau: 1.85, fdr: 24, type: 'hw' },

    // Barnard's Star
    { from: 'Barnard', to: 'Proxima', proper: 6.5, tau: 0.65, fdr: 12, type: 'hw' },

    // Inter-faction routes
    { from: 'Sol', to: 'Vega', proper: 35.43, tau: 3.54, fdr: 10, type: 'inter' },
    { from: 'Wolf', to: 'Vega', proper: 21.69, tau: 2.99, fdr: 1, type: 'inter' },
    { from: 'Gamov', to: 'Vega', proper: 74.18, tau: 7.35, fdr: 48, type: 'inter' },
    { from: 'Gamov', to: 'Ya Ke', proper: 76.22, tau: 7.56, fdr: 20, type: 'inter' },
    { from: 'Gamov', to: 'Sipapu', proper: 40.48, tau: 4.01, fdr: 4, type: 'inter' },
    { from: 'Sol', to: 'Ya Ke', proper: 89.5, tau: 8.95, fdr: 2, type: 'inter' },
    { from: 'Sol', to: 'Zi Wei Yuan', proper: 94.48, tau: 9.45, fdr: 10, type: 'inter' },
    { from: 'Sol', to: 'Sipapu', proper: 56.97, tau: 5.697, fdr: 24, type: 'inter' }
  ];

  const SUBWAY_MAX_DAYS = 100;
  const SUBWAY_TRACKS = {
    'Sol':         { desktop: 500, mobile: 300, desktopLabel: [18, -12], mobileLabel: [18, -12] },
    'Proxima':     { desktop: 170, mobile: 100, desktopLabel: [-16, -8], mobileLabel: [0, -25] },
    'Rigil':       { desktop: 245, mobile: 170, desktopLabel: [16, -8],  mobileLabel: [-12, 28] },
    'Toliman':     { desktop: 320, mobile: 240, desktopLabel: [-16, 20], mobileLabel: [12, -14] },
    'Barnard':     { desktop: 395, mobile: 145, desktopLabel: [16, 20],  mobileLabel: [-12, 22] },
    'Tartarus':    { desktop: 170, mobile: 90,  desktopLabel: [16, -8],  mobileLabel: [-12, -14] },
    'Tau Ceti':    { desktop: 320, mobile: 205, desktopLabel: [16, 20],  mobileLabel: [12, 24] },
    'Luyten':      { desktop: 430, mobile: 275, desktopLabel: [16, -10], mobileLabel: [12, -10] },
    'Wolf':        { desktop: 500, mobile: 345, desktopLabel: [16, -10], mobileLabel: [12, -10] },
    'Gowjin':      { desktop: 570, mobile: 275, desktopLabel: [16, -10], mobileLabel: [-12, 20] },
    'Issetock':    { desktop: 640, mobile: 345, desktopLabel: [16, 22],  mobileLabel: [12, -10] },
    'Gamov':       { desktop: 430, mobile: 275, desktopLabel: [16, -10], mobileLabel: [-12, -10] },
    'Nursia':      { desktop: 570, mobile: 275, desktopLabel: [16, -10], mobileLabel: [-12, -10] },
    'Bakunawa':    { desktop: 640, mobile: 345, desktopLabel: [-16, 22], mobileLabel: [12, 20] },
    'Vega':        { desktop: 745, mobile: 440, desktopLabel: [16, -10], mobileLabel: [-12, -10] },
    'Sipapu':      { desktop: 820, mobile: 515, desktopLabel: [16, 22],  mobileLabel: [-12, -14] },
    'Ya Ke':       { desktop: 745, mobile: 440, desktopLabel: [16, -10], mobileLabel: [-12, -10] },
    'Zi Wei Yuan': { desktop: 840, mobile: 485, desktopLabel: [-16, 22], mobileLabel: [-12, 20] }
  };

  const FACTION_COLORS = { UPLB: '#4a9eff', SWI: '#51cf66', HW: '#a78bfa' };
  const FACTION_NAMES = {
    UPLB: 'United Planetary League & Belt',
    SWI: 'Spanning Worlds Independence',
    HW: 'Homeworlds Federation'
  };
  const ROUTE_COLORS = { uplb: 0x4a9eff, swi: 0x51cf66, hw: 0xa78bfa, inter: 0xfbbf24 };
  const SPEC_COLORS = {
    'G-Type': 0xffd27d,
    'Red Dwarf': 0xff6b4a,
    'A-Type (Blue Dwarf)': 0x9db4ff,
    'K-Type': 0xffa54f,
    'K-Type Giant': 0xffab60,
    'Yellow-White Dwarf': 0xfff4e0,
    'Yellow Dwarf': 0xfff2a1
  };
  const SPEC_HEX = {
    'G-Type': '#ffd27d',
    'Red Dwarf': '#ff6b4a',
    'A-Type (Blue Dwarf)': '#9db4ff',
    'K-Type': '#ffa54f',
    'K-Type Giant': '#ffab60',
    'Yellow-White Dwarf': '#fff4e0',
    'Yellow Dwarf': '#fff2a1'
  };

  // Milky Way galactocentric constants modeled on lastnpcalex/laminar
  const MILKY_WAY = {
    radiusLy: 52000,
    solRadiusLy: 26602,
    coreXyzSol: [-1500, -65, -26560],
    sgrAXyzSol: [-1500, -65, -26560],
    solXyzMw: [1500, 65, 26560],
    barHalfLenLy: 13500,
    barAngleRad: 0.49,
    pitchK: 0.22,
    unitsPerKLy: 10,
    arms: [
      { id: 'perseus', name: 'PERSEUS ARM', offsetRad: 0.35, primary: true, color: '#8ad8ff' },
      { id: 'scutum', name: 'SCUTUM-CENTAURUS ARM', offsetRad: Math.PI * 0.5 + 0.35, primary: false, color: '#9ee8ff' },
      { id: 'sagittarius', name: 'SAGITTARIUS-CARINA ARM', offsetRad: Math.PI + 0.35, primary: true, color: '#ffc88a' },
      { id: 'norma', name: 'NORMA-OUTER ARM', offsetRad: Math.PI * 1.5 + 0.35, primary: false, color: '#b4a8ff' }
    ],
    landmarks: [
      { id: 'mw:sgr-a', name: 'Sgr A* Core', kind: 'Galactic Center · Central Bar', xyzMw: [0, 0, 0], note: 'Supermassive core at the heart of the Milky Way’s ~27 kLY stellar bar.' },
      { id: 'mw:orion-spur', name: 'Orion Spur · Inhabited Space', kind: 'Local Arm · 26.6 kLY Galactocentric', xyzMw: [1500, 65, 26560], note: '18 EXU K-Tube systems spanning ~68 LY around Sol, zoomed inside the Orion–Cygnus Spur.' }
    ]
  };

  function calculateProperTimesFromSol() {
    const times = Object.create(null);
    const pending = Object.keys(STATIONS);
    pending.forEach(function (name) { times[name] = Infinity; });
    times.Sol = 0;

    while (pending.length > 0) {
      pending.sort(function (a, b) { return times[a] - times[b]; });
      const current = pending.shift();
      if (!Number.isFinite(times[current])) break;
      ROUTES.forEach(function (route) {
        if (route.from !== current && route.to !== current) return;
        const neighbor = route.from === current ? route.to : route.from;
        const candidate = times[current] + route.proper;
        if (candidate < times[neighbor]) times[neighbor] = candidate;
      });
    }
    return times;
  }

  const SUBWAY_PROPER_TIMES = calculateProperTimesFromSol();

  function displayName(name) {
    return STATIONS[name] ? (STATIONS[name].label || name) : name;
  }

  function fmtPop(m) {
    if (m == null) return '—';
    if (m >= 1000) return (m / 1000).toFixed(2).replace(/0+$/, '').replace(/\.$/, '') + 'B';
    return (m % 1 ? m.toFixed(1) : String(m)) + 'M';
  }

  function routeScore(route, routingMode) {
    if (routingMode === 'burn') {
      if (route.fdr == null || !Number.isFinite(route.fdr)) return null;
      return [route.fdr, route.proper];
    }
    if (routingMode === 'transfers') return [1, route.proper];
    return [route.proper, 1];
  }

  function compareScores(a, b) {
    if (Math.abs(a[0] - b[0]) > 0.000001) return a[0] - b[0];
    return a[1] - b[1];
  }

  function findPath(start, end, routingMode) {
    if (start === end) return [start];
    const mode = routingMode || 'fastest';
    const queue = [{ station: start, path: [start], score: [0, 0] }];
    const best = Object.create(null);
    best[start] = [0, 0];

    while (queue.length > 0) {
      queue.sort(function (a, b) { return compareScores(a.score, b.score); });
      const current = queue.shift();
      if (compareScores(current.score, best[current.station]) > 0) continue;
      if (current.station === end) return current.path;

      for (let i = 0; i < ROUTES.length; i++) {
        const route = ROUTES[i];
        if (route.from !== current.station && route.to !== current.station) continue;
        const edgeScore = routeScore(route, mode);
        if (!edgeScore) continue;
        const neighbor = route.from === current.station ? route.to : route.from;
        const nextScore = [
          current.score[0] + edgeScore[0],
          current.score[1] + edgeScore[1]
        ];
        if (!best[neighbor] || compareScores(nextScore, best[neighbor]) < 0) {
          best[neighbor] = nextScore;
          queue.push({
            station: neighbor,
            path: current.path.concat([neighbor]),
            score: nextScore
          });
        }
      }
    }
    return null;
  }

  function findRoute(from, to) {
    const route = ROUTES.find(function (r) {
      return (r.from === from && r.to === to) || (r.from === to && r.to === from);
    });
    if (route && route.from !== from) {
      return Object.assign({}, route, { from: from, to: to });
    }
    return route || null;
  }

  function plannedHops(plannedRoute, routingMode) {
    const hops = [];
    for (let i = 0; i < plannedRoute.length - 1; i++) {
      if (plannedRoute[i] === plannedRoute[i + 1]) continue;
      const path = findPath(plannedRoute[i], plannedRoute[i + 1], routingMode);
      if (!path) {
        hops.push({
          from: plannedRoute[i],
          to: plannedRoute[i + 1],
          noRoute: true,
          reason: routingMode === 'burn' ? 'missing-burn-data' : 'unreachable'
        });
        continue;
      }
      for (let j = 0; j < path.length - 1; j++) {
        hops.push({ from: path[j], to: path[j + 1] });
      }
    }
    return hops;
  }

  function getNeighbors(stationName) {
    const list = [];
    ROUTES.forEach(function (route) {
      if (route.from === stationName || route.to === stationName) {
        const other = route.from === stationName ? route.to : route.from;
        list.push({
          to: other,
          proper: route.proper,
          tau: route.tau,
          fdr: route.fdr,
          fdrEstimated: !!route.fdrEstimated,
          type: route.type
        });
      }
    });
    list.sort(function (a, b) { return a.proper - b.proper; });
    return list;
  }

  function starPositionLinear(name) {
    const c = COORD3[name] || [0, 0, 0];
    return [c[0] * LINEAR_UNITS_PER_LY, c[1] * LINEAR_UNITS_PER_LY, c[2] * LINEAR_UNITS_PER_LY];
  }

  function starPositionCompressed(name) {
    if (LABEL_SPREAD[name]) {
      return LABEL_SPREAD[name].slice();
    }
    const c = COORD3[name] || [0, 0, 0];
    const r = Math.hypot(c[0], c[1], c[2]);
    if (r <= 0.0001) return [0, 0, 0];
    const s = (22 * Math.sqrt(r)) / r;
    return [c[0] * s, c[1] * s, c[2] * s];
  }

  function starPositionCompressedLy(name) {
    const p = starPositionCompressed(name);
    return [p[0] / LINEAR_UNITS_PER_LY, p[1] / LINEAR_UNITS_PER_LY, p[2] / LINEAR_UNITS_PER_LY];
  }

  function trueDistanceBetween(aName, bName) {
    const a = COORD3[aName];
    const b = COORD3[bName];
    if (!a || !b) return 0;
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  global.GalaxyData = {
    LINEAR_UNITS_PER_LY: LINEAR_UNITS_PER_LY,
    STATIONS: STATIONS,
    COORD3: COORD3,
    LABEL_SPREAD: LABEL_SPREAD,
    ROUTES: ROUTES,
    SUBWAY_MAX_DAYS: SUBWAY_MAX_DAYS,
    SUBWAY_TRACKS: SUBWAY_TRACKS,
    SUBWAY_PROPER_TIMES: SUBWAY_PROPER_TIMES,
    FACTION_COLORS: FACTION_COLORS,
    FACTION_NAMES: FACTION_NAMES,
    ROUTE_COLORS: ROUTE_COLORS,
    SPEC_COLORS: SPEC_COLORS,
    SPEC_HEX: SPEC_HEX,
    MILKY_WAY: MILKY_WAY,
    displayName: displayName,
    fmtPop: fmtPop,
    findPath: findPath,
    findRoute: findRoute,
    plannedHops: plannedHops,
    getNeighbors: getNeighbors,
    starPositionLinear: starPositionLinear,
    starPositionCompressed: starPositionCompressed,
    starPositionCompressedLy: starPositionCompressedLy,
    trueDistanceBetween: trueDistanceBetween
  };
})(globalThis);
