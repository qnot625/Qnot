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
- [x] Repeatable smoke suite — `npm run smoke`, **152 assertions**, self-reseeding
- [x] Dev reseed endpoint so tests don't need a server restart
- [x] **Static UI verifier — `node scripts/verify-ui.mjs`, 8 checks, all passing.**
      Run this after every UI change; see §9 for why it exists.
- [x] Core primitives (fns 1-8) + all 16 pages exist and are on one design system
- [x] **All page controllers rewritten and verified against live response shapes**
      (see Step 1 below for the six that were silently broken)

### The two verification commands
```bash
cd backend
node scripts/verify-ui.mjs   # static: no server needed
node scripts/smoke.js        # runtime: server must be running
```
Both must be clean before you commit. Neither existed when the UI was first
written, which is how the defects in §9 got in.

### Remaining work

**Step 1 — audit each page controller against the real response shape. ✅ done.**
`verify-ui.mjs` catches wrong *paths* but **not** wrong *field names*, so every
module was read beside the route that feeds it, with `npm run shapes` (which
prints the real response shape of every endpoint) as the reference.

**All 16 page controllers now rewritten and verified against live API shapes:**
`session.js`, `shell.js`, `table.js`, `login.js`, `accept-invite.js`,
`change-password.js`, `queue.js`, `index.js`, `events.js`, `permissions.js`,
`users.js`, `audit.js`, `organizations.js`, `notifications.js`, `branches.js`,
`billing.js`, `appointments.js`, `reports.js`, `qguide.js`.

The last six were the worst, and every one of them had a defect that failed
**silently** — the page looked like it worked:

| Page | Defect | Symptom |
|---|---|---|
| `notifications.js` | read `res.templates` / `res.deliveries`, not `rows`; sent `body` where the API needs `message`; 2 of 3 audience options were not valid keys | both tabs empty; every broadcast 400'd |
| `branches.js` | queue rules sent `targetWaitMin`/`alertWaitThresholdMin`, which the endpoint **ignores**; hours sent one `{open,close}` pair, not the required 7-day object; services omitted required `branchId` | "saved" and changed nothing; hours and service create always 400'd |
| `billing.js` | read `activeUsers`/`activeBranches`/`inv.date` (none exist); offered a `growth` plan that isn't valid; sent `maxSeats` where the API takes `seats` | zeros against a fabricated cap; seat changes never applied |
| `appointments.js` | sent `filterDate`, which is not a parameter — and the endpoint refuses unfiltered runs | bulk reschedule **always** failed |
| `reports.js` | read `serviceName`/`total`/`rate`; rows are `{key,label,settled,noShows,ratePct}`; 2 of 6 export types weren't valid keys | breakdown blank; two exports 400'd |
| `qguide.js` | read/wrote **`disallowedRoles`** where the API uses **`allowedRoles`** — the opposite meaning — plus `topicsBlocked` vs `blockedTopics`, and invented `todayCostCents`/`budgetCapCents` | guardrails blank, saving changed nothing, cost shown as a fabricated $0.00/$50.00 |

### The bug pattern to look for
Every defect so far has been one of four shapes. Check each module for all four:
1. **Wrong collection key** — `res.events` / `res.users` / `res.entries` /
   `res.organizations` instead of `res.rows`. Symptom: page renders its empty state.
2. **Wrong field name** — `eventDate` vs `startsAt`, `title` vs `name`, `number`
   vs `code`, `delta` vs `deltaPct`, `reason` vs `verdict`, `uptimeSec` vs
   `runtime.uptimeSeconds`. Symptom: em dashes, blanks, or "[object Object]".
3. **Objects used as strings** — `roles` and `capabilities` are `{key,label}`
   arrays. Symptom: "[object Object]" in headers.
4. **Missing required field on write** — invites need `name`; events need
   `branchId` + `startsAt`; walk-in tickets need `branchId` + `serviceId`.
   Symptom: a 400 the moment you submit.

**Step 2 — function coverage gaps.** These endpoints exist and are tested, but
no UI calls them yet, so the function is only half-delivered:
- [x] ~~fn 29 — event create/edit/cancel, guest register, undo check-in~~ **done**
- [x] ~~fn 33 — `GET /api/analytics/breakdown`~~ **done** (busiest hours + top services)
- [x] ~~fn 12 — a change-password screen~~ **done.** `change-password.html`; login
      redirects a force-reset user straight there, and it is reachable from the
      sidebar. Covered end to end by the smoke suite.
- [x] ~~fn 20 — holiday calendar: `PUT /api/branches/:id/holidays`~~ **done.** Add/remove
      dated closures with a reason, alongside a real 7-day hours editor.
- [x] ~~fn 30 — template create/delete/preview~~ **done.** Preview renders
      *server-side* via `POST /templates/:id/preview`, so what you see is what sends.
- [x] ~~fn 31 — audience picker with live sizes~~ **done.** Sizes come from
      `GET /audiences`; "Check reach" dry-runs before sending.
- [x] ~~fn 39 — `GET /api/qguide/usage/by-org` cost view~~ **done.** Shown when the
      caller holds `orgs.read` (mirroring the server's own gate, not a role check).
- [x] ~~fn 26 — mark attendance~~ **done.** `PATCH /api/appointments/:id/status`
      for checked-in / completed / no-show, which is what feeds the no-show report.
- [ ] fn 17 — org create/edit (`POST /api/organizations`, `PATCH /api/organizations/:id`)
- [ ] fn 9 — edit user details (`PATCH /api/users/:id`) and direct create (`POST /api/users`)

**Step 3 — browser verification (not yet done).**
- [ ] Load every page as `amina@qnot.io`; console must be clean
- [ ] Re-check as `elena.r@qnot.io` (receptionist): sidebar must be visibly
      shorter, and gated pages must refuse cleanly, not render a broken shell
- [ ] Re-check as `root@qnot.io`: `organizations.html` appears only for this role
- [ ] Exercise impersonation and confirm the amber banner appears (it never did
      before — see §9) and that "Stop" restores the original account
- [ ] Confirm every table shows a real empty state rather than a blank panel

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

## 9. Defects found in the first UI pass, and why the verifier exists

The first version of `admin/` was written against an *imagined* stylesheet and an
*imagined* API. Everything looked plausible and almost nothing was wired to what
actually exists. Recording it here because the pattern will recur if the next
change is made without running the two verification commands.

| Defect | Effect | Fixed |
|---|---|---|
| `shell.js` gated nav on `permissions.read`, `notifications.read`, `reports.read` — **none of which exist** in `CAPABILITIES` | Permissions, Notifications and Reports were invisible to every role except superadmin (whose check short-circuits) | ✅ mapped to `permissions.write` and an `anyCapability` list |
| `session.js` spread only `payload.user`, discarding its siblings | `user.orgName` and `user.impersonatorId` were always undefined, so the sidebar showed a raw `org_…` id and **the impersonation banner never appeared** | ✅ added `normalise()` |
| `accept-invite.js` posted to `/api/auth/accept-invite` | No such route. The entire invite flow was dead | ✅ rewritten onto `GET /api/auth/invite/:token` + `POST …/accept` |
| `table.js` emitted `.data-table`, `.table-container`, `.skeleton-pill`, `.table-pagination`… | None were defined, so **every table in the console rendered unstyled** | ✅ rewritten onto `table.data` / `.table-wrap` / `.pager`, plus sorting |
| `queue.js` destructured `board`, `alertMessage`; used status `in_service`; read `ticket.number`; called `POST /api/queue/tickets` without `branchId`/`serviceId` | Queue board rendered empty; call-next sent `'default'` as a branch id; walk-in always 400'd | ✅ rewritten against `boards[]` / `serving` / `code` |
| 9 pages carried their own `<style>` block; `qguide.html` redefined `.grid-2` | Two sources of truth, and a page silently overriding a global component | ✅ blocks removed, classes mapped onto shared components |
| `shell.js` rebuilt `#page-container` from `innerHTML` | Any listener a page attached before `renderAppShell()` was silently destroyed | ✅ the node is now moved, not re-serialised |
| `stopImpersonating()` discarded the new token | Clicking "Stop" left you on the impersonated session | ✅ token is stored via `setSession` |

`scripts/verify-ui.mjs` mechanically checks the six things above that are
checkable: import paths, asset paths, page links, `getElementById` targets, CSS
class definitions, capability names, and API paths. **It does not check response
field names** — that is the one gap, and it is why Step 1 of §0 is a manual read.

## 8. Log

- **2026-07-25** — Cloned repo, installed `frontend` deps (214 pkgs, `tsc --noEmit`
  clean). Found root README stale, `backend/app.js` empty, `frontend/package.json`
  shipping unused React deps, `admin.html` a 50-line stub.
- **2026-07-25** — Branch `Admin_Dashboard` created.
- **2026-07-25** — Backend built: data layer, auth core, 9 route modules covering
  functions 9-40. Seed verified (4 orgs, 10 users, 127 appointments, 19 tickets).
  Server boots on :4000.
- **2026-07-25** — Admin UI first pass (core primitives + 15 pages) committed as
  `fc5a8eb` / `e3b4533` on branch `backend-and-dashboard`.
- **2026-07-25** — Audit of that pass found the eight defects in §9. Added
  `scripts/verify-ui.mjs` (8 static checks) and fixed all eight. Removed the nine
  per-page `<style>` blocks so the design system is the single source of truth.
  Made the fn 27 smoke assertion time-of-day independent (it was passing or
  failing depending on the hour). Backend 144/144, static UI 8/8.
- **2026-07-25** — Rewrote `index.js` (was showing fabricated CSAT/staff numbers),
  `events.js`, `permissions.js` (headers rendered "[object Object]"; save always
  400'd) and `users.js` (invites always 400'd, impersonation silently did nothing).
  Fixed the collection key in `audit.js` and `organizations.js`. Added the
  change-password screen, closing the force-reset dead end. Added
  `npm run shapes`. Backend 152/152, static UI 8/8.
- **2026-07-27** — Rewrote the final six controllers, completing §0 Step 1. Every
  one had a defect that failed silently or 400'd on submit; the table in Step 1
  lists them. Closed five function gaps in the process: the holiday calendar
  (fn 20), template create/edit/delete + server-side preview (fn 30), the audience
  picker with live reach (fn 31), the cross-tenant cost view (fn 39) and
  attendance marking (fn 26). Verified each page's field names against
  `npm run shapes` output rather than by reading routes alone. Backend 152/152,
  static UI 8/8.
- **Next:** §0 Step 3 — browser verification as the three roles. This is the only
  remaining blocker to calling the console done, and it cannot be done from a
  terminal. Then the two leftover function gaps (fn 17 org create/edit, fn 9 user
  edit/direct create), both of which are additive rather than fixes.

### Branch note
Work is committed on **`backend-and-dashboard`** (tracked on `origin`). The
short-lived `Admin_Dashboard` branch never carried any of this work — it sat at
`b066ba5`, the same commit `main` points at — and was deleted on 2026-07-27, so
nothing was lost. Don't recreate it expecting to find the dashboard there.
