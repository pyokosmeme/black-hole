/**
 * bsky-comment.js — Comment operations backed by ATProto Spaces (/api/comments*).
 *
 * All records live inside each writer's Space repo under
 * `agency.lastnpcalex.comments` and sync into Cloudflare D1.
 */

const API = '/api/comments';
const TRANSMISSION_TYPE = 'agency.lastnpcalex.transmission';

/**
 * Mint the subject AT-URI for a transmission, anchored to the site owner's DID.
 */
export function transmissionUri(authorDid, slug) {
  return `at://${authorDid}/${TRANSMISSION_TYPE}/${slug}`;
}

async function apiJson(path, init = {}) {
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
    throw err;
  }
  return payload;
}

export async function loadComments(subjectUri) {
  return apiJson(`${API}?subject=${encodeURIComponent(subjectUri)}`);
}

export async function post(message, subjectUri, replyTo) {
  return apiJson(API, {
    method: 'POST',
    body: JSON.stringify({ subject: subjectUri, message, replyTo: replyTo || undefined }),
  });
}

export async function remove(uri) {
  return apiJson(API, {
    method: 'DELETE',
    body: JSON.stringify({ uri }),
  });
}

export async function like(targetUri) {
  return apiJson(`${API}/like`, {
    method: 'POST',
    body: JSON.stringify({ targetUri }),
  });
}

export async function unlike(likeUri) {
  return apiJson(`${API}/like`, {
    method: 'DELETE',
    body: JSON.stringify({ uri: likeUri }),
  });
}

export async function takedown(targetUri) {
  return apiJson(`${API}/takedown`, {
    method: 'POST',
    body: JSON.stringify({ targetUri }),
  });
}

export async function untakedown(labelUri, targetUri) {
  return apiJson(`${API}/takedown`, {
    method: 'DELETE',
    body: JSON.stringify({ labelUri, targetUri }),
  });
}

export async function revokeUser(did) {
  return apiJson(`${API}/revoke`, {
    method: 'POST',
    body: JSON.stringify({ did }),
  });
}

export async function restoreUser(did) {
  return apiJson(`${API}/restore`, {
    method: 'POST',
    body: JSON.stringify({ did }),
  });
}
