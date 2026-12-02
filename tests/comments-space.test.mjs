import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../_worker.js';
import {
  COLLECTIONS,
  COMMENTS_SPACE_TYPE,
  FORUM_SPACE_TYPE,
  commentsSpaceUri,
  forumSpaceUri,
} from '../space-protocol.js';
import { makeSessionEnv } from './helpers/memory-d1.mjs';

const OWNER_DID = 'did:plc:ccxl3ictrlvtrrgh5swvvg47';
const ADMIN_DID = 'did:plc:forumadmin1234567890abcd';
const ALICE_DID = 'did:plc:aliceuser1234567890abcd';
const BOB_DID = 'did:plc:bobuser1234567890abcdef';

const ORIGIN = 'https://lastnpcalex.agency';
const cScope = `space:${COMMENTS_SPACE_TYPE}?authority=${OWNER_DID}`;
const fScope = `space:${FORUM_SPACE_TYPE}?authority=${OWNER_DID}`;
const manageCommentsScope = `${cScope}&manage=create&manage=update`;

function mockPdsCalls(pdsLog) {
  let seq = 1;
  return async (url, init = {}) => {
    const u = String(url);
    const body = init.body ? JSON.parse(init.body) : null;
    pdsLog.push({ url: u, method: init.method || 'GET', body });
    if (u.endsWith('/xrpc/com.atproto.space.createRecord')) {
      const rkey = body.rkey || `3mrec${seq++}`;
      return Response.json({
        uri: `${body.space}/${body.repo}/${body.collection}/${rkey}`,
        cid: `bafy-${rkey}`,
      });
    }
    if (u.endsWith('/xrpc/com.atproto.space.putRecord')) {
      return Response.json({
        uri: `${body.space}/${body.repo}/${body.collection}/${body.rkey}`,
        cid: `bafy-${body.rkey}`,
      });
    }
    if (u.endsWith('/xrpc/com.atproto.space.deleteRecord')) {
      return Response.json({});
    }
    if (u.endsWith('/xrpc/com.atproto.memberspace.putMembers') ||
        u.endsWith('/xrpc/com.atproto.memberspace.removeMembers') ||
        u.endsWith('/xrpc/com.atproto.space.removeWriter')) {
      return Response.json({});
    }
    throw new Error(`Unexpected fetch in comments test: ${u}`);
  };
}

test('Comments Space supports open default commenting, likes, self-delete, takedowns, and admin revoke/restore', async () => {
  const env = await makeSessionEnv({
    sessions: {
      owner: { did: OWNER_DID, handle: 'lastnpcalex.agency', pds: 'https://pds.owner', scope: `atproto transition:generic ${cScope} ${manageCommentsScope}` },
      admin: { did: ADMIN_DID, handle: 'mod.example', pds: 'https://pds.mod', scope: `atproto transition:generic ${cScope} ${fScope}` },
      alice: { did: ALICE_DID, handle: 'alice.example', pds: 'https://pds.alice', scope: `atproto transition:generic ${cScope}` },
      bob: { did: BOB_DID, handle: 'bob.example', pds: 'https://pds.bob', scope: `atproto transition:generic ${cScope}` },
    },
  });

  // Seed ADMIN_DID as a delegated Forum Admin so they also moderate comments
  await env.DB.prepare(
    `INSERT INTO space_members (space_uri, did, handle, can_read, can_write, role, granted_by, pds_sync_pending, updated_at)
     VALUES (?, ?, 'mod.example', 1, 1, 'admin', ?, 0, '2026-12-02T00:00:00.000Z')`,
  ).bind(forumSpaceUri(env), ADMIN_DID, OWNER_DID).run();

  const pdsLog = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = mockPdsCalls(pdsLog);

  const req = (path, method = 'GET', sessionId = null, body = null) => worker.fetch(new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      ...(sessionId ? { Cookie: `session=${sessionId}` } : {}),
      ...(method !== 'GET' ? { Origin: ORIGIN, 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }), env);

  try {
    // 1. Alice (any random ATProto account, never pre-invited) posts a comment by default!
    const postRes = await req('/api/comments', 'POST', 'alice', {
      subject: 'neam',
      message: 'First contact in the Space!',
    });
    assert.equal(postRes.status, 201);
    const posted = await postRes.json();
    assert.equal(posted.comment.author, ALICE_DID);
    assert.ok(posted.uri.startsWith(`${commentsSpaceUri(env)}/${ALICE_DID}/${COLLECTIONS.COMMENT}/`));

    // Verify it wrote into Alice's PDS via com.atproto.space.createRecord
    const createCall = pdsLog.find(c => c.url === 'https://pds.alice/xrpc/com.atproto.space.createRecord');
    assert.ok(createCall);
    assert.equal(createCall.body.space, commentsSpaceUri(env));

    // 2. Public (unauthenticated) reader sees Alice's comment
    const pubList = await (await req('/api/comments?subject=neam')).json();
    assert.equal(pubList.comments.length, 1);
    assert.equal(pubList.comments[0].message, 'First contact in the Space!');

    // 3. Bob likes Alice's comment, then unlikes it
    const likeRes = await req('/api/comments/like', 'POST', 'bob', { targetUri: posted.uri });
    assert.equal(likeRes.status, 201);
    const liked = await likeRes.json();
    const afterLike = await (await req('/api/comments?subject=neam', 'GET', 'bob')).json();
    assert.equal(afterLike.comments[0].likes, 1);
    assert.equal(afterLike.comments[0].likedByMe, true);

    const unlikeRes = await req('/api/comments/like', 'DELETE', 'bob', { uri: liked.uri });
    assert.equal(unlikeRes.status, 200);
    const afterUnlike = await (await req('/api/comments?subject=neam', 'GET', 'bob')).json();
    assert.equal(afterUnlike.comments[0].likes, 0);

    // 4. Delegated Admin hides Alice's comment with !takedown label; public no longer sees it, Admin still sees hidden=true
    const tdRes = await req('/api/comments/takedown', 'POST', 'admin', { targetUri: posted.uri });
    assert.equal(tdRes.status, 201);
    const tdData = await tdRes.json();
    assert.equal((await (await req('/api/comments?subject=neam')).json()).comments.length, 0);
    const adminView = await (await req('/api/comments?subject=neam', 'GET', 'admin')).json();
    assert.equal(adminView.comments.length, 1);
    assert.equal(adminView.comments[0].hidden, true);

    // Unhide restores visibility
    assert.equal((await req('/api/comments/takedown', 'DELETE', 'admin', { labelUri: tdData.uri })).status, 200);
    assert.equal((await (await req('/api/comments?subject=neam')).json()).comments.length, 1);

    // 5. Delegated Admin CANNOT revoke Owner or themselves/another Admin (403)
    assert.equal((await req('/api/comments/revoke', 'POST', 'admin', { did: OWNER_DID })).status, 403);
    assert.equal((await req('/api/comments/revoke', 'POST', 'admin', { did: ADMIN_DID })).status, 403);

    // 6. Owner revokes Alice -> triggers putMembers (write: false) + removeWriter on Owner's PDS!
    const revokeRes = await req('/api/comments/revoke', 'POST', 'owner', { did: ALICE_DID });
    assert.equal(revokeRes.status, 200);
    const revokeData = await revokeRes.json();
    assert.equal(revokeData.pdsSynced, true);
    assert.ok(pdsLog.some(c =>
      c.url === 'https://pds.owner/xrpc/com.atproto.memberspace.putMembers' &&
      c.body.members[0].did === ALICE_DID && c.body.members[0].write === false,
    ));
    assert.ok(pdsLog.some(c =>
      c.url === 'https://pds.owner/xrpc/com.atproto.space.removeWriter' &&
      c.body.repo === ALICE_DID,
    ));

    // Alice's comment is hidden from public AND Alice is blocked from posting new comments (403)
    assert.equal((await (await req('/api/comments?subject=neam')).json()).comments.length, 0);
    const blockedPost = await req('/api/comments', 'POST', 'alice', { subject: 'neam', message: 'Still here?' });
    assert.equal(blockedPost.status, 403);

    // 7. Owner restores Alice -> calls removeMembers on PDS and Alice can comment again
    const restoreRes = await req('/api/comments/restore', 'POST', 'owner', { did: ALICE_DID });
    assert.equal(restoreRes.status, 200);
    assert.ok(pdsLog.some(c =>
      c.url === 'https://pds.owner/xrpc/com.atproto.memberspace.removeMembers' &&
      c.body.dids.includes(ALICE_DID),
    ));
    const resumedPost = await req('/api/comments', 'POST', 'alice', { subject: 'neam', message: 'Back online' });
    assert.equal(resumedPost.status, 201);
    const resumedData = await resumedPost.json();

    // 8. Bob cannot delete Alice's comment; Alice CAN delete her own comment
    assert.equal((await req('/api/comments', 'DELETE', 'bob', { uri: resumedData.uri })).status, 403);
    assert.equal((await req('/api/comments', 'DELETE', 'alice', { uri: resumedData.uri })).status, 200);
  } finally {
    globalThis.fetch = origFetch;
  }
});
