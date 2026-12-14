import type { MiddlewareHandler } from 'hono';
import type { AppBindings, Env, UserRow } from '../types';
import { isDefaultAdminEnsured, markDefaultAdminEnsured } from '../utils/cache';
import { hashPassword, sha256Hex, verifyJwt } from '../utils/crypto';
import { trackUserActivity } from '../utils/helpers';

export async function ensureDefaultAdmin(env: Env): Promise<void> {
  if (isDefaultAdminEnsured()) return;

  const adminName = (env.DEFAULT_ADMIN_NAME || 'admin').trim();
  const adminEmail = (env.DEFAULT_ADMIN_EMAIL || 'admin@pastexam.local').trim().toLowerCase();
  const adminPassword = env.DEFAULT_ADMIN_PASSWORD;
  if (!adminPassword) return;

  const existing = await env.DB.prepare(
    'SELECT id FROM users WHERE name = ? OR email = ? LIMIT 1'
  )
    .bind(adminName, adminEmail)
    .first<{ id: number }>();

  if (existing) {
    markDefaultAdminEnsured();
    return;
  }

  const passwordHash = await hashPassword(adminPassword);
  await env.DB.prepare(
    `INSERT INTO users (email, name, nickname, is_admin, password_hash, is_local)
     VALUES (?, ?, ?, 1, ?, 1)`
  )
    .bind(adminEmail, adminName, adminName, passwordHash)
    .run();
  markDefaultAdminEnsured();
}

export const requireAuth: MiddlewareHandler<AppBindings> = async (c, next) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ detail: 'Not authenticated' }, 401);
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return c.json({ detail: 'Not authenticated' }, 401);
  }

  const secret = c.env.SECRET_KEY;
  if (!secret) {
    return c.json({ detail: 'Server configuration error' }, 500);
  }

  const payload = await verifyJwt(token, secret);
  if (!payload) {
    return c.json({ detail: 'Invalid or expired token' }, 401);
  }

  const tokenHash = await sha256Hex(token);
  const [revokedRes, userRes] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT token_hash FROM revoked_tokens WHERE token_hash = ? LIMIT 1').bind(
      tokenHash
    ),
    c.env.DB.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1').bind(
      payload.uid
    ),
  ]);

  if ((revokedRes.results?.length ?? 0) > 0) {
    return c.json({ detail: 'Token has been revoked' }, 401);
  }

  const user = (userRes.results?.[0] as UserRow | undefined) ?? null;
  if (!user) {
    return c.json({ detail: 'User not found or suspended' }, 401);
  }

  c.set('user', user);
  c.set('token', token);
  c.set('jwtPayload', payload);
  c.header('Cache-Control', 'private, no-store');

  const activityPromise = trackUserActivity(c.env.DB, user.id);
  try {
    c.executionCtx.waitUntil(activityPromise);
  } catch {
    await activityPromise;
  }
  await next();
};

export const requireAdmin: MiddlewareHandler<AppBindings> = async (c, next) => {
  const user = c.get('user');
  if (!user || !user.is_admin) {
    return c.json({ detail: 'Admin privileges required' }, 403);
  }
  await next();
};
