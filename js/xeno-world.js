/**
 * XenoWorld — Lanse Viziteh 160m truncated-icosahedron cavern basin (Three.js r160),
 * Studio -> Hunt workflow, multispectral Headlamp / True Ambient / IR / MAG optics,
 * propagating Alfvén B-field loops, Voronoi radiolarian sulfur jellies, tubeworm stalks,
 * drifting worm balls, hydrothermal vents, twin mobile pads, and aimed hitbox strike.
 */
(function (global) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var RIN = 160;
  var ROUT = 196;
  var FLOOR_Y = -58;
  var QUARRY_COUNT = 10;
  var CREATURE_FWD_Q = null; // initialized lazily once THREE is available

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
    var isWorm = !!opts.isWorm;
    var isKelp = !!opts.isKelp;
    var kelpH = opts.kelpH || 0.72;
    var defaultJ = opts.poreScale || 4.2;
    var dissolveUniform = opts.dissolveUniform || null;
    var cacheTag = opts.cacheTag || '';

    mat.onBeforeCompile = function (sh) {
      sh.uniforms.uIR = shared.uIR;
      sh.uniforms.uMag = shared.uMag;
      sh.uniforms.uTime = shared.uTime;
      sh.uniforms.uSens = shared.uSens;
      sh.uniforms.uPulse = shared.uPulse;
      if (dissolveUniform) sh.uniforms.uDissolve = dissolveUniform;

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
        (dissolveUniform ? 'uniform float uDissolve;\n' : '') +
        (isVoronoi ? 'varying float vXrJellyJ;\n' : '') +
        GLSL_WORLD_SENSE + (isVoronoi ? '\n' + GLSL_VORONOI_JELLY : '');

      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', fragHead);

      if (isVoronoi) {
        var voronoiClip = dissolveUniform
          ? '#include <clipping_planes_fragment>\nvec2 _vv=xr_vorj(normalize(vXrLocalP)*vXrJellyJ);\nfloat _ve=_vv.y-_vv.x;\nfloat _pLim=0.17*(1.0-clamp(uDissolve,0.0,1.0)*0.94);\nif(_ve>_pLim)discard;'
          : '#include <clipping_planes_fragment>\nvec2 _vv=xr_vorj(normalize(vXrLocalP)*vXrJellyJ);\nfloat _ve=_vv.y-_vv.x;\nif(_ve>0.17)discard;';
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <clipping_planes_fragment>',
          voronoiClip
        );
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb*=0.75+0.5*smoothstep(0.0,0.17,_ve);' +
            (dissolveUniform ? '\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.08,0.74,1.0),smoothstep(0.04,0.62,uDissolve));' : '')
        );
      } else {
        if (dissolveUniform) {
          sh.fragmentShader = sh.fragmentShader.replace(
            '#include <clipping_planes_fragment>',
            '#include <clipping_planes_fragment>\nif(uDissolve>0.001){float _lysn=fract(sin(dot(vXrLocalP.xyz,vec3(12.9898,78.233,37.719)))*43758.5453);if(_lysn<uDissolve*0.92)discard;}'
          );
        }
        if (isKelp) {
          sh.fragmentShader = sh.fragmentShader.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\nfloat _kh=clamp(vXrLocalP.y/' + kelpH.toFixed(2) + ',0.0,1.0);\nvec3 _kcol=mix(vec3(0.48,0.27,0.07),vec3(0.68,0.44,0.12),_kh);\nfloat _kseg=smoothstep(0.09,0.0,abs(fract(_kh*8.0)-0.5));\ndiffuseColor.rgb=mix(_kcol,vec3(0.18,0.11,0.03),_kseg*0.76);'
          );
        } else if (isWorm) {
          sh.fragmentShader = sh.fragmentShader.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\ndiffuseColor.rgb*=0.8+0.35*step(0.5,fract(vXrLocalP.y*60.0));' +
              (dissolveUniform ? '\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.08,0.74,1.0),smoothstep(0.04,0.62,uDissolve));' : '')
          );
        } else if (isVent) {
          sh.fragmentShader = sh.fragmentShader.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\nfloat _band=fract(vXrLocalP.y*0.42+sin(vXrLocalP.x*0.9)*0.12);\nvec3 _vc=_band<0.34?vec3(0.78,0.68,0.22):(_band<0.68?vec3(0.42,0.34,0.20):vec3(0.15,0.16,0.18));\ndiffuseColor.rgb=mix(diffuseColor.rgb,_vc,0.62);'
          );
        } else if (dissolveUniform) {
          sh.fragmentShader = sh.fragmentShader.replace(
            '#include <color_fragment>',
            '#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.10,0.78,1.0),smoothstep(0.04,0.62,uDissolve));'
          );
        }
      }

      if (dissolveUniform) {
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance=mix(totalEmissiveRadiance,vec3(0.10,0.78,1.0)*(1.35+0.65*uDissolve),smoothstep(0.04,0.60,uDissolve));'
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
        isShell ? 'float _vein=smoothstep(0.92,0.99,abs(sin(vXrWorldP.x*0.055+vXrWorldP.y*0.045)*cos(vXrWorldP.z*0.055)));_m=max(_m,_vein*(0.56+0.26*uPulse)*_att);' : '',
        isTendril ? '_m=(0.64+0.32*sin(vXrWorldP.y*0.42-uTime*1.35+uPulse*1.2))*max(0.24,_att*1.8);' : '',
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
      return 'xr_w4_' + baseHeat + '_' + baseMag +
        (isVent ? 'v' : '') + (isShell ? 's' : '') + (isPort ? 'p' : '') +
        (isIce ? 'i' : '') + (isTendril ? 't' : '') + (isJelly ? 'j' : '') +
        (isKelp ? ('k' + kelpH.toFixed(2)) : '') + (isWorm ? 'w' : '') +
        (isVoronoi ? ('r' + defaultJ) : '') + (dissolveUniform ? ('d' + cacheTag) : '');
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

    var wallPlanes = [];
    for (var hi3 = 0; hi3 < hexagons.length; hi3++) {
      var hx3 = hexagons[hi3];
      var hn = new THREE.Vector3();
      for (var j3 = 0; j3 < 6; j3++) hn.add(truncVerts[hx3[j3]]);
      hn.multiplyScalar(1 / 6);
      var hDist = hn.length();
      wallPlanes.push({ n: hn.clone().normalize(), d: hDist });
    }
    for (var pi3 = 0; pi3 < pentagons.length; pi3++) {
      var pt3 = pentagons[pi3];
      wallPlanes.push({ n: pt3.center.clone().normalize(), d: pt3.center.length() });
    }

    return { wallGeo: wallGeo, pentagons: pentagons, edges: edges, wallPlanes: wallPlanes, portRadius: portR };
  }

  function boot() {
    var stage = document.getElementById('stage');
    if (!stage) return;

    var loadTextEl = document.getElementById('xr-loader-txt');
    function setLoaderStage(msg) {
      if (loadTextEl) loadTextEl.textContent = msg;
    }
    function yieldStage(msg, fn) {
      setLoaderStage(msg);
      requestAnimationFrame(function () {
        setTimeout(fn, 18);
      });
    }

    function hideLoader() {
      if (global.__xrStopSpin) {
        global.__xrStopSpin();
      } else if (global.__xrSpin) {
        clearInterval(global.__xrSpin);
        global.__xrSpin = 0;
      }
      var ld = document.getElementById('xr-loader');
      if (ld && !ld.hidden) {
        ld.classList.add('is-hidden');
        setTimeout(function () { if (ld.parentNode) ld.hidden = true; }, 260);
      }
    }

    var THREE = global.CHOMP_THREE;
    var OrbitControls = global.CHOMP_OrbitControls;
    var Genome = global.XenoGenome;
    var Creature = global.XenoCreature;

    if (!THREE || !OrbitControls || !Genome || !Creature) {
      hideLoader();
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
      hideLoader();
      showError(stage, 'WEBGL CONTEXT UNAVAILABLE');
      return;
    }

    CREATURE_FWD_Q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI * 0.5);

    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.className = 'xr-canvas';
    renderer.domElement.setAttribute('aria-label', 'Xeno Rock 3D viewport');
    stage.insertBefore(renderer.domElement, stage.firstChild);

    var errEl = document.getElementById('err');
    if (errEl) errEl.hidden = true;

    var bootStart = performance.now();

    // Defer heavy WebGL scene/mesh initialization across frames so the braille loader visibly animates
    yieldStage('SCULPTING BASIN...', function () {
      initWorld(THREE, OrbitControls, Genome, Creature, stage, renderer, hideLoader, yieldStage, bootStart);
    });
  }

  function initWorld(THREE, OrbitControls, Genome, Creature, stage, renderer, hideLoader, yieldStage, bootStart) {
    var scene = new THREE.Scene();

    var envMapTex = null;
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
      envMapTex = pmrem.fromScene(envScene, 0.04).texture;
      scene.environment = envMapTex;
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
    var fogColorBioVis = new THREE.Color(0.004, 0.006, 0.014);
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
    controls.minPolarAngle = 0.08;
    controls.enablePan = false;
    var isOrbitDragging = false;
    var orbitCoastTimer = 0;
    var huntPreferredDist = 9.8;
    var activeCanvasPtrIds = [];

    function trackPtrDown(e) {
      if (activeCanvasPtrIds.indexOf(e.pointerId) === -1) activeCanvasPtrIds.push(e.pointerId);
    }
    function untrackPtr(id) {
      var idx = activeCanvasPtrIds.indexOf(id);
      if (idx >= 0) activeCanvasPtrIds.splice(idx, 1);
    }
    function releaseStuckOrbitPointers() {
      isOrbitDragging = false;
      orbitCoastTimer = 0;
      if (typeof ptrClick !== 'undefined') {
        ptrClick.down = false;
        ptrClick.multi = false;
      }
      if (!activeCanvasPtrIds.length) return;
      var stale = activeCanvasPtrIds.slice();
      activeCanvasPtrIds.length = 0;
      for (var pi = 0; pi < stale.length; pi++) {
        try {
          renderer.domElement.dispatchEvent(new PointerEvent('pointercancel', {
            pointerId: stale[pi],
            pointerType: 'mouse',
            bubbles: false
          }));
        } catch (_) {}
      }
    }
    renderer.domElement.addEventListener('pointerdown', trackPtrDown, true);
    renderer.domElement.addEventListener('pointerup', function (e) { untrackPtr(e.pointerId); }, true);
    renderer.domElement.addEventListener('pointercancel', function (e) {
      untrackPtr(e.pointerId);
      isOrbitDragging = false;
    }, true);
    renderer.domElement.addEventListener('lostpointercapture', function (e) {
      if (activeCanvasPtrIds.indexOf(e.pointerId) >= 0) {
        releaseStuckOrbitPointers();
      }
    });
    renderer.domElement.addEventListener('contextmenu', releaseStuckOrbitPointers);
    renderer.domElement.addEventListener('wheel', function () {
      if (playmode === 'hunt' && !freeRoam && attackCam.timer <= 0) {
        requestAnimationFrame(function () {
          if (playmode === 'hunt' && !freeRoam && attackCam.timer <= 0) {
            huntPreferredDist = Math.max(4.2, Math.min(24, camera.position.distanceTo(playerPos)));
          }
        });
      }
    }, { passive: true });
    controls.addEventListener('start', function () {
      isOrbitDragging = true;
      orbitCoastTimer = 0;
      attackCam.timer = 0;
    });
    controls.addEventListener('end', function () {
      isOrbitDragging = false;
      orbitCoastTimer = 0.55;
      if (playmode === 'hunt' && !freeRoam && attackCam.timer <= 0) {
        huntPreferredDist = Math.max(4.2, Math.min(24, camera.position.distanceTo(playerPos)));
      }
    });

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

    var bioPlayerLight = new THREE.PointLight(0x3ad8ff, 0, 26, 1.4);
    scene.add(bioPlayerLight);

    var env = null;

    // State
    var playmode = 'creator'; // 'creator' | 'hunt'
    var spectrum = 'vis';
    var trueAmbient = false;
    var lastEnvDark = null;
    var targetIR = 0;
    var targetMag = 0;
    var currentGenome = Genome.safeNormalize(Genome.DEFAULT_GENOME);
    var currentPose = 'swim';
    var finsVal = 0.15;
    var cutawayOn = false;
    var threatToggle = false;
    var coaxToggle = false;
    var autoCruise = false;
    var freeRoam = false;
    var roam = {
      mode: 'walk',
      timer: 0,
      goal: new THREE.Vector3(18, FLOOR_Y + 1.4, -12),
      ventIdx: 0,
      forageCooldown: 3.5,
      cruiseThrust: 0.72
    };
    var preRoamPose = 'swim';
    var reducedMotion = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);

    var playerCreature = null;
    var playerPos = new THREE.Vector3(0, -4, 0);
    var playerVel = new THREE.Vector3(0, 0, 0);
    var playerYaw = 0.45;
    var playerPitch = 0;
    var playerBank = 0;
    var burstTimer = 0;
    var threatTimer = 0;
    var coaxTimer = 0;
    var lungeCaptureTimer = 0;
    var strikeRing = createShockwaveRing(THREE, scene);

    var jetSystem = createJetExhaust(THREE, scene, shared);
    var debrisSystem = createDebrisBurst(THREE, scene, shared);
    var studioScale = createStudioScaleHelper(THREE, scene);
    var jetEmitList = [];

    var huntedTotal = 0;
    var waveCleared = 0;
    var waveNumber = 1;
    var quarryPool = [];
    var dyingQuarries = [];
    var currentAimTarget = null;
    var attackCam = { timer: 0, dur: 2.55, side: 1 };
    var HUNT_TARGET_Y = 1.05;

    var joyX = 0;
    var joyY = 0;
    var lookX = 0;
    var lookY = 0;
    var holdRise = false;
    var holdDive = false;

    var fwdVec = new THREE.Vector3();
    var rightVec = new THREE.Vector3();
    var desiredFwd = new THREE.Vector3();
    var desiredCamOffset = new THREE.Vector3();
    var rayOrigin = new THREE.Vector3();
    var rayDir = new THREE.Vector3();
    var clickRaycaster = new THREE.Raycaster();
    var clickNdc = new THREE.Vector2();
    var toTargetVec = new THREE.Vector3();
    var closestPt = new THREE.Vector3();
    var tmpVec = new THREE.Vector3();
    var camDelta = new THREE.Vector3();
    var prevPlayerPos = new THREE.Vector3();
    var camOffsetVec = new THREE.Vector3();
    var eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');
    var invPlayerQuat = new THREE.Quaternion();
    var UPV = new THREE.Vector3(0, 1, 0);
    var studioTargetOffset = new THREE.Vector3();
    var studioCamDirTmp = new THREE.Vector3();
    var studioRightTmp = new THREE.Vector3();
    var studioUpTmp = new THREE.Vector3();
    var jawWorldVec = new THREE.Vector3();
    var huntSavedPos = new THREE.Vector3(0, 12, 0);
    var hasSavedHuntPos = false;
    var prevPlaymode = 'creator';
    var keys = Object.create(null);

    function getPlayerFloorClearance(poseName) {
      var b = playerCreature && playerCreature.traits && playerCreature.traits.boundsOuter;
      if (poseName === 'upright') {
        var upDrop = b ? -(b.uprightMinY !== undefined ? b.uprightMinY : b.yMin) : 1.1;
        return Math.max(2.1, upDrop + 0.45);
      }
      if (poseName === 'crawl') {
        var crDrop = b ? -(b.crawlMinY !== undefined ? b.crawlMinY : b.yMin) : 1.1;
        return Math.max(1.55, crDrop + 0.35);
      }
      var bottomClear = b ? Math.max(1.0, -b.yMin) : 1.1;
      var pitchReach = (b && b.footprintR ? b.footprintR * 0.45 : 1.1) * Math.abs(Math.sin(playerPitch));
      return Math.max(2.4, bottomClear + 1.05 + pitchReach);
    }

    function sampleCreatureFloor(pos, yaw) {
      if (!env || (!env.sampleMaxFloor && !env.getFloorHeight)) return FLOOR_Y;
      var fn = env.sampleMaxFloor || env.getFloorHeight;
      var b = playerCreature && playerCreature.traits && playerCreature.traits.boundsOuter;
      var fpR = b && b.footprintR ? b.footprintR : 2.6;
      var sRad = Math.max(2.6, Math.min(6.0, fpR));
      var maxY = fn(pos.x, pos.z, sRad);
      if (fpR > 2.2) {
        var sy = Math.sin(yaw || 0);
        var cy = Math.cos(yaw || 0);
        var span = Math.min(5.5, fpR * 0.72);
        var fY = fn(pos.x + sy * span, pos.z + cy * span, 1.6);
        var rY = fn(pos.x - sy * span, pos.z - cy * span, 1.6);
        if (fY > maxY) maxY = fY;
        if (rY > maxY) maxY = rY;
      }
      return maxY;
    }

    function applyCreatureFlags() {
      if (!playerCreature) return;
      playerCreature.setPose(currentPose);
      playerCreature.setCutaway(cutawayOn);
      playerCreature.setVanes(finsVal);
    }

    function getStudioClearRect() {
      var stageRect = stage.getBoundingClientRect();
      var w = Math.max(1, stageRect.width);
      var h = Math.max(1, stageRect.height);
      var pad = Math.max(10, Math.min(24, Math.min(w, h) * 0.03));
      var left = pad;
      var right = w - pad;
      var top = pad;
      var bottom = h - pad;

      var hudTl = document.querySelector('.map-hud-tl');
      if (hudTl) {
        var rHud = hudTl.getBoundingClientRect();
        if (rHud.width > 0 && rHud.height > 0 && rHud.bottom > stageRect.top && rHud.bottom < stageRect.bottom) {
          top = Math.max(top, (rHud.bottom - stageRect.top) + 10);
        }
      }
      if (barCreator && barCreator.offsetParent !== null) {
        var rBar = barCreator.getBoundingClientRect();
        if (rBar.width > 0 && rBar.height > 0) {
          if ((rBar.bottom - stageRect.top) < h * 0.45) {
            top = Math.max(top, (rBar.bottom - stageRect.top) + 8);
          } else if ((rBar.top - stageRect.top) > h * 0.55) {
            bottom = Math.min(bottom, (rBar.top - stageRect.top) - 8);
          }
        }
      }
      if (paneCreator && !paneCreator.hidden) {
        var rPane = paneCreator.getBoundingClientRect();
        if (rPane.width > 0 && rPane.height > 0) {
          var relLeft = rPane.left - stageRect.left;
          var relRight = rPane.right - stageRect.left;
          var relTop = rPane.top - stageRect.top;
          if (rPane.width >= w * 0.6 && relTop >= h * 0.25) {
            bottom = Math.min(bottom, relTop - 10);
          } else if (relLeft >= w * 0.3) {
            right = Math.min(right, relLeft - 14);
          } else if (relRight <= w * 0.7) {
            left = Math.max(left, relRight + 14);
          }
        }
      }
      if (right - left < 80) {
        left = pad;
        right = w - pad;
      }
      if (bottom - top < 80) {
        top = pad;
        bottom = h - pad;
      }
      return {
        left: left,
        right: right,
        top: top,
        bottom: bottom,
        width: right - left,
        height: bottom - top,
        stageWidth: w,
        stageHeight: h
      };
    }

    var studioHasFitted = false;

    function frameStudioCamera(keepOrbitAngles) {
      if (playmode !== 'creator' || !playerCreature) return;
      var b = playerCreature.traits && playerCreature.traits.boundsOuter;
      var xMin = b ? b.xMin : -1.4;
      var xMax = b ? b.xMax : 1.4;
      var yMin = b ? b.yMin : -0.9;
      var yMax = b ? b.yMax : 0.9;
      var zMin = b ? b.zMin : -1.7;
      var zMax = b ? b.zMax : 1.7;
      var cxLocal = (xMin + xMax) * 0.5;
      var cyLocal = (yMin + yMax) * 0.5;
      var czLocal = (zMin + zMax) * 0.5;

      var clear = getStudioClearRect();
      var w = clear.stageWidth;
      var h = clear.stageHeight;
      var clearCx = (clear.left + clear.right) * 0.5;
      var clearCy = (clear.top + clear.bottom) * 0.5;
      camera.aspect = w / h;
      camera.setViewOffset(w, h, w * 0.5 - clearCx, h * 0.5 - clearCy, w, h);

      var preservedDist = 0;
      if (keepOrbitAngles) {
        studioCamDirTmp.subVectors(camera.position, controls.target);
        preservedDist = studioCamDirTmp.length();
        if (preservedDist < 0.01) {
          studioCamDirTmp.set(3.6, 1.25, 2.8);
          preservedDist = 0;
        }
        studioCamDirTmp.normalize();
      } else {
        studioCamDirTmp.set(3.6, 1.25, 2.8).normalize();
      }

      studioRightTmp.crossVectors(UPV, studioCamDirTmp);
      if (studioRightTmp.lengthSq() < 0.0001) {
        studioRightTmp.set(1, 0, 0);
      } else {
        studioRightTmp.normalize();
      }
      studioUpTmp.crossVectors(studioCamDirTmp, studioRightTmp).normalize();

      var halfExtentX = 0.6;
      var halfExtentY = 0.5;
      var frontZ = 0.6;
      var xs = [xMin - cxLocal, xMax - cxLocal];
      var ys = [yMin - cyLocal, yMax - cyLocal];
      var zs = [zMin - czLocal, zMax - czLocal];
      for (var ix = 0; ix < 2; ix++) {
        for (var iy = 0; iy < 2; iy++) {
          for (var iz = 0; iz < 2; iz++) {
            tmpVec.set(xs[ix], ys[iy], zs[iz]).applyQuaternion(playerCreature.group.quaternion);
            halfExtentX = Math.max(halfExtentX, Math.abs(tmpVec.dot(studioRightTmp)));
            halfExtentY = Math.max(halfExtentY, Math.abs(tmpVec.dot(studioUpTmp)));
            frontZ = Math.max(frontZ, tmpVec.dot(studioCamDirTmp));
          }
        }
      }

      var vFov = (camera.fov || 50) * Math.PI / 180;
      var tanV = Math.tan(vFov * 0.5);
      var tanH = tanV * camera.aspect;
      var fracW = Math.max(0.28, clear.width / w);
      var fracH = Math.max(0.26, clear.height / h);
      var reqDistH = (halfExtentX * 1.16) / Math.max(0.08, tanH * fracW * 0.90) + frontZ;
      var reqDistV = (halfExtentY * 1.16) / Math.max(0.08, tanV * fracH * 0.90) + frontZ;
      var fitDist = Math.max(3.6, reqDistH, reqDistV);

      studioTargetOffset.set(cxLocal, cyLocal, czLocal).applyQuaternion(playerCreature.group.quaternion);
      var minDist = Math.max(1.25, Math.max(halfExtentX, halfExtentY) * 0.55);
      var maxDist = Math.max(24, fitDist * 2.4);
      var targetDist = (keepOrbitAngles && studioHasFitted && preservedDist > 0.1)
        ? Math.max(minDist, Math.min(maxDist, preservedDist))
        : fitDist;
      studioHasFitted = true;
      controls.minDistance = minDist;
      controls.maxDistance = maxDist;
      controls.maxPolarAngle = Math.PI * 0.92;
      controls.target.copy(playerPos).add(studioTargetOffset);
      camera.position.copy(controls.target).addScaledVector(studioCamDirTmp, targetDist);
      camera.lookAt(controls.target);
      controls.update();
    }

    function getStudioScreenBounds() {
      if (!playerCreature) return null;
      camera.updateMatrixWorld(true);
      playerCreature.group.updateMatrixWorld(true);
      var stageRect = stage.getBoundingClientRect();
      var w = Math.max(1, stageRect.width);
      var h = Math.max(1, stageRect.height);
      var b = (playerCreature.traits && playerCreature.traits.boundsOuter) || {
        xMin: -1.4, xMax: 1.4, yMin: -0.9, yMax: 0.9, zMin: -1.7, zMax: 1.7
      };
      var minX = Infinity;
      var maxX = -Infinity;
      var minY = Infinity;
      var maxY = -Infinity;
      var corner = new THREE.Vector3();
      var xs = [b.xMin, b.xMax];
      var ys = [b.yMin, b.yMax];
      var zs = [b.zMin, b.zMax];
      for (var ix = 0; ix < 2; ix++) {
        for (var iy = 0; iy < 2; iy++) {
          for (var iz = 0; iz < 2; iz++) {
            corner.set(xs[ix], ys[iy], zs[iz]).applyMatrix4(playerCreature.group.matrixWorld);
            corner.project(camera);
            var sx = (corner.x * 0.5 + 0.5) * w;
            var sy = (-corner.y * 0.5 + 0.5) * h;
            if (sx < minX) minX = sx;
            if (sx > maxX) maxX = sx;
            if (sy < minY) minY = sy;
            if (sy > maxY) maxY = sy;
          }
        }
      }
      return {
        minX: minX,
        maxX: maxX,
        minY: minY,
        maxY: maxY,
        clear: getStudioClearRect(),
        stageWidth: w,
        stageHeight: h
      };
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
      if (studioScale) {
        studioScale.updateFromTraits(playerCreature.traits);
        studioScale.setVisible(playmode === 'creator');
      }
      syncCreatorInputs(keepNameInput);
      if (playmode === 'creator') {
        frameStudioCamera(true);
      }
    }

    var TEMPERAMENTS = ['bold', 'curious', 'timid'];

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
          hitRadius: cr.traits.hitRadius || 1.65,
          temperament: TEMPERAMENTS[(q + waveNumber) % TEMPERAMENTS.length],
          state: 'forage',
          pos: pos,
          vel: new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 2),
          yaw: Math.random() * TWO_PI,
          turnBias: (Math.random() - 0.5) * 0.45,
          speedBase: 1.9 + Math.random() * 1.8,
          threat: 0,
          coax: 0,
          stateTimer: 0,
          alive: true
        });
      }
      updateHudReadouts(0, 60);
    }

    function syncAmbientUI() {
      if (btnAmbient) {
        btnAmbient.classList.toggle('is-active', trueAmbient);
        btnAmbient.setAttribute('aria-pressed', trueAmbient ? 'true' : 'false');
      }
      var btns = document.querySelectorAll('[data-spec]');
      for (var i = 0; i < btns.length; i++) {
        var sp = btns[i].getAttribute('data-spec');
        var active = sp === spectrum && !(trueAmbient && sp === 'vis');
        btns[i].classList.toggle('is-active', active);
        btns[i].setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      stage.setAttribute('data-ambient', trueAmbient ? 'bio' : 'lit');
      if (typeof syncControlsHelpUI === 'function') syncControlsHelpUI();
    }

    function setSpectrum(mode, keepAmbient) {
      spectrum = mode;
      if (!keepAmbient) {
        trueAmbient = false;
      }
      targetIR = mode === 'ir' ? 1 : 0;
      targetMag = mode === 'mag' ? 1 : 0;
      if (reducedMotion) {
        shared.uIR.value = targetIR;
        shared.uMag.value = targetMag;
      }
      syncAmbientUI();
      stage.setAttribute('data-spectrum', mode);
      updateBackgroundAndLights();
    }

    function triggerBurst() {
      if (currentPose === 'dead') return;
      burstTimer = Math.max(burstTimer, 1.0);
    }

    function testTargetHit(kind, id, pos, hitR, weightBias, rayO, rayD, maxReach, best) {
      var distFromPlayer = playerPos.distanceTo(pos);
      if (distFromPlayer > maxReach + hitR) return best;

      toTargetVec.subVectors(pos, rayO);
      var tProj = toTargetVec.dot(rayD);
      if (tProj < 0.35) return best;

      closestPt.copy(rayO).addScaledVector(rayD, tProj);
      var perp = closestPt.distanceTo(pos);
      var effectiveR = hitR + 1.38;
      var closeForward = distFromPlayer <= hitR + 2.6 &&
        tmpVec.subVectors(pos, playerPos).normalize().dot(rayD) > 0.28;

      if (perp > effectiveR && !closeForward) return best;

      var normScore = (closeForward ? (perp * 0.4) : perp) / effectiveR * weightBias;
      if (!best || normScore < best.score) {
        return {
          kind: kind,
          id: id,
          pos: pos,
          hitR: hitR,
          dist: distFromPlayer,
          score: normScore
        };
      }
      return best;
    }

    function testMeleeTarget(kind, id, pos, hitR, weightBias, reachLim, aimD, best) {
      var distFromPlayer = playerPos.distanceTo(pos);
      if (distFromPlayer > reachLim + hitR) return best;
      if (distFromPlayer > 0.001) {
        tmpVec.subVectors(pos, playerPos).divideScalar(distFromPlayer);
      } else {
        tmpVec.copy(aimD);
      }
      var dot = tmpVec.dot(aimD);
      var closeContact = distFromPlayer <= hitR + 3.0;
      if (!closeContact && dot < 0.28) return best;
      var angPenalty = (1.15 - Math.max(-0.5, dot)) * 2.2;
      var score = (distFromPlayer / (reachLim + hitR) + angPenalty) * weightBias;
      if (!best || score < best.score) {
        return {
          kind: kind,
          id: id,
          pos: pos,
          hitR: hitR,
          dist: distFromPlayer,
          score: score
        };
      }
      return best;
    }

    function findAimedTarget(maxReach, customOrigin, customDir, allowMeleeCone) {
      var reach = maxReach || 20.0;
      var rO = customOrigin || rayOrigin.copy(camera.position);
      var rD = customDir || camera.getWorldDirection(rayDir).normalize();
      var best = null;

      for (var i = 0; i < quarryPool.length; i++) {
        var q = quarryPool[i];
        if (!q.alive) continue;
        var res = testTargetHit('quarry', i, q.pos, q.hitRadius, 0.84, rO, rD, reach, best);
        if (res && res !== best) {
          res.quarry = q;
          res.label = q.code;
          best = res;
        }
      }

      if (env && env.forEachHitTarget) {
        env.forEachHitTarget(function (kind, idx, pos, hitR, label) {
          var res2 = testTargetHit(kind, idx, pos, hitR, kind === 'jelly' ? 1.0 : 1.06, rO, rD, reach, best);
          if (res2 && res2 !== best) {
            res2.label = label;
            best = res2;
          }
        });
      }

      if (!best && allowMeleeCone !== false) {
        var meleeLim = 9.5;
        for (var j = 0; j < quarryPool.length; j++) {
          var qm = quarryPool[j];
          if (!qm.alive) continue;
          var mRes = testMeleeTarget('quarry', j, qm.pos, qm.hitRadius, 0.82, meleeLim, rD, best);
          if (mRes && mRes !== best) {
            mRes.quarry = qm;
            mRes.label = qm.code;
            best = mRes;
          }
        }
        if (env && env.forEachHitTarget) {
          env.forEachHitTarget(function (kind, idx, pos, hitR, label) {
            var mRes2 = testMeleeTarget(kind, idx, pos, hitR, kind === 'jelly' ? 1.0 : 1.08, meleeLim, rD, best);
            if (mRes2 && mRes2 !== best) {
              mRes2.label = label;
              best = mRes2;
            }
          });
        }
      }
      return best;
    }

    function steerAndLungeToward(targetPos, aimDir, isWhiff) {
      var localDir = new THREE.Vector3(1, 0, 0);
      if (targetPos) {
        tmpVec.subVectors(targetPos, playerPos);
        if (tmpVec.lengthSq() > 0.01) {
          playerYaw = Math.atan2(tmpVec.x, tmpVec.z);
          var hD = Math.hypot(tmpVec.x, tmpVec.z) || 1;
          playerPitch = Math.max(-1.05, Math.min(1.05, Math.atan2(tmpVec.y, hD)));
          invPlayerQuat.copy(playerCreature.group.quaternion).multiply(CREATURE_FWD_Q).invert();
          localDir.copy(tmpVec).applyQuaternion(invPlayerQuat).normalize();
        }
      } else if (aimDir) {
        playerYaw = Math.atan2(aimDir.x, aimDir.z);
        playerPitch = Math.max(-1.05, Math.min(1.05, Math.asin(Math.max(-1, Math.min(1, aimDir.y)))));
      }
      playerCreature.triggerAttack(localDir, false, isWhiff);
    }

    function engageStrikeTarget(aimed, suppressSideCam) {
      var targetPos = aimed.pos.clone();
      lungeCaptureTimer = 0;
      if (!suppressSideCam && !freeRoam) {
        eulerTmp.set(-playerPitch, playerYaw, 0, 'YXZ');
        fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();
        rightVec.crossVectors(UPV, fwdVec).normalize();
        camOffsetVec.subVectors(camera.position, playerPos);
        attackCam.side = rightVec.dot(camOffsetVec) >= 0 ? 1 : -1;
        attackCam.dur = 3.1;
        attackCam.timer = 3.1;
      }

      var jawTarget = jawWorldVec;
      if (playerCreature && playerCreature.getJawWorldPos) {
        playerCreature.getJawWorldPos(jawTarget);
      } else {
        jawTarget.subVectors(targetPos, playerPos).normalize().multiplyScalar(2.3).add(playerPos);
      }
      if (aimed.kind === 'quarry' && aimed.quarry) {
        captureQuarry(aimed.quarry);
      } else if (aimed.kind === 'jelly' && env && env.captureJellyByIndex) {
        var jCap = env.captureJellyByIndex(aimed.id, jawTarget);
        if (jCap) {
          if (debrisSystem) debrisSystem.emit(targetPos, 24, true);
          huntedTotal += 1;
          stage.setAttribute('data-hunted', String(huntedTotal));
        }
      } else if (aimed.kind === 'worm' && env && env.captureWormByIndex) {
        var wCap = env.captureWormByIndex(aimed.id, jawTarget);
        if (wCap) {
          if (debrisSystem) debrisSystem.emit(targetPos, 20, true);
          huntedTotal += 1;
          stage.setAttribute('data-hunted', String(huntedTotal));
        }
      }
      if (strikeRing) strikeRing.trigger(targetPos);
      steerAndLungeToward(targetPos, null, false);
    }

    function triggerStrike(opts) {
      if (currentPose === 'dead' || !playerCreature) return;
      var hasCustomRay = !!(opts && opts.rayDir && opts.rayOrigin);
      var aimOrigin = hasCustomRay ? opts.rayOrigin : rayOrigin.copy(camera.position);
      var aimDir = hasCustomRay ? opts.rayDir : camera.getWorldDirection(rayDir).normalize();
      var allowMelee = !(opts && opts.strictRay);
      var aimed = findAimedTarget(20.0, aimOrigin, aimDir, allowMelee);
      if (!aimed && opts && opts.ignoreIfMiss) return;

      threatTimer = Math.max(threatTimer, 1.1);
      burstTimer = Math.max(burstTimer, 0.45);

      if (aimed) {
        engageStrikeTarget(aimed, !!(opts && opts.suppressSideCam));
      } else {
        // Missed lunge: crisp snap-lunge animation + brief mid-dash contact window & quarry startle
        lungeCaptureTimer = 0.42;
        for (var j = 0; j < quarryPool.length; j++) {
          var q2 = quarryPool[j];
          if (q2.alive && q2.pos.distanceTo(playerPos) < 28) {
            q2.threat = 1.0;
            q2.state = q2.temperament === 'bold' ? 'threat' : 'flee';
          }
        }
        steerAndLungeToward(null, aimDir, true);
      }
    }

    function captureQuarry(q) {
      if (!q.alive) return;
      q.alive = false;
      q.dying = true;
      q.deathTimer = 0;
      q.deathDur = 3.1;
      q.lastSpill = 0;
      var pb = playerCreature && playerCreature.traits && playerCreature.traits.boundsOuter;
      var qb = q.creature && q.creature.traits && q.creature.traits.boundsOuter;
      var predReach = pb ? Math.max(1.6, pb.zMax) : 2.0;
      var preyExtent = qb
        ? Math.max(Math.abs(qb.xMax), Math.abs(qb.xMin), Math.abs(qb.zMax), Math.abs(qb.zMin)) * 0.78
        : (q.hitRadius || 1.3);
      q.seizeOffset = Math.max(3.4, predReach + preyExtent + 0.65);
      if (q.creature) {
        q.creature.setPose('dead');
      }
      if (debrisSystem) debrisSystem.emit(q.pos, 32, false);
      dyingQuarries.push(q);
      huntedTotal += 1;
      waveCleared += 1;
      stage.setAttribute('data-hunted', String(huntedTotal));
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
    var btnModeCreator = document.getElementById('btn-mode-creator');
    var btnModeHunt = document.getElementById('btn-mode-hunt');
    var barCreator = document.getElementById('bar-creator');
    var barHunt = document.getElementById('bar-hunt');
    var barHuntAux = document.getElementById('bar-hunt-aux');
    var hudCenterAttack = document.getElementById('hud-center-attack');
    var huntReticle = document.getElementById('hunt-reticle');
    var btnEnterHunt = document.getElementById('btn-enter-hunt');
    var btnPanelHunt = document.getElementById('btn-panel-hunt');
    var btnRoamStudio = document.getElementById('btn-roam-studio');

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
      if (playmode === 'creator') {
        requestAnimationFrame(function () {
          if (playmode === 'creator') frameStudioCamera(true);
        });
      }
    }

    function applyPoseState(poseName) {
      currentPose = poseName || 'swim';
      if (playerCreature) playerCreature.setPose(currentPose);
      document.querySelectorAll('[data-pose]').forEach(function (b) {
        var act = b.getAttribute('data-pose') === currentPose;
        b.classList.toggle('is-active', act);
        b.setAttribute('aria-pressed', act ? 'true' : 'false');
      });
    }

    function placeSideCruiseCamera() {
      eulerTmp.set(-playerPitch, playerYaw, 0, 'YXZ');
      fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();
      rightVec.crossVectors(UPV, fwdVec).normalize();
      var sideSign = rightVec.dot(playerPos) > 0 ? -1 : 1;
      camera.position.copy(playerPos)
        .addScaledVector(rightVec, sideSign * 7.8)
        .addScaledVector(fwdVec, 2.2)
        .addScaledVector(UPV, 2.15);
      if (env && env.clampToDome) env.clampToDome(camera.position, 5.2, 3.0);
      controls.target.set(playerPos.x, playerPos.y + 0.65, playerPos.z);
      controls.update();
    }

    function pickNextRoamGoal(nextMode) {
      roam.mode = nextMode;
      var ventsList = env && env.getVents ? env.getVents() : null;
      var gx = 0;
      var gz = 0;
      var gy = FLOOR_Y + 3.0;
      var getFloor = env && (env.sampleMaxFloor || env.getFloorHeight);

      if (nextMode === 'walk') {
        roam.timer = 8.5 + Math.random() * 5.5;
        if (ventsList && ventsList.length && Math.random() < 0.6) {
          roam.ventIdx = (roam.ventIdx + 1 + Math.floor(Math.random() * 3)) % ventsList.length;
          var v = ventsList[roam.ventIdx];
          var va = Math.random() * TWO_PI;
          var vr = 8 + Math.random() * 14;
          gx = v.x + Math.cos(va) * vr;
          gz = v.z + Math.sin(va) * vr;
        } else {
          var wa = Math.random() * TWO_PI;
          var wr = 12 + Math.random() * 72;
          gx = Math.cos(wa) * wr;
          gz = Math.sin(wa) * wr;
        }
        applyPoseState('crawl');
        gy = (getFloor ? getFloor(gx, gz, 1.8) : FLOOR_Y) + getPlayerFloorClearance('crawl') + 0.2;
      } else if (nextMode === 'threat') {
        roam.timer = 3.8 + Math.random() * 2.2;
        gx = playerPos.x;
        gz = playerPos.z;
        gy = playerPos.y;
        threatTimer = Math.max(threatTimer, roam.timer);
        if (playerPos.y < FLOOR_Y + 5.5) {
          applyPoseState(Math.random() < 0.55 ? 'upright' : 'crawl');
        } else {
          applyPoseState('swim');
        }
      } else if (nextMode === 'upright') {
        roam.timer = 4.0 + Math.random() * 2.5;
        gx = playerPos.x + (Math.random() - 0.5) * 3.0;
        gz = playerPos.z + (Math.random() - 0.5) * 3.0;
        applyPoseState('upright');
        gy = (getFloor ? getFloor(gx, gz, 1.8) : FLOOR_Y) + getPlayerFloorClearance('upright') + 0.2;
        coaxTimer = Math.max(coaxTimer, roam.timer * 0.85);
      } else {
        roam.timer = 8.5 + Math.random() * 6.5;
        var sa = Math.random() * TWO_PI;
        var sr = 14 + Math.random() * 82;
        gx = Math.cos(sa) * sr;
        gz = Math.sin(sa) * sr;
        gy = FLOOR_Y + 8 + Math.random() * 32;
        applyPoseState('swim');
        if (playerPos.y < FLOOR_Y + 6) burstTimer = Math.max(burstTimer, 0.55);
      }

      var r2 = Math.hypot(gx, gz);
      if (r2 > RIN - 22) {
        gx *= (RIN - 22) / r2;
        gz *= (RIN - 22) / r2;
      }
      roam.goal.set(gx, gy, gz);
    }

    function setFreeRoam(on) {
      var want = !!on;
      if (want && playmode !== 'hunt') {
        freeRoam = true;
        autoCruise = true;
        preRoamPose = currentPose === 'dead' ? 'swim' : currentPose;
        setGameMode('hunt');
        return;
      }
      if (want === freeRoam) {
        if (btnCruise) {
          btnCruise.classList.toggle('is-active', freeRoam);
          btnCruise.setAttribute('aria-pressed', freeRoam ? 'true' : 'false');
        }
        if (btnRoamStudio) {
          btnRoamStudio.classList.toggle('is-active', freeRoam);
          btnRoamStudio.setAttribute('aria-pressed', freeRoam ? 'true' : 'false');
        }
        return;
      }
      freeRoam = want;
      autoCruise = want;
      orbitCoastTimer = 0;
      if (btnCruise) {
        btnCruise.classList.toggle('is-active', freeRoam);
        btnCruise.setAttribute('aria-pressed', freeRoam ? 'true' : 'false');
      }
      if (btnRoamStudio) {
        btnRoamStudio.classList.toggle('is-active', freeRoam);
        btnRoamStudio.setAttribute('aria-pressed', freeRoam ? 'true' : 'false');
      }
      if (typeof syncControlsHelpUI === 'function') syncControlsHelpUI();
      stage.setAttribute('data-roam', freeRoam ? '1' : '0');

      if (playmode === 'hunt') {
        controls.minDistance = freeRoam ? 1.6 : 2.8;
        controls.maxDistance = freeRoam ? 54 : 30;
        controls.enableZoom = true;
        if (freeRoam) {
          preRoamPose = currentPose === 'dead' ? 'swim' : currentPose;
          attackCam.timer = 0;
          roam.forageCooldown = 4.0;
          pickNextRoamGoal('walk');
          placeSideCruiseCamera();
        } else {
          threatTimer = 0;
          coaxTimer = 0;
          applyPoseState(preRoamPose === 'dead' ? 'swim' : preRoamPose);
        }
      }
    }

    function setGameMode(nextMode) {
      var wasHunt = prevPlaymode === 'hunt';
      releaseStuckOrbitPointers();
      playmode = nextMode === 'hunt' ? 'hunt' : 'creator';
      prevPlaymode = playmode;
      var isHunt = playmode === 'hunt';
      stage.setAttribute('data-playmode', playmode);

      if (barCreator) barCreator.hidden = isHunt;
      if (barHunt) barHunt.hidden = !isHunt;
      if (barHuntAux) barHuntAux.hidden = !isHunt;
      if (hudCenterAttack) hudCenterAttack.hidden = !isHunt;
      if (huntReticle) huntReticle.hidden = !isHunt || freeRoam;
      if (btnModeCreator) {
        btnModeCreator.classList.toggle('is-active', !isHunt);
        btnModeCreator.setAttribute('aria-pressed', !isHunt ? 'true' : 'false');
      }
      if (btnModeHunt) {
        btnModeHunt.classList.toggle('is-active', isHunt);
        btnModeHunt.setAttribute('aria-pressed', isHunt ? 'true' : 'false');
      }

      if (isHunt) {
        studioHasFitted = false;
        if (currentPose === 'dead') {
          applyPoseState('swim');
        }
        if (!wasHunt && hasSavedHuntPos) {
          playerPos.copy(huntSavedPos);
        }
        if (currentPose === 'crawl' || currentPose === 'upright') {
          playerPitch = Math.max(-0.22, Math.min(0.28, playerPitch));
          var entryFloor = sampleCreatureFloor(playerPos, playerYaw) + getPlayerFloorClearance(currentPose);
          playerPos.y = entryFloor;
        }
        if (global.MapWindow && paneCreator && !paneCreator.hidden) {
          global.MapWindow.closePane(paneCreator, { silent: true, returnFocus: false });
        } else if (paneCreator) {
          paneCreator.hidden = true;
        }
        camera.clearViewOffset();
        camera.updateProjectionMatrix();
        controls.minDistance = freeRoam ? 1.6 : 2.8;
        controls.maxDistance = freeRoam ? 54 : 30;
        controls.enableZoom = true;
        if (freeRoam) {
          if (btnCruise) {
            btnCruise.classList.toggle('is-active', true);
            btnCruise.setAttribute('aria-pressed', 'true');
          }
          stage.setAttribute('data-roam', '1');
          roam.forageCooldown = 4.0;
          pickNextRoamGoal('walk');
          placeSideCruiseCamera();
        } else {
          eulerTmp.set(-playerPitch, playerYaw, 0, 'YXZ');
          fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();
          camera.position.copy(playerPos).addScaledVector(fwdVec, -huntPreferredDist);
          camera.position.y += 1.55;
          if (env && env.clampToDome) env.clampToDome(camera.position, 5.2, 2.6);
          controls.target.set(playerPos.x, playerPos.y + HUNT_TARGET_Y, playerPos.z);
          camera.lookAt(controls.target);
          controls.update();
        }
      } else {
        if (freeRoam) {
          freeRoam = false;
          autoCruise = false;
          if (btnCruise) {
            btnCruise.classList.remove('is-active');
            btnCruise.setAttribute('aria-pressed', 'false');
          }
          if (btnRoamStudio) {
            btnRoamStudio.classList.remove('is-active');
            btnRoamStudio.setAttribute('aria-pressed', 'false');
          }
          stage.setAttribute('data-roam', '0');
          applyPoseState(preRoamPose);
        }
        if (wasHunt) {
          huntSavedPos.copy(playerPos);
          hasSavedHuntPos = true;
        }
        playerPos.set(0, 12, 0);
        playerYaw = 0;
        playerPitch = 0;
        playerVel.set(0, 0, 0);
        if (playerCreature) {
          playerCreature.group.position.copy(playerPos);
          playerCreature.group.quaternion.identity();
        }
        if (global.MapWindow && paneCreator && paneCreator.hidden) {
          global.MapWindow.openPane(paneCreator);
        } else if (paneCreator) {
          paneCreator.hidden = false;
        }
      }

      if (studioScale) {
        studioScale.setVisible(!isHunt);
        if (!isHunt && playerCreature) {
          studioScale.updateFromTraits(playerCreature.traits);
          studioScale.syncPose(playerPos, playerCreature.group.quaternion);
        }
      }
      if (global.MapWindow) global.MapWindow.refresh();
      if (!isHunt) {
        frameStudioCamera(false);
        requestAnimationFrame(function () {
          if (playmode === 'creator') frameStudioCamera(false);
        });
      }
      updateHudReadouts(playerVel.length(), smoothedFps || 60);
    }

    if (tabMorph) tabMorph.addEventListener('click', function () { setStudioTab('morph'); });
    if (tabVault) tabVault.addEventListener('click', function () { setStudioTab('vault'); });
    if (btnEnterHunt) btnEnterHunt.addEventListener('click', function () { setFreeRoam(false); setGameMode('hunt'); });
    if (btnPanelHunt) btnPanelHunt.addEventListener('click', function () { setFreeRoam(false); setGameMode('hunt'); });
    if (btnModeHunt) btnModeHunt.addEventListener('click', function () { setGameMode('hunt'); });
    if (btnRoamStudio) btnRoamStudio.addEventListener('click', function () { setFreeRoam(true); });
    var paneControls = document.getElementById('pane-controls');
    var btnHelp = document.getElementById('btn-help');
    function syncControlsHelpUI() {
      if (!paneControls) return;
      paneControls.querySelectorAll('[data-key-act]').forEach(function (b) {
        var act = b.getAttribute('data-key-act');
        var active = false;
        if (act === 'cruise') active = !!freeRoam;
        else if (act === 'coax') active = !!coaxToggle;
        else if (act === 'threat') active = !!threatToggle;
        else if (act === 'bio') active = !!trueAmbient;
        else if (act === 'vis' || act === 'ir' || act === 'mag') {
          active = act === spectrum && !(trueAmbient && act === 'vis');
        } else {
          return;
        }
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }

    function resetCameraView() {
      releaseStuckOrbitPointers();
      attackCam.timer = 0;
      orbitCoastTimer = 0;
      if (playmode === 'creator') {
        studioHasFitted = false;
        frameStudioCamera(false);
        return;
      }
      eulerTmp.set(-playerPitch, playerYaw, 0, 'YXZ');
      fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();
      rightVec.crossVectors(UPV, fwdVec).normalize();
      if (freeRoam) {
        placeSideCruiseCamera();
      } else {
        huntPreferredDist = 9.8;
        camera.position.copy(playerPos).addScaledVector(fwdVec, -huntPreferredDist);
        camera.position.y += 1.55;
        if (env && env.clampToDome) env.clampToDome(camera.position, 5.2, 2.6);
        controls.target.set(playerPos.x, playerPos.y + HUNT_TARGET_Y, playerPos.z);
        camera.lookAt(controls.target);
        controls.update();
      }
    }

    if (paneControls) {
      paneControls.addEventListener('pane:open', function () {
        releaseStuckOrbitPointers();
        syncControlsHelpUI();
      });
      paneControls.addEventListener('pane:close', function () {
        if (playmode === 'creator') {
          requestAnimationFrame(function () {
            if (playmode === 'creator') frameStudioCamera(true);
          });
        }
      });
      paneControls.querySelectorAll('[data-key-act]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var act = this.getAttribute('data-key-act');
          if (act === 'attack') {
            if (playmode === 'hunt') triggerStrike({ suppressSideCam: freeRoam });
            else triggerStudioAttack();
          } else if (act === 'burst') {
            if (playmode !== 'hunt') setGameMode('hunt');
            triggerBurst();
          } else if (act === 'cruise') {
            setFreeRoam(!freeRoam);
          } else if (act === 'coax') {
            toggleCoax();
          } else if (act === 'threat') {
            toggleThreat();
          } else if (act === 'vis' || act === 'ir' || act === 'mag') {
            setSpectrum(act);
          } else if (act === 'bio') {
            if (btnAmbient) btnAmbient.click();
          } else if (act === 'resetcam') {
            resetCameraView();
          }
        });
      });
      paneControls.querySelectorAll('[data-key-hold]').forEach(function (btn) {
        var keyName = btn.getAttribute('data-key-hold');
        var holdPtrId = null;
        function setHold(on) {
          if (on && playmode !== 'hunt') setGameMode('hunt');
          keys[keyName] = !!on;
          btn.classList.toggle('is-active', !!on);
        }
        function releaseHold(e) {
          if (holdPtrId !== null && e && e.pointerId !== undefined && e.pointerId !== holdPtrId) return;
          holdPtrId = null;
          setHold(false);
        }
        btn.addEventListener('pointerdown', function (e) {
          e.preventDefault();
          holdPtrId = e.pointerId;
          if (btn.setPointerCapture) {
            try { btn.setPointerCapture(e.pointerId); } catch (_) {}
          }
          setHold(true);
        });
        btn.addEventListener('pointerup', releaseHold);
        btn.addEventListener('pointercancel', releaseHold);
        btn.addEventListener('lostpointercapture', function () {
          holdPtrId = null;
          setHold(false);
        });
      });
      syncControlsHelpUI();
    }

    if (paneCreator) {
      paneCreator.addEventListener('pane:open', function () {
        if (playmode !== 'creator') {
          setGameMode('creator');
        } else {
          requestAnimationFrame(function () {
            if (playmode === 'creator') frameStudioCamera(true);
          });
        }
      });
      paneCreator.addEventListener('pane:close', function () {
        if (playmode === 'creator') {
          requestAnimationFrame(function () {
            if (playmode === 'creator') frameStudioCamera(true);
          });
        }
      });
    }

    function resize() {
      var rect = stage.getBoundingClientRect();
      var w = Math.max(1, Math.floor(rect.width));
      var h = Math.max(1, Math.floor(rect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      if (playmode === 'creator') {
        frameStudioCamera(true);
      }
    }
    resize();
    if (global.ResizeObserver) {
      new global.ResizeObserver(resize).observe(stage);
    }
    global.addEventListener('resize', resize);

    // ---------- DOM Bindings (Creator + Vault + HUD + Twin Mobile Pads)
    var hudHunt = document.getElementById('hud-hunt');
    var hudScale = document.getElementById('hud-scale');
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

    var btnAmbient = document.getElementById('btn-ambient');
    var btnCruise = document.getElementById('btn-cruise');
    var btnThreat = document.getElementById('btn-threat');
    var btnThreatStudio = document.getElementById('btn-threat-studio');
    var btnThreatChip = document.getElementById('btn-threat-chip');
    var btnAttackStudio = document.getElementById('btn-attack-studio');
    var btnAttackChip = document.getElementById('btn-attack-chip');
    var btnCoax = document.getElementById('btn-coax');
    var btnCoaxStudio = document.getElementById('btn-coax-studio');
    var btnCoaxChip = document.getElementById('btn-coax-chip');
    var btnPadToggle = document.getElementById('btn-pad-toggle');
    var btnRise = document.getElementById('btn-rise');
    var btnDive = document.getElementById('btn-dive');
    var swimPad = document.getElementById('swim-pad');
    var swimKnob = document.getElementById('swim-knob');
    var lookPad = document.getElementById('look-pad');
    var lookKnob = document.getElementById('look-knob');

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

    // Reusable Pointer-Event Virtual Joystick binder (swim + camera angle)
    function bindJoystick(padEl, knobEl, onMove) {
      if (!padEl || !knobEl) return;
      var active = false;
      var ptrId = null;

      function reset() {
        active = false;
        ptrId = null;
        onMove(0, 0);
        knobEl.style.transform = 'translate3d(0px, 0px, 0)';
      }

      function updateFromEvent(e) {
        var rect = padEl.getBoundingClientRect();
        var cx = rect.left + rect.width * 0.5;
        var cy = rect.top + rect.height * 0.5;
        var maxR = Math.max(16, rect.width * 0.34);
        var dx = e.clientX - cx;
        var dy = e.clientY - cy;
        var dist = Math.hypot(dx, dy);
        if (dist > maxR) {
          dx = (dx / dist) * maxR;
          dy = (dy / dist) * maxR;
        }
        onMove(dx / maxR, -dy / maxR);
        knobEl.style.transform = 'translate3d(' + dx.toFixed(1) + 'px, ' + dy.toFixed(1) + 'px, 0)';
      }

      padEl.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        e.stopPropagation();
        active = true;
        ptrId = e.pointerId;
        if (padEl.setPointerCapture) {
          try { padEl.setPointerCapture(e.pointerId); } catch (_) {}
        }
        updateFromEvent(e);
      });
      padEl.addEventListener('pointermove', function (e) {
        if (!active || e.pointerId !== ptrId) return;
        e.stopPropagation();
        updateFromEvent(e);
      });
      padEl.addEventListener('pointerup', function (e) {
        if (e.pointerId === ptrId) reset();
      });
      padEl.addEventListener('pointercancel', function (e) {
        if (e.pointerId === ptrId) reset();
      });
    }

    bindJoystick(swimPad, swimKnob, function (nx, ny) {
      joyX = nx;
      joyY = ny;
    });
    bindJoystick(lookPad, lookKnob, function (nx, ny) {
      lookX = nx;
      lookY = ny;
    });

    if (btnPadToggle) {
      btnPadToggle.addEventListener('click', function () {
        var on = stage.classList.toggle('is-pad-open');
        this.classList.toggle('is-active', on);
        this.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }

    if (btnAmbient) {
      btnAmbient.addEventListener('click', function (e) {
        if (e && e.detail > 0) this.blur();
        trueAmbient = !trueAmbient;
        if (trueAmbient && spectrum !== 'vis') {
          setSpectrum('vis', true);
        }
        syncAmbientUI();
        updateBackgroundAndLights();
      });
    }

    function bindHoldButton(btn, onChange) {
      if (!btn) return;
      var holdId = null;
      function down(e) {
        e.preventDefault();
        holdId = e.pointerId;
        if (btn.setPointerCapture) {
          try { btn.setPointerCapture(e.pointerId); } catch (_) {}
        }
        onChange(true);
        btn.classList.add('is-active');
      }
      function up(e) {
        if (holdId !== null && e && e.pointerId !== undefined && e.pointerId !== holdId) return;
        holdId = null;
        onChange(false);
        btn.classList.remove('is-active');
      }
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', function () {
        holdId = null;
        onChange(false);
        btn.classList.remove('is-active');
      });
    }
    bindHoldButton(btnRise, function (v) { holdRise = v; });
    bindHoldButton(btnDive, function (v) { holdDive = v; });

    document.querySelectorAll('[data-spec]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        if (e && e.detail > 0) this.blur();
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

    var dialRafId = 0;
    Genome.DIAL_KEYS.forEach(function (key) {
      var inp = document.getElementById('rng-' + key);
      if (!inp) return;
      inp.addEventListener('input', function () {
        var vEl = document.getElementById('val-' + key);
        if (vEl) vEl.textContent = String(this.value);
        currentGenome.P[key] = Number(this.value) / 100;
        if (!dialRafId) {
          dialRafId = requestAnimationFrame(function () {
            dialRafId = 0;
            rebuildPlayer(currentGenome, true);
          });
        }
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

    var btnBurst = document.getElementById('btn-burst');
    if (btnBurst) btnBurst.addEventListener('click', triggerBurst);

    function triggerStudioAttack() {
      if (!playerCreature) return;
      if (currentPose === 'dead') {
        applyPoseState('swim');
      }
      threatTimer = Math.max(threatTimer, 1.1);
      burstTimer = Math.max(burstTimer, 0.45);
      playerCreature.triggerAttack(null, true, false);
    }

    var btnStrike = document.getElementById('btn-strike');
    if (btnStrike) btnStrike.addEventListener('click', function () { triggerStrike(); });
    if (btnAttackStudio) btnAttackStudio.addEventListener('click', triggerStudioAttack);
    if (btnAttackChip) btnAttackChip.addEventListener('click', triggerStudioAttack);

    function syncDisplayButtons() {
      [btnThreat, btnThreatStudio, btnThreatChip].forEach(function (b) {
        if (!b) return;
        b.classList.toggle('is-active', threatToggle);
        b.setAttribute('aria-pressed', threatToggle ? 'true' : 'false');
      });
      [btnCoax, btnCoaxStudio, btnCoaxChip].forEach(function (b) {
        if (!b) return;
        b.classList.toggle('is-active', coaxToggle);
        b.setAttribute('aria-pressed', coaxToggle ? 'true' : 'false');
      });
      stage.setAttribute('data-display', coaxToggle ? 'coax' : (threatToggle ? 'threat' : 'neutral'));
      if (typeof syncControlsHelpUI === 'function') syncControlsHelpUI();
    }

    function toggleThreat() {
      threatToggle = !threatToggle;
      if (threatToggle) coaxToggle = false;
      syncDisplayButtons();
    }
    if (btnThreat) btnThreat.addEventListener('click', toggleThreat);
    if (btnThreatStudio) btnThreatStudio.addEventListener('click', toggleThreat);
    if (btnThreatChip) btnThreatChip.addEventListener('click', toggleThreat);

    function toggleCoax() {
      coaxToggle = !coaxToggle;
      if (coaxToggle) threatToggle = false;
      syncDisplayButtons();
    }
    if (btnCoax) btnCoax.addEventListener('click', toggleCoax);
    if (btnCoaxStudio) btnCoaxStudio.addEventListener('click', toggleCoax);
    if (btnCoaxChip) btnCoaxChip.addEventListener('click', toggleCoax);

    if (btnCruise) {
      btnCruise.addEventListener('click', function () {
        setFreeRoam(!freeRoam);
      });
    }

    var ptrClick = { down: false, multi: false, x: 0, y: 0, t: 0, id: null };
    renderer.domElement.addEventListener('pointerdown', function (e) {
      if (playmode !== 'hunt' || currentPose === 'dead') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (ptrClick.down || activeCanvasPtrIds.length > 1) {
        ptrClick.multi = true;
        return;
      }
      ptrClick.down = true;
      ptrClick.multi = false;
      ptrClick.x = e.clientX;
      ptrClick.y = e.clientY;
      ptrClick.t = performance.now();
      ptrClick.id = e.pointerId;
    });
    renderer.domElement.addEventListener('pointerup', function (e) {
      var wasMulti = ptrClick.multi;
      var matched = ptrClick.down && e.pointerId === ptrClick.id;
      if (matched) ptrClick.down = false;
      if (activeCanvasPtrIds.length <= 1) ptrClick.multi = false;
      if (!matched || wasMulti) return;
      if (playmode !== 'hunt' || currentPose === 'dead') return;
      var moveD = Math.hypot(e.clientX - ptrClick.x, e.clientY - ptrClick.y);
      var durMs = performance.now() - ptrClick.t;
      var maxMove = e.pointerType === 'touch' ? 16 : 7;
      var maxMs = e.pointerType === 'touch' ? 450 : 340;
      if (moveD <= maxMove && durMs <= maxMs) {
        var rect = renderer.domElement.getBoundingClientRect();
        if (rect.width > 1 && rect.height > 1) {
          clickNdc.set(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1
          );
          clickRaycaster.setFromCamera(clickNdc, camera);
          triggerStrike({
            rayOrigin: clickRaycaster.ray.origin.clone(),
            rayDir: clickRaycaster.ray.direction.clone(),
            strictRay: freeRoam,
            ignoreIfMiss: freeRoam,
            suppressSideCam: freeRoam
          });
        }
      }
    });
    renderer.domElement.addEventListener('pointercancel', function () {
      ptrClick.down = false;
      ptrClick.multi = false;
    });

    function clearHeldKeys() {
      for (var k in keys) {
        if (Object.prototype.hasOwnProperty.call(keys, k)) keys[k] = false;
      }
      if (paneControls) {
        paneControls.querySelectorAll('[data-key-hold].is-active').forEach(function (b) {
          b.classList.remove('is-active');
        });
      }
      releaseStuckOrbitPointers();
    }
    global.addEventListener('blur', clearHeldKeys);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) clearHeldKeys();
    });
    global.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      var k = e.key.toLowerCase();
      keys[k] = true;
      var isRepeat = !!e.repeat;
      if (e.key === '?' && !isRepeat) {
        if (global.MapWindow && paneControls) {
          if (global.MapWindow.isOpen(paneControls)) global.MapWindow.closePane(paneControls);
          else global.MapWindow.openPane(paneControls, { opener: btnHelp, focus: true });
        } else if (paneControls) {
          paneControls.hidden = !paneControls.hidden;
        }
      } else if (k === '1' && !isRepeat) setSpectrum('vis');
      else if (k === '2' && !isRepeat) setSpectrum('ir');
      else if (k === '3' && !isRepeat) setSpectrum('mag');
      else if ((k === ' ' || k === 'f') && playmode === 'hunt' && !isRepeat) {
        e.preventDefault();
        triggerStrike({ suppressSideCam: freeRoam });
      } else if (e.key === 'Shift' && playmode === 'hunt' && !isRepeat) {
        triggerBurst();
      } else if (k === 'r' && !isRepeat) {
        setFreeRoam(!freeRoam);
      } else if (k === 'c' && !isRepeat) {
        toggleThreat();
      } else if (k === 'x' && !isRepeat) {
        toggleCoax();
      } else if (freeRoam && (k === 'w' || k === 'a' || k === 's' || k === 'd' ||
        k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright')) {
        setFreeRoam(false);
      }
    });
    global.addEventListener('keyup', function (e) {
      keys[e.key.toLowerCase()] = false;
    });

    function updateBackgroundAndLights() {
      if (!env) return;
      var isLight = document.body.classList.contains('light-mode');
      var baseVis = trueAmbient ? fogColorBioVis : (isLight ? fogColorLightVis : fogColorVis);
      var irW = shared.uIR.value;
      var magW = shared.uMag.value;
      var fv = Math.max(0, 1 - irW - magW);

      scene.background.copy(baseVis).lerp(fogColorIR, irW).lerp(fogColorMag, magW);
      scene.fog.color.copy(scene.background);
      scene.fog.density = (trueAmbient ? 0.0052 : 0.0078) * fv + 0.024 * irW + 0.013 * magW;

      var envDark = !!(trueAmbient && fv > 0.35);
      if (trueAmbient) {
        headlamp.intensity = 0;
        keyLight.intensity = 0.04 * (1 - fv);
        rimLight.intensity = 0.03 * (1 - fv);
        hemi.intensity = 0.015;
        portLight.intensity = 10.5 * fv;
        var playerGlow = coaxToggle ? 2.4 : (threatToggle ? 2.2 : (0.9 + shared.uPulse.value * 0.9));
        bioPlayerLight.intensity = playerGlow * fv;
      } else {
        headlamp.intensity = 48 * fv;
        keyLight.intensity = 2.0 * fv + 0.3 * (1 - fv);
        rimLight.intensity = 2.2 * fv + 0.2 * (1 - fv);
        hemi.intensity = 0.55 * fv + 0.12;
        portLight.intensity = 8.5 * fv;
        bioPlayerLight.intensity = 0;
      }

      if (envDark !== lastEnvDark) {
        lastEnvDark = envDark;
        var targetIbl = envDark ? 0.06 : 1.0;
        scene.traverse(function (obj) {
          if (obj.isMesh && obj.material) {
            if (Array.isArray(obj.material)) {
              for (var mIdx = 0; mIdx < obj.material.length; mIdx++) {
                if ('envMapIntensity' in obj.material[mIdx]) obj.material[mIdx].envMapIntensity = targetIbl;
              }
            } else if ('envMapIntensity' in obj.material) {
              obj.material.envMapIntensity = targetIbl;
            }
          }
        });
      }

      if (env.setTrueAmbient) env.setTrueAmbient(trueAmbient, fv);
      if (env.fieldMat.uniforms) {
        env.fieldMat.uniforms.uOpacity.value = (0.62 + 0.24 * shared.uPulse.value) * magW;
      }
      env.plumeMat.opacity = (trueAmbient ? 0.18 : 0.26) * fv + 0.72 * irW;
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

      currentAimTarget = playmode === 'hunt' ? findAimedTarget(20.0) : null;
      if (huntReticle) {
        huntReticle.hidden = playmode !== 'hunt' || freeRoam;
        huntReticle.classList.toggle('is-locked', !!currentAimTarget);
      }

      if (hudHunt) {
        hudHunt.textContent = playmode === 'creator'
          ? 'STUDIO BAY · #' + currentGenome.seed
          : (freeRoam
            ? 'CRUISE ' + roam.mode.toUpperCase() + ' · #' + currentGenome.seed
            : 'HUNT ' + String(waveCleared).padStart(2, '0') + '/' + String(QUARRY_COUNT).padStart(2, '0') + ' · W' + waveNumber);
      }
      if (hudScale && playerCreature && playerCreature.traits.axisLengthM) {
        hudScale.textContent = 'AXIAL ' + playerCreature.traits.axisLengthM.toFixed(2) + 'M · DIA ' + playerCreature.traits.totalDiameterM.toFixed(2) + 'M';
      }
      if (hudTrg) {
        if (currentAimTarget) {
          hudTrg.textContent = 'LOCK ' + currentAimTarget.label + ' · ' + Math.round(currentAimTarget.dist) + 'm';
          hudTrg.classList.add('is-locked');
        } else if (nearest) {
          var stTag = nearest.state === 'forage' ? (nearest.creature.traits.magFreq + 'Hz') : nearest.state.toUpperCase();
          hudTrg.textContent = 'TRG ' + Math.round(nearestDist) + 'm · ' + stTag;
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

    // Boot state will be populated via yielded frames so the braille spinner ticks smoothly
    function startWorldBoot() {
      yieldStage('SPAWNING FAUNA...', function () {
        env = buildEnvironment(THREE, scene, shared);
        yieldStage('GROWING SPECIMENS...', function () {
          rebuildPlayer(currentGenome, false);
          renderVault();
          spawnQuarryWave();
          setSpectrum('vis');
          setGameMode('creator');
          yieldStage('COMPILING SHADERS...', function () {
            renderer.compile(scene, camera);
            lastTime = performance.now();
            requestAnimationFrame(frame);
          });
        });
      });
    }

    var lastTime = performance.now();
    var simTime = 0;
    var fpsAccum = 0;
    var fpsFrames = 0;
    var smoothedFps = 60;
    var uiTimer = 0;
    var jetEmitAcc = 0;
    var firstRendered = false;

    function shortestAngleDelta(targetA, currentA) {
      var d = (targetA - currentA) % TWO_PI;
      if (d > Math.PI) d -= TWO_PI;
      if (d < -Math.PI) d += TWO_PI;
      return d;
    }

    function updateFreeRoam(dt, simTime) {
      roam.timer -= dt;
      if (roam.forageCooldown > 0) roam.forageCooldown = Math.max(0, roam.forageCooldown - dt);

      var walkClear = getPlayerFloorClearance(currentPose === 'upright' ? 'upright' : 'crawl');
      var floorYHere = env && env.sampleMaxFloor
        ? env.sampleMaxFloor(playerPos.x, playerPos.z, 2.4)
        : (env && env.getFloorHeight ? env.getFloorHeight(playerPos.x, playerPos.z) : FLOOR_Y);
      var goalFloorY = env && env.sampleMaxFloor
        ? env.sampleMaxFloor(roam.goal.x, roam.goal.z, 2.4)
        : (env && env.getFloorHeight ? env.getFloorHeight(roam.goal.x, roam.goal.z) : FLOOR_Y);
      if (roam.mode === 'walk') {
        roam.goal.y = goalFloorY + walkClear;
      }

      tmpVec.subVectors(roam.goal, playerPos);
      var goalDist = tmpVec.length();

      if (roam.timer <= 0 || ((roam.mode === 'walk' || roam.mode === 'swim') && goalDist < 3.6)) {
        var rRoll = Math.random();
        var nextM;
        if (roam.mode === 'walk') {
          nextM = rRoll < 0.34 ? 'threat' : (rRoll < 0.64 ? 'upright' : 'swim');
        } else if (roam.mode === 'swim') {
          nextM = rRoll < 0.42 ? 'walk' : (rRoll < 0.72 ? 'threat' : 'upright');
        } else if (roam.mode === 'threat') {
          nextM = rRoll < 0.55 ? 'swim' : 'walk';
        } else {
          nextM = rRoll < 0.45 ? 'walk' : (rRoll < 0.75 ? 'swim' : 'threat');
        }
        pickNextRoamGoal(nextM);
        tmpVec.subVectors(roam.goal, playerPos);
        goalDist = tmpVec.length();
      }

      // Opportunistic foraging: strike nearby jelly / worm / quarry occasionally while roaming
      if (roam.forageCooldown <= 0 && (!playerCreature || !playerCreature.isAttacking())) {
        var preyTarget = null;
        var preyBestD = 12.0;
        for (var qi = 0; qi < quarryPool.length; qi++) {
          var pq = quarryPool[qi];
          if (!pq.alive) continue;
          var pd = pq.pos.distanceTo(playerPos);
          if (pd < preyBestD) {
            preyBestD = pd;
            preyTarget = { kind: 'quarry', id: qi, pos: pq.pos, quarry: pq, label: pq.code, hitR: qHitR(pq), dist: pd };
          }
        }
        if (!preyTarget && env && env.forEachHitTarget) {
          env.forEachHitTarget(function (kind, idx, pos, hitR, label) {
            var jd = pos.distanceTo(playerPos);
            if (jd < Math.min(preyBestD, 9.5)) {
              preyBestD = jd;
              preyTarget = { kind: kind, id: idx, pos: pos, hitR: hitR, label: label, dist: jd };
            }
          });
        }
        if (preyTarget) {
          roam.forageCooldown = 14 + Math.random() * 10;
          engageStrikeTarget(preyTarget, true);
          return { thrust: 0.4, yawRate: 0, pitchRate: 0 };
        }
        roam.forageCooldown = 3.0;
      }

      if (roam.mode === 'threat') {
        threatTimer = Math.max(threatTimer, 0.35);
        // Face nearest rival xenolithodes if nearby, otherwise perform slow menacing sweep
        var nearRival = null;
        var nearRivalD = 26;
        for (var ti = 0; ti < quarryPool.length; ti++) {
          if (!quarryPool[ti].alive) continue;
          var rd = quarryPool[ti].pos.distanceTo(playerPos);
          if (rd < nearRivalD) { nearRivalD = rd; nearRival = quarryPool[ti]; }
        }
        var tYawRate = Math.sin(simTime * 0.9) * 0.35;
        if (nearRival) {
          tmpVec.subVectors(nearRival.pos, playerPos);
          tYawRate = Math.max(-1.0, Math.min(1.0, shortestAngleDelta(Math.atan2(tmpVec.x, tmpVec.z), playerYaw) * 1.4));
        }
        return { thrust: currentPose === 'swim' ? 0.18 : 0.08, yawRate: tYawRate, pitchRate: -playerPitch * 1.2 };
      }

      if (roam.mode === 'upright') {
        var slowTurn = Math.sin(simTime * 0.45) * 0.25;
        return { thrust: 0, yawRate: slowTurn, pitchRate: -playerPitch * 1.4 };
      }

      var targetYaw = Math.atan2(tmpVec.x, tmpVec.z) + Math.sin(simTime * 0.65) * 0.14;
      var yawErr = shortestAngleDelta(targetYaw, playerYaw);
      var hDist = Math.hypot(tmpVec.x, tmpVec.z) || 1;
      var desiredY = roam.mode === 'walk'
        ? (floorYHere + walkClear - playerPos.y) * 1.6
        : tmpVec.y;
      var targetPitch = Math.max(-0.68, Math.min(0.68, Math.atan2(desiredY, Math.max(4.0, hDist))));
      var pitchErr = targetPitch - playerPitch;

      return {
        thrust: roam.mode === 'walk' ? 0.56 : 0.72,
        yawRate: Math.max(-0.9, Math.min(0.9, yawErr * 1.15)),
        pitchRate: Math.max(-0.7, Math.min(0.7, pitchErr * 1.25))
      };
    }

    function qHitR(pq) {
      return pq.hitRadius || 1.1;
    }

    function tryMidLungeCapture() {
      var best = null;
      var bestScore = 999;
      eulerTmp.set(-playerPitch, playerYaw, 0, 'YXZ');
      fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();
      for (var i = 0; i < quarryPool.length; i++) {
        var q = quarryPool[i];
        if (!q.alive) continue;
        tmpVec.subVectors(q.pos, playerPos);
        var d = tmpVec.length();
        var maxR = (q.hitRadius || 1.1) + 2.4;
        if (d <= maxR) {
          var dot = d > 0.001 ? tmpVec.dot(fwdVec) / d : 1;
          if (dot >= 0.55) {
            var score = d * (1.25 - 0.25 * dot);
            if (score < bestScore) {
              bestScore = score;
              best = { kind: 'quarry', id: i, pos: q.pos, hitR: q.hitRadius, quarry: q, label: q.code, dist: d };
            }
          }
        }
      }
      if (!best && env && env.forEachHitTarget) {
        env.forEachHitTarget(function (kind, idx, pos, hitR, label) {
          tmpVec.subVectors(pos, playerPos);
          var d2 = tmpVec.length();
          if (d2 <= hitR + 2.4) {
            var dot2 = d2 > 0.001 ? tmpVec.dot(fwdVec) / d2 : 1;
            if (dot2 >= 0.55) {
              var score2 = d2 * (1.25 - 0.25 * dot2);
              if (score2 < bestScore) {
                bestScore = score2;
                best = { kind: kind, id: idx, pos: pos, hitR: hitR, label: label, dist: d2 };
              }
            }
          }
        });
      }
      if (best) {
        engageStrikeTarget(best, freeRoam);
      }
    }

    function frame(now) {
      requestAnimationFrame(frame);

      var rawDt = Math.max(0.001, (now - lastTime) * 0.001);
      var dt = Math.min(0.05, rawDt);
      lastTime = now;

      fpsAccum += rawDt;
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

      // Twin-pad, keyboard & Free Roam steering (only active in 'hunt' mode)
      var thrust = 0;
      var strafe = 0;
      var yawRate = 0;
      var pitchRate = 0;
      if (playmode === 'hunt' && currentPose !== 'dead') {
        var manualKeyInput = !!(keys['w'] || keys['arrowup'] || keys['s'] || keys['arrowdown'] ||
          keys['a'] || keys['arrowleft'] || keys['d'] || keys['arrowright'] || keys['e'] || keys['q']);
        var manualPadInput = Math.abs(joyX) > 0.12 || Math.abs(joyY) > 0.12 || holdRise || holdDive;

        if (freeRoam && (manualKeyInput || manualPadInput)) {
          setFreeRoam(false);
        }

        if (freeRoam) {
          var roamCmd = updateFreeRoam(dt, simTime);
          thrust = roamCmd.thrust;
          yawRate = roamCmd.yawRate;
          pitchRate = roamCmd.pitchRate;
        } else {
          if (keys['w'] || keys['arrowup']) thrust += 1;
          if (keys['s'] || keys['arrowdown']) thrust -= 0.7;
          if (keys['a'] || keys['arrowleft']) yawRate += 1;
          if (keys['d'] || keys['arrowright']) yawRate -= 1;
          if (keys['e']) pitchRate += 1;
          if (keys['q']) pitchRate -= 1;

          // Left joystick (#swim-pad): Y = forward/back swim, X = turn/strafe
          if (Math.abs(joyX) > 0.08) {
            strafe += joyX * 0.85;
            yawRate -= joyX * 0.65;
          }
          if (Math.abs(joyY) > 0.08) thrust += joyY * 1.15;

          // Right joystick (#look-pad): camera angle yaw + pitch
          if (Math.abs(lookX) > 0.05) yawRate -= lookX * 1.25;
          if (Math.abs(lookY) > 0.05) pitchRate += lookY * 1.15;

          if (holdRise) pitchRate += 1;
          if (holdDive) pitchRate -= 1;
        }

        if (burstTimer > 0) {
          burstTimer = Math.max(0, burstTimer - dt);
          thrust = Math.max(thrust, 2.0);
        }
        if (playerCreature && playerCreature.isAttacking()) {
          thrust = Math.max(thrust, playerCreature.getAttackPhase() === 'lunge' ? 2.4 : 0.35);
        }
        if (lungeCaptureTimer > 0) {
          lungeCaptureTimer = Math.max(0, lungeCaptureTimer - dt);
          tryMidLungeCapture();
        }
      } else {
        burstTimer = 0;
        lungeCaptureTimer = 0;
      }
      if (threatTimer > 0) threatTimer = Math.max(0, threatTimer - dt);
      if (coaxTimer > 0) coaxTimer = Math.max(0, coaxTimer - dt);

      if (playmode === 'hunt') {
        var manualTurn = Math.abs(yawRate) > 0.01 || Math.abs(pitchRate) > 0.01;
        var activeMove = manualTurn || Math.abs(thrust) > 0.08 || Math.abs(strafe) > 0.08;
        if (activeMove) orbitCoastTimer = 0;
        else if (orbitCoastTimer > 0) orbitCoastTimer = Math.max(0, orbitCoastTimer - dt);

        if (!freeRoam && (isOrbitDragging || orbitCoastTimer > 0) && !manualTurn) {
          camera.getWorldDirection(rayDir).normalize();
          if (Math.hypot(rayDir.x, rayDir.z) > 0.22) {
            playerYaw = Math.atan2(rayDir.x, rayDir.z);
          }
          var chaseTiltBias = Math.atan2(1.55 - HUNT_TARGET_Y, Math.max(4.2, huntPreferredDist));
          playerPitch = Math.max(-1.05, Math.min(1.05, Math.asin(Math.max(-1, Math.min(1, rayDir.y))) + chaseTiltBias));
        } else {
          playerYaw += yawRate * (freeRoam ? 1.55 : 2.15) * dt;
          playerPitch = Math.max(-1.05, Math.min(1.05, playerPitch + pitchRate * 1.5 * dt));
        }
        if (currentPose === 'crawl' || currentPose === 'upright') {
          if (Math.abs(pitchRate) < 0.01 && !isOrbitDragging) {
            playerPitch += (0 - playerPitch) * Math.min(1, dt * 5.0);
          }
          playerPitch = Math.max(-0.22, Math.min(0.28, playerPitch));
        }
        playerBank += (-(yawRate * 0.30 + strafe * 0.16) - playerBank) * Math.min(1, dt * 5);

        eulerTmp.set(-playerPitch, playerYaw, playerBank, 'YXZ');
        fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();
        rightVec.crossVectors(UPV, fwdVec).normalize();

        var accel = currentPose === 'crawl' || currentPose === 'upright' ? 12.0 : 23.0;
        playerVel.addScaledVector(fwdVec, accel * thrust * dt);
        if (Math.abs(strafe) > 0.01) {
          playerVel.addScaledVector(rightVec, -accel * 0.55 * strafe * dt);
        }
        playerVel.multiplyScalar(Math.exp(-2.8 * dt));

        prevPlayerPos.copy(playerPos);
        camDelta.copy(playerVel).multiplyScalar(dt);
        playerPos.add(camDelta);

        var floorClear = getPlayerFloorClearance(currentPose);
        if (currentPose === 'crawl' || currentPose === 'upright') {
          var groundY = sampleCreatureFloor(playerPos, playerYaw);
          var targetFloor = groundY + floorClear;
          if (playerPos.y < targetFloor) {
            playerPos.y = targetFloor;
            if (playerVel.y < 0) playerVel.y = 0;
          } else {
            playerPos.y += (targetFloor - playerPos.y) * Math.min(1, dt * 5.5);
          }
        }

        var r = playerPos.length();
        if (r > RIN - 14) {
          tmpVec.copy(playerPos).multiplyScalar(1 / r);
          playerPos.copy(tmpVec).multiplyScalar(RIN - 14);
          playerVel.addScaledVector(tmpVec, -20 * dt);
        }
        if (env && env.clampToDome) {
          env.clampToDome(playerPos, 9.5, floorClear);
        } else if (playerPos.y < FLOOR_Y + floorClear) {
          playerPos.y = FLOOR_Y + floorClear;
        }
        var footprintMinY = sampleCreatureFloor(playerPos, playerYaw) + floorClear;
        if (playerPos.y < footprintMinY) {
          playerPos.y = footprintMinY;
          if (playerVel.y < 0) playerVel.y = 0;
        }
        camDelta.subVectors(playerPos, prevPlayerPos);
        camera.position.add(camDelta);

        if (!freeRoam) {
          if (attackCam.timer > 0 && !isOrbitDragging) {
            attackCam.timer = Math.max(0, attackCam.timer - dt);
            var atkElapsed = attackCam.dur - attackCam.timer;
            var atkIn = Math.min(1, atkElapsed / 0.28);
            var atkOut = attackCam.timer < 0.45 ? (attackCam.timer / 0.45) : 1;
            var sideAlpha = atkIn * atkOut;
            tmpVec.copy(playerPos)
              .addScaledVector(rightVec, attackCam.side * 7.8)
              .addScaledVector(fwdVec, 1.35)
              .addScaledVector(UPV, 1.15);
            if (env && env.clampToDome) env.clampToDome(tmpVec, 5.2);
            camera.position.lerp(tmpVec, Math.min(1, dt * (7.5 * sideAlpha + 2.2)));
          } else if (!isOrbitDragging && orbitCoastTimer <= 0) {
            var curCamDist = huntPreferredDist;
            desiredCamOffset.copy(fwdVec).multiplyScalar(-curCamDist);
            desiredCamOffset.y += 1.55;
            tmpVec.copy(playerPos).add(desiredCamOffset);
            var followK = manualTurn ? Math.min(1, dt * 9.5) : Math.min(1, dt * 2.4);
            camera.position.lerp(tmpVec, followK);
          }
        } else {
          attackCam.timer = 0;
          if (Math.abs(lookX) > 0.05 || Math.abs(lookY) > 0.05) {
            camOffsetVec.subVectors(camera.position, playerPos);
            camOffsetVec.applyAxisAngle(UPV, -lookX * 1.6 * dt);
            rightVec.crossVectors(UPV, camOffsetVec).normalize();
            if (rightVec.lengthSq() > 0.001) {
              camOffsetVec.applyAxisAngle(rightVec, lookY * 1.1 * dt);
            }
            camera.position.copy(playerPos).add(camOffsetVec);
          }
        }
      } else {
        attackCam.timer = 0;
        playerVel.set(0, 0, 0);
        eulerTmp.set(-playerPitch, playerYaw, 0, 'YXZ');
      }

      if (attackCam.timer > 0 && playmode === 'hunt' && !isOrbitDragging && !freeRoam) {
        controls.target.copy(playerPos).addScaledVector(fwdVec, 1.5).addScaledVector(UPV, 0.35);
      } else if (playmode === 'creator') {
        controls.target.copy(playerPos).add(studioTargetOffset);
      } else {
        controls.target.set(
          playerPos.x,
          playerPos.y + (freeRoam ? 0.75 : HUNT_TARGET_Y),
          playerPos.z
        );
      }
      if (playmode === 'hunt') {
        var seabedAtTarget = env && env.sampleMaxFloor
          ? env.sampleMaxFloor(controls.target.x, controls.target.z, 4.0)
          : FLOOR_Y;
        var hAboveFloor = Math.max(0, controls.target.y - seabedAtTarget);
        var lowBlend = Math.min(1, hAboveFloor / 14);
        controls.maxPolarAngle = Math.PI * (0.56 + 0.36 * lowBlend);
      } else {
        controls.maxPolarAngle = Math.PI * 0.92;
      }
      controls.update();
      if (playmode === 'hunt' && env && env.clampToDome) {
        env.clampToDome(camera.position, 5.2, 2.6);
        var midX = (camera.position.x + playerPos.x) * 0.5;
        var midZ = (camera.position.z + playerPos.z) * 0.5;
        var q1X = camera.position.x * 0.75 + playerPos.x * 0.25;
        var q1Z = camera.position.z * 0.75 + playerPos.z * 0.25;
        var camSampleFn = env.sampleMaxFloor || env.getFloorHeight;
        if (camSampleFn) {
          var camFloor = camSampleFn(camera.position.x, camera.position.z, 2.8);
          var q1Floor = camSampleFn(q1X, q1Z, 2.2);
          var midFloor = camSampleFn(midX, midZ, 2.2);
          var lineFloor = Math.max(camFloor + 2.6, Math.max(q1Floor, midFloor) + 2.1);
          if (camera.position.y < lineFloor) {
            camera.position.y = lineFloor;
            env.clampToDome(camera.position, 5.2, 2.6);
            camera.lookAt(controls.target);
          }
        }
      }

      headlamp.position.copy(camera.position);
      headlamp.target.position.copy(playerPos);
      headlamp.target.updateMatrixWorld();
      bioPlayerLight.position.copy(playerPos);

      var camDist = camera.position.distanceTo(playerPos);
      var speed = playerVel.length();
      var threatAmt = threatToggle ? 1.0 : Math.min(1, threatTimer);
      var coaxAmt = coaxToggle ? 1.0 : Math.min(1, coaxTimer);
      var burstAmt = Math.min(1, burstTimer);

      if (playerCreature) {
        playerCreature.group.position.copy(playerPos);
        playerCreature.group.quaternion.setFromEuler(eulerTmp);
        var pPulse = playerCreature.update(dt, simTime, speed, yawRate, threatAmt, burstAmt, 0, camDist, true, coaxAmt);
        shared.uPulse.value = pPulse;
        if (studioScale && playmode === 'creator') {
          studioScale.syncPose(playerPos, playerCreature.group.quaternion);
        }

        if (!reducedMotion && playmode === 'hunt' && (burstAmt > 0.05 || speed > 3.0)) {
          jetEmitAcc += dt * (burstAmt > 0.05 ? 60 : 18);
          if (jetEmitAcc >= 1) {
            jetEmitAcc -= Math.floor(jetEmitAcc);
            var jc = playerCreature.getJetWorldPositions(jetEmitList);
            jetSystem.emit(jetEmitList, jc, burstAmt > 0.05 ? 5.5 : 2.2);
          }
        }
      }

      // Quarry AI: Threat, Coaxing, Stalking, Fleeing & Inter-specimen displays
      for (var qi = 0; qi < quarryPool.length; qi++) {
        var q = quarryPool[qi];
        if (!q.alive) continue;
        var toPlayer = tmpVec.subVectors(playerPos, q.pos);
        var distToPlayer = toPlayer.length();
        var tgtSpd = q.speedBase;

        if (playmode === 'hunt' && distToPlayer < 36 && (threatAmt > 0.35 || burstAmt > 0.25 || speed > 5.5)) {
          if (q.temperament === 'bold') {
            q.state = distToPlayer < 13 ? 'stalk' : 'threat';
            q.threat = Math.min(1, q.threat + dt * 2.6);
            q.coax = Math.max(0, q.coax - dt * 2.5);
            q.yaw = Math.atan2(toPlayer.x, toPlayer.z);
            tgtSpd = q.speedBase * (q.state === 'stalk' ? 1.45 : 0.72);
            if (distToPlayer < 4.4 && q.stateTimer <= 0) {
              q.stateTimer = 2.2;
              playerVel.addScaledVector(toPlayer.normalize(), 6.5);
            }
          } else {
            q.state = 'flee';
            q.threat = Math.min(1, q.threat + dt * 2.5);
            q.coax = Math.max(0, q.coax - dt * 2.5);
            q.yaw = Math.atan2(-toPlayer.x, -toPlayer.z);
            tgtSpd = q.speedBase * 1.85;
          }
        } else if (playmode === 'hunt' && coaxAmt > 0.35 && distToPlayer < 38) {
          q.state = 'coax';
          q.threat = Math.max(0, q.threat - dt * 2.2);
          var coaxGain = q.temperament === 'timid' ? 0.65 : 1.0;
          q.coax = Math.min(coaxGain, q.coax + dt * 1.9);
          var orbitAng = Math.atan2(toPlayer.x, toPlayer.z) + (distToPlayer < 9.5 ? Math.PI * 0.42 : 0);
          q.yaw = orbitAng;
          tgtSpd = distToPlayer < 7.5 ? 0.55 : q.speedBase * 0.72;
        } else {
          // Check neighboring xenolithodes for organic territorial threat / coax displays
          var rival = null;
          var rivalD = 15;
          for (var qj = 0; qj < quarryPool.length; qj++) {
            if (qj === qi || !quarryPool[qj].alive) continue;
            var nd = q.pos.distanceTo(quarryPool[qj].pos);
            if (nd < rivalD) { rivalD = nd; rival = quarryPool[qj]; }
          }
          if (rival && rivalD < 12) {
            if ((qi + rival.id) % 2 === 0) {
              q.state = 'threat';
              q.threat = Math.min(0.9, q.threat + dt * 1.4);
              q.coax = Math.max(0, q.coax - dt * 1.5);
            } else {
              q.state = 'coax';
              q.coax = Math.min(0.85, q.coax + dt * 1.3);
              q.threat = Math.max(0, q.threat - dt * 1.5);
            }
          } else {
            q.state = 'forage';
            q.threat = Math.max(0, q.threat - dt * 0.8);
            q.coax = Math.max(0, q.coax - dt * 0.9);
          }
          q.yaw += (q.turnBias + Math.sin(simTime * 0.4 + q.id) * 0.35) * dt;
        }

        if (q.stateTimer > 0) q.stateTimer = Math.max(0, q.stateTimer - dt);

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
        var qFloorMinY = (env && env.sampleMaxFloor ? env.sampleMaxFloor(q.pos.x, q.pos.z, 2.0) : FLOOR_Y) + Math.max(2.0, qHitR(q) + 0.8);
        if (q.pos.y < qFloorMinY) q.pos.y = qFloorMinY;

        q.creature.group.position.copy(q.pos);
        q.creature.group.lookAt(q.pos.x + q.vel.x, q.pos.y + q.vel.y, q.pos.z + q.vel.z);
        var qTurn = q.turnBias + Math.sin(simTime * 0.4 + q.id) * 0.35;
        q.creature.update(dt, simTime, q.vel.length(), qTurn, q.threat, q.state === 'flee' ? 0.6 : 0, 0, distToPlayer, distToPlayer < 48, q.coax);
      }

      // Update dying & torn-apart quarry specimens (seize -> violent wrench & split -> heteropoly blue bleed -> disintegrate)
      for (var di = dyingQuarries.length - 1; di >= 0; di--) {
        var dq = dyingQuarries[di];
        dq.deathTimer += dt;
        var dFrac = Math.min(1, dq.deathTimer / dq.deathDur);
        var holdDist = Math.max(dq.seizeOffset || 3.4, 3.4);
        if (dq.deathTimer < 1.75) {
          var wrench = dq.deathTimer >= 0.28 ? Math.sin(dq.deathTimer * 15.0) * 0.34 : 0;
          tmpVec.copy(playerPos)
            .addScaledVector(fwdVec, holdDist)
            .addScaledVector(rightVec, wrench);
          dq.pos.lerp(tmpVec, Math.min(1, dt * 8.5));
          if (dq.deathTimer >= 0.28 && dq.deathTimer - (dq.lastSpill || 0) >= 0.22 && debrisSystem) {
            dq.lastSpill = dq.deathTimer;
            debrisSystem.emit(dq.pos, 10, false);
          }
        } else {
          dq.pos.y -= dt * 0.48;
        }
        var dqFloorY = env && env.sampleMaxFloor
          ? env.sampleMaxFloor(dq.pos.x, dq.pos.z, 1.8)
          : (env && env.getFloorHeight ? env.getFloorHeight(dq.pos.x, dq.pos.z) : FLOOR_Y);
        if (dq.pos.y < dqFloorY + 1.15) dq.pos.y = dqFloorY + 1.15;
        if (dq.creature) {
          var tearP = dq.deathTimer >= 0.28 ? Math.min(1, (dq.deathTimer - 0.28) / 1.35) : 0;
          var lysP = dFrac > 0.56 ? Math.min(1, (dFrac - 0.56) / 0.44) : 0;
          if (dq.creature.setTorn) dq.creature.setTorn(tearP, simTime);
          dq.creature.setDissolve(lysP);
          dq.creature.group.position.copy(dq.pos);
          dq.creature.group.lookAt(
            dq.pos.x + rightVec.x * 2.4 + fwdVec.x * 0.45,
            dq.pos.y + Math.sin(dq.deathTimer * 6.5) * 0.55,
            dq.pos.z + rightVec.z * 2.4 + fwdVec.z * 0.45
          );
          dq.creature.update(dt, simTime, 0, 0, 0, 0, 0, 6, true, 0);
        }
        if (dq.deathTimer >= dq.deathDur) {
          if (dq.creature) {
            scene.remove(dq.creature.group);
            dq.creature.dispose();
            dq.creature = null;
          }
          dyingQuarries.splice(di, 1);
        }
      }

      var liveJaw = (playerCreature && playerCreature.getJawWorldPos)
        ? playerCreature.getJawWorldPos(jawWorldVec)
        : jawWorldVec.copy(playerPos).addScaledVector(fwdVec, 2.2);
      env.update(dt, simTime, liveJaw, rightVec, debrisSystem);
      jetSystem.update(dt);
      if (debrisSystem) debrisSystem.update(dt);
      strikeRing.update(dt);

      uiTimer += dt;
      if (uiTimer >= 0.15) {
        uiTimer = 0;
        updateHudReadouts(speed, smoothedFps);
      }

      renderer.render(scene, camera);
      if (!firstRendered) {
        firstRendered = true;
        var elapsedBoot = performance.now() - bootStart;
        var remainBoot = Math.max(0, 340 - elapsedBoot);
        if (remainBoot > 0) setTimeout(hideLoader, remainBoot);
        else hideLoader();
      }
    }

    startWorldBoot();

    global.XenoRockDebug = {
      setSpectrum: setSpectrum,
      getSpectrum: function () { return spectrum; },
      setTrueAmbient: function (on) {
        trueAmbient = !!on;
        syncAmbientUI();
        updateBackgroundAndLights();
      },
      getTrueAmbient: function () { return trueAmbient; },
      setGameMode: setGameMode,
      getGameMode: function () { return playmode; },
      setFreeRoam: setFreeRoam,
      triggerStrike: triggerStrike,
      triggerStudioAttack: triggerStudioAttack,
      frameStudioCamera: frameStudioCamera,
      getStudioScreenBounds: getStudioScreenBounds,
      resetCameraView: resetCameraView,
      isAttacking: function () { return playerCreature ? playerCreature.isAttacking() : false; },
      getAttackPhase: function () { return playerCreature ? playerCreature.getAttackPhase() : 'idle'; },
      teleportNearWall: function () {
        playerPos.set(0, 12, 145);
        camera.position.set(0, 14, 158);
        if (env && env.clampToDome) {
          env.clampToDome(playerPos, 9.5);
          env.clampToDome(camera.position, 5.2);
        }
        controls.target.copy(playerPos);
        controls.update();
        if (env && env.clampToDome) env.clampToDome(camera.position, 5.2);
      },
      aimAtNearestQuarry: function () {
        attackCam.timer = 0;
        var bestQ = null;
        var bestD = 9999;
        for (var i = 0; i < quarryPool.length; i++) {
          if (!quarryPool[i].alive) continue;
          var d = quarryPool[i].pos.distanceTo(playerPos);
          if (d < bestD) { bestD = d; bestQ = quarryPool[i]; }
        }
        if (!bestQ) return false;
        tmpVec.subVectors(bestQ.pos, playerPos);
        var dir = tmpVec.clone().normalize();
        playerPos.copy(bestQ.pos).addScaledVector(dir, -7.5);
        playerYaw = Math.atan2(dir.x, dir.z);
        playerPitch = Math.max(-1.05, Math.min(1.05, Math.asin(Math.max(-1, Math.min(1, dir.y)))));
        camera.position.copy(playerPos).addScaledVector(dir, -7.5);
        camera.position.y += 1.55;
        camera.lookAt(playerPos.x, playerPos.y + HUNT_TARGET_Y, playerPos.z);
        controls.target.set(playerPos.x, playerPos.y + HUNT_TARGET_Y, playerPos.z);
        controls.update();
        updateHudReadouts(0, smoothedFps || 60);
        return !!currentAimTarget;
      },
      captureNearest: function () {
        for (var i = 0; i < quarryPool.length; i++) {
          if (quarryPool[i].alive) {
            captureQuarry(quarryPool[i]);
            return true;
          }
        }
        return false;
      },
      aimAtNearestJelly: function () {
        attackCam.timer = 0;
        var bestPos = null;
        var bestD = 9999;
        if (env && env.forEachHitTarget) {
          env.forEachHitTarget(function (kind, idx, pos) {
            if (kind !== 'jelly') return;
            var d = pos.distanceTo(playerPos);
            if (d < bestD) { bestD = d; bestPos = pos.clone(); }
          });
        }
        if (!bestPos) return false;
        tmpVec.subVectors(bestPos, playerPos);
        var dir = tmpVec.clone().normalize();
        playerPos.copy(bestPos).addScaledVector(dir, -7.2);
        playerYaw = Math.atan2(dir.x, dir.z);
        playerPitch = Math.max(-1.05, Math.min(1.05, Math.asin(Math.max(-1, Math.min(1, dir.y)))));
        camera.position.copy(playerPos).addScaledVector(dir, -7.2);
        camera.position.y += 1.55;
        camera.lookAt(playerPos.x, playerPos.y + HUNT_TARGET_Y, playerPos.z);
        controls.target.set(playerPos.x, playerPos.y + HUNT_TARGET_Y, playerPos.z);
        controls.update();
        updateHudReadouts(0, smoothedFps || 60);
        return !!currentAimTarget && currentAimTarget.kind === 'jelly';
      },
      getCaptureState: function () {
        var jaw = (playerCreature && playerCreature.getJawWorldPos)
          ? playerCreature.getJawWorldPos(jawWorldVec)
          : playerPos;
        return env && env.getCaptureState ? env.getCaptureState(jaw) : {
          activeJellyDissolves: 0,
          activeWormDissolves: 0,
          activeDissolveCount: 0,
          maxDissolveUniform: 0,
          minJawDist: null
        };
      },
      getFloorMetrics: function () {
        var pFloor = sampleCreatureFloor(playerPos, playerYaw);
        var midX = (camera.position.x + playerPos.x) * 0.5;
        var midZ = (camera.position.z + playerPos.z) * 0.5;
        var cFloor = env && env.sampleMaxFloor ? env.sampleMaxFloor(camera.position.x, camera.position.z, 2.8) : FLOOR_Y;
        var mFloor = env && env.sampleMaxFloor ? env.sampleMaxFloor(midX, midZ, 2.2) : FLOOR_Y;
        var lineFloor = Math.max(cFloor + 2.6, mFloor + 2.1);
        return {
          playerY: playerPos.y,
          playerFloorY: pFloor,
          minPlayerClear: getPlayerFloorClearance(currentPose),
          cameraY: camera.position.y,
          camFloorY: cFloor,
          lineFloorY: lineFloor,
          speed: playerVel.length()
        };
      },
      getStats: function () {
        var qStates = { forage: 0, threat: 0, coax: 0, flee: 0, stalk: 0 };
        for (var i = 0; i < quarryPool.length; i++) {
          if (quarryPool[i].alive && qStates[quarryPool[i].state] !== undefined) {
            qStates[quarryPool[i].state] += 1;
          }
        }
        eulerTmp.set(-playerPitch, playerYaw, 0, 'YXZ');
        fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();
        rightVec.crossVectors(UPV, fwdVec).normalize();
        camOffsetVec.subVectors(camera.position, playerPos);
        var cDist = camOffsetVec.length();
        var sideDot = cDist > 0.001 ? Math.abs(camOffsetVec.clone().divideScalar(cDist).dot(rightVec)) : 0;
        return {
          playmode: playmode,
          freeRoam: freeRoam,
          roamMode: roam.mode,
          pose: currentPose,
          trueAmbient: trueAmbient,
          threatToggle: threatToggle,
          coaxToggle: coaxToggle,
          aimLocked: !!currentAimTarget,
          dyingCount: dyingQuarries.length,
          attackCamActive: attackCam.timer > 0,
          cameraDistFromCenter: camera.position.length(),
          cameraToPlayerDist: cDist,
          studioZoomDist: camera.position.distanceTo(controls.target),
          cameraSideDot: sideDot,
          controlsZoomEnabled: !!controls.enableZoom,
          controlsMaxDist: controls.maxDistance,
          isOrbitDragging: isOrbitDragging,
          quarryStates: qStates,
          tankRadius: RIN,
          outerIceRadius: ROUT,
          jelliesCount: env ? env.jelliesCount : 0,
          fieldLoopsCount: env ? env.fieldLoopsCount : 0,
          portholesCount: env ? env.portholesCount : 0,
          hunted: huntedTotal,
          wave: waveNumber,
          fps: smoothedFps,
          arch: playerCreature ? playerCreature.traits.arch : (currentGenome.P.arch || ''),
          nChambers: playerCreature ? playerCreature.traits.nChambers : 0,
          hitRadius: playerCreature ? playerCreature.traits.hitRadius : 0,
          axisLengthM: playerCreature ? playerCreature.traits.axisLengthM : 0,
          totalDiameterM: playerCreature ? playerCreature.traits.totalDiameterM : 0,
          studioScaleVisible: studioScale ? studioScale.isVisible() : false,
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

  function createDebrisBurst(THREE, scene, shared) {
    var MAXD = 320;
    var pos = new Float32Array(MAXD * 3);
    var vel = new Float32Array(MAXD * 3);
    var col = new Float32Array(MAXD * 3);
    var age = new Float32Array(MAXD).fill(99);
    var head = 0;

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('age', new THREE.BufferAttribute(age, 1));

    var mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      uniforms: { uIR: shared.uIR, uMag: shared.uMag },
      vertexShader: [
        'attribute float age;varying float vA;varying vec3 vC;',
        'void main(){vA=age;vC=color;vec4 mv=modelViewMatrix*vec4(position,1.0);gl_Position=projectionMatrix*mv;',
        'gl_PointSize=age>2.6?0.0:(22.0+18.0*sin(min(1.0,age)*3.14159))/max(1.0,-mv.z);}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uIR;uniform float uMag;varying float vA;varying vec3 vC;',
        'void main(){if(vA>2.6)discard;float d=length(gl_PointCoord-0.5);if(d>0.5)discard;',
        'float a=smoothstep(0.5,0.12,d)*(1.0-vA/2.6)*0.86;',
        'vec3 c=mix(vC,vec3(1.0,0.6,0.2),uIR*0.7);c=mix(c,vec3(0.3,0.95,1.0),uMag*0.7);',
        'gl_FragColor=vec4(c,a);}'
      ].join('\n')
    });

    var pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    scene.add(pts);

    return {
      emit: function (origin, count, isJelly) {
        for (var i = 0; i < count; i++) {
          var idx = head;
          head = (head + 1) % MAXD;
          age[idx] = Math.random() * 0.08;
          pos[idx * 3] = origin.x + (Math.random() - 0.5) * 0.45;
          pos[idx * 3 + 1] = origin.y + (Math.random() - 0.5) * 0.45;
          pos[idx * 3 + 2] = origin.z + (Math.random() - 0.5) * 0.45;
          var spd = 1.4 + Math.random() * 3.2;
          var th = Math.random() * TWO_PI;
          var ph = Math.acos(2 * Math.random() - 1);
          vel[idx * 3] = Math.sin(ph) * Math.cos(th) * spd;
          vel[idx * 3 + 1] = Math.cos(ph) * spd * 0.8 + 0.15;
          vel[idx * 3 + 2] = Math.sin(ph) * Math.sin(th) * spd;
          if (isJelly) {
            col[idx * 3] = 0.86; col[idx * 3 + 1] = 0.72; col[idx * 3 + 2] = 0.24;
          } else if (i % 3 === 0) {
            // Clotted matte ferro-plasma charcoal-grey chunk
            col[idx * 3] = 0.26; col[idx * 3 + 1] = 0.27; col[idx * 3 + 2] = 0.29;
          } else {
            // Reduced heteropoly molybdenum blue muscle bleed
            col[idx * 3] = 0.09; col[idx * 3 + 1] = 0.34; col[idx * 3 + 2] = 0.92;
          }
        }
        geo.attributes.position.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
        geo.attributes.age.needsUpdate = true;
      },
      update: function (dt) {
        var dirty = false;
        for (var i = 0; i < MAXD; i++) {
          if (age[i] > 2.6) continue;
          dirty = true;
          age[i] += dt;
          var k = i * 3;
          vel[k] *= Math.exp(-1.9 * dt);
          vel[k + 1] = vel[k + 1] * Math.exp(-1.9 * dt) - 0.18 * dt;
          vel[k + 2] *= Math.exp(-1.9 * dt);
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

  function createStudioScaleHelper(THREE, scene) {
    var root = new THREE.Group();
    root.visible = false;
    scene.add(root);

    function makeBadgeSprite(text, accentHex, bgRgba) {
      var canvas = document.createElement('canvas');
      canvas.width = 280;
      canvas.height = 68;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = bgRgba || 'rgba(4, 12, 24, 0.86)';
      ctx.fillRect(2, 2, 276, 64);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 3;
      ctx.strokeRect(3, 3, 274, 62);
      ctx.fillStyle = accentHex;
      ctx.font = 'bold 26px "Share Tech Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 140, 35);
      var tex = new THREE.CanvasTexture(canvas);
      var mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
      var spr = new THREE.Sprite(mat);
      spr.scale.set(1.15, 0.28, 1);
      spr.renderOrder = 12;
      return spr;
    }

    var axisMat = new THREE.LineBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.92, depthTest: false });
    var diaMat = new THREE.LineBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.88, depthTest: false });
    var gridMat = new THREE.LineBasicMaterial({ color: 0x1e6078, transparent: true, opacity: 0.48, depthWrite: false });

    var axisLines = null;
    var diaLines = null;
    var axisSprite = null;
    var diaSprite = null;

    function clearCurrent() {
      while (root.children.length) {
        var ch = root.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material && ch.material.map) {
          ch.material.map.dispose();
          ch.material.dispose();
        }
      }
      axisLines = null;
      diaLines = null;
      axisSprite = null;
      diaSprite = null;
    }

    function updateFromTraits(traits) {
      clearCurrent();
      if (!traits || !traits.boundsOuter) return;
      var b = traits.boundsOuter;
      var z0 = b.zMin;
      var z1 = b.zMax;
      var axLen = Math.max(0.2, traits.axisLengthM || (z1 - z0));
      var dia = Math.max(0.2, traits.totalDiameterM || Math.max(b.yMax - b.yMin, b.xMax - b.xMin));
      var rad = dia * 0.5;
      var yBase = b.yMin - 0.24;
      var xRail = b.xMin - 0.38;

      // 1. Cyan Axial Caliper along Z (tail -> snout, camera-left clear of right drawer) with 0.5m / 1.0m graduation ticks
      var axPts = [
        xRail, yBase, z0, xRail, yBase, z1,
        xRail - 0.14, yBase, z0, xRail + 0.22, yBase, z0,
        xRail - 0.14, yBase, z1, xRail + 0.22, yBase, z1,
        0, yBase, z0, xRail, yBase, z0,
        0, yBase, z1, xRail, yBase, z1
      ];
      var tickStep = 0.5;
      var steps = Math.floor(axLen / tickStep);
      for (var s = 1; s <= steps; s++) {
        var tz = z0 + s * tickStep;
        if (tz >= z1 - 0.08) break;
        var major = s % 2 === 0;
        var tW = major ? 0.15 : 0.075;
        axPts.push(xRail, yBase, tz, xRail - tW, yBase + tW * 0.35, tz);
      }
      var axGeo = new THREE.BufferGeometry();
      axGeo.setAttribute('position', new THREE.Float32BufferAttribute(axPts, 3));
      axisLines = new THREE.LineSegments(axGeo, axisMat);
      axisLines.renderOrder = 10;
      root.add(axisLines);

      // 2. Amber Total Diameter Ring + Vertical & Lateral Calipers at mid-body
      var zMid = (z0 + z1) * 0.5;
      var diaPts = [
        -rad, b.yMax + 0.24, zMid, rad, b.yMax + 0.24, zMid,
        -rad, b.yMax + 0.12, zMid, -rad, b.yMax + 0.34, zMid,
        rad, b.yMax + 0.12, zMid, rad, b.yMax + 0.34, zMid,
        b.xMin - 0.32, b.yMin, zMid, b.xMin - 0.32, b.yMin + dia, zMid,
        b.xMin - 0.42, b.yMin, zMid, b.xMin - 0.18, b.yMin, zMid,
        b.xMin - 0.42, b.yMin + dia, zMid, b.xMin - 0.18, b.yMin + dia, zMid
      ];
      var ringSegs = 48;
      var yCtr = (b.yMin + b.yMax) * 0.5;
      for (var ri = 0; ri < ringSegs; ri++) {
        var a0 = (ri / ringSegs) * TWO_PI;
        var a1 = ((ri + 1) / ringSegs) * TWO_PI;
        if (ri % 2 === 0) {
          diaPts.push(
            Math.cos(a0) * rad, yCtr + Math.sin(a0) * rad, zMid,
            Math.cos(a1) * rad, yCtr + Math.sin(a1) * rad, zMid
          );
        }
      }
      var diaGeo = new THREE.BufferGeometry();
      diaGeo.setAttribute('position', new THREE.Float32BufferAttribute(diaPts, 3));
      diaLines = new THREE.LineSegments(diaGeo, diaMat);
      diaLines.renderOrder = 10;
      root.add(diaLines);

      // 3. Subtle 1m Reference Floor Cage Grid under specimen
      var gHalf = Math.ceil(Math.max(axLen, dia) * 0.65);
      var gridPts = [];
      for (var gx = -gHalf; gx <= gHalf; gx += 1) {
        gridPts.push(gx, yBase - 0.04, zMid - gHalf, gx, yBase - 0.04, zMid + gHalf);
        gridPts.push(-gHalf, yBase - 0.04, zMid + gx, gHalf, yBase - 0.04, zMid + gx);
      }
      var gGeo = new THREE.BufferGeometry();
      gGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPts, 3));
      var gMesh = new THREE.LineSegments(gGeo, gridMat);
      root.add(gMesh);

      axisSprite = makeBadgeSprite('AXIAL ' + axLen.toFixed(2) + ' m', '#00ffff', 'rgba(2, 10, 22, 0.88)');
      axisSprite.position.set(xRail - 0.45, yBase + 0.18, zMid);
      root.add(axisSprite);

      diaSprite = makeBadgeSprite('DIA ' + dia.toFixed(2) + ' m', '#ffb347', 'rgba(18, 10, 4, 0.88)');
      diaSprite.position.set(-rad * 0.18, b.yMax + 0.52, zMid);
      root.add(diaSprite);
    }

    return {
      updateFromTraits: updateFromTraits,
      syncPose: function (pos, quat) {
        root.position.copy(pos);
        if (quat) root.quaternion.copy(quat);
      },
      setVisible: function (vis) {
        root.visible = !!vis;
      },
      isVisible: function () {
        return root.visible;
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

    // 2. Sculpted Sulfur / Greigite Seabed Floor (152m basin, radially subdivided to match floorHeight)
    function floorHeight(x, z) {
      var hr = Math.hypot(x, z);
      return FLOOR_Y + Math.sin(x * 0.05) * Math.cos(z * 0.055) * 2.4 +
        Math.cos(x * 0.13 + z * 0.11) * 0.95 + Math.max(0, hr - 84) * 0.18;
    }
    var FLOOR_RINGS = 44;
    var FLOOR_SEGS = 64;
    var FLOOR_RAD = 152;
    var fPosArr = [0, floorHeight(0, 0), 0];
    var fUvArr = [0.5, 0.5];
    var fIdxArr = [];
    for (var fri = 1; fri <= FLOOR_RINGS; fri++) {
      var fr = (fri / FLOOR_RINGS) * FLOOR_RAD;
      for (var fsi = 0; fsi < FLOOR_SEGS; fsi++) {
        var fa = (fsi / FLOOR_SEGS) * TWO_PI;
        var fx = Math.cos(fa) * fr;
        var fz = Math.sin(fa) * fr;
        fPosArr.push(fx, floorHeight(fx, fz), fz);
        fUvArr.push(0.5 + (fx / (FLOOR_RAD * 2)), 0.5 + (fz / (FLOOR_RAD * 2)));
      }
    }
    for (var fs0 = 0; fs0 < FLOOR_SEGS; fs0++) {
      var fs1 = (fs0 + 1) % FLOOR_SEGS;
      fIdxArr.push(0, 1 + fs1, 1 + fs0);
    }
    for (var r0i = 1; r0i < FLOOR_RINGS; r0i++) {
      var row0 = 1 + (r0i - 1) * FLOOR_SEGS;
      var row1 = 1 + r0i * FLOOR_SEGS;
      for (var sj = 0; sj < FLOOR_SEGS; sj++) {
        var sj1 = (sj + 1) % FLOOR_SEGS;
        var p00 = row0 + sj;
        var p01 = row0 + sj1;
        var p10 = row1 + sj;
        var p11 = row1 + sj1;
        fIdxArr.push(p00, p11, p01);
        fIdxArr.push(p00, p10, p11);
      }
    }
    var floorGeo = new THREE.BufferGeometry();
    floorGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPosArr, 3));
    floorGeo.setAttribute('uv', new THREE.Float32BufferAttribute(fUvArr, 2));
    floorGeo.setIndex(fIdxArr);
    floorGeo.computeVertexNormals();
    var floorMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x161813,
      roughness: 0.94,
      metalness: 0.15,
      flatShading: true,
      side: THREE.DoubleSide
    }), shared, { heat: 0.17, mag: 0.14, isShell: true });
    scene.add(new THREE.Mesh(floorGeo, floorMat));

    function sampleMaxFloor(x, z, radius) {
      var rad = radius || 2.4;
      var maxY = floorHeight(x, z);
      for (var si = 0; si < 8; si++) {
        var ang = (si / 8) * TWO_PI;
        var cx = Math.cos(ang);
        var cz = Math.sin(ang);
        var h1 = floorHeight(x + cx * rad, z + cz * rad);
        var h2 = floorHeight(x + cx * rad * 0.5, z + cz * rad * 0.5);
        if (h1 > maxY) maxY = h1;
        if (h2 > maxY) maxY = h2;
      }
      return maxY;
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
    var ventLights = [];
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
      var vTopY = vy + 16.5 * vScale;
      vents.push({ x: vx, y: vTopY, z: vz });

      if (v < 3) {
        var vL = new THREE.PointLight(0xff6b1a, 2.2, 76, 1.3);
        vL.position.set(vx, vTopY + 2.5, vz);
        scene.add(vL);
        ventLights.push(vL);
      }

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

    // 4. GPU-Swaying Sulfur Kelp Ribbons (0.35-0.95m amber ribbons with S8 nodes) + Vent Tubeworms (1.5-4.0m)
    var kelpCount = 2000;
    var kelpGeo = new THREE.PlaneGeometry(0.11, 0.72, 1, 6);
    kelpGeo.translate(0, 0.36, 0);
    var kpAttr = kelpGeo.attributes.position;
    for (var kpi = 0; kpi < kpAttr.count; kpi++) {
      var ky = kpAttr.getY(kpi);
      var kFrac = ky / 0.72;
      kpAttr.setZ(kpi, Math.sin(kFrac * Math.PI * 3.0) * 0.045);
      kpAttr.setX(kpi, kpAttr.getX(kpi) * (1.0 - 0.55 * kFrac) * (1.0 + 0.25 * Math.sin(kFrac * Math.PI * 5.0)));
    }
    kelpGeo.computeVertexNormals();
    var kelpAK = new Float32Array(kelpCount * 3);
    kelpGeo.setAttribute('aK', new THREE.InstancedBufferAttribute(kelpAK, 3));

    var kelpMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0xb06e1e,
      emissive: 0x1a0c02,
      roughness: 0.62,
      side: THREE.DoubleSide
    }), shared, { heat: 0.24, mag: 0.18, isKelp: true, kelpH: 0.72 });
    var origKelpCompile = kelpMat.onBeforeCompile;
    kelpMat.onBeforeCompile = function (sh) {
      origKelpCompile(sh);
      sh.vertexShader = 'uniform float uTime;\nattribute vec3 aK;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nfloat hFrac=clamp(position.y/0.72,0.0,1.0);\nvec3 iPos=vec3(0.0);\n#ifdef USE_INSTANCING\niPos=vec3(instanceMatrix[3][0],instanceMatrix[3][1],instanceMatrix[3][2]);\n#endif\ntransformed.x+=sin(uTime*aK.y+aK.x+iPos.x*0.14+hFrac*3.2)*hFrac*aK.z*0.24;\ntransformed.z+=cos(uTime*aK.y*0.85+aK.x+iPos.z*0.14+hFrac*2.6)*hFrac*aK.z*0.2;\n'
      );
    };
    kelpMat.customProgramCacheKey = function () { return 'xr_w5_sulfur_kelp'; };
    var kelpMesh = new THREE.InstancedMesh(kelpGeo, kelpMat, kelpCount);
    var kd = new THREE.Object3D();
    for (var ki = 0; ki < kelpCount; ki++) {
      var ka = rng() * TWO_PI;
      var kr = 6 + Math.sqrt(rng()) * 118;
      var kx = Math.cos(ka) * kr;
      var kz = Math.sin(ka) * kr;
      kd.position.set(kx, floorHeight(kx, kz) - 0.08, kz);
      kd.rotation.set(0, rng() * TWO_PI, 0);
      var ks = 0.55 + rng() * 0.85;
      kd.scale.set(ks, ks * (0.75 + rng() * 0.7), ks);
      kd.updateMatrix();
      kelpMesh.setMatrixAt(ki, kd.matrix);
      kelpAK[ki * 3] = rng() * TWO_PI;
      kelpAK[ki * 3 + 1] = 1.15 + rng() * 0.85;
      kelpAK[ki * 3 + 2] = 0.75 + rng() * 0.9;
    }
    scene.add(kelpMesh);

    // Vent-clustered chitinous hydrothermal tubeworm colonies (1.5-4.0m stalks with amber plumes)
    var tubeCount = 420;
    var tubeGeo = new THREE.CylinderGeometry(0.028, 0.082, 2.4, 5, 5);
    tubeGeo.translate(0, 1.2, 0);
    tubeGeo.computeVertexNormals();
    var tubeAK = new Float32Array(tubeCount * 3);
    tubeGeo.setAttribute('aK', new THREE.InstancedBufferAttribute(tubeAK, 3));
    var tubeMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x73491c,
      emissive: 0x160a02,
      roughness: 0.72
    }), shared, { heat: 0.34, mag: 0.22, isKelp: true, kelpH: 2.4 });
    var origTubeCompile = tubeMat.onBeforeCompile;
    tubeMat.onBeforeCompile = function (sh) {
      origTubeCompile(sh);
      sh.vertexShader = 'uniform float uTime;\nattribute vec3 aK;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nfloat hFrac=clamp(position.y/2.4,0.0,1.0);\ntransformed.x+=sin(uTime*aK.y+aK.x+hFrac*2.2)*hFrac*aK.z*0.32;\ntransformed.z+=cos(uTime*aK.y*0.8+aK.x+hFrac*2.0)*hFrac*aK.z*0.28;\n'
      );
    };
    tubeMat.customProgramCacheKey = function () { return 'xr_w5_tubeworms'; };
    var tubeMesh = new THREE.InstancedMesh(tubeGeo, tubeMat, tubeCount);
    for (var tbi = 0; tbi < tubeCount; tbi++) {
      var tvA = vents[tbi % vents.length];
      var tba = rng() * TWO_PI;
      var tbr = 3.8 + rng() * 7.5;
      var tbx = tvA.x + Math.cos(tba) * tbr;
      var tbz = tvA.z + Math.sin(tba) * tbr;
      kd.position.set(tbx, floorHeight(tbx, tbz) - 0.18, tbz);
      kd.rotation.set(Math.sin(tba) * 0.14, rng() * TWO_PI, -Math.cos(tba) * 0.14);
      var tbs = 0.65 + rng() * 0.95;
      kd.scale.set(tbs, tbs * (0.7 + rng() * 0.85), tbs);
      kd.updateMatrix();
      tubeMesh.setMatrixAt(tbi, kd.matrix);
      tubeAK[tbi * 3] = rng() * TWO_PI;
      tubeAK[tbi * 3 + 1] = 0.9 + rng() * 0.7;
      tubeAK[tbi * 3 + 2] = 0.6 + rng() * 0.7;
    }
    scene.add(tubeMesh);

    // 5. Delicate Recursive Spiral Thiosulfate Crystal Twigs (0.4-1.3m crystalline frost clusters)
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
        var ba = (b / 3) * TWO_PI + depth * 0.72;
        var bDir = dir.clone()
          .addScaledVector(t1, Math.cos(ba) * 0.64)
          .addScaledVector(t2, Math.sin(ba) * 0.64)
          .normalize();
        addTwigBranch(tip, bDir, len * 0.64, rad * 0.64, depth - 1);
      }
    }
    addTwigBranch(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), 0.78, 0.052, 3);
    var cryGeo = mergeStaticGeometries(THREE, twigParts);
    var cryMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x5c8fa6,
      emissive: 0x0b1c28,
      roughness: 0.16,
      metalness: 0.52,
      flatShading: true
    }), shared, { heat: 0.12, mag: 0.34 });
    var cryCount = 220;
    var cryMesh = new THREE.InstancedMesh(cryGeo, cryMat, cryCount);
    for (var ci = 0; ci < cryCount; ci++) {
      var vAnchor = vents[ci % vents.length];
      var ca = (ci / cryCount) * TWO_PI * 5.0 + rng() * 0.4;
      var cr = 6.2 + (ci % 10) * 1.45 + rng() * 2.8;
      var cx = vAnchor.x + Math.cos(ca) * cr;
      var cz = vAnchor.z + Math.sin(ca) * cr;
      kd.position.set(cx, floorHeight(cx, cz) - 0.12, cz);
      kd.rotation.set(Math.sin(ca) * 0.34, ca, -Math.cos(ca) * 0.34);
      var cs = 0.55 + rng() * 0.95;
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
        scale: 1.05 + rng() * 0.7,
        eatenTimer: 0
      });
    }

    // 7. 10 Intertwined 3-Strand Plasma Tendrils + Oblong Ferrofluid Beads + FULL 7x4 Propagating B-Field Loops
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

    var fieldMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: shared.uTime,
        uPulse: shared.uPulse,
        uOpacity: { value: 0 }
      },
      vertexShader: [
        'attribute vec3 aLoop;', // (arcU 0..1, shellK, phaseSeed)
        'attribute vec3 aRadial;',
        'uniform float uTime;',
        'uniform float uPulse;',
        'varying float vArc;',
        'varying float vShell;',
        'varying float vWave;',
        'void main(){',
        '  vArc = aLoop.x;',
        '  vShell = aLoop.y;',
        '  float omega = 0.85 + vShell * 0.14;',
        '  float kPhase = uTime * omega - vShell * 0.9 - vArc * 6.2831853 + aLoop.z;',
        '  float alfven = sin(kPhase) * (0.18 + 0.12 * vShell + 0.08 * uPulse) * abs(sin(vArc * 3.14159265));',
        '  vec3 displaced = position + aRadial * alfven;',
        '  vWave = 0.5 + 0.5 * sin(uTime * 1.15 - vShell * 0.95 - vArc * 6.2831853 + aLoop.z * 0.5);',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uOpacity;',
        'varying float vArc;',
        'varying float vShell;',
        'varying float vWave;',
        'void main(){',
        '  float skin = exp(-vShell * 0.24);',
        '  float packet = 0.36 + 0.64 * vWave;',
        '  vec3 col = mix(vec3(0.08, 0.54, 0.94), vec3(0.76, 0.98, 1.0), packet);',
        '  gl_FragColor = vec4(col, uOpacity * skin * (0.42 + 0.58 * packet));',
        '}'
      ].join('\n')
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

      // 7 concentric flux shells x 4 lateral azimuthal offsets per tendril with propagating Alfvén wave attributes
      var topY = baseY + tendrilH;
      var midY = (baseY + topY) * 0.5;
      var halfH = tendrilH * 0.5;
      var radDirX = Math.cos(ta);
      var radDirZ = Math.sin(ta);
      var tanDirX = -Math.sin(ta);
      var tanDirZ = Math.cos(ta);

      for (var sk = 0; sk < SHELL_KS.length; sk++) {
        var shellK = SHELL_KS[sk];
        var kShell = shellK * 4.2;
        for (var lo = 0; lo < LAT_OFFS.length; lo++) {
          var lat = LAT_OFFS[lo] * 4.4;
          var fPts = [];
          var fLoop = [];
          var fRad = [];
          for (var s = 0; s <= 32; s++) {
            var arcU = s / 32;
            var th = arcU * TWO_PI;
            var sinT = Math.sin(th);
            var cosT = Math.cos(th);
            var rx = kShell * sinT;
            var ox = rx * radDirX + lat * sinT * tanDirX;
            var oz = rx * radDirZ + lat * sinT * tanDirZ;
            var oy = halfH * cosT * (1.0 + 0.08 * shellK);
            fPts.push(tx + ox, midY + oy, tz + oz);
            fLoop.push(arcU, shellK, ti * 0.7 + lo * 0.45);
            var rLen = Math.hypot(ox, oz) || 1;
            fRad.push(ox / rLen, 0.25 * cosT, oz / rLen);
          }
          var fg = new THREE.BufferGeometry();
          fg.setAttribute('position', new THREE.Float32BufferAttribute(fPts, 3));
          fg.setAttribute('aLoop', new THREE.Float32BufferAttribute(fLoop, 3));
          fg.setAttribute('aRadial', new THREE.Float32BufferAttribute(fRad, 3));
          scene.add(new THREE.Line(fg, fieldMat));
          fieldLoopsCount += 1;
        }
      }
    }
    beadMesh.instanceMatrix.needsUpdate = true;
    scene.add(beadMesh);

    // 8. 520 Instanced Sulfur Jellies (Exact 4 Voronoi Trabecular Radiolarian Orders)
    var JEL_N = 520;
    var ORDER_COUNTS = [198, 140, 104, 78]; // 38% / 27% / 20% / 15%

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
      radOrders.push({ shell: shMesh, spk: spkMesh, shellGeo: og.shellGeo, spkGeo: og.spkGeo, spec: os, count: cnt });
    }

    var rGelGeo = new THREE.SphereGeometry(0.4, 14, 10);
    var gutGeo = new THREE.IcosahedronGeometry(0.17, 1);
    var rGelMesh = new THREE.InstancedMesh(rGelGeo, rGelMat, JEL_N);
    var gutMesh = new THREE.InstancedMesh(gutGeo, gutMat, JEL_N);
    scene.add(rGelMesh);
    scene.add(gutMesh);

    var jellyProxies = [];
    function getFreeJellyProxy() {
      for (var pi = 0; pi < jellyProxies.length; pi++) {
        if (!jellyProxies[pi].active) return jellyProxies[pi];
      }
      if (jellyProxies.length >= 4) {
        var oldest = jellyProxies[0];
        for (var pj = 1; pj < jellyProxies.length; pj++) {
          if (jellyProxies[pj].age > oldest.age) oldest = jellyProxies[pj];
        }
        return oldest;
      }
      var slotIdx = jellyProxies.length;
      var uDiss = { value: 0 };
      var dRadMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
        color: 0xcfc49a, emissive: 0x100d07, roughness: 0.30, metalness: 0.22, side: THREE.DoubleSide
      }), shared, { heat: 0.32, mag: 0.24, isJelly: true, isVoronoi: true, poreScale: 4.2, dissolveUniform: uDiss, cacheTag: 'jd' + slotIdx });
      var dSpkMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
        color: 0xcfc18a, emissive: 0x0c0a04, roughness: 0.24, metalness: 0.32, side: THREE.DoubleSide
      }), shared, { heat: 0.26, mag: 0.32, isJelly: true, dissolveUniform: uDiss, cacheTag: 'js' + slotIdx });
      var dGelMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
        color: 0xd9cc7a, emissive: 0x38320a, roughness: 0.22, transparent: true, opacity: 0.42, depthWrite: false
      }), shared, { heat: 0.46, mag: 0.28, isJelly: true, dissolveUniform: uDiss, cacheTag: 'jg' + slotIdx });
      var dGutMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
        color: 0x9a3d0c, emissive: 0x451604, roughness: 0.38
      }), shared, { heat: 0.56, mag: 0.36, isJelly: true, dissolveUniform: uDiss, cacheTag: 'jc' + slotIdx });

      var grp = new THREE.Group();
      grp.visible = false;
      var shM = new THREE.Mesh(radOrders[0].shellGeo, dRadMat);
      var spM = new THREE.Mesh(radOrders[0].spkGeo, dSpkMat);
      var geM = new THREE.Mesh(rGelGeo, dGelMat);
      var guM = new THREE.Mesh(gutGeo, dGutMat);
      grp.add(shM);
      grp.add(spM);
      grp.add(geM);
      grp.add(guM);
      scene.add(grp);

      var slot = {
        active: false,
        kind: 'jelly',
        group: grp,
        shellMesh: shM,
        spkMesh: spM,
        gelMesh: geM,
        gutMesh: guM,
        gelMat: dGelMat,
        uDissolve: uDiss,
        pos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        baseScale: 1,
        gelScale: [1, 1, 1],
        age: 0,
        dur: 2.55,
        lastSpill: 0,
        jawTarget: new THREE.Vector3()
      };
      jellyProxies.push(slot);
      return slot;
    }

    var wormProxies = [];
    function getFreeWormProxy() {
      for (var pi = 0; pi < wormProxies.length; pi++) {
        if (!wormProxies[pi].active) return wormProxies[pi];
      }
      if (wormProxies.length >= 3) {
        var oldest = wormProxies[0];
        for (var pj = 1; pj < wormProxies.length; pj++) {
          if (wormProxies[pj].age > oldest.age) oldest = wormProxies[pj];
        }
        return oldest;
      }
      var slotIdx = wormProxies.length;
      var uDiss = { value: 0 };
      var dBodyMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
        color: 0xb98d52, emissive: 0x261406, roughness: 0.62, metalness: 0.12
      }), shared, { heat: 0.44, mag: 0.34, isWorm: true, dissolveUniform: uDiss, cacheTag: 'wb' + slotIdx });
      var dSporeMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
        color: 0xffd066, emissive: 0x623400, roughness: 0.42
      }), shared, { heat: 0.62, mag: 0.42, isJelly: true, dissolveUniform: uDiss, cacheTag: 'ws' + slotIdx });

      var grp = new THREE.Group();
      grp.visible = false;
      var bM = new THREE.Mesh(wormBodiesMesh.geometry, dBodyMat);
      var sM = new THREE.Mesh(wormSporesMesh.geometry, dSporeMat);
      grp.add(bM);
      grp.add(sM);
      scene.add(grp);

      var slot = {
        active: false,
        kind: 'worm',
        group: grp,
        uDissolve: uDiss,
        pos: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        axis: new THREE.Vector3(0, 1, 0),
        spin: 1,
        baseScale: 1,
        age: 0,
        dur: 2.55,
        lastSpill: 0,
        jawTarget: new THREE.Vector3()
      };
      wormProxies.push(slot);
      return slot;
    }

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

    return {
      fieldMat: fieldMat,
      plumeMat: plumeMat,
      jelliesCount: JEL_N,
      fieldLoopsCount: fieldLoopsCount,
      portholesCount: ico.pentagons.length,
      getFloorHeight: floorHeight,
      sampleMaxFloor: sampleMaxFloor,
      getVents: function () { return vents; },
      setTrueAmbient: function (on, fv) {
        var bioBoost = (on && fv > 0.2) ? fv : 0;
        for (var vi = 0; vi < ventLights.length; vi++) {
          ventLights[vi].intensity = (2.2 + 7.5 * bioBoost) * Math.max(0.25, fv);
        }
        mossMat.emissiveIntensity = 1.0 + 1.8 * bioBoost;
        gutMat.emissiveIntensity = 1.0 + 3.2 * bioBoost;
        rGelMat.emissiveIntensity = 1.0 + 2.4 * bioBoost;
        sporeMat.emissiveIntensity = 1.0 + 2.6 * bioBoost;
        cryMat.emissiveIntensity = 1.0 + 1.5 * bioBoost;
        plumeMat.color.setHex(bioBoost > 0.5 ? 0xe07024 : 0xff6b2b);
      },
      clampToDome: function (v, margin, floorMargin) {
        var m = margin || 5.2;
        var planes = ico.wallPlanes;
        for (var pi = 0; pi < planes.length; pi++) {
          var wp = planes[pi];
          var d = v.dot(wp.n);
          var lim = wp.d - m;
          if (d > lim) {
            v.addScaledVector(wp.n, lim - d);
          }
        }
        var maxR = RIN - 12 - m;
        var rLen = v.length();
        if (rLen > maxR && rLen > 0.001) {
          v.multiplyScalar(maxR / rLen);
        }
        var clearPad = floorMargin !== undefined ? floorMargin : Math.min(3.0, m * 0.42);
        var minY = sampleMaxFloor(v.x, v.z, Math.min(2.6, m * 0.45)) + clearPad;
        if (v.y < minY) v.y = minY;
        return v;
      },
      forEachHitTarget: function (cb) {
        for (var i = 0; i < JEL_N; i++) {
          if (jelData[i].eatenTimer > 0) continue;
          cb('jelly', i, jelData[i].p, Math.max(0.85, jelData[i].s * 0.78), 'JELLY');
        }
        for (var w = 0; w < worms.length; w++) {
          if (worms[w].eatenTimer > 0) continue;
          cb('worm', w, worms[w].pos, worms[w].scale * 0.72, 'WORM');
        }
      },
      captureJellyByIndex: function (idx, jawTarget) {
        if (idx < 0 || idx >= JEL_N || jelData[idx].eatenTimer > 0) return null;
        var jd = jelData[idx];
        jd.eatenTimer = 4.6;
        jd.jawTarget = jawTarget ? jawTarget.clone() : null;
        var RF = radOrders[jd.order];
        var proxy = getFreeJellyProxy();
        proxy.active = true;
        proxy.age = 0;
        proxy.dur = 2.55;
        proxy.lastSpill = 0;
        proxy.baseScale = jd.s;
        proxy.gelScale = RF.spec.gel;
        proxy.shellMesh.geometry = RF.shellGeo;
        proxy.spkMesh.geometry = RF.spkGeo;
        proxy.gelMesh.scale.set(RF.spec.gel[0], RF.spec.gel[1], RF.spec.gel[2]);
        proxy.gutMesh.scale.set(1, 0.8, 1);
        proxy.gelMat.opacity = 0.42;
        proxy.uDissolve.value = 0;
        proxy.pos.copy(jd.p);
        proxy.quat.setFromUnitVectors(UPV, jd.dir);
        if (jawTarget) proxy.jawTarget.copy(jawTarget);
        else proxy.jawTarget.copy(jd.p);
        proxy.group.position.copy(proxy.pos);
        proxy.group.quaternion.copy(proxy.quat);
        proxy.group.scale.setScalar(proxy.baseScale);
        proxy.group.visible = true;
        return jd.p.clone();
      },
      captureWormByIndex: function (idx, jawTarget) {
        if (idx < 0 || idx >= worms.length || worms[idx].eatenTimer > 0) return null;
        var wb = worms[idx];
        wb.eatenTimer = 5.2;
        wb.jawTarget = jawTarget ? jawTarget.clone() : null;
        var proxy = getFreeWormProxy();
        proxy.active = true;
        proxy.age = 0;
        proxy.dur = 2.55;
        proxy.lastSpill = 0;
        proxy.baseScale = wb.scale;
        proxy.axis.copy(wb.axis);
        proxy.spin = wb.spin;
        proxy.uDissolve.value = 0;
        proxy.pos.copy(wb.pos);
        proxy.quat.copy(wb.quat);
        if (jawTarget) proxy.jawTarget.copy(jawTarget);
        else proxy.jawTarget.copy(wb.pos);
        proxy.group.position.copy(proxy.pos);
        proxy.group.quaternion.copy(proxy.quat);
        proxy.group.scale.setScalar(proxy.baseScale);
        proxy.group.visible = true;
        return wb.pos.clone();
      },
      getCaptureState: function (liveJawPos) {
        var jActive = 0;
        var wActive = 0;
        var maxDiss = 0;
        var minJawD = 999;
        for (var ji = 0; ji < jellyProxies.length; ji++) {
          var jp = jellyProxies[ji];
          if (!jp.active) continue;
          jActive += 1;
          if (jp.uDissolve.value > maxDiss) maxDiss = jp.uDissolve.value;
          if (liveJawPos) minJawD = Math.min(minJawD, jp.pos.distanceTo(liveJawPos));
        }
        for (var wi = 0; wi < wormProxies.length; wi++) {
          var wp = wormProxies[wi];
          if (!wp.active) continue;
          wActive += 1;
          if (wp.uDissolve.value > maxDiss) maxDiss = wp.uDissolve.value;
          if (liveJawPos) minJawD = Math.min(minJawD, wp.pos.distanceTo(liveJawPos));
        }
        return {
          activeJellyDissolves: jActive,
          activeWormDissolves: wActive,
          activeDissolveCount: jActive + wActive,
          maxDissolveUniform: maxDiss,
          minJawDist: minJawD < 999 ? minJawD : null
        };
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
      update: function (dt, t, liveJawPos, predRight, debrisSys) {
        // Update captured dissolving jelly & worm proxies clamped to predator jaws
        function updateProxyList(list, isWorm) {
          for (var pi = 0; pi < list.length; pi++) {
            var pr = list[pi];
            if (!pr.active) continue;
            pr.age += dt;
            var jawDst = liveJawPos || pr.jawTarget;
            if (pr.age < 1.85) {
              pr.pos.lerp(jawDst, Math.min(1, dt * 13.0));
              if (pr.age >= 0.28 && pr.age < 1.75) {
                var wShake = Math.sin(pr.age * 18.0) * 0.16;
                if (predRight) pr.pos.addScaledVector(predRight, wShake);
                if (pr.age - pr.lastSpill >= 0.22 && debrisSys) {
                  pr.lastSpill = pr.age;
                  debrisSys.emit(pr.pos, 7, false);
                }
              }
            } else {
              pr.pos.y -= dt * 0.25;
            }
            var diss = pr.age >= 0.45 ? Math.min(1, (pr.age - 0.45) / (pr.dur - 0.45)) : 0;
            pr.uDissolve.value = diss;
            var shrink = pr.age < 0.85 ? 1 : Math.max(0.16, 1 - 0.84 * ((pr.age - 0.85) / (pr.dur - 0.85)));
            if (!isWorm && pr.gelMat) {
              pr.gelMat.opacity = 0.42 * (1 - diss * 0.92);
            }
            qa.setFromAxisAngle(isWorm ? pr.axis : UPV, dt * (pr.age >= 0.28 ? 5.2 : 1.4));
            pr.quat.premultiply(qa);
            pr.group.position.copy(pr.pos);
            pr.group.quaternion.copy(pr.quat);
            pr.group.scale.setScalar(pr.baseScale * shrink);
            if (pr.age >= pr.dur) {
              pr.active = false;
              pr.group.visible = false;
            }
          }
        }
        updateProxyList(jellyProxies, false);
        updateProxyList(wormProxies, true);

        // Update tumbling drifting biological worm balls via 2 instanced meshes
        for (var wi = 0; wi < worms.length; wi++) {
          var wb = worms[wi];
          if (wb.eatenTimer > 0) {
            wb.eatenTimer = Math.max(0, wb.eatenTimer - dt);
            M4.makeScale(0, 0, 0);
            wormBodiesMesh.setMatrixAt(wi, M4);
            wormSporesMesh.setMatrixAt(wi, M4);
            if (wb.eatenTimer === 0) {
              var vw = vents[wi % vents.length];
              wb.pos.set(vw.x + (rng() - 0.5) * 14, vw.y + 6 + rng() * 18, vw.z + (rng() - 0.5) * 14);
              wb.jawTarget = null;
            }
            continue;
          }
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

        // Update 520 pulsing radiolarian sulfur jellies
        for (var i = 0; i < JEL_N; i++) {
          var j = jelData[i];
          if (j.eatenTimer > 0) {
            j.eatenTimer = Math.max(0, j.eatenTimer - dt);
            var RF0 = radOrders[j.order];
            M4.makeScale(0, 0, 0);
            RF0.shell.setMatrixAt(j.k, M4);
            RF0.spk.setMatrixAt(j.k, M4);
            rGelMesh.setMatrixAt(i, M4);
            gutMesh.setMatrixAt(i, M4);
            if (j.eatenTimer === 0) {
              var vSpawn = vents[i % vents.length];
              j.p.set(vSpawn.x + (rng() - 0.5) * 9, vSpawn.y + 4 + rng() * 14, vSpawn.z + (rng() - 0.5) * 9);
              j.jawTarget = null;
            }
            continue;
          }

          j.ph += dt * j.f;
          var c = j.ph % 1;
          var contract = c < 0.28 ? Math.sin((c / 0.28) * Math.PI) : 0;
          var thrustScale = radOrders[j.order].spec.thrust;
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

          var jFloor = floorHeight(j.p.x, j.p.z) + 3.2;
          if (j.p.y < jFloor) { j.p.y = jFloor; j.dir.y = Math.abs(j.dir.y) + 0.25; j.dir.normalize(); }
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

          M4.compose(pv.copy(j.p).addScaledVector(j.dir, 0.04 * j.s), q, sv.set(j.s, j.s * 0.8, j.s));
          gutMesh.setMatrixAt(i, M4);

          var RF = radOrders[j.order];
          var ss = j.s * (1 + 0.03 * contract);
          M4.compose(j.p, q, sv.set(ss, ss, ss));
          RF.shell.setMatrixAt(j.k, M4);
          RF.spk.setMatrixAt(j.k, M4);
          var gs = RF.spec.gel;
          M4.compose(j.p, q, sv.set(j.s * gs[0] * (1 - 0.16 * contract), j.s * gs[1] * (1 - 0.08 * contract), j.s * gs[2] * (1 - 0.16 * contract)));
          rGelMesh.setMatrixAt(i, M4);
        }

        gutMesh.instanceMatrix.needsUpdate = true;
        for (var ro = 0; ro < 4; ro++) {
          radOrders[ro].shell.instanceMatrix.needsUpdate = true;
          radOrders[ro].spk.instanceMatrix.needsUpdate = true;
        }
        rGelMesh.instanceMatrix.needsUpdate = true;
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
