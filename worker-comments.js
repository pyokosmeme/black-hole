/**
 * ATProto Spaces Comments API (/api/comments*).
 * Uses `agency.lastnpcalex.comments` (publicRead: true, publicWrite: true)
 * with admin-revocable write access and in-space `!takedown` labels.
 */

import {
  COLLECTIONS,
  COMMENTS_SPACE_TYPE,
  FORUM_SPACE_TYPE,
  commentsSpaceUri,
  deleteProjectedRecord,
  forumSpaceUri,
  getAuthorityDid,
  isAuthorityOrAdmin,
  isValidDid,
  makeSpaceRecordUri,
  parseSpaceRecordUri,
  projectRecordToDb,
  putMembers,
  removeMembers,
  removeWriter,
  resolveHandleOrDid,
  spaceCreateRecord,
  spaceDeleteRecord,
  spacePutRecord,
} from './space-protocol.js';

const MAX_COMMENT_CHARS = 500;
const TRANSMISSION_TYPE = 'agency.lastnpcalex.transmission';

export function hasSpaceScope(session, spaceType, { manage = false } = {}) {
  const scopes = String(session?.scope || '').split(/\s+/).filter(Boolean);
  for (const s of scopes) {
    if (!s.startsWith('space:')) continue;
    const [rawType, qs = ''] = s.slice('space:'.length).split('?');
    if (rawType !== '*' && rawType !== spaceType) continue;
    if (!manage) return true;
    const params = new URLSearchParams(qs);
    const manages = params.getAll('manage');
    if (manages.includes('update') || manages.includes('create') || manages.includes('*')) return true;
  }
  return false;
}

function normalizeSubjectUri(subject, authorityDid) {
  const raw = String(subject || '').trim();
  if (!raw) return null;
  if (raw.startsWith('at://')) {
    return /^at:\/\/did:[a-z0-9:%._-]+\/[a-zA-Z0-9.-]+\/[a-zA-Z0-9._~:-]{1,512}$/.test(raw) ? raw : null;
  }
  if (/^[a-zA-Z0-9._~:-]{1,200}$/.test(raw) && raw !== '.' && raw !== '..') {
    return `at://${authorityDid}/${TRANSMISSION_TYPE}/${raw}`;
  }
  return null;
}

async function shortHash(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest).slice(0, 10)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function resolveCommentRkey(result, fallbackPrefix) {
  const parsed = result?.uri ? parseSpaceRecordUri(result.uri) : null;
  if (parsed?.rkey) return parsed.rkey;
  if (typeof result?.uri === 'string' && result.uri.includes('/')) {
    const tail = result.uri.split('/').pop();
    if (tail && tail !== '.' && tail !== '..') return tail;
  }
  return `${fallbackPrefix}-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
}

async function getViewerContext(env, session) {
  const authorityDid = getAuthorityDid(env);
  const cSpace = commentsSpaceUri(env);
  const fSpace = forumSpaceUri(env);
  if (!session) {
    return {
      authenticated: false,
      did: null,
      handle: null,
      isOwner: false,
      isAdmin: false,
      canComment: false,
      revoked: false,
      hasSpaceScope: false,
    };
  }
  const isOwner = session.did === authorityDid;
  let isAdmin = isOwner;
  if (!isAdmin) {
    const fMember = await env.DB.prepare(
      'SELECT role, can_read FROM space_members WHERE space_uri = ? AND did = ?',
    ).bind(fSpace, session.did).first();
    if (fMember && fMember.role === 'admin' && fMember.can_read === 1) isAdmin = true;
  }
  const cMember = await env.DB.prepare(
    'SELECT can_write FROM space_members WHERE space_uri = ? AND did = ?',
  ).bind(cSpace, session.did).first();
  const revoked = !isOwner && cMember ? cMember.can_write === 0 : false;
  const scoped = hasSpaceScope(session, COMMENTS_SPACE_TYPE);
  return {
    authenticated: true,
    did: session.did,
    handle: session.handle || session.did,
    isOwner,
    isAdmin,
    canComment: !revoked && scoped,
    revoked,
    hasSpaceScope: scoped,
  };
}

export async function handleCommentsRequest(request, env, ctx) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (!pathname.startsWith('/api/comments')) return null;

  const { getSession, authedDpopFetch, sameOriginMutation, jsonResponse } = ctx;
  if (!env.DB) {
    return jsonResponse({ error: 'Spaces D1 database binding (DB) is not configured.' }, 503, request);
  }

  const authorityDid = getAuthorityDid(env);
  const cSpace = commentsSpaceUri(env);
  const fSpace = forumSpaceUri(env);
  const makeDpop = session => (method, targetUrl, bodyJson) =>
    authedDpopFetch(request, env, session, method, targetUrl, bodyJson);

  // ── GET /api/comments?subject=... ──
  if (pathname === '/api/comments' && request.method === 'GET') {
    const subjectUri = normalizeSubjectUri(url.searchParams.get('subject'), authorityDid);
    if (!subjectUri) return jsonResponse({ error: 'Valid subject required' }, 400, request);

    const session = await getSession(env, request);
    const viewer = await getViewerContext(env, session);

    const rows = (await env.DB.prepare(
      `SELECT
         c.uri,
         c.subject_uri,
         c.author_did,
         c.author_handle,
         c.message,
         c.reply_to,
         c.created_at,
         sm.can_write AS member_can_write,
         fm.role AS forum_role,
         sw.removed AS writer_removed,
         (SELECT sl.uri FROM space_labels sl
           WHERE sl.space_uri = c.space_uri AND sl.target_uri = c.uri AND sl.val = '!takedown'
           ORDER BY sl.cts DESC LIMIT 1) AS takedown_uri
       FROM comments c
       LEFT JOIN space_members sm ON sm.space_uri = c.space_uri AND sm.did = c.author_did
       LEFT JOIN space_members fm ON fm.space_uri = ? AND fm.did = c.author_did
       LEFT JOIN space_writers sw ON sw.space_uri = c.space_uri AND sw.repo_did = c.author_did
       WHERE c.space_uri = ? AND c.subject_uri = ? AND c.deleted = 0
       ORDER BY c.created_at DESC`,
    ).bind(fSpace, cSpace, subjectUri).all()).results || [];

    const likeRows = (await env.DB.prepare(
      `SELECT l.uri, l.target_uri, l.author_did
       FROM comment_likes l
       INNER JOIN comments c ON c.uri = l.target_uri
       WHERE l.space_uri = ? AND c.space_uri = ? AND c.subject_uri = ? AND c.deleted = 0`,
    ).bind(cSpace, cSpace, subjectUri).all()).results || [];

    const likeCounts = new Map();
    const myLikes = new Map();
    for (const l of likeRows) {
      likeCounts.set(l.target_uri, (likeCounts.get(l.target_uri) || 0) + 1);
      if (viewer.did && l.author_did === viewer.did) {
        myLikes.set(l.target_uri, l.uri);
      }
    }

    const comments = [];
    for (const r of rows) {
      const hidden = Boolean(r.takedown_uri);
      const authorRevoked = r.member_can_write === 0 || r.writer_removed === 1;
      if (!viewer.isAdmin && (hidden || authorRevoked)) continue;
      comments.push({
        uri: r.uri,
        subject: r.subject_uri,
        author: r.author_did,
        authorHandle: r.author_handle || r.author_did,
        authorRole: r.author_did === authorityDid ? 'owner' : (r.forum_role === 'admin' ? 'admin' : 'member'),
        message: r.message,
        replyTo: r.reply_to || null,
        createdAt: r.created_at,
        likes: likeCounts.get(r.uri) || 0,
        likedByMe: myLikes.has(r.uri),
        likeUri: myLikes.get(r.uri) || null,
        hidden,
        takedownUri: viewer.isAdmin ? (r.takedown_uri || null) : null,
        authorRevoked,
      });
    }

    return jsonResponse({ spaceUri: cSpace, subject: subjectUri, comments, viewer }, 200, request);
  }

  // All mutations require same-origin + authenticated session
  if (!sameOriginMutation(request)) return jsonResponse({ error: 'Origin not allowed' }, 403, request);
  const session = await getSession(env, request);
  if (!session) return jsonResponse({ error: 'Not authenticated' }, 401, request);
  const viewer = await getViewerContext(env, session);

  // ── POST /api/comments ──
  if (pathname === '/api/comments' && request.method === 'POST') {
    if (viewer.revoked) {
      return jsonResponse({ error: 'Your commenting access has been revoked by an administrator.' }, 403, request);
    }
    if (!viewer.hasSpaceScope) {
      return jsonResponse({ error: 'Please re-authorize to grant ATProto Spaces comment access.', needsReauth: true }, 403, request);
    }
    const body = await request.json().catch(() => null);
    const subjectUri = normalizeSubjectUri(body?.subject, authorityDid);
    const message = typeof body?.message === 'string' ? body.message.trim() : '';
    if (!subjectUri) return jsonResponse({ error: 'Valid subject required' }, 400, request);
    if (!message || [...message].length > MAX_COMMENT_CHARS) {
      return jsonResponse({ error: `Comment must be 1–${MAX_COMMENT_CHARS} characters` }, 400, request);
    }
    let replyTo = null;
    if (body?.replyTo) {
      const parsedReply = parseSpaceRecordUri(String(body.replyTo));
      if (!parsedReply || parsedReply.spaceUri !== cSpace) {
        return jsonResponse({ error: 'Invalid replyTo URI' }, 400, request);
      }
      replyTo = String(body.replyTo);
    }

    const nowIso = new Date().toISOString();
    const record = {
      $type: COLLECTIONS.COMMENT,
      subject: subjectUri,
      message,
      createdAt: nowIso,
      ...(replyTo ? { replyTo } : {}),
    };

    try {
      const res = await spaceCreateRecord(makeDpop(session), session.pds, {
        space: cSpace,
        repo: session.did,
        collection: COLLECTIONS.COMMENT,
        record,
      });
      const rkey = await resolveCommentRkey(res, 'cmt');
      const uri = makeSpaceRecordUri(cSpace, session.did, COLLECTIONS.COMMENT, rkey);
      await projectRecordToDb(env, cSpace, session.did, session.handle, COLLECTIONS.COMMENT, rkey, record);
      return jsonResponse({
        uri,
        cid: res.cid || null,
        comment: {
          uri,
          subject: subjectUri,
          author: session.did,
          authorHandle: session.handle || session.did,
          authorRole: viewer.isOwner ? 'owner' : (viewer.isAdmin ? 'admin' : 'member'),
          message,
          replyTo,
          createdAt: nowIso,
          likes: 0,
          likedByMe: false,
          likeUri: null,
          hidden: false,
          takedownUri: null,
          authorRevoked: false,
        },
      }, 201, request);
    } catch (err) {
      return jsonResponse({ error: err.message || 'Comment failed' }, err.status || 502, request);
    }
  }

  // ── DELETE /api/comments ──
  if (pathname === '/api/comments' && request.method === 'DELETE') {
    const body = await request.json().catch(() => null);
    const parsed = parseSpaceRecordUri(body?.uri);
    if (!parsed || parsed.spaceUri !== cSpace || parsed.collection !== COLLECTIONS.COMMENT) {
      return jsonResponse({ error: 'Invalid comment Space URI' }, 400, request);
    }
    if (parsed.authorDid !== session.did) {
      return jsonResponse({ error: 'You can only delete your own comments' }, 403, request);
    }
    try {
      await spaceDeleteRecord(makeDpop(session), session.pds, {
        space: cSpace,
        repo: session.did,
        collection: parsed.collection,
        rkey: parsed.rkey,
      });
      await deleteProjectedRecord(env, cSpace, session.did, parsed.collection, parsed.rkey);
      return jsonResponse({ deleted: true }, 200, request);
    } catch (err) {
      return jsonResponse({ error: err.message || 'Delete failed' }, err.status || 502, request);
    }
  }

  // ── POST /api/comments/like ──
  if (pathname === '/api/comments/like' && request.method === 'POST') {
    if (viewer.revoked) return jsonResponse({ error: 'Commenting access revoked' }, 403, request);
    if (!viewer.hasSpaceScope) {
      return jsonResponse({ error: 'Re-authorize to grant Spaces access', needsReauth: true }, 403, request);
    }
    const body = await request.json().catch(() => null);
    const targetUri = String(body?.targetUri || '');
    const parsedTarget = parseSpaceRecordUri(targetUri);
    if (!parsedTarget || parsedTarget.spaceUri !== cSpace || parsedTarget.collection !== COLLECTIONS.COMMENT) {
      return jsonResponse({ error: 'Invalid target comment URI' }, 400, request);
    }
    const existing = await env.DB.prepare(
      'SELECT uri FROM comment_likes WHERE space_uri = ? AND target_uri = ? AND author_did = ?',
    ).bind(cSpace, targetUri, session.did).first();
    if (existing) return jsonResponse({ uri: existing.uri, duplicate: true }, 200, request);

    const rkey = `lk-${await shortHash(targetUri)}`;
    const nowIso = new Date().toISOString();
    const record = { $type: COLLECTIONS.LIKE, targetUri, subject: authorityDid, createdAt: nowIso };
    try {
      const res = await spacePutRecord(makeDpop(session), session.pds, {
        space: cSpace,
        repo: session.did,
        collection: COLLECTIONS.LIKE,
        rkey,
        record,
      });
      const uri = makeSpaceRecordUri(cSpace, session.did, COLLECTIONS.LIKE, rkey);
      await projectRecordToDb(env, cSpace, session.did, session.handle, COLLECTIONS.LIKE, rkey, record);
      return jsonResponse({ uri, cid: res.cid || null }, 201, request);
    } catch (err) {
      return jsonResponse({ error: err.message || 'Like failed' }, err.status || 502, request);
    }
  }

  // ── DELETE /api/comments/like ──
  if (pathname === '/api/comments/like' && request.method === 'DELETE') {
    const body = await request.json().catch(() => null);
    const parsed = parseSpaceRecordUri(body?.uri);
    if (!parsed || parsed.spaceUri !== cSpace || parsed.collection !== COLLECTIONS.LIKE || parsed.authorDid !== session.did) {
      return jsonResponse({ error: 'Invalid like URI' }, 400, request);
    }
    try {
      await spaceDeleteRecord(makeDpop(session), session.pds, {
        space: cSpace,
        repo: session.did,
        collection: COLLECTIONS.LIKE,
        rkey: parsed.rkey,
      });
      await deleteProjectedRecord(env, cSpace, session.did, COLLECTIONS.LIKE, parsed.rkey);
      return jsonResponse({ deleted: true }, 200, request);
    } catch (err) {
      return jsonResponse({ error: err.message || 'Unlike failed' }, err.status || 502, request);
    }
  }

  // ── POST /api/comments/takedown (Admin or Owner) ──
  if (pathname === '/api/comments/takedown' && request.method === 'POST') {
    if (!viewer.isAdmin) return jsonResponse({ error: 'Admin access required' }, 403, request);
    const body = await request.json().catch(() => null);
    const targetUri = String(body?.targetUri || '');
    const parsedTarget = parseSpaceRecordUri(targetUri);
    if (!parsedTarget || parsedTarget.spaceUri !== cSpace) {
      return jsonResponse({ error: 'Invalid comment target URI' }, 400, request);
    }
    const nowIso = new Date().toISOString();
    const record = { $type: COLLECTIONS.LABEL, uri: targetUri, val: '!takedown', cts: nowIso };
    let uri = makeSpaceRecordUri(cSpace, session.did, COLLECTIONS.LABEL, `td-${await shortHash(targetUri + nowIso)}`);
    if (viewer.hasSpaceScope) {
      try {
        const res = await spaceCreateRecord(makeDpop(session), session.pds, {
          space: cSpace,
          repo: session.did,
          collection: COLLECTIONS.LABEL,
          record,
        });
        const rkey = await resolveCommentRkey(res, 'td');
        uri = makeSpaceRecordUri(cSpace, session.did, COLLECTIONS.LABEL, rkey);
        await projectRecordToDb(env, cSpace, session.did, session.handle, COLLECTIONS.LABEL, rkey, record);
        return jsonResponse({ uri, cid: res.cid || null }, 201, request);
      } catch (err) {
        return jsonResponse({ error: err.message || 'Takedown failed' }, err.status || 502, request);
      }
    }
    const rkey = parseSpaceRecordUri(uri).rkey;
    await projectRecordToDb(env, cSpace, session.did, session.handle, COLLECTIONS.LABEL, rkey, record);
    return jsonResponse({ uri, localOnly: true }, 201, request);
  }

  // ── DELETE /api/comments/takedown (Admin or Owner) ──
  if (pathname === '/api/comments/takedown' && request.method === 'DELETE') {
    if (!viewer.isAdmin) return jsonResponse({ error: 'Admin access required' }, 403, request);
    const body = await request.json().catch(() => null);
    const labelUri = String(body?.labelUri || '');
    const targetUri = String(body?.targetUri || '');
    let rows = [];
    if (labelUri) {
      const row = await env.DB.prepare('SELECT * FROM space_labels WHERE uri = ? AND space_uri = ?').bind(labelUri, cSpace).first();
      if (row) rows = [row];
    } else if (targetUri) {
      rows = (await env.DB.prepare(
        "SELECT * FROM space_labels WHERE space_uri = ? AND target_uri = ? AND val = '!takedown'",
      ).bind(cSpace, targetUri).all()).results || [];
    }
    for (const row of rows) {
      const parsed = parseSpaceRecordUri(row.uri);
      if (parsed && parsed.authorDid === session.did && viewer.hasSpaceScope) {
        try {
          await spaceDeleteRecord(makeDpop(session), session.pds, {
            space: cSpace,
            repo: session.did,
            collection: parsed.collection,
            rkey: parsed.rkey,
          });
        } catch { /* proceed with local cleanup if record already removed */ }
      }
      await env.DB.prepare('DELETE FROM space_labels WHERE uri = ?').bind(row.uri).run();
    }
    return jsonResponse({ deleted: true }, 200, request);
  }

  // ── POST /api/comments/revoke & /api/comments/restore ──
  if ((pathname === '/api/comments/revoke' || pathname === '/api/comments/restore') && request.method === 'POST') {
    if (!viewer.isAdmin) return jsonResponse({ error: 'Admin access required' }, 403, request);
    const body = await request.json().catch(() => null);
    let targetDid = typeof body?.did === 'string' ? body.did.trim() : '';
    let targetHandle = typeof body?.handle === 'string' ? body.handle.trim().toLowerCase() : null;
    if (!targetDid && targetHandle) {
      try {
        const resolved = await resolveHandleOrDid(targetHandle);
        targetDid = resolved.did;
        targetHandle = resolved.handle;
      } catch (err) {
        return jsonResponse({ error: err.message }, 400, request);
      }
    }
    if (!isValidDid(targetDid)) return jsonResponse({ error: 'Valid DID or handle required' }, 400, request);
    if (targetDid === authorityDid) {
      return jsonResponse({ error: 'Cannot revoke the space owner.' }, 403, request);
    }

    // Delegated Admins cannot revoke other Admins.
    if (!viewer.isOwner) {
      const targetForumMember = await env.DB.prepare(
        'SELECT role FROM space_members WHERE space_uri = ? AND did = ?',
      ).bind(fSpace, targetDid).first();
      if (targetForumMember?.role === 'admin' || targetForumMember?.role === 'owner') {
        return jsonResponse({ error: 'Only the space owner can revoke an administrator.' }, 403, request);
      }
    }

    const isRevoke = pathname === '/api/comments/revoke';
    const nowIso = new Date().toISOString();
    let pdsSynced = false;

    if (viewer.isOwner && hasSpaceScope(session, COMMENTS_SPACE_TYPE, { manage: true })) {
      try {
        if (isRevoke) {
          await putMembers(makeDpop(session), session.pds, {
            space: cSpace,
            members: [{ did: targetDid, read: true, write: false }],
          });
          await removeWriter(makeDpop(session), session.pds, { space: cSpace, repo: targetDid });
        } else {
          await removeMembers(makeDpop(session), session.pds, {
            space: cSpace,
            dids: [targetDid],
          });
        }
        pdsSynced = true;
      } catch (err) {
        return jsonResponse({ error: `PDS space update failed: ${err.message}` }, err.status || 502, request);
      }
    }

    if (isRevoke) {
      await env.DB.prepare(
        `INSERT INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
         VALUES (?, ?, ?, 1, 0, 'revoked', ?, ?, ?)
         ON CONFLICT(space_uri, did) DO UPDATE SET
           handle = COALESCE(excluded.handle, space_members.handle),
           can_write = 0,
           role = 'revoked',
           granted_by = excluded.granted_by,
           pds_sync_pending = excluded.pds_sync_pending,
           updated_at = excluded.updated_at`,
      ).bind(cSpace, targetDid, targetHandle, session.did, pdsSynced ? 0 : 1, nowIso).run();
      await env.DB.prepare(
        'UPDATE space_writers SET removed = 1, updated_at = ? WHERE space_uri = ? AND repo_did = ?',
      ).bind(nowIso, cSpace, targetDid).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
         VALUES (?, ?, ?, 1, 1, 'member', ?, ?, ?)
         ON CONFLICT(space_uri, did) DO UPDATE SET
           handle = COALESCE(excluded.handle, space_members.handle),
           can_write = 1,
           role = 'member',
           granted_by = excluded.granted_by,
           pds_sync_pending = excluded.pds_sync_pending,
           updated_at = excluded.updated_at`,
      ).bind(cSpace, targetDid, targetHandle, session.did, pdsSynced ? 0 : 1, nowIso).run();
      await env.DB.prepare(
        'UPDATE space_writers SET removed = 0, updated_at = ? WHERE space_uri = ? AND repo_did = ?',
      ).bind(nowIso, cSpace, targetDid).run();
    }

    return jsonResponse({ ok: true, did: targetDid, revoked: isRevoke, pdsSynced }, 200, request);
  }

  return jsonResponse({ error: 'Comments endpoint not found' }, 404, request);
}
