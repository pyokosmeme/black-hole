/**
 * XenoCreature — high-performance procedural Xenolithodes builder & animator
 * built on bundled Three.js r160 (CHOMP_THREE) with unified VIS / IR / MAG shaders,
 * cached cellular LUT textures, and analytical-normal tube kinematics.
 */
(function (global) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var _lutTex = null;
  var _unitCache = null;

  // Pre-allocated scratch vectors for zero-GC per-frame kinematics
  var _p0 = null;
  var _p1 = null;
  var _p2 = null;
  var _T = null;
  var _N = null;
  var _B = null;
  var _prevT = null;
  var _rotAxis = null;
  var _rotQ = null;
  var _ptsScratch = [];

  function ensureMath(THREE) {
    if (_p0) return;
    _p0 = new THREE.Vector3();
    _p1 = new THREE.Vector3();
    _p2 = new THREE.Vector3();
    _T = new THREE.Vector3();
    _N = new THREE.Vector3();
    _B = new THREE.Vector3();
    _prevT = new THREE.Vector3();
    _rotAxis = new THREE.Vector3();
    _rotQ = new THREE.Quaternion();
  }

  /**
   * Build a seamless 128x128 tileable cellular + striation + moire RGBA DataTexture once.
   * Replaces expensive 27-tap 3D Voronoi GLSL loops with fast hardware texture fetches.
   */
  function getSharedLut(THREE) {
    if (_lutTex) return _lutTex;
    var size = 128;
    var data = new Uint8Array(size * size * 4);

    // 32 deterministic cell sites on toroidal [0,1)^2
    var pts = [];
    var rng = global.XenoGenome.mulberry32(90217);
    for (var i = 0; i < 32; i++) {
      pts.push(rng(), rng());
    }

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var d1 = 99.0;
        var d2 = 99.0;
        for (var k = 0; k < pts.length; k += 2) {
          var dx = Math.abs(u - pts[k]);
          if (dx > 0.5) dx = 1.0 - dx;
          var dy = Math.abs(v - pts[k + 1]);
          if (dy > 0.5) dy = 1.0 - dy;
          var d = dx * dx + dy * dy;
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) {
            d2 = d;
          }
        }
        var s1 = Math.sqrt(d1);
        var s2 = Math.sqrt(d2);
        var edge = Math.min(1.0, (s2 - s1) * 5.2);
        var pore = Math.min(1.0, s1 * 4.2);
        var wave = 0.5 + 0.5 * Math.sin((u * 6.0 + v * 2.0) * TWO_PI) * Math.cos((v * 5.0 - u) * TWO_PI);
        var moire = 0.5 + 0.5 * Math.sin(u * TWO_PI * 10.0 + Math.sin(v * TWO_PI * 4.0) * 1.4);

        var idx = (y * size + x) * 4;
        data[idx] = Math.round(edge * 255);      // R: Voronoi ridge / silica lattice
        data[idx + 1] = Math.round(pore * 255);  // G: Pore depth
        data[idx + 2] = Math.round(wave * 255);  // B: Fibrous wave
        data[idx + 3] = Math.round(moire * 255); // A: Moire harmonic
      }
    }

    var tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    _lutTex = tex;
    return tex;
  }

  function getUnitCache(THREE) {
    if (_unitCache) return _unitCache;
    _unitCache = {
      sphereHero: new THREE.SphereGeometry(1, 34, 22),
      sphereNpc: new THREE.SphereGeometry(1, 16, 11),
      heartHero: new THREE.IcosahedronGeometry(1, 2),
      heartNpc: new THREE.IcosahedronGeometry(1, 1),
      plate: new THREE.BoxGeometry(1, 0.16, 0.85),
      spike: new THREE.ConeGeometry(0.11, 1.0, 5),
      petal: createPetalGeometry(THREE)
    };
    return _unitCache;
  }

  function createPetalGeometry(THREE) {
    var geo = new THREE.PlaneGeometry(0.55, 1.0, 4, 8);
    var pos = geo.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i) + 0.5; // 0 at base, 1 at tip
      var taper = Math.sin(Math.min(1, y * 1.05) * Math.PI);
      var cup = (x * x) * 1.15;
      pos.setXYZ(i, x * (0.28 + 0.92 * taper), y, cup - Math.pow(y, 1.9) * 0.28);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Inject unified VIS / IR / MAG optical spectrum rendering + cellular lattice
   * pattern directly into MeshStandardMaterial using Three.js r160 chunks.
   */
  function applySpectrumShader(THREE, mat, shared, cfg) {
    var poreScale = cfg.poreScale || 2.4;
    var latticeStrength = cfg.latticeStrength !== undefined ? cfg.latticeStrength : 0.65;
    var heatBias = cfg.heatBias !== undefined ? cfg.heatBias : 0.65;
    var magFreq = cfg.magFreq !== undefined ? cfg.magFreq : 28.0;
    var foil = cfg.foil !== undefined ? cfg.foil : 0.35;
    var spikeAmp = cfg.spikeAmp || 0.0;
    var magColor = new THREE.Color(cfg.magColor || 0x00ffff);

    mat.customProgramCacheKey = function () {
      return 'xr_spec_' + (spikeAmp > 0 ? 'h' : 's');
    };

    mat.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = shared.uTime;
      shader.uniforms.uIR = shared.uIR;
      shader.uniforms.uMag = shared.uMag;
      shader.uniforms.uLut = { value: getSharedLut(THREE) };
      shader.uniforms.uPoreScale = { value: poreScale };
      shader.uniforms.uLattice = { value: latticeStrength };
      shader.uniforms.uHeatBias = { value: heatBias };
      shader.uniforms.uMagFreq = { value: magFreq };
      shader.uniforms.uFoil = { value: foil };
      shader.uniforms.uSpikeAmp = { value: spikeAmp };
      shader.uniforms.uMagColor = { value: magColor };

      shader.vertexShader =
        'uniform float uTime;\n' +
        'uniform float uSpikeAmp;\n' +
        'varying vec3 vObjPos;\n' +
        'varying vec3 vWPos;\n' +
        shader.vertexShader
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\n' +
            'vObjPos = position;\n' +
            'if (uSpikeAmp > 0.001) {\n' +
            '  float lobe = sin(position.x * 7.0 + uTime * 2.1) * cos(position.y * 7.0 - uTime * 1.7) * sin(position.z * 7.0 + uTime * 1.4);\n' +
            '  transformed += objectNormal * (lobe * uSpikeAmp + 0.05 * uSpikeAmp * sin(uTime * 4.5));\n' +
            '}\n'
          )
          .replace(
            '#include <project_vertex>',
            '#include <project_vertex>\n' +
            'vec4 xrWorld = vec4(transformed, 1.0);\n' +
            '#ifdef USE_INSTANCING\n' +
            '  xrWorld = instanceMatrix * xrWorld;\n' +
            '#endif\n' +
            'vWPos = (modelMatrix * xrWorld).xyz;\n'
          );

      shader.fragmentShader =
        'uniform float uTime;\n' +
        'uniform float uIR;\n' +
        'uniform float uMag;\n' +
        'uniform sampler2D uLut;\n' +
        'uniform float uPoreScale;\n' +
        'uniform float uLattice;\n' +
        'uniform float uHeatBias;\n' +
        'uniform float uMagFreq;\n' +
        'uniform float uFoil;\n' +
        'uniform vec3 uMagColor;\n' +
        'varying vec3 vObjPos;\n' +
        'varying vec3 vWPos;\n' +
        'vec3 xrFalseIR(float h) {\n' +
        '  vec3 c0 = vec3(0.03, 0.02, 0.14);\n' +
        '  vec3 c1 = vec3(0.62, 0.04, 0.45);\n' +
        '  vec3 c2 = vec3(0.98, 0.38, 0.04);\n' +
        '  vec3 c3 = vec3(1.00, 0.96, 0.65);\n' +
        '  float t = clamp(h, 0.0, 1.0);\n' +
        '  if (t < 0.35) return mix(c0, c1, t / 0.35);\n' +
        '  if (t < 0.72) return mix(c1, c2, (t - 0.35) / 0.37);\n' +
        '  return mix(c2, c3, (t - 0.72) / 0.28);\n' +
        '}\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            '#include <color_fragment>\n' +
            'vec2 triA = vObjPos.xy * uPoreScale * 0.24;\n' +
            'vec2 triB = vObjPos.yz * uPoreScale * 0.24;\n' +
            'vec4 lutA = texture2D(uLut, triA);\n' +
            'vec4 lutB = texture2D(uLut, triB);\n' +
            'float cellRidge = mix(lutA.r, lutB.r, 0.5);\n' +
            'float poreVal = mix(lutA.g, lutB.g, 0.5);\n' +
            'float moireVal = mix(lutA.a, lutB.b, 0.5);\n' +
            'float ridgeMask = smoothstep(0.18, 0.76, cellRidge);\n' +
            'diffuseColor.rgb = mix(diffuseColor.rgb * 0.55, diffuseColor.rgb * (1.05 + 0.35 * moireVal), mix(1.0, ridgeMask, uLattice));\n'
          )
          .replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\n' +
            'vec3 viewDir = normalize(vViewPosition);\n' +
            'float fres = pow(1.0 - abs(dot(normalize(vNormal), viewDir)), 2.2);\n' +
            'totalEmissiveRadiance += diffuseColor.rgb * fres * uFoil;\n' +
            'float specMask = max(uIR, uMag);\n' +
            'if (uIR > 0.01) {\n' +
            '  float pulse = 0.85 + 0.15 * sin(uTime * 3.0 + vObjPos.z * 2.4);\n' +
            '  float heat = clamp(uHeatBias * pulse * (0.45 + 0.55 * fres) + 0.25 * (1.0 - poreVal), 0.0, 1.0);\n' +
            '  vec3 irCol = xrFalseIR(heat);\n' +
            '  totalEmissiveRadiance = mix(totalEmissiveRadiance, irCol * (1.05 + 0.7 * uHeatBias), uIR);\n' +
            '}\n' +
            'if (uMag > 0.01) {\n' +
            '  float band = 0.5 + 0.5 * sin(vWPos.y * uMagFreq * 0.14 + vObjPos.z * 6.0 - uTime * 3.8);\n' +
            '  float contour = pow(band, 4.0);\n' +
            '  vec3 magCol = mix(vec3(0.03, 0.10, 0.26), uMagColor, contour * 0.85 + fres * 0.75 + ridgeMask * 0.35);\n' +
            '  totalEmissiveRadiance = mix(totalEmissiveRadiance, magCol * 1.45, uMag);\n' +
            '}\n'
          )
          .replace(
            '#include <opaque_fragment>',
            'outgoingLight = mix(outgoingLight, totalEmissiveRadiance, clamp(specMask * 0.78, 0.0, 0.85));\n' +
            '#include <opaque_fragment>\n'
          );
    };
  }

  /** Allocate a reusable BufferGeometry for an articulated tapered tube. */
  function createTubeGeometry(THREE, segs, radial) {
    var ring = radial + 1;
    var vertCount = (segs + 1) * ring;
    var pos = new Float32Array(vertCount * 3);
    var norm = new Float32Array(vertCount * 3);
    var indices = [];

    for (var i = 0; i < segs; i++) {
      var row0 = i * ring;
      var row1 = (i + 1) * ring;
      for (var j = 0; j < radial; j++) {
        var a = row0 + j;
        var b = row1 + j;
        var c = row1 + j + 1;
        var d = row0 + j + 1;
        indices.push(a, b, d, b, c, d);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geo.setIndex(indices);
    geo.userData = { segs: segs, radial: radial, pos: pos, norm: norm };
    return geo;
  }

  /**
   * Update vertices AND analytical normals along a point chain with parallel-transport
   * frames — completely avoids per-frame computeVertexNormals() and Vector3 allocations.
   */
  function updateTube(geo, pts, radii) {
    var ud = geo.userData;
    var segs = ud.segs;
    var radial = ud.radial;
    var pos = ud.pos;
    var norm = ud.norm;
    var ring = radial + 1;

    // Initial frame
    _prevT.subVectors(pts[1], pts[0]).normalize();
    if (Math.abs(_prevT.y) < 0.9) _N.set(0, 1, 0);
    else _N.set(1, 0, 0);
    _B.crossVectors(_prevT, _N).normalize();
    _N.crossVectors(_B, _prevT).normalize();

    var vi = 0;
    for (var i = 0; i <= segs; i++) {
      var p = pts[i];
      if (i === 0) _T.subVectors(pts[1], pts[0]).normalize();
      else if (i === segs) _T.subVectors(pts[segs], pts[segs - 1]).normalize();
      else _T.subVectors(pts[i + 1], pts[i - 1]).normalize();

      if (i > 0) {
        _rotAxis.crossVectors(_prevT, _T);
        var axisLen = _rotAxis.length();
        if (axisLen > 1e-5) {
          _rotAxis.multiplyScalar(1 / axisLen);
          var dot = Math.max(-1, Math.min(1, _prevT.dot(_T)));
          _rotQ.setFromAxisAngle(_rotAxis, Math.acos(dot));
          _N.applyQuaternion(_rotQ).normalize();
          _B.crossVectors(_T, _N).normalize();
        }
        _prevT.copy(_T);
      }

      var r = radii[i];
      for (var j = 0; j <= radial; j++) {
        var ang = (j / radial) * TWO_PI;
        var ca = Math.cos(ang);
        var sa = Math.sin(ang);
        var nx = ca * _N.x + sa * _B.x;
        var ny = ca * _N.y + sa * _B.y;
        var nz = ca * _N.z + sa * _B.z;
        pos[vi] = p.x + nx * r;
        pos[vi + 1] = p.y + ny * r;
        pos[vi + 2] = p.z + nz * r;
        norm[vi] = nx;
        norm[vi + 1] = ny;
        norm[vi + 2] = nz;
        vi += 3;
      }
    }

    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
  }

  /**
   * Compact single-draw-call space-colonization filament tree inside chambers.
   */
  function buildNerveGeometry(THREE, traits) {
    var rng = global.XenoGenome.mulberry32(traits.rngSeed + 313);
    var attractors = [];
    for (var c = 0; c < 3; c++) {
      var r = traits.radii[c] * 0.72;
      var l = traits.lengths[c] * 0.72;
      var zc = traits.centersZ[c];
      for (var i = 0; i < 36; i++) {
        var th = rng() * TWO_PI;
        var ph = Math.acos(2 * rng() - 1);
        var rad = Math.cbrt(rng());
        attractors.push(
          rad * r * Math.sin(ph) * Math.cos(th),
          rad * r * Math.sin(ph) * Math.sin(th),
          zc + rad * l * Math.cos(ph)
        );
      }
    }

    var nodes = [0, 0, traits.centersZ[0]];
    var parents = [-1];
    var step = 0.24;
    var killDistSq = 0.08;
    var infDistSq = 3.2;

    for (var iter = 0; iter < 40; iter++) {
      var nodeCount = nodes.length / 3;
      if (nodeCount > 240) break;
      var pulls = new Float32Array(nodeCount * 4);
      var alive = false;

      for (var a = 0; a < attractors.length; a += 3) {
        var ax = attractors[a];
        if (ax > 900) continue;
        var ay = attractors[a + 1];
        var az = attractors[a + 2];
        var best = -1;
        var bestD = infDistSq;
        for (var n = 0; n < nodeCount; n++) {
          var dx = ax - nodes[n * 3];
          var dy = ay - nodes[n * 3 + 1];
          var dz = az - nodes[n * 3 + 2];
          var d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < killDistSq) {
            attractors[a] = 999;
            best = -1;
            break;
          }
          if (d2 < bestD) {
            bestD = d2;
            best = n;
          }
        }
        if (best >= 0) {
          alive = true;
          var d = Math.sqrt(bestD) || 1;
          pulls[best * 4] += (ax - nodes[best * 3]) / d;
          pulls[best * 4 + 1] += (ay - nodes[best * 3 + 1]) / d;
          pulls[best * 4 + 2] += (az - nodes[best * 3 + 2]) / d;
          pulls[best * 4 + 3] += 1;
        }
      }
      if (!alive) break;
      for (var ni = 0; ni < nodeCount; ni++) {
        if (pulls[ni * 4 + 3] > 0) {
          var px = pulls[ni * 4];
          var py = pulls[ni * 4 + 1];
          var pz = pulls[ni * 4 + 2];
          var len = Math.hypot(px, py, pz) || 1;
          nodes.push(
            nodes[ni * 3] + (px / len) * step,
            nodes[ni * 3 + 1] + (py / len) * step,
            nodes[ni * 3 + 2] + (pz / len) * step
          );
          parents.push(ni);
        }
      }
    }

    var verts = [];
    for (var k = 1; k < parents.length; k++) {
      var par = parents[k];
      verts.push(
        nodes[par * 3], nodes[par * 3 + 1], nodes[par * 3 + 2],
        nodes[k * 3], nodes[k * 3 + 1], nodes[k * 3 + 2]
      );
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    return geo;
  }

  /**
   * Build a complete animated Xenolithodes creature mesh group.
   * @param {object} genome
   * @param {object} sharedUniforms  { uTime, uIR, uMag }
   * @param {object} [opts]  { lod: 'hero'|'npc' }
   */
  function build(genome, sharedUniforms, opts) {
    var THREE = global.CHOMP_THREE;
    ensureMath(THREE);
    var units = getUnitCache(THREE);
    var isHero = !(opts && opts.lod === 'npc');
    var traits = global.XenoGenome.deriveTraits(genome);
    var g = traits.genome;
    var rng = global.XenoGenome.mulberry32(traits.rngSeed + 17);

    var group = new THREE.Group();
    var bodyGroup = new THREE.Group();
    group.add(bodyGroup);

    var disposables = { geos: [], mats: [] };

    // Colors derived from genome
    var shellColor = new THREE.Color().setHSL(traits.shellHue, 0.36 + g.ornate * 0.28, 0.38);
    var foilColor = new THREE.Color().setHSL((traits.shellHue + 0.14) % 1, 0.72, 0.54);
    var heartColor = new THREE.Color().setHSL(traits.coreHue, 0.92, 0.56);
    var magColor = new THREE.Color().setHSL((traits.coreHue + 0.45) % 1, 0.95, 0.58);

    // 1. Silica outer shell material
    var shellMat = new THREE.MeshStandardMaterial({
      color: shellColor,
      roughness: 0.28,
      metalness: 0.18 + g.geom * 0.24,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide
    });
    applySpectrumShader(THREE, shellMat, sharedUniforms, {
      poreScale: traits.poreScale,
      latticeStrength: 0.72,
      heatBias: traits.heatLevel * 0.55,
      magFreq: traits.magFreq,
      foil: 0.42,
      magColor: magColor
    });
    disposables.mats.push(shellMat);

    // 2. Iridescent foil / fin / petal material
    var foilMat = new THREE.MeshStandardMaterial({
      color: foilColor,
      roughness: 0.22,
      metalness: 0.45,
      transparent: true,
      opacity: 0.80,
      side: THREE.DoubleSide
    });
    applySpectrumShader(THREE, foilMat, sharedUniforms, {
      poreScale: traits.poreScale * 1.4,
      latticeStrength: 0.35,
      heatBias: traits.heatLevel * 0.72,
      magFreq: traits.magFreq * 1.3,
      foil: 0.65,
      magColor: magColor
    });
    disposables.mats.push(foilMat);

    // 3. Plasma core heart material
    var heartMat = new THREE.MeshStandardMaterial({
      color: heartColor,
      emissive: heartColor.clone().multiplyScalar(0.55),
      roughness: 0.25,
      metalness: 0.1
    });
    applySpectrumShader(THREE, heartMat, sharedUniforms, {
      poreScale: 3.0,
      latticeStrength: 0.15,
      heatBias: 1.0,
      magFreq: traits.magFreq * 1.6,
      foil: 0.85,
      spikeAmp: isHero ? 0.18 + g.ornate * 0.14 : 0.12,
      magColor: magColor
    });
    disposables.mats.push(heartMat);

    // 4. Inner trabecular plate / spike material
    var plateMat = new THREE.MeshStandardMaterial({
      color: shellColor.clone().offsetHSL(0.05, 0.1, 0.14),
      roughness: 0.4,
      metalness: 0.55
    });
    applySpectrumShader(THREE, plateMat, sharedUniforms, {
      poreScale: traits.poreScale * 1.6,
      latticeStrength: 0.8,
      heatBias: traits.heatLevel * 0.45,
      magFreq: traits.magFreq * 1.15,
      foil: 0.3,
      magColor: magColor
    });
    disposables.mats.push(plateMat);

    // 5. Tentacle gradient material
    var tentMat = new THREE.MeshStandardMaterial({
      color: foilColor.clone().lerp(shellColor, 0.45),
      roughness: 0.34,
      metalness: 0.28
    });
    applySpectrumShader(THREE, tentMat, sharedUniforms, {
      poreScale: 4.5,
      latticeStrength: 0.25,
      heatBias: traits.heatLevel * 0.65,
      magFreq: traits.magFreq,
      foil: 0.55,
      magColor: magColor
    });
    disposables.mats.push(tentMat);

    var sphereGeo = isHero ? units.sphereHero : units.sphereNpc;
    var chamberMeshes = [];
    for (var c = 0; c < 3; c++) {
      var ch = new THREE.Mesh(sphereGeo, shellMat);
      ch.scale.set(traits.radii[c], traits.radii[c], traits.lengths[c]);
      ch.position.set(0, 0, traits.centersZ[c]);
      bodyGroup.add(ch);
      chamberMeshes.push(ch);
    }

    // Plasma heart inside primary chamber
    var heartMesh = new THREE.Mesh(isHero ? units.heartHero : units.heartNpc, heartMat);
    var hScale = traits.radii[0] * 0.42;
    heartMesh.scale.set(hScale, hScale, hScale);
    heartMesh.position.set(0, 0, traits.centersZ[0]);
    bodyGroup.add(heartMesh);

    // Space-colonization nerve tree (hero always, cutaway reveals sharply)
    var nerveLines = null;
    if (isHero) {
      var nerveGeo = buildNerveGeometry(THREE, traits);
      var nerveMat = new THREE.LineBasicMaterial({
        color: foilColor,
        transparent: true,
        opacity: 0.58
      });
      nerveLines = new THREE.LineSegments(nerveGeo, nerveMat);
      bodyGroup.add(nerveLines);
      disposables.geos.push(nerveGeo);
      disposables.mats.push(nerveMat);
    }

    // Dorsal armor plates (single InstancedMesh)
    var plateCount = isHero
      ? Math.round(8 + traits.plateDensity * 28)
      : Math.round(4 + traits.plateDensity * 10);
    var plateMesh = null;
    if (plateCount > 0) {
      plateMesh = new THREE.InstancedMesh(units.plate, plateMat, plateCount);
      var dummy = new THREE.Object3D();
      for (var pi = 0; pi < plateCount; pi++) {
        var ci = pi % 3;
        var ang = (pi / plateCount) * TWO_PI * 2.3 + rng() * 0.3;
        var zBand = (rng() - 0.5) * 1.15;
        var ringR = Math.sqrt(Math.max(0.15, 1 - zBand * zBand * 0.65)) * traits.radii[ci] * 0.98;
        dummy.position.set(
          Math.cos(ang) * ringR,
          Math.sin(ang) * ringR,
          traits.centersZ[ci] + zBand * traits.lengths[ci] * 0.62
        );
        dummy.lookAt(0, 0, traits.centersZ[ci] + 0.4);
        var ps = (0.24 + traits.plateDensity * 0.28) * traits.radii[ci];
        dummy.scale.set(ps, ps, ps * (0.9 + rng() * 0.5));
        dummy.updateMatrix();
        plateMesh.setMatrixAt(pi, dummy.matrix);
      }
      plateMesh.instanceMatrix.needsUpdate = true;
      bodyGroup.add(plateMesh);
    }

    // Radial collar spikes
    var spikeCount = isHero ? traits.spikeCount : Math.max(4, Math.floor(traits.spikeCount * 0.45));
    var spikeMesh = new THREE.InstancedMesh(units.spike, plateMat, spikeCount);
    var spikeDummy = new THREE.Object3D();
    var spikeData = [];
    for (var si = 0; si < spikeCount; si++) {
      var sAng = (si / spikeCount) * TWO_PI;
      var sRad = traits.radii[0] * 0.88;
      var sZ = traits.centersZ[0] + traits.lengths[0] * 0.55;
      spikeData.push({ ang: sAng, r: sRad, z: sZ, len: 0.35 + g.geom * 0.55 });
      spikeDummy.position.set(Math.cos(sAng) * sRad, Math.sin(sAng) * sRad, sZ);
      spikeDummy.rotation.set(0, 0, sAng - Math.PI / 2);
      spikeDummy.rotateX(0.55);
      spikeDummy.scale.set(0.8, spikeData[si].len, 0.8);
      spikeDummy.updateMatrix();
      spikeMesh.setMatrixAt(si, spikeDummy.matrix);
    }
    spikeMesh.instanceMatrix.needsUpdate = true;
    bodyGroup.add(spikeMesh);

    // Anterior collar petals
    var petalCount = isHero ? traits.petalCount : Math.max(4, Math.floor(traits.petalCount * 0.5));
    var petals = [];
    var petalGroup = new THREE.Group();
    petalGroup.position.set(0, 0, traits.centersZ[0] + traits.lengths[0] * 0.72);
    bodyGroup.add(petalGroup);
    for (var pe = 0; pe < petalCount; pe++) {
      var pivot = new THREE.Group();
      pivot.rotation.z = (pe / petalCount) * TWO_PI;
      var pm = new THREE.Mesh(units.petal, foilMat);
      var pLen = traits.petalSize * (0.85 + 0.15 * ((pe % 2) * 2 - 1));
      pm.scale.set(pLen * 0.72, pLen, pLen);
      pm.position.set(0, traits.radii[0] * 0.46, 0);
      pm.rotation.x = 0.42;
      pivot.add(pm);
      petalGroup.add(pivot);
      petals.push({ mesh: pm, phase: pe * 0.65 });
    }

    // Undulating hydrodynamic side fins (analytical normal tubes / ribbons)
    var finCount = isHero ? traits.finCount : Math.min(2, traits.finCount);
    var fins = [];
    for (var fi = 0; fi < finCount; fi++) {
      var finSegs = isHero ? 10 : 6;
      var finGeo = createTubeGeometry(THREE, finSegs, isHero ? 6 : 4);
      var finMesh = new THREE.Mesh(finGeo, foilMat);
      bodyGroup.add(finMesh);
      disposables.geos.push(finGeo);

      var finPts = [];
      var finRadii = [];
      for (var k = 0; k <= finSegs; k++) {
        finPts.push(new THREE.Vector3());
        finRadii.push(0.06 * traits.finSpan * Math.sin((k / finSegs) * Math.PI + 0.2));
      }
      fins.push({
        geo: finGeo,
        segs: finSegs,
        pts: finPts,
        radii: finRadii,
        ang: (fi / finCount) * TWO_PI + 0.4,
        zStart: traits.centersZ[1],
        span: traits.finSpan
      });
    }

    // Trailing tentacles (analytical normal tubes)
    var tentCount = isHero ? traits.tentacleCount : Math.max(3, Math.min(5, Math.floor(traits.tentacleCount * 0.5)));
    var tentacles = [];
    var tailZ = traits.centersZ[2] - traits.lengths[2] * 0.72;
    for (var ti = 0; ti < tentCount; ti++) {
      var segs = isHero ? 20 : 9;
      var radial = isHero ? 7 : 5;
      var tGeo = createTubeGeometry(THREE, segs, radial);
      var tMesh = new THREE.Mesh(tGeo, tentMat);
      bodyGroup.add(tMesh);
      disposables.geos.push(tGeo);

      var pts = [];
      var radii = [];
      var tAng = (ti / tentCount) * TWO_PI;
      var baseR = traits.radii[2] * 0.58;
      for (var s = 0; s <= segs; s++) {
        var frac = s / segs;
        pts.push(new THREE.Vector3(Math.cos(tAng) * baseR, Math.sin(tAng) * baseR, tailZ - frac * traits.tentacleLength));
        radii.push(traits.tentacleRadius * (1.0 - frac * 0.85));
      }
      tentacles.push({
        geo: tGeo,
        segs: segs,
        pts: pts,
        radii: radii,
        ang: tAng,
        baseR: baseR,
        len: traits.tentacleLength * (0.85 + 0.3 * rng()),
        phase: ti * 1.17 + rng() * 2.0
      });
    }

    var state = {
      pose: 'swim', // 'swim' | 'coil' | 'flare'
      cutaway: false
    };

    function setPose(pose) {
      state.pose = pose || 'swim';
    }

    function setCutaway(on) {
      state.cutaway = !!on;
      shellMat.opacity = state.cutaway ? 0.24 : 0.72;
      if (plateMesh) plateMesh.visible = !state.cutaway;
      if (nerveLines) nerveLines.material.opacity = state.cutaway ? 0.95 : 0.58;
    }

    /** Update tentacles, petals, heart, fins with zero heap allocations. */
    function update(dt, time, swimSpeed, turnRate, threatLevel, animateTentacles) {
      var poseFlare = state.pose === 'flare' ? 0.95 : 0.0;
      var poseCoil = state.pose === 'coil' ? 1.0 : 0.0;
      var effThreat = Math.max(threatLevel || 0, poseFlare);

      // Gentle core pulse
      var hPulse = 1.0 + 0.14 * Math.sin(time * (3.2 + swimSpeed * 0.45));
      heartMesh.scale.setScalar(hScale * hPulse);
      heartMesh.rotation.y = time * 0.7;

      // Collar petal breathing + threat flare
      var openAngle = 0.38 + effThreat * 0.72 - poseCoil * 0.28;
      for (var i = 0; i < petals.length; i++) {
        var p = petals[i];
        p.mesh.rotation.x = openAngle + 0.12 * Math.sin(time * 2.5 + p.phase);
      }

      // Collar spikes flare when threatened (hero or active flare)
      if (isHero || effThreat > 0.05) {
        var tilt = 0.52 - effThreat * 0.42;
        for (var si = 0; si < spikeData.length; si++) {
          var sd = spikeData[si];
          spikeDummy.position.set(Math.cos(sd.ang) * sd.r, Math.sin(sd.ang) * sd.r, sd.z);
          spikeDummy.rotation.set(0, 0, sd.ang - Math.PI / 2);
          spikeDummy.rotateX(tilt);
          spikeDummy.scale.set(0.85, sd.len * (1 + effThreat * 0.35), 0.85);
          spikeDummy.updateMatrix();
          spikeMesh.setMatrixAt(si, spikeDummy.matrix);
        }
        spikeMesh.instanceMatrix.needsUpdate = true;
      }

      if (animateTentacles === false) return;

      // Side ribbon fins
      var freq = 2.6 + Math.min(5.0, swimSpeed * 0.35);
      for (var fi = 0; fi < fins.length; fi++) {
        var fn = fins[fi];
        var ca = Math.cos(fn.ang);
        var sa = Math.sin(fn.ang);
        for (var k = 0; k <= fn.segs; k++) {
          var u = k / fn.segs;
          var rOff = traits.radii[1] * 0.8 + u * fn.span;
          var flutter = Math.sin(time * freq - u * 3.8 + fi * 1.4) * (0.14 + u * 0.28);
          fn.pts[k].set(
            ca * rOff - sa * flutter,
            sa * rOff + ca * flutter,
            fn.zStart - u * 0.85 - turnRate * u * 0.3
          );
        }
        updateTube(fn.geo, fn.pts, fn.radii);
      }

      // Hydrodynamic trailing tentacles
      var dragTurn = Math.max(-1.4, Math.min(1.4, turnRate || 0));
      var waveAmp = poseCoil > 0.5 ? 0.55 : (0.14 + Math.min(0.32, swimSpeed * 0.03));
      for (var ti = 0; ti < tentacles.length; ti++) {
        var tc = tentacles[ti];
        var tcCos = Math.cos(tc.ang);
        var tcSin = Math.sin(tc.ang);
        for (var s = 0; s <= tc.segs; s++) {
          var f = s / tc.segs;
          var zBack = poseCoil > 0.5
            ? tailZ - Math.sin(f * Math.PI * 0.85) * tc.len * 0.42
            : tailZ - f * tc.len;
          var radialSpread = poseCoil > 0.5
            ? tc.baseR * (1.0 - f * 0.4) + Math.sin(f * Math.PI) * 0.65
            : tc.baseR * (1.0 + effThreat * f * 1.4 - f * 0.25);
          var w1 = Math.sin(time * freq - f * 5.2 + tc.phase) * waveAmp * f;
          var w2 = Math.cos(time * (freq * 0.8) - f * 4.1 + tc.phase) * waveAmp * 0.7 * f;
          tc.pts[s].set(
            tcCos * radialSpread + w1 + dragTurn * f * f * 1.6,
            tcSin * radialSpread + w2,
            zBack
          );
        }
        updateTube(tc.geo, tc.pts, tc.radii);
      }
    }

    // Initialize rest geometry once immediately
    update(0.016, 0, 1.0, 0, 0, true);

    function dispose() {
      for (var i = 0; i < disposables.geos.length; i++) disposables.geos[i].dispose();
      for (var j = 0; j < disposables.mats.length; j++) disposables.mats[j].dispose();
    }

    return {
      group: group,
      traits: traits,
      setPose: setPose,
      setCutaway: setCutaway,
      update: update,
      dispose: dispose
    };
  }

  global.XenoCreature = {
    build: build,
    getSharedLut: getSharedLut
  };
})(window);
