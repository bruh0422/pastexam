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

describe('Archives & R2 routes', () => {
  it('uploads PDF to R2, previews, downloads with Range support, and increments download_count', async () => {
    const { env, bucket } = createTestEnv();
    const token = await loginAdmin(env);

    const pdfBytes = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
    const form = new FormData();
    form.append('file', new File([pdfBytes], 'midterm.pdf', { type: 'application/pdf' }));
    form.append('subject', '作業系統');
    form.append('category', 'junior_fall');
    form.append('professor', '王教授');
    form.append('archive_type', 'midterm');
    form.append('has_answers', 'true');
    form.append('filename', '112 期中考');
    form.append('academic_year', '112');

    const uploadRes = await app.request(
      '/api/archives/upload',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      },
      env
    );
    expect(uploadRes.status).toBe(200);
    const uploaded = (await uploadRes.json()) as {
      success: boolean;
      archive: { id: number; name: string; has_answers: boolean; file_size: number };
    };
    expect(uploaded.success).toBe(true);
    expect(uploaded.archive.name).toBe('112 期中考');
    expect(uploaded.archive.has_answers).toBe(true);
    expect(bucket.store.size).toBe(1);

    // Get courses to find course id
    const coursesRes = await app.request(
      '/api/courses',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    const grouped = (await coursesRes.json()) as { junior_fall: Array<{ id: number; name: string }> };
    const courseId = grouped.junior_fall[0].id;

    // Preview does NOT increment download_count
    const previewRes = await app.request(
      `/api/courses/${courseId}/archives/${uploaded.archive.id}/preview`,
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(previewRes.status).toBe(200);
    const { url: previewUrl } = (await previewRes.json()) as { url: string };
    expect(previewUrl.startsWith('/r2/')).toBe(true);

    // Fetch signed R2 URL without Authorization header
    const r2Res = await app.request(previewUrl, {}, env);
    expect(r2Res.status).toBe(200);
    expect(r2Res.headers.get('content-type')).toBe('application/pdf');
    expect(r2Res.headers.get('cache-control')).toBe('private, max-age=1800, immutable');
    expect(r2Res.headers.get('x-content-type-options')).toBe('nosniff');
    const etag = r2Res.headers.get('etag');
    expect(etag).toBeTruthy();
    expect(await r2Res.text()).toContain('%PDF-1.4');

    // Conditional GET with matching ETag returns 304 Not Modified
    const notModRes = await app.request(
      previewUrl,
      { headers: { 'If-None-Match': etag! } },
      env
    );
    expect(notModRes.status).toBe(304);
    expect(notModRes.headers.get('etag')).toBe(etag);

    // HEAD request returns metadata with empty body
    const headRes = await app.request(previewUrl, { method: 'HEAD' }, env);
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get('content-length')).toBe(String(pdfBytes.length));
    expect(headRes.headers.get('etag')).toBe(etag);
    expect(await headRes.text()).toBe('');

    // Range request returns 206 Partial Content
    const rangeRes = await app.request(
      previewUrl,
      { headers: { Range: 'bytes=0-7' } },
      env
    );
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('content-range')).toBe(`bytes 0-7/${pdfBytes.length}`);
    expect(await rangeRes.text()).toBe('%PDF-1.4');

    // Tampered signature rejected with 403
    const badSigRes = await app.request(`${previewUrl}tampered`, {}, env);
    expect(badSigRes.status).toBe(403);

    // Download increments download_count
    const dlRes = await app.request(
      `/api/courses/${courseId}/archives/${uploaded.archive.id}/download`,
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(dlRes.status).toBe(200);

    const listRes = await app.request(
      `/api/courses/${courseId}/archives`,
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    const list = (await listRes.json()) as Array<{ download_count: number; is_mine: boolean }>;
    expect(list[0].download_count).toBe(1);
    expect(list[0].is_mine).toBe(true);
  });

  it('rejects non-PDF files on upload', async () => {
    const { env } = createTestEnv();
    const token = await loginAdmin(env);

    const form = new FormData();
    form.append('file', new File(['not a pdf'], 'fake.pdf', { type: 'application/pdf' }));
    form.append('subject', '作業系統');
    form.append('category', 'junior_fall');
    form.append('professor', '王教授');
    form.append('archive_type', 'midterm');
    form.append('filename', 'fake');
    form.append('academic_year', '112');

    const res = await app.request(
      '/api/archives/upload',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      },
      env
    );
    expect(res.status).toBe(400);
  });

  it('supports uploading pptx slides under material archive_type', async () => {
    const { env } = createTestEnv();
    const token = await loginAdmin(env);

    // PK\x03\x04 ZIP/PPTX magic header
    const pptxBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const form = new FormData();
    form.append(
      'file',
      new File(
        [pptxBytes],
        'week1.pptx',
        { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }
      )
    );
    form.append('subject', '計算機概論');
    form.append('category', 'freshman_fall');
    form.append('professor', '李教授');
    form.append('archive_type', 'material');
    form.append('has_answers', 'false');
    form.append('filename', 'week1');
    form.append('academic_year', '113');

    const uploadRes = await app.request(
      '/api/archives/upload',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      },
      env
    );
    expect(uploadRes.status).toBe(200);
    const uploaded = (await uploadRes.json()) as {
      archive: { id: number; archive_type: string; file_ext: string };
    };
    expect(uploaded.archive.archive_type).toBe('material');
    expect(uploaded.archive.file_ext).toBe('pptx');

    const coursesRes = await app.request(
      '/api/courses',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    const grouped = (await coursesRes.json()) as { freshman_fall: Array<{ id: number }> };
    const courseId = grouped.freshman_fall[0].id;

    const listRes = await app.request(
      `/api/courses/${courseId}/archives`,
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    const list = (await listRes.json()) as Array<{ archive_type: string; file_ext: string }>;
    expect(list[0].archive_type).toBe('material');
    expect(list[0].file_ext).toBe('pptx');
  });

  it('supports dynamic archive types CRUD/reorder and .docx uploads under homework', async () => {
    const { env } = createTestEnv();
    const token = await loginAdmin(env);
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    const listTypesRes = await app.request('/api/archives/types', { headers: { Authorization: `Bearer ${token}` } }, env);
    expect(listTypesRes.status).toBe(200);
    const initialTypes = (await listTypesRes.json()) as Array<{ key: string; name: string }>;
    expect(initialTypes.some((t) => t.key === 'homework' && t.name === '作業')).toBe(true);

    // Create custom archive type
    const createRes = await app.request(
      '/api/archives/admin/types',
      {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ key: 'lab_report', name: '實驗報告', severity: 'info', sort_order: 10 }),
      },
      env
    );
    expect(createRes.status).toBe(200);
    const createdType = (await createRes.json()) as { key: string; name: string };
    expect(createdType.key).toBe('lab_report');

    // Update archive type
    const updateRes = await app.request(
      '/api/archives/admin/types/lab_report',
      { method: 'PUT', headers: auth, body: JSON.stringify({ name: '實驗與報告', severity: 'success' }) },
      env
    );
    expect(updateRes.status).toBe(200);

    // Reorder archive types
    const reorderRes = await app.request(
      '/api/archives/admin/types/reorder',
      {
        method: 'PUT',
        headers: auth,
        body: JSON.stringify({ keys: ['lab_report', ...initialTypes.map((t) => t.key)] }),
      },
      env
    );
    expect(reorderRes.status).toBe(200);
    const reordered = (await reorderRes.json()) as Array<{ key: string; sort_order: number }>;
    expect(reordered[0].key).toBe('lab_report');
    expect(reordered[0].sort_order).toBe(1);

    // Upload .docx under homework type
    const docxBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    const form = new FormData();
    form.append(
      'file',
      new File(
        [docxBytes],
        'hw1.docx',
        { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }
      )
    );
    form.append('subject', '離散數學');
    form.append('category', 'freshman_fall');
    form.append('professor', '未知教授');
    form.append('archive_type', 'homework');
    form.append('has_answers', 'false');
    form.append('filename', 'Homework 1');
    form.append('academic_year', '2025');

    const uploadRes = await app.request(
      '/api/archives/upload',
      { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form },
      env
    );
    expect(uploadRes.status).toBe(200);
    const uploaded = (await uploadRes.json()) as { archive: { archive_type: string; file_ext: string } };
    expect(uploaded.archive.archive_type).toBe('homework');
    expect(uploaded.archive.file_ext).toBe('docx');

    // Guard prevents deleting in-use archive type, allows deleting unused one
    const blockedDelRes = await app.request(
      '/api/archives/admin/types/homework',
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(blockedDelRes.status).toBe(400);

    const delUnusedRes = await app.request(
      '/api/archives/admin/types/lab_report',
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(delUnusedRes.status).toBe(200);
  });
});
