/**
 * XenoWorld — Lanse Viziteh 68m truncated-icosahedron cavern basin (Three.js r160),
 * Studio -> Roster -> Hunt workflow, multispectral Headlamp / IR / MAG optics,
 * full 7x4 B-field loops, Voronoi radiolarian + classic sulfur jellies,
 * worm balls, hydrothermal vents, mobile virtual joystick, and full lunge-digest strike.
 */
(function (global) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var RIN = 160;
  var ROUT = 196;
  var FLOOR_Y = -58;
  var QUARRY_COUNT = 10;

  var GLSL_WORLD_SENSE = [
    'vec3 w_heatCol(float h){h=clamp(h,0.0,1.0);',
    '  vec3 a=vec3(0.0,0.0,0.02),b=vec3(0.22,0.02,0.32),c=vec3(0.86,0.22,0.06),d=vec3(1.0,0.8,0.25),e=vec3(1.0,1.0,0.92);',
    '  return h<0.25?mix(a,b,h/0.25):h<0.5?mix(b,c,(h-0.25)/0.25):h<0.8?mix(c,d,(h-0.5)/0.3):mix(d,e,(h-0.8)/0.2);}',
    'vec3 w_magCol(float m){m=clamp(m,0.0,1.2);',
    '  vec3 a=vec3(0.0,0.004,0.012),b=vec3(0.03,0.05,0.28),c=vec3(0.1,0.75,0.95),d=vec3(0.92,1.0,1.0);',
    '  return m<0.3?mix(a,b,m/0.3):m<0.75?mix(b,c,(m-0.3)/0.45):mix(c,d,min(1.0,(m-0.75)/0.45));}'
  ].join('\n');

  var GLSL_VORONOI_JELLY = [
    'vec3 xr_h3(vec3 p){p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6)));return fract(sin(p)*43758.5453);}',
    'vec2 xr_vorj(vec3 x){vec3 n=floor(x),f=fract(x);float d1=8.0,d2=8.0;',
    '  for(int k=-1;k<=1;k++)for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){',
    '    vec3 b=vec3(float(i),float(j),float(k));vec3 r=b-f+xr_h3(n+b)*0.85;float d=dot(r,r);',
    '    if(d<d1){d2=d1;d1=d;}else if(d<d2){d2=d;}',
    '  }return vec2(sqrt(d1),sqrt(d2));}'
  ].join('\n');

  function patchWorldMaterial(mat, shared, opts) {
    var baseHeat = opts.heat !== undefined ? opts.heat : 0.14;
    var baseMag = opts.mag !== undefined ? opts.mag : 0.16;
    var isVent = !!opts.isVent;
    var isShell = !!opts.isShell;
    var isPort = !!opts.isPort;
    var isIce = !!opts.isIce;
    var isTendril = !!opts.isTendril;
    var isJelly = !!opts.isJelly;
    var isVoronoi = !!opts.isVoronoi;
    var isClassicBell = !!opts.isClassicBell;
    var isWorm = !!opts.isWorm;
    var defaultJ = opts.poreScale || 4.2;

    mat.onBeforeCompile = function (sh) {
      sh.uniforms.uIR = shared.uIR;
      sh.uniforms.uMag = shared.uMag;
      sh.uniforms.uTime = shared.uTime;
      sh.uniforms.uSens = shared.uSens;
      sh.uniforms.uPulse = shared.uPulse;

      if (sh.vertexShader.indexOf('vXrWorldP;') === -1) {
        var vCommon = '#include <common>\nvarying vec3 vXrWorldP;\nvarying vec3 vXrLocalP;\n' +
          (isVoronoi ? 'attribute float aJ;\nvarying float vXrJellyJ;\n' : '');
        var vProj = '#include <project_vertex>\nvec4 _wp=vec4(transformed,1.0);\nvXrLocalP=position;\n' +
          (isVoronoi ? 'vXrJellyJ=aJ>0.1?aJ:' + defaultJ.toFixed(2) + ';\n' : '') +
          '#ifdef USE_INSTANCING\n_wp=instanceMatrix*_wp;\n#endif\nvXrWorldP=(modelMatrix*_wp).xyz;';
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', vCommon)
          .replace('#include <project_vertex>', vProj);
      }

      var fragHead = '#include <common>\nuniform float uIR;\nuniform float uMag;\nuniform float uTime;\nuniform vec3 uSens;\nuniform float uPulse;\nvarying vec3 vXrWorldP;\nvarying vec3 vXrLocalP;\n' +
        (isVoronoi ? 'varying float vXrJellyJ;\n' : '') +
        GLSL_WORLD_SENSE + (isVoronoi ? '\n' + GLSL_VORONOI_JELLY : '');

      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', fragHead);

      if (isVoronoi) {
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <clipping_planes_fragment>',
          '#include <clipping_planes_fragment>\nvec2 _vv=xr_vorj(normalize(vXrLocalP)*vXrJellyJ);\nfloat _ve=_vv.y-_vv.x;\nif(_ve>0.17)discard;'
        );
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb*=0.75+0.5*smoothstep(0.0,0.17,_ve);'
        );
      } else if (isClassicBell) {
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb*=mix(0.85,1.15,smoothstep(0.1,0.45,length(vXrLocalP.xz)));'
        );
      } else if (isWorm) {
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb*=0.8+0.35*step(0.5,fract(vXrLocalP.y*60.0));'
        );
      } else if (isVent) {
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\nfloat _band=fract(vXrLocalP.y*0.42+sin(vXrLocalP.x*0.9)*0.12);\nvec3 _vc=_band<0.34?vec3(0.78,0.68,0.22):(_band<0.68?vec3(0.42,0.34,0.20):vec3(0.15,0.16,0.18));\ndiffuseColor.rgb=mix(diffuseColor.rgb,_vc,0.62);'
        );
      }

      sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', [
        'if(uIR>0.001||uMag>0.001){',
        '  float _md=distance(vXrWorldP,uSens);',
        '  float _att=exp(-_md*0.020)/(1.0+_md*0.016);',
        '  vec3 _wc=vec3(0.0);',
        '  if(uIR>0.001){',
        '    float _h=' + baseHeat.toFixed(3) + ';',
        isShell ? '_h+=0.08*smoothstep(-54.0,-60.0,vXrWorldP.y)+0.05*sin(vXrWorldP.x*0.09+vXrWorldP.z*0.08);' : '',
        isVent ? 'float _vh=smoothstep(-58.0,-26.0,vXrWorldP.y);_h=mix(0.30,0.88,_vh)+0.08*sin(uTime*3.0+vXrWorldP.y);' : '',
        isPort ? '_h=0.78+0.06*sin(uTime*1.8);' : '',
        isIce ? '_h=0.04+0.03*cos(vXrWorldP.x*0.09)*sin(vXrWorldP.z*0.09);' : '',
        isTendril ? '_h=0.22+0.12*sin(vXrWorldP.y*0.28-uTime*2.0);' : '',
        isJelly ? '_h=' + baseHeat.toFixed(3) + '+0.08*sin(vXrWorldP.y*1.4+uTime*2.5);' : '',
        '    _wc=mix(_wc,w_heatCol(_h),uIR);',
        '  }',
        '  if(uMag>0.001){',
        '    float _m=' + baseMag.toFixed(3) + '*_att;',
        isShell ? 'float _vein=smoothstep(0.92,0.99,abs(sin(vXrWorldP.x*0.055+vXrWorldP.y*0.045)*cos(vXrWorldP.z*0.055)));_m=max(_m,_vein*(0.52+0.34*uPulse)*_att);' : '',
        isTendril ? '_m=(0.62+0.44*sin(vXrWorldP.y*0.48-uTime*4.2+uPulse*2.4))*max(0.22,_att*1.8);' : '',
        isPort ? '_m=0.46*_att;' : '',
        isJelly ? '_m=' + baseMag.toFixed(3) + '*(0.65+0.45*uPulse)*_att;' : '',
        '    _wc=mix(_wc,w_magCol(_m),uMag);',
        '  }',
        '  gl_FragColor.rgb=mix(gl_FragColor.rgb,_wc,clamp(uIR+uMag,0.0,1.0));',
        '}',
        '#include <fog_fragment>'
      ].join('\n'));
    };

    mat.customProgramCacheKey = function () {
      return 'xr_w3_' + baseHeat + '_' + baseMag +
        (isVent ? 'v' : '') + (isShell ? 's' : '') + (isPort ? 'p' : '') +
        (isIce ? 'i' : '') + (isTendril ? 't' : '') + (isJelly ? 'j' : '') +
        (isClassicBell ? 'c' : '') + (isWorm ? 'w' : '') +
        (isVoronoi ? ('r' + defaultJ) : '');
    };
    return mat;
  }

  function mergeStaticGeometries(THREE, list) {
    var totalV = 0;
    var totalI = 0;
    for (var i = 0; i < list.length; i++) {
      var g = list[i];
      totalV += g.attributes.position.count;
      totalI += g.index ? g.index.count : g.attributes.position.count;
    }
    var pos = new Float32Array(totalV * 3);
    var norm = new Float32Array(totalV * 3);
    var idx = new Uint32Array(totalI);
    var vo = 0;
    var io = 0;

    for (var k = 0; k < list.length; k++) {
      var geom = list[k];
      if (!geom.attributes.normal) geom.computeVertexNormals();
      var gp = geom.attributes.position;
      var gn = geom.attributes.normal;
      var count = gp.count;
      for (var v = 0; v < count; v++) {
        pos[(vo + v) * 3] = gp.getX(v);
        pos[(vo + v) * 3 + 1] = gp.getY(v);
        pos[(vo + v) * 3 + 2] = gp.getZ(v);
        norm[(vo + v) * 3] = gn.getX(v);
        norm[(vo + v) * 3 + 1] = gn.getY(v);
        norm[(vo + v) * 3 + 2] = gn.getZ(v);
      }
      if (geom.index) {
        var gi = geom.index;
        for (var j = 0; j < gi.count; j++) {
          idx[io++] = vo + gi.getX(j);
        }
      } else {
        for (var j2 = 0; j2 < count; j2++) {
          idx[io++] = vo + j2;
        }
      }
      vo += count;
      geom.dispose();
    }

    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    out.setIndex(new THREE.BufferAttribute(idx, 1));
    return out;
  }

  function buildTruncatedIcosahedron(THREE, rin) {
    var phi = (1 + Math.sqrt(5)) * 0.5;
    var rawV = [
      [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
      [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
      [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1]
    ].map(function (c) {
      return new THREE.Vector3(c[0], c[1], c[2]).normalize();
    });

    var icoFaces = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
    ];

    // Directed half-edges from a->b get unique vertex index
    var edgeVerts = Object.create(null);
    var truncVerts = [];
    function getTruncVert(a, b) {
      var key = a + '_' + b;
      if (edgeVerts[key] !== undefined) return edgeVerts[key];
      var v = new THREE.Vector3().lerpVectors(rawV[a], rawV[b], 1 / 3).normalize().multiplyScalar(rin);
      var id = truncVerts.length;
      truncVerts.push(v);
      edgeVerts[key] = id;
      return id;
    }

    // Build hexagons from original triangle faces
    var hexagons = [];
    for (var fi = 0; fi < icoFaces.length; fi++) {
      var f = icoFaces[fi];
      hexagons.push([
        getTruncVert(f[0], f[1]),
        getTruncVert(f[1], f[0]),
        getTruncVert(f[1], f[2]),
        getTruncVert(f[2], f[1]),
        getTruncVert(f[2], f[0]),
        getTruncVert(f[0], f[2])
      ]);
    }

    // Order each vertex's 5 neighboring vertices cyclically around rawV[vi]
    var pentagons = [];
    for (var vi = 0; vi < 12; vi++) {
      var nrm = rawV[vi];
      var ref = Math.abs(nrm.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      var tan = new THREE.Vector3().crossVectors(ref, nrm).normalize();
      var bitan = new THREE.Vector3().crossVectors(nrm, tan).normalize();

      var nbrs = [];
      for (var fi2 = 0; fi2 < icoFaces.length; fi2++) {
        var face = icoFaces[fi2];
        for (var c = 0; c < 3; c++) {
          if (face[c] === vi) {
            var nb = face[(c + 1) % 3];
            if (nbrs.indexOf(nb) === -1) nbrs.push(nb);
            var nb2 = face[(c + 2) % 3];
            if (nbrs.indexOf(nb2) === -1) nbrs.push(nb2);
          }
        }
      }

      nbrs.sort(function (a, b) {
        var va = rawV[a];
        var vb = rawV[b];
        var aa = Math.atan2(va.dot(bitan), va.dot(tan));
        var ab = Math.atan2(vb.dot(bitan), vb.dot(tan));
        return aa - ab;
      });

      var ring = nbrs.map(function (nb) { return getTruncVert(vi, nb); });
      var center = new THREE.Vector3();
      for (var ri = 0; ri < ring.length; ri++) center.add(truncVerts[ring[ri]]);
      center.multiplyScalar(1 / ring.length);
      pentagons.push({ center: center, normal: nrm.clone().negate(), ring: ring });
    }

    // Collect all 90 unique edges of the truncated icosahedron
    var seenEdges = Object.create(null);
    var edges = [];
    function pushEdge(a, b) {
      var key = a < b ? a + '-' + b : b + '-' + a;
      if (seenEdges[key]) return;
      seenEdges[key] = true;
      edges.push([truncVerts[a], truncVerts[b]]);
    }
    for (var hi = 0; hi < hexagons.length; hi++) {
      var h = hexagons[hi];
      for (var k = 0; k < 6; k++) pushEdge(h[k], h[(k + 1) % 6]);
    }
    for (var pi = 0; pi < pentagons.length; pi++) {
      var p = pentagons[pi].ring;
      for (var k2 = 0; k2 < 5; k2++) pushEdge(p[k2], p[(k2 + 1) % 5]);
    }

    // Build wall geometry (hexagons solid + pentagons annular with 14m porthole cutouts)
    var pos = [];
    var triIdx = [];
    function addV(v) {
      var id = pos.length / 3;
      pos.push(v.x, v.y, v.z);
      return id;
    }

    for (var hi2 = 0; hi2 < hexagons.length; hi2++) {
      var hx = hexagons[hi2];
      var hCenter = new THREE.Vector3();
      for (var j = 0; j < 6; j++) hCenter.add(truncVerts[hx[j]]);
      hCenter.multiplyScalar(1 / 6).normalize().multiplyScalar(rin + 1.6);
      var cId = addV(hCenter);
      var vIds = hx.map(function (vid) { return addV(truncVerts[vid]); });
      for (var s = 0; s < 6; s++) {
        // Outward winding so BackSide renders inward cleanly
        triIdx.push(cId, vIds[(s + 1) % 6], vIds[s]);
      }
    }

    var portR = 14.0;
    for (var pi2 = 0; pi2 < pentagons.length; pi2++) {
      var pt = pentagons[pi2];
      var outerIds = pt.ring.map(function (vid) { return addV(truncVerts[vid]); });
      var innerIds = pt.ring.map(function (vid) {
        var dir = new THREE.Vector3().subVectors(truncVerts[vid], pt.center).normalize();
        var rim = pt.center.clone().addScaledVector(dir, portR);
        return addV(rim);
      });
      for (var k3 = 0; k3 < 5; k3++) {
        var kn = (k3 + 1) % 5;
        triIdx.push(innerIds[k3], outerIds[kn], outerIds[k3]);
        triIdx.push(innerIds[k3], innerIds[kn], outerIds[kn]);
      }
    }

    var wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wallGeo.setIndex(triIdx);
    wallGeo.computeVertexNormals();

    return { wallGeo: wallGeo, pentagons: pentagons, edges: edges, portRadius: portR };
  }

  function boot() {
    var stage = document.getElementById('stage');
    if (!stage) return;

    var THREE = global.CHOMP_THREE;
    var OrbitControls = global.CHOMP_OrbitControls;
    var Genome = global.XenoGenome;
    var Creature = global.XenoCreature;

    if (!THREE || !OrbitControls || !Genome || !Creature) {
      showError(stage, 'CORE MODULES UNAVAILABLE');
      return;
    }

    var renderer;
    try {
      var probe = document.createElement('canvas');
      var gl = probe.getContext('webgl2') || probe.getContext('webgl') || probe.getContext('experimental-webgl');
      if (!gl) throw new Error('WebGL unavailable');
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false
      });
    } catch (_) {
      showError(stage, 'WEBGL CONTEXT UNAVAILABLE');
      return;
    }

    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.className = 'xr-canvas';
    renderer.domElement.setAttribute('aria-label', 'Xeno Rock 3D viewport');
    stage.insertBefore(renderer.domElement, stage.firstChild);

    var errEl = document.getElementById('err');
    if (errEl) errEl.hidden = true;

    var scene = new THREE.Scene();

    (function setupEnvMap() {
      var envScene = new THREE.Scene();
      var g = new THREE.SphereGeometry(20, 24, 12);
      var cols = [];
      var p = g.attributes.position;
      for (var i = 0; i < p.count; i++) {
        var y = p.getY(i) / 20;
        var k = 0.03 + 0.05 * (y + 1);
        cols.push(k * 0.85, k * 0.95, k * 1.15);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      envScene.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));

      function panel(x, y, z, w, h, r, gr, b) {
        var pm = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(r, gr, b) }));
        pm.position.set(x, y, z);
        pm.lookAt(0, 0, 0);
        envScene.add(pm);
      }
      panel(-10, 7, 10, 12, 6, 2.6, 2.5, 2.4);
      panel(11, 4, -9, 10, 4, 0.5, 0.7, 1.0);
      panel(0, -12, 0, 14, 14, 0.05, 0.06, 0.08);
      var pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(envScene, 0.04).texture;
      pmrem.dispose();
    })();

    var shared = {
      uTime: { value: 0 },
      uIR: { value: 0 },
      uMag: { value: 0 },
      uPulse: { value: 0 },
      uSens: { value: new THREE.Vector3() }
    };

    var fogColorVis = new THREE.Color(0.047, 0.043, 0.027);
    var fogColorLightVis = new THREE.Color(0.075, 0.088, 0.092);
    var fogColorIR = new THREE.Color(0.13, 0.012, 0.20);
    var fogColorMag = new THREE.Color(0.0, 0.0, 0.025);
    scene.background = fogColorVis.clone();
    scene.fog = new THREE.FogExp2(fogColorVis.getHex(), 0.0078);

    var camera = new THREE.PerspectiveCamera(50, 1, 0.15, 520);
    camera.position.set(3.8, 1.25, 2.9);

    var controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.5;
    controls.maxDistance = 18;
    controls.enablePan = false;

    var hemi = new THREE.HemisphereLight(0x3a4a58, 0x07090b, 0.55);
    scene.add(hemi);

    var keyLight = new THREE.DirectionalLight(0xfff3e6, 2.0);
    keyLight.position.set(-4, 6, 5);
    scene.add(keyLight);

    var rimLight = new THREE.DirectionalLight(0x9fc4ff, 2.2);
    rimLight.position.set(3, 2.5, -6);
    scene.add(rimLight);

    var headlamp = new THREE.SpotLight(0xfff2dc, 48, 165, Math.PI * 0.36, 0.65, 0.75);
    headlamp.position.copy(camera.position);
    scene.add(headlamp);
    scene.add(headlamp.target);

    var portLight = new THREE.PointLight(0xff3510, 8.5, 145, 1.15);
    portLight.position.set(0, 18, -RIN + 18);
    scene.add(portLight);

    var env = buildEnvironment(THREE, scene, shared);

    // State
    var playmode = 'creator'; // 'creator' | 'hunt'
    var spectrum = 'vis';
    var targetIR = 0;
    var targetMag = 0;
    var currentGenome = Genome.safeNormalize(Genome.DEFAULT_GENOME);
    var currentPose = 'swim';
    var finsVal = 0.15;
    var cutawayOn = false;
    var classicOn = false;
    var threatToggle = false;
    var autoCruise = false;
    var reducedMotion = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);

    var playerCreature = null;
    var playerPos = new THREE.Vector3(0, -4, 0);
    var playerVel = new THREE.Vector3(0, 0, 0);
    var playerYaw = 0.45;
    var playerPitch = 0;
    var playerBank = 0;
    var burstTimer = 0;
    var threatTimer = 0;
    var strikeRing = createShockwaveRing(THREE, scene);

    var jetSystem = createJetExhaust(THREE, scene, shared);
    var jetEmitList = [];

    var huntedTotal = 0;
    var waveCleared = 0;
    var waveNumber = 1;
    var quarryPool = [];

    var joyX = 0;
    var joyY = 0;
    var holdRise = false;
    var holdDive = false;

    var fwdVec = new THREE.Vector3();
    var desiredFwd = new THREE.Vector3();
    var tmpVec = new THREE.Vector3();
    var tmpVec2 = new THREE.Vector3();
    var camDelta = new THREE.Vector3();
    var eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');
    var invPlayerQuat = new THREE.Quaternion();
    var keys = Object.create(null);

    function applyCreatureFlags() {
      if (!playerCreature) return;
      playerCreature.setPose(currentPose);
      playerCreature.setCutaway(cutawayOn);
      playerCreature.setClassic(classicOn);
      playerCreature.setVanes(finsVal);
      if (env && env.setJellyClassic) env.setJellyClassic(classicOn);
    }

    function rebuildPlayer(genome, keepNameInput) {
      currentGenome = Genome.safeNormalize(genome);
      if (playerCreature) {
        scene.remove(playerCreature.group);
        playerCreature.dispose();
      }
      playerCreature = Creature.build(currentGenome, shared, { lod: 'hero' });
      applyCreatureFlags();
      playerCreature.group.position.copy(playerPos);
      scene.add(playerCreature.group);
      syncCreatorInputs(keepNameInput);
    }

    function spawnQuarryWave() {
      for (var i = 0; i < quarryPool.length; i++) {
        if (quarryPool[i].creature) {
          scene.remove(quarryPool[i].creature.group);
          quarryPool[i].creature.dispose();
        }
      }
      quarryPool.length = 0;
      waveCleared = 0;

      for (var q = 0; q < QUARRY_COUNT; q++) {
        var g = Genome.random(Date.now() + q * 4999 + waveNumber * 131);
        var cr = Creature.build(g, shared, { lod: 'npc' });
        var angle = (q / QUARRY_COUNT) * TWO_PI + (Math.random() - 0.5) * 0.5;
        var dist = q < 3 ? (20 + Math.random() * 22) : (46 + Math.random() * 72);
        var pos = new THREE.Vector3(
          Math.cos(angle) * dist,
          FLOOR_Y + 12 + Math.random() * 62,
          Math.sin(angle) * dist
        );
        cr.group.position.copy(pos);
        scene.add(cr.group);
        quarryPool.push({
          id: q + 1,
          code: cr.traits.planLabel.toUpperCase(),
          creature: cr,
          pos: pos,
          vel: new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 2),
          yaw: Math.random() * TWO_PI,
          turnBias: (Math.random() - 0.5) * 0.45,
          speedBase: 1.9 + Math.random() * 1.8,
          threat: 0,
          alive: true
        });
      }
      renderQuarryList();
      updateHudReadouts(0, 60);
    }

    function setSpectrum(mode) {
      spectrum = mode;
      targetIR = mode === 'ir' ? 1 : 0;
      targetMag = mode === 'mag' ? 1 : 0;
      if (reducedMotion) {
        shared.uIR.value = targetIR;
        shared.uMag.value = targetMag;
      }
      var btns = document.querySelectorAll('[data-spec]');
      for (var i = 0; i < btns.length; i++) {
        var active = btns[i].getAttribute('data-spec') === mode;
        btns[i].classList.toggle('is-active', active);
        btns[i].setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      stage.setAttribute('data-spectrum', mode);
    }

    function triggerBurst() {
      if (currentPose === 'dead') return;
      burstTimer = Math.max(burstTimer, 1.0);
    }

    function triggerStrike() {
      if (currentPose === 'dead' || !playerCreature) return;
      threatTimer = Math.max(threatTimer, 1.1);
      burstTimer = Math.max(burstTimer, 0.45);
      strikeRing.trigger(playerPos);

      // Find nearest quarry (<= 13.5m) OR nearest live sulfur jelly (<= 12.5m)
      var targetQuarry = null;
      var qDist = 13.5;
      for (var i = 0; i < quarryPool.length; i++) {
        var q = quarryPool[i];
        if (!q.alive) continue;
        var d = q.pos.distanceTo(playerPos);
        if (d < qDist) {
          qDist = d;
          targetQuarry = q;
        }
      }

      var targetPos = null;
      var capturedJelly = null;
      if (targetQuarry) {
        targetPos = targetQuarry.pos.clone();
        captureQuarry(targetQuarry);
      } else {
        capturedJelly = env.captureNearestJelly(playerPos, 12.5);
        if (capturedJelly) {
          targetPos = capturedJelly.clone();
          huntedTotal += 1;
          stage.setAttribute('data-hunted', String(huntedTotal));
        }
      }

      if (!targetQuarry) {
        for (var j = 0; j < quarryPool.length; j++) {
          var q2 = quarryPool[j];
          if (q2.alive && q2.pos.distanceTo(playerPos) < 28) {
            q2.threat = 1.0;
          }
        }
      }

      // Compute creature-local attack direction and fire multi-phase lunge/seize/digest animation
      var localDir = new THREE.Vector3(1, 0, 0);
      if (targetPos) {
        tmpVec.subVectors(targetPos, playerPos);
        if (tmpVec.lengthSq() > 0.01) {
          eulerTmp.set(-playerPitch, playerYaw, playerBank, 'YXZ');
          invPlayerQuat.setFromEuler(eulerTmp).invert();
          localDir.copy(tmpVec).applyQuaternion(invPlayerQuat).normalize();
          playerYaw = Math.atan2(tmpVec.x, tmpVec.z);
        }
      }
      playerCreature.triggerAttack(localDir, classicOn, true);
    }

    function captureQuarry(q) {
      if (!q.alive) return;
      q.alive = false;
      scene.remove(q.creature.group);
      q.creature.dispose();
      q.creature = null;
      huntedTotal += 1;
      waveCleared += 1;
      strikeRing.trigger(q.pos);
      stage.setAttribute('data-hunted', String(huntedTotal));
      renderQuarryList();
      if (typeof updateHudReadouts === 'function') {
        updateHudReadouts(playerVel.length(), smoothedFps || 60);
      }
      if (waveCleared >= QUARRY_COUNT) {
        waveNumber += 1;
        spawnQuarryWave();
      }
    }

    // ---------- Studio <-> Hunt Mode Controller
    var paneCreator = document.getElementById('pane-creator');
    var paneArena = document.getElementById('pane-arena');
    var btnModeCreator = document.getElementById('btn-mode-creator');
    var btnModeHunt = document.getElementById('btn-mode-hunt');
    var barCreator = document.getElementById('bar-creator');
    var barHunt = document.getElementById('bar-hunt');
    var huntReticle = document.getElementById('hunt-reticle');
    var btnEnterHunt = document.getElementById('btn-enter-hunt');
    var btnPanelHunt = document.getElementById('btn-panel-hunt');

    var tabMorph = document.getElementById('tab-morph');
    var tabVault = document.getElementById('tab-vault');
    var panelMorph = document.getElementById('panel-morph');
    var panelVault = document.getElementById('panel-vault');

    function setStudioTab(which) {
      var isMorph = which === 'morph';
      if (tabMorph) {
        tabMorph.classList.toggle('is-active', isMorph);
        tabMorph.setAttribute('aria-selected', isMorph ? 'true' : 'false');
      }
      if (tabVault) {
        tabVault.classList.toggle('is-active', !isMorph);
        tabVault.setAttribute('aria-selected', !isMorph ? 'true' : 'false');
      }
      if (panelMorph) panelMorph.hidden = !isMorph;
      if (panelVault) panelVault.hidden = isMorph;
      if (global.MapWindow) global.MapWindow.refresh();
    }

    function setGameMode(nextMode) {
      playmode = nextMode === 'hunt' ? 'hunt' : 'creator';
      var isHunt = playmode === 'hunt';
      stage.setAttribute('data-playmode', playmode);

      if (barCreator) barCreator.hidden = isHunt;
      if (barHunt) barHunt.hidden = !isHunt;
      if (huntReticle) huntReticle.hidden = !isHunt;
      if (btnModeCreator) {
        btnModeCreator.classList.toggle('is-active', !isHunt);
        btnModeCreator.setAttribute('aria-pressed', !isHunt ? 'true' : 'false');
      }
      if (btnModeHunt) {
        btnModeHunt.classList.toggle('is-active', isHunt);
        btnModeHunt.setAttribute('aria-pressed', isHunt ? 'true' : 'false');
      }

      if (isHunt) {
        if (global.MapWindow && paneCreator && !paneCreator.hidden) {
          global.MapWindow.closePane(paneCreator, { silent: true, returnFocus: false });
        } else if (paneCreator) {
          paneCreator.hidden = true;
        }
        controls.minDistance = 2.6;
        controls.maxDistance = 30;
        eulerTmp.set(-playerPitch, playerYaw, 0, 'YXZ');
        fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();
        camera.position.copy(playerPos).addScaledVector(fwdVec, -7.2);
        camera.position.y += 2.2;
      } else {
        playerVel.set(0, 0, 0);
        if (global.MapWindow && paneCreator && paneCreator.hidden) {
          global.MapWindow.openPane(paneCreator);
        } else if (paneCreator) {
          paneCreator.hidden = false;
        }
        controls.minDistance = 1.5;
        controls.maxDistance = 18;
        camera.position.set(playerPos.x + 3.6, playerPos.y + 1.25, playerPos.z + 2.8);
      }

      if (global.MapWindow) global.MapWindow.refresh();
      updateHudReadouts(playerVel.length(), smoothedFps || 60);
    }

    if (tabMorph) tabMorph.addEventListener('click', function () { setStudioTab('morph'); });
    if (tabVault) tabVault.addEventListener('click', function () { setStudioTab('vault'); });
    if (btnEnterHunt) btnEnterHunt.addEventListener('click', function () { setGameMode('hunt'); });
    if (btnPanelHunt) btnPanelHunt.addEventListener('click', function () { setGameMode('hunt'); });
    if (btnModeHunt) btnModeHunt.addEventListener('click', function () { setGameMode('hunt'); });
    if (paneCreator) {
      paneCreator.addEventListener('pane:open', function () {
        if (playmode !== 'creator') setGameMode('creator');
      });
    }
    if (paneArena) {
      paneArena.addEventListener('pane:open', function () {
        renderQuarryList();
      });
    }

    function resize() {
      var rect = stage.getBoundingClientRect();
      var w = Math.max(1, Math.floor(rect.width));
      var h = Math.max(1, Math.floor(rect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    }
    resize();
    if (global.ResizeObserver) {
      new global.ResizeObserver(resize).observe(stage);
    }
    global.addEventListener('resize', resize);

    // ---------- DOM Bindings (Creator + Vault + Scanner + HUD + Mobile Pad)
    var hudHunt = document.getElementById('hud-hunt');
    var hudTrg = document.getElementById('hud-trg');
    var hudSpeed = document.getElementById('hud-speed');
    var seedBadge = document.getElementById('seed-val');
    var planReadout = document.getElementById('plan-readout');

    var gNameInput = document.getElementById('g-name');
    var gList = document.getElementById('g-list');
    var gCodeInput = document.getElementById('g-code');
    var gMsg = document.getElementById('g-msg');
    var gFile = document.getElementById('g-file');
    var gMsgTimer = 0;

    var quarryBox = document.getElementById('quarry-list');
    var btnCruise = document.getElementById('btn-cruise');
    var btnThreat = document.getElementById('btn-threat');
    var btnThreatStudio = document.getElementById('btn-threat-studio');
    var btnThreatChip = document.getElementById('btn-threat-chip');
    var btnPadToggle = document.getElementById('btn-pad-toggle');
    var btnRise = document.getElementById('btn-rise');
    var btnDive = document.getElementById('btn-dive');
    var swimPad = document.getElementById('swim-pad');
    var swimKnob = document.getElementById('swim-knob');

    function sayVault(msg) {
      if (!gMsg) return;
      gMsg.textContent = msg;
      clearTimeout(gMsgTimer);
      gMsgTimer = setTimeout(function () { gMsg.textContent = ''; }, 3600);
    }

    function syncCreatorInputs(keepNameInput) {
      var planArch = currentGenome.P.arch || '';
      var planBtns = document.querySelectorAll('[data-arch]');
      for (var i = 0; i < planBtns.length; i++) {
        var val = planBtns[i].getAttribute('data-arch') || '';
        var active = val === planArch;
        planBtns[i].classList.toggle('is-active', active);
        planBtns[i].setAttribute('aria-pressed', active ? 'true' : 'false');
      }

      for (var k = 0; k < Genome.DIAL_KEYS.length; k++) {
        var key = Genome.DIAL_KEYS[k];
        var v = Math.round((currentGenome.P[key] === undefined ? 0.5 : currentGenome.P[key]) * 100);
        var el = document.getElementById('rng-' + key);
        if (el) el.value = String(v);
        var valEl = document.getElementById('val-' + key);
        if (valEl) valEl.textContent = String(v);
      }

      var finEl = document.getElementById('rng-fins');
      var finValEl = document.getElementById('val-fins');
      if (finEl) finEl.value = String(Math.round(finsVal * 100));
      if (finValEl) finValEl.textContent = String(Math.round(finsVal * 100));

      if (seedBadge) seedBadge.textContent = '#' + currentGenome.seed;
      if (planReadout && playerCreature) {
        planReadout.textContent = (playerCreature.traits.planLabel + ' · ' + playerCreature.traits.nChambers + 'ch').toUpperCase();
      }
      if (gCodeInput) gCodeInput.value = Genome.encode(currentGenome);
      if (gNameInput && !keepNameInput) gNameInput.value = currentGenome.name;
    }

    function renderVault() {
      if (!gList) return;
      var items = Genome.readVault();
      gList.textContent = '';
      if (!items.length) {
        var emptyLi = document.createElement('li');
        emptyLi.className = 'xr-vault-empty';
        emptyLi.textContent = 'NONE SAVED';
        gList.appendChild(emptyLi);
        return;
      }
      items.forEach(function (item, idx) {
        var li = document.createElement('li');
        li.className = 'xr-vault-row';

        var loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = 'xr-chip xr-vault-load';
        loadBtn.textContent = item.name;
        loadBtn.title = 'Load ' + item.name;
        loadBtn.addEventListener('click', function () {
          rebuildPlayer(item, false);
          sayVault('LOADED ' + item.name);
        });

        var delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'xr-chip xr-vault-del';
        delBtn.textContent = '×';
        delBtn.setAttribute('aria-label', 'Delete ' + item.name);
        delBtn.addEventListener('click', function () {
          Genome.deleteVaultAt(idx);
          renderVault();
          sayVault('DELETED ' + item.name);
        });

        li.appendChild(loadBtn);
        li.appendChild(delBtn);
        gList.appendChild(li);
      });
    }

    function renderQuarryList() {
      if (!quarryBox) return;
      quarryBox.textContent = '';
      for (var i = 0; i < quarryPool.length; i++) {
        (function (q) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'xr-quarry-item' + (q.alive ? '' : ' is-cleared');
          if (!q.alive) {
            btn.disabled = true;
            btn.textContent = '0' + q.id + ' · ' + q.code + ' · CLEARED';
          } else {
            var d = Math.round(q.pos.distanceTo(playerPos));
            var tK = Math.round(240 + q.creature.traits.heatLevel * 75);
            btn.textContent = '0' + q.id + ' · ' + q.code + ' · ' + d + 'm · ' + tK + 'K · ' + q.creature.traits.magFreq + 'Hz';
            btn.addEventListener('click', function () {
              tmpVec.subVectors(q.pos, playerPos);
              playerYaw = Math.atan2(tmpVec.x, tmpVec.z);
              var hDist = Math.hypot(tmpVec.x, tmpVec.z) || 1;
              playerPitch = Math.max(-1.1, Math.min(1.1, Math.atan2(tmpVec.y, hDist)));
              if (playmode !== 'hunt') setGameMode('hunt');
            });
          }
          quarryBox.appendChild(btn);
        })(quarryPool[i]);
      }
    }

    // Virtual Joystick (mouse + touch via Pointer Events)
    if (swimPad && swimKnob) {
      var padActive = false;
      var padPtrId = null;

      function resetPad() {
        padActive = false;
        padPtrId = null;
        joyX = 0;
        joyY = 0;
        swimKnob.style.transform = 'translate3d(0px, 0px, 0)';
      }

      function updatePadFromEvent(e) {
        var rect = swimPad.getBoundingClientRect();
        var cx = rect.left + rect.width * 0.5;
        var cy = rect.top + rect.height * 0.5;
        var maxR = Math.max(18, rect.width * 0.34);
        var dx = e.clientX - cx;
        var dy = e.clientY - cy;
        var dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        joyX = dx / maxR;
        joyY = -dy / maxR; // up is positive thrust
        swimKnob.style.transform = 'translate3d(' + dx.toFixed(1) + 'px, ' + dy.toFixed(1) + 'px, 0)';
      }

      swimPad.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        padActive = true;
        padPtrId = e.pointerId;
        if (swimPad.setPointerCapture) {
          try { swimPad.setPointerCapture(e.pointerId); } catch (_) {}
        }
        updatePadFromEvent(e);
      });
      swimPad.addEventListener('pointermove', function (e) {
        if (!padActive || e.pointerId !== padPtrId) return;
        e.stopPropagation();
        updatePadFromEvent(e);
      });
      swimPad.addEventListener('pointerup', function (e) {
        if (e.pointerId === padPtrId) resetPad();
      });
      swimPad.addEventListener('pointercancel', function (e) {
        if (e.pointerId === padPtrId) resetPad();
      });
    }

    if (btnPadToggle) {
      btnPadToggle.addEventListener('click', function () {
        var on = stage.classList.toggle('is-pad-open');
        this.classList.toggle('is-active', on);
        this.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }

    function bindHoldButton(btn, onChange) {
      if (!btn) return;
      function down(e) { e.preventDefault(); onChange(true); btn.classList.add('is-active'); }
      function up() { onChange(false); btn.classList.remove('is-active'); }
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointerleave', up);
      btn.addEventListener('pointercancel', up);
    }
    bindHoldButton(btnRise, function (v) { holdRise = v; });
    bindHoldButton(btnDive, function (v) { holdDive = v; });

    document.querySelectorAll('[data-spec]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setSpectrum(this.getAttribute('data-spec'));
      });
    });

    document.querySelectorAll('[data-arch]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var archVal = this.getAttribute('data-arch') || '';
        if (archVal) currentGenome.P.arch = archVal;
        else delete currentGenome.P.arch;
        rebuildPlayer(currentGenome, true);
      });
    });

    Genome.DIAL_KEYS.forEach(function (key) {
      var inp = document.getElementById('rng-' + key);
      if (!inp) return;
      inp.addEventListener('input', function () {
        var vEl = document.getElementById('val-' + key);
        if (vEl) vEl.textContent = String(this.value);
      });
      inp.addEventListener('change', function () {
        currentGenome.P[key] = Number(this.value) / 100;
        rebuildPlayer(currentGenome, true);
      });
    });

    var finInp = document.getElementById('rng-fins');
    if (finInp) {
      finInp.addEventListener('input', function () {
        finsVal = Number(this.value) / 100;
        var vEl = document.getElementById('val-fins');
        if (vEl) vEl.textContent = String(this.value);
        if (playerCreature) playerCreature.setVanes(finsVal);
      });
    }

    var poseBtns = document.querySelectorAll('[data-pose]');
    poseBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        currentPose = this.getAttribute('data-pose') || 'swim';
        if (playerCreature) playerCreature.setPose(currentPose);
        poseBtns.forEach(function (b) {
          var act = b.getAttribute('data-pose') === currentPose;
          b.classList.toggle('is-active', act);
          b.setAttribute('aria-pressed', act ? 'true' : 'false');
        });
      });
    });

    var chkCutaway = document.getElementById('chk-cutaway');
    if (chkCutaway) {
      chkCutaway.addEventListener('click', function () {
        cutawayOn = !cutawayOn;
        this.classList.toggle('is-active', cutawayOn);
        this.setAttribute('aria-pressed', cutawayOn ? 'true' : 'false');
        if (playerCreature) playerCreature.setCutaway(cutawayOn);
      });
    }

    var chkClassic = document.getElementById('chk-classic');
    if (chkClassic) {
      chkClassic.addEventListener('click', function () {
        classicOn = !classicOn;
        this.classList.toggle('is-active', classicOn);
        this.setAttribute('aria-pressed', classicOn ? 'true' : 'false');
        applyCreatureFlags();
      });
    }

    function createFreshSpecimen() {
      var next = Genome.random(undefined, currentGenome.P);
      rebuildPlayer(next, false);
      sayVault('NEW ' + next.name);
    }

    var btnNewSeed = document.getElementById('btn-reseed-self');
    if (btnNewSeed) btnNewSeed.addEventListener('click', createFreshSpecimen);

    var btnNewChar = document.getElementById('btn-new-char');
    if (btnNewChar) btnNewChar.addEventListener('click', createFreshSpecimen);

    var btnResetSelf = document.getElementById('btn-reset-self');
    if (btnResetSelf) {
      btnResetSelf.addEventListener('click', function () {
        rebuildPlayer(Genome.DEFAULT_GENOME, false);
      });
    }

    function currentNamedGenome() {
      var name = gNameInput && gNameInput.value.trim();
      return Genome.normalize(Object.assign({}, currentGenome, { name: name || currentGenome.name }));
    }

    var btnSave = document.getElementById('g-save');
    if (btnSave) {
      btnSave.addEventListener('click', function () {
        var g = currentNamedGenome();
        currentGenome.name = g.name;
        var res = Genome.saveItems([g]);
        renderVault();
        sayVault(res.persisted ? 'SAVED ' + g.name : 'SESSION ONLY (STORAGE OFF)');
      });
    }

    function downloadJson(filename, payload) {
      var text = JSON.stringify(payload, null, 2);
      var url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      sayVault('EXPORTED ' + filename);
    }

    var btnExp = document.getElementById('g-exp');
    if (btnExp) {
      btnExp.addEventListener('click', function () {
        var g = currentNamedGenome();
        downloadJson(Genome.slug(g.name) + '.json', g);
      });
    }

    var btnExpAll = document.getElementById('g-expall');
    if (btnExpAll) {
      btnExpAll.addEventListener('click', function () {
        var list = Genome.readVault();
        if (!list.length) { sayVault('NONE SAVED'); return; }
        downloadJson('xenolithodes-library.json', { format: Genome.FORMAT + 's', v: 1, individuals: list });
      });
    }

    var btnImp = document.getElementById('g-imp');
    if (btnImp && gFile) {
      btnImp.addEventListener('click', function () { gFile.click(); });
      gFile.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        file.text().then(function (txt) {
          try {
            var res = Genome.parseImportJson(txt);
            if (!res.items.length) { sayVault('INVALID FILE'); return; }
            Genome.saveItems(res.items);
            renderVault();
            if (res.items.length === 1) rebuildPlayer(res.items[0], false);
            sayVault('IMPORTED ' + res.items.length + (res.skipped ? ' (' + res.skipped + ' SKIPPED)' : ''));
          } catch (_) {
            sayVault('IMPORT FAILED');
          }
        });
      });
    }

    var btnCopy = document.getElementById('g-copy');
    if (btnCopy && gCodeInput) {
      btnCopy.addEventListener('click', function () {
        var code = Genome.encode(currentNamedGenome());
        gCodeInput.value = code;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).catch(function () {});
        }
        sayVault('CODE COPIED');
      });
    }

    var btnLoad = document.getElementById('g-load');
    if (btnLoad && gCodeInput) {
      btnLoad.addEventListener('click', function () {
        var dec = Genome.decode(gCodeInput.value);
        if (dec) {
          rebuildPlayer(dec, false);
          sayVault('LOADED ' + dec.name);
        } else {
          sayVault('INVALID CODE');
        }
      });
      gCodeInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') btnLoad.click();
      });
    }

    var btnReseedQuarry = document.getElementById('btn-reseed-quarry');
    if (btnReseedQuarry) {
      btnReseedQuarry.addEventListener('click', function () {
        waveNumber += 1;
        spawnQuarryWave();
      });
    }

    var btnBurst = document.getElementById('btn-burst');
    if (btnBurst) btnBurst.addEventListener('click', triggerBurst);

    var btnStrike = document.getElementById('btn-strike');
    if (btnStrike) btnStrike.addEventListener('click', triggerStrike);

    function toggleThreat() {
      threatToggle = !threatToggle;
      [btnThreat, btnThreatStudio, btnThreatChip].forEach(function (b) {
        if (!b) return;
        b.classList.toggle('is-active', threatToggle);
        b.setAttribute('aria-pressed', threatToggle ? 'true' : 'false');
      });
    }
    if (btnThreat) btnThreat.addEventListener('click', toggleThreat);
    if (btnThreatStudio) btnThreatStudio.addEventListener('click', toggleThreat);
    if (btnThreatChip) btnThreatChip.addEventListener('click', toggleThreat);

    if (btnCruise) {
      btnCruise.addEventListener('click', function () {
        autoCruise = !autoCruise;
        this.classList.toggle('is-active', autoCruise);
        this.setAttribute('aria-pressed', autoCruise ? 'true' : 'false');
      });
    }

    global.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      var k = e.key.toLowerCase();
      keys[k] = true;
      if (k === '1') setSpectrum('vis');
      else if (k === '2') setSpectrum('ir');
      else if (k === '3') setSpectrum('mag');
      else if (k === ' ' && playmode === 'hunt') {
        e.preventDefault();
        triggerBurst();
      } else if (k === 'f' && playmode === 'hunt') {
        triggerStrike();
      } else if (k === 'c') {
        toggleThreat();
      }
    });
    global.addEventListener('keyup', function (e) {
      keys[e.key.toLowerCase()] = false;
    });

    function updateBackgroundAndLights() {
      var isLight = document.body.classList.contains('light-mode');
      var baseVis = isLight ? fogColorLightVis : fogColorVis;
      var irW = shared.uIR.value;
      var magW = shared.uMag.value;
      var fv = Math.max(0, 1 - irW - magW);

      scene.background.copy(baseVis).lerp(fogColorIR, irW).lerp(fogColorMag, magW);
      scene.fog.color.copy(scene.background);
      scene.fog.density = 0.0078 * fv + 0.024 * irW + 0.013 * magW;

      headlamp.intensity = 48 * fv;
      keyLight.intensity = 2.0 * fv + 0.3 * (1 - fv);
      rimLight.intensity = 2.2 * fv + 0.2 * (1 - fv);
      hemi.intensity = 0.55 * fv + 0.12;
      portLight.intensity = 8.5 * fv;

      env.fieldMat.opacity = (0.52 + 0.24 * shared.uPulse.value) * magW;
      env.plumeMat.opacity = 0.26 * fv + 0.72 * irW;
    }

    global.addEventListener('acidburn-mode-change', updateBackgroundAndLights);

    function updateHudReadouts(speed, fps) {
      var nearest = null;
      var nearestDist = 9999;
      for (var i = 0; i < quarryPool.length; i++) {
        var q = quarryPool[i];
        if (!q.alive) continue;
        var d = q.pos.distanceTo(playerPos);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = q;
        }
      }
      var jellyLockDist = env.nearestJellyDistance(playerPos);
      var lockDist = Math.min(nearestDist, jellyLockDist);

      if (hudHunt) {
        hudHunt.textContent = playmode === 'creator'
          ? 'STUDIO BAY · #' + currentGenome.seed
          : 'HUNT ' + String(waveCleared).padStart(2, '0') + '/' + String(QUARRY_COUNT).padStart(2, '0') + ' · W' + waveNumber;
      }
      if (hudTrg) {
        if (lockDist <= 13.5) {
          hudTrg.textContent = 'LOCK ' + Math.round(lockDist) + 'm · STRIKE';
          hudTrg.classList.add('is-locked');
        } else if (nearest) {
          hudTrg.textContent = 'TRG ' + Math.round(nearestDist) + 'm · ' + nearest.creature.traits.magFreq + 'Hz';
          hudTrg.classList.remove('is-locked');
        } else {
          hudTrg.textContent = 'TRG NONE';
          hudTrg.classList.remove('is-locked');
        }
      }
      if (hudSpeed) {
        hudSpeed.textContent = speed.toFixed(1) + ' M/S · ' + Math.round(fps) + ' FPS';
      }
      stage.setAttribute('data-fps', String(Math.round(fps)));
    }

    // Boot state
    rebuildPlayer(currentGenome, false);
    renderVault();
    spawnQuarryWave();
    setSpectrum('vis');
    setGameMode('creator');

    var lastTime = performance.now();
    var simTime = 0;
    var fpsAccum = 0;
    var fpsFrames = 0;
    var smoothedFps = 60;
    var uiTimer = 0;
    var jetEmitAcc = 0;

    function frame(now) {
      requestAnimationFrame(frame);

      var dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
      lastTime = now;

      fpsAccum += dt;
      fpsFrames += 1;
      if (fpsAccum >= 0.4) {
        smoothedFps = fpsFrames / fpsAccum;
        fpsAccum = 0;
        fpsFrames = 0;
      }

      if (!reducedMotion) {
        simTime += dt;
      }
      shared.uTime.value = simTime;
      shared.uSens.value.copy(playerPos);

      var specSpeed = reducedMotion ? 1.0 : Math.min(1, dt * 8);
      shared.uIR.value += (targetIR - shared.uIR.value) * specSpeed;
      shared.uMag.value += (targetMag - shared.uMag.value) * specSpeed;
      updateBackgroundAndLights();

      // Swim steering (only active in 'hunt' mode; 'creator' stays posed in studio)
      var thrust = 0;
      var yawRate = 0;
      var pitchRate = 0;
      if (playmode === 'hunt' && currentPose !== 'dead') {
        if (keys['w'] || keys['arrowup']) thrust += 1;
        if (keys['s'] || keys['arrowdown']) thrust -= 0.7;
        if (keys['a'] || keys['arrowleft']) yawRate += 1;
        if (keys['d'] || keys['arrowright']) yawRate -= 1;
        if (keys['e']) pitchRate += 1;
        if (keys['q']) pitchRate -= 1;

        if (Math.abs(joyX) > 0.08) yawRate -= joyX * 1.15;
        if (Math.abs(joyY) > 0.08) thrust += joyY * 1.1;
        if (holdRise) pitchRate += 1;
        if (holdDive) pitchRate -= 1;

        if (autoCruise && currentPose === 'swim' && Math.abs(thrust) < 0.05) thrust = 0.65;
        if (burstTimer > 0) {
          burstTimer = Math.max(0, burstTimer - dt);
          thrust = Math.max(thrust, 2.0);
        }
        if (playerCreature && playerCreature.isAttacking()) {
          thrust = Math.max(thrust, playerCreature.getAttackPhase() === 'lunge' ? 2.4 : 0.35);
        }
      } else {
        burstTimer = 0;
      }
      if (threatTimer > 0) threatTimer = Math.max(0, threatTimer - dt);

      if (playmode === 'hunt') {
        playerYaw += yawRate * 2.1 * dt;
        playerPitch = Math.max(-1.05, Math.min(1.05, playerPitch + pitchRate * 1.45 * dt));
        playerBank += (-yawRate * 0.32 - playerBank) * Math.min(1, dt * 5);

        eulerTmp.set(-playerPitch, playerYaw, playerBank, 'YXZ');
        fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();

        var accel = (currentPose === 'crawl' || currentPose === 'upright' ? 11.0 : 23.0) * thrust;
        playerVel.addScaledVector(fwdVec, accel * dt);
        playerVel.multiplyScalar(Math.exp(-2.8 * dt));

        camDelta.copy(playerVel).multiplyScalar(dt);
        playerPos.add(camDelta);

        if (currentPose === 'crawl' || currentPose === 'upright') {
          var targetFloor = FLOOR_Y + 1.5;
          if (playerPos.y > targetFloor) {
            playerPos.y += (targetFloor - playerPos.y) * Math.min(1, dt * 1.4);
          }
        }

        var r = playerPos.length();
        if (r > RIN - 10) {
          tmpVec.copy(playerPos).multiplyScalar(1 / r);
          playerPos.copy(tmpVec).multiplyScalar(RIN - 10);
          playerVel.addScaledVector(tmpVec, -20 * dt);
        }
        if (playerPos.y < FLOOR_Y + 2.0) {
          playerPos.y = FLOOR_Y + 2.0;
        }
        camera.position.add(camDelta);
      } else {
        playerVel.set(0, 0, 0);
        eulerTmp.set(-playerPitch, playerYaw, 0, 'YXZ');
      }

      var portraitStudio = playmode === 'creator' && paneCreator && !paneCreator.hidden &&
        stage.clientWidth <= 600 && stage.clientHeight > 500;
      controls.target.set(
        playerPos.x,
        playerPos.y - (portraitStudio ? 0.85 : 0),
        playerPos.z
      );
      controls.update();

      headlamp.position.copy(camera.position);
      headlamp.target.position.copy(playerPos);
      headlamp.target.updateMatrixWorld();

      var camDist = camera.position.distanceTo(playerPos);
      var speed = playerVel.length();
      var threatAmt = threatToggle ? 1.0 : Math.min(1, threatTimer);
      var burstAmt = Math.min(1, burstTimer);

      if (playerCreature) {
        playerCreature.group.position.copy(playerPos);
        playerCreature.group.quaternion.setFromEuler(eulerTmp);
        var pPulse = playerCreature.update(dt, simTime, speed, yawRate, threatAmt, burstAmt, 0, camDist, true);
        shared.uPulse.value = pPulse;

        if (!reducedMotion && playmode === 'hunt' && (burstAmt > 0.05 || speed > 3.0)) {
          jetEmitAcc += dt * (burstAmt > 0.05 ? 60 : 18);
          if (jetEmitAcc >= 1) {
            jetEmitAcc -= Math.floor(jetEmitAcc);
            var jc = playerCreature.getJetWorldPositions(jetEmitList);
            jetSystem.emit(jetEmitList, jc, burstAmt > 0.05 ? 5.5 : 2.2);
          }
        }
      }

      for (var qi = 0; qi < quarryPool.length; qi++) {
        var q = quarryPool[qi];
        if (!q.alive) continue;
        var toPlayer = tmpVec.subVectors(playerPos, q.pos);
        var distToPlayer = toPlayer.length();

        if (playmode === 'hunt' && distToPlayer < 4.0) {
          captureQuarry(q);
          continue;
        }

        if (distToPlayer < 16 && speed > 4.2) {
          q.threat = Math.min(1, q.threat + dt * 2.5);
          q.yaw = Math.atan2(-toPlayer.x, -toPlayer.z);
        } else {
          q.threat = Math.max(0, q.threat - dt * 0.8);
          q.yaw += (q.turnBias + Math.sin(simTime * 0.4 + q.id) * 0.35) * dt;
        }

        var tgtSpd = q.speedBase * (1.0 + q.threat * 0.9);
        desiredFwd.set(
          Math.sin(q.yaw),
          Math.sin(simTime * 0.55 + q.id * 1.7) * 0.2,
          Math.cos(q.yaw)
        ).normalize();
        q.vel.lerp(desiredFwd.multiplyScalar(tgtSpd), Math.min(1, dt * 2.4));
        q.pos.addScaledVector(q.vel, dt);

        var qr = q.pos.length();
        if (qr > RIN - 14) {
          q.pos.multiplyScalar((RIN - 14) / qr);
          q.yaw += Math.PI * 0.65;
        }
        if (q.pos.y < FLOOR_Y + 2.5) q.pos.y = FLOOR_Y + 2.5;

        q.creature.group.position.copy(q.pos);
        q.creature.group.lookAt(q.pos.x + q.vel.x, q.pos.y + q.vel.y, q.pos.z + q.vel.z);
        q.creature.update(dt, simTime, q.vel.length(), 0, q.threat, 0, 0, distToPlayer, distToPlayer < 48);
      }

      env.update(dt, simTime);
      jetSystem.update(dt);
      strikeRing.update(dt);

      uiTimer += dt;
      if (uiTimer >= 0.25) {
        uiTimer = 0;
        updateHudReadouts(speed, smoothedFps);
      }

      renderer.render(scene, camera);
    }

    requestAnimationFrame(frame);

    global.XenoRockDebug = {
      setSpectrum: setSpectrum,
      getSpectrum: function () { return spectrum; },
      setGameMode: setGameMode,
      getGameMode: function () { return playmode; },
      triggerStrike: triggerStrike,
      isAttacking: function () { return playerCreature ? playerCreature.isAttacking() : false; },
      getAttackPhase: function () { return playerCreature ? playerCreature.getAttackPhase() : 'idle'; },
      captureNearest: function () {
        for (var i = 0; i < quarryPool.length; i++) {
          if (quarryPool[i].alive) {
            captureQuarry(quarryPool[i]);
            return true;
          }
        }
        return false;
      },
      getStats: function () {
        return {
          playmode: playmode,
          tankRadius: RIN,
          outerIceRadius: ROUT,
          jelliesCount: env.jelliesCount,
          fieldLoopsCount: env.fieldLoopsCount,
          portholesCount: env.portholesCount,
          hunted: huntedTotal,
          wave: waveNumber,
          fps: smoothedFps,
          arch: playerCreature ? playerCreature.traits.arch : (currentGenome.P.arch || ''),
          nChambers: playerCreature ? playerCreature.traits.nChambers : 0,
          seed: currentGenome.seed,
          code: Genome.encode(currentGenome)
        };
      }
    };
  }

  function showError(stage, msg) {
    var err = document.getElementById('err');
    if (err) {
      err.hidden = false;
      err.textContent = msg;
    } else {
      var div = document.createElement('div');
      div.className = 'xr-err';
      div.textContent = msg;
      stage.appendChild(div);
    }
  }

  function createShockwaveRing(THREE, scene) {
    var geo = new THREE.TorusGeometry(1, 0.08, 8, 32);
    var mat = new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0, depthWrite: false });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    scene.add(mesh);
    var t = 0;
    return {
      trigger: function (pos) {
        mesh.position.copy(pos);
        mesh.scale.setScalar(0.5);
        mesh.visible = true;
        t = 0.001;
      },
      update: function (dt) {
        if (t <= 0) return;
        t += dt * 2.2;
        if (t >= 1) { mesh.visible = false; t = 0; return; }
        mesh.scale.setScalar(1.0 + t * 11.0);
        mat.opacity = (1 - t) * 0.85;
      }
    };
  }

  function createJetExhaust(THREE, scene, shared) {
    var MAXP = 900;
    var pos = new Float32Array(MAXP * 3);
    var vel = new Float32Array(MAXP * 3);
    var age = new Float32Array(MAXP).fill(99);
    var head = 0;

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('age', new THREE.BufferAttribute(age, 1));

    var mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uIR: shared.uIR,
        uMag: shared.uMag
      },
      vertexShader: [
        'attribute float age;varying float vA;',
        'void main(){vA=age;vec4 mv=modelViewMatrix*vec4(position,1.0);gl_Position=projectionMatrix*mv;',
        'gl_PointSize=age>2.4?0.0:(12.0+26.0*clamp(age,0.0,1.0))/max(1.0,-mv.z);}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uIR;uniform float uMag;varying float vA;',
        'void main(){if(vA>2.4)discard;float d=length(gl_PointCoord-0.5);',
        'float a=smoothstep(0.5,0.08,d)*(1.0-vA/2.4)*0.72;',
        'vec3 cVis=mix(vec3(1.0,0.93,0.55),vec3(0.92,0.95,1.0),clamp(vA*1.1,0.0,1.0));',
        'vec3 cIR=mix(vec3(1.0,0.75,0.22),vec3(0.55,0.12,0.28),clamp(vA*0.7,0.0,1.0));',
        'vec3 cMag=mix(vec3(0.35,0.92,1.0),vec3(0.08,0.22,0.55),clamp(vA*0.8,0.0,1.0));',
        'vec3 c=mix(cVis,cIR,uIR);c=mix(c,cMag,uMag);',
        'gl_FragColor=vec4(c,a);}'
      ].join('\n')
    });

    var pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    scene.add(pts);

    return {
      emit: function (jetList, count, spd) {
        for (var j = 0; j < count; j++) {
          var J = jetList[j];
          var idx = head;
          head = (head + 1) % MAXP;
          age[idx] = Math.random() * 0.05;
          pos[idx * 3] = J.p.x;
          pos[idx * 3 + 1] = J.p.y;
          pos[idx * 3 + 2] = J.p.z;
          var sv = spd * (0.7 + Math.random() * 0.5);
          vel[idx * 3] = J.dir.x * sv + (Math.random() - 0.5) * 0.5;
          vel[idx * 3 + 1] = J.dir.y * sv + (Math.random() - 0.5) * 0.5;
          vel[idx * 3 + 2] = J.dir.z * sv + (Math.random() - 0.5) * 0.5;
        }
      },
      update: function (dt) {
        var dirty = false;
        for (var i = 0; i < MAXP; i++) {
          if (age[i] > 2.4) continue;
          dirty = true;
          age[i] += dt;
          var k = i * 3;
          vel[k] *= Math.exp(-1.5 * dt);
          vel[k + 1] = vel[k + 1] * Math.exp(-1.5 * dt) + 0.35 * dt;
          vel[k + 2] *= Math.exp(-1.5 * dt);
          pos[k] += vel[k] * dt;
          pos[k + 1] += vel[k + 1] * dt;
          pos[k + 2] += vel[k + 2] * dt;
        }
        if (dirty) {
          geo.attributes.position.needsUpdate = true;
          geo.attributes.age.needsUpdate = true;
        }
      }
    };
  }

  function buildEnvironment(THREE, scene, shared) {
    var rng = global.XenoGenome.mulberry32(7711);
    var M4 = new THREE.Matrix4();
    var q = new THREE.Quaternion();
    var q2 = new THREE.Quaternion();
    var qa = new THREE.Quaternion();
    var sv = new THREE.Vector3();
    var pv = new THREE.Vector3();
    var UPV = new THREE.Vector3(0, 1, 0);

    // 1. Truncated Icosahedron Tank (RIN = 160m) + Greigite Edge Beams + Outer Cryo-Ice Shell (ROUT = 196m)
    var ico = buildTruncatedIcosahedron(THREE, RIN);
    var rockMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x101519,
      roughness: 0.9,
      metalness: 0.28,
      side: THREE.BackSide,
      flatShading: true
    }), shared, { heat: 0.14, mag: 0.18, isShell: true });
    scene.add(new THREE.Mesh(ico.wallGeo, rockMat));

    var beamMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x070a0d,
      roughness: 0.32,
      metalness: 0.88
    }), shared, { heat: 0.16, mag: 0.42, isShell: true });
    var beamGeo = new THREE.CylinderGeometry(0.85, 0.85, 1, 6);
    var beamMesh = new THREE.InstancedMesh(beamGeo, beamMat, ico.edges.length);
    for (var ei = 0; ei < ico.edges.length; ei++) {
      var eA = ico.edges[ei][0];
      var eB = ico.edges[ei][1];
      pv.addVectors(eA, eB).multiplyScalar(0.5);
      sv.subVectors(eB, eA);
      var len = sv.length();
      q.setFromUnitVectors(UPV, sv.normalize());
      M4.compose(pv, q, sv.set(1, len, 1));
      beamMesh.setMatrixAt(ei, M4);
    }
    beamMesh.instanceMatrix.needsUpdate = true;
    scene.add(beamMesh);

    // 196m Outer Ice Wall visible through the 12 porthole openings
    var iceShellGeo = new THREE.IcosahedronGeometry(ROUT, 2);
    var ip = iceShellGeo.attributes.position;
    for (var ii = 0; ii < ip.count; ii++) {
      var ix = ip.getX(ii);
      var iy = ip.getY(ii);
      var iz = ip.getZ(ii);
      var bump = 1 + 0.035 * Math.sin(ix * 0.075) * Math.cos(iy * 0.075) * Math.sin(iz * 0.075);
      ip.setXYZ(ii, ix * bump, iy * bump, iz * bump);
    }
    iceShellGeo.computeVertexNormals();
    var iceMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x1d3f54,
      emissive: 0x061420,
      roughness: 0.25,
      metalness: 0.12,
      side: THREE.BackSide,
      flatShading: true
    }), shared, { heat: 0.04, mag: 0.05, isIce: true });
    scene.add(new THREE.Mesh(iceShellGeo, iceMat));

    // All 12 Crimson Moss Portholes (radius 14m) with torus collars + 5 radial spokes + pentagon hubs
    var mossMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0xa81c0c,
      emissive: 0x4a0b04,
      roughness: 0.68,
      metalness: 0.08,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide
    }), shared, { heat: 0.78, mag: 0.45, isPort: true });
    var portRimGeo = new THREE.TorusGeometry(14.1, 0.72, 7, 24);
    var portDiscGeo = new THREE.CircleGeometry(13.7, 20);
    var portHubGeo = new THREE.CircleGeometry(2.5, 5);
    var spokeGeo = new THREE.BoxGeometry(0.55, 13.9, 0.55);

    for (var pi = 0; pi < ico.pentagons.length; pi++) {
      var pg = new THREE.Group();
      pg.position.copy(ico.pentagons[pi].center);
      pg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), ico.pentagons[pi].normal);

      var rim = new THREE.Mesh(portRimGeo, beamMat);
      pg.add(rim);
      var hub = new THREE.Mesh(portHubGeo, beamMat);
      hub.position.z = 0.12;
      pg.add(hub);
      for (var spk = 0; spk < 5; spk++) {
        var ang = (spk / 5) * TWO_PI;
        var spMesh = new THREE.Mesh(spokeGeo, beamMat);
        spMesh.position.set(Math.cos(ang) * 7.0, Math.sin(ang) * 7.0, 0.08);
        spMesh.rotation.z = ang - Math.PI * 0.5;
        pg.add(spMesh);
      }
      var moss = new THREE.Mesh(portDiscGeo, mossMat);
      moss.position.z = -0.35;
      pg.add(moss);
      scene.add(pg);
    }

    // 2. Sculpted Sulfur / Greigite Seabed Floor (152m basin)
    var floorGeo = new THREE.CircleGeometry(152, 64);
    floorGeo.rotateX(-Math.PI / 2);
    var fp = floorGeo.attributes.position;
    for (var fi = 0; fi < fp.count; fi++) {
      var fx = fp.getX(fi);
      var fz = fp.getZ(fi);
      var hr = Math.hypot(fx, fz);
      var hill = Math.sin(fx * 0.05) * Math.cos(fz * 0.055) * 2.4 +
        Math.cos(fx * 0.13 + fz * 0.11) * 0.95 +
        Math.max(0, hr - 84) * 0.18;
      fp.setY(fi, FLOOR_Y + hill);
    }
    floorGeo.computeVertexNormals();
    var floorMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x161813,
      roughness: 0.94,
      metalness: 0.15,
      flatShading: true
    }), shared, { heat: 0.17, mag: 0.14, isShell: true });
    scene.add(new THREE.Mesh(floorGeo, floorMat));

    function floorHeight(x, z) {
      var hr = Math.hypot(x, z);
      return FLOOR_Y + Math.sin(x * 0.05) * Math.cos(z * 0.055) * 2.4 +
        Math.cos(x * 0.13 + z * 0.11) * 0.95 + Math.max(0, hr - 84) * 0.18;
    }

    // 3. 9 Stratified Sulfur Hydrothermal Vents + Rising Plumes
    var ventMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x48402e,
      roughness: 0.85,
      metalness: 0.32,
      flatShading: true
    }), shared, { heat: 0.58, mag: 0.36, isVent: true });

    var ventProfile = [
      new THREE.Vector2(4.2, 0),
      new THREE.Vector2(3.1, 4.2),
      new THREE.Vector2(2.6, 8.6),
      new THREE.Vector2(1.7, 13.0),
      new THREE.Vector2(2.05, 15.2),
      new THREE.Vector2(1.35, 17.5),
      new THREE.Vector2(0.92, 17.5),
      new THREE.Vector2(1.15, 14.2)
    ];
    var mainVentGeo = new THREE.LatheGeometry(ventProfile, 8);
    var subVentGeo = new THREE.ConeGeometry(1.75, 9.2, 6);
    subVentGeo.translate(0, 4.6, 0);

    var vents = [];
    var plumePts = [];
    for (var v = 0; v < 9; v++) {
      var va = (v / 9) * TWO_PI + 0.32;
      var vr = v < 3 ? (24 + rng() * 20) : (52 + (v % 3) * 18 + rng() * 14);
      var vx = Math.cos(va) * vr;
      var vz = Math.sin(va) * vr;
      var vy = floorHeight(vx, vz) - 0.6;
      var vScale = 0.95 + rng() * 0.55;

      var vg = new THREE.Group();
      vg.position.set(vx, vy, vz);
      vg.rotation.y = rng() * TWO_PI;
      var mainM = new THREE.Mesh(mainVentGeo, ventMat);
      mainM.scale.setScalar(vScale);
      vg.add(mainM);

      for (var sub = 0; sub < 4; sub++) {
        var sa = (sub / 4) * TWO_PI + rng() * 0.5;
        var sr = 2.4 + rng() * 1.8;
        var sm = new THREE.Mesh(subVentGeo, ventMat);
        sm.position.set(Math.cos(sa) * sr, 0, Math.sin(sa) * sr);
        sm.scale.setScalar((0.55 + rng() * 0.55) * vScale);
        vg.add(sm);
      }
      scene.add(vg);
      vents.push({ x: vx, y: vy + 16.5 * vScale, z: vz });

      for (var p = 0; p < 120; p++) {
        plumePts.push(vx + (rng() - 0.5) * 4.2, vy + 16 + rng() * 72, vz + (rng() - 0.5) * 4.2);
      }
    }

    var dotSize = 32;
    var dotData = new Uint8Array(dotSize * dotSize * 4);
    for (var dy = 0; dy < dotSize; dy++) {
      for (var dx = 0; dx < dotSize; dx++) {
        var nx = ((dx + 0.5) / dotSize) * 2 - 1;
        var ny = ((dy + 0.5) / dotSize) * 2 - 1;
        var d2 = Math.max(0, 1 - Math.sqrt(nx * nx + ny * ny));
        var idx = (dy * dotSize + dx) * 4;
        dotData[idx] = 255;
        dotData[idx + 1] = 255;
        dotData[idx + 2] = 255;
        dotData[idx + 3] = Math.round(Math.pow(d2, 1.8) * 255);
      }
    }
    var dotTex = new THREE.DataTexture(dotData, dotSize, dotSize, THREE.RGBAFormat);
    dotTex.needsUpdate = true;

    var plumeGeo = new THREE.BufferGeometry();
    plumeGeo.setAttribute('position', new THREE.Float32BufferAttribute(plumePts, 3));
    var plumeMat = new THREE.PointsMaterial({
      color: 0xff6b2b,
      size: 2.6,
      map: dotTex,
      alphaTest: 0.02,
      transparent: true,
      opacity: 0.28,
      depthWrite: false
    });
    plumeMat.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = shared.uTime;
      shader.vertexShader = 'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\ntransformed.y = -40.0 + mod(transformed.y + 40.0 + uTime * 3.2, 82.0);\ntransformed.x += sin(uTime * 1.4 + position.z * 0.2) * 1.1;\n'
        );
    };
    scene.add(new THREE.Points(plumeGeo, plumeMat));

    // 4. GPU-Swaying Sulfur Kelp Forest (2600 tapered ribbons across 152m basin)
    var kelpCount = 2600;
    var kelpGeo = new THREE.PlaneGeometry(0.42, 10.5, 1, 5);
    var kp = kelpGeo.attributes.position;
    for (var ki0 = 0; ki0 < kp.count; ki0++) {
      var ky = kp.getY(ki0) + 5.25;
      var frac = ky / 10.5;
      kp.setY(ki0, ky);
      kp.setX(ki0, kp.getX(ki0) * (1.0 - frac * 0.72));
    }
    kelpGeo.computeVertexNormals();
    var kelpAK = new Float32Array(kelpCount * 3);
    kelpGeo.setAttribute('aK', new THREE.InstancedBufferAttribute(kelpAK, 3));

    var kelpMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x26381f,
      emissive: 0x091206,
      roughness: 0.62,
      side: THREE.DoubleSide
    }), shared, { heat: 0.14, mag: 0.14 });
    var origKelpCompile = kelpMat.onBeforeCompile;
    kelpMat.onBeforeCompile = function (sh) {
      origKelpCompile(sh);
      sh.vertexShader = 'uniform float uTime;\nattribute vec3 aK;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nfloat hFrac=clamp(position.y/10.5,0.0,1.0);\nvec3 iPos=vec3(0.0);\n#ifdef USE_INSTANCING\niPos=vec3(instanceMatrix[3][0],instanceMatrix[3][1],instanceMatrix[3][2]);\n#endif\ntransformed.x+=sin(uTime*aK.y+aK.x+iPos.x*0.09+hFrac*2.6)*hFrac*aK.z;\ntransformed.z+=cos(uTime*aK.y*0.85+aK.x+iPos.z*0.09+hFrac*2.2)*hFrac*aK.z*0.85;\n'
      );
    };
    kelpMat.customProgramCacheKey = function () { return 'xr_w3_kelp'; };
    var kelpMesh = new THREE.InstancedMesh(kelpGeo, kelpMat, kelpCount);
    var kd = new THREE.Object3D();
    for (var ki = 0; ki < kelpCount; ki++) {
      var ka = rng() * TWO_PI;
      var kr = 8 + Math.sqrt(rng()) * 124;
      var kx = Math.cos(ka) * kr;
      var kz = Math.sin(ka) * kr;
      kd.position.set(kx, floorHeight(kx, kz) - 0.4, kz);
      kd.rotation.set(0, rng() * TWO_PI, 0);
      var ks = 0.65 + rng() * 1.45;
      kd.scale.set(ks, ks * (0.75 + rng() * 0.95), ks);
      kd.updateMatrix();
      kelpMesh.setMatrixAt(ki, kd.matrix);
      kelpAK[ki * 3] = rng() * TWO_PI;
      kelpAK[ki * 3 + 1] = 1.1 + rng() * 0.9;
      kelpAK[ki * 3 + 2] = 0.8 + rng() * 1.05;
    }
    scene.add(kelpMesh);

    // 5. Recursive Spiral Thiosulfate Crystal Twigs (1 instanced draw call)
    var twigParts = [];
    function addTwigBranch(origin, dir, len, rad, depth) {
      var g = new THREE.ConeGeometry(rad, len, 5);
      g.translate(0, len * 0.5, 0);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UPV, dir));
      g.translate(origin.x, origin.y, origin.z);
      twigParts.push(g);
      if (depth <= 0) return;
      var tip = origin.clone().addScaledVector(dir, len * 0.86);
      var orthoA = new THREE.Vector3(1, 0, 0);
      if (Math.abs(dir.x) > 0.8) orthoA.set(0, 0, 1);
      var t1 = new THREE.Vector3().crossVectors(dir, orthoA).normalize();
      var t2 = new THREE.Vector3().crossVectors(dir, t1).normalize();
      for (var b = 0; b < 3; b++) {
        var ba = (b / 3) * TWO_PI + depth * 0.65;
        var bDir = dir.clone()
          .addScaledVector(t1, Math.cos(ba) * 0.68)
          .addScaledVector(t2, Math.sin(ba) * 0.68)
          .normalize();
        addTwigBranch(tip, bDir, len * 0.64, rad * 0.68, depth - 1);
      }
    }
    addTwigBranch(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), 2.1, 0.24, 3);
    var cryGeo = mergeStaticGeometries(THREE, twigParts);
    var cryMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x3b6375,
      emissive: 0x06131c,
      roughness: 0.22,
      metalness: 0.45,
      flatShading: true
    }), shared, { heat: 0.12, mag: 0.28 });
    var cryCount = 162;
    var cryMesh = new THREE.InstancedMesh(cryGeo, cryMat, cryCount);
    for (var ci = 0; ci < cryCount; ci++) {
      var vAnchor = vents[ci % vents.length];
      var ca = (ci / cryCount) * TWO_PI * 5.0 + rng() * 0.4;
      var cr = 6.5 + (ci % 9) * 1.4 + rng() * 2.2;
      var cx = vAnchor.x + Math.cos(ca) * cr;
      var cz = vAnchor.z + Math.sin(ca) * cr;
      kd.position.set(cx, floorHeight(cx, cz) - 0.2, cz);
      kd.rotation.set(Math.sin(ca) * 0.34, ca, -Math.cos(ca) * 0.34);
      var cs = 0.65 + rng() * 1.15;
      kd.scale.set(cs, cs, cs);
      kd.updateMatrix();
      cryMesh.setMatrixAt(ci, kd.matrix);
    }
    scene.add(cryMesh);

    // 6. 28 Drifting Biological Segmented Worm Balls with Sulfur Spore Bags (2 instanced draw calls total)
    var wormParts = [];
    for (var ws = 0; ws < 92; ws++) {
      var wrTheta = rng() * TWO_PI;
      var wrPhi = Math.acos(2 * rng() - 1);
      var wrRad = 0.12 + rng() * 0.34;
      var wc = new THREE.CylinderGeometry(0.014, 0.014, 0.16, 6);
      q.setFromEuler(new THREE.Euler(rng() * Math.PI, rng() * TWO_PI, rng() * Math.PI));
      wc.applyQuaternion(q);
      wc.translate(
        Math.sin(wrPhi) * Math.cos(wrTheta) * wrRad,
        Math.cos(wrPhi) * wrRad,
        Math.sin(wrPhi) * Math.sin(wrTheta) * wrRad
      );
      wormParts.push(wc);
    }
    var clusterWormsGeo = mergeStaticGeometries(THREE, wormParts);
    var sporeParts = [];
    for (var sb = 0; sb < 4; sb++) {
      var sba = (sb / 4) * TWO_PI + 0.4;
      var sg = new THREE.SphereGeometry(0.11, 8, 6);
      sg.translate(Math.cos(sba) * 0.24, (sb % 2 === 0 ? 0.14 : -0.14), Math.sin(sba) * 0.24);
      sporeParts.push(sg);
    }
    var clusterSporesGeo = mergeStaticGeometries(THREE, sporeParts);

    var wormMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x6b5a46,
      emissive: 0x100c05,
      roughness: 0.72
    }), shared, { heat: 0.44, mag: 0.36, isWorm: true });
    var sporeMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x8c7a3c,
      emissive: 0x2a2006,
      roughness: 0.38,
      transparent: true,
      opacity: 0.72
    }), shared, { heat: 0.54, mag: 0.42 });

    var WORM_COUNT = 28;
    var wormBodiesMesh = new THREE.InstancedMesh(clusterWormsGeo, wormMat, WORM_COUNT);
    var wormSporesMesh = new THREE.InstancedMesh(clusterSporesGeo, sporeMat, WORM_COUNT);
    scene.add(wormBodiesMesh);
    scene.add(wormSporesMesh);

    var worms = [];
    for (var wi = 0; wi < WORM_COUNT; wi++) {
      var wa = rng() * TWO_PI;
      var wr = wi < 8 ? (14 + rng() * 34) : (42 + rng() * 88);
      var wPos = new THREE.Vector3(Math.cos(wa) * wr, FLOOR_Y + 8 + rng() * 68, Math.sin(wa) * wr);
      worms.push({
        pos: wPos,
        quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * TWO_PI, rng() * TWO_PI, rng() * TWO_PI)),
        axis: new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(),
        spin: 0.25 + rng() * 0.55,
        scale: 1.05 + rng() * 0.7
      });
    }

    // 7. 10 Intertwined 3-Strand Plasma Tendrils + Oblong Ferrofluid Beads + FULL 7x4 B-Field Loops (280 loops)
    var tendrilMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x161c22,
      roughness: 0.32,
      metalness: 0.82
    }), shared, { heat: 0.28, mag: 0.78, isTendril: true });

    var beadGeo = new THREE.SphereGeometry(0.52, 8, 6);
    beadGeo.scale(0.82, 1.55, 0.82);
    var anchorGeo = new THREE.SphereGeometry(3.6, 10, 6, 0, TWO_PI, 0, Math.PI * 0.5);
    var BEADS_PER_TENDRIL = 22;
    var TENDRIL_N = 10;
    var beadMesh = new THREE.InstancedMesh(beadGeo, tendrilMat, TENDRIL_N * BEADS_PER_TENDRIL);
    var beadIdx = 0;

    var fieldMat = new THREE.LineBasicMaterial({
      color: 0x56e0ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });

    var SHELL_KS = [0.35, 0.6, 0.9, 1.3, 1.8, 2.5, 3.3];
    var LAT_OFFS = [-1, -0.4, 0.4, 1];
    var fieldLoopsCount = 0;
    var tanVec = new THREE.Vector3();

    for (var ti = 0; ti < TENDRIL_N; ti++) {
      var ta = (ti / TENDRIL_N) * TWO_PI + 0.18;
      var tr = ti < 4 ? (34 + (ti % 2) * 18) : (64 + (ti % 3) * 18);
      var tx = Math.cos(ta) * tr;
      var tz = Math.sin(ta) * tr;
      var baseY = floorHeight(tx, tz) - 0.3;

      var anc = new THREE.Mesh(anchorGeo, tendrilMat);
      anc.position.set(tx, baseY, tz);
      scene.add(anc);

      var tendrilH = 34 + (ti % 3) * 6;
      var cPts = [];
      for (var ts = 0; ts <= 10; ts++) {
        var u = ts / 10;
        cPts.push(new THREE.Vector3(
          tx + Math.sin(u * Math.PI) * 5.8 * Math.cos(ta),
          baseY + u * tendrilH,
          tz + Math.sin(u * Math.PI) * 5.8 * Math.sin(ta)
        ));
      }
      var crvMain = new THREE.CatmullRomCurve3(cPts);

      // 3 intertwined helical strands per plasma tendril, merged into 1 draw call per tendril
      var strandGeos = [];
      for (var stIdx = 0; stIdx < 3; stIdx++) {
        var phOff = (stIdx / 3) * TWO_PI;
        var stPts = [];
        for (var ssIdx = 0; ssIdx <= 14; ssIdx++) {
          var su = ssIdx / 14;
          var cp = crvMain.getPoint(su);
          var twist = su * Math.PI * 5.0 + phOff;
          var rHelix = 0.65 * Math.sin(su * Math.PI);
          stPts.push(new THREE.Vector3(
            cp.x + Math.cos(twist) * rHelix,
            cp.y,
            cp.z + Math.sin(twist) * rHelix
          ));
        }
        strandGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(stPts), 22, 0.24, 5, false));
      }
      scene.add(new THREE.Mesh(mergeStaticGeometries(THREE, strandGeos), tendrilMat));

      for (var bi = 0; bi < BEADS_PER_TENDRIL; bi++) {
        var bu = (bi + 0.5) / BEADS_PER_TENDRIL;
        var bp = crvMain.getPoint(bu);
        crvMain.getTangent(bu, tanVec).normalize();
        kd.position.copy(bp);
        kd.quaternion.setFromUnitVectors(UPV, tanVec);
        var bs = 0.7 + 0.55 * Math.sin(bu * Math.PI);
        kd.scale.set(bs, bs, bs);
        kd.updateMatrix();
        beadMesh.setMatrixAt(beadIdx++, kd.matrix);
      }

      // 7 concentric flux shells x 4 lateral azimuthal offsets per tendril
      var topY = baseY + tendrilH;
      var midY = (baseY + topY) * 0.5;
      var halfH = tendrilH * 0.5;
      var radDirX = Math.cos(ta);
      var radDirZ = Math.sin(ta);
      var tanDirX = -Math.sin(ta);
      var tanDirZ = Math.cos(ta);

      for (var sk = 0; sk < SHELL_KS.length; sk++) {
        var kShell = SHELL_KS[sk] * 4.2;
        for (var lo = 0; lo < LAT_OFFS.length; lo++) {
          var lat = LAT_OFFS[lo] * 4.4;
          var fPts = [];
          for (var s = 0; s <= 32; s++) {
            var th = (s / 32) * TWO_PI;
            var sinT = Math.sin(th);
            var cosT = Math.cos(th);
            var rx = kShell * sinT;
            var px = tx + rx * radDirX + lat * sinT * tanDirX;
            var pz = tz + rx * radDirZ + lat * sinT * tanDirZ;
            var py = midY + halfH * cosT * (1.0 + 0.08 * SHELL_KS[sk]);
            fPts.push(px, py, pz);
          }
          var fg = new THREE.BufferGeometry();
          fg.setAttribute('position', new THREE.Float32BufferAttribute(fPts, 3));
          scene.add(new THREE.Line(fg, fieldMat));
          fieldLoopsCount += 1;
        }
      }
    }
    beadMesh.instanceMatrix.needsUpdate = true;
    scene.add(beadMesh);

    // 8. 520 Instanced Sulfur Jellies (Exact 4 Voronoi Trabecular Radiolarian Orders + Hollow-Bell Classic w/ 10 Fringe Tentacles)
    var JEL_N = 520;
    var ORDER_COUNTS = [198, 140, 104, 78]; // 38% / 27% / 20% / 15%
    var JEL_NF = 10;

    var orderSpecs = [
      { thrust: 1.0, gel: [1.0, 1.0, 1.0] },      // 0: Spined Sphere
      { thrust: 1.25, gel: [0.72, 0.85, 0.72] },  // 1: Segmented Multi-Chambered Bell
      { thrust: 0.55, gel: [1.0, 0.28, 1.0] },    // 2: Discoid Spumellarian
      { thrust: 1.45, gel: [0.48, 1.25, 0.48] }   // 3: Polar Spindle
    ];

    function makeNozzleGeo(yPos) {
      var ng = new THREE.CylinderGeometry(0.13, 0.15, 0.14, 12, 1, true);
      ng.translate(0, yPos, 0);
      return ng;
    }

    function addOrientedSpine(spkList, originVec, dirVec, baseRad, len) {
      var sg = new THREE.ConeGeometry(baseRad, len, 5);
      sg.translate(0, len * 0.5, 0);
      sg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UPV, dirVec.clone().normalize()));
      sg.translate(originVec.x, originVec.y, originVec.z);
      spkList.push(sg);
    }

    function makeOrderGeos(orderIdx, instCount) {
      var shGeo;
      var spkList = [];
      if (orderIdx === 0) {
        shGeo = new THREE.SphereGeometry(0.5, 22, 16);
        var spVecs = [
          [0, 1, 0, 0.55],
          [1, 0, 0, 0.4], [-1, 0, 0, 0.4], [0, 0, 1, 0.4], [0, 0, -1, 0.4],
          [1, 1, 1, 0.4], [-1, 1, 1, 0.4], [1, 1, -1, 0.4], [-1, 1, -1, 0.4],
          [1, -1, 1, 0.4], [-1, -1, 1, 0.4], [1, -1, -1, 0.4], [-1, -1, -1, 0.4]
        ];
        for (var i = 0; i < spVecs.length; i++) {
          var v = spVecs[i];
          var d0 = new THREE.Vector3(v[0], v[1], v[2]).normalize();
          addOrientedSpine(spkList, d0.clone().multiplyScalar(0.47), d0, 0.018, v[3]);
        }
        spkList.push(makeNozzleGeo(-0.53));
      } else if (orderIdx === 1) {
        var latheRaw = [
          [0, -0.5], [0.44, -0.46], [0.4, -0.3], [0.33, -0.12],
          [0.25, 0], [0.27, 0.1], [0.22, 0.22], [0.14, 0.33],
          [0.07, 0.4], [0, 0.42]
        ];
        shGeo = new THREE.LatheGeometry(latheRaw.map(function (pt) {
          return new THREE.Vector2(pt[0], pt[1]);
        }), 22);
        addOrientedSpine(spkList, new THREE.Vector3(0, 0.4, 0), new THREE.Vector3(0, 1, 0), 0.016, 0.6);
        for (var ms = 0; ms < 7; ms++) {
          var ma = (ms / 7) * TWO_PI;
          addOrientedSpine(
            spkList,
            new THREE.Vector3(Math.cos(ma) * 0.42, -0.46, Math.sin(ma) * 0.42),
            new THREE.Vector3(Math.cos(ma), -0.7, Math.sin(ma)),
            0.016,
            0.44
          );
        }
        spkList.push(makeNozzleGeo(-0.5));
      } else if (orderIdx === 2) {
        shGeo = new THREE.SphereGeometry(0.5, 24, 12);
        shGeo.scale(1.1, 0.3, 1.1);
        for (var es = 0; es < 10; es++) {
          var ea = (es / 10) * TWO_PI;
          var d2 = new THREE.Vector3(Math.cos(ea), 0, Math.sin(ea));
          addOrientedSpine(spkList, d2.clone().multiplyScalar(0.53), d2, 0.015, 0.38);
        }
        spkList.push(makeNozzleGeo(-0.18));
      } else {
        shGeo = new THREE.SphereGeometry(0.5, 20, 18);
        shGeo.scale(0.5, 1.35, 0.5);
        addOrientedSpine(spkList, new THREE.Vector3(0, 0.64, 0), new THREE.Vector3(0, 1, 0), 0.015, 0.5);
        var shDirs = [[1, 0.2, 1], [-1, 0.2, 1], [1, 0.2, -1], [-1, 0.2, -1]];
        for (var sd = 0; sd < 4; sd++) {
          var d3 = new THREE.Vector3(shDirs[sd][0], shDirs[sd][1], shDirs[sd][2]).normalize();
          addOrientedSpine(
            spkList,
            new THREE.Vector3(d3.x * 0.24, 0.24 + d3.y * 0.3, d3.z * 0.24),
            d3,
            0.015,
            0.34
          );
        }
        spkList.push(makeNozzleGeo(-0.71));
      }
      var aJ = new Float32Array(instCount);
      for (var ai = 0; ai < instCount; ai++) {
        aJ[ai] = 3.2 + rng() * 2.0;
      }
      shGeo.setAttribute('aJ', new THREE.InstancedBufferAttribute(aJ, 1));
      return { shellGeo: shGeo, spkGeo: mergeStaticGeometries(THREE, spkList) };
    }

    var spkMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0xd8cda4,
      emissive: 0x0c0a04,
      roughness: 0.24,
      metalness: 0.32,
      side: THREE.DoubleSide
    }), shared, { heat: 0.26, mag: 0.32, isJelly: true });

    var rGelMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0xd9cc7a,
      emissive: 0x38320a,
      roughness: 0.22,
      transparent: true,
      opacity: 0.35,
      depthWrite: false
    }), shared, { heat: 0.46, mag: 0.28, isJelly: true });

    var gutMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x9a3d0c,
      emissive: 0x451604,
      roughness: 0.38
    }), shared, { heat: 0.56, mag: 0.36, isJelly: true });

    var radMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0xcfc49a,
      emissive: 0x100d07,
      roughness: 0.30,
      metalness: 0.22,
      side: THREE.DoubleSide
    }), shared, {
      heat: 0.32,
      mag: 0.24,
      isJelly: true,
      isVoronoi: true,
      poreScale: 4.2
    });

    var radOrders = [];
    for (var o = 0; o < 4; o++) {
      var os = orderSpecs[o];
      var cnt = ORDER_COUNTS[o];
      var og = makeOrderGeos(o, cnt);
      var shMesh = new THREE.InstancedMesh(og.shellGeo, radMat, cnt);
      var spkMesh = new THREE.InstancedMesh(og.spkGeo, spkMat, cnt);
      scene.add(shMesh);
      scene.add(spkMesh);
      radOrders.push({ shell: shMesh, spk: spkMesh, spec: os, count: cnt });
    }

    var rGelMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.4, 14, 10), rGelMat, JEL_N);
    var gutMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.17, 1), gutMat, JEL_N);
    scene.add(rGelMesh);
    scene.add(gutMesh);

    // Classic jellies (hidden until Classic toggled ON): hollow double-walled bell + SO2 sac + 10 thin tentacles
    var bellPts = [];
    for (var bo = 0; bo <= 15; bo++) {
      var btOut = bo / 15;
      var angOut = btOut * Math.PI * 0.56;
      bellPts.push(new THREE.Vector2(Math.sin(angOut) * 0.48, Math.cos(angOut) * 0.44 - 0.10));
    }
    bellPts.push(new THREE.Vector2(0.44, -0.15));
    for (var bin = 15; bin >= 0; bin--) {
      var btIn = bin / 15;
      var angIn = btIn * Math.PI * 0.54;
      bellPts.push(new THREE.Vector2(Math.sin(angIn) * 0.39, Math.cos(angIn) * 0.34 - 0.08));
    }
    var bellGeo = new THREE.LatheGeometry(bellPts, 22);
    var bellMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0xd8d6b2,
      emissive: 0x161408,
      roughness: 0.22,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide
    }), shared, { heat: 0.34, mag: 0.24, isJelly: true, isClassicBell: true });
    var sacMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x8d969c,
      roughness: 0.14,
      metalness: 0.88
    }), shared, { heat: 0.28, mag: 0.42, isJelly: true });
    var frGeo = new THREE.CylinderGeometry(0.006, 0.002, 1, 4, 1);
    frGeo.translate(0, -0.5, 0);

    var classicBellMesh = new THREE.InstancedMesh(bellGeo, bellMat, JEL_N);
    var classicSacMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 10, 8), sacMat, JEL_N);
    var classicFringeMesh = new THREE.InstancedMesh(frGeo, bellMat, JEL_N * JEL_NF);
    classicBellMesh.visible = false;
    classicSacMesh.visible = false;
    classicFringeMesh.visible = false;
    scene.add(classicBellMesh);
    scene.add(classicSacMesh);
    scene.add(classicFringeMesh);

    var jelData = [];
    var orderIdx = 0;
    var orderLocalK = 0;
    for (var ji = 0; ji < JEL_N; ji++) {
      if (orderLocalK >= ORDER_COUNTS[orderIdx]) {
        orderIdx += 1;
        orderLocalK = 0;
      }
      var ja = rng() * TWO_PI;
      var jr = ji < 120 ? (12 + Math.sqrt(rng()) * 42) : (36 + Math.sqrt(rng()) * 102);
      jelData.push({
        order: orderIdx,
        k: orderLocalK++,
        p: new THREE.Vector3(Math.cos(ja) * jr, FLOOR_Y + 6 + rng() * 112, Math.sin(ja) * jr),
        v: new THREE.Vector3(),
        dir: new THREE.Vector3(rng() - 0.5, rng() * 0.4 + 0.15, rng() - 0.5).normalize(),
        ph: rng(),
        f: 0.55 + rng() * 0.55,
        s: 0.72 + rng() * 0.85,
        eatenTimer: 0
      });
    }

    // 9. Suspended Sulfur Motes across 160m basin
    var motePts = [];
    for (var mp = 0; mp < 1100; mp++) {
      motePts.push((rng() - 0.5) * 260, FLOOR_Y + 4 + rng() * 124, (rng() - 0.5) * 260);
    }
    var moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.Float32BufferAttribute(motePts, 3));
    var moteMat = new THREE.PointsMaterial({
      color: 0xaab49e,
      size: 0.42,
      map: dotTex,
      alphaTest: 0.02,
      transparent: true,
      opacity: 0.45,
      depthWrite: false
    });
    moteMat.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = shared.uTime;
      shader.vertexShader = 'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\ntransformed.y += sin(uTime * 0.45 + position.x * 0.08) * 2.2;\ntransformed.x += cos(uTime * 0.35 + position.z * 0.08) * 1.8;\n'
        );
    };
    scene.add(new THREE.Points(moteGeo, moteMat));

    var isClassic = false;

    return {
      fieldMat: fieldMat,
      plumeMat: plumeMat,
      jelliesCount: JEL_N,
      fieldLoopsCount: fieldLoopsCount,
      portholesCount: ico.pentagons.length,
      setJellyClassic: function (on) {
        isClassic = !!on;
        for (var i = 0; i < 4; i++) {
          radOrders[i].shell.visible = !isClassic;
          radOrders[i].spk.visible = !isClassic;
        }
        rGelMesh.visible = !isClassic;
        classicBellMesh.visible = isClassic;
        classicSacMesh.visible = isClassic;
        classicFringeMesh.visible = isClassic;
      },
      nearestJellyDistance: function (fromPos) {
        var best = 9999;
        for (var i = 0; i < JEL_N; i++) {
          if (jelData[i].eatenTimer > 0) continue;
          var d = jelData[i].p.distanceTo(fromPos);
          if (d < best) best = d;
        }
        return best;
      },
      captureNearestJelly: function (fromPos, maxDist) {
        var best = -1;
        var bestD = maxDist;
        for (var i = 0; i < JEL_N; i++) {
          if (jelData[i].eatenTimer > 0) continue;
          var d = jelData[i].p.distanceTo(fromPos);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        if (best >= 0) {
          jelData[best].eatenTimer = 6.0;
          return jelData[best].p.clone();
        }
        return null;
      },
      update: function (dt, t) {
        // Update tumbling drifting biological worm balls via 2 instanced meshes
        for (var wi = 0; wi < worms.length; wi++) {
          var wb = worms[wi];
          qa.setFromAxisAngle(wb.axis, dt * wb.spin);
          wb.quat.premultiply(qa);
          wb.pos.x += Math.sin(t * 0.25 + wi) * dt * 0.55;
          wb.pos.z += Math.cos(t * 0.22 + wi) * dt * 0.55;
          M4.compose(wb.pos, wb.quat, sv.setScalar(wb.scale));
          wormBodiesMesh.setMatrixAt(wi, M4);
          wormSporesMesh.setMatrixAt(wi, M4);
        }
        wormBodiesMesh.instanceMatrix.needsUpdate = true;
        wormSporesMesh.instanceMatrix.needsUpdate = true;

        // Update 520 pulsing sulfur jellies
        for (var i = 0; i < JEL_N; i++) {
          var j = jelData[i];
          if (j.eatenTimer > 0) {
            j.eatenTimer = Math.max(0, j.eatenTimer - dt);
            M4.makeScale(0, 0, 0);
            if (!isClassic) {
              var RF0 = radOrders[j.order];
              RF0.shell.setMatrixAt(j.k, M4);
              RF0.spk.setMatrixAt(j.k, M4);
              rGelMesh.setMatrixAt(i, M4);
            } else {
              classicBellMesh.setMatrixAt(i, M4);
              classicSacMesh.setMatrixAt(i, M4);
              for (var ff0 = 0; ff0 < JEL_NF; ff0++) classicFringeMesh.setMatrixAt(i * JEL_NF + ff0, M4);
            }
            gutMesh.setMatrixAt(i, M4);
            if (j.eatenTimer === 0) {
              var vSpawn = vents[i % vents.length];
              j.p.set(vSpawn.x + (rng() - 0.5) * 9, vSpawn.y + 4 + rng() * 14, vSpawn.z + (rng() - 0.5) * 9);
            }
            continue;
          }

          j.ph += dt * j.f;
          var c = j.ph % 1;
          var contract = c < 0.28 ? Math.sin((c / 0.28) * Math.PI) : 0;
          var thrustScale = isClassic ? 1.0 : radOrders[j.order].spec.thrust;
          j.v.addScaledVector(j.dir, contract * 0.9 * dt * thrustScale);

          // Gently swirl around center of tank & damp
          var flX = -j.p.z * 0.015 + Math.sin(t * 0.3 + i * 0.2) * 0.22;
          var flY = 0.08 * Math.sin(t * 0.4 + i);
          var flZ = j.p.x * 0.015 + Math.cos(t * 0.28 + i * 0.2) * 0.22;
          j.v.x += (flX - j.v.x) * 0.6 * dt;
          j.v.y += (flY - j.v.y) * 0.6 * dt;
          j.v.z += (flZ - j.v.z) * 0.6 * dt;
          j.p.addScaledVector(j.v, dt);

          sv.set(Math.sin(i * 1.3 + t * 0.1), Math.cos(i * 0.7), Math.sin(i * 2.1 - t * 0.07)).normalize();
          j.dir.applyAxisAngle(sv, dt * 0.05);

          if (j.p.y < FLOOR_Y + 3.5) { j.dir.y = Math.abs(j.dir.y) + 0.25; j.dir.normalize(); }
          if (j.p.y > 72) { j.dir.y = -Math.abs(j.dir.y) - 0.25; j.dir.normalize(); }
          var hr = Math.hypot(j.p.x, j.p.z);
          if (hr > RIN - 14) {
            j.p.x *= (RIN - 14) / hr;
            j.p.z *= (RIN - 14) / hr;
            j.dir.x = -j.p.x / hr;
            j.dir.z = -j.p.z / hr;
            j.dir.normalize();
          }

          q.setFromUnitVectors(UPV, j.dir);
          var sr = j.s * (1 - 0.22 * contract);
          var sy = j.s * (1 + 0.12 * contract);

          M4.compose(pv.copy(j.p).addScaledVector(j.dir, 0.04 * j.s), q, sv.set(j.s, j.s * 0.8, j.s));
          gutMesh.setMatrixAt(i, M4);

          if (!isClassic) {
            var RF = radOrders[j.order];
            var ss = j.s * (1 + 0.03 * contract);
            M4.compose(j.p, q, sv.set(ss, ss, ss));
            RF.shell.setMatrixAt(j.k, M4);
            RF.spk.setMatrixAt(j.k, M4);
            var gs = RF.spec.gel;
            M4.compose(j.p, q, sv.set(j.s * gs[0] * (1 - 0.16 * contract), j.s * gs[1] * (1 - 0.08 * contract), j.s * gs[2] * (1 - 0.16 * contract)));
            rGelMesh.setMatrixAt(i, M4);
          } else {
            M4.compose(j.p, q, sv.set(sr, sy, sr));
            classicBellMesh.setMatrixAt(i, M4);
            M4.compose(pv.copy(j.p).addScaledVector(j.dir, 0.28 * j.s), q, sv.setScalar(j.s * (1 - 0.35 * contract)));
            classicSacMesh.setMatrixAt(i, M4);
            for (var f = 0; f < JEL_NF; f++) {
              var a = (f / JEL_NF) * TWO_PI;
              pv.set(Math.cos(a) * 0.42 * sr, -0.07 * j.s, Math.sin(a) * 0.42 * sr).applyQuaternion(q).add(j.p);
              q2.copy(q).multiply(qa.setFromAxisAngle(sv.set(-Math.sin(a), 0, Math.cos(a)), 0.25 + 0.35 * contract));
              M4.compose(pv, q2, sv.set(1, j.s * (0.55 + 0.2 * Math.sin(t * 2.2 + f)), 1));
              classicFringeMesh.setMatrixAt(i * JEL_NF + f, M4);
            }
          }
        }

        gutMesh.instanceMatrix.needsUpdate = true;
        if (!isClassic) {
          for (var ro = 0; ro < 4; ro++) {
            radOrders[ro].shell.instanceMatrix.needsUpdate = true;
            radOrders[ro].spk.instanceMatrix.needsUpdate = true;
          }
          rGelMesh.instanceMatrix.needsUpdate = true;
        } else {
          classicBellMesh.instanceMatrix.needsUpdate = true;
          classicSacMesh.instanceMatrix.needsUpdate = true;
          classicFringeMesh.instanceMatrix.needsUpdate = true;
        }
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
