import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../_worker.js';
import { FORUM_UI_VERSION } from '../worker-forums.js';
import { renderForumMarkup } from '../js/bbcode.js';
import { FORUM_SPACE_TYPE, COMMENTS_SPACE_TYPE, COLLECTIONS, forumSpaceUri, projectRecordToDb } from '../space-protocol.js';
import { makeSessionEnv } from './helpers/memory-d1.mjs';

const OWNER_DID = 'did:plc:ccxl3ictrlvtrrgh5swvvg47';
const ADMIN_DID = 'did:plc:delegatedadmin1234567890';
const ALICE_DID = 'did:plc:alicemember1234567890ab';
const STRANGER_DID = 'did:plc:strangeroutsider123456';

const FORUM_ORIGIN = 'https://forums.lastnpcalex.agency';
const cScope = `space:${COMMENTS_SPACE_TYPE}?authority=${OWNER_DID}`;
const fScope = `space:${FORUM_SPACE_TYPE}?authority=${OWNER_DID}`;
const ownerManageScopes = `atproto transition:generic ${cScope}&manage=create&manage=update ${fScope}&manage=create&manage=update`;

function mockForumPds(log, { allowStrangerOnPds = false } = {}) {
  let seq = 1;
  return async (url, init = {}) => {
    const u = String(url);
    const body = init.body ? JSON.parse(init.body) : null;
    log.push({ url: u, method: init.method || 'GET', body });

    if (u === `https://plc.directory/${OWNER_DID}`) {
      return Response.json({
        id: OWNER_DID,
        alsoKnownAs: ['at://lastnpcalex.agency'],
        service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.owner' }],
      });
    }
    if (u.startsWith('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle')) {
      const h = new URL(u).searchParams.get('handle');
      if (h === 'alice.example') return Response.json({ did: ALICE_DID });
      if (h === 'admin.example') return Response.json({ did: ADMIN_DID });
      return new Response('not found', { status: 404 });
    }
    if (u === `https://plc.directory/${ALICE_DID}` || u === `https://plc.directory/${ADMIN_DID}`) {
      const did = u.split('/').pop();
      const handle = did === ALICE_DID ? 'alice.example' : 'admin.example';
      return Response.json({
        id: did,
        alsoKnownAs: [`at://${handle}`],
        service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: `https://pds.${handle}` }],
      });
    }
    if (u.endsWith('/xrpc/com.atproto.repo.putRecord')) return Response.json({ uri: 'at://lex', cid: 'bafy-lex' });
    if (u.endsWith('/xrpc/com.atproto.space.createSpace')) return Response.json({ space: forumSpaceUri() });
    if (u.includes('/xrpc/com.atproto.space.getDelegationToken')) {
      if (u.includes('stranger') && !allowStrangerOnPds) return Response.json({ error: 'NotAuthorized' }, { status: 403 });
      return Response.json({ token: 'delegation-jwt' });
    }
    if (u.endsWith('/xrpc/com.atproto.space.authorizeSpaceSync')) {
      if (!allowStrangerOnPds && body?.delegationToken === 'stranger-deny') {
        return Response.json({ error: 'SpaceNotFound' }, { status: 404 });
      }
      return Response.json({ credential: 'eyJhbGciOiJFUzI1NiJ9.e30.sig', spaceRev: '3mrev0' });
    }
    if (u.includes('/xrpc/com.atproto.space.listWriters')) return Response.json({ repos: [] });
    if (u.includes('/xrpc/com.atproto.space.listRecords')) return Response.json({ records: [] });
    if (u.endsWith('/xrpc/com.atproto.space.createRecord')) {
      const rkey = body.rkey || `3mfrm${seq++}`;
      return Response.json({ uri: `${body.space}/${body.repo}/${body.collection}/${rkey}`, cid: `bafy-${rkey}` });
    }
    if (u.endsWith('/xrpc/com.atproto.space.putRecord')) {
      return Response.json({ uri: `${body.space}/${body.repo}/${body.collection}/${body.rkey}`, cid: `bafy-${body.rkey}` });
    }
    if (u.endsWith('/xrpc/com.atproto.space.deleteRecord') ||
        u.endsWith('/xrpc/com.atproto.memberspace.putMembers') ||
        u.endsWith('/xrpc/com.atproto.memberspace.removeMembers') ||
        u.endsWith('/xrpc/com.atproto.space.removeWriter')) {
      return Response.json({});
    }
    throw new Error(`Unexpected fetch in forum test: ${u}`);
  };
}

test('Private forum enforces zero-leak privacy, Owner->Admin hierarchy, classic board CRUD, moderation, and search', async () => {
  const env = await makeSessionEnv({
    sessions: {
      owner: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: ownerManageScopes },
      admin: { did: ADMIN_DID, handle: 'admin.example', pds: 'https://pds.admin.example', scope: `atproto ${fScope}` },
      alice: { did: ALICE_DID, handle: 'alice.example', pds: 'https://pds.alice.example', scope: `atproto ${fScope}` },
      stranger: { did: STRANGER_DID, handle: 'stranger.example', pds: 'https://pds.stranger', scope: `atproto ${fScope}` },
    },
    assets: {
      '/forums.html': '<!doctype html><title>FORUMS</title>',
      '/forums-client-metadata.json': JSON.stringify({ client_id: `${FORUM_ORIGIN}/oauth-client-metadata.json` }),
      '/pagelayout.json': JSON.stringify({
        siteName: 'lastnpcalex.agency',
        pages: [
          { label: 'HOME', url: '/' },
          { label: 'EXOGRAPHY', children: [{ label: 'Ya Ke', url: '/yake.html' }] },
          { label: 'FORUMS', url: '/forums.html' },
        ],
      }),
    },
  });

  const log = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = mockForumPds(log);

  const req = (path, method = 'GET', sessionId = null, body = null) => worker.fetch(new Request(`${FORUM_ORIGIN}${path}`, {
    method,
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      ...(method !== 'GET' ? { Origin: FORUM_ORIGIN, 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);

  try {
    // 1. Subdomain HTML, OAuth metadata, and pagelayout rewrite work cleanly
    const homeRes = await req('/');
    assert.equal(homeRes.status, 200);
    assert.match(await homeRes.text(), /FORUMS/);

    const metaRes = await req('/oauth-client-metadata.json');
    assert.equal((await metaRes.json()).client_id, `${FORUM_ORIGIN}/oauth-client-metadata.json`);

    const navRes = await (await req('/pagelayout.json')).json();
    assert.equal(navRes.pages[0].url, 'https://lastnpcalex.agency/');
    assert.equal(navRes.pages[1].children[0].url, 'https://lastnpcalex.agency/yake.html');
    assert.equal(navRes.pages[2].url, '/');

    // 2. Owner bootstraps Spaces, lexicons, and starter boards
    assert.equal((await req('/api/admin/spaces/bootstrap', 'POST', 'alice')).status, 403);
    const bootRes = await req('/api/admin/spaces/bootstrap', 'POST', 'owner');
    assert.equal(bootRes.status, 200);
    const bootData = await bootRes.json();
    assert.equal(bootData.publishedLexicons.length, 10);

    // 3. Zero-leak privacy: logged-out and uninvited stranger see ZERO boards/topics/members/search
    const anonMe = await (await req('/api/forum/me')).json();
    assert.equal(anonMe.access, false);
    assert.equal('boards' in anonMe, false);
    for (const ep of ['/api/forum/index', '/api/forum/boards/general', '/api/forum/members', '/api/forum/search?q=void', '/api/forum/mod/log']) {
      assert.equal((await req(ep, 'GET', null)).status, 401);
      // Stranger also rejected when authorizeSpaceSync denies
      globalThis.fetch = async (u, init) => {
        if (String(u).includes('getDelegationToken')) return Response.json({ token: 'stranger-deny' });
        return mockForumPds(log)(u, init);
      };
      assert.equal((await req(ep, 'GET', 'stranger')).status, 403);
      globalThis.fetch = mockForumPds(log);
    }

    // 4. Owner admits Alice as regular member & promotes ADMIN_DID to Admin
    assert.equal((await req('/api/forum/admin/members', 'POST', 'owner', { handle: 'alice.example' })).status, 201);
    const promoteRes = await req('/api/forum/owner/admins', 'POST', 'owner', { handle: 'admin.example' });
    assert.equal(promoteRes.status, 200);
    assert.equal((await promoteRes.json()).role, 'admin');

    // 5. STRICT HIERARCHY: Delegated Admin CANNOT promote/demote Admins or remove Owner/Admins!
    assert.equal((await req('/api/forum/owner/admins', 'POST', 'admin', { did: ALICE_DID })).status, 403);
    assert.equal((await req('/api/forum/owner/admins', 'DELETE', 'admin', { did: ADMIN_DID })).status, 403);
    assert.equal((await req('/api/forum/admin/members', 'DELETE', 'admin', { did: OWNER_DID })).status, 403);
    assert.equal((await req('/api/forum/admin/members', 'DELETE', 'admin', { did: ADMIN_DID })).status, 403);

    // 6. Delegated Admin CAN create a board, lock/unlock, and admit/remove regular members
    const mkBoard = await req('/api/forum/admin/boards', 'POST', 'admin', {
      slug: 'ops-bay', category: 'OPERATIONS', title: 'Ops Bay', description: 'Admin created', sortOrder: 40,
    });
    assert.equal(mkBoard.status, 201);

    // 7. Alice (member) reads index, posts topic + edits + replies + sets profile/signature + searches
    const idx = await (await req('/api/forum/index', 'GET', 'alice')).json();
    assert.ok(idx.boards.some(b => b.slug === 'ops-bay'));

    const createdTopic = await (await req('/api/forum/topics', 'POST', 'alice', {
      boardSlug: 'general', title: 'First Signal Thread', body: '[b]Hello[/b] [quote=owner]Welcome[/quote]',
    })).json();
    assert.ok(createdTopic.rkey);

    const createdReply = await (await req('/api/forum/posts', 'POST', 'admin', {
      topicUri: createdTopic.uri, body: 'Admin reply checking in',
    })).json();
    assert.ok(createdReply.uri);

    await req('/api/forum/profile', 'PUT', 'alice', {
      displayName: 'Alice Null', title: 'Signal Runner', location: 'Orbital-4', signature: '[i]0xCAFE[/i]',
    });

    const thread = await (await req(`/api/forum/topics/${encodeURIComponent(ALICE_DID)}/${createdTopic.rkey}`, 'GET', 'alice')).json();
    assert.equal(thread.topic.authorProfile.signature, '[i]0xCAFE[/i]');
    assert.equal(thread.posts.length, 1);

    // Search returns rkey and respects hidden status
    const searchOk = await (await req('/api/forum/search?q=Signal', 'GET', 'alice')).json();
    assert.equal(searchOk.topics[0].rkey, createdTopic.rkey);

    // Delegated Admin pins and hides topic -> Alice can no longer see hidden topic or reply inside it via search!
    assert.equal((await req('/api/forum/mod/action', 'POST', 'admin', { action: 'pin', targetUri: createdTopic.uri })).status, 200);
    assert.equal((await req('/api/forum/mod/action', 'POST', 'admin', { action: 'hide', targetUri: createdTopic.uri })).status, 200);
    const searchHidden = await (await req('/api/forum/search?q=Admin%20reply', 'GET', 'alice')).json();
    assert.equal(searchHidden.posts.length, 0);
    assert.equal((await req(`/api/forum/topics/${encodeURIComponent(ALICE_DID)}/${createdTopic.rkey}`, 'GET', 'alice')).status, 404);
    // Admin still sees hidden topic & mod log
    assert.equal((await req(`/api/forum/topics/${encodeURIComponent(ALICE_DID)}/${createdTopic.rkey}`, 'GET', 'admin')).status, 200);
    assert.ok((await (await req('/api/forum/mod/log', 'GET', 'admin')).json()).logs.length >= 2);

    // Delegated Admin removes Alice (regular member) -> Alice loses access immediately (403)
    assert.equal((await req('/api/forum/admin/members', 'DELETE', 'admin', { did: ALICE_DID })).status, 200);
    assert.equal((await req('/api/forum/index', 'GET', 'alice')).status, 403);

    // Owner demotes Admin back to member -> Admin loses admin routes (403)
    assert.equal((await req('/api/forum/owner/admins', 'DELETE', 'owner', { did: ADMIN_DID })).status, 200);
    assert.equal((await req('/api/forum/mod/log', 'GET', 'admin')).status, 403);
    assert.equal((await req('/api/forum/index', 'GET', 'admin')).status, 200);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('BBCode renderer safely escapes HTML/XSS and renders classic tags', () => {
  const rendered = renderForumMarkup(
    '<script>alert(1)</script>[b]Bold[/b] [quote=alice]Hello[/quote] [code=js]<img onerror=alert(1)>[/code] [url=javascript:alert(1)]bad[/url] [url=https://lastnpcalex.agency]ok[/url] [spoiler]secret[/spoiler] ||inline secret|| `||literal code||` [code][nsfw]literal block[/nsfw][/code] [list][*]one[*]two[/list]',
  );
  assert.doesNotMatch(rendered, /<script>/i);
  assert.doesNotMatch(rendered, /href="javascript:/i);
  assert.match(rendered, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(rendered, /<strong>Bold<\/strong>/);
  assert.match(rendered, /<blockquote class="forum-quote"><cite class="forum-quote-author">alice wrote:<\/cite>/);
  assert.match(rendered, /<pre class="forum-code"><code>&lt;img onerror=alert\(1\)&gt;<\/code><\/pre>/);
  assert.match(rendered, /<a class="forum-ext-link" href="https:\/\/lastnpcalex\.agency\/"/);
  assert.match(rendered, /<details class="forum-spoiler">/);
  assert.match(rendered, /<span class="forum-inline-spoiler" tabindex="0" role="button" aria-expanded="false" title="Click to reveal spoiler">inline secret<\/span>/);
  assert.match(rendered, /<code class="forum-inline-code">\|\|literal code\|\|<\/code>/);
  assert.match(rendered, /<pre class="forum-code"><code>\[nsfw\]literal block\[\/nsfw\]<\/code><\/pre>/);
  assert.match(rendered, /<ul class="forum-list"><li>one<\/li><li>two<\/li><\/ul>/);

  const hiddenNsfw = renderForumMarkup('Safe text [nsfw=Adult]secret adult <script>xss</script>[/nsfw]', { nsfwMode: 'hide' });
  assert.doesNotMatch(hiddenNsfw, /secret adult/i);
  assert.doesNotMatch(hiddenNsfw, /<script>/i);
  assert.match(hiddenNsfw, /data-nsfw-hidden="true"/);

  const warnNsfw = renderForumMarkup('[nsfw=Graphic]<script>bad</script> adult text[/nsfw]', { nsfwMode: 'warn' });
  assert.match(warnNsfw, /^<details class="forum-nsfw-block"><summary>/);
  assert.match(warnNsfw, /Graphic/);
  assert.match(warnNsfw, /&lt;script&gt;bad&lt;\/script&gt;/);
  assert.doesNotMatch(warnNsfw, /<script>/i);

  const showNsfw = renderForumMarkup('[nsfw]adult text[/nsfw]', { nsfwMode: 'show' });
  assert.match(showNsfw, /<details class="forum-nsfw-block" open>/);
});

test('Pre-bootstrap OAuth falls back safely and Owner can publish lexicons before Space Management', async () => {
  const env = await makeSessionEnv({
    sessions: {
      ownerBasic: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: 'atproto transition:generic' },
      alice: { did: ALICE_DID, handle: 'alice.example', pds: 'https://pds.alice.example', scope: 'atproto transition:generic' },
    },
  });

  const parScopes = [];
  const log = [];
  const baseFetch = mockForumPds(log);
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle')) {
      const h = new URL(u).searchParams.get('handle');
      if (h === 'lastnpcalex.agency') return Response.json({ did: OWNER_DID });
    }
    if (u === 'https://pds.owner/.well-known/oauth-protected-resource') {
      return Response.json({ resource: 'https://pds.owner', authorization_servers: ['https://auth.owner'] });
    }
    if (u === 'https://auth.owner/.well-known/oauth-authorization-server') {
      return Response.json({
        issuer: 'https://auth.owner',
        scopes_supported: ['atproto'],
        authorization_endpoint: 'https://auth.owner/authorize',
        token_endpoint: 'https://auth.owner/oauth/token',
        pushed_authorization_request_endpoint: 'https://auth.owner/oauth/par',
      });
    }
    if (u === 'https://auth.owner/oauth/par') {
      parScopes.push(new URLSearchParams(init.body).get('scope'));
      return Response.json({ request_uri: 'urn:ietf:params:oauth:request_uri:preboot' });
    }
    return baseFetch(url, init);
  };

  const req = (path, method = 'GET', sessionId = null, body = null) => worker.fetch(new Request(`${FORUM_ORIGIN}${path}`, {
    method,
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      ...(method !== 'GET' ? { Origin: FORUM_ORIGIN, 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);

  try {
    // Before lexicons are published:
    // - Owner forum login falls back to plain `atproto transition:generic` (no space: scope)
    const loginPre = await req('/api/oauth/login', 'POST', null, { handle: '@lastnpcalex.agency', scopeProfile: 'forum' });
    assert.equal(loginPre.status, 200);
    assert.equal(parScopes.at(-1), 'atproto transition:generic');

    // - Attempting owner-manage before publishing lexicons returns 409
    const managePre = await req('/api/oauth/login', 'POST', null, { handle: 'lastnpcalex.agency', scopeProfile: 'owner-manage' });
    assert.equal(managePre.status, 409);

    // - /api/forum/me and /api/admin/spaces/status show lexiconsPublished: false
    assert.equal((await (await req('/api/forum/me', 'GET', 'ownerBasic')).json()).lexiconsPublished, false);
    assert.equal((await (await req('/api/admin/spaces/status', 'GET', 'ownerBasic')).json()).lexiconsPublished, false);

    // - Non-owner cannot publish lexicons (403)
    assert.equal((await req('/api/admin/spaces/publish-lexicons', 'POST', 'alice')).status, 403);

    // - Owner with basic scope publishes all 10 lexicons cleanly
    const pubRes = await req('/api/admin/spaces/publish-lexicons', 'POST', 'ownerBasic');
    assert.equal(pubRes.status, 200);
    const pubData = await pubRes.json();
    assert.equal(pubData.publishedLexicons.length, 10);

    // - State flips to lexiconsPublished: true in both /api/forum/me and /api/admin/spaces/status
    assert.equal((await (await req('/api/forum/me', 'GET', 'ownerBasic')).json()).lexiconsPublished, true);
    assert.equal((await (await req('/api/admin/spaces/status', 'GET', 'ownerBasic')).json()).lexiconsPublished, true);

    // - Now owner-manage login requests full management space scopes!
    const managePost = await req('/api/oauth/login', 'POST', null, { handle: 'lastnpcalex.agency', scopeProfile: 'owner-manage' });
    assert.equal(managePost.status, 200);
    assert.equal(parScopes.at(-1), ownerManageScopes);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Member settings store private Space PFP, forum-only preferences, and gate avatar access strictly', async () => {
  const env = await makeSessionEnv({
    sessions: {
      owner: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: ownerManageScopes },
      alice: { did: ALICE_DID, handle: 'alice.example', pds: 'https://pds.alice.example', scope: `atproto ${fScope}` },
      stranger: { did: STRANGER_DID, handle: 'stranger.example', pds: 'https://pds.stranger', scope: `atproto ${fScope}` },
    },
  });

  const log = [];
  const baseFetch = mockForumPds(log);
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('getDelegationToken') && u.includes('stranger')) {
      return Response.json({ token: 'stranger-deny' });
    }
    if (u.endsWith('/xrpc/com.atproto.space.authorizeSpaceSync') && init.body?.includes('stranger-deny')) {
      return Response.json({ error: 'SpaceNotFound' }, { status: 404 });
    }
    return baseFetch(url, init);
  };

  const req = (path, method = 'GET', sessionId = null, body = null) => worker.fetch(new Request(`${FORUM_ORIGIN}${path}`, {
    method,
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      ...(method !== 'GET' ? { Origin: FORUM_ORIGIN, 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);

  // Valid 1x1 PNG (68 bytes)
  const tinyPngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6z8AAAAASUVORK5CYII=';

  try {
    await req('/api/admin/spaces/bootstrap', 'POST', 'owner');
    await req('/api/forum/admin/members', 'POST', 'owner', { handle: 'alice.example' });

    // Rejects invalid image payloads / SVG XSS vectors
    const badSvg = await req('/api/forum/profile', 'PUT', 'alice', {
      avatarData: btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      avatarMime: 'image/svg+xml',
    });
    assert.equal(badSvg.status, 400);

    const badMagic = await req('/api/forum/profile', 'PUT', 'alice', {
      avatarData: btoa('not-really-a-png-file'),
      avatarMime: 'image/png',
    });
    assert.equal(badMagic.status, 400);

    // Alice saves display name, pronouns flair, signature, Space PFP, and forum-only styling preferences
    const saveRes = await req('/api/forum/profile', 'PUT', 'alice', {
      displayName: 'Alice Null',
      pronouns: 'she/they',
      title: 'Signal Runner',
      location: 'Orbital-4',
      signature: '[b]0xCAFE[/b]',
      avatarData: tinyPngB64,
      avatarMime: 'image/png',
      prefs: {
        theme: 'classic-phpbb',
        background: 'solid',
        customBg: '#DDEEFF',
        font: 'sans',
        frame: 'rounded',
        accent: '#1D4E89',
        density: 'compact',
        showSignatures: true,
        showAvatars: true,
        maliciousExtra: 'ignored',
      },
    });
    assert.equal(saveRes.status, 200);
    const saved = await saveRes.json();
    assert.equal(saved.pronouns, 'she/they');
    assert.ok(saved.avatarUrl.startsWith(`/api/forum/avatar/${encodeURIComponent(ALICE_DID)}`));
    assert.equal(saved.prefs.theme, 'classic-phpbb');
    assert.equal(saved.prefs.customBg, '#ddeeff');
    assert.equal(saved.prefs.font, 'sans');
    assert.equal('maliciousExtra' in saved.prefs, false);

    // Updating only displayName preserves existing pronouns, Space PFP, and preferences
    const partialRes = await req('/api/forum/profile', 'PUT', 'alice', {
      displayName: 'Alice Updated',
      title: 'Signal Runner',
      location: 'Orbital-4',
      signature: '[b]0xCAFE[/b]',
    });
    assert.equal(partialRes.status, 200);
    const partial = await partialRes.json();
    assert.equal(partial.pronouns, 'she/they');
    assert.ok(partial.avatarUrl);
    assert.equal(partial.prefs.theme, 'classic-phpbb');

    // Gated private avatar: Owner & Alice can fetch PNG bytes, anon gets 401, stranger gets 403
    const okAvatar = await req(`/api/forum/avatar/${encodeURIComponent(ALICE_DID)}`, 'GET', 'owner');
    assert.equal(okAvatar.status, 200);
    assert.equal(okAvatar.headers.get('content-type'), 'image/png');
    assert.equal(okAvatar.headers.get('x-content-type-options'), 'nosniff');
    const avatarBytes = new Uint8Array(await okAvatar.arrayBuffer());
    assert.equal(avatarBytes[0], 0x89);
    assert.equal(avatarBytes[1], 0x50);

    assert.equal((await req(`/api/forum/avatar/${encodeURIComponent(ALICE_DID)}`, 'GET', null)).status, 401);
    assert.equal((await req(`/api/forum/avatar/${encodeURIComponent(ALICE_DID)}`, 'GET', 'stranger')).status, 403);

    // /api/forum/me and /api/forum/profile expose Alice's pronouns, prefs, and avatarUrl, while /api/forum/members exposes pronouns without private prefs
    const aliceMe = await (await req('/api/forum/me', 'GET', 'alice')).json();
    assert.equal(aliceMe.pronouns, 'she/they');
    assert.equal(aliceMe.prefs.theme, 'classic-phpbb');
    assert.ok(aliceMe.avatarUrl);

    const aliceProf = await (await req('/api/forum/profile', 'GET', 'alice')).json();
    assert.equal(aliceProf.pronouns, 'she/they');

    const membersRes = await (await req('/api/forum/members', 'GET', 'owner')).json();
    const aliceRow = membersRes.members.find(m => m.did === ALICE_DID);
    assert.equal(aliceRow.pronouns, 'she/they');
    assert.ok(aliceRow.avatarUrl);
    assert.equal('prefs' in aliceRow, false);

    // Topic authorProfile includes pronouns flair for thread postbits
    const topicRes = await req('/api/forum/topics', 'POST', 'alice', {
      boardSlug: 'general',
      title: 'Pronouns Check',
      body: 'Checking flair visibility.',
    });
    assert.equal(topicRes.status, 201);
    const { rkey: aliceTopRkey } = await topicRes.json();
    const fetchedTopic = await (await req(`/api/forum/topics/${encodeURIComponent(ALICE_DID)}/${aliceTopRkey}`, 'GET', 'owner')).json();
    assert.equal(fetchedTopic.topic.authorProfile.pronouns, 'she/they');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Subforums persist in D1 and ATProto records, expose hierarchical API views, and enforce 1-level nesting', async () => {
  const env = await makeSessionEnv({
    sessions: {
      owner: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: ownerManageScopes },
      alice: { did: ALICE_DID, handle: 'alice.example', pds: 'https://pds.alice.example', scope: `atproto ${fScope}` },
    },
  });

  const log = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = mockForumPds(log);

  const req = (path, method = 'GET', sessionId = null, body = null) => worker.fetch(new Request(`${FORUM_ORIGIN}${path}`, {
    method,
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      ...(method !== 'GET' ? { Origin: FORUM_ORIGIN, 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);

  try {
    await req('/api/admin/spaces/bootstrap', 'POST', 'owner');
    await req('/api/forum/admin/members', 'POST', 'owner', { handle: 'alice.example' });

    const parentRes = await req('/api/forum/admin/boards', 'POST', 'owner', {
      slug: 'writers-readers',
      category: 'COMMON CHANNELS',
      title: 'Writers & Readers Corner',
      description: 'Writing, reading, drafts, and book talk.',
      sortOrder: 70,
    });
    assert.equal(parentRes.status, 201);

    const writersRes = await req('/api/forum/admin/boards', 'POST', 'owner', {
      slug: 'writers',
      parentSlug: 'writers-readers',
      category: 'IGNORED CATEGORY',
      title: 'Writers',
      description: 'Drafts, craft, worldbuilding, and works in progress.',
      sortOrder: 10,
    });
    assert.equal(writersRes.status, 201);
    const writersData = await writersRes.json();
    assert.equal(writersData.parentSlug, 'writers-readers');

    const readersRes = await req('/api/forum/admin/boards', 'POST', 'owner', {
      slug: 'readers',
      parentSlug: 'writers-readers',
      category: 'COMMON CHANNELS',
      title: 'Readers',
      description: 'Book discussions, recommendations, and current reads.',
      sortOrder: 20,
    });
    assert.equal(readersRes.status, 201);

    // Reject 2nd-level nesting, missing parent, and self-parenting
    assert.equal((await req('/api/forum/admin/boards', 'POST', 'owner', {
      slug: 'poetry',
      parentSlug: 'writers',
      title: 'Poetry',
    })).status, 400);
    assert.equal((await req('/api/forum/admin/boards', 'POST', 'owner', {
      slug: 'orphan',
      parentSlug: 'nonexistent',
      title: 'Orphan',
    })).status, 400);
    assert.equal((await req('/api/forum/admin/boards/writers-readers', 'PUT', 'owner', {
      parentSlug: 'writers-readers',
    })).status, 400);
    // Reject turning a parent that has subforums into a subforum
    assert.equal((await req('/api/forum/admin/boards/writers-readers', 'PUT', 'owner', {
      parentSlug: 'general',
    })).status, 400);

    // Index reflects parentSlug and aligned category inherited from parent
    const idx = await (await req('/api/forum/index', 'GET', 'alice')).json();
    const writersRow = idx.boards.find(b => b.slug === 'writers');
    assert.equal(writersRow.parentSlug, 'writers-readers');
    assert.equal(writersRow.category, 'COMMON CHANNELS');

    // Topic posted inside a subforum updates subforum stats & resolves parentBoard in topic/board endpoints
    const tRes = await req('/api/forum/topics', 'POST', 'alice', {
      boardSlug: 'writers',
      title: 'Opening scene pacing',
      body: 'Feedback on draft chapter one.',
    });
    assert.equal(tRes.status, 201);
    const { rkey } = await tRes.json();

    const parentView = await (await req('/api/forum/boards/writers-readers', 'GET', 'alice')).json();
    assert.equal(parentView.parentBoard, null);
    assert.deepEqual(parentView.subforums.map(s => s.slug), ['writers', 'readers']);
    assert.equal(parentView.subforums[0].topicCount, 1);
    assert.equal(parentView.subforums[0].lastTopic.title, 'Opening scene pacing');

    const childView = await (await req('/api/forum/boards/writers', 'GET', 'alice')).json();
    assert.deepEqual(childView.parentBoard, { slug: 'writers-readers', title: 'Writers & Readers Corner', nsfw: false });
    assert.deepEqual(childView.subforums, []);

    const topicView = await (await req(`/api/forum/topics/${encodeURIComponent(ALICE_DID)}/${rkey}`, 'GET', 'alice')).json();
    assert.deepEqual(topicView.parentBoard, { slug: 'writers-readers', title: 'Writers & Readers Corner', nsfw: false });
    assert.equal(topicView.boards.find(b => b.slug === 'writers').parentSlug, 'writers-readers');

    // Stale PDS board replay (older updatedAt without parentSlug) must NOT clobber newer D1 parent_slug / sort_order
    const fSpace = forumSpaceUri();
    await projectRecordToDb(env, fSpace, OWNER_DID, 'lastnpcalex.agency', COLLECTIONS.FORUM_BOARD, 'writers', {
      $type: COLLECTIONS.FORUM_BOARD,
      slug: 'writers',
      category: 'OLD_CATEGORY',
      title: 'Stale Writers',
      description: 'Old PDS replay',
      sortOrder: 99,
      locked: false,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    });
    const afterStale = await (await req('/api/forum/index', 'GET', 'alice')).json();
    const afterStaleWriters = afterStale.boards.find(b => b.slug === 'writers');
    assert.equal(afterStaleWriters.parentSlug, 'writers-readers');
    assert.equal(afterStaleWriters.title, 'Writers');

    // Deleting parent promotes child subforums to top-level rather than orphaning them
    assert.equal((await req('/api/forum/admin/boards/writers-readers', 'DELETE', 'owner')).status, 200);
    const postDeleteIdx = await (await req('/api/forum/index', 'GET', 'alice')).json();
    assert.equal(postDeleteIdx.boards.find(b => b.slug === 'writers').parentSlug, null);
    assert.equal(postDeleteIdx.boards.find(b => b.slug === 'readers').parentSlug, null);

    // Newer PDS board update (newer updatedAt) DOES project normally
    const futureTs = new Date(Date.now() + 60_000).toISOString();
    await projectRecordToDb(env, fSpace, OWNER_DID, 'lastnpcalex.agency', COLLECTIONS.FORUM_BOARD, 'writers', {
      $type: COLLECTIONS.FORUM_BOARD,
      slug: 'writers',
      category: 'COMMON CHANNELS',
      title: 'Writers Updated',
      description: 'Newer PDS sync',
      sortOrder: 15,
      locked: false,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: futureTs,
    });
    const afterFresh = await (await req('/api/forum/index', 'GET', 'alice')).json();
    assert.equal(afterFresh.boards.find(b => b.slug === 'writers').title, 'Writers Updated');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('NSFW board flags and profile nsfwMode (hide / warn / show) enforce filtering across index, boards, threads, posting, and search', async () => {
  const env = await makeSessionEnv({
    sessions: {
      owner: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: ownerManageScopes },
      alice: { did: ALICE_DID, handle: 'alice.example', pds: 'https://pds.alice.example', scope: `atproto ${fScope}` },
    },
  });

  const log = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = mockForumPds(log);

  const req = (path, method = 'GET', sessionId = null, body = null) => worker.fetch(new Request(`${FORUM_ORIGIN}${path}`, {
    method,
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      ...(method !== 'GET' ? { Origin: FORUM_ORIGIN, 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);

  try {
    await req('/api/admin/spaces/bootstrap', 'POST', 'owner');
    await req('/api/forum/admin/members', 'POST', 'owner', { handle: 'alice.example' });

    const mkSfw = await req('/api/forum/admin/boards', 'POST', 'owner', {
      slug: 'sfw-slop',
      category: 'SLOP',
      title: 'SFW Slop',
      description: 'Safe slop experiments.',
      sortOrder: 90,
      nsfw: false,
    });
    assert.equal(mkSfw.status, 201);
    assert.equal((await mkSfw.json()).nsfw, false);

    const mkNsfw = await req('/api/forum/admin/boards', 'POST', 'owner', {
      slug: 'nsfw-slop',
      category: 'SLOP',
      title: 'NSFW Slop',
      description: '18+ slop experiments.',
      sortOrder: 100,
      nsfw: true,
    });
    assert.equal(mkNsfw.status, 201);
    assert.equal((await mkNsfw.json()).nsfw, true);

    // Owner enables nsfwMode='show' first so Owner can seed a test topic inside nsfw-slop, then tests toggle back
    assert.equal((await req('/api/forum/profile', 'PUT', 'owner', {
      displayName: 'Owner',
      prefs: { nsfwMode: 'show' },
    })).status, 200);

    const sfwTopicRes = await req('/api/forum/topics', 'POST', 'alice', {
      boardSlug: 'sfw-slop',
      title: 'Synthwave Cat Slop',
      body: 'Safe slopfinder keyword match.',
    });
    assert.equal(sfwTopicRes.status, 201);
    const sfwTopic = await sfwTopicRes.json();

    assert.equal((await req('/api/forum/posts', 'POST', 'alice', {
      topicUri: sfwTopic.uri,
      body: 'SFW slopfinder reply with [spoiler]plot twist[/spoiler], ||hidden word||, and [nsfw]hidden adult phrase[/nsfw].',
    })).status, 201);

    const nsfwTopicRes = await req('/api/forum/topics', 'POST', 'owner', {
      boardSlug: 'nsfw-slop',
      title: 'Late Night Mature Slop',
      body: 'Adult slopfinder keyword match.',
    });
    assert.equal(nsfwTopicRes.status, 201);
    const nsfwTopic = await nsfwTopicRes.json();

    assert.equal((await req('/api/forum/posts', 'POST', 'owner', {
      topicUri: nsfwTopic.uri,
      body: 'Reply with slopfinder keyword in NSFW thread.',
    })).status, 201);

    // 1. Alice has default nsfwMode='hide': nsfw-slop is excluded everywhere, and ?includeNsfw=1 is ignored for non-admins
    const aliceIdx = await (await req('/api/forum/index?includeNsfw=1', 'GET', 'alice')).json();
    assert.ok(aliceIdx.boards.some(b => b.slug === 'sfw-slop'));
    assert.equal(aliceIdx.boards.some(b => b.slug === 'nsfw-slop'), false);
    assert.equal(aliceIdx.stats.topics, 1);

    // Admin with ?includeNsfw=1 still sees all boards for management even if their own pref is 'hide'
    await req('/api/forum/profile', 'PUT', 'owner', { displayName: 'Owner', prefs: { nsfwMode: 'hide' } });
    const adminManageIdx = await (await req('/api/forum/index?includeNsfw=1', 'GET', 'owner')).json();
    assert.equal(adminManageIdx.boards.some(b => b.slug === 'nsfw-slop'), true);

    const aliceBoardDeny = await req('/api/forum/boards/nsfw-slop', 'GET', 'alice');
    assert.equal(aliceBoardDeny.status, 403);
    assert.equal((await aliceBoardDeny.json()).nsfwFiltered, true);

    const aliceTopicDeny = await req(`/api/forum/topics/${encodeURIComponent(OWNER_DID)}/${nsfwTopic.rkey}`, 'GET', 'alice');
    assert.equal(aliceTopicDeny.status, 403);
    assert.equal((await aliceTopicDeny.json()).nsfwFiltered, true);

    const alicePostDeny = await req('/api/forum/topics', 'POST', 'alice', {
      boardSlug: 'nsfw-slop',
      title: 'Blocked post',
      body: 'Should fail under hide mode.',
    });
    assert.equal(alicePostDeny.status, 403);
    assert.equal((await alicePostDeny.json()).nsfwFiltered, true);

    const hideSearch = await (await req('/api/forum/search?q=slopfinder', 'GET', 'alice')).json();
    assert.equal(hideSearch.topics.length, 1);
    assert.equal(hideSearch.topics[0].board_slug, 'sfw-slop');
    assert.equal(hideSearch.posts.length, 1);
    assert.doesNotMatch(hideSearch.posts[0].body, /hidden adult phrase/);
    assert.doesNotMatch(hideSearch.posts[0].body, /plot twist/);
    assert.doesNotMatch(hideSearch.posts[0].body, /hidden word/);
    assert.match(hideSearch.posts[0].body, /\[18\+ NSFW hidden\]/);
    assert.match(hideSearch.posts[0].body, /\[spoiler hidden\]/);

    // 2. Alice switches to nsfwMode='warn': board appears flagged, lastTopic & search snippets are redacted, board returns 200
    assert.equal((await req('/api/forum/profile', 'PUT', 'alice', {
      displayName: 'Alice',
      prefs: { nsfwMode: 'warn' },
    })).status, 200);
    const warnIdx = await (await req('/api/forum/index', 'GET', 'alice')).json();
    const warnNsfwBoard = warnIdx.boards.find(b => b.slug === 'nsfw-slop');
    assert.ok(warnNsfwBoard);
    assert.equal(warnNsfwBoard.nsfw, true);
    assert.equal(warnNsfwBoard.lastTopic.redacted, true);
    assert.equal(warnNsfwBoard.lastTopic.title, '18+ / NSFW topic (open board to view)');
    assert.equal((await req('/api/forum/boards/nsfw-slop', 'GET', 'alice')).status, 200);

    const warnSearch = await (await req('/api/forum/search?q=slopfinder', 'GET', 'alice')).json();
    const warnHit = warnSearch.topics.find(t => t.board_slug === 'nsfw-slop');
    assert.equal(warnHit.nsfw, true);
    assert.match(warnHit.title, /^\[18\+\]/);
    const warnNsfwReply = warnSearch.posts.find(p => p.board_slug === 'nsfw-slop');
    assert.equal(warnNsfwReply.body, '18+ reply hidden until opened');

    // 3. Alice switches to nsfwMode='show': full unmasked title and search results are visible
    assert.equal((await req('/api/forum/profile', 'PUT', 'alice', {
      displayName: 'Alice',
      prefs: { nsfwMode: 'show' },
    })).status, 200);
    const showIdx = await (await req('/api/forum/index', 'GET', 'alice')).json();
    const showNsfwBoard = showIdx.boards.find(b => b.slug === 'nsfw-slop');
    assert.equal(showNsfwBoard.lastTopic.title, 'Late Night Mature Slop');
    assert.equal(Boolean(showNsfwBoard.lastTopic.redacted), false);

    const showSearch = await (await req('/api/forum/search?q=slopfinder', 'GET', 'alice')).json();
    assert.equal(showSearch.topics.find(t => t.board_slug === 'nsfw-slop').title, 'Late Night Mature Slop');
    const showNsfwReply = showSearch.posts.find(p => p.board_slug === 'nsfw-slop');
    assert.match(showNsfwReply.body, /Reply with slopfinder keyword/);
    const showSfwReply = showSearch.posts.find(p => p.board_slug === 'sfw-slop');
    assert.match(showSfwReply.body, /hidden adult phrase/);
    assert.doesNotMatch(showSfwReply.body, /plot twist/);

    // 4. Admin can toggle NSFW flag via PUT /api/forum/admin/boards/:slug
    const flipRes = await req('/api/forum/admin/boards/sfw-slop', 'PUT', 'owner', { nsfw: true });
    assert.equal(flipRes.status, 200);
    assert.equal((await flipRes.json()).nsfw, true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Voluntary bot labels persist across profile, member roster, boards, and threads, and toggle off cleanly', async () => {
  const env = await makeSessionEnv({
    sessions: {
      owner: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: ownerManageScopes },
      alice: { did: ALICE_DID, handle: 'alice.example', pds: 'https://pds.alice.example', scope: `atproto ${fScope}` },
    },
  });

  const log = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = mockForumPds(log);

  const req = (path, method = 'GET', sessionId = null, body = null) => worker.fetch(new Request(`${FORUM_ORIGIN}${path}`, {
    method,
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      ...(method !== 'GET' ? { Origin: FORUM_ORIGIN, 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);

  try {
    await req('/api/admin/spaces/bootstrap', 'POST', 'owner');
    await req('/api/forum/admin/members', 'POST', 'owner', { handle: 'alice.example' });

    // Default state has isBot: false and empty botLabel
    const defaultMe = await (await req('/api/forum/me', 'GET', 'alice')).json();
    assert.equal(defaultMe.isBot, false);
    assert.equal(defaultMe.botLabel, '');
    const defaultProf = await (await req('/api/forum/profile', 'GET', 'alice')).json();
    assert.equal(defaultProf.isBot, false);
    assert.equal(defaultProf.botLabel, '');

    // Alice opts into voluntary bot label with optional note
    const optInRes = await req('/api/forum/profile', 'PUT', 'alice', {
      displayName: 'Alice Bot',
      isBot: true,
      botLabel: 'Relay bot run by @lastnpcalex.agency',
    });
    assert.equal(optInRes.status, 200);
    const optIn = await optInRes.json();
    assert.equal(optIn.isBot, true);
    assert.equal(optIn.botLabel, 'Relay bot run by @lastnpcalex.agency');

    const pdsPut = log.filter(entry => entry.url.endsWith('/xrpc/com.atproto.space.putRecord') && entry.body?.collection === COLLECTIONS.FORUM_PROFILE).at(-1);
    assert.equal(pdsPut.body.record.isBot, true);
    assert.equal(pdsPut.body.record.botLabel, 'Relay bot run by @lastnpcalex.agency');

    const botMe = await (await req('/api/forum/me', 'GET', 'alice')).json();
    assert.equal(botMe.isBot, true);
    assert.equal(botMe.botLabel, 'Relay bot run by @lastnpcalex.agency');

    const members = await (await req('/api/forum/members', 'GET', 'owner')).json();
    const aliceMember = members.members.find(m => m.did === ALICE_DID);
    assert.equal(aliceMember.is_bot, true);
    assert.equal(aliceMember.bot_label, 'Relay bot run by @lastnpcalex.agency');

    // Create topic + reply so board list & thread OP/reply postbits expose bot fields
    const topicRes = await req('/api/forum/topics', 'POST', 'alice', {
      boardSlug: 'general',
      title: 'Automated Status Feed',
      body: 'Checking voluntary bot flair on OP.',
    });
    assert.equal(topicRes.status, 201);
    const createdTopic = await topicRes.json();

    const replyRes = await req('/api/forum/posts', 'POST', 'alice', {
      topicUri: createdTopic.uri,
      body: 'Checking voluntary bot flair on reply.',
    });
    assert.equal(replyRes.status, 201);

    const boardData = await (await req('/api/forum/boards/general', 'GET', 'owner')).json();
    assert.equal(boardData.topics[0].authorProfile.isBot, true);
    assert.equal(boardData.topics[0].authorProfile.botLabel, 'Relay bot run by @lastnpcalex.agency');

    const threadData = await (await req(`/api/forum/topics/${encodeURIComponent(ALICE_DID)}/${createdTopic.rkey}`, 'GET', 'owner')).json();
    assert.equal(threadData.topic.authorProfile.isBot, true);
    assert.equal(threadData.topic.authorProfile.botLabel, 'Relay bot run by @lastnpcalex.agency');
    assert.equal(threadData.posts[0].authorProfile.isBot, true);
    assert.equal(threadData.posts[0].authorProfile.botLabel, 'Relay bot run by @lastnpcalex.agency');

    // Partial update without isBot preserves existing bot fields; >48-char label truncates cleanly
    const partialRes = await req('/api/forum/profile', 'PUT', 'alice', {
      displayName: 'Alice Bot 2',
      title: 'Telemetry Unit',
    });
    assert.equal(partialRes.status, 200);
    const partial = await partialRes.json();
    assert.equal(partial.isBot, true);
    assert.equal(partial.botLabel, 'Relay bot run by @lastnpcalex.agency');

    const longLabel = 'x'.repeat(80);
    const truncRes = await (await req('/api/forum/profile', 'PUT', 'alice', {
      displayName: 'Alice Bot 2',
      isBot: true,
      botLabel: longLabel,
    })).json();
    assert.equal(truncRes.botLabel.length, 48);

    // Turning isBot off clears both isBot and botLabel across all views
    const optOutRes = await req('/api/forum/profile', 'PUT', 'alice', {
      displayName: 'Alice Human',
      isBot: false,
      botLabel: 'Should be cleared',
    });
    assert.equal(optOutRes.status, 200);
    const optOut = await optOutRes.json();
    assert.equal(optOut.isBot, false);
    assert.equal(optOut.botLabel, '');

    const postClearThread = await (await req(`/api/forum/topics/${encodeURIComponent(ALICE_DID)}/${createdTopic.rkey}`, 'GET', 'owner')).json();
    assert.equal(postClearThread.topic.authorProfile.isBot, false);
    assert.equal(postClearThread.topic.authorProfile.botLabel, '');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('In-app notifications, watched topics, @mentions, quotes, unread NEW state, and notification prefs work end-to-end', async () => {
  const env = await makeSessionEnv({
    sessions: {
      owner: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: ownerManageScopes },
      admin: { did: ADMIN_DID, handle: 'admin.example', pds: 'https://pds.admin.example', scope: `atproto ${fScope}` },
      alice: { did: ALICE_DID, handle: 'alice.example', pds: 'https://pds.alice.example', scope: `atproto ${fScope}` },
    },
  });

  const log = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = mockForumPds(log);

  const req = (path, method = 'GET', sessionId = null, body = null) => worker.fetch(new Request(`${FORUM_ORIGIN}${path}`, {
    method,
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      ...(method !== 'GET' ? { Origin: FORUM_ORIGIN, 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);

  try {
    await req('/api/admin/spaces/bootstrap', 'POST', 'owner');
    await req('/api/forum/admin/members', 'POST', 'owner', { handle: 'alice.example' });
    await req('/api/forum/owner/admins', 'POST', 'owner', { handle: 'admin.example' });

    // Owner creates topic mentioning @alice.example (with @admin.example inside [code], which must NOT trigger mention)
    const tRes = await req('/api/forum/topics', 'POST', 'owner', {
      boardSlug: 'general',
      title: 'Notification Signal Check',
      body: 'Paging @alice.example for review.\n[code=txt]@admin.example inside code should be ignored[/code]',
    });
    assert.equal(tRes.status, 201);
    const topic = await tRes.json();

    // Alice has 1 unread mention notification & sees `general` as unread; Admin has 0
    const aliceMe1 = await (await req('/api/forum/me', 'GET', 'alice')).json();
    assert.equal(aliceMe1.unreadNotifications, 1);
    const adminMe1 = await (await req('/api/forum/me', 'GET', 'admin')).json();
    assert.equal(adminMe1.unreadNotifications, 0);

    const aliceIdx1 = await (await req('/api/forum/index', 'GET', 'alice')).json();
    assert.equal(aliceIdx1.boards.find(b => b.slug === 'general').hasUnread, true);
    assert.equal(aliceIdx1.unreadNotifications, 1);

    const aliceNotifs1 = await (await req('/api/forum/notifications', 'GET', 'alice')).json();
    assert.equal(aliceNotifs1.unreadCount, 1);
    assert.equal(aliceNotifs1.notifications[0].kind, 'mention');
    assert.equal(aliceNotifs1.notifications[0].actorHandle, 'lastnpcalex.agency');
    assert.equal(aliceNotifs1.notifications[0].topicRkey, topic.rkey);

    // Alice replies quoting Owner AND mentioning @lastnpcalex.agency -> Owner gets 1 deduplicated 'quote' notification (not 3!)
    const replyRes = await req('/api/forum/posts', 'POST', 'alice', {
      topicUri: topic.uri,
      quoteUri: topic.uri,
      body: '[quote=lastnpcalex.agency]Notification Signal Check[/quote]\nThanks @lastnpcalex.agency, checking [b]quote[/b] priority.',
    });
    assert.equal(replyRes.status, 201);
    const aliceReply = await replyRes.json();

    const ownerNotifs = await (await req('/api/forum/notifications', 'GET', 'owner')).json();
    assert.equal(ownerNotifs.unreadCount, 1);
    assert.equal(ownerNotifs.notifications.length, 1);
    assert.equal(ownerNotifs.notifications[0].kind, 'quote');
    assert.equal(ownerNotifs.notifications[0].postRkey, aliceReply.rkey);
    assert.doesNotMatch(ownerNotifs.notifications[0].excerpt, /\[b\]/);
    assert.match(ownerNotifs.notifications[0].excerpt, /Thanks @lastnpcalex\.agency, checking quote priority\./);

    // Alice was auto-watched when she replied; Owner replying notifies Alice ('reply') and produces 0 self-notifications for Owner
    const ownerReplyRes = await req('/api/forum/posts', 'POST', 'owner', {
      topicUri: topic.uri,
      body: 'Self follow-up reply for watchers.',
    });
    assert.equal(ownerReplyRes.status, 201);

    const ownerNotifsAfterSelf = await (await req('/api/forum/notifications', 'GET', 'owner')).json();
    assert.equal(ownerNotifsAfterSelf.notifications.length, 1);

    const aliceNotifs2 = await (await req('/api/forum/notifications', 'GET', 'alice')).json();
    assert.equal(aliceNotifs2.unreadCount, 2);
    assert.equal(aliceNotifs2.notifications.some(n => n.kind === 'reply'), true);
    assert.equal(aliceNotifs2.watchedTopics.some(w => w.rkey === topic.rkey), true);

    // Opening the topic marks both topic_reads and topic notifications read for Owner
    const ownerTopicView = await (await req(`/api/forum/topics/${encodeURIComponent(OWNER_DID)}/${topic.rkey}`, 'GET', 'owner')).json();
    assert.equal(ownerTopicView.watching, true);
    assert.equal(ownerTopicView.unreadNotifications, 0);

    // Watch toggle DELETE/POST + Mark All Read
    assert.equal((await (await req(`/api/forum/topics/${encodeURIComponent(OWNER_DID)}/${topic.rkey}/watch`, 'DELETE', 'alice')).json()).watching, false);
    assert.equal((await (await req(`/api/forum/topics/${encodeURIComponent(OWNER_DID)}/${topic.rkey}/watch`, 'POST', 'alice')).json()).watching, true);

    const singleRead = await (await req('/api/forum/notifications/read', 'POST', 'alice', {
      id: aliceNotifs2.notifications[0].id,
    })).json();
    assert.equal(singleRead.unreadNotifications, 1);

    const allRead = await (await req('/api/forum/notifications/read', 'POST', 'alice', { all: true })).json();
    assert.equal(allRead.unreadNotifications, 0);

    assert.equal((await req('/api/forum/mark-read', 'POST', 'alice', { boardSlug: 'general' })).status, 200);
    const aliceIdxAfterMark = await (await req('/api/forum/index', 'GET', 'alice')).json();
    assert.equal(aliceIdxAfterMark.boards.find(b => b.slug === 'general').hasUnread, false);

    // NSFW isolation: NSFW board mention hidden under nsfwMode='hide', masked under 'warn'
    await req('/api/forum/admin/boards', 'POST', 'owner', {
      slug: 'nsfw-slop',
      category: 'SLOP',
      title: 'NSFW Slop',
      description: '18+ board',
      sortOrder: 90,
      nsfw: true,
    });
    await req('/api/forum/profile', 'PUT', 'owner', { displayName: 'Owner', prefs: { nsfwMode: 'show' } });
    await req('/api/forum/topics', 'POST', 'owner', {
      boardSlug: 'nsfw-slop',
      title: 'Adult Ping Thread',
      body: 'Secret adult ping @alice.example',
    });

    const aliceHideNotifs = await (await req('/api/forum/notifications', 'GET', 'alice')).json();
    assert.equal(aliceHideNotifs.unreadCount, 0);
    assert.equal(aliceHideNotifs.notifications.some(n => n.boardSlug === 'nsfw-slop'), false);

    await req('/api/forum/profile', 'PUT', 'alice', {
      displayName: 'Alice',
      prefs: { nsfwMode: 'warn', notifyMentions: false, notifyReplies: false, autoWatchTopics: false },
    });
    const aliceWarnNotifs = await (await req('/api/forum/notifications', 'GET', 'alice')).json();
    assert.equal(aliceWarnNotifs.unreadCount, 1);
    const maskedHit = aliceWarnNotifs.notifications.find(n => n.boardSlug === 'nsfw-slop');
    assert.equal(maskedHit.topicTitle, '[18+] Adult Ping Thread');
    assert.equal(maskedHit.excerpt, '18+ content (open thread to view)');

    // Disabled notifyMentions + notifyReplies + autoWatchTopics suppresses future alerts & auto-watch
    await req('/api/forum/notifications/read', 'POST', 'alice', { all: true });
    const t2Res = await req('/api/forum/topics', 'POST', 'owner', {
      boardSlug: 'general',
      title: 'Quiet Ping',
      body: 'Hello @alice.example with mentions disabled.',
    });
    const t2 = await t2Res.json();
    assert.equal((await (await req('/api/forum/me', 'GET', 'alice')).json()).unreadNotifications, 0);

    // Alice replies to t2 with autoWatchTopics: false -> does NOT add t2 to watchedTopics
    await req('/api/forum/posts', 'POST', 'alice', {
      topicUri: t2.uri,
      body: 'Replying without auto-watch.',
    });
    const aliceAfterNoAuto = await (await req('/api/forum/notifications', 'GET', 'alice')).json();
    assert.equal(aliceAfterNoAuto.watchedTopics.some(w => w.rkey === t2.rkey), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Private R2 forum media upload, Range streaming, magic-byte validation, and 9 GB freeze work end-to-end', async () => {
  const env = await makeSessionEnv({
    sessions: {
      owner: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: ownerManageScopes },
      alice: { did: ALICE_DID, handle: 'alice.example', pds: 'https://pds.alice.example', scope: `atproto ${fScope}` },
      stranger: { did: STRANGER_DID, handle: 'stranger.example', pds: 'https://pds.stranger', scope: `atproto ${fScope}` },
    },
  });
  const log = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = mockForumPds(log);

  const reqJson = (path, method = 'GET', sessionId = null, body = null) => worker.fetch(new Request(`${FORUM_ORIGIN}${path}`, {
    method,
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      ...(method !== 'GET' && method !== 'HEAD' ? { Origin: FORUM_ORIGIN, 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);

  const reqUpload = (sessionId, bytes, mime, filename, altText = '') => worker.fetch(new Request(`${FORUM_ORIGIN}/api/forum/media`, {
    method: 'POST',
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      Origin: FORUM_ORIGIN,
      'Content-Type': mime,
      'X-Forum-Filename': encodeURIComponent(filename),
      ...(altText ? { 'X-Forum-Alt': encodeURIComponent(altText) } : {}),
    },
    body: bytes,
  }), env);

  try {
    await env.DB.prepare(
      `INSERT INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
       VALUES (?, ?, 'alice.example', 1, 1, 'member', ?, 0, ?)`,
    ).bind(forumSpaceUri(), ALICE_DID, OWNER_DID, '2026-12-02T00:00:00.000Z').run();

    // Unauthenticated & non-member are strictly blocked (zero leak)
    assert.equal((await reqJson('/api/forum/media/quota', 'GET', null)).status, 401);
    assert.equal((await reqJson('/api/forum/media/quota', 'GET', 'stranger')).status, 403);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4]);
    const mp4Bytes = new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70,
      0x69, 0x73, 0x6F, 0x6D, 0x00, 0x00, 0x02, 0x00,
    ]);

    // Spoofed SVG/HTML disguised as image/png must be rejected
    const fakePng = new TextEncoder().encode('<svg onload=alert(1)></svg>');
    const spoofRes = await reqUpload('alice', fakePng, 'image/png', 'evil.png');
    assert.equal(spoofRes.status, 400);

    // Oversized PNG (> 8 MB) rejected with 413
    const hugePng = new Uint8Array(8 * 1024 * 1024 + 16);
    hugePng.set(pngBytes.subarray(0, 8), 0);
    const hugeRes = await reqUpload('alice', hugePng, 'image/png', 'huge.png');
    assert.equal(hugeRes.status, 413);

    // Valid PNG + MP4 uploads succeed & return safe BBCode (with optional alt text)
    const upImgRes = await reqUpload('alice', pngBytes, 'image/png', 'shot [1].png', 'Terminal diagram with [brackets] and "quotes"');
    assert.equal(upImgRes.status, 201);
    const upImg = await upImgRes.json();
    assert.equal(upImg.media.kind, 'image');
    assert.equal(upImg.media.altText, "Terminal diagram with (brackets) and 'quotes'");
    assert.match(upImg.media.bbcode, /^\[img=shot 1\.png alt="Terminal diagram with \(brackets\) and 'quotes'"\]\/api\/forum\/media\/[a-f0-9]+\[\/img\]$/);

    const upVidRes = await reqUpload('owner', mp4Bytes, 'video/mp4', 'walkthrough.mp4');
    assert.equal(upVidRes.status, 201);
    const upVid = await upVidRes.json();
    assert.equal(upVid.media.kind, 'video');
    assert.equal(upVid.media.altText, '');
    assert.match(upVid.media.bbcode, /^\[video=walkthrough\.mp4\]\/api\/forum\/media\/[a-f0-9]+\[\/video\]$/);

    // Owner/uploader can PATCH alt text; other regular members cannot (403)
    const forbidAlt = await reqJson(upVid.media.url, 'PATCH', 'alice', { altText: 'Unauthorized edit' });
    assert.equal(forbidAlt.status, 403);
    const patchVidRes = await reqJson(upVid.media.url, 'PATCH', 'owner', { altText: 'Setting up custom skins & *dark* mode' });
    assert.equal(patchVidRes.status, 200);
    const patchVid = await patchVidRes.json();
    assert.equal(patchVid.media.altText, 'Setting up custom skins & *dark* mode');
    assert.match(patchVid.media.bbcode, /^\[video=walkthrough\.mp4 alt="Setting up custom skins & \*dark\* mode"\]\/api\/forum\/media\/[a-f0-9]+\[\/video\]$/);

    // Private streaming + HEAD + Range (206) + invalid Range (416) + non-member block (403)
    assert.equal((await reqJson(upVid.media.url, 'GET', null)).status, 401);
    assert.equal((await reqJson(upVid.media.url, 'GET', 'stranger')).status, 403);

    const headRes = await reqJson(upVid.media.url, 'HEAD', 'alice');
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('Accept-Ranges'), 'bytes');
    assert.equal(headRes.headers.get('Content-Type'), 'video/mp4');

    const fullRes = await reqJson(upVid.media.url, 'GET', 'alice');
    assert.equal(fullRes.status, 200);
    assert.equal((await fullRes.arrayBuffer()).byteLength, mp4Bytes.byteLength);

    const rangeRes = await worker.fetch(new Request(`${FORUM_ORIGIN}${upVid.media.url}`, {
      method: 'GET',
      headers: { Cookie: 'session=alice', Range: 'bytes=0-7' },
    }), env);
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('Content-Range'), 'bytes 0-7/16');
    assert.equal((await rangeRes.arrayBuffer()).byteLength, 8);

    const badRangeRes = await worker.fetch(new Request(`${FORUM_ORIGIN}${upVid.media.url}`, {
      method: 'GET',
      headers: { Cookie: 'session=alice', Range: 'bytes=999-1000' },
    }), env);
    assert.equal(badRangeRes.status, 416);

    // Hard 9.0 GB freeze triggers HTTP 507 & deletion unfreezes
    await env.DB.prepare(
      `INSERT INTO forum_media
       (id, space_uri, uploader_did, uploader_handle, r2_key, filename, mime, kind, size_bytes, created_at, deleted)
       VALUES ('capfiller00000001', ?, ?, 'lastnpcalex.agency', 'forum/capfiller00000001.mp4', 'archive.mp4', 'video/mp4', 'video', 8999999990, '2026-12-02T00:05:00.000Z', 0)`,
    ).bind(forumSpaceUri(), OWNER_DID).run();

    const frozenRes = await reqUpload('alice', mp4Bytes, 'video/mp4', 'overcap.mp4');
    assert.equal(frozenRes.status, 507);
    const frozenJson = await frozenRes.json();
    assert.equal(frozenJson.quota.warnLevel, 'frozen');

    // Non-owner regular member cannot delete someone else's attachment (403)
    const forbidDel = await reqJson('/api/forum/media/capfiller00000001', 'DELETE', 'alice');
    assert.equal(forbidDel.status, 403);

    // Owner/uploader deletes filler -> unfreezes uploads cleanly
    const ownerDel = await reqJson('/api/forum/media/capfiller00000001', 'DELETE', 'owner');
    assert.equal(ownerDel.status, 200);
    assert.equal((await ownerDel.json()).quota.frozen, false);

    const retryRes = await reqUpload('alice', mp4Bytes, 'video/mp4', 'unfrozen.mp4');
    assert.equal(retryRes.status, 201);

    // BBCode renderer allows internal /api/forum/media/:id tags, preserves alt text safely, hides inside [nsfw], rejects external video URLs
    const rendered = renderForumMarkup(
      `${upVid.media.bbcode}\n${patchVid.media.bbcode}\n${upImg.media.bbcode}\n[img alt="Alt with *stars* and <img onerror=alert(1)>"]/api/forum/media/1234567890abcdef[/img]\n[audio=Clip.wav alt="Spoken field note"]/api/forum/media/abcdef0123456789[/audio]\n[video]https://evil.example/a.mp4[/video]\n[nsfw]${upVid.media.bbcode}[/nsfw]`,
      { nsfwMode: 'hide' },
    );
    assert.match(rendered, /<video class="forum-media-video" controls playsinline preload="metadata" src="\/api\/forum\/media\/[a-f0-9]+"><\/video>/);
    assert.match(rendered, /<video class="forum-media-video" controls playsinline preload="metadata" src="\/api\/forum\/media\/[a-f0-9]+" aria-label="Setting up custom skins &amp; \*dark\* mode"><\/video>/);
    assert.match(rendered, /<img class="forum-media-img" src="\/api\/forum\/media\/[a-f0-9]+" alt="Terminal diagram with \(brackets\) and &#39;quotes&#39;" loading="lazy">/);
    assert.match(rendered, /<img class="forum-media-img" src="\/api\/forum\/media\/1234567890abcdef" alt="Alt with \*stars\* and &lt;img onerror=alert\(1\)&gt;" loading="lazy">/);
    assert.doesNotMatch(rendered, /<em>stars<\/em>/);
    assert.doesNotMatch(rendered, /onerror=alert\(1\)>/);
    assert.match(rendered, /<audio class="forum-media-audio" controls preload="metadata" src="\/api\/forum\/media\/abcdef0123456789" aria-label="Spoken field note"><\/audio>/);
    assert.match(rendered, /<details class="forum-media-alt"><summary class="forum-media-alt-badge" aria-label="Show alt text description">ALT<\/summary><div class="forum-media-alt-text">Spoken field note<\/div><\/details>/);
    assert.equal(rendered.includes('evil.example/a.mp4</video>'), false);
    assert.equal(rendered.includes('data-nsfw-hidden="true"'), true);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Owner forum login includes manage scopes after lexicons are published and sync reports needsManageScope honestly', async () => {
  const env = await makeSessionEnv({
    sessions: {
      ownerNoManage: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: `atproto ${fScope}` },
      ownerManage: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: ownerManageScopes },
    },
  });

  const parScopes = [];
  const log = [];
  const baseFetch = mockForumPds(log);
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle')) {
      const h = new URL(u).searchParams.get('handle');
      if (h === 'lastnpcalex.agency') return Response.json({ did: OWNER_DID });
    }
    if (u === 'https://pds.owner/.well-known/oauth-protected-resource') {
      return Response.json({ resource: 'https://pds.owner', authorization_servers: ['https://auth.owner'] });
    }
    if (u === 'https://auth.owner/.well-known/oauth-authorization-server') {
      return Response.json({
        issuer: 'https://auth.owner',
        scopes_supported: ['atproto'],
        authorization_endpoint: 'https://auth.owner/authorize',
        token_endpoint: 'https://auth.owner/oauth/token',
        pushed_authorization_request_endpoint: 'https://auth.owner/oauth/par',
      });
    }
    if (u === 'https://auth.owner/oauth/par') {
      parScopes.push(new URLSearchParams(init.body).get('scope'));
      return Response.json({ request_uri: 'urn:ietf:params:oauth:request_uri:syncfix' });
    }
    if (u === 'https://pds.alice.example/.well-known/oauth-protected-resource') {
      return Response.json({ resource: 'https://pds.alice.example', authorization_servers: ['https://auth.alice'] });
    }
    if (u === 'https://auth.alice/.well-known/oauth-authorization-server') {
      return Response.json({
        issuer: 'https://auth.alice',
        scopes_supported: ['atproto'],
        authorization_endpoint: 'https://auth.alice/authorize',
        token_endpoint: 'https://auth.alice/oauth/token',
        pushed_authorization_request_endpoint: 'https://auth.alice/oauth/par',
      });
    }
    if (u === 'https://auth.alice/oauth/par') {
      parScopes.push(new URLSearchParams(init.body).get('scope'));
      return Response.json({ request_uri: 'urn:ietf:params:oauth:request_uri:alice' });
    }
    return baseFetch(url, init);
  };

  const req = (path, method = 'GET', sessionId = null, body = null) => worker.fetch(new Request(`${FORUM_ORIGIN}${path}`, {
    method,
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      ...(method !== 'GET' ? { Origin: FORUM_ORIGIN, 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);

  try {
    assert.equal((await req('/api/admin/spaces/publish-lexicons', 'POST', 'ownerManage')).status, 200);

    // Owner normal forum login receives manage scopes; member login receives member-only forum scope
    assert.equal((await req('/api/oauth/login', 'POST', null, { handle: 'lastnpcalex.agency', scopeProfile: 'forum' })).status, 200);
    assert.equal(parScopes.at(-1), ownerManageScopes);

    assert.equal((await req('/api/oauth/login', 'POST', null, { handle: 'alice.example', scopeProfile: 'forum' })).status, 200);
    assert.equal(parScopes.at(-1), `atproto ${fScope}`);

    // Seed a pending PDS membership row (pds_sync_pending = 1)
    await env.DB.prepare(
      `INSERT INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
       VALUES (?, ?, 'lathrys.at', 1, 1, 'member', ?, 1, '2026-12-02T18:32:01.000Z')`,
    ).bind(forumSpaceUri(), ALICE_DID, OWNER_DID).run();

    // Sync without manage scope does NOT claim flush succeeded: flags needsManageScope + pendingRemaining
    const noManageSync = await (await req('/api/admin/spaces/sync', 'POST', 'ownerNoManage')).json();
    assert.equal(noManageSync.needsManageScope, true);
    assert.equal(noManageSync.flushedMemberships, 0);
    assert.equal(noManageSync.pendingRemaining, 1);

    // Sync with manage scope flushes cleanly and zeroes pendingRemaining
    const manageSync = await (await req('/api/admin/spaces/sync', 'POST', 'ownerManage')).json();
    assert.equal(manageSync.needsManageScope, false);
    assert.equal(manageSync.flushedMemberships, 1);
    assert.equal(manageSync.pendingRemaining, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Forum HTML headers avoid duplicate public caching, advertise FORUM_UI_VERSION, and render meme/origin media tags cleanly', async () => {
  const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const forumsHtml = readFileSync(join(rootDir, 'forums.html'), 'utf8');
  const forumsJs = readFileSync(join(rootDir, 'js', 'forums.js'), 'utf8');

  assert.match(forumsHtml, new RegExp(`/css/forums\\.css\\?v=${FORUM_UI_VERSION}`));
  assert.match(forumsHtml, new RegExp(`/js/forums\\.js\\?v=${FORUM_UI_VERSION}`));
  assert.match(forumsJs, new RegExp(`const FORUM_UI_VERSION = '${FORUM_UI_VERSION}'`));
  assert.match(forumsJs, new RegExp(`'\\./bbcode\\.js\\?v=${FORUM_UI_VERSION}'`));
  assert.match(forumsJs, new RegExp(`'\\./bsky-typeahead\\.js\\?v=${FORUM_UI_VERSION}'`));

  const assetHtml = new Response(forumsHtml, {
    status: 200,
    headers: {
      'content-type': 'text/html',
      'cache-control': 'public, max-age=0, must-revalidate',
      etag: '"edge-stale-etag"',
    },
  });
  const env = await makeSessionEnv({
    sessions: {
      alice: { did: ALICE_DID, handle: 'alice.example', pds: 'https://pds.alice.example', scope: `atproto ${fScope}` },
    },
    assets: {
      '/forums.html': assetHtml,
    },
  });
  await env.DB.prepare(
    `INSERT OR IGNORE INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
     VALUES (?, ?, 'alice.example', 1, 1, 'member', ?, 0, '2026-12-02T18:00:00.000Z')`,
  ).bind(forumSpaceUri(), ALICE_DID, OWNER_DID).run();

  const htmlGet = await worker.fetch(new Request(`${FORUM_ORIGIN}/topic/${encodeURIComponent(OWNER_DID)}/3n3pxg2fel32j`, { method: 'GET' }), env);
  assert.equal(htmlGet.status, 200);
  assert.equal(htmlGet.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(htmlGet.headers.get('cache-control'), 'no-cache, no-store, must-revalidate');
  assert.equal(htmlGet.headers.get('etag'), null);
  assert.match(await htmlGet.text(), /forums\.js\?v=/);

  const htmlHead = await worker.fetch(new Request(`${FORUM_ORIGIN}/`, { method: 'HEAD' }), env);
  assert.equal(htmlHead.status, 200);
  assert.equal(htmlHead.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(htmlHead.headers.get('cache-control'), 'no-cache, no-store, must-revalidate');
  assert.equal(await htmlHead.text(), '');

  const anonMeRes = await worker.fetch(new Request(`${FORUM_ORIGIN}/api/forum/me`), env);
  assert.equal(anonMeRes.status, 200);
  assert.equal(anonMeRes.headers.get('x-forum-ui-version'), FORUM_UI_VERSION);
  assert.equal((await anonMeRes.json()).uiVersion, FORUM_UI_VERSION);

  const authMeRes = await worker.fetch(new Request(`${FORUM_ORIGIN}/api/forum/me`, {
    headers: { Cookie: 'session=alice' },
  }), env);
  assert.equal(authMeRes.status, 200);
  assert.equal(authMeRes.headers.get('x-forum-ui-version'), FORUM_UI_VERSION);
  assert.equal((await authMeRes.json()).uiVersion, FORUM_UI_VERSION);

  // Render exact reported thread meme tags + same-origin absolute URLs, while rejecting third-party URLs
  const renderedTopic = renderForumMarkup(
    "post 'em if you got em\n[img=1796139368434.jpg]/api/forum/media/e7a2a1f038417512278b[/img]\n[img=-r4cmfg.jpg]https://forums.lastnpcalex.agency/api/forum/media/c437f0160b3b90dfcc18[/img]\n[img=evil.jpg]https://evil.example/track.png[/img]",
  );
  assert.match(renderedTopic, /<img class="forum-media-img" src="\/api\/forum\/media\/e7a2a1f038417512278b" alt="1796139368434\.jpg" loading="lazy">/);
  assert.match(renderedTopic, /<img class="forum-media-img" src="\/api\/forum\/media\/c437f0160b3b90dfcc18" alt="-r4cmfg\.jpg" loading="lazy">/);
  assert.doesNotMatch(renderedTopic, /evil\.example\/track\.png"[^>]*>/);
  assert.match(renderedTopic, /\[img=evil\.jpg\]https:\/\/evil\.example\/track\.png\[\/img\]/);
});
