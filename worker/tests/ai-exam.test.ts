import { describe, it, expect, vi, afterEach } from 'vitest';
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

describe('AI Exam routes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lists available Gemini models, manages encrypted API keys, and generates exam using selected model', async () => {
    const { env } = createTestEnv();
    const token = await loginAdmin(env);
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // 1. Models list without API key falls back to default recommended list
    const modelsRes = await app.request('/api/ai-exam/models', { headers: { Authorization: `Bearer ${token}` } }, env);
    expect(modelsRes.status).toBe(200);
    const modelsData = (await modelsRes.json()) as {
      default_model: string;
      source: string;
      models: Array<{ label: string; value: string }>;
    };
    expect(modelsData.default_model).toBe('gemini-2.5-flash');
    expect(modelsData.source).toBe('default');
    expect(modelsData.models.some((m) => m.value === 'gemini-2.5-pro')).toBe(true);

    // 2. Upload archive (auto-creates course)
    const pdfBytes = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
    const form = new FormData();
    form.append('file', new File([pdfBytes], 'algo.pdf', { type: 'application/pdf' }));
    form.append('subject', '演算法');
    form.append('category', 'sophomore_fall');
    form.append('professor', '王教授');
    form.append('archive_type', 'midterm');
    form.append('filename', '113 期中考');
    form.append('academic_year', '113');
    form.append('has_answers', 'false');

    const uploadRes = await app.request(
      '/api/archives/upload',
      { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form },
      env
    );
    expect(uploadRes.status).toBe(200);
    const uploaded = (await uploadRes.json()) as { archive: { id: number } };

    // 3. Mock fetch for Gemini key validation, live model listing, & content generation
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/v1beta/models?pageSize=1&')) {
        return new Response(JSON.stringify({ models: [] }), { status: 200 });
      }
      if (url.includes('/v1beta/models?pageSize=1000')) {
        return new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-2.5-flash',
                displayName: 'Gemini 2.5 Flash',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-2.5-pro',
                displayName: 'Gemini 2.5 Pro',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-3-flash-preview',
                displayName: 'Gemini 3 Flash Preview',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-embedding-001',
                displayName: 'Gemini Embedding 001',
                supportedGenerationMethods: ['embedContent'],
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v1beta/models/gemini-2.5-pro:generateContent')) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '# 模擬試題\n1. Test question' }] } }],
          }),
          { status: 200 }
        );
      }
      return new Response('unexpected url', { status: 500 });
    });

    // Save API key
    const putKeyRes = await app.request(
      '/api/ai-exam/api-key',
      {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ gemini_api_key: 'AIzaTestKey1234567890' }),
      },
      env
    );
    expect(putKeyRes.status).toBe(200);
    const keyStatus = (await putKeyRes.json()) as { has_api_key: boolean; api_key_masked: string };
    expect(keyStatus.has_api_key).toBe(true);
    expect(keyStatus.api_key_masked).toBe('****7890');

    // Models list after saving API key fetches live models from Gemini API
    const liveModelsRes = await app.request(
      '/api/ai-exam/models',
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(liveModelsRes.status).toBe(200);
    const liveModelsData = (await liveModelsRes.json()) as {
      source: string;
      models: Array<{ label: string; value: string }>;
    };
    expect(liveModelsData.source).toBe('gemini_api');
    expect(liveModelsData.models.some((m) => m.value === 'gemini-3-flash-preview')).toBe(true);
    expect(liveModelsData.models.some((m) => m.value === 'gemini-embedding-001')).toBe(false);

    // Reject invalid model format
    const invalidModelRes = await app.request(
      '/api/ai-exam/generate',
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ archive_ids: [uploaded.archive.id], model: 'bad model!' }),
      },
      env
    );
    expect(invalidModelRes.status).toBe(400);

    // Submit generation with custom selected model
    const genRes = await app.request(
      '/api/ai-exam/generate',
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          archive_ids: [uploaded.archive.id],
          model: 'gemini-2.5-pro',
        }),
      },
      env
    );
    expect(genRes.status).toBe(200);
    const genData = (await genRes.json()) as { task_id: string; status: string };
    expect(genData.status).toBe('pending');

    // Wait briefly for detached background promise to resolve
    let taskResult: { status: string; result?: { generated_content: string } } | null = null;
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 20));
      const statusRes = await app.request(
        `/api/ai-exam/task/${genData.task_id}`,
        { headers: { Authorization: `Bearer ${token}` } },
        env
      );
      taskResult = (await statusRes.json()) as { status: string; result?: { generated_content: string } };
      if (taskResult.status === 'complete') break;
    }

    expect(taskResult?.status).toBe('complete');
    expect(taskResult?.result?.generated_content).toContain('# 模擬試題');
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/v1beta/models/gemini-2.5-pro:generateContent'),
      expect.any(Object)
    );
  });
});
