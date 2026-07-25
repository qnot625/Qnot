import { Router } from 'express';
import { buildDataset } from '../seed.js';
import { replaceAll, db } from '../db.js';
import { wrap, forbidden } from '../http.js';
import { requireAuth } from '../auth/session.js';
import { requireRole } from '../auth/roles.js';

/**
 * Development-only helpers. Mounted only when ALLOW_DEV_ROUTES !== 'false',
 * and every route additionally requires the superadmin role.
 *
 * Why this exists: `npm run seed` rewrites db.json, but a running server holds
 * the dataset in memory and would overwrite the fresh file on its next write.
 * Reseeding in-process keeps disk and memory in step, which makes the smoke
 * suite repeatable without a restart.
 */
const router = Router();

const ENABLED = process.env.ALLOW_DEV_ROUTES !== 'false';

router.use(requireAuth, requireRole('superadmin'), (_req, _res, next) => {
  if (!ENABLED) return next(forbidden('Dev routes are disabled (ALLOW_DEV_ROUTES=false)'));
  next();
});

/** POST /api/dev/reseed — restores the deterministic demo dataset in place. */
router.post('/dev/reseed', wrap(async (_req, res) => {
  const { dataset, password } = buildDataset();
  await replaceAll(dataset);
  const data = db();
  res.json({
    ok: true,
    reseededAt: new Date().toISOString(),
    password,
    counts: {
      organizations: data.organizations.length,
      users: data.users.length,
      branches: data.branches.length,
      appointments: data.appointments.length,
      queueTickets: data.queueTickets.length,
      roleRequests: data.roleRequests.length,
      auditLog: data.auditLog.length,
    },
    note: 'All sessions were cleared — sign in again.',
  });
}));

export default router;
export { ENABLED as DEV_ROUTES_ENABLED };
