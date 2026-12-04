import { handleContentRequest } from './worker-content.js';
import { getLabelerDidKey, handleLabelerRequest, LABELER_DID } from './labeler.js';
import { PUBLIC_PREFIXES, refreshPublicIndex, patchPublicIndex } from './public-index.js';
import { AUTH_SESSION_VERSION, oauthUrl, oauthFetch, oauthText, oauthJson, grantedScope } from './oauth-security.js';
import {
  COMMENTS_SPACE_TYPE,
  FORUM_SPACE_TYPE,
  commentsSpaceUri,
  forumSpaceUri,
  getAuthorityDid,
  handleConfirmRegistration,
  handleNotifySpaceUpdate,
  syncSpaceIncremental,
} from './space-protocol.js';
import { handleCommentsRequest } from './worker-comments.js';
import { handleForumRequest } from './worker-forums.js';

// ── Shared helpers ──

const CLIENT_ID = 'https://lastnpcalex.agency/client-metadata.json';
const FORUM_HOST = 'forums.lastnpcalex.agency';
const FORUM_ORIGIN = `https://${FORUM_HOST}`;
const FORUM_CLIENT_ID = `${FORUM_ORIGIN}/oauth-client-metadata.json`;
const SCOPE = 'atproto transition:generic';
const IDENTITY_SCOPE = 'identity:*';
const BSKY_PUBLIC = 'https://public.api.bsky.app';
const BSKY_SOCIAL = 'https://bsky.social';
const LIKE_TYPE = 'agency.lastnpcalex.like';
const PLAYER_TYPE = 'agency.lastnpcalex.player';
const CREATE_TYPES = ['agency.lastnpcalex.comment', 'agency.lastnpcalex.like', 'agency.lastnpcalex.hide', 'agency.lastnpcalex.sentiment'];
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;
const STATE_TTL = 15 * 60 * 1000;
const DEFAULT_ORIGIN = 'https://lastnpcalex.agency';
const LABELER_SERVICE_TYPE = 'app.bsky.labeler.service';
const LABELER_LIKE_URI = `at://${LABELER_DID}/${LABELER_SERVICE_TYPE}/self`;
const LABELER_LIKE_MARKER_PREFIX = 'labeler:liked-player:';

function isForumHost(request) {
  try {
    return new URL(request.url).hostname.toLowerCase() === FORUM_HOST;
  } catch {
    return false;
  }
}

function clientIdForRequest(request) {
  return isForumHost(request) ? FORUM_CLIENT_ID : CLIENT_ID;
}

function corsHeaders(request) {
  const requestedOrigin = request?.headers?.get('Origin');
  const requestOrigin = request?.url ? new URL(request.url).origin : DEFAULT_ORIGIN;
  const allowedOrigin = requestOrigin === FORUM_ORIGIN ? FORUM_ORIGIN : DEFAULT_ORIGIN;
  const origin = !requestedOrigin || requestedOrigin === allowedOrigin || requestedOrigin === requestOrigin
    ? (requestedOrigin || requestOrigin)
    : allowedOrigin;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Cookie',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Expose-Headers': 'Location, X-Forum-Ui-Version',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
  };
}

function sameOriginMutation(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  const requestOrigin = request.url ? new URL(request.url).origin : DEFAULT_ORIGIN;
  if (requestOrigin === FORUM_ORIGIN) return origin === FORUM_ORIGIN;
  return origin === DEFAULT_ORIGIN;
}

function safeReturnTo(value, request) {
  if (!value) return undefined;
  try {
    const target = new URL(value, request.url);
    const requestOrigin = new URL(request.url).origin;
    if (target.origin !== requestOrigin) return undefined;
    return target.toString();
  } catch {
    return undefined;
  }
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

async function getSession(env, request) {
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/(?:^|;\s*)session=([^;]+)/);
  if (!match) return null;
  const raw = await env.SESSIONS.get(`session:${match[1]}`);
  if (!raw) return null;
  try {
    const session = JSON.parse(raw);
    return session.authVersion === AUTH_SESSION_VERSION ? session : null;
  } catch { return null; }
}

async function importKeyPair(privateKeyJwk, publicKeyJwk) {
  return {
    privateKey: await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', alg: 'ES256', ...privateKeyJwk }, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']),
    publicKey: await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', alg: 'ES256', ...publicKeyJwk }, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify']),
  };
}

async function createDpopProof(privateKey, publicKey, method, url, accessToken, nonce) {
  const jwk = canonicalEcJwk(await crypto.subtle.exportKey('jwk', publicKey));
  const header = { alg: 'ES256', typ: 'dpop+jwt', jwk };
  const payload = {
    jti: crypto.randomUUID(),
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 60,
    aud: new URL(url).origin,
    htm: method,
    htu: url,
  };
  if (accessToken) {
    const ath = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(accessToken));
    payload.ath = base64url(new Uint8Array(ath));
  }
  if (nonce) payload.nonce = nonce;
  const h = base64url(new TextEncoder().encode(JSON.stringify(header)));
  const p = base64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(h + '.' + p)
  );
  return h + '.' + p + '.' + base64url(new Uint8Array(sig));
}

function canonicalEcJwk(jwk) {
  // RFC 7638: only required members, lex order
  return { crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y };
}

async function jwkThumbprint(publicKey) {
  const jwk = await crypto.subtle.exportKey('jwk', publicKey);
  const canon = JSON.stringify(canonicalEcJwk(jwk));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canon));
  return base64url(new Uint8Array(hash));
}

async function generatePkce() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64url(new Uint8Array(hash));
  return { verifier, challenge };
}

async function oauthPost(privateKey, publicKey, url, body) {
  const send = async nonce => oauthFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'DPoP': await createDpopProof(privateKey, publicKey, 'POST', url, null, nonce),
    },
    body: body.toString(),
  });
  let response = await send();
  let text = await oauthText(response);
  const nonce = response.headers.get('dpop-nonce');
  if (!response.ok && nonce && text.includes('use_dpop_nonce')) {
    response = await send(nonce);
    text = await oauthText(response);
  }
  return { response, text };
}

async function resolveHandle(handle) {
  const { did } = await oauthJson(`${BSKY_PUBLIC}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(handle)}`);
  let doc = null;
  if (/^did:plc:[a-z0-9]+$/.test(did)) {
    doc = await oauthJson(`https://plc.directory/${did}`);
  } else if (typeof did === 'string' && did.startsWith('did:web:')) {
    const host = did.slice('did:web:'.length);
    if (host.includes(':') || host.includes('/') || host.includes('%')) throw new Error('Unsupported web DID');
    doc = await oauthJson(`${oauthUrl(`https://${host}`, { originOnly: true })}/.well-known/did.json`);
  }
  if (!doc || doc.id !== did || !doc.alsoKnownAs?.includes(`at://${handle}`)) throw new Error('DID does not confirm this handle');
  const svc = (doc?.service || []).find(s => s.id === '#atproto_pds' || s.type === 'AtprotoPersonalDataServer');
  const pds = oauthUrl(svc?.serviceEndpoint, { originOnly: true });
  return { did, pds };
}

async function discoverAuthServer(pds) {
  const resource = await oauthJson(`${pds}/.well-known/oauth-protected-resource`);
  if (resource.resource !== pds || !Array.isArray(resource.authorization_servers) || !resource.authorization_servers.length) {
    throw new Error('Invalid PDS OAuth metadata');
  }
  const issuer = oauthUrl(resource.authorization_servers[0], { originOnly: true });
  const metadata = await oauthJson(`${issuer}/.well-known/oauth-authorization-server`);
  if (metadata.issuer !== issuer || !metadata.scopes_supported?.includes('atproto')) throw new Error('OAuth issuer mismatch');
  return {
    issuer,
    authorizationEndpoint: oauthUrl(metadata.authorization_endpoint),
    tokenEndpoint: oauthUrl(metadata.token_endpoint),
    parEndpoint: oauthUrl(metadata.pushed_authorization_request_endpoint),
  };
}

function jsonResponse(data, status, request) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign({}, corsHeaders(request || { headers: { get: () => DEFAULT_ORIGIN } }), {
      'Content-Type': 'application/json',
    }),
  });
}

// ── Route handlers ──

async function areSpaceLexiconsReady(env) {
  if (!env?.DB) return true;
  try {
    const row = await env.DB.prepare(
      "SELECT 1 AS ok FROM space_state WHERE space_uri IN ('meta:lexicons', ?, ?) AND initialized = 1 LIMIT 1",
    ).bind(commentsSpaceUri(env), forumSpaceUri(env)).first();
    return Boolean(row?.ok);
  } catch {
    return false;
  }
}

async function handleLogin(request, env) {
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, request);
  if (!sameOriginMutation(request)) return jsonResponse({ error: 'Origin not allowed' }, 403, request);
  const body = await request.json();
  const handle = typeof body?.handle === 'string' ? body.handle.trim().replace(/^@+/, '').toLowerCase() : '';
  if (!handle || handle.length > 253 || !/^[a-z0-9.-]+$/.test(handle)) return jsonResponse({ error: 'Valid handle required' }, 400, request);
  try {
    const { did, pds } = await resolveHandle(handle);
    const identityUpgrade = body?.identityUpgrade === true;
    const adminDids = String(env.ADMIN_DIDS || '').split(',').map(v => v.trim()).filter(Boolean);
    if (identityUpgrade && !adminDids.includes(did)) {
      return jsonResponse({ error: 'Only an administrator can authorize a labeler identity upgrade' }, 403, request);
    }
    const authorityDid = getAuthorityDid(env);
    const commentsScope = `space:${COMMENTS_SPACE_TYPE}?authority=${authorityDid}`;
    const forumScope = `space:${FORUM_SPACE_TYPE}?authority=${authorityDid}`;
    const requestedProfile = typeof body?.scopeProfile === 'string' ? body.scopeProfile : '';
    let scope;
    if (identityUpgrade) {
      scope = `${SCOPE} ${IDENTITY_SCOPE}`;
    } else if (requestedProfile === 'basic') {
      scope = SCOPE;
    } else if (requestedProfile === 'owner-manage') {
      if (did !== authorityDid) {
        return jsonResponse({ error: 'Only the space owner can authorize space management permissions.' }, 403, request);
      }
      if (!(await areSpaceLexiconsReady(env))) {
        return jsonResponse({ error: 'Publish Space Lexicons first (Step 1) before authorizing Space Management.' }, 409, request);
      }
      scope = `${SCOPE} ${commentsScope}&manage=create&manage=update ${forumScope}&manage=create&manage=update`;
    } else if (requestedProfile === 'forum' || isForumHost(request)) {
      const lexReady = await areSpaceLexiconsReady(env);
      if (!lexReady) {
        if (did === authorityDid) {
          scope = SCOPE;
        } else {
          return jsonResponse({ error: 'This private forum Space has not been initialized by the owner yet.' }, 503, request);
        }
      } else {
        scope = did === authorityDid
          ? `${SCOPE} ${commentsScope}&manage=create&manage=update ${forumScope}&manage=create&manage=update`
          : `atproto ${forumScope}`;
      }
    } else {
      const lexReady = await areSpaceLexiconsReady(env);
      scope = lexReady ? `${SCOPE} ${commentsScope}` : SCOPE;
    }

    const clientId = clientIdForRequest(request);
    const discovery = await discoverAuthServer(pds);
    const authServer = discovery.issuer;
    const { verifier, challenge } = await generatePkce();
    const keyPair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']
    );
    const [privateKeyJwk, publicKeyJwk] = await Promise.all([
      crypto.subtle.exportKey('jwk', keyPair.privateKey),
      crypto.subtle.exportKey('jwk', keyPair.publicKey),
    ]);
    // Ensure JWKs have all required fields for re-import
    privateKeyJwk.kty = 'EC';
    privateKeyJwk.crv = 'P-256';
    privateKeyJwk.alg = 'ES256';
    publicKeyJwk.kty = 'EC';
    publicKeyJwk.crv = 'P-256';
    publicKeyJwk.alg = 'ES256';
    const thumbprint = await jwkThumbprint(keyPair.publicKey);
    const state = crypto.randomUUID();
    const stateData = {
      codeVerifier: verifier, privateKeyJwk, publicKeyJwk, authServer,
      tokenEndpoint: discovery.tokenEndpoint,
      clientId,
      redirectUri: `${new URL(request.url).origin}/api/oauth/callback`,
      handle, did, pds, createdAt: Date.now(),
      returnTo: safeReturnTo(body?.returnTo, request),
      scope,
      identityUpgrade,
    };
    await env.SESSIONS.put(`state:${state}`, JSON.stringify(stateData), { expirationTtl: 900 });

    // Pushed Authorization Request (PAR) — bsky.social requires it
    const parUrl = discovery.parEndpoint;
    const parBody = new URLSearchParams({
      client_id: clientId,
      redirect_uri: stateData.redirectUri,
      response_type: 'code',
      scope: stateData.scope,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      dpop_jkt: thumbprint,
      login_hint: handle,
    });
    const { response: parRes, text: parText } = await oauthPost(keyPair.privateKey, keyPair.publicKey, parUrl, parBody);
    if (!parRes.ok) {
      throw new Error(`Authorization request failed (${parRes.status})`);
    }
    const parData = JSON.parse(parText);
    if (typeof parData.request_uri !== 'string' || !parData.request_uri.startsWith('urn:ietf:params:oauth:request_uri:')) throw new Error('Invalid pushed authorization response');
    const authorizeUrl = new URL(discovery.authorizationEndpoint);
    authorizeUrl.searchParams.set('client_id', clientId);
    authorizeUrl.searchParams.set('request_uri', parData.request_uri);
    return jsonResponse({ redirect_url: authorizeUrl.toString() }, 200, request);
  } catch (e) {
    return jsonResponse({ error: e.message }, 500, request);
  }
}

async function handleCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');

  if (!state) return jsonResponse({ error: 'Missing state' }, 400, request);

  const stateRaw = await env.SESSIONS.get(`state:${state}`);
  if (!stateRaw) return jsonResponse({ error: 'Invalid state' }, 400, request);
  const stateData = JSON.parse(stateRaw);

  // OAuth state is single-use, regardless of whether authorization succeeds.
  await env.SESSIONS.delete(`state:${state}`);

  if (Date.now() - stateData.createdAt > STATE_TTL) {
    return jsonResponse({ error: 'State expired' }, 400, request);
  }

  if (error) {
    const redirectUrl = new URL(stateData.returnTo || `${url.origin}/`);
    redirectUrl.searchParams.set('auth_error', error);
    return new Response(null, {
      status: 302,
      headers: {
        'Location': redirectUrl.toString(),
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  }
  if (!code) return jsonResponse({ error: 'Missing code' }, 400, request);
  if (url.searchParams.get('iss') !== stateData.authServer) return jsonResponse({ error: 'OAuth issuer mismatch' }, 400, request);
  try {
    const { privateKey, publicKey } = await importKeyPair(stateData.privateKeyJwk, stateData.publicKeyJwk);
    const clientId = stateData.clientId || clientIdForRequest(request);
    const tokenUrl = stateData.tokenEndpoint;
    const tokenBody = new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: stateData.redirectUri,
      client_id: clientId, code_verifier: stateData.codeVerifier,
      dpop_jkt: await jwkThumbprint(publicKey),
    });
    const { response: tokenRes, text: tokenText } = await oauthPost(privateKey, publicKey, tokenUrl, tokenBody);
    if (!tokenRes.ok) {
      return jsonResponse({ error: 'Token exchange failed' }, 502, request);
    }
    const tokenData = JSON.parse(tokenText);
    const scope = grantedScope(tokenData, stateData.did, stateData.scope || SCOPE);
    const sessionId = crypto.randomUUID();
    const sessionData = {
      accessToken: tokenData.access_token, refreshToken: tokenData.refresh_token,
      did: stateData.did, handle: stateData.handle, pds: stateData.pds,
      authServer: stateData.authServer,
      tokenEndpoint: tokenUrl,
      clientId,
      authVersion: AUTH_SESSION_VERSION,
      privateKeyJwk: stateData.privateKeyJwk, publicKeyJwk: stateData.publicKeyJwk,
      scope,
      identityUpgrade: stateData.identityUpgrade === true && scope.split(/\s+/).includes(IDENTITY_SCOPE),
      createdAt: Date.now(),
    };
    await env.SESSIONS.put(`session:${sessionId}`, JSON.stringify(sessionData), { expirationTtl: SESSION_MAX_AGE });
    const cookie = `session=${sessionId}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_MAX_AGE}`;
    const redirectUrl = new URL(stateData.returnTo || `${url.origin}/`);
    return new Response(null, {
      status: 302,
      headers: {
        'Location': redirectUrl.toString(),
        'Set-Cookie': cookie,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch (err) {
    console.error('[oauth callback]', err?.message || err);
    return jsonResponse({ error: 'OAuth callback failed' }, 500, request);
  }
}

async function handleLogout(request, env) {
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, request);
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/(?:^|;\s*)session=([^;]+)/);
  if (match) await env.SESSIONS.delete(`session:${match[1]}`);
  return new Response(JSON.stringify({ logged_out: true }), {
    status: 200,
    headers: Object.assign({}, corsHeaders(request), {
      'Content-Type': 'application/json',
      'Set-Cookie': 'session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0',
    }),
  });
}

async function handleSession(request, env) {
  const session = await getSession(env, request);
  if (!session) return jsonResponse({ error: 'Not authenticated' }, 401, request);
  return jsonResponse({
    did: session.did, handle: session.handle,
    pds: session.pds, loggedInAt: session.createdAt,
    scope: session.scope || SCOPE,
    identityUpgrade: session.identityUpgrade === true,
  }, 200, request);
}

/**
 * OAuth access tokens are short-lived (minutes). When one expires
 * ("exp" claim timestamp check failed), rotate it via the stored
 * refresh token and persist the rotated pair back into the session KV.
 */
async function refreshAccessToken(env, request, session) {
  if (!session.refreshToken) return null;
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/(?:^|;\s*)session=([^;]+)/);
  if (!match) return null;
  const sessionId = match[1];
  const { privateKey, publicKey } = await importKeyPair(session.privateKeyJwk, session.publicKeyJwk);
  const tokenUrl = session.tokenEndpoint;
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: session.refreshToken,
    client_id: session.clientId || clientIdForRequest(request),
  });
  let result;
  try { result = await oauthPost(privateKey, publicKey, tokenUrl, body); } catch { return null; }
  if (!result.response.ok) return null;
  let data;
  let scope;
  try {
    data = JSON.parse(result.text);
    scope = grantedScope(data, session.did, session.scope);
  } catch { return null; }
  session.accessToken = data.access_token;
  session.refreshToken = data.refresh_token || session.refreshToken;
  session.scope = scope;
  const raw = await env.SESSIONS.get('session:' + sessionId);
  if (raw) {
    try {
      const stored = JSON.parse(raw);
      stored.accessToken = session.accessToken;
      stored.refreshToken = session.refreshToken;
      stored.scope = scope;
      await env.SESSIONS.put('session:' + sessionId, JSON.stringify(stored), { expirationTtl: SESSION_MAX_AGE });
    } catch { /* keep going with in-memory tokens */ }
  }
  return session.accessToken;
}

/** dpopFetch with automatic access-token refresh + retry on expiry. */
async function authedDpopFetch(request, env, session, method, url, bodyJson) {
  const { privateKey, publicKey } = await importKeyPair(session.privateKeyJwk, session.publicKeyJwk);
  let result = await dpopFetch(privateKey, publicKey, session.accessToken, method, url, bodyJson);
  if (!result.ok && result.status === 401 && /invalid_token|"exp"|expired/i.test(result.text)) {
    const fresh = await refreshAccessToken(env, request, session);
    if (fresh) result = await dpopFetch(privateKey, publicKey, fresh, method, url, bodyJson);
    else result = { ok: false, status: 401, text: '{"error":"session_expired","message":"OAuth tokens expired and the refresh grant is dead — sign out and back in"}' };
  }
  return result;
}

async function dpopFetch(privateKey, publicKey, accessToken, method, url, bodyJson) {
  const doFetch = async (nonce) => {
    const proof = await createDpopProof(privateKey, publicKey, method, url, accessToken, nonce);
    return oauthFetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `DPoP ${accessToken}`,
        'DPoP': proof,
      },
      body: bodyJson ? JSON.stringify(bodyJson) : undefined,
    });
  };
  let res = await doFetch();
  if (!res.ok) {
    const text = await res.text();
    const nonce = res.headers.get('dpop-nonce');
    if (text.includes('use_dpop_nonce') && nonce) {
      res = await doFetch(nonce);
      const retryText = await res.text();
      return { ok: res.ok, status: res.status, text: retryText };
    }
    return { ok: false, status: res.status, text };
  }
  return { ok: true, status: res.status, text: await res.text() };
}

async function handleCreateRecord(request, env) {
  const session = await getSession(env, request);
  if (!session) return jsonResponse({ error: 'Not authenticated' }, 401, request);
  const { privateKey, publicKey } = await importKeyPair(session.privateKeyJwk, session.publicKeyJwk);
  const body = await request.json();

  // Only the site's own lexicon collections may be written through this proxy
  if (!CREATE_TYPES.includes(body?.collection)) {
    return jsonResponse({ error: 'collection not allowed' }, 400, request);
  }

  // Prevent duplicate likes: check if user already liked this target
  if (body.collection === LIKE_TYPE && body.record?.targetUri) {
    const checkUrl = new URL(`${BSKY_SOCIAL}/xrpc/com.atproto.repo.listRecords`);
    checkUrl.searchParams.set('repo', session.did);
    checkUrl.searchParams.set('collection', LIKE_TYPE);
    checkUrl.searchParams.set('limit', '100');
    const checkRes = await fetch(checkUrl.toString());
    if (checkRes.ok) {
      const data = await checkRes.json();
      const exists = (data.records || []).some(r => r.value?.targetUri === body.record.targetUri);
      if (exists) return jsonResponse({ uri: '', duplicate: true }, 200, request);
    }
  }

  const url = `${session.pds}/xrpc/com.atproto.repo.createRecord`;
  const result = await authedDpopFetch(request, env, session, 'POST', url, {
    repo: session.did, collection: body.collection, rkey: body.rkey, record: body.record,
  });
  if (!result.ok) return jsonResponse({ error: result.text }, result.status, request);
  return jsonResponse(JSON.parse(result.text), 200, request);
}

async function handleDeleteRecord(request, env) {
  const session = await getSession(env, request);
  if (!session) return jsonResponse({ error: 'Not authenticated' }, 401, request);
  const body = await request.json();
  const match = typeof body?.uri === 'string' && body.uri.match(/^at:\/\/([^/]+)\/([^/]+)\/([a-zA-Z0-9._~:-]{1,512})$/);
  if (!match) return jsonResponse({ error: 'Invalid record URI' }, 400, request);
  const [, repo, collection, rkey] = match;
  if (repo !== session.did || !CREATE_TYPES.includes(collection) || rkey === '.' || rkey === '..') {
    return jsonResponse({ error: 'Only your own site records may be deleted' }, 403, request);
  }
  const url = `${session.pds}/xrpc/com.atproto.repo.deleteRecord`;
  const result = await authedDpopFetch(request, env, session, 'POST', url, {
    repo, collection, rkey,
  });
  if (!result.ok) return jsonResponse({ error: result.text }, result.status, request);
  return jsonResponse({ deleted: true }, 200, request);
}

/**
 * Upsert (idempotent overwrite) restricted to the game opt-in lexicon:
 *   agency.lastnpcalex.player / rkey "self" — one record per account,
 *   playerCharacter: 1 (opted in) or 0 (opted out). Pressing yes/no simply
 *   rewrites the single record via com.atproto.repo.putRecord.
 */
async function handlePutRecord(request, env) {
  const session = await getSession(env, request);
  if (!session) return jsonResponse({ error: 'Not authenticated' }, 401, request);
  const { privateKey, publicKey } = await importKeyPair(session.privateKeyJwk, session.publicKeyJwk);
  const body = await request.json();

  if (body?.collection !== PLAYER_TYPE || body?.rkey !== 'self') {
    return jsonResponse({ error: 'putRecord is restricted to agency.lastnpcalex.player with rkey "self"' }, 400, request);
  }
  const pc = body?.record?.playerCharacter;
  if (pc !== 0 && pc !== 1) {
    return jsonResponse({ error: 'playerCharacter must be 0 or 1' }, 400, request);
  }

  // Server-built record: the client chooses playerCharacter; everything else
  // (type, handle, timestamp) comes from the session/clock, not the request.
  const record = {
    $type: PLAYER_TYPE, playerCharacter: pc,
    handle: session.handle || '',
    createdAt: new Date().toISOString(),
  };
  const url = `${session.pds}/xrpc/com.atproto.repo.putRecord`;
  const result = await authedDpopFetch(request, env, session, 'POST', url, {
    repo: session.did, collection: PLAYER_TYPE, rkey: 'self', record,
  });
  if (!result.ok) return jsonResponse({ error: result.text }, result.status, request);
  try {
    await env.SESSIONS.put(`player:${session.did}`, JSON.stringify({
      did: session.did,
      handle: session.handle || '',
      playerCharacter: pc,
      updatedAt: new Date().toISOString(),
    }));
  } catch { /* index failure must not fail the record write */ }
  try {
    return jsonResponse(JSON.parse(result.text), 200, request);
  } catch {
    return jsonResponse({ ok: true }, 200, request);
  }
}

/**
 * Admin-only: (re)write the app.bsky.labeler.service/self record in the
 * admin's own repo, pointing it at the worker-hosted labeler service
 * (did:web:lastnpcalex.agency). The labeler record is a normal repo
 * record, so this flows through the admin's own OAuth session.
 */
/**
 * The two shipped label values. Definitions ride inside the labeler
 * service record so subscribers get proper cards in Moderation settings:
 * the pill icon is the labeler account's avatar; the emoji on Player
 * Character rides in the locale name (clients render names as pill text).
 */
const LABEL_VALUE_DEFINITIONS = [
  {
    identifier: 'non-player-character',
    severity: 'inform',
    blurs: 'none',
    defaultSetting: 'warn',
    adultOnly: false,
    locales: [{
      lang: 'en',
      name: 'Non-Player Character',
      description: 'This account is an NPC on lastnpcalex.agency — part of the world, not an opted-in player.',
    }],
  },
  {
    identifier: 'player-character',
    severity: 'inform',
    blurs: 'none',
    defaultSetting: 'warn',
    adultOnly: false,
    locales: [{
      lang: 'en',
      name: '🗣️ Player Character',
      description: 'This account is an opted-in player character on lastnpcalex.agency.',
    }],
  },
];
const DEFAULT_LABEL_VALUES = ['non-player-character', 'player-character'];

function isAdminSession(env, session) {
  const adminDids = String(env.ADMIN_DIDS || '').split(',').map(v => v.trim()).filter(Boolean);
  return !!session && adminDids.includes(session.did);
}

function isLabelerOwner(session) {
  return !!session && session.did === LABELER_DID;
}

function hasIdentityScope(session) {
  return String(session?.scope || '').split(/\s+/).includes(IDENTITY_SCOPE);
}

function labelerDeclaration(body = {}) {
  const labelValues = Array.isArray(body.labelValues)
    ? body.labelValues.map(v => String(v).trim()).filter(Boolean).slice(0, 100)
    : [];
  if (!labelValues.length) labelValues.push(...DEFAULT_LABEL_VALUES);
  const bodyDefs = Array.isArray(body.labelValueDefinitions) ? body.labelValueDefinitions : [];
  const shipped = LABEL_VALUE_DEFINITIONS.filter(def => !bodyDefs.some(d => d && d.identifier === def.identifier));
  return {
    $type: LABELER_SERVICE_TYPE,
    policies: { labelValues, labelValueDefinitions: [...shipped, ...bodyDefs] },
    subjectTypes: ['account', 'record'],
    subjectCollections: ['app.bsky.actor.profile', 'app.bsky.feed.post'],
    createdAt: new Date().toISOString(),
  };
}

async function writeLabelerDeclaration(request, env, session, body) {
  const record = labelerDeclaration(body);
  const result = await authedDpopFetch(request, env, session, 'POST', `${session.pds}/xrpc/com.atproto.repo.putRecord`, {
    repo: session.did, collection: LABELER_SERVICE_TYPE, rkey: 'self', record,
  });
  if (!result.ok) throw new Error(result.text || 'Unable to write labeler declaration');
  return record;
}

async function handleLabelerIdentityStatus(request, env) {
  if (request.method !== 'GET') return jsonResponse({ error: 'Method not allowed' }, 405, request);
  const session = await getSession(env, request);
  if (!session) return jsonResponse({ error: 'Not authenticated' }, 401, request);
  if (!isAdminSession(env, session)) return jsonResponse({ error: 'Admin only' }, 403, request);
  if (!isLabelerOwner(session)) return jsonResponse({ error: 'Sign in as the labeler account to repair its identity' }, 403, request);
  let didDoc = null;
  try {
    const response = await fetch(`https://plc.directory/${session.did}`);
    if (response.ok) didDoc = await response.json();
  } catch { /* status remains useful without a network lookup */ }
  const methods = didDoc?.verificationMethod || [];
  const services = didDoc?.service || [];
  const labelMethod = methods.find(item => String(item.id || '').endsWith('#atproto_label'));
  const labelService = services.find(item => String(item.id || '').endsWith('#atproto_labeler'));
  const expectedPublicKey = (await getLabelerDidKey(env)).slice('did:key:'.length);
  return jsonResponse({
    did: session.did,
    elevated: hasIdentityScope(session),
    configured: labelMethod?.publicKeyMultibase === expectedPublicKey && labelService?.serviceEndpoint === DEFAULT_ORIGIN,
    labelService: labelService?.serviceEndpoint || null,
  }, 200, request);
}

async function handleRequestPlcCode(request, env) {
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, request);
  if (!sameOriginMutation(request)) return jsonResponse({ error: 'Origin not allowed' }, 403, request);
  const session = await getSession(env, request);
  if (!session) return jsonResponse({ error: 'Not authenticated' }, 401, request);
  if (!isAdminSession(env, session)) return jsonResponse({ error: 'Admin only' }, 403, request);
  if (!isLabelerOwner(session)) return jsonResponse({ error: 'Sign in as the labeler account to repair its identity' }, 403, request);
  if (!hasIdentityScope(session)) return jsonResponse({ error: 'Identity authorization required. Re-authorize through the repair button.' }, 403, request);
  const result = await authedDpopFetch(request, env, session, 'POST', `${session.pds}/xrpc/com.atproto.identity.requestPlcOperationSignature`);
  if (!result.ok) return jsonResponse({ error: result.text }, result.status, request);
  return jsonResponse({ ok: true, message: 'A confirmation code was sent to the account email address.' }, 200, request);
}

async function handleConfirmLabelerIdentity(request, env) {
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, request);
  if (!sameOriginMutation(request)) return jsonResponse({ error: 'Origin not allowed' }, 403, request);
  const session = await getSession(env, request);
  if (!session) return jsonResponse({ error: 'Not authenticated' }, 401, request);
  if (!isAdminSession(env, session)) return jsonResponse({ error: 'Admin only' }, 403, request);
  if (!isLabelerOwner(session)) return jsonResponse({ error: 'Sign in as the labeler account to repair its identity' }, 403, request);
  if (!hasIdentityScope(session)) return jsonResponse({ error: 'Identity authorization required. Re-authorize through the repair button.' }, 403, request);
  const body = await request.json().catch(() => ({}));
  const token = String(body.token || '').trim();
  if (!token) return jsonResponse({ error: 'Email confirmation code required' }, 400, request);

  // Ask the PDS for the complete credentials it expects us to preserve. We
  // refuse to sign if it cannot provide both maps: replacing partial maps can
  // remove the account's PDS or repository key.
  const credentialsResult = await authedDpopFetch(request, env, session, 'GET', `${session.pds}/xrpc/com.atproto.identity.getRecommendedDidCredentials`);
  if (!credentialsResult.ok) return jsonResponse({ error: credentialsResult.text }, credentialsResult.status, request);
  let credentials;
  try { credentials = JSON.parse(credentialsResult.text); } catch { return jsonResponse({ error: 'Invalid DID credentials response' }, 502, request); }
  if (!credentials?.verificationMethods || !credentials?.services) {
    return jsonResponse({ error: 'PDS did not provide complete DID credentials; refusing an unsafe identity update.' }, 502, request);
  }

  const signingKey = await getLabelerDidKey(env);
  const verificationMethods = { ...credentials.verificationMethods, atproto_label: signingKey };
  const services = { ...credentials.services, atproto_labeler: { type: 'AtprotoLabeler', endpoint: DEFAULT_ORIGIN } };
  const signedResult = await authedDpopFetch(request, env, session, 'POST', `${session.pds}/xrpc/com.atproto.identity.signPlcOperation`, {
    token, verificationMethods, services,
  });
  if (!signedResult.ok) return jsonResponse({ error: signedResult.text }, signedResult.status, request);
  let signed;
  try { signed = JSON.parse(signedResult.text); } catch { return jsonResponse({ error: 'Invalid signed PLC operation response' }, 502, request); }
  if (!signed.operation) return jsonResponse({ error: 'PDS did not return a PLC operation' }, 502, request);
  const submitResult = await authedDpopFetch(request, env, session, 'POST', `${session.pds}/xrpc/com.atproto.identity.submitPlcOperation`, { operation: signed.operation });
  if (!submitResult.ok) return jsonResponse({ error: submitResult.text }, submitResult.status, request);

  try {
    const record = await writeLabelerDeclaration(request, env, session, body);
    return jsonResponse({ ok: true, did: session.did, record }, 200, request);
  } catch (error) {
    return jsonResponse({ error: `PLC update succeeded, but labeler declaration failed: ${error.message}` }, 502, request);
  }
}

async function handleLabelerRecord(request, env) {
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, request);
  if (!sameOriginMutation(request)) return jsonResponse({ error: 'Origin not allowed' }, 403, request);
  const session = await getSession(env, request);
  if (!session) return jsonResponse({ error: 'Not authenticated' }, 401, request);
  if (!isAdminSession(env, session)) return jsonResponse({ error: 'Admin only' }, 403, request);
  if (!isLabelerOwner(session)) return jsonResponse({ error: 'Sign in as the labeler account before writing its declaration' }, 403, request);
  const body = await request.json().catch(() => ({}));
  try {
    const record = await writeLabelerDeclaration(request, env, session, body);
    return jsonResponse({ ok: true, record }, 200, request);
  } catch (error) {
    return jsonResponse({ error: error.message }, 502, request);
  }
}

// ── Worker entry point ──

/**
 * A like on the labeler declaration is the public opt-in gesture. Likes are
 * written directly to a person's repo, so Cloudflare polls AppView for them.
 */
async function reconcileLabelerLikes(env) {
  // One AppView page per half hour and one new opt-in per run. Persist the
  // cursor instead of rereading every liker or writing an unbounded burst.
  const checkpointKey = 'labeler:likes-cursor';
  const cursor = await env.SESSIONS.get(checkpointKey) || '';
  let added = 0;
  const url = new URL(`${BSKY_PUBLIC}/xrpc/app.bsky.feed.getLikes`);
  url.searchParams.set('uri', LABELER_LIKE_URI);
  url.searchParams.set('limit', '50');
  if (cursor) url.searchParams.set('cursor', cursor);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Unable to read labeler likes (${response.status})`);
  const page = await response.json();
  let nextCursor = page.cursor || '';
  for (const like of (page.likes || []).slice(0, 50)) {
    const did = like?.actor?.did;
    if (!/^did:[a-zA-Z0-9:.]+$/.test(did || '')) continue;
    const marker = `${LABELER_LIKE_MARKER_PREFIX}${did}`;
    if (await env.SESSIONS.get(marker)) continue;
    const seq = (parseInt(await env.SESSIONS.get('labeler:seq'), 10) || 0) + 1;
    const record = { seq, uri: did, val: 'player-character', neg: false, cts: new Date().toISOString(), comment: 'Opted in by liking the labeler.' };
    await env.SESSIONS.put(`label:${seq}`, JSON.stringify(record));
    await env.SESSIONS.put('labeler:seq', String(seq));
    await env.SESSIONS.put(marker, String(seq));
    added++;
    // Repeat this page until all its likers have markers. A failed index
    // update is repaired by maintenance without duplicating the label.
    try { await patchPublicIndex(env, 'label:', seq, record); }
    catch (error) { console.error('[label index]', error.message); }
    nextCursor = cursor;
    break;
  }
  if (nextCursor !== cursor) await env.SESSIONS.put(checkpointKey, nextCursor);
  return added;
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;

    // Scratch artifacts from a prior local deployment must never be public,
    // even if an old static-asset manifest still contains them.
    if (path.startsWith('/.deploy-surfaces-') || /^\/tmp_.*\.png$/.test(path)) {
      return new Response('Not found', { status: 404 });
    }

    if (request.method === 'OPTIONS' && path.startsWith('/api/')) {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    if (path.startsWith('/api/bsky/')) {
      if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, request);
      if (!sameOriginMutation(request)) return jsonResponse({ error: 'Origin not allowed' }, 403, request);
    }

    if (path === '/api/oauth/login') return handleLogin(request, env);
    if (path === '/api/oauth/callback') return handleCallback(request, env);
    if (path === '/api/oauth/logout') return handleLogout(request, env);
    if (path === '/api/oauth/session') return handleSession(request, env);
    if (path === '/api/bsky/createRecord') return handleCreateRecord(request, env);
    if (path === '/api/bsky/deleteRecord') return handleDeleteRecord(request, env);
    if (path === '/api/bsky/putRecord') return handlePutRecord(request, env);

    // ATProto Spaces sync webhooks + Labeler service distribution endpoints
    if (path === '/xrpc/com.atproto.space.confirmRegistration') {
      return handleConfirmRegistration(request, env);
    }
    if (path === '/xrpc/com.atproto.space.notifySpaceUpdate') {
      return handleNotifySpaceUpdate(request, env);
    }
    if (path.startsWith('/xrpc/')) {
      const labelerResponse = await handleLabelerRequest(request, env);
      if (labelerResponse) return labelerResponse;
    }

    // ATProto Spaces Comments & Private Forum APIs
    const spaceCtx = { getSession, authedDpopFetch, sameOriginMutation, jsonResponse };
    if (path.startsWith('/api/comments')) {
      const commentsResponse = await handleCommentsRequest(request, env, spaceCtx);
      if (commentsResponse) return commentsResponse;
    }
    if (path.startsWith('/api/forum') || path.startsWith('/api/admin/spaces')) {
      const forumResponse = await handleForumRequest(request, env, spaceCtx);
      if (forumResponse) return forumResponse;
    }

    if (path === '/api/admin/labeler/identity') return handleLabelerIdentityStatus(request, env);
    if (path === '/api/admin/labeler/identity/request-code') return handleRequestPlcCode(request, env);
    if (path === '/api/admin/labeler/identity/confirm') return handleConfirmLabelerIdentity(request, env);
    if (path === '/api/admin/labeler-record') return handleLabelerRecord(request, env);


    const contentResponse = await handleContentRequest(request, env);
    if (contentResponse) return contentResponse;

    // Origin-aware OAuth client metadata and forum navigation manifest
    if (path === '/oauth-client-metadata.json' || path === '/client-metadata.json') {
      const metaAssetPath = isForumHost(request) ? '/forums-client-metadata.json' : '/client-metadata.json';
      const metaRes = await env.ASSETS.fetch(new Request(new URL(metaAssetPath, request.url)));
      if (metaRes.ok) {
        return new Response(metaRes.body, {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
    }

    if (path === '/pagelayout.json' && isForumHost(request)) {
      const navRes = await env.ASSETS.fetch(new Request(new URL('/pagelayout.json', request.url)));
      if (navRes.ok) {
        const raw = await navRes.json();
        const rewriteItem = item => {
          const out = { ...item };
          if (out.url) {
            out.url = out.url === '/forums.html' ? '/' : `${DEFAULT_ORIGIN}${out.url}`;
          }
          if (Array.isArray(out.children)) out.children = out.children.map(rewriteItem);
          return out;
        };
        const rewritten = { ...raw, pages: (raw.pages || []).map(rewriteItem) };
        return new Response(JSON.stringify(rewritten), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
    }

    // Subdomain & clean-route HTML mapping for the private classic forum
    const isStaticAsset = /\.(css|js|mjs|json|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|map)$/i.test(path) ||
      path.startsWith('/css/') || path.startsWith('/js/') || path.startsWith('/img/') || path.startsWith('/.well-known/');
    if ((request.method === 'GET' || request.method === 'HEAD') && !isStaticAsset) {
      const forumRouteOnApex = path === '/forums' || path === '/forums/' || path.startsWith('/forums/');
      const forumRouteOnSubdomain = isForumHost(request);
      if (forumRouteOnApex || forumRouteOnSubdomain) {
        const forumAsset = await env.ASSETS.fetch(new Request(new URL('/forums.html', request.url), { method: request.method }));
        if (forumAsset.ok) {
          const headers = new Headers(forumAsset.headers);
          headers.set('Content-Type', 'text/html; charset=utf-8');
          headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
          headers.delete('etag');
          return new Response(request.method === 'HEAD' ? null : forumAsset.body, {
            status: 200,
            headers,
          });
        }
      }
    }

    const response = await env.ASSETS.fetch(request);
    // Prevent Cloudflare edge caching for CSS/JS
    if (path.endsWith('.css') || path.endsWith('.js')) {
      const headers = new Headers(response.headers);
      headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
      headers.delete('etag');
      return new Response(request.method === 'HEAD' ? null : response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }
    return response;
  },

  async scheduled(_controller, env, ctx) {
    const slot = Math.floor((_controller.scheduledTime ?? Date.now()) / 600_000);
    const task = (async () => {
      try { await refreshPublicIndex(env, PUBLIC_PREFIXES[slot % PUBLIC_PREFIXES.length]); }
      catch (error) { console.error('[public index]', error.message); }
      if (slot % 3 === 0) {
        try { await reconcileLabelerLikes(env); }
        catch (error) { console.error('[labeler likes]', error.message); }
      }
      if (env.DB) {
        try {
          const cSpace = commentsSpaceUri(env);
          const cState = await env.DB.prepare('SELECT initialized FROM space_state WHERE space_uri = ?').bind(cSpace).first();
          if (cState?.initialized === 1) {
            await syncSpaceIncremental(env, cSpace, { notifyEndpoint: DEFAULT_ORIGIN, maxRepos: 4 });
          }
        } catch (error) {
          console.error('[comments space sync]', error.message);
        }
      }
    })();
    if (ctx?.waitUntil) ctx.waitUntil(task);
    await task;
  },
};
