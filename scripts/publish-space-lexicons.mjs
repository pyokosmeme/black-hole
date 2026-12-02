/**
 * Publish agency.lastnpcalex.* Space and Forum Lexicon schemas as
 * `com.atproto.lexicon.schema` records on the authority PDS.
 *
 * Usage:
 *   LEXICON_AUTHORITY_PDS=https://oyster.us-east.host.bsky.network \
 *   LEXICON_AUTHORITY_HANDLE=lastnpcalex.agency \
 *   LEXICON_AUTHORITY_PASSWORD=... \
 *   node scripts/publish-space-lexicons.mjs
 *
 * Or pass --check to verify parity between lexicon/*.json and space-lexicons.js.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPACE_LEXICONS } from '../space-lexicons.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEXICON_COLLECTION = 'com.atproto.lexicon.schema';

async function verifyDiskParity() {
  for (const doc of SPACE_LEXICONS) {
    const filePath = path.join(ROOT, 'lexicon', `${doc.id}.json`);
    const disk = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (JSON.stringify(disk) !== JSON.stringify(doc)) {
      throw new Error(`Parity mismatch between ${filePath} and space-lexicons.js`);
    }
  }
}

async function xrpc(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) {
    throw new Error(`${url} failed (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

async function main() {
  await verifyDiskParity();
  if (process.argv.includes('--check')) {
    console.log(`All ${SPACE_LEXICONS.length} space lexicon schemas match disk JSON files.`);
    return;
  }

  const pds = process.env.LEXICON_AUTHORITY_PDS;
  const identifier = process.env.LEXICON_AUTHORITY_HANDLE;
  const password = process.env.LEXICON_AUTHORITY_PASSWORD;
  if (!pds || !identifier || !password) {
    throw new Error('Set LEXICON_AUTHORITY_PDS, LEXICON_AUTHORITY_HANDLE, and LEXICON_AUTHORITY_PASSWORD.');
  }

  const login = await xrpc(`${pds.replace(/\/+$/, '')}/xrpc/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });

  for (const doc of SPACE_LEXICONS) {
    await xrpc(`${pds.replace(/\/+$/, '')}/xrpc/com.atproto.repo.putRecord`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${login.accessJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        repo: login.did,
        collection: LEXICON_COLLECTION,
        rkey: doc.id,
        record: { $type: LEXICON_COLLECTION, ...doc },
      }),
    });
    console.log(`Published ${doc.id}`);
  }
}

main().catch(err => {
  console.error(err.message || err);
  process.exit(1);
});
