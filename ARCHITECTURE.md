# Home-ID Portal — Architecture

## 1. Purpose & boundary

The portal is the employee-facing entry point for business documents. It owns:

- authentication and authorisation,
- form capture and validation,
- private document storage,
- the approval workflow and its history,
- the ERP/CRM synchronisation boundary.

It does **not** replace the ERP/CRM. Accounting, master data and the financial ledger stay in the existing systems; the portal writes traceable records into them.

```
Employee ──HTTPS──► Portal (Node/Express) ──► SQLite (portal state)
                              │                     │
                              │                     └─ private uploads/
                              └── adapter ──► Home ID ERP / CRM (source of truth)
```

## 2. Roles

| Capability | Employee | Manager | Finance | Admin |
|---|---|---|---|---|
| Submit documents | ✓ | ✓ | ✓ | ✓ |
| View own submissions | ✓ | ✓ | ✓ | ✓ |
| View department submissions | | ✓ | | |
| View all submissions | | | ✓ | ✓ |
| Review / approve / reject | | own department | all | all |
| Retry a failed ERP sync | | | ✓ | ✓ |
| Export CSV | | department | all | all |
| Manage users & roles | | | | ✓ |
| View audit trail | | | | ✓ |

Managers can also see their own submissions outside their department. Scope is enforced in every list query and in every detail/download route.

## 3. Data model

| Table | Purpose |
|---|---|
| `users` | Employees, role, department, password hash, active flag |
| `sessions` | Server-side sessions with CSRF token, expiry, IP and user agent |
| `suppliers`, `customers` | Master data mirrored from / matched to the ERP |
| `projects` | Project codes linked to customers |
| `submissions` | The document header: type, amount, parties, project, owner, status, ERP status |
| `documents` | Private files: random stored name, original name, MIME, size, SHA-256 |
| `submission_events` | Immutable per-submission timeline |
| `comments` | Reviewer/employee conversation |
| `notifications` | In-app messages per user |
| `erp_links` | One row per synced submission: module, ERP record, idempotency key, payload hash |
| `erp_records` | Mock ERP ledger (replaced by the real ERP in production) |
| `audit_log` | Security-relevant actions with actor, IP and user agent |

SQLite runs in WAL mode with foreign keys enabled. Uploads live outside the web root.

## 4. Submission lifecycle

```
draft ──(owner)──► submitted ──(reviewer)──► under_review ──┬──(reviewer)──► approved ──► completed
                                                            └──(reviewer)──► rejected ──(owner)──► submitted
```

- Only the owner can move a draft or rejected submission forward.
- Only a reviewer (manager in the same department, finance or admin) can start a review, approve or reject.
- A rejection requires a written note.
- Approval triggers the ERP sync. A successful sync moves the record to `completed`; a failed sync leaves it `approved` with `erp_status = error`, a timeline entry and a retry button for finance/admin.

## 5. ERP/CRM sync

1. Reviewer approves → `syncSubmission(id)`.
2. The adapter builds the payload and derives the idempotency key `HID-SUB-<submission id>`.
3. `erp_records` is checked for that key. If it exists, the existing ERP record is linked instead of creating a duplicate.
4. The ERP write happens and the record reference is stored.
5. `erp_links` is written with the payload hash, and the submission becomes `completed`.
6. Any error rolls the transaction back, sets `erp_status = error` and records the failure.

The production adapter must be authenticated, idempotent and must validate master-data IDs before writing. External HTTP calls should eventually move to an outbox/queue so a slow ERP does not hold a database transaction.

## 6. Security controls

- **Passwords:** scrypt, 64-byte hash, random salt, minimum length/complexity policy.
- **Sessions:** 32-byte random IDs, server-side expiry (12 h), HttpOnly/SameSite cookies, Secure in production, rotated on login.
- **CSRF:** per-session token required on every state-changing form; double-submit token on the login form.
- **Rate limiting:** login attempts per IP + email.
- **Authorisation:** central scope and `canView` / `canReview` checks, plus server-side transition validation.
- **Uploads:** extension allow-list, magic-byte validation, 15 MB/5 file limits, random names, private directory, authenticated download, `nosniff`.
- **Headers:** strict CSP (no inline code), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
- **Audit:** login, logout, user changes, submission creation/status, ERP retries, document downloads.
- **SQL:** all statements are parameterised.

## 7. Deployment topology

- Subdomain: `portal.homeid.com` (or another approved host).
- A Node-capable host with a persistent process, HTTPS and a writable data directory.
- `data/portal.db` and `uploads/` on persistent storage, backed up regularly.
- `NODE_ENV=production`, `ERP_MODE=live` once the adapter exists.
- Shared hosting must be confirmed to support a persistent Node application; otherwise use a VPS/Node host and point the subdomain to it.

## 8. Open decisions for Home-ID

1. ERP/CRM API documentation, authentication, endpoints and module mapping.
2. Master-data ownership: are suppliers, customers and projects created in the ERP and mirrored here?
3. Approval matrix: does it depend on amount, department or document type?
4. SSO / Active Directory, or portal-managed passwords?
5. Email provider for notifications and password resets.
6. Document retention and legal requirements.
7. Arabic UI requirement (the data model is UTF-8; the interface is currently English).
8. Hosting location for the Node application and the final subdomain.
