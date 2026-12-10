import { Hono } from 'hono';
import {
  CATEGORY_SEVERITIES,
  type AppBindings,
  type ArchiveRow,
  type ArchiveTypeRow,
} from '../types';
import { requireAdmin, requireAuth } from '../middleware/auth';
import {
  SLUG_KEY_PATTERN,
  archiveTypeExists,
  checkRateLimit,
  getRateLimitConfig,
  courseCategoryExists,
  generateKeyFromName,
  isCategorySeverity,
  normalizeName,
  nowIso,
  parseBool,
} from '../utils/helpers';

const archives = new Hono<AppBindings>();

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25 MB

interface UploadFormat {
  ext: 'pdf' | 'docx' | 'ppt' | 'pptx' | 'zip';
  contentType: string;
}

function detectUploadFormat(filename: string): UploadFormat | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return { ext: 'pdf', contentType: 'application/pdf' };
  if (lower.endsWith('.docx')) {
    return {
      ext: 'docx',
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }
  if (lower.endsWith('.ppt')) {
    return { ext: 'ppt', contentType: 'application/vnd.ms-powerpoint' };
  }
  if (lower.endsWith('.pptx')) {
    return {
      ext: 'pptx',
      contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    };
  }
  if (lower.endsWith('.zip')) return { ext: 'zip', contentType: 'application/zip' };
  return null;
}

function hasValidMagicBytes(bytes: Uint8Array, ext: UploadFormat['ext']): boolean {
  if (ext === 'pdf') {
    const slice = bytes.subarray(0, Math.min(1024, bytes.length));
    return new TextDecoder('latin1').decode(slice).includes('%PDF-');
  }
  if (ext === 'docx' || ext === 'pptx' || ext === 'zip') {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x50 &&
      bytes[1] === 0x4b &&
      (bytes[2] === 0x03 || bytes[2] === 0x05) &&
      (bytes[3] === 0x04 || bytes[3] === 0x06)
    );
  }
  if (ext === 'ppt') {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0
    );
  }
  return false;
}

// GET /api/archives/types (authenticated users)
archives.get('/types', requireAuth, async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT key, name, severity, sort_order FROM archive_types ORDER BY sort_order ASC, key ASC'
  ).all<ArchiveTypeRow>();
  return c.json(rows.results || []);
});

// Admin Archive Type CRUD & Reorder
archives.get('/admin/types', requireAuth, requireAdmin, async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT key, name, severity, sort_order FROM archive_types ORDER BY sort_order ASC, key ASC'
  ).all<ArchiveTypeRow>();
  return c.json(rows.results || []);
});

archives.post('/admin/types', requireAuth, requireAdmin, async (c) => {
  let body: {
    key?: string;
    name?: string;
    severity?: string;
    sort_order?: number;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const name = normalizeName(body.name);
  if (!name) {
    return c.json({ detail: 'Archive type name is required' }, 400);
  }

  const rawKey = typeof body.key === 'string' ? body.key.trim().toLowerCase() : '';
  const key = rawKey || generateKeyFromName(name, 'type');
  if (!SLUG_KEY_PATTERN.test(key)) {
    return c.json(
      { detail: 'Invalid archive type key (must be lowercase alphanumeric, _ or -)' },
      400
    );
  }

  const severity =
    body.severity !== undefined && body.severity !== null && String(body.severity).trim() !== ''
      ? String(body.severity).trim()
      : 'secondary';
  if (!isCategorySeverity(severity)) {
    return c.json(
      { detail: `Invalid severity. Must be one of: ${CATEGORY_SEVERITIES.join(', ')}` },
      400
    );
  }

  const dup = await c.env.DB.prepare(
    'SELECT key FROM archive_types WHERE key = ? OR name = ? LIMIT 1'
  )
    .bind(key, name)
    .first<{ key: string }>();
  if (dup) {
    return c.json({ detail: 'Archive type key or name already exists' }, 400);
  }

  let sortOrder: number;
  if (typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)) {
    sortOrder = Math.floor(body.sort_order);
  } else {
    const maxRow = await c.env.DB.prepare(
      'SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM archive_types'
    ).first<{ max_order: number }>();
    sortOrder = (maxRow?.max_order ?? 0) + 1;
  }

  const created = await c.env.DB.prepare(
    `INSERT INTO archive_types (key, name, severity, sort_order)
     VALUES (?, ?, ?, ?)
     RETURNING key, name, severity, sort_order`
  )
    .bind(key, name, severity, sortOrder)
    .first<ArchiveTypeRow>();

  return c.json(created);
});

archives.put('/admin/types/reorder', requireAuth, requireAdmin, async (c) => {
  let body: { keys?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  if (!Array.isArray(body?.keys) || body.keys.length === 0) {
    return c.json({ detail: 'Archive type keys list is required' }, 400);
  }

  const keys = body.keys.map((k) => (typeof k === 'string' ? k.trim().toLowerCase() : ''));
  if (keys.some((k) => !k) || new Set(keys).size !== keys.length) {
    return c.json({ detail: 'Archive type keys must be unique non-empty strings' }, 400);
  }

  const existingRows = await c.env.DB.prepare('SELECT key FROM archive_types').all<{
    key: string;
  }>();
  const existingSet = new Set((existingRows.results || []).map((row) => row.key));
  for (const key of keys) {
    if (!existingSet.has(key)) {
      return c.json({ detail: `Archive type not found: ${key}` }, 404);
    }
  }

  await c.env.DB.batch(
    keys.map((key, index) =>
      c.env.DB.prepare('UPDATE archive_types SET sort_order = ? WHERE key = ?').bind(
        index + 1,
        key
      )
    )
  );

  const rows = await c.env.DB.prepare(
    'SELECT key, name, severity, sort_order FROM archive_types ORDER BY sort_order ASC, key ASC'
  ).all<ArchiveTypeRow>();
  return c.json(rows.results || []);
});

archives.put('/admin/types/:key', requireAuth, requireAdmin, async (c) => {
  const key = c.req.param('key').trim().toLowerCase();
  const existing = await c.env.DB.prepare(
    'SELECT * FROM archive_types WHERE key = ? LIMIT 1'
  )
    .bind(key)
    .first<ArchiveTypeRow>();
  if (!existing) return c.json({ detail: 'Archive type not found' }, 404);

  let body: { name?: string; severity?: string; sort_order?: number };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const nextName = body.name !== undefined ? normalizeName(body.name) : existing.name;
  if (!nextName) return c.json({ detail: 'Archive type name cannot be empty' }, 400);

  const nextSeverity =
    body.severity !== undefined && body.severity !== null
      ? String(body.severity).trim()
      : existing.severity;
  if (!isCategorySeverity(nextSeverity)) {
    return c.json({ detail: 'Invalid archive type severity' }, 400);
  }

  const nextSortOrder =
    body.sort_order !== undefined && typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)
      ? Math.floor(body.sort_order)
      : existing.sort_order;

  const dupName = await c.env.DB.prepare(
    'SELECT key FROM archive_types WHERE name = ? AND key != ? LIMIT 1'
  )
    .bind(nextName, key)
    .first();
  if (dupName) {
    return c.json({ detail: 'Archive type name already exists' }, 400);
  }

  const updated = await c.env.DB.prepare(
    `UPDATE archive_types
     SET name = ?, severity = ?, sort_order = ?
     WHERE key = ?
     RETURNING key, name, severity, sort_order`
  )
    .bind(nextName, nextSeverity, nextSortOrder, key)
    .first<ArchiveTypeRow>();

  return c.json(updated);
});

archives.delete('/admin/types/:key', requireAuth, requireAdmin, async (c) => {
  const key = c.req.param('key').trim().toLowerCase();
  const existing = await c.env.DB.prepare(
    'SELECT key FROM archive_types WHERE key = ? LIMIT 1'
  )
    .bind(key)
    .first();
  if (!existing) return c.json({ detail: 'Archive type not found' }, 404);

  const used = await c.env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM archives WHERE archive_type = ? AND deleted_at IS NULL'
  )
    .bind(key)
    .first<{ cnt: number }>();

  if ((used?.cnt ?? 0) > 0) {
    return c.json(
      { detail: 'Cannot delete archive type that still has archives' },
      400
    );
  }

  await c.env.DB.prepare('DELETE FROM archive_types WHERE key = ?').bind(key).run();
  return c.json({ message: 'Archive type deleted successfully' });
});

archives.post('/upload', requireAuth, async (c) => {
  const user = c.get('user');

  const rateCfg = await getRateLimitConfig(c.env.DB, 'upload');
  if (!(rateCfg.admin_exempt && user.is_admin)) {
    const rate = await checkRateLimit(
      c.env.DB,
      `upload:${user.id}`,
      rateCfg.max_requests,
      rateCfg.window_seconds,
      true
    );
    if (!rate.allowed) {
      c.header('Retry-After', String(rate.retryAfter));
      return c.json(
        {
          detail: `Upload rate limit exceeded (${rateCfg.max_requests} per ${rateCfg.window_seconds}s)`,
        },
        429
      );
    }
  }

  let form: Record<string, string | File>;
  try {
    form = (await c.req.parseBody()) as Record<string, string | File>;
  } catch {
    return c.json({ detail: 'Invalid multipart form data' }, 400);
  }

  const file = form.file;
  if (!(file instanceof File)) {
    return c.json({ detail: 'File is required' }, 400);
  }

  const format = detectUploadFormat(file.name);
  if (!format) {
    return c.json({ detail: 'Only .pdf, .docx, .ppt, .pptx, and .zip files are allowed' }, 400);
  }

  if (file.size === 0 || file.size > MAX_FILE_SIZE) {
    return c.json({ detail: 'File size must be between 1 byte and 25MB' }, 400);
  }

  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (!hasValidMagicBytes(bytes, format.ext)) {
    return c.json({ detail: `Invalid ${format.ext.toUpperCase()} file header` }, 400);
  }

  const subject = normalizeName(typeof form.subject === 'string' ? form.subject : '');
  const category = typeof form.category === 'string' ? form.category.trim().toLowerCase() : '';
  const professor = normalizeName(typeof form.professor === 'string' ? form.professor : '');
  const archiveType =
    typeof form.archive_type === 'string' ? form.archive_type.trim().toLowerCase() : '';
  const hasAnswers = parseBool(form.has_answers, false);
  const filename = normalizeName(typeof form.filename === 'string' ? form.filename : '');
  const academicYear = Number(form.academic_year);

  if (!subject) return c.json({ detail: 'Subject is required' }, 400);
  if (!(await courseCategoryExists(c.env.DB, category))) {
    return c.json({ detail: 'Invalid category' }, 400);
  }
  if (!professor) return c.json({ detail: 'Professor is required' }, 400);
  if (!(await archiveTypeExists(c.env.DB, archiveType))) {
    return c.json({ detail: 'Invalid archive_type' }, 400);
  }
  if (!filename) return c.json({ detail: 'Filename is required' }, 400);
  if (!Number.isInteger(academicYear)) return c.json({ detail: 'Invalid academic_year' }, 400);

  let course = await c.env.DB.prepare(
    'SELECT id FROM courses WHERE name = ? AND category = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(subject, category)
    .first<{ id: number }>();

  if (!course) {
    course = await c.env.DB.prepare(
      'INSERT INTO courses (name, category) VALUES (?, ?) RETURNING id'
    )
      .bind(subject, category)
      .first<{ id: number }>();
  }

  if (!course) {
    return c.json({ detail: 'Failed to resolve course' }, 500);
  }

  const objectName = `archives/${course.id}/${crypto.randomUUID()}.${format.ext}`;
  await c.env.BUCKET.put(objectName, buf, {
    httpMetadata: { contentType: format.contentType },
  });

  const now = nowIso();
  const inserted = await c.env.DB.prepare(
    `INSERT INTO archives
       (name, academic_year, archive_type, professor, has_answers, download_count, object_name, uploader_id, course_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
     RETURNING *`
  )
    .bind(
      filename,
      academicYear,
      archiveType,
      professor,
      hasAnswers ? 1 : 0,
      objectName,
      user.id,
      course.id,
      now,
      now
    )
    .first<ArchiveRow>();

  if (!inserted) {
    return c.json({ detail: 'Failed to save archive metadata' }, 500);
  }

  return c.json({
    success: true,
    message: 'File uploaded successfully',
    archive: {
      id: inserted.id,
      name: inserted.name,
      professor: inserted.professor,
      archive_type: inserted.archive_type,
      has_answers: Boolean(inserted.has_answers),
      file_ext: format.ext,
      created_at: inserted.created_at,
      file_size: file.size,
    },
  });
});

export default archives;
