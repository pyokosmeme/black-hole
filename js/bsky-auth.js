/**
 * bsky-auth.js — ATProto authentication via Worker OAuth endpoints.
 */

const API = '/api/oauth';

/**
 * Start the login flow. Redirects to PDS authorization.
 * @param {string} handle - e.g. "alice.bsky.social"
 * @param {string} [returnTo] - full URL (with hash) to return to after auth
 * @param {{ scopeProfile?: 'comments'|'forum'|'owner-manage', identityUpgrade?: boolean }} [options]
 */
export async function login(handle, returnTo, options = {}) {
  const payload = { handle, returnTo };
  if (options.scopeProfile) payload.scopeProfile = options.scopeProfile;
  if (options.identityUpgrade) payload.identityUpgrade = true;

  const res = await fetch(`${API}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Login failed (${res.status})`);
  window.location.assign(data.redirect_url);
}

/**
 * Check if user is logged in (reads session cookie).
 * @returns {Promise<{ did: string, handle: string, pds: string, scope?: string } | null>}
 */
export async function getSession() {
  const res = await fetch(`${API}/session`, { cache: 'no-store' });
  if (!res.ok) return null;
  return res.json();
}

/**
 * Clear session cookie.
 */
export async function logout() {
  await fetch(`${API}/logout`, { method: 'POST' });
}
