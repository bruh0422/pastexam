import { Hono, type Context } from 'hono';
import type { AppBindings } from '../types';
import { verifyR2Signature } from '../utils/crypto';

const r2 = new Hono<AppBindings>();

const R2_CACHE_CONTROL = 'private, max-age=1800, immutable';

async function parseAndVerifyR2Request(
  c: Context<AppBindings>
): Promise<{ objectKey: string } | Response> {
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

  return { objectKey };
}

function buildBaseHeaders(contentType: string, httpEtag?: string): Headers {
  const headers = new Headers();
  headers.set('Content-Type', contentType);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Disposition', contentType === 'application/pdf' ? 'inline' : 'attachment');
  headers.set('Cache-Control', R2_CACHE_CONTROL);
  headers.set('X-Content-Type-Options', 'nosniff');
  if (httpEtag) {
    headers.set('ETag', httpEtag);
  }
  return headers;
}

r2.on('HEAD', '/*', async (c) => {
  const verified = await parseAndVerifyR2Request(c);
  if (verified instanceof Response) return verified;

  const object = await c.env.BUCKET.head(verified.objectKey);
  if (!object) {
    return new Response(null, { status: 404 });
  }

  const contentType = object.httpMetadata?.contentType || 'application/pdf';
  const headers = buildBaseHeaders(contentType, object.httpEtag);
  headers.set('Content-Length', String(object.size));
  return new Response(null, { status: 200, headers });
});

r2.get('/*', async (c) => {
  const verified = await parseAndVerifyR2Request(c);
  if (verified instanceof Response) return verified;

  const rangeHeader = c.req.header('range');
  const ifNoneMatch = c.req.header('if-none-match');

  if (!rangeHeader && ifNoneMatch) {
    const headObj = await c.env.BUCKET.head(verified.objectKey);
    if (!headObj) {
      return c.json({ detail: 'File not found' }, 404);
    }
    if (headObj.httpEtag && ifNoneMatch === headObj.httpEtag) {
      const headers = new Headers();
      headers.set('ETag', headObj.httpEtag);
      headers.set('Cache-Control', R2_CACHE_CONTROL);
      return new Response(null, { status: 304, headers });
    }
  }

  const object = rangeHeader
    ? await c.env.BUCKET.get(verified.objectKey, { range: c.req.raw.headers })
    : await c.env.BUCKET.get(verified.objectKey);

  if (!object) {
    return c.json({ detail: 'File not found' }, 404);
  }

  const contentType = object.httpMetadata?.contentType || 'application/pdf';
  const headers = buildBaseHeaders(contentType, object.httpEtag);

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
