/**
 * Signal Hub & Editorial Reader Controller (js/signal-hub.js)
 * Shared across index.html, ams.html, futures.html, and maps.html.
 * Connects Orbit Dark/Light (WebGL2), StudioBraille isolines (Low Motion / Reader),
 * live Worker transmissions/comments/subscriptions, and AcidburnMode + nav-menu.
 */
(function () {
  'use strict';

  var PAGE = window.PAGE_CONFIG || {};
  var CONFIG_PATH = PAGE.configPath || 'author/config.json';
  var CONTENT_DIR = PAGE.contentDir || 'author/';
  var TITLE_SUFFIX = PAGE.titleSuffix || 'transmissions';
  var STUB_BASE = PAGE.stubBasePath || '/p';
  var CONTENT_SECTION = PAGE.section || CONTENT_DIR.replace(/^\/+|\/+$/g, '') || 'author';
  var BASE_LANDING_PATH = (function () {
    var p = window.location.pathname || '/';
    return p.indexOf('/p/') === 0 ? (PAGE.homePath || '/') : (p + window.location.search);
  })();
  var COMMENTS_AUTHOR_DID = PAGE.commentsAuthorDid || 'did:plc:ccxl3ictrlvtrrgh5swvvg47';
  var COMMENTS_ENABLED = PAGE.comments !== false;

  var SCRIPT_BASE = (document.currentScript && document.currentScript.src)
    ? new URL('.', document.currentScript.src).href
    : new URL('js/', window.location.origin + '/').href;

  var CONTACT_IDS = { blueky: true, bluesky: true, email: true, signal: true };
  var SIGNAL_STORAGE_KEY = 'ab.signal.study.v7';
  var PROGRESS_STORAGE_KEY = 'ab.reader.progress.v1';
  var POSTS_PAGE_SIZE = 12;

  var VALID_THEMES = { dark: true, light: true, space: true, 'space-light': true };
  var VALID_FONTS = { serif: true, mono: true };
  var VALID_SIZES = { sm: true, md: true, lg: true };
  var VALID_MEASURES = { narrow: true, standard: true, wide: true };
  var VALID_ISOLINES = { calm: true, still: true, off: true };
  var READER_SURFACES = {
    'loom-dark': 'dark',
    'warm-dark': 'dark',
    'cobalt-light': 'light',
    'warm-light': 'light'
  };
  var MODE_LABELS = {
    dark: { label: 'Dark Mode', title: 'Dark Mode', next: 'light' },
    light: { label: 'Light Mode', title: 'Light Mode', next: 'bh' },
    bh: { label: 'Black Hole Mode', title: 'Orbit Black Hole Mode', next: 'dark' }
  };

  var SB = window.SignalBraille || {};
  var INK_PRESETS = SB.INK_PRESETS || { 'slop-loom': true, 'cobalt-cyan': true, 'cobalt-violet': true };
  var MOTION_SPEED = SB.MOTION_SPEED || { calm: 0.42, low: 0.11, active: 1.1, paused: 0 };

  var reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  var params = new URLSearchParams(window.location.search);

  var SEED = Date.now();
  var CONFIG = null;
  var postsData = [];
  var companionPosts = [];
  var allTransmissions = [];
  var postsShown = POSTS_PAGE_SIZE;
  var activeTag = '';
  var activeSlug = '';
  var openSeq = 0;
  var lastDarkSurface = 'loom-dark';
  var lastLightSurface = 'cobalt-light';
  var outlineItems = [];
  var citationReturnY = null;
  var scrollProgressRaf = 0;
  var lastProgressSave = 0;
  var shareBtnTimer = null;
  var toastTimer = null;
  var mjxFallbackTried = false;
  var commentsModulePromise = null;
  var proseModulePromise = null;

  var acidburnMode = 'bh';
  var savedPolarityPref = localStorage.getItem('acidburn-polarity');
  if (savedPolarityPref !== 'dark' && savedPolarityPref !== 'light') savedPolarityPref = 'light';
  var lastStaticMode = localStorage.getItem('acidburn-static-mode');
  if (lastStaticMode !== 'dark' && lastStaticMode !== 'light') lastStaticMode = savedPolarityPref;

  var state = loadInitialState();
  applyQueryOverrides();

  var brailleEngine = null;
  var spaceRenderer = null;

  function isLightTheme(t) {
    return t === 'light' || t === 'space-light';
  }

  function isOrbitTheme(t) {
    return t === 'space' || t === 'space-light';
  }

  function isReaderLight() {
    return READER_SURFACES[state.readerSurface] === 'light';
  }

  function defaultSurfaceForTheme(theme) {
    return isLightTheme(theme) ? lastLightSurface : lastDarkSurface;
  }

  function isEffectiveLowMotion() {
    return Boolean(state.lowMotion || state.motion === 'low' || reducedQuery.matches);
  }

  function isReaderOpen() {
    var pv = document.getElementById('post-view');
    return document.body.classList.contains('reader-open') || Boolean(pv && pv.classList.contains('active'));
  }

  function isOrbitActive() {
    if (isEffectiveLowMotion() || !isOrbitTheme(state.theme)) return false;
    if (isReaderOpen() && state.readerIsolines === 'off') return false;
    return true;
  }

  function defaultState(prefMode, prefPolarity) {
    var prefReduced = Boolean(reducedQuery && reducedQuery.matches);
    var mode = prefMode || (prefReduced ? 'light' : 'bh');
    var pol = prefPolarity || (mode === 'dark' ? 'dark' : 'light');
    var isLight = pol === 'light';
    var isLow = mode !== 'bh' || prefReduced;
    return {
      theme: isLow ? (isLight ? 'light' : 'dark') : (isLight ? 'space-light' : 'space'),
      lowMotion: isLow,
      border: 'og-frame',
      field: 'braille',
      core: 'bh',
      ink: 'slop-loom',
      motion: isLow ? 'low' : 'calm',
      readerSurface: isLight ? 'cobalt-light' : 'loom-dark',
      readerFont: 'serif',
      readerSize: 'md',
      readerMeasure: 'standard',
      readerIsolines: 'calm'
    };
  }

  function loadInitialState() {
    var savedMode = localStorage.getItem('acidburn-mode');
    if (savedMode !== 'dark' && savedMode !== 'light' && savedMode !== 'bh') {
      savedMode = reducedQuery.matches ? 'light' : 'bh';
    }
    acidburnMode = savedMode;

    var pol = localStorage.getItem('acidburn-polarity');
    if (savedMode === 'dark' || savedMode === 'light') {
      pol = savedMode;
    } else if (pol !== 'dark' && pol !== 'light') {
      pol = 'light';
    }

    var base = defaultState(savedMode, pol);
    try {
      var raw = localStorage.getItem(SIGNAL_STORAGE_KEY);
      if (!raw) return base;
      var parsed = JSON.parse(raw);
      if (parsed && ['og-crown', 'og-frame', 'og-header'].indexOf(parsed.border) >= 0) base.border = parsed.border;
      if (parsed && (parsed.field === 'vector' || parsed.field === 'braille')) base.field = parsed.field;
      if (parsed && (parsed.core === 'bh' || parsed.core === 'well')) base.core = parsed.core;
      if (parsed && INK_PRESETS[parsed.ink]) base.ink = parsed.ink;
      if (parsed && Object.prototype.hasOwnProperty.call(MOTION_SPEED, parsed.motion)) {
        if (acidburnMode === 'bh' && parsed.motion !== 'low') base.motion = parsed.motion;
      }
      if (parsed && parsed.readerSurface && READER_SURFACES[parsed.readerSurface]) {
        var surfPol = READER_SURFACES[parsed.readerSurface];
        if (surfPol === 'dark') lastDarkSurface = parsed.readerSurface;
        else lastLightSurface = parsed.readerSurface;
        if (surfPol === (isLightTheme(base.theme) ? 'light' : 'dark')) {
          base.readerSurface = parsed.readerSurface;
        }
      }
      if (parsed && VALID_FONTS[parsed.readerFont]) base.readerFont = parsed.readerFont;
      if (parsed && VALID_SIZES[parsed.readerSize]) base.readerSize = parsed.readerSize;
      if (parsed && VALID_MEASURES[parsed.readerMeasure]) base.readerMeasure = parsed.readerMeasure;
      if (parsed && VALID_ISOLINES[parsed.readerIsolines]) base.readerIsolines = parsed.readerIsolines;
    } catch (_) {
      /* ignore */
    }
    return base;
  }

  function applyQueryOverrides() {
    var qt = params.get('theme');
    var qb = params.get('border');
    var qf = params.get('field');
    var qc = params.get('core');
    var qi = params.get('ink');
    var qm = params.get('motion');
    var qlm = params.get('lowMotion') || params.get('low-motion');
    var qrs = params.get('surface');

    if (qt === 'orbit') qt = 'space';
    if (qt === 'orbit-light') qt = 'space-light';
    if (qt && VALID_THEMES[qt]) {
      state.theme = qt;
      state.lowMotion = !isOrbitTheme(qt);
      state.motion = state.lowMotion ? 'low' : 'calm';
      state.readerSurface = isLightTheme(qt) ? lastLightSurface : lastDarkSurface;
      acidburnMode = isOrbitTheme(qt) ? 'bh' : qt;
    }
    if (qrs && READER_SURFACES[qrs]) {
      state.readerSurface = qrs;
      var sl = READER_SURFACES[qrs] === 'light';
      if (sl) lastLightSurface = qrs;
      else lastDarkSurface = qrs;
    }
    if (qb && ['og-crown', 'og-frame', 'og-header'].indexOf(qb) >= 0) state.border = qb;
    if (qf === 'vector' || qf === 'braille') state.field = qf;
    if (qc === 'bh' || qc === 'well') state.core = qc;
    if (qi && INK_PRESETS[qi]) state.ink = qi;
    if (qm === 'low' || qlm === '1' || qlm === 'true') applyLowMotion(true);
  }

  function saveState() {
    try {
      localStorage.setItem('acidburn-mode', acidburnMode);
      localStorage.setItem('acidburn-static-mode', lastStaticMode);
      localStorage.setItem(SIGNAL_STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      /* ignore */
    }
  }

  function applyLowMotion(enabled) {
    var on = Boolean(enabled);
    var light = isLightTheme(state.theme);
    state.lowMotion = on;
    if (on) {
      state.theme = light ? 'light' : 'dark';
      if (state.motion !== 'paused') state.motion = 'low';
      acidburnMode = light ? 'light' : 'dark';
      lastStaticMode = acidburnMode;
    } else {
      state.theme = light ? 'space-light' : 'space';
      if (state.motion === 'low') state.motion = 'calm';
      acidburnMode = 'bh';
    }
    state.readerSurface = defaultSurfaceForTheme(state.theme);
  }

  function setAcidburnMode(mode) {
    if (!MODE_LABELS[mode]) mode = 'light';
    acidburnMode = mode;
    if (mode === 'bh') {
      state.lowMotion = false;
      var pol = localStorage.getItem('acidburn-polarity');
      var isLight = pol !== 'dark';
      state.theme = isLight ? 'space-light' : 'space';
      if (state.motion === 'low') state.motion = 'calm';
      state.readerSurface = isLight ? lastLightSurface : lastDarkSurface;
    } else if (mode === 'light') {
      state.lowMotion = true;
      state.theme = 'light';
      state.motion = 'low';
      state.readerSurface = lastLightSurface;
      lastStaticMode = 'light';
      try { localStorage.setItem('acidburn-polarity', 'light'); } catch (_) {}
    } else {
      state.lowMotion = true;
      state.theme = 'dark';
      state.motion = 'low';
      state.readerSurface = lastDarkSurface;
      lastStaticMode = 'dark';
      try { localStorage.setItem('acidburn-polarity', 'dark'); } catch (_) {}
    }
    saveState();
    syncUi();
  }

  function cycleAcidburnMode() {
    if (isReaderOpen()) {
      var nextStatic = lastStaticMode === 'dark' ? 'light' : 'dark';
      lastStaticMode = nextStatic;
      state.readerSurface = nextStatic === 'light' ? lastLightSurface : lastDarkSurface;
      try { localStorage.setItem('acidburn-polarity', nextStatic); } catch (_) {}
      saveState();
      syncUi();
      return;
    }
    setAcidburnMode(MODE_LABELS[acidburnMode].next);
  }

  var SECTION_BREADCRUMB = {
    author: { label: '', href: '/' },
    ams: { label: 'a mote in shadow', href: '/ams' },
    futures: { label: 'exofiction', href: '/futures' },
    maps: { label: 'exography', href: '/maps' }
  };

  function getPostStubPath(post) {
    var base = (post && post.stubBase) ? post.stubBase : STUB_BASE;
    return base + '/' + encodeURIComponent(post.slug);
  }

  function setBreadcrumb(post) {
    var slash1 = document.getElementById('header-slash-1') || document.querySelector('.header-content-wrapper .brand-slash');
    var sub = document.getElementById('header-sub');
    var slash2 = document.getElementById('header-slash-2');
    var leaf = document.getElementById('header-leaf');

    var col = (post && post.collection) || CONTENT_SECTION;
    var sec = SECTION_BREADCRUMB[col] || { label: '', href: '/' };
    var secLabel = (post && post.collection && post.collection !== CONTENT_SECTION)
      ? sec.label
      : (Object.prototype.hasOwnProperty.call(PAGE, 'headerSub') ? (PAGE.headerSub || '') : sec.label);
    var secHref = (col === CONTENT_SECTION) ? BASE_LANDING_PATH : (sec.href || '/');
    var leafLabel = post ? String(post.slug || '') : '';

    if (secLabel) {
      if (slash1) slash1.hidden = false;
      if (sub) {
        sub.textContent = secLabel;
        if (sub.tagName === 'A') sub.setAttribute('href', secHref);
        sub.hidden = false;
      }
      if (slash2) slash2.hidden = !leafLabel;
      if (leaf) {
        leaf.textContent = leafLabel;
        leaf.hidden = !leafLabel;
      }
    } else {
      if (sub) {
        if (leaf) {
          if (slash1) slash1.hidden = true;
          sub.textContent = '';
          sub.hidden = true;
          if (slash2) slash2.hidden = !leafLabel;
          leaf.textContent = leafLabel;
          leaf.hidden = !leafLabel;
        } else {
          if (slash1) slash1.hidden = !leafLabel;
          sub.textContent = leafLabel;
          sub.hidden = !leafLabel;
        }
      }
    }
  }

  function setUiHidden(hidden) {
    var on = Boolean(hidden);
    if (on) {
      togglePopover(null);
      var nav = document.getElementById('nav-menu');
      if (nav) {
        nav.classList.remove('open');
        var navToggle = nav.querySelector('.nav-toggle');
        if (navToggle) navToggle.setAttribute('aria-expanded', 'false');
      }
    }
    document.body.classList.toggle('ui-hidden', on);
    var hideBtn = document.getElementById('btn-hide-ui');
    var showBtn = document.getElementById('btn-show-ui');
    if (hideBtn) hideBtn.setAttribute('aria-pressed', String(on));
    if (showBtn) showBtn.hidden = !on;
  }

  function syncBodyClassesAndEngine() {
    var body = document.body;
    var reading = isReaderOpen();
    var isLow = isEffectiveLowMotion();
    var showingLight = reading ? isReaderLight() : isLightTheme(state.theme);
    var orbitOn = isOrbitActive();
    var effectiveTheme = orbitOn ? (showingLight ? 'space-light' : 'space') : (showingLight ? 'light' : 'dark');

    var compatMode = 'dark';
    if (orbitOn) {
      compatMode = showingLight ? 'light' : 'bh';
    } else if (showingLight) {
      compatMode = 'light';
    }

    body.classList.remove('bh-mode', 'dark-mode', 'light-mode', 'lite-mode', 'light-reading', 'space-mode');
    if (orbitOn) {
      body.classList.add('space-mode');
      body.classList.add(showingLight ? 'light-mode' : 'bh-mode');
    } else {
      body.classList.add(compatMode + '-mode');
      body.classList.add('lite-mode');
      if (showingLight && reading) body.classList.add('light-reading');
    }

    body.setAttribute('data-theme', effectiveTheme);
    body.setAttribute('data-low-motion', isLow ? 'true' : 'false');
    body.setAttribute('data-border', state.border);
    body.setAttribute('data-field', state.field);
    body.setAttribute('data-core', state.core);
    body.setAttribute('data-ink', state.ink);
    body.setAttribute('data-motion', state.motion);
    body.setAttribute('data-reader-surface', state.readerSurface);
    body.setAttribute('data-reader-font', state.readerFont);
    body.setAttribute('data-reader-size', state.readerSize);
    body.setAttribute('data-reader-measure', state.readerMeasure);
    body.setAttribute('data-reader-isolines', state.readerIsolines);

    if (brailleEngine) {
      brailleEngine.setState(state);
    }

    if (orbitOn) {
      if (brailleEngine) {
        brailleEngine.stopLoop();
        brailleEngine.clear();
      }
      if (!spaceRenderer && typeof window.createSpaceBrailleBH === 'function') {
        spaceRenderer = window.createSpaceBrailleBH(document.getElementById('space-bh-canvas'), { assetBase: '/img/' });
      }
      if (spaceRenderer && spaceRenderer.isAvailable()) {
        var spaceScale = 4.2;
        if (reducedQuery.matches || state.motion === 'paused' || (reading && state.readerIsolines === 'still')) spaceScale = 0;
        else if (state.motion === 'active') spaceScale = 8.8;
        spaceRenderer.setMode({
          active: true,
          ink: state.ink,
          timeScale: spaceScale,
          frameInterval: 32,
          readerMode: reading,
          lightMode: showingLight
        });
      }
      if (reading && brailleEngine) brailleEngine.stopAvatarSeal();
      else mountFallbackAvatarSeal();
    } else {
      if (spaceRenderer) spaceRenderer.setMode({ active: false });
      if (brailleEngine) {
        brailleEngine.resize();
        if (reading) {
          brailleEngine.stopAvatarSeal();
          if (state.readerIsolines === 'off') {
            brailleEngine.stopLoop();
            brailleEngine.clear();
          } else {
            brailleEngine.drawFrame();
            if (state.readerIsolines === 'calm' && !reducedQuery.matches) brailleEngine.startLoop();
            else brailleEngine.stopLoop();
          }
        } else {
          brailleEngine.measureAperture();
          mountFallbackAvatarSeal();
          brailleEngine.drawFrame();
          brailleEngine.startLoop();
        }
      }
    }

    return { reading: reading, isLow: isLow, showingLight: showingLight, effectiveTheme: effectiveTheme, compatMode: compatMode };
  }

  function mountFallbackAvatarSeal() {
    var box = document.getElementById('author-avatar-box');
    var spinner = document.getElementById('avatar-spinner');
    if (!brailleEngine || !spinner) return;
    if (box && box.classList.contains('has-photo')) {
      brailleEngine.stopAvatarSeal();
      return;
    }
    brailleEngine.mountAvatarSeal(spinner);
  }

  function syncHeaderOffset() {
    var header = document.querySelector('.header-bar');
    if (!header) return;
    var h = Math.ceil(header.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty('--site-header-h', h + 'px');
  }

  function syncUi() {
    syncHeaderOffset();
    var info = syncBodyClassesAndEngine();

    var themeBtn = document.getElementById('btn-theme');
    var themeLbl = document.getElementById('theme-label');
    if (themeBtn) {
      themeBtn.setAttribute('aria-pressed', info.showingLight ? 'true' : 'false');
      themeBtn.setAttribute('title', info.showingLight ? 'Switch to Dark' : 'Switch to Light');
    }
    if (themeLbl) {
      themeLbl.textContent = info.showingLight ? 'Dark' : 'Light';
    }

    var lowBtn = document.getElementById('btn-low-motion');
    if (lowBtn) {
      lowBtn.setAttribute('aria-pressed', info.isLow ? 'true' : 'false');
      lowBtn.setAttribute(
        'title',
        info.isLow ? 'Low Motion active (click to return to Orbit Black Hole)' : 'Switch to Low Motion (static isolines)'
      );
    }

    document.querySelectorAll('[data-rpref-surface]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-rpref-surface') === state.readerSurface));
    });
    document.querySelectorAll('[data-rpref-font]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-rpref-font') === state.readerFont));
    });
    document.querySelectorAll('[data-rpref-size]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-rpref-size') === state.readerSize));
    });
    document.querySelectorAll('[data-rpref-measure]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-rpref-measure') === state.readerMeasure));
    });
    document.querySelectorAll('[data-rpref-isolines]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-rpref-isolines') === state.readerIsolines));
    });

    if (info.reading) measureOutlineOffsets();

    window.dispatchEvent(new CustomEvent('acidburn-mode-change', {
      detail: { mode: info.compatMode, requestedMode: acidburnMode }
    }));
  }

  function showToast(msg) {
    var toast = document.getElementById('route-toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 3200);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, '&#39;');
  }

  function normalizeHeading(str) {
    return String(str || '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  async function applyProseBrackets(root) {
    if (!root) return;
    try {
      if (!proseModulePromise) {
        proseModulePromise = import(new URL('prose-brackets.js', SCRIPT_BASE).href);
      }
      var mod = await proseModulePromise;
      if (mod && typeof mod.markProseBrackets === 'function') {
        mod.markProseBrackets(root);
        return;
      }
    } catch (_) {
      /* fallback inline marker */
    }
    var target = root.matches && root.matches('.author-bio') ? [root] : Array.prototype.slice.call(root.querySelectorAll('blockquote'));
    target.forEach(function (el) {
      var text = (el.textContent || '').replace(/[\s\u200B-\u200D\uFEFF]/g, '');
      el.classList.toggle('has-prose', text.length > 0);
    });
  }

  function protectLatexInMarkdown(src) {
    var tokens = [];
    var protectedText = src
      .replace(/```[\s\S]*?```|`[^`\n]+`/g, function (m) {
        var idx = tokens.length;
        tokens.push(m);
        return '\uFFF0MTOKEN' + idx + '\uFFF1';
      })
      .replace(/<(pre|code|style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, function (m) {
        var idx = tokens.length;
        tokens.push(m);
        return '\uFFF0MTOKEN' + idx + '\uFFF1';
      })
      .replace(/\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$\$[\s\S]*?\$\$/g, function (m) {
        var idx = tokens.length;
        tokens.push(m);
        return '\uFFF0MTOKEN' + idx + '\uFFF1';
      });
    return {
      text: protectedText,
      restore: function (html) {
        return html.replace(/\uFFF0MTOKEN(\d+)\uFFF1/g, function (_, n) {
          return tokens[Number(n)] || '';
        });
      }
    };
  }

  function renderMarkdownSafe(md) {
    var src = String(md || '');
    if (window.marked && typeof window.marked.parse === 'function') {
      if (/^\s*<div\b/i.test(src)) return window.marked.parse(src);
      var guard = protectLatexInMarkdown(src);
      return guard.restore(window.marked.parse(guard.text));
    }
    return src.replace(/\r\n/g, '\n').split(/\n{2,}/).map(function (b) {
      var t = b.trim();
      if (!t) return '';
      return '<p>' + escapeHtml(t).replace(/\n/g, '<br>') + '</p>';
    }).join('\n');
  }

  function parsePostsMarkdown(markdown) {
    var normalized = String(markdown || '')
      .replace(/\r\n/g, '\n')
      .replace(/<!--[\s\S]*?-->/g, '');
    return normalized.split(/^## /m).slice(1).map(function (section) {
      var lines = section.trim().split('\n');
      var slug = lines[0].trim();
      var post = { slug: slug, tags: [] };
      var excerpt = [];
      var inMeta = true;
      for (var i = 1; i < lines.length; i++) {
        var line = lines[i];
        var m = inMeta && line.match(/^\s*-\s*(\w+):\s*(.+)$/);
        if (m) {
          if (m[1] === 'tags') post.tags = m[2].split(',').map(function (t) { return t.trim(); }).filter(Boolean);
          else post[m[1]] = m[2].trim();
        } else if (line.trim()) {
          inMeta = false;
          excerpt.push(line.trim());
        }
      }
      post.excerpt = excerpt.join(' ');
      return post;
    }).filter(function (p) { return p.slug; });
  }

  function tagCollectionPosts(list, collection, collectionLabel, baseDir, stubBase, subTopic) {
    return (list || []).map(function (p) {
      return Object.assign({}, p, {
        collection: collection,
        collectionLabel: collectionLabel,
        baseDir: baseDir,
        stubBase: stubBase,
        subTopic: subTopic
      });
    });
  }

  function loadJsonStorage(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function saveJsonStorage(key, obj) {
    try {
      localStorage.setItem(key, JSON.stringify(obj));
    } catch (_) {
      /* ignore */
    }
  }

  function renderAuthor(cfg) {
    var author = (cfg && cfg.author) || {};
    var nameEl = document.getElementById('author-name');
    var handleEl = document.getElementById('author-handle');
    var tagEl = document.getElementById('author-tagline');
    var avatarFallback = document.getElementById('author-avatar');
    var avatarBox = document.getElementById('author-avatar-box');
    var avatarImg = document.getElementById('author-avatar-img');

    if (!isReaderOpen()) setBreadcrumb(null);
    if (nameEl) nameEl.textContent = author.name || 'Author NPC Alex';
    if (handleEl) handleEl.textContent = '@' + (author.handle || 'lastnpcalex.agency');
    if (tagEl) tagEl.textContent = author.tagline || '';
    if (avatarFallback && author.avatar) avatarFallback.textContent = author.avatar;
    if (author.handle) document.title = author.handle + ' // ' + TITLE_SUFFIX;

    if (avatarImg && avatarBox && author.avatar_image) {
      avatarImg.onload = function () {
        avatarBox.classList.add('has-photo');
        mountFallbackAvatarSeal();
      };
      avatarImg.onerror = function () {
        avatarBox.classList.remove('has-photo');
        mountFallbackAvatarSeal();
      };
      avatarImg.alt = author.name || author.handle || '';
      avatarImg.src = CONTENT_DIR + author.avatar_image;
    } else if (avatarBox) {
      avatarBox.classList.remove('has-photo');
      mountFallbackAvatarSeal();
    }
  }

  function renderLinks(links) {
    var list = Array.isArray(links) ? links : [];
    var hubVessel = document.getElementById('hub-links-vessel');
    var linksGrid = document.getElementById('links-grid');
    var contactInline = document.getElementById('contact-inline');

    var cardLinks = list;
    if (CONTENT_SECTION === 'author') {
      var contacts = [];
      var worlds = [];
      list.forEach(function (l) {
        if (CONTACT_IDS[l.id]) contacts.push(l);
        else worlds.push(l);
      });
      cardLinks = worlds;
      if (contactInline) {
        contactInline.hidden = !contacts.length;
        contactInline.innerHTML = contacts.map(function (l) {
          var isExt = /^https?:/i.test(l.url || '');
          return '<a class="contact-link" href="' + escapeAttr(l.url || '#') + '"' + (isExt ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' +
            '<span class="contact-icon" aria-hidden="true">' + escapeHtml(l.icon || '\u25c7') + '</span>' +
            '<span>' + escapeHtml(l.label || '') + '</span>' +
          '</a>';
        }).join('');
      }
    } else if (contactInline) {
      contactInline.hidden = true;
    }

    if (hubVessel) hubVessel.hidden = !cardLinks.length;
    if (linksGrid) {
      linksGrid.classList.toggle('links-grid--home', CONTENT_SECTION === 'author');
      linksGrid.innerHTML = cardLinks.map(function (l) {
        var isExt = /^https?:/i.test(l.url || '');
        return '<a class="link-card" href="' + escapeAttr(l.url || '#') + '"' + (isExt ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' +
          '<div class="link-card-inner">' +
            (l.icon ? '<span class="link-icon" aria-hidden="true">' + escapeHtml(l.icon) + '</span>' : '') +
            '<div class="link-text">' +
              '<h3>' + escapeHtml(l.label || '') + '</h3>' +
              '<p>' + escapeHtml(l.desc || '') + '</p>' +
            '</div>' +
          '</div>' +
        '</a>';
      }).join('');
    }

    if (brailleEngine && !isReaderOpen()) {
      brailleEngine.measureAperture();
      brailleEngine.drawFrame();
    }
  }

  function renderTagFilter() {
    var filterEl = document.getElementById('tag-filter');
    if (!filterEl) return;
    var seen = {};
    var tags = [];
    postsData.forEach(function (p) {
      (p.tags || []).forEach(function (t) {
        if (!seen[t]) { seen[t] = true; tags.push(t); }
      });
    });

    filterEl.querySelectorAll('.tag-btn').forEach(function (n) { n.remove(); });
    if (!tags.length) return;

    var html = '<button type="button" class="tx-chip tag-btn' + (activeTag === '' ? ' active' : '') + '" data-tag="">all</button>' +
      tags.map(function (t) {
        return '<button type="button" class="tx-chip tag-btn' + (activeTag === t ? ' active' : '') + '" data-tag="' + escapeAttr(t) + '">#' + escapeHtml(t) + '</button>';
      }).join('');
    filterEl.insertAdjacentHTML('afterbegin', html);
  }

  function renderPosts() {
    var list = document.getElementById('posts-list');
    var vessel = document.getElementById('tx-vessel');
    if (!list) return;

    if (!postsData.length) {
      list.innerHTML = '';
      if (vessel) vessel.hidden = true;
      return;
    }
    if (vessel) vessel.hidden = false;

    var filtered = activeTag
      ? postsData.filter(function (p) { return (p.tags || []).indexOf(activeTag) >= 0; })
      : postsData;
    var visible = filtered.slice(0, postsShown);

    list.innerHTML = visible.map(function (p) {
      return '<a href="' + escapeAttr(STUB_BASE + '/' + p.slug) + '" class="tx-item post-card" data-slug="' + escapeAttr(p.slug) + '">' +
        '<div class="tx-meta">' +
          '<span class="tx-date">' + escapeHtml(p.date || '') + '</span>' +
          (p.tags || []).map(function (t) { return '<span class="tx-tag">#' + escapeHtml(t) + '</span>'; }).join('') +
        '</div>' +
        '<h3>' + escapeHtml(p.title || p.slug) + '</h3>' +
        '<p>' + escapeHtml(p.excerpt || '') + '</p>' +
      '</a>';
    }).join('');

    if (filtered.length > postsShown) {
      var more = document.createElement('button');
      more.type = 'button';
      more.id = 'posts-load-more';
      more.className = 'posts-load-more';
      more.textContent = 'LOAD OLDER TRANSMISSIONS (' + (filtered.length - postsShown) + ')';
      more.addEventListener('click', function () {
        postsShown = Math.min(postsShown + POSTS_PAGE_SIZE, filtered.length);
        renderPosts();
      });
      list.appendChild(more);
    }
  }

  function findTransmission(slug) {
    var target = String(slug || '').trim();
    if (target === '1' || target === 'latest') return postsData[0] || allTransmissions[0] || null;
    for (var i = 0; i < allTransmissions.length; i++) {
      if (allTransmissions[i].slug === target) return allTransmissions[i];
    }
    return null;
  }

  function togglePopover(which) {
    var drawer = document.getElementById('reader-drawer');
    var prefs = document.getElementById('reader-prefs');
    var outlineBtn = document.getElementById('reader-outline-btn');
    var prefsBtn = document.getElementById('reader-prefs-btn');
    var nextDrawer = which === 'drawer' && drawer && drawer.hidden;
    var nextPrefs = which === 'prefs' && prefs && prefs.hidden;

    if (drawer) drawer.hidden = !nextDrawer;
    if (prefs) {
      prefs.hidden = !nextPrefs;
      if (nextPrefs && prefsBtn && window.innerWidth > 420) {
        var br = prefsBtn.getBoundingClientRect();
        var topPx = Math.round(br.bottom + 6);
        var rightPx = Math.max(12, Math.round(window.innerWidth - br.right));
        prefs.style.top = topPx + 'px';
        prefs.style.right = rightPx + 'px';
      } else {
        prefs.style.top = '';
        prefs.style.right = '';
      }
    }
    if (outlineBtn) outlineBtn.setAttribute('aria-expanded', nextDrawer ? 'true' : 'false');
    if (prefsBtn) prefsBtn.setAttribute('aria-expanded', nextPrefs ? 'true' : 'false');
    if (nextDrawer) {
      renderDrawerPosts();
      updateScrollProgress();
    }
  }

  function setDrawerTab(tab) {
    var isPosts = tab === 'posts';
    var tocPanel = document.getElementById('reader-toc-panel');
    var postsPanel = document.getElementById('reader-posts-panel');
    var tocBtn = document.getElementById('drawer-tab-outline');
    var postsBtn = document.getElementById('drawer-tab-posts');
    if (tocPanel) tocPanel.hidden = isPosts;
    if (postsPanel) postsPanel.hidden = !isPosts;
    if (tocBtn) {
      tocBtn.setAttribute('aria-selected', String(!isPosts));
      tocBtn.setAttribute('aria-pressed', String(!isPosts));
    }
    if (postsBtn) {
      postsBtn.setAttribute('aria-selected', String(isPosts));
      postsBtn.setAttribute('aria-pressed', String(isPosts));
    }
    if (isPosts) renderDrawerPosts();
  }

  function findByIdIn(root, id) {
    if (!id) return null;
    var els = root ? root.querySelectorAll('[id]') : [];
    for (var i = 0; i < els.length; i++) {
      if (els[i].id === id) return els[i];
    }
    return document.getElementById(id);
  }

  function hideReturnPill() {
    citationReturnY = null;
    var pill = document.getElementById('reader-return-pill');
    if (pill) pill.hidden = true;
  }

  function scrollToReaderTarget(target, isCitation) {
    if (!target) return;
    var curY = window.scrollY || window.pageYOffset || 0;
    if (isCitation) {
      citationReturnY = curY;
      var pill = document.getElementById('reader-return-pill');
      if (pill) pill.hidden = false;
    }
    var y = Math.max(0, target.getBoundingClientRect().top + curY - 76);
    var useAuto = reducedQuery.matches || Math.abs(y - curY) > 1600;
    window.scrollTo({ top: y, behavior: useAuto ? 'instant' : 'smooth' });
    document.querySelectorAll('.reader-jump-target').forEach(function (n) {
      n.classList.remove('reader-jump-target');
    });
    target.classList.add('reader-jump-target');
    setTimeout(function () { target.classList.remove('reader-jump-target'); }, 2200);
  }

  function buildOutline(contentEl) {
    var tocList = document.getElementById('reader-toc-list');
    outlineItems = [];
    if (!tocList || !contentEl) return;

    var usedIds = {};
    contentEl.querySelectorAll('[id]').forEach(function (el) { usedIds[el.id] = true; });
    var headings = contentEl.querySelectorAll('h2, h3');
    for (var i = 0; i < headings.length; i++) {
      var h = headings[i];
      if (!h.id) {
        var base = normalizeHeading(h.textContent).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || ('sec-' + (i + 1));
        var cand = base;
        var suffix = 2;
        while (usedIds[cand]) cand = base + '-' + suffix++;
        h.id = cand;
        usedIds[cand] = true;
      }
      var label = String(h.textContent || '').replace(/\s+/g, ' ').trim();
      outlineItems.push({ id: h.id, level: h.tagName === 'H3' ? 3 : 2, label: label, el: h, top: 0 });
    }

    if (!outlineItems.length) {
      tocList.innerHTML = '<li class="reader-toc-empty">No section headings in this transmission.</li>';
      return;
    }

    tocList.innerHTML = outlineItems.map(function (item) {
      return '<li><a class="reader-toc-link" href="#' + escapeAttr(item.id) + '" data-toc-id="' + escapeAttr(item.id) + '" data-level="' + item.level + '">' + escapeHtml(item.label) + '</a></li>';
    }).join('');
    measureOutlineOffsets();
  }

  function measureOutlineOffsets() {
    var scrollY = window.scrollY || window.pageYOffset || 0;
    for (var i = 0; i < outlineItems.length; i++) {
      var el = outlineItems[i].el;
      if (el) outlineItems[i].top = el.getBoundingClientRect().top + scrollY;
    }
  }

  function updateScrollProgress() {
    if (!isReaderOpen()) return;
    var scrollY = window.scrollY || window.pageYOffset || 0;
    var maxScroll = Math.max(0, document.documentElement.scrollHeight - (window.innerHeight || 720));
    var frac = maxScroll > 0 ? Math.min(1, Math.max(0, scrollY / maxScroll)) : 1;
    var pct = Math.round(frac * 100);

    var fill = document.getElementById('reader-progress-fill');
    var pctLbl = document.getElementById('reader-pct-label');
    if (fill) fill.style.width = pct + '%';
    if (pctLbl) pctLbl.textContent = pct + '%';

    if (outlineItems.length) {
      var activeId = outlineItems[0].id;
      var cursor = scrollY + 110;
      for (var i = 0; i < outlineItems.length; i++) {
        if (outlineItems[i].top <= cursor) activeId = outlineItems[i].id;
        else break;
      }
      document.querySelectorAll('.reader-toc-link').forEach(function (a) {
        a.classList.toggle('active', a.getAttribute('data-toc-id') === activeId);
      });
    }

    if (activeSlug && Date.now() - lastProgressSave > 350) {
      lastProgressSave = Date.now();
      var map = loadJsonStorage(PROGRESS_STORAGE_KEY);
      map[activeSlug] = pct;
      saveJsonStorage(PROGRESS_STORAGE_KEY, map);
    }
  }

  function renderDrawerPosts() {
    var container = document.getElementById('reader-posts-list');
    if (!container) return;
    var prog = loadJsonStorage(PROGRESS_STORAGE_KEY);
    var groups = [
      { key: CONTENT_SECTION, label: PAGE.collectionLabel || CONTENT_SECTION },
      { key: 'author', label: 'Transmissions' },
      { key: 'futures', label: 'Exofiction' },
      { key: 'ams', label: 'A Mote in Shadow' }
    ];
    var seenGroups = {};
    container.innerHTML = groups.map(function (g) {
      if (seenGroups[g.key]) return '';
      seenGroups[g.key] = true;
      var items = allTransmissions.filter(function (p) { return p.collection === g.key; });
      if (!items.length) return '';
      return '<div class="reader-posts-group">' +
        '<div class="reader-group-label">' + escapeHtml(g.label) + '</div>' +
        items.map(function (p) {
          var isCur = p.slug === activeSlug;
          var savedPct = prog[p.slug];
          var status = isCur ? 'reading' : (typeof savedPct === 'number' && savedPct > 0 ? (savedPct >= 95 ? 'done' : savedPct + '%') : '');
          return '<button type="button" class="reader-post-row' + (isCur ? ' active' : '') + '" data-open-slug="' + escapeAttr(p.slug) + '">' +
            '<span class="reader-post-row-title">' + escapeHtml(p.title || p.slug) + '</span>' +
            '<span class="reader-post-row-meta"><span>' + escapeHtml(p.date || '') + '</span><span>' + escapeHtml(status) + '</span></span>' +
          '</button>';
        }).join('') +
      '</div>';
    }).join('');
  }

  function renderReaderPager(post) {
    var pager = document.getElementById('reader-pager');
    if (!pager) return;
    var sameCollection = allTransmissions.filter(function (p) { return p.collection === post.collection; });
    var list = sameCollection.length ? sameCollection : allTransmissions;
    var idx = -1;
    for (var i = 0; i < list.length; i++) {
      if (list[i].slug === post.slug) { idx = i; break; }
    }
    if (idx < 0) { pager.innerHTML = ''; return; }
    var prev = idx > 0 ? list[idx - 1] : null;
    var next = idx + 1 < list.length ? list[idx + 1] : null;
    var prevIcon = '<svg class="ui-chevron" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M8 2L3.5 6 8 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>';
    var nextIcon = '<svg class="ui-chevron" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M4 2l4.5 4L4 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>';
    var html = '';
    html += prev
      ? '<button type="button" class="reader-pager-card is-prev" data-open-slug="' + escapeAttr(prev.slug) + '"><span class="reader-pager-dir">' + prevIcon + ' <span>newer / prev</span></span><span class="reader-pager-title">' + escapeHtml(prev.title || prev.slug) + '</span></button>'
      : '<div></div>';
    if (next) {
      html += '<button type="button" class="reader-pager-card is-next" data-open-slug="' + escapeAttr(next.slug) + '"><span class="reader-pager-dir"><span>older / next</span> ' + nextIcon + '</span><span class="reader-pager-title">' + escapeHtml(next.title || next.slug) + '</span></button>';
    }
    pager.innerHTML = html;
  }

  function getCommentsSlug(post) {
    if (PAGE.commentsSlugPrefix && post.collection === CONTENT_SECTION) return PAGE.commentsSlugPrefix + post.slug;
    var sec = (post.baseDir || CONTENT_DIR).replace(/^\/+|\/+$/g, '');
    if (!sec || sec === 'author') return post.slug;
    return sec.replace(/[^a-z0-9._~-]+/gi, '-') + '--' + post.slug;
  }

  function clearTransmissionComments() {
    var host = document.getElementById('post-comments-host');
    if (host) {
      host.innerHTML = '';
      host._txMounted = false;
      host._txSlug = null;
    }
  }

  async function mountTransmissionComments(post) {
    if (!COMMENTS_ENABLED || !post || !post.slug || !COMMENTS_AUTHOR_DID) return;
    var host = document.getElementById('post-comments-host');
    if (!host) return;
    var commentsSlug = getCommentsSlug(post);
    if (host._txMounted && host._txSlug === commentsSlug) return;

    host.innerHTML = '';
    host._txMounted = true;
    host._txSlug = commentsSlug;

    try {
      if (!commentsModulePromise) {
        commentsModulePromise = import(new URL('transmission-comments.js', SCRIPT_BASE).href);
      }
      var mod = await commentsModulePromise;
      var el = document.createElement('div');
      host.appendChild(el);
      await mod.mount(el, { slug: commentsSlug, authorDid: COMMENTS_AUTHOR_DID });
    } catch (error) {
      host._txMounted = false;
      host.textContent = 'comments unavailable';
      console.error('[Signal Hub] Comments mount failed:', error);
    }
  }

  function ensureMathJaxFallback() {
    if (mjxFallbackTried) return;
    if (window.MathJax && typeof window.MathJax.typesetPromise === 'function') return;
    if (document.getElementById('MathJax-script')) {
      mjxFallbackTried = true;
      return;
    }
    mjxFallbackTried = true;
    var s = document.createElement('script');
    s.id = 'MathJax-script';
    s.async = true;
    s.src = new URL('vendor/mathjax-3.2.2/tex-svg.js', SCRIPT_BASE).href;
    document.head.appendChild(s);
  }

  async function typesetMath(el, seq) {
    if (!el) return;
    var rawText = el.textContent || '';
    if (rawText.indexOf('\\(') === -1 && rawText.indexOf('\\[') === -1 && rawText.indexOf('$$') === -1) return;
    ensureMathJaxFallback();
    var deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (seq !== openSeq) return;
      var mj = window.MathJax;
      if (mj && typeof mj.typesetPromise === 'function') {
        if (mj.startup && mj.startup.promise) {
          try { await mj.startup.promise; } catch (_) {}
        }
        if (seq !== openSeq) return;
        try {
          if (typeof mj.typesetClear === 'function') mj.typesetClear([el]);
          await mj.typesetPromise([el]);
        } catch (err) {
          console.warn('[Signal Hub] MathJax typeset warning:', err);
        }
        if (seq === openSeq) measureOutlineOffsets();
        return;
      }
      await new Promise(function (r) { setTimeout(r, 60); });
    }
  }

  async function openPost(slug, updateHash) {
    var post = findTransmission(slug);
    if (!post) return;
    var seq = ++openSeq;
    activeSlug = post.slug;
    var stubPath = getPostStubPath(post);
    if (updateHash === 'replace') {
      if (window.location.pathname !== stubPath || window.location.hash) {
        try { history.replaceState({ signalSlug: post.slug }, '', stubPath); } catch (_) {}
      }
    } else if (updateHash !== false) {
      if (window.location.pathname !== stubPath || window.location.hash) {
        try { history.pushState({ signalSlug: post.slug }, '', stubPath); } catch (_) {}
      }
    }

    setUiHidden(false);
    togglePopover(null);
    hideReturnPill();

    var idxView = document.getElementById('index-view');
    var pv = document.getElementById('post-view');
    var shareHeaderBtn = document.getElementById('reader-share-btn');
    var shareCardBtn = document.getElementById('reader-card-copy');
    var shareFooterBtn = document.getElementById('post-share-btn');
    var colEl = document.getElementById('post-view-collection');
    var titleEl = document.getElementById('post-view-title');
    var dateEl = document.getElementById('post-view-date');
    var readEl = document.getElementById('post-view-readtime');
    var tagsEl = document.getElementById('post-view-tags');
    var contentEl = document.getElementById('post-content');

    document.body.classList.add('reader-open');
    if (idxView) {
      idxView.hidden = true;
      idxView.classList.add('hidden');
    }
    if (pv) {
      pv.hidden = false;
      pv.classList.add('active');
    }
    syncUi();

    setBreadcrumb(post);
    if (shareHeaderBtn) shareHeaderBtn.innerHTML = '<span class="btn-desktop-label">Copy link</span><span class="btn-mobile-label">Share</span>';
    if (shareCardBtn) {
      var cardSpan = shareCardBtn.querySelector('span');
      if (cardSpan) cardSpan.textContent = 'Copy link';
    }
    if (shareFooterBtn) shareFooterBtn.textContent = 'copy link';
    if (colEl) colEl.textContent = post.collectionLabel || CONTENT_SECTION;
    if (titleEl) titleEl.textContent = post.title || post.slug;
    if (dateEl) dateEl.textContent = post.date || '';
    if (readEl) readEl.textContent = '';
    if (tagsEl) {
      tagsEl.innerHTML = (post.tags || []).map(function (t) {
        return '<button type="button" class="tx-tag reader-tag-btn" data-tag="' + escapeAttr(t) + '">#' + escapeHtml(t) + '</button>';
      }).join('');
    }

    if (contentEl) {
      contentEl.innerHTML = '<div class="loading">LOADING...</div>';
      try {
        var fetchPath = (post.file && post.file.charAt(0) === '/')
          ? post.file
          : '/' + ((post.baseDir || CONTENT_DIR) + String(post.file || '')).replace(/^\/+/, '');
        var res = await fetch(window.location.origin + fetchPath, {
          headers: { 'Accept': 'text/markdown, text/plain;q=0.9, */*;q=0.1' }
        });
        if (!res.ok) throw new Error('Failed to load post (' + res.status + ')');
        var md = await res.text();
        if (seq !== openSeq) return;
        contentEl.innerHTML = renderMarkdownSafe(md);

        var targetTitle = normalizeHeading(post.title || post.slug);
        var h1s = contentEl.querySelectorAll('h1');
        for (var hi = 0; hi < h1s.length; hi++) {
          var h1 = h1s[hi];
          if (h1.closest('.hero')) continue;
          if (normalizeHeading(h1.textContent) === targetTitle) h1.remove();
          break;
        }

        contentEl.querySelectorAll('a[href]').forEach(function (a) {
          var href = a.getAttribute('href') || '';
          if (/^(https?:|mailto:)/i.test(href)) {
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noopener noreferrer');
          }
        });

        await applyProseBrackets(contentEl);
        buildOutline(contentEl);

        var words = (contentEl.textContent || '').trim().split(/\s+/).filter(Boolean).length;
        if (readEl) readEl.textContent = Math.max(1, Math.round(words / 220)) + ' min read';

        renderReaderPager(post);
        window.scrollTo({ top: 0, behavior: 'instant' });
        updateScrollProgress();

        mountTransmissionComments(post);
        await typesetMath(contentEl, seq);
      } catch (err) {
        contentEl.innerHTML = '<p class="error">ERROR: Unable to load transmission (' + escapeHtml(err.message) + ').</p>';
      }
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }

  function closePost(updateHash) {
    var wasReader = isReaderOpen();
    openSeq++;
    activeSlug = '';
    outlineItems = [];
    togglePopover(null);
    hideReturnPill();
    clearTransmissionComments();

    if (updateHash !== false) {
      var curUrl = window.location.pathname + window.location.search + window.location.hash;
      if (curUrl !== BASE_LANDING_PATH) {
        try { history.pushState({ signalSlug: '' }, '', BASE_LANDING_PATH); } catch (_) {}
      }
    }
    document.body.classList.remove('reader-open');

    var idxView = document.getElementById('index-view');
    var pv = document.getElementById('post-view');
    var fill = document.getElementById('reader-progress-fill');
    if (idxView) {
      idxView.hidden = false;
      idxView.classList.remove('hidden');
    }
    if (pv) {
      pv.classList.remove('active');
      pv.hidden = true;
    }
    setBreadcrumb(null);
    if (fill) fill.style.width = '0%';

    if (wasReader) syncUi();
  }

  async function copyActiveShareLink() {
    var post = findTransmission(activeSlug) || postsData[0];
    if (!post) return;
    var stubBase = post.stubBase || STUB_BASE;
    var url = window.location.origin + stubBase + '/' + post.slug;
    var footerBtn = document.getElementById('post-share-btn');
    var cardBtn = document.getElementById('reader-card-copy');
    var cardSpan = cardBtn ? cardBtn.querySelector('span') : null;
    if (footerBtn) footerBtn.textContent = 'link copied';
    if (cardSpan) cardSpan.textContent = 'Copied';
    clearTimeout(shareBtnTimer);
    shareBtnTimer = setTimeout(function () {
      if (footerBtn) footerBtn.textContent = 'copy link';
      if (cardSpan) cardSpan.textContent = 'Copy link';
    }, 1600);
    showToast('Copied link: ' + url);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        var ta = document.createElement('textarea');
        ta.value = url;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
    } catch (_) {
      /* ignore */
    }
  }

  async function loadContent() {
    try {
      var hasDefaultPosts = CONTENT_SECTION !== 'maps';
      var defaultBioPromise = fetch(CONTENT_DIR + 'content/bio.md').catch(function () { return null; });
      var defaultIdxPromise = hasDefaultPosts
        ? fetch(CONTENT_DIR + 'content/posts.md', { cache: 'no-store' }).catch(function () { return null; })
        : Promise.resolve(null);
      var defaultApiPromise = hasDefaultPosts
        ? fetch('/api/transmissions?section=' + encodeURIComponent(CONTENT_SECTION), {
            cache: 'no-store',
            headers: { 'Accept': 'application/json' }
          }).catch(function () { return null; })
        : Promise.resolve(null);
      if (!proseModulePromise) {
        proseModulePromise = import(new URL('prose-brackets.js', SCRIPT_BASE).href).catch(function () { return null; });
      }

      var res = await fetch(CONFIG_PATH);
      if (!res.ok) throw new Error('Failed to load ' + CONFIG_PATH);
      CONFIG = await res.json();
      renderAuthor(CONFIG);
      renderLinks(CONFIG.links || []);

      var bioEl = document.getElementById('author-bio');
      var bioFile = CONFIG.author && CONFIG.author.bio_file ? String(CONFIG.author.bio_file) : '';
      var bioTask = (async function () {
        if (!bioFile) {
          if (bioEl) {
            bioEl.innerHTML = '';
            bioEl.hidden = true;
          }
          return;
        }
        try {
          var bioRes = bioFile === 'content/bio.md' ? await defaultBioPromise : await fetch(CONTENT_DIR + bioFile);
          if (bioRes && bioRes.ok && bioEl) {
            var bioMd = (await bioRes.text()).trim();
            if (bioMd) {
              bioEl.hidden = false;
              bioEl.innerHTML = renderMarkdownSafe(bioMd);
              await applyProseBrackets(bioEl);
            } else {
              bioEl.innerHTML = '';
              bioEl.hidden = true;
            }
          }
        } catch (err) {
          console.error('[Signal Hub] Bio error:', err);
        }
      })();

      var postsTask = (async function () {
        if (!CONFIG.posts_index) return { repo: [], managed: [], archived: [] };
        var idxFetch = CONFIG.posts_index === 'content/posts.md'
          ? defaultIdxPromise
          : fetch(CONTENT_DIR + CONFIG.posts_index, { cache: 'no-store' }).catch(function () { return null; });
        var results = await Promise.all([idxFetch, defaultApiPromise]);
        var idxRes = results[0];
        var apiRes = results[1];

        var repositoryPosts = [];
        try {
          if (idxRes && idxRes.ok) repositoryPosts = parsePostsMarkdown(await idxRes.text());
        } catch (err) {
          console.error('[Signal Hub] Posts index error:', err);
        }

        var managedPosts = [];
        var archivedSlugs = [];
        try {
          if (apiRes && apiRes.ok && (apiRes.headers.get('Content-Type') || '').includes('application/json')) {
            var payload = await apiRes.json();
            managedPosts = Array.isArray(payload.posts) ? payload.posts : [];
            archivedSlugs = Array.isArray(payload.archived) ? payload.archived : [];
          }
        } catch (_) {
          /* static fallback */
        }
        return { repo: repositoryPosts, managed: managedPosts, archived: archivedSlugs };
      })();

      var loaded = await Promise.all([bioTask, postsTask]);
      var postBundle = loaded[1];
      var merged = new Map(postBundle.repo.map(function (p) { return [p.slug, p]; }));
      postBundle.managed.forEach(function (p) { merged.set(p.slug, p); });
      var archivedSet = new Set(postBundle.archived);
      var rawList = Array.from(merged.values())
        .filter(function (p) { return !archivedSet.has(p.slug); })
        .sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });

      postsData = tagCollectionPosts(
        rawList,
        CONTENT_SECTION,
        PAGE.collectionLabel || (CONTENT_SECTION === 'author' ? 'transmissions' : CONTENT_SECTION),
        CONTENT_DIR,
        STUB_BASE,
        PAGE.subscriptionTopic || 'blog'
      );
      allTransmissions = postsData.slice();
      renderTagFilter();
      renderPosts();

      var companions = [
        { key: 'author', path: 'author/content/posts.md', label: 'transmissions', baseDir: 'author/', stubBase: '/p', subTopic: 'blog' },
        { key: 'futures', path: 'futures/content/posts.md', label: 'exofiction', baseDir: 'futures/', stubBase: '/p/futures', subTopic: 'fiction' },
        { key: 'ams', path: 'ams/content/posts.md', label: 'a mote in shadow', baseDir: 'ams/', stubBase: '/p/ams', subTopic: 'books' }
      ].filter(function (c) { return c.key !== CONTENT_SECTION; });

      var companionTask = Promise.all(companions.map(function (c) {
        return fetch('/' + c.path)
          .then(function (cr) { return cr.ok ? cr.text() : ''; })
          .then(function (txt) {
            if (!txt) return [];
            return tagCollectionPosts(parsePostsMarkdown(txt), c.key, c.label, c.baseDir, c.stubBase, c.subTopic);
          })
          .catch(function () { return []; });
      })).then(function (groups) {
        groups.forEach(function (list) {
          companionPosts = companionPosts.concat(list);
        });
        allTransmissions = postsData.concat(companionPosts);
      });

      var routeSlug = null;
      if (window.location.hash && window.location.hash.indexOf('#post/') === 0) {
        routeSlug = decodeURIComponent(window.location.hash.slice('#post/'.length));
      } else {
        var pathMatch = (window.location.pathname || '').match(/^\/p\/(?:(?:ams|futures)\/)?([^/?#]+?)(?:\.html)?$/);
        if (pathMatch && pathMatch[1]) routeSlug = decodeURIComponent(pathMatch[1]);
      }
      if (routeSlug) {
        if (!findTransmission(routeSlug)) await companionTask;
        await openPost(routeSlug, 'replace');
      }
    } catch (err) {
      console.error('[Signal Hub] Initialization failed:', err);
    }
  }

  function wireEvents() {
    var seedEl = document.getElementById('seed-display');
    if (seedEl) seedEl.textContent = SEED;

    document.getElementById('header-brand')?.addEventListener('click', function (e) {
      if (CONTENT_SECTION === 'author' && isReaderOpen()) {
        e.preventDefault();
        closePost(true);
      }
    });

    document.getElementById('header-sub')?.addEventListener('click', function (e) {
      var cur = findTransmission(activeSlug);
      var postCol = (cur && cur.collection) || CONTENT_SECTION;
      if (isReaderOpen() && postCol === CONTENT_SECTION) {
        e.preventDefault();
        closePost(true);
      }
    });

    document.getElementById('reader-back-btn')?.addEventListener('click', function () {
      closePost(true);
    });

    document.getElementById('reader-card-close')?.addEventListener('click', function () {
      closePost(true);
    });

    document.getElementById('post-close-btn')?.addEventListener('click', function () {
      closePost(true);
    });

    document.getElementById('btn-hide-ui')?.addEventListener('click', function () {
      setUiHidden(true);
      document.getElementById('btn-show-ui')?.focus();
    });

    document.getElementById('btn-show-ui')?.addEventListener('click', function () {
      setUiHidden(false);
      document.getElementById('btn-hide-ui')?.focus();
    });

    document.getElementById('reader-outline-btn')?.addEventListener('click', function (e) {
      e.stopPropagation();
      togglePopover('drawer');
    });

    document.getElementById('reader-prefs-btn')?.addEventListener('click', function (e) {
      e.stopPropagation();
      togglePopover('prefs');
    });

    document.getElementById('reader-drawer-close')?.addEventListener('click', function () { togglePopover(null); });
    document.getElementById('reader-prefs-close')?.addEventListener('click', function () { togglePopover(null); });

    document.querySelectorAll('[data-drawer-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () { setDrawerTab(btn.getAttribute('data-drawer-tab')); });
    });

    document.getElementById('reader-toc-list')?.addEventListener('click', function (e) {
      var link = e.target.closest('[data-toc-id]');
      if (!link) return;
      e.preventDefault();
      var target = findByIdIn(document.getElementById('post-content'), link.getAttribute('data-toc-id'));
      togglePopover(null);
      scrollToReaderTarget(target, false);
    });

    document.getElementById('reader-posts-list')?.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-open-slug]');
      if (!btn) return;
      openPost(btn.getAttribute('data-open-slug'), true);
    });

    document.getElementById('reader-pager')?.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-open-slug]');
      if (!btn) return;
      openPost(btn.getAttribute('data-open-slug'), true);
    });

    document.querySelectorAll('[data-rpref-surface]').forEach(function (b) {
      b.addEventListener('click', function () {
        var next = b.getAttribute('data-rpref-surface');
        if (!READER_SURFACES[next]) return;
        state.readerSurface = next;
        var isLightSurf = READER_SURFACES[next] === 'light';
        if (isLightSurf) lastLightSurface = next;
        else lastDarkSurface = next;
        if (!state.lowMotion && isOrbitTheme(state.theme)) {
          state.theme = isLightSurf ? 'space-light' : 'space';
        } else {
          state.theme = READER_SURFACES[next];
          acidburnMode = READER_SURFACES[next];
        }
        saveState();
        syncUi();
      });
    });

    document.querySelectorAll('[data-rpref-font]').forEach(function (b) {
      b.addEventListener('click', function () {
        var next = b.getAttribute('data-rpref-font');
        if (!VALID_FONTS[next]) return;
        state.readerFont = next;
        saveState();
        syncUi();
      });
    });

    document.querySelectorAll('[data-rpref-size]').forEach(function (b) {
      b.addEventListener('click', function () {
        var next = b.getAttribute('data-rpref-size');
        if (!VALID_SIZES[next]) return;
        state.readerSize = next;
        saveState();
        syncUi();
      });
    });

    document.querySelectorAll('[data-rpref-measure]').forEach(function (b) {
      b.addEventListener('click', function () {
        var next = b.getAttribute('data-rpref-measure');
        if (!VALID_MEASURES[next]) return;
        state.readerMeasure = next;
        saveState();
        syncUi();
      });
    });

    document.querySelectorAll('[data-rpref-isolines]').forEach(function (b) {
      b.addEventListener('click', function () {
        var next = b.getAttribute('data-rpref-isolines');
        if (!VALID_ISOLINES[next]) return;
        state.readerIsolines = next;
        saveState();
        syncUi();
      });
    });

    document.getElementById('reader-card-copy')?.addEventListener('click', copyActiveShareLink);
    document.getElementById('reader-share-btn')?.addEventListener('click', copyActiveShareLink);
    document.getElementById('post-share-btn')?.addEventListener('click', copyActiveShareLink);

    document.getElementById('btn-low-motion')?.addEventListener('click', function () {
      applyLowMotion(!state.lowMotion);
      saveState();
      syncUi();
    });

    document.getElementById('btn-theme')?.addEventListener('click', function () {
      var reading = isReaderOpen();
      var curLight = reading ? isReaderLight() : isLightTheme(state.theme);
      var toLight = !curLight;
      try { localStorage.setItem('acidburn-polarity', toLight ? 'light' : 'dark'); } catch (_) {}
      state.readerSurface = toLight ? lastLightSurface : lastDarkSurface;
      if (!state.lowMotion && isOrbitTheme(state.theme)) {
        state.theme = toLight ? 'space-light' : 'space';
        lastStaticMode = toLight ? 'light' : 'dark';
      } else {
        state.theme = toLight ? 'light' : 'dark';
        if (!reading || acidburnMode !== 'bh') acidburnMode = state.theme;
        lastStaticMode = state.theme;
      }
      saveState();
      syncUi();
    });

    document.getElementById('tag-filter')?.addEventListener('click', function (e) {
      var btn = e.target.closest('.tag-btn');
      if (!btn) return;
      activeTag = btn.getAttribute('data-tag') || '';
      postsShown = POSTS_PAGE_SIZE;
      renderTagFilter();
      renderPosts();
    });

    document.getElementById('posts-list')?.addEventListener('click', function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      var item = e.target.closest('.tx-item');
      if (!item) return;
      e.preventDefault();
      openPost(item.getAttribute('data-slug'), 'push');
    });

    document.getElementById('post-content')?.addEventListener('click', function (e) {
      var a = e.target.closest('a[href]');
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (href.indexOf('#post/') === 0) {
        e.preventDefault();
        openPost(decodeURIComponent(href.slice('#post/'.length)), true);
        return;
      }
      if (/^https?:/i.test(href)) {
        e.preventDefault();
        window.open(a.href, '_blank', 'noopener,noreferrer');
        return;
      }
      if (href.charAt(0) === '#') {
        e.preventDefault();
        var id = decodeURIComponent(href.slice(1));
        if (!id) return;
        var target = findByIdIn(document.getElementById('post-content'), id);
        var isCit = id.indexOf('ref-') === 0 || (target && target.closest('.refs'));
        scrollToReaderTarget(target, Boolean(isCit));
      }
    });

    document.getElementById('post-view-tags')?.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-tag]');
      if (!btn) return;
      var tag = btn.getAttribute('data-tag') || '';
      if (postsData.some(function (p) { return (p.tags || []).indexOf(tag) >= 0; })) {
        activeTag = tag;
        renderTagFilter();
        renderPosts();
        closePost(true);
      } else {
        togglePopover('drawer');
        setDrawerTab('posts');
      }
    });

    document.getElementById('reader-return-pill')?.addEventListener('click', function () {
      var backY = citationReturnY;
      var curY = window.scrollY || window.pageYOffset || 0;
      hideReturnPill();
      if (typeof backY === 'number') {
        var useAuto = reducedQuery.matches || Math.abs(backY - curY) > 1600;
        window.scrollTo({ top: backY, behavior: useAuto ? 'instant' : 'smooth' });
      }
    });

    document.addEventListener('click', function (e) {
      var drawer = document.getElementById('reader-drawer');
      var prefs = document.getElementById('reader-prefs');
      if (drawer && !drawer.hidden && !drawer.contains(e.target) && !e.target.closest('#reader-outline-btn')) {
        drawer.hidden = true;
        document.getElementById('reader-outline-btn')?.setAttribute('aria-expanded', 'false');
      }
      if (prefs && !prefs.hidden && !prefs.contains(e.target) && !e.target.closest('#reader-prefs-btn')) {
        prefs.hidden = true;
        document.getElementById('reader-prefs-btn')?.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      var inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === 'Escape') {
        if (document.body.classList.contains('ui-hidden')) {
          setUiHidden(false);
          document.getElementById('btn-hide-ui')?.focus();
          return;
        }
        var drawer = document.getElementById('reader-drawer');
        var prefs = document.getElementById('reader-prefs');
        if ((drawer && !drawer.hidden) || (prefs && !prefs.hidden)) { togglePopover(null); return; }
        var pill = document.getElementById('reader-return-pill');
        if (pill && !pill.hidden) { hideReturnPill(); return; }
        if (document.body.classList.contains('reader-open') && !document.body.classList.contains('subscribe-modal-open')) {
          closePost(true);
        }
        return;
      }
      if (inField || !isReaderOpen()) return;
      if (e.key === 'o' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        togglePopover('drawer');
      } else if ((e.key === '[' || e.key === ']') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        var curIdx = allTransmissions.findIndex(function (p) { return p.slug === activeSlug; });
        var stepIdx = e.key === '[' ? curIdx - 1 : curIdx + 1;
        if (curIdx >= 0 && stepIdx >= 0 && stepIdx < allTransmissions.length) {
          openPost(allTransmissions[stepIdx].slug, true);
        }
      }
    });

    window.addEventListener('scroll', function () {
      if (!isReaderOpen() || scrollProgressRaf) return;
      scrollProgressRaf = requestAnimationFrame(function () {
        scrollProgressRaf = 0;
        updateScrollProgress();
      });
    }, { passive: true });

    window.addEventListener('hashchange', function () {
      var h = window.location.hash || '';
      if (h.indexOf('#post/') === 0) {
        var nextSlug = decodeURIComponent(h.slice('#post/'.length));
        if (nextSlug === activeSlug && isReaderOpen()) return;
        openPost(nextSlug, 'replace');
      } else if (!h || h === '#' || h === '#index') {
        if ((window.location.pathname || '').indexOf('/p/') !== 0) closePost(false);
      }
    });

    window.addEventListener('popstate', function () {
      var h = window.location.hash || '';
      if (h.indexOf('#post/') === 0) {
        var hSlug = decodeURIComponent(h.slice('#post/'.length));
        if (hSlug !== activeSlug || !isReaderOpen()) openPost(hSlug, 'replace');
        return;
      }
      var pm = (window.location.pathname || '').match(/^\/p\/(?:(?:ams|futures)\/)?([^/?#]+?)(?:\.html)?$/);
      if (pm && pm[1]) {
        var pSlug = decodeURIComponent(pm[1]);
        if (pSlug !== activeSlug || !isReaderOpen()) openPost(pSlug, false);
        return;
      }
      closePost(false);
    });

    if (window.ResizeObserver) {
      var hb = document.querySelector('.header-bar');
      if (hb) new ResizeObserver(syncHeaderOffset).observe(hb);
    }

    window.addEventListener('resize', function () {
      syncHeaderOffset();
      requestAnimationFrame(syncHeaderOffset);
      if (isOrbitActive()) {
        if (spaceRenderer) spaceRenderer.resize();
      } else if (brailleEngine) {
        brailleEngine.resize();
        brailleEngine.drawFrame();
      }
      if (isReaderOpen()) measureOutlineOffsets();
    });

    reducedQuery.addEventListener('change', syncUi);
  }

  function init() {
    if (typeof window.SignalBraille !== 'undefined') {
      brailleEngine = window.SignalBraille.createEngine({
        canvas: document.getElementById('braille-well-canvas'),
        isOrbitActive: isOrbitActive,
        isLowMotion: isEffectiveLowMotion,
        isReaderLight: isReaderLight,
        isLight: function () { return isReaderOpen() ? isReaderLight() : isLightTheme(state.theme); },
        isReduced: function () { return Boolean(reducedQuery && reducedQuery.matches); }
      });
      brailleEngine.resize();
    }

    var postView = document.getElementById('post-view');
    if (postView && typeof MutationObserver !== 'undefined') {
      var observer = new MutationObserver(function () {
        var active = postView.classList.contains('active');
        if (active !== document.body.classList.contains('reader-open')) {
          document.body.classList.toggle('reader-open', active);
          postView.hidden = !active;
          syncUi();
        }
      });
      observer.observe(postView, { attributes: true, attributeFilter: ['class'] });
    }

    wireEvents();
    saveState();
    syncUi();
    loadContent();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        syncHeaderOffset();
        if (brailleEngine && !isOrbitActive()) {
          brailleEngine.measureAperture();
          brailleEngine.drawFrame();
        }
      }).catch(function () {});
    }
  }

  window.AcidburnMode = {
    setMode: setAcidburnMode,
    getMode: function () { return acidburnMode; },
    cycle: cycleAcidburnMode
  };

  window.AcidburnAuthor = {
    showIndex: function () { closePost(true); },
    loadPost: function (slug) { return openPost(slug, true); },
    getConfig: function () { return CONFIG; },
    getPosts: function () { return postsData; },
    getSeed: function () { return SEED; }
  };

  window.showIndex = function () { closePost(true); };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
