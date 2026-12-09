import { Hono } from 'hono';
import type { AppBindings, ArchiveRow } from '../types';
import { requireAuth } from '../middleware/auth';
import {
  checkRateLimit,
  courseCategoryExists,
  isArchiveType,
  normalizeName,
  nowIso,
  parseBool,
} from '../utils/helpers';

const archives = new Hono<AppBindings>();

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25 MB

interface UploadFormat {
  ext: 'pdf' | 'ppt' | 'pptx' | 'zip';
  contentType: string;
}

function detectUploadFormat(filename: string): UploadFormat | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return { ext: 'pdf', contentType: 'application/pdf' };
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
  if (ext === 'pptx' || ext === 'zip') {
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

archives.post('/upload', requireAuth, async (c) => {
  const user = c.get('user');

  if (!user.is_admin) {
    const rate = await checkRateLimit(c.env.DB, `upload:${user.id}`, 30, 3600, true);
    if (!rate.allowed) {
      c.header('Retry-After', String(rate.retryAfter));
      return c.json({ detail: 'Upload rate limit exceeded (30 per hour)' }, 429);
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
    return c.json({ detail: 'Only .pdf, .ppt, .pptx, and .zip files are allowed' }, 400);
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
  const archiveType = typeof form.archive_type === 'string' ? form.archive_type.trim() : '';
  const hasAnswers = parseBool(form.has_answers, false);
  const filename = normalizeName(typeof form.filename === 'string' ? form.filename : '');
  const academicYear = Number(form.academic_year);

  if (!subject) return c.json({ detail: 'Subject is required' }, 400);
  if (!(await courseCategoryExists(c.env.DB, category))) {
    return c.json({ detail: 'Invalid category' }, 400);
  }
  if (!professor) return c.json({ detail: 'Professor is required' }, 400);
  if (!isArchiveType(archiveType)) return c.json({ detail: 'Invalid archive_type' }, 400);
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
