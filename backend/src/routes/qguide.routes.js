import { Router } from 'express';
import { db, persist, nowIso, byId } from '../db.js';
import { wrap, badRequest, notFound } from '../http.js';
import { requireAuth } from '../auth/session.js';
import { requireCapability, scopeOrgId } from '../auth/roles.js';
import { writeAuditLog } from '../audit.js';
import { ROLE_KEYS, ROLES } from '../config.js';

const router = Router();
router.use(requireAuth);

/**
 * Admin surface for the Q-Guide assistant that already ships in
 * frontend/src/qguide.js. This module governs and reports on it; it does not
 * call Gemini itself. GEMINI_API_KEY is absent in this environment, which the
 * system-health check reports honestly.
 */

const DEFAULT_GUARDRAILS = {
  enabled: false,
  allowedRoles: ['superadmin', 'org_admin'],
  blockedTopics: [],
  maxTokensPerDay: 200000,
  maxRequestsPerUserPerDay: 40,
  exposeRevenue: false,
  exposeCustomerPII: false,
  systemNote: '',
};

/* =========================================================== function 39
   getQGuideUsage() — request/token/cost rollup per org
   ========================================================================= */
router.get('/qguide/usage', requireCapability('qguide.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
  const sinceDate = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

  const rows = data.qguideUsage
    .filter((u) => u.orgId === orgId && u.date >= sinceDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  const sum = (field) => rows.reduce((s, r) => s + (r[field] || 0), 0);
  const totalRequests = sum('requests');
  const totalTokens = sum('inputTokens') + sum('outputTokens');
  const guardrails = data.qguideGuardrails.find((g) => g.orgId === orgId) || { ...DEFAULT_GUARDRAILS, orgId };

  const today = new Date().toISOString().slice(0, 10);
  const todayRow = rows.find((r) => r.date === today);
  const todayTokens = todayRow ? todayRow.inputTokens + todayRow.outputTokens : 0;

  res.json({
    rangeDays: days,
    series: rows.map((r) => ({
      date: r.date, requests: r.requests,
      tokens: r.inputTokens + r.outputTokens, costCents: r.costCents,
    })),
    totals: {
      requests: totalRequests,
      inputTokens: sum('inputTokens'),
      outputTokens: sum('outputTokens'),
      tokens: totalTokens,
      costCents: sum('costCents'),
      avgRequestsPerDay: rows.length ? Math.round(totalRequests / rows.length) : 0,
      avgTokensPerRequest: totalRequests ? Math.round(totalTokens / totalRequests) : 0,
    },
    today: {
      date: today,
      requests: todayRow?.requests ?? 0,
      tokens: todayTokens,
      tokenBudget: guardrails.maxTokensPerDay,
      budgetUsedPct: guardrails.maxTokensPerDay
        ? Math.round((todayTokens / guardrails.maxTokensPerDay) * 100) : null,
      overBudget: Boolean(guardrails.maxTokensPerDay && todayTokens > guardrails.maxTokensPerDay),
    },
    // Absent in this environment; the health check surfaces the same fact.
    geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
}));

/** Cross-tenant usage, for the superadmin cost view. */
router.get('/qguide/usage/by-org', requireCapability('orgs.read'), wrap(async (_req, res) => {
  const data = db();
  const map = new Map();
  for (const row of data.qguideUsage) {
    const current = map.get(row.orgId) || { orgId: row.orgId, requests: 0, tokens: 0, costCents: 0 };
    current.requests += row.requests;
    current.tokens += row.inputTokens + row.outputTokens;
    current.costCents += row.costCents;
    map.set(row.orgId, current);
  }
  res.json({
    rows: [...map.values()]
      .map((r) => ({ ...r, orgName: byId(data.organizations, r.orgId)?.name ?? 'Unknown' }))
      .sort((a, b) => b.costCents - a.costCents),
    totalCostCents: [...map.values()].reduce((s, r) => s + r.costCents, 0),
  });
}));

/* =========================================================== function 40
   setQGuideGuardrails() — what the assistant may do and reveal
   ========================================================================= */
router.get('/qguide/guardrails', requireCapability('qguide.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.query.orgId);
  const stored = data.qguideGuardrails.find((g) => g.orgId === orgId);
  res.json({
    guardrails: stored || { ...DEFAULT_GUARDRAILS, orgId },
    isDefault: !stored,
    roles: ROLE_KEYS.map((k) => ({ key: k, label: ROLES[k] })),
    geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
}));

router.put('/qguide/guardrails', requireCapability('qguide.write'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.body.orgId);
  if (!byId(data.organizations, orgId)) throw notFound('Unknown organization');

  let stored = data.qguideGuardrails.find((g) => g.orgId === orgId);
  if (!stored) {
    stored = { ...DEFAULT_GUARDRAILS, orgId };
    data.qguideGuardrails.push(stored);
  }
  const before = { ...stored };

  if (req.body.enabled !== undefined) stored.enabled = Boolean(req.body.enabled);
  if (req.body.allowedRoles !== undefined) {
    if (!Array.isArray(req.body.allowedRoles)) throw badRequest('allowedRoles must be an array of role keys');
    const unknown = req.body.allowedRoles.filter((r) => !ROLE_KEYS.includes(r));
    if (unknown.length) throw badRequest(`Unknown role(s): ${unknown.join(', ')}`);
    stored.allowedRoles = [...new Set(req.body.allowedRoles)];
  }
  if (req.body.blockedTopics !== undefined) {
    if (!Array.isArray(req.body.blockedTopics)) throw badRequest('blockedTopics must be an array of strings');
    stored.blockedTopics = req.body.blockedTopics.map((t) => String(t).trim()).filter(Boolean);
  }
  for (const [field, max] of [['maxTokensPerDay', 50_000_000], ['maxRequestsPerUserPerDay', 10_000]]) {
    if (req.body[field] === undefined) continue;
    const value = Number(req.body[field]);
    if (!Number.isFinite(value) || value < 0 || value > max) {
      throw badRequest(`${field} must be between 0 and ${max}`);
    }
    stored[field] = Math.round(value);
  }
  if (req.body.exposeRevenue !== undefined) stored.exposeRevenue = Boolean(req.body.exposeRevenue);
  if (req.body.exposeCustomerPII !== undefined) stored.exposeCustomerPII = Boolean(req.body.exposeCustomerPII);
  if (req.body.systemNote !== undefined) {
    if (String(req.body.systemNote).length > 2000) throw badRequest('systemNote is limited to 2000 characters');
    stored.systemNote = String(req.body.systemNote);
  }

  stored.updatedAt = nowIso();
  stored.updatedBy = req.auth.user.id;
  persist();
  writeAuditLog(req, {
    action: 'qguide.guardrails.updated', targetType: 'qguide_guardrails', targetId: orgId, orgId,
    meta: {
      before: { enabled: before.enabled, allowedRoles: before.allowedRoles, exposeCustomerPII: before.exposeCustomerPII },
      after: { enabled: stored.enabled, allowedRoles: stored.allowedRoles, exposeCustomerPII: stored.exposeCustomerPII },
    },
  });
  res.json({ guardrails: stored });
}));

/**
 * Preview whether a given role would be allowed to ask Q-Guide something —
 * lets an admin test guardrails without a Gemini key.
 */
router.post('/qguide/guardrails/test', requireCapability('qguide.read'), wrap(async (req, res) => {
  const data = db();
  const orgId = scopeOrgId(req, req.body.orgId);
  const guardrails = data.qguideGuardrails.find((g) => g.orgId === orgId) || { ...DEFAULT_GUARDRAILS, orgId };
  const role = req.body.role || req.auth.user.role;
  const question = String(req.body.question || '');

  const reasons = [];
  if (!guardrails.enabled) reasons.push('Q-Guide is disabled for this organization.');
  if (!guardrails.allowedRoles.includes(role)) reasons.push(`Role "${ROLES[role] ?? role}" is not in the allow-list.`);
  const hit = guardrails.blockedTopics.find((topic) => question.toLowerCase().includes(topic.toLowerCase()));
  if (hit) reasons.push(`Question matches blocked topic "${hit}".`);
  if (!process.env.GEMINI_API_KEY) reasons.push('GEMINI_API_KEY is not set, so no answer could be generated.');

  res.json({
    allowed: reasons.length === 0,
    reasons,
    appliedGuardrails: {
      enabled: guardrails.enabled,
      allowedRoles: guardrails.allowedRoles,
      blockedTopics: guardrails.blockedTopics,
      exposeRevenue: guardrails.exposeRevenue,
      exposeCustomerPII: guardrails.exposeCustomerPII,
    },
  });
}));

export default router;
