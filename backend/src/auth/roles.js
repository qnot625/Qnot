import { DEFAULT_PERMISSIONS, CAPABILITY_KEYS, ROLE_KEYS } from '../config.js';
import { db, persist, nowIso } from '../db.js';
import { forbidden, unauthorized, badRequest } from '../http.js';

/**
 * Function 3 (requireRole) plus the capability layer behind function 16
 * (the editable permission matrix). Stored overrides win over shipped defaults.
 */

export function effectivePermissions() {
  const { permissionOverrides = {} } = db();
  const out = {};
  for (const role of ROLE_KEYS) {
    out[role] = { ...DEFAULT_PERMISSIONS[role], ...(permissionOverrides[role] || {}) };
  }
  return out;
}

export function permissionsForRole(role) {
  return effectivePermissions()[role] || {};
}

export function can(user, capability) {
  if (!user) return false;
  return Boolean(permissionsForRole(user.role)[capability]);
}

/** Persists matrix edits. Rejects unknown roles/capabilities and superadmin lockout. */
export function setPermission(role, capability, allowed) {
  if (!ROLE_KEYS.includes(role)) throw badRequest(`Unknown role: ${role}`);
  if (!CAPABILITY_KEYS.includes(capability)) throw badRequest(`Unknown capability: ${capability}`);
  if (role === 'superadmin' && allowed === false) {
    throw badRequest('Superadmin capabilities cannot be revoked — you would lock yourself out.');
  }
  const data = db();
  data.permissionOverrides = data.permissionOverrides || {};
  data.permissionOverrides[role] = data.permissionOverrides[role] || {};
  data.permissionOverrides[role][capability] = Boolean(allowed);
  persist();
  return effectivePermissions()[role];
}

export function resetPermissions(role) {
  const data = db();
  if (role) {
    if (!ROLE_KEYS.includes(role)) throw badRequest(`Unknown role: ${role}`);
    delete data.permissionOverrides?.[role];
  } else {
    data.permissionOverrides = {};
  }
  persist();
  return effectivePermissions();
}

/** Middleware: gate a route on one or more roles. */
export function requireRole(...allowed) {
  const list = allowed.flat();
  return (req, _res, next) => {
    if (!req.auth) return next(unauthorized());
    if (!list.includes(req.auth.user.role)) {
      return next(forbidden(`Requires role: ${list.join(' or ')}`));
    }
    next();
  };
}

/** Middleware: gate a route on a capability from the matrix. Preferred over requireRole. */
export function requireCapability(capability) {
  return (req, _res, next) => {
    if (!req.auth) return next(unauthorized());
    if (!can(req.auth.user, capability)) {
      return next(forbidden(`Requires permission: ${capability}`));
    }
    next();
  };
}

export const isSuperadmin = (user) => user?.role === 'superadmin';

/**
 * Tenant isolation. Every list/mutate route runs ids through this so an
 * org_admin can never reach another tenant's rows.
 */
export function scopeOrgId(req, requestedOrgId) {
  const user = req.auth?.user;
  if (!user) throw unauthorized();
  if (isSuperadmin(user)) return requestedOrgId || user.orgId || null;
  if (requestedOrgId && requestedOrgId !== user.orgId) {
    throw forbidden('Out of scope for your organization');
  }
  return user.orgId;
}

export function assertSameOrg(req, row, label = 'record') {
  if (!row) throw forbidden(`Unknown ${label}`);
  const user = req.auth.user;
  if (isSuperadmin(user)) return row;
  if (row.orgId && row.orgId !== user.orgId) {
    throw forbidden(`That ${label} belongs to another organization`);
  }
  return row;
}

/** Guards a role change so nobody escalates past their own level. */
const RANK = {
  superadmin: 100,
  org_admin: 80,
  branch_manager: 60,
  event_manager: 40,
  receptionist: 30,
  security: 30,
  service_staff: 20,
};

export function assertCanAssignRole(actor, targetRole) {
  if (!ROLE_KEYS.includes(targetRole)) throw badRequest(`Unknown role: ${targetRole}`);
  if (targetRole === 'superadmin' && actor.role !== 'superadmin') {
    throw forbidden('Only a superadmin can grant the superadmin role');
  }
  if ((RANK[targetRole] ?? 0) > (RANK[actor.role] ?? 0)) {
    throw forbidden('You cannot assign a role above your own');
  }
}

export function touch(row) {
  row.updatedAt = nowIso();
  return row;
}
