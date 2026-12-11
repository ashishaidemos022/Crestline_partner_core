# Crestline Core — CSR Workbench

CSR Agent Workbench for the fictional **Crestline Insurance** P&C carrier
(TX · CO · FL · WA · AZ). Built as the carrier side of the Talkdesk CXA
multi-agent demo: Talkdesk's AI handles voice/auth/triage, this app is
what the CSR sees when the call lands.

The app is partner-reusable. Clone, point at your own Supabase + Vercel,
and you have a working CSR demo to show joint customers.

## Routes

| Route | Purpose |
|---|---|
| `/` | Book Overview — portfolio KPIs, LOB mix, footprint, claims pipeline, delinquency watchlist |
| `/customers` | Customer list with state / delinquency / open-claim filters |
| `/customers/:id` | **Customer 360** — the hub. Identity, auth/OTP strip, billing mini, policies/claims/billing/quotes tabs |
| `/policies` | PolicyCenter — full policy book with renewal radar |
| `/claims` | ClaimCenter — FNOL Kanban + adjuster drawer |
| `/billing` | BillingCenter — AR, autopay coverage, delinquency queue |
| `/quotes` | Quotes — wizard shell, empty-state friendly |
| `/activity` | Auth & Activity — OTP audit trail |
| `/login` · `/change-password` | Custom auth (HS256 JWT in HttpOnly cookie, 24h) |
| `/admin/agents` · `/admin/agents/new` · `/admin/agents/:id/edit` | **Admin role only** — manage all agents (CSR, supervisor, admin). See [Admin tools](#admin-tools). |
| `/admin/customers/new` · `/admin/customers/:cid/edit` | **Admin role only** — provision and edit demo customers (see [Admin tools](#admin-tools)) |

## Stack

- **Next.js 15** App Router + React 19 + TypeScript
- Tailwind v4 via `@tailwindcss/postcss`; design tokens in `src/app/globals.css`
- `@supabase/supabase-js`, **server-side only**: the browser calls this app's `/api` routes, never Supabase (enforced at build time by `scripts/check-no-browser-db.mjs`)
- Custom auth: `jose` (JWT) + `bcryptjs`, middleware-protected on every route
- `framer-motion`, `recharts`, `lucide-react`, `date-fns`

## Setup

### 1. Provision Supabase

Create a new Supabase project. Then either:

- **Recommended:** clone [`crestline-insurance-demo`](https://github.com/ashwin-v-rana/crestline-insurance-demo)
  and apply its `database/` migrations + seed via the Supabase Studio SQL Editor, or
- Apply migrations from another source that match the same schema.

The schema covers customers, policies, vehicles, drivers, claims,
billing_accounts, payment_methods, payments, quotes, auth_events, and
agents.

### 2. Configure env vars

Copy `.env.example` to `.env.local` and fill in the three values:

```
SUPABASE_URL                      # https://<project>.supabase.co
SUPABASE_SERVICE_ROLE_KEY         # JWT, server-only, bypasses RLS
JWT_SECRET                        # 32-byte base64: openssl rand -base64 32
```

`SUPABASE_SERVICE_ROLE_KEY` must **never** be exposed to the browser — do
not put it behind a `NEXT_PUBLIC_*` prefix. No Supabase value is needed in
the browser at all. (Older deployments used `NEXT_PUBLIC_SUPABASE_URL`, which
is still read as a fallback, and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, which is no
longer used.)

Use the **same** `JWT_SECRET` locally and in your deploy environment so
sessions issued in one place stay valid in the other.

### 3. Seed the demo agents

This app has its own `agents` table — no Supabase Auth. You need at least
one agent row before you can log in.

```bash
# Seed the default admin + demo CSRs.
# Run from the crestline-insurance-demo repo.
cd ../crestline-insurance-demo/database
npm run seed:agents
```

This creates:

| Email | Role | Password | Must change? |
|---|---|---|---|
| `admin@crestline.com` | admin | `CrestlineAdmin123!` | Yes |
| `alice@crestline.com` | csr | `DemoPass123!` | No |
| `bob@crestline.com` | csr | `DemoPass123!` | No |
| `carol@crestline.com` | csr | `DemoPass123!` | No |
| `dave@crestline.com` | csr | `DemoPass123!` | No |
| `erin@crestline.com` | supervisor | `DemoPass123!` | No |

Log in as `admin@crestline.com`, change the password, then use the
**Agents** page in the sidebar to create additional agents via the GUI.

### 4. Run locally

```bash
npm install
npm run dev          # http://localhost:3000
```

### 5. Deploy to Vercel

- Framework preset: **Next.js** (not NestJS — easy to misclick).
- Add all four env vars from step 2 to the Vercel project.
- Deploy.

## Admin tools

Logged-in agents with `role = 'admin'` get extra UI. All admin endpoints
enforce the admin role server-side via `src/lib/admin-guard.ts` — the
UI gating is just a nicety.

### Agent management (`/admin/agents`)

Visible as **Agents** in the sidebar for admin-role users.

- **List** — table of all agents with role, active status, and actions.
- **Add agent** — form for email, full name, role (CSR / supervisor /
  admin), and a temporary password. New agents always get
  `must_change_password = true`.
- **Edit** — change name, role, or active/inactive. You cannot demote
  or deactivate your own account (lockout guard).
- **Reset password** — set a new temporary password; forces change on
  next login.
- **Delete** — type-name-to-confirm hard delete. You cannot delete
  yourself.

CLI alternatives (run from this repo):

```bash
npm run admin:create-agent <email> "<name>" <role> <password>
npm run admin:set-password <email> <new-password>
```

### Customer management

- `+ Add customer` button on `/customers` → `/admin/customers/new`. Provide
  first/last/email/phone; the server generates a TX mailing address, an
  auto policy, a vehicle, a driver (primary named insured = self), a
  billing account, a payment method, and a first payment.
- **Danger zone** on `/customers/:cid` with:
  - **Edit** — change first/last/email/phone. Name edits auto-sync the
    matching `relationship='self', is_primary_named_insured=true` driver
    row on the customer's policies.
  - **Delete** — type-name-to-confirm hard delete. CASCADE FKs clean up
    all child rows (policies, vehicles, drivers, claims, billing,
    payments, payment methods); `auth_events.customer_id` is `SET NULL`
    so audit history survives.

## Tenants (partners)

One database holds several tenants (partners). Every agent belongs to one
tenant and sees only that tenant's customers, policies, claims, billing,
quotes, activity and agents. Isolation is enforced on the server: the session
carries `tenant_id` and every query in `src/lib/data/queries.ts` and every
admin route filters by it; anything addressed by id in another tenant is a 404.

* **Platform admins** (`agents.is_platform_admin`) get a partner switcher in
  the top bar. Partner admins manage only their own tenant and can't change a
  platform admin.
* **Add a partner** (requires migration `20261211000000_multi_tenant.sql`):

  ```bash
  npm run tenant:create acme "Acme" admin@acme.example "Acme Admin" 'TempPass123!'
  npm run tenant:seed-demo acme 40     # fictional customers, @example.com, 555-01xx phones
  ```
* **Check isolation** against a running dev server:
  `npm run check:tenant-isolation [http://localhost:3000]`.
* Moving a customer between tenants: update `customers.tenant_id` inside a
  transaction after `set constraints all deferred;` — related rows follow.

### Partner AI agents (MCP endpoint)

A partner's own AI agent can read its tenant's data through an MCP server at
`/api/mcp` (Streamable HTTP, stateless, JSON responses). The partner gets an
API key, not a Supabase key: the app looks the key up, takes the tenant from
it, and runs fixed tools with its own server-side Supabase key, filtered to
that tenant. There is no SQL tool. A key is read-only unless it is given the
`write` scope.

| Tool | Input | Returns |
|---|---|---|
| `find_customer` | phone, email, last_name and/or policy_number | up to 10 matches with `cid` |
| `get_customer` | `cid` | contact, policies (active vehicles/drivers), claims, billing + payments, payment methods (last four), quotes |
| `get_policy` | `policy_number`, cid? | policy, active vehicles and drivers, policyholder (with cid: only that customer's) |
| `get_claim` | `claim_number`, cid? | claim, policy, vehicle, customer (with cid: only that customer's; agents should always pass it) |
| `list_policies` | `cid` | the customer's policies: number, type, status, dates |
| `list_vehicles` | `cid` | active vehicles on active auto policies, auto policy numbers, mailing address |
| `list_drivers` | `cid`, removable_only? | active drivers on active auto policies, each with `removable` |
| `list_claims` | `cid`, limit? (10, max 25) | the customer's claims, newest loss first |
| `update_mailing_address` *(write)* | `cid`, street, city, state?, zip, country? | new and previous address |
| `add_vehicle` *(write)* | `cid`, year, make, model, trim?, vin?, usage?, annual_mileage?, ownership?, lienholder_name?, garaging_address?, policy_number? | the new vehicle (garaged at the mailing address unless given) |
| `update_vehicle` *(write)* | `cid`, `vehicle_id`, any of vin / trim / usage / annual_mileage / ownership / lienholder_name / garaging_address | the updated vehicle |
| `remove_vehicle` *(write)* | `cid`, `vehicle_id` | marks it inactive (soft delete); refuses the last vehicle on a policy |
| `log_auth_event` *(write)* | event_type, result, cid?, delivery_method? | logs an identity-verification event (Activity log); no cid for "no account" |
| `add_driver` *(write)* | `cid`, first_name, last_name, date_of_birth (YYYY-MM-DD, 14+), relationship (spouse/child/parent/other), license_number?, license_state?, primary_vehicle_id?, policy_number? | the new driver (`parent` is stored as `other`) |
| `remove_driver` *(write)* | `cid`, `driver_id` | marks it inactive; refuses the policyholder (`self` / primary named insured) |
| `file_claim` *(write)* | `cid`, vehicle_id? (required if >1 vehicle), loss_type (collision/comprehensive/glass/theft/vandalism/weather/water_damage/other), loss_date, loss_description, loss_location, police_report_number? | the claim: `CLM-######`, status `reported`, adjuster Sarah Mitchell (auto FNOL only) |

Write tools check that the customer is in the key's tenant and that the
vehicle / driver is active on one of that customer's active auto policies.
They mirror the Talkdesk agents' SQL (same soft deletes, claim number format
and default adjuster), so the agents can switch from `execute_sql` to
`crestline_action` without behaviour changes. Each write
is logged (`mcp_write` lines in the Vercel function logs, with the key id).

Requires migration `20261213000000_tenant_api_keys.sql`.

```bash
npm run mcp:key-create accenture "Accenture Talkdesk demo"   # read-only; prints the key ONCE
npm run mcp:key-create -- accenture "Accenture writer" --write   # read + write tools (note the --)
npm run mcp:key-list [accenture]
npm run mcp:key-scopes <key-id | crk_prefix> read,write      # or: read
npm run mcp:key-revoke <key-id | crk_prefix>                 # stops working on the next request
npm run check:mcp-isolation [http://localhost:3000]          # temp keys, cross-tenant read+write probes;
                                                             # also runs the write tools on one fictional
                                                             # @example.com customer and restores it
```

Give the partner:

```
MCP URL:  https://<your deployment>/api/mcp          (one MCP tool per operation)
     or:  https://<your deployment>/api/mcp/single   (one tool; for Talkdesk)
Header:   Authorization: Bearer crk_...
```

**Single-tool endpoint (`/api/mcp/single`).** Talkdesk needs a separate skill
per MCP tool and caps the number of tools, so this endpoint exposes just one
tool, `crestline_action`, in place of Supabase's `execute_sql`:

| Param | Value |
|---|---|
| `action` | one of the tool names above (a read-only key lists only the read ones) |
| `params` | JSON object as a string, e.g. `{"phone":"+15125550101"}`; `customer_id` is accepted for `cid` |

The tool's description lists every action and its parameters. The server
validates `params` against the action's schema and runs the same handler as
`/api/mcp`, with the same tenant and scope checks. It does not accept SQL.
`npm run check:mcp-isolation -- <url> --single` runs the full test through it.

Only the key's sha256 is stored; a lost key can't be shown again — revoke it
and create a new one. One partner can have several keys (e.g. demo + test).

## Project layout

```
src/
├─ app/                       # Next.js App Router — route handlers are thin
│  ├─ admin/agents/           # Admin-only agent management (list, new, [id]/edit)
│  ├─ admin/customers/        # Admin-only pages (new, [cid]/edit)
│  ├─ api/admin/agents/       # Agent CRUD + reset-password APIs
│  ├─ api/admin/customers/    # Customer CRUD APIs
│  ├─ api/auth/               # login, logout, me, change-password
│  ├─ customers/[id]/         # Customer 360
│  └─ <route>/page.tsx        # Wraps the matching view component
├─ views/                     # Page components (BookOverview, Customer360, …)
│  └─ admin/                  # AdminGate, AgentList, NewAgent, EditAgent, …
├─ components/                # Shared UI (layout/, shared/, charts/)
├─ hooks/                     # useCustomer360, useSessionAgent
├─ lib/
│  ├─ auth.ts                 # JWT sign/verify, session cookie helpers
│  ├─ auth-server.ts          # bcrypt hashPassword / verifyPassword
│  ├─ admin-guard.ts          # requireAdmin() for API routes
│  ├─ supabase-server.ts      # server-only service-role client (the only Supabase client)
│  ├─ session.ts              # requireSession() for API routes
│  ├─ data/queries.ts         # every customer-data read, used by /api/data/*
│  ├─ api-client.ts           # browser helper: getJSON('/api/data/...')
│  ├─ synthetic-customer.ts   # generator for admin customer-create
│  └─ types.ts, format.ts, …
└─ middleware.ts              # Cookie check + redirect to /login on every route
scripts/
├─ admin-create-agent.ts      # npm run admin:create-agent
└─ admin-set-password.ts      # npm run admin:set-password
```

Path alias: `@/*` → `src/*`. Folder named `views/` (not `pages/`) to
avoid colliding with the legacy Next Pages Router.

## Demo narrative flows

**A — OTP + past-due callback.** `/` → delinquency watchlist → click
past-due customer → Customer 360 left rail amber-pulses, Auth strip
shows recent OTP success, Billing tab shows failed payment + Retry CTA.

**B — FNOL intake.** `/claims` → new `reported` claim at top of Kanban
→ drawer opens with adjuster + linked vehicle → jump to linked Customer
360.

**C — Renewal radar.** `/policies` → `≤ 45d` filter → rows highlight in
amber — click to drill into the policy card.
