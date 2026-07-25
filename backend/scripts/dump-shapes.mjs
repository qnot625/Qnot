const BASE = 'http://localhost:4000';
const login = async (email) => {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'Admin123!' }),
  });
  return (await r.json()).token;
};

const root = await login('root@qnot.io');
const admin = await login('amina@qnot.io');

const shape = (value, depth = 0) => {
  if (Array.isArray(value)) {
    return value.length ? `[${shape(value[0], depth + 1)}] ×${value.length}` : '[]';
  }
  if (value && typeof value === 'object') {
    if (depth > 1) return '{…}';
    return `{ ${Object.keys(value).join(', ')} }`;
  }
  return typeof value;
};

const ENDPOINTS = [
  ['/api/analytics/kpis?days=30', admin],
  ['/api/analytics/trend?metric=appointments&days=7', admin],
  ['/api/analytics/breakdown?days=30', admin],
  ['/api/system/health', admin],
  ['/api/users?pageSize=2', admin],
  ['/api/invites', admin],
  ['/api/role-requests', admin],
  ['/api/permissions', admin],
  ['/api/organizations?pageSize=2', root],
  ['/api/branches', admin],
  ['/api/services', admin],
  ['/api/billing', admin],
  ['/api/appointments?pageSize=2', admin],
  ['/api/reports/no-shows?days=30', admin],
  ['/api/reports/types', admin],
  ['/api/events', admin],
  ['/api/notifications/templates', admin],
  ['/api/notifications/deliveries?pageSize=2', admin],
  ['/api/notifications/audiences', admin],
  ['/api/notifications/broadcasts', admin],
  ['/api/audit?pageSize=2', admin],
  ['/api/qguide/usage?days=7', admin],
  ['/api/qguide/guardrails', admin],
];

for (const [path, token] of ENDPOINTS) {
  const res = await fetch(BASE + path, { headers: { authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => null);
  console.log(`\n### ${path}  [${res.status}]`);
  if (!body || typeof body !== 'object') { console.log('  ', body); continue; }
  for (const [k, v] of Object.entries(body)) {
    console.log(`   ${k}: ${shape(v)}`);
  }
  // First row of the main collection, in full, so field names are visible.
  const coll = body.rows || body.boards || body.kpis || body.checks || body.series;
  if (Array.isArray(coll) && coll.length && typeof coll[0] === 'object') {
    console.log(`   -> first item keys: ${Object.keys(coll[0]).join(', ')}`);
  }
}
