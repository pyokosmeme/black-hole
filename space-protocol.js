/**
 * ATProto Spaces protocol primitives, RFC 9421 credential signing,
 * DID/handle resolution, webhook verification, and D1 incremental sync.
 */

import { base58btc } from './labeler.js';
import { oauthFetch, oauthJson, oauthUrl } from './oauth-security.js';

export const DEFAULT_SPACE_AUTHORITY_DID = 'did:plc:ccxl3ictrlvtrrgh5swvvg47';
export const COMMENTS_SPACE_TYPE = 'agency.lastnpcalex.comments';
export const FORUM_SPACE_TYPE = 'agency.lastnpcalex.forum';
export const DEFAULT_SKEY = 'main';
export const BSKY_PUBLIC = 'https://public.api.bsky.app';

export const COLLECTIONS = {
  COMMENT: 'agency.lastnpcalex.comment',
  LIKE: 'agency.lastnpcalex.like',
  LABEL: 'com.atproto.label.record',
  MEMBER: 'com.atproto.memberspace.member',
  FORUM_BOARD: 'agency.lastnpcalex.forum.board',
  FORUM_TOPIC: 'agency.lastnpcalex.forum.topic',
  FORUM_POST: 'agency.lastnpcalex.forum.post',
  FORUM_PROFILE: 'agency.lastnpcalex.forum.profile',
  FORUM_MOD_ACTION: 'agency.lastnpcalex.forum.modAction',
  FORUM_ROLE: 'agency.lastnpcalex.forum.role',
};

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const P256_P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const P256_A = P256_P - 3n;
const P256_B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;

const didCache = new Map();

export function getAuthorityDid(env) {
  return String(env?.SPACE_AUTHORITY_DID || DEFAULT_SPACE_AUTHORITY_DID).trim();
}

export function commentsSpaceUri(env) {
  return `at:space/${getAuthorityDid(env)}/${COMMENTS_SPACE_TYPE}/${DEFAULT_SKEY}`;
}

export function forumSpaceUri(env) {
  return `at:space/${getAuthorityDid(env)}/${FORUM_SPACE_TYPE}/${DEFAULT_SKEY}`;
}

export function commentsPolicy() {
  return {
    $type: 'com.atproto.memberspace.policy',
    publicRead: true,
    publicWrite: true,
    publishPolicy: true,
    publishMembers: true,
  };
}

export function forumPolicy() {
  return {
    $type: 'com.atproto.memberspace.policy',
    publicRead: false,
    publicWrite: false,
    publishPolicy: true,
    publishMembers: true,
  };
}

export function isValidDid(did) {
  return typeof did === 'string' && (/^did:plc:[a-z0-9]{10,}$/.test(did) || /^did:web:[a-zA-Z0-9.-]+$/.test(did));
}

export function parseSpaceUri(uri) {
  if (typeof uri !== 'string') return null;
  const match = uri.match(/^at:space\/(did:[a-z0-9:%._-]+)\/([a-zA-Z0-9.-]+)\/([a-zA-Z0-9._~:-]{1,512})$/);
  if (!match) return null;
  const [, spaceAuthority, spaceType, skey] = match;
  if (!isValidDid(spaceAuthority) || skey === '.' || skey === '..') return null;
  return { spaceAuthority, spaceType, skey };
}

export function makeSpaceRecordUri(spaceUri, authorDid, collection, rkey) {
  return `${spaceUri}/${authorDid}/${collection}/${rkey}`;
}

export function parseSpaceRecordUri(uri) {
  if (typeof uri !== 'string') return null;
  const match = uri.match(
    /^at:space\/(did:[a-z0-9:%._-]+)\/([a-zA-Z0-9.-]+)\/([a-zA-Z0-9._~:-]{1,512})\/(did:[a-z0-9:%._-]+)\/([a-zA-Z0-9.-]+)\/([a-zA-Z0-9._~:-]{1,512})$/,
  );
  if (!match) return null;
  const [, spaceAuthority, spaceType, skey, authorDid, collection, rkey] = match;
  if (!isValidDid(spaceAuthority) || !isValidDid(authorDid)) return null;
  if (skey === '.' || skey === '..' || rkey === '.' || rkey === '..') return null;
  return {
    spaceUri: `at:space/${spaceAuthority}/${spaceType}/${skey}`,
    spaceAuthority,
    spaceType,
    skey,
    authorDid,
    collection,
    rkey,
  };
}

/* ── Byte, Base64/Base58, and P-256 did:key utilities ── */

function base64urlToBytes(str) {
  const padded = String(str).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(str).length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

function bytesToBase64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function base64ToBytes(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const DEFAULT_FORUM_PREFS = Object.freeze({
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
});

const FORUM_THEMES = new Set(['acidburn', 'classic-phpbb', 'clean-dark', 'warm-paper', 'forest-dusk', 'solar-light']);
const FORUM_BACKGROUNDS = new Set(['default', 'solid', 'subtle-grid', 'dots', 'canvas-dim']);
const FORUM_FONTS = new Set(['default', 'sans', 'classic', 'serif', 'mono']);
const FORUM_FRAMES = new Set(['default', 'clean', 'rounded']);
const FORUM_DENSITIES = new Set(['compact', 'comfortable', 'spacious']);
const FORUM_NSFW_MODES = new Set(['hide', 'warn', 'show']);
const ALLOWED_AVATAR_MIMES = new Set(['image/webp', 'image/jpeg', 'image/png', 'image/gif']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeForumPrefs(raw) {
  let obj = raw;
  if (typeof obj === 'string') {
    try { obj = JSON.parse(obj); } catch { obj = {}; }
  }
  if (!obj || typeof obj !== 'object') obj = {};
  return {
    theme: FORUM_THEMES.has(obj.theme) ? obj.theme : DEFAULT_FORUM_PREFS.theme,
    background: FORUM_BACKGROUNDS.has(obj.background) ? obj.background : DEFAULT_FORUM_PREFS.background,
    customBg: typeof obj.customBg === 'string' && HEX_COLOR_RE.test(obj.customBg.trim()) ? obj.customBg.trim().toLowerCase() : '',
    font: FORUM_FONTS.has(obj.font) ? obj.font : DEFAULT_FORUM_PREFS.font,
    frame: FORUM_FRAMES.has(obj.frame) ? obj.frame : DEFAULT_FORUM_PREFS.frame,
    accent: typeof obj.accent === 'string' && HEX_COLOR_RE.test(obj.accent.trim()) ? obj.accent.trim().toLowerCase() : '',
    density: FORUM_DENSITIES.has(obj.density) ? obj.density : DEFAULT_FORUM_PREFS.density,
    showSignatures: obj.showSignatures !== false,
    showAvatars: obj.showAvatars !== false,
    nsfwMode: FORUM_NSFW_MODES.has(obj.nsfwMode) ? obj.nsfwMode : DEFAULT_FORUM_PREFS.nsfwMode,
    notifyReplies: obj.notifyReplies !== false,
    notifyQuotes: obj.notifyQuotes !== false,
    notifyMentions: obj.notifyMentions !== false,
    autoWatchTopics: obj.autoWatchTopics !== false,
  };
}

export function detectRasterMime(bytes) {
  if (!bytes || bytes.length < 6) return null;
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return 'image/gif';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  return null;
}

export function validateAvatarPayload(avatarData, avatarMime) {
  if (avatarData == null || avatarData === '') return { avatarData: null, avatarMime: null };
  if (typeof avatarData !== 'string') throw new Error('Avatar data must be a base64 image string');
  let mime = typeof avatarMime === 'string' ? avatarMime.trim().toLowerCase() : '';
  let b64 = avatarData.trim();
  const dataUri = b64.match(/^data:([^;,\s]+);base64,(.+)$/s);
  if (dataUri) {
    const uriMime = dataUri[1].toLowerCase();
    if (mime && mime !== uriMime) throw new Error('Avatar MIME mismatch');
    mime = uriMime;
    b64 = dataUri[2].replace(/\s+/g, '');
  } else {
    b64 = b64.replace(/\s+/g, '');
  }
  if (!ALLOWED_AVATAR_MIMES.has(mime)) {
    throw new Error('Avatar must be WebP, JPEG, PNG, or GIF');
  }
  if (!b64 || b64.length > 68000 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    throw new Error('Avatar exceeds maximum size (48 KB) or is invalid base64');
  }
  let bytes;
  try {
    bytes = base64ToBytes(b64);
  } catch {
    throw new Error('Invalid base64 avatar payload');
  }
  if (bytes.byteLength < 8 || bytes.byteLength > 48000) {
    throw new Error('Avatar exceeds maximum binary size (48 KB)');
  }
  if (detectRasterMime(bytes) !== mime) {
    throw new Error('Avatar image bytes do not match declared image type');
  }
  return { avatarData: b64, avatarMime: mime };
}

export function base58btcDecode(str) {
  if (typeof str !== 'string' || !str.length) throw new Error('Invalid base58btc string');
  let bytes = [0];
  for (const ch of str) {
    const val = BASE58_ALPHABET.indexOf(ch);
    if (val < 0) throw new Error('Invalid base58btc character');
    let carry = val;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (const ch of str) {
    if (ch === '1') bytes.push(0);
    else break;
  }
  return Uint8Array.from(bytes.reverse());
}

function modPow(base, exp, mod) {
  let result = 1n;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

function bytesToBigInt(bytes) {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  return n;
}

function bigIntToBytes32(n) {
  const out = new Uint8Array(32);
  let v = n;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/** Generate an ephemeral or space-bound ECDSA P-256 keypair + multicodec did:key. */
export async function generateCredentialKeypair() {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const [privateJwk, publicJwk] = await Promise.all([
    crypto.subtle.exportKey('jwk', keyPair.privateKey),
    crypto.subtle.exportKey('jwk', keyPair.publicKey),
  ]);
  privateJwk.kty = 'EC';
  privateJwk.crv = 'P-256';
  privateJwk.alg = 'ES256';
  publicJwk.kty = 'EC';
  publicJwk.crv = 'P-256';
  publicJwk.alg = 'ES256';

  const xBytes = base64urlToBytes(publicJwk.x);
  const yBytes = base64urlToBytes(publicJwk.y);
  if (xBytes.length !== 32 || yBytes.length !== 32) {
    throw new Error('Unexpected P-256 public key size');
  }
  const prefix = (yBytes[31] & 1) ? 0x03 : 0x02;
  // Multicodec p256-pub (0x1200) encoded as unsigned varint: 0x80, 0x24
  const multikey = new Uint8Array(2 + 33);
  multikey[0] = 0x80;
  multikey[1] = 0x24;
  multikey[2] = prefix;
  multikey.set(xBytes, 3);
  const didKey = `did:key:z${base58btc(multikey)}`;

  return {
    privateKey: keyPair.privateKey,
    publicKey: keyPair.publicKey,
    privateJwk,
    publicJwk,
    didKey,
  };
}

export async function importP256PrivateKey(privateJwk) {
  return crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', alg: 'ES256', ...privateJwk },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
}

export async function importP256PublicKeyFromDidKey(didKey) {
  if (typeof didKey !== 'string' || !didKey.startsWith('did:key:z')) {
    throw new Error('Space key must be a did:key:z... value');
  }
  const bytes = base58btcDecode(didKey.slice('did:key:z'.length));
  if (bytes.length !== 35 || bytes[0] !== 0x80 || bytes[1] !== 0x24 || (bytes[2] !== 0x02 && bytes[2] !== 0x03)) {
    throw new Error('Space key must be a compressed P-256 did:key');
  }
  const xBytes = bytes.slice(3, 35);
  const x = bytesToBigInt(xBytes);
  const rhs = (modPow(x, 3n, P256_P) + ((P256_A * x) % P256_P) + P256_B) % P256_P;
  let y = modPow(rhs, (P256_P + 1n) >> 2n, P256_P);
  const isOdd = (y & 1n) === 1n;
  const wantOdd = bytes[2] === 0x03;
  if (isOdd !== wantOdd) y = P256_P - y;
  if ((y * y) % P256_P !== rhs) throw new Error('Point not on P-256 curve');

  return crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x: bytesToBase64url(xBytes),
      y: bytesToBase64url(bigIntToBytes32(y)),
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
}

const SPACE_SIGNATURE_INPUT = '("authorization" "atproto-space-audience");tag="atproto-space-credential"';

/**
 * Create RFC 9421 headers required by ATProto Spaces (`Authorization`,
 * `Atproto-Space-Audience`, `Signature-Input`, `Signature`).
 */
export async function createSpaceSigHeaders({ credential, audience, privateKey }) {
  const authorization = credential.startsWith('Atproto-Space-Credential ')
    ? credential
    : `Atproto-Space-Credential ${credential}`;
  const base = [
    `"authorization": ${authorization}`,
    `"atproto-space-audience": ${audience}`,
    `"@signature-params": ${SPACE_SIGNATURE_INPUT}`,
  ].join('\n');
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(base),
  );
  const sigBytes = new Uint8Array(sigBuf);
  return {
    Authorization: authorization,
    'Atproto-Space-Audience': audience,
    'Signature-Input': `sig=${SPACE_SIGNATURE_INPUT}`,
    Signature: `sig=:${bytesToBase64(sigBytes)}:`,
  };
}

/** Verify RFC 9421 Space credential headers (used in tests and self-checks). */
export async function verifySpaceSigHeaders(headers, expectedDidKey) {
  const norm = {};
  for (const [k, v] of Object.entries(headers || {})) {
    norm[k.toLowerCase()] = v;
  }
  const authorization = norm['authorization'];
  const audience = norm['atproto-space-audience'];
  const sigInput = norm['signature-input'];
  const sigField = norm['signature'];
  if (!authorization || !audience || !sigInput || !sigField) {
    throw new Error('Missing required space signature headers');
  }
  const inputMatch = String(sigInput).match(/^([a-z0-9_-]+)=(\("authorization" "atproto-space-audience"\);[^\s]+)$/);
  if (!inputMatch || !inputMatch[2].includes('tag="atproto-space-credential"')) {
    throw new Error('Malformed Signature-Input');
  }
  const label = inputMatch[1];
  const params = inputMatch[2];
  const sigMatch = String(sigField).match(new RegExp(`(?:^|,\\s*)${label}=:([A-Za-z0-9+/=]+):`));
  if (!sigMatch) throw new Error('Missing tagged Signature byte sequence');
  const sigBytes = base64ToBytes(sigMatch[1]);
  if (sigBytes.length !== 64) throw new Error('Signature must be 64-byte compact');

  const base = [
    `"authorization": ${String(authorization).trim()}`,
    `"atproto-space-audience": ${String(audience).trim()}`,
    `"@signature-params": ${params}`,
  ].join('\n');

  const pubKey = await importP256PublicKeyFromDidKey(expectedDidKey);
  const ok = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    pubKey,
    sigBytes,
    new TextEncoder().encode(base),
  );
  if (!ok) throw new Error('Invalid RFC 9421 signature');
  return true;
}

/* ── DID & Handle Resolution ── */

export async function resolveDid(did, { bypassCache = false } = {}) {
  if (!isValidDid(did)) throw new Error('Invalid DID');
  const cached = !bypassCache && didCache.get(did);
  if (cached && cached.expires > Date.now()) return cached.value;

  let doc = null;
  if (did.startsWith('did:plc:')) {
    doc = await oauthJson(`https://plc.directory/${did}`);
  } else if (did.startsWith('did:web:')) {
    const host = did.slice('did:web:'.length);
    if (!host || host.includes(':') || host.includes('/') || host.includes('%')) {
      throw new Error('Unsupported did:web identifier');
    }
    doc = await oauthJson(`${oauthUrl(`https://${host}`, { originOnly: true })}/.well-known/did.json`);
  }
  if (!doc || doc.id !== did) throw new Error('DID document verification failed');

  const svc = (doc.service || []).find(s => s.id === '#atproto_pds' || s.type === 'AtprotoPersonalDataServer');
  const pds = oauthUrl(svc?.serviceEndpoint, { originOnly: true });
  const aka = Array.isArray(doc.alsoKnownAs)
    ? doc.alsoKnownAs.find(v => typeof v === 'string' && v.startsWith('at://'))
    : null;
  const handle = aka ? aka.slice('at://'.length).toLowerCase() : did;

  const value = { did, pds, handle, doc };
  if (didCache.size > 500) didCache.clear();
  didCache.set(did, { value, expires: Date.now() + 300_000 });
  return value;
}

export async function resolveHandleOrDid(identifier) {
  const clean = String(identifier || '').trim().replace(/^@/, '').toLowerCase();
  if (!clean) throw new Error('Handle or DID required');
  if (isValidDid(clean)) return resolveDid(clean);
  if (clean.length > 253 || !/^[a-z0-9.-]+$/.test(clean) || !clean.includes('.')) {
    throw new Error('Invalid ATProto handle or DID');
  }
  const { did } = await oauthJson(
    `${BSKY_PUBLIC}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(clean)}`,
  );
  const resolved = await resolveDid(did, { bypassCache: true });
  if (!Array.isArray(resolved.doc?.alsoKnownAs) || !resolved.doc.alsoKnownAs.includes(`at://${clean}`)) {
    throw new Error('DID does not bidirectionally confirm this handle');
  }
  return { ...resolved, handle: clean };
}

/* ── Space XRPC Helpers ── */

export class SpaceXrpcError extends Error {
  constructor(status, message, xrpcError = null) {
    super(message);
    this.status = status;
    this.xrpcError = xrpcError;
  }
}

function parseXrpcError(status, text, fallback) {
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* raw text */ }
  const msg = parsed?.message || parsed?.error || text || fallback;
  return new SpaceXrpcError(status, msg, parsed?.error || null);
}

async function callAuthed(authedFetch, method, url, bodyJson) {
  const result = await authedFetch(method, url, bodyJson);
  if (!result.ok) {
    throw parseXrpcError(result.status || 502, result.text, `Space XRPC failed (${result.status})`);
  }
  if (!result.text) return {};
  try { return JSON.parse(result.text); } catch { return {}; }
}

export async function createSpace(authedFetch, pds, { spaceType, skey, policy }) {
  return callAuthed(authedFetch, 'POST', `${pds}/xrpc/com.atproto.space.createSpace`, {
    spaceType,
    skey,
    policy,
  });
}

export async function updateSpace(authedFetch, pds, { space, policy }) {
  return callAuthed(authedFetch, 'POST', `${pds}/xrpc/com.atproto.space.updateSpace`, {
    space,
    policy,
  });
}

export async function getSpace(authedFetch, pds, space) {
  const url = `${pds}/xrpc/com.atproto.space.getSpace?space=${encodeURIComponent(space)}`;
  return callAuthed(authedFetch, 'GET', url);
}

export async function getDelegationToken(authedFetch, pds, space) {
  const url = `${pds}/xrpc/com.atproto.space.getDelegationToken?space=${encodeURIComponent(space)}`;
  const res = await callAuthed(authedFetch, 'GET', url);
  if (!res?.token) throw new SpaceXrpcError(502, 'PDS did not return a delegation token');
  return res.token;
}

export async function spaceCreateRecord(authedFetch, pds, { space, repo, collection, rkey, record, validate }) {
  const payload = { space, repo, collection, record };
  if (rkey) payload.rkey = rkey;
  if (typeof validate === 'boolean') payload.validate = validate;
  return callAuthed(authedFetch, 'POST', `${pds}/xrpc/com.atproto.space.createRecord`, payload);
}

export async function spacePutRecord(authedFetch, pds, { space, repo, collection, rkey, record, validate }) {
  const payload = { space, repo, collection, rkey, record };
  if (typeof validate === 'boolean') payload.validate = validate;
  return callAuthed(authedFetch, 'POST', `${pds}/xrpc/com.atproto.space.putRecord`, payload);
}

export async function spaceDeleteRecord(authedFetch, pds, { space, repo, collection, rkey }) {
  return callAuthed(authedFetch, 'POST', `${pds}/xrpc/com.atproto.space.deleteRecord`, {
    space,
    repo,
    collection,
    rkey,
  });
}

export async function putMembers(authedFetch, pds, { space, members }) {
  return callAuthed(authedFetch, 'POST', `${pds}/xrpc/com.atproto.memberspace.putMembers`, {
    space,
    members,
  });
}

export async function removeMembers(authedFetch, pds, { space, dids }) {
  return callAuthed(authedFetch, 'POST', `${pds}/xrpc/com.atproto.memberspace.removeMembers`, {
    space,
    dids,
  });
}

export async function listMembers(authedFetch, pds, space) {
  const url = `${pds}/xrpc/com.atproto.memberspace.listMembers?space=${encodeURIComponent(space)}&limit=1000`;
  return callAuthed(authedFetch, 'GET', url);
}

export async function removeWriter(authedFetch, pds, { space, repo }) {
  return callAuthed(authedFetch, 'POST', `${pds}/xrpc/com.atproto.space.removeWriter`, {
    space,
    repo,
  });
}

export async function authorizeSpaceSync(spaceHostPds, { space, credentialKey, delegationToken, notify }) {
  const body = { space, credentialKey };
  if (delegationToken) body.delegationToken = delegationToken;
  if (notify) body.notify = notify;
  const res = await oauthFetch(`${spaceHostPds}/xrpc/com.atproto.space.authorizeSpaceSync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw parseXrpcError(res.status, text, 'authorizeSpaceSync failed');
  return JSON.parse(text);
}

async function credentialGet(url, audience, credCtx) {
  const headers = await createSpaceSigHeaders({
    credential: credCtx.credential,
    audience,
    privateKey: credCtx.privateKey,
  });
  const res = await oauthFetch(url, { method: 'GET', headers });
  const text = await res.text();
  if (!res.ok) throw parseXrpcError(res.status, text, `Space GET failed (${res.status})`);
  return JSON.parse(text);
}

export async function listWriters(spaceHostPds, authorityDid, space, credCtx, cursor) {
  const url = new URL(`${spaceHostPds}/xrpc/com.atproto.space.listWriters`);
  url.searchParams.set('space', space);
  url.searchParams.set('limit', '100');
  if (cursor) url.searchParams.set('cursor', cursor);
  return credentialGet(url.toString(), authorityDid, credCtx);
}

export async function listSpaceRepoRecords(repoPds, space, repoDid, credCtx, collection) {
  const records = [];
  let cursor;
  do {
    const url = new URL(`${repoPds}/xrpc/com.atproto.space.listRecords`);
    url.searchParams.set('space', space);
    url.searchParams.set('repo', repoDid);
    url.searchParams.set('limit', '1000');
    if (collection) url.searchParams.set('collection', collection);
    if (cursor) url.searchParams.set('cursor', cursor);
    const data = await credentialGet(url.toString(), repoDid, credCtx);
    records.push(...(data.records || []));
    cursor = data.cursor;
  } while (cursor);
  return records;
}

/* ── Credential Cache & Space Sync ── */

function parseJwtExp(jwt) {
  try {
    const parts = String(jwt).split('.');
    if (parts.length < 2) return null;
    const payload = JSON.parse(new TextDecoder().decode(base64urlToBytes(parts[1])));
    return Number.isFinite(payload?.exp) ? payload.exp : null;
  } catch {
    return null;
  }
}

export function generateNotifyToken() {
  return bytesToBase64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function ensureSpaceStateRow(env, spaceUri, defaultPolicyJson) {
  const parsed = parseSpaceUri(spaceUri);
  if (!parsed) throw new Error('Invalid space URI');
  const existing = await env.DB.prepare('SELECT * FROM space_state WHERE space_uri = ?').bind(spaceUri).first();
  if (existing) return existing;
  const token = generateNotifyToken();
  await env.DB.prepare(
    `INSERT INTO space_state (space_uri, space_type, authority_did, skey, policy_json, initialized, notify_token)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
  ).bind(spaceUri, parsed.spaceType, parsed.spaceAuthority, parsed.skey, defaultPolicyJson, token).run();
  return env.DB.prepare('SELECT * FROM space_state WHERE space_uri = ?').bind(spaceUri).first();
}

export async function ensureSpaceCredential(env, spaceUri, { delegationToken, notifyEndpoint, forceRenew = false } = {}) {
  const parsed = parseSpaceUri(spaceUri);
  if (!parsed) throw new Error('Invalid space URI');
  const defaultPolicy = parsed.spaceType === COMMENTS_SPACE_TYPE
    ? JSON.stringify(commentsPolicy())
    : JSON.stringify(forumPolicy());
  const row = await ensureSpaceStateRow(env, spaceUri, defaultPolicy);
  const nowSec = Math.floor(Date.now() / 1000);

  if (!forceRenew && row.credential && Number(row.credential_exp || 0) > nowSec + 60 && row.credential_priv_jwk) {
    const privateKey = await importP256PrivateKey(JSON.parse(row.credential_priv_jwk));
    return {
      credential: row.credential,
      didKey: row.credential_pub_did_key,
      privateKey,
      spaceRev: row.space_rev || null,
      authorityDid: parsed.spaceAuthority,
    };
  }

  const authority = await resolveDid(parsed.spaceAuthority);
  const keypair = await generateCredentialKeypair();
  const notifyToken = row.notify_token || generateNotifyToken();
  const authRes = await authorizeSpaceSync(authority.pds, {
    space: spaceUri,
    credentialKey: keypair.didKey,
    delegationToken,
    notify: notifyEndpoint ? { endpoint: notifyEndpoint, token: notifyToken } : undefined,
  });
  const exp = parseJwtExp(authRes.credential) || (nowSec + 540);
  await env.DB.prepare(
    `UPDATE space_state
     SET initialized = 1,
         space_rev = COALESCE(?, space_rev),
         notify_token = ?,
         credential = ?,
         credential_exp = ?,
         credential_priv_jwk = ?,
         credential_pub_did_key = ?,
         last_sync_error = NULL
     WHERE space_uri = ?`,
  ).bind(
    authRes.spaceRev || null,
    notifyToken,
    authRes.credential,
    exp,
    JSON.stringify(keypair.privateJwk),
    keypair.didKey,
    spaceUri,
  ).run();

  return {
    credential: authRes.credential,
    didKey: keypair.didKey,
    privateKey: keypair.privateKey,
    spaceRev: authRes.spaceRev || row.space_rev || null,
    authorityDid: parsed.spaceAuthority,
    authorityPds: authority.pds,
  };
}

export async function isAuthorityOrAdmin(env, spaceUri, did) {
  if (!did) return false;
  if (did === getAuthorityDid(env)) return true;
  const fUri = forumSpaceUri(env);
  const row = await env.DB.prepare(
    'SELECT role, can_read, can_write FROM space_members WHERE space_uri = ? AND did = ?',
  ).bind(fUri, did).first();
  if (row && (row.role === 'owner' || row.role === 'admin') && row.can_read === 1) return true;
  if (spaceUri !== fUri) {
    const alt = await env.DB.prepare(
      'SELECT role, can_read FROM space_members WHERE space_uri = ? AND did = ?',
    ).bind(spaceUri, did).first();
    if (alt && (alt.role === 'owner' || alt.role === 'admin') && alt.can_read === 1) return true;
  }
  return false;
}

async function recalcTopicStats(env, topicUri) {
  const topic = await env.DB.prepare(
    'SELECT uri, author_did, author_handle, created_at FROM forum_topics WHERE uri = ?',
  ).bind(topicUri).first();
  if (!topic) return;
  const stats = await env.DB.prepare(
    `SELECT COUNT(*) AS cnt, MAX(created_at) AS max_at
     FROM forum_posts WHERE topic_uri = ? AND deleted = 0 AND hidden = 0`,
  ).bind(topicUri).first();
  const replyCount = Number(stats?.cnt || 0);
  let lastPostAt = topic.created_at;
  let lastAuthorDid = topic.author_did;
  let lastAuthorHandle = topic.author_handle || topic.author_did;
  if (replyCount > 0 && stats?.max_at) {
    const latest = await env.DB.prepare(
      `SELECT author_did, author_handle, created_at FROM forum_posts
       WHERE topic_uri = ? AND deleted = 0 AND hidden = 0
       ORDER BY created_at DESC LIMIT 1`,
    ).bind(topicUri).first();
    if (latest) {
      lastPostAt = latest.created_at;
      lastAuthorDid = latest.author_did;
      lastAuthorHandle = latest.author_handle || latest.author_did;
    }
  }
  await env.DB.prepare(
    `UPDATE forum_topics
     SET reply_count = ?, last_post_at = ?, last_post_author_did = ?, last_post_author_handle = ?
     WHERE uri = ?`,
  ).bind(replyCount, lastPostAt, lastAuthorDid, lastAuthorHandle, topicUri).run();
}

export async function recalcAuthorPostCount(env, spaceUri, authorDid) {
  const tCount = await env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM forum_topics WHERE space_uri = ? AND author_did = ? AND deleted = 0 AND hidden = 0',
  ).bind(spaceUri, authorDid).first();
  const pCount = await env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM forum_posts WHERE space_uri = ? AND author_did = ? AND deleted = 0 AND hidden = 0',
  ).bind(spaceUri, authorDid).first();
  const total = Number(tCount?.cnt || 0) + Number(pCount?.cnt || 0);
  await env.DB.prepare(
    'UPDATE forum_profiles SET post_count = ? WHERE did = ?',
  ).bind(total, authorDid).run();
}

async function ensureBaselineProfile(env, spaceUri, did, handle, nowIso) {
  await env.DB.prepare(
    `INSERT OR IGNORE INTO forum_profiles (did, space_uri, handle, display_name, title, signature, location, post_count, joined_at, updated_at)
     VALUES (?, ?, ?, '', '', '', '', 0, ?, ?)`,
  ).bind(did, spaceUri, handle || did, nowIso, nowIso).run();
  if (handle) {
    await env.DB.prepare('UPDATE forum_profiles SET handle = ? WHERE did = ? AND (handle IS NULL OR handle = did OR handle = ?)').bind(handle, did, '').run();
  }
}

const VALID_HANDLE_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function stripCodeAndQuotes(rawBody) {
  let out = String(rawBody || '')
    .replace(/\[code(?:=[^\]]{1,24})?\][\s\S]*?\[\/code\]/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]+`/g, ' ');
  for (let pass = 0; pass < 5; pass++) {
    const next = out.replace(/\[quote(?:=[^\]]{1,120})?\][\s\S]*?\[\/quote\]/gi, ' ');
    if (next === out) break;
    out = next;
  }
  return out;
}

export function extractMentionHandles(rawBody) {
  const cleaned = stripCodeAndQuotes(rawBody);
  const found = [];
  const seen = new Set();
  const re = /(?:^|[\s(>\[])@([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)/gi;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    const h = m[1].toLowerCase();
    if (VALID_HANDLE_RE.test(h) && !seen.has(h)) {
      seen.add(h);
      found.push(h);
      if (found.length >= 10) break;
    }
  }
  return found;
}

export function extractQuotedHandles(rawBody) {
  const withoutCode = String(rawBody || '')
    .replace(/\[code(?:=[^\]]{1,24})?\][\s\S]*?\[\/code\]/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ');
  const found = [];
  const seen = new Set();
  const re = /\[quote=([^\]]{1,120})\]/gi;
  let m;
  while ((m = re.exec(withoutCode)) !== null) {
    const h = m[1].replace(/^["'\s@]+|["'\s]+$/g, '').toLowerCase();
    if (VALID_HANDLE_RE.test(h) && !seen.has(h)) {
      seen.add(h);
      found.push(h);
      if (found.length >= 10) break;
    }
  }
  return found;
}

export function makeNotificationExcerpt(rawBody) {
  const text = stripCodeAndQuotes(rawBody)
    .replace(/\[nsfw(?:=[^\]]{1,60})?\][\s\S]*?\[\/nsfw\]/gi, ' [18+ NSFW] ')
    .replace(/\[spoiler(?:=[^\]]{1,60})?\][\s\S]*?\[\/spoiler\]/gi, ' [spoiler] ')
    .replace(/\|\|[^\n|]+?\|\|/g, ' [spoiler] ')
    .replace(/\[url=[^\]]+\]([\s\S]*?)\[\/url\]/gi, '$1')
    .replace(/\[\/?(?:b|i|u|s|url|list|\*|hr)\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= 140) return text;
  return `${text.slice(0, 137)}...`;
}

async function lookupMemberDidsByHandles(env, spaceUri, handles) {
  if (!handles.length) return [];
  const placeholders = handles.map(() => '?').join(', ');
  const rows = (await env.DB.prepare(
    `SELECT DISTINCT sm.did
     FROM space_members sm
     LEFT JOIN forum_profiles fp ON fp.did = sm.did
     WHERE sm.space_uri = ? AND sm.can_read = 1
       AND (LOWER(COALESCE(sm.handle, '')) IN (${placeholders}) OR LOWER(COALESCE(fp.handle, '')) IN (${placeholders}))`,
  ).bind(spaceUri, ...handles, ...handles).all()).results || [];
  return rows.map(r => r.did).filter(Boolean);
}

export async function dispatchForumNotifications(env, spaceUri, {
  kindContext,
  actorDid,
  actorHandle,
  topicUri,
  topicTitle,
  boardSlug,
  postUri = '',
  postRkey = '',
  body,
  quoteUri = null,
  createdAt,
}) {
  if (!env?.DB || !topicUri || !actorDid) return;

  // Auto-watch topic for author when autoWatchTopics is enabled, and mark topic read for actor.
  const actorProf = await env.DB.prepare('SELECT prefs_json FROM forum_profiles WHERE did = ?').bind(actorDid).first();
  const actorPrefs = sanitizeForumPrefs(actorProf?.prefs_json);
  if (actorPrefs.autoWatchTopics) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO forum_topic_subscriptions (space_uri, topic_uri, did, created_at)
       VALUES (?, ?, ?, ?)`,
    ).bind(spaceUri, topicUri, actorDid, createdAt).run();
  }
  await env.DB.prepare(
    `INSERT INTO forum_topic_reads (space_uri, topic_uri, did, last_read_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(space_uri, topic_uri, did) DO UPDATE SET
       last_read_at = CASE WHEN excluded.last_read_at > forum_topic_reads.last_read_at THEN excluded.last_read_at ELSE forum_topic_reads.last_read_at END`,
  ).bind(spaceUri, topicUri, actorDid, createdAt).run();

  const candidates = new Map();
  const rank = { reply: 1, mention: 2, quote: 3 };
  const addCandidate = (did, kind) => {
    if (!did || did === actorDid || !isValidDid(did)) return;
    const prev = candidates.get(did);
    if (!prev || rank[kind] > rank[prev]) candidates.set(did, kind);
  };

  if (kindContext === 'post') {
    if (quoteUri) {
      const qPost = await env.DB.prepare('SELECT author_did FROM forum_posts WHERE uri = ? AND deleted = 0').bind(quoteUri).first();
      const qTopic = qPost ? null : await env.DB.prepare('SELECT author_did FROM forum_topics WHERE uri = ? AND deleted = 0').bind(quoteUri).first();
      addCandidate(qPost?.author_did || qTopic?.author_did, 'quote');
    }
    const quotedHandles = extractQuotedHandles(body);
    for (const qDid of await lookupMemberDidsByHandles(env, spaceUri, quotedHandles)) {
      addCandidate(qDid, 'quote');
    }
  }

  const mentionHandles = extractMentionHandles(body);
  for (const mDid of await lookupMemberDidsByHandles(env, spaceUri, mentionHandles)) {
    addCandidate(mDid, 'mention');
  }

  let effectiveTitle = topicTitle;
  if (kindContext === 'post') {
    const topicRow = await env.DB.prepare('SELECT author_did, title FROM forum_topics WHERE uri = ? AND deleted = 0').bind(topicUri).first();
    if (topicRow?.title) effectiveTitle = topicRow.title;
    addCandidate(topicRow?.author_did, 'reply');
    const subs = (await env.DB.prepare(
      'SELECT did FROM forum_topic_subscriptions WHERE space_uri = ? AND topic_uri = ?',
    ).bind(spaceUri, topicUri).all()).results || [];
    for (const s of subs) addCandidate(s.did, 'reply');
  }

  if (candidates.size === 0) return;

  const didList = [...candidates.keys()];
  const placeholders = didList.map(() => '?').join(', ');
  const activeRows = (await env.DB.prepare(
    `SELECT sm.did, fp.prefs_json
     FROM space_members sm
     LEFT JOIN forum_profiles fp ON fp.did = sm.did
     WHERE sm.space_uri = ? AND sm.can_read = 1 AND sm.did IN (${placeholders})`,
  ).bind(spaceUri, ...didList).all()).results || [];

  const excerpt = makeNotificationExcerpt(body);
  const safeTitle = String(effectiveTitle || 'Topic').slice(0, 200);
  const safeActorHandle = actorHandle || actorDid;

  for (const row of activeRows) {
    const kind = candidates.get(row.did);
    if (!kind) continue;
    const prefs = sanitizeForumPrefs(row.prefs_json);
    if (kind === 'quote' && prefs.notifyQuotes === false) continue;
    if (kind === 'mention' && prefs.notifyMentions === false) continue;
    if (kind === 'reply' && prefs.notifyReplies === false) continue;

    await env.DB.prepare(
      `INSERT OR IGNORE INTO forum_notifications (
         space_uri, recipient_did, actor_did, actor_handle, kind,
         topic_uri, topic_title, board_slug, post_uri, post_rkey, excerpt, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      spaceUri,
      row.did,
      actorDid,
      safeActorHandle,
      kind,
      topicUri,
      safeTitle,
      boardSlug,
      postUri || '',
      postRkey || '',
      excerpt,
      createdAt,
    ).run();
  }
}

/**
 * Project a single ATProto Space record into Cloudflare D1 tables.
 * Enforces strict authority validation for roles, memberships, boards, mod actions, and takedowns.
 */
export async function projectRecordToDb(env, spaceUri, authorDid, authorHandle, collection, rkey, value) {
  if (!value || typeof value !== 'object') return;
  const authorityDid = getAuthorityDid(env);
  const recordUri = makeSpaceRecordUri(spaceUri, authorDid, collection, rkey);
  const nowIso = new Date().toISOString();
  const handle = authorHandle || authorDid;

  if (collection === COLLECTIONS.COMMENT) {
    if (typeof value.subject !== 'string' || typeof value.message !== 'string') return;
    await env.DB.prepare(
      `INSERT INTO comments (uri, space_uri, subject_uri, author_did, author_handle, rkey, message, reply_to, created_at, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(uri) DO UPDATE SET
         subject_uri = excluded.subject_uri,
         author_handle = COALESCE(excluded.author_handle, comments.author_handle),
         message = excluded.message,
         reply_to = excluded.reply_to,
         deleted = 0`,
    ).bind(
      recordUri,
      spaceUri,
      value.subject,
      authorDid,
      handle,
      rkey,
      value.message.slice(0, 5000),
      value.replyTo || null,
      value.createdAt || nowIso,
    ).run();
    return;
  }

  if (collection === COLLECTIONS.LIKE) {
    if (typeof value.targetUri !== 'string') return;
    await env.DB.prepare(
      `INSERT INTO comment_likes (uri, space_uri, target_uri, author_did, rkey, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(space_uri, target_uri, author_did) DO UPDATE SET
         uri = excluded.uri,
         rkey = excluded.rkey`,
    ).bind(recordUri, spaceUri, value.targetUri, authorDid, rkey, value.createdAt || nowIso).run();
    return;
  }

  if (collection === COLLECTIONS.LABEL) {
    // Only Space Authority or delegated Forum Admins may apply labels.
    if (!(await isAuthorityOrAdmin(env, spaceUri, authorDid))) return;
    if (typeof value.uri !== 'string' || typeof value.val !== 'string') return;
    await env.DB.prepare(
      `INSERT INTO space_labels (uri, space_uri, author_did, target_uri, val, cts, exp)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(uri) DO UPDATE SET target_uri = excluded.target_uri, val = excluded.val, cts = excluded.cts, exp = excluded.exp`,
    ).bind(recordUri, spaceUri, authorDid, value.uri, value.val, value.cts || nowIso, value.exp || null).run();
    if (value.val === '!takedown') {
      await env.DB.prepare('UPDATE forum_topics SET hidden = 1 WHERE uri = ?').bind(value.uri).run();
      await env.DB.prepare('UPDATE forum_posts SET hidden = 1 WHERE uri = ?').bind(value.uri).run();
      const post = await env.DB.prepare('SELECT topic_uri FROM forum_posts WHERE uri = ?').bind(value.uri).first();
      if (post?.topic_uri) await recalcTopicStats(env, post.topic_uri);
    }
    return;
  }

  if (collection === COLLECTIONS.MEMBER) {
    // Only authoritative when written by the Space authority DID!
    if (authorDid !== authorityDid) return;
    const targetDid = rkey;
    if (!isValidDid(targetDid)) return;
    const canRead = value.read ? 1 : 0;
    const canWrite = value.write ? 1 : 0;
    const existing = await env.DB.prepare(
      'SELECT role FROM space_members WHERE space_uri = ? AND did = ?',
    ).bind(spaceUri, targetDid).first();
    let role = existing?.role || 'member';
    if (targetDid === authorityDid) role = 'owner';
    else if (!canWrite && spaceUri === commentsSpaceUri(env)) role = 'revoked';
    else if (role === 'revoked' && canWrite) role = 'member';
    await env.DB.prepare(
      `INSERT INTO space_members (space_uri, did, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)
       ON CONFLICT(space_uri, did) DO UPDATE SET
         can_read = excluded.can_read,
         can_write = excluded.can_write,
         role = excluded.role,
         pds_sync_pending = 0,
         updated_at = excluded.updated_at`,
    ).bind(spaceUri, targetDid, canRead, canWrite, role, authorityDid, nowIso).run();
    return;
  }

  if (collection === COLLECTIONS.FORUM_ROLE) {
    // STRICT SECURITY: Role records are trusted ONLY from the Space Owner (authorityDid).
    if (authorDid !== authorityDid) return;
    const targetDid = value.did || rkey;
    if (!isValidDid(targetDid) || targetDid === authorityDid) return;
    const nextRole = value.role === 'admin' ? 'admin' : 'member';
    await env.DB.prepare(
      `INSERT INTO space_members (space_uri, did, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
       VALUES (?, ?, 1, 1, ?, ?, 0, ?)
       ON CONFLICT(space_uri, did) DO UPDATE SET
         role = excluded.role,
         granted_by = excluded.granted_by,
         updated_at = excluded.updated_at`,
    ).bind(spaceUri, targetDid, nextRole, authorityDid, value.createdAt || nowIso).run();
    return;
  }

  if (collection === COLLECTIONS.FORUM_BOARD) {
    if (!(await isAuthorityOrAdmin(env, spaceUri, authorDid))) return;
    const slug = String(value.slug || rkey || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug)) return;
    const rawParent = typeof value.parentSlug === 'string' ? value.parentSlug.trim().toLowerCase() : '';
    const parentSlug = (/^[a-z0-9][a-z0-9-]{0,62}$/.test(rawParent) && rawParent !== slug) ? rawParent : null;
    await env.DB.prepare(
      `INSERT INTO forum_boards (slug, parent_slug, space_uri, record_uri, author_did, category, title, description, sort_order, locked, nsfw, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET
         parent_slug = excluded.parent_slug,
         record_uri = excluded.record_uri,
         category = excluded.category,
         title = excluded.title,
         description = excluded.description,
         sort_order = excluded.sort_order,
         locked = excluded.locked,
         nsfw = excluded.nsfw,
         updated_at = excluded.updated_at
       WHERE excluded.updated_at >= forum_boards.updated_at`,
    ).bind(
      slug,
      parentSlug,
      spaceUri,
      recordUri,
      authorDid,
      String(value.category || 'GENERAL').slice(0, 80),
      String(value.title || slug).slice(0, 120),
      String(value.description || '').slice(0, 400),
      Number.isFinite(Number(value.sortOrder)) ? Number(value.sortOrder) : 0,
      value.locked ? 1 : 0,
      value.nsfw ? 1 : 0,
      value.createdAt || nowIso,
      value.updatedAt || nowIso,
    ).run();
    return;
  }

  if (collection === COLLECTIONS.FORUM_PROFILE) {
    const joinedAt = nowIso;
    let validAvatar = { avatarData: null, avatarMime: null };
    if (value.avatarData) {
      try {
        validAvatar = validateAvatarPayload(value.avatarData, value.avatarMime);
      } catch {
        validAvatar = { avatarData: null, avatarMime: null };
      }
    }
    const prefsJson = value.prefs ? JSON.stringify(sanitizeForumPrefs(value.prefs)) : null;
    const isBot = value.isBot === true ? 1 : 0;
    const botLabel = isBot ? String(value.botLabel || '').trim().slice(0, 48) : '';
    await env.DB.prepare(
      `INSERT INTO forum_profiles (did, space_uri, handle, display_name, pronouns, is_bot, bot_label, title, signature, location, avatar_data, avatar_mime, prefs_json, post_count, joined_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
       ON CONFLICT(did) DO UPDATE SET
         handle = COALESCE(excluded.handle, forum_profiles.handle),
         display_name = excluded.display_name,
         pronouns = excluded.pronouns,
         is_bot = excluded.is_bot,
         bot_label = excluded.bot_label,
         title = excluded.title,
         signature = excluded.signature,
         location = excluded.location,
         avatar_data = excluded.avatar_data,
         avatar_mime = excluded.avatar_mime,
         prefs_json = excluded.prefs_json,
         updated_at = excluded.updated_at`,
    ).bind(
      authorDid,
      spaceUri,
      handle,
      String(value.displayName || '').slice(0, 80),
      String(value.pronouns || '').trim().slice(0, 48),
      isBot,
      botLabel,
      String(value.title || '').slice(0, 80),
      String(value.signature || '').slice(0, 1000),
      String(value.location || '').slice(0, 80),
      validAvatar.avatarData,
      validAvatar.avatarMime,
      prefsJson,
      joinedAt,
      value.updatedAt || nowIso,
    ).run();
    return;
  }

  if (collection === COLLECTIONS.FORUM_TOPIC) {
    if (typeof value.boardSlug !== 'string' || typeof value.title !== 'string' || typeof value.body !== 'string') return;
    const createdAt = value.createdAt || nowIso;
    const existingTopic = await env.DB.prepare('SELECT 1 AS ok FROM forum_topics WHERE uri = ?').bind(recordUri).first();
    await ensureBaselineProfile(env, spaceUri, authorDid, handle, createdAt);
    await env.DB.prepare(
      `INSERT INTO forum_topics (
         uri, space_uri, board_slug, author_did, author_handle, rkey, title, body,
         created_at, updated_at, last_post_at, last_post_author_did, last_post_author_handle
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(uri) DO UPDATE SET
         board_slug = excluded.board_slug,
         author_handle = COALESCE(excluded.author_handle, forum_topics.author_handle),
         title = excluded.title,
         body = excluded.body,
         updated_at = excluded.updated_at,
         deleted = 0`,
    ).bind(
      recordUri,
      spaceUri,
      value.boardSlug,
      authorDid,
      handle,
      rkey,
      value.title.slice(0, 200),
      value.body.slice(0, 40000),
      createdAt,
      value.updatedAt || null,
      createdAt,
      authorDid,
      handle,
    ).run();
    await recalcTopicStats(env, recordUri);
    await recalcAuthorPostCount(env, spaceUri, authorDid);
    if (!existingTopic) {
      await dispatchForumNotifications(env, spaceUri, {
        kindContext: 'topic',
        actorDid: authorDid,
        actorHandle: handle,
        topicUri: recordUri,
        topicTitle: value.title.slice(0, 200),
        boardSlug: value.boardSlug,
        body: value.body,
        createdAt,
      });
    }
    return;
  }

  if (collection === COLLECTIONS.FORUM_POST) {
    if (typeof value.topicUri !== 'string' || typeof value.boardSlug !== 'string' || typeof value.body !== 'string') return;
    const createdAt = value.createdAt || nowIso;
    const existingPost = await env.DB.prepare('SELECT 1 AS ok FROM forum_posts WHERE uri = ?').bind(recordUri).first();
    await ensureBaselineProfile(env, spaceUri, authorDid, handle, createdAt);
    await env.DB.prepare(
      `INSERT INTO forum_posts (
         uri, space_uri, topic_uri, board_slug, author_did, author_handle, rkey, body, quote_uri, created_at, updated_at, deleted
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(uri) DO UPDATE SET
         body = excluded.body,
         updated_at = excluded.updated_at,
         deleted = 0`,
    ).bind(
      recordUri,
      spaceUri,
      value.topicUri,
      value.boardSlug,
      authorDid,
      handle,
      rkey,
      value.body.slice(0, 40000),
      value.quoteUri || null,
      createdAt,
      value.updatedAt || null,
    ).run();
    await recalcTopicStats(env, value.topicUri);
    await recalcAuthorPostCount(env, spaceUri, authorDid);
    if (!existingPost) {
      await dispatchForumNotifications(env, spaceUri, {
        kindContext: 'post',
        actorDid: authorDid,
        actorHandle: handle,
        topicUri: value.topicUri,
        topicTitle: '',
        boardSlug: value.boardSlug,
        postUri: recordUri,
        postRkey: rkey,
        body: value.body,
        quoteUri: value.quoteUri || null,
        createdAt,
      });
    }
    return;
  }

  if (collection === COLLECTIONS.FORUM_MOD_ACTION) {
    if (!(await isAuthorityOrAdmin(env, spaceUri, authorDid))) return;
    if (typeof value.action !== 'string' || typeof value.targetUri !== 'string') return;
    await env.DB.prepare(
      `INSERT INTO forum_mod_actions (uri, space_uri, actor_did, actor_handle, action, target_uri, target_board_slug, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(uri) DO NOTHING`,
    ).bind(
      recordUri,
      spaceUri,
      authorDid,
      handle,
      value.action,
      value.targetUri,
      value.targetBoardSlug || null,
      value.reason ? String(value.reason).slice(0, 400) : null,
      value.createdAt || nowIso,
    ).run();
    await applyModActionEffect(env, value);
  }
}

export async function applyModActionEffect(env, modAction) {
  const { action, targetUri, targetBoardSlug } = modAction;
  switch (action) {
    case 'pin':
      await env.DB.prepare('UPDATE forum_topics SET pinned = 1 WHERE uri = ?').bind(targetUri).run();
      break;
    case 'unpin':
      await env.DB.prepare('UPDATE forum_topics SET pinned = 0 WHERE uri = ?').bind(targetUri).run();
      break;
    case 'announce':
      await env.DB.prepare('UPDATE forum_topics SET announcement = 1 WHERE uri = ?').bind(targetUri).run();
      break;
    case 'unannounce':
      await env.DB.prepare('UPDATE forum_topics SET announcement = 0 WHERE uri = ?').bind(targetUri).run();
      break;
    case 'lock':
      await env.DB.prepare('UPDATE forum_topics SET locked = 1 WHERE uri = ?').bind(targetUri).run();
      break;
    case 'unlock':
      await env.DB.prepare('UPDATE forum_topics SET locked = 0 WHERE uri = ?').bind(targetUri).run();
      break;
    case 'move':
      if (targetBoardSlug) {
        await env.DB.prepare('UPDATE forum_topics SET board_slug = ? WHERE uri = ?').bind(targetBoardSlug, targetUri).run();
        await env.DB.prepare('UPDATE forum_posts SET board_slug = ? WHERE topic_uri = ?').bind(targetBoardSlug, targetUri).run();
      }
      break;
    case 'hide':
      await env.DB.prepare('UPDATE forum_topics SET hidden = 1 WHERE uri = ?').bind(targetUri).run();
      await env.DB.prepare('UPDATE forum_posts SET hidden = 1 WHERE uri = ?').bind(targetUri).run();
      break;
    case 'unhide':
      await env.DB.prepare('UPDATE forum_topics SET hidden = 0 WHERE uri = ?').bind(targetUri).run();
      await env.DB.prepare('UPDATE forum_posts SET hidden = 0 WHERE uri = ?').bind(targetUri).run();
      await env.DB.prepare("DELETE FROM space_labels WHERE target_uri = ? AND val = '!takedown'").bind(targetUri).run();
      break;
  }
  const post = await env.DB.prepare('SELECT topic_uri FROM forum_posts WHERE uri = ?').bind(targetUri).first();
  if (post?.topic_uri) await recalcTopicStats(env, post.topic_uri);
}

export async function deleteProjectedRecord(env, spaceUri, authorDid, collection, rkey) {
  const uri = makeSpaceRecordUri(spaceUri, authorDid, collection, rkey);
  if (collection === COLLECTIONS.COMMENT) {
    await env.DB.prepare('UPDATE comments SET deleted = 1 WHERE uri = ?').bind(uri).run();
  } else if (collection === COLLECTIONS.LIKE) {
    await env.DB.prepare('DELETE FROM comment_likes WHERE uri = ?').bind(uri).run();
  } else if (collection === COLLECTIONS.LABEL) {
    const lbl = await env.DB.prepare('SELECT target_uri, val FROM space_labels WHERE uri = ?').bind(uri).first();
    await env.DB.prepare('DELETE FROM space_labels WHERE uri = ?').bind(uri).run();
    if (lbl?.val === '!takedown') {
      await env.DB.prepare('UPDATE forum_topics SET hidden = 0 WHERE uri = ?').bind(lbl.target_uri).run();
      await env.DB.prepare('UPDATE forum_posts SET hidden = 0 WHERE uri = ?').bind(lbl.target_uri).run();
      const post = await env.DB.prepare('SELECT topic_uri FROM forum_posts WHERE uri = ?').bind(lbl.target_uri).first();
      if (post?.topic_uri) await recalcTopicStats(env, post.topic_uri);
    }
  } else if (collection === COLLECTIONS.FORUM_BOARD) {
    if (await isAuthorityOrAdmin(env, spaceUri, authorDid)) {
      await env.DB.prepare('DELETE FROM forum_boards WHERE record_uri = ? OR slug = ?').bind(uri, rkey).run();
    }
  } else if (collection === COLLECTIONS.FORUM_TOPIC) {
    await env.DB.prepare('UPDATE forum_topics SET deleted = 1 WHERE uri = ?').bind(uri).run();
    await recalcAuthorPostCount(env, spaceUri, authorDid);
  } else if (collection === COLLECTIONS.FORUM_POST) {
    const post = await env.DB.prepare('SELECT topic_uri FROM forum_posts WHERE uri = ?').bind(uri).first();
    await env.DB.prepare('UPDATE forum_posts SET deleted = 1 WHERE uri = ?').bind(uri).run();
    if (post?.topic_uri) await recalcTopicStats(env, post.topic_uri);
    await recalcAuthorPostCount(env, spaceUri, authorDid);
  } else if (collection === COLLECTIONS.FORUM_ROLE && authorDid === getAuthorityDid(env)) {
    await env.DB.prepare(
      "UPDATE space_members SET role = 'member' WHERE space_uri = ? AND did = ? AND role = 'admin'",
    ).bind(spaceUri, rkey).run();
  }
}

export async function syncSingleRepo(env, spaceUri, repoDid, credCtx) {
  const resolved = await resolveDid(repoDid);
  const records = await listSpaceRepoRecords(resolved.pds, spaceUri, repoDid, credCtx);
  const liveCommentUris = new Set();
  const liveLikeUris = new Set();
  const liveLabelUris = new Set();
  const liveTopicUris = new Set();
  const livePostUris = new Set();

  for (const rec of records) {
    const uri = makeSpaceRecordUri(spaceUri, repoDid, rec.collection, rec.rkey);
    if (rec.collection === COLLECTIONS.COMMENT) liveCommentUris.add(uri);
    else if (rec.collection === COLLECTIONS.LIKE) liveLikeUris.add(uri);
    else if (rec.collection === COLLECTIONS.LABEL) liveLabelUris.add(uri);
    else if (rec.collection === COLLECTIONS.FORUM_TOPIC) liveTopicUris.add(uri);
    else if (rec.collection === COLLECTIONS.FORUM_POST) livePostUris.add(uri);
    if (rec.value) {
      await projectRecordToDb(env, spaceUri, repoDid, resolved.handle, rec.collection, rec.rkey, rec.value);
    }
  }

  // Reconcile deletions made externally on the writer's PDS.
  const existingComments = await env.DB.prepare(
    'SELECT uri FROM comments WHERE space_uri = ? AND author_did = ? AND deleted = 0',
  ).bind(spaceUri, repoDid).all();
  for (const row of existingComments.results || []) {
    if (!liveCommentUris.has(row.uri)) {
      await env.DB.prepare('UPDATE comments SET deleted = 1 WHERE uri = ?').bind(row.uri).run();
    }
  }

  const existingLikes = await env.DB.prepare(
    'SELECT uri FROM comment_likes WHERE space_uri = ? AND author_did = ?',
  ).bind(spaceUri, repoDid).all();
  for (const row of existingLikes.results || []) {
    if (!liveLikeUris.has(row.uri)) {
      await env.DB.prepare('DELETE FROM comment_likes WHERE uri = ?').bind(row.uri).run();
    }
  }

  const existingLabels = await env.DB.prepare(
    'SELECT uri FROM space_labels WHERE space_uri = ? AND author_did = ?',
  ).bind(spaceUri, repoDid).all();
  for (const row of existingLabels.results || []) {
    if (!liveLabelUris.has(row.uri)) {
      const parsed = parseSpaceRecordUri(row.uri);
      if (parsed) await deleteProjectedRecord(env, spaceUri, repoDid, parsed.collection, parsed.rkey);
    }
  }

  const existingTopics = await env.DB.prepare(
    'SELECT uri FROM forum_topics WHERE space_uri = ? AND author_did = ? AND deleted = 0',
  ).bind(spaceUri, repoDid).all();
  for (const row of existingTopics.results || []) {
    if (!liveTopicUris.has(row.uri)) {
      await env.DB.prepare('UPDATE forum_topics SET deleted = 1 WHERE uri = ?').bind(row.uri).run();
    }
  }

  const existingPosts = await env.DB.prepare(
    'SELECT uri, topic_uri FROM forum_posts WHERE space_uri = ? AND author_did = ? AND deleted = 0',
  ).bind(spaceUri, repoDid).all();
  for (const row of existingPosts.results || []) {
    if (!livePostUris.has(row.uri)) {
      await env.DB.prepare('UPDATE forum_posts SET deleted = 1 WHERE uri = ?').bind(row.uri).run();
      await recalcTopicStats(env, row.topic_uri);
    }
  }

  return records.length;
}

export async function syncSpaceIncremental(env, spaceUri, { delegationToken, notifyEndpoint, maxRepos = 8 } = {}) {
  const parsed = parseSpaceUri(spaceUri);
  if (!parsed) throw new Error('Invalid space URI');
  const authority = await resolveDid(parsed.spaceAuthority);
  const credCtx = await ensureSpaceCredential(env, spaceUri, { delegationToken, notifyEndpoint });
  const stateRow = await env.DB.prepare('SELECT space_rev FROM space_state WHERE space_uri = ?').bind(spaceUri).first();

  let cursor = stateRow?.space_rev || undefined;
  let writersData;
  try {
    writersData = await listWriters(authority.pds, parsed.spaceAuthority, spaceUri, credCtx, cursor);
  } catch (err) {
    if (err.status === 401) {
      const freshCtx = await ensureSpaceCredential(env, spaceUri, { delegationToken, notifyEndpoint, forceRenew: true });
      writersData = await listWriters(authority.pds, parsed.spaceAuthority, spaceUri, freshCtx, cursor);
    } else {
      throw err;
    }
  }

  const repos = writersData.repos || [];
  let syncedCount = 0;
  let highestSpaceRev = stateRow?.space_rev || null;
  const nowIso = new Date().toISOString();

  for (const item of repos.slice(0, maxRepos)) {
    const isRemoved = item.$type === 'com.atproto.space.defs#repoRemoved';
    if (item.spaceRev && (!highestSpaceRev || item.spaceRev > highestSpaceRev)) {
      highestSpaceRev = item.spaceRev;
    }
    await env.DB.prepare(
      `INSERT INTO space_writers (space_uri, repo_did, repo_rev, space_rev, commit_data, removed, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(space_uri, repo_did) DO UPDATE SET
         repo_rev = COALESCE(excluded.repo_rev, space_writers.repo_rev),
         space_rev = excluded.space_rev,
         commit_data = COALESCE(excluded.commit_data, space_writers.commit_data),
         removed = excluded.removed,
         updated_at = excluded.updated_at`,
    ).bind(
      spaceUri,
      item.repo,
      item.repoRev || null,
      item.spaceRev || null,
      item.data ? JSON.stringify(item.data) : null,
      isRemoved ? 1 : 0,
      nowIso,
    ).run();

    if (isRemoved) {
      await env.DB.prepare('UPDATE comments SET deleted = 1 WHERE space_uri = ? AND author_did = ?').bind(spaceUri, item.repo).run();
    } else {
      await syncSingleRepo(env, spaceUri, item.repo, credCtx);
      await env.DB.prepare(
        'UPDATE space_writers SET last_synced_rev = ?, updated_at = ? WHERE space_uri = ? AND repo_did = ?',
      ).bind(item.repoRev || null, nowIso, spaceUri, item.repo).run();
      syncedCount++;
    }
  }

  // Authority is implicitly in the writer set even if not listed yet when empty/new.
  if (repos.length === 0) {
    try { await syncSingleRepo(env, spaceUri, parsed.spaceAuthority, credCtx); } catch { /* ignore if empty */ }
  }

  await env.DB.prepare(
    'UPDATE space_state SET space_rev = COALESCE(?, space_rev), last_sync_at = ?, last_sync_error = NULL WHERE space_uri = ?',
  ).bind(highestSpaceRev, nowIso, spaceUri).run();

  return { spaceUri, writersSeen: repos.length, syncedRepos: syncedCount, spaceRev: highestSpaceRev };
}

/* ── Space Host Sync Webhook Handlers ── */

export async function handleConfirmRegistration(request, env) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const body = await request.json().catch(() => null);
  const { space, token, challenge } = body || {};
  if (!space || !token || !challenge || !env.DB) {
    return Response.json({ error: 'InvalidRequest' }, { status: 400 });
  }
  const row = await env.DB.prepare('SELECT notify_token FROM space_state WHERE space_uri = ?').bind(space).first();
  if (!row || row.notify_token !== token) {
    return Response.json({ error: 'NotAuthorized' }, { status: 403 });
  }
  return Response.json({ challenge: String(challenge) });
}

export async function handleNotifySpaceUpdate(request, env) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const body = await request.json().catch(() => null);
  const { space, token, update } = body || {};
  if (!space || !token || !update || !env.DB) {
    return Response.json({ error: 'InvalidRequest' }, { status: 400 });
  }
  const row = await env.DB.prepare('SELECT * FROM space_state WHERE space_uri = ?').bind(space).first();
  if (!row || row.notify_token !== token) {
    return Response.json({ error: 'NotAuthorized' }, { status: 403 });
  }

  const nowIso = new Date().toISOString();
  const t = update.$type || '';

  if (t.endsWith('#registrationExpired')) {
    await env.DB.prepare('UPDATE space_state SET credential_exp = 0 WHERE space_uri = ?').bind(space).run();
    return Response.json({ ok: true });
  }

  if (t.endsWith('#spaceDeleted')) {
    await env.DB.prepare('UPDATE space_state SET initialized = 0, credential = NULL, credential_exp = 0 WHERE space_uri = ?').bind(space).run();
    return Response.json({ ok: true });
  }

  if (t.endsWith('#repoRemoved') && update.repo) {
    await env.DB.prepare(
      `INSERT INTO space_writers (space_uri, repo_did, space_rev, removed, updated_at)
       VALUES (?, ?, ?, 1, ?)
       ON CONFLICT(space_uri, repo_did) DO UPDATE SET removed = 1, space_rev = excluded.space_rev, updated_at = excluded.updated_at`,
    ).bind(space, update.repo, update.spaceRev || null, nowIso).run();
    await env.DB.prepare('UPDATE comments SET deleted = 1 WHERE space_uri = ? AND author_did = ?').bind(space, update.repo).run();
    if (update.spaceRev) {
      await env.DB.prepare('UPDATE space_state SET space_rev = ?, last_sync_at = ? WHERE space_uri = ?').bind(update.spaceRev, nowIso, space).run();
    }
    return Response.json({ ok: true });
  }

  if (update.repo) {
    await env.DB.prepare(
      `INSERT INTO space_writers (space_uri, repo_did, repo_rev, space_rev, commit_data, removed, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)
       ON CONFLICT(space_uri, repo_did) DO UPDATE SET
         repo_rev = excluded.repo_rev,
         space_rev = excluded.space_rev,
         commit_data = COALESCE(excluded.commit_data, space_writers.commit_data),
         removed = 0,
         updated_at = excluded.updated_at`,
    ).bind(
      space,
      update.repo,
      update.repoRev || null,
      update.spaceRev || null,
      update.data ? JSON.stringify(update.data) : null,
      nowIso,
    ).run();

    // Sync immediately if we have a valid cached credential (works for publicRead spaces or pre-authorized forum spaces).
    const nowSec = Math.floor(Date.now() / 1000);
    if (row.credential && Number(row.credential_exp || 0) > nowSec + 10 && row.credential_priv_jwk) {
      try {
        const privateKey = await importP256PrivateKey(JSON.parse(row.credential_priv_jwk));
        await syncSingleRepo(env, space, update.repo, { credential: row.credential, privateKey });
        await env.DB.prepare(
          'UPDATE space_writers SET last_synced_rev = ?, updated_at = ? WHERE space_uri = ? AND repo_did = ?',
        ).bind(update.repoRev || null, nowIso, space, update.repo).run();
      } catch (err) {
        await env.DB.prepare('UPDATE space_state SET last_sync_error = ? WHERE space_uri = ?')
          .bind(String(err.message || err).slice(0, 300), space).run();
      }
    }
    if (update.spaceRev) {
      await env.DB.prepare('UPDATE space_state SET space_rev = ?, last_sync_at = ? WHERE space_uri = ?').bind(update.spaceRev, nowIso, space).run();
    }
  }

  return Response.json({ ok: true });
}
