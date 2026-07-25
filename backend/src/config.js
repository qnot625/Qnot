import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(ROOT, '..');

export const config = {
  port: Number(process.env.PORT || 4000),
  // Signing key for session tokens. Ephemeral by default so a restart invalidates
  // sessions; set ADMIN_SECRET to keep them alive across restarts.
  secret: process.env.ADMIN_SECRET || null,
  dataFile: process.env.ADMIN_DB || path.join(ROOT, 'data', 'db.json'),
  // The admin UI is served from a sibling folder. frontend/ is deliberately untouched.
  adminUiDir: path.join(REPO_ROOT, 'admin'),
  sessionTtlMs: 1000 * 60 * 60 * 8,
  inviteTtlMs: 1000 * 60 * 60 * 24 * 7,
};

export const ROLES = {
  superadmin: 'Platform Superadmin',
  org_admin: 'Organization Admin',
  branch_manager: 'Branch Manager',
  receptionist: 'Receptionist',
  service_staff: 'Service Staff',
  event_manager: 'Event Manager',
  security: 'Security / Front Desk',
};

export const ROLE_KEYS = Object.keys(ROLES);

/**
 * Every gate in the system. The permission matrix (fn 16) is a
 * role x capability grid built from these keys.
 */
export const CAPABILITIES = {
  'users.read': 'View team members',
  'users.write': 'Edit member details and roles',
  'users.suspend': 'Suspend or reactivate members',
  'users.reset_password': 'Force a password reset',
  'users.impersonate': 'Sign in as another user',
  'users.invite': 'Send and revoke invitations',
  'roles.approve': 'Approve or reject role requests',
  'permissions.write': 'Edit the role permission matrix',
  'orgs.read': 'View all organizations',
  'orgs.write': 'Approve, suspend or edit organizations',
  'branches.read': 'View branches',
  'branches.write': 'Create and edit branches, hours, holidays',
  'services.write': 'Manage the service catalogue',
  'billing.read': 'View subscription and invoices',
  'billing.write': 'Change plan and seat count',
  'queue.read': 'View live queues',
  'queue.override': 'Force-call, skip, transfer or requeue tickets',
  'queue.rules': 'Change queue capacity and SLA rules',
  'appointments.read': 'View appointments',
  'appointments.write': 'Reassign, cancel and bulk reschedule',
  'events.read': 'View events and guests',
  'events.write': 'Create and edit events, verify guests',
  'notifications.templates': 'Edit notification templates',
  'notifications.broadcast': 'Send a broadcast',
  'notifications.log': 'View the delivery log',
  'analytics.read': 'View KPIs and trends',
  'reports.export': 'Export reports',
  'audit.read': 'View the audit trail',
  'system.health': 'View system health',
  'qguide.read': 'View Q-Guide usage and cost',
  'qguide.write': 'Change Q-Guide guardrails',
};

export const CAPABILITY_KEYS = Object.keys(CAPABILITIES);

const ALL = () => Object.fromEntries(CAPABILITY_KEYS.map((k) => [k, true]));
const NONE = () => Object.fromEntries(CAPABILITY_KEYS.map((k) => [k, false]));
const only = (...granted) => {
  const base = NONE();
  for (const key of granted) base[key] = true;
  return base;
};

/** Shipped defaults. Stored overrides in the DB win over these. */
export const DEFAULT_PERMISSIONS = {
  superadmin: ALL(),
  org_admin: (() => {
    const p = ALL();
    // Tenant-level admins never get cross-org reach.
    p['orgs.read'] = false;
    p['orgs.write'] = false;
    return p;
  })(),
  branch_manager: only(
    'users.read', 'users.write', 'users.invite',
    'branches.read', 'services.write',
    'queue.read', 'queue.override', 'queue.rules',
    'appointments.read', 'appointments.write',
    'events.read',
    'notifications.log',
    'analytics.read', 'reports.export',
    'system.health', 'qguide.read',
  ),
  receptionist: only(
    'users.read', 'queue.read', 'queue.override',
    'appointments.read', 'appointments.write', 'events.read',
  ),
  service_staff: only('queue.read', 'queue.override', 'appointments.read'),
  event_manager: only(
    'events.read', 'events.write', 'appointments.read',
    'notifications.templates', 'notifications.log', 'analytics.read',
  ),
  security: only('events.read', 'events.write', 'queue.read'),
};
