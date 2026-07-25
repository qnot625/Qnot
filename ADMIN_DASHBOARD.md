# Q-NOT Admin Dashboard — build log & architecture

**Branch:** `Admin_Dashboard` (from `main` @ `b066ba5`)
**Started:** 2026-07-25
**Status:** backend **complete and verified** (143/143 smoke assertions pass); admin UI in progress

This is a living document. It records *what* is being built, *why* each decision
was made, and *how the pieces link together*. Read the "Decisions" section first
— it explains constraints that make the rest of the layout look the way it does.

---

## 0. HANDOFF — what is left to build

> **Anyone picking this up:** work top to bottom. Tick an item off (`[x]`) or
> delete it once it is done *and* verified. Everything not listed here is
> finished. Start by running the two commands in §7 to confirm the backend is
> healthy before touching the UI.

### Done — do not redo
- [x] Backend data layer, seed, auth, permissions, audit (`backend/src/`)
- [x] All 32 server-side functions (fns 9-40) across 9 route modules
- [x] Repeatable smoke suite — `npm run smoke`, 143 assertions, self-reseeding
- [x] Dev reseed endpoint so tests don't need a server restart

### Remaining — admin UI (`admin/`)

**Step 1 — design tokens + core primitives (functions 1-8).** Nothing else works
until these exist; every page imports them.
- [ ] `admin/assets/admin.css` — tokens copied from `frontend/src/index.css`
      (purple `#6c3ce9`, Poppins, canvas `#fafafa`, panel radius 20px, button
      radius 16px, chip radius 999px). Light-only: the product stylesheet has no
      `prefers-color-scheme` or `[data-theme]` rule, so **do not** invent a dark
      theme — it would diverge from the product.
- [ ] `core/api.js` — fn 4 `apiRequest()`
- [ ] `core/session.js` — fns 2, 3 `getSession/setSession/clearSession`, `requireRole`
- [ ] `core/toast.js` — fn 6 `showToast()`
- [ ] `core/modal.js` — fns 7, 8 `openModal/closeModal/confirmDestructive()`
- [ ] `core/table.js` — fn 5 `renderTable()` with loading/empty/error/populated states
- [ ] `core/shell.js` — fn 1 `renderAppShell()`, nav filtered by capability
- [ ] `core/format.js` — shared date/currency/relative-time helpers (avoids each
      page inventing its own formatting)

**Step 2 — pages.** One `.html` + one `assets/pages/*.js` each. Every page must
ship all four states (loading, empty, error, populated) — this is the single most
common thing left half-done, so check it explicitly per page.
- [ ] `login.html` — the only unauthenticated page
- [ ] `index.html` — overview: KPI strip (33), trend chart (34), system health (38)
- [ ] `users.html` — fns 9-15 (list, role, suspend, reset, impersonate, invites, approvals)
- [ ] `permissions.html` — fn 16 matrix editor
- [ ] `organizations.html` — fns 17-18 ★ superadmin only
- [ ] `branches.html` — fns 19-21 (branches, hours, holidays, services) + fn 25 queue rules
- [ ] `billing.html` — fn 22
- [ ] `queue.html` — fns 23-24 live board + overrides
- [ ] `appointments.html` — fns 26-27 (reassign, cancel, bulk reschedule)
- [ ] `events.html` — fn 29 events + guest check-in scanner
- [ ] `notifications.html` — fns 30-32 (templates, broadcast, delivery log)
- [ ] `reports.html` — fns 28, 35 (no-show report, exports)
- [ ] `audit.html` — fn 37
- [ ] `qguide.html` — fns 39-40
- [ ] `accept-invite.html` — consumes the invite token from fn 14's `acceptUrl`

**Step 3 — verification**
- [ ] Load every page in a browser signed in as `amina@qnot.io`; no console errors
- [ ] Re-check as `elena.r@qnot.io` (receptionist): the sidebar must be visibly
      shorter and gated pages must refuse cleanly rather than showing a broken shell
- [ ] Re-check as `root@qnot.io`: `organizations.html` appears only for this role
- [ ] `npm run smoke` still 143/143
- [ ] Commit on `Admin_Dashboard` (nothing has been committed yet)

### Known gaps deliberately left open
These are **decisions for the team**, not unfinished work — see §2.7 for why.
- No email/SMS transport → broadcasts record as `queued`, never `sent`
- No `GEMINI_API_KEY` → Q-Guide is governed and reported on, never invoked
- No PDF renderer → export offers CSV/JSON and rejects `pdf` explicitly
- React vs vanilla still unanswered; the API is framework-agnostic either way

---

## 1. Hard constraints

| Constraint | Source | Consequence |
|---|---|---|
| **`frontend/` must not be touched** | Explicit instruction from the repo owner | The admin UI cannot live in `frontend/`. It gets its own top-level `admin/` folder. The "extract the duplicated sidebar" cleanup I originally proposed is **cancelled** — it would have required editing 10 files in `frontend/`. |
| **All 40 proposed functions get built** | Explicit instruction | Includes the two ★ superadmin-only functions, so both admin scopes exist rather than just one. |
| **`backend/app.js` was a 0-byte file** | State of the repo at clone | The backend is greenfield. Nothing was overwritten; the empty file was filled in. |

### Why the root `README.md` is not a reference

The root [README.md](README.md) documents a **different, older prototype**:
`css/main.css`, `js/data.js`, `org-dashboard/`, `staff-portal/`,
`customer-portal/`, a teal palette, Fraunces/Inter fonts. None of that exists in
the repo. The real demo is `frontend/` — flat HTML pages, Poppins, purple
`#6c3ce9`, one 46KB `src/index.css`. **Do not trust the root README** when
orienting in this codebase. This doc supersedes it for admin work.

---

## 2. Decisions and their reasons

### 2.1 Where the admin UI lives → new top-level `admin/`

`frontend/` is off limits, so the console needs its own home. `admin/` sits
beside `frontend/` and `backend/`, and the backend serves it statically. One
origin means no CORS configuration and cookies just work.

### 2.2 Vanilla JS, no build step

`frontend/package.json` installs `react`, `react-dom`, `lucide-react`, `motion`
and `tailwind` but **imports none of them** — all 10 existing pages are plain
HTML plus one shared `src/main.js`. Two reasons to stay vanilla:

1. It matches what the codebase actually is, so the admin console and the demo
   read as one product.
2. Zero toolchain. No Vite config to keep in sync, no build to run before the
   admin console works. `node app.js` and you're looking at it.

The React question is therefore **deferred, not answered** — if the team later
commits to React, the API built here is unchanged and only `admin/` is rewritten.

### 2.3 Both admin scopes, separated by role

I originally recommended picking *either* platform-superadmin or
organization-admin. Building all 40 functions means building both, so instead of
choosing, scope is enforced by **role**:

- `superadmin` — sees every tenant. Only role with `orgs.read` / `orgs.write`.
- `org_admin` — full control of one organization, permanently denied cross-org
  capabilities (`backend/src/config.js` sets those two to `false` explicitly).

Tenant isolation is enforced in one place — `scopeOrgId()` and `assertSameOrg()`
in `backend/src/auth/roles.js` — and every list and mutate route calls it. That
is the single thing to audit if you ever doubt cross-tenant leakage.

### 2.4 Storage: a JSON file, not a database

`backend/src/db.js` is a dependency-free store: read once into memory, write the
whole file atomically on mutation, serialised through a promise chain so
concurrent requests can't interleave writes.

Why not SQLite or Postgres? Because picking the real database is a decision for
the whole Q-NOT product, not for the admin console alone, and native modules on
Windows are a needless install risk right now. `db.js` is the **only** module
that knows how data is stored, so swapping it later touches one file.

### 2.5 Exactly one runtime dependency: `express`

Everything else is a Node builtin:

- **Password hashing** → `crypto.scryptSync` (no bcrypt, no native build)
- **Session tokens** → HMAC-SHA256 signed opaque ids (no JWT library)
- **CSV export** → hand-rolled in `backend/src/http.js`
- **Charts** → inline SVG generated client-side (no Chart.js)

### 2.6 Capabilities, not role checks, at the route layer

Routes gate on a **capability** (`requireCapability('users.suspend')`) rather
than a role list. `requireRole()` exists and is exported, but capabilities are
preferred because the permission matrix (function 16) is **editable at runtime** —
if gates were hardcoded to roles, editing the matrix in the UI would change
nothing. The matrix is `DEFAULT_PERMISSIONS` (shipped) overlaid with
`permissionOverrides` (stored). `superadmin` capabilities cannot be revoked, so
the UI can't lock its own operator out.

### 2.7 Honesty about what does not actually work

Three things are structurally absent in this environment, and the code says so
rather than faking success:

| Thing | How it's handled |
|---|---|
| No email/SMS provider | `TRANSPORT_CONFIGURED = false` in `notifications.routes.js`. Broadcasts record `status: 'queued'`, never `'sent'`, and the response carries a `note` explaining nothing was transmitted. |
| No `GEMINI_API_KEY` | Q-Guide admin routes govern and report on the assistant but never call Gemini. `/api/qguide/guardrails/test` lets you verify rules without a key. |
| No PDF renderer | `/api/reports/export` accepts `csv` and `json` and **rejects** `pdf` with a message saying the renderer isn't installed, rather than silently returning a CSV named `.pdf`. |

The system-health endpoint reports each of these as `degraded` with the reason,
which is why function 38 replaces the hardcoded `System healthy` chip in
`frontend/admin.html` with something that can actually say "no".

---

## 3. How the pieces link together

```
                      ┌─────────────────────────────────────────┐
   browser ──────────▶│  admin/  (vanilla HTML + ES modules)     │
                      │  assets/core/*.js  ← functions 1-8       │
                      │  assets/pages/*.js ← one per screen      │
                      └────────────────┬────────────────────────┘
                                       │  fetch, same origin
                                       ▼
                      ┌─────────────────────────────────────────┐
                      │  backend/app.js  (express)              │
                      │   attachSession ──▶ req.auth            │
                      │   /api/* routers                        │
                      │   static host for ../admin              │
                      └────────────────┬────────────────────────┘
                                       │
              ┌────────────────────────┼────────────────────────┐
              ▼                        ▼                        ▼
   auth/session.js            auth/roles.js               audit.js
   sign / verify / revoke     capability gates            writeAuditLog
   (fns 2, 3)                 + tenant scoping (fn 16)    (fn 36)
              └────────────────────────┼────────────────────────┘
                                       ▼
                                    src/db.js
                          in-memory cache + atomic JSON write
                                       │
                                       ▼
                              backend/data/db.json
```

**The chain every mutating request follows** — worth internalising, because all
30-odd write endpoints look like this:

1. `attachSession` (app.js) reads the cookie or bearer token → sets `req.auth`
2. `requireCapability('x.y')` checks the **live** permission matrix
3. `scopeOrgId()` / `assertSameOrg()` reject anything outside the caller's tenant
4. Field validation throws a typed `HttpError` from `http.js`
5. The row is mutated, then `persist()` writes the file
6. `writeAuditLog(req, …)` records actor, target, before/after, and the
   impersonator if the action happened inside an impersonation session
7. The response returns the decorated row

Step 6 is why function 36 had to be built before functions 9-35, not after —
it is a dependency of all of them, not a reporting feature bolted on at the end.

### 3.1 Non-obvious couplings

These are the links that aren't visible from the folder structure:

- **Role change → session revocation.** Changing a role or suspending a user
  calls `destroyUserSessions()`. Without it, a demoted user keeps their old
  permissions until their token expires, because permissions are resolved from
  the role at request time but the *session* is what proves identity.
- **Impersonation → audit.** `impersonateUser` mints a session carrying
  `impersonatorId`. `writeAuditLog` copies that onto every entry, so "who really
  did this" survives. Superadmin accounts cannot be impersonated.
- **Plan → branch and seat limits.** `PLANS` in `orgs.routes.js` is consulted by
  branch creation *and* subscription changes, so you can't downgrade to a plan
  that your existing branch count violates.
- **Queue rules → live monitor alerts.** `setQueueRules` (fn 25) writes
  thresholds that `renderLiveQueueMonitor` (fn 23) reads to generate alerts, and
  that `renderSystemHealth` (fn 38) reads again for the queue-pressure check.
  One config, three consumers.
- **Requeue resets `joinedAt`.** A requeued ticket re-joins at the current time,
  not its original join time — otherwise a stale timestamp would let it jump the
  entire queue.
- **Services archive rather than delete** when appointments reference them, and
  branches archive rather than delete, so historical rows keep valid references.

---

## 4. The 40 functions → where they live

Numbering matches the original plan. ★ = superadmin-only.

### Group A — foundation (`admin/assets/core/`)
| # | Function | Location |
|---|---|---|
| 1 | `renderAppShell(activePage)` | `core/shell.js` |
| 2 | `getSession` / `setSession` / `clearSession` | `core/session.js` + `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` |
| 3 | `requireRole(allowedRoles)` | `core/session.js` (client guard) + `auth/roles.js` `requireRole` / `requireCapability` (server truth) |
| 4 | `apiRequest(method, path, body)` | `core/api.js` |
| 5 | `renderTable(config)` | `core/table.js` |
| 6 | `showToast(message, type)` | `core/toast.js` |
| 7 | `openModal` / `closeModal` | `core/modal.js` |
| 8 | `confirmDestructive(message)` | `core/modal.js` |

### Group B — users & access control (`backend/src/routes/users.routes.js`)
| # | Function | Endpoint |
|---|---|---|
| 9 | `listUsers(filters)` | `GET /api/users` |
| 10 | `updateUserRole` | `PATCH /api/users/:id/role` |
| 11 | `suspendUser` / `reactivateUser` | `POST /api/users/:id/suspend` · `/reactivate` |
| 12 | `forcePasswordReset` | `POST /api/users/:id/force-password-reset` |
| 13 | `approvePendingRole` / `rejectPendingRole` | `GET /api/role-requests` · `POST /api/role-requests/:id/approve` · `/reject` |
| 14 | `resendInvite` / `revokeInvite` | `GET|POST /api/invites` · `POST /api/invites/:id/resend` · `/revoke` |
| 15 | `impersonateUser` | `POST /api/users/:id/impersonate` · `POST /api/impersonation/stop` |
| 16 | `renderPermissionMatrix` | `GET|PATCH /api/permissions` · `POST /api/permissions/reset` |

### Group C — org, branch & billing (`backend/src/routes/orgs.routes.js`)
| # | Function | Endpoint |
|---|---|---|
| 17 ★ | `listOrganizations` | `GET /api/organizations` |
| 18 ★ | `setOrganizationStatus` | `PATCH /api/organizations/:id/status` |
| 19 | `manageBranches` | `GET|POST /api/branches` · `PATCH|DELETE /api/branches/:id` |
| 20 | `updateBusinessHours` / `setHolidayCalendar` | `PUT /api/branches/:id/hours` · `/holidays` |
| 21 | `manageServices` | `GET|POST /api/services` · `PATCH|DELETE /api/services/:id` |
| 22 | `manageSubscription` / `renderBillingPanel` | `GET /api/billing` · `PATCH /api/billing/subscription` |

### Group D — queue & appointments
| # | Function | Endpoint |
|---|---|---|
| 23 | `renderLiveQueueMonitor` | `GET /api/queue/live` |
| 24 | `overrideQueueTicket` | `POST /api/queue/tickets/:id/override` (9 actions) + `/queue/:branchId/call-next` |
| 25 | `setQueueRules` | `PUT /api/branches/:id/queue-rules` |
| 26 | `reassignAppointment` / `cancelAppointment` | `PATCH /api/appointments/:id/assign` · `POST /api/appointments/:id/cancel` |
| 27 | `bulkRescheduleAppointments` | `POST /api/appointments/bulk-reschedule` (supports `dryRun`) |
| 28 | `renderNoShowReport` | `GET /api/reports/no-shows` |
| 29 | `manageEvent` / `verifyGuestCheckIn` | `events.routes.js`: `/api/events*` · `POST /api/events/guests/verify` |

### Group E — notifications (`backend/src/routes/notifications.routes.js`)
| # | Function | Endpoint |
|---|---|---|
| 30 | `manageNotificationTemplates` | `/api/notifications/templates*` + `/preview` |
| 31 | `sendBroadcast` | `POST /api/notifications/broadcast` (supports `dryRun`) |
| 32 | `renderDeliveryLog` | `GET /api/notifications/deliveries` |

### Group F — analytics, audit & health (`backend/src/routes/analytics.routes.js`)
| # | Function | Endpoint |
|---|---|---|
| 33 | `renderKpiStrip` | `GET /api/analytics/kpis` |
| 34 | `renderTrendChart` | `GET /api/analytics/trend` (7 metrics) |
| 35 | `exportReport` | `GET /api/reports/export` (7 datasets × csv/json) |
| 36 | `writeAuditLog` | `backend/src/audit.js` — called by every mutation |
| 37 | `renderAuditTrail` | `GET /api/audit` |
| 38 | `renderSystemHealth` | `GET /api/system/health` (6 real checks) |

### Group G — Q-Guide admin (`backend/src/routes/qguide.routes.js`)
| # | Function | Endpoint |
|---|---|---|
| 39 | `getQGuideUsage` | `GET /api/qguide/usage` · `/usage/by-org` ★ |
| 40 | `setQGuideGuardrails` | `GET|PUT /api/qguide/guardrails` · `POST /guardrails/test` |

---

## 5. File map

```
backend/
  app.js                     express entry; mounts /api/*, serves ../admin
  package.json               one dep: express
  data/db.json               generated; gitignored
  src/
    config.js                port/paths + ROLES, CAPABILITIES, DEFAULT_PERMISSIONS
    db.js                    JSON store: load/persist/paginate/search helpers
    http.js                  HttpError, wrap(), requireFields(), toCsv()
    seed.js                  deterministic demo data (names mirror frontend/team.html)
    audit.js                 fn 36 write side + fn 37 query side
    auth/
      passwords.js           scrypt hash/verify, randomToken
      session.js             fns 2,3 — sign/verify/revoke, attachSession
      roles.js               fn 16 matrix + requireCapability + tenant scoping
    routes/
      auth.routes.js         login/logout/me/change-password/accept-invite
      users.routes.js        fns 9-16
      orgs.routes.js         fns 17-22
      queue.routes.js        fns 23-25
      appointments.routes.js fns 26-28
      events.routes.js       fn 29
      notifications.routes.js fns 30-32
      analytics.routes.js    fns 33-35, 37, 38
      qguide.routes.js       fns 39-40
admin/                       the console UI (see §6)
```

---

## 6. Admin UI structure

*(section updated as pages land)*

```
admin/
  assets/
    admin.css                design tokens copied from frontend/src/index.css
                             (purple #6c3ce9, Poppins) so the console matches
                             the product without importing from frontend/
    core/
      api.js       fn 4      fetch wrapper: auth header, typed errors, toasts
      session.js   fns 2,3   session cache + client-side route guard
      shell.js     fn 1      sidebar + topbar, permission-filtered nav
      table.js     fn 5      sortable, paginated, filterable table renderer
      toast.js     fn 6
      modal.js     fns 7,8   openModal/closeModal + confirmDestructive
    pages/                   one module per screen, imported by its .html
```

Nav links are **filtered by capability**, so a receptionist signing in sees a
much shorter sidebar than an org admin — the same matrix that gates the API
gates the navigation, from one source.

---

## 7. Running it

```bash
cd backend
npm install
node app.js          # seeds data/db.json on first run
# → http://localhost:4000
```

Seeded accounts (password `Admin123!` for all):

| Email | Role | Why it's there |
|---|---|---|
| `root@qnot.io` | `superadmin` | Sees all 4 organizations; only role with org management |
| `amina@qnot.io` | `org_admin` | City Health Group; the primary demo account |
| `m.vance@cityhospital.org` | `branch_manager` | Branch-scoped — proves the queue monitor filters by branch |
| `elena.r@qnot.io` | `receptionist` | Deliberately limited — use it to verify gates actually deny |

Reseed with `npm run seed` (add `--force` to overwrite).

---

## 8. Log

- **2026-07-25** — Cloned repo, installed `frontend` deps (214 pkgs, `tsc --noEmit`
  clean). Found root README stale, `backend/app.js` empty, `frontend/package.json`
  shipping unused React deps, `admin.html` a 50-line stub.
- **2026-07-25** — Branch `Admin_Dashboard` created.
- **2026-07-25** — Backend built: data layer, auth core, 9 route modules covering
  functions 9-40. Seed verified (4 orgs, 10 users, 127 appointments, 19 tickets).
  Server boots on :4000.
- **2026-07-25** — Admin UI in progress (functions 1-8 then pages).
