/**
 * XenoCreature — Procedural Xenolithodes anatomy & multispectral material generator (GEN 31).
 * Preserves the hollow Voronoi-lattice chambers, Legendre/polyhedral spines & facets,
 * nose/tail lattice cones, concentric inner spheres, tripod arches, waist muscle sleeves &
 * elastomer skin, spine & peristaltic plasma core, Rosensweig-spiking hearts, 6-lobe brain,
 * space-colonization mycelial nerves, breathing pinecone plates, pleated radiator vanes,
 * 3 hinged cone grapplers, forked 3-finger tentacles with cilia brushes, and faithful
 * Headlamp (VIS) / heatCol (IR) / magCol (MAG) optical shaders.
 */
(function (global) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var PHI = (1 + Math.sqrt(5)) / 2;

  var POLY = {
    2: [[0, 1, 0], [0, -1, 0]],
    6: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
    12: [
      [0, 1, PHI], [0, -1, PHI], [0, 1, -PHI], [0, -1, -PHI],
      [1, PHI, 0], [-1, PHI, 0], [1, -PHI, 0], [-1, -PHI, 0],
      [PHI, 0, 1], [-PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, -1]
    ],
    20: (function () {
      var a = [];
      var signs = [-1, 1];
      for (var ix = 0; ix < 2; ix++) {
        for (var iy = 0; iy < 2; iy++) {
          for (var iz = 0; iz < 2; iz++) {
            a.push([signs[ix], signs[iy], signs[iz]]);
          }
        }
      }
      var inv = 1 / PHI;
      for (var s = 0; s < 2; s++) {
        for (var t = 0; t < 2; t++) {
          a.push([0, signs[s] * inv, signs[t] * PHI]);
          a.push([signs[s] * inv, signs[t] * PHI, 0]);
          a.push([signs[s] * PHI, 0, signs[t] * inv]);
        }
      }
      return a;
    })()
  };

  var CUBIC_8 = [
    [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
    [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]
  ];

  var LEG = {
    2: function (x) { return (3 * x * x - 1) * 0.5; },
    4: function (x) { var x2 = x * x; return (35 * x2 * x2 - 30 * x2 + 3) * 0.125; },
    6: function (x) { var x2 = x * x; var x4 = x2 * x2; return (231 * x4 * x2 - 315 * x4 + 105 * x2 - 5) * 0.0625; }
  };

  function smoothstep(a, b, x) {
    var t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // ---------- Shared GLSL building blocks (Three.js r160 WebGL2-compatible)
  var GLSL_NOISE = [
    'vec3 xr_h3(vec3 p){p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6)));return fract(sin(p)*43758.5453);}',
    'float xr_h1(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}',
    'vec2 xr_vorFast(vec3 x, float jit){vec3 p=floor(x),f=fract(x),o=step(0.5,f)-1.0;float d1=8.0,d2=8.0;',
    '  for(int k=0;k<2;k++)for(int j=0;j<2;j++)for(int i=0;i<2;i++){vec3 b=o+vec3(float(i),float(j),float(k));vec3 c=p+b;',
    '    vec3 r=b+(xr_h3(c)-0.5)*(jit*0.72)+0.5-f;float d=dot(r,r);if(d<d1){d2=d1;d1=d;}else if(d<d2){d2=d;}}',
    '  return vec2(sqrt(d1),sqrt(d2));}',
    'float xr_vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);',
    '  return mix(mix(mix(xr_h1(i),xr_h1(i+vec3(1,0,0)),f.x),mix(xr_h1(i+vec3(0,1,0)),xr_h1(i+vec3(1,1,0)),f.x),f.y),',
    '    mix(mix(xr_h1(i+vec3(0,0,1)),xr_h1(i+vec3(1,0,1)),f.x),mix(xr_h1(i+vec3(0,1,1)),xr_h1(i+vec3(1,1,1)),f.x),f.y),f.z);}'
  ].join('\n');

  var GLSL_SENSE_FN = [
    'vec3 xr_heatCol(float h){h=clamp(h,0.0,1.0);',
    '  vec3 a=vec3(0.0,0.0,0.02),b=vec3(0.22,0.02,0.32),c=vec3(0.86,0.22,0.06),d=vec3(1.0,0.8,0.25),e=vec3(1.0,1.0,0.92);',
    '  return h<0.25?mix(a,b,h/0.25):h<0.5?mix(b,c,(h-0.25)/0.25):h<0.8?mix(c,d,(h-0.5)/0.3):mix(d,e,(h-0.8)/0.2);}',
    'vec3 xr_magCol(float m){m=clamp(m,0.0,1.2);',
    '  vec3 a=vec3(0.0,0.004,0.012),b=vec3(0.03,0.05,0.28),c=vec3(0.1,0.75,0.95),d=vec3(0.92,1.0,1.0);',
    '  return m<0.3?mix(a,b,m/0.3):m<0.75?mix(b,c,(m-0.3)/0.45):mix(c,d,min(1.0,(m-0.75)/0.45));}'
  ].join('\n');

  var GLSL_BUMP = 'vec3 xr_bumpN(vec3 sp,vec3 sn,float h){vec3 sx=dFdx(sp),sy=dFdy(sp);vec3 r1=cross(sy,sn),r2=cross(sn,sx);float det=dot(sx,r1);vec2 dh=vec2(dFdx(h),dFdy(h));vec3 g=sign(det)*(dh.x*r1+dh.y*r2);return normalize(abs(det)*sn-g);}';

  var GLSL_IRI = function (seed, mask) {
    return [
      '{vec3 vdI=normalize(vViewPosition);float frI=1.0-abs(dot(normal,vdI));',
      'vec3 iriC=mix(vec3(0.52,0.26,0.9),vec3(0.16,0.82,0.5),0.5+0.5*sin(frI*10.0+' + seed + '));',
      'outgoingLight+=iriC*(length(reflectedLight.directSpecular)*1.4+length(reflectedLight.indirectSpecular)*0.9+pow(frI,4.0)*0.05)*uIri*(' + mask + ');}'
    ].join('\n');
  };

  var GLSL_MOIRE = [
    'uniform float uMo;uniform float uMoPh;uniform float uMoK;uniform float uMoAmp;uniform float uMoPulse;uniform float uBeat;uniform vec3 uSrc[6];uniform float uNSrc;',
    'float gMoPh;float gMoGr;',
    'float xr_moire(vec3 p,float closeK){',
    '  float k=uMoK,S=0.0;',
    '  for(int i=0;i<6;i++){if(float(i)>=uNSrc)break;float d=distance(p,uSrc[i]);S+=cos(k*d+1.7*float(i)+uMoPh*(0.25+0.11*float(i)))/(1.0+0.6*d);}',
    '  float Q=cos(k*1.13*dot(p,vec3(0.894,0.447,0.0))+uMoPh*0.21)+cos(k*1.13*dot(p,vec3(0.276,0.447,0.851))-uMoPh*0.17)+cos(k*1.13*dot(p,vec3(-0.724,0.447,0.526))+uMoPh*0.13);',
    '  float F=S*0.55+Q*0.19;float flip=cos(3.14159*uBeat);',
    '  float amp=(0.45+0.55*uMoPulse)*(0.4+0.6*abs(flip));',
    '  float crest=smoothstep(0.36,0.85,abs(F)*amp);',
    '  gMoPh=F*0.9*sign(flip)+dot(p,vec3(0.35,0.9,0.55))*0.45;',
    '  vec3 g=floor(p*140.0);gMoGr=0.4+0.6*step(0.4,fract(sin(dot(g,vec3(12.9898,78.233,37.719)))*43758.5453));',
    '  return uMo*uMoAmp*crest*gMoGr;}',
    'vec3 xr_thinFilm(float ph){return 0.5+0.5*cos(6.2832*(ph+vec3(0.0,0.33,0.67)));}'
  ].join('\n');

  var SKIN_COL = 'float thin=0.5+0.5*xr_vn(vMO*7.0);float frost=step(0.975,xr_h1(floor(vMO*260.0)))*smoothstep(0.45,0.8,xr_vn(vMO*3.0+3.1));vec3 skc=vec3(0.008,0.0075,0.007);skc=mix(skc,vec3(0.14,0.078,0.018),0.36*thin*(1.0-gLysSkin));skc=mix(skc,vec3(0.012,0.024,0.075),0.26*gAct*thin*(1.0-gLysSkin));skc=mix(skc,vec3(0.024,0.105,0.56),0.84*gLysSkin*(0.45+0.55*thin));skc=mix(skc,vec3(0.42,0.38,0.17),frost*0.45);';

  // Helper that appends faithful IR & MAG multispectral mixing right before fog_fragment
  function injectSenseShader(sh, shared, uniformsObj, options) {
    var senseKind = options.senseKind || 0; // 0=shell/plate, 1=core/brain/pulse, 2=muscle/nerve/tent, 3=greigite/grap/foil
    var hasRim = !!options.hasRim;

    sh.uniforms.uIR = shared.uIR;
    sh.uniforms.uMag = shared.uMag;
    sh.uniforms.uBeat = uniformsObj.beat;
    sh.uniforms.uMoPulse = uniformsObj.moPulse;
    sh.uniforms.uX0 = uniformsObj.xMin;
    sh.uniforms.uX1 = uniformsObj.xMax;
    sh.uniforms.uSenseHotBias = { value: senseKind === 1 ? 1.0 : senseKind === 2 ? 0.55 : 0.0 };

    // Ensure vSenseBody in creature space exists in vertex + fragment shader
    if (sh.vertexShader.indexOf('varying vec3 vSenseBody') === -1) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSenseBody;\nvarying vec3 vSenseV;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 _sb=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\n_sb=instanceMatrix*_sb;\n#endif\nvSenseBody=_sb.xyz;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvSenseV=-mvPosition.xyz;');
    }

    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uIR;\nuniform float uMag;\n' + (sh.fragmentShader.indexOf('uX0') >= 0 ? '' : 'uniform float uX0;\nuniform float uX1;\n') + 'uniform float uSenseHotBias;\nvarying vec3 vSenseBody;\nvarying vec3 vSenseV;\n' + (sh.fragmentShader.indexOf('uBeat') >= 0 ? '' : 'uniform float uBeat;\n') + (sh.fragmentShader.indexOf('uMoPulse') >= 0 ? '' : 'uniform float uMoPulse;\n') + GLSL_SENSE_FN)
      .replace('#include <fog_fragment>', [
        'if(uIR>0.001||uMag>0.001){',
        '  float _ax=clamp((vSenseBody.x-uX0)/max(0.1,uX1-uX0),0.0,1.0);',
        '  float _rr=length(vSenseBody.yz);',
        '  float _ph=fract(uBeat-_ax*1.3);',
        '  float _w=min(1.0,_ph/0.08)*exp(-_ph*3.5);',
        '  float _core=exp(-_rr*_rr/0.55);',
        '  float _fr=1.0-abs(dot(normalize(normal),normalize(vSenseV)));',
        '  vec3 _sCol=vec3(0.0);',
        '  if(uIR>0.001){',
        '    float _chGlow=pow(max(0.0,cos((_ax-0.5)*3.1416*2.0)),2.0);',
        '    float _h=0.22+uSenseHotBias*0.46*(0.7+0.3*uMoPulse)+0.22*_w*_core+0.14*_chGlow*_core-0.08*smoothstep(0.55,1.45,_rr);',
        '    _h+=0.05*sin(vSenseBody.x*6.0+uBeat*3.1416)*sin(vSenseBody.y*5.0-vSenseBody.z*4.0-uBeat*2.0);',
        '    _sCol=mix(_sCol,xr_heatCol(_h),uIR);',
        '  }',
        '  if(uMag>0.001){',
        '    float _rimG=' + (hasRim ? 'gLip*0.42' : (senseKind === 3 ? '0.28' : '0.0')) + ';',
        '    float _m=0.38+0.34*_fr*_fr+0.38*_w*exp(-_rr*_rr/0.25)+_rimG+uSenseHotBias*0.24;',
        '    _m+=0.09*cos(26.0*length(vSenseBody-vec3(uX0,0.0,0.0)))*cos(3.1416*uBeat);',
        '    _m*=0.76+0.24*uMoPulse;',
        '    _sCol=mix(_sCol,xr_magCol(_m),uMag);',
        '  }',
        '  float _mixS=clamp(uIR+uMag,0.0,1.0);',
        '  gl_FragColor.rgb=mix(gl_FragColor.rgb,_sCol,_mixS);',
        '}',
        '#include <fog_fragment>'
      ].join('\n'));
  }

  // ---------- Material Set Factory (shared uniforms across organism + optical modes)
  function createMaterialSet(THREE, shared, U) {
    function makePetalMat() {
      var m = new THREE.MeshStandardMaterial({
        color: 0x020202,
        roughness: 1,
        metalness: 0,
        envMapIntensity: 0.14,
        side: THREE.DoubleSide
      });
      m.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, {
          uIri: U.iri, uClose: U.close, uLys: U.lys,
          uMo: U.mo, uMoPh: U.moPh, uMoK: U.moK, uMoAmp: U.moAmp,
          uMoPulse: U.moPulse, uBeat: U.beat, uSrc: U.src, uNSrc: U.nsrc
        });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aImp;\nattribute vec2 puv;\nvarying float vImp;\nvarying vec2 vP;\nvarying vec3 vLoc;\nvarying vec3 vBody;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvImp=aImp;vP=puv;vLoc=position+vec3(aImp*31.0);\n#ifdef USE_INSTANCING\nvBody=(instanceMatrix*vec4(position,1.0)).xyz;\n#else\nvBody=position;\n#endif');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uIri;uniform float uClose;uniform float uLys;varying float vImp;varying vec2 vP;varying vec3 vLoc;varying vec3 vBody;\n' + GLSL_NOISE + '\n' + GLSL_MOIRE + '\n' + GLSL_BUMP + '\nfloat gRim;float gLys;float gMo;float gPH;')
          .replace('#include <color_fragment>', [
            '#include <color_fragment>',
            'float rim=clamp(smoothstep(0.74,0.99,abs(vP.y))+smoothstep(0.9,1.0,vP.x),0.0,1.0);gRim=rim;',
            'vec3 col=vec3(0.004);',
            'col=mix(col,vec3(0.06,0.045,0.032),rim*(0.18+0.55*vImp)*(1.0-0.55*uMo));',
            'float fl=step(0.986,xr_h1(floor(vLoc*150.0)))*step(0.6,vImp);col=mix(col,vec3(0.52,0.46,0.12),fl*0.7);',
            'float streak=smoothstep(0.62,0.9,xr_vn(vLoc*vec3(9.0,40.0,9.0)))*step(0.78,vImp);col=mix(col,vec3(0.03,0.026,0.02),streak);',
            'if(uClose>0.03){vec2 vc=xr_vorFast(vLoc*95.0,0.9);float cl=1.0-smoothstep(0.0,0.09,vc.y-vc.x);vec2 vk=xr_vorFast(vLoc*95.0+7.0,0.9);col+=vec3(0.028,0.028,0.034)*cl*uClose+vec3(0.012,0.01,0.008)*(1.0-smoothstep(0.0,0.25,vk.x))*uClose;}',
            'float ln=xr_vn(vLoc*22.0);float seam=max(rim,1.0-smoothstep(0.0,0.35,vP.x));',
            'gLys=smoothstep(0.0,0.22,uLys*1.7-(ln*0.6+(1.0-seam)*0.75));',
            'col=mix(col,vec3(0.014,0.013,0.012),0.72*gLys);',
            'col=mix(col,vec3(0.28,0.25,0.11),0.22*gLys*(1.0-rim));',
            'col=mix(col,vec3(0.02,0.088,0.46),0.45*gLys*seam*(1.0-vP.x)*ln);',
            'gPH=(0.6*pow(1.0-abs(vP.y),6.0)+0.25*pow(abs(cos(vP.y*11.0)),12.0)+0.2*smoothstep(0.55,1.0,abs(sin(vP.x*70.0+xr_vn(vLoc*30.0)*2.0))))*0.0035;',
            'gMo=xr_moire(vBody,uClose)*(1.0-gLys);col*=1.0-0.6*uMo;col*=mix(1.0,0.5+0.9*gMoGr,uMo*uClose);col=mix(col,mix(vec3(0.4),xr_thinFilm(gMoPh),0.8)*0.24,min(1.0,gMo));',
            'diffuseColor.rgb=col;'
          ].join('\n'))
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(mix(mix(1.0,0.42,gRim*(0.3+0.7*vImp)*(1.0-0.6*uMo)),0.42,min(1.0,gMo)),0.9,gLys);')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=xr_bumpN(-vViewPosition,normal,gPH);')
          .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{float trap=mix(0.14,1.0,clamp(max(gRim*(0.3+0.7*vImp),min(1.0,gMo*1.5)),0.0,1.0));reflectedLight.directSpecular*=trap;reflectedLight.indirectSpecular*=trap;}')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=mix(gRim*0.85*(1.0-0.7*uMo),0.75,min(1.0,gMo));')
          .replace('#include <opaque_fragment>', GLSL_IRI('vImp*9.0+gMo*3.0', '(gRim*0.75+step(0.72,vImp)*0.35+gMo*0.6)*(1.0-gLys)') + '\n#include <opaque_fragment>');
        injectSenseShader(sh, shared, U, { senseKind: 0, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_petal_v2'; };
      return m;
    }

    function makeSkelMat(o) {
      var m = new THREE.MeshStandardMaterial({
        color: 0x050505,
        metalness: 0.32,
        roughness: 0.9,
        side: THREE.DoubleSide,
        envMapIntensity: 0.65,
        flatShading: !!o.flat
      });
      m.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, {
          uIri: U.iri, uLys: U.lys, uCut: U.cut, uClose: U.close,
          uScale: { value: o.scale }, uW: { value: o.w }, uCutOK: { value: o.cut ? 1 : 0 },
          uJit: U.jit, uMo: U.mo, uMoPh: U.moPh, uMoK: U.moK, uMoAmp: U.moAmp,
          uMoPulse: U.moPulse, uBeat: U.beat, uSrc: U.src, uNSrc: U.nsrc
        });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj=position;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vObj;uniform float uIri;uniform float uLys;uniform float uCut;uniform float uCutOK;uniform float uClose;uniform float uScale;uniform float uW;uniform float uJit;\n' + GLSL_NOISE + '\n' + GLSL_BUMP + '\n' + GLSL_MOIRE + '\nfloat gE;float gL;float gLip;float gMo;float gH;float gV;')
          .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(uCut*uCutOK>0.5&&vObj.z>0.0)discard;\nvec2 vb=xr_vorFast(vObj*uScale,uJit);gE=vb.y-vb.x;if(gE>uW)discard;')
          .replace('#include <color_fragment>', [
            '#include <color_fragment>',
            'gLip=smoothstep(uW*0.38,uW,gE);',
            'float br=(1.0-smoothstep(0.0,uW*0.18,gE))*step(0.86,xr_h1(floor(vObj*uScale*0.55)));',
            'float ee=clamp(gE/uW,0.0,1.0);',
            'gV=(1.0-smoothstep(0.0,0.14,ee))*step(0.42,xr_h1(floor(vObj*uScale*0.5)+3.0))*(1.0-uLys);',
            'gH=sqrt(max(0.0,1.0-ee*ee))*0.35*uW/uScale+gV*0.003;',
            'vec3 col=vec3(0.005);',
            'col=mix(col,vec3(0.055,0.045,0.036),gLip*0.75);',
            'col=mix(col,vec3(0.32,0.2,0.09),br*0.58);',
            'float fl=step(0.992,xr_h1(floor(vObj*220.0)));col=mix(col,vec3(0.52,0.46,0.12),fl*0.65);',
            'if(uClose>0.03){vec2 vc=xr_vorFast(vObj*110.0,0.9);col+=vec3(0.03,0.03,0.036)*(1.0-smoothstep(0.0,0.09,vc.y-vc.x))*uClose;}',
            'gL=smoothstep(0.0,0.2,uLys*1.5-xr_vn(vObj*6.0)*0.9+gLip*0.15*uLys);',
            'col=mix(col,vec3(0.016,0.015,0.014),0.72*gL);',
            'col=mix(col,vec3(0.28,0.25,0.11),0.22*gL*(1.0-gLip));',
            'col=mix(col,vec3(0.02,0.088,0.46),0.32*gL*gLip);',
            'gMo=xr_moire(vObj,uClose)*(1.0-gL)*(1.0-gLip*0.5);col*=1.0-0.5*uMo;col=mix(col,mix(vec3(0.4),xr_thinFilm(gMoPh),0.8)*0.22,min(1.0,gMo));',
            'col=mix(col,vec3(0.22,0.135,0.04),gV*0.82*(1.0-0.6*gL));',
            'diffuseColor.rgb=col;'
          ].join('\n'))
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(mix(mix(mix(0.96,0.36,gLip*(1.0-0.5*uMo)),0.42,min(1.0,gMo)),0.3,gV),0.9,gL);')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=mix(mix(mix(0.06,0.86,gLip)*(1.0-0.6*uMo),0.75,min(1.0,gMo)),0.72,gV)*(1.0-0.7*gL);')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=xr_bumpN(-vViewPosition,normal,gH);')
          .replace('#include <opaque_fragment>', GLSL_IRI('gE*20.0+gMo*3.0', '(gLip*0.8+gMo*0.55)*(1.0-gL)') + '\n#include <opaque_fragment>');
        injectSenseShader(sh, shared, U, { senseKind: 0, hasRim: true });
      };
      m.customProgramCacheKey = function () { return 'xr_skel_' + o.scale + '_' + o.w + (o.flat ? '_f' : '') + (o.cut ? '_c' : ''); };
      return m;
    }

    function makePlasmaMat(swell, spike, beatSw, kind) {
      var tent = kind === 'tent';
      var mergedHeart = kind === 'heart';
      var m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.012, 0.014, 0.024),
        metalness: 0.94,
        roughness: 0.12,
        envMapIntensity: 1.5
      });
      m.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, {
          uTime: shared.uTime, uSw: { value: swell }, uSpk: { value: spike || 0 },
          uBSw: { value: beatSw || 0 }, uMoPulse: U.moPulse, uMo: U.mo, uLys: U.lys
        });
        if (tent) {
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float aT;\nattribute float aA;\nvarying float vT;\nvarying float vA;\nvarying vec3 vTO;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvT=aT;vA=aA;vTO=position;');
        }
        if (mergedHeart) {
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nattribute vec3 aUnit;\nattribute float aRad;');
        }
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uSw;\nuniform float uSpk;\nuniform float uBSw;\nuniform float uMoPulse;\nuniform float uMo;')
          .replace('#include <begin_vertex>', [
            '#include <begin_vertex>',
            'transformed+=normal*uSw*sin(9.0*position.x+uTime*1.7)*sin(7.0*position.y-uTime*1.1)*sin(8.0*position.z+uTime*0.9);',
            'transformed+=normal*uBSw*uMoPulse;',
            mergedHeart ? [
              'if(uSpk>0.0){vec3 u=normalize(aUnit);float md=-1.0;',
              '  for(int i=0;i<36;i++){float y=1.0-(float(i)+0.5)/18.0;float r=sqrt(max(0.0,1.0-y*y));float ph=float(i)*2.39996;md=max(md,dot(u,vec3(cos(ph)*r,y,sin(ph)*r)));}',
              '  float spk=pow(max(0.0,1.0-acos(clamp(md,-1.0,1.0))/0.28),1.7);transformed+=normal*aRad*uSpk*spk*smoothstep(0.08,0.6,uMoPulse)*uMo;}'
            ].join('\n') : (spike > 0 ? [
              'if(uSpk>0.0){vec3 u=normalize(position);float md=-1.0;',
              '  for(int i=0;i<36;i++){float y=1.0-(float(i)+0.5)/18.0;float r=sqrt(max(0.0,1.0-y*y));float ph=float(i)*2.39996;md=max(md,dot(u,vec3(cos(ph)*r,y,sin(ph)*r)));}',
              '  float spk=pow(max(0.0,1.0-acos(clamp(md,-1.0,1.0))/0.28),1.7);transformed+=normal*length(position)*uSpk*spk*smoothstep(0.08,0.6,uMoPulse)*uMo;}'
            ].join('\n') : '')
          ].join('\n'));

        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uLys;' + (tent ? 'varying float vT;varying float vA;varying vec3 vTO;\n' + GLSL_NOISE + '\n' + GLSL_BUMP + '\nfloat gRing;float gTH;float gFr;' : '') + '\nfloat gD;')
          .replace('#include <color_fragment>', '#include <color_fragment>\n' + (tent
            ? 'float rp=vT*16.0+xr_vn(vTO*2.5)*1.3;gRing=pow(0.5+0.5*cos(rp*6.2832),3.0)*(0.55+0.45*xr_vn(vTO*6.0));float fur=pow(abs(cos(vA*3.14159*12.0+xr_vn(vTO*9.0)*1.5)),18.0);gFr=step(0.975,xr_h1(floor(vTO*230.0)))*smoothstep(0.35,0.7,xr_vn(vTO*4.0+1.7))*(1.0-uLys);' +
              'gTH=(gRing*0.0016+fur*0.0009*(1.0-gRing)+xr_vn(vTO*90.0)*0.0009)*(1.0-0.65*vT);' +
              'diffuseColor.rgb=mix(vec3(0.012,0.011,0.012),vec3(0.032,0.026,0.019),gRing*0.35*(1.0-vT*0.6));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.42,0.38,0.17),gFr*0.3);' +
              'gD=smoothstep(0.0,0.25,uLys*1.6-(1.0-vT));vec3 _tClot=mix(vec3(0.068,0.070,0.074),vec3(0.022,0.098,0.48),gRing*0.62);diffuseColor.rgb=mix(diffuseColor.rgb,_tClot,0.92*gD);'
            : 'gD=smoothstep(0.18,0.85,uLys);diffuseColor.rgb=mix(vec3(0.012,0.014,0.024),vec3(0.072,0.074,0.078),gD);'))
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (tent ? 'roughnessFactor=mix(0.15,0.28,gRing*(1.0-vT*0.6))+0.3*gFr;' : '') + 'roughnessFactor=mix(roughnessFactor,' + (tent ? '0.94' : '0.96') + ',gD);')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (tent ? 'metalnessFactor=mix(0.78,0.62,gRing);' : '') + 'metalnessFactor=mix(metalnessFactor,' + (tent ? '0.03' : '0.02') + ',gD);')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (tent ? 'normal=xr_bumpN(-vViewPosition,normal,gTH);' : ''));
        injectSenseShader(sh, shared, U, { senseKind: tent ? 2 : 1, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_plasma_' + (kind || 'x'); };
      return m;
    }

    function makePulseMat(len, r) {
      var m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.012, 0.014, 0.026),
        metalness: 0.95,
        roughness: 0.1,
        envMapIntensity: 1.5
      });
      m.userData.perBuild = true;
      m.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, {
          uTime: shared.uTime, uLive: U.live, uBeat: U.beat,
          uLen: { value: len }, uR: { value: r }
        });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aS;uniform float uTime;uniform float uLive;uniform float uBeat;uniform float uLen;uniform float uR;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat ph=fract(uBeat-aS*uLen/1.1);float w=min(1.0,ph/0.06)*exp(-ph*4.0);transformed+=normal*uR*(0.55*w*uLive-0.12);');
        injectSenseShader(sh, shared, U, { senseKind: 1, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_pulse_' + len.toFixed(2); };
      return m;
    }

    function makeFoilMat() {
      var m = new THREE.MeshStandardMaterial({
        color: 0x040405,
        metalness: 0.9,
        roughness: 0.3,
        side: THREE.DoubleSide,
        envMapIntensity: 1.0
      });
      m.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, { uIri: U.iri, uFl: U.flut, uTime: shared.uTime });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vFO;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFO=position;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uIri;uniform float uFl;uniform float uTime;varying vec3 vFO;\n' + GLSL_NOISE)
          .replace('#include <opaque_fragment>', GLSL_IRI('vViewPosition.x*2.0', '0.55') + '\n{float sp=step(0.82,xr_h1(floor(vFO*260.0)+floor(uTime*14.0)));float lam=0.5+0.5*sin(dot(vFO,vec3(40.0,23.0,31.0)));outgoingLight+=vec3(0.55,0.58,0.62)*sp*uFl*(0.04+0.6*length(reflectedLight.directSpecular))*lam;}\n#include <opaque_fragment>');
        injectSenseShader(sh, shared, U, { senseKind: 3, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_foil'; };
      return m;
    }

    function makeMuscleMat() {
      var m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.34, 0.19, 0.042),
        metalness: 0.28,
        roughness: 0.52,
        envMapIntensity: 0.8
      });
      m.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, { uTime: shared.uTime, uAct: U.act, uLys: U.lys, uCut: U.cut });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aOff;uniform float uAct[32];varying vec2 vU2;varying float vAct;varying vec3 vMO;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvU2=uv;vAct=uAct[int(aOff+0.5)];vMO=position;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uLys;uniform float uCut;varying vec2 vU2;varying float vAct;varying vec3 vMO;\n' + GLSL_NOISE + '\nfloat gSt;float gAct;float gLysSkin;float gRd;float gSk;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ngSt=step(0.5,fract(vU2.x*60.0));gAct=vAct*smoothstep(vU2.x-0.18,vU2.x+0.02,vAct*1.2);gLysSkin=smoothstep(0.0,0.28,uLys*1.55-(1.0-vU2.x)*0.45);gRd=max(gAct*0.32,gLysSkin);\nvec3 fib=mix(mix(diffuseColor.rgb,vec3(0.14,0.09,0.03),gAct*0.35),vec3(0.024,0.105,0.56),gLysSkin)*mix(0.62,1.24,gSt);\n' + SKIN_COL + '\ngSk=1.0-step(0.5,uCut);diffuseColor.rgb=mix(fib,skc,gSk);')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(mix(0.7,0.35,gSt),0.62,gSk);')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=mix(mix(metalnessFactor,0.06,gRd),0.0,gSk);');
        injectSenseShader(sh, shared, U, { senseKind: 2, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_muscle'; };
      return m;
    }

    function makeNerveMat(sph) {
      var m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.032, 0.032, 0.04),
        metalness: 0.85,
        roughness: 0.3,
        envMapIntensity: 1.7
      });
      m.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, { uBeat: U.beat, uLive: U.live });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aD;uniform float uBeat;uniform float uLive;varying float vW;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat ph=fract(uBeat-aD*0.9);vW=smoothstep(0.0,0.05,ph)*exp(-ph*4.5)*uLive;' + (sph ? 'transformed*=1.0+0.45*vW;' : 'transformed.xz*=1.0+0.6*vW;'));
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vW;')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,0.1,vW);')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(0.015,0.028,0.06)*vW;');
        injectSenseShader(sh, shared, U, { senseKind: 2, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_nerve_' + (sph ? 1 : 0); };
      return m;
    }

    function makeSkinMat() {
      var m = new THREE.MeshStandardMaterial({
        color: 0x050505,
        roughness: 0.62,
        metalness: 0,
        envMapIntensity: 0.2,
        side: THREE.DoubleSide
      });
      m.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, { uAct: U.act, uLys: U.lys, uCut: U.cut, uX0: U.xMin, uX1: U.xMax });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aOff;uniform float uAct[32];varying vec2 vU2;varying float vAct;varying vec3 vMO;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvU2=uv;vAct=uAct[int(aOff+0.5)];vMO=position;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uLys;uniform float uCut;uniform float uX0;uniform float uX1;varying vec2 vU2;varying float vAct;varying vec3 vMO;\n' + GLSL_NOISE + '\n' + GLSL_BUMP + '\nfloat gAct;float gLysSkin;float gSH;')
          .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif(uCut>0.5&&vMO.z>0.0)discard;')
          .replace('#include <color_fragment>', '#include <color_fragment>\nfloat _axU=clamp((vMO.x-uX0)/max(0.2,uX1-uX0),0.0,1.0);gLysSkin=smoothstep(0.0,0.32,uLys*1.55-0.35*_axU);gAct=vAct;\n' + SKIN_COL + '\ndiffuseColor.rgb=skc;gSH=(0.55*pow(abs(sin(vU2.y*70.0+xr_vn(vMO*8.0)*4.0)),3.0)*(1.0-0.7*vAct)+0.45*xr_vn(vMO*60.0))*0.0016+frost*0.0025;')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=xr_bumpN(-vViewPosition,normal,gSH);');
        injectSenseShader(sh, shared, U, { senseKind: 2, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_skin'; };
      return m;
    }

    function makeGrapMat() {
      var m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.038, 0.032, 0.028),
        metalness: 0.9,
        roughness: 0.28,
        envMapIntensity: 1.15
      });
      m.onBeforeCompile = function (sh) {
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aT;attribute float aA;varying float vT;varying float vA;varying vec3 vGO;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvT=aT;vA=aA;vGO=position;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vT;varying float vA;varying vec3 vGO;\n' + GLSL_NOISE + '\n' + GLSL_BUMP + '\nfloat gJ;float gGH;')
          .replace('#include <color_fragment>', '#include <color_fragment>\nfloat jp=fract(vT*7.0);gJ=1.0-smoothstep(0.0,0.07,min(jp,1.0-jp));float wear=smoothstep(0.55,1.0,vT)*(0.5+0.5*xr_vn(vGO*30.0));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.095,0.066,0.038),wear*0.42);diffuseColor.rgb*=1.0-0.4*gJ;gGH=-gJ*0.0025+xr_vn(vGO*70.0)*0.0008+pow(abs(cos(vA*3.14159*6.0)),20.0)*0.0006;')
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,0.6,gJ);')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=xr_bumpN(-vViewPosition,normal,gGH);');
        injectSenseShader(sh, shared, U, { senseKind: 3, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_grap'; };
      return m;
    }

    function makeMetalMat(colorHex, roughness, metalness, keyTag) {
      var m = new THREE.MeshStandardMaterial({
        color: colorHex,
        metalness: metalness,
        roughness: roughness,
        envMapIntensity: 1.05
      });
      m.onBeforeCompile = function (sh) {
        injectSenseShader(sh, shared, U, { senseKind: 3, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_metal_' + keyTag; };
      return m;
    }

    function makeFilmMat() {
      var m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.01, 0.012, 0.02),
        metalness: 0.95,
        roughness: 0.12,
        envMapIntensity: 1.5,
        side: THREE.DoubleSide
      });
      m.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, { uCov: U.cov, uTime: U.time });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vO;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uCov;uniform float uTime;varying vec3 vO;\n' + GLSL_NOISE)
          .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nfloat cv=xr_vn(vO*7.0+uTime*0.3)*0.6+(1.0-normalize(vO).x)*0.5;if(cv>uCov*1.3)discard;');
        injectSenseShader(sh, shared, U, { senseKind: 3, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_film'; };
      return m;
    }

    function makePreyMat() {
      var m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.75, 0.55, 0.12),
        roughness: 0.25,
        metalness: 0.0,
        transparent: true,
        opacity: 0.72,
        emissive: new THREE.Color(0.18, 0.12, 0.02),
        side: THREE.DoubleSide,
        depthWrite: false
      });
      m.onBeforeCompile = function (sh) {
        injectSenseShader(sh, shared, U, { senseKind: 2, hasRim: false });
      };
      m.customProgramCacheKey = function () { return 'xr_prey_gel'; };
      return m;
    }

    return {
      spine: makeSkelMat({ scale: 30, w: 0.36, cut: true }),
      petal: makePetalMat(),
      latA: makeSkelMat({ scale: 7.0, w: 0.25, cut: true }),
      latB: makeSkelMat({ scale: 8.0, w: 0.26, cut: true }),
      latAF: makeSkelMat({ scale: 7.0, w: 0.25, cut: true, flat: true }),
      latBF: makeSkelMat({ scale: 8.0, w: 0.26, cut: true, flat: true }),
      latC: makeSkelMat({ scale: 14, w: 0.3, cut: false }),
      cage: makeSkelMat({ scale: 4.2, w: 0.14, cut: true }),
      coneF: makeSkelMat({ scale: 13, w: 0.33, cut: false, flat: true }),
      cone: makeSkelMat({ scale: 15, w: 0.32, cut: false }),
      tent: makePlasmaMat(0.004, 0, 0.007, 'tent'),
      core: makePlasmaMat(0.008, 0.72, 0.1, 'heart'),
      brain: makePlasmaMat(0.02, 0.55, 0.07, 'brain'),
      canal: makePlasmaMat(0.0, 0, 0.01, 'canal'),
      foil: makeFoilMat(),
      nerveC: makeNerveMat(false),
      nerveS: makeNerveMat(true),
      muscle: makeMuscleMat(),
      skin: makeSkinMat(),
      grap: makeGrapMat(),
      film: makeFilmMat(),
      prey: makePreyMat(),
      greig: makeMetalMat(new THREE.Color(0.042, 0.036, 0.03), 0.28, 0.9, 'greig'),
      bronzeDark: makeMetalMat(new THREE.Color(0.095, 0.068, 0.046), 0.32, 0.9, 'bronze'),
      vanta: makeMetalMat(0x020202, 1.0, 0.0, 'vanta')
    };
  }

  // ---------- Geometry helpers with fast analytical tube normals (zero per-frame GC)
  function createTubeGeo(THREE, n, m) {
    var g = new THREE.BufferGeometry();
    var count = (n + 1) * m;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    var idx = [];
    for (var i = 0; i < n; i++) {
      for (var j = 0; j < m; j++) {
        var a = i * m + j;
        var b = i * m + (j + 1) % m;
        var c = (i + 1) * m + j;
        var d = (i + 1) * m + (j + 1) % m;
        idx.push(a, b, c, b, d, c);
      }
    }
    g.setIndex(idx);
    var aT = new Float32Array(count);
    var aA = new Float32Array(count);
    for (var ii = 0; ii <= n; ii++) {
      for (var jj = 0; jj < m; jj++) {
        aT[ii * m + jj] = ii / n;
        aA[ii * m + jj] = jj / m;
      }
    }
    g.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    g.setAttribute('aA', new THREE.BufferAttribute(aA, 1));
    g.userData = { n: n, m: m };
    return g;
  }

  function tubeIntoFast(THREE, g, pts, r0, r1, ex, rib, scratch) {
    var n = g.userData.n;
    var m = g.userData.m;
    var pos = g.attributes.position.array;
    var nrm = g.attributes.normal.array;
    var T = scratch.T;
    var N = scratch.N;
    var B = scratch.B;
    var Pvec = scratch.P;

    T.subVectors(pts[1], pts[0]).normalize();
    if (Math.abs(T.y) > 0.9) N.set(1, 0, 0);
    else N.set(0, 1, 0);
    B.crossVectors(T, N).normalize();
    N.crossVectors(B, T).normalize();

    var expPow = ex || 0.85;
    var invN = 1 / n;
    for (var i = 0; i <= n; i++) {
      var Pt = pts[i];
      if (i > 0) {
        if (i < n) Pvec.subVectors(pts[i + 1], pts[i - 1]);
        else Pvec.subVectors(pts[i], pts[i - 1]);
        if (Pvec.lengthSq() > 1e-10) {
          Pvec.normalize();
          B.crossVectors(Pvec, N);
          if (B.lengthSq() > 1e-10) {
            B.normalize();
            N.crossVectors(B, Pvec).normalize();
          }
        }
      }
      var t = i * invN;
      var r = r0 + (r1 - r0) * Math.pow(t, expPow);
      if (rib) {
        var s = 0.5 + 0.5 * Math.cos(t * rib * TWO_PI);
        r *= 1 + 0.02 * s * s * s * s * (1 - 0.7 * t);
      }
      for (var j = 0; j < m; j++) {
        var a = (j / m) * TWO_PI;
        var ca = Math.cos(a);
        var sa = Math.sin(a);
        var nx = ca * N.x + sa * B.x;
        var ny = ca * N.y + sa * B.y;
        var nz = ca * N.z + sa * B.z;
        var k = (i * m + j) * 3;
        pos[k] = Pt.x + nx * r;
        pos[k + 1] = Pt.y + ny * r;
        pos[k + 2] = Pt.z + nz * r;
        nrm[k] = nx;
        nrm[k + 1] = ny;
        nrm[k + 2] = nz;
      }
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
  }

  function bezierPoint(p0, p1, p2, p3, t, out) {
    var u = 1 - t;
    var u2 = u * u;
    var t2 = t * t;
    return out.set(0, 0, 0)
      .addScaledVector(p0, u2 * u)
      .addScaledVector(p1, 3 * u2 * t)
      .addScaledVector(p2, 3 * u * t2)
      .addScaledVector(p3, t2 * t);
  }

  function mergeGeometries(THREE, list, withOff) {
    var nv = 0;
    var ni = 0;
    for (var i = 0; i < list.length; i++) {
      var g0 = list[i].g;
      nv += g0.attributes.position.count;
      ni += g0.index ? g0.index.count : g0.attributes.position.count;
    }
    var P = new Float32Array(nv * 3);
    var N = new Float32Array(nv * 3);
    var UV = new Float32Array(nv * 2);
    var O = withOff ? new Float32Array(nv) : null;
    var I = new Uint32Array(ni);
    var vo = 0;
    var io = 0;

    for (var j = 0; j < list.length; j++) {
      var item = list[j];
      var g = item.g;
      var c = g.attributes.position.count;
      P.set(g.attributes.position.array, vo * 3);
      if (g.attributes.normal) N.set(g.attributes.normal.array, vo * 3);
      if (g.attributes.uv) UV.set(g.attributes.uv.array, vo * 2);
      if (O) O.fill(item.off || 0, vo, vo + c);
      if (g.index) {
        var ix = g.index.array;
        for (var k = 0; k < ix.length; k++) I[io + k] = ix[k] + vo;
        io += ix.length;
      } else {
        for (var k2 = 0; k2 < c; k2++) I[io + k2] = vo + k2;
        io += c;
      }
      vo += c;
      g.dispose();
    }

    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(P, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    if (O) out.setAttribute('aOff', new THREE.BufferAttribute(O, 1));
    out.setIndex(new THREE.BufferAttribute(I, 1));
    return out;
  }

  // Compute full 5-shell dipole magnetic field geometry once (matches 010667b4 L=[1.2,1.8,2.6,3.7,5.2])
  function createDipoleFieldGeo(THREE) {
    var pts = [];
    var shells = [1.2, 1.8, 2.6, 3.7, 5.2];
    for (var sIdx = 0; sIdx < shells.length; sIdx++) {
      var L = shells[sIdx];
      for (var k = 0; k < 10; k++) {
        var az = (k / 10) * TWO_PI;
        var cz = Math.cos(az);
        var sz = Math.sin(az);
        for (var i = 0; i < 44; i++) {
          var t0 = 0.1 + (i / 44) * (Math.PI - 0.2);
          var t1 = 0.1 + ((i + 1) / 44) * (Math.PI - 0.2);
          var s0 = Math.sin(t0);
          var s1 = Math.sin(t1);
          var r0 = L * s0 * s0;
          var r1 = L * s1 * s1;
          pts.push(
            r0 * Math.cos(t0), r0 * s0 * cz, r0 * s0 * sz,
            r1 * Math.cos(t1), r1 * s1 * cz, r1 * s1 * sz
          );
        }
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }

  function build(genome, shared, options) {
    var THREE = global.CHOMP_THREE;
    var Genome = global.XenoGenome;
    options = options || {};
    var lod = options.lod || 'hero'; // 'hero' | 'npc'
    var isHero = lod === 'hero';

    var gNorm = Genome.safeNormalize(genome);
    var seed = gNorm.seed;
    var P = gNorm.P;

    var XA = new THREE.Vector3(1, 0, 0);
    var UPV = new THREE.Vector3(0, 1, 0);
    var V3 = THREE.Vector3;

    // Shared / per-creature uniforms
    var U = {
      iri: { value: 1 },
      close: { value: 0 },
      lys: { value: 0 },
      cut: { value: 0 },
      jit: { value: 0.9 },
      act: { value: new Float32Array(32) },
      mo: { value: 1 },
      moPh: { value: 0 },
      moK: { value: 40 },
      moAmp: { value: 0.5 },
      moPulse: { value: 0 },
      beat: { value: 0 },
      magPhase: { value: 0 },
      live: { value: 1 },
      flut: { value: 0 },
      cov: { value: 0 },
      time: { value: 0 },
      src: { value: [new V3(), new V3(), new V3(), new V3(), new V3(), new V3()] },
      nsrc: { value: 2 },
      xMin: { value: -2.0 },
      xMax: { value: 2.0 }
    };

    var MAT = createMaterialSet(THREE, shared, U);

    // Outer group (+Z forward in world), inner rig rotated -90 deg around Y (+X nose -> +Z forward)
    var outerGroup = new THREE.Group();
    var sizeScale = 0.55 + 0.9 * (P.rad === undefined ? 0.5 : P.rad);
    outerGroup.scale.setScalar(sizeScale);
    var bodyGroup = new THREE.Group();
    bodyGroup.rotation.y = -Math.PI / 2;
    outerGroup.add(bodyGroup);

    // Sub-streams matching specimen GEN 31 deterministically
    function sub(salt) {
      var s = (Math.imul(seed ^ 0x5bd1e995, 0x9E3779B1) + Math.imul(salt, 0x85EBCA6B)) | 0;
      return Genome.mulberry32(s);
    }

    var R = sub(1);
    var rr = function (a, b) { return a + (b - a) * R(); };
    var pick = function (arr) { return arr[Math.floor(R() * arr.length)]; };

    var orn = P.orn;
    var geoS = P.geo;
    var geo = P.geo * 1.5;
    var scl = lerp(0.67, 1.45, P.scl);
    U.jit.value = lerp(0.95, 0.0, geoS);

    var arch = pick(['spumellarian', 'spumellarian', 'cyrtoid', 'cyrtoid', 'spindle', 'stout']);
    var u9 = sub(9)();
    if (u9 < 0.13) arch = 'concentric';
    else if (u9 < 0.26) arch = 'tripod';
    if (P.arch) arch = P.arch;

    var CYR = arch === 'cyrtoid' || arch === 'tripod';
    var nCh = arch === 'tripod' ? 3
      : arch === 'concentric' ? 2
      : CYR ? pick([3, 3, 4])
      : arch === 'spumellarian' ? pick([2, 3, 3])
      : pick([2, 3]);

    var Wk = rr(0.82, 1.18);
    var gt = rr(-0.55, 0.55);
    var Lf = 0.55 + 0.9 * (P.len === undefined ? 0.5 : P.len);
    var Ng = 2 * (P.neck === undefined ? 0.5 : P.neck);
    var Fl = 2 * (P.flare === undefined ? 0.5 : P.flare);
    var Tp = 0.2 + 1.6 * (P.taper === undefined ? 0.5 : P.taper);

    var ch = [];
    for (var i = 0; i < nCh; i++) {
      var fr = nCh > 1 ? i / (nCh - 1) : 0;
      var G = Wk * (1 + gt * Tp * (fr - 0.5));
      var c;
      if (arch === 'concentric') {
        var R0 = (i === nCh - 1 ? rr(0.64, 0.74) : rr(0.3, 0.38)) * G;
        c = { ry: R0, rx: R0 * rr(0.96, 1.06), p: 2, e: 0.5, tau: 0, sk: 0, skq: -0.7, gap: rr(0.04, 0.1) };
      } else if (arch === 'tripod') {
        var R0t = [rr(0.3, 0.38), rr(0.6, 0.72), rr(0.27, 0.34)][i] * Wk;
        c = { ry: R0t, rx: R0t * rr(0.75, 0.95), p: rr(3, 5), e: rr(0.35, 0.5), tau: i === 1 ? rr(-0.55, -0.35) : rr(-0.2, 0.1), sk: 0, skq: -0.7, gap: rr(-0.2, -0.12) };
      } else if (CYR) {
        var R0c = rr(0.55, 0.7) * Wk * Math.max(0.18, 1 - rr(0.5, 0.65) * Tp * fr);
        c = { ry: R0c, rx: R0c * rr(0.6, 0.95), p: rr(4, 8), e: rr(0.25, 0.45), tau: rr(-0.6, -0.3), sk: i === 0 ? rr(0.18, 0.35) : (R() < 0.4 ? rr(0.04, 0.1) : 0), skq: i === 0 ? -0.8 : -0.72, gap: rr(-0.22, -0.12) };
      } else if (arch === 'spindle') {
        var R0s = rr(0.3, 0.44) * G;
        c = { ry: R0s, rx: R0s * rr(1.5, 2.3), p: rr(1.3, 2), e: rr(0.7, 1.0), tau: rr(-0.2, 0.2), sk: 0, skq: -0.7, gap: rr(0.06, 0.16) };
      } else if (arch === 'stout') {
        var R0st = rr(0.5, 0.64) * G;
        c = { ry: R0st, rx: R0st * rr(0.7, 0.9), p: rr(3, 6), e: 0.5, tau: rr(-0.2, 0.2), sk: R() < 0.3 ? rr(0.05, 0.12) : 0, skq: rr(-0.6, 0.6), gap: rr(0.05, 0.12) };
      } else {
        var big = i === 1;
        var R0b = (big ? rr(0.5, 0.62) : rr(0.3, 0.46)) * G;
        c = { ry: R0b, rx: R0b * rr(0.85, 1.15), p: 2, e: 0.5, tau: rr(-0.15, 0.15), sk: 0, skq: -0.7, gap: rr(0.1, 0.22) };
      }
      if (c.gap > 0) c.gap *= Ng;
      else c.gap += (Ng - 1) * 0.1;
      c.sk *= Fl;
      if (Fl > 1.2 && i === 0 && !c.sk) {
        c.sk = (Fl - 1) * 0.12;
        c.skq = -0.75;
      }
      ch.push(c);
    }

    function totalLen() {
      var sum = 0;
      for (var ii = 0; ii < ch.length; ii++) {
        sum += 2 * ch[ii].rx + (ii < ch.length - 1 ? ch[ii].gap : 0);
      }
      return sum;
    }
    function maxWid() {
      var mw = 0;
      for (var ii = 0; ii < ch.length; ii++) {
        mw = Math.max(mw, ch[ii].ry * (1 + (ch[ii].sk || 0)));
      }
      return 2 * mw;
    }
    if (arch !== 'concentric' && totalLen() < 1.7 * maxWid()) {
      var k1 = 1.7 * maxWid() / totalLen();
      ch.forEach(function (cc) { cc.rx *= k1; });
    }
    if (totalLen() > 2.9) {
      var k2 = 2.9 / totalLen();
      ch.forEach(function (cc) { cc.rx *= k2; });
    }
    ch.forEach(function (cc) { cc.rx *= Lf; });
    if (totalLen() < 1.15 * maxWid()) {
      var k3 = 1.15 * maxWid() / totalLen();
      ch.forEach(function (cc) { cc.rx *= k3; });
    }
    var creatureHitRadius = Math.max(0.75, Math.max(maxWid() * 0.72, totalLen() * 0.42)) * sizeScale;

    var bi = 0;
    for (var i2 = 1; i2 < ch.length; i2++) {
      if (ch[i2].ry > ch[bi].ry) bi = i2;
    }
    ch[bi].main = true;

    ch.forEach(function (cc) {
      cc.rz = cc.ry * rr(0.93, 1.07);
      cc.y = (R() - 0.5) * 0.06;
      cc.z = (R() - 0.5) * 0.06;
      cc.a = rr(0.04, 0.11) * (R() < 0.5 ? 1 : -1);
      cc.sset = pick(geo > 0.6 ? [12, 20, 20, 6] : cc.main ? [6, 12, 20, 12] : [2, 6, 12, 20]);
      cc.n = { 2: 2, 6: 4, 12: 6, 20: 6 }[cc.sset];
      var rot = new THREE.Quaternion().setFromAxisAngle(XA, R() * TWO_PI);
      cc.sp = POLY[cc.sset].map(function (v) { return new V3(v[0], v[1], v[2]).normalize().applyQuaternion(rot); });
      var fset = { 12: 20, 20: 12, 6: 8, 2: 8 }[cc.sset];
      var rawFn = fset === 8 ? CUBIC_8 : POLY[fset];
      cc.fn = rawFn.map(function (v) { return new V3(v[0], v[1], v[2]).normalize().applyQuaternion(rot); });
      cc.ps = fset === 8 ? 0.8 : 0.9;
      cc.bump = lerp(0.03, 0.09, orn) * rr(0.8, 1.2);
      cc.spL = lerp(0.15, 0.7, orn) * rr(0.8, 1.2);
    });

    ch[0].x = 0;
    for (var i3 = 1; i3 < nCh; i3++) {
      ch[i3].x = ch[i3 - 1].x + ch[i3 - 1].rx + ch[i3 - 1].gap + ch[i3].rx;
    }

    var f = ch[nCh - 1];
    var m = ch[bi];
    var r0 = ch[0];

    var profExact = function (cc, q) {
      if (q <= -1 || q >= 1) return 0;
      var aq = Math.abs(q);
      var r = Math.pow(Math.max(0, 1 - Math.pow(aq, cc.p)), cc.e) * Math.max(0.05, 1 + cc.tau * q);
      if (cc.sk) {
        var dq = (q - cc.skq) / 0.16;
        r += cc.sk * Math.exp(-dq * dq) * Math.sqrt(Math.max(0, 1 - Math.pow(aq, 8)));
      }
      return cc.ry * r;
    };

    // Fast precomputed 256-sample profile LUT per chamber (accelerates shellGeo 20x)
    var LUT_N = 256;
    ch.forEach(function (cc) {
      var arr = new Float32Array(LUT_N + 1);
      for (var k = 0; k <= LUT_N; k++) {
        arr[k] = profExact(cc, -1 + (2 * k) / LUT_N);
      }
      cc._lut = arr;
    });

    var prof = function (cc, q) {
      if (q <= -1 || q >= 1) return 0;
      var u = (q + 1) * 0.5 * LUT_N;
      var i0 = u | 0;
      if (i0 >= LUT_N) return cc._lut[LUT_N];
      var fr = u - i0;
      return cc._lut[i0] + (cc._lut[i0 + 1] - cc._lut[i0]) * fr;
    };

    var nSide = geo > 0.35 ? Math.round(lerp(12, 3, Math.min(1, (geo - 0.35) / 1.15))) : 48;
    var fc = {
      rb: Math.max(0.1, Math.min(f.ry * 0.75, prof(f, 0.7) * (CYR ? 0.8 : 1.02))),
      len: rr(0.45, 0.95) * (arch === 'spindle' || CYR ? 1.25 : arch === 'concentric' ? 0.75 : 1),
      og: lerp(1.35, 0.9, Math.min(1, geo))
    };
    var rc = {
      rb: Math.max(0.09, Math.min(r0.ry * 0.62, prof(r0, -0.72) * 0.95)),
      len: rr(0.3, 0.5),
      og: rr(0.8, 1.1)
    };
    fc.x = f.x + f.rx * 0.7;
    rc.x = r0.x - r0.rx * 0.72;
    var shift = -((rc.x - rc.len) + (fc.x + fc.len)) * 0.5;
    ch.forEach(function (cc) { cc.x += shift; });
    fc.x += shift;
    rc.x += shift;

    var nose = new V3(fc.x + fc.len, f.y, f.z);
    var tail = new V3(rc.x - rc.len, r0.y, r0.z);
    U.xMin.value = tail.x;
    U.xMax.value = nose.x;

    var radial = function (th) { return new V3(0, Math.cos(th), Math.sin(th)); };
    var dirOf = function (phi, th) {
      var sp = Math.sin(phi);
      return new V3(Math.cos(phi), sp * Math.cos(th), sp * Math.sin(th));
    };

    var gP = Math.min(1, Math.max(0, (geo - 0.25) / 0.95));
    var mod = function (cc, d) {
      var r = 1 + cc.a * LEG[cc.n](d.x) * (1 - 0.6 * gP);
      for (var si = 0; si < cc.sp.length; si++) {
        var dotv = d.dot(cc.sp[si]);
        r += cc.bump * (1 - 0.5 * gP) * Math.exp(-(1 - dotv) / 0.03);
      }
      if (gP > 0) {
        var mx = 0;
        for (var fi = 0; fi < cc.fn.length; fi++) {
          var q = d.dot(cc.fn[fi]);
          if (q > mx) mx = q;
        }
        r *= 1 + gP * (cc.ps / Math.max(0.3, mx) - 1);
      }
      return r;
    };

    var hitFast = function (cc, d) {
      var dr = Math.hypot(d.y, d.z * cc.ry / cc.rz);
      var tmax = Math.max(cc.rx, cc.ry * 1.5) * 1.3;
      var a = 0;
      var bb = tmax;
      var steps = 12;
      for (var si = 1; si <= steps; si++) {
        var t = (tmax * si) / steps;
        if (t * dr - prof(cc, (t * d.x) / cc.rx) >= 0) {
          bb = t;
          break;
        }
        a = t;
      }
      for (var bi2 = 0; bi2 < 7; bi2++) {
        var mid = (a + bb) * 0.5;
        if (mid * dr - prof(cc, (mid * d.x) / cc.rx) >= 0) bb = mid;
        else a = mid;
      }
      return (a + bb) * 0.5;
    };

    var surf = function (cc, d, k) {
      var dn = d.clone().normalize();
      var s = hitFast(cc, dn) * mod(cc, dn) * (k === undefined ? 1 : k);
      return dn.multiplyScalar(s).add(new V3(cc.x, cc.y, cc.z));
    };

    var frameC = function (cc, phi, th, k) {
      var p = surf(cc, dirOf(phi, th), k);
      var pf = surf(cc, dirOf(phi - 0.01, th), k).sub(surf(cc, dirOf(phi + 0.01, th), k)).normalize();
      var pt = surf(cc, dirOf(phi, th + 0.01), k).sub(surf(cc, dirOf(phi, th - 0.01), k));
      var n = new V3().crossVectors(pt, pf).normalize();
      if (n.dot(radial(th)) < 0 && Math.abs(Math.cos(phi)) < 0.95) n.negate();
      return { p: p, t: pf, n: n };
    };

    var facet = function (th) {
      if (nSide >= 40) return 1;
      var w = TWO_PI / nSide;
      var a = ((th % w) + w) % w - w * 0.5;
      return Math.cos(Math.PI / nSide) / Math.cos(a);
    };
    var coneR = function (cn, t) { return cn.rb * Math.pow(Math.max(0, 1 - t), cn.og); };
    var coneP = function (cn, t, th, k, sign, cy, cz, fac) {
      return new V3(cn.x + sign * cn.len * t, cy, cz)
        .addScaledVector(radial(th), coneR(cn, t) * (fac ? facet(th) : 1) * (k || 1));
    };

    // Wave sources on chamber walls (for Faraday moire interference)
    (function () {
      var hs = function (x) {
        var v = Math.sin(x * 12.9898 + seed * 0.001) * 43758.5453;
        return v - Math.floor(v);
      };
      for (var si = 0; si < 6; si++) {
        var cc = ch[si % nCh];
        var dv = new V3(hs(si * 3 + 1) - 0.5, hs(si * 3 + 2) - 0.5, hs(si * 3 + 3) - 0.5).normalize();
        U.src.value[si].set(dv.x * cc.rx * 0.9 + cc.x, dv.y * cc.ry * 0.9 + cc.y, dv.z * cc.rz * 0.9 + cc.z);
      }
      U.nsrc.value = 6;
    })();

    var segW = isHero ? 56 : 22;
    var segH = isHero ? 40 : 14;
    var shellGeo = function (cc, k) {
      var g = new THREE.SphereGeometry(1, segW, segH);
      var posAttr = g.attributes.position;
      var dv = new V3();
      for (var vi = 0; vi < posAttr.count; vi++) {
        dv.fromBufferAttribute(posAttr, vi).normalize();
        var s = surf(cc, dv, k);
        posAttr.setXYZ(vi, s.x, s.y, s.z);
      }
      g.computeVertexNormals();
      return g;
    };

    var faceted = geo > 0.75;
    var greigBatch = [];
    var bronzeBatch = [];
    var muscleList = [];
    var skinRings = [];
    var edgeList = [];
    var MG = 0;

    function bakeTransformToBatch(batch, g, pos, quat, sx, sy, sz) {
      var mat = new THREE.Matrix4().compose(pos, quat, new V3(sx, sy, sz));
      g.applyMatrix4(mat);
      batch.push({ g: g });
    }

    var addCord = function (pts, ra, rb, list, seg, offVal) {
      var crv = new THREE.CatmullRomCurve3(pts);
      var tSegs = seg || Math.max(5, pts.length * 4);
      var rSegs = isHero ? 6 : 4;
      var g = new THREE.TubeGeometry(crv, tSegs, 1, rSegs, false);
      var p = g.attributes.position;
      for (var ii = 0; ii <= tSegs; ii++) {
        var t = ii / tSegs;
        var ctr = crv.getPointAt(t);
        var rad = ra + (rb - ra) * t;
        for (var jj = 0; jj <= rSegs; jj++) {
          var idx = ii * (rSegs + 1) + jj;
          var vx = p.getX(idx) - ctr.x;
          var vy = p.getY(idx) - ctr.y;
          var vz = p.getZ(idx) - ctr.z;
          var vl = Math.hypot(vx, vy, vz) || 1;
          p.setXYZ(idx, ctr.x + (vx / vl) * rad, ctr.y + (vy / vl) * rad, ctr.z + (vz / vl) * rad);
        }
      }
      g.computeVertexNormals();
      list.push({ g: g, off: offVal !== undefined ? offVal : MG });
      return crv;
    };

    // 1. Hollow Voronoi lattice chambers + spines + polyhedral struts
    var qTmp = new THREE.Quaternion();
    ch.forEach(function (cc, ci) {
      var matCh = faceted ? (cc.main ? MAT.latAF : MAT.latBF) : (cc.main ? MAT.latA : MAT.latB);
      bodyGroup.add(new THREE.Mesh(shellGeo(cc, 1), matCh));

      cc.sp.forEach(function (v) {
        if (ci < nCh - 1 && v.x > 0.72) return;
        if (ci > 0 && v.x < -0.72) return;
        var base = surf(cc, v, 1);
        var L = cc.spL * (0.8 + R() * 0.4);
        var cg = new THREE.ConeGeometry(0.032, 1, geo > 0.5 ? 4 : (isHero ? 10 : 5));
        cg.translate(0, 0.5, 0);
        qTmp.setFromUnitVectors(UPV, v);
        bakeTransformToBatch(greigBatch, cg, base, qTmp, 1, L, 1);
      });
    });

    if (gP > 0.45) {
      ch.forEach(function (cc) {
        var V = cc.sp;
        var md = 9;
        for (var a = 0; a < V.length; a++) {
          for (var b = a + 1; b < V.length; b++) {
            md = Math.min(md, V[a].angleTo(V[b]));
          }
        }
        var sr = 0.026 * (0.6 + 0.8 * (gP - 0.45));
        for (var a2 = 0; a2 < V.length; a2++) {
          for (var b2 = a2 + 1; b2 < V.length; b2++) {
            if (V[a2].angleTo(V[b2]) > md * 1.08) continue;
            var pts = [];
            for (var q = 0; q <= 6; q++) {
              var dd = V[a2].clone().lerp(V[b2], q / 6).normalize();
              pts.push(surf(cc, dd, 1.015));
            }
            addCord(pts, sr, sr, edgeList, isHero ? 8 : 5, 0);
          }
        }
      });
    }

    // 2. Inter-chamber waists (lattice neck OR stricture collar) + muscle sleeves & elastomer skin
    var neckAnchor = new V3(m.x, m.y + m.ry * 0.5, m.z);
    for (var wi = 0; wi < nCh - 1; wi++) {
      MG = 2 + wi;
      var aCh = ch[wi];
      var cCh = ch[wi + 1];
      var cy = (aCh.y + cCh.y) * 0.5;
      var cz = (aCh.z + cCh.z) * 0.5;
      if (aCh.gap > 0.03) {
        var qa = 0.8;
        var nr = Math.max(0.05, Math.min(Math.min(aCh.ry, cCh.ry) * 0.4, 0.8 * prof(aCh, qa), 0.8 * prof(cCh, -qa)));
        var xa = aCh.x + aCh.rx * qa;
        var xc = cCh.x - cCh.rx * qa;
        var lpts = [];
        for (var lk = 0; lk <= 10; lk++) {
          var t = lk / 10;
          lpts.push(new THREE.Vector2(nr * (1 - 0.2 * Math.sin(Math.PI * t)), t * (xc - xa)));
        }
        var lg = new THREE.LatheGeometry(lpts, geo > 0.5 ? nSide : (isHero ? 32 : 14));
        lg.rotateZ(-Math.PI / 2);
        lg.translate(xa, cy, cz);
        bodyGroup.add(new THREE.Mesh(lg, MAT.latC));
        if (wi === 0) neckAnchor.set((xa + xc) * 0.5, cy + nr, cz);

        var ringCount = isHero ? 20 : 8;
        var ring = [];
        for (var rk = 0; rk < ringCount; rk++) {
          var th = (rk / ringCount) * TWO_PI;
          var p0 = surf(aCh, dirOf(0.62, th), 1.0);
          var p1 = surf(cCh, dirOf(Math.PI - 0.62, th + 0.6), 1.0);
          var mid = p0.clone().lerp(p1, 0.5);
          mid.y = (mid.y - cy) * 0.62 + cy;
          mid.z = (mid.z - cz) * 0.62 + cz;
          ring.push(addCord([p0, mid, p1], 0.022, 0.022, muscleList, isHero ? 8 : 5, MG));
        }
        skinRings.push({ curves: ring, off: MG, r: 0.03 });
      } else {
        var x0 = cCh.x - cCh.rx;
        var x1 = aCh.x + aCh.rx;
        var jx = (x0 + x1) * 0.5;
        var jr = 9;
        for (var qk = 0; qk <= 20; qk++) {
          var xx = x0 + ((x1 - x0) * qk) / 20;
          var rr2 = Math.max(prof(aCh, (xx - aCh.x) / aCh.rx), prof(cCh, (xx - cCh.x) / cCh.rx));
          if (rr2 < jr) { jr = rr2; jx = xx; }
        }
        jr = Math.max(0.08, jr);
        var tg = new THREE.TorusGeometry(jr * 1.02, 0.032, 6, geo > 0.5 ? nSide : (isHero ? 28 : 12));
        tg.rotateY(Math.PI / 2);
        tg.translate(jx, cy, cz);
        greigBatch.push({ g: tg });
        if (wi === 0) neckAnchor.set(jx, cy + jr, cz);

        var stRing = [];
        var stCount = isHero ? 16 : 8;
        for (var sk = 0; sk < stCount; sk++) {
          var sth = (sk / stCount) * TWO_PI;
          var sp0 = new V3(jx - 0.16, cy, cz).addScaledVector(radial(sth), Math.max(prof(aCh, (jx - 0.16 - aCh.x) / aCh.rx), prof(cCh, (jx - 0.16 - cCh.x) / cCh.rx)) * 0.97);
          var sp1 = new V3(jx + 0.16, cy, cz).addScaledVector(radial(sth + 0.4), Math.max(prof(aCh, (jx + 0.16 - aCh.x) / aCh.rx), prof(cCh, (jx + 0.16 - cCh.x) / cCh.rx)) * 0.97);
          var smid = sp0.clone().lerp(sp1, 0.5);
          smid.y = (smid.y - cy) * 0.9 + cy;
          smid.z = (smid.z - cz) * 0.9 + cz;
          stRing.push(addCord([sp0, smid, sp1], 0.02, 0.02, muscleList, 6, MG));
        }
        skinRings.push({ curves: stRing, off: MG, r: 0.028 });
      }
    }

    // 3. Axial lattice spine + peristaltic plasma core + greigite rings
    (function () {
      var pts = [new V3(rc.x - rc.len * 0.35, r0.y, r0.z)];
      ch.forEach(function (cc) { pts.push(new V3(cc.x, cc.y, cc.z)); });
      pts.push(new V3(fc.x + fc.len * 0.3, f.y, f.z));
      var crv = new THREE.CatmullRomCurve3(pts);
      var L = crv.getLength();
      var rB = 0.062;
      var rP = 0.036;
      var sSegs = Math.round(L * (isHero ? 32 : 14));
      var rSegs = isHero ? 10 : 6;

      bodyGroup.add(new THREE.Mesh(new THREE.TubeGeometry(crv, sSegs, rB, rSegs, false), MAT.spine));
      var pg = new THREE.TubeGeometry(crv, sSegs, rP, rSegs, false);
      var nV = pg.attributes.position.count;
      var aS = new Float32Array(nV);
      for (var ii = 0; ii <= sSegs; ii++) {
        for (var jj = 0; jj <= rSegs; jj++) {
          aS[ii * (rSegs + 1) + jj] = ii / sSegs;
        }
      }
      pg.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
      bodyGroup.add(new THREE.Mesh(pg, makePulseMatExported(L, rP)));

      var nR = Math.max(4, Math.round(L / 0.12));
      var rg = new THREE.TorusGeometry(rB * 1.06, 0.009, 5, geo > 0.5 ? nSide : (isHero ? 16 : 8));
      var rim = new THREE.InstancedMesh(rg, MAT.greig, nR);
      var M4 = new THREE.Matrix4();
      var rq = new THREE.Quaternion();
      var zVec = new V3(0, 0, 1);
      var oneScale = new V3(1, 1, 1);
      for (var ri = 0; ri < nR; ri++) {
        var u = (ri + 0.5) / nR;
        rq.setFromUnitVectors(zVec, crv.getTangentAt(u));
        M4.compose(crv.getPointAt(u), rq, oneScale);
        rim.setMatrixAt(ri, M4);
      }
      bodyGroup.add(rim);
    })();

    function makePulseMatExported(len, r) {
      var pm = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.012, 0.014, 0.026),
        metalness: 0.95,
        roughness: 0.1,
        envMapIntensity: 1.5
      });
      pm.onBeforeCompile = function (sh) {
        Object.assign(sh.uniforms, {
          uTime: shared.uTime, uLive: U.live, uBeat: U.beat,
          uLen: { value: len }, uR: { value: r }
        });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aS;uniform float uTime;uniform float uLive;uniform float uBeat;uniform float uLen;uniform float uR;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat ph=fract(uBeat-aS*uLen/1.1);float w=min(1.0,ph/0.06)*exp(-ph*4.0);transformed+=normal*uR*(0.55*w*uLive-0.12);');
        injectSenseShader(sh, shared, U, { senseKind: 1, hasRim: false });
      };
      pm.customProgramCacheKey = function () { return 'xr_pulse_' + len.toFixed(2); };
      return pm;
    }

    // 4. Merged Segmental Ferro-Plasma Hearts (with Rosensweig Spiking in every chamber)
    (function () {
      var unitGeo = new THREE.IcosahedronGeometry(1, isHero ? 3 : 2);
      var posArr = unitGeo.attributes.position.array;
      var heartParts = [];
      ch.forEach(function (cc) {
        var sc = Math.max(0.09, cc.ry * 0.25);
        var hg = unitGeo.clone();
        var vCount = hg.attributes.position.count;
        var aUnit = new Float32Array(posArr);
        var aRad = new Float32Array(vCount);
        aRad.fill(sc);
        hg.setAttribute('aUnit', new THREE.BufferAttribute(aUnit, 3));
        hg.setAttribute('aRad', new THREE.BufferAttribute(aRad, 1));
        hg.scale(sc, sc, sc);
        hg.translate(cc.x, cc.y, cc.z);
        heartParts.push(hg);
      });
      unitGeo.dispose();

      // Merge preserving aUnit and aRad cleanly
      var nv = 0;
      var ni = 0;
      heartParts.forEach(function (g0) {
        nv += g0.attributes.position.count;
        ni += g0.index ? g0.index.count : g0.attributes.position.count;
      });
      var hp = new Float32Array(nv * 3);
      var hn = new Float32Array(nv * 3);
      var hu = new Float32Array(nv * 3);
      var hr = new Float32Array(nv);
      var hi = new Uint32Array(ni);
      var vo = 0;
      var io = 0;
      heartParts.forEach(function (g0) {
        var vc = g0.attributes.position.count;
        hp.set(g0.attributes.position.array, vo * 3);
        hn.set(g0.attributes.normal.array, vo * 3);
        hu.set(g0.attributes.aUnit.array, vo * 3);
        hr.set(g0.attributes.aRad.array, vo);
        if (g0.index) {
          var ix = g0.index.array;
          for (var kk = 0; kk < ix.length; kk++) hi[io + kk] = ix[kk] + vo;
          io += ix.length;
        } else {
          for (var kk2 = 0; kk2 < vc; kk2++) hi[io + kk2] = vo + kk2;
          io += vc;
        }
        vo += vc;
        g0.dispose();
      });
      var mGeo = new THREE.BufferGeometry();
      mGeo.setAttribute('position', new THREE.BufferAttribute(hp, 3));
      mGeo.setAttribute('normal', new THREE.BufferAttribute(hn, 3));
      mGeo.setAttribute('aUnit', new THREE.BufferAttribute(hu, 3));
      mGeo.setAttribute('aRad', new THREE.BufferAttribute(hr, 1));
      mGeo.setIndex(new THREE.BufferAttribute(hi, 1));
      bodyGroup.add(new THREE.Mesh(mGeo, MAT.core));
    })();

    // 5. Outer cage & Concentric inner spheres + radial beams
    var cageK = 1.26;
    var hasCage = orn > 0.3 || arch === 'concentric';
    if (hasCage) {
      bodyGroup.add(new THREE.Mesh(shellGeo(m, cageK), MAT.cage));
      var NB = Math.round(lerp(8, isHero ? 22 : 12, orn));
      for (var bi3 = 0; bi3 < NB; bi3++) {
        var yv = 1 - (2 * (bi3 + 0.5)) / NB;
        var qv = Math.sqrt(Math.max(0, 1 - yv * yv));
        var ph = bi3 * 2.39996;
        var d2 = new V3(yv, qv * Math.cos(ph), qv * Math.sin(ph));
        if (Math.abs(d2.x) > 0.8) continue;
        addCord([surf(m, d2, 1), surf(m, d2, cageK)], 0.022, 0.022, edgeList, 2, 0);
      }
    }
    if (arch === 'concentric') {
      [0.64, 0.4].forEach(function (kk) {
        bodyGroup.add(new THREE.Mesh(shellGeo(m, kk), MAT.cage));
      });
      var NBC = Math.round(lerp(10, isHero ? 20 : 12, orn));
      for (var ci2 = 0; ci2 < NBC; ci2++) {
        var yvc = 1 - (2 * (ci2 + 0.5)) / NBC;
        var qvc = Math.sqrt(Math.max(0, 1 - yvc * yvc));
        var phc = ci2 * 2.39996 + 1.1;
        var dc = new V3(yvc, qvc * Math.cos(phc), qvc * Math.sin(phc));
        if (Math.abs(dc.x) > 0.85) continue;
        addCord([surf(m, dc, 0.4), surf(m, dc, 1.0)], 0.013, 0.013, edgeList, 2, 0);
      }
    }

    // 6. Rear waist needle crown (ornate)
    if (ch.length > 1) {
      var xNeed = aCh0GapPos();
      function aCh0GapPos() {
        return ch[0].gap > 0.03 ? ch[0].x + ch[0].rx * 0.86 : (ch[0].x + ch[0].rx + ch[1].x - ch[1].rx) * 0.5;
      }
      var nNeed = Math.round(lerp(0, isHero ? 13 : 7, orn));
      for (var ni2 = 0; ni2 < nNeed; ni2++) {
        var thN = (ni2 / nNeed) * TWO_PI + R() * 0.2;
        var dn = radial(thN).add(new V3(-0.2 - R() * 0.15, 0, 0)).normalize();
        var ng = new THREE.ConeGeometry(0.024, 1, geo > 0.5 ? 4 : 8);
        ng.translate(0, 0.5, 0);
        var radN = ch[0].gap > 0.03
          ? Math.min(ch[0].ry, ch[1].ry) * 0.38
          : Math.max(prof(ch[0], (xNeed - ch[0].x) / ch[0].rx), prof(ch[1], (xNeed - ch[1].x) / ch[1].rx));
        var nPos = new V3(xNeed, ch[0].y, ch[0].z).addScaledVector(radial(thN), radN);
        qTmp.setFromUnitVectors(UPV, dn);
        bakeTransformToBatch(greigBatch, ng, nPos, qTmp, 1, 0.5 + R() * 0.5, 1);
      }
    }

    // 7. Nose and tail faceted lattice cones + nose rib muscle cords
    MG = 1;
    function addCone(cn, sign, cy, cz, matC, sides) {
      var pts = [];
      for (var ii = 0; ii <= 24; ii++) {
        var t = ii / 24;
        pts.push(new THREE.Vector2(Math.max(0.0005, coneR(cn, t)), t * cn.len));
      }
      var g = new THREE.LatheGeometry(pts, sides, -Math.PI / 2);
      g.rotateZ(-Math.PI / 2);
      if (sign < 0) g.rotateY(Math.PI);
      g.translate(cn.x, cy, cz);
      bodyGroup.add(new THREE.Mesh(g, matC));
    }
    addCone(fc, 1, f.y, f.z, nSide < 40 ? MAT.coneF : MAT.cone, nSide);
    addCone(rc, -1, r0.y, r0.z, MAT.cone, isHero ? 36 : 16);
    if (nSide < 40) {
      for (var sk2 = 0; sk2 < nSide; sk2++) {
        var thC = (sk2 / nSide) * TWO_PI;
        var cpts = [];
        for (var ci3 = 0; ci3 <= 8; ci3++) {
          cpts.push(coneP(fc, (ci3 / 8) * 0.98, thC, 1.01, 1, f.y, f.z, false));
        }
        addCord(cpts, 0.016, 0.006, muscleList, 8, MG);
      }
    }

    // 8. Breathing Pinecone Plates
    R = sub(2);
    var plates = [];
    if (scl > 0.02) {
      var tP = 0.96;
      var row = 0;
      var tEnd = Math.max(0, 1 - scl * 1.25);
      while (tP > tEnd) {
        var cr = coneR(fc, tP);
        var PL = 0.09 + 0.1 * Math.min(1, cr / 0.4);
        var per = Math.max(nSide < 40 ? nSide : 6, Math.round((TWO_PI * cr) / (PL * (isHero ? 0.55 : 0.85))));
        for (var pk = 0; pk < per; pk++) {
          var thP = ((pk + (row % 2) * 0.5) / per) * TWO_PI;
          var bp = coneP(fc, tP, thP, 1.02, 1, f.y, f.z, true);
          var pf = coneP(fc, Math.min(1, tP + 0.01), thP, 1.02, 1, f.y, f.z, true)
            .sub(coneP(fc, Math.max(0, tP - 0.01), thP, 1.02, 1, f.y, f.z, true)).normalize();
          var thc = nSide < 40 ? (Math.round(thP / (TWO_PI / nSide) - 0.5) + 0.5) * (TWO_PI / nSide) : thP;
          var pn = new V3().crossVectors(pf, new V3().crossVectors(radial(thc), pf)).normalize();
          plates.push({ base: bp, f: { t: pf, n: pn }, L: PL, W: PL * 0.78, imp: R(), j: R(), fl0: 0.03, side: Math.sin(thP) > 0.3 });
        }
        tP -= Math.max(0.045, (PL * 0.42) / fc.len);
        row++;
      }
    }
    if (scl > 0.3) {
      ch.forEach(function (cc) {
        var phiMax = Math.min(Math.PI - 0.1, ((scl - 0.3) / 0.7) * 2.4);
        var PL = 0.16 * (1 + 0.35 * Math.max(0, scl - 1));
        var phi = 0.15;
        var row2 = 0;
        var stepPhi = isHero ? 0.15 * (1 + 0.3 * Math.max(0, scl - 1)) : 0.24 * (1 + 0.3 * Math.max(0, scl - 1));
        while (phi < phiMax) {
          var rr2 = Math.sin(phi) * cc.ry * 1.02;
          var per2 = Math.max(5, Math.round((TWO_PI * rr2) / (isHero ? 0.11 : 0.19)));
          for (var pk2 = 0; pk2 < per2; pk2++) {
            var th2 = ((pk2 + (row2 % 2) * 0.5) / per2) * TWO_PI;
            if (R() < 0.12 * (1 - scl)) continue;
            var F = frameC(cc, phi, th2, 1.03);
            plates.push({ base: F.p, f: { t: F.t, n: F.n }, L: PL, W: PL * 0.8, imp: R(), j: R(), fl0: 0.08, breath: true, side: Math.sin(th2) > 0.3 });
          }
          phi += stepPhi;
          row2++;
        }
      });
    }
    if (scl > 1.0) {
      var tR = 0.9;
      var rowR = 0;
      while (tR > 0.0) {
        var crR = coneR(rc, tR);
        var PLR = 0.09 + 0.08 * Math.min(1, crR / 0.25);
        var perR = Math.max(5, Math.round((TWO_PI * crR) / (PLR * (isHero ? 0.55 : 0.85))));
        for (var pk3 = 0; pk3 < perR; pk3++) {
          var th3 = ((pk3 + (rowR % 2) * 0.5) / perR) * TWO_PI;
          var bp3 = coneP(rc, tR, th3, 1.02, -1, r0.y, r0.z, false);
          var pf3 = coneP(rc, Math.max(0, tR - 0.01), th3, 1.02, -1, r0.y, r0.z, false)
            .sub(coneP(rc, Math.min(1, tR + 0.01), th3, 1.02, -1, r0.y, r0.z, false)).normalize();
          var pn3 = new V3().crossVectors(pf3, new V3().crossVectors(radial(th3), pf3)).normalize();
          plates.push({ base: bp3, f: { t: pf3.negate(), n: pn3 }, L: PLR, W: PLR * 0.78, imp: R(), j: R(), fl0: 0.03, side: Math.sin(th3) > 0.3 });
        }
        tR -= Math.max(0.05, (PLR * 0.42) / rc.len);
        rowR++;
      }
    }
    if (scl > 1.2 && hasCage) {
      var pm = Math.min(Math.PI - 0.15, ((scl - 1.2) / 0.25) * Math.PI);
      var phiC = 0.2;
      var rowC = 0;
      while (phiC < pm) {
        var rrC = Math.sin(phiC) * m.ry * cageK;
        var perC = Math.max(6, Math.round((TWO_PI * rrC) / (isHero ? 0.15 : 0.24)));
        for (var pk4 = 0; pk4 < perC; pk4++) {
          var th4 = ((pk4 + (rowC % 2) * 0.5) / perC) * TWO_PI;
          if (R() < 0.15) continue;
          var FC = frameC(m, phiC, th4, cageK * 1.02);
          plates.push({ base: FC.p, f: { t: FC.t, n: FC.n }, L: 0.2, W: 0.16, imp: R(), j: R(), fl0: 0.1, breath: true, side: Math.sin(th4) > 0.3 });
        }
        phiC += isHero ? 0.17 : 0.26;
        rowC++;
      }
    }
    if (orn > 0.55) {
      var phiW = Math.PI - 0.95;
      var rowW = 0;
      while (phiW < Math.PI - 0.55) {
        var rrW = Math.sin(phiW) * r0.ry * 1.01;
        var perW = Math.max(6, Math.round((TWO_PI * rrW) / (isHero ? 0.11 : 0.18)));
        for (var pk5 = 0; pk5 < perW; pk5++) {
          var th5 = ((pk5 + (rowW % 2) * 0.5) / perW) * TWO_PI;
          if (R() < 0.08) continue;
          var FW = frameC(r0, phiW, th5, 1.02);
          plates.push({ base: FW.p, f: { t: FW.t, n: FW.n }, L: 0.16, W: 0.13, imp: R(), j: R(), fl0: 0.2, side: Math.sin(th5) > 0.3 });
        }
        phiW += isHero ? 0.15 : 0.22;
        rowW++;
      }
    }

    var petals = null;
    if (plates.length) {
      var pgPetal = new THREE.BufferGeometry();
      var NL = isHero ? 8 : 4;
      var NW = isHero ? 6 : 3;
      var ppos = [];
      var ppuv = [];
      var pidx = [];
      for (var pi = 0; pi <= NL; pi++) {
        var sP = pi / NL;
        var wP = 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, sP * 1.08 + 0.04)), 0.55) * (1 - 0.28 * sP);
        for (var pj = 0; pj <= NW; pj++) {
          var kP = (pj / NW) * 2 - 1;
          var zP = 0.07 * wP * (1 - kP * kP) * Math.sin(Math.PI * Math.min(1, sP * 1.1)) + 0.03 * sP * sP;
          ppos.push(sP, kP * wP, zP);
          ppuv.push(sP, kP);
        }
      }
      for (var pi2 = 0; pi2 < NL; pi2++) {
        for (var pj2 = 0; pj2 < NW; pj2++) {
          var aP = pi2 * (NW + 1) + pj2;
          var cP = aP + NW + 1;
          pidx.push(aP, cP, aP + 1, aP + 1, cP, cP + 1);
        }
      }
      pgPetal.setAttribute('position', new THREE.Float32BufferAttribute(ppos, 3));
      pgPetal.setAttribute('puv', new THREE.Float32BufferAttribute(ppuv, 2));
      pgPetal.setIndex(pidx);
      pgPetal.computeVertexNormals();
      pgPetal.setAttribute('aImp', new THREE.InstancedBufferAttribute(new Float32Array(plates.map(function (o) { return o.imp; })), 1));
      var imPetal = new THREE.InstancedMesh(pgPetal, MAT.petal, plates.length);
      imPetal.frustumCulled = false;
      bodyGroup.add(imPetal);
      petals = { im: imPetal, inst: plates };
    }

    // 9. 6-lobe Ferro-Plasma Brain Knot (merged into 1 draw call)
    R = sub(3);
    var brainP = new V3(m.x + m.rx * 0.3, m.y + 0.13, m.z);
    (function () {
      var lobeGeos = [];
      for (var li = 0; li < 6; li++) {
        var dv = new V3(R() - 0.5, R() - 0.5, R() - 0.5).normalize();
        var center = brainP.clone().addScaledVector(dv, 0.08 + 0.12 * R());
        var sx = 0.05 + 0.05 * R();
        var sy = 0.04 + 0.04 * R();
        var sz = 0.05 + 0.04 * R();
        var ph = R() * 6;
        var g = new THREE.IcosahedronGeometry(1, isHero ? 3 : 2);
        var pa = g.attributes.position;
        var v = new V3();
        for (var k = 0; k < pa.count; k++) {
          v.fromBufferAttribute(pa, k);
          var ll = 1 + 0.28 * Math.sin(5 * v.x + ph) * Math.sin(4 * v.y + 2 * ph) * Math.sin(6 * v.z + ph);
          pa.setXYZ(k, v.x * sx * ll + center.x, v.y * sy * ll + center.y, v.z * sz * ll + center.z);
        }
        g.computeVertexNormals();
        lobeGeos.push({ g: g });
      }
      var mergedBrain = mergeGeometries(THREE, lobeGeos, false);
      bodyGroup.add(new THREE.Mesh(mergedBrain, MAT.brain));
    })();

    // 10. Tentacles + Ring/Radial Canals + Forked Tips & Cilia Brushes
    R = sub(4);
    var tents = [];
    var canalParts = [];
    var sockBatch = [];
    var nR = pick([5, 7]);
    var nM = pick([4, 6]);
    var tentTSegs = isHero ? 28 : 12;
    var tentRSegs = isHero ? 10 : 6;
    var finTSegs = isHero ? 8 : 5;
    var finRSegs = isHero ? 6 : 4;

    function mkTent(cc, phi, th, len, ring, nOv) {
      var F = frameC(cc, phi, th, 1.0);
      var n = nOv ? nOv(th) : F.n;
      var root = F.p.clone().addScaledVector(n, nOv ? 0.015 : 0);

      var sockG = new THREE.TorusGeometry(0.068, 0.012, 6, geo > 0.5 ? 6 : (isHero ? 18 : 8));
      qTmp.setFromUnitVectors(new V3(0, 0, 1), n);
      bakeTransformToBatch(sockBatch, sockG, root, qTmp, 1, 1, 1);

      var ax1 = new V3().crossVectors(n, XA).normalize();
      var ax2 = new V3().crossVectors(n, ax1).normalize();
      MG = 8 + tents.length;
      var mRing = [];
      var mCords = isHero ? 8 : 4;
      for (var q = 0; q < mCords; q++) {
        var a2 = (q / mCords) * TWO_PI;
        var off = ax1.clone().multiplyScalar(Math.cos(a2) * 0.075).addScaledVector(ax2, Math.sin(a2) * 0.075);
        mRing.push(addCord([root.clone().add(off), surf(cc, dirOf(phi + Math.cos(a2) * 0.18, th + Math.sin(a2) * 0.22), 0.8)], 0.019, 0.013, muscleList, 4, MG));
      }
      if (isHero) skinRings.push({ curves: mRing, off: MG, r: 0.026 });

      var g = createTubeGeo(THREE, tentTSegs, tentRSegs);
      var tm = new THREE.Mesh(g, MAT.tent);
      tm.frustumCulled = false;
      bodyGroup.add(tm);

      var fingers = [];
      var fingerCount = isHero ? 3 : 2;
      for (var fj = 0; fj < fingerCount; fj++) {
        var fg = createTubeGeo(THREE, finTSegs, finRSegs);
        var fm = new THREE.Mesh(fg, MAT.tent);
        fm.frustumCulled = false;
        bodyGroup.add(fm);
        var fpts = [];
        for (var fi = 0; fi <= finTSegs; fi++) fpts.push(new V3());
        var pad = new THREE.Mesh(new THREE.SphereGeometry(0.03, isHero ? 10 : 6, isHero ? 8 : 5), MAT.vanta);
        pad.scale.set(1, 0.5, 1);
        bodyGroup.add(pad);
        fingers.push({ g: fg, pts: fpts, pad: pad });
      }

      var cil = null;
      if (isHero) {
        var cg = new THREE.ConeGeometry(0.003, 1, 4);
        cg.translate(0, 0.5, 0);
        cil = new THREE.InstancedMesh(cg, MAT.bronzeDark, 24);
        cil.frustumCulled = false;
        bodyGroup.add(cil);
      }

      var tpts = [];
      for (var ti = 0; ti <= tentTSegs; ti++) tpts.push(new V3());
      var tip = root.clone().addScaledVector(n, len * 0.6);
      tents.push({
        c: cc, th: th, n: n, root: root, g: g, fingers: fingers, cil: cil,
        pts: tpts, len: len, ph: R() * TWO_PI, ring: ring, foot: null, xw: 0,
        swing: false, u: 0, tip: tip, hd: null, spl: 0.35, rs: 1
      });
    }

    var phiR = 1.85;
    var rimN = null;
    if ((r0.sk || 0) > 0.08) {
      var bq = -0.6;
      var bp = 0;
      for (var qq = -0.98; qq <= -0.3; qq += 0.01) {
        var v = prof(r0, qq);
        if (v > bp) { bp = v; bq = qq; }
      }
      phiR = Math.atan2(bp * 1.02, bq * r0.rx);
      rimN = function (th) { return radial(th).multiplyScalar(0.7).add(new V3(-0.7, 0, 0)).normalize(); };
    }
    for (var kr = 0; kr < nR; kr++) {
      mkTent(r0, phiR, (kr / nR) * TWO_PI + (R() - 0.5) * 0.12, rr(1.1, 1.45), 'rear', rimN);
    }

    var PITCH = 1.5;
    var upMin = tail.x * Math.sin(PITCH);
    for (var uq = -0.99; uq <= 0; uq += 0.02) {
      var ux = r0.x + uq * r0.rx;
      var ur = prof(r0, uq) * 1.05;
      upMin = Math.min(upMin, ux * Math.sin(PITCH) - ur * Math.cos(PITCH));
    }

    var tmCh = m === r0 ? (ch[1] || m) : m;
    var pb = m === r0 ? 1.75 : 1.85;
    for (var km = 0; km < nM; km++) {
      var thM = Math.PI * 0.62 + (km / Math.max(1, nM - 1)) * Math.PI * 0.76 + (R() - 0.5) * 0.08;
      mkTent(tmCh, pb + (km % 2) * 0.22, thM, rr(1.15, 1.5), 'main');
    }

    // Ring & radial canals (merged into 1 draw call)
    (function () {
      var cpts = [];
      for (var j = 0; j < 36; j++) cpts.push(surf(r0, dirOf(1.85, (j / 36) * TWO_PI), 0.78));
      canalParts.push({ g: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cpts, true), isHero ? 64 : 28, 0.04, 8, true) });
      tents.forEach(function (T) {
        var cg = new THREE.TubeGeometry(new THREE.LineCurve3(surf(T.c, dirOf(1.9, T.th), 0.78), T.root), 2, 0.03, 6, false);
        canalParts.push({ g: cg });
      });
      bodyGroup.add(new THREE.Mesh(mergeGeometries(THREE, canalParts, false), MAT.canal));
    })();

    for (var sbi = 0; sbi < sockBatch.length; sbi++) greigBatch.push(sockBatch[sbi]);

    // 11. Radiator Vanes (pleated foil + 5 tubular bronze spars + muscle roots)
    R = sub(5);
    MG = 24;
    var fins = [];
    var VR = { 2: [2, 2], 6: [3, 4], 12: [4, 6], 20: [5, 7] }[m.sset] || [3, 5];
    var nV = Math.round(lerp(VR[0], VR[1], orn));
    var phiV = nCh === 3 ? 0.95 : 1.05;
    var finSS = isHero ? 12 : 6;
    var finSub = isHero ? 4 : 2;
    var finNS = 5;
    var finCols = (finNS - 1) * finSub + 1;

    for (var vk = 0; vk < nV; vk++) {
      var thV = (vk / nV) * TWO_PI + 0.3;
      var FV = frameC(m, phiV, thV, hasCage ? cageK : 1.0);
      var rootV = FV.p;
      var nV_dir = FV.n;
      var bbV = new V3().crossVectors(nV_dir, FV.t).normalize();
      var LfV = lerp(0.55, 0.95, orn) * rr(0.9, 1.1);
      var d0c = FV.t.clone().negate().addScaledVector(nV_dir, 0.06).normalize();

      var fg2 = new THREE.BufferGeometry();
      var fpos = new Float32Array(finCols * (finSS + 1) * 3);
      fg2.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
      var fidx = [];
      for (var fc2 = 0; fc2 < finCols - 1; fc2++) {
        for (var fs2 = 0; fs2 < finSS; fs2++) {
          var fa = fc2 * (finSS + 1) + fs2;
          var fc3 = fa + finSS + 1;
          fidx.push(fa, fc3, fa + 1, fa + 1, fc3, fc3 + 1);
        }
      }
      fg2.setIndex(fidx);
      var foilMesh = new THREE.Mesh(fg2, MAT.foil);
      foilMesh.frustumCulled = false;
      bodyGroup.add(foilMesh);

      var spars = [];
      for (var si2 = 0; si2 < finNS; si2++) {
        var sg = createTubeGeo(THREE, finSS, isHero ? 5 : 4);
        var sm2 = new THREE.Mesh(sg, MAT.bronzeDark);
        sm2.frustumCulled = false;
        bodyGroup.add(sm2);
        spars.push(sg);
      }

      var cols = [];
      for (var cc2 = 0; cc2 < finCols; cc2++) {
        var arrC = [];
        for (var ss2 = 0; ss2 <= finSS; ss2++) arrC.push(new V3());
        cols.push(arrC);
      }

      for (var qv2 = 0; qv2 < (isHero ? 6 : 3); qv2++) {
        addCord([rootV, surf(m, dirOf(phiV + 0.15 + qv2 * 0.05, thV + (qv2 % 2 ? 0.16 : -0.16)), 1.0)], 0.017, 0.012, muscleList, 5, MG);
      }

      fins.push({
        th: thV, f: { n: nV_dir, b: bbV }, root: rootV, Lf: LfV, d0c: d0c,
        g: fg2, pos: fpos, spars: spars, cols: cols,
        NS: finNS, SUB: finSub, COLS: finCols, SS: finSS, ph: R() * 6
      });
    }

    // 12. 3 Hinged Cone Grapplers (joint-banded carapace tubes + knuckle + hooked tip)
    R = sub(6);
    var grap = [];
    var gth0 = R() * TWO_PI;
    var coneOffFn = function (th, t, off) {
      var r = Math.max(1e-3, coneR(fc, t) * facet(th));
      return coneP(fc, t, th, (r + off) / r, 1, f.y, f.z, true);
    };
    var grapTSegs = isHero ? 20 : 10;
    var grapRSegs = geo > 0.5 ? 6 : (isHero ? 12 : 6);
    for (var gk = 0; gk < 3; gk++) {
      MG = 26 + gk;
      var thG = gth0 + (gk / 3) * TWO_PI;
      var nG = radial(thG);
      var gg = createTubeGeo(THREE, grapTSegs, grapRSegs);
      var gm = new THREE.Mesh(gg, MAT.grap);
      gm.frustumCulled = false;
      bodyGroup.add(gm);

      var hGeo = new THREE.ConeGeometry(0.045, 0.3, geo > 0.5 ? 4 : 10);
      hGeo.translate(0, 0.15, 0);
      var hook = new THREE.Mesh(hGeo, MAT.greig);
      bodyGroup.add(hook);

      var knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.047, 10, 8), MAT.greig);
      bodyGroup.add(knuckle);

      var gpts = [];
      for (var gi = 0; gi <= grapTSegs; gi++) gpts.push(new V3());
      var cp = [new V3(), new V3(), new V3(), new V3()];
      var rootG = coneOffFn(thG, 0.0, -0.05);
      for (var gq = 0; gq < (isHero ? 8 : 4); gq++) {
        addCord([rootG, surf(f, dirOf(0.5 + gq * 0.06, thG + (gq - 3.5) * 0.06), 1.0)], 0.02, 0.014, muscleList, 5, MG);
      }
      var s1 = coneOffFn(thG, 0.38, 0.1);
      var s2 = coneOffFn(thG, 0.8, 0.08);
      var s3 = nose.clone().add(new V3(0.26, 0, 0)).addScaledVector(nG, 0.14);
      cp[0].copy(rootG);
      cp[1].copy(s1);
      cp[2].copy(s2);
      cp[3].copy(s3);

      grap.push({
        th: thG, n: nG, root: rootG, s1: s1, s2: s2, s3: s3,
        g: gg, hook: hook, knuckle: knuckle, pts: gpts, cp: cp, crv: null
      });
    }

    // 13. Forward/Apex/Tail Spikes + 7 Rear Jet Nozzles
    R = sub(7);
    var spk = [];
    var nS = nSide < 40 ? nSide : 5 + 2 * Math.floor(R() * 2);
    for (var spkI = 0; spkI < nS; spkI++) {
      var ts = 0.3 + (nSide < 40 ? 0.25 : R() * 0.5);
      var thS = ((spkI + 0.5) / nS) * TWO_PI + (nSide < 40 ? 0 : R() * 0.5);
      var clash = false;
      for (var gci = 0; gci < grap.length; gci++) {
        var dd2 = Math.abs((((thS - grap[gci].th) % TWO_PI) + 3 * Math.PI) % TWO_PI - Math.PI);
        if (dd2 < 0.3) { clash = true; break; }
      }
      if (clash) continue;
      var sbase = coneP(fc, ts, thS, 0.98, 1, f.y, f.z, true);
      var sdir = new V3(1, 0, 0).addScaledVector(radial(thS), 0.3 * (1 - ts)).normalize();
      var spGeo = new THREE.ConeGeometry(0.026, 1, geo > 0.5 ? 4 : 10);
      spGeo.translate(0, 0.5, 0);
      var spMesh = new THREE.Mesh(spGeo, MAT.greig);
      spMesh.position.copy(sbase);
      spMesh.quaternion.setFromUnitVectors(UPV, sdir);
      bodyGroup.add(spMesh);
      spk.push({ m: spMesh, len: 0.4 + R() * 0.35, apex: false });
    }
    (function () {
      var apGeo = new THREE.ConeGeometry(0.035, 1, geo > 0.5 ? 4 : 12);
      apGeo.translate(0, 0.5, 0);
      var apMesh = new THREE.Mesh(apGeo, MAT.greig);
      apMesh.position.copy(nose).add(new V3(-0.04, 0, 0));
      apMesh.quaternion.setFromUnitVectors(UPV, XA);
      bodyGroup.add(apMesh);
      spk.push({ m: apMesh, len: 0.85, apex: true });

      var tailGeo = new THREE.ConeGeometry(0.03, 1, geo > 0.5 ? 4 : 10);
      tailGeo.translate(0, 0.5, 0);
      qTmp.setFromUnitVectors(UPV, new V3(-1, 0, 0));
      bakeTransformToBatch(greigBatch, tailGeo, tail.clone().add(new V3(0.03, 0, 0)), qTmp, 1, rr(0.25, 0.45), 1);
    })();

    var jets = [];
    for (var jk = 0; jk < 7; jk++) {
      var jth = (jk / 7) * TWO_PI;
      var jn = radial(jth);
      var jp = coneP(rc, 0.8, jth, 1.0, -1, r0.y, r0.z, false);
      var jdir = new V3(-1, 0, 0).addScaledVector(jn, 0.3).normalize();
      var jg = new THREE.CylinderGeometry(0.014, 0.026, 0.05, geo > 0.5 ? 6 : 10, 1, true);
      jg.translate(0, 0.025, 0);
      qTmp.setFromUnitVectors(UPV, jdir);
      bakeTransformToBatch(bronzeBatch, jg, jp, qTmp, 1, 1, 1);
      jets.push({ p: jp.clone().addScaledVector(jdir, 0.05), dir: jdir });
    }

    // 14. Tripod 3-Footed Arch Struts & Bracing Rungs
    var feet = [];
    if (arch === 'tripod') {
      R = sub(8);
      var c1 = ch[1];
      var th0F = Math.PI * 0.5 + (R() - 0.5) * 0.3;
      for (var fk = 0; fk < 3; fk++) {
        var thF = th0F + (fk / 3) * TWO_PI;
        var footP = new V3(tail.x - rr(0.5, 0.75), r0.y, r0.z).addScaledVector(radial(thF), c1.ry * rr(1.2, 1.4));
        var fpts = [
          surf(c1, dirOf(0.75, thF), 1.05),
          surf(c1, dirOf(1.6, thF), 1.08),
          surf(c1, dirOf(2.4, thF), 1.1),
          new V3(r0.x, r0.y, r0.z).addScaledVector(radial(thF), c1.ry * 1.0),
          new V3((r0.x + footP.x) * 0.5, r0.y, r0.z).addScaledVector(radial(thF), c1.ry * 1.13),
          footP
        ];
        var fcrv = addCord(fpts, 0.044, 0.015, edgeList, isHero ? 26 : 14, 0);
        var tgF = fcrv.getTangentAt(1);
        var spG = new THREE.ConeGeometry(0.016, 1, geo > 0.5 ? 4 : 8);
        spG.translate(0, 0.5, 0);
        qTmp.setFromUnitVectors(UPV, tgF);
        bakeTransformToBatch(greigBatch, spG, footP, qTmp, 1, rr(0.22, 0.32), 1);

        for (var fq = 0; fq < (isHero ? 5 : 3); fq++) {
          var fu = 0.2 + fq * (isHero ? 0.13 : 0.22);
          var fa2 = fcrv.getPointAt(fu);
          var fb2 = fq < 3
            ? surf(c1, dirOf(0.9 + fq * 0.55, thF + 0.28), 1.02)
            : surf(r0, dirOf(1.2 + (fq - 3) * 0.5, thF + 0.35), 1.02);
          addCord([fa2, fa2.clone().lerp(fb2, 0.5).addScaledVector(radial(thF), 0.03), fb2], 0.009, 0.007, edgeList, 5, 0);
        }
        feet.push(footP.clone().addScaledVector(tgF, 0.25));
      }
      feet.forEach(function (fp) {
        upMin = Math.min(upMin, fp.x * Math.sin(PITCH) + fp.y * Math.cos(PITCH) - 0.02);
      });
    }

    // 15. Hashed Space-Colonization Mycelial Nervous System + Anastomoses
    (function () {
      var RN = Genome.mulberry32(seed * 7 + 1301);
      var DY = 0.085;
      var trunk = [];
      function mkCord(a, c2) {
        var pts = [a.clone()];
        for (var i = 1; i < 6; i++) {
          pts.push(a.clone().lerp(c2, i / 6).add(new V3((RN() - 0.5) * 0.07, (RN() - 0.5) * 0.07, (RN() - 0.5) * 0.07)));
        }
        pts.push(c2.clone());
        return pts;
      }
      ch.forEach(function (cc) {
        if (cc !== m) trunk.push(mkCord(brainP, new V3(cc.x, cc.y + DY, cc.z)));
      });
      trunk.push(mkCord(brainP, new V3(fc.x + fc.len * 0.4, f.y + DY * 0.7, f.z)));
      trunk.push(mkCord(new V3(ch[0].x, ch[0].y + DY, ch[0].z), new V3(rc.x - rc.len * 0.4, r0.y + DY * 0.7, r0.z)));

      var att = [];
      var attScale = isHero ? 340 : 70;
      ch.forEach(function (cc) {
        var N = Math.round((attScale * Math.sqrt(cc.rx * cc.ry)) / 0.5);
        for (var ai = 0; ai < N; ai++) {
          var dv = new V3(RN() - 0.5, RN() - 0.5, RN() - 0.5).normalize();
          att.push(surf(cc, dv, 0.2 + 0.75 * Math.pow(RN(), 0.4)));
        }
      });
      var brainAtt = isHero ? 200 : 40;
      for (var bi4 = 0; bi4 < brainAtt; bi4++) {
        var bdv = new V3(RN() - 0.5, RN() - 0.5, RN() - 0.5).normalize();
        att.push(brainP.clone().addScaledVector(bdv, 0.32 * Math.cbrt(RN())));
      }
      tents.forEach(function (T) {
        for (var q = 0; q < (isHero ? 3 : 1); q++) {
          att.push(T.root.clone().lerp(new V3(T.c.x, T.c.y, T.c.z), 0.08 + 0.1 * q));
        }
      });
      fins.forEach(function (F) { att.push(F.root.clone().lerp(new V3(m.x, m.y, m.z), 0.12)); });
      grap.forEach(function (G) {
        att.push(G.root.clone().lerp(new V3(f.x, f.y, f.z), 0.12));
        att.push(G.root.clone().lerp(new V3(f.x, f.y, f.z), 0.3));
      });

      var nodes = [];
      trunk.forEach(function (pts) {
        var parent = -1;
        pts.forEach(function (p, i) {
          if (i === 0 && nodes.length) { parent = 0; return; }
          nodes.push({ p: p.clone(), parent: parent, trunk: true });
          parent = nodes.length - 1;
        });
      });
      ch.forEach(function (cc) { nodes.push({ p: new V3(cc.x, cc.y + DY, cc.z), parent: 0, trunk: true }); });

      var infl = 0.26;
      var kill = 0.032;
      var step = isHero ? 0.026 : 0.04;
      var CS = infl;
      var grid = new Map();
      function key(x, y, z) { return (x + 512) + ((y + 512) << 10) + ((z + 512) * 1048576); }
      function addG(idx) {
        var p = nodes[idx].p;
        var k = key(Math.floor(p.x / CS), Math.floor(p.y / CS), Math.floor(p.z / CS));
        var arr = grid.get(k);
        if (!arr) { arr = []; grid.set(k, arr); }
        arr.push(idx);
      }
      for (var ni3 = 0; ni3 < nodes.length; ni3++) addG(ni3);

      function forNear(p, fn) {
        var cx = Math.floor(p.x / CS);
        var cy = Math.floor(p.y / CS);
        var cz = Math.floor(p.z / CS);
        for (var x = cx - 1; x <= cx + 1; x++) {
          for (var y = cy - 1; y <= cy + 1; y++) {
            for (var z = cz - 1; z <= cz + 1; z++) {
              var arr = grid.get(key(x, y, z));
              if (arr) {
                for (var ai2 = 0; ai2 < arr.length; ai2++) fn(arr[ai2]);
              }
            }
          }
        }
      }

      var maxIters = isHero ? 150 : 60;
      var killSq = kill * kill;
      var inflSq = infl * infl;
      var A = att;
      var accVecs = new Map();
      for (var it = 0; it < maxIters && A.length; it++) {
        accVecs.clear();
        for (var ai3 = 0; ai3 < A.length; ai3++) {
          var ap = A[ai3];
          var best = -1;
          var bd = inflSq;
          forNear(ap, function (idx) {
            var d2 = nodes[idx].p.distanceToSquared(ap);
            if (d2 < bd) { bd = d2; best = idx; }
          });
          if (best >= 0) {
            var av = accVecs.get(best);
            if (!av) { av = new V3(); accVecs.set(best, av); }
            av.x += (ap.x - nodes[best].p.x);
            av.y += (ap.y - nodes[best].p.y);
            av.z += (ap.z - nodes[best].p.z);
          }
        }
        if (!accVecs.size) break;
        var n0 = nodes.length;
        accVecs.forEach(function (v, idx) {
          v.normalize();
          v.x += (RN() - 0.5) * 0.9;
          v.y += (RN() - 0.5) * 0.9;
          v.z += (RN() - 0.5) * 0.9;
          v.normalize();
          nodes.push({ p: nodes[idx].p.clone().addScaledVector(v, step), parent: idx });
          addG(nodes.length - 1);
        });
        var nextA = [];
        for (var ai4 = 0; ai4 < A.length; ai4++) {
          var ap2 = A[ai4];
          var keep = true;
          forNear(ap2, function (idx) {
            if (keep && idx >= n0 && nodes[idx].p.distanceToSquared(ap2) < killSq) keep = false;
          });
          if (keep) nextA.push(ap2);
        }
        A = nextA;
      }

      var kids = new Int32Array(nodes.length);
      for (var i4 = 0; i4 < nodes.length; i4++) {
        if (nodes[i4].parent >= 0) kids[nodes[i4].parent]++;
      }
      var tips = new Float32Array(nodes.length);
      for (var i5 = nodes.length - 1; i5 >= 0; i5--) {
        if (kids[i5] === 0) tips[i5] += 1;
        var pa = nodes[i5].parent;
        if (pa >= 0) tips[pa] += tips[i5];
      }
      for (var i6 = 0; i6 < nodes.length; i6++) {
        nodes[i6].r = Math.min(0.026, 0.0026 * Math.sqrt(tips[i6]) + (nodes[i6].trunk ? 0.009 : 0));
      }

      // Anastomoses
      var links = [];
      var maxAnast = isHero ? 1600 : 250;
      var anSq = 0.075 * 0.075;
      for (var i7 = 0; i7 < nodes.length && links.length < maxAnast; i7++) {
        if (kids[i7] > 0) continue;
        var nd = nodes[i7];
        var bBest = -1;
        var bBd = anSq;
        forNear(nd.p, function (j) {
          if (j === i7 || j === nd.parent || (nd.parent >= 0 && nodes[nd.parent].parent === j)) return;
          var d = nodes[j].p.distanceToSquared(nd.p);
          if (d < bBd && d > 1e-5) { bBd = d; bBest = j; }
        });
        if (bBest >= 0) links.push([i7, bBest]);
      }

      var distArr = new Float32Array(nodes.length);
      for (var i8 = 0; i8 < nodes.length; i8++) {
        if (nodes[i8].parent >= 0) {
          distArr[i8] = distArr[nodes[i8].parent] + nodes[i8].p.distanceTo(nodes[nodes[i8].parent].p);
        }
      }

      var cgN = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
      var sgN = new THREE.SphereGeometry(1, 6, 5);
      var nSeg = nodes.length + links.length;
      var aDC = new Float32Array(nSeg);
      var aDS = new Float32Array(nodes.length);
      var imC = new THREE.InstancedMesh(cgN, MAT.nerveC, nSeg);
      var imS = new THREE.InstancedMesh(sgN, MAT.nerveS, nodes.length);
      var M4N = new THREE.Matrix4();
      var qN = new THREE.Quaternion();
      var dvN = new V3();
      var midN = new V3();
      var scN = new V3();

      for (var i9 = 0; i9 < nodes.length; i9++) {
        var nd2 = nodes[i9];
        var nod = (kids[i9] >= 2 && RN() < 0.35) ? 1.9 : 1.0;
        var rad = nd2.r * nod;
        M4N.compose(nd2.p, qN.identity(), scN.set(rad, rad * (0.8 + 0.4 * RN()), rad));
        imS.setMatrixAt(i9, M4N);
        aDS[i9] = distArr[i9];
      }

      var segIdx = 0;
      function emitSeg(a, c, r, d) {
        dvN.subVectors(c, a);
        var L = dvN.length();
        if (L < 1e-5) return;
        qN.setFromUnitVectors(UPV, dvN.divideScalar(L));
        midN.copy(a).lerp(c, 0.5);
        M4N.compose(midN, qN, scN.set(r, L, r));
        aDC[segIdx] = d;
        imC.setMatrixAt(segIdx++, M4N);
      }

      for (var i10 = 0; i10 < nodes.length; i10++) {
        if (nodes[i10].parent < 0) continue;
        var par = nodes[nodes[i10].parent];
        emitSeg(par.p, nodes[i10].p, Math.min(nodes[i10].r, par.r), distArr[i10]);
      }
      for (var li2 = 0; li2 < links.length; li2++) {
        var ia = links[li2][0];
        var ib = links[li2][1];
        emitSeg(nodes[ia].p, nodes[ib].p, Math.min(nodes[ia].r, nodes[ib].r, 0.005), 0.5 * (distArr[ia] + distArr[ib]));
      }
      cgN.setAttribute('aD', new THREE.InstancedBufferAttribute(aDC, 1));
      sgN.setAttribute('aD', new THREE.InstancedBufferAttribute(aDS, 1));
      imC.count = segIdx;
      bodyGroup.add(imC);
      bodyGroup.add(imS);
    })();

    // 16. Merge Muscles, Elastomer Skin, Edges, Greigite & Bronze batches
    if (muscleList.length) {
      bodyGroup.add(new THREE.Mesh(mergeGeometries(THREE, muscleList, true), MAT.muscle));
    }
    if (skinRings.length) {
      var SN = isHero ? 16 : 8;
      var SP = [];
      var SUV = [];
      var SO = [];
      var SI = [];
      var sBase = 0;
      skinRings.forEach(function (SR) {
        var C = SR.curves;
        var K = C.length;
        if (K < 3) return;
        var ptsArr = C.map(function (c) { return c.getSpacedPoints(SN); });
        for (var si = 0; si <= SN; si++) {
          var ctr = new V3();
          for (var k = 0; k < K; k++) ctr.add(ptsArr[k][si]);
          ctr.multiplyScalar(1 / K);
          for (var k2 = 0; k2 <= K; k2++) {
            var p = ptsArr[k2 % K][si];
            var d = p.clone().sub(ctr);
            var L = d.length();
            var q = L > 1e-5 ? p.clone().addScaledVector(d, SR.r / L) : p.clone();
            SP.push(q.x, q.y, q.z);
            SUV.push(k2 / K, si / SN);
            SO.push(SR.off);
          }
        }
        for (var si2 = 0; si2 < SN; si2++) {
          for (var k3 = 0; k3 < K; k3++) {
            var aS = sBase + si2 * (K + 1) + k3;
            var bS = aS + K + 1;
            SI.push(aS, bS, aS + 1, aS + 1, bS, bS + 1);
          }
        }
        sBase += (SN + 1) * (K + 1);
      });
      if (SI.length) {
        var sgSkin = new THREE.BufferGeometry();
        sgSkin.setAttribute('position', new THREE.Float32BufferAttribute(SP, 3));
        sgSkin.setAttribute('uv', new THREE.Float32BufferAttribute(SUV, 2));
        sgSkin.setAttribute('aOff', new THREE.Float32BufferAttribute(SO, 1));
        sgSkin.setIndex(SI);
        sgSkin.computeVertexNormals();
        bodyGroup.add(new THREE.Mesh(sgSkin, MAT.skin));
      }
    }
    if (edgeList.length) {
      edgeList.forEach(function (it) { greigBatch.push(it); });
    }
    if (greigBatch.length) {
      bodyGroup.add(new THREE.Mesh(mergeGeometries(THREE, greigBatch, false), MAT.greig));
    }
    if (bronzeBatch.length) {
      bodyGroup.add(new THREE.Mesh(mergeGeometries(THREE, bronzeBatch, false), MAT.bronzeDark));
    }

    // 17. Time-Varying Propagating Magnetic Dipole Field (smooth Kuramoto tail-to-nose dipole flux)
    var crFieldMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uBeat: U.beat,
        uMagPhase: U.magPhase,
        uPulse: U.moPulse,
        uX0: U.xMin,
        uX1: U.xMax,
        uMag: shared.uMag,
        uCoax: { value: 0 },
        uOpacity: { value: 0 }
      },
      vertexShader: [
        'uniform float uBeat;uniform float uMagPhase;uniform float uPulse;uniform float uX0;uniform float uX1;',
        'varying float vR;varying float vPhase;varying float vSinT;',
        'void main(){',
        '  float r=length(position);',
        '  float sinT=length(position.yz)/max(0.01,r);',
        '  float ax=clamp((position.x-uX0)/max(0.1,uX1-uX0),0.0,1.0);',
        '  float phase=uMagPhase-ax*3.14159265-r*1.05;',
        '  float swell=(0.045*sin(phase)+0.032*(uPulse-0.5))*smoothstep(0.6,3.4,r)*sinT;',
        '  vec3 p=position*(1.0+swell);',
        '  vR=r;vPhase=phase;vSinT=sinT;',
        '  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uPulse;uniform float uCoax;uniform float uOpacity;',
        'varying float vR;varying float vPhase;varying float vSinT;',
        'void main(){',
        '  float crest=0.5+0.5*cos(vPhase);',
        '  float env=exp(-vR*0.21)*(0.36+0.64*crest);',
        '  vec3 base=mix(vec3(0.24,0.78,0.96),vec3(0.88,0.98,1.0),crest*(0.45+0.55*uPulse));',
        '  base=mix(base,vec3(0.32,1.0,0.78),clamp(uCoax,0.0,1.0)*0.45);',
        '  gl_FragColor=vec4(base,clamp(uOpacity*env*(0.55+0.45*vSinT),0.0,1.0));',
        '}'
      ].join('\n')
    });
    var crField = new THREE.LineSegments(createDipoleFieldGeo(THREE), crFieldMat);
    bodyGroup.add(crField);

    // 18. Articulated Prey Jelly + Ferrofluid Digestion Shroud for Strike/Feed Animation
    var feedP = nose.clone().add(new V3(0.42, 0, 0));
    var prey = new THREE.Group();
    prey.visible = false;
    bodyGroup.add(prey);
    var preyNew = new THREE.Group();
    prey.add(preyNew);
    if (isHero) {
      (function buildPreyGeo() {
        var pshellM = new THREE.MeshStandardMaterial({
          color: 0xd8cfa0,
          roughness: 0.35,
          metalness: 0.05,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          emissive: 0x16120a
        });
        pshellM.onBeforeCompile = function (sh) {
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vJ;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvJ=position;');
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vJ;\n' + GLSL_NOISE)
            .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nvec2 vv=xr_vorFast(normalize(vJ)*4.2,0.85);if(vv.y-vv.x>0.2&&length(vJ)<0.31)discard;');
          injectSenseShader(sh, shared, U, { senseKind: 2, hasRim: false });
        };
        pshellM.customProgramCacheKey = function () { return 'xr_prey_rad'; };
        preyNew.add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 32, 22), pshellM));

        var pspkM = new THREE.MeshStandardMaterial({
          color: 0xd8cfa0,
          roughness: 0.35,
          metalness: 0.05,
          transparent: true,
          opacity: 0.85,
          emissive: 0x16120a
        });
        pspkM.onBeforeCompile = function (sh) {
          injectSenseShader(sh, shared, U, { senseKind: 2, hasRim: false });
        };
        pspkM.customProgramCacheKey = function () { return 'xr_prey_spk'; };
        var pSpikes = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]];
        for (var ps = 0; ps < pSpikes.length; ps++) {
          var pd = new V3(pSpikes[ps][0], pSpikes[ps][1], pSpikes[ps][2]).normalize();
          var pspg = new THREE.ConeGeometry(0.012, 0.32, 6);
          pspg.translate(0, 0.16, 0);
          var pspm = new THREE.Mesh(pspg, pspkM);
          pspm.position.copy(pd).multiplyScalar(0.29);
          pspm.quaternion.setFromUnitVectors(UPV, pd);
          preyNew.add(pspm);
        }
        preyNew.add(new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 16), MAT.prey));
        preyNew.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 1), MAT.core));
        var pnoz = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 0.08, 10, 1, true), pspkM);
        pnoz.position.set(-0.32, 0, 0);
        pnoz.rotation.z = Math.PI / 2;
        preyNew.add(pnoz);

        prey.add(new THREE.Mesh(new THREE.SphereGeometry(0.33, 32, 22), MAT.film));
      })();
    }

    var hunt = {
      on: false,
      t: 0,
      whiff: false,
      hasPrey: false,
      preyPos: nose.clone().add(new V3(2.2, 0, 0)),
      startPos: nose.clone().add(new V3(2.2, 0, 0))
    };
    function huntPhase(ht) {
      if (hunt.whiff) {
        if (ht < 0.28) return 'lunge';
        if (ht < 0.56) return 'release';
        return 'done';
      }
      if (ht < 0.25) return 'lunge';
      if (ht < 0.50) return 'seize';
      if (ht < 1.75) return 'rip';
      if (ht < 3.00) return 'feed';
      if (ht < 3.40) return 'release';
      return 'done';
    }

    // Body collision hull for limbs (muscles + plates + cones)
    var conesList = [[fc, 1, f.y, f.z], [rc, -1, r0.y, r0.z]];
    var _Pcol = new V3();
    function collide(Pts, rad, s0) {
      var N = Pts.length - 1;
      for (var i = 1; i <= N; i++) {
        var w = smoothstep(s0, s0 + 0.18, i / N);
        if (w <= 0) continue;
        var p = Pts[i];
        for (var ci = 0; ci < ch.length; ci++) {
          var cc = ch[ci];
          var q = (p.x - cc.x) / (cc.rx * 1.06);
          if (q <= -1 || q >= 1) continue;
          var R0 = prof(cc, q) * (1.14 + (hasCage && cc.main ? 0.14 : 0)) + rad;
          var dy = p.y - cc.y;
          var dz = p.z - cc.z;
          var d = Math.hypot(dy, dz);
          if (d < R0 && d > 1e-4) {
            var k = 1 + (R0 / d - 1) * w;
            p.y = cc.y + dy * k;
            p.z = cc.z + dz * k;
          }
        }
        for (var cni = 0; cni < conesList.length; cni++) {
          var C = conesList[cni];
          var cn = C[0];
          var tt = (C[1] * (p.x - cn.x)) / cn.len;
          if (tt < 0 || tt > 1) continue;
          var R0c = coneR(cn, tt) * 1.08 + rad * 0.9;
          var dyc = p.y - C[2];
          var dzc = p.z - C[3];
          var dc = Math.hypot(dyc, dzc);
          if (dc < R0c && dc > 1e-4) {
            var kc = 1 + (R0c / dc - 1) * w;
            p.y = C[2] + dyc * kc;
            p.z = C[3] + dzc * kc;
          }
        }
      }
      for (var pass = 0; pass < 2; pass++) {
        for (var i2 = 2; i2 < N; i2++) {
          var w2 = smoothstep(s0, s0 + 0.18, i2 / N);
          if (w2 <= 0) continue;
          _Pcol.copy(Pts[i2 - 1]).add(Pts[i2 + 1]).multiplyScalar(0.5);
          Pts[i2].lerp(_Pcol, 0.25 * w2);
        }
      }
    }

    // ---------- Pre-allocated per-frame animation scratch
    var _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _e = new V3(), _s = new V3(), _w2 = new V3();
    var _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
    var _ax = new V3(), _ay = new V3(), _end = new V3(), _mid = new V3(), _pn = new V3(), _dir = new V3();
    var _tubeScratch = { T: new V3(), N: new V3(), B: new V3(), P: new V3() };
    var _oneV = new V3(1, 1, 1);

    var pose = 'swim';
    var finSetting = 0.15;
    var finSpread = 0.15;
    var deadFlag = false;
    var deadAmt = 0;
    var dissolveAmt = 0;
    var cutawayFlag = false;
    var heatLevel = 0.35 + 0.45 * orn;
    var magFreq = Math.round(8 + 26 * (0.5 * geoS + 0.5 * (1 - scl / 1.5)));
    var bodyPitch = 0;
    var tentaclesInitialized = false;

    function updatePetals(t, threatAmt, burstAmt, coaxAmt) {
      if (!petals) return;
      var im = petals.im;
      var inst = petals.inst;
      var flareG = finSpread * 0.2 - burstAmt * 0.06 + (coaxAmt || 0) * 0.14;
      var calm = (1 - deadAmt) * (burstAmt > 0.05 ? 0 : 1);
      for (var i = 0; i < inst.length; i++) {
        var o = inst[i];
        var coaxWave = (coaxAmt || 0) * (0.18 + 0.12 * Math.sin(t * 2.2 - o.base.x * 2.6 + o.j * 3.1));
        var fl = threatAmt * (0.32 + 0.12 * Math.sin(t * 30 + o.j * 20)) * (o.fl0 < 0.05 ? 0.7 : 1) +
          coaxWave +
          o.fl0 + (o.fl0 > 0.1 ? flareG : 0) +
          (o.breath ? 0.16 * calm * (0.5 + 0.5 * Math.sin(t * 1.1 + o.base.x * 4 + o.j * 1.5)) : 0) +
          0.02 * Math.sin(t * 0.8 + o.j * 9) * (1 - deadAmt) * (o.fl0 > 0.1 ? 1 : 0) +
          deadAmt * (o.j * 0.45);
        fl = Math.max(0.015, fl);
        var fO = o.f;
        _a.copy(fO.t).negate().multiplyScalar(Math.cos(fl)).addScaledVector(fO.n, Math.sin(fl));
        _b.copy(fO.n).multiplyScalar(Math.cos(fl)).addScaledVector(fO.t, Math.sin(fl));
        _c.crossVectors(_b, _a).normalize();
        var hide = (cutawayFlag && o.side) ? 0.0001 : 1;
        _m.makeBasis(_a.multiplyScalar(o.L * hide), _c.multiplyScalar(o.W * hide), _b.multiplyScalar(o.L * hide));
        _m.setPosition(o.base);
        im.setMatrixAt(i, _m);
      }
      im.instanceMatrix.needsUpdate = true;
    }

    var _preyL = new V3();
    var NGRAB = 4;
    var _tentRank = new Int8Array(tents.length);
    var _tentSort = [];

    function updateTents(t, dt, threatAmt, burstAmt, speed, huntPhaseName, coaxAmt) {
      var coax = coaxAmt || 0;
      var stepRate = Math.min(1, dt * 8);
      var huntActive = hunt.on && huntPhaseName !== 'done' && huntPhaseName !== 'release';
      if (huntActive && tents.length) {
        _preyL.copy(hunt.preyPos);
        _tentSort.length = 0;
        for (var si0 = 0; si0 < tents.length; si0++) {
          _tentSort.push([tents[si0].root.distanceToSquared(_preyL), si0]);
        }
        _tentSort.sort(function (a, b) { return a[0] - b[0]; });
        for (var ri0 = 0; ri0 < _tentSort.length; ri0++) {
          _tentRank[_tentSort[ri0][1]] = ri0;
        }
      }

      for (var k = 0; k < tents.length; k++) {
        var T = tents[k];
        var n = T.n;
        var root = T.root;
        var bn = _d.crossVectors(n, XA).normalize();
        var tip = _a;
        var hd = _b;
        var rate = 8;
        var splay = 0.35;

        if (deadAmt > 0.5) {
          tip.copy(root).addScaledVector(_s.copy(n).multiplyScalar(0.6).add(new V3(-0.5, 0, 0)).addScaledVector(bn, 0.3 * Math.sin(t * 0.3 + T.ph)).normalize(), T.len * 0.9);
          hd.copy(root).lerp(tip, 0.6).add(new V3(0, -0.15, 0));
          rate = 2;
          splay = 0.15;
        } else if (huntActive) {
          var grab = _tentRank[k] < NGRAB;
          var angW = (k / Math.max(1, tents.length)) * TWO_PI;
          var ripPull = huntPhaseName === 'rip' ? Math.sin(t * 14.5 + k * 2.15) * 0.34 : 0;
          var wrapY = Math.cos(angW) * (0.22 + (huntPhaseName === 'rip' ? 0.16 : 0)) + ripPull * Math.cos(angW + 0.8);
          var wrapZ = Math.sin(angW) * (0.22 + (huntPhaseName === 'rip' ? 0.16 : 0)) + ripPull * Math.sin(angW + 0.8);
          if (grab) {
            tip.set(_preyL.x - 0.12 + (huntPhaseName === 'rip' ? Math.cos(t * 11 + k) * 0.18 : 0), _preyL.y + wrapY, _preyL.z + wrapZ);
            rate = (huntPhaseName === 'lunge' || huntPhaseName === 'rip') ? 16 : 10;
            splay = huntPhaseName === 'rip' ? 0.88 : 0.72;
          } else if (huntPhaseName === 'lunge') {
            tip.copy(root).addScaledVector(_c.set(-1, 0, 0).addScaledVector(n, 0.35).normalize(), T.len * 0.8);
            rate = 16;
            splay = 0.1;
          } else {
            tip.copy(root).addScaledVector(_c.copy(n).multiplyScalar(0.75).add(new V3(-0.65, 0, 0)).normalize(), T.len * 0.68);
            rate = 6;
            splay = 0.3;
          }
          _c.subVectors(tip, root);
          var reachLen = _c.length();
          if (reachLen > T.len * 0.98) {
            tip.copy(root).addScaledVector(_c, (T.len * 0.98) / reachLen);
          }
          hd.copy(root).lerp(tip, 0.5).addScaledVector(n, 0.3);
        } else if (pose === 'crawl' || pose === 'upright') {
          var gait = t * (pose === 'upright' ? 3.2 : 4.5) + k * 1.1;
          var stride = Math.sin(gait) * 0.35;
          var lift = Math.max(0, Math.cos(gait)) * 0.25;
          if (pose === 'upright' && T.ring === 'rear') {
            tip.copy(root).addScaledVector(_c.copy(n).multiplyScalar(0.55).add(new V3(-0.85 + stride * 0.4, lift, 0)).normalize(), T.len * 0.85);
            hd.copy(root).lerp(tip, 0.5).addScaledVector(n, 0.28);
            splay = 0.65;
          } else {
            tip.copy(root).addScaledVector(_c.copy(n).multiplyScalar(0.6).add(new V3(0.45 + stride * 0.4, -0.25 + lift, 0)).addScaledVector(bn, 0.22 * Math.sin(t * 1.5 + T.ph)).normalize(), T.len * 0.8);
            hd.copy(root).lerp(tip, 0.5).addScaledVector(n, 0.25);
            splay = 0.48;
          }
          rate = 10;
        } else if (threatAmt > 0.05) {
          var thShiver = 0.08 * Math.sin(t * 11.0 + T.ph);
          _c.copy(n).multiplyScalar(1.12)
            .add(new V3(-0.22 + thShiver, 0, 0))
            .addScaledVector(bn, 0.14 * Math.sin(t * 2.2 + T.ph * 2)).normalize();
          tip.copy(root).addScaledVector(_c, T.len * 0.98);
          hd.copy(root).lerp(tip, 0.5).addScaledVector(n, 0.08);
          rate = 5 * threatAmt + 4;
          splay = 0.98;
        } else if (coax > 0.05) {
          var cxPhi = t * 1.45 + k * 0.72 + T.ph;
          if (T.ring === 'main') {
            // Forward tentacles reach out ahead of the nose in slow hypnotic lure ribbons
            _c.copy(n).multiplyScalar(0.38 + 0.14 * Math.sin(cxPhi))
              .add(new V3(0.92 + 0.12 * Math.cos(cxPhi), 0, 0))
              .addScaledVector(bn, 0.44 * Math.sin(cxPhi)).normalize();
            tip.copy(root).addScaledVector(_c, T.len * (0.94 + 0.06 * Math.sin(cxPhi)));
            hd.copy(root).lerp(tip, 0.55).addScaledVector(n, 0.26).addScaledVector(bn, -0.24 * Math.sin(cxPhi));
            splay = 0.65 + 0.18 * Math.sin(cxPhi);
          } else {
            // Rear tentacles drift behind as a soft undulating fan
            _c.copy(n).multiplyScalar(0.42)
              .add(new V3(-0.78, 0, 0))
              .addScaledVector(bn, 0.34 * Math.sin(cxPhi)).normalize();
            tip.copy(root).addScaledVector(_c, T.len * 0.9);
            hd.copy(root).lerp(tip, 0.52).addScaledVector(n, 0.18);
            splay = 0.38;
          }
          rate = 4.5;
        } else {
          var rowSpd = 2.4 + Math.min(2.8, speed * 0.22);
          var psi = t * rowSpd - (k / tents.length) * TWO_PI;
          var sw = 0.5 + 0.5 * Math.sin(psi);
          var stream = Math.min(1, burstAmt * 1.5);
          _c.copy(n).multiplyScalar((1 - 0.8 * sw) * (1 - stream) + 0.15 * stream)
            .add(new V3(-(0.35 + 1.0 * sw) * (1 - stream) - 1.2 * stream, 0, 0))
            .addScaledVector(bn, 0.12 * Math.cos(psi)).normalize();
          tip.copy(root).addScaledVector(_c, T.len * (0.85 + 0.1 * sw));
          hd.copy(tip).addScaledVector(_c, -0.35).addScaledVector(n, 0.18 * (1 - sw) * (1 - stream));
          rate = 9;
          splay = 0.2 + 0.25 * (1 - sw);
        }

        if (!tentaclesInitialized) {
          T.tip.copy(tip);
          T.hd = hd.clone();
          T.spl = splay;
        } else {
          var kLerp = Math.min(1, dt * rate);
          T.tip.lerp(tip, kLerp);
          if (!T.hd) T.hd = hd.clone();
          T.hd.lerp(hd, kLerp);
          T.spl += (splay - T.spl) * stepRate;
        }

        var Pts = T.pts;
        var N = Pts.length - 1;
        var p1 = _s.copy(root).addScaledVector(n, 0.3);
        for (var ii = 0; ii <= N; ii++) {
          bezierPoint(root, p1, T.hd, T.tip, ii / N, Pts[ii]);
        }
        collide(Pts, 0.06, 0.12);

        var stretch = Math.max(1, root.distanceTo(T.tip) / (T.len * 0.95));
        T.rs += (1 / Math.sqrt(stretch) - T.rs) * stepRate;
        tubeIntoFast(THREE, T.g, Pts, 0.078 * T.rs, 0.026 * T.rs, 0.7, 16, _tubeScratch);

        // Forked 3 fingers + cilia pad
        _dir.subVectors(Pts[N], Pts[N - 1]).normalize();
        _ax.crossVectors(_dir, Math.abs(_dir.y) < 0.9 ? UPV : XA).normalize();
        _ay.crossVectors(_dir, _ax);
        for (var fj = 0; fj < T.fingers.length; fj++) {
          var F = T.fingers[fj];
          var angF = (fj / T.fingers.length) * TWO_PI + T.ph;
          var cs = Math.cos(angF);
          var sn = Math.sin(angF);
          _w2.set(
            _ax.x * cs + _ay.x * sn,
            _ax.y * cs + _ay.y * sn,
            _ax.z * cs + _ay.z * sn
          );
          _end.copy(Pts[N]).addScaledVector(_dir, 0.16 * (1 - T.spl * 0.4)).addScaledVector(_w2, 0.13 * T.spl);
          _mid.copy(Pts[N]).addScaledVector(_dir, 0.08).addScaledVector(_w2, 0.05 * T.spl);
          for (var ufi = 0; ufi <= finTSegs; ufi++) {
            var u = ufi / finTSegs;
            var um = 1 - u;
            F.pts[ufi].copy(Pts[N]).multiplyScalar(um * um).addScaledVector(_mid, 2 * u * um).addScaledVector(_end, u * u);
          }
          tubeIntoFast(THREE, F.g, F.pts, 0.024, 0.009, 0.8, 0, _tubeScratch);
          _e.subVectors(F.pts[finTSegs], F.pts[finTSegs - 1]).normalize();
          F.pad.position.copy(F.pts[finTSegs]);
          F.pad.quaternion.setFromUnitVectors(UPV, _e);

          if (T.cil) {
            for (var cIdx = 0; cIdx < 8; cIdx++) {
              var ca = (cIdx / 8) * TWO_PI;
              var pq = F.pad.quaternion;
              _b.set(Math.cos(ca) * 0.022, 0.01, Math.sin(ca) * 0.022).applyQuaternion(pq).add(F.pad.position);
              _d.set(Math.cos(ca) * 0.9, 1.6, Math.sin(ca) * 0.9).normalize().applyQuaternion(pq)
                .addScaledVector(_e, (1 - deadAmt) * 0.3 * Math.sin(t * 9 + cIdx + fj + k)).normalize();
              _q.setFromUnitVectors(UPV, _d);
              _m.compose(_b, _q, _s.set(1, 0.035 + 0.02 * ((cIdx * 7) % 3) * (1 - deadAmt * 0.6), 1));
              T.cil.setMatrixAt(fj * 8 + cIdx, _m);
            }
          }
        }
        if (T.cil) T.cil.instanceMatrix.needsUpdate = true;
      }
      tentaclesInitialized = true;
    }

    var _gpToP = new V3();
    var _gpSide = new V3();
    function updateGrapplers(t, dt, threatAmt, strikeAmt, huntPhaseName, coaxAmt) {
      var coax = coaxAmt || 0;
      var huntGrab = hunt.on && (huntPhaseName === 'lunge' || huntPhaseName === 'seize' || huntPhaseName === 'rip' || huntPhaseName === 'feed');
      for (var gi = 0; gi < grap.length; gi++) {
        var G = grap[gi];
        var n = G.n;
        var cp = G.cp;
        var tgt = [G.s1, G.s2, G.s3];
        var rate = 5;

        if (deadAmt > 0.5) {
          tgt = [
            _a.copy(G.root).addScaledVector(n, 0.4).add(new V3(-0.15, 0, 0)).clone(),
            _b.copy(G.root).addScaledVector(n, 0.65).add(new V3(-0.35, 0, 0)).clone(),
            _c.copy(G.root).addScaledVector(n, 0.75).add(new V3(-0.5, 0, 0)).clone()
          ];
          rate = 1.5;
        } else if (huntGrab) {
          var P = hunt.preyPos;
          _gpToP.copy(P).sub(G.root).normalize();
          _gpSide.copy(n).addScaledVector(_gpToP, -n.dot(_gpToP)).normalize();
          if (huntPhaseName === 'lunge') {
            tgt = [
              G.root.clone().addScaledVector(_gpSide, 0.48).addScaledVector(_gpToP, 0.28),
              P.clone().addScaledVector(_gpSide, 0.78).addScaledVector(_gpToP, -0.25),
              P.clone().addScaledVector(_gpSide, 0.74).addScaledVector(_gpToP, 0.25)
            ];
            rate = 14;
          } else if (huntPhaseName === 'rip') {
            var ripWave = Math.sin(t * 14.0 + gi * 2.094);
            var wrenchOut = Math.max(0, ripWave);
            tgt = [
              G.root.clone().addScaledVector(_gpSide, 0.34 + wrenchOut * 0.32).addScaledVector(_gpToP, 0.22),
              P.clone().addScaledVector(_gpSide, 0.36 + wrenchOut * 0.55).addScaledVector(_gpToP, -0.18 + ripWave * 0.16),
              P.clone().addScaledVector(_gpSide, 0.08 + wrenchOut * 0.58).addScaledVector(_gpToP, 0.16 + ripWave * 0.22)
            ];
            rate = 26;
          } else {
            tgt = [
              G.root.clone().addScaledVector(_gpSide, 0.3).addScaledVector(_gpToP, 0.25),
              P.clone().addScaledVector(_gpSide, 0.42).addScaledVector(_gpToP, -0.2),
              P.clone().addScaledVector(_gpSide, 0.12).addScaledVector(_gpToP, 0.12)
            ];
            rate = huntPhaseName === 'seize' ? 30 : 12;
          }
        } else if (strikeAmt > 0.05) {
          var reach = Math.sin(Math.min(1, strikeAmt) * Math.PI);
          tgt = [
            G.root.clone().addScaledVector(n, 0.55 * reach).addScaledVector(XA, 0.35),
            G.s1.clone().addScaledVector(n, 0.45 * reach).addScaledVector(XA, 0.75 * reach),
            nose.clone().add(new V3(0.65 + 0.55 * reach, 0, 0)).addScaledVector(n, 0.25 * (1 - reach))
          ];
          rate = 18;
        } else if (threatAmt > 0.05) {
          // Threat: flare wide outward & recoil elbows back in an intimidating defensive crown
          var clack = Math.pow(Math.max(0, Math.sin(t * 2.4 + G.th)), 12);
          var sway = 0.10 * Math.sin(t * 0.9 + G.th * 2);
          var out = _d.copy(n).multiplyScalar(1 - 0.45 * clack);
          var a1 = _a.copy(G.root).addScaledVector(n, 0.72).addScaledVector(XA, -0.18 + sway * 0.3);
          var a2 = _b.copy(a1).addScaledVector(out, 0.75).addScaledVector(XA, 0.16 + sway);
          var a3 = _c.copy(a2).addScaledVector(out, 0.28 - 0.42 * clack).addScaledVector(XA, 0.34);
          tgt = [
            G.root.clone().lerp(a1, threatAmt).lerp(G.s1, 1 - threatAmt),
            a2.clone().lerp(G.s2, 1 - threatAmt),
            a3.clone().lerp(G.s3, 1 - threatAmt)
          ];
          rate = clack > 0.3 ? 24 : 8;
        } else if (coax > 0.05) {
          // Coax: gather forward close ahead of the nose in an open, swaying welcoming cradle
          var gPhase = t * 1.45 + (gi / Math.max(1, grap.length)) * TWO_PI;
          var beckon = Math.sin(gPhase);
          var tanSw = _d.crossVectors(n, XA).normalize();
          var c1 = _a.copy(G.root).addScaledVector(n, 0.22 + 0.08 * beckon).addScaledVector(XA, 0.46).addScaledVector(tanSw, 0.12 * Math.cos(gPhase));
          var c2 = _b.copy(c1).addScaledVector(n, 0.06).addScaledVector(XA, 0.56).addScaledVector(tanSw, 0.22 * Math.sin(gPhase));
          var c3 = _c.copy(nose).addScaledVector(XA, 0.92 + 0.16 * Math.cos(gPhase)).addScaledVector(n, 0.26 + 0.1 * beckon).addScaledVector(tanSw, 0.18 * beckon);
          tgt = [
            G.root.clone().lerp(c1, coax).lerp(G.s1, 1 - coax),
            c2.clone().lerp(G.s2, 1 - coax),
            c3.clone().lerp(G.s3, 1 - coax)
          ];
          rate = 4.2;
        }

        cp[0].copy(G.root);
        var kL = Math.min(1, dt * rate);
        for (var ci = 0; ci < 3; ci++) cp[ci + 1].lerp(tgt[ci], kL);
        if (!G.crv) G.crv = new THREE.CatmullRomCurve3(cp, false, 'centripetal');
        for (var pi = 0; pi <= grapTSegs; pi++) G.crv.getPoint(pi / grapTSegs, G.pts[pi]);
        if (huntGrab || threatAmt > 0.05 || coax > 0.05 || strikeAmt > 0.05 || deadAmt > 0.5) collide(G.pts, 0.07, 0.3);
        tubeIntoFast(THREE, G.g, G.pts, 0.085, 0.04, 1, 7, _tubeScratch);
        G.knuckle.position.copy(cp[3]);

        _a.subVectors(cp[3], cp[2]).normalize();
        _b.copy(cp[3]).sub(new V3(cp[3].x, 0, 0)).normalize().negate();
        G.hook.position.copy(cp[3]);
        G.hook.quaternion.setFromUnitVectors(UPV, _c.copy(_a).addScaledVector(_b, 0.35).normalize());
      }
    }

    function updateFins(t) {
      var e = finSpread;
      for (var fi = 0; fi < fins.length; fi++) {
        var F = fins[fi];
        var n = F.f.n;
        var bb = F.f.b;
        _a.copy(n).multiplyScalar(0.8).add(new V3(-0.6, 0, 0)).normalize();
        _b.crossVectors(bb, _a).normalize();
        _c.copy(F.d0c).lerp(_a, e).normalize();
        _d.copy(bb).lerp(_b, e);
        _d.addScaledVector(_c, -_d.dot(_c)).normalize();
        _pn.crossVectors(_c, _d).normalize();
        if (_pn.dot(n) < 0) _pn.negate();

        var spread = 0.22 + 1.2 * e;
        var L = F.Lf * (0.9 + 0.35 * e);
        for (var c = 0; c < F.COLS; c++) {
          var fc = c / (F.COLS - 1);
          var ang = (fc - 0.5) * spread;
          _s.copy(_c).multiplyScalar(Math.cos(ang)).addScaledVector(_d, Math.sin(ang));
          var bt = (c % F.SUB) / F.SUB;
          var rip = Math.sin(Math.PI * bt) * 0.04 * e * (1 - deadAmt);
          var pleat = Math.abs(Math.sin(2 * Math.PI * bt)) * 0.03 * (1 - e);
          for (var k = 0; k <= F.SS; k++) {
            var ts = k / F.SS;
            var off = rip * Math.sin(ts * 7 - t * 2.6 + c * 0.6 + F.ph) * ts + pleat * Math.min(1, ts * 5);
            var Pt = F.cols[c][k];
            Pt.copy(F.root).addScaledVector(_s, L * ts).addScaledVector(_pn, off);
            var q = (c * (F.SS + 1) + k) * 3;
            F.pos[q] = Pt.x;
            F.pos[q + 1] = Pt.y;
            F.pos[q + 2] = Pt.z;
          }
          if (c % F.SUB === 0) {
            tubeIntoFast(THREE, F.spars[c / F.SUB], F.cols[c], 0.014, 0.004, 1, 0, _tubeScratch);
          }
        }
        F.g.attributes.position.needsUpdate = true;
        F.g.computeVertexNormals();
      }
    }

    function updateSpikes(t, atkAmt, threatAmt) {
      var d = atkAmt * (1 - deadAmt);
      for (var si = 0; si < spk.length; si++) {
        var S_ = spk[si];
        var L = Math.max(0.0005, S_.len * (S_.apex ? 0.35 + 0.65 * d : d) * (1 + 0.1 * threatAmt * Math.sin(t * 38 + si * 1.7)));
        S_.m.scale.set(1, L, 1);
        S_.m.visible = L > 0.002;
      }
    }

    // Initialize tentacles, fins, grapplers cleanly right on build so first frame looks complete
    updatePetals(0, 0, 0);
    updateFins(0);
    updateTents(0, 0.016, 0, 0, 2, '');
    updateGrapplers(0, 0.016, 0, 0, '');
    updateSpikes(0, 0.25, 0);

    // Measure exact anatomical metric envelope in meters (scaled by sizeScale)
    var bMinX = tail.x, bMaxX = nose.x;
    var bMinY = -0.2, bMaxY = 0.2;
    var bMinZ = -0.2, bMaxZ = 0.2;
    function expandBodyPt(px, py, pz, pad) {
      var p = pad || 0;
      if (px - p < bMinX) bMinX = px - p;
      if (px + p > bMaxX) bMaxX = px + p;
      if (py - p < bMinY) bMinY = py - p;
      if (py + p > bMaxY) bMaxY = py + p;
      if (pz - p < bMinZ) bMinZ = pz - p;
      if (pz + p > bMaxZ) bMaxZ = pz + p;
    }
    for (var biM = 0; biM < ch.length; biM++) {
      var ccM = ch[biM];
      var rHullY = ccM.ry * (hasCage ? cageK : 1.04) * (1 + (ccM.sk || 0));
      var rHullZ = ccM.rz * (hasCage ? cageK : 1.04) * (1 + (ccM.sk || 0));
      expandBodyPt(ccM.x - ccM.rx, ccM.y - rHullY, ccM.z - rHullZ, 0.03);
      expandBodyPt(ccM.x + ccM.rx, ccM.y + rHullY, ccM.z + rHullZ, 0.03);
    }
    for (var tiM = 0; tiM < tents.length; tiM++) {
      var tPts = tents[tiM].pts;
      for (var tpi = 0; tpi < tPts.length; tpi++) expandBodyPt(tPts[tpi].x, tPts[tpi].y, tPts[tpi].z, 0.05);
    }
    for (var fiM = 0; fiM < fins.length; fiM++) {
      var fCols = fins[fiM].cols;
      for (var fci = 0; fci < fCols.length; fci++) {
        var fLast = fCols[fci][fCols[fci].length - 1];
        expandBodyPt(fLast.x, fLast.y, fLast.z, 0.02);
      }
    }
    for (var giM = 0; giM < grap.length; giM++) {
      var gPts = grap[giM].pts;
      for (var gpi = 0; gpi < gPts.length; gpi++) expandBodyPt(gPts[gpi].x, gPts[gpi].y, gPts[gpi].z, 0.06);
    }
    for (var fti = 0; fti < feet.length; fti++) {
      expandBodyPt(feet[fti].x, feet[fti].y, feet[fti].z, 0.06);
    }
    var crawlMinY = bMinY;
    var uTheta = PITCH * 0.72;
    var uSin = Math.sin(uTheta);
    var uCos = Math.cos(uTheta);
    var uprightMinY = Math.min(bMinY, upMin);
    for (var ciU = 0; ciU < ch.length; ciU++) {
      var ccU = ch[ciU];
      var rUY = ccU.ry * (hasCage ? cageK : 1.04) * (1 + (ccU.sk || 0));
      var uxPts = [ccU.x - ccU.rx, ccU.x + ccU.rx];
      var uyPts = [ccU.y - rUY, ccU.y + rUY];
      for (var uxi = 0; uxi < 2; uxi++) {
        for (var uyi = 0; uyi < 2; uyi++) {
          var rotY = uxPts[uxi] * uSin + uyPts[uyi] * uCos - 0.05;
          if (rotY < uprightMinY) uprightMinY = rotY;
        }
      }
    }
    for (var tiC = 0; tiC < tents.length; tiC++) {
      var TC = tents[tiC];
      var cDx = TC.n.x * 0.6 + 0.45;
      var cDy = TC.n.y * 0.6 - 0.25;
      var cDz = TC.n.z * 0.6;
      var cNorm = Math.hypot(cDx, cDy, cDz) || 1;
      var cTipY = TC.root.y + (cDy / cNorm) * (TC.len * 0.8) - 0.08;
      if (cTipY < crawlMinY) crawlMinY = cTipY;
      var rotRootY = TC.root.x * uSin + TC.root.y * uCos;
      var rotReach = rotRootY - TC.len * (TC.ring === 'rear' ? 0.55 : 0.75) - 0.08;
      if (rotReach < uprightMinY) uprightMinY = rotReach;
    }
    for (var ftiC = 0; ftiC < feet.length; ftiC++) {
      var ftP = feet[ftiC];
      if (ftP.y - 0.08 < crawlMinY) crawlMinY = ftP.y - 0.08;
      var ftRotY = ftP.x * uSin + ftP.y * uCos - 0.08;
      if (ftRotY < uprightMinY) uprightMinY = ftRotY;
    }
    var footprintR = Math.max(Math.abs(bMinX), Math.abs(bMaxX), Math.abs(bMinZ), Math.abs(bMaxZ)) * sizeScale;
    var bodyAxisM = (nose.x - tail.x) * sizeScale;
    var axisLengthM = (bMaxX - bMinX) * sizeScale;
    var totalDiameterM = Math.max(bMaxY - bMinY, bMaxZ - bMinZ) * sizeScale;
    var boundsOuter = {
      xMin: -bMaxZ * sizeScale,
      xMax: -bMinZ * sizeScale,
      yMin: bMinY * sizeScale,
      yMax: bMaxY * sizeScale,
      zMin: bMinX * sizeScale,
      zMax: bMaxX * sizeScale,
      crawlMinY: crawlMinY * sizeScale,
      uprightMinY: uprightMinY * sizeScale,
      footprintR: footprintR
    };

    var moFlash = 0;
    var atkLevel = 0.2;
    var kPhase = (seed % 100) * 0.01;
    var smoothFreq = 0.52;
    var tearAmt = 0;
    var tearSeed = 0;

    function setTorn(amt, phase) {
      tearAmt = Math.min(1, Math.max(0, Number(amt) || 0));
      tearSeed = Number(phase) || 0;
      if (tearAmt > 0.001) {
        deadFlag = true;
      }
      var idx = 0;
      for (var ci = 0; ci < bodyGroup.children.length; ci++) {
        var child = bodyGroup.children[ci];
        if (child === crField || child === prey) continue;
        if (!child.userData._tearInit) {
          child.userData._tearInit = true;
          child.userData._tearPos = child.position.clone();
          var ang = (idx * 2.39996 + seed * 0.13) % TWO_PI;
          var axTilt = 0.06 + (idx % 4) * 0.10;
          child.userData._tearDir = new V3(axTilt, Math.sin(ang), Math.cos(ang)).normalize();
          child.userData._tearSpin = new V3(
            Math.sin(ang * 1.7) * 0.72,
            Math.cos(ang * 1.3) * 0.72,
            Math.sin(ang * 0.9) * 0.72
          );
        }
        var bPos = child.userData._tearPos;
        if (tearAmt > 0.001) {
          var spread = tearAmt * (0.14 + (idx % 4) * 0.12);
          var shudder = Math.sin(tearSeed * 15.0 + idx * 1.9) * 0.04 * tearAmt * (1 - tearAmt * 0.5);
          child.position.copy(bPos)
            .addScaledVector(child.userData._tearDir, spread + shudder);
          child.rotation.set(
            child.userData._tearSpin.x * tearAmt,
            child.userData._tearSpin.y * tearAmt,
            child.userData._tearSpin.z * tearAmt
          );
        } else {
          child.position.copy(bPos);
          child.rotation.set(0, 0, 0);
        }
        idx += 1;
      }
    }

    function getJawWorldPos(outVec) {
      bodyGroup.updateMatrixWorld(true);
      var src = hunt.on ? hunt.preyPos : feedP;
      return outVec.copy(src).applyMatrix4(bodyGroup.matrixWorld);
    }

    function triggerAttack(localDir, showPrey, isWhiff) {
      if (deadFlag) return false;
      var wasWhiff = hunt.on && hunt.whiff && hunt.t < 0.45;
      hunt.on = true;
      hunt.whiff = !!isWhiff;
      hunt.t = (!hunt.whiff && wasWhiff) ? 0.25 : 0;
      hunt.hasPrey = !hunt.whiff && (showPrey !== false);
      var d = localDir ? _a.copy(localDir).normalize() : _a.set(1, 0.08, 0.05).normalize();
      hunt.startPos.copy(nose).addScaledVector(d, 1.85);
      hunt.preyPos.copy(hunt.startPos);
      prey.position.copy(hunt.preyPos);
      prey.scale.setScalar(1);
      U.cov.value = 0;
      if (isHero) {
        preyNew.visible = true;
        prey.visible = hunt.hasPrey;
      }
      moFlash = 1.0;
      return true;
    }

    function update(dt, t, speed, yawRate, threatAmt, burstAmt, strikeAmt, camDist, animateDetail, coaxAmt) {
      var coax = Math.min(1, Math.max(0, coaxAmt || 0));
      U.time.value = t;
      deadAmt += ((deadFlag ? 1 : 0) - deadAmt) * Math.min(1, dt * (deadFlag ? 5.2 : 2.5));
      var lysDrive = Math.max(deadAmt, Math.max(dissolveAmt, tearAmt * 0.95));
      U.lys.value = lysDrive;
      U.live.value = 1 - Math.min(1, lysDrive);
      if (dissolveAmt > 0.01) {
        var shrink = Math.max(0.01, 1 - smoothstep(0.32, 1.0, dissolveAmt));
        bodyGroup.scale.setScalar(shrink);
        bodyGroup.rotation.x = dissolveAmt * 0.7;
      } else {
        bodyGroup.scale.setScalar(1);
        var swimBank = Math.max(-0.22, Math.min(0.22, (yawRate || 0) * 0.14)) * (1 - deadAmt);
        bodyGroup.rotation.x = swimBank;
      }

      var hPh = '';
      var ripEnv = 0;
      if (hunt.on) {
        hunt.t += dt;
        hPh = huntPhase(hunt.t);
        if (deadFlag || hPh === 'done') {
          hunt.on = false;
          prey.visible = false;
          U.cov.value = 0;
          hPh = '';
        } else {
          if (hPh === 'lunge') {
            var lu = smoothstep(0, 0.25, hunt.t);
            hunt.preyPos.copy(hunt.startPos).lerp(feedP, lu * 0.45);
          } else if (hPh === 'seize') {
            var su = smoothstep(0.25, 0.50, hunt.t);
            hunt.preyPos.copy(hunt.startPos).lerp(feedP, 0.45 + su * 0.3);
          } else if (hPh === 'rip') {
            ripEnv = Math.sin(smoothstep(0.50, 1.75, hunt.t) * Math.PI);
            hunt.preyPos.lerp(feedP, Math.min(1, dt * 6.0));
            hunt.preyPos.z += Math.sin(hunt.t * 14.5) * 0.08 * ripEnv;
          } else {
            hunt.preyPos.lerp(feedP, Math.min(1, dt * 8.0));
          }
          prey.position.copy(hunt.preyPos);
          prey.rotation.x += dt * (hPh === 'rip' ? 3.2 : 0.85);
          prey.rotation.y += dt * (hPh === 'rip' ? 2.4 : 0.45);
          U.cov.value = hPh === 'feed'
            ? Math.min(1, (hunt.t - 1.75) / 1.1)
            : (hPh === 'release' ? 1 : 0);
          var pScale = hPh === 'feed'
            ? Math.max(0.001, 1 - smoothstep(2.05, 3.00, hunt.t))
            : (hPh === 'release' ? 0.001 : 1);
          prey.scale.setScalar(pScale);
          if (hPh === 'lunge' || hPh === 'seize' || hPh === 'rip') moFlash = 1.0;
        }
      }

      var lungeActive = hunt.on && (hPh === 'lunge' || hPh === 'seize' || hPh === 'rip' || hPh === 'feed');
      moFlash = Math.max(0, moFlash - dt * 2.2);

      // Smooth Kuramoto phase-oscillator chain (0.45-0.96 Hz) driving seamless magnetic dipole flux
      var targetFreq = lerp(0.45, 0.96, Math.min(1, threatAmt * 0.75 + coax * 0.25 + burstAmt * 0.5 + (lungeActive ? 0.65 : 0))) * (1 - deadAmt * 0.88);
      smoothFreq += (targetFreq - smoothFreq) * Math.min(1, dt * 1.8);
      kPhase = (kPhase + dt * smoothFreq) % 1000;
      U.beat.value = kPhase;
      U.magPhase.value = kPhase * TWO_PI;
      var pulse = (0.5 - 0.5 * Math.cos(kPhase * TWO_PI)) * (1 - deadAmt);
      U.moPulse.value = pulse;
      U.moPh.value += dt * (0.45 + 1.4 * threatAmt + 1.0 * coax + 1.3 * burstAmt + (lungeActive ? 1.2 : 0)) * (1 - deadAmt);
      U.moK.value += (lerp(38, 66, Math.min(1, threatAmt + coax * 0.4 + (lungeActive ? 0.45 : 0))) - U.moK.value) * Math.min(1, dt * 2.5);
      U.moAmp.value = Math.min(1.2, lerp(0.5, 0.85, Math.max(threatAmt, coax * 0.85)) + moFlash * 0.45) * (1 - deadAmt);

      U.close.value = camDist < 5.5 ? smoothstep(5.5, 2.2, camDist) : 0;
      U.flut.value = Math.max(burstAmt * 0.85, lungeActive ? 0.45 : 0);

      // Smooth fin spread, body upright pitch & jaw-wrench shake during 'rip'
      var targetFin = deadFlag ? 0.02 : (hunt.on && hPh !== 'release' ? 0.0 : Math.max(finSetting, Math.max(threatAmt * 0.92, coax * 0.68, burstAmt * 0.65)));
      finSpread += (targetFin - finSpread) * Math.min(1, dt * (hunt.on ? 9 : 6));
      var targetPitch = (pose === 'upright' && !deadFlag) ? PITCH * 0.72 : (hunt.on && hPh === 'lunge' ? -0.11 : 0);
      bodyPitch += (targetPitch - bodyPitch) * Math.min(1, dt * 5);
      bodyGroup.rotation.z = bodyPitch + Math.sin(hunt.t * 11.0) * 0.08 * ripEnv;
      bodyGroup.rotation.y = -Math.PI / 2 + Math.sin(hunt.t * 15.0) * 0.16 * ripEnv;

      // Update muscle contraction array
      for (var mi = 0; mi < 32; mi++) {
        U.act.value[mi] = (0.18 + 0.35 * Math.min(1, speed / 8) + 0.4 * threatAmt + 0.28 * coax + (lungeActive ? 0.45 : 0) + 0.3 * Math.sin(t * 2.5 + mi * 0.7)) * (1 - deadAmt);
      }

      // Smooth magnetic dipole flux lines
      var magVal = shared.uMag.value;
      if (magVal > 0.01) {
        crField.visible = true;
        crFieldMat.uniforms.uCoax.value = coax;
        crFieldMat.uniforms.uOpacity.value = magVal * (isHero ? 0.68 : 0.42) * (1 - deadAmt * 0.78);
      } else {
        crField.visible = false;
      }

      var targetAtk = (lungeActive || threatAmt > 0.5) ? 1.0 : Math.max(0.2, Math.max(threatAmt, burstAmt * 0.5, strikeAmt) * (1 - coax * 0.6));
      atkLevel += (targetAtk - atkLevel) * Math.min(1, dt * (hunt.on ? 10 : 3.5));

      if (animateDetail) {
        updatePetals(t, threatAmt, burstAmt, coax);
        updateFins(t);
        updateTents(t, dt, threatAmt, burstAmt, speed, hPh, coax);
        updateGrapplers(t, dt, threatAmt, strikeAmt, hPh, coax);
        updateSpikes(t, atkLevel, threatAmt);
      }

      return pulse;
    }

    function setPose(nextPose) {
      pose = nextPose || 'swim';
      deadFlag = pose === 'dead';
      if (!deadFlag && tearAmt > 0) setTorn(0, 0);
    }

    function setDissolve(val) {
      dissolveAmt = Math.min(1, Math.max(0, Number(val) || 0));
      if (dissolveAmt > 0.01) deadFlag = true;
    }

    function setCutaway(on) {
      cutawayFlag = !!on;
      U.cut.value = cutawayFlag ? 1 : 0;
    }

    function setVanes(v01) {
      finSetting = Math.min(1, Math.max(0, Number(v01) || 0));
    }

    function getJetWorldPositions(outList) {
      outerGroup.updateMatrixWorld();
      for (var i = 0; i < jets.length; i++) {
        if (!outList[i]) outList[i] = { p: new V3(), dir: new V3() };
        outList[i].p.copy(jets[i].p).applyMatrix4(bodyGroup.matrixWorld);
        outList[i].dir.copy(jets[i].dir).transformDirection(bodyGroup.matrixWorld);
      }
      return jets.length;
    }

    function dispose() {
      outerGroup.traverse(function (obj) {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(function (mm) { mm.dispose(); });
          else obj.material.dispose();
        }
      });
    }

    return {
      group: outerGroup,
      bodyGroup: bodyGroup,
      traits: {
        arch: arch,
        planLabel: Genome.PLAN_MAP[arch] || arch,
        nChambers: nCh,
        hitRadius: creatureHitRadius,
        axisLengthM: axisLengthM,
        bodyAxisM: bodyAxisM,
        totalDiameterM: totalDiameterM,
        boundsOuter: boundsOuter,
        heatLevel: heatLevel,
        magFreq: magFreq,
        upMin: upMin
      },
      triggerAttack: triggerAttack,
      isAttacking: function () { return hunt.on; },
      getAttackPhase: function () { return hunt.on ? huntPhase(hunt.t) : ''; },
      setTorn: setTorn,
      update: update,
      setPose: setPose,
      setDissolve: setDissolve,
      setCutaway: setCutaway,
      setVanes: setVanes,
      getJawWorldPos: getJawWorldPos,
      getJetWorldPositions: getJetWorldPositions,
      dispose: dispose
    };
  }

  global.XenoCreature = {
    build: build
  };
})(window);
