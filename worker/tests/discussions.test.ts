import { describe, it, expect } from 'vitest';
import app from '../src/index';
import { createTestEnv } from './helpers/mockEnv';

async function setupArchive(env: ReturnType<typeof createTestEnv>['env']) {
  const loginRes = await app.request(
    '/api/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin-password-123' }),
    },
    env
  );
  const { access_token: token } = (await loginRes.json()) as { access_token: string };

  const pdfBytes = new TextEncoder().encode('%PDF-1.4\n%%EOF\n');
  const form = new FormData();
  form.append('file', new File([pdfBytes], 'exam.pdf', { type: 'application/pdf' }));
  form.append('subject', '線性代數');
  form.append('category', 'freshman_fall');
  form.append('professor', '林教授');
  form.append('archive_type', 'final');
  form.append('filename', '113 期末考');
  form.append('academic_year', '113');

  const uploadRes = await app.request(
    '/api/archives/upload',
    { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form },
    env
  );
  const { archive } = (await uploadRes.json()) as { archive: { id: number } };

  const coursesRes = await app.request(
    '/api/courses',
    { headers: { Authorization: `Bearer ${token}` } },
    env
  );
  const grouped = (await coursesRes.json()) as { freshman_fall: Array<{ id: number }> };
  return { token, courseId: grouped.freshman_fall[0].id, archiveId: archive.id };
}

describe('Discussion routes', () => {
  it('creates, lists in ascending id order, validates length, and deletes messages', async () => {
    const { env } = createTestEnv();
    const { token, courseId, archiveId } = await setupArchive(env);
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const base = `/api/courses/${courseId}/archives/${archiveId}/discussion`;

    // Reject > 200 chars
    const tooLong = await app.request(
      `${base}/messages`,
      { method: 'POST', headers, body: JSON.stringify({ content: 'a'.repeat(201) }) },
      env
    );
    expect(tooLong.status).toBe(400);

    // Post two messages
    const m1Res = await app.request(
      `${base}/messages`,
      { method: 'POST', headers, body: JSON.stringify({ content: '第一題答案是 B' }) },
      env
    );
    expect(m1Res.status).toBe(201);
    const m1 = (await m1Res.json()) as { id: number; user_name: string; content: string };
    expect(m1.user_name).toBe('admin');

    const m2Res = await app.request(
      `${base}/messages`,
      { method: 'POST', headers, body: JSON.stringify({ content: '感謝分享！' }) },
      env
    );
    expect(m2Res.status).toBe(201);

    // List ascending
    const listRes = await app.request(`${base}/messages?limit=50`, { headers }, env);
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as Array<{ id: number; content: string }>;
    expect(list).toHaveLength(2);
    expect(list[0].id).toBeLessThan(list[1].id);
    expect(list[0].content).toBe('第一題答案是 B');

    // Delete first message
    const delRes = await app.request(`${base}/${m1.id}`, { method: 'DELETE', headers }, env);
    expect(delRes.status).toBe(200);

    const listAfter = await app.request(`${base}/messages`, { headers }, env);
    const after = (await listAfter.json()) as Array<{ id: number }>;
    expect(after).toHaveLength(1);
  });

  it('supports course-level message board CRUD, pinning, and ordering', async () => {
    const { env } = createTestEnv();
    const { token, courseId } = await setupArchive(env);
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const base = `/api/courses/${courseId}/messages`;

    // Reject empty or > 5000 chars
    const emptyRes = await app.request(
      base,
      { method: 'POST', headers, body: JSON.stringify({ content: '   ' }) },
      env
    );
    expect(emptyRes.status).toBe(400);

    const tooLongRes = await app.request(
      base,
      { method: 'POST', headers, body: JSON.stringify({ content: 'x'.repeat(5001) }) },
      env
    );
    expect(tooLongRes.status).toBe(400);

    // Create normal comment & titled .txt-style note
    const m1Res = await app.request(
      base,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: '修課心得.txt',
          content: '這門課期中考著重證明，一定要寫習題。',
        }),
      },
      env
    );
    expect(m1Res.status).toBe(201);
    const m1 = (await m1Res.json()) as {
      id: number;
      title: string | null;
      is_pinned: boolean;
      is_mine: boolean;
    };
    expect(m1.title).toBe('修課心得.txt');
    expect(m1.is_pinned).toBe(false);
    expect(m1.is_mine).toBe(true);

    const m2Res = await app.request(
      base,
      { method: 'POST', headers, body: JSON.stringify({ content: '感謝學長筆記！' }) },
      env
    );
    expect(m2Res.status).toBe(201);
    const m2 = (await m2Res.json()) as { id: number };

    // Before pinning, newest message (m2) is first
    const listBefore = (await (await app.request(base, { headers }, env)).json()) as Array<{
      id: number;
    }>;
    expect(listBefore.map((m) => m.id)).toEqual([m2.id, m1.id]);

    // Pin m1 and update its content
    const patchRes = await app.request(
      `${base}/${m1.id}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ is_pinned: true, content: '期中重點：第 1~4 章證明題。' }),
      },
      env
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { is_pinned: boolean; content: string };
    expect(patched.is_pinned).toBe(true);
    expect(patched.content).toBe('期中重點：第 1~4 章證明題。');

    // After pinning m1, m1 comes first
    const listAfterPin = (await (await app.request(base, { headers }, env)).json()) as Array<{
      id: number;
    }>;
    expect(listAfterPin.map((m) => m.id)).toEqual([m1.id, m2.id]);

    // Delete m2
    const delRes = await app.request(`${base}/${m2.id}`, { method: 'DELETE', headers }, env);
    expect(delRes.status).toBe(200);

    const listFinal = (await (await app.request(base, { headers }, env)).json()) as Array<{
      id: number;
    }>;
    expect(listFinal).toHaveLength(1);
    expect(listFinal[0].id).toBe(m1.id);
  });
});
