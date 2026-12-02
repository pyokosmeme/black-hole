import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIGRATIONS_DIR = path.join(ROOT, 'migrations');
const MIGRATION_SQL_LIST = fs.readdirSync(MIGRATIONS_DIR)
  .filter(name => name.endsWith('.sql'))
  .sort()
  .map(name => fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8'));

class MemoryD1Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...args) {
    for (let i = 0; i < args.length; i++) {
      if (args[i] === undefined) {
        throw new TypeError(`D1_TYPE_ERROR: Type 'undefined' not supported for bind parameter #${i + 1}`);
      }
    }
    return new MemoryD1Statement(this.db, this.sql, args);
  }

  async first(colName) {
    const row = this.db.prepare(this.sql).get(...this.params);
    if (!row) return null;
    const obj = { ...row };
    return colName !== undefined ? obj[colName] : obj;
  }

  async all() {
    const rows = this.db.prepare(this.sql).all(...this.params).map(r => ({ ...r }));
    return { results: rows, success: true, meta: {} };
  }

  async run() {
    const info = this.db.prepare(this.sql).run(...this.params);
    return {
      success: true,
      meta: {
        changes: Number(info.changes || 0),
        last_row_id: Number(info.lastInsertRowid || 0),
      },
    };
  }
}

export function createMemoryD1({ migrate = true } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  if (migrate) {
    for (const sql of MIGRATION_SQL_LIST) sqlite.exec(sql);
  }

  return {
    _sqlite: sqlite,
    prepare(sql) {
      return new MemoryD1Statement(sqlite, sql);
    },
    async batch(statements) {
      const out = [];
      for (const stmt of statements) {
        out.push(await stmt.all());
      }
      return out;
    },
    async exec(sql) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  };
}

export class MemoryKv {
  constructor(seed = {}) {
    this.values = new Map(Object.entries(seed));
  }
  async get(key) {
    return this.values.get(key) ?? null;
  }
  async put(key, value) {
    this.values.set(key, String(value));
  }
  async delete(key) {
    this.values.delete(key);
  }
  async list({ prefix = '' } = {}) {
    return {
      keys: [...this.values.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })),
      list_complete: true,
    };
  }
}

export class MemoryR2 {
  constructor() {
    this.objects = new Map();
  }

  async put(key, value, opts = {}) {
    let bytes;
    if (value instanceof Uint8Array) bytes = new Uint8Array(value);
    else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
    else bytes = new TextEncoder().encode(String(value || ''));
    this.objects.set(key, {
      bytes,
      httpMetadata: opts.httpMetadata || {},
      customMetadata: opts.customMetadata || {},
    });
    return { key, size: bytes.byteLength };
  }

  async head(key) {
    const entry = this.objects.get(key);
    if (!entry) return null;
    return { key, size: entry.bytes.byteLength, httpMetadata: entry.httpMetadata, customMetadata: entry.customMetadata };
  }

  async get(key, opts = {}) {
    const entry = this.objects.get(key);
    if (!entry) return null;
    let slice = entry.bytes;
    if (opts?.range && typeof opts.range.offset === 'number') {
      const start = Math.max(0, opts.range.offset);
      const len = typeof opts.range.length === 'number' ? opts.range.length : (slice.byteLength - start);
      slice = slice.subarray(start, Math.min(slice.byteLength, start + len));
    }
    return {
      key,
      size: slice.byteLength,
      httpMetadata: entry.httpMetadata,
      customMetadata: entry.customMetadata,
      body: new Uint8Array(slice),
      async arrayBuffer() {
        return slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
      },
    };
  }

  async delete(key) {
    this.objects.delete(key);
  }
}

export async function makeSessionEnv({
  sessions = {},
  assets = {},
  authorityDid = 'did:plc:ccxl3ictrlvtrrgh5swvvg47',
  adminDids = 'did:plc:ccxl3ictrlvtrrgh5swvvg47,did:plc:drrstoxu4to57dhv453ziznq',
} = {}) {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const [privateKeyJwk, publicKeyJwk] = await Promise.all([
    crypto.subtle.exportKey('jwk', kp.privateKey),
    crypto.subtle.exportKey('jwk', kp.publicKey),
  ]);
  const kvSeed = {};
  for (const [id, data] of Object.entries(sessions)) {
    kvSeed[`session:${id}`] = JSON.stringify({
      authVersion: 2,
      accessToken: `access-${id}`,
      refreshToken: `refresh-${id}`,
      authServer: 'https://auth.example',
      tokenEndpoint: 'https://auth.example/oauth/token',
      privateKeyJwk,
      publicKeyJwk,
      createdAt: Date.now(),
      ...data,
    });
  }

  return {
    SPACE_AUTHORITY_DID: authorityDid,
    ADMIN_DIDS: adminDids,
    SESSIONS: new MemoryKv(kvSeed),
    DB: createMemoryD1(),
    MEDIA: new MemoryR2(),
    ASSETS: {
      async fetch(req) {
        const p = new URL(req.url).pathname;
        if (assets[p] !== undefined) {
          const val = assets[p];
          return typeof val === 'string' ? new Response(val, { status: 200 }) : val.clone();
        }
        return new Response('not found', { status: 404 });
      },
    },
  };
}
