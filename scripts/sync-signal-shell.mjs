/**
 * Canonical Signal Shell Synchronizer (`scripts/sync-signal-shell.mjs`).
 *
 * Single source of truth for the site-wide invariant chrome shared across
 * every public page on lastnpcalex.agency:
 *   - Shared Google Fonts, /css/acidburn.css, /css/signal-reader.css
 *   - Signal <body> polarity & motion defaults
 *   - #braille-well-canvas + #space-bh-canvas backgrounds
 *   - .header-bar.signal-header with #nav-menu, clickable breadcrumbs,
 *     Low motion / Dark|Light / Hide UI pills (plus Aa on hub pages)
 *   - #btn-show-ui floating restore pill
 *   - Shared Signal background & nav scripts
 *
 * Usage:
 *   node scripts/sync-signal-shell.mjs          # stamp/sync all managed pages
 *   node scripts/sync-signal-shell.mjs --check  # exit 1 if any page drifted
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const SIGNAL_BODY_ATTRS =
  'data-theme="space-light" data-low-motion="false" data-border="og-frame" data-field="braille" data-core="bh" data-motion="calm" data-ink="slop-loom"';

const HUB_READER_ATTRS =
  'data-reader-surface="cobalt-light" data-reader-font="serif" data-reader-size="md" data-reader-measure="standard" data-reader-isolines="calm"';

export const SIGNAL_PAGES = {
  'index.html': {
    kind: 'hub',
    bodyClass: 'signal-hub',
    skipHref: '#main',
    skipLabel: 'Skip to main content',
    headerSub: null,
    scriptsPlacement: 'body',
  },
  'ams.html': {
    kind: 'hub',
    bodyClass: 'signal-hub',
    skipHref: '#main',
    skipLabel: 'Skip to main content',
    headerSub: { label: 'a mote in shadow', href: '/ams' },
    scriptsPlacement: 'body',
  },
  'futures.html': {
    kind: 'hub',
    bodyClass: 'signal-hub',
    skipHref: '#main',
    skipLabel: 'Skip to main content',
    headerSub: { label: 'exofiction', href: '/futures' },
    scriptsPlacement: 'body',
  },
  'maps.html': {
    kind: 'hub',
    bodyClass: 'signal-hub',
    skipHref: '#main',
    skipLabel: 'Skip to main content',
    headerSub: { label: 'exography', href: '/maps' },
    scriptsPlacement: 'body',
  },
  'license.html': {
    kind: 'standalone',
    bodyClass: 'signal-hub license-page',
    skipHref: '#main',
    skipLabel: 'Skip to main content',
    headerSub: { label: 'license', href: '/license' },
    headerLeaf: null,
    scriptsPlacement: 'body',
  },
  'admin.html': {
    kind: 'standalone',
    bodyClass: 'signal-hub admin-page',
    skipHref: '#admin-main',
    skipLabel: 'Skip to admin workspace',
    headerClass: 'header-bar signal-header admin-header',
    actionsClass: 'header-actions admin-nav',
    extraActions: '<button id="logout-button" class="pill-btn" type="button" hidden>Log out</button>',
    headerSub: { label: 'admin', href: '/admin' },
    headerLeaf: null,
    scriptsPlacement: 'body',
  },
  'neon-black-hole.html': {
    kind: 'standalone',
    bodyClass: 'signal-hub neon-viewer',
    skipHref: '#main',
    skipLabel: 'Skip to viewer',
    headerSub: { label: 'exography', href: '/maps' },
    headerLeaf: 'black hole',
    scriptsPlacement: 'head-defer',
  },
  'yake.html': {
    kind: 'standalone',
    bodyClass: 'signal-hub yake-atlas',
    skipHref: '#main',
    skipLabel: 'Skip to atlas',
    headerSub: { label: 'exography', href: '/maps' },
    headerLeaf: 'ya ke',
    scriptsPlacement: 'head-defer',
  },
  'exu2374.html': {
    kind: 'standalone',
    bodyClass: 'signal-hub transit-page',
    skipHref: '#main',
    skipLabel: 'Skip to main content',
    headerSub: { label: 'exography', href: '/maps' },
    headerLeaf: 'transit',
    scriptsPlacement: 'body',
  },
  'galaxy.html': {
    kind: 'standalone',
    bodyClass: 'signal-hub galaxy-page',
    skipHref: '#main',
    skipLabel: 'Skip to galactic map',
    headerSub: { label: 'exography', href: '/maps' },
    headerLeaf: 'galaxy',
    scriptsPlacement: 'head-defer',
  },
  'ship-viewer.html': {
    kind: 'standalone',
    bodyClass: 'signal-hub ship-viewer',
    skipHref: '#main',
    skipLabel: 'Skip to schematic',
    headerSub: { label: 'exography', href: '/maps' },
    headerLeaf: 'spacecraft',
    scriptsPlacement: 'head-defer',
  },
  'vehicle-viewer.html': {
    kind: 'standalone',
    bodyClass: 'signal-hub vehicle-viewer',
    skipHref: '#main',
    skipLabel: 'Skip to vehicle viewer',
    headerSub: { label: 'exography', href: '/maps' },
    headerLeaf: 'chomp',
    scriptsPlacement: 'head-defer',
  },
  'xeno-rock.html': {
    kind: 'standalone',
    bodyClass: 'signal-hub xeno-rock',
    skipHref: '#main',
    skipLabel: 'Skip to main content',
    headerSub: { label: 'exography', href: '/maps' },
    headerLeaf: 'xeno rock',
    scriptsPlacement: 'head-defer',
  },
  'forums.html': {
    kind: 'standalone',
    bodyClass: 'signal-hub forum-page',
    skipHref: '#main',
    skipLabel: 'Skip to forum content',
    headerSub: { label: 'forums', href: '/forums.html' },
    headerLeaf: null,
    scriptsPlacement: 'body',
  },
};

function renderStylesBlock(indent = '  ') {
  return [
    `${indent}<!-- @signal-shell:styles -->`,
    `${indent}<link rel="preconnect" href="https://fonts.googleapis.com">`,
    `${indent}<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>`,
    `${indent}<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Orbitron:wght@400;500;700;900&family=Share+Tech+Mono&family=Source+Serif+4:ital,opsz,wght@0,8..60,400..700;1,8..60,400..600&family=Space+Mono:ital,wght@0,400;0,700;1,400&family=VT323&display=swap" rel="stylesheet">`,
    `${indent}<link rel="stylesheet" href="/css/acidburn.css">`,
    `${indent}<link rel="stylesheet" href="/css/signal-reader.css">`,
    `${indent}<!-- /signal-shell:styles -->`,
  ].join('\n');
}

function renderBreadcrumbs(spec) {
  if (spec.kind === 'hub') {
    const subAttrs = spec.headerSub
      ? ` href="${spec.headerSub.href}" class="brand-sub brand-link" id="header-sub">${spec.headerSub.label}`
      : ` href="/" class="brand-sub brand-link" id="header-sub" hidden>`;
    const slash1Hidden = spec.headerSub ? '' : ' hidden';
    return [
      `<a href="/" class="header-brand" id="header-brand">lastnpcalex.agency</a>`,
      `<span class="brand-slash" id="header-slash-1" aria-hidden="true"${slash1Hidden}>/</span>`,
      `<a${subAttrs}</a>`,
      `<span class="brand-slash" id="header-slash-2" aria-hidden="true" hidden>/</span>`,
      `<span class="brand-sub brand-leaf" id="header-leaf" hidden></span>`,
    ].join('\n      ');
  }

  const parts = ['<a href="/" class="header-brand" id="header-brand">lastnpcalex.agency</a>'];
  if (spec.headerSub) {
    parts.push('<span class="brand-slash" aria-hidden="true">/</span>');
    parts.push(`<a href="${spec.headerSub.href}" class="brand-sub brand-link" id="header-sub">${spec.headerSub.label}</a>`);
  }
  if (spec.headerLeaf) {
    parts.push('<span class="brand-slash" aria-hidden="true">/</span>');
    parts.push(`<span class="brand-sub brand-leaf" id="header-leaf">${spec.headerLeaf}</span>`);
  }
  return parts.join('\n      ');
}

function renderChromeBlock(spec) {
  const attrs = spec.kind === 'hub' ? `${SIGNAL_BODY_ATTRS} ${HUB_READER_ATTRS}` : SIGNAL_BODY_ATTRS;
  const headerClass = spec.headerClass || 'header-bar signal-header';
  const actionsClass = spec.actionsClass || 'header-actions';
  const aaBtn = spec.kind === 'hub'
    ? '\n      <button type="button" class="pill-btn reader-only-btn" id="reader-prefs-btn" aria-expanded="false" aria-controls="reader-prefs" title="Reading display settings">Aa</button>'
    : '';
  const extraAct = spec.extraActions ? `\n      ${spec.extraActions}` : '';
  const progressTrack = spec.kind === 'hub'
    ? '\n    <div class="reader-progress-track" aria-hidden="true"><div class="reader-progress-fill" id="reader-progress-fill"></div></div>'
    : '';

  return [
    `<body class="${spec.bodyClass}" ${attrs}>`,
    `  <!-- @signal-shell:chrome -->`,
    `  <a href="${spec.skipHref || '#main'}" class="skip-link">${spec.skipLabel || 'Skip to main content'}</a>`,
    `  <canvas id="braille-well-canvas" aria-hidden="true"></canvas>`,
    `  <canvas id="space-bh-canvas" aria-hidden="true"></canvas>`,
    `  <header class="${headerClass}" role="banner">`,
    `    <div id="nav-menu"></div>`,
    `    <div class="header-content-wrapper">`,
    `      ${renderBreadcrumbs(spec)}`,
    `    </div>`,
    `    <div class="${actionsClass}">`,
    `      <button type="button" class="pill-btn" id="btn-low-motion" aria-pressed="false" title="Switch to Low Motion (static isolines)">`,
    `        <span class="btn-desktop-label">Low motion</span><span class="btn-mobile-label">Calm</span>`,
    `      </button>${aaBtn}`,
    `      <button type="button" class="pill-btn" id="btn-theme" aria-pressed="true" title="Switch to Dark">`,
    `        <span id="theme-label">Dark</span>`,
    `      </button>`,
    `      <button type="button" class="pill-btn landing-only-btn" id="btn-hide-ui" aria-pressed="false" title="Hide page content to view only the background">`,
    `        <span class="btn-desktop-label">Hide UI</span><span class="btn-mobile-label">Hide</span>`,
    `      </button>${extraAct}`,
    `    </div>${progressTrack}`,
    `  </header>`,
    `  <!-- /signal-shell:chrome -->`,
  ].join('\n');
}

function renderShowUiBlock(indent = '  ') {
  return [
    `${indent}<!-- @signal-shell:show-ui -->`,
    `${indent}<button type="button" class="pill-btn show-ui-pill" id="btn-show-ui" hidden aria-label="Show page content">Show UI</button>`,
    `${indent}<!-- /signal-shell:show-ui -->`,
  ].join('\n');
}

function renderScriptsBlock(spec, indent = '  ') {
  const d = spec.scriptsPlacement === 'head-defer' ? 'defer ' : '';
  const controller = spec.kind === 'hub' ? '/js/signal-hub.js' : '/js/signal-page.js';
  const marked = spec.kind === 'hub' ? `${indent}<script ${d}src="/js/vendor/marked-18.0.11.js"></script>\n` : '';
  return [
    `${indent}<!-- @signal-shell:scripts -->`,
    `${marked}${indent}<script ${d}src="/js/space-braille-bh.js"></script>`,
    `${indent}<script ${d}src="/js/signal-braille.js"></script>`,
    `${indent}<script ${d}src="${controller}"></script>`,
    `${indent}<script ${d}src="/nav-menu.js"></script>`,
    `${indent}<!-- /signal-shell:scripts -->`,
  ].join('\n');
}

function replaceMarkerSlot(text, name, replacement) {
  const re = new RegExp(`[ \\t]*<!-- @signal-shell:${name} -->[\\s\\S]*?<!-- /signal-shell:${name} -->`);
  if (!re.test(text)) return null;
  return text.replace(re, replacement);
}

/**
 * Normalize one HTML document to the canonical Signal shell structure,
 * preserving its original line endings (LF or CRLF).
 */
export function syncPageHtml(rawHtml, spec) {
  const eol = /\r\n/.test(rawHtml) ? '\r\n' : '\n';
  let text = rawHtml.replace(/\r\n/g, '\n');

  // 1. Shared fonts + core stylesheets block
  const styled = replaceMarkerSlot(text, 'styles', renderStylesBlock('  '));
  if (styled !== null) {
    text = styled;
  } else {
    const stylesRe =
      /[ \t]*(?:<!--\s*Fonts\s*-->\s*\n)?[ \t]*<link[^>]+href="https:\/\/fonts\.googleapis\.com"[^>]*>\s*\n[ \t]*<link[^>]+href="https:\/\/fonts\.gstatic\.com"[^>]*>\s*\n[ \t]*<link[^>]+href="https:\/\/fonts\.googleapis\.com\/css2[^"]*"[^>]*>\s*\n(?:[ \t]*<!--[^>]*-->\s*\n)?[ \t]*<link[^>]+href="\/css\/acidburn\.css"[^>]*>\s*\n[ \t]*<link[^>]+href="\/css\/signal-reader\.css"[^>]*>/;
    if (!stylesRe.test(text)) throw new Error('Could not locate Signal styles slot');
    text = text.replace(stylesRe, renderStylesBlock('  '));
  }

  // 2. Canonical <body> + canvases + .signal-header block
  if (/<!-- @signal-shell:chrome -->/.test(text)) {
    const chromeRe = /<body\b[^>]*>[\s\S]*?<!-- @signal-shell:chrome -->[\s\S]*?<!-- \/signal-shell:chrome -->/;
    if (!chromeRe.test(text)) throw new Error('Malformed @signal-shell:chrome block');
    text = text.replace(chromeRe, renderChromeBlock(spec));
  } else {
    const chromeRe = /<body\b[^>]*>[\s\S]*?<header\b[^>]*>[\s\S]*?<\/header>/;
    if (!chromeRe.test(text)) throw new Error('Could not locate Signal <body>..</header> block');
    text = text.replace(chromeRe, renderChromeBlock(spec));
  }

  // 3. #btn-show-ui floating restore button
  const showUi = replaceMarkerSlot(text, 'show-ui', renderShowUiBlock('  '));
  if (showUi !== null) {
    text = showUi;
  } else {
    const showUiRe = /[ \t]*<button[^>]*id="btn-show-ui"[^>]*>[\s\S]*?<\/button>/;
    if (!showUiRe.test(text)) throw new Error('Could not locate #btn-show-ui');
    text = text.replace(showUiRe, renderShowUiBlock('  '));
  }

  // 4. Shared Signal background + nav scripts
  const scripts = replaceMarkerSlot(text, 'scripts', renderScriptsBlock(spec, '  '));
  if (scripts !== null) {
    text = scripts;
  } else {
    const d = spec.scriptsPlacement === 'head-defer' ? '\\s+defer' : '';
    const controllerRe = spec.kind === 'hub' ? 'signal-hub\\.js' : 'signal-page\\.js';
    const markedRe = spec.kind === 'hub' ? `(?:[ \\t]*<script${d} src="\\/js\\/vendor\\/marked-18\\.0\\.11\\.js"><\\/script>\\s*\\n)?` : '';
    const scriptsRe = new RegExp(
      `(?:[ \\t]*<!--[^>]*Background[^>]*-->\\s*\\n)?${markedRe}` +
      `[ \\t]*<script${d} src="\\/js\\/space-braille-bh\\.js"><\\/script>\\s*\\n` +
      `[ \\t]*<script${d} src="\\/js\\/signal-braille\\.js"><\\/script>\\s*\\n` +
      `[ \\t]*<script${d} src="\\/js\\/${controllerRe}"><\\/script>\\s*\\n` +
      `[ \\t]*<script${d} src="\\/nav-menu\\.js"><\\/script>`
    );
    if (!scriptsRe.test(text)) throw new Error('Could not locate Signal scripts block');
    text = text.replace(scriptsRe, renderScriptsBlock(spec, '  '));
  }

  return eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkOnly = process.argv.includes('--check');
  const drifted = [];

  for (const [relPath, spec] of Object.entries(SIGNAL_PAGES)) {
    const absPath = path.join(ROOT, relPath);
    const current = fs.readFileSync(absPath, 'utf8');
    const synced = syncPageHtml(current, spec);
    if (current !== synced) {
      if (checkOnly) {
        drifted.push(relPath);
      } else {
        fs.writeFileSync(absPath, synced, 'utf8');
        console.log(`Synced ${relPath}`);
      }
    }
  }

  if (checkOnly) {
    if (drifted.length > 0) {
      console.error('Signal shell drift detected in:', drifted.join(', '));
      console.error('Run: node scripts/sync-signal-shell.mjs');
      process.exit(1);
    }
    console.log(`All ${Object.keys(SIGNAL_PAGES).length} Signal pages match canonical shell.`);
  }
}
