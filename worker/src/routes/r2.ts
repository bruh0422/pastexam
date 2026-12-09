import { Hono } from 'hono';
import type { AppBindings } from '../types';
import { verifyR2Signature } from '../utils/crypto';

const r2 = new Hono<AppBindings>();

r2.get('/*', async (c) => {
  const path = c.req.path;
  const rawKey = path.startsWith('/r2/') ? path.slice(4) : path.replace(/^\/+/, '');
  let objectKey: string;
  try {
    objectKey = rawKey.split('/').map(decodeURIComponent).join('/');
  } catch {
    return c.json({ detail: 'Invalid object key' }, 400);
  }

  const exp = c.req.query('exp');
  const sig = c.req.query('sig');
  const valid = await verifyR2Signature(objectKey, exp, sig, c.env.SECRET_KEY);
  if (!valid) {
    return c.json({ detail: 'Invalid or expired signature' }, 403);
  }

  const rangeHeader = c.req.header('range');
  const object = rangeHeader
    ? await c.env.BUCKET.get(objectKey, { range: c.req.raw.headers })
    : await c.env.BUCKET.get(objectKey);

  if (!object) {
    return c.json({ detail: 'File not found' }, 404);
  }

  const contentType = object.httpMetadata?.contentType || 'application/pdf';
  const headers = new Headers();
  headers.set('Content-Type', contentType);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Disposition', contentType === 'application/pdf' ? 'inline' : 'attachment');
  headers.set('Cache-Control', 'private, max-age=1800');

  if (rangeHeader && object.range) {
    const r = object.range as { offset?: number; length?: number; suffix?: number };
    const total = object.size;
    let start = 0;
    let end = total - 1;
    if (typeof r.suffix === 'number') {
      start = Math.max(0, total - r.suffix);
      end = total - 1;
    } else {
      start = r.offset ?? 0;
      end = r.length !== undefined ? start + r.length - 1 : total - 1;
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${total}`);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(object.body, { status: 206, headers });
  }

  headers.set('Content-Length', String(object.size));
  return new Response(object.body, { status: 200, headers });
});

export default r2;
