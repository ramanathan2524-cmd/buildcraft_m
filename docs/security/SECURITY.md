# BuildCraft — Security Architecture

_Phase 0 deliverable. Security is implemented from Phase 1 and continuously
verified. This document is normative._

## 1. Principles

- **Deny by default.** No access without an explicit, server-verified grant.
- **Backend enforcement is the control.** Hiding a UI element is never a control.
- **Defense in depth.** App-layer authorization **and** Postgres RLS.
- **Least privilege.** Restricted DB role; scoped Vercel/Supabase/GitHub roles.
- **Privacy by design.** Collect only what's needed; no hidden tracking.

## 2. Tenant & project isolation

1. Every tenant-owned operation requires a resolved `org_id`.
2. Active membership is verified **in the DB**, independent of token claims.
3. Project-scoped resources require a valid `project_members` row or an explicit
   org-level capability via `access_grants`.
4. Tenant context is set with `SET LOCAL` **inside the same transaction** as the
   protected queries (pooling-safe). Session-level context is never relied on.
5. RLS policies scope reads/writes by `app.current_org`; the runtime role
   (`buildcraft_runtime`) cannot bypass RLS (not owner, not service role).
6. Tenant + authorization scope is included in all cache keys.
7. Isolation is enforced in **search, exports, files, AI retrieval, background
   jobs, and Realtime subscriptions** — not just REST handlers.
8. No cross-tenant object references; IDOR-resistant (ownership checked on every
   resource fetch, never trust a client-supplied id alone).

## 3. Authentication & sessions

- Supabase Auth; official SDKs; no custom password hashing / OTP / token issuance.
- Short-lived access tokens; refresh rotation + reuse protection.
- Independent membership check for sensitive actions (don't assume sign-out
  instantly invalidates issued access tokens).
- OTP: expiry, attempt limits, resend cooldown, abuse detection, enumeration
  protection. Stronger auth (MFA) for admins and sensitive operations.
- **Never** auto-assign a newly verified phone/email to an org or grant worker
  access. New users without memberships get restricted onboarding only.
- No universal OTP / auth bypass in hosted environments.

## 4. Application security (OWASP API/App Top 10)

Strict input validation (DTO + schema), parameterized queries only, output
encoding, request size limits, rate limiting (atomic, Postgres-backed), auth
abuse protection, secure headers, CSRF protection where cookies are used,
restrictive CORS, SSRF protection (allowlist outbound), dependency + secret
scanning, SAST, SBOM, security event monitoring, log redaction, TLS, encryption
at rest, key rotation, admin MFA, secure recovery.

Mobile: OWASP MASVS/MASTG as verification references.

## 5. File security

- Private buckets only; never permanent public URLs for drawings/invoices/
  photos/documents.
- Two-stage upload: reserve tenant/project-scoped object → finalize after
  existence, size, ownership, checksum, MIME/content validation, scan status.
- Unverified content is quarantined and invisible to others. If malware scanning
  is unavailable on the free stack, the shared-file feature stays **gated**
  rather than claiming a clean scan.
- Short-lived signed URLs (bearer credentials) or authenticated object access.
- Access/download audit trails; file checksums; metadata validation; versioning.

## 6. Mobile security

Platform secure storage for credentials; encrypted offline DB + attachments; no
sensitive data in logs; app-switcher preview protection; session revocation;
local cache wipe; configurable offline-authorization expiry. Rooted-device /
attestation / GPS-spoofing signals are **risk signals, not proof**.

## 7. Realtime security

Private channels + authorization policies. Tests cover unauthorized subscription,
membership revocation, stale tokens. Publish minimal event identifiers; fetch
protected content through authorized APIs.

## 8. AI security

Server-side credentials only; tenant + document-level authorization in retrieval
queries; uploaded/retrieved text treated as **untrusted data, never system
instructions**; prompt-injection defenses; sensitive-data filtering before any
provider call; per-org budgets + usage limits; audit logging; data-retention
controls. AI cannot approve expenses, modify financial records, release payments,
run shell/DB, or make arbitrary outbound requests.

## 9. Regression tests for known-class vulnerabilities (spec §15)

These MUST have automated regression tests before the related feature is "done":

1. OTP login without valid membership ⇒ no access.
2. Missing company context ⇒ deny (never remove tenant restrictions).
3. Clients ⇒ only explicitly authorized projects + published info.
4. Workers ⇒ own attendance + assigned projects.
5. Site engineers ⇒ attendance capability without manager privileges.
6. UI actions ↔ backend permissions consistent.
7. Contractors ⇒ authorized progress access only.
8. Workers & contractors ⇒ can report safety incidents.
9. Device tokens ⇒ stored, rotated, removed securely.
10. Production SMS validated before OTP enabled.
11. Uploaded files ⇒ never public by default.
12. Approval workflows ⇒ real backend before shown as enabled.
13. Actual photo files uploaded (not just metadata).
14. Server validation errors ⇒ not misclassified as offline errors.
15. One failed sync item ⇒ doesn't block unrelated queued ops.
16. Sessions refresh securely.
17. Cross-tenant access fails across APIs, downloads, notifications, search, AI.
18. Revoked memberships ⇒ prevent subsequent sync.

See the test plan in [docs/phases/BACKLOG.md](../phases/BACKLOG.md) and
`tests/`.

## 10. Secrets

`.env.example` placeholders only. No DB passwords, privileged Supabase keys,
signing keys, Firebase service accounts, or AI keys in Flutter builds, public
Next.js env, source control, or logs. Public client keys are not authz controls.
