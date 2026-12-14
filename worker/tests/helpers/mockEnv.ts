import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Env } from '../../src/types';
import { clearAllWorkerCaches } from '../../src/utils/cache';

const MIGRATIONS_DIR = resolve(process.cwd(), 'migrations');
const MIGRATION_SQL = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(resolve(MIGRATIONS_DIR, f), 'utf-8'))
  .join('\n\n');

class MockD1PreparedStatement {
  private params: unknown[] = [];

  constructor(
    private db: DatabaseSync,
    private sql: string
  ) {}

  bind(...values: unknown[]) {
    this.params = values;
    return this;
  }

  private toBindable(values: unknown[]): Array<string | number | Uint8Array | null> {
    return values.map((v) => {
      if (v === undefined || v === null) return null;
      if (typeof v === 'boolean') return v ? 1 : 0;
      return v as string | number | Uint8Array;
    });
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.toBindable(this.params)) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return { ...row } as T;
  }

  async all<T = Record<string, unknown>>() {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.toBindable(this.params)) as Array<Record<string, unknown>>;
    return {
      results: rows.map((r) => ({ ...r })) as T[],
      success: true,
      meta: {},
    };
  }

  async run() {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.toBindable(this.params));
    return {
      success: true,
      meta: {
        changes: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
      },
    };
  }
}

export class MockD1Database {
  public raw: DatabaseSync;

  constructor() {
    this.raw = new DatabaseSync(':memory:');
    this.raw.exec(MIGRATION_SQL);
  }

  prepare(sql: string) {
    return new MockD1PreparedStatement(this.raw, sql);
  }

  async batch(statements: MockD1PreparedStatement[]) {
    const results = [];
    for (const stmt of statements) {
      results.push(await stmt.all());
    }
    return results;
  }
}

interface StoredR2Object {
  data: Uint8Array;
  contentType: string;
  httpEtag: string;
}

export class MockR2Bucket {
  public store = new Map<string, StoredR2Object>();

  async put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } }
  ) {
    let bytes: Uint8Array;
    if (typeof value === 'string') {
      bytes = new TextEncoder().encode(value);
    } else if (value instanceof Uint8Array) {
      bytes = new Uint8Array(value);
    } else {
      bytes = new Uint8Array(value);
    }
    const httpEtag = `"mock-${bytes.byteLength}-${key.length}"`;
    this.store.set(key, {
      data: bytes,
      contentType: options?.httpMetadata?.contentType || 'application/octet-stream',
      httpEtag,
    });
    return { key, size: bytes.byteLength, httpEtag };
  }

  async head(key: string) {
    const entry = this.store.get(key);
    if (!entry) return null;
    return {
      key,
      size: entry.data.byteLength,
      httpEtag: entry.httpEtag,
      httpMetadata: { contentType: entry.contentType },
    };
  }

  async get(key: string, options?: { range?: Headers | { offset?: number; length?: number; suffix?: number } }) {
    const entry = this.store.get(key);
    if (!entry) return null;

    let slice = entry.data;
    let rangeMeta: { offset: number; length: number } | undefined;

    if (options?.range instanceof Headers) {
      const rangeHeader = options.range.get('range');
      if (rangeHeader && rangeHeader.startsWith('bytes=')) {
        const [startStr, endStr] = rangeHeader.slice(6).split('-');
        const start = startStr ? Number(startStr) : 0;
        const end = endStr ? Math.min(entry.data.length - 1, Number(endStr)) : entry.data.length - 1;
        slice = entry.data.subarray(start, end + 1);
        rangeMeta = { offset: start, length: slice.length };
      }
    }

    return {
      key,
      size: entry.data.byteLength,
      httpEtag: entry.httpEtag,
      httpMetadata: { contentType: entry.contentType },
      range: rangeMeta,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(slice);
          controller.close();
        },
      }),
      async arrayBuffer() {
        return slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
      },
    };
  }

  async delete(key: string) {
    this.store.delete(key);
  }
}

export function createTestEnv(overrides: Partial<Env> = {}) {
  clearAllWorkerCaches();
  const db = new MockD1Database();
  const bucket = new MockR2Bucket();
  const env: Env = {
    DB: db as unknown as D1Database,
    BUCKET: bucket as unknown as R2Bucket,
    SECRET_KEY: 'test-secret-key-at-least-32-characters-long',
    DEFAULT_ADMIN_NAME: 'admin',
    DEFAULT_ADMIN_EMAIL: 'admin@pastexam.local',
    DEFAULT_ADMIN_PASSWORD: 'admin-password-123',
    FIREBASE_PROJECT_ID: 'test-firebase-project',
    ALLOWED_EMAIL_DOMAINS: '',
    GEMINI_MODEL: 'gemini-2.5-flash',
    ACCESS_TOKEN_EXPIRE_MINUTES: '60',
    ...overrides,
  };
  return { env, db, bucket };
}

export async function createMockFirebaseJwt(
  claims: Record<string, unknown>,
  kid = 'test-key-1'
) {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );

  const publicJwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey & {
    kid?: string;
    alg?: string;
    use?: string;
  };
  publicJwk.kid = kid;
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';

  const b64url = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

  const headerB64 = b64url({ alg: 'RS256', typ: 'JWT', kid });
  const payloadB64 = b64url(claims);
  const signingInput = `${headerB64}.${payloadB64}`;

  const sigBuf = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    keyPair.privateKey,
    new TextEncoder().encode(signingInput)
  );
  const sigB64 = Buffer.from(sigBuf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  return {
    token: `${signingInput}.${sigB64}`,
    jwks: { keys: [publicJwk] },
  };
}
