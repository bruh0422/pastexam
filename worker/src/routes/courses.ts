import { Hono } from 'hono';
import {
  CATEGORY_SEVERITIES,
  type AppBindings,
  type ArchiveRow,
  type CourseCategoryRow,
  type CourseMessageRow,
  type CourseRow,
  type DiscussionMessageRow,
} from '../types';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { signR2Url } from '../utils/crypto';
import {
  archiveTypeExists,
  checkRateLimit,
  getRateLimitConfig,
  courseCategoryExists,
  getFileExtension,
  isCategorySeverity,
  normalizeName,
  nowIso,
  parseBool,
} from '../utils/helpers';

const courses = new Hono<AppBindings>();

const CATEGORY_KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/;

function generateCategoryKey(name: string): string {
  const asciiSlug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const suffix = crypto.randomUUID().slice(0, 6);
  return asciiSlug ? `${asciiSlug}_${suffix}` : `cat_${suffix}`;
}

courses.use('*', requireAuth);

// GET /api/courses/categories (for all authenticated users)
courses.get('/categories', async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT key, name, tag, icon, severity, sort_order FROM course_categories ORDER BY sort_order ASC, key ASC'
  ).all<CourseCategoryRow>();
  return c.json(rows.results || []);
});

// GET /api/courses
courses.get('/', async (c) => {
  const [catRows, courseRows] = await Promise.all([
    c.env.DB.prepare(
      'SELECT key, name, tag, icon, severity, sort_order FROM course_categories ORDER BY sort_order ASC, key ASC'
    ).all<CourseCategoryRow>(),
    c.env.DB.prepare(
      'SELECT id, name, category FROM courses WHERE deleted_at IS NULL ORDER BY name ASC'
    ).all<CourseRow>(),
  ]);

  const grouped: Record<string, Array<{ id: number; name: string }>> = {};
  for (const cat of catRows.results || []) {
    grouped[cat.key] = [];
  }

  for (const row of courseRows.results || []) {
    if (!grouped[row.category]) {
      grouped[row.category] = [];
    }
    grouped[row.category].push({ id: row.id, name: row.name });
  }

  return c.json(grouped);
});

// Admin Category CRUD (registered before /:course_id)
courses.get('/admin/categories', requireAdmin, async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT key, name, tag, icon, severity, sort_order FROM course_categories ORDER BY sort_order ASC, key ASC'
  ).all<CourseCategoryRow>();
  return c.json(rows.results || []);
});

courses.post('/admin/categories', requireAdmin, async (c) => {
  let body: {
    key?: string;
    name?: string;
    tag?: string;
    icon?: string;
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
    return c.json({ detail: 'Category name is required' }, 400);
  }

  const tag = normalizeName(body.tag) || name;
  const rawKey = typeof body.key === 'string' ? body.key.trim().toLowerCase() : '';
  const key = rawKey || generateCategoryKey(name);
  if (!CATEGORY_KEY_PATTERN.test(key)) {
    return c.json(
      { detail: 'Invalid category key (must be lowercase alphanumeric, _ or -)' },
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

  const icon =
    typeof body.icon === 'string' && body.icon.trim()
      ? body.icon.trim()
      : 'pi pi-fw pi-book';

  const dup = await c.env.DB.prepare(
    'SELECT key FROM course_categories WHERE key = ? OR name = ? LIMIT 1'
  )
    .bind(key, name)
    .first<{ key: string }>();
  if (dup) {
    return c.json({ detail: 'Category key or name already exists' }, 400);
  }

  let sortOrder: number;
  if (typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)) {
    sortOrder = Math.floor(body.sort_order);
  } else {
    const maxRow = await c.env.DB.prepare(
      'SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM course_categories'
    ).first<{ max_order: number }>();
    sortOrder = (maxRow?.max_order ?? 0) + 1;
  }

  const created = await c.env.DB.prepare(
    `INSERT INTO course_categories (key, name, tag, icon, severity, sort_order)
     VALUES (?, ?, ?, ?, ?, ?)
     RETURNING key, name, tag, icon, severity, sort_order`
  )
    .bind(key, name, tag, icon, severity, sortOrder)
    .first<CourseCategoryRow>();

  return c.json(created);
});

courses.put('/admin/categories/reorder', requireAdmin, async (c) => {
  let body: { keys?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  if (!Array.isArray(body?.keys) || body.keys.length === 0) {
    return c.json({ detail: 'Category keys list is required' }, 400);
  }

  const keys = body.keys.map((k) => (typeof k === 'string' ? k.trim().toLowerCase() : ''));
  if (keys.some((k) => !k) || new Set(keys).size !== keys.length) {
    return c.json({ detail: 'Category keys must be unique non-empty strings' }, 400);
  }

  const existingRows = await c.env.DB.prepare('SELECT key FROM course_categories').all<{
    key: string;
  }>();
  const existingSet = new Set((existingRows.results || []).map((row) => row.key));
  for (const key of keys) {
    if (!existingSet.has(key)) {
      return c.json({ detail: `Category not found: ${key}` }, 404);
    }
  }

  await c.env.DB.batch(
    keys.map((key, index) =>
      c.env.DB.prepare('UPDATE course_categories SET sort_order = ? WHERE key = ?').bind(
        index + 1,
        key
      )
    )
  );

  const rows = await c.env.DB.prepare(
    'SELECT key, name, tag, icon, severity, sort_order FROM course_categories ORDER BY sort_order ASC, key ASC'
  ).all<CourseCategoryRow>();
  return c.json(rows.results || []);
});

courses.put('/admin/categories/:key', requireAdmin, async (c) => {
  const key = c.req.param('key').trim().toLowerCase();
  const existing = await c.env.DB.prepare(
    'SELECT * FROM course_categories WHERE key = ? LIMIT 1'
  )
    .bind(key)
    .first<CourseCategoryRow>();
  if (!existing) return c.json({ detail: 'Category not found' }, 404);

  let body: {
    name?: string;
    tag?: string;
    icon?: string;
    severity?: string;
    sort_order?: number;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const nextName = body.name !== undefined ? normalizeName(body.name) : existing.name;
  if (!nextName) return c.json({ detail: 'Category name cannot be empty' }, 400);

  const nextTag = body.tag !== undefined ? normalizeName(body.tag) || nextName : existing.tag;
  const nextIcon =
    body.icon !== undefined && typeof body.icon === 'string' && body.icon.trim()
      ? body.icon.trim()
      : existing.icon;
  const nextSeverity =
    body.severity !== undefined && body.severity !== null
      ? String(body.severity).trim()
      : existing.severity;
  if (!isCategorySeverity(nextSeverity)) {
    return c.json({ detail: 'Invalid category severity' }, 400);
  }

  const nextSortOrder =
    body.sort_order !== undefined && typeof body.sort_order === 'number' && Number.isFinite(body.sort_order)
      ? Math.floor(body.sort_order)
      : existing.sort_order;

  const dupName = await c.env.DB.prepare(
    'SELECT key FROM course_categories WHERE name = ? AND key != ? LIMIT 1'
  )
    .bind(nextName, key)
    .first();
  if (dupName) {
    return c.json({ detail: 'Category name already exists' }, 400);
  }

  const updated = await c.env.DB.prepare(
    `UPDATE course_categories
     SET name = ?, tag = ?, icon = ?, severity = ?, sort_order = ?
     WHERE key = ?
     RETURNING key, name, tag, icon, severity, sort_order`
  )
    .bind(nextName, nextTag, nextIcon, nextSeverity, nextSortOrder, key)
    .first<CourseCategoryRow>();

  return c.json(updated);
});

courses.delete('/admin/categories/:key', requireAdmin, async (c) => {
  const key = c.req.param('key').trim().toLowerCase();
  const existing = await c.env.DB.prepare(
    'SELECT key FROM course_categories WHERE key = ? LIMIT 1'
  )
    .bind(key)
    .first();
  if (!existing) return c.json({ detail: 'Category not found' }, 404);

  const used = await c.env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM courses WHERE category = ? AND deleted_at IS NULL'
  )
    .bind(key)
    .first<{ cnt: number }>();

  if ((used?.cnt ?? 0) > 0) {
    return c.json(
      { detail: 'Cannot delete category that still has courses' },
      400
    );
  }

  await c.env.DB.prepare('DELETE FROM course_categories WHERE key = ?').bind(key).run();
  return c.json({ message: 'Category deleted successfully' });
});

// Admin Course CRUD (registered before /:course_id)
courses.get('/admin/courses', requireAdmin, async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT id, name, category FROM courses WHERE deleted_at IS NULL ORDER BY category ASC, name ASC'
  ).all<CourseRow>();
  return c.json(
    (rows.results || []).map((r) => ({ id: r.id, name: r.name, category: r.category }))
  );
});

courses.post('/admin/courses', requireAdmin, async (c) => {
  let body: { name?: string; category?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const name = normalizeName(body.name);
  if (!name) {
    return c.json({ detail: 'Course name is required' }, 400);
  }
  const category = typeof body.category === 'string' ? body.category.trim().toLowerCase() : '';
  if (!(await courseCategoryExists(c.env.DB, category))) {
    return c.json({ detail: 'Invalid category' }, 400);
  }

  const dup = await c.env.DB.prepare(
    'SELECT id FROM courses WHERE name = ? AND category = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(name, category)
    .first();
  if (dup) {
    return c.json({ detail: 'Course already exists in this category' }, 400);
  }

  const created = await c.env.DB.prepare(
    'INSERT INTO courses (name, category) VALUES (?, ?) RETURNING id, name, category'
  )
    .bind(name, category)
    .first<CourseRow>();

  return c.json(created);
});

courses.put('/admin/courses/:course_id', requireAdmin, async (c) => {
  const courseId = Number(c.req.param('course_id'));
  if (!Number.isInteger(courseId)) return c.json({ detail: 'Invalid course ID' }, 400);

  const existing = await c.env.DB.prepare(
    'SELECT * FROM courses WHERE id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(courseId)
    .first<CourseRow>();
  if (!existing) return c.json({ detail: 'Course not found' }, 404);

  let body: { name?: string; category?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const nextName = body.name !== undefined ? normalizeName(body.name) : existing.name;
  if (!nextName) return c.json({ detail: 'Course name cannot be empty' }, 400);

  const nextCategory = body.category !== undefined ? String(body.category).trim().toLowerCase() : existing.category;
  if (!(await courseCategoryExists(c.env.DB, nextCategory))) {
    return c.json({ detail: 'Invalid course category' }, 400);
  }

  const dup = await c.env.DB.prepare(
    'SELECT id FROM courses WHERE name = ? AND category = ? AND deleted_at IS NULL AND id != ? LIMIT 1'
  )
    .bind(nextName, nextCategory, courseId)
    .first();
  if (dup) {
    return c.json({ detail: 'Course already exists in this category' }, 400);
  }

  const updated = await c.env.DB.prepare(
    'UPDATE courses SET name = ?, category = ? WHERE id = ? RETURNING id, name, category'
  )
    .bind(nextName, nextCategory, courseId)
    .first<CourseRow>();

  return c.json(updated);
});

courses.delete('/admin/courses/:course_id', requireAdmin, async (c) => {
  const courseId = Number(c.req.param('course_id'));
  if (!Number.isInteger(courseId)) return c.json({ detail: 'Invalid course ID' }, 400);

  const existing = await c.env.DB.prepare(
    'SELECT id FROM courses WHERE id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(courseId)
    .first();
  if (!existing) return c.json({ detail: 'Course not found' }, 404);

  const now = nowIso();
  const countRow = await c.env.DB.prepare(
    'SELECT COUNT(*) as cnt FROM archives WHERE course_id = ? AND deleted_at IS NULL'
  )
    .bind(courseId)
    .first<{ cnt: number }>();

  await c.env.DB.prepare(
    'UPDATE archives SET deleted_at = ?, updated_at = ? WHERE course_id = ? AND deleted_at IS NULL'
  )
    .bind(now, now, courseId)
    .run();

  await c.env.DB.prepare('UPDATE courses SET deleted_at = ? WHERE id = ?')
    .bind(now, courseId)
    .run();

  return c.json({
    message: 'Course deleted successfully',
    deleted_archives: countRow?.cnt ?? 0,
  });
});

// GET /api/courses/:course_id/archives
courses.get('/:course_id/archives', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  if (!Number.isInteger(courseId)) return c.json({ detail: 'Invalid course ID' }, 400);

  const course = await c.env.DB.prepare(
    'SELECT id FROM courses WHERE id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(courseId)
    .first();
  if (!course) return c.json({ detail: 'Course not found' }, 404);

  const currentUser = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT id, name, academic_year, archive_type, professor, has_answers, object_name, created_at, uploader_id, download_count
     FROM archives
     WHERE course_id = ? AND deleted_at IS NULL
     ORDER BY created_at DESC`
  )
    .bind(courseId)
    .all<ArchiveRow>();

  return c.json(
    (rows.results || []).map((a) => ({
      id: a.id,
      name: a.name,
      academic_year: a.academic_year,
      archive_type: a.archive_type,
      professor: a.professor,
      has_answers: Boolean(a.has_answers),
      file_ext: getFileExtension(a.object_name),
      created_at: a.created_at,
      is_mine: a.uploader_id !== null && a.uploader_id === currentUser.id,
      download_count: a.download_count,
    }))
  );
});

// GET /api/courses/:course_id/archives/:archive_id/preview
courses.get('/:course_id/archives/:archive_id/preview', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  const archiveId = Number(c.req.param('archive_id'));
  if (!Number.isInteger(courseId) || !Number.isInteger(archiveId)) {
    return c.json({ detail: 'Invalid ID' }, 400);
  }

  const archive = await c.env.DB.prepare(
    'SELECT object_name FROM archives WHERE id = ? AND course_id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(archiveId, courseId)
    .first<{ object_name: string }>();

  if (!archive) return c.json({ detail: 'Archive not found' }, 404);

  const url = await signR2Url(archive.object_name, 30 * 60, c.env.SECRET_KEY);
  return c.json({ url });
});

// GET /api/courses/:course_id/archives/:archive_id/download
courses.get('/:course_id/archives/:archive_id/download', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  const archiveId = Number(c.req.param('archive_id'));
  if (!Number.isInteger(courseId) || !Number.isInteger(archiveId)) {
    return c.json({ detail: 'Invalid ID' }, 400);
  }

  const archive = await c.env.DB.prepare(
    'SELECT id, object_name FROM archives WHERE id = ? AND course_id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(archiveId, courseId)
    .first<{ id: number; object_name: string }>();

  if (!archive) return c.json({ detail: 'Archive not found' }, 404);

  await c.env.DB.prepare('UPDATE archives SET download_count = download_count + 1 WHERE id = ?')
    .bind(archive.id)
    .run();

  const url = await signR2Url(archive.object_name, 60 * 60, c.env.SECRET_KEY);
  return c.json({ url });
});

// PATCH /api/courses/:course_id/archives/:archive_id/course
courses.patch('/:course_id/archives/:archive_id/course', requireAdmin, async (c) => {
  const courseId = Number(c.req.param('course_id'));
  const archiveId = Number(c.req.param('archive_id'));
  if (!Number.isInteger(courseId) || !Number.isInteger(archiveId)) {
    return c.json({ detail: 'Invalid ID' }, 400);
  }

  const archive = await c.env.DB.prepare(
    'SELECT * FROM archives WHERE id = ? AND course_id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(archiveId, courseId)
    .first<ArchiveRow>();
  if (!archive) return c.json({ detail: 'Archive not found' }, 404);

  let body: { course_id?: number; course_name?: string; course_category?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  let targetCourseId: number | null = null;
  if (body.course_id !== undefined && body.course_id !== null) {
    const cid = Number(body.course_id);
    if (!Number.isInteger(cid)) return c.json({ detail: 'Invalid target course_id' }, 400);
    const target = await c.env.DB.prepare(
      'SELECT id FROM courses WHERE id = ? AND deleted_at IS NULL LIMIT 1'
    )
      .bind(cid)
      .first<{ id: number }>();
    if (!target) return c.json({ detail: 'Target course not found' }, 404);
    targetCourseId = target.id;
  } else if (body.course_name && body.course_category) {
    const cleanName = normalizeName(body.course_name);
    const cleanCategory = String(body.course_category).trim().toLowerCase();
    if (!cleanName || !(await courseCategoryExists(c.env.DB, cleanCategory))) {
      return c.json({ detail: 'Valid course_name and course_category are required' }, 400);
    }
    const existingTarget = await c.env.DB.prepare(
      'SELECT id FROM courses WHERE name = ? AND category = ? AND deleted_at IS NULL LIMIT 1'
    )
      .bind(cleanName, cleanCategory)
      .first<{ id: number }>();
    if (existingTarget) {
      targetCourseId = existingTarget.id;
    } else {
      const created = await c.env.DB.prepare(
        'INSERT INTO courses (name, category) VALUES (?, ?) RETURNING id'
      )
        .bind(cleanName, cleanCategory)
        .first<{ id: number }>();
      targetCourseId = created?.id ?? null;
    }
  } else {
    return c.json({ detail: 'Provide course_id or course_name + course_category' }, 400);
  }

  if (!targetCourseId) return c.json({ detail: 'Failed to resolve target course' }, 500);
  if (targetCourseId === courseId) {
    return c.json({ detail: 'Archive is already in this course' }, 400);
  }

  await c.env.DB.prepare('UPDATE archives SET course_id = ?, updated_at = ? WHERE id = ?')
    .bind(targetCourseId, nowIso(), archiveId)
    .run();

  return c.json({
    message: 'Archive course updated successfully',
    archive_id: archiveId,
    old_course_id: courseId,
    new_course_id: targetCourseId,
  });
});

// PATCH /api/courses/:course_id/archives/:archive_id
courses.patch('/:course_id/archives/:archive_id', requireAdmin, async (c) => {
  const courseId = Number(c.req.param('course_id'));
  const archiveId = Number(c.req.param('archive_id'));
  if (!Number.isInteger(courseId) || !Number.isInteger(archiveId)) {
    return c.json({ detail: 'Invalid ID' }, 400);
  }

  const existing = await c.env.DB.prepare(
    'SELECT * FROM archives WHERE id = ? AND course_id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(archiveId, courseId)
    .first<ArchiveRow>();
  if (!existing) return c.json({ detail: 'Archive not found' }, 404);

  const contentType = c.req.header('content-type') || '';
  let fields: Record<string, unknown> = {};
  try {
    if (contentType.includes('application/json')) {
      fields = (await c.req.json()) as Record<string, unknown>;
    } else {
      fields = (await c.req.parseBody()) as Record<string, unknown>;
    }
  } catch {
    return c.json({ detail: 'Invalid request body' }, 400);
  }

  let nextName = existing.name;
  if (fields.name !== undefined && fields.name !== null && String(fields.name).trim() !== '') {
    nextName = normalizeName(String(fields.name));
    if (!nextName) return c.json({ detail: 'Archive name cannot be empty' }, 400);
  }

  let nextProfessor = existing.professor;
  if (fields.professor !== undefined && fields.professor !== null && String(fields.professor).trim() !== '') {
    nextProfessor = normalizeName(String(fields.professor));
    if (!nextProfessor) return c.json({ detail: 'Professor cannot be empty' }, 400);
  }

  let nextType = existing.archive_type;
  if (fields.archive_type !== undefined && fields.archive_type !== null && String(fields.archive_type).trim() !== '') {
    const t = String(fields.archive_type).trim().toLowerCase();
    if (!(await archiveTypeExists(c.env.DB, t))) return c.json({ detail: 'Invalid archive_type' }, 400);
    nextType = t;
  }

  let nextHasAnswers = existing.has_answers;
  if (fields.has_answers !== undefined && fields.has_answers !== null && String(fields.has_answers).trim() !== '') {
    nextHasAnswers = parseBool(fields.has_answers, Boolean(existing.has_answers)) ? 1 : 0;
  }

  let nextAcademicYear = existing.academic_year;
  if (fields.academic_year !== undefined && fields.academic_year !== null && String(fields.academic_year).trim() !== '') {
    const yr = Number(fields.academic_year);
    if (!Number.isInteger(yr)) return c.json({ detail: 'Invalid academic_year' }, 400);
    nextAcademicYear = yr;
  }

  const updated = await c.env.DB.prepare(
    `UPDATE archives
     SET name = ?, professor = ?, archive_type = ?, has_answers = ?, academic_year = ?, updated_at = ?
     WHERE id = ?
     RETURNING *`
  )
    .bind(nextName, nextProfessor, nextType, nextHasAnswers, nextAcademicYear, nowIso(), archiveId)
    .first<ArchiveRow>();

  if (!updated) return c.json({ detail: 'Archive not found' }, 404);
  return c.json({
    ...updated,
    has_answers: Boolean(updated.has_answers),
  });
});

// DELETE /api/courses/:course_id/archives/:archive_id
courses.delete('/:course_id/archives/:archive_id', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  const archiveId = Number(c.req.param('archive_id'));
  if (!Number.isInteger(courseId) || !Number.isInteger(archiveId)) {
    return c.json({ detail: 'Invalid ID' }, 400);
  }

  const archive = await c.env.DB.prepare(
    'SELECT id, uploader_id FROM archives WHERE id = ? AND course_id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(archiveId, courseId)
    .first<{ id: number; uploader_id: number | null }>();
  if (!archive) return c.json({ detail: 'Archive not found' }, 404);

  const user = c.get('user');
  if (!user.is_admin && archive.uploader_id !== user.id) {
    return c.json({ detail: 'Not authorized to delete this archive' }, 403);
  }

  const now = nowIso();
  await c.env.DB.prepare('UPDATE archives SET deleted_at = ?, updated_at = ? WHERE id = ?')
    .bind(now, now, archiveId)
    .run();

  return c.json({ message: 'Archive deleted successfully' });
});

// Discussion endpoints (REST polling)
// GET /api/courses/:course_id/archives/:archive_id/discussion/messages
courses.get('/:course_id/archives/:archive_id/discussion/messages', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  const archiveId = Number(c.req.param('archive_id'));
  if (!Number.isInteger(courseId) || !Number.isInteger(archiveId)) {
    return c.json({ detail: 'Invalid ID' }, 400);
  }

  const archive = await c.env.DB.prepare(
    'SELECT id FROM archives WHERE id = ? AND course_id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(archiveId, courseId)
    .first();
  if (!archive) return c.json({ detail: 'Archive not found' }, 404);

  const rawLimit = Number(c.req.query('limit') ?? '50');
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 50;
  const beforeIdParam = c.req.query('before_id');
  const beforeId = beforeIdParam !== undefined && beforeIdParam !== '' ? Number(beforeIdParam) : null;

  let rows: D1Result<DiscussionMessageRow>;
  if (beforeId !== null && Number.isInteger(beforeId)) {
    rows = await c.env.DB.prepare(
      `SELECT m.id, m.archive_id, m.user_id, m.content, m.created_at,
              u.name AS user_name, u.nickname AS user_nickname
       FROM archive_discussion_messages m
       JOIN users u ON u.id = m.user_id
       WHERE m.archive_id = ? AND m.deleted_at IS NULL AND m.id < ?
       ORDER BY m.id DESC
       LIMIT ?`
    )
      .bind(archiveId, beforeId, limit)
      .all<DiscussionMessageRow>();
  } else {
    rows = await c.env.DB.prepare(
      `SELECT m.id, m.archive_id, m.user_id, m.content, m.created_at,
              u.name AS user_name, u.nickname AS user_nickname
       FROM archive_discussion_messages m
       JOIN users u ON u.id = m.user_id
       WHERE m.archive_id = ? AND m.deleted_at IS NULL
       ORDER BY m.id DESC
       LIMIT ?`
    )
      .bind(archiveId, limit)
      .all<DiscussionMessageRow>();
  }

  const list = (rows.results || []).reverse().map((r) => ({
    id: r.id,
    archive_id: r.archive_id,
    user_id: r.user_id,
    user_name: r.user_nickname?.trim() || r.user_name?.trim() || 'Unknown',
    content: r.content,
    created_at: r.created_at,
  }));

  return c.json(list);
});

// POST /api/courses/:course_id/archives/:archive_id/discussion/messages
courses.post('/:course_id/archives/:archive_id/discussion/messages', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  const archiveId = Number(c.req.param('archive_id'));
  if (!Number.isInteger(courseId) || !Number.isInteger(archiveId)) {
    return c.json({ detail: 'Invalid ID' }, 400);
  }

  const archive = await c.env.DB.prepare(
    'SELECT id FROM archives WHERE id = ? AND course_id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(archiveId, courseId)
    .first();
  if (!archive) return c.json({ detail: 'Archive not found' }, 404);

  let body: { content?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const content = (body.content || '').trim();
  if (!content) {
    return c.json({ detail: '訊息不可為空' }, 400);
  }
  if (content.length > 200) {
    return c.json({ detail: '訊息超出 200 字' }, 400);
  }

  const user = c.get('user');
  const discussionCfg = await getRateLimitConfig(c.env.DB, 'discussion');
  if (!(discussionCfg.admin_exempt && user.is_admin)) {
    const rate = await checkRateLimit(
      c.env.DB,
      `discussion:${user.id}`,
      discussionCfg.max_requests,
      discussionCfg.window_seconds,
      true
    );
    if (!rate.allowed) {
      c.header('Retry-After', String(rate.retryAfter));
      return c.json({ detail: '發送訊息過於頻繁，請稍後再試' }, 429);
    }
  }

  const now = nowIso();
  const inserted = await c.env.DB.prepare(
    `INSERT INTO archive_discussion_messages (archive_id, user_id, content, created_at)
     VALUES (?, ?, ?, ?)
     RETURNING id, archive_id, user_id, content, created_at`
  )
    .bind(archiveId, user.id, content, now)
    .first<{ id: number; archive_id: number; user_id: number; content: string; created_at: string }>();

  if (!inserted) return c.json({ detail: 'Failed to create message' }, 500);

  return c.json(
    {
      ...inserted,
      user_name: user.nickname?.trim() || user.name.trim(),
    },
    201
  );
});

// DELETE /api/courses/:course_id/archives/:archive_id/discussion/:message_id
courses.delete('/:course_id/archives/:archive_id/discussion/:message_id', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  const archiveId = Number(c.req.param('archive_id'));
  const messageId = Number(c.req.param('message_id'));
  if (!Number.isInteger(courseId) || !Number.isInteger(archiveId) || !Number.isInteger(messageId)) {
    return c.json({ detail: 'Invalid ID' }, 400);
  }

  const message = await c.env.DB.prepare(
    `SELECT m.id, m.user_id
     FROM archive_discussion_messages m
     JOIN archives a ON a.id = m.archive_id
     WHERE m.id = ? AND m.archive_id = ? AND a.course_id = ? AND m.deleted_at IS NULL AND a.deleted_at IS NULL
     LIMIT 1`
  )
    .bind(messageId, archiveId, courseId)
    .first<{ id: number; user_id: number }>();

  if (!message) return c.json({ detail: 'Message not found' }, 404);

  const user = c.get('user');
  if (!user.is_admin && message.user_id !== user.id) {
    return c.json({ detail: 'Not authorized to delete this message' }, 403);
  }

  await c.env.DB.prepare('UPDATE archive_discussion_messages SET deleted_at = ? WHERE id = ?')
    .bind(nowIso(), messageId)
    .run();

  return c.json({ success: true });
});

// Course-level message board endpoints
function serializeCourseMessage(
  row: CourseMessageRow,
  currentUserId: number
) {
  return {
    id: row.id,
    course_id: row.course_id,
    title: row.title || null,
    content: row.content,
    is_pinned: Boolean(row.is_pinned),
    user_name: row.user_nickname?.trim() || row.user_name?.trim() || 'Unknown',
    is_mine: row.user_id === currentUserId,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// GET /api/courses/:course_id/messages
courses.get('/:course_id/messages', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  if (!Number.isInteger(courseId)) return c.json({ detail: 'Invalid course ID' }, 400);

  const course = await c.env.DB.prepare(
    'SELECT id FROM courses WHERE id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(courseId)
    .first();
  if (!course) return c.json({ detail: 'Course not found' }, 404);

  const rows = await c.env.DB.prepare(
    `SELECT m.id, m.course_id, m.user_id, m.title, m.content, m.is_pinned,
            m.created_at, m.updated_at,
            u.name AS user_name, u.nickname AS user_nickname
     FROM course_messages m
     JOIN users u ON u.id = m.user_id
     WHERE m.course_id = ? AND m.deleted_at IS NULL
     ORDER BY m.is_pinned DESC, m.id DESC
     LIMIT 200`
  )
    .bind(courseId)
    .all<CourseMessageRow>();

  const user = c.get('user');
  return c.json((rows.results || []).map((row) => serializeCourseMessage(row, user.id)));
});

// POST /api/courses/:course_id/messages
courses.post('/:course_id/messages', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  if (!Number.isInteger(courseId)) return c.json({ detail: 'Invalid course ID' }, 400);

  const course = await c.env.DB.prepare(
    'SELECT id FROM courses WHERE id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(courseId)
    .first();
  if (!course) return c.json({ detail: 'Course not found' }, 404);

  let body: { title?: string | null; content?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (title.length > 80) {
    return c.json({ detail: '標題超出 80 字' }, 400);
  }
  if (!content) {
    return c.json({ detail: '留言內容不可為空' }, 400);
  }
  if (content.length > 5000) {
    return c.json({ detail: '留言內容超出 5000 字' }, 400);
  }

  const user = c.get('user');
  const msgCfg = await getRateLimitConfig(c.env.DB, 'course_message');
  if (!(msgCfg.admin_exempt && user.is_admin)) {
    const rate = await checkRateLimit(
      c.env.DB,
      `course_msg:${user.id}`,
      msgCfg.max_requests,
      msgCfg.window_seconds,
      true
    );
    if (!rate.allowed) {
      c.header('Retry-After', String(rate.retryAfter));
      return c.json({ detail: '發送留言過於頻繁，請稍後再試' }, 429);
    }
  }

  const now = nowIso();
  const inserted = await c.env.DB.prepare(
    `INSERT INTO course_messages (course_id, user_id, title, content, is_pinned, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)
     RETURNING id, course_id, user_id, title, content, is_pinned, created_at, updated_at, deleted_at`
  )
    .bind(courseId, user.id, title || null, content, now, now)
    .first<CourseMessageRow>();

  if (!inserted) return c.json({ detail: 'Failed to create course message' }, 500);

  return c.json(
    serializeCourseMessage(
      {
        ...inserted,
        user_name: user.name,
        user_nickname: user.nickname,
      },
      user.id
    ),
    201
  );
});

// PATCH /api/courses/:course_id/messages/:message_id
courses.patch('/:course_id/messages/:message_id', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  const messageId = Number(c.req.param('message_id'));
  if (!Number.isInteger(courseId) || !Number.isInteger(messageId)) {
    return c.json({ detail: 'Invalid ID' }, 400);
  }

  const existing = await c.env.DB.prepare(
    `SELECT m.*, u.name AS user_name, u.nickname AS user_nickname
     FROM course_messages m
     JOIN users u ON u.id = m.user_id
     JOIN courses c ON c.id = m.course_id
     WHERE m.id = ? AND m.course_id = ? AND m.deleted_at IS NULL AND c.deleted_at IS NULL
     LIMIT 1`
  )
    .bind(messageId, courseId)
    .first<CourseMessageRow>();

  if (!existing) return c.json({ detail: 'Message not found' }, 404);

  let body: { title?: string | null; content?: string; is_pinned?: boolean };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const user = c.get('user');
  const wantsContentEdit = body.title !== undefined || body.content !== undefined;
  const wantsPinChange = body.is_pinned !== undefined;

  if (wantsContentEdit && !user.is_admin && existing.user_id !== user.id) {
    return c.json({ detail: 'Not authorized to edit this message' }, 403);
  }
  if (wantsPinChange && !user.is_admin) {
    return c.json({ detail: 'Only admins can pin messages' }, 403);
  }

  const nextTitle =
    body.title !== undefined
      ? (typeof body.title === 'string' ? body.title.trim() : '') || null
      : existing.title;
  if (nextTitle && nextTitle.length > 80) {
    return c.json({ detail: '標題超出 80 字' }, 400);
  }

  const nextContent =
    body.content !== undefined
      ? typeof body.content === 'string'
        ? body.content.trim()
        : ''
      : existing.content;
  if (!nextContent) {
    return c.json({ detail: '留言內容不可為空' }, 400);
  }
  if (nextContent.length > 5000) {
    return c.json({ detail: '留言內容超出 5000 字' }, 400);
  }

  const nextPinned = wantsPinChange ? (body.is_pinned ? 1 : 0) : existing.is_pinned;
  const now = nowIso();

  const updated = await c.env.DB.prepare(
    `UPDATE course_messages
     SET title = ?, content = ?, is_pinned = ?, updated_at = ?
     WHERE id = ?
     RETURNING id, course_id, user_id, title, content, is_pinned, created_at, updated_at, deleted_at`
  )
    .bind(nextTitle, nextContent, nextPinned, now, messageId)
    .first<CourseMessageRow>();

  if (!updated) return c.json({ detail: 'Message not found' }, 404);

  return c.json(
    serializeCourseMessage(
      {
        ...updated,
        user_name: existing.user_name,
        user_nickname: existing.user_nickname,
      },
      user.id
    )
  );
});

// DELETE /api/courses/:course_id/messages/:message_id
courses.delete('/:course_id/messages/:message_id', async (c) => {
  const courseId = Number(c.req.param('course_id'));
  const messageId = Number(c.req.param('message_id'));
  if (!Number.isInteger(courseId) || !Number.isInteger(messageId)) {
    return c.json({ detail: 'Invalid ID' }, 400);
  }

  const existing = await c.env.DB.prepare(
    `SELECT m.id, m.user_id
     FROM course_messages m
     JOIN courses c ON c.id = m.course_id
     WHERE m.id = ? AND m.course_id = ? AND m.deleted_at IS NULL AND c.deleted_at IS NULL
     LIMIT 1`
  )
    .bind(messageId, courseId)
    .first<{ id: number; user_id: number }>();

  if (!existing) return c.json({ detail: 'Message not found' }, 404);

  const user = c.get('user');
  if (!user.is_admin && existing.user_id !== user.id) {
    return c.json({ detail: 'Not authorized to delete this message' }, 403);
  }

  const now = nowIso();
  await c.env.DB.prepare('UPDATE course_messages SET deleted_at = ?, updated_at = ? WHERE id = ?')
    .bind(now, now, messageId)
    .run();

  return c.json({ success: true });
});

export default courses;
