/**
 * Private ATProto Spaces Classic Forum API (/api/forum/* and /api/admin/spaces/*).
 *
 * Role hierarchy:
 *   - Owner (`SPACE_AUTHORITY_DID`, default did:plc:ccxl3ictrlvtrrgh5swvvg47):
 *     Sole authority to bootstrap Spaces, publish lexicons, promote/demote Admins,
 *     and remove Admins.
 *   - Delegated Admin (`role = 'admin'`):
 *     Can manage boards, pin/announce/lock/move/hide topics & posts, admit regular
 *     members, and remove regular (non-admin) members. CANNOT promote/demote/remove
 *     Admins or Owner (strictly enforced with HTTP 403).
 *   - Member (`role = 'member'`):
 *     Can read/search boards & topics, create topics/replies, edit/delete own posts,
 *     and update own forum profile/signature.
 *   - Non-member / Logged out:
 *     Zero data leak — HTTP 401/403 on all content, search, and member routes.
 */

import { SPACE_LEXICONS } from './space-lexicons.js';
import { oauthUrl } from './oauth-security.js';
import {
  BSKY_PUBLIC,
  COLLECTIONS,
  COMMENTS_SPACE_TYPE,
  DEFAULT_FORUM_PREFS,
  FORUM_SPACE_TYPE,
  SpaceXrpcError,
  applyModActionEffect,
  authorizeSpaceSync,
  base64ToBytes,
  commentsPolicy,
  commentsSpaceUri,
  createSpace,
  deleteProjectedRecord,
  detectRasterMime,
  ensureSpaceCredential,
  ensureSpaceStateRow,
  forumPolicy,
  forumSpaceUri,
  generateCredentialKeypair,
  getAuthorityDid,
  getDelegationToken,
  isValidDid,
  makeSpaceRecordUri,
  parseSpaceRecordUri,
  projectRecordToDb,
  putMembers,
  recalcAuthorPostCount,
  removeMembers,
  removeWriter,
  resolveDid,
  resolveHandleOrDid,
  sanitizeForumPrefs,
  spaceCreateRecord,
  spaceDeleteRecord,
  spacePutRecord,
  syncSpaceIncremental,
  updateSpace,
  validateAvatarPayload,
} from './space-protocol.js';
import { hasSpaceScope } from './worker-comments.js';

export const FORUM_UI_VERSION = '20261204a';

const PAGE_SIZE = 20;
const LEXICONS_META_URI = 'meta:lexicons';
const MEDIA_HARD_CAP_BYTES = 9_000_000_000;
const MEDIA_FREE_TIER_BYTES = 10_000_000_000;
const MEDIA_LIMITS = {
  image: 8 * 1024 * 1024,
  video: 25 * 1024 * 1024,
  audio: 10 * 1024 * 1024,
};
const MEDIA_MAX_BYTES = 25 * 1024 * 1024;
const UNSUPPORTED_ISOBMFF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1', 'avif', 'avis']);

async function isLexiconsPublished(env) {
  const row = await env.DB.prepare(
    'SELECT 1 AS ok FROM space_state WHERE space_uri IN (?, ?, ?) AND initialized = 1 LIMIT 1',
  ).bind(LEXICONS_META_URI, commentsSpaceUri(env), forumSpaceUri(env)).first();
  return Boolean(row?.ok);
}

async function publishAllSpaceLexicons(env, dpop, session) {
  const publishedLexicons = [];
  for (const doc of SPACE_LEXICONS) {
    const res = await dpop('POST', `${session.pds}/xrpc/com.atproto.repo.putRecord`, {
      repo: session.did,
      collection: 'com.atproto.lexicon.schema',
      rkey: doc.id,
      record: { $type: 'com.atproto.lexicon.schema', ...doc },
    });
    if (!res.ok) {
      const err = new Error(`Failed publishing lexicon ${doc.id}: ${res.text}`);
      err.status = 502;
      throw err;
    }
    publishedLexicons.push(doc.id);
  }
  const metaPolicy = JSON.stringify({ publishedAt: new Date().toISOString(), count: publishedLexicons.length });
  await env.DB.prepare(
    `INSERT INTO space_state (space_uri, space_type, authority_did, skey, policy_json, initialized)
     VALUES (?, 'meta', ?, 'lexicons', ?, 1)
     ON CONFLICT(space_uri) DO UPDATE SET policy_json = excluded.policy_json, initialized = 1`,
  ).bind(LEXICONS_META_URI, getAuthorityDid(env), metaPolicy).run();
  return publishedLexicons;
}
const STARTER_BOARDS = [
  {
    slug: 'announcements',
    category: 'SIGNAL OPERATIONS',
    title: 'Transmissions & Advisories',
    description: 'Official announcements, network status, and forum protocol notes.',
    sortOrder: 10,
    locked: false,
  },
  {
    slug: 'general',
    category: 'COMMON CHANNELS',
    title: 'Void Terminal',
    description: 'Open discussion for cleared members of the private space.',
    sortOrder: 20,
    locked: false,
  },
  {
    slug: 'exography',
    category: 'COMMON CHANNELS',
    title: 'EXU Lore & Telemetry',
    description: 'Notes on maps, worlds, spacecraft schematics, and horizon dispatches.',
    sortOrder: 30,
    locked: false,
  },
];

function escapeLike(str) {
  return String(str).replace(/[\\%_]/g, ch => '\\' + ch);
}

async function resolveRecordRkey(result, fallbackPrefix) {
  const parsed = result?.uri ? parseSpaceRecordUri(result.uri) : null;
  if (parsed?.rkey) return parsed.rkey;
  if (typeof result?.uri === 'string' && result.uri.includes('/')) {
    const tail = result.uri.split('/').pop();
    if (tail && tail !== '.' && tail !== '..') return tail;
  }
  return `${fallbackPrefix}-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
}

async function ensureProfileRow(env, fSpace, did, handle) {
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT OR IGNORE INTO forum_profiles (did, space_uri, handle, display_name, title, signature, location, post_count, joined_at, updated_at)
     VALUES (?, ?, ?, '', '', '', '', 0, ?, ?)`,
  ).bind(did, fSpace, handle || did, nowIso, nowIso).run();
  if (handle) {
    await env.DB.prepare(
      "UPDATE forum_profiles SET handle = ? WHERE did = ? AND (handle IS NULL OR handle = did OR handle = '')",
    ).bind(handle, did).run();
  }
}

async function probePdsForumMembership(request, env, session, authedDpopFetch, fSpace, authorityDid) {
  if (!hasSpaceScope(session, FORUM_SPACE_TYPE)) return false;
  try {
    const dpopFetch = (method, url, bodyJson) => authedDpopFetch(request, env, session, method, url, bodyJson);
    const delegationToken = await getDelegationToken(dpopFetch, session.pds, fSpace);
    const authority = await resolveDid(authorityDid);
    const keypair = await generateCredentialKeypair();
    await authorizeSpaceSync(authority.pds, {
      space: fSpace,
      credentialKey: keypair.didKey,
      delegationToken,
    });
    return true;
  } catch {
    return false;
  }
}

async function resolveForumGate(request, env, ctx, { probePds = true } = {}) {
  const { getSession, authedDpopFetch, jsonResponse } = ctx;
  const session = await getSession(env, request);
  if (!session) {
    return { ok: false, response: jsonResponse({ error: 'Authentication required' }, 401, request) };
  }
  const authorityDid = getAuthorityDid(env);
  const fSpace = forumSpaceUri(env);
  const nowIso = new Date().toISOString();

  if (session.did === authorityDid) {
    await env.DB.prepare(
      `INSERT INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
       VALUES (?, ?, ?, 1, 1, 'owner', ?, 0, ?)
       ON CONFLICT(space_uri, did) DO UPDATE SET
         handle = COALESCE(excluded.handle, space_members.handle),
         can_read = 1, can_write = 1, role = 'owner', updated_at = excluded.updated_at`,
    ).bind(fSpace, session.did, session.handle || session.did, authorityDid, nowIso).run();
    await ensureProfileRow(env, fSpace, session.did, session.handle);
    return {
      ok: true,
      session,
      authorityDid,
      fSpace,
      role: 'owner',
      isOwner: true,
      isAdmin: true,
      canWrite: true,
    };
  }

  let row = await env.DB.prepare(
    'SELECT * FROM space_members WHERE space_uri = ? AND did = ?',
  ).bind(fSpace, session.did).first();

  if ((!row || row.can_read !== 1) && probePds && row?.role !== 'removed') {
    const pdsAllowed = await probePdsForumMembership(request, env, session, authedDpopFetch, fSpace, authorityDid);
    if (pdsAllowed) {
      const nextRole = row?.role === 'admin' ? 'admin' : 'member';
      await env.DB.prepare(
        `INSERT INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
         VALUES (?, ?, ?, 1, 1, ?, ?, 0, ?)
         ON CONFLICT(space_uri, did) DO UPDATE SET
           handle = COALESCE(excluded.handle, space_members.handle),
           can_read = 1, can_write = 1, role = excluded.role, updated_at = excluded.updated_at`,
      ).bind(fSpace, session.did, session.handle || session.did, nextRole, authorityDid, nowIso).run();
      row = await env.DB.prepare(
        'SELECT * FROM space_members WHERE space_uri = ? AND did = ?',
      ).bind(fSpace, session.did).first();
    }
  }

  if (!row || row.can_read !== 1) {
    return {
      ok: false,
      session,
      response: jsonResponse({ error: 'This private forum space is invite-only.', access: false }, 403, request),
    };
  }

  await ensureProfileRow(env, fSpace, session.did, session.handle);
  const role = row.role === 'admin' ? 'admin' : 'member';
  return {
    ok: true,
    session,
    authorityDid,
    fSpace,
    role,
    isOwner: false,
    isAdmin: role === 'admin',
    canWrite: row.can_write === 1,
  };
}

function buildAvatarUrl(did, avatarMime, updatedAt) {
  if (!did || !avatarMime) return null;
  return `/api/forum/avatar/${encodeURIComponent(did)}?v=${encodeURIComponent(updatedAt || '1')}`;
}

function sanitizeMediaFilename(raw) {
  const cleaned = String(raw || '')
    .replace(/[\r\n\t\x00-\x1F\x7F/\\"]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'attachment').slice(0, 80);
}

function sanitizeMediaAlt(raw) {
  return String(raw || '')
    .replace(/[\r\n\t\x00-\x1F\x7F]/g, ' ')
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/"/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1000);
}

function makeMediaBbcode(kind, id, filename, altText = '') {
  const tag = kind === 'image' ? 'img' : (kind === 'audio' ? 'audio' : 'video');
  const safeLabel = sanitizeMediaFilename(filename).replace(/[\[\]=]+/g, '').replace(/\s+/g, ' ').trim();
  const safeAlt = sanitizeMediaAlt(altText);
  const labelPart = safeLabel ? `=${safeLabel}` : '';
  const altPart = safeAlt ? ` alt="${safeAlt}"` : '';
  return `[${tag}${labelPart}${altPart}]/api/forum/media/${id}[/${tag}]`;
}

function formatAsciiTag(bytes, start, len = 4) {
  let out = '';
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[start + i] || 0);
  return out;
}

function detectForumMedia(bytes, declaredMime = '', filename = '') {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) return null;
  const mimeHint = String(declaredMime || '').toLowerCase();
  const nameHint = String(filename || '').toLowerCase();

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47 &&
      bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A) {
    return { mime: 'image/png', kind: 'image', ext: 'png' };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
    return { mime: 'image/jpeg', kind: 'image', ext: 'jpg' };
  }
  // GIF: GIF87a / GIF89a
  if (bytes.length >= 6) {
    const sig6 = formatAsciiTag(bytes, 0, 6);
    if (sig6 === 'GIF87a' || sig6 === 'GIF89a') {
      return { mime: 'image/gif', kind: 'image', ext: 'gif' };
    }
  }
  // RIFF container (WebP or WAV)
  if (bytes.length >= 12 && formatAsciiTag(bytes, 0, 4) === 'RIFF') {
    const form = formatAsciiTag(bytes, 8, 4);
    if (form === 'WEBP') return { mime: 'image/webp', kind: 'image', ext: 'webp' };
    if (form === 'WAVE') return { mime: 'audio/wav', kind: 'audio', ext: 'wav' };
  }
  // Ogg container
  if (formatAsciiTag(bytes, 0, 4) === 'OggS') {
    return { mime: 'audio/ogg', kind: 'audio', ext: 'ogg' };
  }
  // ISO BMFF (MP4 / M4A video or audio)
  if (bytes.length >= 12 && formatAsciiTag(bytes, 4, 4) === 'ftyp') {
    const brand = formatAsciiTag(bytes, 8, 4).toLowerCase();
    if (UNSUPPORTED_ISOBMFF_BRANDS.has(brand)) return null;
    if (mimeHint.startsWith('audio/') || nameHint.endsWith('.m4a')) {
      return { mime: 'audio/mp4', kind: 'audio', ext: 'm4a' };
    }
    return { mime: 'video/mp4', kind: 'video', ext: 'mp4' };
  }
  // EBML (WebM video or audio)
  if (bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3) {
    if (mimeHint.startsWith('audio/') || nameHint.endsWith('.weba')) {
      return { mime: 'audio/webm', kind: 'audio', ext: 'weba' };
    }
    return { mime: 'video/webm', kind: 'video', ext: 'webm' };
  }
  // MP3 (ID3 tag or MPEG audio sync)
  if (formatAsciiTag(bytes, 0, 3) === 'ID3' ||
      (bytes[0] === 0xFF && (bytes[1] & 0xE0) === 0xE0 && (bytes[1] & 0x06) !== 0)) {
    return { mime: 'audio/mpeg', kind: 'audio', ext: 'mp3' };
  }
  return null;
}

function parseByteRange(rangeHeader, totalSize) {
  if (!rangeHeader || !Number.isFinite(totalSize) || totalSize <= 0) return null;
  const m = String(rangeHeader).trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!m) return { invalid: true };
  const [, rawStart, rawEnd] = m;
  if (!rawStart && !rawEnd) return { invalid: true };
  let start;
  let end;
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Math.min(totalSize - 1, Number(rawEnd)) : totalSize - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || end < start) {
    return { invalid: true };
  }
  return { start, end };
}

function randomMediaId() {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

async function getForumMediaQuota(env, spaceUri) {
  const row = await env.DB.prepare(
    'SELECT COALESCE(SUM(size_bytes), 0) AS used_bytes, COUNT(*) AS file_count FROM forum_media WHERE space_uri = ? AND deleted = 0',
  ).bind(spaceUri).first();
  const usedBytes = Number(row?.used_bytes || 0);
  const fileCount = Number(row?.file_count || 0);
  const remainingBytes = Math.max(0, MEDIA_HARD_CAP_BYTES - usedBytes);
  const percentUsed = Math.min(100, Math.round((usedBytes / MEDIA_HARD_CAP_BYTES) * 1000) / 10);
  const frozen = usedBytes >= MEDIA_HARD_CAP_BYTES;
  const warnLevel = frozen
    ? 'frozen'
    : (usedBytes >= MEDIA_HARD_CAP_BYTES * 0.85 ? 'critical' : (usedBytes >= MEDIA_HARD_CAP_BYTES * 0.70 ? 'warn' : 'ok'));
  return {
    enabled: Boolean(env.MEDIA),
    usedBytes,
    hardCapBytes: MEDIA_HARD_CAP_BYTES,
    freeTierBytes: MEDIA_FREE_TIER_BYTES,
    remainingBytes,
    percentUsed,
    fileCount,
    frozen,
    warnLevel,
    limits: MEDIA_LIMITS,
  };
}

function formatMediaItem(row, viewerDid, isAdmin) {
  const safeName = sanitizeMediaFilename(row.filename);
  const altText = sanitizeMediaAlt(row.alt_text || '');
  return {
    id: row.id,
    url: `/api/forum/media/${row.id}`,
    filename: safeName,
    mime: row.mime,
    kind: row.kind,
    sizeBytes: Number(row.size_bytes || 0),
    altText,
    uploaderDid: row.uploader_did,
    uploaderHandle: row.uploader_handle || row.uploader_did,
    createdAt: row.created_at,
    bbcode: makeMediaBbcode(row.kind, row.id, safeName, altText),
    canDelete: Boolean(isAdmin || row.uploader_did === viewerDid),
  };
}

function mediaHeaders(row, extra = {}) {
  const safeDisp = sanitizeMediaFilename(row.filename).replace(/[^\x20-\x7E]|["\\]/g, '_');
  return {
    'Content-Type': row.mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=86400, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `inline; filename="${safeDisp}"`,
    ...extra,
  };
}

function parseProfilePrefs(prefsJson) {
  if (!prefsJson) return { ...DEFAULT_FORUM_PREFS };
  return sanitizeForumPrefs(prefsJson);
}

function formatBoardRow(b) {
  return {
    slug: b.slug,
    parentSlug: b.parent_slug || null,
    category: b.category,
    title: b.title,
    description: b.description || '',
    sortOrder: Number(b.sort_order || 0),
    locked: Boolean(b.locked),
    nsfw: Boolean(b.nsfw),
    hasUnread: Boolean(b.has_unread),
    topicCount: Number(b.topic_count || 0),
    postCount: Number(b.post_count || 0),
    lastTopic: b.last_topic_uri ? {
      uri: b.last_topic_uri,
      title: b.last_topic_title,
      lastPostAt: b.last_topic_at,
      authorDid: b.last_topic_author_did,
      authorHandle: b.last_topic_author_handle || b.last_topic_author_did,
    } : null,
  };
}

async function getViewerPrefs(env, did) {
  const row = await env.DB.prepare('SELECT prefs_json FROM forum_profiles WHERE did = ?').bind(did).first();
  return parseProfilePrefs(row?.prefs_json);
}

async function isBoardEffectivelyNsfw(env, fSpace, board) {
  if (!board) return false;
  if (Number(board.nsfw) === 1) return true;
  if (!board.parent_slug) return false;
  const parent = await env.DB.prepare('SELECT nsfw FROM forum_boards WHERE slug = ? AND space_uri = ?')
    .bind(board.parent_slug, fSpace).first();
  return Number(parent?.nsfw) === 1;
}

function redactNsfwLastTopic(board) {
  if (!board?.nsfw || !board.lastTopic) return board;
  return {
    ...board,
    lastTopic: {
      ...board.lastTopic,
      title: '18+ / NSFW topic (open board to view)',
      redacted: true,
    },
  };
}

function redactTagsForSearchSnippet(text, nsfwMode) {
  let out = String(text || '')
    .replace(/\[spoiler(?:=[^\]]{1,60})?\][\s\S]*?\[\/spoiler\]/gi, '[spoiler hidden]')
    .replace(/\|\|[^\n|]+?\|\|/g, '[spoiler hidden]');
  if (nsfwMode !== 'show') {
    out = out.replace(/\[nsfw(?:=[^\]]{1,60})?\][\s\S]*?\[\/nsfw\]/gi, '[18+ NSFW hidden]');
  }
  return out;
}

async function countUnreadNotifications(env, fSpace, did, nsfwMode) {
  const nsfwClause = nsfwMode === 'hide'
    ? ' AND COALESCE(b.nsfw, 0) = 0 AND COALESCE(pb.nsfw, 0) = 0'
    : '';
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS cnt
     FROM forum_notifications n
     LEFT JOIN forum_boards b ON b.slug = n.board_slug AND b.space_uri = n.space_uri
     LEFT JOIN forum_boards pb ON pb.slug = b.parent_slug AND pb.space_uri = n.space_uri
     WHERE n.space_uri = ? AND n.recipient_did = ? AND n.read_at IS NULL${nsfwClause}`,
  ).bind(fSpace, did).first();
  return Number(row?.cnt || 0);
}

/** Query boards with topic counts, post counts, and latest topic metadata. */
async function queryBoardListWithStats(env, fSpace, isAdmin, whereSql = 'b.space_uri = ?', params = [fSpace], viewerDid = null) {
  const tVis = isAdmin ? 't.deleted = 0' : 't.deleted = 0 AND t.hidden = 0';
  const rows = (await env.DB.prepare(
    `SELECT
       b.*,
       (SELECT COUNT(*) FROM forum_topics t WHERE t.board_slug = b.slug AND ${tVis}) AS topic_count,
       (SELECT COALESCE(SUM(1 + t.reply_count), 0) FROM forum_topics t WHERE t.board_slug = b.slug AND ${tVis}) AS post_count,
       (SELECT t.uri FROM forum_topics t WHERE t.board_slug = b.slug AND ${tVis} ORDER BY t.last_post_at DESC LIMIT 1) AS last_topic_uri,
       (SELECT t.title FROM forum_topics t WHERE t.board_slug = b.slug AND ${tVis} ORDER BY t.last_post_at DESC LIMIT 1) AS last_topic_title,
       (SELECT t.last_post_at FROM forum_topics t WHERE t.board_slug = b.slug AND ${tVis} ORDER BY t.last_post_at DESC LIMIT 1) AS last_topic_at,
       (SELECT t.last_post_author_did FROM forum_topics t WHERE t.board_slug = b.slug AND ${tVis} ORDER BY t.last_post_at DESC LIMIT 1) AS last_topic_author_did,
       (SELECT t.last_post_author_handle FROM forum_topics t WHERE t.board_slug = b.slug AND ${tVis} ORDER BY t.last_post_at DESC LIMIT 1) AS last_topic_author_handle,
       CASE WHEN ? IS NOT NULL AND EXISTS (
         SELECT 1 FROM forum_topics t
         LEFT JOIN forum_topic_reads tr ON tr.space_uri = t.space_uri AND tr.topic_uri = t.uri AND tr.did = ?
         WHERE t.board_slug = b.slug AND t.space_uri = b.space_uri AND ${tVis}
           AND (tr.last_read_at IS NULL OR t.last_post_at > tr.last_read_at)
       ) THEN 1 ELSE 0 END AS has_unread
     FROM forum_boards b
     WHERE ${whereSql}
     ORDER BY b.sort_order ASC, b.title ASC`,
  ).bind(viewerDid, viewerDid, ...params).all()).results || [];
  return rows.map(formatBoardRow);
}

/** Validate an optional 1-level parent board reference. */
async function resolveValidParentBoard(env, fSpace, slug, rawParent) {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(rawParent) || rawParent === slug) {
    return { error: 'Valid parentSlug required (cannot reference self)' };
  }
  const parentRow = await env.DB.prepare(
    'SELECT slug, category, parent_slug FROM forum_boards WHERE slug = ? AND space_uri = ?',
  ).bind(rawParent, fSpace).first();
  if (!parentRow) return { error: 'Parent board not found' };
  if (parentRow.parent_slug) return { error: 'Subforums can only be nested one level deep' };
  return { parentSlug: rawParent, parentRow };
}

function formatTopicRow(t) {
  return {
    uri: t.uri,
    boardSlug: t.board_slug,
    authorDid: t.author_did,
    authorHandle: t.author_handle || t.author_did,
    rkey: t.rkey,
    title: t.title,
    body: t.body,
    pinned: Boolean(t.pinned),
    announcement: Boolean(t.announcement),
    locked: Boolean(t.locked),
    hidden: Boolean(t.hidden),
    unread: Boolean(t.is_unread),
    watching: Boolean(t.is_watching),
    replyCount: Number(t.reply_count || 0),
    createdAt: t.created_at,
    updatedAt: t.updated_at || null,
    lastPostAt: t.last_post_at,
    lastPostAuthorDid: t.last_post_author_did,
    lastPostAuthorHandle: t.last_post_author_handle || t.last_post_author_did,
    authorProfile: {
      displayName: t.display_name || '',
      pronouns: t.pronouns || '',
      isBot: Boolean(t.is_bot),
      botLabel: t.is_bot ? (t.bot_label || '') : '',
      title: t.profile_title || '',
      signature: t.signature || '',
      location: t.location || '',
      avatarUrl: buildAvatarUrl(t.author_did, t.avatar_mime, t.profile_updated_at),
      postCount: Number(t.post_count || 0),
      joinedAt: t.joined_at || t.created_at,
      role: t.member_role || 'member',
    },
  };
}

function formatPostRow(p) {
  return {
    uri: p.uri,
    topicUri: p.topic_uri,
    boardSlug: p.board_slug,
    authorDid: p.author_did,
    authorHandle: p.author_handle || p.author_did,
    rkey: p.rkey,
    body: p.body,
    quoteUri: p.quote_uri || null,
    hidden: Boolean(p.hidden),
    createdAt: p.created_at,
    updatedAt: p.updated_at || null,
    authorProfile: {
      displayName: p.display_name || '',
      pronouns: p.pronouns || '',
      isBot: Boolean(p.is_bot),
      botLabel: p.is_bot ? (p.bot_label || '') : '',
      title: p.profile_title || '',
      signature: p.signature || '',
      location: p.location || '',
      avatarUrl: buildAvatarUrl(p.author_did, p.avatar_mime, p.profile_updated_at),
      postCount: Number(p.post_count || 0),
      joinedAt: p.joined_at || p.created_at,
      role: p.member_role || 'member',
    },
  };
}

async function flushPendingPdsMemberships(env, ownerDpopFetch, ownerPds) {
  const cSpace = commentsSpaceUri(env);
  const fSpace = forumSpaceUri(env);
  let flushed = 0;
  const errors = [];

  // Flush pending comment revocations / restorations
  const cPending = (await env.DB.prepare(
    'SELECT * FROM space_members WHERE space_uri = ? AND pds_sync_pending = 1',
  ).bind(cSpace).all()).results || [];
  for (const m of cPending) {
    try {
      if (m.can_write === 0) {
        await putMembers(ownerDpopFetch, ownerPds, { space: cSpace, members: [{ did: m.did, read: true, write: false }] });
        await removeWriter(ownerDpopFetch, ownerPds, { space: cSpace, repo: m.did });
      } else {
        await removeMembers(ownerDpopFetch, ownerPds, { space: cSpace, dids: [m.did] });
      }
      await env.DB.prepare('UPDATE space_members SET pds_sync_pending = 0 WHERE space_uri = ? AND did = ?')
        .bind(cSpace, m.did).run();
      flushed++;
    } catch (err) {
      errors.push({ spaceUri: cSpace, did: m.did, handle: m.handle || m.did, error: err?.message || 'PDS sync failed' });
    }
  }

  // Flush pending forum admits / removals
  const fPending = (await env.DB.prepare(
    'SELECT * FROM space_members WHERE space_uri = ? AND pds_sync_pending = 1',
  ).bind(fSpace).all()).results || [];
  for (const m of fPending) {
    try {
      if (m.can_read === 1) {
        await putMembers(ownerDpopFetch, ownerPds, { space: fSpace, members: [{ did: m.did, read: true, write: m.can_write === 1 }] });
      } else {
        await removeMembers(ownerDpopFetch, ownerPds, { space: fSpace, dids: [m.did] });
        await removeWriter(ownerDpopFetch, ownerPds, { space: fSpace, repo: m.did });
      }
      await env.DB.prepare('UPDATE space_members SET pds_sync_pending = 0 WHERE space_uri = ? AND did = ?')
        .bind(fSpace, m.did).run();
      flushed++;
    } catch (err) {
      errors.push({ spaceUri: fSpace, did: m.did, handle: m.handle || m.did, error: err?.message || 'PDS sync failed' });
    }
  }
  return { flushed, errors };
}

export async function handleForumRequest(request, env, ctx) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (!pathname.startsWith('/api/forum') && !pathname.startsWith('/api/admin/spaces')) {
    return null;
  }

  const { getSession, authedDpopFetch, sameOriginMutation, jsonResponse: rawJsonResponse } = ctx;
  const jsonResponse = (data, status, req = request) => {
    const res = rawJsonResponse(data, status, req);
    const headers = new Headers(res.headers);
    headers.set('X-Forum-Ui-Version', FORUM_UI_VERSION);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  };
  if (!env.DB) {
    return jsonResponse({ error: 'Spaces D1 database binding (DB) is not configured.' }, 503, request);
  }

  const authorityDid = getAuthorityDid(env);
  const cSpace = commentsSpaceUri(env);
  const fSpace = forumSpaceUri(env);
  const makeDpop = session => (method, targetUrl, bodyJson) =>
    authedDpopFetch(request, env, session, method, targetUrl, bodyJson);

  // ── Admin maintenance APIs (/api/admin/spaces/*) ──
  if (pathname.startsWith('/api/admin/spaces')) {
    const session = await getSession(env, request);
    if (!session) return jsonResponse({ error: 'Not authenticated' }, 401, request);
    const isOwner = session.did === authorityDid;
    const fMember = await env.DB.prepare('SELECT role, can_read FROM space_members WHERE space_uri = ? AND did = ?')
      .bind(fSpace, session.did).first();
    const isAdmin = isOwner || (fMember?.role === 'admin' && fMember?.can_read === 1);
    const adminDids = String(env.ADMIN_DIDS || '').split(',').map(v => v.trim()).filter(Boolean);
    const isSiteAdmin = isAdmin || adminDids.includes(session.did);

    if (pathname === '/api/admin/spaces/status' && request.method === 'GET') {
      if (!isSiteAdmin) return jsonResponse({ error: 'Admin access required' }, 403, request);
      const cState = await env.DB.prepare('SELECT * FROM space_state WHERE space_uri = ?').bind(cSpace).first();
      const fState = await env.DB.prepare('SELECT * FROM space_state WHERE space_uri = ?').bind(fSpace).first();
      const revoked = (await env.DB.prepare(
        "SELECT did, handle, granted_by, pds_sync_pending, updated_at FROM space_members WHERE space_uri = ? AND can_write = 0 ORDER BY updated_at DESC",
      ).bind(cSpace).all()).results || [];
      const memberCounts = await env.DB.prepare(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) AS admins, SUM(CASE WHEN pds_sync_pending = 1 THEN 1 ELSE 0 END) AS pending FROM space_members WHERE space_uri = ? AND can_read = 1",
      ).bind(fSpace).first();
      const lexiconsPublished = await isLexiconsPublished(env);
      const pendingRevokes = revoked.filter(r => r.pds_sync_pending === 1).length;
      return jsonResponse({
        authorityDid,
        isOwner,
        isAdmin,
        lexiconsPublished,
        hasManageCommentsScope: hasSpaceScope(session, COMMENTS_SPACE_TYPE, { manage: true }),
        hasManageForumScope: hasSpaceScope(session, FORUM_SPACE_TYPE, { manage: true }),
        commentsSpace: {
          uri: cSpace,
          initialized: Boolean(cState?.initialized),
          spaceRev: cState?.space_rev || null,
          lastSyncAt: cState?.last_sync_at || null,
          lastSyncError: cState?.last_sync_error || null,
          revoked,
        },
        forumSpace: {
          uri: fSpace,
          initialized: Boolean(fState?.initialized),
          spaceRev: fState?.space_rev || null,
          lastSyncAt: fState?.last_sync_at || null,
          lastSyncError: fState?.last_sync_error || null,
          memberCount: Number(memberCounts?.total || 0),
          adminCount: Number(memberCounts?.admins || 0),
          pdsSyncPendingCount: Number(memberCounts?.pending || 0) + pendingRevokes,
        },
      }, 200, request);
    }

    if (!sameOriginMutation(request)) return jsonResponse({ error: 'Origin not allowed' }, 403, request);

    if (pathname === '/api/admin/spaces/publish-lexicons' && request.method === 'POST') {
      if (!isOwner) return jsonResponse({ error: 'Only the space owner can publish Space Lexicons.' }, 403, request);
      try {
        const publishedLexicons = await publishAllSpaceLexicons(env, makeDpop(session), session);
        return jsonResponse({ ok: true, publishedLexicons }, 200, request);
      } catch (err) {
        return jsonResponse({ error: err.message }, err.status || 502, request);
      }
    }

    if (pathname === '/api/admin/spaces/bootstrap' && request.method === 'POST') {
      if (!isOwner) return jsonResponse({ error: 'Only the space owner can bootstrap ATProto Spaces.' }, 403, request);
      if (!hasSpaceScope(session, COMMENTS_SPACE_TYPE, { manage: true }) ||
          !hasSpaceScope(session, FORUM_SPACE_TYPE, { manage: true })) {
        return jsonResponse({
          error: 'Re-authorize as Space Owner with space management permissions first.',
          needsManageAuth: true,
        }, 403, request);
      }

      const dpop = makeDpop(session);
      let publishedLexicons;
      try {
        publishedLexicons = await publishAllSpaceLexicons(env, dpop, session);
      } catch (err) {
        return jsonResponse({ error: err.message }, err.status || 502, request);
      }

      const ensureCreated = async (spaceType, spaceUri, policy) => {
        try {
          await createSpace(dpop, session.pds, { spaceType, skey: 'main', policy });
        } catch (err) {
          if (err.xrpcError === 'SpaceAlreadyExists' || /already exists/i.test(err.message)) {
            await updateSpace(dpop, session.pds, { space: spaceUri, policy });
          } else {
            throw err;
          }
        }
        await ensureSpaceStateRow(env, spaceUri, JSON.stringify(policy));
        await env.DB.prepare('UPDATE space_state SET initialized = 1, policy_json = ? WHERE space_uri = ?')
          .bind(JSON.stringify(policy), spaceUri).run();
      };

      try {
        await ensureCreated(COMMENTS_SPACE_TYPE, cSpace, commentsPolicy());
        await ensureCreated(FORUM_SPACE_TYPE, fSpace, forumPolicy());
      } catch (err) {
        return jsonResponse({ error: `Space creation failed: ${err.message}` }, err.status || 502, request);
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
         VALUES (?, ?, ?, 1, 1, 'owner', ?, 0, ?)
         ON CONFLICT(space_uri, did) DO UPDATE SET role = 'owner', can_read = 1, can_write = 1, updated_at = excluded.updated_at`,
      ).bind(fSpace, session.did, session.handle || session.did, authorityDid, nowIso).run();
      await ensureProfileRow(env, fSpace, session.did, session.handle);

      const { flushed, errors: flushErrors } = await flushPendingPdsMemberships(env, dpop, session.pds);

      // Register webhooks / obtain initial Space credentials
      const notifyOrigin = url.protocol === 'https:' && !url.hostname.endsWith('.test') ? url.origin : null;
      const syncResults = {};
      try {
        syncResults.comments = await syncSpaceIncremental(env, cSpace, { notifyEndpoint: notifyOrigin });
      } catch (err) {
        syncResults.comments = { error: err.message };
      }
      try {
        const dt = await getDelegationToken(dpop, session.pds, fSpace);
        syncResults.forum = await syncSpaceIncremental(env, fSpace, { delegationToken: dt, notifyEndpoint: notifyOrigin });
      } catch (err) {
        syncResults.forum = { error: err.message };
      }

      // Seed starter boards if empty
      const existingBoardCount = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM forum_boards').first();
      if (Number(existingBoardCount?.cnt || 0) === 0) {
        for (const b of STARTER_BOARDS) {
          const rec = { $type: COLLECTIONS.FORUM_BOARD, ...b, createdAt: nowIso, updatedAt: nowIso };
          try {
            await spacePutRecord(dpop, session.pds, {
              space: fSpace,
              repo: session.did,
              collection: COLLECTIONS.FORUM_BOARD,
              rkey: b.slug,
              record: rec,
            });
          } catch { /* board still seeds locally if PDS schema cache lags */ }
          await projectRecordToDb(env, fSpace, session.did, session.handle, COLLECTIONS.FORUM_BOARD, b.slug, rec);
        }
      }

      return jsonResponse({
        ok: true,
        publishedLexicons,
        flushedMemberships: flushed,
        flushErrors,
        sync: syncResults,
      }, 200, request);
    }

    if (pathname === '/api/admin/spaces/sync' && request.method === 'POST') {
      if (!isAdmin) return jsonResponse({ error: 'Admin access required' }, 403, request);
      const dpop = makeDpop(session);
      const notifyOrigin = url.protocol === 'https:' && !url.hostname.endsWith('.test') ? url.origin : null;
      const pendingBeforeRow = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt FROM space_members WHERE (space_uri = ? OR space_uri = ?) AND pds_sync_pending = 1',
      ).bind(fSpace, cSpace).first();
      const pendingBefore = Number(pendingBeforeRow?.cnt || 0);
      let flushed = 0;
      let flushErrors = [];
      let needsManageScope = false;
      if (isOwner && hasSpaceScope(session, FORUM_SPACE_TYPE, { manage: true })) {
        const flushRes = await flushPendingPdsMemberships(env, dpop, session.pds);
        flushed = flushRes.flushed;
        flushErrors = flushRes.errors;
      } else if (isOwner && pendingBefore > 0) {
        needsManageScope = true;
      }
      const pendingAfterRow = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt FROM space_members WHERE (space_uri = ? OR space_uri = ?) AND pds_sync_pending = 1',
      ).bind(fSpace, cSpace).first();
      const pendingRemaining = Number(pendingAfterRow?.cnt || 0);
      const out = { flushedMemberships: flushed, pendingRemaining, needsManageScope, flushErrors };
      try {
        out.comments = await syncSpaceIncremental(env, cSpace, { notifyEndpoint: notifyOrigin });
      } catch (err) {
        out.comments = { error: err.message };
      }
      try {
        const dt = hasSpaceScope(session, FORUM_SPACE_TYPE)
          ? await getDelegationToken(dpop, session.pds, fSpace)
          : undefined;
        out.forum = await syncSpaceIncremental(env, fSpace, { delegationToken: dt, notifyEndpoint: notifyOrigin });
      } catch (err) {
        out.forum = { error: err.message };
      }
      return jsonResponse({ ok: true, ...out }, 200, request);
    }

    return jsonResponse({ error: 'Unknown spaces admin endpoint' }, 404, request);
  }

  // ── GET /api/forum/me (safe gate status — leaks zero private data when unauthorized) ──
  if (pathname === '/api/forum/me' && request.method === 'GET') {
    const fState = await env.DB.prepare('SELECT initialized FROM space_state WHERE space_uri = ?').bind(fSpace).first();
    const lexiconsPublished = await isLexiconsPublished(env);
    const session = await getSession(env, request);
    if (!session) {
      return jsonResponse({
        authenticated: false,
        did: null,
        handle: null,
        access: false,
        role: null,
        isOwner: false,
        isAdmin: false,
        spaceUri: fSpace,
        spaceInitialized: Boolean(fState?.initialized),
        lexiconsPublished,
        hasSpaceScope: false,
        hasManageScope: false,
        uiVersion: FORUM_UI_VERSION,
      }, 200, request);
    }
    const gate = await resolveForumGate(request, env, ctx);
    const hasScope = hasSpaceScope(session, FORUM_SPACE_TYPE);
    const hasManage = hasSpaceScope(session, FORUM_SPACE_TYPE, { manage: true });
    if (!gate.ok) {
      return jsonResponse({
        authenticated: true,
        did: session.did,
        handle: session.handle || session.did,
        access: false,
        role: null,
        isOwner: false,
        isAdmin: false,
        spaceUri: fSpace,
        spaceInitialized: Boolean(fState?.initialized),
        lexiconsPublished,
        hasSpaceScope: hasScope,
        hasManageScope: hasManage,
        uiVersion: FORUM_UI_VERSION,
      }, 200, request);
    }
    let pdsSyncPendingCount = 0;
    if (gate.isOwner || gate.isAdmin) {
      const pending = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt FROM space_members WHERE (space_uri = ? OR space_uri = ?) AND pds_sync_pending = 1',
      ).bind(fSpace, cSpace).first();
      pdsSyncPendingCount = Number(pending?.cnt || 0);
    }
    const viewerProf = await env.DB.prepare(
      'SELECT pronouns, is_bot, bot_label, avatar_mime, updated_at, prefs_json FROM forum_profiles WHERE did = ?',
    ).bind(session.did).first();
    const viewerPrefs = parseProfilePrefs(viewerProf?.prefs_json);
    const unreadNotifications = await countUnreadNotifications(env, fSpace, session.did, viewerPrefs.nsfwMode);
    return jsonResponse({
      authenticated: true,
      did: session.did,
      handle: session.handle || session.did,
      access: true,
      role: gate.role,
      isOwner: gate.isOwner,
      isAdmin: gate.isAdmin,
      spaceUri: fSpace,
      spaceInitialized: Boolean(fState?.initialized),
      lexiconsPublished,
      hasSpaceScope: hasScope,
      hasManageScope: hasManage,
      pdsSyncPendingCount,
      unreadNotifications,
      pronouns: viewerProf?.pronouns || '',
      isBot: Boolean(viewerProf?.is_bot),
      botLabel: viewerProf?.is_bot ? (viewerProf?.bot_label || '') : '',
      avatarUrl: buildAvatarUrl(session.did, viewerProf?.avatar_mime, viewerProf?.updated_at),
      prefs: viewerPrefs,
      uiVersion: FORUM_UI_VERSION,
    }, 200, request);
  }

  // Every other /api/forum/* endpoint requires active private forum membership!
  const gate = await resolveForumGate(request, env, ctx);
  if (!gate.ok) return gate.response;
  const { session, role, isOwner, isAdmin } = gate;
  const dpop = makeDpop(session);

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) && !sameOriginMutation(request)) {
    return jsonResponse({ error: 'Origin not allowed' }, 403, request);
  }

  // ── GET /api/forum/avatar/:did (strictly gated private Space PFP bytes) ──
  const avatarMatch = pathname.match(/^\/api\/forum\/avatar\/([^/]+)$/);
  if (avatarMatch && request.method === 'GET') {
    const targetDid = decodeURIComponent(avatarMatch[1]);
    if (!isValidDid(targetDid)) return jsonResponse({ error: 'Invalid DID' }, 400, request);
    const row = await env.DB.prepare(
      'SELECT avatar_data, avatar_mime FROM forum_profiles WHERE did = ? AND space_uri = ?',
    ).bind(targetDid, fSpace).first();
    if (!row?.avatar_data || !row?.avatar_mime) {
      return new Response('Avatar not found', { status: 404 });
    }
    try {
      const bytes = base64ToBytes(row.avatar_data);
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': row.avatar_mime,
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return new Response('Avatar not found', { status: 404 });
    }
  }

  // ── GET /api/forum/media/quota (storage meter & hard 9 GB freeze status) ──
  if (pathname === '/api/forum/media/quota' && request.method === 'GET') {
    const quota = await getForumMediaQuota(env, fSpace);
    return jsonResponse(quota, 200, request);
  }

  // ── GET /api/forum/media (member's own uploads, or ?scope=all for Admin/Owner) ──
  if (pathname === '/api/forum/media' && request.method === 'GET') {
    const scopeAll = isAdmin && url.searchParams.get('scope') === 'all';
    const sql = scopeAll
      ? 'SELECT * FROM forum_media WHERE space_uri = ? AND deleted = 0 ORDER BY created_at DESC LIMIT 100'
      : 'SELECT * FROM forum_media WHERE space_uri = ? AND uploader_did = ? AND deleted = 0 ORDER BY created_at DESC LIMIT 50';
    const rows = scopeAll
      ? (await env.DB.prepare(sql).bind(fSpace).all()).results || []
      : (await env.DB.prepare(sql).bind(fSpace, session.did).all()).results || [];
    const quota = await getForumMediaQuota(env, fSpace);
    return jsonResponse({
      quota,
      items: rows.map(r => formatMediaItem(r, session.did, isAdmin)),
    }, 200, request);
  }

  // ── POST /api/forum/media (private R2 upload gated behind forum membership & 9 GB freeze) ──
  if (pathname === '/api/forum/media' && request.method === 'POST') {
    if (!env.MEDIA) {
      return jsonResponse({ error: 'Forum media storage (R2) is not configured.' }, 503, request);
    }
    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (Number.isFinite(contentLength) && contentLength > MEDIA_MAX_BYTES + 65536) {
      return jsonResponse({ error: 'File exceeds maximum upload size (25 MB).' }, 413, request);
    }

    const reqType = String(request.headers.get('Content-Type') || '').toLowerCase();
    let bytes;
    let rawName = '';
    let declaredMime = '';
    let rawAlt = '';
    if (reqType.startsWith('multipart/form-data')) {
      const form = await request.formData().catch(() => null);
      const file = form?.get('file');
      if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
        return jsonResponse({ error: 'Missing file upload field.' }, 400, request);
      }
      rawName = file.name || '';
      declaredMime = file.type || '';
      rawAlt = String(form.get('altText') ?? form.get('alt') ?? '');
      bytes = new Uint8Array(await file.arrayBuffer());
    } else {
      const headerName = request.headers.get('X-Forum-Filename') || '';
      try {
        rawName = decodeURIComponent(headerName);
      } catch {
        rawName = headerName;
      }
      const headerAlt = request.headers.get('X-Forum-Alt') || '';
      try {
        rawAlt = decodeURIComponent(headerAlt);
      } catch {
        rawAlt = headerAlt;
      }
      declaredMime = reqType.split(';')[0].trim();
      bytes = new Uint8Array(await request.arrayBuffer());
    }

    if (!bytes.byteLength) {
      return jsonResponse({ error: 'Cannot upload an empty file.' }, 400, request);
    }
    if (bytes.byteLength > MEDIA_MAX_BYTES) {
      return jsonResponse({ error: 'File exceeds maximum upload size (25 MB).' }, 413, request);
    }

    const filename = sanitizeMediaFilename(rawName);
    const altText = sanitizeMediaAlt(rawAlt);
    const detected = detectForumMedia(bytes, declaredMime, filename);
    if (!detected) {
      return jsonResponse({
        error: 'Unsupported file type. Allowed: MP4/WebM video, PNG/JPG/WebP/GIF images, MP3/OGG/WAV/M4A audio.',
      }, 400, request);
    }

    const kindCap = MEDIA_LIMITS[detected.kind] || MEDIA_MAX_BYTES;
    if (bytes.byteLength > kindCap) {
      const mbCap = Math.round(kindCap / (1024 * 1024));
      return jsonResponse({ error: `${detected.kind} attachment exceeds the ${mbCap} MB per-file limit.` }, 413, request);
    }

    const quota = await getForumMediaQuota(env, fSpace);
    if (quota.frozen || quota.usedBytes + bytes.byteLength > MEDIA_HARD_CAP_BYTES) {
      return jsonResponse({
        error: 'Forum media uploads are frozen: adding this file would exceed the 9.0 GB free-tier cap. Delete older uploads or link external media instead.',
        quota,
      }, 507, request);
    }

    const id = randomMediaId();
    const r2Key = `forum/${id}.${detected.ext}`;
    const nowIso = new Date().toISOString();
    await env.MEDIA.put(r2Key, bytes, {
      httpMetadata: { contentType: detected.mime },
      customMetadata: {
        spaceUri: fSpace,
        uploaderDid: session.did,
        filename,
      },
    });

    try {
      await env.DB.prepare(
        `INSERT INTO forum_media
         (id, space_uri, uploader_did, uploader_handle, r2_key, filename, mime, kind, size_bytes, alt_text, created_at, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      ).bind(
        id,
        fSpace,
        session.did,
        session.handle || session.did,
        r2Key,
        filename,
        detected.mime,
        detected.kind,
        bytes.byteLength,
        altText,
        nowIso,
      ).run();
    } catch (err) {
      await env.MEDIA.delete(r2Key).catch(() => {});
      throw err;
    }

    const updatedQuota = await getForumMediaQuota(env, fSpace);
    if (updatedQuota.usedBytes > MEDIA_HARD_CAP_BYTES) {
      await env.DB.prepare('DELETE FROM forum_media WHERE id = ?').bind(id).run();
      await env.MEDIA.delete(r2Key).catch(() => {});
      const rolledBack = await getForumMediaQuota(env, fSpace);
      return jsonResponse({
        error: 'Forum media uploads are frozen: 9.0 GB storage cap reached while saving this file.',
        quota: rolledBack,
      }, 507, request);
    }

    return jsonResponse({
      ok: true,
      media: formatMediaItem({
        id,
        filename,
        mime: detected.mime,
        kind: detected.kind,
        size_bytes: bytes.byteLength,
        alt_text: altText,
        uploader_did: session.did,
        uploader_handle: session.handle || session.did,
        created_at: nowIso,
      }, session.did, isAdmin),
      quota: updatedQuota,
    }, 201, request);
  }

  // ── GET / HEAD / PATCH / DELETE /api/forum/media/:id ──
  const mediaMatch = pathname.match(/^\/api\/forum\/media\/([a-z0-9]{8,40})$/i);
  if (mediaMatch) {
    const mediaId = mediaMatch[1];
    const row = await env.DB.prepare(
      'SELECT * FROM forum_media WHERE id = ? AND space_uri = ? AND deleted = 0',
    ).bind(mediaId, fSpace).first();

    if (request.method === 'PATCH') {
      if (!row) return jsonResponse({ error: 'Attachment not found' }, 404, request);
      if (!isAdmin && row.uploader_did !== session.did) {
        return jsonResponse({ error: 'You do not have permission to edit alt text for this attachment.' }, 403, request);
      }
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, request);
      }
      const altText = sanitizeMediaAlt(body.altText ?? body.alt ?? '');
      await env.DB.prepare(
        'UPDATE forum_media SET alt_text = ? WHERE id = ? AND space_uri = ?',
      ).bind(altText, mediaId, fSpace).run();
      return jsonResponse({
        ok: true,
        media: formatMediaItem({ ...row, alt_text: altText }, session.did, isAdmin),
      }, 200, request);
    }

    if (request.method === 'DELETE') {
      if (!row) return jsonResponse({ error: 'Attachment not found' }, 404, request);
      if (!isAdmin && row.uploader_did !== session.did) {
        return jsonResponse({ error: 'You do not have permission to delete this attachment.' }, 403, request);
      }
      if (env.MEDIA) await env.MEDIA.delete(row.r2_key);
      await env.DB.prepare(
        'UPDATE forum_media SET deleted = 1, deleted_at = ? WHERE id = ? AND space_uri = ?',
      ).bind(new Date().toISOString(), mediaId, fSpace).run();
      const updatedQuota = await getForumMediaQuota(env, fSpace);
      return jsonResponse({ ok: true, id: mediaId, quota: updatedQuota }, 200, request);
    }

    if (request.method === 'HEAD' || request.method === 'GET') {
      if (!row || !env.MEDIA) return new Response('Attachment not found', { status: 404 });
      const totalSize = Number(row.size_bytes || 0);
      if (request.method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: mediaHeaders(row, { 'Content-Length': String(totalSize) }),
        });
      }
      const rangeHeader = request.headers.get('Range');
      if (rangeHeader) {
        const parsedRange = parseByteRange(rangeHeader, totalSize);
        if (parsedRange?.invalid) {
          return new Response('Range Not Satisfiable', {
            status: 416,
            headers: { 'Content-Range': `bytes */${totalSize}` },
          });
        }
        if (parsedRange) {
          const length = parsedRange.end - parsedRange.start + 1;
          const obj = await env.MEDIA.get(row.r2_key, { range: { offset: parsedRange.start, length } });
          if (!obj) return new Response('Attachment not found', { status: 404 });
          return new Response(obj.body, {
            status: 206,
            headers: mediaHeaders(row, {
              'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
              'Content-Length': String(length),
            }),
          });
        }
      }
      const obj = await env.MEDIA.get(row.r2_key);
      if (!obj) return new Response('Attachment not found', { status: 404 });
      return new Response(obj.body, {
        status: 200,
        headers: mediaHeaders(row, { 'Content-Length': String(totalSize) }),
      });
    }
  }

  // ── GET /api/forum/index ──
  if (pathname === '/api/forum/index' && request.method === 'GET') {
    const tVis = isAdmin ? 't.deleted = 0' : 't.deleted = 0 AND t.hidden = 0';
    const viewerPrefs = await getViewerPrefs(env, session.did);
    const adminIncludeAll = isAdmin && url.searchParams.get('includeNsfw') === '1';
    const hideNsfw = !adminIncludeAll && viewerPrefs.nsfwMode === 'hide';

    const allBoards = await queryBoardListWithStats(env, fSpace, isAdmin, 'b.space_uri = ?', [fSpace], session.did);
    const unreadNotifications = await countUnreadNotifications(env, fSpace, session.did, viewerPrefs.nsfwMode);
    const nsfwParents = new Set(allBoards.filter(b => b.nsfw).map(b => b.slug));
    const taggedBoards = allBoards.map(b => ({
      ...b,
      nsfw: Boolean(b.nsfw || (b.parentSlug && nsfwParents.has(b.parentSlug))),
    }));
    const boards = hideNsfw
      ? taggedBoards.filter(b => !b.nsfw)
      : (!adminIncludeAll && viewerPrefs.nsfwMode === 'warn'
          ? taggedBoards.map(b => (b.nsfw ? redactNsfwLastTopic(b) : b))
          : taggedBoards);

    const topicTotals = hideNsfw
      ? await env.DB.prepare(
          `SELECT COUNT(*) AS topics, COALESCE(SUM(1 + t.reply_count), 0) AS posts
           FROM forum_topics t
           LEFT JOIN forum_boards b ON b.slug = t.board_slug
           LEFT JOIN forum_boards pb ON pb.slug = b.parent_slug
           WHERE t.space_uri = ? AND ${tVis} AND COALESCE(b.nsfw, 0) = 0 AND COALESCE(pb.nsfw, 0) = 0`,
        ).bind(fSpace).first()
      : await env.DB.prepare(
          `SELECT COUNT(*) AS topics, COALESCE(SUM(1 + reply_count), 0) AS posts FROM forum_topics t WHERE t.space_uri = ? AND ${tVis}`,
        ).bind(fSpace).first();
    const memberTotals = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM space_members WHERE space_uri = ? AND can_read = 1',
    ).bind(fSpace).first();
    const recentMembers = (await env.DB.prepare(
      `SELECT sm.did, COALESCE(NULLIF(sm.handle, ''), fp.handle, sm.did) AS handle, sm.role, fp.display_name, fp.pronouns, fp.is_bot, fp.bot_label, fp.avatar_mime, fp.updated_at AS profile_updated_at
       FROM space_members sm
       LEFT JOIN forum_profiles fp ON fp.did = sm.did
       WHERE sm.space_uri = ? AND sm.can_read = 1
       ORDER BY sm.updated_at DESC LIMIT 8`,
    ).bind(fSpace).all()).results || [];

    return jsonResponse({
      boards,
      stats: {
        topics: Number(topicTotals?.topics || 0),
        posts: Number(topicTotals?.posts || 0),
        members: Number(memberTotals?.cnt || 0),
      },
      recentMembers: recentMembers.map(m => ({
        did: m.did,
        handle: m.handle,
        role: m.role,
        display_name: m.display_name,
        pronouns: m.pronouns || '',
        is_bot: Boolean(m.is_bot),
        bot_label: m.is_bot ? (m.bot_label || '') : '',
        avatarUrl: buildAvatarUrl(m.did, m.avatar_mime, m.profile_updated_at),
      })),
      unreadNotifications,
      viewer: { did: session.did, handle: session.handle, role, isOwner, isAdmin },
    }, 200, request);
  }

  // ── GET /api/forum/boards/:slug ──
  const boardGetMatch = pathname.match(/^\/api\/forum\/boards\/([a-z0-9-]+)$/);
  if (boardGetMatch && request.method === 'GET') {
    const slug = boardGetMatch[1];
    const board = await env.DB.prepare('SELECT * FROM forum_boards WHERE slug = ? AND space_uri = ?').bind(slug, fSpace).first();
    if (!board) return jsonResponse({ error: 'Board not found' }, 404, request);

    const viewerPrefs = await getViewerPrefs(env, session.did);
    const parentBoard = board.parent_slug
      ? await env.DB.prepare('SELECT slug, title, nsfw FROM forum_boards WHERE slug = ? AND space_uri = ?').bind(board.parent_slug, fSpace).first()
      : null;
    const effectiveNsfw = Boolean(Number(board.nsfw) === 1 || Number(parentBoard?.nsfw) === 1);
    if (effectiveNsfw && viewerPrefs.nsfwMode === 'hide') {
      return jsonResponse({
        error: 'NSFW content is hidden by your profile settings.',
        nsfwFiltered: true,
        boardTitle: board.title,
      }, 403, request);
    }

    const rawSubforums = await queryBoardListWithStats(
      env,
      fSpace,
      isAdmin,
      'b.parent_slug = ? AND b.space_uri = ?',
      [slug, fSpace],
      session.did,
    );
    const taggedSubs = rawSubforums.map(s => ({ ...s, nsfw: Boolean(s.nsfw || effectiveNsfw) }));
    const subforums = viewerPrefs.nsfwMode === 'hide'
      ? taggedSubs.filter(s => !s.nsfw)
      : (viewerPrefs.nsfwMode === 'warn'
          ? taggedSubs.map(s => (s.nsfw ? redactNsfwLastTopic(s) : s))
          : taggedSubs);

    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
    const offset = (page - 1) * PAGE_SIZE;
    const visibilityClause = isAdmin ? 't.deleted = 0' : 't.deleted = 0 AND t.hidden = 0';

    const countRow = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM forum_topics t WHERE t.board_slug = ? AND t.space_uri = ? AND ${visibilityClause}`,
    ).bind(slug, fSpace).first();
    const totalTopics = Number(countRow?.cnt || 0);
    const totalPages = Math.max(1, Math.ceil(totalTopics / PAGE_SIZE));

    const topicsRaw = (await env.DB.prepare(
      `SELECT t.*, fp.display_name, fp.pronouns, fp.is_bot, fp.bot_label, fp.title AS profile_title, fp.signature, fp.location, fp.avatar_mime, fp.updated_at AS profile_updated_at, fp.post_count, fp.joined_at, sm.role AS member_role,
              CASE WHEN tr.last_read_at IS NULL OR t.last_post_at > tr.last_read_at THEN 1 ELSE 0 END AS is_unread,
              CASE WHEN ts.did IS NOT NULL THEN 1 ELSE 0 END AS is_watching
       FROM forum_topics t
       LEFT JOIN forum_profiles fp ON fp.did = t.author_did
       LEFT JOIN space_members sm ON sm.space_uri = t.space_uri AND sm.did = t.author_did
       LEFT JOIN forum_topic_reads tr ON tr.space_uri = t.space_uri AND tr.topic_uri = t.uri AND tr.did = ?
       LEFT JOIN forum_topic_subscriptions ts ON ts.space_uri = t.space_uri AND ts.topic_uri = t.uri AND ts.did = ?
       WHERE t.board_slug = ? AND t.space_uri = ? AND ${visibilityClause}
       ORDER BY t.announcement DESC, t.pinned DESC, t.last_post_at DESC
       LIMIT ? OFFSET ?`,
    ).bind(session.did, session.did, slug, fSpace, PAGE_SIZE, offset).all()).results || [];

    return jsonResponse({
      board: { ...formatBoardRow(board), nsfw: effectiveNsfw },
      parentBoard: parentBoard ? { slug: parentBoard.slug, title: parentBoard.title, nsfw: Boolean(parentBoard.nsfw) } : null,
      subforums,
      topics: topicsRaw.map(formatTopicRow),
      page,
      totalPages,
      totalTopics,
    }, 200, request);
  }

  // ── POST / DELETE /api/forum/topics/:authorDid/:rkey/watch ──
  const watchMatch = pathname.match(/^\/api\/forum\/topics\/([^/]+)\/([^/]+)\/watch$/);
  if (watchMatch && (request.method === 'POST' || request.method === 'DELETE')) {
    const authorDid = decodeURIComponent(watchMatch[1]);
    const rkey = decodeURIComponent(watchMatch[2]);
    if (!isValidDid(authorDid) || !rkey || rkey === '.' || rkey === '..') {
      return jsonResponse({ error: 'Invalid topic identifier' }, 400, request);
    }
    const topicUri = makeSpaceRecordUri(fSpace, authorDid, COLLECTIONS.FORUM_TOPIC, rkey);
    const topicRow = await env.DB.prepare(
      'SELECT uri, board_slug, hidden, deleted FROM forum_topics WHERE uri = ? AND space_uri = ?',
    ).bind(topicUri, fSpace).first();
    if (!topicRow || topicRow.deleted === 1 || (!isAdmin && topicRow.hidden === 1)) {
      return jsonResponse({ error: 'Topic not found' }, 404, request);
    }
    const board = await env.DB.prepare('SELECT * FROM forum_boards WHERE slug = ? AND space_uri = ?')
      .bind(topicRow.board_slug, fSpace).first();
    if (await isBoardEffectivelyNsfw(env, fSpace, board)) {
      const viewerPrefs = await getViewerPrefs(env, session.did);
      if (viewerPrefs.nsfwMode === 'hide') {
        return jsonResponse({ error: 'NSFW content is hidden by your profile settings.', nsfwFiltered: true }, 403, request);
      }
    }
    if (request.method === 'POST') {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO forum_topic_subscriptions (space_uri, topic_uri, did, created_at)
         VALUES (?, ?, ?, ?)`,
      ).bind(fSpace, topicUri, session.did, new Date().toISOString()).run();
      return jsonResponse({ ok: true, watching: true }, 200, request);
    }
    await env.DB.prepare(
      'DELETE FROM forum_topic_subscriptions WHERE space_uri = ? AND topic_uri = ? AND did = ?',
    ).bind(fSpace, topicUri, session.did).run();
    return jsonResponse({ ok: true, watching: false }, 200, request);
  }

  // ── GET /api/forum/notifications & POST /api/forum/notifications/read & POST /api/forum/mark-read ──
  if (pathname === '/api/forum/notifications' && request.method === 'GET') {
    const viewerPrefs = await getViewerPrefs(env, session.did);
    const hideNsfw = viewerPrefs.nsfwMode === 'hide';
    const warnNsfw = viewerPrefs.nsfwMode === 'warn';
    const nsfwClause = hideNsfw ? ' AND COALESCE(b.nsfw, 0) = 0 AND COALESCE(pb.nsfw, 0) = 0' : '';

    const rows = (await env.DB.prepare(
      `SELECT n.*,
              COALESCE(b.title, n.board_slug) AS board_title,
              CASE WHEN COALESCE(b.nsfw, 0) = 1 OR COALESCE(pb.nsfw, 0) = 1 THEN 1 ELSE 0 END AS is_nsfw
       FROM forum_notifications n
       LEFT JOIN forum_boards b ON b.slug = n.board_slug AND b.space_uri = n.space_uri
       LEFT JOIN forum_boards pb ON pb.slug = b.parent_slug AND pb.space_uri = n.space_uri
       WHERE n.space_uri = ? AND n.recipient_did = ?${nsfwClause}
       ORDER BY (n.read_at IS NULL) DESC, n.created_at DESC
       LIMIT 50`,
    ).bind(fSpace, session.did).all()).results || [];

    const notifications = rows.map(r => {
      const parsedTopic = parseSpaceRecordUri(r.topic_uri);
      const nsfw = Boolean(r.is_nsfw);
      return {
        id: Number(r.id),
        kind: r.kind,
        actorDid: r.actor_did,
        actorHandle: r.actor_handle,
        topicUri: r.topic_uri,
        topicAuthorDid: parsedTopic?.authorDid || null,
        topicRkey: parsedTopic?.rkey || null,
        topicTitle: warnNsfw && nsfw ? `[18+] ${r.topic_title}` : r.topic_title,
        boardSlug: r.board_slug,
        boardTitle: r.board_title,
        postUri: r.post_uri || '',
        postRkey: r.post_rkey || '',
        excerpt: warnNsfw && nsfw ? '18+ content (open thread to view)' : r.excerpt,
        nsfw,
        createdAt: r.created_at,
        readAt: r.read_at || null,
      };
    });

    const tVis = isAdmin ? 't.deleted = 0' : 't.deleted = 0 AND t.hidden = 0';
    const watchedRows = (await env.DB.prepare(
      `SELECT t.uri, t.board_slug, t.author_did, t.rkey, t.title, t.last_post_at, t.last_post_author_handle, t.reply_count,
              COALESCE(b.title, t.board_slug) AS board_title,
              CASE WHEN COALESCE(b.nsfw, 0) = 1 OR COALESCE(pb.nsfw, 0) = 1 THEN 1 ELSE 0 END AS is_nsfw,
              CASE WHEN tr.last_read_at IS NULL OR t.last_post_at > tr.last_read_at THEN 1 ELSE 0 END AS is_unread
       FROM forum_topic_subscriptions s
       INNER JOIN forum_topics t ON t.uri = s.topic_uri AND t.space_uri = s.space_uri
       LEFT JOIN forum_boards b ON b.slug = t.board_slug AND b.space_uri = t.space_uri
       LEFT JOIN forum_boards pb ON pb.slug = b.parent_slug AND pb.space_uri = t.space_uri
       LEFT JOIN forum_topic_reads tr ON tr.space_uri = t.space_uri AND tr.topic_uri = t.uri AND tr.did = s.did
       WHERE s.space_uri = ? AND s.did = ? AND ${tVis}${nsfwClause}
       ORDER BY t.last_post_at DESC
       LIMIT 50`,
    ).bind(fSpace, session.did).all()).results || [];

    const watchedTopics = watchedRows.map(w => {
      const nsfw = Boolean(w.is_nsfw);
      return {
        uri: w.uri,
        boardSlug: w.board_slug,
        boardTitle: w.board_title,
        authorDid: w.author_did,
        rkey: w.rkey,
        title: warnNsfw && nsfw ? `[18+] ${w.title}` : w.title,
        replyCount: Number(w.reply_count || 0),
        lastPostAt: w.last_post_at,
        lastPostAuthorHandle: w.last_post_author_handle || '',
        nsfw,
        unread: Boolean(w.is_unread),
      };
    });

    const unreadCount = await countUnreadNotifications(env, fSpace, session.did, viewerPrefs.nsfwMode);
    return jsonResponse({ notifications, unreadCount, watchedTopics }, 200, request);
  }

  if (pathname === '/api/forum/notifications/read' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const nowIso = new Date().toISOString();
    if (body?.id != null) {
      const id = Number(body.id);
      if (!Number.isInteger(id) || id <= 0) {
        return jsonResponse({ error: 'Valid notification id required' }, 400, request);
      }
      await env.DB.prepare(
        'UPDATE forum_notifications SET read_at = ? WHERE id = ? AND space_uri = ? AND recipient_did = ? AND read_at IS NULL',
      ).bind(nowIso, id, fSpace, session.did).run();
    } else if (typeof body?.topicUri === 'string' && body.topicUri.trim()) {
      await env.DB.prepare(
        'UPDATE forum_notifications SET read_at = ? WHERE space_uri = ? AND recipient_did = ? AND topic_uri = ? AND read_at IS NULL',
      ).bind(nowIso, fSpace, session.did, body.topicUri.trim()).run();
    } else if (body?.all === true) {
      await env.DB.prepare(
        'UPDATE forum_notifications SET read_at = ? WHERE space_uri = ? AND recipient_did = ? AND read_at IS NULL',
      ).bind(nowIso, fSpace, session.did).run();
    } else {
      return jsonResponse({ error: 'Specify id, topicUri, or all: true' }, 400, request);
    }
    const viewerPrefs = await getViewerPrefs(env, session.did);
    const unreadNotifications = await countUnreadNotifications(env, fSpace, session.did, viewerPrefs.nsfwMode);
    return jsonResponse({ ok: true, unreadNotifications }, 200, request);
  }

  if (pathname === '/api/forum/mark-read' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const boardSlug = typeof body?.boardSlug === 'string' ? body.boardSlug.trim().toLowerCase() : '';
    const nowIso = new Date().toISOString();
    const tVis = isAdmin ? 'deleted = 0' : 'deleted = 0 AND hidden = 0';
    if (boardSlug) {
      await env.DB.prepare(
        `INSERT INTO forum_topic_reads (space_uri, topic_uri, did, last_read_at)
         SELECT space_uri, uri, ?, ? FROM forum_topics
         WHERE space_uri = ? AND board_slug = ? AND ${tVis}
         ON CONFLICT(space_uri, topic_uri, did) DO UPDATE SET last_read_at = excluded.last_read_at`,
      ).bind(session.did, nowIso, fSpace, boardSlug).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO forum_topic_reads (space_uri, topic_uri, did, last_read_at)
         SELECT space_uri, uri, ?, ? FROM forum_topics
         WHERE space_uri = ? AND ${tVis}
         ON CONFLICT(space_uri, topic_uri, did) DO UPDATE SET last_read_at = excluded.last_read_at`,
      ).bind(session.did, nowIso, fSpace).run();
    }
    return jsonResponse({ ok: true }, 200, request);
  }

  // ── GET/PUT/DELETE /api/forum/topics/:authorDid/:rkey ──
  const topicItemMatch = pathname.match(/^\/api\/forum\/topics\/([^/]+)\/([^/]+)$/);
  if (topicItemMatch) {
    const authorDid = decodeURIComponent(topicItemMatch[1]);
    const rkey = decodeURIComponent(topicItemMatch[2]);
    if (!isValidDid(authorDid) || !rkey || rkey === '.' || rkey === '..') {
      return jsonResponse({ error: 'Invalid topic identifier' }, 400, request);
    }
    const topicUri = makeSpaceRecordUri(fSpace, authorDid, COLLECTIONS.FORUM_TOPIC, rkey);

    if (request.method === 'GET') {
      const topicRow = await env.DB.prepare(
        `SELECT t.*, fp.display_name, fp.pronouns, fp.is_bot, fp.bot_label, fp.title AS profile_title, fp.signature, fp.location, fp.avatar_mime, fp.updated_at AS profile_updated_at, fp.post_count, fp.joined_at, sm.role AS member_role
         FROM forum_topics t
         LEFT JOIN forum_profiles fp ON fp.did = t.author_did
         LEFT JOIN space_members sm ON sm.space_uri = t.space_uri AND sm.did = t.author_did
         WHERE t.uri = ? AND t.space_uri = ?`,
      ).bind(topicUri, fSpace).first();
      if (!topicRow || topicRow.deleted === 1 || (!isAdmin && topicRow.hidden === 1)) {
        return jsonResponse({ error: 'Topic not found' }, 404, request);
      }
      const viewerPrefs = await getViewerPrefs(env, session.did);
      const board = await env.DB.prepare('SELECT * FROM forum_boards WHERE slug = ?').bind(topicRow.board_slug).first();
      const parentBoard = board?.parent_slug
        ? await env.DB.prepare('SELECT slug, title, nsfw FROM forum_boards WHERE slug = ? AND space_uri = ?').bind(board.parent_slug, fSpace).first()
        : null;
      const effectiveNsfw = Boolean(Number(board?.nsfw) === 1 || Number(parentBoard?.nsfw) === 1);
      if (effectiveNsfw && viewerPrefs.nsfwMode === 'hide') {
        return jsonResponse({
          error: 'NSFW content is hidden by your profile settings.',
          nsfwFiltered: true,
          boardTitle: board?.title || topicRow.board_slug,
        }, 403, request);
      }

      const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
      const offset = (page - 1) * PAGE_SIZE;
      const postVis = isAdmin ? 'p.deleted = 0' : 'p.deleted = 0 AND p.hidden = 0';

      const totalRow = await env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM forum_posts p WHERE p.topic_uri = ? AND ${postVis}`,
      ).bind(topicUri).first();
      const totalPosts = Number(totalRow?.cnt || 0);
      const totalPages = Math.max(1, Math.ceil(Math.max(1, totalPosts) / PAGE_SIZE));

      const postsRaw = (await env.DB.prepare(
        `SELECT p.*, fp.display_name, fp.pronouns, fp.is_bot, fp.bot_label, fp.title AS profile_title, fp.signature, fp.location, fp.avatar_mime, fp.updated_at AS profile_updated_at, fp.post_count, fp.joined_at, sm.role AS member_role
         FROM forum_posts p
         LEFT JOIN forum_profiles fp ON fp.did = p.author_did
         LEFT JOIN space_members sm ON sm.space_uri = p.space_uri AND sm.did = p.author_did
         WHERE p.topic_uri = ? AND ${postVis}
         ORDER BY p.created_at ASC
         LIMIT ? OFFSET ?`,
      ).bind(topicUri, PAGE_SIZE, offset).all()).results || [];

      const boardsRaw = (await env.DB.prepare(
        'SELECT slug, title, category, parent_slug, nsfw FROM forum_boards WHERE space_uri = ? ORDER BY sort_order ASC, title ASC',
      ).bind(fSpace).all()).results || [];
      const nsfwParentSlugs = new Set(boardsRaw.filter(b => Number(b.nsfw) === 1).map(b => b.slug));
      const boards = boardsRaw.map(b => ({
        slug: b.slug,
        title: b.title,
        category: b.category,
        parentSlug: b.parent_slug || null,
        nsfw: Boolean(Number(b.nsfw) === 1 || (b.parent_slug && nsfwParentSlugs.has(b.parent_slug))),
      }));

      const nowIso = new Date().toISOString();
      const readTs = nowIso >= (topicRow.last_post_at || '') ? nowIso : topicRow.last_post_at;
      await env.DB.prepare(
        `INSERT INTO forum_topic_reads (space_uri, topic_uri, did, last_read_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(space_uri, topic_uri, did) DO UPDATE SET
           last_read_at = CASE WHEN excluded.last_read_at > forum_topic_reads.last_read_at THEN excluded.last_read_at ELSE forum_topic_reads.last_read_at END`,
      ).bind(fSpace, topicUri, session.did, readTs).run();
      await env.DB.prepare(
        'UPDATE forum_notifications SET read_at = ? WHERE space_uri = ? AND recipient_did = ? AND topic_uri = ? AND read_at IS NULL',
      ).bind(nowIso, fSpace, session.did, topicUri).run();
      const watchRow = await env.DB.prepare(
        'SELECT 1 AS ok FROM forum_topic_subscriptions WHERE space_uri = ? AND topic_uri = ? AND did = ?',
      ).bind(fSpace, topicUri, session.did).first();
      const unreadNotifications = await countUnreadNotifications(env, fSpace, session.did, viewerPrefs.nsfwMode);

      return jsonResponse({
        board: board ? { ...formatBoardRow(board), nsfw: effectiveNsfw } : null,
        parentBoard: parentBoard ? { slug: parentBoard.slug, title: parentBoard.title, nsfw: Boolean(parentBoard.nsfw) } : null,
        topic: { ...formatTopicRow(topicRow), unread: false, watching: Boolean(watchRow?.ok) },
        posts: postsRaw.map(formatPostRow),
        boards,
        watching: Boolean(watchRow?.ok),
        unreadNotifications,
        page,
        totalPages,
        totalPosts,
      }, 200, request);
    }

    if (request.method === 'PUT') {
      const existing = await env.DB.prepare('SELECT * FROM forum_topics WHERE uri = ? AND deleted = 0').bind(topicUri).first();
      if (!existing) return jsonResponse({ error: 'Topic not found' }, 404, request);
      if (existing.author_did !== session.did) return jsonResponse({ error: 'Only the author can edit this topic' }, 403, request);
      if (!hasSpaceScope(session, FORUM_SPACE_TYPE)) {
        return jsonResponse({ error: 'Forum Space permissions required', needsReauth: true }, 403, request);
      }
      const body = await request.json().catch(() => null);
      const title = typeof body?.title === 'string' ? body.title.trim() : '';
      const text = typeof body?.body === 'string' ? body.body.trim() : '';
      if (!title || title.length > 200 || !text || text.length > 40000) {
        return jsonResponse({ error: 'Valid title (1–200) and body (1–40000) required' }, 400, request);
      }
      const nowIso = new Date().toISOString();
      const record = {
        $type: COLLECTIONS.FORUM_TOPIC,
        boardSlug: existing.board_slug,
        title,
        body: text,
        createdAt: existing.created_at,
        updatedAt: nowIso,
      };
      try {
        await spacePutRecord(dpop, session.pds, {
          space: fSpace,
          repo: session.did,
          collection: COLLECTIONS.FORUM_TOPIC,
          rkey,
          record,
        });
        await projectRecordToDb(env, fSpace, session.did, session.handle, COLLECTIONS.FORUM_TOPIC, rkey, record);
        return jsonResponse({ ok: true, uri: topicUri }, 200, request);
      } catch (err) {
        return jsonResponse({ error: err.message }, err.status || 502, request);
      }
    }

    if (request.method === 'DELETE') {
      const existing = await env.DB.prepare('SELECT * FROM forum_topics WHERE uri = ? AND deleted = 0').bind(topicUri).first();
      if (!existing) return jsonResponse({ error: 'Topic not found' }, 404, request);
      if (existing.author_did !== session.did) return jsonResponse({ error: 'Only the author can delete this topic' }, 403, request);
      try {
        await spaceDeleteRecord(dpop, session.pds, {
          space: fSpace,
          repo: session.did,
          collection: COLLECTIONS.FORUM_TOPIC,
          rkey,
        });
        await deleteProjectedRecord(env, fSpace, session.did, COLLECTIONS.FORUM_TOPIC, rkey);
        return jsonResponse({ deleted: true }, 200, request);
      } catch (err) {
        return jsonResponse({ error: err.message }, err.status || 502, request);
      }
    }
  }

  // ── POST /api/forum/topics ──
  if (pathname === '/api/forum/topics' && request.method === 'POST') {
    if (!hasSpaceScope(session, FORUM_SPACE_TYPE)) {
      return jsonResponse({ error: 'Forum Space permissions required', needsReauth: true }, 403, request);
    }
    const body = await request.json().catch(() => null);
    const boardSlug = String(body?.boardSlug || '').trim().toLowerCase();
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const text = typeof body?.body === 'string' ? body.body.trim() : '';
    if (!boardSlug || !title || title.length > 200 || !text || text.length > 40000) {
      return jsonResponse({ error: 'Valid boardSlug, title (1–200), and body (1–40000) required' }, 400, request);
    }
    const board = await env.DB.prepare('SELECT * FROM forum_boards WHERE slug = ? AND space_uri = ?').bind(boardSlug, fSpace).first();
    if (!board) return jsonResponse({ error: 'Board not found' }, 404, request);
    if (board.locked === 1 && !isAdmin) return jsonResponse({ error: 'This board is locked.' }, 403, request);
    if (await isBoardEffectivelyNsfw(env, fSpace, board)) {
      const viewerPrefs = await getViewerPrefs(env, session.did);
      if (viewerPrefs.nsfwMode === 'hide') {
        return jsonResponse({ error: 'Enable NSFW content in Member Settings to post in NSFW boards.', nsfwFiltered: true }, 403, request);
      }
    }

    const nowIso = new Date().toISOString();
    const record = { $type: COLLECTIONS.FORUM_TOPIC, boardSlug, title, body: text, createdAt: nowIso };
    try {
      const res = await spaceCreateRecord(dpop, session.pds, {
        space: fSpace,
        repo: session.did,
        collection: COLLECTIONS.FORUM_TOPIC,
        record,
      });
      const rkey = await resolveRecordRkey(res, 'top');
      await projectRecordToDb(env, fSpace, session.did, session.handle, COLLECTIONS.FORUM_TOPIC, rkey, record);
      const uri = makeSpaceRecordUri(fSpace, session.did, COLLECTIONS.FORUM_TOPIC, rkey);
      return jsonResponse({ uri, rkey, cid: res.cid || null }, 201, request);
    } catch (err) {
      return jsonResponse({ error: err.message }, err.status || 502, request);
    }
  }

  // ── POST /api/forum/posts ──
  if (pathname === '/api/forum/posts' && request.method === 'POST') {
    if (!hasSpaceScope(session, FORUM_SPACE_TYPE)) {
      return jsonResponse({ error: 'Forum Space permissions required', needsReauth: true }, 403, request);
    }
    const body = await request.json().catch(() => null);
    const topicUri = String(body?.topicUri || '').trim();
    const text = typeof body?.body === 'string' ? body.body.trim() : '';
    const quoteUri = body?.quoteUri ? String(body.quoteUri).trim() : undefined;
    if (!topicUri || !text || text.length > 40000) {
      return jsonResponse({ error: 'Valid topicUri and body (1–40000) required' }, 400, request);
    }
    const topic = await env.DB.prepare('SELECT * FROM forum_topics WHERE uri = ? AND space_uri = ? AND deleted = 0')
      .bind(topicUri, fSpace).first();
    if (!topic) return jsonResponse({ error: 'Topic not found' }, 404, request);
    const board = await env.DB.prepare('SELECT * FROM forum_boards WHERE slug = ?').bind(topic.board_slug).first();
    if ((topic.locked === 1 || board?.locked === 1) && !isAdmin) {
      return jsonResponse({ error: 'This topic is locked.' }, 403, request);
    }
    if (await isBoardEffectivelyNsfw(env, fSpace, board)) {
      const viewerPrefs = await getViewerPrefs(env, session.did);
      if (viewerPrefs.nsfwMode === 'hide') {
        return jsonResponse({ error: 'Enable NSFW content in Member Settings to post in NSFW boards.', nsfwFiltered: true }, 403, request);
      }
    }
    if (quoteUri && !parseSpaceRecordUri(quoteUri)) {
      return jsonResponse({ error: 'Invalid quoteUri' }, 400, request);
    }

    const nowIso = new Date().toISOString();
    const record = {
      $type: COLLECTIONS.FORUM_POST,
      topicUri,
      boardSlug: topic.board_slug,
      body: text,
      createdAt: nowIso,
      ...(quoteUri ? { quoteUri } : {}),
    };
    try {
      const res = await spaceCreateRecord(dpop, session.pds, {
        space: fSpace,
        repo: session.did,
        collection: COLLECTIONS.FORUM_POST,
        record,
      });
      const rkey = await resolveRecordRkey(res, 'pst');
      await projectRecordToDb(env, fSpace, session.did, session.handle, COLLECTIONS.FORUM_POST, rkey, record);
      const uri = makeSpaceRecordUri(fSpace, session.did, COLLECTIONS.FORUM_POST, rkey);
      return jsonResponse({ uri, rkey, cid: res.cid || null }, 201, request);
    } catch (err) {
      return jsonResponse({ error: err.message }, err.status || 502, request);
    }
  }

  // ── PUT/DELETE /api/forum/posts/:authorDid/:rkey ──
  const postItemMatch = pathname.match(/^\/api\/forum\/posts\/([^/]+)\/([^/]+)$/);
  if (postItemMatch) {
    const authorDid = decodeURIComponent(postItemMatch[1]);
    const rkey = decodeURIComponent(postItemMatch[2]);
    if (!isValidDid(authorDid) || !rkey || rkey === '.' || rkey === '..') {
      return jsonResponse({ error: 'Invalid post identifier' }, 400, request);
    }
    const postUri = makeSpaceRecordUri(fSpace, authorDid, COLLECTIONS.FORUM_POST, rkey);
    const existing = await env.DB.prepare('SELECT * FROM forum_posts WHERE uri = ? AND deleted = 0').bind(postUri).first();
    if (!existing) return jsonResponse({ error: 'Post not found' }, 404, request);
    if (existing.author_did !== session.did) return jsonResponse({ error: 'Only the author can modify this post' }, 403, request);

    if (request.method === 'PUT') {
      const body = await request.json().catch(() => null);
      const text = typeof body?.body === 'string' ? body.body.trim() : '';
      if (!text || text.length > 40000) return jsonResponse({ error: 'Valid body (1–40000) required' }, 400, request);
      const nowIso = new Date().toISOString();
      const record = {
        $type: COLLECTIONS.FORUM_POST,
        topicUri: existing.topic_uri,
        boardSlug: existing.board_slug,
        body: text,
        createdAt: existing.created_at,
        updatedAt: nowIso,
        ...(existing.quote_uri ? { quoteUri: existing.quote_uri } : {}),
      };
      try {
        await spacePutRecord(dpop, session.pds, {
          space: fSpace,
          repo: session.did,
          collection: COLLECTIONS.FORUM_POST,
          rkey,
          record,
        });
        await projectRecordToDb(env, fSpace, session.did, session.handle, COLLECTIONS.FORUM_POST, rkey, record);
        return jsonResponse({ ok: true, uri: postUri }, 200, request);
      } catch (err) {
        return jsonResponse({ error: err.message }, err.status || 502, request);
      }
    }

    if (request.method === 'DELETE') {
      try {
        await spaceDeleteRecord(dpop, session.pds, {
          space: fSpace,
          repo: session.did,
          collection: COLLECTIONS.FORUM_POST,
          rkey,
        });
        await deleteProjectedRecord(env, fSpace, session.did, COLLECTIONS.FORUM_POST, rkey);
        return jsonResponse({ deleted: true }, 200, request);
      } catch (err) {
        return jsonResponse({ error: err.message }, err.status || 502, request);
      }
    }
  }

  // ── GET /api/forum/members ──
  if (pathname === '/api/forum/members' && request.method === 'GET') {
    const members = (await env.DB.prepare(
      `SELECT
         sm.did,
         COALESCE(NULLIF(sm.handle, ''), fp.handle, sm.did) AS handle,
         sm.role,
         sm.can_write,
         sm.pds_sync_pending,
         sm.updated_at,
         fp.display_name,
         fp.pronouns,
         fp.is_bot,
         fp.bot_label,
         fp.title,
         fp.location,
         fp.avatar_mime,
         fp.updated_at AS profile_updated_at,
         COALESCE(fp.post_count, 0) AS post_count,
         COALESCE(fp.joined_at, sm.updated_at) AS joined_at
       FROM space_members sm
       LEFT JOIN forum_profiles fp ON fp.did = sm.did
       WHERE sm.space_uri = ? AND sm.can_read = 1
       ORDER BY
         CASE sm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END ASC,
         post_count DESC,
         handle ASC`,
    ).bind(fSpace).all()).results || [];

    return jsonResponse({
      members: members.map(m => ({
        did: m.did,
        handle: m.handle,
        role: m.role,
        can_write: m.can_write,
        pds_sync_pending: m.pds_sync_pending,
        updated_at: m.updated_at,
        display_name: m.display_name,
        pronouns: m.pronouns || '',
        is_bot: Boolean(m.is_bot),
        bot_label: m.is_bot ? (m.bot_label || '') : '',
        title: m.title,
        location: m.location,
        avatarUrl: buildAvatarUrl(m.did, m.avatar_mime, m.profile_updated_at),
        post_count: m.post_count,
        joined_at: m.joined_at,
      })),
    }, 200, request);
  }

  // ── GET /api/forum/profile/bsky-avatar (fetch viewer's public Bluesky PFP bytes for client crop) ──
  if (pathname === '/api/forum/profile/bsky-avatar' && request.method === 'GET') {
    try {
      const profRes = await fetch(`${BSKY_PUBLIC}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(session.did)}`);
      if (!profRes.ok) return jsonResponse({ error: 'No Bluesky profile found' }, 404, request);
      const prof = await profRes.json();
      if (!prof?.avatar) return jsonResponse({ error: 'No Bluesky profile picture set on your account' }, 404, request);
      const avatarUrl = new URL(oauthUrl(prof.avatar));
      const host = avatarUrl.hostname.toLowerCase();
      if (host !== 'cdn.bsky.app' && !host.endsWith('.bsky.app') && !host.endsWith('.bsky.network')) {
        return jsonResponse({ error: 'Unsupported Bluesky avatar CDN host' }, 400, request);
      }
      const imgRes = await fetch(avatarUrl.toString(), { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
      if (!imgRes.ok) return jsonResponse({ error: 'Unable to fetch Bluesky avatar' }, 502, request);
      const buf = await imgRes.arrayBuffer();
      if (buf.byteLength > 2_000_000) return jsonResponse({ error: 'Bluesky avatar too large' }, 413, request);
      const bytes = new Uint8Array(buf);
      const mime = detectRasterMime(bytes);
      if (!mime) return jsonResponse({ error: 'Unsupported avatar image format' }, 400, request);
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch (err) {
      return jsonResponse({ error: err.message || 'Unable to fetch Bluesky avatar' }, 502, request);
    }
  }

  // ── GET/PUT /api/forum/profile ──
  if (pathname === '/api/forum/profile') {
    if (request.method === 'GET') {
      const profile = await env.DB.prepare('SELECT * FROM forum_profiles WHERE did = ?').bind(session.did).first();
      return jsonResponse({
        did: session.did,
        handle: session.handle,
        role,
        displayName: profile?.display_name || '',
        pronouns: profile?.pronouns || '',
        isBot: Boolean(profile?.is_bot),
        botLabel: profile?.is_bot ? (profile?.bot_label || '') : '',
        title: profile?.title || '',
        signature: profile?.signature || '',
        location: profile?.location || '',
        avatarUrl: buildAvatarUrl(session.did, profile?.avatar_mime, profile?.updated_at),
        prefs: parseProfilePrefs(profile?.prefs_json),
        postCount: Number(profile?.post_count || 0),
        joinedAt: profile?.joined_at || new Date().toISOString(),
      }, 200, request);
    }

    if (request.method === 'PUT') {
      if (!hasSpaceScope(session, FORUM_SPACE_TYPE)) {
        return jsonResponse({ error: 'Forum Space permissions required', needsReauth: true }, 403, request);
      }
      const body = await request.json().catch(() => null);
      const existing = await env.DB.prepare(
        'SELECT pronouns, is_bot, bot_label, avatar_data, avatar_mime, prefs_json FROM forum_profiles WHERE did = ? AND space_uri = ?',
      ).bind(session.did, fSpace).first();

      const displayName = String(body?.displayName || '').trim().slice(0, 80);
      const pronouns = body?.pronouns !== undefined
        ? String(body.pronouns || '').trim().slice(0, 48)
        : (existing?.pronouns || '');
      const isBot = body?.isBot !== undefined ? Boolean(body.isBot) : Boolean(existing?.is_bot);
      const rawBotLabel = body?.botLabel !== undefined
        ? String(body.botLabel || '').trim().slice(0, 48)
        : (existing?.bot_label || '');
      const botLabel = isBot ? rawBotLabel : '';
      const title = String(body?.title || '').trim().slice(0, 80);
      const signature = String(body?.signature || '').trim().slice(0, 1000);
      const location = String(body?.location || '').trim().slice(0, 80);

      let avatarData = existing?.avatar_data || null;
      let avatarMime = existing?.avatar_mime || null;
      if (body?.clearAvatar === true) {
        avatarData = null;
        avatarMime = null;
      } else if (body?.avatarData !== undefined) {
        try {
          const valid = validateAvatarPayload(body.avatarData, body.avatarMime);
          avatarData = valid.avatarData;
          avatarMime = valid.avatarMime;
        } catch (err) {
          return jsonResponse({ error: err.message }, 400, request);
        }
      }

      const prefs = body?.prefs !== undefined
        ? sanitizeForumPrefs(body.prefs)
        : parseProfilePrefs(existing?.prefs_json);

      const nowIso = new Date().toISOString();
      const record = {
        $type: COLLECTIONS.FORUM_PROFILE,
        displayName,
        pronouns,
        isBot,
        botLabel,
        title,
        signature,
        location,
        ...(avatarData && avatarMime ? { avatarData, avatarMime } : {}),
        prefs,
        updatedAt: nowIso,
      };
      try {
        await spacePutRecord(dpop, session.pds, {
          space: fSpace,
          repo: session.did,
          collection: COLLECTIONS.FORUM_PROFILE,
          rkey: 'self',
          record,
        });
        await projectRecordToDb(env, fSpace, session.did, session.handle, COLLECTIONS.FORUM_PROFILE, 'self', record);
        return jsonResponse({
          ok: true,
          displayName,
          pronouns,
          isBot,
          botLabel,
          title,
          signature,
          location,
          avatarUrl: buildAvatarUrl(session.did, avatarMime, nowIso),
          prefs,
        }, 200, request);
      } catch (err) {
        return jsonResponse({ error: err.message }, err.status || 502, request);
      }
    }
  }

  // ── GET /api/forum/search?q=... ──
  if (pathname === '/api/forum/search' && request.method === 'GET') {
    const raw = String(url.searchParams.get('q') || '').trim();
    if (raw.length < 2 || raw.length > 100) {
      return jsonResponse({ error: 'Search query must be 2–100 characters' }, 400, request);
    }
    const viewerPrefs = await getViewerPrefs(env, session.did);
    const hideNsfw = viewerPrefs.nsfwMode === 'hide';
    const warnNsfw = viewerPrefs.nsfwMode === 'warn';
    const nsfwClause = hideNsfw ? ' AND COALESCE(b.nsfw, 0) = 0 AND COALESCE(pb.nsfw, 0) = 0' : '';

    const pattern = `%${escapeLike(raw)}%`;
    const tVis = isAdmin ? 't.deleted = 0' : 't.deleted = 0 AND t.hidden = 0';
    const postVis = isAdmin
      ? 'p.deleted = 0 AND t.deleted = 0'
      : 'p.deleted = 0 AND p.hidden = 0 AND t.deleted = 0 AND t.hidden = 0';

    const topicRows = (await env.DB.prepare(
      `SELECT t.uri, t.board_slug, t.author_did, t.author_handle, t.rkey, t.title, t.body, t.created_at,
              CASE WHEN COALESCE(b.nsfw, 0) = 1 OR COALESCE(pb.nsfw, 0) = 1 THEN 1 ELSE 0 END AS is_nsfw
       FROM forum_topics t
       LEFT JOIN forum_boards b ON b.slug = t.board_slug
       LEFT JOIN forum_boards pb ON pb.slug = b.parent_slug
       WHERE t.space_uri = ? AND ${tVis}${nsfwClause} AND (t.title LIKE ? ESCAPE '\\' OR t.body LIKE ? ESCAPE '\\')
       ORDER BY t.last_post_at DESC LIMIT 25`,
    ).bind(fSpace, pattern, pattern).all()).results || [];

    const postRows = (await env.DB.prepare(
      `SELECT p.uri, p.topic_uri, p.board_slug, p.author_did, p.author_handle, p.body, p.created_at, t.title AS topic_title,
              CASE WHEN COALESCE(b.nsfw, 0) = 1 OR COALESCE(pb.nsfw, 0) = 1 THEN 1 ELSE 0 END AS is_nsfw
       FROM forum_posts p
       INNER JOIN forum_topics t ON t.uri = p.topic_uri
       LEFT JOIN forum_boards b ON b.slug = t.board_slug
       LEFT JOIN forum_boards pb ON pb.slug = b.parent_slug
       WHERE p.space_uri = ? AND ${postVis}${nsfwClause} AND (p.body LIKE ? ESCAPE '\\')
       ORDER BY p.created_at DESC LIMIT 25`,
    ).bind(fSpace, pattern).all()).results || [];

    const topicHits = topicRows.map(t => {
      const nsfw = Boolean(t.is_nsfw);
      return {
        uri: t.uri,
        board_slug: t.board_slug,
        author_did: t.author_did,
        author_handle: t.author_handle,
        rkey: t.rkey,
        title: warnNsfw && nsfw ? `[18+] ${t.title}` : t.title,
        body: warnNsfw && nsfw ? '18+ content hidden until opened' : redactTagsForSearchSnippet(t.body, viewerPrefs.nsfwMode),
        created_at: t.created_at,
        nsfw,
      };
    });

    const postHits = postRows.map(p => {
      const nsfw = Boolean(p.is_nsfw);
      return {
        uri: p.uri,
        topic_uri: p.topic_uri,
        board_slug: p.board_slug,
        author_did: p.author_did,
        author_handle: p.author_handle,
        body: warnNsfw && nsfw ? '18+ reply hidden until opened' : redactTagsForSearchSnippet(p.body, viewerPrefs.nsfwMode),
        created_at: p.created_at,
        topic_title: warnNsfw && nsfw ? `[18+] ${p.topic_title}` : p.topic_title,
        nsfw,
      };
    });

    return jsonResponse({ query: raw, topics: topicHits, posts: postHits }, 200, request);
  }

  // ── Moderation & Admin Routes (Owner + Delegated Admins) ──

  if (pathname === '/api/forum/admin/boards' && request.method === 'POST') {
    if (!isAdmin) return jsonResponse({ error: 'Admin access required' }, 403, request);
    const body = await request.json().catch(() => null);
    const slug = String(body?.slug || '').trim().toLowerCase();
    const rawParent = typeof body?.parentSlug === 'string' ? body.parentSlug.trim().toLowerCase() : '';
    const category = String(body?.category || 'GENERAL').trim().slice(0, 80);
    const title = String(body?.title || '').trim().slice(0, 120);
    const description = String(body?.description || '').trim().slice(0, 400);
    const sortOrder = Number.isFinite(Number(body?.sortOrder)) ? Math.max(0, Math.floor(Number(body.sortOrder))) : 50;
    const locked = Boolean(body?.locked);
    const nsfw = Boolean(body?.nsfw);
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug) || !title) {
      return jsonResponse({ error: 'Valid slug (a-z, 0-9, -) and title required' }, 400, request);
    }
    const existing = await env.DB.prepare('SELECT slug FROM forum_boards WHERE slug = ?').bind(slug).first();
    if (existing) return jsonResponse({ error: 'A board with that slug already exists' }, 409, request);

    let parentSlug = null;
    let effectiveCategory = category;
    if (rawParent) {
      const resolved = await resolveValidParentBoard(env, fSpace, slug, rawParent);
      if (resolved.error) return jsonResponse({ error: resolved.error }, 400, request);
      parentSlug = resolved.parentSlug;
      effectiveCategory = resolved.parentRow.category;
    }

    const nowIso = new Date().toISOString();
    const record = {
      $type: COLLECTIONS.FORUM_BOARD,
      slug,
      ...(parentSlug ? { parentSlug } : {}),
      category: effectiveCategory,
      title,
      description,
      sortOrder,
      locked,
      ...(nsfw ? { nsfw: true } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (hasSpaceScope(session, FORUM_SPACE_TYPE)) {
      await spacePutRecord(dpop, session.pds, {
        space: fSpace,
        repo: session.did,
        collection: COLLECTIONS.FORUM_BOARD,
        rkey: slug,
        record,
      });
    }
    await projectRecordToDb(env, fSpace, session.did, session.handle, COLLECTIONS.FORUM_BOARD, slug, record);
    return jsonResponse({ ok: true, slug, parentSlug, nsfw }, 201, request);
  }

  const boardAdminMatch = pathname.match(/^\/api\/forum\/admin\/boards\/([a-z0-9-]+)$/);
  if (boardAdminMatch) {
    if (!isAdmin) return jsonResponse({ error: 'Admin access required' }, 403, request);
    const slug = boardAdminMatch[1];
    const existing = await env.DB.prepare('SELECT * FROM forum_boards WHERE slug = ? AND space_uri = ?').bind(slug, fSpace).first();
    if (!existing) return jsonResponse({ error: 'Board not found' }, 404, request);

    if (request.method === 'PUT') {
      const body = await request.json().catch(() => null);
      let parentSlug = existing.parent_slug || null;
      let parentRow = null;
      if (body?.parentSlug !== undefined) {
        const rawParent = typeof body.parentSlug === 'string' ? body.parentSlug.trim().toLowerCase() : '';
        if (!rawParent) {
          parentSlug = null;
        } else {
          const resolved = await resolveValidParentBoard(env, fSpace, slug, rawParent);
          if (resolved.error) return jsonResponse({ error: resolved.error }, 400, request);
          const childCount = await env.DB.prepare(
            'SELECT COUNT(*) AS cnt FROM forum_boards WHERE parent_slug = ? AND space_uri = ?',
          ).bind(slug, fSpace).first();
          if (Number(childCount?.cnt || 0) > 0) {
            return jsonResponse({ error: 'A board with subforums cannot become a subforum' }, 400, request);
          }
          parentSlug = resolved.parentSlug;
          parentRow = resolved.parentRow;
        }
      }
      const category = parentRow
        ? parentRow.category
        : (body?.category !== undefined ? String(body.category).trim().slice(0, 80) : existing.category);
      const title = body?.title !== undefined ? String(body.title).trim().slice(0, 120) : existing.title;
      const description = body?.description !== undefined ? String(body.description).trim().slice(0, 400) : existing.description;
      const sortOrder = body?.sortOrder !== undefined ? Math.max(0, Math.floor(Number(body.sortOrder) || 0)) : existing.sort_order;
      const locked = body?.locked !== undefined ? Boolean(body.locked) : Boolean(existing.locked);
      const nsfw = body?.nsfw !== undefined ? Boolean(body.nsfw) : Boolean(existing.nsfw);
      if (!title) return jsonResponse({ error: 'Board title cannot be empty' }, 400, request);
      const nowIso = new Date().toISOString();
      const record = {
        $type: COLLECTIONS.FORUM_BOARD,
        slug,
        ...(parentSlug ? { parentSlug } : {}),
        category,
        title,
        description,
        sortOrder,
        locked,
        ...(nsfw ? { nsfw: true } : {}),
        createdAt: existing.created_at,
        updatedAt: nowIso,
      };
      if (hasSpaceScope(session, FORUM_SPACE_TYPE) && existing.author_did === session.did) {
        await spacePutRecord(dpop, session.pds, {
          space: fSpace,
          repo: session.did,
          collection: COLLECTIONS.FORUM_BOARD,
          rkey: slug,
          record,
        });
      }
      await env.DB.prepare(
        `UPDATE forum_boards SET parent_slug = ?, category = ?, title = ?, description = ?, sort_order = ?, locked = ?, nsfw = ?, updated_at = ?
         WHERE slug = ?`,
      ).bind(parentSlug, category, title, description, sortOrder, locked ? 1 : 0, nsfw ? 1 : 0, nowIso, slug).run();
      return jsonResponse({ ok: true, slug, parentSlug, nsfw }, 200, request);
    }

    if (request.method === 'DELETE') {
      const activeCount = await env.DB.prepare(
        'SELECT COUNT(*) AS cnt FROM forum_topics WHERE board_slug = ? AND deleted = 0',
      ).bind(slug).first();
      if (Number(activeCount?.cnt || 0) > 0 && url.searchParams.get('force') !== '1') {
        return jsonResponse({ error: 'Board contains topics. Move/delete topics or pass ?force=1.' }, 409, request);
      }
      if (hasSpaceScope(session, FORUM_SPACE_TYPE) && existing.author_did === session.did) {
        try {
          await spaceDeleteRecord(dpop, session.pds, {
            space: fSpace,
            repo: session.did,
            collection: COLLECTIONS.FORUM_BOARD,
            rkey: slug,
          });
        } catch { /* ignore if absent on PDS */ }
      }
      await env.DB.prepare('UPDATE forum_boards SET parent_slug = NULL WHERE parent_slug = ? AND space_uri = ?').bind(slug, fSpace).run();
      await env.DB.prepare('DELETE FROM forum_boards WHERE slug = ?').bind(slug).run();
      return jsonResponse({ deleted: true }, 200, request);
    }
  }

  if (pathname === '/api/forum/mod/action' && request.method === 'POST') {
    if (!isAdmin) return jsonResponse({ error: 'Admin access required' }, 403, request);
    const body = await request.json().catch(() => null);
    const action = String(body?.action || '').trim();
    const targetUri = String(body?.targetUri || '').trim();
    const targetBoardSlug = body?.targetBoardSlug ? String(body.targetBoardSlug).trim().toLowerCase() : undefined;
    const reason = body?.reason ? String(body.reason).trim().slice(0, 400) : undefined;
    const validActions = new Set(['pin', 'unpin', 'announce', 'unannounce', 'lock', 'unlock', 'move', 'hide', 'unhide']);
    if (!validActions.has(action) || !parseSpaceRecordUri(targetUri)) {
      return jsonResponse({ error: 'Valid moderation action and targetUri required' }, 400, request);
    }
    if (action === 'move') {
      if (!targetBoardSlug) return jsonResponse({ error: 'targetBoardSlug required for move' }, 400, request);
      const targetBoard = await env.DB.prepare('SELECT slug FROM forum_boards WHERE slug = ?').bind(targetBoardSlug).first();
      if (!targetBoard) return jsonResponse({ error: 'Target board not found' }, 404, request);
    }

    const nowIso = new Date().toISOString();
    const record = {
      $type: COLLECTIONS.FORUM_MOD_ACTION,
      action,
      targetUri,
      createdAt: nowIso,
      ...(targetBoardSlug ? { targetBoardSlug } : {}),
      ...(reason ? { reason } : {}),
    };

    let modRkey = `mod-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 6)}`;
    if (hasSpaceScope(session, FORUM_SPACE_TYPE)) {
      const res = await spaceCreateRecord(dpop, session.pds, {
        space: fSpace,
        repo: session.did,
        collection: COLLECTIONS.FORUM_MOD_ACTION,
        record,
      });
      modRkey = await resolveRecordRkey(res, 'mod');
      if (action === 'hide') {
        const lbl = { $type: COLLECTIONS.LABEL, uri: targetUri, val: '!takedown', cts: nowIso };
        const tdRes = await spaceCreateRecord(dpop, session.pds, {
          space: fSpace,
          repo: session.did,
          collection: COLLECTIONS.LABEL,
          record: lbl,
        });
        const tdRkey = await resolveRecordRkey(tdRes, 'td');
        await projectRecordToDb(env, fSpace, session.did, session.handle, COLLECTIONS.LABEL, tdRkey, lbl);
      } else if (action === 'unhide') {
        const labels = (await env.DB.prepare(
          "SELECT uri, author_did FROM space_labels WHERE space_uri = ? AND target_uri = ? AND val = '!takedown'",
        ).bind(fSpace, targetUri).all()).results || [];
        for (const l of labels) {
          const parsed = parseSpaceRecordUri(l.uri);
          if (parsed && l.author_did === session.did) {
            try {
              await spaceDeleteRecord(dpop, session.pds, {
                space: fSpace,
                repo: session.did,
                collection: COLLECTIONS.LABEL,
                rkey: parsed.rkey,
              });
            } catch { /* proceed */ }
          }
          await env.DB.prepare('DELETE FROM space_labels WHERE uri = ?').bind(l.uri).run();
        }
      }
    }

    await projectRecordToDb(env, fSpace, session.did, session.handle, COLLECTIONS.FORUM_MOD_ACTION, modRkey, record);
    await applyModActionEffect(env, record);
    return jsonResponse({ ok: true, action, targetUri }, 200, request);
  }

  if (pathname === '/api/forum/mod/log' && request.method === 'GET') {
    if (!isAdmin) return jsonResponse({ error: 'Admin access required' }, 403, request);
    const logs = (await env.DB.prepare(
      'SELECT * FROM forum_mod_actions WHERE space_uri = ? ORDER BY created_at DESC LIMIT 100',
    ).bind(fSpace).all()).results || [];
    return jsonResponse({ logs }, 200, request);
  }

  // ── Member management (/api/forum/admin/members) ──
  if (pathname === '/api/forum/admin/members') {
    if (!isAdmin) return jsonResponse({ error: 'Admin access required' }, 403, request);

    if (request.method === 'POST') {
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
      } else if (isValidDid(targetDid) && !targetHandle) {
        try {
          targetHandle = (await resolveDid(targetDid)).handle;
        } catch {
          targetHandle = targetDid;
        }
      }
      if (!isValidDid(targetDid)) return jsonResponse({ error: 'Valid DID or handle required' }, 400, request);

      // Admin endpoint NEVER promotes roles to owner or admin.
      const existing = await env.DB.prepare('SELECT role FROM space_members WHERE space_uri = ? AND did = ?')
        .bind(fSpace, targetDid).first();
      const nextRole = targetDid === authorityDid
        ? 'owner'
        : (existing?.role === 'admin' ? 'admin' : 'member');

      let pdsSynced = false;
      if (isOwner && hasSpaceScope(session, FORUM_SPACE_TYPE, { manage: true })) {
        await putMembers(dpop, session.pds, {
          space: fSpace,
          members: [{ did: targetDid, read: true, write: true }],
        });
        pdsSynced = true;
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
         VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?)
         ON CONFLICT(space_uri, did) DO UPDATE SET
           handle = COALESCE(excluded.handle, space_members.handle),
           can_read = 1,
           can_write = 1,
           role = excluded.role,
           pds_sync_pending = excluded.pds_sync_pending,
           updated_at = excluded.updated_at`,
      ).bind(fSpace, targetDid, targetHandle || targetDid, nextRole, session.did, pdsSynced ? 0 : 1, nowIso).run();
      await ensureProfileRow(env, fSpace, targetDid, targetHandle || targetDid);

      return jsonResponse({ ok: true, did: targetDid, handle: targetHandle || targetDid, role: nextRole, pdsSynced }, 201, request);
    }

    if (request.method === 'DELETE') {
      const body = await request.json().catch(() => null);
      const targetDid = String(body?.did || '').trim();
      if (!isValidDid(targetDid)) return jsonResponse({ error: 'Valid DID required' }, 400, request);
      if (targetDid === authorityDid) return jsonResponse({ error: 'Cannot remove the space owner.' }, 403, request);

      const existing = await env.DB.prepare('SELECT role FROM space_members WHERE space_uri = ? AND did = ?')
        .bind(fSpace, targetDid).first();
      if (!existing) return jsonResponse({ error: 'Member not found' }, 404, request);

      // STRICT HIERARCHY: Delegated Admin CANNOT remove another Admin or Owner!
      if (!isOwner && (existing.role === 'admin' || existing.role === 'owner')) {
        return jsonResponse({ error: 'Only the space owner can remove an administrator.' }, 403, request);
      }

      let pdsSynced = false;
      if (isOwner && hasSpaceScope(session, FORUM_SPACE_TYPE, { manage: true })) {
        await removeMembers(dpop, session.pds, { space: fSpace, dids: [targetDid] });
        await removeWriter(dpop, session.pds, { space: fSpace, repo: targetDid });
        pdsSynced = true;
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE space_members
         SET can_read = 0, can_write = 0, role = 'removed', granted_by = ?, pds_sync_pending = ?, updated_at = ?
         WHERE space_uri = ? AND did = ?`,
      ).bind(session.did, pdsSynced ? 0 : 1, nowIso, fSpace, targetDid).run();

      return jsonResponse({ ok: true, did: targetDid, pdsSynced }, 200, request);
    }
  }

  // ── Owner-ONLY Admin Promotion / Demotion (/api/forum/owner/admins) ──
  if (pathname === '/api/forum/owner/admins') {
    if (!isOwner) {
      return jsonResponse({ error: 'Owner access required. Delegated administrators cannot manage admin roles.' }, 403, request);
    }

    if (request.method === 'POST') {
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
      } else if (isValidDid(targetDid) && !targetHandle) {
        try {
          targetHandle = (await resolveDid(targetDid)).handle;
        } catch {
          targetHandle = targetDid;
        }
      }
      if (!isValidDid(targetDid)) return jsonResponse({ error: 'Valid DID or handle required' }, 400, request);
      if (targetDid === authorityDid) return jsonResponse({ error: 'Owner already holds full control.' }, 400, request);

      let pdsSynced = false;
      const nowIso = new Date().toISOString();
      if (hasSpaceScope(session, FORUM_SPACE_TYPE, { manage: true })) {
        await putMembers(dpop, session.pds, {
          space: fSpace,
          members: [{ did: targetDid, read: true, write: true }],
        });
        pdsSynced = true;
      }
      if (hasSpaceScope(session, FORUM_SPACE_TYPE)) {
        const roleRecord = {
          $type: COLLECTIONS.FORUM_ROLE,
          did: targetDid,
          role: 'admin',
          grantedBy: session.did,
          createdAt: nowIso,
        };
        await spacePutRecord(dpop, session.pds, {
          space: fSpace,
          repo: session.did,
          collection: COLLECTIONS.FORUM_ROLE,
          rkey: targetDid,
          record: roleRecord,
        });
      }

      await env.DB.prepare(
        `INSERT INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
         VALUES (?, ?, ?, 1, 1, 'admin', ?, ?, ?)
         ON CONFLICT(space_uri, did) DO UPDATE SET
           handle = COALESCE(excluded.handle, space_members.handle),
           can_read = 1,
           can_write = 1,
           role = 'admin',
           granted_by = excluded.granted_by,
           pds_sync_pending = excluded.pds_sync_pending,
           updated_at = excluded.updated_at`,
      ).bind(fSpace, targetDid, targetHandle || targetDid, session.did, pdsSynced ? 0 : 1, nowIso).run();
      await ensureProfileRow(env, fSpace, targetDid, targetHandle || targetDid);

      return jsonResponse({ ok: true, did: targetDid, handle: targetHandle || targetDid, role: 'admin', pdsSynced }, 200, request);
    }

    if (request.method === 'DELETE') {
      const body = await request.json().catch(() => null);
      const targetDid = String(body?.did || '').trim();
      if (!isValidDid(targetDid) || targetDid === authorityDid) {
        return jsonResponse({ error: 'Valid non-owner admin DID required' }, 400, request);
      }
      const existing = await env.DB.prepare('SELECT role FROM space_members WHERE space_uri = ? AND did = ?')
        .bind(fSpace, targetDid).first();
      if (!existing || existing.role !== 'admin') {
        return jsonResponse({ error: 'Member is not currently an admin' }, 404, request);
      }

      const nowIso = new Date().toISOString();
      if (hasSpaceScope(session, FORUM_SPACE_TYPE)) {
        try {
          await spacePutRecord(dpop, session.pds, {
            space: fSpace,
            repo: session.did,
            collection: COLLECTIONS.FORUM_ROLE,
            rkey: targetDid,
            record: {
              $type: COLLECTIONS.FORUM_ROLE,
              did: targetDid,
              role: 'member',
              grantedBy: session.did,
              createdAt: nowIso,
            },
          });
        } catch { /* ignore if absent */ }
      }
      await env.DB.prepare(
        "UPDATE space_members SET role = 'member', granted_by = ?, updated_at = ? WHERE space_uri = ? AND did = ?",
      ).bind(session.did, nowIso, fSpace, targetDid).run();

      return jsonResponse({ ok: true, did: targetDid, role: 'member' }, 200, request);
    }
  }

  return jsonResponse({ error: 'Forum endpoint not found' }, 404, request);
}
