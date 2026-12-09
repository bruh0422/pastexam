import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import app from '../src/index';
import { clearFirebaseJwksCache } from '../src/utils/firebase';
import { verifyJwt } from '../src/utils/crypto';
import { createMockFirebaseJwt, createTestEnv } from './helpers/mockEnv';

describe('Auth routes', () => {
  beforeEach(() => {
    clearFirebaseJwksCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('auto-bootstraps default admin and logs in via form-urlencoded', async () => {
    const { env } = createTestEnv();
    const res = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          username: 'admin',
          password: 'admin-password-123',
        }).toString(),
      },
      env
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as { access_token: string; token_type: string };
    expect(data.token_type).toBe('bearer');
    const payload = await verifyJwt(data.access_token, env.SECRET_KEY);
    expect(payload?.name).toBe('admin');
    expect(payload?.is_admin).toBe(true);
  });

  it('rejects invalid credentials and revokes token on logout', async () => {
    const { env } = createTestEnv();

    const badRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'wrong-password' }),
      },
      env
    );
    expect(badRes.status).toBe(401);

    const okRes = await app.request(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'admin-password-123' }),
      },
      env
    );
    const { access_token } = (await okRes.json()) as { access_token: string };

    // Token works before logout
    const meBefore = await app.request(
      '/api/users/me',
      { headers: { Authorization: `Bearer ${access_token}` } },
      env
    );
    expect(meBefore.status).toBe(200);

    // Logout
    const logoutRes = await app.request(
      '/api/auth/logout',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${access_token}` },
      },
      env
    );
    expect(logoutRes.status).toBe(200);

    // Token rejected after logout
    const meAfter = await app.request(
      '/api/users/me',
      { headers: { Authorization: `Bearer ${access_token}` } },
      env
    );
    expect(meAfter.status).toBe(401);
  });

  it('verifies Firebase Google ID token, creates first user as admin, and supports /api/auth/firebase alias', async () => {
    const { env } = createTestEnv();
    const now = Math.floor(Date.now() / 1000);
    const { token, jwks } = await createMockFirebaseJwt({
      sub: 'google-uid-1',
      email: 'student@g-mail.nsysu.edu.tw',
      email_verified: true,
      name: 'Alice',
      aud: env.FIREBASE_PROJECT_ID,
      iss: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
      iat: now - 10,
      exp: now + 3600,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(jwks), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=3600' },
      })
    );

    const res = await app.request(
      '/api/auth/google',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id_token: token }),
      },
      env
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as { access_token: string; token_type: string };
    expect(data.token_type).toBe('bearer');
    const payload = await verifyJwt(data.access_token, env.SECRET_KEY);
    expect(payload?.email).toBe('student@g-mail.nsysu.edu.tw');
    expect(payload?.is_admin).toBe(true); // First user in DB becomes admin

    // Alias /api/auth/firebase works with cached JWKS
    const aliasRes = await app.request(
      '/api/auth/firebase',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id_token: token }),
      },
      env
    );
    expect(aliasRes.status).toBe(200);
  });

  it('enforces ALLOWED_EMAIL_DOMAINS when configured', async () => {
    const { env } = createTestEnv({ ALLOWED_EMAIL_DOMAINS: 'cse.nsysu.edu.tw' });
    const now = Math.floor(Date.now() / 1000);
    const { token, jwks } = await createMockFirebaseJwt({
      sub: 'google-uid-2',
      email: 'outsider@gmail.com',
      email_verified: true,
      name: 'Outsider',
      aud: env.FIREBASE_PROJECT_ID,
      iss: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
      iat: now - 10,
      exp: now + 3600,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(jwks), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const res = await app.request(
      '/api/auth/google',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id_token: token }),
      },
      env
    );
    expect(res.status).toBe(403);
  });
});
