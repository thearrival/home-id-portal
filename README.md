# Home-ID Employee Portal

A secure internal portal where Home-ID employees submit invoices, expenses, supplier/customer documents, purchase and sales orders, quotations, delivery and import/export paperwork, contracts and project files; follow their approval status; and have approved records written into the ERP/CRM.

**Status: working review build.** Authentication, RBAC, forms, private uploads, the approval workflow, the dashboard, CSV export, user administration, the audit trail and the ERP sync boundary are implemented and tested. The final ERP/CRM connection needs the API, database and authentication details of the existing Home ID systems.

---

## What works

- **Accounts & access** — individual users, scrypt password hashing, server-side sessions, CSRF protection, login rate limiting, role-based access control.
- **Roles** — `employee`, `manager`, `finance`, `admin`.
- **Submission types** (14) — purchase invoice, sales invoice, expense/payment request, supplier information, customer information, purchase order, sales order, quotation, delivery note/shipping, import/export document, contract, project expense/document, administrative request, other.
- **Private documents** — PDF, DOCX, XLSX, CSV, TXT, JPG, PNG, WEBP; magic-byte validation, size/count limits, random stored names, SHA-256 fingerprints, authenticated download only.
- **Workflow** — `draft → submitted → under review → approved / rejected → completed`, with role-aware transitions, comments and an event timeline.
- **ERP/CRM sync boundary** — idempotent writes, an `erp_links` ledger, duplicate protection, retry on failure. A mock adapter is included so the full flow works today.
- **Dashboard** — counts, pending approvals, approved/rejected, document value, department and employee breakdowns, six-month chart, recent activity.
- **Lists** — search, status/type/department filters, sorting, pagination, CSV export.
- **Admin** — create accounts, change roles/departments, enable/disable users, audit trail.
- **Notifications** — in-app notifications for approvals, rejections and comments.
- **UI** — responsive sidebar layout, accessible forms and tables, strict CSP, security headers.

## Requirements

- Node.js **22+** (uses the built-in `node:sqlite`). No external database is required.
- Windows, macOS or Linux.

## Quick start

```bash
npm install
npm run seed      # creates the demo users and sample data (development only)
npm start
```

Open **http://localhost:4000**.

### Demo accounts (created by `npm run seed`)

| Role | Email | Password |
|---|---|---|
| Admin | `admin@home-id.local` | `Admin!2345` |
| Manager (Projects) | `manager@home-id.local` | `Manager!2345` |
| Finance | `finance@home-id.local` | `Finance!2345` |
| Employee (Procurement) | `employee@home-id.local` | `Employee!2345` |
| Employee (Design) | `design@home-id.local` | `Designer!2345` |

> Change or delete these before any real deployment. On production, create the first administrator with `npm run create-admin -- "Full name" email@home-id.sa "StrongPassword!1"` instead of seeding.

## Scripts

| Command | What it does |
|---|---|
| `npm start` | Start the portal |
| `npm run dev` | Start with file watching |
| `npm run seed` | Create demo users and sample data if the database is empty |
| `npm test` | Integration test suite (31 checks) |
| `npm run backup` | Consistent SQLite + uploads backup into `backups/<timestamp>/` |
| `npm run create-admin -- "Name" email "Password!1"` | Create an administrator without demo data |

## Project structure

```
server.js              HTTP routes, middleware, auth, uploads, workflow, admin
src/
  config.js            Paths, port, limits, environment
  db.js                SQLite connection and schema bootstrap
  schema.sql           Tables and indexes
  auth.js              Password hashing, sessions, password policy
  catalog.js           Submission types, statuses, departments
  erp.js               ERP/CRM adapter contract + mock + sync ledger
  notify.js            In-app notifications
  seed.js              Development users and sample records
  util.js              Escaping, formatting, icons
  views.js             Server-rendered pages
public/                CSS, JS, brand assets, favicon
tests/api.test.js      End-to-end HTTP tests
scripts/               Backup and admin bootstrap
```

## Configuration

Copy `.env.example` to `.env`. `npm start` loads it automatically (`--env-file-if-exists`).

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default `4000`) |
| `NODE_ENV` | `production` enables secure cookies, HSTS and proxy trust |
| `PORTAL_DATA_DIR` | SQLite database directory (default `./data`) |
| `PORTAL_UPLOAD_DIR` | Private upload directory (default `./uploads`) |
| `ERP_MODE` | `mock` (default) or `live` |
| `ERP_BASE_URL`, `ERP_API_KEY` | Real ERP/CRM connection values |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Outgoing mail server |
| `SMTP_USER`, `SMTP_PASS` | Mailbox credentials |
| `MAIL_TO`, `MAIL_FROM` | Notification recipient (default `info@home-idgroup.com`) and sender |

## Security notes

- Passwords are hashed with `scrypt` and a per-user salt.
- Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production.
- All state-changing forms require a per-session CSRF token.
- Uploads are private, size/type limited, magic-byte checked, randomly named and served only through an authorised download route.
- The UI uses a strict Content-Security-Policy (no inline scripts or styles), `nosniff`, `DENY` framing and a no-referrer policy.
- Every user is scoped to their own submissions, their department (managers), or the whole company (finance/admin).
- Sensitive actions are written to the audit log.

## ERP/CRM integration

`src/erp.js` defines the adapter. In `mock` mode it writes to a local `erp_records` table so the whole flow is demonstrable. To connect the real system:

1. Get the ERP/CRM API base URL, authentication method and the module/endpoint for each document type.
2. Implement `writeToErp(submission)` with an HTTP client.
3. Keep the `HID-SUB-<id>` idempotency key so retries never duplicate records.
4. Map supplier, customer and project IDs to the ERP master-data IDs (currently local directory IDs).
5. Set `ERP_MODE=live` and the connection variables.

The portal is intentionally built around this boundary rather than as an isolated file store.

## Deployment notes

- The app needs a **Node-capable host** and a subdomain such as `portal.homeid.com`, with HTTPS.
- The current Home-ID hosting is shared Hostinger hosting; confirm it allows a persistent Node.js application before deploying there, or use a VPS/Node host.
- Keep `uploads/` and `data/` outside the public web root (they already are).
- Run `npm run backup` on a schedule and keep off-server copies.
- Set `NODE_ENV=production` behind HTTPS.

## Known limitations / next steps

- The UI is English-only; an Arabic/RTL interface is the next localisation step.
- Email delivery is wired through SMTP to `info@home-idgroup.com`; it needs the mailbox SMTP credentials to send.
- No virus scanning (magic-byte and type validation only).
- No SSO / Active Directory yet.
- Documents cannot be edited after creation (owners can resubmit rejected submissions and comment; drafts can be submitted).
- The real ERP/CRM adapter is pending the Home ID system details.
