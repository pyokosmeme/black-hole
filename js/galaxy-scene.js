/**
 * Unified 3D Galactic Sector & Milky Way Scene Engine (Three.js r73).
 *
 * Key architecture:
 *  - Unified physical Light-Year space (Sol at [0,0,0], Sgr A* at coreXyzSol)
 *    with JS-double camera-relative floating-origin rendering `(P - C) / r`
 *    so WebGL1 float32 stays completely jitter-free from 5 LY to 195 kLY.
 *  - Continuous, slow, smooth Sol-centered logarithmic zoom-out (`logR`) with
 *    scale-driven reveals (Inhabited Space -> Orion Spur -> 104 kLY Milky Way)
 *    and normalized wheel/pinch deltas.
 *  - Focus-dimmed canonical 37-route K-Tube network with Fresnel active beams.
 *  - Decluttered Sector hierarchy (sub-linear star sizing, anchor diffraction
 *    crosses, muted slate drop-stems fading with Compressed mode, 4 outer spokes).
 *  - Anchor-locked stabilized label placement via GalaxyLabels (zero label roll).
 *  - Right-pane camera view offset (`setViewOffset`) keeping stars unobstructed.
 */
(function (global) {
  'use strict';

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function makeGlowTexture(withCross) {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.14, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.32, 'rgba(225,240,255,0.34)');
    g.addColorStop(0.65, 'rgba(180,210,255,0.06)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    if (withCross) {
      ctx.save();
      ctx.translate(64, 64);
      [0, Math.PI * 0.5].forEach(function (ang) {
        ctx.save();
        ctx.rotate(ang);
        const sg = ctx.createLinearGradient(-56, 0, 56, 0);
        sg.addColorStop(0.0, 'rgba(255,255,255,0)');
        sg.addColorStop(0.42, 'rgba(255,255,255,0.20)');
        sg.addColorStop(0.5, 'rgba(255,255,255,0.72)');
        sg.addColorStop(0.58, 'rgba(255,255,255,0.20)');
        sg.addColorStop(1.0, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(-56, -1.3, 112, 2.6);
        ctx.restore();
      });
      ctx.restore();
    }

    const tex = new THREE.Texture(c);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  function makePlaneTextSprite(text, colorCss) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 48;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 128, 48);
    ctx.font = '600 22px "Share Tech Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(5, 5, 15, 0.85)';
    ctx.strokeText(text, 64, 24);
    ctx.fillStyle = colorCss || 'rgba(135, 208, 255, 0.72)';
    ctx.fillText(text, 64, 24);
    const tex = new THREE.Texture(c);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  function create(host, callbacks) {
    if (!global.THREE) throw new Error('Three.js unavailable');
    const T = global.THREE;
    const GD = global.GalaxyData;
    const cb = callbacks || {};
    const reducedMotionMQ = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const isReduced = () => !!(reducedMotionMQ && reducedMotionMQ.matches);

    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x05050f, 0);

    const canvas = renderer.domElement;
    canvas.className = 'galaxy-canvas';
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '3D Galactic Star Map. Drag to orbit, right-drag or Shift-drag to pan, scroll or pinch to zoom continuously from Sector to Milky Way and Ya Ke. Arrow keys rotate, plus and minus zoom, zero resets.');
    host.appendChild(canvas);

    const leaders = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    leaders.classList.add('galaxy-leaders', 'map-leaders');
    leaders.setAttribute('aria-hidden', 'true');
    host.appendChild(leaders);

    const labelLayer = document.createElement('div');
    labelLayer.className = 'galaxy-labels';
    host.appendChild(labelLayer);

    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(48, 1, 0.012, 1400);

    // ------------------------------------------------------------------
    // Milky Way System (must init before sky dome to share 512x512 noiseTex)
    // ------------------------------------------------------------------
    const SGR_A_LY = new T.Vector3(
      GD.MILKY_WAY.coreXyzSol[0],
      GD.MILKY_WAY.coreXyzSol[1],
      GD.MILKY_WAY.coreXyzSol[2]
    );
    const mw = global.GalaxyMilkyWay.create(T, GD.MILKY_WAY);
    scene.add(mw.group);
    mw.setVisibility(0, 0, new T.Vector3(15, 1, 266), 135);

    // ------------------------------------------------------------------
    // Deep-Space Sky Backdrop (Fixed Sky-Band Shader + Spectral Stars)
    // ------------------------------------------------------------------
    const skyGroup = new T.Group();
    scene.add(skyGroup);

    const skyBandMat = new T.ShaderMaterial({
      uniforms: {
        uOpacity: { type: 'f', value: 0.72 },
        uNoiseTex: { type: 't', value: mw.noiseTex }
      },
      vertexShader: [
        'varying vec3 vDir;',
        'void main() {',
        '  vDir = normalize(position);',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uOpacity;',
        'uniform sampler2D uNoiseTex;',
        'varying vec3 vDir;',
        'void main() {',
        '  vec3 d = normalize(vDir);',
        '  float az = atan(d.z, d.x) / 6.2831853 + 0.5;',
        '  vec2 uv1 = vec2(az * 2.0, d.y * 1.4 + 0.5);',
        '  vec2 uv2 = vec2(az * 5.0 + 0.31, d.y * 3.8 + 0.17);',
        '  vec3 n1 = texture2D(uNoiseTex, uv1).rgb;',
        '  vec3 n2 = texture2D(uNoiseTex, uv2).rgb;',
        '  float band = exp(-d.y * d.y * 22.0) * (0.45 + 0.75 * n1.r);',
        '  float dust = 1.0 - 0.62 * exp(-d.y * d.y * 155.0) * smoothstep(0.30, 0.76, n2.g);',
        '  vec3 coreDir = normalize(vec3(-0.056, -0.002, -0.998));',
        '  float bulge = exp(-dot(d - coreDir, d - coreDir) * 5.5);',
        '  vec3 bandCol = mix(vec3(0.11, 0.16, 0.32), vec3(0.36, 0.29, 0.22), bulge * 0.72);',
        '  float intensity = (band * 0.14 + bulge * 0.12) * dust * uOpacity;',
        '  if (intensity < 0.002) discard;',
        '  gl_FragColor = vec4(bandCol * intensity, 1.0);',
        '}'
      ].join('\n'),
      side: T.BackSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: T.CustomBlending,
      blendEquation: T.AddEquation,
      blendSrc: T.OneFactor,
      blendDst: T.OneFactor,
      blendSrcAlpha: T.ZeroFactor,
      blendDstAlpha: T.OneFactor
    });
    const skyDomeGeo = new T.SphereGeometry(20, 32, 20);
    const skyDome = new T.Mesh(skyDomeGeo, skyBandMat);
    skyDome.renderOrder = -100;
    skyDome.frustumCulled = false;
    skyGroup.add(skyDome);

    const starFlareTex = makeGlowTexture(true);
    const starPinTex = makeGlowTexture(false);

    // 1,950 circular spectral field stars at infinity
    let seed = 1379;
    function rand() {
      seed = (1664525 * seed + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    const bgCount = 1950;
    const bgPos = new Float32Array(bgCount * 3);
    const bgCol = new Float32Array(bgCount * 3);
    const bgSize = new Float32Array(bgCount);
    for (let i = 0; i < bgCount; i++) {
      const az = rand() * Math.PI * 2;
      const inBand = rand() < 0.62;
      const y = inBand ? (rand() + rand() - 1) * 0.28 : (rand() * 2 - 1);
      const cyl = Math.sqrt(Math.max(0.01, 1 - y * y));
      const r = 18.0;
      bgPos[i * 3] = cyl * Math.cos(az) * r;
      bgPos[i * 3 + 1] = y * r;
      bgPos[i * 3 + 2] = cyl * Math.sin(az) * r;
      const spec = rand();
      const bright = 0.25 + Math.pow(rand(), 1.8) * 0.72;
      if (spec < 0.24) {
        bgCol[i * 3] = 1.0 * bright; bgCol[i * 3 + 1] = 0.76 * bright; bgCol[i * 3 + 2] = 0.56 * bright;
      } else if (spec < 0.58) {
        bgCol[i * 3] = 0.96 * bright; bgCol[i * 3 + 1] = 0.96 * bright; bgCol[i * 3 + 2] = 1.0 * bright;
      } else {
        bgCol[i * 3] = 0.68 * bright; bgCol[i * 3 + 1] = 0.82 * bright; bgCol[i * 3 + 2] = 1.0 * bright;
      }
      bgSize[i] = 1.1 + Math.pow(rand(), 2.8) * 2.5;
    }
    const bgGeo = new T.BufferGeometry();
    bgGeo.addAttribute('position', new T.BufferAttribute(bgPos, 3));
    bgGeo.addAttribute('aColor', new T.BufferAttribute(bgCol, 3));
    bgGeo.addAttribute('aSize', new T.BufferAttribute(bgSize, 1));
    const bgMat = new T.ShaderMaterial({
      uniforms: {
        uMap: { type: 't', value: starPinTex },
        uOpacity: { type: 'f', value: 0.78 },
        uPixelRatio: { type: 'f', value: Math.min(global.devicePixelRatio || 1, 2) }
      },
      vertexShader: [
        'attribute vec3 aColor;',
        'attribute float aSize;',
        'uniform float uPixelRatio;',
        'varying vec3 vColor;',
        'void main() {',
        '  vColor = aColor;',
        '  gl_PointSize = aSize * uPixelRatio;',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uMap;',
        'uniform float uOpacity;',
        'varying vec3 vColor;',
        'void main() {',
        '  vec4 t = texture2D(uMap, gl_PointCoord);',
        '  float a = t.a * uOpacity;',
        '  if (a < 0.01) discard;',
        '  gl_FragColor = vec4(vColor * t.rgb * a, a);',
        '}'
      ].join('\n'),
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: T.CustomBlending,
      blendEquation: T.AddEquation,
      blendSrc: T.OneFactor,
      blendDst: T.OneFactor,
      blendSrcAlpha: T.ZeroFactor,
      blendDstAlpha: T.OneFactor
    });
    const bgStars = new T.Points(bgGeo, bgMat);
    bgStars.renderOrder = -95;
    bgStars.frustumCulled = false;
    skyGroup.add(bgStars);

    // ------------------------------------------------------------------
    // Sector Group in Physical Light-Years (1 unit = 1 LY; Sol = [0,0,0])
    // ------------------------------------------------------------------
    const sectorGroup = new T.Group();
    scene.add(sectorGroup);

    const astrolabeGroup = new T.Group();
    sectorGroup.add(astrolabeGroup);

    const astroDisposables = [];

    // Softened galactic plane disc (80 LY radius)
    const astroDiscGeo = new T.CircleGeometry(80, 84);
    astroDiscGeo.rotateX(-Math.PI * 0.5);
    const astroDiscMat = new T.MeshBasicMaterial({
      color: 0x3b72b5,
      transparent: true,
      opacity: 0.022,
      side: T.DoubleSide,
      depthWrite: false
    });
    const astroDisc = new T.Mesh(astroDiscGeo, astroDiscMat);
    astrolabeGroup.add(astroDisc);
    astroDisposables.push(astroDiscGeo, astroDiscMat);

    // Concentric LY rings (10, 20, 40, 60, 80 LY)
    const lyRings = [];
    [10, 20, 40, 60, 80].forEach(function (ly) {
      const g = new T.Geometry();
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        g.vertices.push(new T.Vector3(Math.cos(a) * ly, 0, Math.sin(a) * ly));
      }
      const isMajor = ly === 40 || ly === 80;
      const baseOp = ly === 10 ? 0.14 : (isMajor ? 0.18 : 0.09);
      const m = new T.LineBasicMaterial({
        color: isMajor ? 0x67cbff : 0x5288c4,
        transparent: true,
        opacity: baseOp,
        depthWrite: false
      });
      astrolabeGroup.add(new T.Line(g, m));
      astroDisposables.push(g, m);
      lyRings.push({ ly: ly, mat: m, baseOpacity: baseOp });
    });

    // 4 outer cardinal axes (10..80 LY, clear of dense Sol core!)
    const astroSpokeGeo = new T.Geometry();
    for (let s = 0; s < 4; s++) {
      const a = (s / 4) * Math.PI * 2;
      astroSpokeGeo.vertices.push(
        new T.Vector3(Math.cos(a) * 10, 0, Math.sin(a) * 10),
        new T.Vector3(Math.cos(a) * 80, 0, Math.sin(a) * 80)
      );
    }
    const astroSpokeMat = new T.LineBasicMaterial({
      color: 0x62a8d8,
      transparent: true,
      opacity: 0.08,
      depthWrite: false
    });
    astrolabeGroup.add(new T.LineSegments(astroSpokeGeo, astroSpokeMat));
    astroDisposables.push(astroSpokeGeo, astroSpokeMat);

    // Subtle in-plane 40 LY / 80 LY distance markers (outside DOM label tracker!)
    const ringSprites = [];
    [40, 80].forEach(function (ly) {
      const tex = makePlaneTextSprite(ly + ' LY', 'rgba(135, 208, 255, 0.70)');
      const mat = new T.SpriteMaterial({ map: tex, transparent: true, opacity: 0.55, depthWrite: false });
      const sp = new T.Sprite(mat);
      sp.position.set(ly === 80 ? 73.5 : ly, 0.4, 0);
      sp.scale.set(9.2, 3.5, 1);
      astrolabeGroup.add(sp);
      astroDisposables.push(tex, mat);
      ringSprites.push({ ly: ly, sprite: sp, mat: mat });
    });

    // Compact Sol compass rose + zoom-gated Galactic North (+Y) stem
    const solCompassGeo = new T.Geometry();
    for (let ray = 0; ray < 8; ray++) {
      const a = (ray * Math.PI) / 4;
      const len = ray % 2 === 0 ? 2.4 : 1.5;
      solCompassGeo.vertices.push(
        new T.Vector3(Math.cos(a) * 0.65, 0.02, Math.sin(a) * 0.65),
        new T.Vector3(Math.cos(a) * len, 0.02, Math.sin(a) * len)
      );
    }
    const solCompassMat = new T.LineBasicMaterial({
      color: 0xffdf66,
      transparent: true,
      opacity: 0.18,
      depthWrite: false
    });
    sectorGroup.add(new T.LineSegments(solCompassGeo, solCompassMat));
    astroDisposables.push(solCompassGeo, solCompassMat);

    const solNorthGeo = new T.Geometry();
    solNorthGeo.vertices.push(new T.Vector3(0, 0, 0), new T.Vector3(0, 5.2, 0));
    const solNorthMat = new T.LineBasicMaterial({
      color: 0xffdf66,
      transparent: true,
      opacity: 0.16,
      depthWrite: false
    });
    sectorGroup.add(new T.LineSegments(solNorthGeo, solNorthMat));
    astroDisposables.push(solNorthGeo, solNorthMat);

    // Build all 18 canonical EXU stations (physical LY units)
    const stationNames = Object.keys(GD.STATIONS);
    const starNodes = {};
    const pickTargets = [];
    const ANCHOR_CROSS_STARS = new Set(['Sol', 'Ya Ke', 'Vega', 'Gamov']);

    const stemPipGeo = new T.PlaneGeometry(0.65, 0.65);
    stemPipGeo.rotateX(-Math.PI * 0.5);
    const selRingGeo = new T.RingGeometry(1.0, 1.09, 48);
    const yakeOrbitGeo1 = new T.TorusGeometry(1.65, 0.032, 6, 48);
    const yakeOrbitGeo2 = new T.TorusGeometry(2.20, 0.025, 6, 48);

    stationNames.forEach(function (name) {
      const st = GD.STATIONS[name];
      const pLin = GD.COORD3[name] || [0, 0, 0];
      const pCmp = GD.starPositionCompressedLy(name);
      const isSol = name === 'Sol';
      const isYaKe = name === 'Ya Ke';
      const isMajor = ANCHOR_CROSS_STARS.has(name);

      const pos = new T.Vector3(pLin[0], pLin[1], pLin[2]);
      const posLinVec = new T.Vector3(pLin[0], pLin[1], pLin[2]);
      const posCmpVec = new T.Vector3(pCmp[0], pCmp[1], pCmp[2]);

      const specHex = GD.SPEC_COLORS[st.spec] != null ? GD.SPEC_COLORS[st.spec] : 0x9db4ff;
      const factionHex = GD.ROUTE_COLORS[st.faction.toLowerCase()] || 0x4a9eff;

      const coreMat = new T.SpriteMaterial({
        map: isMajor ? starFlareTex : starPinTex,
        color: specHex,
        transparent: true,
        opacity: 1.0,
        blending: T.AdditiveBlending,
        depthWrite: false
      });
      const core = new T.Sprite(coreMat);
      const baseScaleFactor = isSol ? 0.030 : (isYaKe ? 0.027 : (st.spec.indexOf('Red') >= 0 ? 0.017 : 0.021));
      core.scale.set(2.5, 2.5, 1);
      core.position.copy(pos);
      core.renderOrder = 40;
      sectorGroup.add(core);

      const haloMat = new T.SpriteMaterial({
        map: starPinTex,
        color: factionHex,
        transparent: true,
        opacity: isSol ? 0.14 : 0.10,
        blending: T.AdditiveBlending,
        depthWrite: false
      });
      const halo = new T.Sprite(haloMat);
      halo.scale.set(4.5, 4.5, 1);
      halo.position.copy(pos);
      halo.renderOrder = 39;
      sectorGroup.add(halo);

      const ringMat = new T.MeshBasicMaterial({
        color: 0x00ffff,
        transparent: true,
        opacity: 0.9,
        side: T.DoubleSide,
        depthTest: false,
        depthWrite: false
      });
      const ring = new T.Mesh(selRingGeo, ringMat);
      ring.position.copy(pos);
      ring.visible = false;
      ring.renderOrder = 45;
      sectorGroup.add(ring);

      let yakeBadge = null;
      if (isYaKe) {
        yakeBadge = new T.Group();
        yakeBadge.position.copy(pos);
        const ym1 = new T.MeshBasicMaterial({ color: 0xffab60, transparent: true, opacity: 0.65, depthWrite: false });
        const ym2 = new T.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.38, depthWrite: false });
        const yt1 = new T.Mesh(yakeOrbitGeo1, ym1);
        const yt2 = new T.Mesh(yakeOrbitGeo2, ym2);
        yt1.rotation.x = Math.PI * 0.36;
        yt2.rotation.set(-Math.PI * 0.28, 0.4, 0.2);
        yakeBadge.add(yt1);
        yakeBadge.add(yt2);
        sectorGroup.add(yakeBadge);
      }

      // Desaturated slate-blue vertical drop-stem to y = 0 (not Homeworlds purple!)
      const stemGeo = new T.Geometry();
      stemGeo.vertices.push(new T.Vector3(pos.x, pos.y, pos.z), new T.Vector3(pos.x, 0, pos.z));
      const stemMat = new T.LineBasicMaterial({
        color: 0x4e6e94,
        transparent: true,
        opacity: 0.13,
        depthWrite: false
      });
      const stem = new T.Line(stemGeo, stemMat);
      stem.visible = Math.abs(pos.y) >= 2.2;
      sectorGroup.add(stem);

      const pipMat = new T.MeshBasicMaterial({
        color: 0x4e6e94,
        transparent: true,
        opacity: 0.22,
        side: T.DoubleSide,
        depthWrite: false
      });
      const pip = new T.Mesh(stemPipGeo, pipMat);
      pip.position.set(pos.x, 0.02, pos.z);
      pip.visible = Math.abs(pos.y) >= 2.2;
      sectorGroup.add(pip);

      const pick = new T.Mesh(
        new T.SphereGeometry(2.2, 8, 6),
        new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      );
      pick.position.copy(pos);
      pick.userData = { name: name };
      sectorGroup.add(pick);
      pickTargets.push(pick);

      starNodes[name] = {
        name: name,
        data: st,
        isMajor: isMajor,
        pos: pos,
        posLin: posLinVec,
        posCmp: posCmpVec,
        core: core,
        coreMat: coreMat,
        baseScaleFactor: baseScaleFactor,
        baseStemOp: 0.13,
        basePipOp: 0.22,
        baseHaloOp: isSol ? 0.14 : 0.10,
        halo: halo,
        haloMat: haloMat,
        ring: ring,
        ringMat: ringMat,
        yakeBadge: yakeBadge,
        stem: stem,
        stemGeo: stemGeo,
        stemMat: stemMat,
        pip: pip,
        pipMat: pipMat,
        pick: pick,
        specHex: specHex,
        factionHex: factionHex
      };
    });

    // Build all 37 canonical K-Tube route lines + Fresnel active route beams
    const routeHighlightColor = new T.Color(
      (global.getComputedStyle(host).getPropertyValue('--pink') || '').trim() || '#ff0099'
    );
    const routeRecords = [];
    const cylGeoCache = new T.CylinderGeometry(1, 1, 1, 12, 1, true);
    const upVec = new T.Vector3(0, 1, 0);

    function createFresnelBeamMaterial(col) {
      return new T.ShaderMaterial({
        uniforms: {
          uColor: { type: 'c', value: col },
          uOpacity: { type: 'f', value: 0.85 }
        },
        vertexShader: [
          'varying vec3 vNormalView;',
          'varying vec3 vViewPos;',
          'void main() {',
          '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
          '  vViewPos = -mv.xyz;',
          '  vNormalView = normalize(normalMatrix * normal);',
          '  gl_Position = projectionMatrix * mv;',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform vec3 uColor;',
          'uniform float uOpacity;',
          'varying vec3 vNormalView;',
          'varying vec3 vViewPos;',
          'void main() {',
          '  float ndv = abs(dot(normalize(vNormalView), normalize(vViewPos)));',
          '  float core = pow(ndv, 1.8);',
          '  vec3 col = mix(uColor, vec3(1.0, 0.82, 0.94), core * 0.55);',
          '  float a = clamp(core * uOpacity, 0.0, 0.95);',
          '  if (a < 0.01) discard;',
          '  gl_FragColor = vec4(col * a, a);',
          '}'
        ].join('\n'),
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: T.CustomBlending,
        blendEquation: T.AddEquation,
        blendSrc: T.OneFactor,
        blendDst: T.OneFactor,
        blendSrcAlpha: T.ZeroFactor,
        blendDstAlpha: T.OneFactor
      });
    }

    GD.ROUTES.forEach(function (route) {
      const a = starNodes[route.from].pos;
      const b = starNodes[route.to].pos;
      const baseColor = GD.ROUTE_COLORS[route.type] || 0xffffff;
      const isInter = route.type === 'inter';
      const trueDistLy = GD.trueDistanceBetween(route.from, route.to);

      const geo = new T.Geometry();
      geo.vertices.push(a.clone(), b.clone());
      if (isInter) geo.computeLineDistances();

      const lineMat = isInter
        ? new T.LineDashedMaterial({
            color: baseColor,
            dashSize: 1.4,
            gapSize: 0.78,
            transparent: true,
            opacity: 0.22,
            depthWrite: false
          })
        : new T.LineBasicMaterial({
            color: baseColor,
            transparent: true,
            opacity: 0.24,
            depthWrite: false
          });
      const line = new T.Line(geo, lineMat);
      sectorGroup.add(line);

      const glowMat = new T.LineBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: 0.0,
        blending: T.AdditiveBlending,
        depthWrite: false
      });
      const glow = new T.Line(geo, glowMat);
      sectorGroup.add(glow);

      const beamMat = createFresnelBeamMaterial(routeHighlightColor);
      const beamMesh = new T.Mesh(cylGeoCache, beamMat);
      beamMesh.renderOrder = 997;
      beamMesh.visible = false;
      sectorGroup.add(beamMesh);

      routeRecords.push({
        route: route,
        trueDistLy: trueDistLy,
        geo: geo,
        line: line,
        lineMat: lineMat,
        glow: glow,
        glowMat: glowMat,
        beamMesh: beamMesh,
        beamMat: beamMat,
        baseColor: baseColor,
        isInter: isInter,
        active: false,
        baseLineOp: isInter ? 0.22 : 0.24,
        baseGlowOp: 0.0
      });
    });

    function syncRouteGeometry(rec, beamRadiusLy) {
      const a = starNodes[rec.route.from].pos;
      const b = starNodes[rec.route.to].pos;
      rec.geo.vertices[0].copy(a);
      rec.geo.vertices[1].copy(b);
      rec.geo.verticesNeedUpdate = true;
      if (rec.isInter) rec.geo.computeLineDistances();

      const delta = new T.Vector3().subVectors(b, a);
      const len = Math.max(0.001, delta.length());
      const mid = new T.Vector3().addVectors(a, b).multiplyScalar(0.5);
      const quat = new T.Quaternion().setFromUnitVectors(upVec, delta.clone().normalize());
      const rad = beamRadiusLy || 0.28;
      rec.beamMesh.position.copy(mid);
      rec.beamMesh.quaternion.copy(quat);
      rec.beamMesh.scale.set(rad, len, rad);
    }
    routeRecords.forEach(function (r) { syncRouteGeometry(r, 0.28); });

    // ------------------------------------------------------------------
    // Labels (Fixed-Anchor Planetarium Placer)
    // ------------------------------------------------------------------
    const sectorLabelTracker = global.GalaxyLabels.create({ clearance: 10 });
    const mwLabelTracker = global.GalaxyLabels.create({ clearance: 12 });
    function forceSettleLabels() {
      sectorLabelTracker.forceSettle();
      mwLabelTracker.forceSettle();
    }
    const sectorLabelEls = {};
    const sectorLeaderLines = {};
    const mwLabelEls = {};
    const mwLeaderLines = {};
    let labelSizes = new WeakMap();
    const INNER_CORE_NAMES = new Set(['Barnard', 'Luyten', 'Wolf', 'Gowjin', 'Issetock', 'Tartarus', 'Toliman', 'Proxima']);
    const OVERVIEW_ANCHOR_NAMES = new Set(['Sol', 'Ya Ke', 'Zi Wei Yuan', 'Gamov', 'Vega', 'Sipapu', 'Bakunawa', 'Nursia', 'Rigil', 'Tau Ceti']);
    const STATIC_STAR_PRIORITY = Object.create(null);
    stationNames.forEach(function (name) {
      const st = GD.STATIONS[name];
      STATIC_STAR_PRIORITY[name] = Math.round((st && isFinite(st.distLy) ? st.distLy : 15) * 2);
    });
    STATIC_STAR_PRIORITY['Sol'] = 1000;
    STATIC_STAR_PRIORITY['Ya Ke'] = 950;
    STATIC_STAR_PRIORITY['Zi Wei Yuan'] = 800;
    STATIC_STAR_PRIORITY['Gamov'] = 780;
    STATIC_STAR_PRIORITY['Vega'] = 760;
    STATIC_STAR_PRIORITY['Nursia'] = 740;
    STATIC_STAR_PRIORITY['Bakunawa'] = 720;
    STATIC_STAR_PRIORITY['Sipapu'] = 700;
    STATIC_STAR_PRIORITY['Tau Ceti'] = 680;
    STATIC_STAR_PRIORITY['Rigil'] = 660;

    let lastLabelSnapshot = Object.create(null);

    const hoverTip = document.createElement('div');
    hoverTip.className = 'scene-hover-tip';
    hoverTip.hidden = true;
    labelLayer.appendChild(hoverTip);

    function labelSize(el) {
      let s = labelSizes.get(el);
      if (!s) {
        const prevDisp = el.style.display;
        const wasHidden = el.hidden;
        el.hidden = false;
        el.style.display = 'inline-flex';
        el.style.visibility = 'hidden';
        s = { w: el.offsetWidth || 72, h: el.offsetHeight || 20 };
        el.style.visibility = '';
        el.style.display = prevDisp;
        el.hidden = wasHidden;
        labelSizes.set(el, s);
      }
      return s;
    }

    let suppressNextLabelClickUntil = 0;

    stationNames.forEach(function (name) {
      const st = GD.STATIONS[name];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scene-label map-label' + (st.hasAtlas ? ' is-charted' : '');
      btn.dataset.star = name;
      btn.textContent = st.hasAtlas ? (GD.displayName(name) + ' \u25c8') : GD.displayName(name);
      btn.setAttribute('aria-label', GD.displayName(name) + (st.hasAtlas ? ' (charted system atlas)' : ''));
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (performance.now() < suppressNextLabelClickUntil) {
          e.preventDefault();
          return;
        }
        if (cb.onSelectStar) cb.onSelectStar(name);
      });
      btn.addEventListener('dblclick', function (e) {
        e.stopPropagation();
        if (cb.onDoubleSelectStar) cb.onDoubleSelectStar(name);
      });
      labelLayer.appendChild(btn);
      sectorLabelEls[name] = btn;
    });

    mw.landmarks.forEach(function (lm) {
      const isArm = lm.kind === 'arm';
      const el = document.createElement(isArm ? 'span' : 'button');
      if (!isArm) {
        el.type = 'button';
        el.addEventListener('click', function (e) {
          e.stopPropagation();
          if (performance.now() < suppressNextLabelClickUntil) {
            e.preventDefault();
            return;
          }
          if (lm.id === 'mw:orion-spur') {
            transitionTo('sector');
          } else if (cb.onSelectStar) {
            cb.onSelectStar(lm.id);
          }
        });
      }
      el.className = 'scene-label map-label' + (isArm ? ' scene-annotation is-arm-ann' : (lm.primary ? ' is-charted' : ''));
      el.textContent = lm.label;
      if (isArm && lm.color) el.style.color = lm.color;
      el.hidden = true;
      labelLayer.appendChild(el);
      mwLabelEls[lm.id] = { el: el, lm: lm };
    });

    // ------------------------------------------------------------------
    // Unified Physical-LY Camera State (Sol = [0, 0, 0])
    // ------------------------------------------------------------------
    let active = true;
    let destroyed = false;
    let scaleMode = 'sector'; // semantic HUD tier ('sector' | 'milkyway')
    let projectionMode = 'linear';
    let morphCurrent = 0;
    let morphTarget = 0;
    let selectedStar = null;
    let hoveredStar = null;
    let plannedRoute = [];
    let filterQuery = '';
    let topDown = false;
    let savedPhiBeforeTop = 0.90;
    let paneOffsetPx = 0;
    let yakeDiveArmed = false;
    let userPannedMw = false;

    const MIN_RADIUS_LY = 5.5;
    const MAX_RADIUS_LY = 195000.0;
    const MIN_LOG_R = Math.log(MIN_RADIUS_LY);
    const MAX_LOG_R = Math.log(MAX_RADIUS_LY);

    const desired = {
      pivotLy: new T.Vector3(0, 0, 0),
      theta: 0.56,
      phi: 0.90,
      logR: Math.log(135)
    };
    const current = {
      pivotLy: new T.Vector3(0, 0, 0),
      theta: 0.56,
      phi: 0.90,
      logR: Math.log(135)
    };

    const camLy = new T.Vector3();
    const camDir = new T.Vector3();
    const mwCamLocal = new T.Vector3();
    const tmpVecA = new T.Vector3();

    let userMoved = false;
    let isPointerDragging = false;
    let width = 1;
    let height = 1;
    let rafId = null;
    let lastTime = null;
    let wheelDeltaSum = 0;
    let wheelFlushTimer = null;

    function radiusFromLog(lr) {
      return Math.exp(clamp(lr, MIN_LOG_R, MAX_LOG_R));
    }

    function computeSectorFitRadiusLy() {
      let maxR = 0;
      stationNames.forEach(function (name) {
        maxR = Math.max(maxR, starNodes[name].pos.length());
      });
      const effectiveW = Math.max(200, width - paneOffsetPx);
      const aspect = Math.max(0.55, effectiveW / Math.max(1, height));
      const fovRad = (camera.fov * Math.PI) / 360;
      const dist = (maxR / Math.tan(fovRad)) / Math.min(1.0, aspect * 0.92) * 0.96;
      return clamp(dist, 92, 185);
    }

    function applyCameraProjection() {
      const rLy = radiusFromLog(current.logR);
      const wantFar = clamp(Math.max(24, 130000 / rLy + 24), 24, 2200);
      camera.aspect = width / Math.max(1, height);
      camera.near = 0.012;
      camera.far = wantFar;

      let xOff = 0;
      if (paneOffsetPx > 0 && width > paneOffsetPx * 1.45) {
        xOff = Math.round(paneOffsetPx * 0.5);
      }
      let yOff = 0;
      if (width < height) {
        const vp = host.closest('.map-viewport') || host;
        const br = vp.querySelector('.map-hud-br');
        if (br) {
          const vpRect = vp.getBoundingClientRect();
          const brRect = br.getBoundingClientRect();
          if (brRect.height > 0 && brRect.top < vpRect.top + height * 0.5) {
            yOff = -Math.round((brRect.bottom - vpRect.top) * 0.42);
          }
        }
      }

      if (xOff !== 0 || yOff !== 0) {
        camera.setViewOffset(width, height, xOff, yOff, width, height);
      } else {
        camera.fullWidth = 0;
        camera.updateProjectionMatrix();
      }
    }

    function fitCamera(animate) {
      if (scaleMode === 'milkyway') {
        desired.pivotLy.copy(SGR_A_LY);
        desired.theta = 0.58;
        desired.phi = topDown ? 0.05 : 0.78;
        desired.logR = Math.log(width < height ? 128000 : 94000);
        userPannedMw = false;
      } else {
        desired.pivotLy.set(0, 0, 0); // Always centered cleanly on Sol
        desired.theta = 0.56;
        desired.phi = topDown ? 0.05 : 0.90;
        desired.logR = Math.log(computeSectorFitRadiusLy());
      }
      userMoved = false;
      yakeDiveArmed = false;
      if (!animate || isReduced()) {
        current.pivotLy.copy(desired.pivotLy);
        current.theta = desired.theta;
        current.phi = desired.phi;
        current.logR = desired.logR;
      }
      forceSettleLabels();
      scheduleRender();
    }

    function focusStar(name, animate, opts) {
      const options = opts || {};
      const node = starNodes[name];
      if (!node) return;
      desired.pivotLy.copy(node.pos);
      desired.logR = Math.log(options.fromYaKe ? 26 : (name === 'Ya Ke' ? 22 : 20));
      yakeDiveArmed = false;
      if (topDown) {
        topDown = false;
        desired.phi = 0.90;
        if (cb.onTopDownChange) cb.onTopDownChange(false);
      }
      userMoved = true;
      if (!animate || isReduced()) {
        current.pivotLy.copy(desired.pivotLy);
        current.logR = desired.logR;
        current.phi = desired.phi;
      }
      forceSettleLabels();
      scheduleRender();
    }

    function transitionTo(nextScale, postFocusStar, opts) {
      const options = opts || {};
      if (nextScale === 'milkyway') {
        scaleMode = 'milkyway';
        desired.pivotLy.copy(SGR_A_LY);
        desired.theta = 0.58;
        desired.phi = topDown ? 0.05 : 0.78;
        desired.logR = Math.log(width < height ? 128000 : 94000);
        userPannedMw = false;
      } else {
        scaleMode = 'sector';
        if (postFocusStar && starNodes[postFocusStar]) {
          desired.pivotLy.copy(starNodes[postFocusStar].pos);
          desired.logR = Math.log(options.fromYaKe ? 26 : (postFocusStar === 'Ya Ke' ? 22 : 20));
        } else {
          desired.pivotLy.set(0, 0, 0);
          desired.theta = 0.56;
          desired.phi = topDown ? 0.05 : 0.90;
          desired.logR = Math.log(computeSectorFitRadiusLy());
        }
      }
      yakeDiveArmed = false;
      if (isReduced()) {
        current.pivotLy.copy(desired.pivotLy);
        current.logR = desired.logR;
        current.theta = desired.theta;
        current.phi = desired.phi;
      }
      forceSettleLabels();
      if (cb.onScaleChange) cb.onScaleChange(scaleMode);
      scheduleRender();
    }

    function restoreFromYaKe() {
      yakeDiveArmed = false;
      if (starNodes['Ya Ke']) {
        desired.pivotLy.copy(starNodes['Ya Ke'].pos);
        desired.logR = Math.log(26);
        current.pivotLy.copy(desired.pivotLy);
        current.logR = desired.logR;
      }
      scaleMode = 'sector';
      forceSettleLabels();
      scheduleRender();
    }

    function setProjection(mode) {
      projectionMode = mode === 'compressed' ? 'compressed' : 'linear';
      morphTarget = projectionMode === 'compressed' ? 1 : 0;
      if (isReduced()) {
        morphCurrent = morphTarget;
        updateMorphGeometry();
      }
      forceSettleLabels();
      scheduleRender();
    }

    function setTopDown(flag) {
      if (flag === topDown) return;
      topDown = !!flag;
      if (topDown) {
        savedPhiBeforeTop = desired.phi;
        desired.phi = 0.05;
      } else {
        desired.phi = savedPhiBeforeTop > 0.2 ? savedPhiBeforeTop : 0.90;
      }
      if (isReduced()) current.phi = desired.phi;
      forceSettleLabels();
      scheduleRender();
    }

    function setMilkyWayGrid(on) {
      mw.setGridVisible(on);
      scheduleRender();
    }

    function setFilter(q) {
      filterQuery = (q || '').trim().toLowerCase();
      applyRouteAndSelectionStyles();
      forceSettleLabels();
      scheduleRender();
    }

    function setPaneOffset(px) {
      const next = Math.max(0, Math.round(px || 0));
      if (next === paneOffsetPx) return;
      paneOffsetPx = next;
      applyCameraProjection();
      if (!userMoved && scaleMode === 'sector') {
        desired.logR = Math.log(computeSectorFitRadiusLy());
        if (isReduced()) current.logR = desired.logR;
      }
      forceSettleLabels();
      scheduleRender();
    }

    function updateMorphGeometry() {
      const t = morphCurrent;
      stationNames.forEach(function (name) {
        const node = starNodes[name];
        node.pos.lerpVectors(node.posLin, node.posCmp, t);
        node.core.position.copy(node.pos);
        node.halo.position.copy(node.pos);
        node.ring.position.copy(node.pos);
        node.pick.position.copy(node.pos);
        if (node.yakeBadge) node.yakeBadge.position.copy(node.pos);

        node.stemGeo.vertices[0].copy(node.pos);
        node.stemGeo.vertices[1].set(node.pos.x, 0, node.pos.z);
        node.stemGeo.verticesNeedUpdate = true;
        node.pip.position.set(node.pos.x, 0.02, node.pos.z);
        const tallEnough = Math.abs(node.pos.y) >= 2.2;
        node.stem.visible = tallEnough;
        node.pip.visible = tallEnough;
      });
      const rLy = radiusFromLog(current.logR);
      const beamRad = clamp(rLy * 0.0022, 0.05, 0.42);
      routeRecords.forEach(function (rec) { syncRouteGeometry(rec, beamRad); });
    }

    function applyRouteAndSelectionStyles() {
      const activeHops = Object.create(null);
      const inRouteSet = Object.create(null);
      const lastPick = plannedRoute.length ? plannedRoute[plannedRoute.length - 1] : null;
      plannedRoute.forEach(function (s) { inRouteSet[s] = true; });
      GD.plannedHops(plannedRoute, cb.getRoutingMode ? cb.getRoutingMode() : 'fastest').forEach(function (hop) {
        if (!hop || hop.noRoute) return;
        activeHops[hop.from + '|' + hop.to] = true;
        activeHops[hop.to + '|' + hop.from] = true;
      });

      const hasSelection = !!(selectedStar && starNodes[selectedStar]);
      const hasRoute = plannedRoute.length > 1;
      const focusNode = hoveredStar && starNodes[hoveredStar] ? hoveredStar : selectedStar;

      stationNames.forEach(function (name) {
        const node = starNodes[name];
        const inRoute = !!inRouteSet[name];
        const isSel = selectedStar === name;
        const isHov = hoveredStar === name;
        const matchesFilter = !filterQuery || (
          name.toLowerCase().indexOf(filterQuery) >= 0 ||
          GD.displayName(name).toLowerCase().indexOf(filterQuery) >= 0 ||
          node.data.real.toLowerCase().indexOf(filterQuery) >= 0 ||
          node.data.faction.toLowerCase().indexOf(filterQuery) >= 0
        );

        let col = node.specHex;
        if (inRoute) col = name === lastPick ? 0x00ffff : 0xff0099;
        node.coreMat.color.setHex(col);
        node.coreMat.map = (node.isMajor || isSel || isHov || inRoute) ? starFlareTex : starPinTex;

        const dimFactor = matchesFilter ? 1.0 : 0.22;
        node.baseCoreOp = dimFactor;
        node.baseHaloOp = (isSel || isHov || inRoute ? 0.38 : (name === 'Sol' ? 0.14 : 0.10)) * dimFactor;
        node.baseStemOp = (isSel || isHov || inRoute ? 0.45 : 0.13) * dimFactor;
        node.basePipOp = (isSel || isHov || inRoute ? 0.65 : 0.22) * dimFactor;

        node.ring.visible = isSel || inRoute;
        if (node.ring.visible) {
          node.ringMat.color.setHex(isSel ? 0x00ffff : 0xff0099);
        }

        const el = sectorLabelEls[name];
        if (el) {
          el.classList.toggle('is-route', inRoute);
          el.setAttribute('aria-pressed', isSel ? 'true' : 'false');
          el.classList.toggle('is-dimmed', !matchesFilter);
        }
      });

      routeRecords.forEach(function (rec) {
        const key = rec.route.from + '|' + rec.route.to;
        const isActive = !!activeHops[key];
        const incident = focusNode && (rec.route.from === focusNode || rec.route.to === focusNode);
        rec.active = isActive;

        if (isActive) {
          rec.lineMat.color.copy(routeHighlightColor);
          rec.baseLineOp = 1.0;
          rec.lineMat.depthTest = false;
          rec.line.renderOrder = 999;

          rec.glowMat.color.copy(routeHighlightColor);
          rec.baseGlowOp = 0.45;
          rec.glowMat.depthTest = false;
          rec.glow.renderOrder = 998;
        } else {
          rec.lineMat.color.setHex(rec.baseColor);
          if (hasSelection || hoveredStar) {
            rec.baseLineOp = incident ? 0.88 : 0.09;
            rec.baseGlowOp = incident ? 0.26 : 0.0;
          } else if (hasRoute) {
            rec.baseLineOp = 0.09;
            rec.baseGlowOp = 0.0;
          } else {
            rec.baseLineOp = rec.isInter ? 0.22 : 0.24;
            rec.baseGlowOp = 0.0;
          }
          rec.lineMat.depthTest = true;
          rec.line.renderOrder = 0;
          rec.glowMat.depthTest = true;
          rec.glow.renderOrder = 0;
        }
        rec.beamMesh.visible = isActive;
      });
    }

    function setSelectedStar(name) {
      selectedStar = name || null;
      if (selectedStar !== 'Ya Ke') yakeDiveArmed = false;
      applyRouteAndSelectionStyles();
      forceSettleLabels();
      scheduleRender();
    }

    function setPlannedRoute(routeList) {
      plannedRoute = Array.isArray(routeList) ? routeList.slice() : [];
      applyRouteAndSelectionStyles();
      forceSettleLabels();
      scheduleRender();
    }

    // ------------------------------------------------------------------
    // Continuous Logarithmic Zoom & Ya Ke Dive Check
    // ------------------------------------------------------------------
    function applyZoomDelta(deltaLog) {
      userMoved = true;
      const curR = radiusFromLog(current.logR);

      // Check Ya Ke continuous dive ONLY under strict intentional inward approach
      const yaNode = starNodes['Ya Ke'];
      const targetingYaKe = yaNode && selectedStar === 'Ya Ke' && desired.pivotLy.distanceTo(yaNode.pos) < 8.0;
      if (deltaLog < 0 && targetingYaKe) {
        if (curR > 16.0) yakeDiveArmed = true;
        if (yakeDiveArmed && curR < 7.6) {
          yakeDiveArmed = false;
          desired.logR = Math.log(6.2);
          if (cb.onEnterSystem) cb.onEnterSystem('Ya Ke');
          scheduleRender();
          return;
        }
      } else if (deltaLog > 0) {
        yakeDiveArmed = false;
      }

      // If user explicitly zoomed in toward Orion Spur from centered Milky Way preset,
      // gently guide pivot toward Sol only while descending below 28 kLY
      if (deltaLog < 0 && !userPannedMw && scaleMode === 'milkyway' && curR < 28000 && desired.pivotLy.length() > 1) {
        const pull = smoothstep(28000, 1200, curR) * 0.22;
        desired.pivotLy.lerp(new T.Vector3(0, 0, 0), pull);
      }

      const nextLog = desired.logR + deltaLog;
      // Cap queued lead to 0.65 log units so reversals respond immediately
      desired.logR = clamp(
        clamp(nextLog, current.logR - 0.65, current.logR + 0.65),
        MIN_LOG_R,
        MAX_LOG_R
      );

      if (isReduced()) current.logR = desired.logR;
      scheduleRender();
    }

    function panByPixels(dx, dy) {
      userMoved = true;
      if (scaleMode === 'milkyway') userPannedMw = true;
      const rLy = radiusFromLog(current.logR);
      const fovTan = Math.tan((camera.fov * Math.PI) / 360);
      const lyPerPx = (rLy * 2 * fovTan) / Math.max(1, height);
      camera.updateMatrixWorld();
      const e = camera.matrixWorld.elements;
      const right = new T.Vector3(e[0], e[1], e[2]);
      const up = new T.Vector3(e[4], e[5], e[6]);
      desired.pivotLy.addScaledVector(right, -dx * lyPerPx).addScaledVector(up, dy * lyPerPx);
      if (desired.pivotLy.length() > 75000) desired.pivotLy.setLength(75000);
      if (isReduced()) current.pivotLy.copy(desired.pivotLy);
      scheduleRender();
    }

    // ------------------------------------------------------------------
    // Pointer, Wheel & Keyboard Input (including label-drag forwarding)
    // ------------------------------------------------------------------
    const pointers = new Map();
    let downInfo = null;
    let movedDist = 0;
    let lastTap = null;
    let tapTimer = null;
    const raycaster = new T.Raycaster();
    const ndc = new T.Vector2();

    function cancelTap() {
      if (tapTimer) clearTimeout(tapTimer);
      tapTimer = null;
    }

    function normalizedSectorWorldPos(posLy, outVec) {
      const rLy = radiusFromLog(current.logR);
      return outVec.set(
        (posLy.x - camLy.x) / rLy,
        (posLy.y - camLy.y) / rLy,
        (posLy.z - camLy.z) / rLy
      );
    }

    function normalizedMwWorldPos(posMw, outVec) {
      const rLy = radiusFromLog(current.logR);
      return outVec.set(
        (SGR_A_LY.x + posMw.x * 100 - camLy.x) / rLy,
        (SGR_A_LY.y + posMw.y * 100 - camLy.y) / rLy,
        (SGR_A_LY.z + posMw.z * 100 - camLy.z) / rLy
      );
    }

    function pickAtClient(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const rLy = radiusFromLog(current.logR);

      if (rLy < 1600) {
        const hits = raycaster.intersectObjects(pickTargets, false);
        if (hits.length) return hits[0].object.userData.name;
        let nearest = null;
        let best = 24;
        stationNames.forEach(function (name) {
          const p = normalizedSectorWorldPos(starNodes[name].pos, tmpVecA).project(camera);
          if (p.z < -1 || p.z > 1) return;
          const d = Math.hypot((p.x * 0.5 + 0.5) * width - (clientX - rect.left), (-p.y * 0.5 + 0.5) * height - (clientY - rect.top));
          if (d < best) { best = d; nearest = name; }
        });
        return nearest;
      } else {
        let nearest = null;
        let best = 28;
        mw.landmarks.forEach(function (lm) {
          if (lm.kind === 'arm') return;
          const p = normalizedMwWorldPos(lm.pos, tmpVecA).project(camera);
          if (p.z < -1 || p.z > 1) return;
          const d = Math.hypot((p.x * 0.5 + 0.5) * width - (clientX - rect.left), (-p.y * 0.5 + 0.5) * height - (clientY - rect.top));
          if (d < best) { best = d; nearest = lm.id; }
        });
        return nearest;
      }
    }

    function onPointerDown(e) {
      if (!active) return;
      if (e.button !== 0 && e.button !== 2) return;
      const fromLabel = !!(e.target && e.target.closest && e.target.closest('.scene-label'));
      if (!fromLabel) e.preventDefault();
      if (!pointers.size) {
        movedDist = 0;
        downInfo = { x: e.clientX, y: e.clientY, button: e.button, fromLabel: fromLabel };
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!fromLabel) {
        try { host.setPointerCapture(e.pointerId); } catch (err) {}
      }
      if (pointers.size > 1) {
        movedDist = 999;
        cancelTap();
      }
    }

    function onPointerMove(e) {
      if (!active) return;
      if (!pointers.has(e.pointerId)) {
        // Hover highlighting over stars
        if (!isPointerDragging && e.pointerType === 'mouse') {
          const rLy = radiusFromLog(current.logR);
          const hit = rLy < 1600 ? pickAtClient(e.clientX, e.clientY) : null;
          if (hit !== hoveredStar) {
            hoveredStar = (hit && starNodes[hit]) ? hit : null;
            applyRouteAndSelectionStyles();
            scheduleRender();
          }
        }
        return;
      }

      const before = Array.from(pointers.values());
      const old = pointers.get(e.pointerId);
      const dx = e.clientX - old.x;
      const dy = e.clientY - old.y;
      movedDist += Math.hypot(dx, dy);
      if (movedDist > 5) {
        cancelTap();
        isPointerDragging = true;
        if (downInfo && downInfo.fromLabel) {
          suppressNextLabelClickUntil = performance.now() + 260;
          try { host.setPointerCapture(e.pointerId); } catch (err) {}
        }
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const after = Array.from(pointers.values());

      if (after.length >= 2) {
        const d0 = Math.hypot(before[0].x - before[1].x, before[0].y - before[1].y);
        const d1 = Math.hypot(after[0].x - after[1].x, after[0].y - after[1].y);
        if (d0 > 0 && d1 > 0) applyZoomDelta(Math.log(d0 / d1));
        panByPixels(dx * 0.5, dy * 0.5);
      } else if (movedDist > 4 && downInfo) {
        if (downInfo.button === 2 || e.shiftKey) {
          panByPixels(dx, dy);
        } else {
          userMoved = true;
          desired.theta -= dx * 0.0055;
          desired.phi = clamp(desired.phi - dy * 0.0055, 0.05, Math.PI - 0.05);
          const nextTD = desired.phi < 0.14;
          if (nextTD !== topDown) {
            topDown = nextTD;
            if (cb.onTopDownChange) cb.onTopDownChange(topDown);
          }
          if (isReduced()) {
            current.theta = desired.theta;
            current.phi = desired.phi;
          }
          scheduleRender();
        }
      }
    }

    function onPointerUp(e) {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      try { if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId); } catch (err) {}
      if (!pointers.size) isPointerDragging = false;

      if (!pointers.size && movedDist <= 6 && e.type === 'pointerup' && downInfo && downInfo.button === 0 && !downInfo.fromLabel) {
        const hitId = pickAtClient(e.clientX, e.clientY);
        const now = performance.now();
        if (hitId && lastTap && lastTap.id === hitId && now - lastTap.time < 320) {
          cancelTap();
          lastTap = null;
          if (hitId === 'mw:orion-spur') {
            transitionTo('sector');
          } else if (cb.onDoubleSelectStar) {
            cb.onDoubleSelectStar(hitId);
          }
        } else {
          cancelTap();
          lastTap = { id: hitId, time: now };
          if (hitId) {
            if (hitId === 'Ya Ke') {
              tapTimer = setTimeout(function () {
                tapTimer = null;
                if (cb.onSelectStar) cb.onSelectStar(hitId);
              }, 230);
            } else if (cb.onSelectStar) {
              cb.onSelectStar(hitId);
            }
          } else if (cb.onClearSelection) {
            cb.onClearSelection();
          }
        }
      }
    }

    function onWheel(e) {
      if (!active) return;
      e.preventDefault();
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 16;
      else if (e.deltaMode === 2) dy *= height || 600;
      const clampedPx = clamp(dy, -180, 180);
      const rLy = radiusFromLog(current.logR);
      const gain = rLy < 1000 ? 0.095 : 0.128;
      wheelDeltaSum += (clampedPx / 100) * gain;
      if (wheelFlushTimer === null) {
        wheelFlushTimer = requestAnimationFrame(function () {
          wheelFlushTimer = null;
          const d = wheelDeltaSum;
          wheelDeltaSum = 0;
          if (Math.abs(d) > 1e-5) applyZoomDelta(d);
        });
      }
    }

    function onKeyDown(e) {
      if (!active || (e.target !== canvas && e.target !== host)) return;
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', '0', 't', 'T'].indexOf(e.key) < 0) return;
      e.preventDefault();
      if (e.key === '0') { fitCamera(true); if (cb.onTopDownChange) cb.onTopDownChange(topDown); return; }
      if (e.key === 't' || e.key === 'T') { setTopDown(!topDown); if (cb.onTopDownChange) cb.onTopDownChange(topDown); return; }
      if (e.key === '+' || e.key === '=') { applyZoomDelta(-0.22); return; }
      if (e.key === '-') { applyZoomDelta(0.22); return; }
      const dx = e.key === 'ArrowLeft' ? -24 : (e.key === 'ArrowRight' ? 24 : 0);
      const dy = e.key === 'ArrowUp' ? -24 : (e.key === 'ArrowDown' ? 24 : 0);
      if (e.shiftKey) {
        panByPixels(dx, dy);
      } else {
        userMoved = true;
        desired.theta -= dx * 0.007;
        desired.phi = clamp(desired.phi - dy * 0.007, 0.05, Math.PI - 0.05);
        const nextTD = desired.phi < 0.14;
        if (nextTD !== topDown) {
          topDown = nextTD;
          if (cb.onTopDownChange) cb.onTopDownChange(topDown);
        }
        if (isReduced()) { current.theta = desired.theta; current.phi = desired.phi; }
        scheduleRender();
      }
    }

    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerup', onPointerUp);
    host.addEventListener('pointercancel', onPointerUp);
    host.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('keydown', onKeyDown);
    host.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      if (cb.onWebGLFailure) cb.onWebGLFailure();
    });

    // ------------------------------------------------------------------
    // Render Loop & Anchor-Locked Label Layout
    // ------------------------------------------------------------------
    function scheduleRender() {
      if (rafId !== null || destroyed || !active || document.hidden) return;
      rafId = requestAnimationFrame(renderFrame);
    }

    function updateLabels(now, rLy, sectorAlpha, mwBeaconAlpha, cameraMoving) {
      const vp = host.closest('.map-viewport') || host;
      const avoidRects = global.SceneLabelLayout.overlayRects(host, vp.querySelectorAll('[data-label-avoid]'));
      leaders.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
      const bounds = { x: 4, y: 4, w: Math.max(1, width - 8), h: Math.max(1, height - 8) };
      const fovTan = Math.tan((camera.fov * Math.PI) / 360);

      if (rLy < 1600 && sectorAlpha > 0.12) {
        Object.keys(mwLabelEls).forEach(function (id) {
          mwLabelEls[id].el.hidden = true;
          if (mwLeaderLines[id]) mwLeaderLines[id].style.display = 'none';
        });

        const items = [];
        const elements = new Map();
        const depthMap = Object.create(null);

        stationNames.forEach(function (name) {
          const worldP = normalizedSectorWorldPos(starNodes[name].pos, tmpVecA);
          const distNorm = worldP.length();
          const p = worldP.clone().project(camera);
          if (p.z <= -1 || p.z >= 1) return;
          const x = (p.x * 0.5 + 0.5) * width;
          const y = (-p.y * 0.5 + 0.5) * height;
          if (!isFinite(x) || !isFinite(y)) return;

          const el = sectorLabelEls[name];
          const sz = labelSize(el);
          const inRoute = plannedRoute.indexOf(name) >= 0;
          const isSel = selectedStar === name;
          const isCore = INNER_CORE_NAMES.has(name);
          const matchesFilter = filterQuery.length > 0 && (
            name.toLowerCase().indexOf(filterQuery) >= 0 ||
            GD.displayName(name).toLowerCase().indexOf(filterQuery) >= 0 ||
            starNodes[name].data.faction.toLowerCase().indexOf(filterQuery) >= 0
          );

          const tier = isSel ? 3
            : ((inRoute || name === 'Sol' || name === 'Ya Ke') ? 2
              : (OVERVIEW_ANCHOR_NAMES.has(name) ? 1 : 0));

          const dLy = Math.max(1, distNorm * rLy);
          depthMap[name] = dLy;
          items.push({
            id: name,
            x: x,
            y: y,
            r: Math.max(5, (name === 'Sol' ? 10 : 7) / Math.max(0.55, fovTan * 2)),
            w: sz.w,
            h: sz.h,
            tier: tier,
            priority: (STATIC_STAR_PRIORITY[name] != null ? STATIC_STAR_PRIORITY[name] : 100) + (matchesFilter ? 500 : 0),
            forceShow: !!(isSel || inRoute || matchesFilter || name === 'Sol' || name === 'Ya Ke'),
            canHideIfCrowded: isCore && morphCurrent < 0.45 && rLy > 62
          });
          elements.set(name, el);
        });

        const res = sectorLabelTracker.update(items, bounds, avoidRects, { now: now, moving: cameraMoving });
        const painted = new Set();
        const nextSnapshot = Object.create(null);

        res.labels.forEach(function (l) {
          if (!l.visible) return;
          const el = elements.get(l.id);
          if (!el) return;
          painted.add(el);
          el.hidden = false;
          el.style.transform = 'translate3d(' + l.x.toFixed(1) + 'px,' + l.y.toFixed(1) + 'px,0)';
          el.style.opacity = sectorAlpha < 0.99 ? sectorAlpha.toFixed(3) : '';
          el.style.pointerEvents = (l.placed && sectorAlpha > 0.25) ? 'auto' : 'none';
          if (depthMap[l.id] != null) el.style.zIndex = String(20000 - Math.round(depthMap[l.id]));
          nextSnapshot[l.id] = {
            dx: Number((l.dx != null ? l.dx : 0).toFixed(2)),
            dy: Number((l.dy != null ? l.dy : 0).toFixed(2)),
            side: l.side || 0
          };

          let line = sectorLeaderLines[l.id];
          if (!line) {
            line = sectorLeaderLines[l.id] = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            leaders.appendChild(line);
          }
          line.style.display = l.leader ? '' : 'none';
          if (l.leader) {
            line.setAttribute('x1', l.leader.x1.toFixed(1));
            line.setAttribute('y1', l.leader.y1.toFixed(1));
            line.setAttribute('x2', l.leader.x2.toFixed(1));
            line.setAttribute('y2', l.leader.y2.toFixed(1));
            line.style.opacity = sectorAlpha < 0.99 ? sectorAlpha.toFixed(3) : '';
          }
        });
        lastLabelSnapshot = nextSnapshot;

        stationNames.forEach(function (n) {
          if (!painted.has(sectorLabelEls[n])) {
            sectorLabelEls[n].hidden = true;
            if (sectorLeaderLines[n]) sectorLeaderLines[n].style.display = 'none';
          }
        });

        if (hoveredStar && starNodes[hoveredStar] && sectorLabelEls[hoveredStar] && sectorLabelEls[hoveredStar].hidden && sectorAlpha > 0.25) {
          const hWorld = normalizedSectorWorldPos(starNodes[hoveredStar].pos, tmpVecA);
          const hp = hWorld.clone().project(camera);
          if (hp.z > -1 && hp.z < 1) {
            const hx = (hp.x * 0.5 + 0.5) * width;
            const hy = (-hp.y * 0.5 + 0.5) * height;
            if (isFinite(hx) && isFinite(hy)) {
              hoverTip.textContent = sectorLabelEls[hoveredStar].textContent;
              hoverTip.hidden = false;
              const tw = hoverTip.offsetWidth || 80;
              const th = hoverTip.offsetHeight || 20;
              const tx = clamp(hx + 12, 6, Math.max(6, width - tw - 6));
              const ty = clamp(hy - th * 0.5, 6, Math.max(6, height - th - 6));
              hoverTip.style.transform = 'translate3d(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0)';
            } else {
              hoverTip.hidden = true;
            }
          } else {
            hoverTip.hidden = true;
          }
        } else {
          hoverTip.hidden = true;
        }
        return res.animating;
      } else {
        hoverTip.hidden = true;
        lastLabelSnapshot = Object.create(null);
        stationNames.forEach(function (n) {
          sectorLabelEls[n].hidden = true;
          if (sectorLeaderLines[n]) sectorLeaderLines[n].style.display = 'none';
        });

        const items = [];
        const elements = new Map();
        const mwLabelAlpha = clamp(Math.max(mwBeaconAlpha, smoothstep(Math.log(1400), Math.log(4500), current.logR)), 0, 1);

        if (mwLabelAlpha > 0.05) {
          mw.landmarks.forEach(function (lm, idx) {
            const entry = mwLabelEls[lm.id];
            const p = normalizedMwWorldPos(lm.pos, tmpVecA).project(camera);
            if (p.z <= -1 || p.z >= 1) return;
            const x = (p.x * 0.5 + 0.5) * width;
            const y = (-p.y * 0.5 + 0.5) * height;
            if (!isFinite(x) || !isFinite(y)) return;
            const sz = labelSize(entry.el);
            const isPrimary = lm.kind !== 'arm';
            items.push({
              id: lm.id,
              x: x,
              y: y,
              r: isPrimary ? 9 : 4,
              w: sz.w,
              h: sz.h,
              centered: !isPrimary,
              clearance: 12,
              tier: lm.primary ? 3 : (isPrimary ? 2 : 0),
              priority: lm.id === 'mw:orion-spur' ? 300 : (isPrimary ? 200 : 100 - idx),
              forceShow: !!(lm.primary || isPrimary)
            });
            elements.set(lm.id, entry.el);
          });
        }

        const res = mwLabelTracker.update(items, bounds, avoidRects, { now: now, moving: cameraMoving });
        const painted = new Set();

        res.labels.forEach(function (l) {
          if (!l.visible) return;
          const el = elements.get(l.id);
          if (!el) return;
          painted.add(el);
          el.hidden = false;
          el.style.transform = 'translate3d(' + l.x.toFixed(1) + 'px,' + l.y.toFixed(1) + 'px,0)';
          el.style.opacity = mwLabelAlpha < 0.99 ? mwLabelAlpha.toFixed(3) : '';
          el.style.pointerEvents = (l.placed && el.tagName === 'BUTTON' && mwLabelAlpha > 0.25) ? 'auto' : 'none';

          let line = mwLeaderLines[l.id];
          if (!line) {
            line = mwLeaderLines[l.id] = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            leaders.appendChild(line);
          }
          line.style.display = l.leader ? '' : 'none';
          if (l.leader) {
            line.setAttribute('x1', l.leader.x1.toFixed(1));
            line.setAttribute('y1', l.leader.y1.toFixed(1));
            line.setAttribute('x2', l.leader.x2.toFixed(1));
            line.setAttribute('y2', l.leader.y2.toFixed(1));
            line.style.opacity = mwLabelAlpha < 0.99 ? mwLabelAlpha.toFixed(3) : '';
          }
        });

        Object.keys(mwLabelEls).forEach(function (id) {
          if (!painted.has(mwLabelEls[id].el)) {
            mwLabelEls[id].el.hidden = true;
            if (mwLeaderLines[id]) mwLeaderLines[id].style.display = 'none';
          }
        });
        return res.animating;
      }
    }

    function renderFrame(now) {
      rafId = null;
      if (destroyed || !active) return;
      const dt = lastTime === null ? 0.016 : clamp((now - lastTime) / 1000, 0.001, 0.06);
      lastTime = now;

      let keepGoing = false;
      let cameraMoving = isPointerDragging || Math.abs(wheelDeltaSum) > 1e-4;

      const damp = isReduced() ? 1 : (1 - Math.exp(-8.8 * dt));
      const dLog = desired.logR - current.logR;
      const dTheta = desired.theta - current.theta;
      const dPhi = desired.phi - current.phi;
      const dPivot = current.pivotLy.distanceTo(desired.pivotLy);

      current.pivotLy.lerp(desired.pivotLy, damp);
      current.theta = lerp(current.theta, desired.theta, damp);
      current.phi = lerp(current.phi, desired.phi, damp);
      current.logR = lerp(current.logR, desired.logR, damp);

      const curRLy = radiusFromLog(current.logR);
      if (
        dPivot > Math.max(0.05, curRLy * 0.002) ||
        Math.abs(dTheta) > 0.0025 ||
        Math.abs(dPhi) > 0.0025 ||
        Math.abs(dLog) > 0.003
      ) {
        cameraMoving = true;
      }

      if (
        dPivot > Math.max(0.01, curRLy * 0.0004) ||
        Math.abs(dTheta) > 0.0003 ||
        Math.abs(dPhi) > 0.0003 ||
        Math.abs(dLog) > 0.0006
      ) {
        keepGoing = true;
      } else {
        current.pivotLy.copy(desired.pivotLy);
        current.theta = desired.theta;
        current.phi = desired.phi;
        current.logR = desired.logR;
      }

      if (Math.abs(morphCurrent - morphTarget) > 0.001) {
        const md = isReduced() ? 1 : (1 - Math.exp(-10 * dt));
        morphCurrent = lerp(morphCurrent, morphTarget, md);
        if (Math.abs(morphCurrent - morphTarget) <= 0.002) morphCurrent = morphTarget;
        updateMorphGeometry();
        keepGoing = true;
      }

      // Compute camera in double-precision LY around pivotLy
      const clampedPhi = clamp(current.phi, 0.04, Math.PI - 0.04);
      const sinP = Math.sin(clampedPhi);
      camDir.set(
        sinP * Math.sin(current.theta),
        Math.cos(clampedPhi),
        sinP * Math.cos(current.theta)
      );
      camLy.copy(current.pivotLy).addScaledVector(camDir, curRLy);

      // Keep camera at floating origin (0,0,0) looking along -camDir
      camera.position.set(0, 0, 0);
      camera.lookAt(tmpVecA.set(-camDir.x, -camDir.y, -camDir.z));
      const wantFar = clamp(Math.max(24, 130000 / curRLy + 24), 24, 2200);
      if (Math.abs(wantFar - camera.far) > camera.far * 0.04) {
        camera.far = wantFar;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();

      // Apply exact floating-origin root transforms in double -> WebGL float32
      sectorGroup.position.set(-camLy.x / curRLy, -camLy.y / curRLy, -camLy.z / curRLy);
      sectorGroup.scale.set(1 / curRLy, 1 / curRLy, 1 / curRLy);

      mw.group.position.set(
        (SGR_A_LY.x - camLy.x) / curRLy,
        (SGR_A_LY.y - camLy.y) / curRLy,
        (SGR_A_LY.z - camLy.z) / curRLy
      );
      mw.group.scale.set(100 / curRLy, 100 / curRLy, 100 / curRLy);

      mwCamLocal.set(
        (camLy.x - SGR_A_LY.x) * 0.01,
        (camLy.y - SGR_A_LY.y) * 0.01,
        (camLy.z - SGR_A_LY.z) * 0.01
      );

      // Continuous scale-driven reveals derived cleanly from rendered logR
      const sectorAlpha = 1.0 - smoothstep(Math.log(240), Math.log(950), current.logR);
      const mwDiskAlpha = smoothstep(Math.log(320), Math.log(2400), current.logR);
      const mwBeaconAlpha = smoothstep(Math.log(900), Math.log(3200), current.logR);

      // Semantic HUD tier switch with hysteresis (never jumps camera!)
      if (scaleMode === 'sector' && curRLy > 2100) {
        scaleMode = 'milkyway';
        if (cb.onScaleChange) cb.onScaleChange('milkyway');
      } else if (scaleMode === 'milkyway' && curRLy < 1300) {
        scaleMode = 'sector';
        if (cb.onScaleChange) cb.onScaleChange('sector');
      }

      sectorGroup.visible = sectorAlpha > 0.008;
      if (sectorGroup.visible) {
        const astroFade = (1 - morphCurrent) * sectorAlpha;
        astroGroupOpacity(astroFade, curRLy);
        const coreEdgeAtten = lerp(1.0 - smoothstep(55, 110, curRLy) * 0.48, 1.0, morphCurrent);
        const beamRad = clamp(curRLy * 0.0022, 0.05, 0.42);

        stationNames.forEach(function (name) {
          const node = starNodes[name];
          const camDistLy = Math.max(5.0, normalizedSectorWorldPos(node.pos, tmpVecA).length() * curRLy);
          const cScale = node.baseScaleFactor * clamp(camDistLy, 18, 220);
          node.core.scale.set(cScale, cScale, 1);
          node.halo.scale.set(cScale * 1.75, cScale * 1.75, 1);

          node.coreMat.opacity = (node.baseCoreOp != null ? node.baseCoreOp : 1.0) * sectorAlpha;
          node.haloMat.opacity = node.baseHaloOp * sectorAlpha;
          node.stemMat.opacity = node.baseStemOp * astroFade;
          node.pipMat.opacity = node.basePipOp * astroFade;

          node.ring.quaternion.copy(camera.quaternion);
          const rs = clamp(camDistLy * 0.015, 0.45, 2.6);
          node.ring.scale.set(rs, rs, 1);
        });

        routeRecords.forEach(function (rec) {
          const edgeAtten = (!rec.active && rec.trueDistLy < 12) ? coreEdgeAtten : 1.0;
          rec.lineMat.opacity = rec.baseLineOp * sectorAlpha * edgeAtten;
          rec.glowMat.opacity = rec.baseGlowOp * sectorAlpha * edgeAtten;
          if (rec.beamMesh.visible) {
            rec.beamMat.uniforms.uOpacity.value = 0.85 * sectorAlpha;
            syncRouteGeometry(rec, beamRad);
          }
        });
      }

      mw.setVisibility(mwDiskAlpha, mwBeaconAlpha, mwCamLocal, curRLy);

      skyBandMat.uniforms.uOpacity.value = 0.72 * (1.0 - mwDiskAlpha * 0.65);
      bgMat.uniforms.uOpacity.value = 0.78 * (1.0 - mwDiskAlpha * 0.35);

      renderer.render(scene, camera);

      const labelsAnimating = updateLabels(now, curRLy, sectorAlpha, mwBeaconAlpha, cameraMoving);
      if (labelsAnimating) keepGoing = true;

      if (keepGoing) scheduleRender();
    }

    function astroGroupOpacity(fade, curRLy) {
      astrolabeGroup.visible = fade > 0.01;
      solCompassMat.opacity = 0.18 * fade;
      const closeNorthFade = smoothstep(75, 40, curRLy);
      solNorthMat.opacity = 0.16 * fade * closeNorthFade;
      if (!astrolabeGroup.visible) return;
      astroDiscMat.opacity = 0.022 * fade;
      astroSpokeMat.opacity = 0.08 * fade;
      const closeSolFade = smoothstep(85, 42, curRLy);
      lyRings.forEach(function (lr) {
        const k = lr.ly === 10 ? closeSolFade : 1.0;
        lr.mat.opacity = lr.baseOpacity * fade * k;
      });
      ringSprites.forEach(function (rs) {
        rs.mat.opacity = 0.55 * fade;
        const sz = clamp(curRLy * 0.075, 4.5, 13.0);
        rs.sprite.scale.set(sz, sz * 0.375, 1);
      });
    }

    function resize() {
      width = host.clientWidth || 800;
      height = host.clientHeight || 600;
      labelSizes = new WeakMap();
      applyCameraProjection();
      const pr = Math.min(global.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(pr);
      renderer.setSize(width, height, false);
      mw.setPixelRatio(pr);
      bgMat.uniforms.uPixelRatio.value = pr;
      if (!userMoved && scaleMode === 'sector') fitCamera(false);
      else scheduleRender();
    }

    const observer = new ResizeObserver(resize);
    observer.observe(host);
    global.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', scheduleRender);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { labelSizes = new WeakMap(); forceSettleLabels(); scheduleRender(); });
    }

    function setActive(on) {
      active = !!on;
      host.style.display = active ? '' : 'none';
      if (!active) {
        if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
        lastTime = null;
      } else {
        forceSettleLabels();
        resize();
        scheduleRender();
      }
    }

    function getState() {
      return {
        scaleMode: scaleMode,
        projectionMode: projectionMode,
        topDown: topDown,
        radius: radiusFromLog(current.logR),
        radiusLy: radiusFromLog(current.logR),
        desiredRadiusLy: radiusFromLog(desired.logR),
        pivotLy: current.pivotLy.toArray(),
        target: current.pivotLy.toArray(),
        theta: current.theta,
        phi: current.phi,
        selectedStar: selectedStar,
        morphCurrent: morphCurrent,
        paneOffsetPx: paneOffsetPx,
        sectorAlpha: 1.0 - smoothstep(Math.log(240), Math.log(950), current.logR),
        mwAlpha: smoothstep(Math.log(200), Math.log(1500), current.logR),
        labelOffsets: lastLabelSnapshot
      };
    }

    function dispose() {
      destroyed = true;
      cancelTap();
      if (wheelFlushTimer !== null) cancelAnimationFrame(wheelFlushTimer);
      if (rafId !== null) cancelAnimationFrame(rafId);
      observer.disconnect();
      global.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', scheduleRender);
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerup', onPointerUp);
      host.removeEventListener('pointercancel', onPointerUp);
      host.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('keydown', onKeyDown);

      mw.dispose();
      skyDomeGeo.dispose();
      skyBandMat.dispose();
      bgGeo.dispose();
      bgMat.dispose();
      starFlareTex.dispose();
      starPinTex.dispose();
      astroDisposables.forEach(function (d) { d.dispose(); });
      stemPipGeo.dispose();
      selRingGeo.dispose();
      yakeOrbitGeo1.dispose();
      yakeOrbitGeo2.dispose();
      cylGeoCache.dispose();
      stationNames.forEach(function (n) {
        const node = starNodes[n];
        node.coreMat.dispose();
        node.haloMat.dispose();
        node.ringMat.dispose();
        node.stemGeo.dispose();
        node.stemMat.dispose();
        node.pipMat.dispose();
        node.pick.geometry.dispose();
        node.pick.material.dispose();
      });
      routeRecords.forEach(function (r) {
        r.geo.dispose();
        r.lineMat.dispose();
        r.glowMat.dispose();
        r.beamMat.dispose();
      });
      renderer.dispose();
      canvas.remove();
      leaders.remove();
      labelLayer.remove();
    }

    resize();
    applyRouteAndSelectionStyles();
    scheduleRender();

    return {
      setActive: setActive,
      transitionTo: transitionTo,
      restoreFromYaKe: restoreFromYaKe,
      setProjection: setProjection,
      setTopDown: setTopDown,
      setMilkyWayGrid: setMilkyWayGrid,
      setSelectedStar: setSelectedStar,
      setPlannedRoute: setPlannedRoute,
      setFilter: setFilter,
      setPaneOffset: setPaneOffset,
      focusStar: focusStar,
      fitCamera: function () { fitCamera(true); },
      zoomIn: function () { applyZoomDelta(-0.24); },
      zoomOut: function () { applyZoomDelta(0.24); },
      redraw: function () { forceSettleLabels(); scheduleRender(); },
      getState: getState,
      dispose: dispose
    };
  }

  global.GalaxyScene = { create: create };
})(globalThis);
