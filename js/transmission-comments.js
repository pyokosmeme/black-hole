/**
 * transmission-comments.js — collapsed ATProto Space comments widget for transmissions.
 */

import * as Auth from './bsky-auth.js';
import * as Comment from './bsky-comment.js';
import { attachHandleTypeahead } from './bsky-typeahead.js?v=20261202f';

const MAX_CHARS = 500;

function tip(text) {
  let tooltip = null;
  const s = document.createElement('span');
  s.className = 'tx-tip';
  s.textContent = '?';
  s.addEventListener('mouseenter', () => {
    tooltip = document.createElement('div');
    tooltip.className = 'tx-tip-popup';
    tooltip.textContent = text;
    document.body.appendChild(tooltip);
    const rect = s.getBoundingClientRect();
    tooltip.style.left = Math.min(rect.left, window.innerWidth - 320) + 'px';
    tooltip.style.top = (rect.top - tooltip.offsetHeight - 8) + 'px';
  });
  s.addEventListener('mouseleave', () => {
    if (tooltip) { tooltip.remove(); tooltip = null; }
  });
  return s;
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
    node.appendChild(
      typeof c === 'string'
        ? document.createTextNode(c)
        : typeof c === 'number'
          ? document.createTextNode(String(c))
          : c,
    );
  }
  return node;
}

function fmtTime(iso) {
  return new Date(iso).toLocaleString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function svgHeart() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z');
  svg.appendChild(path);
  return svg;
}

export async function mount(container, { slug, authorDid }) {
  const subjectUri = Comment.transmissionUri(authorDid, slug);

  const summary = el('summary', { class: 'tx-comments-summary' },
    el('span', { class: 'tx-comments-label' }, '[ COMMENTS ]'),
    el('span', { class: 'tx-comments-count' }, ''),
  );
  const authBar = el('div', { class: 'tx-comments-auth' });
  const list = el('div', { class: 'tx-comments-list' }, 'loading...');
  const form = el('div', { class: 'tx-comments-form' });
  const body = el('div', { class: 'tx-comments-body' },
    el('div', { class: 'tx-comments-inner' }, authBar, form, list),
  );
  const block = el('details', { class: 'tx-comments-block' }, summary, body);
  container.appendChild(block);

  let viewer = { authenticated: false, did: null, handle: null, isOwner: false, isAdmin: false, canComment: false, revoked: false, hasSpaceScope: false };
  const deletedUris = new Set();
  const collapsedThreads = new Set();
  let sortMode = 'recent';
  let allComments = [];
  let activeInlineReply = null;

  async function refresh() {
    list.innerHTML = '';
    list.textContent = 'loading...';
    try {
      const payload = await Comment.loadComments(subjectUri);
      viewer = payload.viewer || viewer;
      const seen = new Set();
      allComments = (payload.comments || []).filter(c => {
        if (seen.has(c.uri)) return false;
        seen.add(c.uri);
        return true;
      });
      renderAuth();
      renderForm();
      renderComments();
    } catch (e) {
      list.textContent = 'error: ' + e.message;
    }
  }

  function confirmModal(title, message, dangerLabel) {
    return new Promise((resolve) => {
      function dismiss(val) { overlay.remove(); document.removeEventListener('keydown', onKey); resolve(val); }
      function onKey(e) { if (e.key === 'Escape') dismiss(false); }
      const overlay = el('div', { class: 'tx-confirm-overlay', onclick: (e) => { if (e.target === overlay) dismiss(false); } });
      const dialog = el('div', { class: 'tx-confirm-dialog' },
        el('div', { class: 'tx-confirm-header' },
          el('span', { class: 'tx-confirm-header-text' }, title),
        ),
        el('div', { class: 'tx-confirm-body' },
          el('p', { class: 'tx-confirm-msg' }, message),
          el('div', { class: 'tx-confirm-row' },
            el('button', { class: 'tx-confirm-btn tx-confirm-btn--danger', onclick: () => dismiss(true) }, dangerLabel),
            el('button', { class: 'tx-confirm-btn', onclick: () => dismiss(false) }, 'cancel'),
          ),
        ),
      );
      overlay.appendChild(dialog);
      document.body.appendChild(overlay);
      document.addEventListener('keydown', onKey);
      overlay.querySelector('.tx-confirm-btn--danger').focus();
    });
  }

  function getDirectReplies(commentUri) {
    return allComments.filter(r => r.replyTo === commentUri && !deletedUris.has(r.uri) && (viewer.isAdmin || (!r.hidden && !r.authorRevoked)));
  }

  function toggleThread(commentUri) {
    if (collapsedThreads.has(commentUri)) collapsedThreads.delete(commentUri);
    else collapsedThreads.add(commentUri);
    renderComments();
  }

  function renderComments() {
    const visible = allComments.filter(c => !deletedUris.has(c.uri) && (viewer.isAdmin || (!c.hidden && !c.authorRevoked)));
    summary.querySelector('.tx-comments-count').textContent = ' ' + visible.length;

    if (sortMode === 'oldest') {
      visible.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    } else if (sortMode === 'top') {
      visible.sort((a, b) => (b.likes || 0) - (a.likes || 0));
    } else {
      visible.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }

    list.innerHTML = '';
    if (!visible.length) {
      list.appendChild(el('div', { class: 'tx-comments-empty' }, 'no signal received yet'));
      return;
    }

    const byUri = new Map(visible.map(c => [c.uri, c]));
    const roots = visible.filter(c => !c.replyTo || !byUri.has(c.replyTo));

    for (const c of roots) {
      list.appendChild(renderThread(c, 0));
    }
  }

  function renderThread(c, depth) {
    const fragment = document.createDocumentFragment();
    const isCollapsed = collapsedThreads.has(c.uri);
    const card = renderComment(c, depth, isCollapsed);
    if (card) fragment.appendChild(card);

    const threadWrap = el('div', {
      class: 'tx-thread-wrap',
      style: isCollapsed ? 'display:none' : '',
    });
    for (const reply of getDirectReplies(c.uri)) {
      threadWrap.appendChild(renderThread(reply, depth + 1));
    }
    fragment.appendChild(threadWrap);
    return fragment;
  }

  function renderComment(c, depth, isCollapsed) {
    const isOwner = viewer.did === c.author;
    const cls = ['tx-comment-box', `tx-comment-depth-${Math.min(depth, 4)}`];
    if (c.hidden || c.authorRevoked) cls.push('tx-comment-hidden');

    const card = el('div', { class: cls.join(' ') });
    const author = c.authorHandle || c.author.slice(0, 24);

    if (c.replyTo && depth > 0) {
      const parent = allComments.find(p => p.uri === c.replyTo);
      const parentAuthor = parent ? (parent.authorHandle || parent.author.slice(0, 24)) : author;
      card.appendChild(el('span', { class: 'tx-comment-reply-to' }, 're: @' + parentAuthor));
    }

    const head = el('div', { class: 'tx-comment-head' });
    head.appendChild(el('button', {
      class: 'tx-thread-toggle',
      onclick: (e) => { e.stopPropagation(); toggleThread(c.uri); },
    }, isCollapsed ? '[+]' : '[-]'));

    head.appendChild(el('a', {
      class: 'tx-comment-author',
      href: `https://bsky.app/profile/${c.authorHandle || c.author}`,
      target: '_blank',
      rel: 'noopener',
    }, '@' + author));

    head.appendChild(el('time', { class: 'tx-comment-time' }, fmtTime(c.createdAt)));
    if (c.hidden) head.appendChild(el('span', { class: 'tx-comment-hidden-tag' }, '[HIDDEN]'));
    if (c.authorRevoked) head.appendChild(el('span', { class: 'tx-comment-hidden-tag' }, '[REVOKED]'));
    card.appendChild(head);

    const content = el('div', {
      class: 'tx-comment-content',
      style: isCollapsed ? 'display:none' : '',
    });
    content.appendChild(el('div', { class: 'tx-comment-body' }, c.message));

    const actions = el('footer', { class: 'tx-comment-actions' });

    const likeBtn = el('button', { class: 'tx-like-btn' + (c.likedByMe ? ' tx-like-btn--active' : '') },
      svgHeart(),
      el('span', { class: 'tx-like-count' }, c.likes || 0),
    );
    likeBtn.onclick = async (e) => {
      e.stopPropagation();
      if (!viewer.authenticated || !viewer.canComment) return;
      likeBtn.disabled = true;
      try {
        if (c.likedByMe) {
          if (c.likeUri) await Comment.unlike(c.likeUri);
          c.likedByMe = false;
          c.likeUri = null;
          c.likes = Math.max(0, (c.likes || 0) - 1);
        } else {
          const r = await Comment.like(c.uri);
          c.likedByMe = true;
          c.likeUri = r.uri || null;
          c.likes = (c.likes || 0) + 1;
        }
        renderComments();
      } catch (err) {
        likeBtn.disabled = false;
        const countSpan = likeBtn.querySelector('.tx-like-count');
        if (err.message?.includes('invalid_token')) {
          await Auth.logout();
          location.reload();
          return;
        }
        if (countSpan) countSpan.textContent = '!';
      }
    };
    actions.appendChild(likeBtn);

    if (viewer.canComment) {
      const replyBtn = el('button', { class: 'tx-reply-btn tx-reply-btn--plain' }, 'reply');
      replyBtn.onclick = (e) => {
        e.stopPropagation();
        toggleInlineReply(card, c.uri, '@' + author);
      };
      actions.appendChild(replyBtn);
    }

    if (viewer.isAdmin) {
      const modBtn = el('button', { class: 'tx-mod-btn tx-mod-btn--plain' }, c.hidden ? 'unhide' : 'hide');
      modBtn.onclick = async () => {
        modBtn.disabled = true;
        try {
          if (c.hidden) {
            await Comment.untakedown(c.takedownUri, c.uri);
            c.hidden = false;
            c.takedownUri = null;
          } else {
            const r = await Comment.takedown(c.uri);
            c.hidden = true;
            c.takedownUri = r.uri || null;
          }
          renderComments();
        } catch (err) {
          modBtn.disabled = false;
          modBtn.textContent = 'err: ' + err.message;
        }
      };
      actions.appendChild(modBtn);

      const canRevokeThisUser = c.author !== viewer.did && c.authorRole !== 'owner' && (viewer.isOwner || c.authorRole !== 'admin');
      if (canRevokeThisUser) {
        const revBtn = el('button', { class: 'tx-mod-btn tx-mod-btn--plain' }, c.authorRevoked ? 'restore user' : 'revoke user');
        revBtn.onclick = async () => {
          if (!c.authorRevoked) {
            const ok = await confirmModal('[ REVOKE COMMENTER ]', `Revoke commenting access for @${author} across the Space?`, 'revoke');
            if (!ok) return;
          }
          revBtn.disabled = true;
          try {
            if (c.authorRevoked) await Comment.restoreUser(c.author);
            else await Comment.revokeUser(c.author);
            for (const item of allComments) {
              if (item.author === c.author) item.authorRevoked = !c.authorRevoked;
            }
            renderComments();
          } catch (err) {
            revBtn.disabled = false;
            revBtn.textContent = 'err: ' + err.message;
          }
        };
        actions.appendChild(revBtn);
      }
    }

    if (isOwner) {
      const delBtn = el('button', { class: 'tx-del-btn tx-del-btn--plain' }, 'delete');
      delBtn.onclick = async () => {
        if (!await confirmModal('[ DELETE TRANSMISSION ]', 'Permanently delete this signal?', 'delete')) return;
        delBtn.disabled = true;
        delBtn.textContent = 'deleting...';
        try {
          await Comment.remove(c.uri);
          deletedUris.add(c.uri);
          renderComments();
        } catch {
          delBtn.disabled = false;
          delBtn.textContent = 'delete';
        }
      };
      actions.appendChild(delBtn);
    }

    content.appendChild(actions);
    card.appendChild(content);
    return card;
  }

  function toggleInlineReply(card, targetUri, targetAuthor) {
    if (activeInlineReply) {
      activeInlineReply.form.remove();
      activeInlineReply = null;
    }
    const inlineForm = buildInlineReplyForm(targetUri, targetAuthor);
    card.appendChild(inlineForm);
    activeInlineReply = { card, form: inlineForm };
    inlineForm.querySelector('.tx-inline-text').focus();
  }

  function buildInlineReplyForm(targetUri, targetAuthor) {
    const inline = el('div', { class: 'tx-inline-reply' },
      el('div', { class: 'tx-inline-reply-header' },
        el('span', { class: 'tx-inline-reply-to' }, 're: ' + targetAuthor),
        el('button', { class: 'tx-inline-cancel', onclick: () => { inline.remove(); activeInlineReply = null; } }, 'close'),
      ),
      el('textarea', { class: 'tx-inline-text', placeholder: 'Type here...', rows: '2' }),
      el('div', { class: 'tx-inline-row' },
        el('button', { class: 'tx-form-submit' }, 'transmit'),
        el('span', { class: 'tx-form-counter' }, '0/' + MAX_CHARS),
      ),
    );
    const textarea = inline.querySelector('.tx-inline-text');
    const counter = inline.querySelector('.tx-form-counter');
    const submit = inline.querySelector('.tx-form-submit');
    textarea.addEventListener('input', () => {
      if (textarea.value.length > MAX_CHARS) textarea.value = textarea.value.slice(0, MAX_CHARS);
      const len = textarea.value.length;
      counter.textContent = len + '/' + MAX_CHARS;
      counter.classList.toggle('tx-form-counter-warn', MAX_CHARS - len <= 50);
    });
    submit.onclick = async () => {
      const msg = textarea.value.trim();
      if (!msg || msg.length > MAX_CHARS) return;
      submit.disabled = true;
      submit.textContent = 'transmitting...';
      try {
        const result = await Comment.post(msg, subjectUri, targetUri);
        allComments.unshift(result.comment || {
          uri: result.uri,
          author: viewer.did,
          authorHandle: viewer.handle,
          message: msg,
          createdAt: new Date().toISOString(),
          replyTo: targetUri,
          likes: 0,
        });
        inline.remove();
        activeInlineReply = null;
        renderComments();
      } catch (e) {
        submit.disabled = false;
        submit.textContent = 'transmit';
        inline.appendChild(el('div', { class: 'tx-form-err' }, e.message));
      }
    };
    return inline;
  }

  function renderAuth() {
    authBar.innerHTML = '';
    if (viewer.authenticated) {
      const roleBadge = viewer.isOwner ? ' [owner]' : (viewer.isAdmin ? ' [admin]' : '');
      authBar.appendChild(el('span', { class: 'tx-auth-status' },
        '@' + viewer.handle,
        roleBadge ? el('span', { class: 'tx-admin-badge' }, roleBadge) : null,
      ));
      if (!viewer.hasSpaceScope) {
        const reauthBtn = el('button', {
          class: 'tx-auth-btn',
          onclick: async () => {
            reauthBtn.disabled = true;
            await Auth.login(viewer.handle, location.href, { scopeProfile: 'comments' });
          },
        }, 'grant space access');
        authBar.appendChild(reauthBtn);
      }
      authBar.appendChild(el('button', {
        class: 'tx-auth-btn',
        onclick: async () => { await Auth.logout(); location.reload(); },
      }, 'sign out'));
    } else {
      const input = el('input', {
        type: 'text', placeholder: 'your.handle', class: 'tx-auth-input',
      });
      attachHandleTypeahead(input);
      const btn = el('button', {
        class: 'tx-auth-btn',
        onclick: async () => {
          const handle = input.value.trim();
          if (!handle) return;
          btn.disabled = true;
          btn.textContent = 'connecting...';
          try {
            await Auth.login(handle, location.href, { scopeProfile: 'comments' });
          } catch (e) {
            btn.disabled = false;
            btn.textContent = 'sign in';
            authBar.appendChild(el('span', { class: 'tx-auth-err' }, e.message));
          }
        },
      }, 'sign in');
      authBar.appendChild(input);
      authBar.appendChild(btn);
      authBar.appendChild(tip('Sign in with your ATProto account to comment in the lastnpcalex.agency Space.'));
    }
  }

  function renderSortControl() {
    const select = el('select', {
      class: 'tx-sort-select',
      onchange: (e) => { sortMode = e.target.value; renderComments(); },
    });
    for (const [val, label] of [['recent', 'recent'], ['top', 'top liked'], ['oldest', 'oldest']]) {
      select.appendChild(new Option(label, val, val === sortMode, val === sortMode));
    }
    return select;
  }

  function renderForm() {
    form.innerHTML = '';
    if (!viewer.authenticated) {
      form.style.display = 'none';
      return;
    }
    form.style.display = '';
    if (viewer.revoked) {
      form.appendChild(el('div', { class: 'tx-form-err' }, 'Commenting access has been revoked by an administrator.'));
      return;
    }
    if (!viewer.hasSpaceScope) {
      form.appendChild(el('div', { class: 'tx-form-err' }, 'Session predates ATProto Spaces. Click "grant space access" above to comment.'));
      return;
    }

    const textarea = el('textarea', {
      class: 'tx-form-text',
      placeholder: 'Type here...',
      rows: '2',
    });
    const counter = el('span', { class: 'tx-form-counter' }, '0/' + MAX_CHARS);
    const submit = el('button', {
      class: 'tx-form-submit',
      onclick: async () => {
        const msg = textarea.value.trim();
        if (!msg || msg.length > MAX_CHARS) return;
        submit.disabled = true;
        submit.textContent = 'transmitting...';
        try {
          const result = await Comment.post(msg, subjectUri);
          allComments.unshift(result.comment || {
            uri: result.uri,
            author: viewer.did,
            authorHandle: viewer.handle,
            message: msg,
            createdAt: new Date().toISOString(),
            replyTo: null,
            likes: 0,
          });
          textarea.value = '';
          counter.textContent = '0/' + MAX_CHARS;
          counter.classList.remove('tx-form-counter-warn');
          submit.disabled = false;
          submit.textContent = 'transmit';
          renderComments();
        } catch (e) {
          submit.disabled = false;
          submit.textContent = 'transmit';
          form.appendChild(el('div', { class: 'tx-form-err' }, e.message));
        }
      },
    }, 'transmit');

    textarea.addEventListener('input', () => {
      if (textarea.value.length > MAX_CHARS) textarea.value = textarea.value.slice(0, MAX_CHARS);
      const len = textarea.value.length;
      counter.textContent = len + '/' + MAX_CHARS;
      counter.classList.toggle('tx-form-counter-warn', MAX_CHARS - len <= 50);
    });

    form.appendChild(textarea);
    form.appendChild(el('div', { class: 'tx-form-row' }, submit, counter));
  }

  const sortControl = renderSortControl();
  body.querySelector('.tx-comments-inner').insertBefore(sortControl, list);
  await refresh();
}
