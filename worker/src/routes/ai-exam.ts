import { Hono } from 'hono';
import type { AiExamJobRow, AppBindings, Env } from '../types';
import { requireAuth } from '../middleware/auth';
import { bytesToBase64, decryptSecret, encryptSecret } from '../utils/crypto';
import { maskApiKey, nowIso } from '../utils/helpers';
import { AI_EXAM_DISCLAIMER, buildAiExamPrompt } from '../utils/prompt';

const aiExam = new Hono<AppBindings>();

const GEMINI_MODEL_PATTERN = /^gemini-[a-zA-Z0-9._-]+$/;
const EXCLUDED_GEMINI_MODEL_RE =
  /(embedding|imagen|veo|tts|native-audio|realtime|live|robotics|computer-use)/i;

const RECOMMENDED_GEMINI_MODELS = [
  { label: 'Gemini 2.5 Flash（推薦・快速）', value: 'gemini-2.5-flash' },
  { label: 'Gemini 2.5 Pro（進階推理）', value: 'gemini-2.5-pro' },
  { label: 'Gemini 2.5 Flash-Lite（輕量省額度）', value: 'gemini-2.5-flash-lite' },
  { label: 'Gemini 2.0 Flash', value: 'gemini-2.0-flash' },
];

interface GeminiModelListItem {
  name?: string;
  displayName?: string;
  supportedGenerationMethods?: string[];
}

function getDefaultModelsList(defaultModel: string) {
  return RECOMMENDED_GEMINI_MODELS.some((m) => m.value === defaultModel)
    ? RECOMMENDED_GEMINI_MODELS
    : [{ label: `${defaultModel}（系統預設）`, value: defaultModel }, ...RECOMMENDED_GEMINI_MODELS];
}

function extractGeminiVersionScore(modelId: string): number {
  const match = /^gemini-(\d+(?:\.\d+)?)/.exec(modelId);
  return match ? Number.parseFloat(match[1]) : 0;
}

async function fetchLiveGeminiModels(
  apiKey: string,
  defaultModel: string
): Promise<Array<{ label: string; value: string }> | null> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${encodeURIComponent(apiKey)}`
  );
  if (!res.ok) return null;

  const payload = (await res.json()) as { models?: GeminiModelListItem[] };
  const rawModels = Array.isArray(payload?.models) ? payload.models : [];

  const seen = new Set<string>();
  const collected: Array<{ label: string; value: string; version: number; isPreRelease: boolean }> = [];

  for (const item of rawModels) {
    const methods = Array.isArray(item.supportedGenerationMethods)
      ? item.supportedGenerationMethods
      : [];
    if (!methods.includes('generateContent')) continue;

    const value = typeof item.name === 'string' ? item.name.replace(/^models\//, '').trim() : '';
    if (!value || seen.has(value)) continue;
    if (!GEMINI_MODEL_PATTERN.test(value) || EXCLUDED_GEMINI_MODEL_RE.test(value)) continue;

    seen.add(value);
    const displayName = typeof item.displayName === 'string' ? item.displayName.trim() : '';
    const label = displayName && displayName !== value ? `${displayName} (${value})` : value;
    collected.push({
      label,
      value,
      version: extractGeminiVersionScore(value),
      isPreRelease: /-(preview|exp)\b/i.test(value),
    });
  }

  if (collected.length === 0) return null;

  collected.sort((a, b) => {
    if (a.value === defaultModel) return -1;
    if (b.value === defaultModel) return 1;
    if (a.version !== b.version) return b.version - a.version;
    if (a.isPreRelease !== b.isPreRelease) return a.isPreRelease ? 1 : -1;
    return a.value.localeCompare(b.value);
  });

  return collected.map(({ label, value }) => ({ label, value }));
}

aiExam.use('*', requireAuth);

aiExam.get('/models', async (c) => {
  const defaultModel = (c.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const fallbackModels = getDefaultModelsList(defaultModel);
  const user = c.get('user');

  if (!user.gemini_api_key) {
    return c.json({
      default_model: defaultModel,
      source: 'default',
      models: fallbackModels,
    });
  }

  const apiKey = await decryptSecret(user.gemini_api_key, c.env.SECRET_KEY);
  if (!apiKey) {
    return c.json({
      default_model: defaultModel,
      source: 'default',
      models: fallbackModels,
    });
  }

  try {
    const liveModels = await fetchLiveGeminiModels(apiKey, defaultModel);
    if (liveModels && liveModels.length > 0) {
      return c.json({
        default_model: defaultModel,
        source: 'gemini_api',
        models: liveModels,
      });
    }
  } catch (err) {
    console.warn('Failed to fetch Gemini models from API:', err);
  }

  return c.json({
    default_model: defaultModel,
    source: 'fallback',
    models: fallbackModels,
  });
});

aiExam.get('/api-key', async (c) => {
  const user = c.get('user');
  if (!user.gemini_api_key) {
    return c.json({ has_api_key: false, api_key_masked: null });
  }
  const plain = await decryptSecret(user.gemini_api_key, c.env.SECRET_KEY);
  if (!plain) {
    return c.json({ has_api_key: false, api_key_masked: null });
  }
  return c.json({
    has_api_key: true,
    api_key_masked: maskApiKey(plain),
  });
});

aiExam.put('/api-key', async (c) => {
  let body: { gemini_api_key?: string | null };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const user = c.get('user');
  const rawKey = typeof body.gemini_api_key === 'string' ? body.gemini_api_key.trim() : '';

  if (!rawKey) {
    await c.env.DB.prepare('UPDATE users SET gemini_api_key = NULL WHERE id = ?')
      .bind(user.id)
      .run();
    return c.json({ has_api_key: false, api_key_masked: null });
  }

  try {
    const checkRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(rawKey)}`
    );
    if (!checkRes.ok) {
      const errText = await checkRes.text().catch(() => '');
      return c.json(
        { detail: `Invalid API Key: ${checkRes.status} ${errText.slice(0, 120)}`.trim() },
        400
      );
    }
  } catch (err) {
    return c.json(
      { detail: `Invalid API Key: ${err instanceof Error ? err.message : 'verification failed'}` },
      400
    );
  }

  const encrypted = await encryptSecret(rawKey, c.env.SECRET_KEY);
  await c.env.DB.prepare('UPDATE users SET gemini_api_key = ? WHERE id = ?')
    .bind(encrypted, user.id)
    .run();

  return c.json({
    has_api_key: true,
    api_key_masked: maskApiKey(rawKey),
  });
});

async function runAiExamJob(
  env: Env,
  taskId: string,
  userId: number,
  archiveIds: number[],
  customPrompt: string | null,
  temperature: number | null,
  selectedModel: string | null = null
): Promise<void> {
  const failJob = async (errorCode: string) => {
    await env.DB.prepare(
      'UPDATE ai_exam_jobs SET status = ?, error = ?, completed_at = ? WHERE task_id = ?'
    )
      .bind('failed', errorCode, nowIso(), taskId)
      .run();
  };

  try {
    const placeholders = archiveIds.map(() => '?').join(', ');
    const [, userRes, archivesRes] = await env.DB.batch([
      env.DB.prepare("UPDATE ai_exam_jobs SET status = 'in_progress' WHERE task_id = ?").bind(
        taskId
      ),
      env.DB.prepare('SELECT gemini_api_key FROM users WHERE id = ? LIMIT 1').bind(userId),
      env.DB.prepare(
        `SELECT a.id, a.name, a.professor, a.academic_year, a.archive_type, a.object_name,
                c.name AS course_name
         FROM archives a
         JOIN courses c ON c.id = a.course_id
         WHERE a.id IN (${placeholders}) AND a.deleted_at IS NULL AND c.deleted_at IS NULL`
      ).bind(...archiveIds),
    ]);

    const userRow = (userRes.results?.[0] as { gemini_api_key: string | null } | undefined) ?? null;
    if (!userRow?.gemini_api_key) {
      await failJob('api_key_missing');
      return;
    }

    const apiKey = await decryptSecret(userRow.gemini_api_key, env.SECRET_KEY);
    if (!apiKey) {
      await failJob('api_key_invalid');
      return;
    }

    const archivesList = (archivesRes.results || []) as Array<{
      id: number;
      name: string;
      professor: string;
      academic_year: number;
      archive_type: string;
      object_name: string;
      course_name: string;
    }>;

    if (archivesList.length === 0) {
      await failJob('failed');
      return;
    }

    const pdfItems = archivesList.filter((item) => item.object_name.toLowerCase().endsWith('.pdf'));
    const fetchedPdfs = await Promise.all(
      pdfItems.map(async (item) => {
        const obj = await env.BUCKET.get(item.object_name);
        if (!obj) return null;
        const buf = await obj.arrayBuffer();
        return { item, b64: bytesToBase64(new Uint8Array(buf)) };
      })
    );

    const parts: Array<Record<string, unknown>> = [];
    const archivesUsed: Array<{
      id: number;
      name: string;
      course: string;
      professor: string;
      academic_year: number;
      archive_type: string;
    }> = [];

    for (const entry of fetchedPdfs) {
      if (!entry) continue;
      const { item, b64 } = entry;
      parts.push({
        inlineData: {
          mimeType: 'application/pdf',
          data: b64,
        },
      });
      archivesUsed.push({
        id: item.id,
        name: item.name,
        course: item.course_name,
        professor: item.professor,
        academic_year: item.academic_year,
        archive_type: item.archive_type,
      });
    }

    if (archivesUsed.length === 0) {
      await failJob('failed');
      return;
    }

    const archivesDetails = archivesUsed
      .map(
        (a, idx) =>
          `${idx + 1}. ${a.name} (${a.academic_year}, ${a.archive_type}, Prof. ${a.professor})`
      )
      .join('\n');

    const promptText = buildAiExamPrompt({
      professor: archivesUsed[0].professor,
      courseName: archivesUsed[0].course,
      archivesCount: archivesUsed.length,
      archivesDetails,
      customPrompt,
    });

    parts.push({ text: promptText });

    const model = (selectedModel || env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
    const generationConfig: Record<string, unknown> = {};
    if (typeof temperature === 'number' && Number.isFinite(temperature)) {
      generationConfig.temperature = Math.min(2, Math.max(0, temperature));
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
        }),
      }
    );

    if (!geminiRes.ok) {
      if (geminiRes.status === 401 || geminiRes.status === 403) {
        await failJob('api_key_invalid');
      } else if (geminiRes.status === 429) {
        await failJob('quota_exceeded');
      } else {
        await failJob('failed');
      }
      return;
    }

    const data = (await geminiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || '';

    if (!text) {
      await failJob('empty_response');
      return;
    }

    const resultPayload = {
      success: true,
      generated_content: AI_EXAM_DISCLAIMER + text,
      archives_used: archivesUsed,
    };

    await env.DB.prepare(
      'UPDATE ai_exam_jobs SET status = ?, result_json = ?, error = NULL, completed_at = ? WHERE task_id = ?'
    )
      .bind('complete', JSON.stringify(resultPayload), nowIso(), taskId)
      .run();
  } catch {
    await failJob('failed');
  }
}

aiExam.post('/generate', async (c) => {
  let body: {
    archive_ids?: number[];
    model?: string | null;
    prompt?: string | null;
    temperature?: number | null;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const archiveIds = Array.isArray(body.archive_ids)
    ? body.archive_ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)
    : [];

  if (archiveIds.length === 0) {
    return c.json({ detail: 'At least one archive_id is required' }, 400);
  }

  let selectedModel: string | null = null;
  if (typeof body.model === 'string' && body.model.trim()) {
    const trimmedModel = body.model.trim();
    if (!GEMINI_MODEL_PATTERN.test(trimmedModel)) {
      return c.json({ detail: 'Invalid Gemini model name' }, 400);
    }
    selectedModel = trimmedModel;
  }

  const user = c.get('user');
  const activeJob = await c.env.DB.prepare(
    "SELECT task_id FROM ai_exam_jobs WHERE user_id = ? AND status IN ('pending', 'in_progress') LIMIT 1"
  )
    .bind(user.id)
    .first<{ task_id: string }>();

  if (activeJob) {
    c.header('X-Active-Task-Id', activeJob.task_id);
    return c.json(
      { detail: 'You already have an active AI exam generation task' },
      409
    );
  }

  const taskId = crypto.randomUUID();
  const prompt = body.prompt ?? null;
  const temperature = typeof body.temperature === 'number' ? body.temperature : null;

  await c.env.DB.prepare(
    `INSERT INTO ai_exam_jobs (task_id, user_id, status, archive_ids, prompt, temperature, created_at)
     VALUES (?, ?, 'pending', ?, ?, ?, ?)`
  )
    .bind(taskId, user.id, JSON.stringify(archiveIds), prompt, temperature, nowIso())
    .run();

  const jobPromise = runAiExamJob(
    c.env,
    taskId,
    user.id,
    archiveIds,
    prompt,
    temperature,
    selectedModel
  );
  try {
    c.executionCtx.waitUntil(jobPromise);
  } catch {
    // In test environments without ExecutionContext, run detached
    void jobPromise;
  }

  return c.json({
    task_id: taskId,
    status: 'pending',
    message: 'Task submitted, please check results later',
  });
});

aiExam.get('/task/:task_id', async (c) => {
  const taskId = c.req.param('task_id');
  const user = c.get('user');

  const job = await c.env.DB.prepare('SELECT * FROM ai_exam_jobs WHERE task_id = ? LIMIT 1')
    .bind(taskId)
    .first<AiExamJobRow>();

  if (!job) {
    return c.json({
      task_id: taskId,
      status: 'not_found',
      result: null,
      error: null,
      created_at: null,
      completed_at: null,
    });
  }

  if (job.user_id !== user.id) {
    return c.json({ detail: 'Not authorized to view this task' }, 403);
  }

  let result = null;
  if (job.result_json) {
    try {
      result = JSON.parse(job.result_json);
    } catch {
      result = null;
    }
  }

  return c.json({
    task_id: job.task_id,
    status: job.status,
    result,
    error: job.error,
    created_at: job.created_at,
    completed_at: job.completed_at,
  });
});

aiExam.delete('/task/:task_id', async (c) => {
  const taskId = c.req.param('task_id');
  const user = c.get('user');

  const job = await c.env.DB.prepare('SELECT user_id FROM ai_exam_jobs WHERE task_id = ? LIMIT 1')
    .bind(taskId)
    .first<{ user_id: number }>();

  if (!job) {
    return c.json({ detail: 'Task not found' }, 404);
  }

  if (job.user_id !== user.id) {
    return c.json({ detail: 'Not authorized to delete this task' }, 403);
  }

  await c.env.DB.prepare('DELETE FROM ai_exam_jobs WHERE task_id = ?').bind(taskId).run();
  return c.json({ success: true, message: 'Task deleted successfully' });
});

export default aiExam;
