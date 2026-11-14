/**
 * XenoWorld — Lanse Viziteh deep sulfur basin (single-pass Three.js r160),
 * Headlamp (VIS) / heatCol (IR) / magCol (MAG) multispectral optics,
 * full Character Creator & Individuals Vault wiring, sulfur jet propulsion, and quarry hunt.
 */
(function (global) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var ARENA_RADIUS = 56;
  var FLOOR_Y = -18;
  var QUARRY_COUNT = 6;

  var GLSL_WORLD_SENSE = [
    'vec3 w_heatCol(float h){h=clamp(h,0.0,1.0);',
    '  vec3 a=vec3(0.0,0.0,0.02),b=vec3(0.22,0.02,0.32),c=vec3(0.86,0.22,0.06),d=vec3(1.0,0.8,0.25),e=vec3(1.0,1.0,0.92);',
    '  return h<0.25?mix(a,b,h/0.25):h<0.5?mix(b,c,(h-0.25)/0.25):h<0.8?mix(c,d,(h-0.5)/0.3):mix(d,e,(h-0.8)/0.2);}',
    'vec3 w_magCol(float m){m=clamp(m,0.0,1.2);',
    '  vec3 a=vec3(0.0,0.004,0.012),b=vec3(0.03,0.05,0.28),c=vec3(0.1,0.75,0.95),d=vec3(0.92,1.0,1.0);',
    '  return m<0.3?mix(a,b,m/0.3):m<0.75?mix(b,c,(m-0.3)/0.45):mix(c,d,min(1.0,(m-0.75)/0.45));}'
  ].join('\n');

  function patchWorldMaterial(mat, shared, opts) {
    var baseHeat = opts.heat !== undefined ? opts.heat : 0.14;
    var baseMag = opts.mag !== undefined ? opts.mag : 0.16;
    var isVent = !!opts.isVent;
    var isShell = !!opts.isShell;
    var isPort = !!opts.isPort;
    var isIce = !!opts.isIce;
    var isTendril = !!opts.isTendril;

    mat.onBeforeCompile = function (sh) {
      sh.uniforms.uIR = shared.uIR;
      sh.uniforms.uMag = shared.uMag;
      sh.uniforms.uTime = shared.uTime;
      sh.uniforms.uSens = shared.uSens;
      sh.uniforms.uPulse = shared.uPulse;

      if (sh.vertexShader.indexOf('vXrWorldP;') === -1) {
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vXrWorldP;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 _wp=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\n_wp=instanceMatrix*_wp;\n#endif\nvXrWorldP=(modelMatrix*_wp).xyz;');
      }

      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uIR;\nuniform float uMag;\nuniform float uTime;\nuniform vec3 uSens;\nuniform float uPulse;\nvarying vec3 vXrWorldP;\n' + GLSL_WORLD_SENSE)
        .replace('#include <fog_fragment>', [
          'if(uIR>0.001||uMag>0.001){',
          '  float _md=distance(vXrWorldP,uSens);',
          '  float _att=1.0/(1.0+pow(_md/22.0,2.2));',
          '  vec3 _wc=vec3(0.0);',
          '  if(uIR>0.001){',
          '    float _h=' + baseHeat.toFixed(3) + ';',
          isShell ? '_h+=0.08*smoothstep(-16.0,-19.0,vXrWorldP.y)+0.06*sin(vXrWorldP.x*0.18+vXrWorldP.z*0.16);' : '',
          isVent ? 'float _vh=smoothstep(-18.0,-8.0,vXrWorldP.y);_h=mix(0.28,0.88,_vh)+0.08*sin(uTime*3.0+vXrWorldP.y);' : '',
          isPort ? '_h=0.78+0.06*sin(uTime*1.8);' : '',
          isIce ? '_h=0.04+0.03*cos(vXrWorldP.x*0.2)*sin(vXrWorldP.z*0.2);' : '',
          isTendril ? '_h=0.22+0.12*sin(vXrWorldP.y*0.4-uTime*2.0);' : '',
          '    _wc=mix(_wc,w_heatCol(_h),uIR);',
          '  }',
          '  if(uMag>0.001){',
          '    float _m=' + baseMag.toFixed(3) + '*_att;',
          isShell ? 'float _vein=smoothstep(0.93,0.99,abs(sin(vXrWorldP.x*0.09+vXrWorldP.y*0.07)*cos(vXrWorldP.z*0.08)));_m=max(_m,_vein*(0.45+0.25*uPulse)*_att);' : '',
          isTendril ? '_m=0.55+0.4*sin(vXrWorldP.y*0.8-uTime*4.2+uPulse*2.0);' : '',
          isPort ? '_m=0.45*_att;' : '',
          '    _wc=mix(_wc,w_magCol(_m),uMag);',
          '  }',
          '  gl_FragColor.rgb=mix(gl_FragColor.rgb,_wc,clamp(uIR+uMag,0.0,1.0));',
          '}',
          '#include <fog_fragment>'
        ].join('\n'));
    };
    mat.customProgramCacheKey = function () {
      return 'xr_w_' + baseHeat + '_' + baseMag + (isVent ? 'v' : '') + (isShell ? 's' : '') + (isPort ? 'p' : '') + (isIce ? 'i' : '') + (isTendril ? 't' : '');
    };
    return mat;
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

    // Specular environment map (bright top key + cold rim panel so vantablack & greigite edges catch glints)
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

    // Shared multispectral uniforms
    var shared = {
      uTime: { value: 0 },
      uIR: { value: 0 },
      uMag: { value: 0 },
      uPulse: { value: 0 },
      uSens: { value: new THREE.Vector3() }
    };

    // Exact 010667b4 fog colors per optical mode
    var fogColorVis = new THREE.Color(0.047, 0.043, 0.027);
    var fogColorLightVis = new THREE.Color(0.075, 0.088, 0.092);
    var fogColorIR = new THREE.Color(0.13, 0.012, 0.20);
    var fogColorMag = new THREE.Color(0.0, 0.0, 0.025);
    scene.background = fogColorVis.clone();
    scene.fog = new THREE.FogExp2(fogColorVis.getHex(), 0.022);

    var camera = new THREE.PerspectiveCamera(50, 1, 0.15, 190);
    // Start at close 3/4 specimen inspection angle so every anatomical structure is immediately visible
    camera.position.set(3.8, 1.25, 2.9);

    var controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.45;
    controls.maxDistance = 26;
    controls.enablePan = false;

    // Faithful Lanse Viziteh + Specimen lighting rig
    var hemi = new THREE.HemisphereLight(0x3a4a58, 0x07090b, 0.52);
    scene.add(hemi);

    var keyLight = new THREE.DirectionalLight(0xfff3e6, 2.0);
    keyLight.position.set(-4, 6, 5);
    scene.add(keyLight);

    var rimLight = new THREE.DirectionalLight(0x9fc4ff, 2.2);
    rimLight.position.set(3, 2.5, -6);
    scene.add(rimLight);

    var headlamp = new THREE.SpotLight(0xfff2dc, 36, 75, Math.PI * 0.36, 0.65, 1.0);
    headlamp.position.copy(camera.position);
    scene.add(headlamp);
    scene.add(headlamp.target);

    var portLight = new THREE.PointLight(0xff3510, 4.5, 48, 1.4);
    portLight.position.set(0, 6, -ARENA_RADIUS + 8);
    scene.add(portLight);

    // Build Abyssal Chamber Environment
    var env = buildEnvironment(THREE, scene, shared);

    // State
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
    var playerPos = new THREE.Vector3(0, 0, 0);
    var playerVel = new THREE.Vector3(0, 0, 0);
    var playerYaw = 0.45;
    var playerPitch = 0;
    var playerBank = 0;
    var burstTimer = 0;
    var threatTimer = 0;
    var strikeTimer = 0;
    var strikeRing = createShockwaveRing(THREE, scene);

    // Sulfur Jet Exhaust Particles (emitted from the 7 rear nozzles)
    var jetSystem = createJetExhaust(THREE, scene, shared);
    var jetEmitList = [];

    var huntedTotal = 0;
    var waveCleared = 0;
    var waveNumber = 1;
    var quarryPool = [];

    // Pre-allocated movement vectors
    var fwdVec = new THREE.Vector3();
    var desiredFwd = new THREE.Vector3();
    var tmpVec = new THREE.Vector3();
    var camDelta = new THREE.Vector3();
    var eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');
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
        var angle = (q / QUARRY_COUNT) * TWO_PI + (Math.random() - 0.5) * 0.6;
        var dist = 16 + Math.random() * 26;
        var pos = new THREE.Vector3(
          Math.cos(angle) * dist,
          -6 + Math.random() * 18,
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
      if (currentPose === 'dead') return;
      strikeTimer = 0.65;
      threatTimer = Math.max(threatTimer, 1.1);
      burstTimer = Math.max(burstTimer, 0.45);
      strikeRing.trigger(playerPos);

      var captured = false;
      for (var i = 0; i < quarryPool.length; i++) {
        var q = quarryPool[i];
        if (!q.alive) continue;
        if (q.pos.distanceTo(playerPos) < 11.5) {
          captureQuarry(q);
          captured = true;
          break;
        }
      }
      if (!captured) {
        for (var j = 0; j < quarryPool.length; j++) {
          var q2 = quarryPool[j];
          if (q2.alive && q2.pos.distanceTo(playerPos) < 26) {
            q2.threat = 1.0;
          }
        }
      }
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

    // ---------- DOM Bindings (Creator + Vault + Scanner + HUD)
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
            });
          }
          quarryBox.appendChild(btn);
        })(quarryPool[i]);
      }
    }

    // Spectrum buttons
    document.querySelectorAll('[data-spec]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setSpectrum(this.getAttribute('data-spec'));
      });
    });

    // Plan buttons
    document.querySelectorAll('[data-arch]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var archVal = this.getAttribute('data-arch') || '';
        if (archVal) currentGenome.P.arch = archVal;
        else delete currentGenome.P.arch;
        rebuildPlayer(currentGenome, true);
      });
    });

    // Morphology & Shape Sliders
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

    // Vanes slider (realtime smooth articulation, zero rebuild!)
    var finInp = document.getElementById('rng-fins');
    if (finInp) {
      finInp.addEventListener('input', function () {
        finsVal = Number(this.value) / 100;
        var vEl = document.getElementById('val-fins');
        if (vEl) vEl.textContent = String(this.value);
        if (playerCreature) playerCreature.setVanes(finsVal);
      });
    }

    // Pose buttons (SWIM / CRAWL / UPRIGHT / DEAD)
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

    var btnNewSeed = document.getElementById('btn-reseed-self');
    if (btnNewSeed) {
      btnNewSeed.addEventListener('click', function () {
        var next = Genome.random(undefined, currentGenome.P);
        rebuildPlayer(next, false);
      });
    }

    var btnResetSelf = document.getElementById('btn-reset-self');
    if (btnResetSelf) {
      btnResetSelf.addEventListener('click', function () {
        rebuildPlayer(Genome.DEFAULT_GENOME, false);
      });
    }

    // Vault CRUD + Export / Import + XP1 Share Code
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

    if (btnThreat) {
      btnThreat.addEventListener('click', function () {
        threatToggle = !threatToggle;
        this.classList.toggle('is-active', threatToggle);
        this.setAttribute('aria-pressed', threatToggle ? 'true' : 'false');
      });
    }

    if (btnCruise) {
      btnCruise.addEventListener('click', function () {
        autoCruise = !autoCruise;
        this.classList.toggle('is-active', autoCruise);
        this.setAttribute('aria-pressed', autoCruise ? 'true' : 'false');
      });
    }

    // Keyboard swim / optics controls
    global.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      var k = e.key.toLowerCase();
      keys[k] = true;
      if (k === '1') setSpectrum('vis');
      else if (k === '2') setSpectrum('ir');
      else if (k === '3') setSpectrum('mag');
      else if (k === ' ') {
        e.preventDefault();
        triggerBurst();
      } else if (k === 'f') {
        triggerStrike();
      } else if (k === 'c') {
        threatToggle = !threatToggle;
        if (btnThreat) {
          btnThreat.classList.toggle('is-active', threatToggle);
          btnThreat.setAttribute('aria-pressed', threatToggle ? 'true' : 'false');
        }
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
      scene.fog.density = 0.022 * fv + 0.045 * irW + 0.024 * magW;

      headlamp.intensity = 38 * fv;
      keyLight.intensity = 2.0 * fv + 0.3 * (1 - fv);
      rimLight.intensity = 2.2 * fv + 0.2 * (1 - fv);
      hemi.intensity = 0.52 * fv + 0.12;
      portLight.intensity = 4.8 * fv;

      env.fieldMat.opacity = 0.55 * magW;
      env.plumeMat.opacity = 0.25 * fv + 0.72 * irW;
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
      if (hudHunt) {
        hudHunt.textContent = 'HUNT ' + String(waveCleared).padStart(2, '0') + '/' + String(QUARRY_COUNT).padStart(2, '0') + ' · W' + waveNumber;
      }
      if (hudTrg) {
        if (nearest) {
          var dm = Math.round(nearestDist);
          hudTrg.textContent = dm <= 11
            ? 'LOCK ' + dm + 'm · STRIKE'
            : 'TRG ' + dm + 'm · ' + nearest.creature.traits.magFreq + 'Hz';
          hudTrg.classList.toggle('is-locked', dm <= 11);
        } else {
          hudTrg.textContent = 'TRG NONE';
          hudTrg.classList.remove('is-locked');
        }
      }
      if (hudSpeed) {
        hudSpeed.textContent = 'VEL ' + speed.toFixed(1) + ' · ' + Math.round(fps) + ' FPS';
      }
      stage.setAttribute('data-fps', String(Math.round(fps)));
    }

    // Boot state
    rebuildPlayer(currentGenome, false);
    renderVault();
    spawnQuarryWave();
    setSpectrum('vis');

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

      // Swim steering
      var thrust = 0;
      var yawRate = 0;
      var pitchRate = 0;
      if (currentPose !== 'dead') {
        if (keys['w'] || keys['arrowup']) thrust += 1;
        if (keys['s'] || keys['arrowdown']) thrust -= 0.7;
        if (keys['a'] || keys['arrowleft']) yawRate += 1;
        if (keys['d'] || keys['arrowright']) yawRate -= 1;
        if (keys['q']) pitchRate += 1;
        if (keys['e']) pitchRate -= 1;
      }

      if (autoCruise && currentPose === 'swim' && thrust === 0) thrust = 0.65;
      if (burstTimer > 0) {
        burstTimer = Math.max(0, burstTimer - dt);
        thrust = Math.max(thrust, 2.0);
      }
      if (threatTimer > 0) threatTimer = Math.max(0, threatTimer - dt);
      if (strikeTimer > 0) strikeTimer = Math.max(0, strikeTimer - dt);

      playerYaw += yawRate * 2.1 * dt;
      playerPitch = Math.max(-1.1, Math.min(1.1, playerPitch + pitchRate * 1.45 * dt));
      playerBank += (-yawRate * 0.32 - playerBank) * Math.min(1, dt * 5);

      eulerTmp.set(-playerPitch, playerYaw, playerBank, 'YXZ');
      fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();

      var accel = (currentPose === 'crawl' || currentPose === 'upright' ? 10.0 : 22.0) * thrust;
      playerVel.addScaledVector(fwdVec, accel * dt);
      playerVel.multiplyScalar(Math.exp(-2.85 * dt));

      camDelta.copy(playerVel).multiplyScalar(dt);
      playerPos.add(camDelta);

      // Floor / spherical containment (if Crawl/Upright, keep near walkable basin height if near bottom)
      if (currentPose === 'crawl' || currentPose === 'upright') {
        var targetFloor = FLOOR_Y + 1.5;
        if (playerPos.y > targetFloor) {
          playerPos.y += (targetFloor - playerPos.y) * Math.min(1, dt * 1.4);
        }
      }
      var r = playerPos.length();
      if (r > ARENA_RADIUS - 5) {
        tmpVec.copy(playerPos).multiplyScalar(1 / r);
        playerPos.copy(tmpVec).multiplyScalar(ARENA_RADIUS - 5);
        playerVel.addScaledVector(tmpVec, -18 * dt);
      }
      if (playerPos.y < FLOOR_Y + 1.2) {
        playerPos.y = FLOOR_Y + 1.2;
      }

      camera.position.add(camDelta);
      controls.target.copy(playerPos);
      controls.update();

      headlamp.position.copy(camera.position);
      headlamp.target.position.copy(playerPos);
      headlamp.target.updateMatrixWorld();

      var camDist = camera.position.distanceTo(playerPos);
      var speed = playerVel.length();
      var threatAmt = threatToggle ? 1.0 : Math.min(1, threatTimer);
      var burstAmt = Math.min(1, burstTimer);
      var strikeAmt = Math.min(1, strikeTimer * 1.6);

      if (playerCreature) {
        playerCreature.group.position.copy(playerPos);
        playerCreature.group.quaternion.setFromEuler(eulerTmp);
        var pPulse = playerCreature.update(dt, simTime, speed, yawRate, threatAmt, burstAmt, strikeAmt, camDist, true);
        shared.uPulse.value = pPulse;

        if (!reducedMotion && (burstAmt > 0.05 || speed > 3.2)) {
          jetEmitAcc += dt * (burstAmt > 0.05 ? 60 : 18);
          if (jetEmitAcc >= 1) {
            jetEmitAcc -= Math.floor(jetEmitAcc);
            var jc = playerCreature.getJetWorldPositions(jetEmitList);
            jetSystem.emit(jetEmitList, jc, burstAmt > 0.05 ? 5.5 : 2.2);
          }
        }
      }

      // Quarry AI + capture collisions
      for (var qi = 0; qi < quarryPool.length; qi++) {
        var q = quarryPool[qi];
        if (!q.alive) continue;
        var toPlayer = tmpVec.subVectors(playerPos, q.pos);
        var distToPlayer = toPlayer.length();

        if (distToPlayer < 4.0) {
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
        if (qr > ARENA_RADIUS - 8) {
          q.pos.multiplyScalar((ARENA_RADIUS - 8) / qr);
          q.yaw += Math.PI * 0.65;
        }
        if (q.pos.y < FLOOR_Y + 2) q.pos.y = FLOOR_Y + 2;

        q.creature.group.position.copy(q.pos);
        q.creature.group.lookAt(q.pos.x + q.vel.x, q.pos.y + q.vel.y, q.pos.z + q.vel.z);
        q.creature.update(dt, simTime, q.vel.length(), 0, q.threat, 0, 0, distToPlayer, distToPlayer < 40);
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

    // 1. Lanse Viziteh Cavern Dome + Ice Ceiling Cap + Research Bay Porthole Arc
    var shellGeo = new THREE.IcosahedronGeometry(ARENA_RADIUS + 8, 2);
    var shellMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x0d1216,
      roughness: 0.92,
      metalness: 0.25,
      side: THREE.BackSide,
      flatShading: true
    }), shared, { heat: 0.14, mag: 0.18, isShell: true });
    scene.add(new THREE.Mesh(shellGeo, shellMat));

    var floorGeo = new THREE.PlaneGeometry(ARENA_RADIUS * 2.2, ARENA_RADIUS * 2.2, 28, 28);
    floorGeo.rotateX(-Math.PI / 2);
    var fp = floorGeo.attributes.position;
    for (var fi = 0; fi < fp.count; fi++) {
      var fx = fp.getX(fi);
      var fz = fp.getZ(fi);
      var hill = Math.sin(fx * 0.09) * Math.cos(fz * 0.1) * 1.1 + Math.max(0, Math.hypot(fx, fz) - 26) * 0.12;
      fp.setY(fi, FLOOR_Y + hill);
    }
    floorGeo.computeVertexNormals();
    var floorMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x161813,
      roughness: 0.95,
      metalness: 0.12,
      flatShading: true
    }), shared, { heat: 0.17, mag: 0.12 });
    scene.add(new THREE.Mesh(floorGeo, floorMat));

    var iceGeo = new THREE.CircleGeometry(ARENA_RADIUS, 24);
    iceGeo.rotateX(Math.PI / 2);
    iceGeo.translate(0, 26, 0);
    var iceMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x182632,
      roughness: 0.35,
      metalness: 0.1,
      side: THREE.DoubleSide
    }), shared, { heat: 0.04, mag: 0.06, isIce: true });
    scene.add(new THREE.Mesh(iceGeo, iceMat));

    // Red research portholes recessed on north dome wall
    var portMat = patchWorldMaterial(new THREE.MeshBasicMaterial({ color: 0xff3b18 }), shared, { heat: 0.78, mag: 0.45, isPort: true });
    for (var pIdx = -1; pIdx <= 1; pIdx++) {
      var port = new THREE.Mesh(new THREE.CircleGeometry(2.2, 16), portMat);
      port.position.set(pIdx * 8.5, 5 + (pIdx === 0 ? 1.5 : 0), -ARENA_RADIUS + 9);
      scene.add(port);
    }

    // 2. Hydrothermal Vents & GPU-animated plumes
    var ventMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x1c1b18,
      roughness: 0.85,
      metalness: 0.35,
      flatShading: true
    }), shared, { heat: 0.55, mag: 0.35, isVent: true });
    var ventGeo = new THREE.ConeGeometry(3.2, 10, 7);
    var plumePts = [];
    for (var v = 0; v < 7; v++) {
      var va = (v / 7) * TWO_PI + 0.3;
      var vr = 16 + rng() * 24;
      var vx = Math.cos(va) * vr;
      var vz = Math.sin(va) * vr;
      var vy = FLOOR_Y + 3.5 + rng() * 1.5;
      var vm = new THREE.Mesh(ventGeo, ventMat);
      vm.position.set(vx, vy, vz);
      vm.rotation.y = rng() * TWO_PI;
      scene.add(vm);

      for (var p = 0; p < 48; p++) {
        plumePts.push(vx + (rng() - 0.5) * 2.8, vy + 4 + rng() * 26, vz + (rng() - 0.5) * 2.8);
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
      size: 2.0,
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
          '#include <begin_vertex>\ntransformed.y = -14.0 + mod(transformed.y + 14.0 + uTime * 2.6, 30.0);\ntransformed.x += sin(uTime * 1.4 + position.z) * 0.7;\n'
        );
    };
    scene.add(new THREE.Points(plumeGeo, plumeMat));

    // 3. GPU-swaying Sulfur Kelp Forest (900 instances)
    var kelpCount = 900;
    var kelpGeo = new THREE.PlaneGeometry(0.38, 7.2, 1, 4);
    kelpGeo.translate(0, 3.6, 0);
    var kelpMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x24341e,
      emissive: 0x091206,
      roughness: 0.6,
      side: THREE.DoubleSide
    }), shared, { heat: 0.14, mag: 0.14 });
    var origCompile = kelpMat.onBeforeCompile;
    kelpMat.onBeforeCompile = function (sh) {
      origCompile(sh);
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nfloat hFrac=clamp(position.y/7.2,0.0,1.0);\nvec3 iPos=vec3(0.0);\n#ifdef USE_INSTANCING\niPos=vec3(instanceMatrix[3][0],instanceMatrix[3][1],instanceMatrix[3][2]);\n#endif\ntransformed.x+=sin(uTime*1.5+iPos.x*0.2+hFrac*2.5)*hFrac*0.95;\ntransformed.z+=cos(uTime*1.2+iPos.z*0.2+hFrac*2.1)*hFrac*0.8;\n'
      );
    };
    kelpMat.customProgramCacheKey = function () { return 'xr_w_kelp'; };
    var kelpMesh = new THREE.InstancedMesh(kelpGeo, kelpMat, kelpCount);
    var kd = new THREE.Object3D();
    for (var ki = 0; ki < kelpCount; ki++) {
      var ka = rng() * TWO_PI;
      var kr = 8 + Math.sqrt(rng()) * (ARENA_RADIUS - 14);
      kd.position.set(Math.cos(ka) * kr, FLOOR_Y - 0.3, Math.sin(ka) * kr);
      kd.rotation.set(0, rng() * TWO_PI, 0);
      var ks = 0.6 + rng() * 1.0;
      kd.scale.set(ks, ks * (0.7 + rng() * 0.8), ks);
      kd.updateMatrix();
      kelpMesh.setMatrixAt(ki, kd.matrix);
    }
    scene.add(kelpMesh);

    // 4. Crystal Mineral Gardens
    var cryGeo = new THREE.ConeGeometry(0.42, 4.2, 5);
    cryGeo.translate(0, 2.1, 0);
    var cryMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x385866,
      roughness: 0.2,
      metalness: 0.4,
      flatShading: true
    }), shared, { heat: 0.12, mag: 0.25 });
    var cryCount = 42;
    var cryMesh = new THREE.InstancedMesh(cryGeo, cryMat, cryCount);
    for (var ci = 0; ci < cryCount; ci++) {
      var ca = rng() * TWO_PI;
      var cr = 12 + rng() * (ARENA_RADIUS - 18);
      kd.position.set(Math.cos(ca) * cr, FLOOR_Y, Math.sin(ca) * cr);
      kd.rotation.set((rng() - 0.5) * 0.4, rng() * TWO_PI, (rng() - 0.5) * 0.4);
      var cs = 0.6 + rng() * 1.1;
      kd.scale.set(cs, cs, cs);
      kd.updateMatrix();
      cryMesh.setMatrixAt(ci, kd.matrix);
    }
    scene.add(cryMesh);

    // 5. Arched Electromagnetic Plasma Tendrils + Magnetic Field Loops (MAG mode)
    var tendrilMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0x161c22,
      roughness: 0.35,
      metalness: 0.75
    }), shared, { heat: 0.28, mag: 0.72, isTendril: true });
    var fieldMat = new THREE.LineBasicMaterial({
      color: 0x56e0ff,
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    for (var ti = 0; ti < 8; ti++) {
      var ta = (ti / 8) * TWO_PI + 0.15;
      var tr = 24 + (ti % 2) * 11;
      var tx = Math.cos(ta) * tr;
      var tz = Math.sin(ta) * tr;
      var tPts = [];
      for (var ts = 0; ts <= 8; ts++) {
        var u = ts / 8;
        tPts.push(new THREE.Vector3(tx + Math.sin(u * Math.PI) * 3.5 * Math.cos(ta), FLOOR_Y + u * 22, tz + Math.sin(u * Math.PI) * 3.5 * Math.sin(ta)));
      }
      var crvT = new THREE.CatmullRomCurve3(tPts);
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(crvT, 18, 0.28, 6, false), tendrilMat));

      for (var lp = 0; lp < 2; lp++) {
        var fPts = [];
        var angOff = lp * Math.PI * 0.5;
        for (var s = 0; s <= 28; s++) {
          var phi = (s / 28) * TWO_PI;
          fPts.push(
            tx + Math.cos(phi) * 3.8 * Math.cos(ta + angOff),
            FLOOR_Y + 11 + Math.sin(phi) * 9.5,
            tz + Math.cos(phi) * 3.8 * Math.sin(ta + angOff)
          );
        }
        var fg = new THREE.BufferGeometry();
        fg.setAttribute('position', new THREE.Float32BufferAttribute(fPts, 3));
        scene.add(new THREE.Line(fg, fieldMat));
      }
    }

    // 6. Drifting Sulfur Jellies (Radiolarian vs Classic toggleable!)
    var JEL_N = 90;
    var radGeo = new THREE.IcosahedronGeometry(0.4, 0);
    var classicGeo = new THREE.SphereGeometry(0.4, 12, 8, 0, TWO_PI, 0, Math.PI * 0.62);
    var jelMat = patchWorldMaterial(new THREE.MeshStandardMaterial({
      color: 0xd8cfa0,
      emissive: 0x16120a,
      roughness: 0.25,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide
    }), shared, { heat: 0.34, mag: 0.22 });

    var radMesh = new THREE.InstancedMesh(radGeo, jelMat, JEL_N);
    var classicMesh = new THREE.InstancedMesh(classicGeo, jelMat, JEL_N);
    classicMesh.visible = false;
    scene.add(radMesh);
    scene.add(classicMesh);

    var jelData = [];
    for (var ji = 0; ji < JEL_N; ji++) {
      var ja = rng() * TWO_PI;
      var jr = 9 + rng() * (ARENA_RADIUS - 14);
      jelData.push({
        x: Math.cos(ja) * jr,
        y: FLOOR_Y + 4 + rng() * 34,
        z: Math.sin(ja) * jr,
        phase: rng() * TWO_PI,
        spd: 0.4 + rng() * 0.7,
        sc: 0.45 + rng() * 0.65
      });
    }

    // 7. Suspended sulfur motes (500 points)
    var motePts = [];
    for (var mp = 0; mp < 500; mp++) {
      motePts.push((rng() - 0.5) * 96, (rng() - 0.5) * 44, (rng() - 0.5) * 96);
    }
    var moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.Float32BufferAttribute(motePts, 3));
    var moteMat = new THREE.PointsMaterial({
      color: 0xaab49e,
      size: 0.38,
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
          '#include <begin_vertex>\ntransformed.y += sin(uTime * 0.45 + position.x * 0.15) * 1.8;\ntransformed.x += cos(uTime * 0.35 + position.z * 0.15) * 1.4;\n'
        );
    };
    scene.add(new THREE.Points(moteGeo, moteMat));

    return {
      fieldMat: fieldMat,
      plumeMat: plumeMat,
      setJellyClassic: function (on) {
        radMesh.visible = !on;
        classicMesh.visible = !!on;
      },
      update: function (dt, t) {
        var activeMesh = classicMesh.visible ? classicMesh : radMesh;
        for (var i = 0; i < JEL_N; i++) {
          var d = jelData[i];
          var pulse = 1 + 0.18 * Math.sin(t * 2.4 * d.spd + d.phase);
          kd.position.set(
            d.x + Math.sin(t * 0.25 * d.spd + d.phase) * 1.6,
            d.y + Math.cos(t * 0.4 * d.spd + d.phase) * 1.4,
            d.z
          );
          kd.rotation.set(0, t * 0.3 + d.phase, 0);
          kd.scale.set(d.sc * pulse, d.sc / Math.sqrt(pulse), d.sc * pulse);
          kd.updateMatrix();
          activeMesh.setMatrixAt(i, kd.matrix);
        }
        activeMesh.instanceMatrix.needsUpdate = true;
        void dt;
      }
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
