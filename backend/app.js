import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config } from './src/config.js';
import { load } from './src/db.js';
import { seed } from './src/seed.js';
import { HttpError } from './src/http.js';
import { attachSession } from './src/auth/session.js';

import authRoutes from './src/routes/auth.routes.js';
import usersRoutes from './src/routes/users.routes.js';
import orgsRoutes from './src/routes/orgs.routes.js';
import queueRoutes from './src/routes/queue.routes.js';
import appointmentsRoutes from './src/routes/appointments.routes.js';
import eventsRoutes from './src/routes/events.routes.js';
import notificationsRoutes from './src/routes/notifications.routes.js';
import analyticsRoutes from './src/routes/analytics.routes.js';
import qguideRoutes from './src/routes/qguide.routes.js';
import devRoutes from './src/routes/dev.routes.js';

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

// Admin console only — no caching of API responses.
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use(attachSession);

/** Public liveness probe — deliberately unauthenticated. */
app.get('/api/ping', (_req, res) => {
  res.json({ ok: true, service: 'qnot-admin-api', time: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api', usersRoutes);
app.use('/api', orgsRoutes);
app.use('/api', queueRoutes);
app.use('/api', appointmentsRoutes);
app.use('/api', eventsRoutes);
app.use('/api', notificationsRoutes);
app.use('/api', analyticsRoutes);
app.use('/api', qguideRoutes);
app.use('/api', devRoutes);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'No such API route' });
});

/* ------------------------------------------------------------ admin UI host
   Served from ../admin. frontend/ is intentionally never touched by this app. */
if (fs.existsSync(config.adminUiDir)) {
  app.use(express.static(config.adminUiDir, { extensions: ['html'] }));
  app.get('/', (_req, res) => res.sendFile(path.join(config.adminUiDir, 'index.html')));
} else {
  app.get('/', (_req, res) => {
    res.status(500).type('text/plain').send(`Admin UI folder not found at ${config.adminUiDir}`);
  });
}

// Error handler — keep the shape stable so the UI's apiRequest() can rely on it.
app.use((err, _req, res, _next) => {
  const status = err instanceof HttpError ? err.status : 500;
  if (status >= 500) console.error('[api]', err);
  res.status(status).json({
    error: status >= 500 ? 'Internal server error' : err.message,
    ...(err.details ? { details: err.details } : {}),
  });
});

const result = await seed();
load();
if (!result.skipped) {
  console.log(`Seeded demo data into ${result.file}`);
  console.log(`Sign in with root@qnot.io / amina@qnot.io  ·  password: ${result.password}`);
}

app.listen(config.port, () => {
  console.log(`\nQ-NOT admin API + console  →  http://localhost:${config.port}`);
  console.log(`Data file: ${config.dataFile}`);
  if (!config.secret) console.log('ADMIN_SECRET not set — sessions reset on restart.');
});

export default app;
