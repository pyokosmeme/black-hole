/**
 * Fixed-Anchor Planetarium Label Layout Engine for /galaxy Remake.
 *
 * Keeps star labels rigidly locked to their anchors during camera motion and hover:
 *  - Normal stars use a single canonical home position (Right side, floating-point).
 *    They NEVER hop to opposite sides, swap priority with camera depth, or snap back.
 *    If obstructed, they fade/hide cleanly with hysteresis rather than jumping around.
 *  - Forced/primary markers (Sol, Ya Ke, selected, active route, MW beacons) prefer Side 0
 *    and only shift across the 4 cardinal sides (Right, Left, Above, Below) or radial
 *    emergency offsets [24, 38] when colliding with HUD/bounds/higher labels, returning
 *    calmly to Side 0 only when settled and generously clear.
 */
(function (global) {
  'use strict';

  function boxesOverlap(a, b, pad) {
    return a.x < b.x + b.w + pad &&
           a.x + a.w + pad > b.x &&
           a.y < b.y + b.h + pad &&
           a.y + a.h + pad > b.y;
  }

  function insideBounds(box, bounds, margin) {
    const m = margin || 0;
    return box.x >= bounds.x - m &&
           box.y >= bounds.y - m &&
           box.x + box.w <= bounds.x + bounds.w + m &&
           box.y + box.h <= bounds.y + bounds.h + m;
  }

  function cardinalBox(ax, ay, w, h, side, gap) {
    if (side === 1) { // Left
      return { x: ax - gap - w, y: ay - h * 0.5, w: w, h: h };
    }
    if (side === 2) { // Above
      return { x: ax - w * 0.5, y: ay - gap - h, w: w, h: h };
    }
    if (side === 3) { // Below
      return { x: ax - w * 0.5, y: ay + gap, w: w, h: h };
    }
    // Side 0: Right (default canonical planetarium anchor)
    return { x: ax + gap, y: ay - h * 0.5, w: w, h: h };
  }

  function homeBoxFor(item, ax, ay, gap) {
    if (item.centered) {
      return {
        x: ax - item.w * 0.5,
        y: ay - item.h * 0.5,
        w: item.w,
        h: item.h
      };
    }
    return cardinalBox(ax, ay, item.w, item.h, 0, gap);
  }

  function isBoxClean(box, bounds, avoidRects, placedBoxes, boundMargin, avoidPad, placedPad) {
    if (!insideBounds(box, bounds, boundMargin)) return false;
    for (let i = 0; i < avoidRects.length; i++) {
      if (boxesOverlap(box, avoidRects[i], avoidPad)) return false;
    }
    for (let i = 0; i < placedBoxes.length; i++) {
      if (boxesOverlap(box, placedBoxes[i], placedPad)) return false;
    }
    return true;
  }

  function nearestPointOnBox(box, ax, ay) {
    const cx = ax < box.x ? box.x : (ax > box.x + box.w ? box.x + box.w : ax);
    const cy = ay < box.y ? box.y : (ay > box.y + box.h ? box.y + box.h : ay);
    return { x: cx, y: cy };
  }

  function computeLeader(anchorX, anchorY, markerR, box, minGap) {
    const edge = nearestPointOnBox(box, anchorX, anchorY);
    const dx = edge.x - anchorX;
    const dy = edge.y - anchorY;
    const dist = Math.hypot(dx, dy);
    if (dist <= minGap) return null;
    const r = Math.min(markerR || 4, dist * 0.45);
    const ux = dx / dist;
    const uy = dy / dist;
    const sx = anchorX + ux * r;
    const sy = anchorY + uy * r;
    if (Math.hypot(edge.x - sx, edge.y - sy) <= 4) return null;
    return { x1: sx, y1: sy, x2: edge.x, y2: edge.y };
  }

  function create(options) {
    const opts = Object.assign({
      clearance: 10,
      settleDelayMs: 320,
      minLeaderGapPx: 14,
      lodShowPx: 38,
      lodHidePx: 26,
      reappearPad: 6,
      holdPad: 1.5,
      returnHomePad: 18
    }, options || {});

    const memory = new Map();
    let lastMovingAt = -Infinity;

    function getRecord(id) {
      let rec = memory.get(id);
      if (!rec) {
        rec = {
          side: 0,
          gap: null,
          visible: false,
          lodVisible: false,
          seen: false
        };
        memory.set(id, rec);
      }
      return rec;
    }

    /**
     * items: [{ id, x, y, r, w, h, tier, priority, canHideIfCrowded, forceShow, centered, clearance }]
     * bounds: { x, y, w, h }
     * avoidRects: [{ x, y, w, h }]
     * state: { now, moving }
     */
    function update(items, bounds, avoidRects, state) {
      const now = state && state.now != null ? state.now : performance.now();
      const cameraMoving = !!(state && state.moving);
      if (cameraMoving) lastMovingAt = now;
      const inMotionLock = cameraMoving || (now - lastMovingAt < opts.settleDelayMs);

      // Sort strictly: higher tier first, static priority desc, stable ID asc
      const sorted = items.slice().sort(function (a, b) {
        if ((b.tier || 0) !== (a.tier || 0)) return (b.tier || 0) - (a.tier || 0);
        if ((b.priority || 0) !== (a.priority || 0)) return (b.priority || 0) - (a.priority || 0);
        return String(a.id).localeCompare(String(b.id));
      });

      const placedBoxes = [];
      const higherAnchors = [];
      const outMap = new Map();

      sorted.forEach(function (item) {
        const rec = getRecord(item.id);
        const ax = item.x;
        const ay = item.y;

        if (!isFinite(ax) || !isFinite(ay) ||
            ax < bounds.x - 16 || ax > bounds.x + bounds.w + 16 ||
            ay < bounds.y - 16 || ay > bounds.y + bounds.h + 16) {
          rec.visible = false;
          outMap.set(item.id, { id: item.id, visible: false, placed: false });
          return;
        }

        // Crowded inner-core LOD hysteresis against higher-priority star anchors
        let lodAllowed = true;
        if (item.canHideIfCrowded && !item.forceShow) {
          let minAnchorDist = Infinity;
          for (let i = 0; i < higherAnchors.length; i++) {
            const ha = higherAnchors[i];
            const d = Math.hypot(ax - ha.x, ay - ha.y);
            if (d < minAnchorDist) minAnchorDist = d;
          }
          const rawAllowed = rec.lodVisible
            ? (minAnchorDist >= opts.lodHidePx)
            : (minAnchorDist >= opts.lodShowPx);

          // Freeze LOD toggles while dragging/zooming to stop pop-in flicker
          if (inMotionLock && rec.seen) {
            lodAllowed = rec.lodVisible;
          } else {
            lodAllowed = rawAllowed;
            rec.lodVisible = lodAllowed;
          }
        } else {
          rec.lodVisible = true;
        }
        rec.seen = true;

        if (!lodAllowed) {
          rec.visible = false;
          outMap.set(item.id, { id: item.id, visible: false, placed: false });
          return;
        }

        higherAnchors.push({ x: ax, y: ay });
        const c = item.clearance != null ? item.clearance : opts.clearance;

        // Normal labels: 100% FIXED ANCHOR (never flip sides, never snap back)
        if (!item.forceShow) {
          const home = homeBoxFor(item, ax, ay, c);
          const clean = rec.visible
            ? isBoxClean(home, bounds, avoidRects, placedBoxes, 0, opts.holdPad, opts.holdPad)
            : isBoxClean(home, bounds, avoidRects, placedBoxes, -2, 4, opts.reappearPad);

          if (!clean) {
            rec.visible = false;
            outMap.set(item.id, { id: item.id, visible: false, placed: false });
            return;
          }

          rec.side = 0;
          rec.gap = c;
          rec.visible = true;
          placedBoxes.push(home);
          outMap.set(item.id, {
            id: item.id,
            visible: true,
            placed: true,
            x: home.x,
            y: home.y,
            w: item.w,
            h: item.h,
            dx: home.x - ax,
            dy: home.y - ay,
            side: 0,
            alpha: 1,
            leader: null
          });
          return;
        }

        // Forced/primary labels: sticky 4-cardinal-side placement
        const home = homeBoxFor(item, ax, ay, c);
        let chosenSide = 0;
        let chosenGap = c;
        let chosenBox = null;

        const onAlternate = rec.side > 0 || (rec.gap != null && rec.gap > c);
        if (!onAlternate) {
          if (isBoxClean(home, bounds, avoidRects, placedBoxes, 0, opts.holdPad, opts.holdPad)) {
            chosenSide = 0;
            chosenGap = c;
            chosenBox = home;
          }
        } else {
          if (!inMotionLock && isBoxClean(home, bounds, avoidRects, placedBoxes, -6, opts.returnHomePad, opts.returnHomePad)) {
            chosenSide = 0;
            chosenGap = c;
            chosenBox = home;
          } else {
            const heldGap = rec.gap != null ? rec.gap : c;
            const heldBox = cardinalBox(ax, ay, item.w, item.h, rec.side, heldGap);
            if (isBoxClean(heldBox, bounds, avoidRects, placedBoxes, 0, opts.holdPad, opts.holdPad)) {
              chosenSide = rec.side;
              chosenGap = heldGap;
              chosenBox = heldBox;
            }
          }
        }

        // If home or held side actually collided, try clean cardinal sides (then emergency radial gaps)
        if (!chosenBox) {
          const gaps = [c, 24, 38];
          const pads = [3, opts.holdPad];
          outer:
          for (let pi = 0; pi < pads.length; pi++) {
            const pad = pads[pi];
            for (let gi = 0; gi < gaps.length; gi++) {
              const g = gaps[gi];
              for (let s = 0; s < 4; s++) {
                const cand = (gi === 0 && s === 0) ? home : cardinalBox(ax, ay, item.w, item.h, s, g);
                if (isBoxClean(cand, bounds, avoidRects, placedBoxes, 0, pad, pad)) {
                  chosenSide = s;
                  chosenGap = g;
                  chosenBox = cand;
                  break outer;
                }
              }
            }
          }
        }

        if (!chosenBox) {
          rec.visible = false;
          outMap.set(item.id, { id: item.id, visible: false, placed: false });
          return;
        }

        rec.side = chosenSide;
        rec.gap = chosenGap;
        rec.visible = true;
        placedBoxes.push(chosenBox);

        const leader = (!item.centered && chosenGap > opts.minLeaderGapPx)
          ? computeLeader(ax, ay, item.r, chosenBox, opts.minLeaderGapPx)
          : null;

        outMap.set(item.id, {
          id: item.id,
          visible: true,
          placed: true,
          x: chosenBox.x,
          y: chosenBox.y,
          w: item.w,
          h: item.h,
          dx: chosenBox.x - ax,
          dy: chosenBox.y - ay,
          side: chosenSide,
          alpha: 1,
          leader: leader
        });
      });

      return {
        labels: items.map(function (it) {
          return outMap.get(it.id) || { id: it.id, visible: false, placed: false };
        }),
        animating: inMotionLock
      };
    }

    function forceSettle() {
      // Kept for API parity; allow next settled frame to return forced labels home if clear
      lastMovingAt = -Infinity;
    }

    function reset() {
      memory.clear();
      lastMovingAt = -Infinity;
    }

    return {
      update: update,
      forceSettle: forceSettle,
      reset: reset
    };
  }

  global.GalaxyLabels = { create: create };
})(globalThis);
