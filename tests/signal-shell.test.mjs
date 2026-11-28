import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIGNAL_PAGES, syncPageHtml } from '../scripts/sync-signal-shell.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function collectNavHtmlPages() {
  const layout = JSON.parse(fs.readFileSync(path.join(ROOT, 'pagelayout.json'), 'utf8'));
  const files = new Set();
  const visit = items => {
    for (const item of items || []) {
      if (item.url) {
        files.add(item.url === '/' ? 'index.html' : item.url.replace(/^\//, ''));
      }
      if (item.children) visit(item.children);
    }
  };
  visit(layout.pages);
  return files;
}

test('every public page in pagelayout.json plus admin.html is governed by sync-signal-shell', () => {
  const navFiles = collectNavHtmlPages();
  navFiles.add('admin.html');
  for (const rel of navFiles) {
    assert.ok(rel in SIGNAL_PAGES, `${rel} must be registered in scripts/sync-signal-shell.mjs`);
  }
});

test('all managed pages match canonical Signal shell with zero drift and no legacy chrome', () => {
  for (const [rel, spec] of Object.entries(SIGNAL_PAGES)) {
    const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const synced = syncPageHtml(html, spec);
    assert.equal(
      html,
      synced,
      `${rel} drifted from canonical Signal shell; run: node scripts/sync-signal-shell.mjs`
    );

    assert.match(html, /href="\/css\/acidburn\.css"/, `${rel} loads /css/acidburn.css`);
    assert.match(html, /href="\/css\/signal-reader\.css"/, `${rel} loads /css/signal-reader.css`);
    assert.match(html, /<canvas id="braille-well-canvas"/, `${rel} has #braille-well-canvas`);
    assert.match(html, /<canvas id="space-bh-canvas"/, `${rel} has #space-bh-canvas`);
    assert.match(html, /<header class="header-bar signal-header\b/, `${rel} uses .signal-header`);
    assert.match(html, /id="btn-low-motion"/, `${rel} has #btn-low-motion`);
    assert.match(html, /id="btn-theme"/, `${rel} has #btn-theme`);
    assert.match(html, /id="btn-hide-ui"/, `${rel} has #btn-hide-ui`);
    assert.match(html, /id="btn-show-ui"/, `${rel} has #btn-show-ui`);

    assert.doesNotMatch(html, /id="blackhole-container"/, `${rel} must not use legacy #blackhole-container`);
    assert.doesNotMatch(html, /class="static-bg"/, `${rel} must not use legacy .static-bg`);
    assert.doesNotMatch(html, /acidburn-mode\.js/, `${rel} must not use legacy acidburn-mode.js`);
    assert.doesNotMatch(html, /acidburn-blackhole\.js/, `${rel} must not use legacy acidburn-blackhole.js`);
    assert.doesNotMatch(html, /id="vertex-shader"/, `${rel} must not include legacy raytracer vertex shader`);
  }
});
