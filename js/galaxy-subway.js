/**
 * Canonical K-Tube Proper-Time Subway Diagram Renderer (2D SVG).
 *
 * Preserves the exact canonical Subway layout, lane bands, cubic Bezier
 * connections, proper-time axis (0-100 days from Sol), portrait/desktop
 * responsiveness, pan/zoom/pinch, and route highlighting from js/transit-map.js.
 */
(function (global) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function create(host, callbacks) {
    const GD = global.GalaxyData;
    const cb = callbacks || {};

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.id = 'subway-svg';
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Inhabited space proper-time K-tube subway map');
    host.appendChild(svg);

    const world = document.createElementNS(SVG_NS, 'g');
    world.id = 'subway-world';
    svg.appendChild(world);

    let active = false;
    let subwayMobile = usePortraitSubway();
    let rightInsetPx = 0;
    let view = { x: 0, y: 0, k: 1, padTop: 0, user: false };
    let plannedRoute = [];
    let selectedStar = null;
    let routingMode = 'fastest';
    let routeCircles = {};
    let routeLines = {};
    let dragState = { pointers: new Map(), moved: 0, lastDist: 0, lastMid: null, active: false, captured: false };

    function usePortraitSubway() {
      return global.innerWidth <= 768 && global.innerHeight > global.innerWidth;
    }

    function subwayTimeX(days) {
      return 170 + (Math.min(days, GD.SUBWAY_MAX_DAYS) / GD.SUBWAY_MAX_DAYS) * 1280;
    }

    function subwayTimeY(days) {
      return 180 + (Math.min(days, GD.SUBWAY_MAX_DAYS) / GD.SUBWAY_MAX_DAYS) * 1130;
    }

    function posOf(name) {
      const track = GD.SUBWAY_TRACKS[name];
      const time = GD.SUBWAY_PROPER_TIMES[name];
      return subwayMobile
        ? { x: track.mobile, y: subwayTimeY(time) }
        : { x: subwayTimeX(time), y: track.desktop };
    }

    function labelOffsetOf(name) {
      const offset = subwayMobile
        ? GD.SUBWAY_TRACKS[name].mobileLabel
        : GD.SUBWAY_TRACKS[name].desktopLabel;
      return { x: offset[0], y: offset[1] };
    }

    function svgEl(tag, className) {
      const el = document.createElementNS(SVG_NS, tag);
      if (className) el.setAttribute('class', className);
      return el;
    }

    function drawGuide() {
      const guide = svgEl('g', 'subway-guide');
      guide.setAttribute('aria-hidden', 'true');

      const title = svgEl('text', 'subway-guide-title');
      const subtitle = svgEl('text', 'subway-guide-subtitle');
      title.textContent = 'PROPER-TIME NETWORK';
      subtitle.textContent = subwayMobile
        ? 'FASTEST KNOWN JOURNEY FROM SOL · DAYS ↓'
        : 'SHORTEST PROPER TIME FROM SOL · DAYS';

      if (subwayMobile) {
        title.setAttribute('x', 300);
        title.setAttribute('y', 82);
        title.setAttribute('text-anchor', 'middle');
        subtitle.setAttribute('x', 300);
        subtitle.setAttribute('y', 111);
        subtitle.setAttribute('text-anchor', 'middle');

        [
          { x: 70, width: 165, label: 'HOMEWORLDS', color: 'hw' },
          { x: 240, width: 150, label: 'UPLB', color: 'uplb' },
          { x: 395, width: 175, label: 'SWI', color: 'swi' }
        ].forEach(function (lane) {
          const band = svgEl('rect', 'subway-lane subway-lane-' + lane.color);
          band.setAttribute('x', lane.x);
          band.setAttribute('y', 150);
          band.setAttribute('width', lane.width);
          band.setAttribute('height', 1185);
          guide.appendChild(band);

          const label = svgEl('text', 'subway-lane-label subway-lane-label-' + lane.color);
          label.setAttribute('x', lane.x + lane.width / 2);
          label.setAttribute('y', 145);
          label.setAttribute('text-anchor', 'middle');
          label.textContent = lane.label;
          guide.appendChild(label);
        });

        for (let day = 0; day <= GD.SUBWAY_MAX_DAYS; day += 10) {
          const y = subwayTimeY(day);
          const tick = svgEl('line', 'subway-time-grid' + (day % 20 === 0 ? ' major' : ''));
          tick.setAttribute('x1', 56);
          tick.setAttribute('x2', 570);
          tick.setAttribute('y1', y);
          tick.setAttribute('y2', y);
          guide.appendChild(tick);

          const label = svgEl('text', 'subway-time-label');
          label.setAttribute('x', 48);
          label.setAttribute('y', y + 5);
          label.setAttribute('text-anchor', 'end');
          label.textContent = day;
          guide.appendChild(label);
        }
      } else {
        title.setAttribute('x', 1450);
        title.setAttribute('y', 92);
        title.setAttribute('text-anchor', 'end');
        subtitle.setAttribute('x', 1450);
        subtitle.setAttribute('y', 121);
        subtitle.setAttribute('text-anchor', 'end');

        [
          { y: 140, height: 275, label: 'HOMEWORLDS', color: 'hw' },
          { y: 420, height: 250, label: 'UPLB', color: 'uplb' },
          { y: 690, height: 185, label: 'SWI', color: 'swi' }
        ].forEach(function (lane) {
          const band = svgEl('rect', 'subway-lane subway-lane-' + lane.color);
          band.setAttribute('x', 145);
          band.setAttribute('y', lane.y);
          band.setAttribute('width', 1330);
          band.setAttribute('height', lane.height);
          guide.appendChild(band);

          const label = svgEl('text', 'subway-lane-label subway-lane-label-' + lane.color);
          label.setAttribute('x', 1460);
          label.setAttribute('y', lane.y + 23);
          label.setAttribute('text-anchor', 'end');
          label.textContent = lane.label;
          guide.appendChild(label);
        });

        for (let day = 0; day <= GD.SUBWAY_MAX_DAYS; day += 10) {
          const x = subwayTimeX(day);
          const tick = svgEl('line', 'subway-time-grid' + (day % 20 === 0 ? ' major' : ''));
          tick.setAttribute('x1', x);
          tick.setAttribute('x2', x);
          tick.setAttribute('y1', 140);
          tick.setAttribute('y2', 900);
          guide.appendChild(tick);

          const label = svgEl('text', 'subway-time-label');
          label.setAttribute('x', x);
          label.setAttribute('y', 930);
          label.setAttribute('text-anchor', 'middle');
          label.textContent = day;
          guide.appendChild(label);
        }

        const axis = svgEl('text', 'subway-axis-title');
        axis.setAttribute('x', 810);
        axis.setAttribute('y', 970);
        axis.setAttribute('text-anchor', 'middle');
        axis.textContent = 'SHORTEST PROPER TIME FROM SOL (DAYS)';
        guide.appendChild(axis);
      }

      guide.appendChild(title);
      guide.appendChild(subtitle);
      world.appendChild(guide);
    }

    function drawRoutes() {
      GD.ROUTES.forEach(function (route) {
        const a = posOf(route.from);
        const b = posOf(route.to);
        const el = document.createElementNS(SVG_NS, 'path');
        if (subwayMobile) {
          const midY = (a.y + b.y) / 2;
          el.setAttribute('d', 'M ' + a.x + ' ' + a.y + ' C ' + a.x + ' ' + midY + ', ' + b.x + ' ' + midY + ', ' + b.x + ' ' + b.y);
        } else {
          const midX = (a.x + b.x) / 2;
          el.setAttribute('d', 'M ' + a.x + ' ' + a.y + ' C ' + midX + ' ' + a.y + ', ' + midX + ' ' + b.y + ', ' + b.x + ' ' + b.y);
        }
        el.setAttribute('fill', 'none');
        el.classList.add('route-line', route.type + '-route');
        el.dataset.from = route.from;
        el.dataset.to = route.to;

        routeLines[route.from + '-' + route.to] = el;
        routeLines[route.to + '-' + route.from] = el;
        world.appendChild(el);
      });
    }

    function drawStations() {
      Object.keys(GD.STATIONS).forEach(function (name) {
        const data = GD.STATIONS[name];
        const pos = posOf(name);
        const labelOffset = labelOffsetOf(name);

        const g = document.createElementNS(SVG_NS, 'g');
        g.classList.add('station-group');
        g.dataset.station = name;
        g.setAttribute('role', 'button');
        g.setAttribute('tabindex', '0');
        g.setAttribute('aria-label', GD.displayName(name) + ', ' + GD.SUBWAY_PROPER_TIMES[name].toFixed(1) + ' days from Sol');

        const tooltip = document.createElementNS(SVG_NS, 'title');
        tooltip.textContent = GD.displayName(name) + ' — ' + GD.SUBWAY_PROPER_TIMES[name].toFixed(1) + ' days from Sol';

        const hitArea = document.createElementNS(SVG_NS, 'rect');
        hitArea.classList.add('station-hit-area');
        const hitPad = 30;
        const hitX = pos.x - hitPad + Math.min(0, labelOffset.x);
        const hitY = pos.y - hitPad + Math.min(0, labelOffset.y);
        hitArea.setAttribute('x', hitX);
        hitArea.setAttribute('y', hitY);
        hitArea.setAttribute('width', hitPad * 2 + Math.abs(labelOffset.x));
        hitArea.setAttribute('height', hitPad * 2 + Math.abs(labelOffset.y));

        const circle = document.createElementNS(SVG_NS, 'circle');
        circle.classList.add('station-circle', 'faction-' + data.faction.toLowerCase());
        const connectionCount = GD.ROUTES.filter(function (r) { return r.from === name || r.to === name; }).length;
        if (connectionCount > 2) circle.classList.add('transfer-station');
        if (name === 'Sol') circle.classList.add('sol-station');
        circle.setAttribute('cx', pos.x);
        circle.setAttribute('cy', pos.y);
        circle.setAttribute('r', name === 'Sol' ? 14 : (connectionCount > 2 ? 11 : 9));
        routeCircles[name] = circle;

        const labelX = pos.x + labelOffset.x;
        const labelY = pos.y + labelOffset.y;
        const anchor = labelOffset.x > 0 ? 'start' : (labelOffset.x < 0 ? 'end' : 'middle');
        const label = document.createElementNS(SVG_NS, 'text');
        label.classList.add('station-label');
        if (data.hasAtlas) label.classList.add('is-charted-svg');
        label.setAttribute('x', labelX);
        label.setAttribute('y', labelY);
        label.setAttribute('text-anchor', anchor);
        label.textContent = data.hasAtlas ? (GD.displayName(name) + ' \u25c8') : GD.displayName(name);

        g.appendChild(tooltip);
        g.appendChild(hitArea);
        g.appendChild(circle);
        g.appendChild(label);
        world.appendChild(g);

        g.addEventListener('click', function (e) {
          e.stopPropagation();
          if (dragState.moved > 8) return;
          if (cb.onStationClick) cb.onStationClick(name);
        });
        g.addEventListener('dblclick', function (e) {
          e.stopPropagation();
          if (cb.onStationDoubleClick) cb.onStationDoubleClick(name);
        });
        g.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (cb.onStationClick) cb.onStationClick(name);
        });
      });
    }

    function updateRouteStyles() {
      Object.keys(routeCircles).forEach(function (name) {
        const c = routeCircles[name];
        c.classList.remove('selected', 'in-route');
        if (plannedRoute.indexOf(name) !== -1) {
          if (name === plannedRoute[plannedRoute.length - 1]) c.classList.add('selected');
          else c.classList.add('in-route');
        } else if (selectedStar === name) {
          c.classList.add('selected');
        }
      });

      Object.keys(routeLines).forEach(function (k) {
        routeLines[k].classList.remove('active');
      });

      GD.plannedHops(plannedRoute, routingMode).forEach(function (hop) {
        if (!hop || hop.noRoute) return;
        const key = hop.from + '-' + hop.to;
        if (routeLines[key]) routeLines[key].classList.add('active');
      });
    }

    function buildDiagram() {
      subwayMobile = usePortraitSubway();
      svg.setAttribute('viewBox', subwayMobile ? '0 0 600 1450' : '0 0 1600 1000');
      world.innerHTML = '';
      routeCircles = {};
      routeLines = {};
      drawGuide();
      drawRoutes();
      drawStations();
      updateRouteStyles();
      fitView();
    }

    function clampView() {
      const rect = svg.getBoundingClientRect();
      const vb = svg.viewBox.baseVal;
      if (!rect.width || !rect.height || !vb || !vb.width) return;
      const s = Math.min(rect.width / vb.width, rect.height / vb.height);
      const visW = rect.width / s;
      const visH = rect.height / s;
      const left = vb.x - (visW - vb.width) / 2;
      const top = vb.y - (visH - vb.height) / 2;

      function axis(offset, k, start, size, visStart, visSize, lead, trail) {
        const lo = offset + k * start;
        const hi = offset + k * (start + size);
        if (hi - lo >= visSize) {
          if (lo > visStart + lead) offset -= lo - (visStart + lead);
          else if (hi < visStart + visSize - trail) offset += visStart + visSize - trail - hi;
        } else {
          if (lo < visStart) offset += visStart - lo;
          else if (hi > visStart + visSize) offset -= hi - (visStart + visSize);
        }
        return offset;
      }

      const vp = host.closest('.map-viewport');
      let sheet = 0;
      if (vp) {
        const openPane = Array.prototype.find.call(vp.querySelectorAll('[data-map-pane]'), function (p) { return !p.hidden; });
        if (openPane) {
          const pr = openPane.getBoundingClientRect();
          if (pr.width > rect.width * 0.8) sheet = (rect.bottom - pr.top + 6) / s;
        }
      }
      view.x = axis(view.x, view.k, vb.x, vb.width, left, visW, 0, rightInsetPx > 0 ? rightInsetPx / s : 0);
      view.y = axis(view.y, view.k, vb.y, vb.height, top, visH, view.padTop || 0, Math.max(0, sheet));
    }

    function applyView() {
      clampView();
      world.setAttribute('transform', 'translate(' + view.x + ' ' + view.y + ') scale(' + view.k + ')');
    }

    function fitView() {
      view = { x: 0, y: 0, k: 1, padTop: 0, user: false };
      const rect = svg.getBoundingClientRect();
      const vb = svg.viewBox.baseVal;
      const vp = host.closest('.map-viewport');
      if (rect.width && rect.height > rect.width && vb && vb.width) {
        const s = Math.min(rect.width / vb.width, rect.height / vb.height);
        const visibleW = rect.width / s;
        const visibleH = rect.height / s;
        const cx = vb.x + vb.width / 2;
        const cy = vb.y + vb.height / 2;
        if (visibleW > vb.width * 1.15) {
          view.k = Math.min(3, visibleW * 0.97 / vb.width);
          view.x = cx - cx * view.k;
          let reserve = 0;
          if (vp) {
            vp.querySelectorAll('.map-hud-tl, .map-hud-br').forEach(function (hud) {
              const r = hud.getBoundingClientRect();
              if (r.height && r.top < rect.top + rect.height / 2) reserve = Math.max(reserve, r.bottom - rect.top + 4);
            });
          }
          view.padTop = reserve / s;
          view.y = vb.y - vb.y * view.k + view.padTop;
        } else if (visibleH > vb.height * 1.15) {
          view.k = Math.min(3, visibleH * 0.9 / vb.height);
          view.x = cx - cx * view.k;
          view.y = cy - cy * view.k;
        }
      } else if (rect.width && rect.height && vb && vb.width) {
        const usableW = Math.max(180, rect.width - rightInsetPx);
        const s = Math.min(rect.width / vb.width, rect.height / vb.height);
        if (rightInsetPx > 0) {
          const targetScale = Math.min(rect.width, usableW * 1.04) / vb.width;
          view.k = clampK(targetScale * (vb.width * s < usableW ? 1 : usableW / (vb.width * s)));
          view.x = ((usableW * 0.5) - (rect.width * 0.5)) / s + (vb.x + vb.width * 0.5) * (1 - view.k);
          view.y = (vb.y + vb.height * 0.5) * (1 - view.k);
        } else if (vp) {
          const spare = (rect.width - vb.width * s) / 2;
          const hud = vp.querySelector('.map-hud-tl');
          if (hud && spare > 8) {
            const hr = hud.getBoundingClientRect();
            const need = hr.right - rect.left + 8 - spare;
            if ((hr.bottom - rect.top) / s > 130 && need > 0) view.x = Math.min(need, spare - 4) / s;
          }
        }
      }
      applyView();
    }

    function clampK(k) {
      return Math.min(3, Math.max(0.55, k));
    }

    function clientToSvg(clientX, clientY) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const ctm = svg.getScreenCTM();
      return ctm ? pt.matrixTransform(ctm.inverse()) : { x: 800, y: 500 };
    }

    function zoomBy(factor, cx, cy) {
      const k2 = Math.min(10, Math.max(0.5, view.k * factor));
      const f = k2 / view.k;
      view.x = cx - (cx - view.x) * f;
      view.y = cy - (cy - view.y) * f;
      view.k = k2;
      view.user = true;
      applyView();
    }

    svg.addEventListener('wheel', function (e) {
      if (!active) return;
      e.preventDefault();
      const p = clientToSvg(e.clientX, e.clientY);
      zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y);
    }, { passive: false });

    svg.addEventListener('pointerdown', function (e) {
      if (!active) return;
      dragState.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragState.moved = 0;
      dragState.captured = false;
      if (dragState.pointers.size === 1) {
        dragState.active = true;
      } else if (dragState.pointers.size === 2) {
        const pts = Array.from(dragState.pointers.values());
        dragState.lastDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        dragState.lastMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      }
    });

    svg.addEventListener('pointermove', function (e) {
      if (!active || !dragState.pointers.has(e.pointerId)) return;
      const prev = dragState.pointers.get(e.pointerId);
      dragState.moved += Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
      dragState.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (dragState.active && !dragState.captured && dragState.moved > 4 && dragState.pointers.size === 1) {
        dragState.captured = true;
        try { svg.setPointerCapture(e.pointerId); } catch (err) {}
      }

      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const inv = ctm.inverse();

      if (dragState.pointers.size === 1 && dragState.active) {
        view.x += (e.clientX - prev.x) * inv.a;
        view.y += (e.clientY - prev.y) * inv.d;
        if (dragState.moved > 4) view.user = true;
        applyView();
      } else if (dragState.pointers.size === 2) {
        const pts = Array.from(dragState.pointers.values());
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        const s = clientToSvg(mid.x, mid.y);
        if (dragState.lastDist > 0) zoomBy(dist / dragState.lastDist, s.x, s.y);
        view.x += (mid.x - dragState.lastMid.x) * inv.a;
        view.y += (mid.y - dragState.lastMid.y) * inv.d;
        applyView();
        dragState.lastDist = dist;
        dragState.lastMid = mid;
      }
    });

    function endPointer(e) {
      dragState.pointers.delete(e.pointerId);
      if (dragState.pointers.size === 0) dragState.active = false;
      else if (dragState.pointers.size === 1) dragState.lastDist = 0;
    }
    svg.addEventListener('pointerup', endPointer);
    svg.addEventListener('pointercancel', endPointer);

    function resize() {
      if (!active) return;
      const nextMobile = usePortraitSubway();
      if (nextMobile !== subwayMobile) {
        buildDiagram();
      } else if (!view.user) {
        fitView();
      } else {
        applyView();
      }
    }

    global.addEventListener('resize', resize);

    function setActive(on) {
      active = !!on;
      host.hidden = !active;
      if (active) {
        if (!world.childNodes.length || usePortraitSubway() !== subwayMobile) buildDiagram();
        else if (!view.user) fitView();
        else applyView();
      }
    }

    buildDiagram();
    setActive(false);

    return {
      setActive: setActive,
      setPlannedRoute: function (route, mode) {
        plannedRoute = Array.isArray(route) ? route.slice() : [];
        routingMode = mode || routingMode;
        updateRouteStyles();
      },
      setSelectedStar: function (name) {
        selectedStar = name || null;
        updateRouteStyles();
      },
      fitView: fitView,
      zoomIn: function () {
        const rect = svg.getBoundingClientRect();
        const p = clientToSvg(rect.left + rect.width / 2, rect.top + rect.height / 2);
        zoomBy(1.25, p.x, p.y);
      },
      zoomOut: function () {
        const rect = svg.getBoundingClientRect();
        const p = clientToSvg(rect.left + rect.width / 2, rect.top + rect.height / 2);
        zoomBy(0.8, p.x, p.y);
      },
      layoutSync: function () {
        if (!active) return;
        if (view.user) applyView(); else fitView();
      },
      setRightInset: function (px) {
        const next = Math.max(0, Math.round(px || 0));
        if (next === rightInsetPx) return;
        rightInsetPx = next;
        if (active) {
          if (view.user) applyView(); else fitView();
        }
      },
      dispose: function () {
        global.removeEventListener('resize', resize);
        svg.remove();
      }
    };
  }

  global.GalaxySubway = { create: create };
})(globalThis);
