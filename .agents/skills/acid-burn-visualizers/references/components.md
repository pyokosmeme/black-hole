# Component sources

Read the current files; this index locates implementations, not frozen copies.
The complete page-building sequence remains in `NEW_PAGE_WORKFLOW.md` at the
repository root.

| Responsibility | Implementation to inspect |
| --- | --- |
| Canonical shell sync & invariant check | `scripts/sync-signal-shell.mjs`, `tests/signal-shell.test.mjs` |
| Palette, spacing, typography, modes, panels, buttons | `css/acidburn.css`, `css/signal-reader.css` |
| Ordinary site/content hub shell | `maps.html`, `index.html`, `js/signal-hub.js` |
| Interactive map shell | `yake.html`, `xeno-rock.html`, or target visualizer HTML |
| Window geometry and panes | `css/map-window.css`, `js/map-window.js` |
| Scene labels and collision handling | `js/scene-label-layout.js` |
| Mode state, Orbit BH & Braille background lifecycle | `js/signal-page.js`, `js/space-braille-bh.js`, `js/signal-braille.js` |
| Shared navigation | `nav-menu.js`, `pagelayout.json` |
| Speculative map links | `maps/config.json` |

Body and controls inherit Share Tech Mono / JetBrains Mono; shared headings use
Orbitron. Reuse the live font declaration, `@signal-shell:*` slots via
`scripts/sync-signal-shell.mjs`, and tokens such as `--cyan`, `--purple`,
`--space-*`, and `--text-*`. Preserve the shared striped borders, heading
treatment, mode colors, focus states, and panel framing by using `.vessel` or
`.author-card`, `.section-header`, `.section-line`, `.pill-btn`,
`.acidburn-button`, and `.acidburn-field` as appropriate. Page CSS handles scene
layout and genuinely unique content, not global replacements of these components.

The shared shell is stamped and enforced by `scripts/sync-signal-shell.mjs` and
includes the skip link, `#braille-well-canvas`, `#space-bh-canvas`,
`.header-bar.signal-header`, `#nav-menu`, clickable breadcrumb links in
`.header-content-wrapper`, `.header-actions` (`Low motion`, `Dark` / `Light`,
`Hide UI`), `#btn-show-ui`, and Signal scripts. Keep the current shared
width/header clearance; do not rebuild a visually similar header or mode switch.

Map windows use `.author-card.map-window[data-map-window]`, a
`.section-header.window-toolbar`, `.window-actions`, `[data-window-expand]`,
and `.map-viewport`. HUD overlays use `.map-hud` and existing corner classes.
Panes use `.author-card.map-pane[data-map-pane]`, `[data-pane-toggle="pane-id"]`,
and `[data-pane-close]`. Reuse `js/map-window.js` for expansion, Escape, focus
return and pane fitting. Inspect its current data attributes before wiring a
new pane. Do not duplicate that behavior in a separate modal framework.

Shared-style proof: inject a distinctive rule into the shared stylesheet in a
browser routing fixture and assert the target component inherits it. Do not
leave the probe in the real CSS. Check actual loaded fonts and inspect phone
and desktop screenshots; matching class names alone do not prove inheritance.
