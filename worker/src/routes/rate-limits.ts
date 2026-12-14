import { Hono } from 'hono';
import type { AppBindings } from '../types';
import { requireAdmin, requireAuth } from '../middleware/auth';
import { invalidateRateLimitCache } from '../utils/cache';
import {
  DEFAULT_RATE_LIMIT_SETTINGS,
  RATE_LIMIT_SETTING_KEYS,
  type RateLimitSettingKey,
  listRateLimitConfigs,
  nowIso,
} from '../utils/helpers';

const rateLimits = new Hono<AppBindings>();

rateLimits.use('*', requireAuth, requireAdmin);

rateLimits.get('/', async (c) => {
  return c.json(await listRateLimitConfigs(c.env.DB));
});

rateLimits.put('/:key', async (c) => {
  const key = c.req.param('key').trim() as RateLimitSettingKey;
  if (!RATE_LIMIT_SETTING_KEYS.includes(key)) {
    return c.json({ detail: 'Rate limit setting not found' }, 404);
  }

  let body: { max_requests?: number; window_seconds?: number; admin_exempt?: boolean };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const maxRequests = Number(body.max_requests);
  const windowSeconds = Number(body.window_seconds);

  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 10000) {
    return c.json({ detail: 'max_requests must be an integer between 1 and 10000' }, 400);
  }
  if (!Number.isInteger(windowSeconds) || windowSeconds < 10 || windowSeconds > 86400) {
    return c.json({ detail: 'window_seconds must be an integer between 10 and 86400' }, 400);
  }

  const defaults = DEFAULT_RATE_LIMIT_SETTINGS[key];
  const adminExempt =
    key === 'login'
      ? false
      : typeof body.admin_exempt === 'boolean'
        ? body.admin_exempt
        : defaults.admin_exempt;
  const updatedAt = nowIso();

  await c.env.DB.prepare(
    `INSERT INTO rate_limit_settings (key, label, description, max_requests, window_seconds, admin_exempt, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       max_requests = excluded.max_requests,
       window_seconds = excluded.window_seconds,
       admin_exempt = excluded.admin_exempt,
       updated_at = excluded.updated_at`
  )
    .bind(
      key,
      defaults.label,
      defaults.description,
      maxRequests,
      windowSeconds,
      adminExempt ? 1 : 0,
      updatedAt
    )
    .run();

  invalidateRateLimitCache();

  return c.json({
    key,
    label: defaults.label,
    description: defaults.description,
    max_requests: maxRequests,
    window_seconds: windowSeconds,
    admin_exempt: adminExempt,
    updated_at: updatedAt,
  });
});

rateLimits.post('/reset', async (c) => {
  const updatedAt = nowIso();
  await c.env.DB.batch(
    RATE_LIMIT_SETTING_KEYS.map((key) => {
      const defaults = DEFAULT_RATE_LIMIT_SETTINGS[key];
      return c.env.DB.prepare(
        `INSERT INTO rate_limit_settings (key, label, description, max_requests, window_seconds, admin_exempt, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           label = excluded.label,
           description = excluded.description,
           max_requests = excluded.max_requests,
           window_seconds = excluded.window_seconds,
           admin_exempt = excluded.admin_exempt,
           updated_at = excluded.updated_at`
      ).bind(
        key,
        defaults.label,
        defaults.description,
        defaults.max_requests,
        defaults.window_seconds,
        defaults.admin_exempt ? 1 : 0,
        updatedAt
      );
    })
  );

  invalidateRateLimitCache();
  return c.json(await listRateLimitConfigs(c.env.DB));
});

export default rateLimits;
