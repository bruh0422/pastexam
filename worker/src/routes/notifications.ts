import { Hono } from 'hono';
import type { AppBindings, NotificationRow } from '../types';
import { requireAdmin, requireAuth } from '../middleware/auth';
import {
  getCachedActiveNotificationRows,
  invalidateNotificationsCache,
} from '../utils/cache';
import { formatNotificationRead, isNotificationSeverity, nowIso } from '../utils/helpers';

const notifications = new Hono<AppBindings>();

async function getActiveNotifications(db: D1Database) {
  const now = nowIso();
  const rows = await getCachedActiveNotificationRows(db);
  return rows
    .filter(
      (row) =>
        (row.starts_at === null || row.starts_at <= now) &&
        (row.ends_at === null || row.ends_at >= now)
    )
    .map(formatNotificationRead);
}

notifications.get('/active', async (c) => {
  c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
  return c.json(await getActiveNotifications(c.env.DB));
});

notifications.get('/', async (c) => {
  c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
  return c.json(await getActiveNotifications(c.env.DB));
});

notifications.get('/admin/notifications', requireAuth, requireAdmin, async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT * FROM notifications WHERE deleted_at IS NULL ORDER BY updated_at DESC'
  ).all<NotificationRow>();
  return c.json((rows.results || []).map(formatNotificationRead));
});

notifications.post('/admin/notifications', requireAuth, requireAdmin, async (c) => {
  let body: {
    title?: string;
    body?: string;
    severity?: string;
    is_active?: boolean;
    starts_at?: string | null;
    ends_at?: string | null;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const title = (body.title || '').trim();
  const content = (body.body || '').trim();
  if (!title || !content) {
    return c.json({ detail: 'Title and body are required' }, 400);
  }

  const severity = body.severity ?? 'info';
  if (!isNotificationSeverity(severity)) {
    return c.json({ detail: 'Invalid severity' }, 400);
  }

  const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : 1;
  const startsAt = body.starts_at ?? null;
  const endsAt = body.ends_at ?? null;
  const now = nowIso();

  const created = await c.env.DB.prepare(
    `INSERT INTO notifications (title, body, severity, is_active, starts_at, ends_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING *`
  )
    .bind(title, content, severity, isActive, startsAt, endsAt, now, now)
    .first<NotificationRow>();

  if (!created) return c.json({ detail: 'Failed to create notification' }, 500);
  invalidateNotificationsCache();
  return c.json(formatNotificationRead(created), 201);
});

notifications.put('/admin/notifications/:notification_id', requireAuth, requireAdmin, async (c) => {
  const id = Number(c.req.param('notification_id'));
  if (!Number.isInteger(id)) return c.json({ detail: 'Invalid notification ID' }, 400);

  const existing = await c.env.DB.prepare(
    'SELECT * FROM notifications WHERE id = ? AND deleted_at IS NULL LIMIT 1'
  )
    .bind(id)
    .first<NotificationRow>();
  if (!existing) return c.json({ detail: 'Notification not found' }, 404);

  let body: {
    title?: string;
    body?: string;
    severity?: string;
    is_active?: boolean;
    starts_at?: string | null;
    ends_at?: string | null;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const nextTitle = body.title !== undefined ? body.title.trim() : existing.title;
  const nextBody = body.body !== undefined ? body.body.trim() : existing.body;
  if (!nextTitle || !nextBody) {
    return c.json({ detail: 'Title and body cannot be empty' }, 400);
  }

  const nextSeverity = body.severity !== undefined ? body.severity : existing.severity;
  if (!isNotificationSeverity(nextSeverity)) {
    return c.json({ detail: 'Invalid severity' }, 400);
  }

  const nextIsActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;
  const nextStartsAt = body.starts_at !== undefined ? body.starts_at : existing.starts_at;
  const nextEndsAt = body.ends_at !== undefined ? body.ends_at : existing.ends_at;

  const updated = await c.env.DB.prepare(
    `UPDATE notifications
     SET title = ?, body = ?, severity = ?, is_active = ?, starts_at = ?, ends_at = ?, updated_at = ?
     WHERE id = ?
     RETURNING *`
  )
    .bind(nextTitle, nextBody, nextSeverity, nextIsActive, nextStartsAt, nextEndsAt, nowIso(), id)
    .first<NotificationRow>();

  invalidateNotificationsCache();
  return c.json(formatNotificationRead(updated ?? existing));
});

notifications.delete('/admin/notifications/:notification_id', requireAuth, requireAdmin, async (c) => {
  const id = Number(c.req.param('notification_id'));
  if (!Number.isInteger(id)) return c.json({ detail: 'Invalid notification ID' }, 400);

  const now = nowIso();
  const deleted = await c.env.DB.prepare(
    'UPDATE notifications SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL RETURNING id'
  )
    .bind(now, now, id)
    .first<{ id: number }>();
  if (!deleted) return c.json({ detail: 'Notification not found' }, 404);

  invalidateNotificationsCache();
  return c.body(null, 204);
});

export default notifications;
