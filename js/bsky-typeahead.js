/**
 * bsky-typeahead.js — Reusable ATProto handle autocomplete combobox.
 *
 * Uses the public Bluesky AppView actor typeahead endpoint with a fixed-position
 * document.body portal so dropdown menus never clip inside overflow:hidden vessels.
 */

export const TYPEAHEAD_ENDPOINT = 'https://public.api.bsky.app/xrpc/app.bsky.actor.searchActorsTypeahead';
export const PROFILE_ENDPOINT = 'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile';
export const RESOLVE_HANDLE_ENDPOINT = 'https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle';

function isLikelyDomainHandle(q) {
  return (
    q.includes('.') &&
    /\.[a-z]{2,}$/i.test(q) &&
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(q)
  );
}

async function lookupExactHandle(query, signal) {
  try {
    const profRes = await fetch(`${PROFILE_ENDPOINT}?actor=${encodeURIComponent(query)}`, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (profRes.ok) {
      const prof = await profRes.json().catch(() => null);
      if (prof?.did && prof?.handle) {
        return {
          did: prof.did,
          handle: prof.handle,
          displayName: prof.displayName || '',
          avatar: prof.avatar || null,
        };
      }
    }
  } catch {
    if (signal?.aborted) return null;
  }

  try {
    const idRes = await fetch(`${RESOLVE_HANDLE_ENDPOINT}?handle=${encodeURIComponent(query)}`, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (idRes.ok) {
      const resolved = await idRes.json().catch(() => null);
      if (resolved?.did) {
        return {
          did: resolved.did,
          handle: query,
          displayName: 'ATProto handle',
          avatar: null,
        };
      }
    }
  } catch {
    /* ignore lookup errors so manual entry remains seamless */
  }
  return null;
}

function mergeActors(exactActor, typeaheadActors, limit) {
  const out = [];
  const seenHandles = new Set();
  const seenDids = new Set();
  const push = actor => {
    if (!actor || typeof actor.handle !== 'string' || !actor.handle.trim()) return;
    const hKey = actor.handle.trim().toLowerCase();
    const dKey = typeof actor.did === 'string' && actor.did ? actor.did : '';
    if (seenHandles.has(hKey) || (dKey && seenDids.has(dKey))) return;
    seenHandles.add(hKey);
    if (dKey) seenDids.add(dKey);
    out.push(actor);
  };
  if (exactActor) push(exactActor);
  for (const item of typeaheadActors || []) {
    if (out.length >= limit) break;
    push(item);
  }
  return out.slice(0, limit);
}

const STYLE_ID = 'bsky-typeahead-styles';
const MAX_CACHE = 50;
let seqCounter = 0;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.bsky-typeahead-list {
  position: fixed;
  z-index: 9500;
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  border: 1px solid var(--stroke, rgba(139, 92, 246, 0.38));
  background: var(--vessel-solid, rgba(14, 10, 26, 0.96));
  color: var(--text-heading, #e8f6ff);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42);
  font-family: var(--font-signal-mono, 'Share Tech Mono', ui-monospace, monospace);
  overflow-y: auto;
}
.bsky-typeahead-list[hidden] {
  display: none !important;
}
body[data-forum-frame="rounded"] .bsky-typeahead-list {
  border-radius: 6px;
}
.bsky-typeahead-option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 7px 11px;
  cursor: pointer;
  border-bottom: 1px solid var(--stroke-subtle, rgba(139, 92, 246, 0.18));
  transition: background-color 0.12s ease;
}
.bsky-typeahead-option:last-child {
  border-bottom: none;
}
.bsky-typeahead-option:hover,
.bsky-typeahead-option[aria-selected="true"] {
  background: var(--vessel-hover, rgba(30, 20, 56, 0.9));
}
.bsky-typeahead-avatar {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  border: 1px solid var(--stroke, rgba(139, 92, 246, 0.38));
  background: rgba(139, 92, 246, 0.14);
  color: var(--accent, #75fbfd);
  display: grid;
  place-items: center;
  font-size: 0.68rem;
  font-weight: 700;
  object-fit: cover;
}
body[data-forum-frame="rounded"] .bsky-typeahead-avatar {
  border-radius: 6px;
}
.bsky-typeahead-meta {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.bsky-typeahead-handle {
  font-size: 0.82rem;
  font-weight: 700;
  color: var(--accent, #75fbfd);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bsky-typeahead-name {
  font-size: 0.72rem;
  color: var(--text-soft, #9bb7d0);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
`;
  (document.head || document.documentElement).appendChild(style);
}

function getInitials(label) {
  const clean = String(label || '?').replace(/^@+/, '').trim();
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase() || '?';
}

function buildAvatar(actor) {
  const initials = getInitials(actor.displayName || actor.handle);
  const fallback = document.createElement('span');
  fallback.className = 'bsky-typeahead-avatar';
  fallback.setAttribute('aria-hidden', 'true');
  fallback.textContent = initials;
  if (!actor.avatar) return fallback;

  const img = document.createElement('img');
  img.className = 'bsky-typeahead-avatar';
  img.src = actor.avatar;
  img.alt = '';
  img.loading = 'lazy';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => {
    if (img.parentNode) img.parentNode.replaceChild(fallback, img);
  });
  return img;
}

/**
 * Attach ATProto handle typeahead autocomplete to a text input element.
 *
 * @param {HTMLInputElement} input
 * @param {{ endpoint?: string, limit?: number, onSelect?: (actor: object) => void }} [options]
 * @returns {{ close: () => void, destroy: () => void } | null}
 */
export function attachHandleTypeahead(input, options = {}) {
  if (!input || input.tagName !== 'INPUT') return null;
  if (input._bskyTypeaheadDestroy) input._bskyTypeaheadDestroy();

  ensureStyles();

  const endpoint = options.endpoint || TYPEAHEAD_ENDPOINT;
  const limit = Number.isFinite(Number(options.limit)) ? Number(options.limit) : 6;
  const onSelect = typeof options.onSelect === 'function' ? options.onSelect : null;

  const listId = `bsky-typeahead-list-${++seqCounter}`;
  const list = document.createElement('div');
  list.id = listId;
  list.className = 'bsky-typeahead-list';
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  document.body.appendChild(list);

  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocapitalize', 'none');
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('spellcheck', 'false');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', listId);

  const cache = new Map();
  let actors = [];
  let activeIndex = -1;
  let debounceTimer = 0;
  let blurTimer = 0;
  let abortCtrl = null;
  let destroyed = false;

  function isOpen() {
    return !list.hidden && actors.length > 0;
  }

  function close() {
    clearTimeout(debounceTimer);
    if (abortCtrl) {
      abortCtrl.abort();
      abortCtrl = null;
    }
    actors = [];
    activeIndex = -1;
    list.hidden = true;
    list.innerHTML = '';
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function position() {
    if (destroyed) return;
    if (!input.isConnected) {
      destroy();
      return;
    }
    const rect = input.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      close();
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(rect.width, 260), Math.max(120, vw - 16));
    let left = rect.left;
    if (left + width > vw - 8) left = Math.max(8, vw - 8 - width);
    if (left < 8) left = 8;

    const spaceBelow = vh - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    list.style.left = `${Math.round(left)}px`;
    list.style.width = `${Math.round(width)}px`;

    if (spaceBelow < 180 && spaceAbove > spaceBelow) {
      list.style.top = 'auto';
      list.style.bottom = `${Math.round(vh - rect.top + 4)}px`;
      list.style.maxHeight = `${Math.max(90, Math.min(280, Math.floor(spaceAbove)))}px`;
    } else {
      list.style.bottom = 'auto';
      list.style.top = `${Math.round(rect.bottom + 4)}px`;
      list.style.maxHeight = `${Math.max(90, Math.min(280, Math.floor(spaceBelow)))}px`;
    }
  }

  function setActive(nextIdx) {
    const children = list.children;
    if (!children.length) {
      activeIndex = -1;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    activeIndex = Math.max(-1, Math.min(children.length - 1, nextIdx));
    for (let i = 0; i < children.length; i++) {
      const selected = i === activeIndex;
      children[i].setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected) {
        input.setAttribute('aria-activedescendant', children[i].id);
        children[i].scrollIntoView({ block: 'nearest' });
      }
    }
    if (activeIndex < 0) input.removeAttribute('aria-activedescendant');
  }

  function selectActor(actor) {
    if (!actor?.handle) return;
    input.value = actor.handle;
    close();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (onSelect) onSelect(actor);
  }

  function renderResults(items) {
    if (destroyed || !input.isConnected) {
      destroy();
      return;
    }
    actors = Array.isArray(items) ? items.filter(a => a && typeof a.handle === 'string') : [];
    list.innerHTML = '';
    activeIndex = -1;
    input.removeAttribute('aria-activedescendant');

    if (!actors.length) {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      return;
    }

    actors.forEach((actor, idx) => {
      const opt = document.createElement('div');
      opt.id = `${listId}-opt-${idx}`;
      opt.className = 'bsky-typeahead-option';
      opt.setAttribute('role', 'option');
      opt.setAttribute('aria-selected', 'false');

      const meta = document.createElement('div');
      meta.className = 'bsky-typeahead-meta';

      const handleEl = document.createElement('span');
      handleEl.className = 'bsky-typeahead-handle';
      handleEl.textContent = `@${actor.handle}`;
      meta.appendChild(handleEl);

      if (actor.displayName && String(actor.displayName).trim()) {
        const nameEl = document.createElement('span');
        nameEl.className = 'bsky-typeahead-name';
        nameEl.textContent = String(actor.displayName).trim();
        meta.appendChild(nameEl);
      }

      opt.appendChild(buildAvatar(actor));
      opt.appendChild(meta);
      opt.addEventListener('pointerdown', e => {
        e.preventDefault();
        clearTimeout(blurTimer);
        selectActor(actor);
      });
      list.appendChild(opt);
    });

    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    position();
  }

  async function lookup(query) {
    if (cache.has(query)) {
      renderResults(cache.get(query));
      return;
    }
    if (abortCtrl) abortCtrl.abort();
    const ctrl = new AbortController();
    abortCtrl = ctrl;
    try {
      const typeaheadPromise = (async () => {
        try {
          const url = `${endpoint}?q=${encodeURIComponent(query)}&limit=${limit}`;
          const res = await fetch(url, {
            headers: { Accept: 'application/json' },
            signal: ctrl.signal,
          });
          if (!res.ok) return [];
          const data = await res.json().catch(() => null);
          return Array.isArray(data?.actors) ? data.actors : [];
        } catch {
          return [];
        }
      })();
      const exactPromise = isLikelyDomainHandle(query)
        ? lookupExactHandle(query, ctrl.signal)
        : Promise.resolve(null);

      const [typeaheadActors, exactActor] = await Promise.all([typeaheadPromise, exactPromise]);
      if (ctrl.signal.aborted || destroyed) return;
      const results = mergeActors(exactActor, typeaheadActors, limit);
      if (cache.size >= MAX_CACHE) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(query, results);
      renderResults(results);
    } catch {
      /* ignore aborted or network errors so manual entry remains seamless */
    } finally {
      if (abortCtrl === ctrl) abortCtrl = null;
    }
  }

  function onInput() {
    clearTimeout(debounceTimer);
    const q = String(input.value || '').trim().replace(/^@+/, '').toLowerCase();
    if (q.length < 2 || q.startsWith('did:') || /\s/.test(q)) {
      close();
      return;
    }
    debounceTimer = setTimeout(() => {
      lookup(q);
    }, 180);
  }

  function onKeyDown(e) {
    if (!isOpen()) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(activeIndex + 1 >= actors.length ? 0 : activeIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(activeIndex <= 0 ? actors.length - 1 : activeIndex - 1);
    } else if (e.key === 'Enter' && activeIndex >= 0 && actors[activeIndex]) {
      e.preventDefault();
      selectActor(actors[activeIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  function onBlur() {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      close();
    }, 120);
  }

  function onDocPointerDown(e) {
    if (destroyed) return;
    if (!input.isConnected) {
      destroy();
      return;
    }
    if (e.target === input || list.contains(e.target)) return;
    close();
  }

  function onReposition() {
    if (isOpen()) position();
  }

  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKeyDown);
  input.addEventListener('blur', onBlur);
  document.addEventListener('pointerdown', onDocPointerDown);
  window.addEventListener('resize', onReposition);
  window.addEventListener('scroll', onReposition, true);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    close();
    clearTimeout(blurTimer);
    input.removeEventListener('input', onInput);
    input.removeEventListener('keydown', onKeyDown);
    input.removeEventListener('blur', onBlur);
    document.removeEventListener('pointerdown', onDocPointerDown);
    window.removeEventListener('resize', onReposition);
    window.removeEventListener('scroll', onReposition, true);
    list.remove();
    if (input._bskyTypeaheadDestroy === destroy) {
      delete input._bskyTypeaheadDestroy;
    }
  }

  input._bskyTypeaheadDestroy = destroy;
  return { close, destroy };
}
