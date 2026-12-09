import { Hono } from 'hono';
import type { AppBindings } from '../types';

const misc = new Hono<AppBindings>();

misc.get('/meme', async (c) => {
  const row = await c.env.DB.prepare(
    'SELECT id, content, language FROM memes ORDER BY RANDOM() LIMIT 1'
  ).first<{ id: number; content: string; language: string }>();

  if (!row) {
    return c.json({ detail: 'No memes found' }, 404);
  }
  return c.json(row);
});

misc.get('/statistics', async (c) => {
  const nowSec = Math.floor(Date.now() / 1000);
  const fiveMinAgo = nowSec - 5 * 60;
  const startOfUtcDay = Math.floor(Date.UTC(
    new Date().getUTCFullYear(),
    new Date().getUTCMonth(),
    new Date().getUTCDate()
  ) / 1000);

  const [usersRow, archivesRow, coursesRow, downloadsRow, onlineRow, activeTodayRow] =
    await Promise.all([
      c.env.DB.prepare('SELECT COUNT(*) as cnt FROM users WHERE deleted_at IS NULL').first<{ cnt: number }>(),
      c.env.DB.prepare('SELECT COUNT(*) as cnt FROM archives WHERE deleted_at IS NULL').first<{ cnt: number }>(),
      c.env.DB.prepare(
        `SELECT COUNT(DISTINCT c.id) as cnt
         FROM courses c
         JOIN archives a ON a.course_id = c.id
         WHERE c.deleted_at IS NULL AND a.deleted_at IS NULL`
      ).first<{ cnt: number }>(),
      c.env.DB.prepare('SELECT COALESCE(SUM(download_count), 0) as total FROM archives').first<{ total: number }>(),
      c.env.DB.prepare('SELECT COUNT(*) as cnt FROM user_activity WHERE last_seen_at >= ?')
        .bind(fiveMinAgo)
        .first<{ cnt: number }>()
        .catch(() => ({ cnt: 0 })),
      c.env.DB.prepare('SELECT COUNT(*) as cnt FROM user_activity WHERE last_seen_at >= ?')
        .bind(startOfUtcDay)
        .first<{ cnt: number }>()
        .catch(() => ({ cnt: 0 })),
    ]);

  return c.json({
    success: true,
    data: {
      totalUsers: usersRow?.cnt ?? 0,
      totalDownloads: downloadsRow?.total ?? 0,
      onlineUsers: onlineRow?.cnt ?? 0,
      totalArchives: archivesRow?.cnt ?? 0,
      totalCourses: coursesRow?.cnt ?? 0,
      activeToday: activeTodayRow?.cnt ?? 0,
    },
  });
});

export default misc;
