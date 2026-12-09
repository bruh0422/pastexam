import { base64UrlDecode } from './crypto';

const GOOGLE_FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const decoder = new TextDecoder();
const encoder = new TextEncoder();

interface JwkKey extends JsonWebKey {
  kid: string;
}

interface JwksResponse {
  keys: JwkKey[];
}

export interface FirebaseTokenClaims {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  aud: string;
  iss: string;
  exp: number;
  iat: number;
}

let cachedJwks: { keys: JwkKey[]; expiresAt: number } | null = null;

export function clearFirebaseJwksCache(): void {
  cachedJwks = null;
}

async function fetchGoogleJwks(fetchFn: typeof fetch, forceRefresh = false): Promise<JwkKey[]> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && cachedJwks.expiresAt > now) {
    return cachedJwks.keys;
  }

  const res = await fetchFn(GOOGLE_FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase JWKS: ${res.status}`);
  }
  const data = (await res.json()) as JwksResponse;
  if (!Array.isArray(data.keys)) {
    throw new Error('Invalid JWKS response from Google');
  }

  let maxAgeSec = 3600;
  const cacheControl = res.headers.get('cache-control') || '';
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (match) {
    maxAgeSec = Math.max(60, Number(match[1]));
  }
  cachedJwks = { keys: data.keys, expiresAt: now + maxAgeSec * 1000 };
  return data.keys;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  projectId: string,
  options?: { fetchFn?: typeof fetch; nowSec?: number }
): Promise<FirebaseTokenClaims> {
  if (!projectId) {
    throw new Error('FIREBASE_PROJECT_ID is not configured');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token');
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; kid?: string };
  let payload: Partial<FirebaseTokenClaims>;
  try {
    header = JSON.parse(decoder.decode(base64UrlDecode(headerB64)));
    payload = JSON.parse(decoder.decode(base64UrlDecode(payloadB64)));
  } catch {
    throw new Error('Invalid Firebase ID token encoding');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Firebase token algorithm or missing kid');
  }

  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${projectId}`;

  if (payload.aud !== projectId) {
    throw new Error('Invalid Firebase token audience');
  }
  if (payload.iss !== expectedIss) {
    throw new Error('Invalid Firebase token issuer');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Firebase token issued in the future');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Firebase token missing subject');
  }
  if (!payload.email || typeof payload.email !== 'string') {
    throw new Error('Firebase token missing email');
  }
  if (payload.email_verified !== true) {
    throw new Error('Email is not verified');
  }

  const fetchFn = options?.fetchFn ?? fetch;
  let keys = await fetchGoogleJwks(fetchFn, false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchGoogleJwks(fetchFn, true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('Firebase signing key not found');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlDecode(sigB64),
    encoder.encode(`${headerB64}.${payloadB64}`)
  );

  if (!valid) {
    throw new Error('Invalid Firebase token signature');
  }

  return {
    sub: payload.sub,
    email: payload.email,
    email_verified: true,
    name: typeof payload.name === 'string' ? payload.name : undefined,
    aud: payload.aud,
    iss: payload.iss,
    exp: payload.exp,
    iat: payload.iat,
  };
}
