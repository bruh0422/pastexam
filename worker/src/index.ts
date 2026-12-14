import { Hono } from 'hono';
import type { AppBindings } from './types';
import authRoutes from './routes/auth';
import coursesRoutes from './routes/courses';
import archivesRoutes from './routes/archives';
import usersRoutes from './routes/users';
import notificationsRoutes from './routes/notifications';
import miscRoutes from './routes/misc';
import aiExamRoutes from './routes/ai-exam';
import rateLimitsRoutes from './routes/rate-limits';
import r2Routes from './routes/r2';

const app = new Hono<AppBindings>();

app.onError((err, c) => {
  console.error('Worker error:', err);
  return c.json({ detail: 'Internal server error' }, 500);
});

// Health check
app.get('/api/health', (c) => {
  c.header('Cache-Control', 'no-store');
  return c.json({ status: 'ok' });
});

// API routes
app.route('/api/auth', authRoutes);
app.route('/api/courses', coursesRoutes);
app.route('/api/archives', archivesRoutes);
app.route('/api/users', usersRoutes);
app.route('/api/notifications', notificationsRoutes);
app.route('/api/ai-exam', aiExamRoutes);
app.route('/api/admin/rate-limits', rateLimitsRoutes);
app.route('/api', miscRoutes);

// Signed R2 file streaming route
app.route('/r2', r2Routes);

// Unknown API / R2 routes return 404 JSON
app.all('/api/*', (c) => c.json({ detail: 'Not found' }, 404));
app.all('/r2/*', (c) => c.json({ detail: 'Not found' }, 404));

// Fallback to Cloudflare Workers Static Assets (Vue SPA)
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ detail: 'Not found' }, 404);
});

export default app;
