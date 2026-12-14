import { Hono, type Context } from 'hono';
import type { AppBindings, Env, UserRow } from '../types';
import { ensureDefaultAdmin, requireAuth } from '../middleware/auth';
import { sha256Hex, signJwt, verifyPassword } from '../utils/crypto';
import { verifyFirebaseIdToken } from '../utils/firebase';
import { checkRateLimit, getRateLimitConfig, nowIso } from '../utils/helpers';

const auth = new Hono<AppBindings>();

auth.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});

function getTokenTtlSec(env: Env): number {
  const mins = Number(env.ACCESS_TOKEN_EXPIRE_MINUTES || '10080');
  return (Number.isFinite(mins) && mins > 0 ? mins : 10080) * 60;
}

async function issueAppToken(user: UserRow, env: Env): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  return signJwt(
    {
      uid: user.id,
      email: user.email,
      name: user.name,
      is_admin: Boolean(user.is_admin),
      exp: nowSec + getTokenTtlSec(env),
    },
    env.SECRET_KEY
  );
}

async function generateUniqueUsername(db: D1Database, base: string): Promise<string> {
  const cleaned = base.replace(/\s+/g, ' ').trim() || 'user';
  const existing = await db
    .prepare('SELECT id FROM users WHERE name = ? LIMIT 1')
    .bind(cleaned)
    .first();
  if (!existing) return cleaned;

  for (let i = 0; i < 10; i++) {
    const candidate = `${cleaned}_${crypto.randomUUID().slice(0, 6)}`;
    const taken = await db
      .prepare('SELECT id FROM users WHERE name = ? LIMIT 1')
      .bind(candidate)
      .first();
    if (!taken) return candidate;
  }
  return `${cleaned}_${Date.now()}`;
}

async function handleGoogleLogin(c: Context<AppBindings>) {
  let body: { id_token?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ detail: 'Invalid JSON body' }, 400);
  }

  const idToken = body?.id_token?.trim();
  if (!idToken) {
    return c.json({ detail: 'Missing id_token' }, 400);
  }

  const projectId = (c.env.FIREBASE_PROJECT_ID || '').trim();
  if (!projectId) {
    return c.json({ detail: 'Firebase authentication is not configured' }, 500);
  }

  let claims;
  try {
    claims = await verifyFirebaseIdToken(idToken, projectId);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid Firebase token';
    return c.json({ detail: message }, 401);
  }

  const email = claims.email.trim().toLowerCase();
  const allowedDomainsRaw = (c.env.ALLOWED_EMAIL_DOMAINS || '').trim();
  if (allowedDomainsRaw) {
    const allowedDomains = allowedDomainsRaw
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);
    const domain = email.split('@')[1] || '';
    if (allowedDomains.length > 0 && !allowedDomains.includes(domain)) {
      return c.json({ detail: 'Email domain is not allowed' }, 403);
    }
  }

  let user = await c.env.DB.prepare(
    "SELECT * FROM users WHERE (oauth_provider = 'firebase' AND oauth_sub = ?) OR lower(email) = ? LIMIT 1"
  )
    .bind(claims.sub, email)
    .first<UserRow>();

  const now = nowIso();

  if (user) {
    if (user.deleted_at) {
      return c.json({ detail: 'Account is suspended' }, 403);
    }
    user = (await c.env.DB.prepare(
      `UPDATE users
       SET oauth_provider = COALESCE(oauth_provider, 'firebase'),
           oauth_sub = COALESCE(oauth_sub, ?),
           last_login = ?
       WHERE id = ?
       RETURNING *`
    )
      .bind(claims.sub, now, user.id)
      .first<UserRow>())!;
  } else {
    const countRow = await c.env.DB.prepare('SELECT COUNT(*) as cnt FROM users').first<{ cnt: number }>();
    const defaultAdminEmail = (c.env.DEFAULT_ADMIN_EMAIL || '').trim().toLowerCase();
    const isAdmin = (countRow?.cnt ?? 0) === 0 || (defaultAdminEmail !== '' && email === defaultAdminEmail) ? 1 : 0;

    const baseName = claims.name?.trim() || email.split('@')[0] || 'user';
    const uniqueName = await generateUniqueUsername(c.env.DB, baseName);

    const inserted = await c.env.DB.prepare(
      `INSERT INTO users (oauth_provider, oauth_sub, email, name, nickname, is_admin, is_local, last_login)
       VALUES ('firebase', ?, ?, ?, ?, ?, 0, ?)
       RETURNING *`
    )
      .bind(claims.sub, email, uniqueName, baseName.slice(0, 15), isAdmin, now)
      .first<UserRow>();

    if (!inserted) {
      return c.json({ detail: 'Failed to create user' }, 500);
    }
    user = inserted;
  }

  const accessToken = await issueAppToken(user, c.env);
  return c.json({ access_token: accessToken, token_type: 'bearer' });
}

auth.post('/google', handleGoogleLogin);
auth.post('/firebase', handleGoogleLogin);

auth.post('/login', async (c) => {
  await ensureDefaultAdmin(c.env);

  let username = '';
  let password = '';
  const contentType = c.req.header('content-type') || '';

  try {
    if (contentType.includes('application/json')) {
      const body = (await c.req.json()) as { username?: string; password?: string };
      username = (body.username || '').trim();
      password = body.password || '';
    } else {
      const form = await c.req.parseBody();
      username = String(form.username || '').trim();
      password = String(form.password || '');
    }
  } catch {
    return c.json({ detail: 'Invalid login payload' }, 400);
  }

  if (!username || !password) {
    return c.json({ detail: 'Invalid credentials' }, 401);
  }

  const loginCfg = await getRateLimitConfig(c.env.DB, 'login');
  const clientIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for') || 'unknown';
  const rateKey = `login:${clientIp}:${username.toLowerCase()}`;
  const preCheck = await checkRateLimit(
    c.env.DB,
    rateKey,
    loginCfg.max_requests,
    loginCfg.window_seconds,
    false
  );
  if (!preCheck.allowed) {
    c.header('Retry-After', String(preCheck.retryAfter));
    return c.json({ detail: 'Too many failed login attempts. Please try again later.' }, 429);
  }

  const user = await c.env.DB.prepare(
    'SELECT * FROM users WHERE (name = ? OR lower(email) = ?) AND is_local = 1 AND deleted_at IS NULL LIMIT 1'
  )
    .bind(username, username.toLowerCase())
    .first<UserRow>();

  const valid = user ? await verifyPassword(password, user.password_hash) : false;
  if (!user || !valid) {
    const failed = await checkRateLimit(
      c.env.DB,
      rateKey,
      loginCfg.max_requests,
      loginCfg.window_seconds,
      true
    );
    if (!failed.allowed) {
      c.header('Retry-After', String(failed.retryAfter));
      return c.json({ detail: 'Too many failed login attempts. Please try again later.' }, 429);
    }
    return c.json({ detail: 'Invalid credentials' }, 401);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM rate_limits WHERE key = ?').bind(rateKey),
    c.env.DB.prepare('UPDATE users SET last_login = ? WHERE id = ?').bind(nowIso(), user.id),
  ]);

  const accessToken = await issueAppToken(user, c.env);
  return c.json({ access_token: accessToken, token_type: 'bearer' });
});

auth.post('/logout', requireAuth, async (c) => {
  const user = c.get('user');
  const token = c.get('token');
  const payload = c.get('jwtPayload');
  const nowSec = Math.floor(Date.now() / 1000);
  const tokenHash = await sha256Hex(token);

  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE users SET last_logout = ? WHERE id = ?').bind(nowIso(), user.id),
    c.env.DB.prepare('INSERT OR REPLACE INTO revoked_tokens (token_hash, expires_at) VALUES (?, ?)').bind(
      tokenHash,
      payload.exp
    ),
    c.env.DB.prepare('DELETE FROM revoked_tokens WHERE expires_at <= ?').bind(nowSec),
  ]);

  return c.json({ message: 'Successfully logged out' });
});

export default auth;
