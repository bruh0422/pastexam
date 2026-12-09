import { Hono } from 'hono';
import type { AppBindings, UserRow } from '../types';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { hashPassword } from '../utils/crypto';
import { formatUserRead, normalizeName, nowIso, parseBool } from '../utils/helpers';

const users = new Hono<AppBindings>();

users.use('*', requireAuth);

users.get('/me', async (c) => {
  const user = c.get('user');
  return c.json(formatUserRead(user));
});

users.patch('/me/nickname', async (c) => {
  let body: { nickname?: string | null };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const user = c.get('user');
  const raw = typeof body.nickname === 'string' ? body.nickname.trim() : '';
  if (raw.length > 15) {
    return c.json({ detail: '暱稱超出 15 字' }, 400);
  }

  const nextNickname = raw.length > 0 ? raw : user.name;
  const updated = await c.env.DB.prepare(
    'UPDATE users SET nickname = ? WHERE id = ? RETURNING *'
  )
    .bind(nextNickname, user.id)
    .first<UserRow>();

  return c.json(formatUserRead(updated ?? { ...user, nickname: nextNickname }));
});

const ALLOWED_SORT_COLUMNS = new Set(['name', 'email', 'is_admin', 'is_local', 'last_login']);

users.get('/admin/users', requireAdmin, async (c) => {
  const rawPage = Number(c.req.query('page') ?? '1');
  const rawPageSize = Number(c.req.query('page_size') ?? '10');
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
  const pageSize = Number.isFinite(rawPageSize)
    ? Math.min(100, Math.max(1, Math.floor(rawPageSize)))
    : 10;

  const search = (c.req.query('search') || '').trim();
  const isAdminParam = c.req.query('is_admin');
  const status = (c.req.query('status') || 'active').trim().toLowerCase();
  const sortParam = (c.req.query('sort') || '-is_admin,name').trim();

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (status === 'active') {
    whereClauses.push('deleted_at IS NULL');
  } else if (status === 'suspended') {
    whereClauses.push('deleted_at IS NOT NULL');
  }

  if (search) {
    whereClauses.push('(lower(name) LIKE ? OR lower(email) LIKE ?)');
    const like = `%${search.toLowerCase()}%`;
    params.push(like, like);
  }

  if (isAdminParam !== undefined && isAdminParam !== '') {
    whereClauses.push('is_admin = ?');
    params.push(parseBool(isAdminParam) ? 1 : 0);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const orderParts: string[] = [];
  for (const part of sortParam.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const desc = trimmed.startsWith('-');
    const col = desc ? trimmed.slice(1) : trimmed;
    if (ALLOWED_SORT_COLUMNS.has(col)) {
      orderParts.push(`${col} ${desc ? 'DESC' : 'ASC'}`);
    }
  }
  orderParts.push('id ASC');
  const orderSql = `ORDER BY ${orderParts.join(', ')}`;

  const countRow = await c.env.DB.prepare(`SELECT COUNT(*) as total FROM users ${whereSql}`)
    .bind(...params)
    .first<{ total: number }>();

  const offset = (page - 1) * pageSize;
  const rows = await c.env.DB.prepare(
    `SELECT * FROM users ${whereSql} ${orderSql} LIMIT ? OFFSET ?`
  )
    .bind(...params, pageSize, offset)
    .all<UserRow>();

  return c.json({
    items: (rows.results || []).map(formatUserRead),
    total: countRow?.total ?? 0,
    page,
    page_size: pageSize,
  });
});

users.post('/admin/users', requireAdmin, async (c) => {
  let body: { name?: string; email?: string; password?: string; is_admin?: boolean };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const name = normalizeName(body.name);
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';

  if (!name || !email || !password) {
    return c.json({ detail: 'name, email, and password are required' }, 400);
  }

  const dup = await c.env.DB.prepare(
    'SELECT id FROM users WHERE lower(email) = ? OR name = ? LIMIT 1'
  )
    .bind(email, name)
    .first();
  if (dup) {
    return c.json({ detail: 'User with this email or name already exists' }, 400);
  }

  const passwordHash = await hashPassword(password);
  const isAdmin = body.is_admin ? 1 : 0;

  const created = await c.env.DB.prepare(
    `INSERT INTO users (email, name, nickname, is_admin, password_hash, is_local)
     VALUES (?, ?, ?, ?, ?, 1)
     RETURNING *`
  )
    .bind(email, name, name, isAdmin, passwordHash)
    .first<UserRow>();

  if (!created) return c.json({ detail: 'Failed to create user' }, 500);
  return c.json(formatUserRead(created));
});

users.put('/admin/users/:user_id', requireAdmin, async (c) => {
  const userId = Number(c.req.param('user_id'));
  if (!Number.isInteger(userId)) return c.json({ detail: 'Invalid user ID' }, 400);

  const existing = await c.env.DB.prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
    .bind(userId)
    .first<UserRow>();
  if (!existing) return c.json({ detail: 'User not found' }, 404);

  let body: { name?: string; email?: string; password?: string; is_admin?: boolean };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const nextName = body.name !== undefined ? normalizeName(body.name) : existing.name;
  const nextEmail = body.email !== undefined ? body.email.trim().toLowerCase() : existing.email;
  if (!nextName || !nextEmail) {
    return c.json({ detail: 'Name and email cannot be empty' }, 400);
  }

  const dup = await c.env.DB.prepare(
    'SELECT id FROM users WHERE (lower(email) = ? OR name = ?) AND id != ? LIMIT 1'
  )
    .bind(nextEmail, nextName, userId)
    .first();
  if (dup) {
    return c.json({ detail: 'Email or name already in use' }, 400);
  }

  const nextPasswordHash =
    body.password && body.password.length > 0
      ? await hashPassword(body.password)
      : existing.password_hash;
  const nextIsAdmin =
    body.is_admin !== undefined ? (body.is_admin ? 1 : 0) : existing.is_admin;

  const updated = await c.env.DB.prepare(
    `UPDATE users
     SET name = ?, email = ?, password_hash = ?, is_admin = ?
     WHERE id = ?
     RETURNING *`
  )
    .bind(nextName, nextEmail, nextPasswordHash, nextIsAdmin, userId)
    .first<UserRow>();

  return c.json(formatUserRead(updated ?? existing));
});

users.delete('/admin/users/:user_id', requireAdmin, async (c) => {
  const userId = Number(c.req.param('user_id'));
  if (!Number.isInteger(userId)) return c.json({ detail: 'Invalid user ID' }, 400);

  const currentUser = c.get('user');
  if (currentUser.id === userId) {
    return c.json({ detail: 'Cannot suspend your own account' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE id = ? LIMIT 1')
    .bind(userId)
    .first();
  if (!existing) return c.json({ detail: 'User not found' }, 404);

  await c.env.DB.prepare('UPDATE users SET deleted_at = ?, is_admin = 0 WHERE id = ?')
    .bind(nowIso(), userId)
    .run();

  return c.json({ detail: 'User suspended successfully' });
});

users.post('/admin/users/:user_id/restore', requireAdmin, async (c) => {
  const userId = Number(c.req.param('user_id'));
  if (!Number.isInteger(userId)) return c.json({ detail: 'Invalid user ID' }, 400);

  const existing = await c.env.DB.prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
    .bind(userId)
    .first<UserRow>();
  if (!existing) return c.json({ detail: 'User not found' }, 404);

  const restored = await c.env.DB.prepare(
    'UPDATE users SET deleted_at = NULL, is_admin = 0 WHERE id = ? RETURNING *'
  )
    .bind(userId)
    .first<UserRow>();

  return c.json(formatUserRead(restored ?? { ...existing, deleted_at: null, is_admin: 0 }));
});

export default users;
