/**
 * Lightweight shared Signal / Orbit Black Hole background & header controller
 * for standalone content pages (e.g. license.html) using css/signal-reader.css.
 */
(function () {
  'use strict';

  var SB = window.SignalBraille;
  var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var SEED = String(Date.now());
  var savedMode = localStorage.getItem('acidburn-mode');
  var savedPolarity = localStorage.getItem('acidburn-polarity');
  if (savedMode !== 'dark' && savedMode !== 'light' && savedMode !== 'bh') {
    savedMode = reducedQuery.matches ? 'light' : 'bh';
  }
  if (savedMode === 'dark' || savedMode === 'light') {
    savedPolarity = savedMode;
  } else if (savedPolarity !== 'dark' && savedPolarity !== 'light') {
    savedPolarity = 'light';
  }
  var acidburnMode = savedMode;
  var lastStaticMode = localStorage.getItem('acidburn-static-mode');
  if (lastStaticMode !== 'light' && lastStaticMode !== 'dark') {
    lastStaticMode = savedPolarity;
  }

  var state = {
    theme: savedMode === 'bh' ? (savedPolarity === 'dark' ? 'space' : 'space-light') : savedMode,
    lowMotion: savedMode !== 'bh' || reducedQuery.matches,
    border: 'og-frame',
    field: 'braille',
    core: 'bh',
    ink: 'slop-loom',
    motion: (savedMode !== 'bh' || reducedQuery.matches) ? 'low' : 'calm'
  };

  var brailleEngine = null;
  var spaceRenderer = null;
  var typingPaused = false;
  var canvasSuspended = false;
  var blurTimer = 0;
  var resizeTimer = 0;
  var pendingResize = false;
  var coarseQuery = window.matchMedia ? window.matchMedia('(hover: none) and (pointer: coarse)') : null;

  function isLightTheme(theme) {
    return theme === 'light' || theme === 'space-light';
  }

  function isEffectiveLowMotion() {
    return Boolean(state.lowMotion || state.motion === 'low' || reducedQuery.matches);
  }

  function shouldPauseForTyping() {
    if (coarseQuery && coarseQuery.matches) return true;
    var ua = navigator.userAgent || '';
    if (/iPad|iPhone|iPod/i.test(ua)) return true;
    /* iPadOS Safari defaults to a macOS desktop UA while reporting multi-touch support */
    if ((navigator.maxTouchPoints || 0) > 1 && /Mac/i.test(ua)) return true;
    return (window.innerWidth || 1280) <= 768;
  }

  function isEditableTarget(node) {
    if (!node || node.nodeType !== 1) return false;
    var tag = node.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') {
      return !node.disabled && !node.readOnly;
    }
    if (tag === 'INPUT') {
      if (node.disabled || node.readOnly) return false;
      var t = String(node.type || 'text').toLowerCase();
      return !/^(checkbox|radio|button|submit|reset|file|range|color|image|hidden)$/.test(t);
    }
    return Boolean(node.isContentEditable);
  }

  function isCanvasPaused() {
    return typingPaused || canvasSuspended;
  }

  function applyPauseState() {
    var orbitOn = !isEffectiveLowMotion() && (state.theme === 'space' || state.theme === 'space-light');
    var paused = isCanvasPaused();
    if (spaceRenderer && typeof spaceRenderer.setPaused === 'function') {
      spaceRenderer.setPaused(paused);
    }
    if (paused) {
      if (brailleEngine) brailleEngine.stopLoop();
      return;
    }
    if (orbitOn) {
      if (spaceRenderer && pendingResize) {
        pendingResize = false;
        spaceRenderer.resize();
      }
    } else if (brailleEngine) {
      if (pendingResize) {
        pendingResize = false;
        brailleEngine.resize();
        brailleEngine.measureAperture();
        brailleEngine.drawFrame();
      }
      brailleEngine.startLoop();
    }
  }

  function setTypingPaused(next) {
    var val = Boolean(next);
    if (typingPaused === val) return;
    typingPaused = val;
    if (document.body) document.body.classList.toggle('typing-active', typingPaused);
    applyPauseState();
  }

  function scheduleTypingCheck() {
    if (blurTimer) clearTimeout(blurTimer);
    /* Short grace avoids restarting GPU rendering between toolbar button taps and field focus */
    blurTimer = setTimeout(function () {
      blurTimer = 0;
      if (!isEditableTarget(document.activeElement) || !shouldPauseForTyping()) {
        setTypingPaused(false);
      }
    }, 280);
  }

  function setCanvasSuspended(next) {
    var val = Boolean(next);
    if (canvasSuspended === val) return;
    canvasSuspended = val;
    applyPauseState();
  }

  function saveMode() {
    try {
      localStorage.setItem('acidburn-mode', acidburnMode);
      localStorage.setItem('acidburn-static-mode', lastStaticMode);
      localStorage.setItem('acidburn-polarity', isLightTheme(state.theme) ? 'light' : 'dark');
    } catch (_) {
      /* ignore */
    }
  }

  function setUiHidden(hidden) {
    var on = Boolean(hidden);
    if (on) {
      var nav = document.getElementById('nav-menu');
      if (nav) {
        nav.classList.remove('open');
        var toggle = nav.querySelector('.nav-toggle');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
      }
    }
    document.body.classList.toggle('ui-hidden', on);
    var hideBtn = document.getElementById('btn-hide-ui');
    var showBtn = document.getElementById('btn-show-ui');
    if (hideBtn) hideBtn.setAttribute('aria-pressed', String(on));
    if (showBtn) showBtn.hidden = !on;
    if (!on) {
      syncHeaderOffset();
      window.dispatchEvent(new Event('resize'));
    }
  }

  function syncHeaderOffset() {
    var header = document.querySelector('.header-bar');
    if (!header) return;
    var h = Math.ceil(header.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty('--site-header-h', h + 'px');
  }

  function syncUi() {
    syncHeaderOffset();
    var body = document.body;
    var isLow = isEffectiveLowMotion();
    var showingLight = isLightTheme(state.theme);
    var orbitOn = !isLow && (state.theme === 'space' || state.theme === 'space-light');
    var effectiveTheme = isLow ? (showingLight ? 'light' : 'dark') : state.theme;

    body.classList.remove('bh-mode', 'dark-mode', 'light-mode', 'lite-mode', 'light-reading', 'space-mode');
    if (orbitOn) {
      body.classList.add('space-mode');
      body.classList.add(showingLight ? 'light-mode' : 'bh-mode');
    } else {
      body.classList.add(showingLight ? 'light-mode' : 'dark-mode');
      body.classList.add('lite-mode');
    }

    body.setAttribute('data-theme', effectiveTheme);
    body.setAttribute('data-low-motion', isLow ? 'true' : 'false');
    body.setAttribute('data-border', state.border);
    body.setAttribute('data-field', state.field);
    body.setAttribute('data-core', state.core);
    body.setAttribute('data-ink', state.ink);
    body.setAttribute('data-motion', state.motion);

    var themeBtn = document.getElementById('btn-theme');
    var themeLbl = document.getElementById('theme-label');
    if (themeBtn) {
      themeBtn.setAttribute('aria-pressed', showingLight ? 'true' : 'false');
      themeBtn.setAttribute('title', showingLight ? 'Switch to Dark' : 'Switch to Light');
    }
    if (themeLbl) themeLbl.textContent = showingLight ? 'Dark' : 'Light';

    var lowBtn = document.getElementById('btn-low-motion');
    if (lowBtn) {
      lowBtn.setAttribute('aria-pressed', isLow ? 'true' : 'false');
      lowBtn.setAttribute(
        'title',
        isLow ? 'Low Motion active (click to return to Orbit Black Hole)' : 'Switch to Low Motion (static isolines)'
      );
    }

    if (brailleEngine) brailleEngine.setState(state);

    if (orbitOn) {
      if (brailleEngine) {
        brailleEngine.stopLoop();
        brailleEngine.clear();
      }
      if (!spaceRenderer && typeof window.createSpaceBrailleBH === 'function') {
        spaceRenderer = window.createSpaceBrailleBH(document.getElementById('space-bh-canvas'), { assetBase: '/img/' });
      }
      if (spaceRenderer && spaceRenderer.isAvailable()) {
        if (brailleEngine) {
          brailleEngine.stopLoop();
          brailleEngine.clear();
        }
        if (typeof spaceRenderer.setPaused === 'function') {
          spaceRenderer.setPaused(isCanvasPaused());
        }
        var spaceScale = reducedQuery.matches ? 0 : 4.2;
        spaceRenderer.setMode({
          active: true,
          ink: state.ink,
          timeScale: spaceScale,
          frameInterval: 32,
          readerMode: false,
          lightMode: showingLight
        });
      } else {
        body.classList.add('no-webgl');
        if (brailleEngine && !canvasSuspended) {
          brailleEngine.resize();
          brailleEngine.measureAperture();
          brailleEngine.drawFrame();
        }
      }
    } else {
      if (spaceRenderer) spaceRenderer.setMode({ active: false });
      if (brailleEngine) {
        if (canvasSuspended) {
          pendingResize = true;
          brailleEngine.stopLoop();
        } else {
          brailleEngine.resize();
          brailleEngine.measureAperture();
          brailleEngine.drawFrame();
          if (!isCanvasPaused()) brailleEngine.startLoop();
          else brailleEngine.stopLoop();
        }
      }
    }

    document.dispatchEvent(new CustomEvent('acidburn-mode-change', {
      bubbles: true,
      detail: {
        mode: isLow ? effectiveTheme : 'bh',
        requestedMode: acidburnMode,
        theme: effectiveTheme,
        light: showingLight,
        lowMotion: isLow
      }
    }));
  }

  function setMode(mode) {
    if (mode !== 'dark' && mode !== 'light' && mode !== 'bh') mode = 'dark';
    acidburnMode = mode;
    if (mode === 'bh') {
      state.lowMotion = false;
      state.theme = 'space';
      state.motion = reducedQuery.matches ? 'low' : 'calm';
    } else {
      state.lowMotion = true;
      state.theme = mode;
      state.motion = 'low';
      lastStaticMode = mode;
    }
    saveMode();
    syncUi();
  }

  function cycleMode() {
    var order = { bh: 'dark', dark: 'light', light: 'bh' };
    setMode(order[acidburnMode] || 'dark');
  }

  function init() {
    var seedEl = document.getElementById('seed-display');
    if (seedEl) seedEl.textContent = SEED;

    if (SB) {
      brailleEngine = SB.createEngine({
        canvas: document.getElementById('braille-well-canvas'),
        isOrbitActive: function () { return !isEffectiveLowMotion() && (state.theme === 'space' || state.theme === 'space-light'); },
        isLowMotion: isEffectiveLowMotion,
        isReaderLight: function () { return false; },
        isLight: function () { return isLightTheme(state.theme); },
        isReduced: function () { return Boolean(reducedQuery && reducedQuery.matches); }
      });
      brailleEngine.resize();
    }

    document.getElementById('btn-low-motion')?.addEventListener('click', function () {
      var nextLow = !state.lowMotion;
      var light = isLightTheme(state.theme);
      state.lowMotion = nextLow;
      if (nextLow) {
        state.theme = light ? 'light' : 'dark';
        state.motion = 'low';
        acidburnMode = state.theme;
        lastStaticMode = state.theme;
      } else {
        state.theme = light ? 'space-light' : 'space';
        state.motion = 'calm';
        acidburnMode = 'bh';
      }
      saveMode();
      syncUi();
    });

    document.getElementById('btn-theme')?.addEventListener('click', function () {
      var toLight = !isLightTheme(state.theme);
      if (!state.lowMotion && (state.theme === 'space' || state.theme === 'space-light')) {
        state.theme = toLight ? 'space-light' : 'space';
        lastStaticMode = toLight ? 'light' : 'dark';
      } else {
        state.theme = toLight ? 'light' : 'dark';
        acidburnMode = state.theme;
        lastStaticMode = state.theme;
      }
      saveMode();
      syncUi();
    });

    document.getElementById('btn-hide-ui')?.addEventListener('click', function () {
      setUiHidden(true);
      document.getElementById('btn-show-ui')?.focus();
    });

    document.getElementById('btn-show-ui')?.addEventListener('click', function () {
      setUiHidden(false);
      document.getElementById('btn-hide-ui')?.focus();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && document.body.classList.contains('ui-hidden')) {
        setUiHidden(false);
        document.getElementById('btn-hide-ui')?.focus();
      }
    });

    canvasSuspended = Boolean(document.body && document.body.getAttribute('data-forum-canvas') === 'off');

    document.addEventListener('focusin', function (e) {
      if (isEditableTarget(e.target) && shouldPauseForTyping()) {
        if (blurTimer) {
          clearTimeout(blurTimer);
          blurTimer = 0;
        }
        setTypingPaused(true);
      }
    });

    document.addEventListener('focusout', function () {
      if (typingPaused) scheduleTypingCheck();
    });

    document.addEventListener('submit', function () {
      if (typingPaused) scheduleTypingCheck();
    }, true);

    document.addEventListener('pointerdown', function (e) {
      if (typingPaused && !isEditableTarget(e.target)) {
        scheduleTypingCheck();
      }
    }, { passive: true });

    if (window.ResizeObserver) {
      var hb = document.querySelector('.header-bar');
      if (hb) new ResizeObserver(syncHeaderOffset).observe(hb);
    }

    window.addEventListener('resize', function () {
      syncHeaderOffset();
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        resizeTimer = 0;
        syncHeaderOffset();
        if (typingPaused && !shouldPauseForTyping()) {
          setTypingPaused(false);
        } else if (!typingPaused && isEditableTarget(document.activeElement) && shouldPauseForTyping()) {
          setTypingPaused(true);
        }
        if (isCanvasPaused()) {
          pendingResize = true;
          return;
        }
        pendingResize = false;
        if (spaceRenderer && !isEffectiveLowMotion()) spaceRenderer.resize();
        else if (brailleEngine) {
          brailleEngine.resize();
          brailleEngine.drawFrame();
        }
      }, 160);
    });

    reducedQuery.addEventListener('change', syncUi);
    saveMode();
    syncUi();
  }

  window.AcidburnMode = {
    setMode: setMode,
    getMode: function () { return acidburnMode; },
    cycle: cycleMode,
    setCanvasSuspended: setCanvasSuspended,
    isTypingPaused: function () { return typingPaused; }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
