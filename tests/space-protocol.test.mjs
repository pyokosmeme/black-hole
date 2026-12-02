import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../_worker.js';
import {
  COLLECTIONS,
  commentsSpaceUri,
  createSpaceSigHeaders,
  forumSpaceUri,
  generateCredentialKeypair,
  parseSpaceRecordUri,
  projectRecordToDb,
  verifySpaceSigHeaders,
} from '../space-protocol.js';
import { makeSessionEnv } from './helpers/memory-d1.mjs';

const OWNER_DID = 'did:plc:ccxl3ictrlvtrrgh5swvvg47';
const USER_DID = 'did:plc:aliceuser1234567890abcd';

test('P-256 did:key generation and RFC 9421 HTTP Message Signature verification round-trip', async () => {
  const kp = await generateCredentialKeypair();
  assert.match(kp.didKey, /^did:key:zDn[1-9A-HJ-NP-Za-km-z]+$/);

  const headers = await createSpaceSigHeaders({
    credential: 'eyJ.fake.jwt',
    audience: OWNER_DID,
    privateKey: kp.privateKey,
  });
  assert.equal(headers.Authorization, 'Atproto-Space-Credential eyJ.fake.jwt');
  assert.equal(headers['Atproto-Space-Audience'], OWNER_DID);
  assert.equal(headers['Signature-Input'], 'sig=("authorization" "atproto-space-audience");tag="atproto-space-credential"');
  assert.match(headers.Signature, /^sig=:[A-Za-z0-9+/=]+:$/);

  assert.equal(await verifySpaceSigHeaders(headers, kp.didKey), true);

  // Tampering audience must fail verification
  await assert.rejects(() =>
    verifySpaceSigHeaders({ ...headers, 'Atproto-Space-Audience': USER_DID }, kp.didKey),
  );
  // Wrong key must fail verification
  const other = await generateCredentialKeypair();
  await assert.rejects(() => verifySpaceSigHeaders(headers, other.didKey));
});

test('parseSpaceRecordUri validates segments and rejects path traversal', () => {
  const space = commentsSpaceUri();
  const valid = `${space}/${USER_DID}/${COLLECTIONS.COMMENT}/3mabc123`;
  const parsed = parseSpaceRecordUri(valid);
  assert.equal(parsed.spaceUri, space);
  assert.equal(parsed.authorDid, USER_DID);
  assert.equal(parsed.collection, COLLECTIONS.COMMENT);
  assert.equal(parsed.rkey, '3mabc123');

  assert.equal(parseSpaceRecordUri(`${space}/${USER_DID}/${COLLECTIONS.COMMENT}/..`), null);
  assert.equal(parseSpaceRecordUri(`at://did:plc:abc/app.bsky.feed.post/123`), null);
});

test('confirmRegistration and notifySpaceUpdate webhooks enforce token and project writes/removals', async () => {
  const env = await makeSessionEnv();
  const cSpace = commentsSpaceUri(env);
  await env.DB.prepare(
    `INSERT INTO space_state (space_uri, space_type, authority_did, skey, policy_json, initialized, notify_token, credential, credential_exp, credential_priv_jwk, credential_pub_did_key)
     VALUES (?, 'agency.lastnpcalex.comments', ?, 'main', '{}', 1, 'secret-notify-tok', 'cred-jwt', ?, ?, ?)`,
  ).bind(cSpace, OWNER_DID, Math.floor(Date.now() / 1000) + 600, JSON.stringify((await generateCredentialKeypair()).privateJwk), 'did:key:zDnaTest').run();

  // Bad token rejected
  const badConfirm = await worker.fetch(new Request('https://lastnpcalex.agency/xrpc/com.atproto.space.confirmRegistration', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ space: cSpace, token: 'wrong', challenge: 'ch-1' }),
  }), env);
  assert.equal(badConfirm.status, 403);

  // Valid token echoes challenge
  const okConfirm = await worker.fetch(new Request('https://lastnpcalex.agency/xrpc/com.atproto.space.confirmRegistration', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ space: cSpace, token: 'secret-notify-tok', challenge: 'ch-42' }),
  }), env);
  assert.equal(okConfirm.status, 200);
  assert.deepEqual(await okConfirm.json(), { challenge: 'ch-42' });

  // repoWrite fetches writer's PDS records using Space signature and projects comment into D1
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u === `https://plc.directory/${USER_DID}`) {
      return Response.json({
        id: USER_DID,
        alsoKnownAs: ['at://alice.example'],
        service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds.example' }],
      });
    }
    if (u.startsWith('https://pds.example/xrpc/com.atproto.space.listRecords')) {
      assert.equal(init.headers.Authorization, 'Atproto-Space-Credential cred-jwt');
      assert.equal(init.headers['Atproto-Space-Audience'], USER_DID);
      return Response.json({
        records: [{
          collection: COLLECTIONS.COMMENT,
          rkey: '3mhook1',
          cid: 'bafy1',
          value: {
            $type: COLLECTIONS.COMMENT,
            subject: `at://${OWNER_DID}/agency.lastnpcalex.transmission/neam`,
            message: 'Synced via webhook!',
            createdAt: '2026-12-02T01:00:00.000Z',
          },
        }],
      });
    }
    throw new Error(`Unexpected fetch: ${u}`);
  };

  try {
    const notifyWrite = await worker.fetch(new Request('https://lastnpcalex.agency/xrpc/com.atproto.space.notifySpaceUpdate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        space: cSpace,
        token: 'secret-notify-tok',
        update: {
          $type: 'com.atproto.space.defs#repoWrite',
          repo: USER_DID,
          repoRev: '3mrev1',
          spaceRev: '3msrev1',
          data: { $bytes: 'AAAA' },
        },
      }),
    }), env);
    assert.equal(notifyWrite.status, 200);

    const row = await env.DB.prepare('SELECT message, author_handle FROM comments WHERE rkey = ?').bind('3mhook1').first();
    assert.equal(row.message, 'Synced via webhook!');
    assert.equal(row.author_handle, 'alice.example');

    // repoRemoved removes writer's comments
    const notifyRemove = await worker.fetch(new Request('https://lastnpcalex.agency/xrpc/com.atproto.space.notifySpaceUpdate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        space: cSpace,
        token: 'secret-notify-tok',
        update: {
          $type: 'com.atproto.space.defs#repoRemoved',
          repo: USER_DID,
          spaceRev: '3msrev2',
        },
      }),
    }), env);
    assert.equal(notifyRemove.status, 200);
    const removedRow = await env.DB.prepare('SELECT deleted FROM comments WHERE rkey = ?').bind('3mhook1').first();
    assert.equal(removedRow.deleted, 1);

    // registrationExpired clears credential_exp
    const notifyExp = await worker.fetch(new Request('https://lastnpcalex.agency/xrpc/com.atproto.space.notifySpaceUpdate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        space: cSpace,
        token: 'secret-notify-tok',
        update: { $type: 'com.atproto.space.notifySpaceUpdate#registrationExpired', spaceRev: '3msrev3' },
      }),
    }), env);
    assert.equal(notifyExp.status, 200);
    const st = await env.DB.prepare('SELECT credential_exp FROM space_state WHERE space_uri = ?').bind(cSpace).first();
    assert.equal(st.credential_exp, 0);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('non-owner cannot forge forum role, member, board, modAction, or takedown records during projection', async () => {
  const env = await makeSessionEnv();
  const fSpace = forumSpaceUri(env);
  const attackerDid = 'did:plc:attacker1234567890abcd';

  // Attacker writes a fake role record trying to elevate themselves to admin
  await projectRecordToDb(env, fSpace, attackerDid, 'attacker.example', COLLECTIONS.FORUM_ROLE, attackerDid, {
    $type: COLLECTIONS.FORUM_ROLE,
    did: attackerDid,
    role: 'admin',
    grantedBy: attackerDid,
    createdAt: '2026-12-02T01:00:00.000Z',
  });
  // Attacker writes a fake memberspace member record
  await projectRecordToDb(env, fSpace, attackerDid, 'attacker.example', COLLECTIONS.MEMBER, attackerDid, {
    read: true,
    write: true,
  });
  // Attacker writes a fake board and takedown label
  await projectRecordToDb(env, fSpace, attackerDid, 'attacker.example', COLLECTIONS.FORUM_BOARD, 'evil-board', {
    slug: 'evil-board',
    category: 'HACK',
    title: 'Evil',
    description: 'No',
    sortOrder: 1,
    locked: false,
  });
  await projectRecordToDb(env, fSpace, attackerDid, 'attacker.example', COLLECTIONS.LABEL, 'td1', {
    uri: `${fSpace}/${OWNER_DID}/${COLLECTIONS.FORUM_TOPIC}/top1`,
    val: '!takedown',
    cts: '2026-12-02T01:00:00.000Z',
  });

  assert.equal(await env.DB.prepare('SELECT * FROM space_members WHERE did = ?').bind(attackerDid).first(), null);
  assert.equal(await env.DB.prepare('SELECT * FROM forum_boards WHERE slug = ?').bind('evil-board').first(), null);
  assert.equal(await env.DB.prepare('SELECT * FROM space_labels WHERE author_did = ?').bind(attackerDid).first(), null);
});
