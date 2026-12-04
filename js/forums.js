/**
 * forums.js — Acid Burn classic bulletin board UI backed by ATProto Spaces.
 */

import * as Auth from './bsky-auth.js';
import { escapeHtml, renderForumMarkup } from './bbcode.js?v=20261204a';
import { attachHandleTypeahead } from './bsky-typeahead.js?v=20261204a';

const FORUM_UI_VERSION = '20261204a';
const UI_RELOAD_STORAGE_KEY = 'forum_ui_reloaded_v1';

const BASE = window.location.hostname.toLowerCase() === 'forums.lastnpcalex.agency'
  ? ''
  : (window.location.pathname.startsWith('/forums') ? '/forums' : '');

const gateEl = document.getElementById('forum-gate');
const gateCopy = document.getElementById('forum-gate-copy');
const gateStatus = document.getElementById('forum-gate-status');
const gateActions = document.getElementById('forum-gate-actions');
const loginForm = document.getElementById('forum-login-form');
const handleInput = document.getElementById('forum-handle-input');
const loginBtn = document.getElementById('forum-login-btn');

const shellEl = document.getElementById('forum-shell');
const breadcrumbsEl = document.getElementById('forum-breadcrumbs');
const statusEl = document.getElementById('forum-status');
const viewEl = document.getElementById('forum-view');
const viewerAvatarEl = document.getElementById('forum-viewer-avatar');
const viewerHandleEl = document.getElementById('forum-viewer-handle');
const viewerBadgeEl = document.getElementById('forum-viewer-badge');
const viewerBotEl = document.getElementById('forum-viewer-bot');
const viewerPronounsEl = document.getElementById('forum-viewer-pronouns');
const viewerNsfwBtn = document.getElementById('forum-nsfw-pill');
const notifsTabEl = document.getElementById('forum-tab-notifs');
const notifsCountEl = document.getElementById('forum-notifs-count');
const modTabEl = document.getElementById('forum-tab-mod');
const logoutBtn = document.getElementById('forum-logout-btn');

let me = null;
let lastModTab = 'boards';
let staleUiVersion = '';

function reloadForUiUpdate() {
  try { location.reload(); } catch { /* ignore */ }
}

function hasUnsavedForumDraft() {
  const fields = document.querySelectorAll(
    '#forum-view textarea, .forum-inline-edit input[type="text"], .forum-composer-vessel input[type="text"]:not(.forum-media-alt-input):not(.forum-media-alt-edit-input)',
  );
  for (const field of fields) {
    if (field.offsetParent === null) continue;
    const val = String(field.value || '').trim();
    if (!val) continue;
    if (field.closest('.forum-post-body') !== null || val !== String(field.defaultValue || '').trim()) {
      return true;
    }
  }
  return false;
}

function tryMarkUiReload(targetVersion) {
  try {
    const raw = sessionStorage.getItem(UI_RELOAD_STORAGE_KEY);
    if (raw) {
      const prev = JSON.parse(raw);
      if (prev?.version === targetVersion && Date.now() - Number(prev.at || 0) < 30000) {
        return false;
      }
    }
    sessionStorage.setItem(UI_RELOAD_STORAGE_KEY, JSON.stringify({ version: targetVersion, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

function showUiUpdateBanner() {
  setBanner('A forum update is available (required for new media & formatting).', '', {
    label: 'Reload Now',
    onClick: reloadForUiUpdate,
  }, { uiUpdate: true });
}

function checkServerUiVersion(serverVer, { method = 'GET', allowAutoReload = false } = {}) {
  const clean = String(serverVer || '').trim();
  if (!clean || clean === FORUM_UI_VERSION) return false;
  staleUiVersion = clean;
  if (allowAutoReload && String(method).toUpperCase() === 'GET' && !hasUnsavedForumDraft() && tryMarkUiReload(clean)) {
    reloadForUiUpdate();
    return true;
  }
  if (!statusEl.hidden && statusEl.dataset.uiUpdate === '1') return false;
  if (statusEl.hidden || !statusEl.classList.contains('forum-status-banner--error')) {
    showUiUpdateBanner();
  }
  return false;
}

function enhanceMediaElements(root) {
  if (!root) return;
  for (const img of root.querySelectorAll('.forum-media-img')) {
    if (img.dataset.mediaBound === '1') continue;
    img.dataset.mediaBound = '1';
    const card = img.closest('.forum-media-card');
    const link = img.closest('.forum-media-link');
    const clearLoadError = () => {
      if (!card) return;
      card.classList.remove('forum-media-card--error');
      card.querySelector('.forum-media-error-note')?.remove();
    };
    const showLoadError = () => {
      if (!card || card.querySelector('.forum-media-error-note')) return;
      card.classList.add('forum-media-card--error');
      const note = el('div', { class: 'forum-media-error-note' },
        el('span', {}, 'Image could not be loaded. '),
        link ? el('a', {
          class: 'forum-ext-link',
          href: link.getAttribute('href') || '#',
          target: '_blank',
          rel: 'noopener noreferrer',
        }, 'Open directly') : null,
        link ? ' · ' : null,
        el('button', {
          type: 'button',
          class: 'forum-btn forum-btn--sm',
          onclick: () => {
            clearLoadError();
            const baseSrc = (img.dataset.baseSrc || img.getAttribute('src') || '').split('?')[0];
            img.dataset.baseSrc = baseSrc;
            img.src = `${baseSrc}?retry=${Date.now()}`;
          },
        }, 'Retry'),
      );
      card.appendChild(note);
    };
    img.addEventListener('load', clearLoadError);
    img.addEventListener('error', showLoadError);
  }
}

function parseSpaceRecordRef(uri) {
  const parts = String(uri || '').split('/');
  if (parts.length < 7) return null;
  const authorDid = parts[parts.length - 3];
  const rkey = parts[parts.length - 1];
  return authorDid && rkey ? { authorDid, rkey } : null;
}

function routePath(sub = '/') {
  if (sub === '/') return BASE || '/';
  return `${BASE}${sub.startsWith('/') ? sub : '/' + sub}`;
}

function parseRoute() {
  let p = window.location.pathname;
  if (p === '/forums.html') p = '/';
  else if (p === '/forums' || p === '/forums/') p = '/';
  else if (p.startsWith('/forums/')) p = p.slice('/forums'.length);

  const search = new URLSearchParams(window.location.search);
  const page = Math.max(1, parseInt(search.get('page') || '1', 10) || 1);

  if (p === '/' || p === '') return { view: 'index' };
  const boardMatch = p.match(/^\/board\/([a-z0-9-]+)\/?$/);
  if (boardMatch) return { view: 'board', slug: boardMatch[1], page, compose: search.get('compose') === '1' };
  const topicMatch = p.match(/^\/topic\/([^/]+)\/([^/]+)\/?$/);
  if (topicMatch) {
    return {
      view: 'topic',
      authorDid: decodeURIComponent(topicMatch[1]),
      rkey: decodeURIComponent(topicMatch[2]),
      page,
    };
  }
  if (p === '/members') return { view: 'members' };
  if (p === '/search') return { view: 'search', q: search.get('q') || '' };
  if (p === '/notifications' || p === '/alerts') return { view: 'notifications' };
  if (p === '/profile' || p === '/settings') return { view: 'profile' };
  if (p === '/mod') return { view: 'mod', tab: search.get('tab') || lastModTab };
  return { view: 'index' };
}

function navigate(sub) {
  const dest = routePath(sub);
  if (window.location.pathname + window.location.search + window.location.hash !== dest) {
    history.pushState(null, '', dest);
  }
  renderRoute();
}

function reauthForumAction() {
  return {
    label: 'Re-authorize Forum Space',
    onClick: async () => {
      if (!me?.handle) return;
      setBanner('Opening ATProto authentication…');
      try {
        await Auth.login(me.handle, location.href, { scopeProfile: 'forum' });
      } catch (err) {
        setBanner(err.message, 'error');
      }
    },
  };
}

function ownerManageAction() {
  return {
    label: 'Authorize Space Management',
    onClick: async () => {
      if (!me?.handle) return;
      setBanner('Opening ATProto Owner Space authorization…');
      try {
        await Auth.login(me.handle, location.href, { scopeProfile: 'owner-manage' });
      } catch (err) {
        setBanner(err.message, 'error');
      }
    },
  };
}

async function runSpaceSyncFlush({ rerender = null } = {}) {
  const res = await api('/api/admin/spaces/sync', { method: 'POST' });
  me = await api('/api/forum/me');
  if (typeof me.unreadNotifications === 'number') syncNotifBadge(me.unreadNotifications);
  if (rerender) await rerender();
  if (res.needsManageScope) {
    const count = res.pendingRemaining || me.pdsSyncPendingCount || 1;
    setBanner(
      `Cannot flush ${count} pending membership(s) to PDS: your current session lacks Owner Space Management permission.`,
      'error',
      ownerManageAction(),
    );
  } else if (Array.isArray(res.flushErrors) && res.flushErrors.length) {
    const first = res.flushErrors[0];
    setBanner(
      `PDS flush failed for @${first.handle || first.did}: ${first.error}`,
      'error',
    );
  } else if (res.pendingRemaining > 0) {
    setBanner(
      `${res.pendingRemaining} membership change(s) still pending PDS sync.`,
      'error',
    );
  } else if (res.flushedMemberships > 0) {
    setBanner(
      `Space sync complete — flushed ${res.flushedMemberships} membership change(s) to PDS.`,
      'ok',
    );
  } else {
    setBanner('Space sync complete (all memberships up to date).', 'ok');
  }
  return res;
}

function setBanner(msg = '', kind = '', action = null, opts = {}) {
  statusEl.innerHTML = '';
  delete statusEl.dataset.uiUpdate;
  if (!msg) {
    if (staleUiVersion && !opts.ignoreUiUpdate) return showUiUpdateBanner();
    statusEl.hidden = true;
    statusEl.className = 'forum-status-banner';
    return;
  }
  statusEl.hidden = false;
  if (opts.uiUpdate) statusEl.dataset.uiUpdate = '1';
  statusEl.className = `forum-status-banner${kind ? ` forum-status-banner--${kind}` : ''}`;
  statusEl.appendChild(el('span', {}, msg));
  if (action?.label && typeof action.onClick === 'function') {
    statusEl.appendChild(el('button', {
      type: 'button',
      class: 'forum-btn forum-btn--sm forum-btn--primary',
      onclick: action.onClick,
    }, action.label));
  }
}

async function api(path, init = {}) {
  const { noAutoReload = false, ...fetchInit } = init;
  const method = String(fetchInit.method || 'GET').toUpperCase();
  const res = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...fetchInit,
    headers: {
      Accept: 'application/json',
      ...(fetchInit.body ? { 'Content-Type': 'application/json' } : {}),
      ...(fetchInit.headers || {}),
    },
  });
  const payload = await res.json().catch(() => ({}));
  const serverUiVersion = res.headers.get('X-Forum-Ui-Version') || payload?.uiVersion || '';
  if (res.ok && serverUiVersion && serverUiVersion !== FORUM_UI_VERSION) {
    const reloading = checkServerUiVersion(serverUiVersion, {
      method,
      allowAutoReload: method === 'GET' && !noAutoReload,
    });
    if (reloading) return new Promise(() => {});
  }
  if (!res.ok) {
    const err = new Error(payload.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.needsReauth = Boolean(payload.needsReauth);
    err.needsManageAuth = Boolean(payload.needsManageAuth);
    err.nsfwFiltered = Boolean(payload.nsfwFiltered);
    err.boardTitle = payload.boardTitle || '';
    throw err;
  }
  return payload;
}

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtShortDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short' });
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes || 0));
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else if (v != null && v !== false) node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null) continue;
    node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return node;
}

function confirmAction(title, message, confirmLabel = 'Confirm') {
  return new Promise(resolve => {
    const dismiss = ans => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
      resolve(ans);
    };
    const onKey = e => { if (e.key === 'Escape') dismiss(false); };
    const overlay = el('div', {
      class: 'tx-confirm-overlay',
      onclick: e => { if (e.target === overlay) dismiss(false); },
    });
    const okBtn = el('button', {
      type: 'button',
      class: 'tx-confirm-btn tx-confirm-btn--danger',
      onclick: () => dismiss(true),
    }, confirmLabel);
    const dialog = el('div', { class: 'tx-confirm-dialog', role: 'alertdialog', 'aria-modal': 'true' },
      el('div', { class: 'tx-confirm-header' }, el('span', { class: 'tx-confirm-header-text' }, title)),
      el('div', { class: 'tx-confirm-body' },
        el('p', { class: 'tx-confirm-msg' }, message),
        el('div', { class: 'tx-confirm-row' },
          okBtn,
          el('button', { type: 'button', class: 'tx-confirm-btn', onclick: () => dismiss(false) }, 'Cancel'),
        ),
      ),
    );
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey);
    okBtn.focus();
  });
}

function roleBadge(role) {
  const r = role === 'owner' ? 'owner' : (role === 'admin' ? 'admin' : 'member');
  const cls = `forum-role-badge${r !== 'member' ? ` forum-role-badge--${r}` : ''}`;
  return el('span', { class: cls }, r.toUpperCase());
}

function pronounsFlair(pronouns) {
  const clean = String(pronouns || '').trim();
  if (!clean) return null;
  return el('span', { class: 'forum-pronouns-flair', title: 'Pronouns' }, clean);
}

function botBadge(isBot, botLabel = '') {
  if (!isBot) return null;
  const note = String(botLabel || '').trim();
  const title = note ? `Voluntary bot label: ${note}` : 'Voluntary bot / automated account label';
  return el('span', { class: 'forum-bot-badge', title }, 'BOT');
}

const DEFAULT_PREFS = {
  theme: 'acidburn',
  background: 'default',
  customBg: '',
  font: 'default',
  frame: 'default',
  accent: '',
  density: 'comfortable',
  showSignatures: true,
  showAvatars: true,
  nsfwMode: 'hide',
  notifyReplies: true,
  notifyQuotes: true,
  notifyMentions: true,
  autoWatchTopics: true,
};

const SKIN_PRESETS = [
  { id: 'acidburn', label: 'Acid Burn (Default)', note: 'Neon black hole & striped vessels', swatches: ['#07060d', '#bf00ff', '#00ffff'] },
  { id: 'classic-phpbb', label: 'Classic phpBB', note: 'Traditional steel-blue forum tables', swatches: ['#dce4ee', '#2b547e', '#1d4e89'] },
  { id: 'clean-dark', label: 'Midnight Slate', note: 'Calm modern dark slate reading', swatches: ['#0f141b', '#161d27', '#58a6ff'] },
  { id: 'warm-paper', label: 'Warm Paper', note: 'Daylight cream paper & rust ink', swatches: ['#f4efe6', '#fffdf9', '#9a3412'] },
  { id: 'forest-dusk', label: 'Moss & Pine', note: 'Deep emerald dusk & mint highlights', swatches: ['#0d1512', '#14201b', '#34d399'] },
  { id: 'solar-light', label: 'Solarized Cream', note: 'Crisp warm cream & azure ink', swatches: ['#fdf6e3', '#fffcf3', '#268bd2'] },
];

const ACCENT_SWATCHES = [
  { value: '', label: 'Theme Default' },
  { value: '#1d4e89', label: 'Cobalt' },
  { value: '#58a6ff', label: 'Sky Blue' },
  { value: '#059669', label: 'Emerald' },
  { value: '#d97706', label: 'Amber' },
  { value: '#dc2626', label: 'Crimson' },
  { value: '#9333ea', label: 'Violet' },
];

const FONT_OPTIONS = [
  ['default', 'Acid Burn (Orbitron + Mono)'],
  ['sans', 'Clean Sans (System UI)'],
  ['classic', 'Classic Forum (Verdana)'],
  ['serif', 'Editorial Serif (Source Serif 4)'],
  ['mono', 'Pure Monospace (JetBrains)'],
];

const VALID_THEMES = new Set(SKIN_PRESETS.map(s => s.id));
const VALID_BACKGROUNDS = new Set(['default', 'solid', 'subtle-grid', 'dots', 'canvas-dim']);
const VALID_FONTS = new Set(FONT_OPTIONS.map(([id]) => id));
const VALID_FRAMES = new Set(['default', 'clean', 'rounded']);
const VALID_DENSITIES = new Set(['compact', 'comfortable', 'spacious']);
const VALID_NSFW_MODES = new Set(['hide', 'warn', 'show']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
let activeSavedPrefs = { ...DEFAULT_PREFS };

function normalizePrefs(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  return {
    theme: VALID_THEMES.has(obj.theme) ? obj.theme : DEFAULT_PREFS.theme,
    background: VALID_BACKGROUNDS.has(obj.background) ? obj.background : DEFAULT_PREFS.background,
    customBg: typeof obj.customBg === 'string' && HEX_COLOR_RE.test(obj.customBg.trim()) ? obj.customBg.trim().toLowerCase() : '',
    font: VALID_FONTS.has(obj.font) ? obj.font : DEFAULT_PREFS.font,
    frame: VALID_FRAMES.has(obj.frame) ? obj.frame : DEFAULT_PREFS.frame,
    accent: typeof obj.accent === 'string' && HEX_COLOR_RE.test(obj.accent.trim()) ? obj.accent.trim().toLowerCase() : '',
    density: VALID_DENSITIES.has(obj.density) ? obj.density : DEFAULT_PREFS.density,
    showSignatures: obj.showSignatures !== false,
    showAvatars: obj.showAvatars !== false,
    nsfwMode: VALID_NSFW_MODES.has(obj.nsfwMode) ? obj.nsfwMode : DEFAULT_PREFS.nsfwMode,
    notifyReplies: obj.notifyReplies !== false,
    notifyQuotes: obj.notifyQuotes !== false,
    notifyMentions: obj.notifyMentions !== false,
    autoWatchTopics: obj.autoWatchTopics !== false,
  };
}

function isNsfwSessionConfirmed() {
  try { return sessionStorage.getItem('forum-nsfw-confirmed') === '1'; } catch { return false; }
}

function confirmNsfwSession() {
  try { sessionStorage.setItem('forum-nsfw-confirmed', '1'); } catch {}
}

function clearNsfwSession() {
  try { sessionStorage.removeItem('forum-nsfw-confirmed'); } catch {}
}

function nsfwModeLabel(mode) {
  if (mode === 'show') return 'Shown';
  if (mode === 'warn') return 'Warn (18+)';
  return 'Hidden';
}

function renderNsfwGate({ mode, boardTitle, onContinue }) {
  viewEl.innerHTML = '';
  const isHiddenMode = mode === 'hidden';
  const actions = el('div', { class: 'forum-postbit-actions forum-nsfw-gate-actions' });
  if (!isHiddenMode && onContinue) {
    actions.appendChild(el('button', {
      type: 'button',
      class: 'forum-btn forum-btn--primary',
      onclick: () => {
        confirmNsfwSession();
        onContinue();
      },
    }, 'Continue (18+)'));
  }
  actions.appendChild(el('button', {
    type: 'button',
    class: isHiddenMode ? 'forum-btn forum-btn--primary' : 'forum-btn',
    onclick: () => navigate('/profile'),
  }, isHiddenMode ? 'Open Content Settings' : 'Change Filter in Settings'));
  actions.appendChild(el('button', {
    type: 'button',
    class: 'forum-btn',
    onclick: () => navigate('/'),
  }, 'Back to Board Index'));

  viewEl.appendChild(el('section', { class: 'vessel forum-panel-vessel forum-nsfw-gate', 'aria-labelledby': 'nsfw-gate-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'nsfw-gate-h' }, isHiddenMode ? '// 18+ CONTENT HIDDEN' : '// 18+ / NSFW CONTENT WARNING'),
      el('div', { class: 'section-line' }),
    ),
    el('p', { class: 'forum-gate-copy' }, isHiddenMode
      ? `${boardTitle || 'This board'} is marked NSFW (18+) and is hidden by your content filter.`
      : `${boardTitle || 'This area'} contains adult / NSFW material. Confirm you are 18+ and want to view it for this session.`),
    actions,
  ));
}

function setAttrIfChanged(node, attr, val) {
  if (val == null || val === false) {
    if (node.hasAttribute(attr)) node.removeAttribute(attr);
    return;
  }
  const str = String(val);
  if (node.getAttribute(attr) !== str) node.setAttribute(attr, str);
}

function setPropIfChanged(node, prop, val) {
  if (!val) {
    if (node.style.getPropertyValue(prop)) node.style.removeProperty(prop);
    return;
  }
  const str = String(val);
  if (node.style.getPropertyValue(prop) !== str) node.style.setProperty(prop, str);
}

function applyForumPrefs(rawPrefs, targetEl = document.body) {
  if (!targetEl) return;
  const p = normalizePrefs(rawPrefs);
  setAttrIfChanged(targetEl, 'data-forum-theme', p.theme);

  const canvasMode = (p.background === 'solid' || p.background === 'subtle-grid' || p.background === 'dots' || (p.theme !== 'acidburn' && p.background === 'default'))
    ? 'off'
    : (p.background === 'canvas-dim' ? 'dim' : 'on');
  setAttrIfChanged(targetEl, 'data-forum-canvas', canvasMode);

  if (p.background === 'solid' || p.background === 'subtle-grid' || p.background === 'dots') {
    setAttrIfChanged(targetEl, 'data-forum-bg', p.background);
  } else {
    setAttrIfChanged(targetEl, 'data-forum-bg', null);
  }

  if (p.customBg && (p.background === 'solid' || p.background === 'subtle-grid' || p.background === 'dots')) {
    setPropIfChanged(targetEl, '--forum-custom-bg', p.customBg);
  } else {
    setPropIfChanged(targetEl, '--forum-custom-bg', null);
  }

  const effFrame = p.frame === 'default' ? (p.theme === 'acidburn' ? 'default' : 'clean') : p.frame;
  setAttrIfChanged(targetEl, 'data-forum-frame', effFrame !== 'default' ? effFrame : null);
  setAttrIfChanged(targetEl, 'data-forum-font', p.font !== 'default' ? p.font : null);

  if (p.accent) {
    setAttrIfChanged(targetEl, 'data-forum-accent', 'custom');
    setPropIfChanged(targetEl, '--forum-custom-accent', p.accent);
  } else {
    setAttrIfChanged(targetEl, 'data-forum-accent', null);
    setPropIfChanged(targetEl, '--forum-custom-accent', null);
  }

  setAttrIfChanged(targetEl, 'data-forum-density', p.density !== 'comfortable' ? p.density : null);
  setAttrIfChanged(targetEl, 'data-forum-sigs', p.showSignatures ? 'on' : 'off');
  setAttrIfChanged(targetEl, 'data-forum-avatars', p.showAvatars ? 'on' : 'off');

  if (targetEl === document.body && window.AcidburnMode && typeof window.AcidburnMode.setCanvasSuspended === 'function') {
    window.AcidburnMode.setCanvasSuspended(canvasMode === 'off');
  }
}

function loadLocalPrefs(did) {
  if (!did) return null;
  try {
    const raw = localStorage.getItem(`forum-prefs:${did}`);
    return raw ? normalizePrefs(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function saveLocalPrefs(did, prefs) {
  if (!did) return;
  try {
    localStorage.setItem(`forum-prefs:${did}`, JSON.stringify(normalizePrefs(prefs)));
  } catch { /* ignore quota */ }
}

function getInitials(label) {
  const clean = String(label || '?').replace(/^@+/, '').trim();
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || '?';
}

function renderAvatarEl(avatarUrl, label, extraClass = '') {
  const initials = getInitials(label);
  const fallback = el('span', {
    class: `forum-avatar ${extraClass}`.trim(),
    'aria-hidden': 'true',
  }, initials);
  if (!avatarUrl) return fallback;
  const img = el('img', {
    src: avatarUrl,
    alt: '',
    loading: 'lazy',
    class: `forum-avatar ${extraClass}`.trim(),
  });
  img.addEventListener('error', () => {
    if (img.parentNode) img.parentNode.replaceChild(fallback, img);
  });
  return img;
}

function syncNotifBadge(count) {
  const n = Math.max(0, Number(count) || 0);
  if (me) me.unreadNotifications = n;
  if (notifsCountEl) {
    notifsCountEl.textContent = n > 99 ? '99+' : String(n);
    notifsCountEl.hidden = n <= 0;
  }
  if (notifsTabEl) {
    notifsTabEl.classList.toggle('forum-tab-btn--has-unread', n > 0);
  }
}

function syncViewerStrip() {
  syncNotifBadge(me?.unreadNotifications || 0);
  if (viewerBotEl) {
    const isBot = Boolean(me?.isBot);
    const note = isBot ? String(me?.botLabel || '').trim() : '';
    viewerBotEl.hidden = !isBot;
    viewerBotEl.title = note ? `Voluntary bot label: ${note}` : 'Voluntary bot / automated account label';
  }
  if (viewerPronounsEl) {
    const cleanPronouns = String(me?.pronouns || '').trim();
    viewerPronounsEl.textContent = cleanPronouns;
    viewerPronounsEl.hidden = !cleanPronouns;
  }
  if (viewerNsfwBtn) {
    viewerNsfwBtn.textContent = `NSFW: ${nsfwModeLabel(activeSavedPrefs.nsfwMode)}`;
    viewerNsfwBtn.classList.toggle('forum-nsfw-pill--active', activeSavedPrefs.nsfwMode !== 'hide');
  }
  if (!viewerAvatarEl) return;
  viewerAvatarEl.innerHTML = '';
  const initials = getInitials(me?.handle || '?');
  if (me?.avatarUrl) {
    const img = el('img', { src: me.avatarUrl, alt: '', style: 'width:100%;height:100%;object-fit:cover;display:block;' });
    img.addEventListener('error', () => { viewerAvatarEl.textContent = initials; });
    viewerAvatarEl.appendChild(img);
  } else {
    viewerAvatarEl.textContent = initials;
  }
}

async function cropBlobOrFileToAvatar(blobOrFile) {
  const url = URL.createObjectURL(blobOrFile);
  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not decode image file'));
      image.src = url;
    });
    const size = 160;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (!sw || !sh) throw new Error('Invalid image dimensions');
    const side = Math.min(sw, sh);
    const sx = Math.floor((sw - side) / 2);
    const sy = Math.floor((sh - side) / 2);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    for (const [mime, q] of [
      ['image/webp', 0.86],
      ['image/webp', 0.72],
      ['image/webp', 0.56],
      ['image/jpeg', 0.82],
      ['image/jpeg', 0.65],
      ['image/png', 1],
    ]) {
      const dataUrl = canvas.toDataURL(mime, q);
      const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (match && ['image/webp', 'image/jpeg', 'image/png'].includes(match[1]) && match[2].length <= 63000) {
        return { avatarData: match[2], avatarMime: match[1], previewDataUrl: dataUrl };
      }
    }
    throw new Error('Could not compress avatar under 48 KB');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function wrapTextarea(textarea, before, after, placeholder) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? start;
  const selected = textarea.value.slice(start, end) || placeholder;
  const text = before + selected + after;
  textarea.value = textarea.value.slice(0, start) + text + textarea.value.slice(end);
  textarea.focus();
  textarea.setSelectionRange(start + before.length, start + before.length + selected.length);
}

function insertTextAtCursor(textarea, snippet) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? start;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  const padStart = before && !before.endsWith('\n') ? '\n' : '';
  const padEnd = after && !after.startsWith('\n') ? '\n' : '';
  const text = `${padStart}${snippet}${padEnd}`;
  textarea.value = before + text + after;
  const caret = start + text.length;
  textarea.focus();
  textarea.setSelectionRange(caret, caret);
}

function replaceMediaTagInTextarea(textarea, mediaId, nextBbcode) {
  if (!textarea || !mediaId) return false;
  const escapedId = String(mediaId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\[(video|img|audio)(?:(?:=|\\s+)[^\\]]*)?\\]\\/api\\/forum\\/media\\/${escapedId}\\[\\/\\1\\]`, 'gi');
  const val = String(textarea.value || '');
  const updated = val.replace(re, nextBbcode);
  if (updated === val) return false;
  textarea.value = updated;
  return true;
}

function extractMediaIdsFromTextarea(text) {
  const ids = new Set();
  const re = /\/api\/forum\/media\/([a-z0-9]{8,40})/gi;
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    ids.add(m[1]);
  }
  return ids;
}

function removeMediaTagFromTextarea(textarea, mediaId) {
  if (!textarea || !mediaId) return false;
  const escapedId = String(mediaId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\[(video|img|audio)(?:(?:=|\\s+)[^\\]]*)?\\]\\/api\\/forum\\/media\\/${escapedId}\\[\\/\\1\\]`, 'gi');
  const val = String(textarea.value || '');
  const updated = val.replace(re, '').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  if (updated === val) return false;
  textarea.value = updated;
  return true;
}

function buildStorageQuotaWidget(quota) {
  const pct = Math.min(100, Math.max(0, Number(quota?.percentUsed || 0)));
  const cap = Number(quota?.hardCapBytes || 9_000_000_000);
  const used = Number(quota?.usedBytes || 0);
  const remaining = Math.max(0, cap - used);
  let level = 'ok';
  let title = `Private R2 Storage: ${formatBytes(used)} / ${formatBytes(cap)} (${pct}%) · ${quota?.fileCount || 0} file(s)`;
  let detail = 'Max per file: Video (MP4/WebM) 25 MB · Image 8 MB · Audio 10 MB. Uploads auto-freeze at 9.00 GB total active storage so usage stays under R2’s 10 GB-month free tier.';
  if (!quota?.enabled) {
    level = 'warn';
    title = 'R2 media storage is not configured in this environment.';
    detail = 'Link external URLs with [url=...] instead.';
  } else if (quota?.frozen) {
    level = 'frozen';
    title = `Uploads frozen — ${formatBytes(used)} / ${formatBytes(cap)} used (${pct}%)`;
    detail = 'Reached the 9.00 GB active-storage cap (1.00 GB buffer below R2’s 10 GB-month free tier; stored files keep counting until deleted). Delete older uploads below or in Mod / Admin → Storage to unfreeze.';
  } else if (quota?.warnLevel === 'critical') {
    level = 'critical';
    title = `Storage warning: ${pct}% used (${formatBytes(remaining)} left before auto-freeze)`;
    detail = 'Active files keep counting toward the 9.00 GB cap until deleted. Delete old clips if you need room.';
  } else if (quota?.warnLevel === 'warn') {
    level = 'warn';
    title = `Approaching 9.00 GB storage limit (${pct}% used · ${formatBytes(remaining)} remaining)`;
    detail = 'Max per file: Video 25 MB · Image 8 MB · Audio 10 MB. Uploads freeze automatically at 9.00 GB.';
  }

  return el('div', { class: `forum-media-status forum-media-status--${level}` },
    el('div', { class: `forum-media-warning forum-media-warning--${level}` },
      el('strong', {}, title),
      el('span', { class: 'forum-topic-sub' }, detail),
    ),
    el('div', { class: 'forum-media-meter', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct)) },
      el('div', { class: `forum-media-meter-fill forum-media-meter-fill--${level}`, style: `width:${pct}%` }),
    ),
  );
}

function buildBbcodeBar(textarea, { allowMedia = false } = {}) {
  const buttons = [
    ['[B]', '[b]', '[/b]', 'bold'],
    ['[I]', '[i]', '[/i]', 'italic'],
    ['[U]', '[u]', '[/u]', 'underline'],
    ['[S]', '[s]', '[/s]', 'strike'],
    ['[Quote]', '[quote]', '[/quote]', 'quoted text'],
    ['[Code]', '[code]', '[/code]', 'code'],
    ['[URL]', '[url=https://]', '[/url]', 'link text'],
    ['[Spoiler]', '[spoiler]', '[/spoiler]', 'hidden text'],
    ['[NSFW]', '[nsfw]', '[/nsfw]', '18+ content', 'forum-bb-btn--nsfw'],
    ['[List]', '[list]\n[*]', '\n[/list]', 'item'],
  ];
  const bar = el('div', { class: 'forum-bbcode-bar', role: 'toolbar', 'aria-label': 'BBCode formatting' },
    buttons.map(([label, pre, post, ph, extraClass]) =>
      el('button', {
        type: 'button',
        class: extraClass ? `forum-bb-btn ${extraClass}` : 'forum-bb-btn',
        onclick: () => wrapTextarea(textarea, pre, post, ph),
      }, label),
    ),
  );
  if (!allowMedia) return bar;

  const drawer = el('div', { class: 'forum-media-drawer', hidden: true });
  const sessionUploadedIds = new Set();
  let loadedOnce = false;
  let uploading = false;

  async function refreshDrawer(statusMsg = '', statusErr = false) {
    let data;
    try {
      data = await api('/api/forum/media');
    } catch (err) {
      drawer.innerHTML = '';
      drawer.appendChild(el('div', { class: 'forum-media-warning forum-media-warning--frozen' },
        el('strong', {}, err.message || 'Unable to load attachment quota.'),
      ));
      return;
    }

    const quota = data.quota || {};
    const items = data.items || [];
    const canUpload = Boolean(quota.enabled && !quota.frozen && !uploading);

    const fileInput = el('input', {
      type: 'file',
      class: 'forum-file-input forum-media-file-input',
      accept: 'video/mp4,video/webm,image/png,image/jpeg,image/webp,image/gif,audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/webm',
      disabled: !canUpload,
    });
    const altInput = el('input', {
      type: 'text',
      class: 'forum-input forum-media-alt-input',
      maxlength: '1000',
      placeholder: 'Alt text for images/videos (optional — screen readers & ALT badge)',
      'aria-label': 'Alt text for uploaded media',
      disabled: !canUpload,
      onkeydown: e => {
        if (e.key === 'Enter') e.preventDefault();
      },
    });
    const noteEl = el('div', {
      class: `forum-media-upload-note${statusErr ? ' forum-media-upload-note--err' : ''}`,
    }, statusMsg || 'Supported: MP4/WebM video (≤ 25 MB), PNG/JPG/WebP/GIF images (≤ 8 MB), MP3/OGG/WAV/M4A audio (≤ 10 MB).');

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const mime = String(file.type || '').toLowerCase();
      const maxForType = mime.startsWith('image/')
        ? Number(quota.limits?.image || 8 * 1024 * 1024)
        : (mime.startsWith('audio/')
          ? Number(quota.limits?.audio || 10 * 1024 * 1024)
          : Number(quota.limits?.video || 25 * 1024 * 1024));
      if (!file.size) {
        noteEl.className = 'forum-media-upload-note forum-media-upload-note--err';
        noteEl.textContent = 'Cannot upload an empty file.';
        fileInput.value = '';
        return;
      }
      if (file.size > maxForType) {
        noteEl.className = 'forum-media-upload-note forum-media-upload-note--err';
        noteEl.textContent = `${file.name} (${formatBytes(file.size)}) exceeds the ${formatBytes(maxForType)} per-file limit.`;
        fileInput.value = '';
        return;
      }
      if (Number(quota.usedBytes || 0) + file.size > Number(quota.hardCapBytes || 9_000_000_000)) {
        noteEl.className = 'forum-media-upload-note forum-media-upload-note--err';
        noteEl.textContent = 'Blocked: uploading this file would exceed the 9.00 GB storage freeze cap. Delete an older file first.';
        fileInput.value = '';
        return;
      }

      const rawAlt = altInput.value.trim();
      uploading = true;
      fileInput.disabled = true;
      altInput.disabled = true;
      noteEl.className = 'forum-media-upload-note';
      noteEl.textContent = `Uploading ${file.name} (${formatBytes(file.size)}) to private R2 storage…`;
      try {
        const uploadHeaders = {
          'Content-Type': file.type || 'application/octet-stream',
          'X-Forum-Filename': encodeURIComponent(file.name || 'attachment'),
        };
        if (rawAlt) uploadHeaders['X-Forum-Alt'] = encodeURIComponent(rawAlt);
        const res = await fetch('/api/forum/media', {
          method: 'POST',
          credentials: 'same-origin',
          headers: uploadHeaders,
          body: file,
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(payload.error || `Upload failed (${res.status})`);
        sessionUploadedIds.add(payload.media.id);
        insertTextAtCursor(textarea, payload.media.bbcode);
        altInput.value = '';
        uploading = false;
        await refreshDrawer(`Attached ${payload.media.filename} (${formatBytes(payload.media.sizeBytes)}) and inserted tag.`, false);
      } catch (err) {
        uploading = false;
        await refreshDrawer(err.message || 'Upload failed.', true);
      }
    });

    drawer.innerHTML = '';
    drawer.appendChild(buildStorageQuotaWidget(quota));
    drawer.appendChild(el('div', { class: 'forum-media-alt-row' }, altInput));
    drawer.appendChild(el('div', { class: 'forum-media-upload-row' },
      el('label', { class: `forum-btn forum-btn--sm${canUpload ? ' forum-btn--primary' : ''} forum-file-label` },
        quota.frozen ? 'Uploads Frozen (9.00 GB Cap)' : 'Choose Video / Image / Audio',
        fileInput,
      ),
      noteEl,
    ));

    const draftIds = new Set([...sessionUploadedIds, ...extractMediaIdsFromTextarea(textarea.value)]);
    const draftItems = items.filter(it => draftIds.has(it.id));
    const libraryItems = items.filter(it => !draftIds.has(it.id));

    function renderMediaRow(item, { isLibrary = false } = {}) {
      const altPreview = item.altText
        ? (item.altText.length > 48 ? `${item.altText.slice(0, 45)}…` : item.altText)
        : '';
      let editRow = null;
      let editBtn = null;
      if (item.canDelete) {
        const editInput = el('input', {
          type: 'text',
          class: 'forum-input forum-media-alt-edit-input',
          maxlength: '1000',
          value: item.altText || '',
          placeholder: 'Describe this image, video, or audio clip…',
          'aria-label': `Alt text for ${item.filename}`,
        });
        const saveAltBtn = el('button', {
          type: 'button',
          class: 'forum-btn forum-btn--sm forum-btn--primary',
        }, 'Save Alt');
        const cancelAltBtn = el('button', {
          type: 'button',
          class: 'forum-btn forum-btn--sm',
          onclick: () => {
            editRow.hidden = true;
            if (editBtn) editBtn.setAttribute('aria-expanded', 'false');
          },
        }, 'Cancel');
        const saveAlt = async () => {
          saveAltBtn.disabled = true;
          cancelAltBtn.disabled = true;
          editInput.disabled = true;
          try {
            const updated = await api(`/api/forum/media/${encodeURIComponent(item.id)}`, {
              method: 'PATCH',
              body: JSON.stringify({ altText: editInput.value.trim() }),
            });
            const synced = replaceMediaTagInTextarea(textarea, item.id, updated.media.bbcode);
            await refreshDrawer(
              `Saved alt text for ${item.filename}${synced ? ' and updated composer tag' : ''}.`,
              false,
            );
          } catch (err) {
            saveAltBtn.disabled = false;
            cancelAltBtn.disabled = false;
            editInput.disabled = false;
            noteEl.className = 'forum-media-upload-note forum-media-upload-note--err';
            noteEl.textContent = err.message || 'Failed to update alt text.';
          }
        };
        saveAltBtn.addEventListener('click', saveAlt);
        editInput.addEventListener('keydown', e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            saveAlt();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            editRow.hidden = true;
            if (editBtn) editBtn.setAttribute('aria-expanded', 'false');
          }
        });
        editRow = el('div', { class: 'forum-media-alt-edit', hidden: true },
          editInput,
          saveAltBtn,
          cancelAltBtn,
        );
        editBtn = el('button', {
          type: 'button',
          class: 'forum-btn forum-btn--sm',
          'aria-expanded': 'false',
          onclick: () => {
            const opening = editRow.hidden;
            editRow.hidden = !opening;
            editBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
            if (opening) editInput.focus();
          },
        }, item.altText ? 'Edit Alt' : 'Add Alt');
      }

      const deleteMsg = isLibrary
        ? `Permanently delete ${item.filename} (${formatBytes(item.sizeBytes)}) from R2 storage? This file is from an earlier post — deleting it will break playback/images wherever it is embedded.`
        : `Delete ${item.filename} (${formatBytes(item.sizeBytes)}) from R2 storage? Any post using it will lose playback.`;

      return el('div', { class: 'forum-media-item' },
        el('div', { class: 'forum-media-item-head' },
          el('span', { class: 'forum-media-item-meta' },
            el('span', { class: 'forum-tag forum-tag--media' }, item.kind.toUpperCase()),
            el('strong', {}, item.filename),
            el('span', { class: 'forum-topic-sub' }, ` · ${formatBytes(item.sizeBytes)}`),
            altPreview ? el('span', { class: 'forum-tag forum-tag--alt', title: item.altText }, `ALT: ${altPreview}`) : null,
          ),
          el('div', { class: 'forum-postbit-actions' },
            el('button', {
              type: 'button',
              class: 'forum-btn forum-btn--sm',
              onclick: async () => {
                sessionUploadedIds.add(item.id);
                insertTextAtCursor(textarea, item.bbcode);
                if (isLibrary) {
                  await refreshDrawer(`Inserted ${item.filename} into this post.`, false);
                }
              },
            }, 'Insert Tag'),
            editBtn,
            item.canDelete ? el('button', {
              type: 'button',
              class: 'forum-btn forum-btn--sm forum-btn--danger',
              onclick: async () => {
                const heading = isLibrary ? '[ DELETE FROM R2 STORAGE ]' : '[ DELETE ATTACHMENT ]';
                if (!await confirmAction(heading, deleteMsg, 'Delete')) return;
                await api(`/api/forum/media/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
                sessionUploadedIds.delete(item.id);
                removeMediaTagFromTextarea(textarea, item.id);
                await refreshDrawer(`Deleted ${item.filename} (${formatBytes(item.sizeBytes)}) — storage freed.`, false);
              },
            }, isLibrary ? 'Delete from R2' : 'Delete') : null,
          ),
        ),
        editRow,
      );
    }

    if (draftItems.length) {
      drawer.appendChild(el('div', { class: 'forum-media-section-label' }, `Attached to this post (${draftItems.length})`));
      const draftList = el('div', { class: 'forum-media-list forum-media-draft-list' });
      for (const item of draftItems) draftList.appendChild(renderMediaRow(item, { isLibrary: false }));
      drawer.appendChild(draftList);
    }

    if (libraryItems.length) {
      const libList = el('div', { class: 'forum-media-list forum-media-library-list' });
      for (const item of libraryItems.slice(0, 12)) libList.appendChild(renderMediaRow(item, { isLibrary: true }));
      drawer.appendChild(el('details', { class: 'forum-media-library' },
        el('summary', { class: 'forum-media-library-summary' }, `Previous uploads (${libraryItems.length}) — not attached to this post`),
        el('p', { class: 'forum-media-library-note' }, 'Files below are from earlier posts and are NOT attached unless you click Insert Tag. Deleting a file here permanently removes it from R2 and breaks older posts that use it.'),
        libList,
      ));
    }
  }

  const toggleBtn = el('button', {
    type: 'button',
    class: 'forum-bb-btn forum-bb-btn--media',
    'aria-expanded': 'false',
    onclick: async () => {
      const opening = drawer.hidden;
      drawer.hidden = !opening;
      toggleBtn.setAttribute('aria-expanded', opening ? 'true' : 'false');
      toggleBtn.classList.toggle('active', opening);
      if (opening && !loadedOnce) {
        loadedOnce = true;
        drawer.innerHTML = '<div class="forum-topic-sub">Checking R2 storage quota…</div>';
        await refreshDrawer();
      } else if (opening) {
        await refreshDrawer();
      }
    },
  }, 'Attach Media');
  bar.appendChild(toggleBtn);
  return el('div', { class: 'forum-bbcode-wrap' }, bar, drawer);
}

function setBreadcrumbs(items) {
  breadcrumbsEl.innerHTML = '';
  items.forEach((item, idx) => {
    if (idx > 0) breadcrumbsEl.appendChild(el('span', { 'aria-hidden': 'true' }, ' / '));
    if (item.sub) {
      breadcrumbsEl.appendChild(el('a', {
        href: routePath(item.sub),
        onclick: e => { e.preventDefault(); navigate(item.sub); },
      }, item.label));
    } else {
      breadcrumbsEl.appendChild(el('span', {}, item.label));
    }
  });
}

function updateSubnav(activeView) {
  document.querySelectorAll('.forum-tab-btn[data-nav]').forEach(a => {
    const key = a.dataset.nav;
    const targetSub = key === 'index' ? '/' : `/${key}`;
    a.setAttribute('href', routePath(targetSub));
    a.classList.toggle('active', key === activeView || (key === 'index' && (activeView === 'board' || activeView === 'topic')));
  });
}

function renderGate() {
  shellEl.hidden = true;
  gateEl.hidden = false;
  gateActions.innerHTML = '';
  gateActions.hidden = true;

  if (!me?.authenticated) {
    loginForm.hidden = false;
    gateCopy.textContent = 'This classic bulletin board lives inside an invite-only ATProto Space. Sign in with an invited ATProto account to view boards and participate.';
    gateStatus.textContent = me?.spaceUri ? `Space: ${me.spaceUri}` : '';
    return;
  }

  loginForm.hidden = true;
  gateCopy.textContent = `Signed in as @${me.handle} (${me.did}), which is not currently on the invite list for this private forum Space.`;
  gateStatus.textContent = `Ask the space owner or an administrator to invite @${me.handle}.`;
  gateActions.hidden = false;

  if (!me.hasSpaceScope) {
    gateActions.appendChild(el('button', {
      type: 'button',
      class: 'forum-btn forum-btn--primary',
      onclick: async () => {
        gateStatus.textContent = 'Opening ATProto authentication…';
        try {
          await Auth.login(me.handle, location.href, { scopeProfile: 'forum' });
        } catch (err) {
          gateStatus.textContent = err.message;
        }
      },
    }, 'Re-authorize with Forum Space'));
  }
  gateActions.appendChild(el('button', {
    type: 'button',
    class: 'forum-btn',
    onclick: async () => { await Auth.logout(); location.reload(); },
  }, 'Sign out'));
}

/* ── Shared Board Hierarchy + Row Builders ── */
function orderBoardsHierarchically(boards = []) {
  const bySlug = new Map(boards.map(b => [b.slug, b]));
  const childrenByParent = new Map();
  const topLevel = [];
  for (const b of boards) {
    if (b.parentSlug && bySlug.has(b.parentSlug)) {
      if (!childrenByParent.has(b.parentSlug)) childrenByParent.set(b.parentSlug, []);
      childrenByParent.get(b.parentSlug).push(b);
    } else {
      topLevel.push(b);
    }
  }
  const flatHierarchy = [];
  for (const b of topLevel) {
    flatHierarchy.push(b);
    for (const child of childrenByParent.get(b.slug) || []) {
      flatHierarchy.push(child);
    }
  }
  return { bySlug, topLevel, childrenByParent, flatHierarchy };
}

function pickLatestTopic(boardsList) {
  let latest = null;
  for (const item of boardsList) {
    const candidate = item?.lastTopic;
    if (!candidate) continue;
    if (!latest || String(candidate.lastPostAt || '') > String(latest.lastPostAt || '')) {
      latest = candidate;
    }
  }
  return latest;
}

function buildBoardRow(b, subforums = []) {
  const totalTopics = (b.topicCount || 0) + subforums.reduce((acc, s) => acc + (s.topicCount || 0), 0);
  const totalPosts = (b.postCount || 0) + subforums.reduce((acc, s) => acc + (s.postCount || 0), 0);
  const latestPool = (activeSavedPrefs.nsfwMode === 'warn' && !b.nsfw)
    ? [b, ...subforums.filter(s => !s.nsfw)]
    : [b, ...subforums];
  const latestTopic = pickLatestTopic(latestPool);

  const lastCell = el('div', { class: 'forum-last-cell' });
  if (latestTopic?.redacted) {
    lastCell.appendChild(el('div', { class: 'forum-last-empty' }, latestTopic.title));
    lastCell.appendChild(el('button', {
      type: 'button',
      class: 'forum-btn forum-btn--sm forum-board-cta',
      onclick: () => navigate(`/board/${b.slug}`),
    }, 'Open Board'));
  } else if (latestTopic) {
    const ref = parseSpaceRecordRef(latestTopic.uri);
    if (ref) {
      const href = `/topic/${encodeURIComponent(ref.authorDid)}/${encodeURIComponent(ref.rkey)}`;
      lastCell.appendChild(el('a', {
        class: 'forum-last-link',
        href: routePath(href),
        onclick: e => {
          e.preventDefault();
          navigate(href);
        },
      }, latestTopic.title));
    } else {
      lastCell.appendChild(el('div', { class: 'forum-last-link' }, latestTopic.title));
    }
    lastCell.appendChild(el('div', {}, `by @${latestTopic.authorHandle} · ${fmtDate(latestTopic.lastPostAt)}`));
  } else {
    lastCell.appendChild(el('div', { class: 'forum-last-empty' }, 'No topics yet'));
    if (!b.locked || me.isAdmin) {
      lastCell.appendChild(el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--sm forum-btn--primary forum-board-cta',
        onclick: () => navigate(`/board/${b.slug}?compose=1`),
      }, '+ New Topic'));
    } else {
      lastCell.appendChild(el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--sm forum-board-cta',
        onclick: () => navigate(`/board/${b.slug}`),
      }, 'View Board'));
    }
  }

  const subRow = subforums.length
    ? el('div', { class: 'forum-subforums-row' },
        el('span', { class: 'forum-subforums-label' }, 'Subforums:'),
        subforums.map(sub => el('a', {
          class: `forum-subforum-chip${sub.nsfw ? ' forum-subforum-chip--nsfw' : ''}`,
          href: routePath(`/board/${sub.slug}`),
          onclick: e => {
            e.preventDefault();
            e.stopPropagation();
            navigate(`/board/${sub.slug}`);
          },
        }, `${sub.locked ? '✖' : '◈'} ${sub.title}${sub.nsfw ? ' (18+)' : ''}${sub.hasUnread ? ' · NEW' : ''}`)),
      )
    : null;

  const boardHasUnread = Boolean(b.hasUnread || subforums.some(s => s.hasUnread));

  return el('div', {
    class: 'forum-board-row forum-board-row--clickable',
    onclick: e => {
      if (e.target.closest('a, button')) return;
      navigate(`/board/${b.slug}`);
    },
  },
    el('div', { class: 'forum-board-ident' },
      el('div', { class: 'forum-board-glyph', 'aria-hidden': 'true' }, b.locked ? '✖' : '◈'),
      el('div', { class: 'forum-board-info' },
        el('a', {
          class: 'forum-board-title',
          href: routePath(`/board/${b.slug}`),
          onclick: e => { e.preventDefault(); navigate(`/board/${b.slug}`); },
        }, b.title),
        boardHasUnread ? el('span', { class: 'forum-tag forum-tag--new', style: 'margin-left:8px' }, 'NEW') : null,
        b.nsfw ? el('span', { class: 'forum-tag forum-tag--nsfw', style: 'margin-left:8px' }, '18+ NSFW') : null,
        b.locked ? el('span', { class: 'forum-tag forum-tag--lock', style: 'margin-left:8px' }, 'LOCKED') : null,
        el('p', { class: 'forum-board-desc' }, b.description),
        subRow,
      ),
    ),
    el('div', { class: 'forum-col-stat' }, el('span', { class: 'forum-col-stat-label' }, 'Topics:'), String(totalTopics)),
    el('div', { class: 'forum-col-stat' }, el('span', { class: 'forum-col-stat-label' }, 'Posts:'), String(totalPosts)),
    lastCell,
  );
}

/* ── View: Board Index ── */
async function renderIndex() {
  updateSubnav('index');
  setBreadcrumbs([{ label: 'Board Index' }]);
  viewEl.innerHTML = '<div class="vessel forum-panel-vessel">Loading boards…</div>';
  const data = await api('/api/forum/index');
  if (typeof data.unreadNotifications === 'number') syncNotifBadge(data.unreadNotifications);
  viewEl.innerHTML = '';

  const { topLevel, childrenByParent } = orderBoardsHierarchically(data.boards || []);
  const grouped = new Map();
  for (const b of topLevel) {
    if (!grouped.has(b.category)) grouped.set(b.category, []);
    grouped.get(b.category).push(b);
  }

  if (grouped.size === 0) {
    const emptyBox = el('section', { class: 'vessel forum-panel-vessel' },
      el('div', { class: 'section-header forum-cat-header' },
        el('h2', {}, '// NO BOARDS YET'),
        el('div', { class: 'section-line' }),
      ),
      el('p', { class: 'forum-gate-copy' }, 'No boards have been created in this forum Space yet.'),
    );
    if (me.isOwner) {
      emptyBox.appendChild(el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--primary',
        onclick: () => navigate('/mod?tab=admins'),
      }, 'Open Space Bootstrap'));
    }
    viewEl.appendChild(emptyBox);
  }

  let catIdx = 0;
  for (const [catName, boards] of grouped.entries()) {
    const headingId = `forum-cat-${catIdx++}`;
    const sec = el('section', { class: 'vessel forum-cat-vessel', 'aria-labelledby': headingId },
      el('div', { class: 'section-header forum-cat-header' },
        el('h2', { id: headingId }, `// ${catName}`),
        el('div', { class: 'section-line' }),
      ),
      el('div', { class: 'forum-table-head' },
        el('span', {}, 'Board'),
        el('span', {}, 'Topics'),
        el('span', {}, 'Posts'),
        el('span', {}, 'Last Post'),
      ),
    );

    for (const b of boards) {
      sec.appendChild(buildBoardRow(b, childrenByParent.get(b.slug) || []));
    }

    viewEl.appendChild(sec);
  }

  const statsSec = el('section', { class: 'vessel forum-stats-vessel', 'aria-labelledby': 'forum-stats-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'forum-stats-h' }, '// BOARD TELEMETRY'),
      el('div', { class: 'section-line' }),
    ),
    el('div', { class: 'forum-stats-grid' },
      el('span', {}, el('strong', {}, String(data.stats?.topics || 0)), ' Topics'),
      el('span', {}, el('strong', {}, String(data.stats?.posts || 0)), ' Posts'),
      el('span', {}, el('strong', {}, String(data.stats?.members || 0)), ' Members'),
      el('span', {},
        'NSFW: ',
        el('strong', {}, nsfwModeLabel(activeSavedPrefs.nsfwMode)),
        ' · ',
        el('a', {
          class: 'forum-last-link',
          style: 'display:inline',
          href: routePath('/profile'),
          onclick: e => { e.preventDefault(); navigate('/profile'); },
        }, 'Filter Settings'),
      ),
      el('span', {}, 'Space: ', me.spaceUri),
      el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--sm',
        onclick: async () => {
          await api('/api/forum/mark-read', { method: 'POST', body: '{}' });
          await renderIndex();
        },
      }, 'Mark All Read'),
    ),
  );
  viewEl.appendChild(statsSec);
}

/* ── View: Board Topic Listing + New Topic Composer ── */
async function renderBoard(slug, page, compose = false) {
  updateSubnav('board');
  viewEl.innerHTML = '<div class="vessel forum-panel-vessel">Loading topics…</div>';
  let data;
  try {
    data = await api(`/api/forum/boards/${encodeURIComponent(slug)}?page=${page}`);
  } catch (err) {
    if (err.nsfwFiltered) {
      setBreadcrumbs([{ label: 'Board Index', sub: '/' }, { label: err.boardTitle || 'NSFW Content' }]);
      renderNsfwGate({ mode: 'hidden', boardTitle: err.boardTitle });
      return;
    }
    throw err;
  }
  const { board, topics, totalPages } = data;
  const subforums = Array.isArray(data.subforums) ? data.subforums : [];
  const crumbs = [{ label: 'Board Index', sub: '/' }];
  if (data.parentBoard) {
    crumbs.push({ label: data.parentBoard.title, sub: `/board/${data.parentBoard.slug}` });
  }
  crumbs.push({ label: board.title });
  setBreadcrumbs(crumbs);
  if (board.nsfw && activeSavedPrefs.nsfwMode === 'warn' && !isNsfwSessionConfirmed()) {
    renderNsfwGate({ mode: 'warn', boardTitle: board.title, onContinue: () => renderBoard(slug, page, compose) });
    return;
  }
  viewEl.innerHTML = '';

  const canPost = !board.locked || me.isAdmin;
  let composerWrap = null;
  const openComposer = () => {
    if (!composerWrap) return;
    composerWrap.hidden = false;
    const inp = composerWrap.querySelector('input[name="title"]');
    if (inp) {
      inp.focus();
      composerWrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const newTopicBtn = canPost
    ? el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--primary',
        onclick: () => {
          if (composerWrap.hidden) openComposer();
          else composerWrap.hidden = true;
        },
      }, '+ New Topic')
    : null;

  const subSec = subforums.length
    ? el('div', { class: 'forum-subforums-section', 'aria-label': 'Subforums' },
        el('div', { class: 'forum-subforums-heading' }, '// SUBFORUMS'),
        el('div', { class: 'forum-table-head' },
          el('span', {}, 'Subforum'),
          el('span', {}, 'Topics'),
          el('span', {}, 'Posts'),
          el('span', {}, 'Last Post'),
        ),
        ...subforums.map(sub => buildBoardRow(sub, [])),
      )
    : null;

  const panel = el('section', { class: 'vessel forum-cat-vessel', 'aria-labelledby': 'board-title-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'board-title-h' }, `// ${board.title.toUpperCase()}`),
      el('div', { class: 'section-line' }),
    ),
    el('p', { class: 'forum-board-desc', style: 'margin-bottom:12px' }, board.description),
    subSec,
    el('div', { class: 'forum-toolbar' },
      el('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap' },
        newTopicBtn || el('span', { class: 'forum-tag forum-tag--lock' }, 'Board Locked'),
        el('button', {
          type: 'button',
          class: 'forum-btn forum-btn--sm',
          onclick: async () => {
            await api('/api/forum/mark-read', { method: 'POST', body: JSON.stringify({ boardSlug: slug }) });
            await renderBoard(slug, page, false);
          },
        }, 'Mark Board Read'),
        board.nsfw ? el('span', { class: 'forum-tag forum-tag--nsfw' }, '18+ NSFW') : null,
      ),
      el('span', { class: 'forum-topic-sub' }, `Page ${data.page} of ${totalPages} (${data.totalTopics} topics)`),
    ),
  );

  // Collapsible New Topic composer
  const titleInp = el('input', { type: 'text', name: 'title', class: 'forum-input', maxlength: '200', required: true, placeholder: 'Topic subject...' });
  const bodyTa = el('textarea', { name: 'body', class: 'forum-textarea', rows: '6', required: true, placeholder: 'Write your opening post ([spoiler], ||spoiler||, [nsfw] supported)...' });
  const postBtn = el('button', { type: 'submit', class: 'forum-btn forum-btn--primary' }, 'Post Topic');
  composerWrap = el('form', {
    class: 'forum-composer-vessel',
    hidden: true,
    style: 'border:1px solid var(--stroke);margin-bottom:14px;',
    onsubmit: async e => {
      e.preventDefault();
      postBtn.disabled = true;
      setBanner('Publishing topic to your ATProto Space repo…');
      try {
        const created = await api('/api/forum/topics', {
          method: 'POST',
          body: JSON.stringify({ boardSlug: slug, title: titleInp.value.trim(), body: bodyTa.value.trim() }),
        });
        setBanner('');
        navigate(`/topic/${encodeURIComponent(me.did)}/${encodeURIComponent(created.rkey)}`);
      } catch (err) {
        setBanner(err.message, 'error', err.needsReauth ? reauthForumAction() : null);
        postBtn.disabled = false;
      }
    },
  },
    el('div', { class: 'forum-form-stack' },
      el('label', { class: 'forum-field-label' }, 'Subject', titleInp),
      el('div', { class: 'forum-field-label' }, 'Message', buildBbcodeBar(bodyTa, { allowMedia: true }), bodyTa),
      el('div', { class: 'forum-toolbar', style: 'margin-bottom:0' },
        postBtn,
        el('button', { type: 'button', class: 'forum-btn', onclick: () => { composerWrap.hidden = true; } }, 'Cancel'),
      ),
    ),
  );
  panel.appendChild(composerWrap);

  panel.appendChild(el('div', { class: 'forum-topic-head' },
    el('span', {}, 'Topic'),
    el('span', {}, 'Replies'),
    el('span', {}, 'Last Post'),
  ));

  if (!topics.length) {
    panel.appendChild(el('div', { class: 'forum-empty-board' },
      el('p', { class: 'forum-gate-copy', style: 'margin:0' },
        board.locked && !me.isAdmin
          ? 'No topics in this board yet. This board is locked for new posts.'
          : 'No topics in this board yet.'),
      canPost ? el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--primary forum-btn--sm',
        onclick: openComposer,
      }, '+ Start First Topic') : null,
    ));
  } else {
    for (const t of topics) {
      const tags = el('span', { class: 'forum-topic-tags' });
      if (t.unread) tags.appendChild(el('span', { class: 'forum-tag forum-tag--new' }, 'NEW'));
      if (t.watching) tags.appendChild(el('span', { class: 'forum-tag forum-tag--watch' }, 'WATCHING'));
      if (t.announcement) tags.appendChild(el('span', { class: 'forum-tag forum-tag--ann' }, 'ANN'));
      if (t.pinned) tags.appendChild(el('span', { class: 'forum-tag forum-tag--pin' }, 'PIN'));
      if (t.locked) tags.appendChild(el('span', { class: 'forum-tag forum-tag--lock' }, 'LOCK'));
      if (t.hidden) tags.appendChild(el('span', { class: 'forum-tag forum-tag--ann' }, 'HIDDEN'));

      const href = `/topic/${encodeURIComponent(t.authorDid)}/${encodeURIComponent(t.rkey)}`;
      panel.appendChild(el('div', {
        class: `forum-topic-row forum-topic-row--clickable${t.hidden ? ' forum-topic-row--hidden' : ''}`,
        onclick: e => {
          if (e.target.closest('a, button')) return;
          navigate(href);
        },
      },
        el('div', { class: 'forum-topic-main' },
          tags,
          el('a', {
            class: 'forum-topic-link',
            href: routePath(href),
            onclick: e => { e.preventDefault(); navigate(href); },
          }, t.title),
          el('div', { class: 'forum-topic-sub' },
            `by @${t.authorHandle}`,
            t.authorProfile?.isBot ? ' ' : null,
            botBadge(t.authorProfile?.isBot, t.authorProfile?.botLabel),
            ` · ${fmtDate(t.createdAt)}`,
          ),
        ),
        el('div', { class: 'forum-col-stat' }, el('span', { class: 'forum-col-stat-label' }, 'Replies:'), String(t.replyCount)),
        el('div', { class: 'forum-last-cell' },
          el('div', {}, `@${t.lastPostAuthorHandle}`),
          el('div', {}, fmtDate(t.lastPostAt)),
        ),
      ));
    }
  }

  if (totalPages > 1) {
    const pager = el('div', { class: 'forum-pager' });
    for (let p = 1; p <= totalPages; p++) {
      pager.appendChild(el('button', {
        type: 'button',
        class: `forum-btn forum-btn--sm${p === page ? ' forum-btn--primary' : ''}`,
        onclick: () => navigate(`/board/${slug}?page=${p}`),
      }, String(p)));
    }
    panel.appendChild(pager);
  }

  viewEl.appendChild(panel);
  if (canPost && compose) openComposer();
}

/* ── Classic Postbit Builder (shared by OP + replies) ── */
function buildPostbit(item, { isOp, postNumber, board, topic, onQuote, onRefresh }) {
  const isAuthor = item.authorDid === me.did;
  const prof = item.authorProfile || {};
  const postbit = el('article', {
    class: `vessel forum-postbit${item.hidden ? ' forum-postbit--hidden' : ''}`,
    id: `post-${item.rkey}`,
  });

  const authorCol = el('aside', { class: 'forum-postbit-author' },
    renderAvatarEl(prof.avatarUrl, prof.displayName || item.authorHandle, 'forum-avatar--postbit forum-postbit-avatar'),
    el('span', { class: 'forum-author-handle' }, '@' + item.authorHandle),
    prof.displayName ? el('div', { class: 'forum-author-display' }, prof.displayName) : null,
    el('div', { class: 'forum-flair-row' },
      roleBadge(prof.role),
      botBadge(prof.isBot, prof.botLabel),
      pronounsFlair(prof.pronouns),
    ),
    prof.title ? el('div', { class: 'forum-author-rank' }, prof.title) : null,
    el('div', { class: 'forum-author-meta' },
      el('div', {}, `Posts: ${prof.postCount || 0}`),
      el('div', {}, `Joined: ${fmtShortDate(prof.joinedAt)}`),
      prof.location ? el('div', {}, `Loc: ${prof.location}`) : null,
      prof.isBot && prof.botLabel ? el('div', { class: 'forum-bot-meta' }, `Bot: ${prof.botLabel}`) : null,
    ),
  );

  const actions = el('div', { class: 'forum-postbit-actions' });
  if (!topic.locked && !board?.locked) {
    actions.appendChild(el('button', {
      type: 'button',
      class: 'forum-btn forum-btn--sm',
      onclick: () => onQuote(item.authorHandle, item.body, item.uri),
    }, 'Quote'));
  }

  const bodyEl = el('div', { class: 'forum-post-body' });
  bodyEl.innerHTML = renderForumMarkup(item.body, { nsfwMode: activeSavedPrefs.nsfwMode });
  enhanceMediaElements(bodyEl);

  if (isAuthor) {
    actions.appendChild(el('button', {
      type: 'button',
      class: 'forum-btn forum-btn--sm',
      onclick: () => {
        const titleEdit = isOp ? el('input', { type: 'text', class: 'forum-input', value: item.title, maxlength: '200' }) : null;
        const bodyEdit = el('textarea', { class: 'forum-textarea', rows: '5' }, item.body);
        const saveBtn = el('button', {
          type: 'button',
          class: 'forum-btn forum-btn--sm forum-btn--primary',
          onclick: async () => {
            saveBtn.disabled = true;
            try {
              if (isOp) {
                await api(`/api/forum/topics/${encodeURIComponent(item.authorDid)}/${encodeURIComponent(item.rkey)}`, {
                  method: 'PUT',
                  body: JSON.stringify({ title: titleEdit.value.trim(), body: bodyEdit.value.trim() }),
                });
              } else {
                await api(`/api/forum/posts/${encodeURIComponent(item.authorDid)}/${encodeURIComponent(item.rkey)}`, {
                  method: 'PUT',
                  body: JSON.stringify({ body: bodyEdit.value.trim() }),
                });
              }
              await onRefresh();
            } catch (err) {
              setBanner(err.message, 'error');
              saveBtn.disabled = false;
            }
          },
        }, 'Save');
        bodyEl.innerHTML = '';
        bodyEl.appendChild(el('div', { class: 'forum-form-stack' },
          titleEdit ? el('label', { class: 'forum-field-label' }, 'Title', titleEdit) : null,
          buildBbcodeBar(bodyEdit, { allowMedia: true }),
          bodyEdit,
          el('div', { class: 'forum-postbit-actions' },
            saveBtn,
            el('button', { type: 'button', class: 'forum-btn forum-btn--sm', onclick: onRefresh }, 'Cancel'),
          ),
        ));
      },
    }, 'Edit'));

    actions.appendChild(el('button', {
      type: 'button',
      class: 'forum-btn forum-btn--sm forum-btn--danger',
      onclick: async () => {
        const msg = isOp ? 'Delete this entire topic from your Space repo?' : 'Delete this reply from your Space repo?';
        if (!await confirmAction('[ DELETE POST ]', msg, 'Delete')) return;
        try {
          const endpoint = isOp
            ? `/api/forum/topics/${encodeURIComponent(item.authorDid)}/${encodeURIComponent(item.rkey)}`
            : `/api/forum/posts/${encodeURIComponent(item.authorDid)}/${encodeURIComponent(item.rkey)}`;
          await api(endpoint, { method: 'DELETE' });
          if (isOp) navigate(`/board/${topic.boardSlug}`);
          else await onRefresh();
        } catch (err) {
          setBanner(err.message, 'error');
        }
      },
    }, 'Delete'));
  }

  if (me.isAdmin && !isOp) {
    actions.appendChild(el('button', {
      type: 'button',
      class: 'forum-btn forum-btn--sm',
      onclick: async () => {
        try {
          await api('/api/forum/mod/action', {
            method: 'POST',
            body: JSON.stringify({ action: item.hidden ? 'unhide' : 'hide', targetUri: item.uri }),
          });
          await onRefresh();
        } catch (err) {
          setBanner(err.message, 'error');
        }
      },
    }, item.hidden ? 'Unhide' : 'Hide'));
  }

  const timeText = `#${postNumber} · ${fmtDate(item.createdAt)}${item.updatedAt ? ' (edited)' : ''}${item.hidden ? ' [HIDDEN]' : ''}`;
  const mainCol = el('div', { class: 'forum-postbit-main' },
    el('div', { class: 'forum-postbit-bar' }, el('span', {}, timeText), actions),
    bodyEl,
  );

  if (prof.signature) {
    const sig = el('div', { class: 'forum-signature' });
    sig.innerHTML = renderForumMarkup(prof.signature, { nsfwMode: activeSavedPrefs.nsfwMode });
    enhanceMediaElements(sig);
    mainCol.appendChild(sig);
  }

  postbit.appendChild(authorCol);
  postbit.appendChild(mainCol);
  return postbit;
}

/* ── View: Topic Thread ── */
async function renderTopic(authorDid, rkey, page) {
  updateSubnav('topic');
  viewEl.innerHTML = '<div class="vessel forum-panel-vessel">Loading thread…</div>';
  let data;
  try {
    data = await api(`/api/forum/topics/${encodeURIComponent(authorDid)}/${encodeURIComponent(rkey)}?page=${page}`);
  } catch (err) {
    if (err.nsfwFiltered) {
      setBreadcrumbs([{ label: 'Board Index', sub: '/' }, { label: err.boardTitle || 'NSFW Content' }]);
      renderNsfwGate({ mode: 'hidden', boardTitle: err.boardTitle });
      return;
    }
    throw err;
  }
  const { board, topic, posts, boards, totalPages } = data;
  if (typeof data.unreadNotifications === 'number') syncNotifBadge(data.unreadNotifications);
  const crumbs = [{ label: 'Board Index', sub: '/' }];
  if (data.parentBoard) {
    crumbs.push({ label: data.parentBoard.title, sub: `/board/${data.parentBoard.slug}` });
  }
  crumbs.push({ label: board?.title || topic.boardSlug, sub: `/board/${topic.boardSlug}` });
  crumbs.push({ label: topic.title });
  setBreadcrumbs(crumbs);
  if (board?.nsfw && activeSavedPrefs.nsfwMode === 'warn' && !isNsfwSessionConfirmed()) {
    renderNsfwGate({ mode: 'warn', boardTitle: board.title, onContinue: () => renderTopic(authorDid, rkey, page) });
    return;
  }
  viewEl.innerHTML = '';

  let isWatching = Boolean(data.watching ?? topic.watching);
  const watchBtn = el('button', {
    type: 'button',
    id: 'forum-watch-btn',
    class: `forum-btn forum-btn--sm${isWatching ? ' forum-btn--primary' : ''}`,
    'aria-pressed': isWatching ? 'true' : 'false',
    onclick: async () => {
      watchBtn.disabled = true;
      try {
        const res = await api(`/api/forum/topics/${encodeURIComponent(authorDid)}/${encodeURIComponent(rkey)}/watch`, {
          method: isWatching ? 'DELETE' : 'POST',
        });
        isWatching = Boolean(res.watching);
        watchBtn.textContent = isWatching ? 'Watching ✓' : 'Watch';
        watchBtn.className = `forum-btn forum-btn--sm${isWatching ? ' forum-btn--primary' : ''}`;
        watchBtn.setAttribute('aria-pressed', isWatching ? 'true' : 'false');
      } catch (err) {
        setBanner(err.message, 'error');
      } finally {
        watchBtn.disabled = false;
      }
    },
  }, isWatching ? 'Watching ✓' : 'Watch');

  const headSec = el('section', { class: 'vessel forum-thread-head', 'aria-labelledby': 'topic-head-title' },
    el('div', { class: 'forum-topic-tags', style: 'margin-bottom:8px' },
      board?.nsfw ? el('span', { class: 'forum-tag forum-tag--nsfw' }, '18+ NSFW') : null,
      topic.announcement ? el('span', { class: 'forum-tag forum-tag--ann' }, 'ANNOUNCEMENT') : null,
      topic.pinned ? el('span', { class: 'forum-tag forum-tag--pin' }, 'PINNED') : null,
      topic.locked ? el('span', { class: 'forum-tag forum-tag--lock' }, 'LOCKED') : null,
      topic.hidden ? el('span', { class: 'forum-tag forum-tag--ann' }, 'HIDDEN') : null,
    ),
    el('div', { class: 'forum-thread-title-row' },
      el('h1', { id: 'topic-head-title', class: 'forum-thread-title' }, topic.title),
      watchBtn,
    ),
  );

  const reloadThread = () => renderTopic(authorDid, rkey, page);

  if (me.isAdmin) {
    const modBar = el('div', { class: 'forum-mod-bar' });
    const modActions = [
      [topic.pinned ? 'unpin' : 'pin', topic.pinned ? 'Unpin' : 'Pin'],
      [topic.announcement ? 'unannounce' : 'announce', topic.announcement ? 'Unannounce' : 'Announce'],
      [topic.locked ? 'unlock' : 'lock', topic.locked ? 'Unlock' : 'Lock'],
      [topic.hidden ? 'unhide' : 'hide', topic.hidden ? 'Unhide Topic' : 'Hide Topic'],
    ];
    for (const [act, label] of modActions) {
      modBar.appendChild(el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--sm',
        onclick: async () => {
          try {
            await api('/api/forum/mod/action', { method: 'POST', body: JSON.stringify({ action: act, targetUri: topic.uri }) });
            await reloadThread();
          } catch (err) {
            setBanner(err.message, 'error');
          }
        },
      }, label));
    }

    const { flatHierarchy: orderedMoveBoards } = orderBoardsHierarchically(boards || []);
    const moveSel = el('select', { class: 'forum-select', 'aria-label': 'Move topic to board' },
      orderedMoveBoards.map(b => el(
        'option',
        { value: b.slug, selected: b.slug === topic.boardSlug },
        b.parentSlug ? `↳ ${b.title}` : b.title,
      )),
    );
    modBar.appendChild(el('div', { class: 'forum-mod-move' },
      moveSel,
      el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--sm',
        onclick: async () => {
          try {
            await api('/api/forum/mod/action', {
              method: 'POST',
              body: JSON.stringify({ action: 'move', targetUri: topic.uri, targetBoardSlug: moveSel.value }),
            });
            await reloadThread();
          } catch (err) {
            setBanner(err.message, 'error');
          }
        },
      }, 'Move'),
    ));
    headSec.appendChild(modBar);
  }

  viewEl.appendChild(headSec);

  const replyTa = el('textarea', {
    class: 'forum-textarea',
    rows: '5',
    placeholder: 'Write your reply ([spoiler], ||spoiler||, [nsfw] supported)...',
    required: true,
  });
  let quoteUri = null;
  const onQuote = (who, body, uri) => {
    quoteUri = uri;
    const stripped = String(body || '').replace(/\[quote(?:=[^\]]*)?\][\s\S]*?\[\/quote\]/gi, '').trim().slice(0, 800);
    replyTa.value += (replyTa.value ? '\n\n' : '') + `[quote=${who}]${stripped}[/quote]\n`;
    replyTa.focus();
    replyTa.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  if (page === 1) {
    viewEl.appendChild(buildPostbit(topic, {
      isOp: true,
      postNumber: 1,
      board,
      topic,
      onQuote,
      onRefresh: reloadThread,
    }));
  }

  posts.forEach((p, idx) => {
    const postNum = (page - 1) * 20 + idx + 2;
    viewEl.appendChild(buildPostbit(p, {
      isOp: false,
      postNumber: postNum,
      board,
      topic,
      onQuote,
      onRefresh: reloadThread,
    }));
  });

  if (window.location.hash && window.location.hash.startsWith('#post-')) {
    const targetPost = document.getElementById(window.location.hash.slice(1));
    if (targetPost) {
      targetPost.classList.add('forum-postbit--highlight');
      targetPost.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => targetPost.classList.remove('forum-postbit--highlight'), 2400);
    }
  }

  if (totalPages > 1) {
    const pager = el('div', { class: 'forum-pager', style: 'margin-bottom:16px' });
    for (let p = 1; p <= totalPages; p++) {
      pager.appendChild(el('button', {
        type: 'button',
        class: `forum-btn forum-btn--sm${p === page ? ' forum-btn--primary' : ''}`,
        onclick: () => navigate(`/topic/${encodeURIComponent(authorDid)}/${encodeURIComponent(rkey)}?page=${p}`),
      }, String(p)));
    }
    viewEl.appendChild(pager);
  }

  if ((!topic.locked && !board?.locked) || me.isAdmin) {
    const submitReply = el('button', { type: 'submit', class: 'forum-btn forum-btn--primary' }, 'Post Reply');
    viewEl.appendChild(el('form', {
      class: 'vessel forum-composer-vessel',
      onsubmit: async e => {
        e.preventDefault();
        const body = replyTa.value.trim();
        if (!body) return;
        submitReply.disabled = true;
        setBanner('Transmitting reply to your Space repo…');
        try {
          await api('/api/forum/posts', {
            method: 'POST',
            body: JSON.stringify({ topicUri: topic.uri, body, quoteUri }),
          });
          setBanner('');
          quoteUri = null;
          replyTa.value = '';
          await reloadThread();
        } catch (err) {
          setBanner(err.message, 'error', err.needsReauth ? reauthForumAction() : null);
          submitReply.disabled = false;
        }
      },
    },
      el('div', { class: 'section-header forum-cat-header' },
        el('h2', {}, '// QUICK REPLY'),
        el('div', { class: 'section-line' }),
      ),
      buildBbcodeBar(replyTa, { allowMedia: true }),
      replyTa,
      el('div', { class: 'forum-toolbar', style: 'margin-top:12px;margin-bottom:0' },
        submitReply,
        (topic.locked || board?.locked) ? el('span', { class: 'forum-tag forum-tag--lock' }, 'Posting as Admin in Locked Thread') : null,
      ),
    ));
  } else {
    viewEl.appendChild(el('div', { class: 'vessel forum-panel-vessel' },
      el('span', { class: 'forum-tag forum-tag--lock' }, 'Thread Locked'),
      ' — Replies are disabled.',
    ));
  }
}

/* ── View: Members ── */
async function renderMembers() {
  updateSubnav('members');
  setBreadcrumbs([{ label: 'Board Index', sub: '/' }, { label: 'Members' }]);
  viewEl.innerHTML = '<div class="vessel forum-panel-vessel">Loading member roster…</div>';
  const data = await api('/api/forum/members');
  viewEl.innerHTML = '';

  const sec = el('section', { class: 'vessel forum-panel-vessel', 'aria-labelledby': 'members-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'members-h' }, `// CLEARED MEMBERS (${(data.members || []).length})`),
      el('div', { class: 'section-line' }),
    ),
  );
  const tbody = el('tbody');
  for (const m of data.members || []) {
    tbody.appendChild(el('tr', {},
      el('td', {},
        el('div', { class: 'forum-member-ident' },
          renderAvatarEl(m.avatarUrl, m.display_name || m.handle, 'forum-avatar--sm forum-member-avatar'),
          el('div', {},
            el('div', { class: 'forum-member-name-row' },
              el('span', {}, '@' + m.handle),
              botBadge(m.is_bot, m.bot_label),
              pronounsFlair(m.pronouns),
            ),
            m.display_name ? el('div', { class: 'forum-topic-sub' }, m.display_name) : null,
            m.is_bot && m.bot_label ? el('div', { class: 'forum-topic-sub forum-bot-meta' }, `Bot: ${m.bot_label}`) : null,
          ),
        ),
      ),
      el('td', {}, roleBadge(m.role)),
      el('td', {}, m.title || '—'),
      el('td', {}, String(m.post_count || 0)),
      el('td', {}, fmtShortDate(m.joined_at)),
      el('td', {}, m.location || '—'),
    ));
  }
  sec.appendChild(el('div', { class: 'forum-table-scroll' },
    el('table', { class: 'forum-data-table' },
      el('thead', {}, el('tr', {},
        el('th', {}, 'Handle'),
        el('th', {}, 'Role'),
        el('th', {}, 'Rank Title'),
        el('th', {}, 'Posts'),
        el('th', {}, 'Joined'),
        el('th', {}, 'Location'),
      )),
      tbody,
    ),
  ));
  viewEl.appendChild(sec);
}

/* ── View: Search ── */
async function renderSearch(initialQuery = '') {
  updateSubnav('search');
  setBreadcrumbs([{ label: 'Board Index', sub: '/' }, { label: 'Search' }]);
  viewEl.innerHTML = '';

  const qInput = el('input', { type: 'search', class: 'forum-input', value: initialQuery, placeholder: 'Search topics and posts...', minlength: '2', required: true });
  const resultsBox = el('div', {});

  const runSearch = async q => {
    if (!q || q.trim().length < 2) return;
    resultsBox.innerHTML = '<p class="forum-topic-sub">Searching…</p>';
    try {
      const data = await api(`/api/forum/search?q=${encodeURIComponent(q.trim())}`);
      resultsBox.innerHTML = '';
      resultsBox.appendChild(el('h3', { style: 'margin:14px 0 8px;font-family:var(--forum-font-display, Orbitron, sans-serif);font-size:0.9rem;color:var(--accent)' }, `Topics (${data.topics.length})`));
      if (!data.topics.length) resultsBox.appendChild(el('p', { class: 'forum-topic-sub' }, 'No matching topics.'));
      for (const t of data.topics) {
        const href = `/topic/${encodeURIComponent(t.author_did)}/${encodeURIComponent(t.rkey)}`;
        resultsBox.appendChild(el('div', { style: 'padding:8px 0;border-bottom:1px solid var(--stroke-subtle)' },
          t.nsfw ? el('span', { class: 'forum-tag forum-tag--nsfw', style: 'margin-right:6px' }, '18+ NSFW') : null,
          el('a', { class: 'forum-topic-link', href: routePath(href), onclick: e => { e.preventDefault(); navigate(href); } }, t.title),
          el('div', { class: 'forum-topic-sub' }, `in #${t.board_slug} by @${t.author_handle} · ${fmtDate(t.created_at)}`),
        ));
      }

      resultsBox.appendChild(el('h3', { style: 'margin:18px 0 8px;font-family:var(--forum-font-display, Orbitron, sans-serif);font-size:0.9rem;color:var(--accent)' }, `Replies (${data.posts.length})`));
      if (!data.posts.length) resultsBox.appendChild(el('p', { class: 'forum-topic-sub' }, 'No matching replies.'));
      for (const p of data.posts) {
        const ref = parseSpaceRecordRef(p.topic_uri);
        const href = ref ? `/topic/${encodeURIComponent(ref.authorDid)}/${encodeURIComponent(ref.rkey)}` : null;
        resultsBox.appendChild(el('div', { style: 'padding:8px 0;border-bottom:1px solid var(--stroke-subtle)' },
          p.nsfw ? el('span', { class: 'forum-tag forum-tag--nsfw', style: 'margin-right:6px' }, '18+ NSFW') : null,
          href
            ? el('a', { class: 'forum-topic-link', href: routePath(href), onclick: e => { e.preventDefault(); navigate(href); } }, p.topic_title)
            : el('div', { class: 'forum-topic-link' }, p.topic_title),
          el('div', { class: 'forum-topic-sub' }, `by @${p.author_handle} · ${fmtDate(p.created_at)}`),
          el('div', { class: 'forum-board-desc' }, p.body.slice(0, 220) + (p.body.length > 220 ? '…' : '')),
        ));
      }
    } catch (err) {
      resultsBox.innerHTML = `<p class="forum-status-banner forum-status-banner--error">${escapeHtml(err.message)}</p>`;
    }
  };

  viewEl.appendChild(el('section', { class: 'vessel forum-panel-vessel', 'aria-labelledby': 'search-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'search-h' }, '// SEARCH ARCHIVE'),
      el('div', { class: 'section-line' }),
    ),
    el('form', {
      class: 'forum-inline-form',
      onsubmit: e => {
        e.preventDefault();
        const q = qInput.value.trim();
        if (q.length >= 2) {
          history.replaceState(null, '', routePath(`/search?q=${encodeURIComponent(q)}`));
          runSearch(q);
        }
      },
    },
      qInput,
      el('button', { type: 'submit', class: 'forum-btn forum-btn--primary' }, 'Search'),
    ),
    resultsBox,
  ));

  if (initialQuery && initialQuery.trim().length >= 2) runSearch(initialQuery);
}

/* ── View: In-App Notifications & Watched Topics ── */
async function renderNotifications() {
  updateSubnav('notifications');
  setBreadcrumbs([{ label: 'Board Index', sub: '/' }, { label: 'Alerts' }]);
  viewEl.innerHTML = '<div class="vessel forum-panel-vessel">Loading alerts…</div>';
  const data = await api('/api/forum/notifications');
  syncNotifBadge(data.unreadCount);
  viewEl.innerHTML = '';

  const notifs = Array.isArray(data.notifications) ? data.notifications : [];
  const watched = Array.isArray(data.watchedTopics) ? data.watchedTopics : [];
  const unreadCount = Number(data.unreadCount || 0);

  const markAllBtn = el('button', {
    type: 'button',
    class: 'forum-btn forum-btn--sm forum-btn--primary',
    disabled: unreadCount === 0,
    onclick: async () => {
      markAllBtn.disabled = true;
      try {
        const res = await api('/api/forum/notifications/read', {
          method: 'POST',
          body: JSON.stringify({ all: true }),
        });
        syncNotifBadge(res.unreadNotifications);
        await renderNotifications();
      } catch (err) {
        setBanner(err.message, 'error');
        markAllBtn.disabled = false;
      }
    },
  }, 'Mark All Read');

  const alertSec = el('section', { class: 'vessel forum-panel-vessel', 'aria-labelledby': 'alerts-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'alerts-h' }, '// ALERTS & NOTIFICATIONS'),
      el('div', { class: 'section-line' }),
    ),
    el('div', { class: 'forum-toolbar' },
      el('span', { class: 'forum-topic-sub', style: 'margin-top:0' },
        unreadCount > 0 ? `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}` : 'All alerts caught up.',
      ),
      el('div', { class: 'forum-postbit-actions' },
        markAllBtn,
        el('button', {
          type: 'button',
          class: 'forum-btn forum-btn--sm',
          onclick: () => navigate('/profile'),
        }, 'Alert Settings'),
      ),
    ),
  );

  if (!notifs.length) {
    alertSec.appendChild(el('p', { class: 'forum-gate-copy', style: 'margin:6px 0 0' },
      'No alerts yet. Replies to your threads, quotes, and @mentions will appear here.',
    ));
  } else {
    const list = el('div', { class: 'forum-notif-list' });
    for (const n of notifs) {
      const isUnread = !n.readAt;
      const kindLabel = n.kind === 'quote' ? 'QUOTE' : (n.kind === 'mention' ? 'MENTION' : 'REPLY');
      const kindVerb = n.kind === 'quote'
        ? 'quoted you in'
        : (n.kind === 'mention' ? 'mentioned you in' : 'replied to');
      const href = n.topicAuthorDid && n.topicRkey
        ? `/topic/${encodeURIComponent(n.topicAuthorDid)}/${encodeURIComponent(n.topicRkey)}${n.postRkey ? `#post-${encodeURIComponent(n.postRkey)}` : ''}`
        : null;
      const openAlert = async () => {
        if (isUnread) {
          try {
            const res = await api('/api/forum/notifications/read', {
              method: 'POST',
              body: JSON.stringify({ id: n.id }),
            });
            syncNotifBadge(res.unreadNotifications);
          } catch { /* navigation proceeds */ }
        }
        if (href) navigate(href);
      };
      list.appendChild(el('div', {
        class: `forum-notif-item${isUnread ? ' forum-notif-item--unread' : ''}`,
        onclick: e => {
          if (e.target.closest('a, button')) return;
          openAlert();
        },
      },
        el('div', { class: 'forum-notif-head' },
          el('span', { class: `forum-notif-kind forum-notif-kind--${n.kind}` }, kindLabel),
          el('span', { class: 'forum-notif-actor' }, `@${n.actorHandle}`),
          el('span', {}, kindVerb),
          href
            ? el('a', {
                class: 'forum-topic-link',
                href: routePath(href),
                onclick: e => { e.preventDefault(); openAlert(); },
              }, n.topicTitle)
            : el('strong', {}, n.topicTitle),
          n.nsfw ? el('span', { class: 'forum-tag forum-tag--nsfw' }, '18+ NSFW') : null,
        ),
        n.excerpt ? el('div', { class: 'forum-notif-excerpt' }, n.excerpt) : null,
        el('div', { class: 'forum-topic-sub' }, `in #${n.boardTitle || n.boardSlug} · ${fmtDate(n.createdAt)}${isUnread ? ' · UNREAD' : ''}`),
      ));
    }
    alertSec.appendChild(list);
  }
  viewEl.appendChild(alertSec);

  const watchSec = el('section', { class: 'vessel forum-panel-vessel', style: 'margin-top:16px', 'aria-labelledby': 'watched-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'watched-h' }, `// WATCHED TOPICS (${watched.length})`),
      el('div', { class: 'section-line' }),
    ),
  );
  if (!watched.length) {
    watchSec.appendChild(el('p', { class: 'forum-gate-copy', style: 'margin:6px 0 0' },
      'You are not watching any topics yet. Open any thread and click Watch to get notified of new replies.',
    ));
  } else {
    const tbody = el('tbody');
    for (const w of watched) {
      const href = `/topic/${encodeURIComponent(w.authorDid)}/${encodeURIComponent(w.rkey)}`;
      tbody.appendChild(el('tr', {},
        el('td', {},
          w.unread ? el('span', { class: 'forum-tag forum-tag--new', style: 'margin-right:6px' }, 'NEW') : null,
          w.nsfw ? el('span', { class: 'forum-tag forum-tag--nsfw', style: 'margin-right:6px' }, '18+ NSFW') : null,
          el('a', {
            class: 'forum-topic-link',
            href: routePath(href),
            onclick: e => { e.preventDefault(); navigate(href); },
          }, w.title),
        ),
        el('td', {}, `#${w.boardTitle || w.boardSlug}`),
        el('td', {}, `${w.lastPostAuthorHandle ? '@' + w.lastPostAuthorHandle + ' · ' : ''}${fmtDate(w.lastPostAt)}`),
        el('td', {}, el('button', {
          type: 'button',
          class: 'forum-btn forum-btn--sm',
          onclick: async () => {
            await api(`/api/forum/topics/${encodeURIComponent(w.authorDid)}/${encodeURIComponent(w.rkey)}/watch`, { method: 'DELETE' });
            await renderNotifications();
          },
        }, 'Unwatch')),
      ));
    }
    watchSec.appendChild(el('div', { class: 'forum-table-scroll' },
      el('table', { class: 'forum-data-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Topic'), el('th', {}, 'Board'), el('th', {}, 'Last Post'), el('th', {}, 'Action'))),
        tbody,
      ),
    ));
  }
  viewEl.appendChild(watchSec);
}

/* ── View: Member Settings, Space PFP, Signature & Forum-Only Appearance ── */
async function renderProfile() {
  updateSubnav('profile');
  setBreadcrumbs([{ label: 'Board Index', sub: '/' }, { label: 'Member Settings' }]);
  viewEl.innerHTML = '<div class="vessel forum-panel-vessel">Loading settings…</div>';
  const prof = await api('/api/forum/profile');
  viewEl.innerHTML = '';

  const savedSnapshot = {
    displayName: prof.displayName || '',
    pronouns: prof.pronouns || '',
    isBot: Boolean(prof.isBot),
    botLabel: prof.isBot ? (prof.botLabel || '') : '',
    title: prof.title || '',
    location: prof.location || '',
    signature: prof.signature || '',
    avatarUrl: prof.avatarUrl || null,
    prefs: normalizePrefs(prof.prefs || activeSavedPrefs),
  };

  let draftPrefs = { ...savedSnapshot.prefs };
  let pendingAvatarData = undefined; // undefined = unchanged, string = uploaded b64, null = clear
  let pendingAvatarMime = undefined;
  let previewAvatarUrl = savedSnapshot.avatarUrl;
  let livePagePreview = true;
  let dirty = false;

  const dn = el('input', { type: 'text', class: 'forum-input', value: savedSnapshot.displayName, maxlength: '80', placeholder: 'Optional display name' });
  const pronounsIn = el('input', { type: 'text', name: 'pronouns', class: 'forum-input', value: savedSnapshot.pronouns, maxlength: '48', placeholder: 'Choose anything (e.g. she/her, they/them, he/they, any)' });
  const isBotChk = el('input', { type: 'checkbox', name: 'isBot' });
  isBotChk.checked = savedSnapshot.isBot;
  const botLabelIn = el('input', {
    type: 'text',
    name: 'botLabel',
    class: 'forum-input',
    value: savedSnapshot.botLabel,
    maxlength: '48',
    placeholder: 'Optional note (e.g. AI assistant, run by @handle)',
  });
  const botLabelWrap = el('label', { class: 'forum-field-label', hidden: !savedSnapshot.isBot },
    'Bot Note / Operator (Optional)',
    botLabelIn,
  );
  const title = el('input', { type: 'text', class: 'forum-input', value: savedSnapshot.title, maxlength: '80', placeholder: 'Custom rank / title' });
  const loc = el('input', { type: 'text', class: 'forum-input', value: savedSnapshot.location, maxlength: '80', placeholder: 'System / node location' });
  const sig = el('textarea', { class: 'forum-textarea', rows: '4', maxlength: '1000', placeholder: 'Classic forum signature (BBCode supported)...' }, savedSnapshot.signature);

  const avatarThumbHost = el('div', { 'aria-live': 'polite' });
  const avatarStatus = el('span', { class: 'forum-topic-sub' }, 'Stored privately inside your Forum Space repo.');
  const fileInput = el('input', {
    type: 'file',
    class: 'forum-file-input',
    accept: 'image/png,image/jpeg,image/webp,image/gif',
    'aria-label': 'Upload private Space profile picture',
  });
  const importBskyBtn = el('button', { type: 'button', class: 'forum-btn forum-btn--sm' }, 'Import Bluesky PFP');
  const clearAvatarBtn = el('button', { type: 'button', class: 'forum-btn forum-btn--sm forum-btn--danger' }, 'Clear PFP');

  const skinButtons = new Map();
  const bgSelect = el('select', { class: 'forum-select', 'aria-label': 'Forum Background Style' },
    [
      ['default', 'Default (Follow Skin)'],
      ['solid', 'Solid Custom Color'],
      ['subtle-grid', 'Subtle Grid'],
      ['dots', 'Dot Matrix'],
      ['canvas-dim', 'Dim Acid Burn Canvas'],
    ].map(([val, label]) => el('option', { value: val }, label)),
  );
  const customBgInput = el('input', {
    type: 'color',
    class: 'forum-color-picker',
    value: draftPrefs.customBg || '#18202c',
    'aria-label': 'Custom solid background color',
  });
  const customBgReset = el('button', { type: 'button', class: 'forum-btn forum-btn--sm' }, 'Reset Bg');
  const customBgWrap = el('label', { class: 'forum-field-label' },
    'Background Tint',
    el('div', { class: 'forum-color-row' }, customBgInput, customBgReset),
  );

  const fontSelect = el('select', { class: 'forum-select', 'aria-label': 'Forum Font' },
    FONT_OPTIONS.map(([val, label]) => el('option', { value: val }, label)),
  );
  const frameSelect = el('select', { class: 'forum-select', 'aria-label': 'Panel Frame Style' },
    [
      ['default', 'Default (Follow Skin)'],
      ['clean', 'Crisp Flat Borders'],
      ['rounded', 'Soft Rounded Cards'],
    ].map(([val, label]) => el('option', { value: val }, label)),
  );
  const densitySelect = el('select', { class: 'forum-select', 'aria-label': 'Reading Density' },
    [
      ['compact', 'Compact'],
      ['comfortable', 'Comfortable'],
      ['spacious', 'Spacious'],
    ].map(([val, label]) => el('option', { value: val }, label)),
  );

  const accentButtons = new Map();
  const customAccentInput = el('input', {
    type: 'color',
    class: 'forum-color-picker',
    value: draftPrefs.accent || '#58a6ff',
    'aria-label': 'Custom accent color',
  });
  const showSigsChk = el('input', { type: 'checkbox' });
  const showAvatarsChk = el('input', { type: 'checkbox' });
  const livePreviewChk = el('input', { type: 'checkbox' });
  livePreviewChk.checked = true;
  const notifyRepliesChk = el('input', { type: 'checkbox', name: 'notifyReplies' });
  const notifyQuotesChk = el('input', { type: 'checkbox', name: 'notifyQuotes' });
  const notifyMentionsChk = el('input', { type: 'checkbox', name: 'notifyMentions' });
  const autoWatchTopicsChk = el('input', { type: 'checkbox', name: 'autoWatchTopics' });
  const nsfwOptions = [
    ['hide', 'Hide NSFW (Default): Hide 18+ boards, topics, [nsfw] tags, and search hits'],
    ['warn', 'Warn before viewing: Gate 18+ boards and collapse [nsfw] tags behind click'],
    ['show', 'Show NSFW: Display 18+ boards and [nsfw] blocks expanded directly'],
  ];
  const nsfwSelect = el('select', { class: 'forum-select', name: 'nsfwMode', 'aria-label': 'NSFW Content Filter' },
    nsfwOptions.map(([val, label]) => el('option', { value: val }, label)),
  );
  const nsfwSegButtons = new Map();
  const nsfwSegGroup = el('div', { class: 'forum-nsfw-seg', role: 'group', 'aria-label': 'NSFW Content Filter Toggle' },
    [
      ['hide', 'Hide NSFW'],
      ['warn', 'Warn (18+)'],
      ['show', 'Show NSFW'],
    ].map(([val, label]) => {
      const btn = el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--sm forum-nsfw-seg-btn',
        'data-nsfw-mode': val,
        onclick: () => {
          draftPrefs.nsfwMode = val;
          updateDraft(true);
        },
      }, label);
      nsfwSegButtons.set(val, btn);
      return btn;
    }),
  );

  const applyNsfwBtn = el('button', { type: 'button', class: 'forum-btn forum-btn--sm forum-btn--primary' }, 'Save NSFW Filter');
  const dirtyNote = el('span', { class: 'forum-topic-sub' }, 'All saved changes active.');
  const saveBtn = el('button', { type: 'button', class: 'forum-btn forum-btn--primary' }, 'Save Settings');
  const revertBtn = el('button', { type: 'button', class: 'forum-btn forum-btn--sm' }, 'Revert Unsaved');
  const resetDefaultBtn = el('button', { type: 'button', class: 'forum-btn forum-btn--sm' }, 'Reset to Acid Burn');
  const previewStage = el('div', { class: 'forum-preview-stage', id: 'forum-settings-preview' });

  function renderAvatarThumb() {
    avatarThumbHost.innerHTML = '';
    avatarThumbHost.appendChild(renderAvatarEl(previewAvatarUrl, dn.value.trim() || me.handle, 'forum-avatar--preview'));
    clearAvatarBtn.disabled = !previewAvatarUrl;
  }

  function syncControlsFromDraft() {
    bgSelect.value = draftPrefs.background;
    fontSelect.value = draftPrefs.font;
    frameSelect.value = draftPrefs.frame;
    densitySelect.value = draftPrefs.density;
    showSigsChk.checked = draftPrefs.showSignatures;
    showAvatarsChk.checked = draftPrefs.showAvatars;
    nsfwSelect.value = draftPrefs.nsfwMode;
    notifyRepliesChk.checked = draftPrefs.notifyReplies !== false;
    notifyQuotesChk.checked = draftPrefs.notifyQuotes !== false;
    notifyMentionsChk.checked = draftPrefs.notifyMentions !== false;
    autoWatchTopicsChk.checked = draftPrefs.autoWatchTopics !== false;
    botLabelWrap.hidden = !isBotChk.checked;
    customBgInput.value = draftPrefs.customBg || '#18202c';
    customBgWrap.hidden = !['solid', 'subtle-grid', 'dots'].includes(draftPrefs.background);
    customAccentInput.value = draftPrefs.accent || '#58a6ff';

    for (const [id, btn] of skinButtons.entries()) {
      btn.classList.toggle('active', draftPrefs.theme === id);
      btn.setAttribute('aria-pressed', draftPrefs.theme === id ? 'true' : 'false');
    }
    for (const [val, btn] of accentButtons.entries()) {
      btn.classList.toggle('active', draftPrefs.accent === val);
      btn.setAttribute('aria-pressed', draftPrefs.accent === val ? 'true' : 'false');
    }
    for (const [val, btn] of nsfwSegButtons.entries()) {
      btn.classList.toggle('active', draftPrefs.nsfwMode === val);
      btn.setAttribute('aria-pressed', draftPrefs.nsfwMode === val ? 'true' : 'false');
    }
  }

  function renderLivePreview() {
    applyForumPrefs(draftPrefs, previewStage);
    if (livePagePreview) applyForumPrefs(draftPrefs, document.body);
    else applyForumPrefs(activeSavedPrefs, document.body);

    const previewSig = sig.value.trim();
    const previewSigEl = previewSig
      ? (() => {
          const d = el('div', { class: 'forum-signature' });
          d.innerHTML = renderForumMarkup(previewSig, { nsfwMode: draftPrefs.nsfwMode });
          enhanceMediaElements(d);
          return d;
        })()
      : el('div', { class: 'forum-signature forum-topic-sub' }, '(No signature set: add BBCode text on the left to preview it)');

    const sampleBody = el('div', { class: 'forum-post-body' });
    sampleBody.innerHTML = renderForumMarkup(
      `[quote=lastnpcalex.agency]Welcome to the private forum Space.[/quote]\nPreviewing [b]${draftPrefs.theme}[/b] styling with [code=txt]${draftPrefs.font} font · ${draftPrefs.density}[/code]. Also supports ||inline spoilers||.\n[spoiler=Spoiler Tag]Hidden until clicked.[/spoiler]\n[nsfw=18+ Tag]NSFW block visibility follows your filter.[/nsfw]`,
      { nsfwMode: draftPrefs.nsfwMode },
    );
    enhanceMediaElements(sampleBody);

    previewStage.innerHTML = '';
    previewStage.appendChild(
      el('section', { class: 'vessel forum-cat-vessel', 'aria-label': 'Sample board preview' },
        el('div', { class: 'section-header forum-cat-header' },
          el('h2', {}, '// SAMPLE BOARD'),
          el('div', { class: 'section-line' }),
        ),
        el('div', { class: 'forum-table-head' },
          el('span', {}, 'Board'),
          el('span', {}, 'Posts'),
          el('span', {}, 'Last Post'),
        ),
        el('div', { class: 'forum-board-row' },
          el('div', { class: 'forum-board-ident' },
            el('div', { class: 'forum-board-glyph', 'aria-hidden': 'true' }, '◈'),
            el('div', { class: 'forum-board-info' },
              el('span', { class: 'forum-board-title' }, 'Void Terminal'),
              el('p', { class: 'forum-board-desc' }, 'How threads & category rows look in this skin.'),
            ),
          ),
          el('div', { class: 'forum-col-stat' }, el('span', { class: 'forum-col-stat-label' }, 'Posts:'), '48'),
          el('div', { class: 'forum-last-cell' }, el('span', { class: 'forum-last-link' }, 'Latest Signal'), `@${me.handle}`),
        ),
      ),
    );

    previewStage.appendChild(
      el('article', { class: 'vessel forum-postbit', 'aria-label': 'Sample post preview' },
        el('aside', { class: 'forum-postbit-author' },
          renderAvatarEl(previewAvatarUrl, dn.value.trim() || me.handle, 'forum-avatar--postbit forum-postbit-avatar'),
          el('span', { class: 'forum-author-handle' }, '@' + me.handle),
          dn.value.trim() ? el('div', { class: 'forum-author-display' }, dn.value.trim()) : null,
          el('div', { class: 'forum-flair-row' },
            roleBadge(prof.role || me.role),
            botBadge(isBotChk.checked, botLabelIn.value),
            pronounsFlair(pronounsIn.value),
          ),
          title.value.trim() ? el('div', { class: 'forum-author-rank' }, title.value.trim()) : null,
          el('div', { class: 'forum-author-meta' },
            el('div', {}, `Posts: ${prof.postCount || 0}`),
            el('div', {}, `Joined: ${fmtShortDate(prof.joinedAt)}`),
            loc.value.trim() ? el('div', {}, `Loc: ${loc.value.trim()}`) : null,
            isBotChk.checked && botLabelIn.value.trim() ? el('div', { class: 'forum-bot-meta' }, `Bot: ${botLabelIn.value.trim()}`) : null,
          ),
        ),
        el('div', { class: 'forum-postbit-main' },
          el('div', { class: 'forum-postbit-bar' },
            el('span', {}, '#1 · Preview Post'),
            el('div', { class: 'forum-postbit-actions' },
              el('button', { type: 'button', class: 'forum-btn forum-btn--sm' }, 'Quote'),
              el('button', { type: 'button', class: 'forum-btn forum-btn--sm forum-btn--primary' }, 'Reply'),
            ),
          ),
          sampleBody,
          previewSigEl,
        ),
      ),
    );
  }

  function updateDraft(markDirty = true) {
    if (markDirty) dirty = true;
    dirtyNote.textContent = dirty ? 'Unsaved changes — previewing live. Click Save Settings to persist.' : 'Saved settings active.';
    revertBtn.disabled = !dirty;
    syncControlsFromDraft();
    renderAvatarThumb();
    renderLivePreview();
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    avatarStatus.textContent = 'Optimizing 160×160 Space avatar…';
    try {
      const { avatarData, avatarMime, previewDataUrl } = await cropBlobOrFileToAvatar(file);
      pendingAvatarData = avatarData;
      pendingAvatarMime = avatarMime;
      previewAvatarUrl = previewDataUrl;
      avatarStatus.textContent = 'Avatar ready to preview — click Save Settings to store in your Space repo.';
      updateDraft(true);
    } catch (err) {
      avatarStatus.textContent = err.message;
      setBanner(err.message, 'error');
    }
  });

  importBskyBtn.addEventListener('click', async () => {
    importBskyBtn.disabled = true;
    avatarStatus.textContent = 'Fetching Bluesky profile picture…';
    try {
      const res = await fetch('/api/forum/profile/bsky-avatar', { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Could not import Bluesky avatar (${res.status})`);
      }
      const blob = await res.blob();
      const { avatarData, avatarMime, previewDataUrl } = await cropBlobOrFileToAvatar(blob);
      pendingAvatarData = avatarData;
      pendingAvatarMime = avatarMime;
      previewAvatarUrl = previewDataUrl;
      avatarStatus.textContent = 'Imported Bluesky PFP — click Save Settings to persist privately in your Space.';
      updateDraft(true);
    } catch (err) {
      avatarStatus.textContent = err.message;
      setBanner(err.message, 'error');
    } finally {
      importBskyBtn.disabled = false;
    }
  });

  clearAvatarBtn.addEventListener('click', () => {
    pendingAvatarData = null;
    pendingAvatarMime = null;
    previewAvatarUrl = null;
    avatarStatus.textContent = 'Avatar cleared in preview — click Save Settings to apply.';
    updateDraft(true);
  });

  [dn, pronounsIn, botLabelIn, title, loc, sig].forEach(inp => inp.addEventListener('input', () => updateDraft(true)));
  isBotChk.addEventListener('change', () => updateDraft(true));
  bgSelect.addEventListener('change', () => { draftPrefs.background = bgSelect.value; updateDraft(true); });
  customBgInput.addEventListener('input', () => { draftPrefs.customBg = customBgInput.value.toLowerCase(); updateDraft(true); });
  customBgReset.addEventListener('click', () => { draftPrefs.customBg = ''; updateDraft(true); });
  fontSelect.addEventListener('change', () => { draftPrefs.font = fontSelect.value; updateDraft(true); });
  frameSelect.addEventListener('change', () => { draftPrefs.frame = frameSelect.value; updateDraft(true); });
  densitySelect.addEventListener('change', () => { draftPrefs.density = densitySelect.value; updateDraft(true); });
  customAccentInput.addEventListener('input', () => { draftPrefs.accent = customAccentInput.value.toLowerCase(); updateDraft(true); });
  showSigsChk.addEventListener('change', () => { draftPrefs.showSignatures = showSigsChk.checked; updateDraft(true); });
  showAvatarsChk.addEventListener('change', () => { draftPrefs.showAvatars = showAvatarsChk.checked; updateDraft(true); });
  nsfwSelect.addEventListener('change', () => { draftPrefs.nsfwMode = nsfwSelect.value; updateDraft(true); });
  notifyRepliesChk.addEventListener('change', () => { draftPrefs.notifyReplies = notifyRepliesChk.checked; updateDraft(true); });
  notifyQuotesChk.addEventListener('change', () => { draftPrefs.notifyQuotes = notifyQuotesChk.checked; updateDraft(true); });
  notifyMentionsChk.addEventListener('change', () => { draftPrefs.notifyMentions = notifyMentionsChk.checked; updateDraft(true); });
  autoWatchTopicsChk.addEventListener('change', () => { draftPrefs.autoWatchTopics = autoWatchTopicsChk.checked; updateDraft(true); });
  livePreviewChk.addEventListener('change', () => { livePagePreview = livePreviewChk.checked; renderLivePreview(); });

  revertBtn.addEventListener('click', () => {
    dn.value = savedSnapshot.displayName;
    pronounsIn.value = savedSnapshot.pronouns;
    isBotChk.checked = savedSnapshot.isBot;
    botLabelIn.value = savedSnapshot.botLabel;
    title.value = savedSnapshot.title;
    loc.value = savedSnapshot.location;
    sig.value = savedSnapshot.signature;
    draftPrefs = { ...savedSnapshot.prefs };
    pendingAvatarData = undefined;
    pendingAvatarMime = undefined;
    previewAvatarUrl = savedSnapshot.avatarUrl;
    dirty = false;
    updateDraft(false);
    setBanner('Reverted unsaved changes.');
  });

  resetDefaultBtn.addEventListener('click', () => {
    draftPrefs = {
      ...DEFAULT_PREFS,
      nsfwMode: draftPrefs.nsfwMode,
      notifyReplies: draftPrefs.notifyReplies,
      notifyQuotes: draftPrefs.notifyQuotes,
      notifyMentions: draftPrefs.notifyMentions,
      autoWatchTopics: draftPrefs.autoWatchTopics,
    };
    updateDraft(true);
    setBanner('Loaded Acid Burn defaults in preview. Click Save Settings to keep them.');
  });

  async function persistProfileChanges(triggerBtn, okMessage) {
    saveBtn.disabled = true;
    applyNsfwBtn.disabled = true;
    setBanner('Saving profile and forum preferences to your Space repo...');
    try {
      const payload = {
        displayName: dn.value.trim(),
        pronouns: pronounsIn.value.trim(),
        isBot: isBotChk.checked,
        botLabel: isBotChk.checked ? botLabelIn.value.trim() : '',
        title: title.value.trim(),
        location: loc.value.trim(),
        signature: sig.value.trim(),
        prefs: draftPrefs,
      };
      if (pendingAvatarData === null) payload.clearAvatar = true;
      else if (typeof pendingAvatarData === 'string') {
        payload.avatarData = pendingAvatarData;
        payload.avatarMime = pendingAvatarMime;
      }
      const res = await api('/api/forum/profile', { method: 'PUT', body: JSON.stringify(payload) });
      savedSnapshot.displayName = res.displayName ?? payload.displayName;
      savedSnapshot.pronouns = res.pronouns ?? payload.pronouns;
      savedSnapshot.isBot = Boolean(res.isBot ?? payload.isBot);
      savedSnapshot.botLabel = savedSnapshot.isBot ? (res.botLabel ?? payload.botLabel) : '';
      savedSnapshot.title = res.title ?? payload.title;
      savedSnapshot.location = res.location ?? payload.location;
      savedSnapshot.signature = res.signature ?? payload.signature;
      savedSnapshot.avatarUrl = res.avatarUrl || null;
      savedSnapshot.prefs = normalizePrefs(res.prefs || draftPrefs);

      activeSavedPrefs = { ...savedSnapshot.prefs };
      me.prefs = { ...activeSavedPrefs };
      me.pronouns = savedSnapshot.pronouns;
      me.isBot = savedSnapshot.isBot;
      me.botLabel = savedSnapshot.botLabel;
      me.avatarUrl = savedSnapshot.avatarUrl;
      pendingAvatarData = undefined;
      pendingAvatarMime = undefined;
      previewAvatarUrl = savedSnapshot.avatarUrl;
      dirty = false;
      saveLocalPrefs(me.did, activeSavedPrefs);
      if (activeSavedPrefs.nsfwMode === 'hide') clearNsfwSession();
      applyForumPrefs(activeSavedPrefs, document.body);
      syncViewerStrip();
      updateDraft(false);
      avatarStatus.textContent = savedSnapshot.avatarUrl
        ? 'Private Space avatar active.'
        : 'No custom Space avatar set (using monogram).';
      setBanner(okMessage, 'ok');
    } catch (err) {
      setBanner(err.message, 'error');
    } finally {
      saveBtn.disabled = false;
      applyNsfwBtn.disabled = false;
    }
  }

  applyNsfwBtn.addEventListener('click', () => {
    persistProfileChanges(applyNsfwBtn, `NSFW filter saved (${nsfwModeLabel(draftPrefs.nsfwMode)}).`);
  });

  saveBtn.addEventListener('click', () => {
    persistProfileChanges(saveBtn, 'Member settings, Space PFP, and forum appearance saved.');
  });

  const skinGrid = el('div', { class: 'forum-skin-grid', role: 'group', 'aria-label': 'Forum visual skins' });
  for (const s of SKIN_PRESETS) {
    const btn = el('button', {
      type: 'button',
      class: 'forum-skin-card',
      'data-skin': s.id,
      onclick: () => {
        draftPrefs.theme = s.id;
        updateDraft(true);
      },
    },
      el('div', { class: 'forum-skin-swatches' }, s.swatches.map(c => el('span', { class: 'forum-swatch-dot', style: `background:${c}` }))),
      el('strong', {}, s.label),
      el('span', { class: 'forum-topic-sub' }, s.note),
    );
    skinButtons.set(s.id, btn);
    skinGrid.appendChild(btn);
  }

  const accentRow = el('div', { class: 'forum-color-row', role: 'group', 'aria-label': 'Accent color presets' });
  for (const sw of ACCENT_SWATCHES) {
    const btn = el('button', {
      type: 'button',
      class: 'forum-accent-btn',
      style: sw.value ? `--swatch-color:${sw.value}` : '',
      title: sw.label,
      'aria-label': sw.label,
      onclick: () => {
        draftPrefs.accent = sw.value;
        updateDraft(true);
      },
    }, sw.value ? '' : 'DEF');
    accentButtons.set(sw.value, btn);
    accentRow.appendChild(btn);
  }
  accentRow.appendChild(customAccentInput);

  const profileCard = el('section', { class: 'vessel forum-panel-vessel', 'aria-labelledby': 'profile-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'profile-h' }, '// MEMBER SETTINGS & PROFILE'),
      el('div', { class: 'section-line' }),
    ),
    el('div', { class: 'forum-avatar-row' },
      avatarThumbHost,
      el('div', { class: 'forum-form-stack', style: 'flex:1;min-width:200px' },
        el('div', { class: 'forum-avatar-actions' },
          el('label', { class: 'forum-btn forum-btn--sm forum-btn--primary forum-file-label' }, 'Upload PFP', fileInput),
          importBskyBtn,
          clearAvatarBtn,
        ),
        avatarStatus,
      ),
    ),
    el('div', { class: 'forum-form-stack' },
      el('div', { class: 'forum-admin-grid' },
        el('label', { class: 'forum-field-label' }, 'Display Name', dn),
        el('label', { class: 'forum-field-label' }, 'Pronouns (Flair)', pronounsIn),
        el('label', { class: 'forum-field-label' }, 'Rank / Title', title),
        el('label', { class: 'forum-field-label' }, 'Location', loc),
      ),
      el('div', { class: 'forum-bot-settings-box' },
        el('label', { class: 'forum-check-label' }, isBotChk, 'Label this account as a bot (voluntary)'),
        el('span', { class: 'forum-topic-sub' }, 'Self-applied BOT badge shown on your posts, member listing, and top bar. Optional and toggleable anytime.'),
        botLabelWrap,
      ),
      el('div', { class: 'forum-field-label' }, 'Signature', buildBbcodeBar(sig), sig),
    ),
  );

  const contentFilterCard = el('section', { class: 'vessel forum-panel-vessel', 'aria-labelledby': 'content-filter-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'content-filter-h' }, '// CONTENT & NSFW FILTER'),
      el('div', { class: 'section-line' }),
    ),
    el('p', { class: 'forum-settings-subtitle' },
      'Control 18+ boards, [nsfw] body blocks, and search results.',
    ),
    nsfwSegGroup,
    el('div', { class: 'forum-nsfw-select-row' },
      el('label', { class: 'forum-field-label', style: 'flex:1 1 260px' }, 'Filter Mode', nsfwSelect),
      applyNsfwBtn,
    ),
  );

  const notifCard = el('section', { class: 'vessel forum-panel-vessel', 'aria-labelledby': 'notif-prefs-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'notif-prefs-h' }, '// IN-APP NOTIFICATIONS'),
      el('div', { class: 'section-line' }),
    ),
    el('p', { class: 'forum-settings-subtitle' },
      'Choose which in-app Alerts appear in the forum (no email or external push).',
    ),
    el('div', { class: 'forum-form-stack', style: 'gap:4px' },
      el('label', { class: 'forum-check-label' }, notifyRepliesChk, 'Notify on replies to my topics & watched threads'),
      el('label', { class: 'forum-check-label' }, notifyQuotesChk, 'Notify when someone quotes my post'),
      el('label', { class: 'forum-check-label' }, notifyMentionsChk, 'Notify when someone @mentions my handle'),
      el('label', { class: 'forum-check-label' }, autoWatchTopicsChk, 'Auto-watch topics I create or reply in'),
    ),
  );

  const appearanceCard = el('section', { class: 'vessel forum-panel-vessel', 'aria-labelledby': 'appearance-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'appearance-h' }, '// FORUM APPEARANCE (FORUMS ONLY)'),
      el('div', { class: 'section-line' }),
    ),
    el('p', { class: 'forum-settings-subtitle' },
      'Customize skins, backgrounds, fonts, panel borders, and density for the private forum without changing lastnpcalex.agency pages.',
    ),
    el('div', { class: 'forum-field-label', style: 'margin-bottom:6px' }, 'Theme / Skin'),
    skinGrid,
    el('div', { class: 'forum-admin-grid' },
      el('label', { class: 'forum-field-label' }, 'Background', bgSelect),
      el('label', { class: 'forum-field-label' }, 'Typography', fontSelect),
      el('label', { class: 'forum-field-label' }, 'Panel Frame', frameSelect),
      el('label', { class: 'forum-field-label' }, 'Density', densitySelect),
    ),
    customBgWrap,
    el('div', { class: 'forum-field-label', style: 'margin:10px 0' }, 'Accent Color', accentRow),
    el('div', { class: 'forum-toggle-grid' },
      el('label', { class: 'forum-check-label' }, showSigsChk, 'Show Signatures'),
      el('label', { class: 'forum-check-label' }, showAvatarsChk, 'Show Avatars'),
      el('label', { class: 'forum-check-label' }, livePreviewChk, 'Live preview across page'),
    ),
  );

  const saveBar = el('div', { class: 'vessel forum-save-bar' },
    dirtyNote,
    el('div', { class: 'forum-postbit-actions' }, saveBtn, revertBtn, resetDefaultBtn),
  );

  const previewCard = el('section', { class: 'vessel forum-panel-vessel forum-preview-sticky', 'aria-labelledby': 'preview-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'preview-h' }, '// LIVE FORUM PREVIEW'),
      el('div', { class: 'section-line' }),
    ),
    el('p', { class: 'forum-settings-subtitle' }, 'Interactive preview of how boards, postbits, quotes, code blocks, and your PFP render.'),
    previewStage,
  );

  viewEl.appendChild(
    el('div', { class: 'forum-settings-layout' },
      el('div', { class: 'forum-settings-col' }, contentFilterCard, notifCard, profileCard, appearanceCard, saveBar),
      el('div', { class: 'forum-settings-col' }, previewCard),
    ),
  );

  updateDraft(false);
}

/* ── View: Mod / Admin / Owner Control Panel ── */
async function renderModPanel(tab = 'boards') {
  if (!me.isAdmin) {
    setBanner('Administrator privileges required.', 'error');
    navigate('/');
    return;
  }
  const activeTab = (tab === 'admins' && !me.isOwner) ? 'boards' : tab;
  lastModTab = activeTab;
  updateSubnav('mod');
  setBreadcrumbs([{ label: 'Board Index', sub: '/' }, { label: 'Mod / Admin' }]);
  viewEl.innerHTML = '';

  const sec = el('section', { class: 'vessel forum-panel-vessel', 'aria-labelledby': 'mod-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'mod-h' }, '// FORUM ADMINISTRATION'),
      el('div', { class: 'section-line' }),
    ),
  );

  const tabs = [
    ['boards', 'Boards'],
    ['members', 'Members'],
    ['storage', 'Storage'],
    ['log', 'Mod Log'],
  ];
  if (me.isOwner) tabs.push(['admins', 'Admins (Owner Only)']);

  sec.appendChild(el('div', { class: 'forum-admin-tabs' },
    tabs.map(([id, label]) => el('button', {
      type: 'button',
      class: `forum-btn forum-btn--sm${activeTab === id ? ' forum-btn--primary' : ''}`,
      onclick: () => navigate(`/mod?tab=${id}`),
    }, label)),
  ));

  const body = el('div', { class: 'forum-admin-body' }, 'Loading…');
  sec.appendChild(body);
  viewEl.appendChild(sec);

  if (activeTab === 'boards') {
    const data = await api('/api/forum/index?includeNsfw=1');
    body.innerHTML = '';
    const { topLevel, flatHierarchy } = orderBoardsHierarchically(data.boards || []);
    const slugIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'slug (e.g. off-topic)', pattern: '[a-z0-9-]+', required: true });
    const catIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'Category', value: 'COMMON CHANNELS', required: true });
    const titleIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'Board Title', required: true });
    const descIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'Short description' });
    const sortIn = el('input', { type: 'number', class: 'forum-input', value: '40', min: '0' });
    const nsfwChk = el('input', { type: 'checkbox' });
    const parentSel = el('select', {
      class: 'forum-select',
      'aria-label': 'Parent Board',
      onchange: () => {
        const chosen = topLevel.find(tb => tb.slug === parentSel.value);
        if (chosen) catIn.value = chosen.category;
      },
    },
      el('option', { value: '' }, 'None (Top-level)'),
      ...topLevel.map(tb => el('option', { value: tb.slug }, `${tb.title} (${tb.category})`)),
    );

    body.appendChild(el('form', {
      class: 'forum-form-stack',
      style: 'margin-bottom:18px;padding-bottom:16px;border-bottom:1px solid var(--stroke-subtle)',
      onsubmit: async e => {
        e.preventDefault();
        try {
          await api('/api/forum/admin/boards', {
            method: 'POST',
            body: JSON.stringify({
              slug: slugIn.value.trim(),
              parentSlug: parentSel.value || null,
              category: catIn.value.trim(),
              title: titleIn.value.trim(),
              description: descIn.value.trim(),
              sortOrder: Number(sortIn.value || 0),
              nsfw: nsfwChk.checked,
            }),
          });
          setBanner('Board created.', 'ok');
          renderModPanel('boards');
        } catch (err) {
          setBanner(err.message, 'error');
        }
      },
    },
      el('div', { class: 'forum-admin-grid' },
        el('label', { class: 'forum-field-label' }, 'Slug', slugIn),
        el('label', { class: 'forum-field-label' }, 'Parent Board', parentSel),
        el('label', { class: 'forum-field-label' }, 'Category', catIn),
        el('label', { class: 'forum-field-label' }, 'Title', titleIn),
        el('label', { class: 'forum-field-label' }, 'Order', sortIn),
      ),
      el('label', { class: 'forum-field-label' }, 'Description', descIn),
      el('div', { class: 'forum-toggle-grid', style: 'margin:4px 0 8px' },
        el('label', { class: 'forum-check-label' }, nsfwChk, 'NSFW (18+ board)'),
      ),
      el('div', {}, el('button', { type: 'submit', class: 'forum-btn forum-btn--primary forum-btn--sm' }, '+ Create Board')),
    ));

    const tbody = el('tbody');
    for (const b of flatHierarchy) {
      tbody.appendChild(el('tr', {},
        el('td', {}, b.slug),
        el('td', {}, b.category),
        el('td', {},
          el('a', {
            class: 'forum-topic-link',
            href: routePath(`/board/${b.slug}`),
            onclick: e => { e.preventDefault(); navigate(`/board/${b.slug}`); },
          }, b.title),
          b.nsfw ? el('span', { class: 'forum-tag forum-tag--nsfw', style: 'margin-left:6px' }, '18+ NSFW') : null,
          b.parentSlug ? el('span', { class: 'forum-admin-parent-tag' }, `↳ ${b.parentSlug}`) : null,
        ),
        el('td', {}, `${b.locked ? 'Locked' : 'Open'}${b.nsfw ? ' · 18+' : ''}`),
        el('td', {},
          el('div', { class: 'forum-postbit-actions' },
            el('button', {
              type: 'button',
              class: 'forum-btn forum-btn--sm',
              onclick: () => navigate(`/board/${b.slug}`),
            }, 'Open'),
            el('button', {
              type: 'button',
              class: 'forum-btn forum-btn--sm',
              onclick: async () => {
                await api(`/api/forum/admin/boards/${b.slug}`, {
                  method: 'PUT',
                  body: JSON.stringify({ nsfw: !b.nsfw }),
                });
                renderModPanel('boards');
              },
            }, b.nsfw ? 'Mark SFW' : 'Mark NSFW'),
            el('button', {
              type: 'button',
              class: 'forum-btn forum-btn--sm',
              onclick: async () => {
                await api(`/api/forum/admin/boards/${b.slug}`, {
                  method: 'PUT',
                  body: JSON.stringify({ locked: !b.locked }),
                });
                renderModPanel('boards');
              },
            }, b.locked ? 'Unlock' : 'Lock'),
            el('button', {
              type: 'button',
              class: 'forum-btn forum-btn--sm forum-btn--danger',
              onclick: async () => {
                if (!await confirmAction('[ DELETE BOARD ]', `Delete board "${b.title}"?`, 'Delete')) return;
                try {
                  await api(`/api/forum/admin/boards/${b.slug}?force=1`, { method: 'DELETE' });
                  renderModPanel('boards');
                } catch (err) {
                  setBanner(err.message, 'error');
                }
              },
            }, 'Delete'),
          ),
        ),
      ));
    }
    body.appendChild(el('div', { class: 'forum-table-scroll' },
      el('table', { class: 'forum-data-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Slug'), el('th', {}, 'Category'), el('th', {}, 'Title'), el('th', {}, 'Status'), el('th', {}, 'Actions'))),
        tbody,
      ),
    ));
  } else if (activeTab === 'members') {
    const data = await api('/api/forum/members');
    body.innerHTML = '';
    const handleIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'handle.bsky.social or did:plc:...', required: true });
    attachHandleTypeahead(handleIn);
    body.appendChild(el('form', {
      class: 'forum-inline-form',
      onsubmit: async e => {
        e.preventDefault();
        try {
          const val = handleIn.value.trim();
          const res = await api('/api/forum/admin/members', {
            method: 'POST',
            body: JSON.stringify(val.startsWith('did:') ? { did: val } : { handle: val }),
          });
          setBanner(`Admitted @${res.handle}${res.pdsSynced ? ' (synced to PDS)' : ' (queued for Owner PDS sync)'}.`, 'ok');
          renderModPanel('members');
        } catch (err) {
          setBanner(err.message, 'error');
        }
      },
    }, handleIn, el('button', { type: 'submit', class: 'forum-btn forum-btn--primary forum-btn--sm' }, 'Admit Member')));

    const tbody = el('tbody');
    for (const m of data.members || []) {
      const canRemove = m.role === 'member' || (me.isOwner && m.role !== 'owner');
      tbody.appendChild(el('tr', {},
        el('td', {},
          el('div', { class: 'forum-member-name-row' },
            el('span', {}, '@' + m.handle),
            botBadge(m.is_bot, m.bot_label),
          ),
          el('div', { class: 'forum-topic-sub' }, m.did),
        ),
        el('td', {}, roleBadge(m.role), m.pds_sync_pending ? el('span', { class: 'forum-tag', style: 'margin-left:6px' }, 'PDS SYNC PENDING') : null),
        el('td', {}, canRemove ? el('button', {
          type: 'button',
          class: 'forum-btn forum-btn--sm forum-btn--danger',
          onclick: async () => {
            if (!await confirmAction('[ REMOVE MEMBER ]', `Revoke forum access for @${m.handle}?`, 'Remove')) return;
            try {
              await api('/api/forum/admin/members', { method: 'DELETE', body: JSON.stringify({ did: m.did }) });
              renderModPanel('members');
            } catch (err) {
              setBanner(err.message, 'error');
            }
          },
        }, 'Remove') : el('span', { class: 'forum-topic-sub' }, m.role === 'owner' ? 'Owner' : 'Owner-managed')),
      ));
    }
    body.appendChild(el('div', { class: 'forum-table-scroll' },
      el('table', { class: 'forum-data-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Account'), el('th', {}, 'Role'), el('th', {}, 'Action'))),
        tbody,
      ),
    ));
  } else if (activeTab === 'log') {
    const data = await api('/api/forum/mod/log');
    body.innerHTML = '';
    const tbody = el('tbody');
    for (const l of data.logs || []) {
      tbody.appendChild(el('tr', {},
        el('td', {}, fmtDate(l.created_at)),
        el('td', {}, '@' + (l.actor_handle || l.actor_did)),
        el('td', {}, l.action.toUpperCase()),
        el('td', {}, l.target_uri),
      ));
    }
    body.appendChild(el('div', { class: 'forum-table-scroll' },
      el('table', { class: 'forum-data-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Date'), el('th', {}, 'Moderator'), el('th', {}, 'Action'), el('th', {}, 'Target URI'))),
        tbody,
      ),
    ));
  } else if (activeTab === 'storage') {
    const data = await api('/api/forum/media?scope=all');
    body.innerHTML = '';
    body.appendChild(buildStorageQuotaWidget(data.quota || {}));
    const items = data.items || [];
    if (!items.length) {
      body.appendChild(el('p', { class: 'forum-gate-copy', style: 'margin:10px 0 0' }, 'No media attachments have been uploaded to R2 yet.'));
      return;
    }
    const tbody = el('tbody');
    for (const item of items) {
      tbody.appendChild(el('tr', {},
        el('td', {},
          el('strong', {}, item.filename),
          el('div', { class: 'forum-topic-sub' }, item.mime),
          item.altText ? el('div', { class: 'forum-topic-sub' }, `ALT: ${item.altText}`) : null,
        ),
        el('td', {}, item.kind.toUpperCase()),
        el('td', {}, formatBytes(item.sizeBytes)),
        el('td', {}, '@' + item.uploaderHandle),
        el('td', {}, fmtDate(item.createdAt)),
        el('td', {},
          el('div', { class: 'forum-postbit-actions' },
            el('a', { class: 'forum-btn forum-btn--sm', href: item.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open'),
            el('button', {
              type: 'button',
              class: 'forum-btn forum-btn--sm forum-btn--danger',
              onclick: async () => {
                if (!await confirmAction('[ DELETE MEDIA ]', `Delete ${item.filename} (${formatBytes(item.sizeBytes)}) uploaded by @${item.uploaderHandle}?`, 'Delete')) return;
                await api(`/api/forum/media/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
                setBanner(`Deleted ${item.filename} (${formatBytes(item.sizeBytes)}).`, 'ok');
                renderModPanel('storage');
              },
            }, 'Delete'),
          ),
        ),
      ));
    }
    body.appendChild(el('div', { class: 'forum-table-scroll', style: 'margin-top:12px' },
      el('table', { class: 'forum-data-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'File'), el('th', {}, 'Type'), el('th', {}, 'Size'), el('th', {}, 'Uploader'), el('th', {}, 'Uploaded'), el('th', {}, 'Actions'))),
        tbody,
      ),
    ));
  } else if (activeTab === 'admins' && me.isOwner) {
    const data = await api('/api/forum/members');
    body.innerHTML = '';

    const ownerControls = el('div', { class: 'forum-postbit-actions', style: 'margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--stroke-subtle)' });
    if (!me.lexiconsPublished) {
      ownerControls.appendChild(el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--primary forum-btn--sm',
        onclick: async () => {
          setBanner('Publishing Space Lexicons to your PDS…');
          try {
            await api('/api/admin/spaces/publish-lexicons', { method: 'POST' });
            me = await api('/api/forum/me');
            setBanner('Space Lexicons published to your PDS. Next, click Step 2 to authorize Space Management.', 'ok');
            renderModPanel('admins');
          } catch (err) {
            setBanner(err.message, 'error');
          }
        },
      }, '1. Publish Space Lexicons'));
    } else if (!me.hasManageScope) {
      ownerControls.appendChild(el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--primary forum-btn--sm',
        onclick: async () => {
          setBanner('Opening ATProto Owner Space authorization…');
          try {
            await Auth.login(me.handle, location.href, { scopeProfile: 'owner-manage' });
          } catch (err) {
            setBanner(err.message, 'error');
          }
        },
      }, '2. Authorize Owner Space Management'));
    } else {
      ownerControls.appendChild(el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--primary forum-btn--sm',
        onclick: async () => {
          setBanner('Bootstrapping ATProto Spaces & seeding boards…');
          try {
            await api('/api/admin/spaces/bootstrap', { method: 'POST' });
            me = await api('/api/forum/me');
            setBanner('Spaces bootstrapped, Lexicons verified, and pending memberships synced.', 'ok');
            renderModPanel('admins');
          } catch (err) {
            setBanner(err.message, 'error');
          }
        },
      }, '3. Bootstrap Spaces & Seed Boards'));
    }
    ownerControls.appendChild(el('button', {
      type: 'button',
      class: 'forum-btn forum-btn--sm',
      onclick: async () => {
        setBanner('Syncing Spaces with PDS…');
        try {
          await runSpaceSyncFlush({ rerender: () => renderModPanel('admins') });
        } catch (err) {
          setBanner(err.message, 'error');
        }
      },
    }, 'Sync Spaces & Flush PDS'));
    body.appendChild(ownerControls);

    const promoIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'Promote member handle or DID to Admin...', required: true });
    attachHandleTypeahead(promoIn);
    body.appendChild(el('form', {
      class: 'forum-inline-form',
      onsubmit: async e => {
        e.preventDefault();
        try {
          const val = promoIn.value.trim();
          const res = await api('/api/forum/owner/admins', {
            method: 'POST',
            body: JSON.stringify(val.startsWith('did:') ? { did: val } : { handle: val }),
          });
          setBanner(`Promoted @${res.handle} to delegated Admin.`, 'ok');
          renderModPanel('admins');
        } catch (err) {
          setBanner(err.message, 'error');
        }
      },
    }, promoIn, el('button', { type: 'submit', class: 'forum-btn forum-btn--primary forum-btn--sm' }, 'Grant Admin Role')));

    const admins = (data.members || []).filter(m => m.role === 'admin' || m.role === 'owner');
    const tbody = el('tbody');
    for (const a of admins) {
      tbody.appendChild(el('tr', {},
        el('td', {}, '@' + a.handle, el('div', { class: 'forum-topic-sub' }, a.did)),
        el('td', {}, roleBadge(a.role)),
        el('td', {}, a.role === 'admin' ? el('button', {
          type: 'button',
          class: 'forum-btn forum-btn--sm forum-btn--danger',
          onclick: async () => {
            if (!await confirmAction('[ DEMOTE ADMIN ]', `Demote @${a.handle} back to regular Member?`, 'Demote')) return;
            await api('/api/forum/owner/admins', { method: 'DELETE', body: JSON.stringify({ did: a.did }) });
            renderModPanel('admins');
          },
        }, 'Demote to Member') : el('span', { class: 'forum-topic-sub' }, 'Space Authority')),
      ));
    }
    body.appendChild(el('div', { class: 'forum-table-scroll' },
      el('table', { class: 'forum-data-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Account'), el('th', {}, 'Role'), el('th', {}, 'Action'))),
        tbody,
      ),
    ));
  }
}

async function renderRoute() {
  if (!me?.access) {
    applyForumPrefs(DEFAULT_PREFS, document.body);
    renderGate();
    return;
  }
  gateEl.hidden = true;
  shellEl.hidden = false;
  syncViewerStrip();
  viewerHandleEl.textContent = '@' + me.handle;
  viewerBadgeEl.textContent = me.role.toUpperCase();
  viewerBadgeEl.className = `forum-role-badge${me.role !== 'member' ? ` forum-role-badge--${me.role}` : ''}`;
  modTabEl.hidden = !me.isAdmin;

  if (me.isOwner && !me.lexiconsPublished) {
    setBanner('Spaces are not initialized yet. Open Mod / Admin → Admins (or click Open Space Bootstrap) to publish Space Lexicons first.');
  } else if (me.isOwner && !me.spaceInitialized && !me.hasManageScope) {
    setBanner('Space Lexicons are published. Open Mod / Admin → Admins to authorize Space Management and create the Spaces.');
  } else if (!me.hasSpaceScope) {
    setBanner('Your ATProto session lacks Forum Space permissions. Posting requires re-authorization.', '', reauthForumAction());
  } else if (me.isOwner && me.pdsSyncPendingCount > 0) {
    if (!me.hasManageScope) {
      setBanner(
        `${me.pdsSyncPendingCount} membership change(s) pending PDS sync — your current session lacks Owner Space Management permission.`,
        '',
        ownerManageAction(),
      );
    } else {
      setBanner(
        `${me.pdsSyncPendingCount} membership change(s) pending PDS sync.`,
        '',
        {
          label: 'Flush to PDS',
          onClick: async () => {
            setBanner('Flushing pending memberships to your PDS…');
            try {
              await runSpaceSyncFlush({ rerender: () => renderRoute() });
            } catch (err) {
              setBanner(err.message, 'error');
            }
          },
        },
      );
    }
  } else if (staleUiVersion) {
    setBanner('');
  }

  const r = parseRoute();
  if (r.view !== 'profile') applyForumPrefs(activeSavedPrefs, document.body);
  try {
    if (r.view === 'board') await renderBoard(r.slug, r.page, r.compose);
    else if (r.view === 'topic') await renderTopic(r.authorDid, r.rkey, r.page);
    else if (r.view === 'members') await renderMembers();
    else if (r.view === 'search') await renderSearch(r.q);
    else if (r.view === 'notifications') await renderNotifications();
    else if (r.view === 'profile') await renderProfile();
    else if (r.view === 'mod') await renderModPanel(r.tab);
    else await renderIndex();
  } catch (err) {
    viewEl.innerHTML = '';
    setBanner(err.message, 'error');
  }
}

if (handleInput) attachHandleTypeahead(handleInput);

loginForm.addEventListener('submit', async e => {
  e.preventDefault();
  const handle = handleInput.value.trim();
  if (!handle) return;
  loginBtn.disabled = true;
  gateStatus.textContent = 'Opening ATProto authentication…';
  try {
    await Auth.login(handle, location.href, { scopeProfile: 'forum' });
  } catch (err) {
    gateStatus.textContent = err.message;
    loginBtn.disabled = false;
  }
});

logoutBtn.addEventListener('click', async () => {
  await Auth.logout();
  location.reload();
});

if (viewerNsfwBtn) {
  viewerNsfwBtn.addEventListener('click', async () => {
    await navigate('/profile');
    document.getElementById('content-filter-h')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function toggleInlineSpoiler(sp) {
  if (!sp) return;
  const open = sp.classList.toggle('is-revealed');
  sp.setAttribute('aria-expanded', open ? 'true' : 'false');
}

viewEl.addEventListener('click', e => {
  const sp = e.target.closest('.forum-inline-spoiler');
  if (sp) toggleInlineSpoiler(sp);
});

viewEl.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const sp = e.target.closest('.forum-inline-spoiler');
  if (sp) {
    e.preventDefault();
    toggleInlineSpoiler(sp);
  }
});

document.querySelectorAll('.forum-tab-btn[data-nav]').forEach(a => {
  a.addEventListener('click', e => {
    e.preventDefault();
    const key = a.dataset.nav;
    navigate(key === 'index' ? '/' : `/${key}`);
  });
});

window.addEventListener('popstate', renderRoute);

let lastAlertCheckAt = 0;
window.addEventListener('focus', async () => {
  if (!me?.access) return;
  const now = Date.now();
  if (now - lastAlertCheckAt < 45000) return;
  lastAlertCheckAt = now;
  try {
    const fresh = await api('/api/forum/me', { noAutoReload: true });
    if (typeof fresh.unreadNotifications === 'number') syncNotifBadge(fresh.unreadNotifications);
  } catch { /* ignore background focus refresh failure */ }
});

async function boot() {
  const url = new URL(location.href);
  const authError = url.searchParams.get('auth_error');
  let pendingAuthError = '';
  if (authError) {
    const hints = {
      invalid_scope: 'Space declarations could not be resolved yet. Ensure Step 1 (Publish Space Lexicons) completed and DNS _lexicon records have propagated.',
      access_denied: 'ATProto authorization was canceled.',
    };
    pendingAuthError = `Authentication error (${authError})${hints[authError] ? `: ${hints[authError]}` : ''}`;
    url.searchParams.delete('auth_error');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }

  try {
    me = await api('/api/forum/me');
  } catch (err) {
    me = { authenticated: false, access: false };
    gateStatus.textContent = err.message;
  }
  if (me?.access) {
    activeSavedPrefs = normalizePrefs(me.prefs || loadLocalPrefs(me.did) || DEFAULT_PREFS);
    saveLocalPrefs(me.did, activeSavedPrefs);
    applyForumPrefs(activeSavedPrefs, document.body);
  }
  await renderRoute();
  if (pendingAuthError) {
    gateStatus.textContent = pendingAuthError;
    if (!shellEl.hidden) setBanner(pendingAuthError, 'error');
  }
}

boot();
