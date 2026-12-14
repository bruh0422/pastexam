import type { JwtPayload } from '../types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64UrlEncode(data: Uint8Array | string): string {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(str: string): Uint8Array {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4;
  if (pad === 2) b64 += '==';
  else if (pad === 3) b64 += '=';
  else if (pad !== 0) throw new Error('Invalid base64url string');
  return base64ToBytes(b64);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Error('Invalid hex string');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return bytesToHex(new Uint8Array(hash));
}

const MAX_CACHED_KEYS = 16;
const hmacKeyCache = new Map<string, Promise<CryptoKey>>();
const aesKeyCache = new Map<string, Promise<CryptoKey>>();

function importHmacKey(secret: string, usages: Array<'sign' | 'verify'>): Promise<CryptoKey> {
  const cacheKey = `${usages.join(',')}:${secret}`;
  let pending = hmacKeyCache.get(cacheKey);
  if (!pending) {
    if (hmacKeyCache.size >= MAX_CACHED_KEYS) hmacKeyCache.clear();
    pending = crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      usages
    );
    hmacKeyCache.set(cacheKey, pending);
  }
  return pending;
}

export async function signJwt(payload: JwtPayload, secret: string): Promise<string> {
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${headerB64}.${payloadB64}`;
  const key = await importHmacKey(secret, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
  return `${signingInput}.${base64UrlEncode(new Uint8Array(sig))}`;
}

export async function verifyJwt(token: string, secret: string, nowSec = Math.floor(Date.now() / 1000)): Promise<JwtPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  try {
    const header = JSON.parse(decoder.decode(base64UrlDecode(headerB64))) as { alg?: string };
    if (header.alg !== 'HS256') return null;

    const key = await importHmacKey(secret, ['verify']);
    const sigBytes = base64UrlDecode(sigB64);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      encoder.encode(`${headerB64}.${payloadB64}`)
    );
    if (!valid) return null;

    const payload = JSON.parse(decoder.decode(base64UrlDecode(payloadB64))) as JwtPayload;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.uid !== 'number') return null;
    return payload;
  } catch {
    return null;
  }
}

const PBKDF2_ITERATIONS = 100_000;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    baseKey,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
}

export async function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
  if (!storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations <= 0) return false;
  try {
    const salt = hexToBytes(parts[2]);
    const expected = hexToBytes(parts[3]);
    const baseKey = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      baseKey,
      expected.length * 8
    );
    return constantTimeEqual(new Uint8Array(derived), expected);
  } catch {
    return false;
  }
}

function deriveAesKey(secretKey: string): Promise<CryptoKey> {
  let pending = aesKeyCache.get(secretKey);
  if (!pending) {
    if (aesKeyCache.size >= MAX_CACHED_KEYS) aesKeyCache.clear();
    pending = crypto.subtle
      .digest('SHA-256', encoder.encode(secretKey))
      .then((raw) =>
        crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
      );
    aesKeyCache.set(secretKey, pending);
  }
  return pending;
}

export async function encryptSecret(plaintext: string, secretKey: string): Promise<string> {
  const key = await deriveAesKey(secretKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(plaintext)
  );
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(encrypted))}`;
}

export async function decryptSecret(ciphertext: string, secretKey: string): Promise<string | null> {
  const parts = ciphertext.split(':');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  try {
    const key = await deriveAesKey(secretKey);
    const iv = base64ToBytes(parts[1]);
    const data = base64ToBytes(parts[2]);
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return decoder.decode(decrypted);
  } catch {
    return null;
  }
}

export async function signR2Url(
  objectKey: string,
  ttlSeconds: number,
  secretKey: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<string> {
  const exp = nowSec + ttlSeconds;
  const key = await importHmacKey(secretKey, ['sign']);
  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(`${objectKey}:${exp}`));
  const sig = base64UrlEncode(new Uint8Array(sigBuf));
  const encodedPath = objectKey.split('/').map(encodeURIComponent).join('/');
  return `/r2/${encodedPath}?exp=${exp}&sig=${sig}`;
}

export async function verifyR2Signature(
  objectKey: string,
  expStr: string | undefined,
  sig: string | undefined,
  secretKey: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<boolean> {
  if (!expStr || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= nowSec) return false;
  try {
    const key = await importHmacKey(secretKey, ['verify']);
    const sigBytes = base64UrlDecode(sig);
    return await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      encoder.encode(`${objectKey}:${exp}`)
    );
  } catch {
    return false;
  }
}
