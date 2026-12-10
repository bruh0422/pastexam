import {
  ARCHIVE_TYPES,
  CATEGORY_SEVERITIES,
  COURSE_CATEGORIES,
  NOTIFICATION_SEVERITIES,
  type ArchiveType,
  type CategorySeverity,
  type CourseCategory,
  type NotificationRow,
  type NotificationSeverity,
  type UserRead,
  type UserRow,
} from '../types';

export function nowIso(): string {
  return new Date().toISOString();
}

export function normalizeName(value: string | null | undefined): string {
  if (!value) return '';
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

export function isCourseCategory(value: unknown): value is CourseCategory {
  return typeof value === 'string' && (COURSE_CATEGORIES as readonly string[]).includes(value);
}

export async function courseCategoryExists(db: D1Database, value: unknown): Promise<boolean> {
  if (typeof value !== 'string' || !value.trim()) return false;
  const row = await db
    .prepare('SELECT key FROM course_categories WHERE key = ? LIMIT 1')
    .bind(value.trim())
    .first<{ key: string }>();
  return Boolean(row);
}

export async function archiveTypeExists(db: D1Database, value: unknown): Promise<boolean> {
  if (typeof value !== 'string' || !value.trim()) return false;
  const row = await db
    .prepare('SELECT key FROM archive_types WHERE key = ? LIMIT 1')
    .bind(value.trim())
    .first<{ key: string }>();
  return Boolean(row);
}

export const SLUG_KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{0,39}$/;

export function generateKeyFromName(name: string, fallbackPrefix: string): string {
  const asciiSlug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const suffix = crypto.randomUUID().slice(0, 6);
  return asciiSlug ? `${asciiSlug}_${suffix}` : `${fallbackPrefix}_${suffix}`;
}

export function isCategorySeverity(value: unknown): value is CategorySeverity {
  return typeof value === 'string' && (CATEGORY_SEVERITIES as readonly string[]).includes(value);
}

export function getFileExtension(objectName: string | null | undefined): string {
  if (!objectName) return 'pdf';
  const lastDot = objectName.lastIndexOf('.');
  if (lastDot === -1 || lastDot === objectName.length - 1) return 'pdf';
  return objectName.slice(lastDot + 1).toLowerCase();
}

export function isArchiveType(value: unknown): value is ArchiveType {
  return typeof value === 'string' && (ARCHIVE_TYPES as readonly string[]).includes(value);
}

export function isNotificationSeverity(value: unknown): value is NotificationSeverity {
  return typeof value === 'string' && (NOTIFICATION_SEVERITIES as readonly string[]).includes(value);
}

export function parseBool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'true' || v === '1' || v === 'yes') return true;
    if (v === 'false' || v === '0' || v === 'no') return false;
  }
  return fallback;
}

export function formatUserRead(row: UserRow): UserRead {
  const nick = row.nickname?.trim();
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    nickname: nick && nick.length > 0 ? nick : row.name,
    is_admin: Boolean(row.is_admin),
    is_local: Boolean(row.is_local),
    last_login: row.last_login,
    suspended_at: row.deleted_at,
  };
}

export function formatNotificationRead(row: NotificationRow) {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    severity: row.severity,
    is_active: Boolean(row.is_active),
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function maskApiKey(key: string | null): string | null {
  if (!key) return null;
  return `****${key.slice(-4)}`;
}

export async function checkRateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowSec: number,
  increment = true
): Promise<{ allowed: boolean; retryAfter: number }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const existing = await db
    .prepare('SELECT count, reset_at FROM rate_limits WHERE key = ?')
    .bind(key)
    .first<{ count: number; reset_at: number }>();

  if (!existing || existing.reset_at <= nowSec) {
    if (increment) {
      await db
        .prepare(
          'INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at'
        )
        .bind(key, nowSec + windowSec)
        .run();
    }
    return { allowed: true, retryAfter: 0 };
  }

  if (existing.count >= limit) {
    return { allowed: false, retryAfter: Math.max(1, existing.reset_at - nowSec) };
  }

  if (increment) {
    await db
      .prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?')
      .bind(key)
      .run();
  }

  return { allowed: true, retryAfter: 0 };
}

export async function clearRateLimit(db: D1Database, key: string): Promise<void> {
  await db.prepare('DELETE FROM rate_limits WHERE key = ?').bind(key).run();
}

export type RateLimitSettingKey = 'upload' | 'login' | 'discussion' | 'course_message';

export interface RateLimitSetting {
  key: RateLimitSettingKey;
  label: string;
  description: string;
  max_requests: number;
  window_seconds: number;
  admin_exempt: boolean;
  updated_at?: string;
}

export const RATE_LIMIT_SETTING_KEYS: RateLimitSettingKey[] = [
  'upload',
  'login',
  'discussion',
  'course_message',
];

export const DEFAULT_RATE_LIMIT_SETTINGS: Record<RateLimitSettingKey, RateLimitSetting> = {
  upload: {
    key: 'upload',
    label: '上傳考古題',
    description: '一般使用者上傳考古題檔案的頻率上限',
    max_requests: 30,
    window_seconds: 3600,
    admin_exempt: true,
  },
  login: {
    key: 'login',
    label: '帳密登入失敗',
    description: '帳號密碼登入連續失敗的鎖定上限',
    max_requests: 10,
    window_seconds: 900,
    admin_exempt: false,
  },
  discussion: {
    key: 'discussion',
    label: '考古題討論區留言',
    description: '使用者在考古題討論區發送訊息的頻率上限',
    max_requests: 10,
    window_seconds: 60,
    admin_exempt: false,
  },
  course_message: {
    key: 'course_message',
    label: '課程留言板發文',
    description: '使用者在課程留言板張貼留言的頻率上限',
    max_requests: 10,
    window_seconds: 60,
    admin_exempt: true,
  },
};

interface RateLimitSettingRow {
  key: RateLimitSettingKey;
  label: string;
  description: string;
  max_requests: number;
  window_seconds: number;
  admin_exempt: number;
  updated_at: string;
}

export async function getRateLimitConfig(
  db: D1Database,
  key: RateLimitSettingKey
): Promise<RateLimitSetting> {
  const fallback = DEFAULT_RATE_LIMIT_SETTINGS[key];
  try {
    const row = await db
      .prepare(
        'SELECT key, label, description, max_requests, window_seconds, admin_exempt, updated_at FROM rate_limit_settings WHERE key = ? LIMIT 1'
      )
      .bind(key)
      .first<RateLimitSettingRow>();
    if (!row) return fallback;
    return {
      key,
      label: row.label || fallback.label,
      description: row.description || fallback.description,
      max_requests: Number(row.max_requests) || fallback.max_requests,
      window_seconds: Number(row.window_seconds) || fallback.window_seconds,
      admin_exempt: key === 'login' ? false : Boolean(row.admin_exempt),
      updated_at: row.updated_at,
    };
  } catch {
    return fallback;
  }
}

export async function listRateLimitConfigs(db: D1Database): Promise<RateLimitSetting[]> {
  try {
    const rows = await db
      .prepare(
        'SELECT key, label, description, max_requests, window_seconds, admin_exempt, updated_at FROM rate_limit_settings'
      )
      .all<RateLimitSettingRow>();
    const map = new Map<string, RateLimitSettingRow>();
    for (const row of rows.results || []) {
      map.set(row.key, row);
    }
    return RATE_LIMIT_SETTING_KEYS.map((key) => {
      const fallback = DEFAULT_RATE_LIMIT_SETTINGS[key];
      const row = map.get(key);
      if (!row) return fallback;
      return {
        key,
        label: row.label || fallback.label,
        description: row.description || fallback.description,
        max_requests: Number(row.max_requests) || fallback.max_requests,
        window_seconds: Number(row.window_seconds) || fallback.window_seconds,
        admin_exempt: key === 'login' ? false : Boolean(row.admin_exempt),
        updated_at: row.updated_at,
      };
    });
  } catch {
    return RATE_LIMIT_SETTING_KEYS.map((key) => DEFAULT_RATE_LIMIT_SETTINGS[key]);
  }
}

export async function trackUserActivity(db: D1Database, userId: number): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  try {
    await db
      .prepare(
        'INSERT INTO user_activity (user_id, last_seen_at) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET last_seen_at = excluded.last_seen_at'
      )
      .bind(userId, nowSec)
      .run();
  } catch {
    // Non-critical telemetry; never fail request
  }
}
