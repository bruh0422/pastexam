import { describe, it, expect } from 'vitest';
import app from '../src/index';
import { createTestEnv } from './helpers/mockEnv';

async function loginAdmin(env: ReturnType<typeof createTestEnv>['env']): Promise<string> {
  const res = await app.request(
    '/api/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin-password-123' }),
    },
    env
  );
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

describe('Notifications, Meme, and Statistics routes', () => {
  it('supports notification CRUD and public active listing', async () => {
    const { env } = createTestEnv();
    const token = await loginAdmin(env);
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    const createRes = await app.request(
      '/api/notifications/admin/notifications',
      {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({
          title: '系統公告',
          body: '歡迎使用中山資工考古題系統',
          severity: 'info',
          is_active: true,
        }),
      },
      env
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: number; title: string; is_active: boolean };
    expect(created.is_active).toBe(true);

    // Public active endpoint requires no auth
    const activeRes = await app.request('/api/notifications/active', {}, env);
    expect(activeRes.status).toBe(200);
    const active = (await activeRes.json()) as Array<{ id: number }>;
    expect(active).toHaveLength(1);

    // Update to inactive
    const updateRes = await app.request(
      `/api/notifications/admin/notifications/${created.id}`,
      {
        method: 'PUT',
        headers: auth,
        body: JSON.stringify({ is_active: false }),
      },
      env
    );
    expect(updateRes.status).toBe(200);

    const activeAfter = await app.request('/api/notifications', {}, env);
    expect(await activeAfter.json()).toEqual([]);

    // Delete returns 204
    const delRes = await app.request(
      `/api/notifications/admin/notifications/${created.id}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(delRes.status).toBe(204);
  });

  it('returns seeded random meme and statistics', async () => {
    const { env } = createTestEnv();

    const memeRes = await app.request('/api/meme', {}, env);
    expect(memeRes.status).toBe(200);
    expect(memeRes.headers.get('cache-control')).toBe('no-store');
    const meme = (await memeRes.json()) as { id: number; content: string; language: string };
    expect(meme.content.length).toBeGreaterThan(0);

    const statsRes = await app.request('/api/statistics', {}, env);
    expect(statsRes.status).toBe(200);
    expect(statsRes.headers.get('cache-control')).toBe('public, max-age=30, stale-while-revalidate=60');
    const stats = (await statsRes.json()) as {
      success: boolean;
      data: { totalUsers: number; totalDownloads: number; totalArchives: number; totalCourses: number };
    };
    expect(stats.success).toBe(true);
    expect(stats.data.totalDownloads).toBe(0);
  });

  it('sets private no-store on authenticated endpoints and invalidates rate-limit cache on update', async () => {
    const { env } = createTestEnv();
    const token = await loginAdmin(env);
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    const meRes = await app.request('/api/users/me', { headers: { Authorization: `Bearer ${token}` } }, env);
    expect(meRes.status).toBe(200);
    expect(meRes.headers.get('cache-control')).toBe('private, no-store');

    const activeRes = await app.request('/api/notifications/active', {}, env);
    expect(activeRes.status).toBe(200);
    expect(activeRes.headers.get('cache-control')).toBe('public, max-age=30, stale-while-revalidate=60');

    // Warm rate-limit cache, update a setting, and verify updated value is returned immediately
    const listBefore = await app.request('/api/admin/rate-limits', { headers: auth }, env);
    expect(listBefore.status).toBe(200);

    const putRes = await app.request(
      '/api/admin/rate-limits/upload',
      {
        method: 'PUT',
        headers: auth,
        body: JSON.stringify({ max_requests: 42, window_seconds: 1800, admin_exempt: true }),
      },
      env
    );
    expect(putRes.status).toBe(200);

    const listAfter = await app.request('/api/admin/rate-limits', { headers: auth }, env);
    const settings = (await listAfter.json()) as Array<{ key: string; max_requests: number }>;
    expect(settings.find((s) => s.key === 'upload')?.max_requests).toBe(42);
  });
});
