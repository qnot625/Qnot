import os from 'node:os';
import fs from 'node:fs';
import { Router } from 'express';
import { db, byId } from '../db.js';
import { wrap, badRequest, toCsv } from '../http.js';
import { requireAuth } from '../auth/session.js';
import { requireCapability, scopeOrgId, isSuperadmin } from '../auth/roles.js';
import { queryAuditLog, auditActions, writeAuditLog } from '../audit.js';
import { config } from '../config.js';
import { TRANSPORT_CONFIGURED } from './notifications.routes.js';

const router = Router();
router.use(requireAuth);

const DAY = 86400000;
const startedAt = Date.now();

function rangeFrom(query) {
  const days = Math.max(1, Math.min(365, Number(query.days) || 30));
  return { days, since: new Date(Date.now() - days * DAY).toISOString(), sincePrev: new Date(Date.now() - 2 * days * DAY).toISOString() };
}

const pctChange = (current, previous) => {
  if (!previous) return current ? 100 : 0;
  return +(((current - previous) / previous) * 100).toFixed(1);
};

/* =========================================================== function 33
   renderKpiStrip(range) — the numbers the overview header shows
   ========================================================================= */
router.get('/analytics/kpis', requireCapability('analytics.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  const { days, since, sincePrev } = rangeFrom(req.query);
  const branchId = req.query.branchId || null;

  const inOrg = (row) => row.orgId === orgId && (!branchId || row.branchId === branchId);
  const appts = data.appointments.filter(inOrg);
  const current = appts.filter((a) => a.startsAt >= since);
  const previous = appts.filter((a) => a.startsAt >= sincePrev && a.startsAt < since);
  const tickets = data.queueTickets.filter(inOrg);

  const settled = (rows) => rows.filter((a) => ['completed', 'no_show', 'cancelled'].includes(a.status));
  const noShowRate = (rows) => {
    const s = settled(rows);
    return s.length ? +((s.filter((a) => a.status === 'no_show').length / s.length) * 100).toFixed(1) : 0;
  };
  const completionRate = (rows) => {
    const s = settled(rows);
    return s.length ? +((s.filter((a) => a.status === 'completed').length / s.length) * 100).toFixed(1) : 0;
  };

  const completedTickets = tickets.filter((t) => t.status === 'completed' && t.servedAt && t.joinedAt);
  const waits = completedTickets.map((t) => (new Date(t.servedAt) - new Date(t.joinedAt)) / 60000).filter((n) => n >= 0);
  const avgWait = waits.length ? +(waits.reduce((a, b) => a + b, 0) / waits.length).toFixed(1) : null;

  const activeUsers = data.users.filter((u) => u.orgId === orgId && u.status === 'active').length;
  const openTickets = tickets.filter((t) => ['waiting', 'called', 'serving'].includes(t.status));

  res.json({
    rangeDays: days,
    branchId,
    kpis: [
      {
        key: 'appointments', label: 'Appointments', value: current.length,
        deltaPct: pctChange(current.length, previous.length), format: 'number',
        hint: `vs previous ${days} days`,
      },
      {
        key: 'completion_rate', label: 'Completion rate', value: completionRate(current),
        deltaPct: pctChange(completionRate(current), completionRate(previous)), format: 'percent',
        hint: 'of settled appointments',
      },
      {
        key: 'no_show_rate', label: 'No-show rate', value: noShowRate(current),
        deltaPct: pctChange(noShowRate(current), noShowRate(previous)), format: 'percent',
        goodDirection: 'down', hint: 'lower is better',
      },
      {
        key: 'avg_wait', label: 'Avg wait', value: avgWait, format: 'minutes',
        deltaPct: null, hint: avgWait === null ? 'no completed tickets yet' : 'queue join to service start',
      },
      {
        key: 'in_queue_now', label: 'In queue now', value: openTickets.length, format: 'number',
        deltaPct: null, hint: `${openTickets.filter((t) => t.status === 'serving').length} being served`,
      },
      {
        key: 'active_users', label: 'Active team', value: activeUsers, format: 'number',
        deltaPct: null, hint: `${data.users.filter((u) => u.orgId === orgId && u.status === 'suspended').length} suspended`,
      },
    ],
  });
}));

/* =========================================================== function 34
   renderTrendChart(metric, range) — daily series, drawn as inline SVG client-side
   ========================================================================= */
const METRICS = {
  appointments: 'Appointments booked',
  completed: 'Appointments completed',
  no_shows: 'No-shows',
  cancellations: 'Cancellations',
  tickets: 'Queue tickets issued',
  avg_wait: 'Average wait (minutes)',
  deliveries: 'Notifications sent',
};

router.get('/analytics/trend', requireCapability('analytics.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  const metric = req.query.metric || 'appointments';
  if (!METRICS[metric]) throw badRequest(`metric must be one of: ${Object.keys(METRICS).join(', ')}`);
  const { days } = rangeFrom(req.query);
  const branchId = req.query.branchId || null;
  const inScope = (row) => row.orgId === orgId && (!branchId || row.branchId === branchId);

  // Pre-build the buckets so days with no activity render as zero, not a gap.
  const buckets = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    buckets.push({ date: new Date(Date.now() - i * DAY).toISOString().slice(0, 10), value: 0, _n: 0 });
  }
  const index = new Map(buckets.map((b) => [b.date, b]));
  const add = (dateIso, amount = 1) => {
    const bucket = index.get(String(dateIso).slice(0, 10));
    if (bucket) {
      bucket.value += amount;
      bucket._n += 1;
    }
  };

  if (metric === 'appointments') data.appointments.filter(inScope).forEach((a) => add(a.startsAt));
  if (metric === 'completed') data.appointments.filter(inScope).filter((a) => a.status === 'completed').forEach((a) => add(a.startsAt));
  if (metric === 'no_shows') data.appointments.filter(inScope).filter((a) => a.status === 'no_show').forEach((a) => add(a.startsAt));
  if (metric === 'cancellations') data.appointments.filter(inScope).filter((a) => a.status === 'cancelled').forEach((a) => add(a.startsAt));
  if (metric === 'tickets') data.queueTickets.filter(inScope).forEach((t) => add(t.joinedAt));
  if (metric === 'deliveries') data.deliveries.filter((d) => d.orgId === orgId).forEach((d) => add(d.createdAt));
  if (metric === 'avg_wait') {
    data.queueTickets.filter(inScope)
      .filter((t) => t.status === 'completed' && t.servedAt && t.joinedAt)
      .forEach((t) => add(t.joinedAt, (new Date(t.servedAt) - new Date(t.joinedAt)) / 60000));
    // This metric is a mean, not a running total.
    for (const bucket of buckets) bucket.value = bucket._n ? +(bucket.value / bucket._n).toFixed(1) : 0;
  }

  const series = buckets.map(({ date, value }) => ({ date, value }));
  const values = series.map((p) => p.value);
  res.json({
    metric, metricLabel: METRICS[metric], rangeDays: days, branchId, series,
    metrics: Object.entries(METRICS).map(([key, label]) => ({ key, label })),
    stats: {
      total: metric === 'avg_wait' ? null : +values.reduce((a, b) => a + b, 0).toFixed(1),
      max: values.length ? Math.max(...values) : 0,
      min: values.length ? Math.min(...values) : 0,
      avg: values.length ? +(values.reduce((a, b) => a + b, 0) / values.length).toFixed(1) : 0,
    },
  });
}));

/** Extra breakdowns the overview page shows next to the chart. */
router.get('/analytics/breakdown', requireCapability('analytics.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  const { since } = rangeFrom(req.query);
  const appts = data.appointments.filter((a) => a.orgId === orgId && a.startsAt >= since);

  const tally = (keyFn, labelFn) => {
    const map = new Map();
    for (const a of appts) {
      const key = keyFn(a);
      map.set(key, { key, label: labelFn(key), count: (map.get(key)?.count ?? 0) + 1 });
    }
    return [...map.values()].sort((x, y) => y.count - x.count);
  };

  const byHour = Array.from({ length: 24 }, (_, h) => ({ hour: h, count: 0 }));
  for (const a of appts) byHour[new Date(a.startsAt).getHours()].count += 1;
  const busiest = byHour.reduce((best, row) => (row.count > best.count ? row : best), byHour[0]);

  res.json({
    byService: tally((a) => a.serviceId, (k) => byId(data.services, k)?.name ?? 'Unknown').slice(0, 10),
    byBranch: tally((a) => a.branchId, (k) => byId(data.branches, k)?.name ?? 'Unknown'),
    byStaff: tally((a) => a.staffId ?? 'unassigned', (k) => byId(data.users, k)?.name ?? 'Unassigned').slice(0, 10),
    byHour,
    busiestHour: busiest.count ? `${String(busiest.hour).padStart(2, '0')}:00` : null,
    topService: tally((a) => a.serviceId, (k) => byId(data.services, k)?.name ?? 'Unknown')[0]?.label ?? null,
  });
}));

/* =========================================================== function 35
   exportReport(type, format, range) — CSV or JSON
   ========================================================================= */
const EXPORTS = {
  appointments: {
    columns: ['id', 'startsAt', 'status', 'customerName', 'customerEmail', 'branchName', 'serviceName', 'staffName', 'cancelReason'],
    build: (orgId) => {
      const data = db();
      return data.appointments.filter((a) => a.orgId === orgId).map((a) => ({
        ...a,
        branchName: byId(data.branches, a.branchId)?.name ?? '',
        serviceName: byId(data.services, a.serviceId)?.name ?? '',
        staffName: byId(data.users, a.staffId)?.name ?? '',
      }));
    },
  },
  queue_tickets: {
    columns: ['id', 'code', 'status', 'priority', 'customerName', 'branchName', 'serviceName', 'joinedAt', 'calledAt', 'servedAt', 'completedAt', 'waitMinutes'],
    build: (orgId) => {
      const data = db();
      return data.queueTickets.filter((t) => t.orgId === orgId).map((t) => ({
        ...t,
        branchName: byId(data.branches, t.branchId)?.name ?? '',
        serviceName: byId(data.services, t.serviceId)?.name ?? '',
        waitMinutes: t.servedAt && t.joinedAt ? Math.round((new Date(t.servedAt) - new Date(t.joinedAt)) / 60000) : '',
      }));
    },
  },
  users: {
    columns: ['id', 'name', 'email', 'role', 'branchName', 'status', 'lastLoginAt', 'createdAt'],
    build: (orgId) => {
      const data = db();
      return data.users.filter((u) => u.orgId === orgId).map((u) => ({
        ...u, branchName: byId(data.branches, u.branchId)?.name ?? 'All Branches',
      }));
    },
  },
  no_shows: {
    columns: ['id', 'startsAt', 'customerName', 'customerEmail', 'branchName', 'serviceName', 'staffName'],
    build: (orgId) => {
      const data = db();
      return data.appointments.filter((a) => a.orgId === orgId && a.status === 'no_show').map((a) => ({
        ...a,
        branchName: byId(data.branches, a.branchId)?.name ?? '',
        serviceName: byId(data.services, a.serviceId)?.name ?? '',
        staffName: byId(data.users, a.staffId)?.name ?? '',
      }));
    },
  },
  deliveries: {
    columns: ['id', 'createdAt', 'channel', 'status', 'to', 'recipientName', 'templateKey', 'error'],
    build: (orgId) => db().deliveries.filter((d) => d.orgId === orgId),
  },
  events: {
    columns: ['id', 'name', 'status', 'startsAt', 'endsAt', 'capacity', 'registeredCount', 'checkedInCount'],
    build: (orgId) => {
      const data = db();
      return data.events.filter((e) => e.orgId === orgId).map((e) => {
        const guests = data.guests.filter((g) => g.eventId === e.id);
        return { ...e, registeredCount: guests.length, checkedInCount: guests.filter((g) => g.status === 'checked_in').length };
      });
    },
  },
  audit: {
    columns: ['createdAt', 'actorName', 'actorRole', 'action', 'targetType', 'targetId', 'ip'],
    build: (orgId) => db().auditLog.filter((r) => r.orgId === orgId),
  },
};

router.get('/reports/export', requireCapability('reports.export'), wrap(async (req, res) => {
  const type = req.query.type;
  const format = (req.query.format || 'csv').toLowerCase();
  if (!EXPORTS[type]) throw badRequest(`type must be one of: ${Object.keys(EXPORTS).join(', ')}`);
  if (!['csv', 'json'].includes(format)) {
    // PDF would need a rendering dependency; CSV opens in Excel and Sheets today.
    throw badRequest('format must be csv or json (PDF export needs a renderer that is not installed)');
  }
  const orgId = scopeOrgId(req, req.query.orgId);

  let rows = EXPORTS[type].build(orgId);
  const dateField = type === 'appointments' || type === 'no_shows' ? 'startsAt'
    : type === 'queue_tickets' ? 'joinedAt' : 'createdAt';
  if (req.query.from) rows = rows.filter((r) => String(r[dateField] ?? '') >= req.query.from);
  if (req.query.to) rows = rows.filter((r) => String(r[dateField] ?? '') <= req.query.to);

  writeAuditLog(req, {
    action: 'report.exported', targetType: 'report', targetId: type, orgId,
    meta: { format, rowCount: rows.length, from: req.query.from ?? null, to: req.query.to ?? null },
  });

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `qnot-${type}-${stamp}.${format}`;
  if (format === 'json') {
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    return res.json({ type, exportedAt: new Date().toISOString(), rowCount: rows.length, rows });
  }
  const csv = toCsv(rows.map((r) => {
    const out = {};
    for (const col of EXPORTS[type].columns) out[col] = r[col] ?? '';
    return out;
  }), EXPORTS[type].columns);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
}));

router.get('/reports/types', requireCapability('reports.export'), wrap(async (_req, res) => {
  res.json({
    types: Object.entries(EXPORTS).map(([key, v]) => ({ key, columns: v.columns })),
    formats: ['csv', 'json'],
  });
}));

/* =========================================================== function 37
   renderAuditTrail(filters)
   ========================================================================= */
router.get('/audit', requireCapability('audit.read'), wrap(async (req, res) => {
  const page = queryAuditLog(req, req.query);
  const data = db();
  res.json({
    ...page,
    rows: page.rows.map((r) => ({
      ...r,
      impersonatorName: r.impersonatorId ? (byId(data.users, r.impersonatorId)?.name ?? null) : null,
    })),
    facets: {
      actions: auditActions(),
      targetTypes: [...new Set(data.auditLog.map((r) => r.targetType))].filter(Boolean).sort(),
    },
  });
}));

/* =========================================================== function 38
   renderSystemHealth — replaces the hardcoded "System healthy" chip
   ========================================================================= */
router.get('/system/health', requireCapability('system.health'), wrap(async (req, res) => {
  const data = db();
  const checks = [];

  // Data store reachable and writable
  let dbBytes = null;
  let dbWritable = false;
  try {
    dbBytes = fs.existsSync(config.dataFile) ? fs.statSync(config.dataFile).size : 0;
    fs.accessSync(config.dataFile, fs.constants.W_OK);
    dbWritable = true;
  } catch {
    dbWritable = false;
  }
  checks.push({
    key: 'datastore', label: 'Data store',
    status: dbWritable ? 'ok' : 'critical',
    detail: dbWritable ? `JSON store, ${(dbBytes / 1024).toFixed(0)} KB` : 'Data file is not writable',
  });

  // Notification transport — genuinely absent, so say so
  checks.push({
    key: 'notifications', label: 'Notification transport',
    status: TRANSPORT_CONFIGURED ? 'ok' : 'degraded',
    detail: TRANSPORT_CONFIGURED ? 'Provider configured' : 'No email/SMS provider configured — broadcasts queue but do not send',
  });

  // Gemini key for Q-Guide
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  checks.push({
    key: 'qguide', label: 'Q-Guide (Gemini)',
    status: geminiConfigured ? 'ok' : 'degraded',
    detail: geminiConfigured ? 'GEMINI_API_KEY present' : 'GEMINI_API_KEY not set — Q-Guide answers are unavailable',
  });

  // Session signing durability
  checks.push({
    key: 'session_secret', label: 'Session signing key',
    status: config.secret ? 'ok' : 'degraded',
    detail: config.secret ? 'ADMIN_SECRET set' : 'Ephemeral key — every restart signs users out',
  });

  // Queue pressure across the tenant
  const orgId = isSuperadmin(req.auth.user) ? null : req.auth.user.orgId;
  const branches = data.branches.filter((b) => (!orgId || b.orgId === orgId) && b.status !== 'archived');
  const breaching = branches.filter((b) => {
    const waiting = data.queueTickets.filter((t) => t.branchId === b.id && t.status === 'waiting');
    const longest = waiting.length ? Math.max(...waiting.map((t) => (Date.now() - new Date(t.joinedAt)) / 60000)) : 0;
    return b.queueRules?.maxWaitAlertMinutes && longest > b.queueRules.maxWaitAlertMinutes;
  });
  checks.push({
    key: 'queue_pressure', label: 'Queue pressure',
    status: breaching.length ? 'degraded' : 'ok',
    detail: breaching.length
      ? `${breaching.length} branch(es) above their wait-time alert threshold: ${breaching.map((b) => b.name).join(', ')}`
      : `${branches.length} branch(es) within thresholds`,
  });

  // Stale open tickets — a sign nobody is working the board
  const stale = data.queueTickets.filter((t) => (!orgId || t.orgId === orgId)
    && ['waiting', 'called'].includes(t.status)
    && Date.now() - new Date(t.joinedAt).getTime() > 4 * 3600000);
  checks.push({
    key: 'stale_tickets', label: 'Stale tickets',
    status: stale.length ? 'degraded' : 'ok',
    detail: stale.length ? `${stale.length} ticket(s) open for over 4 hours` : 'No stale tickets',
  });

  const worst = checks.some((c) => c.status === 'critical') ? 'critical'
    : checks.some((c) => c.status === 'degraded') ? 'degraded' : 'ok';

  res.json({
    status: worst,
    label: worst === 'ok' ? 'System healthy' : worst === 'degraded' ? 'Degraded — needs attention' : 'Critical',
    checks,
    runtime: {
      node: process.version,
      platform: `${os.type()} ${os.release()}`,
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      rssMb: +(process.memoryUsage().rss / 1048576).toFixed(1),
      loadAvg1m: +os.loadavg()[0].toFixed(2),
    },
    counts: {
      organizations: data.organizations.length,
      users: data.users.length,
      activeSessions: data.sessions.filter((s) => new Date(s.expiresAt).getTime() > Date.now()).length,
      auditEntries: data.auditLog.length,
    },
    checkedAt: new Date().toISOString(),
  });
}));

export default router;
export { METRICS, EXPORTS };
