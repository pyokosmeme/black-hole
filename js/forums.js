/**
 * forums.js — Acid Burn classic bulletin board UI backed by ATProto Spaces.
 */

import * as Auth from './bsky-auth.js';
import { escapeHtml, renderForumMarkup } from './bbcode.js';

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
const viewerHandleEl = document.getElementById('forum-viewer-handle');
const viewerBadgeEl = document.getElementById('forum-viewer-badge');
const modTabEl = document.getElementById('forum-tab-mod');
const logoutBtn = document.getElementById('forum-logout-btn');

let me = null;
let lastModTab = 'boards';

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
  if (boardMatch) return { view: 'board', slug: boardMatch[1], page };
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
  if (p === '/profile') return { view: 'profile' };
  if (p === '/mod') return { view: 'mod', tab: search.get('tab') || lastModTab };
  return { view: 'index' };
}

function navigate(sub) {
  const dest = routePath(sub);
  if (window.location.pathname + window.location.search !== dest) {
    history.pushState(null, '', dest);
  }
  renderRoute();
}

function setBanner(msg = '', kind = '') {
  if (!msg) {
    statusEl.hidden = true;
    statusEl.textContent = '';
    statusEl.className = 'forum-status-banner';
    return;
  }
  statusEl.hidden = false;
  statusEl.textContent = msg;
  statusEl.className = `forum-status-banner${kind ? ` forum-status-banner--${kind}` : ''}`;
}

async function api(path, init = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(payload.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.needsReauth = Boolean(payload.needsReauth);
    err.needsManageAuth = Boolean(payload.needsManageAuth);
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

function wrapTextarea(textarea, before, after, placeholder) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? start;
  const selected = textarea.value.slice(start, end) || placeholder;
  const text = before + selected + after;
  textarea.value = textarea.value.slice(0, start) + text + textarea.value.slice(end);
  textarea.focus();
  textarea.setSelectionRange(start + before.length, start + before.length + selected.length);
}

function buildBbcodeBar(textarea) {
  const buttons = [
    ['[B]', '[b]', '[/b]', 'bold'],
    ['[I]', '[i]', '[/i]', 'italic'],
    ['[U]', '[u]', '[/u]', 'underline'],
    ['[S]', '[s]', '[/s]', 'strike'],
    ['[Quote]', '[quote]', '[/quote]', 'quoted text'],
    ['[Code]', '[code]', '[/code]', 'code'],
    ['[URL]', '[url=https://]', '[/url]', 'link text'],
    ['[Spoiler]', '[spoiler]', '[/spoiler]', 'hidden text'],
    ['[List]', '[list]\n[*]', '\n[/list]', 'item'],
  ];
  return el('div', { class: 'forum-bbcode-bar', role: 'toolbar', 'aria-label': 'BBCode formatting' },
    buttons.map(([label, pre, post, ph]) =>
      el('button', {
        type: 'button',
        class: 'forum-bb-btn',
        onclick: () => wrapTextarea(textarea, pre, post, ph),
      }, label),
    ),
  );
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

/* ── View: Board Index ── */
async function renderIndex() {
  updateSubnav('index');
  setBreadcrumbs([{ label: 'Board Index' }]);
  viewEl.innerHTML = '<div class="vessel forum-panel-vessel">Loading boards…</div>';
  const data = await api('/api/forum/index');
  viewEl.innerHTML = '';

  const grouped = new Map();
  for (const b of data.boards || []) {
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
      const lastCell = el('div', { class: 'forum-last-cell' });
      if (b.lastTopic) {
        const parts = b.lastTopic.uri.split('/');
        const tRkey = parts.pop();
        const tAuthor = parts[parts.length - 3];
        lastCell.appendChild(el('a', {
          class: 'forum-last-link',
          href: routePath(`/topic/${encodeURIComponent(tAuthor)}/${encodeURIComponent(tRkey)}`),
          onclick: e => {
            e.preventDefault();
            navigate(`/topic/${encodeURIComponent(tAuthor)}/${encodeURIComponent(tRkey)}`);
          },
        }, b.lastTopic.title));
        lastCell.appendChild(el('div', {}, `by @${b.lastTopic.authorHandle} · ${fmtDate(b.lastTopic.lastPostAt)}`));
      } else {
        lastCell.textContent = 'No posts yet';
      }

      sec.appendChild(el('div', { class: 'forum-board-row' },
        el('div', { class: 'forum-board-ident' },
          el('div', { class: 'forum-board-glyph', 'aria-hidden': 'true' }, b.locked ? '✖' : '◈'),
          el('div', { class: 'forum-board-info' },
            el('a', {
              class: 'forum-board-title',
              href: routePath(`/board/${b.slug}`),
              onclick: e => { e.preventDefault(); navigate(`/board/${b.slug}`); },
            }, b.title),
            b.locked ? el('span', { class: 'forum-tag forum-tag--lock', style: 'margin-left:8px' }, 'LOCKED') : null,
            el('p', { class: 'forum-board-desc' }, b.description),
          ),
        ),
        el('div', { class: 'forum-col-stat' }, el('span', { class: 'forum-col-stat-label' }, 'Topics:'), String(b.topicCount)),
        el('div', { class: 'forum-col-stat' }, el('span', { class: 'forum-col-stat-label' }, 'Posts:'), String(b.postCount)),
        lastCell,
      ));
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
      el('span', {}, 'Space: ', me.spaceUri),
    ),
  );
  viewEl.appendChild(statsSec);
}

/* ── View: Board Topic Listing + New Topic Composer ── */
async function renderBoard(slug, page) {
  updateSubnav('board');
  viewEl.innerHTML = '<div class="vessel forum-panel-vessel">Loading topics…</div>';
  const data = await api(`/api/forum/boards/${encodeURIComponent(slug)}?page=${page}`);
  const { board, topics, totalPages } = data;
  setBreadcrumbs([
    { label: 'Board Index', sub: '/' },
    { label: board.title },
  ]);
  viewEl.innerHTML = '';

  let composerWrap = null;
  const newTopicBtn = (!board.locked || me.isAdmin)
    ? el('button', {
        type: 'button',
        class: 'forum-btn forum-btn--primary',
        onclick: () => {
          composerWrap.hidden = !composerWrap.hidden;
          if (!composerWrap.hidden) composerWrap.querySelector('input[name="title"]').focus();
        },
      }, '+ New Topic')
    : null;

  const panel = el('section', { class: 'vessel forum-cat-vessel', 'aria-labelledby': 'board-title-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'board-title-h' }, `// ${board.title.toUpperCase()}`),
      el('div', { class: 'section-line' }),
    ),
    el('p', { class: 'forum-board-desc', style: 'margin-bottom:12px' }, board.description),
    el('div', { class: 'forum-toolbar' },
      newTopicBtn || el('span', { class: 'forum-tag forum-tag--lock' }, 'Board Locked'),
      el('span', { class: 'forum-topic-sub' }, `Page ${data.page} of ${totalPages} (${data.totalTopics} topics)`),
    ),
  );

  // Collapsible New Topic composer
  const titleInp = el('input', { type: 'text', name: 'title', class: 'forum-input', maxlength: '200', required: true, placeholder: 'Topic subject...' });
  const bodyTa = el('textarea', { name: 'body', class: 'forum-textarea', rows: '6', required: true, placeholder: 'Write your opening post (BBCode & Markdown supported)...' });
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
        setBanner(err.message, 'error');
        postBtn.disabled = false;
      }
    },
  },
    el('div', { class: 'forum-form-stack' },
      el('label', { class: 'forum-field-label' }, 'Subject', titleInp),
      el('div', { class: 'forum-field-label' }, 'Message', buildBbcodeBar(bodyTa), bodyTa),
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
    panel.appendChild(el('p', { class: 'forum-gate-copy', style: 'padding:16px 6px;margin:0' }, 'No topics in this board yet.'));
  } else {
    for (const t of topics) {
      const tags = el('span', { class: 'forum-topic-tags' });
      if (t.announcement) tags.appendChild(el('span', { class: 'forum-tag forum-tag--ann' }, 'ANN'));
      if (t.pinned) tags.appendChild(el('span', { class: 'forum-tag forum-tag--pin' }, 'PIN'));
      if (t.locked) tags.appendChild(el('span', { class: 'forum-tag forum-tag--lock' }, 'LOCK'));
      if (t.hidden) tags.appendChild(el('span', { class: 'forum-tag forum-tag--ann' }, 'HIDDEN'));

      const href = `/topic/${encodeURIComponent(t.authorDid)}/${encodeURIComponent(t.rkey)}`;
      panel.appendChild(el('div', { class: `forum-topic-row${t.hidden ? ' forum-topic-row--hidden' : ''}` },
        el('div', { class: 'forum-topic-main' },
          tags,
          el('a', {
            class: 'forum-topic-link',
            href: routePath(href),
            onclick: e => { e.preventDefault(); navigate(href); },
          }, t.title),
          el('div', { class: 'forum-topic-sub' }, `by @${t.authorHandle} · ${fmtDate(t.createdAt)}`),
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
    el('span', { class: 'forum-author-handle' }, '@' + item.authorHandle),
    prof.displayName ? el('div', { class: 'forum-author-display' }, prof.displayName) : null,
    roleBadge(prof.role),
    prof.title ? el('div', { class: 'forum-author-rank' }, prof.title) : null,
    el('div', { class: 'forum-author-meta' },
      el('div', {}, `Posts: ${prof.postCount || 0}`),
      el('div', {}, `Joined: ${fmtShortDate(prof.joinedAt)}`),
      prof.location ? el('div', {}, `Loc: ${prof.location}`) : null,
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
  bodyEl.innerHTML = renderForumMarkup(item.body);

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
          buildBbcodeBar(bodyEdit),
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
    sig.innerHTML = renderForumMarkup(prof.signature);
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
  const data = await api(`/api/forum/topics/${encodeURIComponent(authorDid)}/${encodeURIComponent(rkey)}?page=${page}`);
  const { board, topic, posts, boards, totalPages } = data;
  setBreadcrumbs([
    { label: 'Board Index', sub: '/' },
    { label: board?.title || topic.boardSlug, sub: `/board/${topic.boardSlug}` },
    { label: topic.title },
  ]);
  viewEl.innerHTML = '';

  const headSec = el('section', { class: 'vessel forum-thread-head', 'aria-labelledby': 'topic-head-title' },
    el('div', { class: 'forum-topic-tags', style: 'margin-bottom:8px' },
      topic.announcement ? el('span', { class: 'forum-tag forum-tag--ann' }, 'ANNOUNCEMENT') : null,
      topic.pinned ? el('span', { class: 'forum-tag forum-tag--pin' }, 'PINNED') : null,
      topic.locked ? el('span', { class: 'forum-tag forum-tag--lock' }, 'LOCKED') : null,
      topic.hidden ? el('span', { class: 'forum-tag forum-tag--ann' }, 'HIDDEN') : null,
    ),
    el('h1', { id: 'topic-head-title', class: 'forum-thread-title' }, topic.title),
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

    const moveSel = el('select', { class: 'forum-select', 'aria-label': 'Move topic to board' },
      (boards || []).map(b => el('option', { value: b.slug, selected: b.slug === topic.boardSlug }, b.title)),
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
    placeholder: 'Write your reply (BBCode & Markdown supported)...',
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
          setBanner(err.message, 'error');
          submitReply.disabled = false;
        }
      },
    },
      el('div', { class: 'section-header forum-cat-header' },
        el('h2', {}, '// QUICK REPLY'),
        el('div', { class: 'section-line' }),
      ),
      buildBbcodeBar(replyTa),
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
      el('td', {}, '@' + m.handle, m.display_name ? el('div', { class: 'forum-topic-sub' }, m.display_name) : null),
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
      resultsBox.appendChild(el('h3', { style: 'margin:14px 0 8px;font-family:Orbitron,sans-serif;font-size:0.9rem;color:var(--accent)' }, `Topics (${data.topics.length})`));
      if (!data.topics.length) resultsBox.appendChild(el('p', { class: 'forum-topic-sub' }, 'No matching topics.'));
      for (const t of data.topics) {
        const href = `/topic/${encodeURIComponent(t.author_did)}/${encodeURIComponent(t.rkey)}`;
        resultsBox.appendChild(el('div', { style: 'padding:8px 0;border-bottom:1px solid var(--stroke-subtle)' },
          el('a', { class: 'forum-topic-link', href: routePath(href), onclick: e => { e.preventDefault(); navigate(href); } }, t.title),
          el('div', { class: 'forum-topic-sub' }, `in #${t.board_slug} by @${t.author_handle} · ${fmtDate(t.created_at)}`),
        ));
      }

      resultsBox.appendChild(el('h3', { style: 'margin:18px 0 8px;font-family:Orbitron,sans-serif;font-size:0.9rem;color:var(--accent)' }, `Replies (${data.posts.length})`));
      if (!data.posts.length) resultsBox.appendChild(el('p', { class: 'forum-topic-sub' }, 'No matching replies.'));
      for (const p of data.posts) {
        const parts = p.topic_uri.split('/');
        const tRkey = parts.pop();
        const tAuthor = parts[parts.length - 3];
        const href = `/topic/${encodeURIComponent(tAuthor)}/${encodeURIComponent(tRkey)}`;
        resultsBox.appendChild(el('div', { style: 'padding:8px 0;border-bottom:1px solid var(--stroke-subtle)' },
          el('a', { class: 'forum-topic-link', href: routePath(href), onclick: e => { e.preventDefault(); navigate(href); } }, p.topic_title),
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

/* ── View: Profile & Signature ── */
async function renderProfile() {
  updateSubnav('profile');
  setBreadcrumbs([{ label: 'Board Index', sub: '/' }, { label: 'Profile' }]);
  viewEl.innerHTML = '<div class="vessel forum-panel-vessel">Loading profile…</div>';
  const prof = await api('/api/forum/profile');
  viewEl.innerHTML = '';

  const dn = el('input', { type: 'text', class: 'forum-input', value: prof.displayName || '', maxlength: '80', placeholder: 'Optional display name' });
  const title = el('input', { type: 'text', class: 'forum-input', value: prof.title || '', maxlength: '80', placeholder: 'Custom rank / title' });
  const loc = el('input', { type: 'text', class: 'forum-input', value: prof.location || '', maxlength: '80', placeholder: 'System / node location' });
  const sig = el('textarea', { class: 'forum-textarea', rows: '4', maxlength: '1000', placeholder: 'Classic forum signature (BBCode supported)...' }, prof.signature || '');
  const saveBtn = el('button', { type: 'submit', class: 'forum-btn forum-btn--primary' }, 'Save Profile');

  viewEl.appendChild(el('section', { class: 'vessel forum-panel-vessel', 'aria-labelledby': 'profile-h' },
    el('div', { class: 'section-header forum-cat-header' },
      el('h2', { id: 'profile-h' }, '// OPERATIVE PROFILE'),
      el('div', { class: 'section-line' }),
    ),
    el('form', {
      class: 'forum-form-stack',
      onsubmit: async e => {
        e.preventDefault();
        saveBtn.disabled = true;
        try {
          await api('/api/forum/profile', {
            method: 'PUT',
            body: JSON.stringify({
              displayName: dn.value.trim(),
              title: title.value.trim(),
              location: loc.value.trim(),
              signature: sig.value.trim(),
            }),
          });
          setBanner('Profile & signature saved to your Forum Space repo.', 'ok');
        } catch (err) {
          setBanner(err.message, 'error');
        } finally {
          saveBtn.disabled = false;
        }
      },
    },
      el('div', { class: 'forum-admin-grid' },
        el('label', { class: 'forum-field-label' }, 'Display Name', dn),
        el('label', { class: 'forum-field-label' }, 'Rank / Title', title),
        el('label', { class: 'forum-field-label' }, 'Location', loc),
      ),
      el('div', { class: 'forum-field-label' }, 'Signature', buildBbcodeBar(sig), sig),
      el('div', {}, saveBtn),
    ),
  ));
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
    const data = await api('/api/forum/index');
    body.innerHTML = '';
    const slugIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'slug (e.g. off-topic)', pattern: '[a-z0-9-]+', required: true });
    const catIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'Category', value: 'COMMON CHANNELS', required: true });
    const titleIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'Board Title', required: true });
    const descIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'Short description' });
    const sortIn = el('input', { type: 'number', class: 'forum-input', value: '40', min: '0' });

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
              category: catIn.value.trim(),
              title: titleIn.value.trim(),
              description: descIn.value.trim(),
              sortOrder: Number(sortIn.value || 0),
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
        el('label', { class: 'forum-field-label' }, 'Category', catIn),
        el('label', { class: 'forum-field-label' }, 'Title', titleIn),
        el('label', { class: 'forum-field-label' }, 'Order', sortIn),
      ),
      el('label', { class: 'forum-field-label' }, 'Description', descIn),
      el('div', {}, el('button', { type: 'submit', class: 'forum-btn forum-btn--primary forum-btn--sm' }, '+ Create Board')),
    ));

    const tbody = el('tbody');
    for (const b of data.boards || []) {
      tbody.appendChild(el('tr', {},
        el('td', {}, b.slug),
        el('td', {}, b.category),
        el('td', {}, b.title),
        el('td', {}, b.locked ? 'Locked' : 'Open'),
        el('td', {},
          el('div', { class: 'forum-postbit-actions' },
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
        el('td', {}, '@' + m.handle, el('div', { class: 'forum-topic-sub' }, m.did)),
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
          await api('/api/admin/spaces/sync', { method: 'POST' });
          setBanner('Space sync complete.', 'ok');
          renderModPanel('admins');
        } catch (err) {
          setBanner(err.message, 'error');
        }
      },
    }, 'Sync Spaces & Flush PDS'));
    body.appendChild(ownerControls);

    const promoIn = el('input', { type: 'text', class: 'forum-input', placeholder: 'Promote member handle or DID to Admin...', required: true });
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
    renderGate();
    return;
  }
  gateEl.hidden = true;
  shellEl.hidden = false;
  viewerHandleEl.textContent = '@' + me.handle;
  viewerBadgeEl.textContent = me.role.toUpperCase();
  viewerBadgeEl.className = `forum-role-badge${me.role !== 'member' ? ` forum-role-badge--${me.role}` : ''}`;
  modTabEl.hidden = !me.isAdmin;

  if (me.isOwner && !me.lexiconsPublished) {
    setBanner('Spaces are not initialized yet. Open Mod / Admin → Admins (or click Open Space Bootstrap) to publish Space Lexicons first.');
  } else if (me.isOwner && !me.spaceInitialized && !me.hasManageScope) {
    setBanner('Space Lexicons are published. Open Mod / Admin → Admins to authorize Space Management and create the Spaces.');
  } else if (!me.hasSpaceScope) {
    setBanner('Your ATProto session lacks Forum Space permissions. Posting requires re-authorization (click Profile or Sign out and back in).');
  } else if (me.isOwner && me.pdsSyncPendingCount > 0) {
    setBanner(`${me.pdsSyncPendingCount} admin membership change(s) pending PDS sync. Open Mod / Admin -> Admins to flush.`);
  }

  const r = parseRoute();
  try {
    if (r.view === 'board') await renderBoard(r.slug, r.page);
    else if (r.view === 'topic') await renderTopic(r.authorDid, r.rkey, r.page);
    else if (r.view === 'members') await renderMembers();
    else if (r.view === 'search') await renderSearch(r.q);
    else if (r.view === 'profile') await renderProfile();
    else if (r.view === 'mod') await renderModPanel(r.tab);
    else await renderIndex();
  } catch (err) {
    viewEl.innerHTML = '';
    setBanner(err.message, 'error');
  }
}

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

document.querySelectorAll('.forum-tab-btn[data-nav]').forEach(a => {
  a.addEventListener('click', e => {
    e.preventDefault();
    const key = a.dataset.nav;
    navigate(key === 'index' ? '/' : `/${key}`);
  });
});

window.addEventListener('popstate', renderRoute);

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
  await renderRoute();
  if (pendingAuthError) {
    gateStatus.textContent = pendingAuthError;
    if (!shellEl.hidden) setBanner(pendingAuthError, 'error');
  }
}

boot();
