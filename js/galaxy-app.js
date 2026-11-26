/**
 * Unified Application Controller for /galaxy Remake:
 *  - Coordinates Milky Way (104 kLY), Galactic Sector (Linear LY / Compressed),
 *    Inline Ya Ke System Atlas (overview + moon sub-views + Celosia continents),
 *    and Canonical K-Tube Proper-Time Subway Diagram.
 *  - Integrates with shared MapWindow panes (#inspector-pane, #route-pane, #catalog-pane).
 *  - Preserves all canonical EXU transit & YAKE_ATLAS worldbuilding unaltered.
 */
(function (global) {
  'use strict';

  const GD = global.GalaxyData;
  const YAKE = global.YAKE_ATLAS;
  const win = () => global.MapWindow;

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
  const prose = (v) => esc(v).replace(/\bcelariums?\b/gi, '<em>$&</em>');

  const YAKE_WORLDS = YAKE ? new Map(YAKE.worlds.filter(function (w) { return !w.hidden; }).map(function (w) { return [w.id, w]; })) : new Map();
  const YAKE_MOON_VIEWS = ['jin', 'shu', 'xuan', 'five'];

  function yakeMembers(cfg) {
    const ids = [cfg.parent]
      .concat(cfg.nodes.map(function (n) { return n[0]; }))
      .concat((cfg.locals || []).map(function (n) { return n[0]; }))
      .concat((cfg.ezLocals || []).map(function (n) { return n.id; }));
    if (ids.indexOf('marassa') >= 0) ids.push('buka', 'chawkee');
    return new Set(ids);
  }

  // DOM references
  const vp = document.getElementById('map-container');
  const galaxyLayer = document.getElementById('galaxy-layer');
  const subwayLayer = document.getElementById('subway-layer');
  const yakeMoonFrame = document.getElementById('yake-moon-frame');
  const yakeMoonTitle = document.getElementById('yake-moon-title');
  const yakeMoonClose = yakeMoonFrame ? yakeMoonFrame.querySelector('[data-yake-close-view]') : null;

  const viewTitleEl = document.getElementById('view-title');
  const legendEl = document.getElementById('galaxy-legend');
  const hintEl = document.getElementById('map-hint');
  const statusEl = document.getElementById('selection-status');
  const scalePickerEl = document.getElementById('scale-picker');
  const projToggleBtn = document.getElementById('btn-proj-toggle');

  const inspectorPane = document.getElementById('inspector-pane');
  const inspectorTitle = document.getElementById('inspector-pane-title');
  const inspectorBody = document.getElementById('inspector-body');

  const routePane = document.getElementById('route-pane');
  const routePlannerBody = document.getElementById('route-planner-body');
  const routeContent = document.getElementById('route-content');

  const catalogPane = document.getElementById('catalog-pane');
  const catalogTitle = document.getElementById('catalog-pane-title');
  const catalogSearch = document.getElementById('catalog-search');
  const catalogFiltersEl = document.getElementById('catalog-filters');
  const catalogListEl = document.getElementById('catalog-list');

  const sectorControlsEl = document.getElementById('sector-subcontrols');
  const mwControlsEl = document.getElementById('mw-subcontrols');
  const yakeControlsEl = document.getElementById('yake-subcontrols');
  const topDownBtn = document.getElementById('btn-topdown');
  const mwTopDownBtn = document.getElementById('btn-mw-topdown');
  const mwGridBtn = document.getElementById('btn-mw-grid');
  const yakeLabelsBtn = document.getElementById('btn-yake-labels');
  const exitYaKeBtn = document.getElementById('btn-exit-yake');

  // Application State
  let activeScale = 'sector'; // 'sector' | 'milkyway' | 'yake' | 'subway'
  let projection = 'linear';  // 'linear' | 'compressed'
  let topDown = false;
  let mwGrid = true;
  let webglFailed = false;

  let selectedStar = null;    // Station name or 'mw:*'
  let plannedRoute = [];
  let routingMode = safeStorageGet('transit-routing-mode') || 'fastest';
  if (['fastest', 'transfers', 'burn'].indexOf(routingMode) < 0) routingMode = 'fastest';

  let catalogFaction = 'ALL';
  let catalogYakeGroup = 'ALL';
  let catalogQuery = '';

  let yakeSubView = 'system';
  let yakeSelected = null;
  let yakeRegion = null;
  let yakeLabelsOn = true;
  let yakeReturnScale = 'sector';

  let galaxyScene = null;
  let subway = null;
  let yakeScene = null;
  let yakeSpinner = null;
  let fallbackBanner = null;
  let yakeFallbackEl = null;

  function safeStorageGet(k) {
    try { return global.localStorage.getItem(k); } catch (e) { return null; }
  }
  function safeStorageSet(k, v) {
    try { global.localStorage.setItem(k, v); } catch (e) {}
  }
  function announce(msg) {
    if (statusEl) statusEl.textContent = msg;
  }

  // ------------------------------------------------------------------
  // HUD & Controls Sync
  // ------------------------------------------------------------------
  function syncHud() {
    if (scalePickerEl) {
      scalePickerEl.value = activeScale;
      Array.prototype.forEach.call(scalePickerEl.options, function (opt) {
        const s = opt.value;
        opt.disabled = !!(webglFailed && (s === 'milkyway' || s === 'sector'));
      });
    }

    if (projToggleBtn) {
      projToggleBtn.setAttribute('aria-pressed', projection === 'compressed' ? 'true' : 'false');
      projToggleBtn.textContent = projection === 'compressed' ? 'compressed (sqrt)' : 'compressed';
    }

    if (topDownBtn) topDownBtn.setAttribute('aria-pressed', topDown ? 'true' : 'false');
    if (mwTopDownBtn) mwTopDownBtn.setAttribute('aria-pressed', topDown ? 'true' : 'false');
    if (mwGridBtn) mwGridBtn.setAttribute('aria-pressed', mwGrid ? 'true' : 'false');
    if (yakeLabelsBtn) {
      yakeLabelsBtn.setAttribute('aria-pressed', yakeLabelsOn ? 'true' : 'false');
      yakeLabelsBtn.hidden = webglFailed;
    }
    if (exitYaKeBtn) {
      const returnLabel = (webglFailed || yakeReturnScale === 'subway') ? 'Subway' : 'Sector';
      exitYaKeBtn.setAttribute('aria-label', 'Exit Ya Ke and return to ' + returnLabel + ' map');
      exitYaKeBtn.title = 'Exit Ya Ke \u00b7 Return to ' + returnLabel;
    }

    if (sectorControlsEl) sectorControlsEl.hidden = activeScale !== 'sector' || webglFailed;
    if (mwControlsEl) mwControlsEl.hidden = activeScale !== 'milkyway' || webglFailed;
    if (yakeControlsEl) yakeControlsEl.hidden = activeScale !== 'yake';

    const zoomInBtn = vp.querySelector('[data-map-action="in"]');
    const zoomOutBtn = vp.querySelector('[data-map-action="out"]');
    const fitBtn = vp.querySelector('[data-map-action="fit"]');
    const hideCameraActions = webglFailed && activeScale === 'yake';
    if (zoomInBtn) zoomInBtn.hidden = hideCameraActions;
    if (zoomOutBtn) zoomOutBtn.hidden = hideCameraActions;
    if (fitBtn) fitBtn.hidden = false;

    vp.classList.toggle('is-yake-mode', activeScale === 'yake');
    vp.classList.toggle('is-subway-mode', activeScale === 'subway');
    vp.classList.toggle('is-milkyway-mode', activeScale === 'milkyway');
    vp.classList.toggle('is-sector-mode', activeScale === 'sector');

    if (activeScale === 'milkyway') {
      viewTitleEl.textContent = 'Milky Way \u00b7 104 kLY Barred Spiral';
      legendEl.hidden = true;
      hintEl.textContent = 'DRAG ORBIT \u00b7 SCROLL IN TO ORION SPUR \u00b7 TAP BEACON';
    } else if (activeScale === 'sector') {
      viewTitleEl.textContent = projection === 'linear'
        ? 'Inhabited space \u00b7 2370 SolUT \u00b7 Linear LY'
        : 'Inhabited space \u00b7 2370 SolUT \u00b7 Compressed';
      legendEl.hidden = false;
      hintEl.textContent = 'DRAG ORBIT \u00b7 SCROLL ZOOM \u00b7 TAP INSPECT \u00b7 2\u00d7 YA KE';
    } else if (activeScale === 'subway') {
      viewTitleEl.textContent = 'K-Tube Subway \u00b7 Proper Time';
      legendEl.hidden = true;
      hintEl.textContent = 'DRAG PAN \u00b7 SCROLL ZOOM \u00b7 TAP STATION \u00b7 2\u00d7 YA KE';
    } else if (activeScale === 'yake') {
      const cfg = YAKE ? YAKE.views[yakeSubView] : null;
      viewTitleEl.textContent = yakeSubView === 'system' ? 'Ya Ke \u00b7 System Overview' : (cfg ? cfg.title : 'Ya Ke');
      legendEl.hidden = true;
      hintEl.textContent = webglFailed
        ? 'SELECT A DESTINATION TO INSPECT'
        : 'DRAG ORBIT \u00b7 SCROLL ZOOM \u00b7 TAP INSPECT \u00b7 ESC SECTOR';
    }

    if (win()) win().refresh();
  }

  function syncPaneViewportOffset() {
    let paneW = 0;
    if (global.innerWidth > 600 && vp) {
      const openPane = Array.prototype.find.call(vp.querySelectorAll('[data-map-pane]'), function (p) { return !p.hidden; });
      if (openPane) {
        const r = openPane.getBoundingClientRect();
        if (r.width > 0 && r.width < vp.clientWidth * 0.7) paneW = Math.round(r.width + 10);
      }
    }
    if (galaxyScene) galaxyScene.setPaneOffset(paneW);
    if (subway && subway.setRightInset) subway.setRightInset(paneW);
  }

  // ------------------------------------------------------------------
  // Scale Switching (Milky Way / Sector / Ya Ke / Subway)
  // ------------------------------------------------------------------
  function setScale(nextScale, opts) {
    const options = opts || {};
    if (webglFailed && (nextScale === 'milkyway' || nextScale === 'sector')) {
      nextScale = 'subway';
    }
    if (nextScale === activeScale && !options.force) return;

    const prevScale = activeScale;
    activeScale = nextScale;

    if (prevScale === 'yake' && nextScale !== 'yake') {
      teardownYaKe();
    }

    if (nextScale === 'subway') {
      if (galaxyScene) galaxyScene.setActive(false);
      if (subway) subway.setActive(true);
      if (yakeMoonFrame) yakeMoonFrame.hidden = true;
      vp.classList.remove('moon-window');
      vp.style.setProperty('--hud-top', '0px');
    } else if (nextScale === 'yake') {
      yakeReturnScale = (prevScale === 'subway' || webglFailed) ? 'subway' : 'sector';
      if (galaxyScene) galaxyScene.setActive(false);
      if (subway) subway.setActive(false);
      mountYaKe(options.yakeView || 'system', options.yakeWorld || null);
    } else {
      // 'sector' or 'milkyway'
      if (subway) subway.setActive(false);
      if (yakeMoonFrame) yakeMoonFrame.hidden = true;
      vp.classList.remove('moon-window');
      vp.style.setProperty('--hud-top', '0px');
      if (galaxyScene) {
        galaxyScene.setActive(true);
        if (!options.fromSceneCallback) {
          if (options.fromYaKe && nextScale === 'sector') {
            galaxyScene.restoreFromYaKe();
          } else {
            galaxyScene.transitionTo(nextScale, options.focusStar || null, options);
          }
        }
      }
    }

    syncHud();
    renderCatalog();
    renderRoutePanel();
    writeHash();
  }

  // ------------------------------------------------------------------
  // Inline Ya Ke Lifecycle & Controls
  // ------------------------------------------------------------------
  function fitYaKeMoonFrame() {
    if (!yakeMoonFrame || yakeMoonFrame.hidden) {
      vp.style.setProperty('--hud-top', '0px');
    } else {
      const tb = yakeMoonFrame.querySelector('.window-toolbar');
      const head = tb ? tb.getBoundingClientRect().bottom - vp.getBoundingClientRect().top : 0;
      vp.style.setProperty('--hud-top', Math.max(0, Math.round(head)) + 'px');
    }
    if (win()) win().refresh();
  }

  function removeYaKeSpinner() {
    if (yakeSpinner) { yakeSpinner.remove(); yakeSpinner = null; }
  }

  function buildYaKeFallback() {
    if (yakeFallbackEl) { yakeFallbackEl.remove(); yakeFallbackEl = null; }
    if (!YAKE) return;
    const cfg = YAKE.views[yakeSubView] || YAKE.views.system;
    const ids = Array.from(yakeMembers(cfg)).filter(function (id) { return id !== 'yake'; });
    const wrap = document.createElement('div');
    wrap.className = 'fallback-chart';
    wrap.innerHTML =
      '<p class="fallback-notice">3D is unavailable in this browser. Select a destination in Ya Ke.</p>' +
      '<svg viewBox="0 0 380 ' + (ids.length * 64 + 48) + '" role="group" aria-label="' + esc(cfg.title) + '">' +
      '<path class="orbit" d="M 35 32 V ' + (ids.length * 64) + '"/>' +
      ids.map(function (id, i) {
        const w = YAKE_WORLDS.get(id);
        const loc = w.au ? w.au + ' AU' : (w.km ? w.km.toLocaleString('en-US') + ' km' : w.kind);
        return '<g class="atlas-node" data-yake-world="' + esc(id) + '" role="button" tabindex="0" aria-label="' + esc(w.name) + '" aria-pressed="' + (yakeSelected === id) + '" transform="translate(35,' + (i * 64 + 40) + ')" style="--body-color:' + w.color + '">' +
          '<circle class="hit" r="28"/><circle class="node-ring" r="14"/><circle class="node-core" r="7"/>' +
          '<text class="node-name" x="26" y="-2">' + esc(w.mapLabel || w.name) + '</text>' +
          '<text class="node-meta" x="26" y="17">' + esc(loc) + '</text></g>';
      }).join('') + '</svg>';
    vp.insertBefore(wrap, vp.firstChild);
    yakeFallbackEl = wrap;
  }

  function setYaKeView(name, worldId) {
    if (name !== 'system' && YAKE_MOON_VIEWS.indexOf(name) < 0) name = 'system';
    yakeSubView = name;
    yakeSelected = worldId || null;
    yakeRegion = null;

    if (yakeScene) yakeScene.setView(yakeSubView, yakeSelected);
    else if (webglFailed) buildYaKeFallback();

    const cfg = YAKE && YAKE.views ? YAKE.views[yakeSubView] : null;
    if (!cfg) {
      if (yakeMoonFrame) yakeMoonFrame.hidden = true;
      vp.classList.remove('moon-window');
      syncHud();
      return;
    }
    vp.classList.toggle('moon-window', yakeSubView !== 'system');
    if (yakeMoonFrame) {
      yakeMoonFrame.hidden = yakeSubView === 'system';
      if (yakeMoonTitle) yakeMoonTitle.textContent = cfg.title;
      if (yakeMoonClose) {
        const lbl = 'Close ' + cfg.title + ' and return to Ya Ke overview';
        yakeMoonClose.setAttribute('aria-label', lbl);
        yakeMoonClose.title = lbl;
      }
    }
    fitYaKeMoonFrame();
    syncHud();
    if (yakeSelected) selectYaKeWorld(yakeSelected, true);
    else if (win()) win().closePane(inspectorPane, { silent: true });
    renderCatalog();
    writeHash();
  }

  function mountYaKe(subView, worldId) {
    yakeSubView = subView || 'system';
    yakeSelected = worldId || null;
    yakeRegion = null;
    yakeLabelsOn = true;

    if (webglFailed || !global.YakeScene) {
      buildYaKeFallback();
      setYaKeView(yakeSubView, yakeSelected);
      return;
    }

    removeYaKeSpinner();
    yakeSpinner = document.createElement('div');
    yakeSpinner.className = 'scene-loading';
    vp.appendChild(yakeSpinner);

    requestAnimationFrame(function () {
      if (activeScale !== 'yake') { removeYaKeSpinner(); return; }
      try {
        yakeScene = global.YakeScene.create(
          vp,
          function (id) {
            if (id) selectYaKeWorld(id);
            else if (win() && win().isOpen(inspectorPane)) win().closePane(inspectorPane);
          },
          function () {
            webglFailed = true;
            if (yakeScene) { yakeScene.destroy(); yakeScene = null; }
            removeYaKeSpinner();
            buildYaKeFallback();
            syncHud();
          },
          function (id) {
            selectYaKeWorld(id);
            if (yakeScene) { yakeScene.select(id); yakeScene.focus(true); }
          }
        );
        setYaKeView(yakeSubView, yakeSelected);
        const painted = yakeScene ? Promise.race([yakeScene.painted(), new Promise(function (r) { setTimeout(r, 15000); })]) : Promise.resolve();
        painted.then(function () {
          removeYaKeSpinner();
          if (!yakeScene || activeScale !== 'yake') return;
          const ids = new Set(['pani-clouds']);
          YAKE_MOON_VIEWS.forEach(function (name) {
            const v = YAKE.views[name];
            if (!v.cluster) ids.add(v.parent);
            v.nodes.forEach(function (n) { ids.add(n[0]); });
            (v.locals || []).forEach(function (n) { if (!YAKE_WORLDS.get(n[0])?.mapLabel && n[0] !== 'marassa') ids.add(n[0]); });
          });
          (global.requestIdleCallback || function (f) { setTimeout(f, 200); })(function () {
            if (yakeScene) yakeScene.prefetch(Array.from(ids));
          });
        });
      } catch (err) {
        removeYaKeSpinner();
        buildYaKeFallback();
      }
    });
  }

  function teardownYaKe() {
    removeYaKeSpinner();
    if (yakeFallbackEl) { yakeFallbackEl.remove(); yakeFallbackEl = null; }
    if (yakeScene) { yakeScene.destroy(); yakeScene = null; }
    if (yakeMoonFrame) yakeMoonFrame.hidden = true;
    vp.classList.remove('moon-window');
    vp.style.setProperty('--hud-top', '0px');
    if (win() && win().isOpen(inspectorPane)) win().closePane(inspectorPane, { silent: true });
  }

  function exitYaKe() {
    const dest = (webglFailed || yakeReturnScale === 'subway') ? 'subway' : 'sector';
    setScale(dest, dest === 'sector' ? { focusStar: 'Ya Ke', fromYaKe: true } : {});
    announce(dest === 'subway' ? 'Returned to Subway map.' : 'Returned to Sector map.');
  }

  function selectYaKeWorld(id, skipViewJump) {
    yakeRegion = null;
    const cfg = YAKE.views[yakeSubView];
    const plotted = yakeMembers(cfg);
    if (!skipViewJump && id !== 'yake' && !plotted.has(id)) {
      const destView = ['system'].concat(YAKE_MOON_VIEWS).find(function (name) {
        return yakeMembers(YAKE.views[name]).has(id);
      });
      if (destView) setYaKeView(destView, id);
      return;
    }
    yakeSelected = id;
    if (yakeScene) yakeScene.select(id);
    if (yakeFallbackEl) {
      yakeFallbackEl.querySelectorAll('[data-yake-world]').forEach(function (el) {
        el.setAttribute('aria-pressed', el.dataset.yakeWorld === id ? 'true' : 'false');
      });
    }
    renderYaKeInspector();
    writeHash();
    const w = YAKE_WORLDS.get(id);
    if (w) announce(w.name + ' selected.');
  }

  function renderYaKeInspector() {
    if (!yakeSelected) {
      if (win()) win().closePane(inspectorPane, { silent: true });
      return;
    }
    const w = YAKE_WORLDS.get(yakeSelected);
    if (!w) return;
    const continent = yakeSelected === 'celosia' && yakeRegion ? YAKE.continents[yakeRegion] : null;
    const detail = continent ? continent.detail : YAKE.cardDetails[w.id];

    inspectorTitle.textContent = continent ? continent.name : w.name;

    let actions = '';
    if (yakeScene && yakeScene.hasBody(yakeSelected)) {
      actions += '<button class="acidburn-button" type="button" data-yake-action="focus">focus world</button>';
    }
    if (yakeSelected === 'celosia' && yakeScene) {
      ['fusang', 'mu', 'diyu'].forEach(function (reg) {
        actions += '<button class="acidburn-button" type="button" data-yake-surface="' + reg + '" aria-pressed="' + (yakeRegion === reg) + '">' + YAKE.continents[reg].name + '</button>';
      });
    }
    if (yakeSelected === 'marassa' || w.parent === 'marassa') {
      ['buka', 'chawkee'].forEach(function (id) {
        actions += '<button class="acidburn-button" type="button" data-yake-select="' + id + '" aria-pressed="' + (yakeSelected === id) + '">' + id + '</button>';
      });
    }
    if (YAKE_MOON_VIEWS.indexOf(yakeSelected) >= 0 && yakeSubView !== yakeSelected) {
      actions += '<button class="acidburn-button is-primary-action" type="button" data-yake-open-view="' + yakeSelected + '">' + (yakeSelected === 'five' ? 'explore islands' : 'explore moons') + '</button>';
    }

    const statsRows = (!continent && w.stats)
      ? YAKE.summaryStats(w).filter(function (row) { return !(w.id === 'yake' && row[0] === 'Catalog identity'); })
      : [];
    const statsHtml = statsRows.length
      ? '<dl class="card-stats">' + statsRows.map(function (r) {
          return '<div><dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd></div>';
        }).join('') + '</dl>'
      : '';

    inspectorBody.innerHTML =
      '<p class="post-date">' + esc(continent ? 'Celosia · continent' : w.kind) + '</p>' +
      (actions ? '<div class="world-actions" role="group" aria-label="' + esc(w.name) + ' actions">' + actions + '</div>' : '') +
      '<p class="card-intro">' + prose(continent ? continent.intro : w.intro) + '</p>' +
      (detail ? '<p class="card-detail">' + prose(detail) + '</p>' : '') +
      statsHtml;
    inspectorBody.scrollTop = 0;
    if (win()) win().openPane(inspectorPane);
  }

  // ------------------------------------------------------------------
  // Star / Landmark Inspector (Milky Way, Sector, Subway)
  // ------------------------------------------------------------------
  function selectStar(id, opts) {
    const options = opts || {};
    if (!id) {
      selectedStar = null;
      if (galaxyScene) galaxyScene.setSelectedStar(null);
      if (subway) subway.setSelectedStar(null);
      if (win()) win().closePane(inspectorPane, { silent: true });
      return;
    }

    // Clicking while Route Planner is open appends directly to route (confirmed workflow)
    if (options.fromMap && win() && win().isOpen(routePane) && GD.STATIONS[id]) {
      addStationToRoute(id);
      return;
    }

    selectedStar = id;
    if (galaxyScene) galaxyScene.setSelectedStar(id);
    if (subway) subway.setSelectedStar(id);

    renderStarInspector(id);
    renderCatalog();
    writeHash();
  }

  function renderStarInspector(id) {
    if (String(id).indexOf('mw:') === 0) {
      const lm = GD.MILKY_WAY.landmarks.find(function (l) { return l.id === id; });
      if (!lm) return;
      inspectorTitle.textContent = lm.name;
      const isOrion = lm.id === 'mw:orion-spur';
      inspectorBody.innerHTML =
        '<p class="post-date">' + esc(lm.kind) + '</p>' +
        '<div class="world-actions">' +
        (isOrion
          ? '<button class="acidburn-button is-primary-action" type="button" data-app-action="zoom-to-sector">zoom into sector</button>'
          : '<button class="acidburn-button" type="button" data-app-action="fit-mw">fit milky way</button>') +
        '</div>' +
        '<p class="card-intro">' + esc(lm.note) + '</p>';
      inspectorBody.scrollTop = 0;
      if (win()) win().openPane(inspectorPane);
      return;
    }

    const st = GD.STATIONS[id];
    if (!st) return;
    const dName = GD.displayName(id);
    const inRoute = plannedRoute.indexOf(id) >= 0;
    const neighbors = GD.getNeighbors(id);
    const fastest = GD.SUBWAY_PROPER_TIMES[id];

    inspectorTitle.textContent = dName;

    let actions = '';
    if (st.hasAtlas) {
      actions += '<button class="acidburn-button is-primary-action" type="button" data-app-action="enter-yake">enter ya ke \u25c8</button>';
    }
    if (activeScale !== 'subway' && !webglFailed) {
      actions += '<button class="acidburn-button" type="button" data-app-action="focus-star">focus star</button>';
    }
    actions += '<button class="acidburn-button" type="button" data-app-action="add-route">' + (inRoute ? 'add stop (' + plannedRoute.length + ')' : 'add to route') + '</button>';

    const linksHtml = neighbors.map(function (nb) {
      const nSt = GD.STATIONS[nb.to];
      const fdrStr = nb.fdr != null ? (nb.fdr + 'h FDR' + (nb.fdrEstimated ? ' est.' : '')) : 'FDR n/a';
      return '<button type="button" class="neighbor-chip" data-inspect-star="' + esc(nb.to) + '">' +
        '<span class="neighbor-lead">' +
          '<span class="neighbor-swatch faction-' + nb.type + '" aria-hidden="true"></span>' +
          '<span class="neighbor-name">' + esc(GD.displayName(nb.to)) + (nSt.hasAtlas ? ' \u25c8' : '') + '</span>' +
        '</span>' +
        '<span class="neighbor-meta">' + nb.proper.toFixed(1) + 'd · ' + fdrStr + '</span>' +
        '</button>';
    }).join('');

    inspectorBody.innerHTML =
      '<p class="post-date">' + esc(st.real) + ' · ' + esc(st.spec) + '</p>' +
      '<div class="world-actions" role="group" aria-label="' + esc(dName) + ' actions">' + actions + '</div>' +
      '<dl class="card-stats">' +
        '<div><dt>Distance from Sol</dt><dd>' + (st.dist === 0 ? '0 LY (Origin)' : st.dist + ' LY') + '</dd></div>' +
        '<div><dt>Population</dt><dd>' + esc(GD.fmtPop(st.pop)) + '</dd></div>' +
        '<div><dt>Fastest from Sol</dt><dd>' + fastest.toFixed(1) + ' days</dd></div>' +
        '<div><dt>Affiliation</dt><dd><span class="faction-tag faction-' + st.faction.toLowerCase() + '">' + esc(st.faction) + '</span> ' + esc(GD.FACTION_NAMES[st.faction] || '') + '</dd></div>' +
      '</dl>' +
      '<div class="inspector-section-label">K-TUBE LINKS (' + neighbors.length + ')</div>' +
      '<div class="neighbor-list">' + linksHtml + '</div>';

    inspectorBody.scrollTop = 0;
    if (win()) win().openPane(inspectorPane);
    announce(dName + ' selected.');
  }

  // ------------------------------------------------------------------
  // Route Planner (Canonical EXU K-Tube Network)
  // ------------------------------------------------------------------
  function buildRouteControls() {
    if (document.getElementById('route-priority')) return;
    const controls = document.createElement('div');
    controls.id = 'route-priority';
    controls.className = 'route-priority';
    controls.innerHTML =
      '<div class="route-priority-heading">OPTIMIZE ROUTE</div>' +
      '<div class="route-priority-options" role="group" aria-label="Route optimization priority">' +
        '<button class="acidburn-button route-priority-btn" type="button" data-routing-mode="fastest" aria-pressed="false">' +
          '<span class="route-priority-name">FASTEST</span><span class="route-priority-detail">proper time</span></button>' +
        '<button class="acidburn-button route-priority-btn" type="button" data-routing-mode="transfers" aria-pressed="false">' +
          '<span class="route-priority-name">FEWEST TRANSFERS</span><span class="route-priority-detail">number of jumps</span></button>' +
        '<button class="acidburn-button route-priority-btn" type="button" data-routing-mode="burn" aria-pressed="false">' +
          '<span class="route-priority-name">LOWEST BURN</span><span class="route-priority-detail">FDR hours</span></button>' +
      '</div>' +
      '<div id="route-priority-note" class="route-priority-note" aria-live="polite"></div>';
    routePlannerBody.insertBefore(controls, routeContent);

    const actions = document.createElement('div');
    actions.className = 'route-actions';
    actions.innerHTML =
      '<button class="acidburn-button" type="button" id="route-toggle-subway">subway view</button>' +
      '<button class="acidburn-button" type="button" id="route-clear">clear route</button>';
    routePlannerBody.appendChild(actions);

    controls.querySelectorAll('.route-priority-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setRoutingMode(btn.dataset.routingMode);
      });
    });
    actions.querySelector('#route-clear').addEventListener('click', clearRoute);
    actions.querySelector('#route-toggle-subway').addEventListener('click', function () {
      if (activeScale === 'subway') setScale(webglFailed ? 'subway' : 'sector');
      else setScale('subway');
    });

    syncRoutingControls();
  }

  function setRoutingMode(mode) {
    if (['fastest', 'transfers', 'burn'].indexOf(mode) < 0) return;
    routingMode = mode;
    safeStorageSet('transit-routing-mode', routingMode);
    syncRoutingControls();
    updateRouteDisplay();
  }

  function syncRoutingControls() {
    document.querySelectorAll('.route-priority-btn').forEach(function (btn) {
      const on = btn.dataset.routingMode === routingMode;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const note = document.getElementById('route-priority-note');
    if (note) {
      note.textContent = routingMode === 'fastest'
        ? 'MINIMIZES TOTAL PROPER TIME'
        : (routingMode === 'transfers' ? 'MINIMIZES JUMPS · FASTEST ROUTE WINS TIES' : 'MINIMIZES FDR BURN · INCLUDES ESTIMATES');
    }
  }

  function addStationToRoute(name) {
    if (!GD.STATIONS[name]) return;
    if (plannedRoute.length > 0 && plannedRoute[plannedRoute.length - 1] === name) {
      if (win()) win().openPane(routePane);
      return;
    }
    plannedRoute.push(name);
    updateRouteDisplay();
    if (win()) win().openPane(routePane);
  }

  function clearRoute() {
    plannedRoute = [];
    updateRouteDisplay();
  }

  function updateRouteDisplay() {
    if (galaxyScene) galaxyScene.setPlannedRoute(plannedRoute);
    if (subway) subway.setPlannedRoute(plannedRoute, routingMode);
    renderRoutePanel();
  }

  function renderRoutePanel() {
    const badge = document.querySelector('.route-button-label');
    if (badge) badge.textContent = plannedRoute.length ? 'route · ' + plannedRoute.length : 'route';
    const clearBtn = document.getElementById('route-clear');
    if (clearBtn) clearBtn.hidden = plannedRoute.length === 0;
    const toggleBtn = document.getElementById('route-toggle-subway');
    if (toggleBtn) {
      toggleBtn.hidden = webglFailed;
      toggleBtn.textContent = activeScale === 'subway' ? '3D sector' : 'subway view';
    }

    if (plannedRoute.length === 0) {
      routeContent.innerHTML =
        '<div class="empty-state">' +
          '<div class="empty-state-icon">\u2727</div>' +
          '<div class="empty-state-text">Tap stars or stations with this planner open (or press “add to route”) to plot a K-Tube itinerary.</div>' +
        '</div>';
      return;
    }

    let html = '<div class="route-display">';
    plannedRoute.forEach(function (station, idx) {
      html += '<button type="button" class="route-stop" data-inspect-star="' + esc(station) + '">' +
        '<span class="stop-number">' + (idx + 1) + '</span>' +
        '<span class="stop-name">' + esc(GD.displayName(station)) + '</span>' +
        '</button>';
      if (idx < plannedRoute.length - 1) html += '<div class="stop-arrow">\u2192</div>';
    });
    html += '</div>';

    if (plannedRoute.indexOf('Ya Ke') >= 0) {
      html += '<div class="route-yake-shortcut"><button type="button" class="acidburn-button" data-app-action="enter-yake">inspect Ya Ke system \u25c8</button></div>';
    }

    if (plannedRoute.length > 1) {
      const hops = GD.plannedHops(plannedRoute, routingMode);
      let totalProper = 0;
      let totalTau = 0;
      let totalFdr = 0;
      let allFdrKnown = true;
      let hasFdrEstimate = false;
      const legs = [];

      hops.forEach(function (hop) {
        if (!hop || hop.noRoute) { legs.push(hop || { noRoute: true }); return; }
        const r = GD.findRoute(hop.from, hop.to);
        if (r) {
          totalProper += r.proper;
          totalTau += r.tau || 0;
          if (r.fdr == null) allFdrKnown = false;
          else { totalFdr += r.fdr; if (r.fdrEstimated) hasFdrEstimate = true; }
          legs.push(Object.assign({}, r, { from: hop.from, to: hop.to }));
        } else {
          legs.push({ from: hop.from, to: hop.to, noRoute: true });
        }
      });

      const hasGap = legs.some(function (l) { return l.noRoute; });
      if (hasGap) {
        html += '<div class="route-warning">' +
          (routingMode === 'burn' ? 'NO FULLY COSTED ROUTE · ONE OR MORE REQUIRED LEGS HAVE NO FDR BURN DATA' : 'NO COMPLETE ROUTE AVAILABLE') +
          '</div>';
      } else {
        html += '<div class="totals-section">' +
          '<div class="total-box"><div class="total-label">Total Proper Time</div><div class="total-value">' + totalProper.toFixed(1) + '<span class="total-unit">days</span></div></div>' +
          (totalTau > 0 ? '<div class="total-box"><div class="total-label">Total Tau Time</div><div class="total-value">' + totalTau.toFixed(1) + '<span class="total-unit">hours</span></div></div>' : '') +
          '<div class="total-box"><div class="total-label">Total FDR Burn' + (hasFdrEstimate ? ' (estimated)' : '') + '</div>' +
          (allFdrKnown
            ? '<div class="total-value">' + totalFdr.toFixed(1) + '<span class="total-unit">hours</span></div>'
            : '<div class="total-value total-unknown">UNKNOWN</div>') +
          '</div></div>';
      }

      html += '<div class="leg-details"><h3>ROUTE SEGMENTS</h3>';
      legs.forEach(function (leg, idx) {
        const fromName = esc(GD.displayName(leg.from));
        const toName = esc(GD.displayName(leg.to));
        const stepBadge = '<span class="leg-index">' + String(idx + 1).padStart(2, '0') + '</span>';
        if (leg.noRoute) {
          html += '<div class="leg-item is-gap"><div class="leg-route">' + stepBadge + '<span>' + fromName + ' \u2192 ' + toName + '</span></div>' +
            '<div class="leg-times is-gap-note">' + (leg.reason === 'missing-burn-data' ? 'No route with complete FDR burn data' : 'No route available') + '</div></div>';
        } else {
          html += '<div class="leg-item"><div class="leg-route">' + stepBadge + '<span>' + fromName + ' \u2192 ' + toName + '</span></div><div class="leg-times">' +
            '<div class="leg-time"><span class="leg-time-label">Proper:</span><span class="leg-time-value">' + leg.proper.toFixed(1) + 'd</span></div>' +
            (leg.tau ? '<div class="leg-time"><span class="leg-time-label">Tau:</span><span class="leg-time-value">' + leg.tau.toFixed(1) + 'h</span></div>' : '') +
            (leg.fdr ? '<div class="leg-time"><span class="leg-time-label">FDR' + (leg.fdrEstimated ? ' (est.)' : '') + ':</span><span class="leg-time-value">' + leg.fdr.toFixed(1) + 'h</span></div>' : '') +
            '</div></div>';
        }
      });
      html += '</div>';
    }

    routeContent.innerHTML = html;
  }

  // ------------------------------------------------------------------
  // Searchable Catalog Pane (adapts cleanly between Galaxy & Ya Ke)
  // ------------------------------------------------------------------
  function renderCatalog() {
    if (!catalogListEl || !catalogFiltersEl) return;
    const q = catalogQuery.trim().toLowerCase();

    if (activeScale === 'yake' && YAKE) {
      catalogTitle.textContent = 'YA KE CATALOG';
      catalogFiltersEl.innerHTML = ['ALL', 'SYSTEM', 'MOONS'].map(function (g) {
        return '<button type="button" class="acidburn-button" data-yake-group="' + g + '" aria-pressed="' + (catalogYakeGroup === g) + '">' + g.toLowerCase() + '</button>';
      }).join('');

      const rows = YAKE.worlds.filter(function (w) {
        if (w.hidden) return false;
        if (catalogYakeGroup === 'SYSTEM' && w.parent && w.parent !== 'yake') return false;
        if (catalogYakeGroup === 'MOONS' && (!w.parent || w.parent === 'yake')) return false;
        if (!q) return true;
        return (w.name + ' ' + w.kind + ' ' + (w.intro || '')).toLowerCase().indexOf(q) >= 0;
      });

      catalogListEl.innerHTML = rows.length ? rows.map(function (w) {
        const loc = w.au ? w.au + ' AU' : (w.km ? w.km.toLocaleString('en-US') + ' km' : (w.parent === 'five' ? 'Five Islands' : 'Primary'));
        return '<button type="button" class="catalog-row" data-catalog-yake="' + esc(w.id) + '" aria-pressed="' + (yakeSelected === w.id) + '">' +
          '<span class="catalog-dot" style="background:' + esc(w.color || '#edc575') + '"></span>' +
          '<span class="catalog-main"><strong>' + esc(w.mapLabel || w.name) + '</strong><span>' + esc(w.kind) + '</span></span>' +
          '<span class="catalog-dist">' + esc(loc) + '</span>' +
        '</button>';
      }).join('') : '<p class="catalog-empty">No matching worlds.</p>';
      return;
    }

    catalogTitle.textContent = 'EXU SYSTEMS (18)';
    catalogFiltersEl.innerHTML = ['ALL', 'UPLB', 'SWI', 'HW'].map(function (f) {
      return '<button type="button" class="acidburn-button" data-cat-faction="' + f + '" aria-pressed="' + (catalogFaction === f) + '">' + f.toLowerCase() + '</button>';
    }).join('');

    const names = Object.keys(GD.STATIONS).filter(function (name) {
      const st = GD.STATIONS[name];
      if (catalogFaction !== 'ALL' && st.faction !== catalogFaction) return false;
      if (!q) return true;
      return (name + ' ' + GD.displayName(name) + ' ' + st.real + ' ' + st.spec + ' ' + st.faction).toLowerCase().indexOf(q) >= 0;
    }).sort(function (a, b) {
      return GD.STATIONS[a].dist - GD.STATIONS[b].dist;
    });

    catalogListEl.innerHTML = names.length ? names.map(function (name) {
      const st = GD.STATIONS[name];
      const dotCol = GD.SPEC_HEX[st.spec] || '#9db4ff';
      return '<button type="button" class="catalog-row" data-catalog-star="' + esc(name) + '" aria-pressed="' + (selectedStar === name) + '">' +
        '<span class="catalog-dot" style="background:' + dotCol + '"></span>' +
        '<span class="catalog-main"><strong>' + esc(GD.displayName(name)) + (st.hasAtlas ? ' \u25c8' : '') + '</strong><span>' + esc(st.real) + ' · ' + esc(st.faction) + '</span></span>' +
        '<span class="catalog-dist">' + st.dist + ' LY</span>' +
      '</button>';
    }).join('') : '<p class="catalog-empty">No matching systems.</p>';
  }

  // ------------------------------------------------------------------
  // Hash Deep-Linking
  // ------------------------------------------------------------------
  function writeHash() {
    let h = '';
    if (activeScale === 'yake') {
      if (yakeSelected) h = '#yake=' + encodeURIComponent(yakeSelected);
      else if (yakeSubView !== 'system') h = '#yake=view=' + encodeURIComponent(yakeSubView);
      else h = '#yake';
    } else if (activeScale === 'milkyway') {
      h = '#milkyway';
    } else if (activeScale === 'subway') {
      h = '#subway';
    } else if (selectedStar && GD.STATIONS[selectedStar]) {
      h = '#star=' + encodeURIComponent(selectedStar);
    }
    try { history.replaceState(null, '', location.pathname + location.search + h); } catch (e) {}
  }

  function applyInitialHash() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (!h) return;
    if (h === 'milkyway') setScale('milkyway');
    else if (h === 'subway') setScale('subway');
    else if (h === 'yake') setScale('yake');
    else if (h.indexOf('yake=view=') === 0) setScale('yake', { yakeView: h.slice(10) });
    else if (h.indexOf('yake=') === 0) {
      const id = h.slice(5);
      const destView = ['system'].concat(YAKE_MOON_VIEWS).find(function (v) { return yakeMembers(YAKE.views[v]).has(id); }) || 'system';
      setScale('yake', { yakeView: destView, yakeWorld: id });
    } else if (h.indexOf('star=') === 0) {
      const name = h.slice(5);
      if (GD.STATIONS[name]) selectStar(name);
    }
  }

  // ------------------------------------------------------------------
  // Global Event Wiring
  // ------------------------------------------------------------------
  if (scalePickerEl) {
    scalePickerEl.addEventListener('change', function () {
      setScale(scalePickerEl.value);
    });
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest('.galaxy-shell')) return;

    const projToggle = e.target.closest('#btn-proj-toggle');
    if (projToggle) {
      projection = projection === 'linear' ? 'compressed' : 'linear';
      if (galaxyScene) galaxyScene.setProjection(projection);
      syncHud();
      return;
    }

    if (e.target.closest('#btn-topdown') || e.target.closest('#btn-mw-topdown')) {
      topDown = !topDown;
      if (galaxyScene) galaxyScene.setTopDown(topDown);
      syncHud();
      return;
    }

    if (e.target.closest('#btn-mw-grid')) {
      mwGrid = !mwGrid;
      if (galaxyScene) galaxyScene.setMilkyWayGrid(mwGrid);
      syncHud();
      return;
    }

    if (e.target.closest('[data-app-action="zoom-to-sector"]')) {
      setScale('sector');
      return;
    }

    if (e.target.closest('#btn-yake-labels')) {
      if (yakeScene) {
        yakeLabelsOn = yakeScene.toggleLabels();
        syncHud();
      }
      return;
    }

    const actionBtn = e.target.closest('[data-map-action]');
    if (actionBtn) {
      const act = actionBtn.dataset.mapAction;
      if (activeScale === 'subway' && subway) {
        if (act === 'fit') subway.fitView();
        else if (act === 'in') subway.zoomIn();
        else if (act === 'out') subway.zoomOut();
      } else if (activeScale === 'yake') {
        if (act === 'fit') {
          yakeSelected = null; yakeRegion = null;
          if (win()) win().closePane(inspectorPane, { silent: true });
          if (yakeScene) { yakeScene.select(null); yakeScene.home(); }
        } else if (yakeScene) {
          if (act === 'in') yakeScene.zoom(0.8);
          else if (act === 'out') yakeScene.zoom(1.25);
        }
      } else if (galaxyScene) {
        if (act === 'fit') { topDown = false; galaxyScene.fitCamera(); syncHud(); }
        else if (act === 'in') galaxyScene.zoomIn();
        else if (act === 'out') galaxyScene.zoomOut();
      }
      return;
    }

    const appAct = e.target.closest('[data-app-action]');
    if (appAct) {
      const kind = appAct.dataset.appAction;
      if (kind === 'enter-yake') { setScale('yake'); return; }
      if (kind === 'exit-yake') { exitYaKe(); return; }
      if (kind === 'focus-star' && selectedStar && galaxyScene) {
        if (win()) win().closePane(inspectorPane, { returnFocus: false });
        galaxyScene.focusStar(selectedStar, true);
        return;
      }
      if (kind === 'add-route' && selectedStar) { addStationToRoute(selectedStar); return; }
      if (kind === 'fit-mw' && galaxyScene) { galaxyScene.fitCamera(); return; }
    }

    const inspectNeighbor = e.target.closest('[data-inspect-star]');
    if (inspectNeighbor) {
      const targetName = inspectNeighbor.dataset.inspectStar;
      if (GD.STATIONS[targetName]) {
        selectStar(targetName);
        if (activeScale === 'sector' && galaxyScene) galaxyScene.focusStar(targetName, true);
      }
      return;
    }

    const catFactionBtn = e.target.closest('[data-cat-faction]');
    if (catFactionBtn) { catalogFaction = catFactionBtn.dataset.catFaction; renderCatalog(); return; }

    const yakeGroupBtn = e.target.closest('[data-yake-group]');
    if (yakeGroupBtn) { catalogYakeGroup = yakeGroupBtn.dataset.yakeGroup; renderCatalog(); return; }

    const catStarBtn = e.target.closest('[data-catalog-star]');
    if (catStarBtn) {
      const name = catStarBtn.dataset.catalogStar;
      if (activeScale === 'milkyway' && !webglFailed) setScale('sector', { focusStar: name });
      else if (activeScale === 'sector' && galaxyScene) galaxyScene.focusStar(name, true);
      selectStar(name);
      return;
    }

    const catYakeBtn = e.target.closest('[data-catalog-yake]');
    if (catYakeBtn) {
      selectYaKeWorld(catYakeBtn.dataset.catalogYake);
      if (yakeScene) yakeScene.focus(true);
      return;
    }

    // Ya Ke pane & moon controls
    const yakeSel = e.target.closest('[data-yake-select]');
    if (yakeSel) { selectYaKeWorld(yakeSel.dataset.yakeSelect); return; }

    const yakeOpenView = e.target.closest('[data-yake-open-view]');
    if (yakeOpenView) { setYaKeView(yakeOpenView.dataset.yakeOpenView); return; }

    if (e.target.closest('[data-yake-close-view]')) { setYaKeView('system'); return; }

    const yakeWorldEl = e.target.closest('[data-yake-world]');
    if (yakeWorldEl) { selectYaKeWorld(yakeWorldEl.dataset.yakeWorld); return; }

    const yakeAct = e.target.closest('[data-yake-action]');
    if (yakeAct && yakeAct.dataset.yakeAction === 'focus' && yakeScene) {
      if (win()) win().closePane(inspectorPane, { returnFocus: false });
      yakeScene.focus(true);
      return;
    }

    const yakeSurf = e.target.closest('[data-yake-surface]');
    if (yakeSurf && yakeScene) {
      yakeRegion = yakeSurf.dataset.yakeSurface;
      yakeScene.surface(yakeRegion);
      renderYaKeInspector();
      return;
    }
  });

  if (catalogSearch) {
    catalogSearch.addEventListener('input', function () {
      catalogQuery = catalogSearch.value;
      renderCatalog();
      if (galaxyScene && activeScale === 'sector') galaxyScene.setFilter(catalogQuery);
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || e.defaultPrevented || (win() && win().hasOpenPane())) return;
    if (activeScale === 'yake') {
      e.preventDefault();
      if (yakeSubView !== 'system') setYaKeView('system');
      else exitYaKe();
    }
  });

  document.addEventListener('mapwindow:layout', function () {
    syncPaneViewportOffset();
    if (galaxyScene && (activeScale === 'sector' || activeScale === 'milkyway')) galaxyScene.redraw();
    if (subway && activeScale === 'subway') subway.layoutSync();
    if (yakeScene && activeScale === 'yake') yakeScene.redraw();
  });

  global.addEventListener('resize', function () {
    if (activeScale === 'yake') fitYaKeMoonFrame();
  });

  // ------------------------------------------------------------------
  // Initialization (3D WebGL with automatic graceful 2D fallback)
  // ------------------------------------------------------------------
  function handleWebGLFailure() {
    if (webglFailed) return;
    webglFailed = true;
    if (galaxyScene) { galaxyScene.dispose(); galaxyScene = null; }
    galaxyLayer.hidden = true;
    if (!fallbackBanner) {
      fallbackBanner = document.createElement('div');
      fallbackBanner.className = 'webgl-fallback-banner';
      fallbackBanner.textContent = '3D WebGL unavailable · Subway K-Tube & Ya Ke 2D Atlas active';
      vp.appendChild(fallbackBanner);
    }
    setScale('subway', { force: true });
    syncHud();
  }

  function init() {
    buildRouteControls();
    updateRouteDisplay();

    subway = global.GalaxySubway.create(subwayLayer, {
      onStationClick: function (name) {
        addStationToRoute(name);
      },
      onStationDoubleClick: function (name) {
        if (name === 'Ya Ke') setScale('yake');
      }
    });

    try {
      galaxyScene = global.GalaxyScene.create(galaxyLayer, {
        getRoutingMode: function () { return routingMode; },
        onSelectStar: function (id) { selectStar(id, { fromMap: true }); },
        onClearSelection: function () { selectStar(null); },
        onDoubleSelectStar: function (id) {
          if (id === 'Ya Ke') setScale('yake');
          else if (GD.STATIONS[id]) { selectStar(id); galaxyScene.focusStar(id, true); }
        },
        onEnterSystem: function (id) {
          if (id === 'Ya Ke') setScale('yake');
        },
        onScaleChange: function (next) {
          activeScale = next;
          syncHud();
          renderCatalog();
          writeHash();
        },
        onTopDownChange: function (flag) {
          topDown = !!flag;
          syncHud();
        },
        onWebGLFailure: handleWebGLFailure
      });
    } catch (err) {
      handleWebGLFailure();
    }

    syncHud();
    renderCatalog();
    applyInitialHash();
    if (win()) win().refresh();
  }

  // Expose clean inspection API for tests & debugging
  global.GalaxyRemake = {
    getState: function () {
      return {
        scale: activeScale,
        projection: projection,
        topDown: topDown,
        mwGrid: mwGrid,
        webglFailed: webglFailed,
        selectedStar: selectedStar,
        plannedRoute: plannedRoute.slice(),
        routingMode: routingMode,
        yakeSubView: yakeSubView,
        yakeSelected: yakeSelected,
        scene: galaxyScene ? galaxyScene.getState() : null
      };
    },
    setScale: setScale,
    selectStar: selectStar,
    addStation: addStationToRoute,
    clearRoute: clearRoute,
    setRoutingMode: setRoutingMode,
    getResolvedHops: function () { return GD.plannedHops(plannedRoute, routingMode); }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(globalThis);
