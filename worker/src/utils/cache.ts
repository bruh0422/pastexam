import type { ArchiveTypeRow, CourseCategoryRow, NotificationRow } from '../types';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CONFIG_TTL_MS = 60_000; // 60s for read-mostly config tables
const NOTIFICATIONS_TTL_MS = 30_000; // 30s for active announcements
const MEMES_TTL_MS = 600_000; // 10m for static memes table
const ACTIVITY_THROTTLE_SEC = 60; // at most 1 user_activity write per user per 60s
const MAX_ACTIVITY_ENTRIES = 2000;

export interface MemeRow {
  id: number;
  content: string;
  language: string;
}

export interface RateLimitSettingRow {
  key: string;
  label: string;
  description: string;
  max_requests: number;
  window_seconds: number;
  admin_exempt: number;
  updated_at: string;
}

let courseCategoriesCache: CacheEntry<{ rows: CourseCategoryRow[]; keySet: Set<string> }> | null = null;
let archiveTypesCache: CacheEntry<{ rows: ArchiveTypeRow[]; keySet: Set<string> }> | null = null;
let rateLimitRowsCache: CacheEntry<Map<string, RateLimitSettingRow>> | null = null;
let activeNotificationsCache: CacheEntry<NotificationRow[]> | null = null;
let memesCache: CacheEntry<MemeRow[]> | null = null;
let defaultAdminEnsured = false;
const lastActivityWriteSec = new Map<number, number>();

export function clearAllWorkerCaches(): void {
  courseCategoriesCache = null;
  archiveTypesCache = null;
  rateLimitRowsCache = null;
  activeNotificationsCache = null;
  memesCache = null;
  defaultAdminEnsured = false;
  lastActivityWriteSec.clear();
}

export function isDefaultAdminEnsured(): boolean {
  return defaultAdminEnsured;
}

export function markDefaultAdminEnsured(): void {
  defaultAdminEnsured = true;
}

export function shouldTrackUserActivity(userId: number, nowSec: number): boolean {
  const prev = lastActivityWriteSec.get(userId);
  if (prev !== undefined && nowSec - prev < ACTIVITY_THROTTLE_SEC) {
    return false;
  }
  if (lastActivityWriteSec.size >= MAX_ACTIVITY_ENTRIES) {
    lastActivityWriteSec.clear();
  }
  lastActivityWriteSec.set(userId, nowSec);
  return true;
}

async function loadCourseCategories(db: D1Database) {
  const now = Date.now();
  if (courseCategoriesCache && courseCategoriesCache.expiresAt > now) {
    return courseCategoriesCache.value;
  }
  const result = await db
    .prepare(
      'SELECT key, name, tag, icon, severity, sort_order FROM course_categories ORDER BY sort_order ASC, key ASC'
    )
    .all<CourseCategoryRow>();
  const rows = result.results || [];
  const value = { rows, keySet: new Set(rows.map((r) => r.key)) };
  courseCategoriesCache = { value, expiresAt: now + CONFIG_TTL_MS };
  return value;
}

export async function getCachedCourseCategories(db: D1Database): Promise<CourseCategoryRow[]> {
  return (await loadCourseCategories(db)).rows;
}

export async function hasCachedCourseCategory(db: D1Database, key: string): Promise<boolean> {
  return (await loadCourseCategories(db)).keySet.has(key);
}

export function invalidateCourseCategoriesCache(): void {
  courseCategoriesCache = null;
}

async function loadArchiveTypes(db: D1Database) {
  const now = Date.now();
  if (archiveTypesCache && archiveTypesCache.expiresAt > now) {
    return archiveTypesCache.value;
  }
  const result = await db
    .prepare(
      'SELECT key, name, severity, sort_order FROM archive_types ORDER BY sort_order ASC, key ASC'
    )
    .all<ArchiveTypeRow>();
  const rows = result.results || [];
  const value = { rows, keySet: new Set(rows.map((r) => r.key)) };
  archiveTypesCache = { value, expiresAt: now + CONFIG_TTL_MS };
  return value;
}

export async function getCachedArchiveTypes(db: D1Database): Promise<ArchiveTypeRow[]> {
  return (await loadArchiveTypes(db)).rows;
}

export async function hasCachedArchiveType(db: D1Database, key: string): Promise<boolean> {
  return (await loadArchiveTypes(db)).keySet.has(key);
}

export function invalidateArchiveTypesCache(): void {
  archiveTypesCache = null;
}

export async function getCachedRateLimitRows(
  db: D1Database
): Promise<Map<string, RateLimitSettingRow>> {
  const now = Date.now();
  if (rateLimitRowsCache && rateLimitRowsCache.expiresAt > now) {
    return rateLimitRowsCache.value;
  }
  const result = await db
    .prepare(
      'SELECT key, label, description, max_requests, window_seconds, admin_exempt, updated_at FROM rate_limit_settings'
    )
    .all<RateLimitSettingRow>();
  const map = new Map<string, RateLimitSettingRow>();
  for (const row of result.results || []) {
    map.set(row.key, row);
  }
  rateLimitRowsCache = { value: map, expiresAt: now + CONFIG_TTL_MS };
  return map;
}

export function invalidateRateLimitCache(): void {
  rateLimitRowsCache = null;
}

export async function getCachedActiveNotificationRows(db: D1Database): Promise<NotificationRow[]> {
  const now = Date.now();
  if (activeNotificationsCache && activeNotificationsCache.expiresAt > now) {
    return activeNotificationsCache.value;
  }
  const result = await db
    .prepare(
      `SELECT * FROM notifications
       WHERE deleted_at IS NULL AND is_active = 1
       ORDER BY updated_at DESC`
    )
    .all<NotificationRow>();
  const rows = result.results || [];
  activeNotificationsCache = { value: rows, expiresAt: now + NOTIFICATIONS_TTL_MS };
  return rows;
}

export function invalidateNotificationsCache(): void {
  activeNotificationsCache = null;
}

export async function getCachedMemes(db: D1Database): Promise<MemeRow[]> {
  const now = Date.now();
  if (memesCache && memesCache.expiresAt > now) {
    return memesCache.value;
  }
  const result = await db
    .prepare('SELECT id, content, language FROM memes')
    .all<MemeRow>();
  const rows = result.results || [];
  memesCache = { value: rows, expiresAt: now + MEMES_TTL_MS };
  return rows;
}
