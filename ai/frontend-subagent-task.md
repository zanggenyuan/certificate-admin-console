# Task given to the frontend subagent (S2)

Verbatim arguments of the `sessions_spawn` call made by the lead session, extracted by `ai/scripts/package_evidence.py` from the S1 transcript (after the redactions listed in `ai/redaction-log.md`). The follow-up messages between the two agents are in both transcripts.

## Spawn at 11:07:28

**task**

````
You are the FRONTEND engineer subagent for a timed technical assessment build. Work only inside /Users/[REDACTED: local username]/Documents/certificate-admin-console (already a git repo on branch `main`, first commit done by the lead). Another agent (the lead) is building the BACKEND concurrently in the same working tree but in different paths (src/, scripts/, test/, root files). You only own `web/**`.

## Context
- Product: "Certificate Admin Console" for a multi-tenant training platform (Ocean AI Labs assessment). Tenant admins review course completions, issue certificates in bulk, revoke them, and export certificate data as CSV. Read `/tmp/interview/prd.txt` sections "3. Required Product Scope" and "4. Acceptance Scenarios" first (plain text of the PRD) — the UX requirements you must satisfy are: actor selection, search by learner name or serial number, pagination, sorting, loading/empty/error states, bulk issue with duplicate-submission disabled + operation status + per-learner outcomes (issued / skipped with reason / failed), certificate detail with tenant-local issue date + status + revocation with confirmation + audit history, CSV export preserving current search and sort.
- HARD TIME BUDGET: finish ALL commits by 11:36 Asia/Shanghai (it is ~11:09 now). Run `date` at your start and print it again at the end. Prioritise: working list → detail/revoke → bulk issue → export. Polish last.
- The root `npm install` (npm workspaces) is currently running. `web/package.json` already exists (React 18, Vite 6, TypeScript, scripts: dev / build / preview / typecheck). Do NOT add dependencies unless absolutely unavoidable — plain CSS, no UI kit, no router, no state library.
- This session will be exported verbatim as assessment evidence ("complete AI interaction exports"). Do not curate your output; if you make a mistake, fix it and say so in your final report.

## What to create (all under web/)
- `web/index.html`, `web/vite.config.ts` (root = web, build outDir `dist`, dev server port 5173 with proxy `/api` → `http://localhost:3000`), `web/tsconfig.json` (strict, `jsx: react-jsx`, DOM lib, `moduleResolution: Bundler`, `allowImportingTsExtensions`, `noEmit`, include `src`, `types: ["vite/client"]`), `web/src/**`.
- In production the backend serves `web/dist` from the same origin, so use relative API paths (`/api/...`) — never hard-code a host.

## API contract (the backend is being built to exactly this; code against it)
Base: `/api`. Every request must carry the actor header `X-Actor-Token: <token>` (except /api/health). Missing/invalid token → 401. Error envelope everywhere: `{ "error": "<code>", "message": "<human text>", "details"?: object }`. Codes include `unauthorized`, `validation_error`, `not_found`, `idempotency_key_conflict`.

Demo actors for the selector (hard-code in `web/src/actors.ts`; this is explicitly a demo harness, the PRD says no login UI):
- `{ email: "alice@east.test", displayName: "Alice", token: "***", tenant: "East", timezone: "Australia/Sydney" }`
- `{ email: "bob@west.test", displayName: "Bob", token: "***", tenant: "West", timezone: "Australia/Perth" }`
The selected actor is kept in localStorage and every view refetches when it changes. Show the current tenant + timezone prominently.

Types:
```ts
type CertificateStatus = "ACTIVE" | "REVOKED";
interface Certificate {
  id: number; serialNumber: string; status: CertificateStatus;
  issuedAtUtc: string;              // ISO-8601 UTC
  issuedLocalDate: string;          // "YYYY-MM-DD" in the tenant timezone
  issuedLocalTime: string;          // "HH:mm"
  issuedLocalDateTime: string;      // "YYYY-MM-DD HH:mm"
  timezone: string;                 // IANA zone of the tenant
  course: { id: number; title: string };
  learner: { id: number; name: string };
  revokedAtUtc: string | null; revokedBy: string | null; revokeReason: string | null;
}
interface AuditEvent { id: number; action: "ISSUED" | "REVOKED"; occurredAtUtc: string; occurredLocalDateTime: string; actorEmail: string | null; details: Record<string, unknown> | null; }
```
Endpoints:
1. `GET /api/health` → `{status:"ok"}` (no auth) — use it for a "API unreachable" banner if you like.
2. `GET /api/me` → `{ actor: { id, email, displayName }, tenant: { id, name, timezone } }`.
3. `GET /api/courses` → `{ items: [{ id, title, enrollmentCounts: { completed, inProgress, activeCertified } }] }` (tenant-scoped; used for the course filter and the bulk-issue course picker).
4. `GET /api/certificates?search=&courseId=&status=&sortBy=&order=&page=&pageSize=` → `{ items: Certificate[], page, pageSize, totalItems, totalPages, tenant: {id,name,timezone} }`.
   - `search` matches learner name OR serial number (case-insensitive substring). `status` ∈ `ACTIVE|REVOKED` or empty. `sortBy` ∈ `issueDate | learnerName | serialNumber | courseTitle` (default `issueDate`), `order` ∈ `asc | desc` (default `desc`). `page` ≥ 1, `pageSize` default 20 (allow 5/10/20/50). Invalid values → 400.
5. `GET /api/certificates/:id` → `{ certificate: Certificate & { auditEvents: AuditEvent[] } }`; 404 `{error:"not_found"}` for unknown ids (also used for other tenants' ids).
6. `POST /api/certificates/:id/revoke` body `{ reason?: string }` → 200 `{ certificate: <same shape as detail>, alreadyRevoked: boolean }`. Repeating a revoke is safe (no duplicate audit event).
7. `POST /api/certificates/bulk-issue` — headers: `Content-Type: application/json` and `X-Idempotency-Key: <key>` (also accepts `Idempotency-Key`). Body: `{ courseId: number }`.
   → 201 on first execution, 200 when the same key+payload is replayed: `{ operation: { id, idempotencyKey, courseId, status: "COMPLETED", replayed: boolean, createdAt: string, completedAt: string }, summary: { issued: number, skipped: number, failed: number, total: number }, outcomes: [{ learnerId, learnerName, outcome: "issued" | "skipped" | "failed", reason?: "not_completed" | "already_certified", certificateId?: number, serialNumber?: string, error?: string }] }`.
   → 409 `{error:"idempotency_key_conflict"}` when the key is reused with a different payload. 400 when key/courseId missing. 404 `{error:"not_found"}` when the course does not exist in the actor's tenant.
   UI rule: generate one idempotency key (crypto.randomUUID()) per user intent; if the request fails with a network/5xx error offer a "Retry" that RE-USES the same key; a new click on the main button after a completed/failed operation uses a new key. Disable the button while a request is in flight (no duplicate submission) and show operation status ("Issuing…", then "Completed — issued X, skipped Y, failed Z", or error). Show the per-learner outcomes in a table grouped/filterable by outcome with the skip reason.
8. `GET /api/certificates/export.csv?search=&courseId=&status=&sortBy=&order=` → `text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="..."`. Same filters/sort as the list, NO pagination (all matching rows). Columns: `learner_name,course_title,serial_number,issue_date,issued_at_local`. Because of the custom header you must download via fetch → blob → object URL, not a plain link. Disable the button + show "Exporting…" while in flight; surface errors.

## UX requirements (keep it clean, compact admin-console styling with plain CSS; responsive enough)
- App header: title "Certificate Admin Console", actor `<select>` (Alice — East · Australia/Sydney / Bob — West · Australia/Perth), tenant + timezone badge.
- List page: search input (debounced ~300 ms, clears properly), course filter, status filter, sortable columns (click header toggles asc/desc; indicate current sort), pagination (prev/next, page x of y, total count, page-size selector). Show per row: serial, course, learner, issue date (use `issuedLocalDateTime`), status badge. Row click opens the detail. Must visibly implement: loading state (spinner/skeleton), empty state ("No certificates match…" with hint), error state (message + Retry button). 401 (bad token) should be surfaced too.
- Detail (side panel or modal): serial, course, learner, tenant-local issue date+time with timezone label, status, revocation info if any, audit history list (ISSUED/REVOKED with local time + actor), and a "Revoke certificate" button enabled only when status is ACTIVE. Revocation requires an explicit confirmation step (dialog: optional reason + Confirm/Cancel). After success refresh the detail and the list.
- Bulk issue section (page or modal): course `<select>` (from /api/courses, show the counts), "Issue certificates" button, status line, outcomes table (with counts). After completion refresh the list.
- Export button in the list toolbar: "Export CSV" — uses the CURRENT search/filter/sort state.
- Accessibility basics: labels for inputs, buttons are `<button>`, keyboard-operable dialogs.

## Git rules (critical — another agent commits concurrently on other paths)
- Only ever stage with `git add web` (or explicit web/ paths). Never `git add -A`, never `git add .`, never `git commit -a`. Before each commit run `git status --short` and confirm only `web/` files are staged (`git diff --cached --name-only` must show only web/ paths).
- If `.git/index.lock` exists, wait 5 seconds and retry (max ~6 tries). Never delete the lock file. Never amend, rebase, reset, stash, or touch files outside `web/`. If you believe a root file must change, do NOT change it — report it in your final message.
- Make one isolated commit per feature, in this order, with exactly these messages:
  1. `feat(web): app shell, actor selector and typed API client`
  2. `feat(web): certificate list with search, filters, sorting, pagination and loading/empty/error states`
  3. `feat(web): certificate detail with revoke confirmation and audit history`
  4. `feat(web): bulk issue panel with disabled duplicate submission, status and per-learner outcomes`
  5. `feat(web): CSV export preserving current search and sort`
  Commit as soon as each feature is coherent, even if later polish follows (polish may go into the same feature commit if not yet committed, otherwise a final `chore(web): polish and fixes` commit).
- Before each commit: `npm run typecheck -w web` and `npm run build -w web` must pass (wait until `node_modules/.bin/vite` exists — the root install is in progress; poll every ~15 s, max 3 min — write code in the meantime).

## Verification (do what you can, report precisely what was and was not verified)
- Once `curl -s localhost:3000/api/health` returns `{"status":"ok"}` (the backend may take ~15 min to come up), start `npm run dev -w web` (background), then curl the proxy with the header, e.g. `curl -s -H 'X-Actor-Token: alice-demo-token' 'localhost:5173/api/certificates?pageSize=5'`, and adjust to any real response differences (the contract above is authoritative for the backend, but confirm). If a browser tool is available to you, do a quick UI smoke test of the main flows; otherwise say so.
- Final message must include: `date` output, the list of your commits (`git log --oneline -- web/ | head`), what was verified and how, known gaps/defects, and any mistakes you made and how you fixed them (be honest — this feeds the assessment's decision log).
````
**taskName**

```
frontend-build
```
**label**

```
Frontend: React certificate console
```
**visible**

```
true
```
**context**

```
isolated
```
**runTimeoutSeconds**

```
1800
```
