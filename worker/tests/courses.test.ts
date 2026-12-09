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

describe('Courses routes', () => {
  it('supports admin course CRUD and grouped course listing', async () => {
    const { env } = createTestEnv();
    const token = await loginAdmin(env);
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    // Create course with extra whitespace to test NFKC normalization
    const createRes = await app.request(
      '/api/courses/admin/courses',
      {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ name: '  資料結構  ', category: 'sophomore_fall' }),
      },
      env
    );
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as { id: number; name: string; category: string };
    expect(created.name).toBe('資料結構');
    expect(created.category).toBe('sophomore_fall');

    // Duplicate rejected
    const dupRes = await app.request(
      '/api/courses/admin/courses',
      {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ name: '資料結構', category: 'sophomore_fall' }),
      },
      env
    );
    expect(dupRes.status).toBe(400);

    // Grouped GET /api/courses
    const listRes = await app.request('/api/courses', { headers: { Authorization: `Bearer ${token}` } }, env);
    expect(listRes.status).toBe(200);
    const grouped = (await listRes.json()) as Record<string, Array<{ id: number; name: string }>>;
    expect(grouped.sophomore_fall).toHaveLength(1);
    expect(grouped.sophomore_fall[0].name).toBe('資料結構');
    expect(grouped.freshman_fall).toEqual([]);

    // Update course
    const updateRes = await app.request(
      `/api/courses/admin/courses/${created.id}`,
      {
        method: 'PUT',
        headers: auth,
        body: JSON.stringify({ name: '演算法', category: 'junior_fall' }),
      },
      env
    );
    expect(updateRes.status).toBe(200);
    const updated = (await updateRes.json()) as { id: number; name: string; category: string };
    expect(updated.name).toBe('演算法');
    expect(updated.category).toBe('junior_fall');

    // Delete course
    const delRes = await app.request(
      `/api/courses/admin/courses/${created.id}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(delRes.status).toBe(200);
    const delData = (await delRes.json()) as { deleted_archives: number };
    expect(delData.deleted_archives).toBe(0);
  });

  it('supports admin course category CRUD and dynamic course grouping', async () => {
    const { env } = createTestEnv();
    const token = await loginAdmin(env);
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    // List default categories
    const listCatRes = await app.request(
      '/api/courses/categories',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(listCatRes.status).toBe(200);
    const defaultCats = (await listCatRes.json()) as Array<{ key: string; name: string }>;
    expect(defaultCats.length).toBeGreaterThanOrEqual(10);

    // Create custom category
    const createCatRes = await app.request(
      '/api/courses/admin/categories',
      {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ key: 'micro_credit', name: '微學分', tag: '微學分', severity: 'info', sort_order: 0 }),
      },
      env
    );
    expect(createCatRes.status).toBe(200);
    const createdCat = (await createCatRes.json()) as { key: string; name: string };
    expect(createdCat.key).toBe('micro_credit');

    // Create course under custom category
    const courseRes = await app.request(
      '/api/courses/admin/courses',
      {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ name: 'C程式設計', category: 'micro_credit' }),
      },
      env
    );
    expect(courseRes.status).toBe(200);
    const createdCourse = (await courseRes.json()) as { id: number; category: string };

    // Grouped /api/courses includes custom category
    const groupedRes = await app.request('/api/courses', { headers: { Authorization: `Bearer ${token}` } }, env);
    const grouped = (await groupedRes.json()) as Record<string, Array<{ id: number; name: string }>>;
    expect(grouped.micro_credit).toHaveLength(1);
    expect(grouped.micro_credit[0].name).toBe('C程式設計');

    // Cannot delete category while courses remain
    const blockedDelRes = await app.request(
      '/api/courses/admin/categories/micro_credit',
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(blockedDelRes.status).toBe(400);

    // Update category
    const updateCatRes = await app.request(
      '/api/courses/admin/categories/micro_credit',
      {
        method: 'PUT',
        headers: auth,
        body: JSON.stringify({ name: '微學分專題', tag: '微學分' }),
      },
      env
    );
    expect(updateCatRes.status).toBe(200);

    // Reorder categories (put elective first, micro_credit second)
    const allCatsRes = await app.request(
      '/api/courses/admin/categories',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    const allCats = (await allCatsRes.json()) as Array<{ key: string }>;
    const reorderedKeys = [
      'elective',
      'micro_credit',
      ...allCats.map((c) => c.key).filter((k) => k !== 'elective' && k !== 'micro_credit'),
    ];
    const reorderRes = await app.request(
      '/api/courses/admin/categories/reorder',
      {
        method: 'PUT',
        headers: auth,
        body: JSON.stringify({ keys: reorderedKeys }),
      },
      env
    );
    expect(reorderRes.status).toBe(200);
    const reordered = (await reorderRes.json()) as Array<{ key: string; sort_order: number }>;
    expect(reordered[0].key).toBe('elective');
    expect(reordered[0].sort_order).toBe(1);
    expect(reordered[1].key).toBe('micro_credit');
    expect(reordered[1].sort_order).toBe(2);

    // Delete course, then delete category
    await app.request(
      `/api/courses/admin/courses/${createdCourse.id}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
      env
    );
    const delCatRes = await app.request(
      '/api/courses/admin/categories/micro_credit',
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(delCatRes.status).toBe(200);
  });
});
