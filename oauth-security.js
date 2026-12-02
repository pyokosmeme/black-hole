// Shared by both Worker session readers. Older sessions were not identity-validated.
export const AUTH_SESSION_VERSION = 2;

export function oauthUrl(value, { originOnly = false } = {}) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Invalid OAuth URL');
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  // Only HTTPS DNS names on the default port. Literal addresses (including
  // URL-normalized decimal/hex IPv4), local names, credentials and fragments
  // are never valid discovery or credential destinations for this client.
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
      !host.includes('.') || host.endsWith('.') || /^[\d.]+$/.test(host) || host.includes(':') ||
      !/^[a-z0-9.-]+$/.test(host) ||
      /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid)$/.test(host) ||
      host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
    throw new Error('Unsafe OAuth URL');
  }
  if (originOnly && (url.pathname !== '/' || url.search)) throw new Error('Expected an OAuth server origin');
  return originOnly ? url.origin : url.href;
}

export async function oauthFetch(url, init = {}) {
  // Workers native fetch owns DNS/network routing and TLS verification. Never
  // follow a redirect with a code verifier, refresh token or DPoP proof.
  // Workers rejects redirect: 'error'; 'manual' plus the 3xx check is equivalent.
  const response = await fetch(oauthUrl(url), {
    ...init, redirect: 'manual', signal: AbortSignal.timeout(15_000),
  });
  if (response.status >= 300 && response.status < 400) throw new Error('OAuth redirect refused');
  return response;
}

export async function oauthText(response) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 128_000) throw new Error('OAuth response too large');
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

export async function oauthJson(url) {
  const response = await oauthFetch(url);
  if (!response.ok) throw new Error('OAuth discovery failed');
  return JSON.parse(await oauthText(response));
}

const SPACE_DEFAULT_ACTIONS = ['read', 'create', 'update', 'delete'];
const SPACE_VALID_ACTIONS = new Set(['read_self', 'read', 'create', 'update', 'delete']);
const SPACE_VALID_MANAGE = new Set(['create', 'update', 'delete']);
const SPACE_KNOWN_KEYS = new Set(['authority', 'skey', 'collection', 'action', 'manage']);
const NSID_RE = /^[a-zA-Z](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function parseSpaceScopeToken(token, expectedDid) {
  if (!token.startsWith('space:')) return null;
  const rest = token.slice('space:'.length);
  const qIdx = rest.indexOf('?');
  const spaceType = qIdx === -1 ? rest : rest.slice(0, qIdx);
  if (spaceType !== '*' && !NSID_RE.test(spaceType)) return null;

  const params = new URLSearchParams(qIdx === -1 ? '' : rest.slice(qIdx + 1));
  for (const key of params.keys()) {
    if (!SPACE_KNOWN_KEYS.has(key)) return null;
  }

  const authorities = params.getAll('authority');
  if (authorities.length > 1) return null;
  let authority = authorities[0] ?? 'self';
  if (authority === 'self') authority = expectedDid;
  if (authority !== '*' && !/^did:[a-z0-9]+:[a-zA-Z0-9._:%-]+$/.test(authority)) return null;

  const skeys = params.getAll('skey');
  if (skeys.length > 1) return null;
  const skey = skeys[0] ?? '*';
  if (!skey) return null;

  const collections = params.getAll('collection');
  for (const c of collections) {
    if (c !== '*' && !NSID_RE.test(c)) return null;
  }

  const rawActions = params.getAll('action');
  const actions = new Set();
  for (const a of (rawActions.length ? rawActions : SPACE_DEFAULT_ACTIONS)) {
    if (!SPACE_VALID_ACTIONS.has(a)) return null;
    actions.add(a);
  }

  const manages = new Set();
  for (const m of params.getAll('manage')) {
    if (!SPACE_VALID_MANAGE.has(m)) return null;
    manages.add(m);
  }

  return { spaceType, authority, skey, collections, actions, manages };
}

function spaceScopeCoveredBy(granted, requested) {
  if (requested.spaceType !== '*' && granted.spaceType !== requested.spaceType) return false;
  if (requested.authority !== '*' && granted.authority !== requested.authority) return false;
  if (requested.skey !== '*' && granted.skey !== requested.skey) return false;
  for (const m of granted.manages) {
    if (!requested.manages.has(m)) return false;
  }
  for (const a of granted.actions) {
    if (!requested.actions.has(a) && !(a === 'read_self' && requested.actions.has('read'))) return false;
  }
  if (requested.collections.length > 0) {
    if (!requested.collections.includes('*')) {
      if (granted.collections.includes('*')) return false;
      const allowed = new Set(requested.collections);
      if (granted.collections.some(c => !allowed.has(c))) return false;
    }
  } else if (granted.collections.includes('*')) {
    return false;
  }
  return true;
}

export function grantedScope(data, expectedDid, requestedScope) {
  if (data?.sub !== expectedDid || typeof data.access_token !== 'string' || !data.access_token ||
      String(data.token_type).toLowerCase() !== 'dpop' || typeof data.scope !== 'string') {
    throw new Error('Invalid OAuth token identity or type');
  }
  const scopes = [...new Set(data.scope.split(/\s+/).filter(Boolean))];
  const requestedTokens = String(requestedScope).split(/\s+/).filter(Boolean);
  const exactRequested = new Set(requestedTokens.filter(token => !token.startsWith('space:')));
  const requestedSpaces = requestedTokens
    .map(token => parseSpaceScopeToken(token, expectedDid))
    .filter(Boolean);

  if (!scopes.includes('atproto') || scopes.some(scope => {
    if (!scope.startsWith('space:')) return !exactRequested.has(scope);
    const parsed = parseSpaceScopeToken(scope, expectedDid);
    return !parsed || !requestedSpaces.some(req => spaceScopeCoveredBy(parsed, req));
  })) {
    throw new Error('Invalid OAuth grant');
  }
  return scopes.join(' ');
}
