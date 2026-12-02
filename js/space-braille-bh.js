/* WebGL2 Orbit Braille Black Hole renderer for Signal Study */
(function () {
  'use strict';

  var DEG = Math.PI / 180;

  var INK_RGB = {
    'slop-loom': [[181, 76, 255], [116, 178, 255], [134, 253, 255]],
    'cobalt-cyan': [[59, 130, 246], [56, 189, 248], [103, 232, 249]],
    'cobalt-violet': [[109, 40, 217], [56, 189, 248], [192, 132, 252]]
  };

  var INK_RGB_LIGHT = {
    'slop-loom': [[124, 58, 237], [29, 78, 216], [2, 132, 199]],
    'cobalt-cyan': [[15, 41, 102], [29, 78, 216], [2, 132, 199]],
    'cobalt-violet': [[109, 40, 217], [29, 78, 216], [8, 145, 178]]
  };

  var QUAD_VS = [
    '#version 300 es',
    'in vec2 aPos;',
    'out vec2 vUv;',
    'void main() {',
    '  vUv = aPos * 0.5 + 0.5;',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}'
  ].join('\n');

  /* Single-pass MRT Schwarzschild geodesic raytracer: separates BH disk and lensed isolines */
  var RAYTRACE_FS = [
    '#version 300 es',
    'precision highp float;',
    'layout(location = 0) out vec4 outBh;',
    'layout(location = 1) out vec4 outIso;',
    'uniform vec2 uResolution;',
    'uniform vec2 uCssSize;',
    'uniform float uTime;',
    'uniform float uIsoPhase;',
    'uniform float uFovMult;',
    'uniform vec3 uCamPos;',
    'uniform vec3 uCamX;',
    'uniform vec3 uCamY;',
    'uniform vec3 uCamZ;',
    'uniform vec3 uCamVel;',
    'uniform sampler2D uDiskTex;',
    'uniform sampler2D uSpectrumTex;',
    'const float PI = 3.141592653589793;',
    'const float TWO_PI = 6.283185307179586;',
    'const int NSTEPS = 64;',
    'const float MAX_REVOLUTIONS = 2.0;',
    'const float ACCRETION_MIN_R = 1.5;',
    'const float DISK_OUTER = 13.0;',
    'const float DISK_WIDTH = 11.5;',
    'const float DISK_TEMP = 8075.0;',
    'const float DISK_SPEED = 4.06;',
    'const float SPOT_STRENGTH = 4.0;',
    'const float SPEC_TEMP_RANGE = 65504.0;',
    'const float SPEC_RATIO_RANGE = 6.480533;',
    'float vhash(vec3 p) {',
    '  p = fract(p * 0.3183099 + 0.1);',
    '  p *= 17.0;',
    '  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));',
    '}',
    'float vnoise(vec3 x) {',
    '  vec3 i = floor(x), f = fract(x);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float a = mix(vhash(i), vhash(i + vec3(1.0, 0.0, 0.0)), f.x);',
    '  float b = mix(vhash(i + vec3(0.0, 1.0, 0.0)), vhash(i + vec3(1.0, 1.0, 0.0)), f.x);',
    '  float c = mix(vhash(i + vec3(0.0, 0.0, 1.0)), vhash(i + vec3(1.0, 0.0, 1.0)), f.x);',
    '  float d = mix(vhash(i + vec3(0.0, 1.0, 1.0)), vhash(i + vec3(1.0, 1.0, 1.0)), f.x);',
    '  return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);',
    '}',
    'float vfbm(vec3 p) {',
    '  float a = 0.5, s = 0.0;',
    '  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.07 + 5.3; a *= 0.5; }',
    '  return s;',
    '}',
    'float diskGas(float r, float ang, float dtEpoch, float seed) {',
    '  float omega = DISK_SPEED * sqrt(0.5 / (r * r * r));',
    '  float a = ang - omega * dtEpoch;',
    '  vec3 q = vec3(cos(a) * 2.2, sin(a) * 2.2, log(r) * 7.0 + seed);',
    '  float n = vfbm(q);',
    '  return n + 0.5 * vfbm(q * 2.6 + vec3(n * 2.0));',
    '}',
    'vec2 rayAdvance(vec2 state, float h) {',
    '  float u = state.x, du = state.y;',
    '  vec2 a = vec2(du, -u * (1.0 - 1.5 * u));',
    '  vec2 bs = state + 0.5 * h * a;',
    '  vec2 b = vec2(bs.y, -bs.x * (1.0 - 1.5 * bs.x));',
    '  vec2 cs = state + 0.5 * h * b;',
    '  vec2 c = vec2(cs.y, -cs.x * (1.0 - 1.5 * cs.x));',
    '  vec2 ds = state + h * c;',
    '  vec2 d = vec2(ds.y, -ds.x * (1.0 - 1.5 * ds.x));',
    '  return state + h * (a + 2.0 * b + 2.0 * c + d) / 6.0;',
    '}',
    'vec3 lorentzTransform(vec3 mv, vec3 fv) {',
    '  float v = length(fv);',
    '  if (v <= 0.0) return mv;',
    '  vec3 va = -fv / v;',
    '  float gamma = 1.0 / sqrt(1.0 - v * v);',
    '  float mp = dot(mv, va);',
    '  vec3 mperp = mv - va * mp;',
    '  return (va * (mp + v) + mperp / gamma) / (1.0 + v * mp);',
    '}',
    'vec4 blackBody(float temp) {',
    '  return texture(uSpectrumTex, vec2(clamp(temp / SPEC_TEMP_RANGE, 0.001, 0.999), 1.0));',
    '}',
    'vec3 packHdr(vec3 c) {',
    '  vec3 v = max(c, vec3(0.0));',
    '  return v / (1.0 + v);',
    '}',
    'void main() {',
    '  vec2 p = -1.0 + 2.0 * gl_FragCoord.xy / uResolution.xy;',
    '  p.y *= uResolution.y / uResolution.x;',
    '  vec3 pos = uCamPos;',
    '  vec3 ray = normalize(p.x * uCamX + p.y * uCamY + uFovMult * uCamZ);',
    '  ray = lorentzTransform(ray, uCamVel);',
    '  float camV2 = clamp(dot(uCamVel, uCamVel), 0.0, 0.85);',
    '  float gammaCam = 1.0 / sqrt(1.0 - camV2);',
    '  float rayDoppler = max(0.25, gammaCam * (1.0 + dot(ray, -uCamVel)));',
    '  float rayIntensity = 1.0 / (rayDoppler * rayDoppler * rayDoppler);',
    '  float u = 1.0 / length(pos);',
    '  float u0 = u;',
    '  vec3 normalVec = normalize(pos);',
    '  vec3 tanCross = cross(normalVec, ray);',
    '  vec3 tangentVec = length(tanCross) > 1e-6 ? normalize(cross(tanCross, normalVec)) : vec3(0.0, 1.0, 0.0);',
    '  float rtDot = dot(ray, tangentVec);',
    '  float du = abs(rtDot) > 1e-5 ? (-dot(ray, normalVec) / rtDot * u) : 0.0;',
    '  float du0 = du;',
    '  float sinPsi = clamp(length(tanCross), 0.0, 1.0);',
    '  float impactB = sinPsi / (u0 * sqrt(max(1.0 - u0 * sinPsi * sinPsi, 1e-4)));',
    '  float phi = 0.0;',
    '  float t = uTime;',
    '  float dt = 1.0;',
    '  vec3 oldPos = pos - ray;',
    '  float trans = 1.0;',
    '  vec3 bhCol = vec3(0.0);',
    '  float lastU = u, lastDu = du, lastPhi = 0.0;',
    '  float stepSz = MAX_REVOLUTIONS * TWO_PI / float(NSTEPS);',
    '  for (int j = 0; j < NSTEPS; j++) {',
    '    lastU = u; lastDu = du; lastPhi = phi;',
    '    float h = MAX_REVOLUTIONS * TWO_PI / float(NSTEPS);',
    '    float maxRel = (1.0 - log(max(u, 1e-4))) * 10.0 / float(NSTEPS);',
    '    if ((du > 0.0 || (du0 < 0.0 && u0 / max(u, 1e-5) < 5.0)) && abs(du) > abs(maxRel * u) / h) {',
    '      h = maxRel * u / max(abs(du), 1e-5);',
    '    }',
    '    stepSz = h;',
    '    dt = sqrt(du * du + u * u * (1.0 - u)) / max(u * u * (1.0 - u), 1e-5) * h;',
    '    vec2 nxt = rayAdvance(vec2(u, du), h);',
    '    u = nxt.x; du = nxt.y;',
    '    if (u < 0.0) break;',
    '    phi += h;',
    '    oldPos = pos;',
    '    pos = (cos(phi) * normalVec + sin(phi) * tangentVec) / max(u, 1e-5);',
    '    ray = pos - oldPos;',
    '    float rayL = length(ray);',
    '    float blend = 1.0 / (1.0 + exp(-(1.0 / max(u, 1e-5) - 8.0)));',
    '    dt = blend * rayL + (1.0 - blend) * dt;',
    '    if (oldPos.z * pos.z < 0.0) {',
    '      float denomZ = abs(ray.z) > 1e-6 ? ray.z : (ray.z >= 0.0 ? 1e-6 : -1e-6);',
    '      float accT = clamp(-oldPos.z / denomZ, 0.0, 1.0);',
    '      vec3 isec = oldPos + ray * accT;',
    '      float r = length(isec);',
    '      if (r > ACCRETION_MIN_R && r < DISK_OUTER * 1.25) {',
    '        float phiTex = atan(isec.x, isec.y) / PI * 0.5 + 0.5;',
    '        float rTex = (r - ACCRETION_MIN_R) / DISK_WIDTH;',
    '        vec4 diskTex = texture(uDiskTex, vec2(min(rTex, 1.0), phiTex));',
    '        vec3 accV = vec3(-isec.y, isec.x, 0.0) / sqrt(max(2.0 * (r - 1.0), 0.1)) / (r * r);',
    '        float gammaD = 1.0 / sqrt(max(1.0 - dot(accV, accV), 0.04));',
    '        float dopplerD = max(0.25, gammaD * (1.0 + dot(ray / max(rayL, 1e-5), accV)));',
    '        float tHit = t - dt * accT;',
    '        float ang = atan(isec.y, isec.x);',
    '        float c1 = tHit / 90.0, c2 = c1 + 0.5;',
    '        float f1 = fract(c1), f2 = fract(c2);',
    '        float w1 = 1.0 - abs(2.0 * f1 - 1.0), w2 = 1.0 - w1;',
    '        float g1 = diskGas(r, ang, f1 * 90.0, 13.1 * floor(c1));',
    '        float g2 = diskGas(r, ang, f2 * 90.0, 13.1 * floor(c2) + 57.0);',
    '        float gGas = 0.75 + ((g1 - 0.75) * w1 + (g2 - 0.75) * w2) / max(sqrt(w1 * w1 + w2 * w2), 1e-4);',
    '        float clump = smoothstep(0.45, 1.15, gGas);',
    '        diskTex *= 0.25 + 1.6 * clump;',
    '        float edgeR = r * (1.0 - 0.18 * (gGas - 0.75));',
    '        float spot = 0.0;',
    '        for (int k = 0; k < 3; k++) {',
    '          float fk = float(k);',
    '          float rk = 3.4 + 1.9 * fk + 0.6 * sin(fk * 2.3);',
    '          float ok = DISK_SPEED * sqrt(0.5 / (rk * rk * rk));',
    '          float pk = fk * 2.1 + ok * tHit;',
    '          float dphi = mod(ang - pk + PI, TWO_PI) - PI;',
    '          float dr = (r - rk) / 0.35;',
    '          float ds = dphi * rk / 1.1;',
    '          spot += exp(-dr * dr - ds * ds) * (0.8 + 0.4 * sin(fk * 4.7 + tHit * 0.05));',
    '        }',
    '        spot *= SPOT_STRENGTH;',
    '        diskTex = pow(max(diskTex, vec4(0.0)), vec4(1.4)) * 1.5;',
    '        float qI = 3.0 / r;',
    '        float fNt = pow(qI, 0.75) * pow(max(1.0 - sqrt(qI), 0.0), 0.25) / 0.4880;',
    '        float fPl = 0.45 * exp(-pow((r - 3.0) / 0.7, 2.0));',
    '        float fProf = max(fNt, fPl);',
    '        float temp = DISK_TEMP * fProf;',
    '        float inten = 0.9 * 3.5 * fProf * fProf * fProf * fProf;',
    '        diskTex *= 1.0 - smoothstep(0.65 * DISK_OUTER, 1.05 * DISK_OUTER, edgeR);',
    '        inten *= 1.0 + 3.0 * spot;',
    '        temp *= 1.0 + 0.35 * spot;',
    '        diskTex += vec4(0.35 * spot);',
    '        float gGrav = sqrt(max(1.0 - 1.0 / r, 0.0) / max(1.0 - u0, 1e-4));',
    '        temp *= gGrav;',
    '        inten *= gGrav * gGrav * gGrav;',
    '        inten /= dopplerD * dopplerD * dopplerD;',
    '        temp /= rayDoppler * dopplerD;',
    '        vec4 spec = blackBody(temp);',
    '        vec3 layer = diskTex.rgb * inten * spec.rgb;',
    '        bhCol += layer * trans;',
    '      }',
    '    }',
    '    t -= dt;',
    '    if (u > 1.0) break;',
    '  }',
    '  vec3 esc = normalize(pos - oldPos);',
    '  if (u < 0.0) {',
    '    float x = clamp(lastU / max(-lastDu, 1e-6), 0.0, stepSz);',
    '    for (int rfi = 0; rfi < 3; rfi++) {',
    '      vec2 er = rayAdvance(vec2(lastU, lastDu), x);',
    '      x = clamp(x - er.x / min(er.y, -1e-6), 0.0, stepSz);',
    '    }',
    '    float pa = lastPhi + x;',
    '    esc = normalize(cos(pa) * normalVec + sin(pa) * tangentVec);',
    '  }',
    '  mat3 rot45 = mat3(0.0, 0.70710678, 0.70710678, 1.0, 0.0, 0.0, 0.0, 0.70710678, -0.70710678);',
    '  vec3 gdir = rot45 * esc;',
    '  float captured = u >= 1.0 ? 1.0 : 0.0;',
    '  float bxRing = abs(impactB - 2.598076) / 2.598076;',
    '  float pRing = exp(-bxRing / 0.046) * smoothstep(0.55, 0.90, 1.0 - u0 * 2.2) * (1.0 - 0.62 * captured);',
    '  bhCol += vec3(0.45, 0.88, 1.0) * pRing * 0.76;',
    '  /* Smooth sweeping StudioBraille celestial topography (low-freq octaves: crisp continuous ribbons) */',
    '  vec3 wIso = vec3(vnoise(gdir * 1.35 + vec3(uIsoPhase * 0.10, 1.7, 3.2)), vnoise(gdir * 1.35 + vec3(9.2, -uIsoPhase * 0.08, 4.1)), vnoise(gdir * 1.35 + vec3(5.3, 6.1, uIsoPhase * 0.07)));',
    '  vec3 qIso = gdir * 2.05 + (wIso - 0.5) * 1.15;',
    '  float e1 = vnoise(qIso + vec3(uIsoPhase * 0.04, -uIsoPhase * 0.03, 0.0));',
    '  float e2 = vnoise(qIso * 2.02 + vec3(14.3, 9.7, 5.1)) * 0.36;',
    '  float e3 = vnoise(qIso * 4.05 + vec3(26.8, 19.5, 11.2)) * 0.08;',
    '  float eIso = (e1 + e2 + e3) / 1.44;',
    '  float phiField = eIso * 9.5 + atan(gdir.y, gdir.x) * 0.35 + asin(clamp(gdir.z, -1.0, 1.0)) * 0.55;',
    '  float cssPerTex = uCssSize.x / max(uResolution.x, 1.0);',
    '  float gCss = clamp(length(vec2(dFdx(phiField), dFdy(phiField))) / max(cssPerTex, 0.25), 0.011, 0.14);',
    '  float kIso = round(phiField);',
    '  int mod3 = int(mod(mod(kIso, 3.0) + 3.0, 3.0));',
    '  float bandAlpha = mod3 == 0 ? 1.0 : (mod3 == 1 ? 0.84 : 0.72);',
    '  float halfWCss = mod3 == 0 ? 15.5 : 12.5;',
    '  float dCss = abs(phiField - kIso) / gCss;',
    '  float isoClose = clamp(1.0 - dCss / halfWCss, 0.0, 1.0);',
    '  /* Orthogonal low-frequency tangential brightness wave along every lensed isoline */',
    '  vec3 tDir = vec3(gdir.y * 0.80 - gdir.z * 0.60, gdir.z * 0.80 + gdir.y * 0.60, gdir.x);',
    '  vec3 tQ = tDir * 2.05 + vec3(19.4 + uIsoPhase * 0.05, 37.2 - uIsoPhase * 0.04, 11.8);',
    '  float tRaw = (vnoise(tQ) + 0.38 * vnoise(tQ * 2.05 + vec3(41.3, 17.9, 63.1))) / 1.38;',
    '  float tangentGain = 0.24 + 0.76 * pow(smoothstep(0.22, 0.74, tRaw), 1.08);',
    '  float dotGain = 0.62 + 0.38 * tangentGain;',
    '  float isoLum = pow(isoClose, 0.92) * dotGain;',
    '  float isoVis = (1.0 - captured) * smoothstep(0.10, 0.02, u) * smoothstep(0.14, 0.03, gCss);',
    '  outBh = vec4(packHdr(bhCol * rayIntensity), captured);',
    '  outIso = vec4(isoLum, bandAlpha * tangentGain, tangentGain, isoVis);',
    '}'
  ].join('\n');

  /* Pass 2: Slop Loom Void / Light Cobalt Alabaster + Whole-Cell RAMP Braille Isolines & BH */
  var COMP_FS = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vUv;',
    'out vec4 fragColor;',
    'uniform sampler2D uBhTex;',
    'uniform sampler2D uIsoTex;',
    'uniform vec2 uCssSize;',
    'uniform float uDpr;',
    'uniform float uExposure;',
    'uniform float uReaderFade;',
    'uniform float uLightMode;',
    'uniform vec3 uInkTop;',
    'uniform vec3 uInkMid;',
    'uniform vec3 uInkBot;',
    'const int RAMP_BITS[9] = int[9](0x00, 0x02, 0x12, 0x32, 0x36, 0x76, 0xF6, 0xFE, 0xFF);',
    'vec3 unpackHdr(vec3 p) {',
    '  vec3 c = clamp(p, vec3(0.0), vec3(0.992));',
    '  return c / (1.0 - c);',
    '}',
    'vec3 toneMap(vec3 c, float expVal) {',
    '  float L = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-4);',
    '  vec3 th = c * (1.0 - exp(-L * expVal)) / L;',
    '  vec3 tc = vec3(1.0) - exp(-c * expVal);',
    '  vec3 t = mix(th, tc, 0.28 * smoothstep(1.4, 3.8, L));',
    '  return t / max(1.0, max(t.r, max(t.g, t.b)));',
    '}',
    'void main() {',
    '  vec2 cssBottom = gl_FragCoord.xy / max(uDpr, 0.5);',
    '  float cssTopY = max(0.0, uCssSize.y - cssBottom.y);',
    '  vec2 cellSize = vec2(8.0, 14.0);',
    '  vec2 cellCoord = vec2(cssBottom.x, cssTopY);',
    '  vec2 cellId = floor(cellCoord / cellSize);',
    '  vec2 cellLocal = cellCoord - cellId * cellSize;',
    '  int sx = cellLocal.x < 3.9 ? 0 : 1;',
    '  int sy = clamp(int(floor((cellLocal.y - 1.05) / 2.7)), 0, 3);',
    '  vec2 dotCenter = vec2(sx == 0 ? 2.4 : 5.4, 2.4 + float(sy) * 2.7);',
    '  vec2 dDot = abs(cellLocal - dotCenter);',
    '  float dotShape = (1.0 - smoothstep(0.76, 1.05, dDot.x)) * (1.0 - smoothstep(0.76, 1.05, dDot.y));',
    '  int bitIdx = (sy == 3) ? (6 + sx) : (sy + sx * 3);',
    '  int dotBit = 1 << bitIdx;',
    '  vec2 cellCenterTop = (cellId + 0.5) * cellSize;',
    '  vec2 cellUv = clamp(vec2(cellCenterTop.x / uCssSize.x, 1.0 - cellCenterTop.y / uCssSize.y), vec2(0.001), vec2(0.999));',
    '  /* Layer A: Clean Dark void (#07060d -> #040308) or Light Cobalt alabaster (#eef4fb) */',
    '  float captured = texture(uBhTex, vUv).a;',
    '  vec3 voidBase = uLightMode > 0.5 ? vec3(0.93333, 0.95686, 0.98431) : vec3(0.02745, 0.02353, 0.05098);',
    '  vec3 horBase = uLightMode > 0.5 ? voidBase : vec3(0.01569, 0.01176, 0.03137);',
    '  vec3 bg = mix(voidBase, horBase, smoothstep(0.20, 0.80, captured));',
    '  /* Layer C: Cell-quantized relativistic BH (5-sample peak preservation prevents photon-ring gaps) */',
    '  vec2 dUv = vec2(2.0 / uCssSize.x, -3.5 / uCssSize.y);',
    '  vec3 bhC0 = unpackHdr(texture(uBhTex, cellUv).rgb);',
    '  vec3 bhC1 = unpackHdr(texture(uBhTex, clamp(cellUv + vec2(-dUv.x, -dUv.y), vec2(0.001), vec2(0.999))).rgb);',
    '  vec3 bhC2 = unpackHdr(texture(uBhTex, clamp(cellUv + vec2( dUv.x, -dUv.y), vec2(0.001), vec2(0.999))).rgb);',
    '  vec3 bhC3 = unpackHdr(texture(uBhTex, clamp(cellUv + vec2(-dUv.x,  dUv.y), vec2(0.001), vec2(0.999))).rgb);',
    '  vec3 bhC4 = unpackHdr(texture(uBhTex, clamp(cellUv + vec2( dUv.x,  dUv.y), vec2(0.001), vec2(0.999))).rgb);',
    '  vec3 avgBh = (bhC0 * 2.0 + bhC1 + bhC2 + bhC3 + bhC4) / 6.0;',
    '  vec3 peakBh = max(bhC0, max(max(bhC1, bhC2), max(bhC3, bhC4)));',
    '  vec3 bhCellLin = mix(avgBh, peakBh, 0.45);',
    '  vec3 bhTone = toneMap(bhCellLin * 0.94, uExposure * 0.96);',
    '  float bhLum = max(dot(bhTone, vec3(0.26, 0.56, 0.18)), max(bhTone.r, max(bhTone.g, bhTone.b)) * 0.90);',
    '  float cellCap = texture(uBhTex, cellUv).a;',
    '  float bhCut = uLightMode > 0.5 ? 0.036 : 0.055;',
    '  float bhBoost = uLightMode > 0.5 ? 1.42 : 1.18;',
    '  int bhIdx = bhLum > bhCut ? clamp(int(floor(min(0.999, bhLum * bhBoost) * 8.0)) + 1, 1, 8) : 0;',
    '  float bhDotOn = ((RAMP_BITS[bhIdx] & dotBit) != 0) ? 1.0 : 0.0;',
    '  /* Layer B: Whole character-cell RAMP_BITS isolines (crisp gutters, zero sub-dot rounding) */',
    '  vec4 isoC = texture(uIsoTex, cellUv);',
    '  float isoEff = clamp(isoC.r * isoC.a * (0.48 + 0.52 * isoC.g) * 1.75, 0.0, 1.0);',
    '  int isoIdx = (bhIdx == 0 && cellCap < 0.55 && isoEff > 0.055) ? clamp(int(floor(min(0.999, isoEff) * 7.0)) + 1, 1, 7) : 0;',
    '  float isoOn = ((RAMP_BITS[isoIdx] & dotBit) != 0) ? 1.0 : 0.0;',
    '  float yFrac = clamp(1.0 - vUv.y, 0.0, 1.0);',
    '  vec3 inkCol = yFrac < 0.5 ? mix(uInkTop, uInkMid, yFrac * 2.0) : mix(uInkMid, uInkBot, (yFrac - 0.5) * 2.0);',
    '  float isoFrac = float(max(isoIdx - 1, 0)) / 6.0;',
    '  float isoCellAlpha = (isoIdx > 0) ? (0.30 + 0.70 * pow(isoFrac, 1.02)) * uReaderFade : 0.0;',
    '  vec3 isoCol = uLightMode > 0.5 ? inkCol : clamp(inkCol * 1.16, vec3(0.0), vec3(1.0));',
    '  vec3 col = mix(bg, isoCol, isoOn * dotShape * isoCellAlpha);',
    '  /* Thermal palette for BH Braille glyphs on Light Cobalt background */',
    '  vec3 lightCol0 = vec3(0.42, 0.20, 0.82);',
    '  vec3 lightCol1 = vec3(0.09, 0.30, 0.84);',
    '  vec3 lightCol2 = vec3(0.01, 0.45, 0.72);',
    '  vec3 lightCol3 = vec3(0.04, 0.52, 0.78);',
    '  vec3 lightThermal = bhLum < 0.38 ? mix(lightCol0, lightCol1, bhLum / 0.38) : (bhLum < 0.72 ? mix(lightCol1, lightCol2, (bhLum - 0.38) / 0.34) : mix(lightCol2, lightCol3, clamp((bhLum - 0.72) / 0.28, 0.0, 1.0)));',
    '  vec3 bhDarkCol = clamp(bhTone * 1.18 + inkCol * 0.08, vec3(0.0), vec3(1.0));',
    '  vec3 bhDotCol = uLightMode > 0.5 ? lightThermal : bhDarkCol;',
    '  vec3 bhGlow = unpackHdr(texture(uBhTex, vUv).rgb);',
    '  col += toneMap(bhGlow * 0.24, uExposure) * (uLightMode > 0.5 ? 0.0 : 0.07 * uReaderFade);',
    '  float bhDotAlpha = uLightMode > 0.5',
    '    ? clamp(mix(0.42 + 0.58 * pow(clamp(bhLum, 0.0, 1.0), 0.72), 0.58 + 0.42 * clamp(bhLum, 0.0, 1.0), smoothstep(0.25, 0.75, captured)), 0.0, 1.0) * uReaderFade',
    '    : clamp(0.36 + 0.64 * pow(clamp(bhLum, 0.0, 1.0), 0.76), 0.0, 0.98) * uReaderFade;',
    '  col = mix(col, bhDotCol, bhDotOn * dotShape * bhDotAlpha);',
    '  fragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  function v3(x, y, z) { return [x || 0, y || 0, z || 0]; }
  function vAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vLen(a) { return Math.hypot(a[0], a[1], a[2]); }
  function vCross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function vNorm(a) {
    var l = vLen(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }
  function rotY(v, rad) {
    var c = Math.cos(rad), s = Math.sin(rad);
    return [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
  }

  function orbitConstants(rp, ra) {
    if (!(rp > 1.0 && ra >= rp)) return null;
    var u1 = 1 / rp, u2 = 1 / ra, B;
    if (ra - rp < 1e-6) {
      if (rp <= 1.5) return null;
      B = (2 * rp - 3) / (rp * rp);
    } else {
      B = ((1 - u2) * u2 * u2 - (1 - u1) * u1 * u1) / (u2 - u1);
    }
    var A = (1 - u1) * (B + u1 * u1);
    var u3 = 1 - u1 - u2;
    if (!(B > 0) || !(u3 >= u1 - 1e-9)) return null;
    var L = 1 / Math.sqrt(B), E = Math.sqrt(A) * L;
    return { L: L, E: E, B: B, u1: u1, u2: u2 };
  }

  function createObserver() {
    var periapsis = 6.2;
    var apoapsis = 26.5;
    var inclination = 7.5;
    var pitch = 7.0;
    var yaw = -6.0;
    var wobblePitch = 3.0;
    var wobbleYaw = 5.2;
    var wobblePeriod = 89.5;
    var C = orbitConstants(periapsis, apoapsis) || orbitConstants(12, 12);

    var st = {
      C: C,
      u: C.u1,
      w: 0,
      phi: 0,
      time: 0,
      tau: 0,
      clock: 0,
      r: periapsis,
      pos: v3(periapsis, 0, 0),
      vel: v3(0, 0.25, 0),
      camX: v3(1, 0, 0),
      camY: v3(0, 0, 1),
      camZ: v3(0, 1, 0)
    };

    function advance(dtau) {
      var L = st.C.L, halfB = st.C.B * 0.5;
      function deriv(uu, ww) { return [ww, -uu + halfB + 1.5 * uu * uu]; }
      var rem = dtau;
      var guard = 0;
      while (rem > 1e-9 && guard++ < 4000) {
        var u = st.u;
        var h = Math.min(rem, 0.004 / Math.max(L * u * u, 1e-6));
        var dphi = L * u * u * h;
        var k1 = deriv(u, st.w);
        var k2 = deriv(u + dphi * 0.5 * k1[0], st.w + dphi * 0.5 * k1[1]);
        var k3 = deriv(u + dphi * 0.5 * k2[0], st.w + dphi * 0.5 * k2[1]);
        var k4 = deriv(u + dphi * k3[0], st.w + dphi * k3[1]);
        st.u += (dphi / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
        st.w += (dphi / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
        if (st.u > st.C.u1) st.u = st.C.u1;
        if (st.u < st.C.u2) st.u = st.C.u2;
        st.phi += dphi;
        st.time += (st.C.E / Math.max(1 - u, 1e-4)) * h;
        st.tau += h;
        rem -= h;
      }
    }

    function updateBasis() {
      var u = st.u, r = 1 / u, f = 1 - u;
      var c = Math.cos(st.phi), s = Math.sin(st.phi);
      var rhat = v3(c, s, 0);
      var that = v3(-s, c, 0);
      var gamma = st.C.E / Math.sqrt(Math.max(f, 1e-4));
      var rdot = -st.w * st.C.L;
      var vr = rdot / Math.sqrt(Math.max(f, 1e-4)) / gamma;
      var vt = (st.C.L * u) / gamma;
      var inc = inclination * DEG;

      st.pos = rotY(vScale(rhat, r), inc);
      st.vel = rotY(vAdd(vScale(rhat, vr), vScale(that, vt)), inc);
      st.r = r;

      var lookT = rotY(that, inc);
      var posNorm = vNorm(st.pos);
      var oy = vNorm(vSub(vScale(lookT, 0.5), posNorm));
      var oz = vNorm(vCross(st.pos, oy));
      var ox = vCross(oy, oz);

      var wk = (2 * Math.PI) / wobblePeriod;
      var tt = st.clock;
      var wp = wobblePitch * (0.75 * Math.sin(wk * tt) + 0.25 * Math.sin(wk * 2.618 * tt + 1.3));
      var wy = wobbleYaw * (0.7 * Math.sin(wk * 0.73 * tt + 0.5) + 0.3 * Math.sin(wk * 1.91 * tt + 2.1));
      var a = -(pitch + wp) * DEG;
      var b = -(yaw + wy) * DEG;
      var ca = Math.cos(a), sa = Math.sin(a);
      var cb = Math.cos(b), sb = Math.sin(b);

      /* Combine orbital frame with camera tilt matching main-page Matrix3 layout */
      function combine(lx, ly, lz) {
        return vAdd(vScale(ox, lx), vAdd(vScale(oy, ly), vScale(oz, lz)));
      }
      st.camX = combine(cb, sb, 0);
      st.camY = combine(sa * sb, -sa * cb, ca);
      st.camZ = combine(-ca * sb, ca * cb, sa);
    }

    /* Start mid-orbit so hole opens well framed and visibly glides closer/further */
    advance(62.0);
    st.clock = 4.0;
    updateBasis();

    return {
      state: st,
      step: function (wallDt, timeScale) {
        var dtScaled = wallDt * timeScale;
        if (dtScaled > 0) {
          advance(dtScaled);
          st.clock += dtScaled;
        }
        updateBasis();
      }
    };
  }

  function compileShader(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      var info = gl.getShaderInfoLog(sh) || 'Shader compile error';
      gl.deleteShader(sh);
      throw new Error(info);
    }
    return sh;
  }

  function linkProgram(gl, vsSrc, fsSrc) {
    var vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    var fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    var prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      var info = gl.getProgramInfoLog(prog) || 'Program link error';
      gl.deleteProgram(prog);
      throw new Error(info);
    }
    return prog;
  }

  function createColorTex(gl, w, h, pixels, clampEdge) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    var wrap = clampEdge ? gl.CLAMP_TO_EDGE : gl.REPEAT;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels || null);
    return tex;
  }

  /* Procedural fallback LUTs allow immediate frame-1 WebGL2 rendering without network delay */
  function makeFallbackSpectrum(gl) {
    var w = 256, h = 4;
    var data = new Uint8Array(w * h * 4);
    for (var x = 0; x < w; x++) {
      var t = x / (w - 1);
      var r = Math.min(255, Math.round(255 * Math.min(1, 0.35 + t * 2.2)));
      var g = Math.min(255, Math.round(255 * Math.min(1, t * 1.45)));
      var b = Math.min(255, Math.round(255 * Math.pow(t, 1.35)));
      for (var y = 0; y < h; y++) {
        var i = (y * w + x) * 4;
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = 255;
      }
    }
    return createColorTex(gl, w, h, data, true);
  }

  function makeFallbackDisk(gl) {
    var w = 128, h = 32;
    var data = new Uint8Array(w * h * 4);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var u = x / (w - 1);
        var ring = Math.sin(u * Math.PI) * (0.65 + 0.35 * Math.sin(u * 38.0 + y * 0.4));
        var v = Math.max(0, Math.min(255, Math.round(ring * 235)));
        var i = (y * w + x) * 4;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }
    }
    return createColorTex(gl, w, h, data, false);
  }

  function loadImageIntoTexture(gl, url, tex, clampEdge, onReady) {
    var img = new Image();
    img.onload = function () {
      try {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, clampEdge ? gl.CLAMP_TO_EDGE : gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (onReady) onReady();
      } catch (_) {
        /* Keep procedural fallback texture if security policy restricts pixel upload */
      }
    };
    img.onerror = function () {};
    img.src = url;
  }

  window.createSpaceBrailleBH = function (canvasEl, options) {
    options = options || {};
    var gl = canvasEl ? canvasEl.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true
    }) : null;

    var telemetry = {
      ready: false,
      webgl2: Boolean(gl),
      r: 0,
      phi: 0,
      frames: 0,
      timeScale: 0,
      lightMode: false,
      paused: false,
      error: null
    };
    window.__SIGNAL_SPACE_STATE__ = telemetry;

    if (!gl) {
      telemetry.error = 'WebGL2 unavailable';
      return {
        isAvailable: function () { return false; },
        setMode: function () {},
        setPaused: function () {},
        resize: function () {},
        dispose: function () {}
      };
    }

    var obs = createObserver();
    var vao = gl.createVertexArray();
    var vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    var rayProg, compProg;
    try {
      rayProg = linkProgram(gl, QUAD_VS, RAYTRACE_FS);
      compProg = linkProgram(gl, QUAD_VS, COMP_FS);
    } catch (err) {
      telemetry.error = String(err && err.message ? err.message : err);
      return {
        isAvailable: function () { return false; },
        setMode: function () {},
        setPaused: function () {},
        resize: function () {},
        dispose: function () {}
      };
    }

    [rayProg, compProg].forEach(function (prog) {
      var loc = gl.getAttribLocation(prog, 'aPos');
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      }
    });

    var specTex = makeFallbackSpectrum(gl);
    var diskTex = makeFallbackDisk(gl);

    var dirty = true;
    var assetBase = options.assetBase || '/img/';
    loadImageIntoTexture(gl, assetBase + 'spectra.png', specTex, true, function () { dirty = true; });
    loadImageIntoTexture(gl, assetBase + 'accretion-disk.png', diskTex, false, function () { dirty = true; });

    /* MRT render target textures for separate BH disk and lensed isolines */
    var mrtFbo = gl.createFramebuffer();
    var rtBh = createColorTex(gl, 2, 2, null, true);
    var rtIso = createColorTex(gl, 2, 2, null, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mrtFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rtBh, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, rtIso, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    var rayLoc = {
      uResolution: gl.getUniformLocation(rayProg, 'uResolution'),
      uCssSize: gl.getUniformLocation(rayProg, 'uCssSize'),
      uTime: gl.getUniformLocation(rayProg, 'uTime'),
      uIsoPhase: gl.getUniformLocation(rayProg, 'uIsoPhase'),
      uFovMult: gl.getUniformLocation(rayProg, 'uFovMult'),
      uCamPos: gl.getUniformLocation(rayProg, 'uCamPos'),
      uCamX: gl.getUniformLocation(rayProg, 'uCamX'),
      uCamY: gl.getUniformLocation(rayProg, 'uCamY'),
      uCamZ: gl.getUniformLocation(rayProg, 'uCamZ'),
      uCamVel: gl.getUniformLocation(rayProg, 'uCamVel'),
      uDiskTex: gl.getUniformLocation(rayProg, 'uDiskTex'),
      uSpectrumTex: gl.getUniformLocation(rayProg, 'uSpectrumTex')
    };

    var compLoc = {
      uBhTex: gl.getUniformLocation(compProg, 'uBhTex'),
      uIsoTex: gl.getUniformLocation(compProg, 'uIsoTex'),
      uCssSize: gl.getUniformLocation(compProg, 'uCssSize'),
      uDpr: gl.getUniformLocation(compProg, 'uDpr'),
      uExposure: gl.getUniformLocation(compProg, 'uExposure'),
      uReaderFade: gl.getUniformLocation(compProg, 'uReaderFade'),
      uLightMode: gl.getUniformLocation(compProg, 'uLightMode'),
      uInkTop: gl.getUniformLocation(compProg, 'uInkTop'),
      uInkMid: gl.getUniformLocation(compProg, 'uInkMid'),
      uInkBot: gl.getUniformLocation(compProg, 'uInkBot')
    };

    var cssW = 1280, cssH = 720, dpr = 1, rtW = 960, rtH = 540;
    var active = false;
    var paused = false;
    var hasSized = false;
    var inkKey = 'slop-loom';
    var timeScale = 4.2;
    var frameInterval = 32;
    var readerFade = 1.0;
    var lightMode = false;
    var isoPhase = 0;
    var raf = 0;
    var lastT = 0;
    var lastDraw = 0;
    var disposed = false;
    var coarseQuery = window.matchMedia ? window.matchMedia('(hover: none) and (pointer: coarse)') : null;

    function isCoarseMobile() {
      return Boolean((coarseQuery && coarseQuery.matches) || (window.innerWidth || 1280) <= 768);
    }

    function syncSize(force) {
      if (!canvasEl || disposed) return;
      var nextW = Math.max(1, window.innerWidth || 1280);
      var nextH = Math.max(1, window.innerHeight || 720);
      var mobile = isCoarseMobile();
      /* Skip MRT texture reallocation on iOS Safari URL-bar or soft-keyboard height shifts */
      if (!force && mobile && hasSized && Math.abs(nextW - cssW) <= 1 && Math.abs(nextH - cssH) < 160) {
        return;
      }
      cssW = nextW;
      cssH = nextH;
      hasSized = true;
      dpr = mobile ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      var pw = Math.round(cssW * dpr);
      var ph = Math.round(cssH * dpr);
      if (canvasEl.width !== pw || canvasEl.height !== ph) {
        canvasEl.width = pw;
        canvasEl.height = ph;
      }
      var rtScale = mobile ? 0.45 : 0.72;
      var nextRtW = Math.max(240, Math.round(cssW * rtScale));
      var nextRtH = Math.max(160, Math.round(cssH * rtScale));
      if (nextRtW !== rtW || nextRtH !== rtH) {
        rtW = nextRtW;
        rtH = nextRtH;
        [rtBh, rtIso].forEach(function (tex) {
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, rtW, rtH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        });
      }
      dirty = true;
    }

    function renderFrame() {
      if (disposed) return;
      syncSize(false);
      var st = obs.state;
      var aspect = rtW / Math.max(1, rtH);
      var hfov = Math.min(Math.PI * 0.5, 2 * Math.atan(Math.tan(72 * DEG * 0.5) * aspect));
      var fovMult = 1 / Math.tan(hfov * 0.5);

      gl.bindVertexArray(vao);

      /* Pass 1: MRT Schwarzschild geodesic raytrace */
      gl.bindFramebuffer(gl.FRAMEBUFFER, mrtFbo);
      gl.viewport(0, 0, rtW, rtH);
      gl.useProgram(rayProg);
      gl.uniform2f(rayLoc.uResolution, rtW, rtH);
      gl.uniform2f(rayLoc.uCssSize, cssW, cssH);
      gl.uniform1f(rayLoc.uTime, st.time);
      gl.uniform1f(rayLoc.uIsoPhase, isoPhase);
      gl.uniform1f(rayLoc.uFovMult, fovMult);
      gl.uniform3f(rayLoc.uCamPos, st.pos[0], st.pos[1], st.pos[2]);
      gl.uniform3f(rayLoc.uCamX, st.camX[0], st.camX[1], st.camX[2]);
      gl.uniform3f(rayLoc.uCamY, st.camY[0], st.camY[1], st.camY[2]);
      gl.uniform3f(rayLoc.uCamZ, st.camZ[0], st.camZ[1], st.camZ[2]);
      gl.uniform3f(rayLoc.uCamVel, st.vel[0], st.vel[1], st.vel[2]);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, diskTex);
      gl.uniform1i(rayLoc.uDiskTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, specTex);
      gl.uniform1i(rayLoc.uSpectrumTex, 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      /* Pass 2: Fullscreen Slop Loom Void + Braille Isolines + Braille BH compositor */
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvasEl.width, canvasEl.height);
      gl.useProgram(compProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, rtBh);
      gl.uniform1i(compLoc.uBhTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, rtIso);
      gl.uniform1i(compLoc.uIsoTex, 1);
      gl.uniform2f(compLoc.uCssSize, cssW, cssH);
      gl.uniform1f(compLoc.uDpr, dpr);
      gl.uniform1f(compLoc.uExposure, 1.28);
      gl.uniform1f(compLoc.uReaderFade, readerFade);
      gl.uniform1f(compLoc.uLightMode, lightMode ? 1.0 : 0.0);

      var inkMap = lightMode ? INK_RGB_LIGHT : INK_RGB;
      var stops = inkMap[inkKey] || inkMap['slop-loom'];
      gl.uniform3f(compLoc.uInkTop, stops[0][0] / 255, stops[0][1] / 255, stops[0][2] / 255);
      gl.uniform3f(compLoc.uInkMid, stops[1][0] / 255, stops[1][1] / 255, stops[1][2] / 255);
      gl.uniform3f(compLoc.uInkBot, stops[2][0] / 255, stops[2][1] / 255, stops[2][2] / 255);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      telemetry.ready = true;
      telemetry.r = Math.round(st.r * 1000) / 1000;
      telemetry.phi = Math.round(st.phi * 1000) / 1000;
      telemetry.frames++;
      telemetry.timeScale = timeScale;
      telemetry.lightMode = lightMode;
      dirty = false;
    }

    function loop(now) {
      raf = 0;
      if (!active || paused || disposed) return;
      raf = requestAnimationFrame(loop);
      if (document.hidden) {
        lastT = now;
        return;
      }
      if (timeScale <= 0) {
        if (dirty) renderFrame();
        cancelAnimationFrame(raf);
        raf = 0;
        return;
      }
      var effectiveInterval = isCoarseMobile() ? Math.max(frameInterval, 55) : frameInterval;
      if (now - lastDraw < effectiveInterval) return;
      var dt = Math.min(0.08, Math.max(0.001, (now - lastT) * 0.001));
      lastT = now;
      lastDraw = now;

      obs.step(dt, timeScale);
      isoPhase += dt * (timeScale * 0.24);
      renderFrame();
    }

    function stopLoop() {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    }

    syncSize(true);
    telemetry.ready = true;

    return {
      isAvailable: function () { return true; },
      resize: function () {
        if (paused || !active) {
          dirty = true;
          return;
        }
        syncSize(true);
        renderFrame();
      },
      setMode: function (cfg) {
        cfg = cfg || {};
        active = Boolean(cfg.active);
        inkKey = INK_RGB[cfg.ink] ? cfg.ink : 'slop-loom';
        timeScale = typeof cfg.timeScale === 'number' ? cfg.timeScale : 4.2;
        frameInterval = typeof cfg.frameInterval === 'number' ? cfg.frameInterval : 32;
        readerFade = cfg.readerMode ? 0.80 : 0.92;
        lightMode = Boolean(cfg.lightMode);
        telemetry.paused = paused;
        if (!active) {
          stopLoop();
          return;
        }
        if (paused) {
          dirty = true;
          stopLoop();
          return;
        }
        renderFrame();
        stopLoop();
        if (timeScale > 0) {
          lastT = performance.now();
          lastDraw = lastT;
          raf = requestAnimationFrame(loop);
        }
      },
      setPaused: function (nextPaused) {
        var next = Boolean(nextPaused);
        if (paused === next) return;
        paused = next;
        telemetry.paused = paused;
        if (paused) {
          stopLoop();
          return;
        }
        if (active && !disposed) {
          if (dirty) renderFrame();
          if (timeScale > 0 && !raf) {
            lastT = performance.now();
            lastDraw = lastT;
            raf = requestAnimationFrame(loop);
          }
        }
      },
      dispose: function () {
        disposed = true;
        stopLoop();
        [specTex, diskTex, rtBh, rtIso].forEach(function (t) { gl.deleteTexture(t); });
        gl.deleteFramebuffer(mrtFbo);
        gl.deleteBuffer(vbo);
        gl.deleteVertexArray(vao);
        gl.deleteProgram(rayProg);
        gl.deleteProgram(compProg);
      }
    };
  };
})();
