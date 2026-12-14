import { Hono } from 'hono';
import type { AppBindings } from '../types';
import { getCachedMemes } from '../utils/cache';

const misc = new Hono<AppBindings>();

misc.get('/meme', async (c) => {
  const memes = await getCachedMemes(c.env.DB);
  if (memes.length === 0) {
    return c.json({ detail: 'No memes found' }, 404);
  }
  const row = memes[Math.floor(Math.random() * memes.length)];
  c.header('Cache-Control', 'no-store');
  return c.json(row);
});

misc.get('/statistics', async (c) => {
  const nowSec = Math.floor(Date.now() / 1000);
  const fiveMinAgo = nowSec - 5 * 60;
  const nowDate = new Date(nowSec * 1000);
  const startOfUtcDay = Math.floor(
    Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()) / 1000
  );
  const activityFloor = Math.min(fiveMinAgo, startOfUtcDay);

  const [usersRes, archivesRes, coursesRes, activityRes] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT COUNT(*) as cnt FROM users WHERE deleted_at IS NULL'),
    c.env.DB.prepare(
      `SELECT
         COUNT(CASE WHEN deleted_at IS NULL THEN 1 END) as active_cnt,
         COALESCE(SUM(download_count), 0) as total_downloads
       FROM archives`
    ),
    c.env.DB.prepare(
      `SELECT COUNT(DISTINCT a.course_id) as cnt
       FROM archives a
       JOIN courses c ON c.id = a.course_id
       WHERE c.deleted_at IS NULL AND a.deleted_at IS NULL`
    ),
    c.env.DB.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END), 0) as online_cnt,
         COALESCE(SUM(CASE WHEN last_seen_at >= ? THEN 1 ELSE 0 END), 0) as active_today_cnt
       FROM user_activity
       WHERE last_seen_at >= ?`
    ).bind(fiveMinAgo, startOfUtcDay, activityFloor),
  ]);

  const usersRow = usersRes.results?.[0] as { cnt?: number } | undefined;
  const archivesRow = archivesRes.results?.[0] as
    | { active_cnt?: number; total_downloads?: number }
    | undefined;
  const coursesRow = coursesRes.results?.[0] as { cnt?: number } | undefined;
  const activityRow = activityRes.results?.[0] as
    | { online_cnt?: number; active_today_cnt?: number }
    | undefined;

  c.header('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
  return c.json({
    success: true,
    data: {
      totalUsers: usersRow?.cnt ?? 0,
      totalDownloads: archivesRow?.total_downloads ?? 0,
      onlineUsers: activityRow?.online_cnt ?? 0,
      totalArchives: archivesRow?.active_cnt ?? 0,
      totalCourses: coursesRow?.cnt ?? 0,
      activeToday: activityRow?.active_today_cnt ?? 0,
    },
  });
});

export default misc;
