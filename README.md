# Certificate Admin Console

Internal admin console for a multi-tenant training platform. Tenant admins review course
completions, issue certificates in bulk, revoke them, and export certificate data as CSV.

Built from scratch with AI assistance for the Ocean AI Labs Beijing Technical Interview Assessment
(Certificate Admin Console, version 20261102). See `AGENTS.md` for the AI instruction file kept in
git and `ai/` for the complete AI interaction evidence.

## Stack

| Layer | Choice |
|---|---|
| API | Node 24, TypeScript, [Fastify](https://fastify.dev) 5 |
| Database | SQLite through the built-in `node:sqlite` module (WAL mode), behind `src/db/` |
| Web | React 18 + Vite 6 + TypeScript, plain CSS (no UI kit, router or state library) |
| Tests | `node --test` + Fastify `inject()` on an in-memory SQLite database |

Requirements: Node **>= 22.13** (`node:sqlite` and `--disable-warning` flags), npm. No other
runtime dependency; nothing to compile.

## One-command startup

```bash
npm start
```

This single command (see `scripts/start.ts`):

1. runs `npm install` if `node_modules/` is missing (declared dependencies, lockfile committed),
2. builds the React app into `web/dist` (`SKIP_BUILD=1` reuses an existing build),
3. creates, migrates and **seeds the demo dataset** into SQLite on first run (`DB_PATH`, default
   `data/app.db`), and
4. serves API + UI on **http://localhost:3000** (`PORT` to change).

Second command for verification:

```bash
npm run verify        # typecheck + lint + tests (15 tests: A1-A7 acceptance + unit tests)
```

Useful extra commands: `npm run dev` (Vite dev server on :5173 with HMR + API on :3000),
`npm run db:reset` (re-create the default demo dataset), `npm run generate:large` (see A6).

## Actors (no login UI)

Every `/api/*` request except `/api/health` identifies the actor with the header
`X-Actor-Token`. The tenant is always derived from the token on the server; a client can never
choose a tenant. Unknown or missing tokens return `401`.

| Tenant | Timezone | Admin | Token |
|---|---|---|---|
| East | Australia/Sydney | alice@east.test | `alice-demo-token` |
| West | Australia/Perth | bob@west.test | `bob-demo-token` |

In the UI the "Acting as" selector sets this header for all requests.

```bash
export ALICE='X-Actor-Token: alice-demo-token'
export BOB='X-Actor-Token: bob-demo-token'
curl -s -H "$ALICE" localhost:3000/api/me
```

## Demo dataset (seeded on first run)

* Tenants **East** (Australia/Sydney) and **West** (Australia/Perth), admins and tokens as above.
* Both tenants contain the course **Safety 101** and a second course "Forklift Operations", and the
  learner **Alex Lee** (plus 9 more learners).
* Safety 101 in each tenant has **completed** enrollments without a certificate (Priya Nair, Chen
  Wei, Maria Garcia, Grace Liu), **incomplete** enrollments (Sam O'Connor, Fatima Al-Sayed) and
  **already certified** learners (Alex Lee, Tom Becker). Grace Liu holds a REVOKED certificate.
* Local-date fixtures, both issued at the same UTC instant `2026-01-10T13:30:00Z`:
  `EAST-000002` (Alex Lee, East) and `WEST-000002` (Alex Lee, West).

`npm run db:reset` restores this dataset at any time.

## API

| Method & path | Purpose |
|---|---|
| `GET /api/health` | liveness (no token) |
| `GET /api/me` | current actor + tenant (id, name, timezone) |
| `GET /api/courses` | tenant courses with completed / in-progress / active-certified counts |
| `GET /api/courses/:id/issuance-preview` | dry-run of bulk issue: every enrolled learner as eligible / already_certified / not_completed (404 for other tenants' courses) |
| `GET /api/certificates?search=&courseId=&status=&sortBy=&order=&page=&pageSize=` | list; `search` matches learner name **or** serial number; `sortBy` = `issueDate` (default) / `learnerName` / `serialNumber` / `courseTitle`, `order` = `asc` / `desc` (default `desc`); `pageSize` default 20, max 100 |
| `GET /api/certificates/:id` | detail incl. audit history; 404 for unknown **and** other tenants' ids |
| `POST /api/certificates/:id/revoke` `{reason?}` | idempotent revocation |
| `POST /api/certificates/bulk-issue` `{courseId}` + `X-Idempotency-Key` | bulk issue; 201 first run, 200 replay, 409 key reused with another payload |
| `GET /api/certificates/export.csv?search=&courseId=&status=&sortBy=&order=` | CSV of **all** rows matching the current search/sort (no pagination), streamed |

Errors always use `{ "error": "<code>", "message": "<text>", "details"?: {...} }` with codes such as
`unauthorized` (401), `validation_error` (400), `not_found` (404), `idempotency_key_conflict` (409).

CSV columns: `learner_name,course_title,serial_number,issue_date,issued_at_local` where
`issue_date` is the **tenant-local calendar date** (YYYY-MM-DD) and `issued_at_local` the local time
(`YYYY-MM-DD HH:mm`). UTF-8, LF line endings, no BOM.

## Reproducing the acceptance scenarios

All of them are also automated in `test/acceptance.test.ts` (`npm run verify`). The steps below use
a freshly seeded database (`npm run db:reset && npm start`).

### A1 — Tenant isolation (Bob cannot reach East data)

```bash
curl -s -H "$BOB" localhost:3000/api/certificates/2           # East certificate -> 404
curl -s -H "$BOB" localhost:3000/api/certificates/99999       # unknown id -> identical 404 body
curl -s -H "$BOB" 'localhost:3000/api/certificates?pageSize=100' | grep -c EAST-   # 0
curl -s -H "$BOB" localhost:3000/api/certificates/export.csv | grep -c EAST-        # 0
curl -s -H "$BOB" -X POST -H 'Content-Type: application/json' -H 'X-Idempotency-Key: bob-1' \
     -d '{"courseId":1}' localhost:3000/api/certificates/bulk-issue                   # 404, nothing written
```

UI: switch "Acting as" to Bob — only `WEST-*` rows, West courses and West CSV are ever shown.

### A2 — Retry safety (same idempotency key, sequential and concurrent)

```bash
B='localhost:3000/api/certificates/bulk-issue'; J='Content-Type: application/json'
curl -s -X POST -H "$ALICE" -H "$J" -H 'X-Idempotency-Key: retry-demo' -d '{"courseId":1}' $B   # 201: issued 4, skipped 4
curl -s -X POST -H "$ALICE" -H "$J" -H 'X-Idempotency-Key: retry-demo' -d '{"courseId":1}' $B   # 200, replayed: true, same outcomes
for i in 1 2 3 4 5; do curl -s -X POST -H "$ALICE" -H "$J" -H 'X-Idempotency-Key: retry-demo' -d '{"courseId":1}' $B & done; wait
```

Every caller receives the outcome of the same logical operation; the certificate and audit-event
counts do not change after the first call.

### A3 — Key misuse (same key, different payload)

```bash
curl -s -X POST -H "$ALICE" -H "$J" -H 'X-Idempotency-Key: retry-demo' -d '{"courseId":2}' $B
# 409 {"error":"idempotency_key_conflict", ...}; the first result is not overwritten
```

### A4 — Learner outcomes

```bash
curl -s -X POST -H "$BOB" -H "$J" -H 'X-Idempotency-Key: west-1' -d '{"courseId":3}' $B
# issued: Priya Nair, Chen Wei, Maria Garcia, Grace Liu
# skipped(already_certified): Alex Lee, Tom Becker   skipped(not_completed): Sam O'Connor, Fatima Al-Sayed
```

UI: "Bulk issue certificates" → pick a course: the panel immediately lists every enrolled learner
with what will happen (**Will be issued** / **Skipped — already certified** / **Skipped — course not
completed**, see `GET /api/courses/:id/issuance-preview`) → **Issue certificates**. The button is
disabled while the request is in flight, the status line reports the result and the outcomes table
lists every learner with `issued` / `skipped (reason)` / `failed`.

### A5 — DST and tenant-local date

The fixture certificates share the UTC instant `2026-01-10T13:30:00Z`.

* Alice opens `EAST-000002` (or sorts the list by issue date): **Issued 2026-01-11 00:30 (Australia/Sydney)**.
* Bob opens `WEST-000002`: **Issued 2026-01-10 21:30 (Australia/Perth)**.

```bash
curl -s -H "$ALICE" 'localhost:3000/api/certificates?search=EAST-000002' | grep -o '"issuedLocalDateTime":"[^"]*"'
curl -s -H "$ALICE" 'localhost:3000/api/certificates/export.csv?search=EAST-000002'
# Alex Lee,Safety 101,EAST-000002,2026-01-11,2026-01-11 00:30
```

List sorting by issue date and the CSV both use the tenant-local calendar date (stored on the row
when the certificate is issued, computed with the IANA zone through `Intl.DateTimeFormat`).

### A6 — Export growth (100,000 rows)

```bash
npm run generate:large -- --db data/large.db      # 100,000 East certificates in 1.3 s (demo rows untouched)
DB_PATH=data/large.db npm start                   # or omit --db to add them to the default database
Q='search=Bulk%20Learner&sortBy=issueDate&order=asc'
time curl -s -H "$ALICE" "localhost:3000/api/certificates/export.csv?$Q" -o a.csv
time curl -s -H "$ALICE" "localhost:3000/api/certificates/export.csv?$Q" -o b.csv
cmp a.csv b.csv                                   # identical: equal sort keys keep the same relative order
( curl -s -H "$ALICE" "localhost:3000/api/certificates/export.csv?$Q" -o c.csv & ); \
  time curl -s -H "$ALICE" "localhost:3000/api/certificates?$Q&pageSize=20"   # succeeds during the export
```

Measured on the build machine (101,005 East certificates): full exports 0.35–0.65 s (limit 60 s),
two concurrent exports byte-identical, list request answered in 20–117 ms while exports were
streaming. The export iterates the query in batches, yields to the event loop every 500 rows and
honours back-pressure, and the database runs in WAL mode so readers never block readers.

### A7 — Revocation audit

```bash
curl -s -X POST -H "$ALICE" -H "$J" -d '{"reason":"duplicate"}' localhost:3000/api/certificates/3/revoke  # alreadyRevoked: false
curl -s -X POST -H "$ALICE" -H "$J" -d '{"reason":"again"}'     localhost:3000/api/certificates/3/revoke  # alreadyRevoked: true
curl -s -H "$ALICE" localhost:3000/api/certificates/3 | grep -o '"action":"REVOKED"' | wc -l            # 1
```

UI: open a certificate → **Revoke certificate** → confirmation dialog (optional reason) → confirm.
The audit history shows exactly one `REVOKED` event; repeating the request adds none.

## Design notes

* **Tenant isolation.** The `X-Actor-Token` header is resolved by an `onRequest` hook into an actor
  with exactly one tenant. Every SQL statement starts with `tenant_id = ?`; cross-tenant ids and
  courses return the same 404 body as unknown ones (non-revealing).
* **Bulk issue idempotency.** One `BEGIN IMMEDIATE` transaction contains the key lookup, the
  payload-hash comparison, the issuance and the stored outcome. Writers serialise on SQLite's write
  lock, so sequential *and* concurrent retries observe a single logical operation. A partial unique
  index (`WHERE status = 'ACTIVE'`) additionally guarantees at most one active certificate per
  learner and course at the database level. Each issuance writes exactly one audit event in the same
  transaction.
* **Revocation.** Conditional `UPDATE ... WHERE status = 'ACTIVE'` plus one audit insert in one
  transaction; repeats are no-ops that return the current state.
* **Tenant-local dates.** `issued_at_utc` is the source of truth; the tenant-local calendar date and
  time are derived once at issue time and stored on the row, which makes sorting and 100k-row exports
  index-friendly and keeps list and CSV consistent.
* **Streaming export.** The list and the export share one filter/sort builder; `id` is the final
  tie-breaker so the order is total and deterministic.
* **Issuance preview.** `eligibilityOf()` is the single eligibility rule used by both the dry-run
  preview (`GET /api/courses/:id/issuance-preview`) and the real bulk issue, so the two cannot drift.
* **Trade-offs.** A REVOKED certificate does not block re-issuance (only an ACTIVE one does). Revoking
  an already revoked certificate returns 200 with `alreadyRevoked: true` rather than 409. Text cells
  that start with `= + - @` are prefixed with a quote in the CSV to neutralise spreadsheet formulas.

## Project layout

```
src/
  app.ts, server.ts          Fastify app factory + entry point (seed-if-empty, static serving)
  plugins/                   db decorator, actor header hook
  routes/                    me, courses, certificates (list, detail, revoke, bulk-issue, export)
  services/                  certificate query builder, bulk-issue transaction
  db/                        connection + transaction helper, schema, record writers, demo seed
  lib/                       tenant-local dates, CSV, validation helpers, paths
scripts/
  start.ts                   one-command startup     seed.ts   demo data
  generate-large.ts          100,000-row generator
web/                         React app (Vite)        test/     node --test suites
ai/                          AI interaction evidence  written-answers.md  Section 6 (no AI)
```

## AI interaction evidence (PRD section 5)

Read `ai/completeness-declaration.md` first. It lists every AI tool used, the timeline, the
deviations from the PRD (packaging after the hour, the time Section 6 took) and the limitations of
the exports.

```
ai/
  sessions/S1-main-transcript.jsonl                 lead session: every event, in order
  sessions/S1-main-session-part*.md                  the same, rendered for reading
  sessions/S2-frontend-subagent-transcript.jsonl     frontend subagent spawned by the lead
  sessions/S2-frontend-subagent-session-part*.md
  sessions/native/*-trajectory/                     OpenClaw's native export-trajectory bundles
  session-index.csv                                 one row per session
  commit-session-map.csv                            every commit -> the AI session that made it
  commit-hash-map.csv                               old -> new hash after the author-e-mail change
  decision-log.md                                   accepted / corrected / trade-off decisions
  completeness-declaration.md                       tools, timeline, deviations, limitations
  redaction-log.md                                  what was replaced or omitted, with counts
  frontend-subagent-task.md                         the task given to the subagent
  instructions/agent-workspace-AGENTS.md            the agent's general workspace instructions
  scripts/package_evidence.py                       regenerates the exports from the session store
written-answers.md                                Section 6 answers, copied verbatim (no AI)
AGENTS.md                                         project rules for AI agents, in git since the first commit
```

The transcripts are complete for user prompts, visible assistant messages, tool calls (commands
and file contents) and tool results. Hidden model reasoning is omitted and a narrow set of private
terms is redacted; both are counted per file in `ai/redaction-log.md`. Commit hashes quoted in the
transcripts differ from the repository because the author e-mail of all commits was changed before
the first push (`ai/commit-hash-map.csv`).

## Known defects, limitations and unfinished work

* **`node:sqlite` is experimental** in Node 24 (stability "release candidate"). It is isolated
  behind `src/db/` so switching to `better-sqlite3` is a small change. Requires Node >= 22.13.
* **Per-learner `failed` outcome** is implemented (savepoint per learner, error captured, batch
  continues) but no acceptance test forces a failure; with SQLite it can only be triggered by an
  unexpected constraint violation.
* **Single process.** Idempotency and serial numbers rely on SQLite's write lock, which is correct
  for any number of processes but was only exercised in one process. No horizontal scale-out story
  (not in scope).
* **Export is not a snapshot** with the list request that preceded it; a concurrent issuance can
  appear in the export.
* **UI**: dialogs have Esc / close / initial focus but no Tab focus trap; the 100k-row export was
  verified through the API, not through the browser download; no mobile-specific layout work.
* **No rate limiting / auth hardening** — explicitly out of scope (no production authentication).
* 100k generator writes to the configured database by default; use `--db` to keep the quick-start
  dataset separate, or `npm run db:reset` to restore it.
* **The issuance preview is advisory** (a point-in-time dry run, not a reservation); the operation
  re-evaluates eligibility when it executes.
* **Packaging was done after the 60-minute build window**, at the candidate's direction. This
  departs from PRD section 1; the timeline, the other deviations and the export limitations are
  stated in `ai/completeness-declaration.md`.

Nothing from the required product scope (list, bulk issue, detail/revocation/audit, CSV export,
demo data, generator, one-command start) is missing.
