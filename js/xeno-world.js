/**
 * XenoWorld — single-scene Three.js r160 cavern ocean arena, character creator bridge,
 * VIS / IR / MAG multispectral optics, buoyant swim physics, and randomized Xenolithodes hunt.
 */
(function (global) {
  'use strict';

  var TWO_PI = Math.PI * 2;
  var ARENA_RADIUS = 72;
  var QUARRY_COUNT = 6;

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
    } catch (e) {
      showError(stage, 'WEBGL CONTEXT UNAVAILABLE');
      return;
    }

    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.className = 'xr-canvas';
    renderer.domElement.setAttribute('aria-label', 'Xeno Rock 3D viewport');
    stage.insertBefore(renderer.domElement, stage.firstChild);

    // Clear initial static fallback if present
    var errEl = document.getElementById('err');
    if (errEl) errEl.hidden = true;

    // Shared GPU uniforms for instant single-pass VIS / IR / MAG switching
    var shared = {
      uTime: { value: 0 },
      uIR: { value: 0 },
      uMag: { value: 0 }
    };

    var scene = new THREE.Scene();
    var fogColorVis = new THREE.Color(0x02060d);
    var fogColorIR = new THREE.Color(0x080112);
    var fogColorMag = new THREE.Color(0x010716);
    var fogColorLight = new THREE.Color(0x09131d);
    scene.background = fogColorVis.clone();
    scene.fog = new THREE.FogExp2(fogColorVis.getHex(), 0.0115);

    var camera = new THREE.PerspectiveCamera(56, 1, 0.25, 240);
    camera.position.set(5.4, 2.2, 6.8);

    var controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 3.2;
    controls.maxDistance = 34;
    controls.enablePan = false;

    // Lighting
    var hemiLight = new THREE.HemisphereLight(0x44d8ff, 0x090414, 0.9);
    scene.add(hemiLight);

    var headlamp = new THREE.SpotLight(0xc8f6ff, 48, 95, Math.PI * 0.34, 0.65, 1.1);
    headlamp.position.copy(camera.position);
    scene.add(headlamp);
    scene.add(headlamp.target);

    var coreFill = new THREE.PointLight(0x00ffaa, 9, 28, 1.4);
    scene.add(coreFill);

    // Environment
    var env = buildEnvironment(THREE, scene, shared);

    // State
    var spectrum = 'vis'; // 'vis' | 'ir' | 'mag'
    var targetIR = 0;
    var targetMag = 0;
    var currentGenome = Genome.normalize(Genome.DEFAULT_GENOME);
    var currentPose = 'swim';
    var cutawayOn = false;
    var autoCruise = false;
    var reducedMotion = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);

    var playerCreature = null;
    var playerPos = new THREE.Vector3(0, 0, 0);
    var playerVel = new THREE.Vector3(0, 0, 0);
    var playerYaw = 0;
    var playerPitch = 0;
    var playerBank = 0;
    var burstTimer = 0;
    var threatTimer = 0;
    var strikeTimer = 0;
    var strikeRing = createShockwaveRing(THREE, scene);

    var huntedTotal = 0;
    var waveCleared = 0;
    var waveNumber = 1;
    var quarryPool = [];

    // Pre-allocated movement scratch vectors (zero per-frame allocations)
    var fwdVec = new THREE.Vector3();
    var rightVec = new THREE.Vector3();
    var upVec = new THREE.Vector3();
    var desiredFwd = new THREE.Vector3();
    var tmpVec = new THREE.Vector3();
    var camDelta = new THREE.Vector3();
    var eulerTmp = new THREE.Euler(0, 0, 0, 'YXZ');

    var keys = Object.create(null);

    function rebuildPlayer(genome) {
      currentGenome = Genome.normalize(genome);
      if (playerCreature) {
        scene.remove(playerCreature.group);
        playerCreature.dispose();
      }
      playerCreature = Creature.build(currentGenome, shared, { lod: 'hero' });
      playerCreature.setPose(currentPose);
      playerCreature.setCutaway(cutawayOn);
      playerCreature.group.position.copy(playerPos);
      scene.add(playerCreature.group);
      syncCreatorInputs();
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
        var dist = 20 + Math.random() * 34;
        var pos = new THREE.Vector3(
          Math.cos(angle) * dist,
          (Math.random() - 0.5) * 28,
          Math.sin(angle) * dist
        );
        cr.group.position.copy(pos);
        scene.add(cr.group);
        quarryPool.push({
          id: q + 1,
          code: Genome.PLANS[g.plan].code,
          creature: cr,
          pos: pos,
          vel: new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 2),
          yaw: Math.random() * TWO_PI,
          turnBias: (Math.random() - 0.5) * 0.45,
          speedBase: 2.2 + Math.random() * 2.1,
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
      burstTimer = Math.max(burstTimer, 0.85);
    }

    function triggerStrike() {
      strikeTimer = 0.55;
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
        // Flare nearby quarry in response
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
      if (waveCleared >= QUARRY_COUNT) {
        waveNumber += 1;
        spawnQuarryWave();
      }
    }

    // Resize & Viewport handling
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

    // Wire UI
    var hudHunt = document.getElementById('hud-hunt');
    var hudTrg = document.getElementById('hud-trg');
    var hudSpeed = document.getElementById('hud-speed');
    var codeInput = document.getElementById('inp-code');
    var seedBadge = document.getElementById('seed-val');
    var vaultBox = document.getElementById('vault-chips');
    var quarryBox = document.getElementById('quarry-list');
    var btnCruise = document.getElementById('btn-cruise');

    function syncCreatorInputs() {
      var planBtns = document.querySelectorAll('[data-plan]');
      for (var i = 0; i < planBtns.length; i++) {
        var pid = Number(planBtns[i].getAttribute('data-plan'));
        planBtns[i].classList.toggle('is-active', pid === currentGenome.plan);
        planBtns[i].setAttribute('aria-pressed', pid === currentGenome.plan ? 'true' : 'false');
      }
      for (var k = 0; k < Genome.SLIDER_KEYS.length; k++) {
        var key = Genome.SLIDER_KEYS[k];
        var el = document.getElementById('rng-' + key);
        if (el) el.value = String(Math.round(currentGenome[key] * 100));
        var valEl = document.getElementById('val-' + key);
        if (valEl) valEl.textContent = String(Math.round(currentGenome[key] * 100));
      }
      if (seedBadge) seedBadge.textContent = '#' + currentGenome.seed;
      if (codeInput) codeInput.value = Genome.encode(currentGenome);
    }

    function renderVault() {
      if (!vaultBox) return;
      var items = Genome.loadVault();
      vaultBox.innerHTML = '';
      for (var i = 0; i < items.length; i++) {
        (function (item) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'xr-chip';
          btn.textContent = item.tag;
          btn.title = item.code;
          btn.addEventListener('click', function () {
            var dec = Genome.decode(item.code);
            if (dec) rebuildPlayer(dec);
          });
          vaultBox.appendChild(btn);
        })(items[i]);
      }
    }

    function renderQuarryList() {
      if (!quarryBox) return;
      quarryBox.innerHTML = '';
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
              // Orient player smoothly toward selected quarry
              tmpVec.subVectors(q.pos, playerPos);
              playerYaw = Math.atan2(tmpVec.x, tmpVec.z);
              var hDist = Math.hypot(tmpVec.x, tmpVec.z) || 1;
              playerPitch = Math.atan2(tmpVec.y, hDist);
            });
          }
          quarryBox.appendChild(btn);
        })(quarryPool[i]);
      }
    }

    // Spectrum buttons
    var specBtns = document.querySelectorAll('[data-spec]');
    for (var sb = 0; sb < specBtns.length; sb++) {
      specBtns[sb].addEventListener('click', function () {
        setSpectrum(this.getAttribute('data-spec'));
      });
    }

    // Plan buttons
    var planButtons = document.querySelectorAll('[data-plan]');
    for (var pb = 0; pb < planButtons.length; pb++) {
      planButtons[pb].addEventListener('click', function () {
        currentGenome.plan = Number(this.getAttribute('data-plan')) || 0;
        rebuildPlayer(currentGenome);
      });
    }

    // Sliders
    for (var sk = 0; sk < Genome.SLIDER_KEYS.length; sk++) {
      (function (key) {
        var inp = document.getElementById('rng-' + key);
        if (!inp) return;
        inp.addEventListener('input', function () {
          currentGenome[key] = Number(this.value) / 100;
          rebuildPlayer(currentGenome);
        });
      })(Genome.SLIDER_KEYS[sk]);
    }

    // Pose toggles
    var poseBtns = document.querySelectorAll('[data-pose]');
    for (var po = 0; po < poseBtns.length; po++) {
      poseBtns[po].addEventListener('click', function () {
        currentPose = this.getAttribute('data-pose') || 'swim';
        if (playerCreature) playerCreature.setPose(currentPose);
        for (var k = 0; k < poseBtns.length; k++) {
          var act = poseBtns[k] === this;
          poseBtns[k].classList.toggle('is-active', act);
          poseBtns[k].setAttribute('aria-pressed', act ? 'true' : 'false');
        }
      });
    }

    var chkCutaway = document.getElementById('chk-cutaway');
    if (chkCutaway) {
      chkCutaway.addEventListener('click', function () {
        cutawayOn = !cutawayOn;
        this.classList.toggle('is-active', cutawayOn);
        this.setAttribute('aria-pressed', cutawayOn ? 'true' : 'false');
        if (playerCreature) playerCreature.setCutaway(cutawayOn);
      });
    }

    var btnNewSeed = document.getElementById('btn-reseed-self');
    if (btnNewSeed) {
      btnNewSeed.addEventListener('click', function () {
        rebuildPlayer(Genome.random());
      });
    }

    var btnResetSelf = document.getElementById('btn-reset-self');
    if (btnResetSelf) {
      btnResetSelf.addEventListener('click', function () {
        rebuildPlayer(Genome.DEFAULT_GENOME);
      });
    }

    var btnCopy = document.getElementById('btn-copy-code');
    if (btnCopy && codeInput) {
      btnCopy.addEventListener('click', function () {
        var txt = Genome.encode(currentGenome);
        codeInput.value = txt;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).catch(function () {});
        }
        btnCopy.textContent = 'COPIED';
        setTimeout(function () { btnCopy.textContent = 'COPY'; }, 1000);
      });
    }

    var btnLoad = document.getElementById('btn-load-code');
    if (btnLoad && codeInput) {
      btnLoad.addEventListener('click', function () {
        var dec = Genome.decode(codeInput.value);
        if (dec) {
          rebuildPlayer(dec);
          btnLoad.textContent = 'OK';
        } else {
          btnLoad.textContent = 'ERR';
        }
        setTimeout(function () { btnLoad.textContent = 'LOAD'; }, 900);
      });
    }

    var btnSave = document.getElementById('btn-save-vault');
    if (btnSave) {
      btnSave.addEventListener('click', function () {
        Genome.saveToVault(currentGenome);
        renderVault();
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

    if (btnCruise) {
      btnCruise.addEventListener('click', function () {
        autoCruise = !autoCruise;
        this.classList.toggle('is-active', autoCruise);
        this.setAttribute('aria-pressed', autoCruise ? 'true' : 'false');
      });
    }

    // Keyboard controls (ignored when typing inside inputs)
    global.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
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
        threatTimer = 1.3;
      }
    });
    global.addEventListener('keyup', function (e) {
      keys[e.key.toLowerCase()] = false;
    });

    // Sync with Acidburn mode theme
    function onModeChange() {
      // Keep deep abyssal darkness in IR/MAG; adapt slight ambient lift only in VIS light mode
      updateBackgroundColor(0);
    }
    global.addEventListener('acidburn-mode-change', onModeChange);

    function updateBackgroundColor(t) {
      var isLight = document.body.classList.contains('light-mode');
      var baseVis = isLight ? fogColorLight : fogColorVis;
      tmpVec.set(baseVis.r, baseVis.g, baseVis.b);
      var irW = shared.uIR.value;
      var magW = shared.uMag.value;
      scene.background.copy(baseVis).lerp(fogColorIR, irW).lerp(fogColorMag, magW);
      scene.fog.color.copy(scene.background);
      // Brighter headlamp in VIS, dimmed in IR/MAG so false-color signals dominate
      var specDim = Math.max(irW, magW);
      headlamp.intensity = (1.0 - specDim * 0.72) * 52;
      hemiLight.intensity = 0.88 - specDim * 0.45;
      env.fieldMat.opacity = 0.08 + magW * 0.78;
      env.plumeMat.opacity = 0.20 + irW * 0.70;
      void t;
    }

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
    rebuildPlayer(currentGenome);
    renderVault();
    spawnQuarryWave();
    setSpectrum('vis');

    var lastTime = performance.now();
    var simTime = 0;
    var fpsAccum = 0;
    var fpsFrames = 0;
    var smoothedFps = 60;
    var uiTimer = 0;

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

      // Smooth spectrum blend
      var specSpeed = reducedMotion ? 1.0 : Math.min(1, dt * 10);
      shared.uIR.value += (targetIR - shared.uIR.value) * specSpeed;
      shared.uMag.value += (targetMag - shared.uMag.value) * specSpeed;
      updateBackgroundColor(simTime);

      // Swim steering
      var thrust = 0;
      var yawRate = 0;
      var pitchRate = 0;
      if (keys['w'] || keys['arrowup']) thrust += 1;
      if (keys['s'] || keys['arrowdown']) thrust -= 0.7;
      if (keys['a'] || keys['arrowleft']) yawRate += 1;
      if (keys['d'] || keys['arrowright']) yawRate -= 1;
      if (keys['q']) pitchRate += 1;
      if (keys['e']) pitchRate -= 1;

      if (autoCruise && thrust === 0) thrust = 0.65;
      if (burstTimer > 0) {
        burstTimer = Math.max(0, burstTimer - dt);
        thrust = Math.max(thrust, 1.85);
      }
      if (threatTimer > 0) threatTimer = Math.max(0, threatTimer - dt);
      if (strikeTimer > 0) strikeTimer = Math.max(0, strikeTimer - dt);

      playerYaw += yawRate * 2.15 * dt;
      playerPitch = Math.max(-1.15, Math.min(1.15, playerPitch + pitchRate * 1.45 * dt));
      playerBank += (-yawRate * 0.35 - playerBank) * Math.min(1, dt * 5);

      eulerTmp.set(-playerPitch, playerYaw, playerBank, 'YXZ');
      fwdVec.set(0, 0, 1).applyEuler(eulerTmp).normalize();
      rightVec.set(1, 0, 0).applyEuler(eulerTmp).normalize();
      upVec.set(0, 1, 0).applyEuler(eulerTmp).normalize();

      var accel = 26.0 * thrust;
      playerVel.addScaledVector(fwdVec, accel * dt);
      playerVel.multiplyScalar(Math.exp(-2.85 * dt)); // water drag

      camDelta.copy(playerVel).multiplyScalar(dt);
      playerPos.add(camDelta);

      // Soft spherical chamber containment
      var r = playerPos.length();
      if (r > ARENA_RADIUS - 6) {
        tmpVec.copy(playerPos).multiplyScalar(1 / r);
        playerPos.copy(tmpVec).multiplyScalar(ARENA_RADIUS - 6);
        playerVel.addScaledVector(tmpVec, -18 * dt);
      }

      // Move camera + OrbitControls smoothly with creature
      camera.position.add(camDelta);
      controls.target.copy(playerPos);
      controls.update();

      headlamp.position.copy(camera.position);
      headlamp.target.position.copy(playerPos).addScaledVector(fwdVec, 6);
      headlamp.target.updateMatrixWorld();
      coreFill.position.copy(playerPos);

      var speed = playerVel.length();
      if (playerCreature) {
        playerCreature.group.position.copy(playerPos);
        playerCreature.group.quaternion.setFromEuler(eulerTmp);
        playerCreature.update(dt, simTime, speed, yawRate, threatTimer, true);
      }

      // Update quarry AI + collisions
      for (var i = 0; i < quarryPool.length; i++) {
        var q = quarryPool[i];
        if (!q.alive) continue;
        var toPlayer = tmpVec.subVectors(playerPos, q.pos);
        var distToPlayer = toPlayer.length();

        if (distToPlayer < 4.2) {
          captureQuarry(q);
          continue;
        }

        // Wander or evade if player rushes close
        if (distToPlayer < 16 && speed > 4.5) {
          q.threat = Math.min(1, q.threat + dt * 2.5);
          q.yaw = Math.atan2(-toPlayer.x, -toPlayer.z);
        } else {
          q.threat = Math.max(0, q.threat - dt * 0.8);
          q.yaw += (q.turnBias + Math.sin(simTime * 0.4 + q.id) * 0.35) * dt;
        }

        var tgtSpd = q.speedBase * (1.0 + q.threat * 0.9);
        desiredFwd.set(
          Math.sin(q.yaw),
          Math.sin(simTime * 0.55 + q.id * 1.7) * 0.22,
          Math.cos(q.yaw)
        ).normalize();
        q.vel.lerp(desiredFwd.multiplyScalar(tgtSpd), Math.min(1, dt * 2.4));
        q.pos.addScaledVector(q.vel, dt);

        var qr = q.pos.length();
        if (qr > ARENA_RADIUS - 10) {
          q.pos.multiplyScalar((ARENA_RADIUS - 10) / qr);
          q.yaw += Math.PI * 0.65;
        }

        q.creature.group.position.copy(q.pos);
        q.creature.group.lookAt(
          q.pos.x + q.vel.x,
          q.pos.y + q.vel.y,
          q.pos.z + q.vel.z
        );
        // Distance LOD for tentacle mesh updates
        q.creature.update(dt, simTime, q.vel.length(), 0, q.threat, distToPlayer < 52);
      }

      // Update ambient drifters + shockwave ring
      env.update(dt, simTime);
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
          plan: currentGenome.plan,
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
    var geo = new THREE.TorusGeometry(1, 0.08, 8, 36);
    var mat = new THREE.MeshBasicMaterial({
      color: 0x00ffff,
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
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
        if (t >= 1) {
          mesh.visible = false;
          t = 0;
          return;
        }
        mesh.scale.setScalar(1.0 + t * 11.0);
        mat.opacity = (1 - t) * 0.85;
      }
    };
  }

  function buildEnvironment(THREE, scene, shared) {
    var rng = global.XenoGenome.mulberry32(7711);

    // 1. Lithic outer shell (icosahedral cavern)
    var shellGeo = new THREE.IcosahedronGeometry(ARENA_RADIUS + 14, 2);
    var shellMat = new THREE.MeshStandardMaterial({
      color: 0x0a1420,
      roughness: 0.9,
      metalness: 0.25,
      side: THREE.BackSide,
      flatShading: true
    });
    shellMat.onBeforeCompile = function (shader) {
      shader.uniforms.uIR = shared.uIR;
      shader.uniforms.uMag = shared.uMag;
      shader.uniforms.uTime = shared.uTime;
      shader.vertexShader =
        'varying vec3 vW;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n'
        );
      shader.fragmentShader =
        'uniform float uIR;\nuniform float uMag;\nuniform float uTime;\nvarying vec3 vW;\n' +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n' +
          'float vein = smoothstep(0.92, 0.99, abs(sin(vW.x * 0.09 + vW.y * 0.07) * cos(vW.z * 0.08)));\n' +
          'totalEmissiveRadiance += vec3(0.02, 0.14, 0.22) * vein;\n' +
          'totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(0.18, 0.02, 0.12) * (0.4 + vein), uIR);\n' +
          'totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(0.0, 0.45, 0.7) * vein * (0.6 + 0.4 * sin(uTime * 2.0 + vW.y * 0.1)), uMag);\n'
        );
    };
    scene.add(new THREE.Mesh(shellGeo, shellMat));

    // 2. Thermal vents & plumes on lower basin
    var ventMat = new THREE.MeshStandardMaterial({
      color: 0x151e28,
      roughness: 0.85,
      metalness: 0.35
    });
    var ventGeo = new THREE.ConeGeometry(3.8, 12, 7);
    var plumePts = [];
    for (var v = 0; v < 6; v++) {
      var va = (v / 6) * TWO_PI + 0.3;
      var vr = 22 + rng() * 32;
      var vx = Math.cos(va) * vr;
      var vz = Math.sin(va) * vr;
      var vy = -44 + rng() * 6;
      var vm = new THREE.Mesh(ventGeo, ventMat);
      vm.position.set(vx, vy, vz);
      vm.rotation.y = rng() * TWO_PI;
      scene.add(vm);

      for (var p = 0; p < 55; p++) {
        plumePts.push(vx + (rng() - 0.5) * 3.5, vy + 5 + rng() * 34, vz + (rng() - 0.5) * 3.5);
      }
    }

    var dotSize = 32;
    var dotData = new Uint8Array(dotSize * dotSize * 4);
    for (var dy = 0; dy < dotSize; dy++) {
      for (var dx = 0; dx < dotSize; dx++) {
        var nx = (dx + 0.5) / dotSize * 2 - 1;
        var ny = (dy + 0.5) / dotSize * 2 - 1;
        var d2 = Math.max(0, 1 - Math.sqrt(nx * nx + ny * ny));
        var a = Math.round(Math.pow(d2, 1.8) * 255);
        var idx = (dy * dotSize + dx) * 4;
        dotData[idx] = 255;
        dotData[idx + 1] = 255;
        dotData[idx + 2] = 255;
        dotData[idx + 3] = a;
      }
    }
    var dotTex = new THREE.DataTexture(dotData, dotSize, dotSize, THREE.RGBAFormat);
    dotTex.needsUpdate = true;

    var plumeGeo = new THREE.BufferGeometry();
    plumeGeo.setAttribute('position', new THREE.Float32BufferAttribute(plumePts, 3));
    var plumeMat = new THREE.PointsMaterial({
      color: 0xff6b2b,
      size: 2.2,
      map: dotTex,
      alphaTest: 0.02,
      transparent: true,
      opacity: 0.28,
      depthWrite: false
    });
    plumeMat.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = shared.uTime;
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\ntransformed.y = -40.0 + mod(transformed.y + 40.0 + uTime * 3.4, 38.0);\n' +
          'transformed.x += sin(uTime * 1.4 + position.z) * 0.9;\n'
        );
    };
    scene.add(new THREE.Points(plumeGeo, plumeMat));

    // 3. GPU-swaying lithic fronds / kelp (1100 instances, 0 CPU frame work)
    var kelpCount = 1100;
    var kelpGeo = new THREE.PlaneGeometry(0.42, 8.5, 1, 4);
    kelpGeo.translate(0, 4.25, 0);
    var kelpMat = new THREE.MeshStandardMaterial({
      color: 0x0b3a4a,
      emissive: 0x041d26,
      roughness: 0.5,
      side: THREE.DoubleSide
    });
    kelpMat.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = shared.uTime;
      shader.uniforms.uIR = shared.uIR;
      shader.uniforms.uMag = shared.uMag;
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n' +
          'float hFrac = clamp(position.y / 8.5, 0.0, 1.0);\n' +
          'vec3 iPos = vec3(0.0);\n' +
          '#ifdef USE_INSTANCING\n' +
          '  iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);\n' +
          '#endif\n' +
          'transformed.x += sin(uTime * 1.5 + iPos.x * 0.2 + hFrac * 2.5) * hFrac * 1.1;\n' +
          'transformed.z += cos(uTime * 1.2 + iPos.z * 0.2 + hFrac * 2.1) * hFrac * 0.9;\n'
        );
      shader.fragmentShader =
        'uniform float uIR;\nuniform float uMag;\n' +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n' +
          'totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(0.04, 0.01, 0.14), uIR);\n' +
          'totalEmissiveRadiance = mix(totalEmissiveRadiance, vec3(0.0, 0.28, 0.45), uMag);\n'
        );
    };
    var kelpMesh = new THREE.InstancedMesh(kelpGeo, kelpMat, kelpCount);
    var kd = new THREE.Object3D();
    for (var ki = 0; ki < kelpCount; ki++) {
      var ka = rng() * TWO_PI;
      var kr = 12 + Math.sqrt(rng()) * (ARENA_RADIUS - 16);
      kd.position.set(Math.cos(ka) * kr, -48 + rng() * 7, Math.sin(ka) * kr);
      kd.rotation.set(0, rng() * TWO_PI, 0);
      var ks = 0.65 + rng() * 1.1;
      kd.scale.set(ks, ks * (0.7 + rng() * 0.9), ks);
      kd.updateMatrix();
      kelpMesh.setMatrixAt(ki, kd.matrix);
    }
    kelpMesh.instanceMatrix.needsUpdate = true;
    scene.add(kelpMesh);

    // 4. Magnetic field harmonic loops
    var fieldMat = new THREE.LineBasicMaterial({
      color: 0x00ffff,
      transparent: true,
      opacity: 0.08
    });
    for (var m = 0; m < 12; m++) {
      var mPts = [];
      var mAz = (m / 12) * TWO_PI;
      var rx = 28 + (m % 3) * 14;
      for (var s = 0; s <= 40; s++) {
        var ang = (s / 40) * TWO_PI;
        mPts.push(
          Math.cos(mAz) * (12 + Math.sin(ang) * rx),
          Math.cos(ang) * 34,
          Math.sin(mAz) * (12 + Math.sin(ang) * rx)
        );
      }
      var mGeo = new THREE.BufferGeometry();
      mGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPts, 3));
      scene.add(new THREE.Line(mGeo, fieldMat));
    }

    // 5. GPU-drifting suspended motes (550 points, zero CPU cost)
    var motePts = [];
    for (var mp = 0; mp < 550; mp++) {
      motePts.push(
        (rng() - 0.5) * 120,
        (rng() - 0.5) * 86,
        (rng() - 0.5) * 120
      );
    }
    var moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.Float32BufferAttribute(motePts, 3));
    var moteMat = new THREE.PointsMaterial({
      color: 0x62f2ff,
      size: 0.52,
      map: dotTex,
      alphaTest: 0.02,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    moteMat.onBeforeCompile = function (shader) {
      shader.uniforms.uTime = shared.uTime;
      shader.vertexShader =
        'uniform float uTime;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n' +
          'transformed.y += sin(uTime * 0.45 + position.x * 0.15) * 2.2;\n' +
          'transformed.x += cos(uTime * 0.35 + position.z * 0.15) * 1.6;\n'
        );
    };
    scene.add(new THREE.Points(moteGeo, moteMat));

    // 6. Ambient geometric drifters (120 lightweight crystal octahedra)
    var drifterCount = 120;
    var drifterGeo = new THREE.OctahedronGeometry(0.45, 0);
    var drifterMat = new THREE.MeshStandardMaterial({
      color: 0x45f5d2,
      emissive: 0x0d4f52,
      roughness: 0.2,
      metalness: 0.55
    });
    var drifters = new THREE.InstancedMesh(drifterGeo, drifterMat, drifterCount);
    var dData = [];
    var dDummy = new THREE.Object3D();
    for (var di = 0; di < drifterCount; di++) {
      var da = rng() * TWO_PI;
      var dr = 14 + rng() * 48;
      dData.push({
        x: Math.cos(da) * dr,
        y: (rng() - 0.5) * 58,
        z: Math.sin(da) * dr,
        phase: rng() * TWO_PI,
        spd: 0.4 + rng() * 0.8,
        sc: 0.55 + rng() * 0.9
      });
    }
    scene.add(drifters);

    return {
      fieldMat: fieldMat,
      plumeMat: plumeMat,
      update: function (dt, t) {
        for (var i = 0; i < drifterCount; i++) {
          var d = dData[i];
          dDummy.position.set(
            d.x + Math.sin(t * 0.25 * d.spd + d.phase) * 2.0,
            d.y + Math.cos(t * 0.4 * d.spd + d.phase) * 1.8,
            d.z
          );
          dDummy.rotation.set(t * 0.4 + d.phase, t * 0.6 + d.phase, 0);
          dDummy.scale.setScalar(d.sc);
          dDummy.updateMatrix();
          drifters.setMatrixAt(i, dDummy.matrix);
        }
        drifters.instanceMatrix.needsUpdate = true;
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
