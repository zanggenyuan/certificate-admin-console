# AI decision log

Trace of the material decisions made while building the Certificate Admin Console with AI, as
required by PRD section 5 ("Complete AI Interaction Evidence"). Every entry links the decision to
the AI session, the verification evidence and the commit(s). Mistakes below are real: each one is
visible in the git history and in the exported session transcripts. Nothing was fabricated.

## Sessions

| Alias | OpenClaw session | Tool / model | Export |
|---|---|---|---|
| `S1` | `agent:main:dashboard:b088a3be-b7c2-4060-857a-a631c70784aa` (sessionId `f932fca1-8fa7-4c2d-8122-f94fe3bc26bc`) | OpenClaw agent (WebChat), `zai/glm-5.4` | `ai/sessions/S1-main-session.jsonl`, `S1-main-session.md` |
| `S2` | `agent:main:dashboard:8d8a6a62-6ef8-4af6-8b1c-0247606ed411` (child session spawned by `S1`) | OpenClaw subagent, `zai/glm-5.4` | `ai/sessions/S2-frontend-subagent.jsonl`, `S2-frontend-subagent.md` |

The candidate (human) took two decisions that changed the AI's output; they are marked
**(candidate)**. Everything else was proposed and executed by the AI and then verified.

## Summary table

| # | Type | Decision | Session | Verification evidence | Commit(s) |
|---|---|---|---|---|---|
| D1 | Accepted AI proposal | Bulk-issue idempotency as one `BEGIN IMMEDIATE` transaction + payload hash + partial unique index | S1 | `test/acceptance.test.ts` (A2, A3); README A2/A3 steps re-run: 201 → 200 `replayed: true`, 5 concurrent calls → one identical body, 409 on key reuse | `4c10599` |
| D2 | Accepted AI proposal | Delegate the React frontend to a subagent against a fixed API contract, in parallel with the backend | S1, S2 | `npm run verify` (typecheck + lint + tests), browser smoke test, commits `fc64503`…`4dd9964` | `fc64503`, `854cf2a`, `d4b3789`, `c2e48e9`, `4dd9964` |
| D3 | Corrected AI mistake | Hooks/decorators registered inside a Fastify child plugin → every `/api` route returned 500 | S1 | `inject()` smoke test asserting status codes (200/401/404) | broken `61b5fef` → fix `f9cdd82` |
| D4 | Corrected AI mistake | Sort direction applied to the last column of a two-column sort key → `desc` was not descending | S1 | List smoke test now asserts both `asc` and `desc` orders; `A5`/export tests | broken `2b7b6ab` → fix `a2d58a0` |
| D5 | Corrected AI mistake (subagent output) | Frontend sent requests before the actor token was set → "401 Missing X-Actor-Token header" on first load | S1 (found), S2 (authored) | Real-browser test at 11:18 CST; UI re-tested in the browser at 11:31 and 11:48 | `100354c` |
| D6 | Corrected AI mistake | 100k generator violated the one-ACTIVE-certificate-per-learner invariant | S1 | Generator run (constraint error → fix → 100,000 rows in 1.3 s, repeat run collision-free) | `49cdeca` |
| D7 | Corrected AI mistake (process) | A failing test was committed because the commit was gated on a grep-filtered exit code | S1 | `npm test` exit status checked directly: 15/15 pass | broken `cbb4bf2` → fix `29c6e4b` |
| D8 | **(candidate)** corrected AI output | Bulk-issue panel only showed learners after issuing; candidate asked for a preview when the course is selected | S1 | Browser test (11:48 CST): preview lists 0 eligible / 6 certified / 2 incomplete for the current data; new test compares preview with outcomes | `f15067c` (API), `cebec83` (UI) |
| D9 | Scope / design trade-off | `node:sqlite` instead of `better-sqlite3`; tenant-local date stored at write time; revoke repeat → 200; CSV date column | S1 | README A5/A6/A7 reproduction; `npm audit` 0 vulnerabilities | `5290427`, `e5b480e`, `9a18c8b`, `3654a91` |

## Details

### D1 — Accepted: one transaction for check-then-execute idempotency
**Proposal (S1, 11:06):** store `(tenant, idempotency_key)` with a hash of the payload; do the key
lookup, the conflict check, the issuance and the storage of the outcome inside a single
`BEGIN IMMEDIATE` transaction; add `UNIQUE ... WHERE status = 'ACTIVE'` as a database-level guard.
**Why accepted:** synchronous SQLite makes the transaction atomic without application-level locks,
and writers serialise on the database write lock, so concurrent retries cannot interleave.
**Verification:** A2 (sequential and concurrent same key → one logical operation, one audit event
per issuance) and A3 (same key, other course → 409, first result untouched) in
`test/acceptance.test.ts`; README blocks re-run by hand (see `S1` transcript, 11:46 and 11:50 CST).
**Commit:** `4c10599`.

### D2 — Accepted: parallel frontend subagent with a fixed API contract
**Proposal (S1):** the lead agent writes the backend while a child session (`S2`) builds the React
app strictly against a written API contract, committing only under `web/`.
**Why accepted:** it halves wall-clock time in a 45-minute window; the contract makes the two
halves independently testable.
**Verification:** `npm run verify` passes; one-command start serves the built app; browser tests.
**Known cost, disclosed:** the subagent's own checks were curl-based and could not see a UI-only
defect (D5). Its commits (`fc64503` … `4dd9964`, `aa71c63`) are in git with the full transcript in
`ai/sessions/S2-*`.

### D3 — Corrected: Fastify encapsulation made every route return 500
**Mistake (S1):** `addHook` and `decorate('db')` were called inside `app.register(child)`. Fastify
scopes hooks and decorators to the plugin instance, so sibling route plugins never saw them.
**How it was found:** an `inject()` smoke test right after the commit printed 500 for `/api/me`.
The commit had already been made because the smoke script exited 0 — the assertion was missing.
**Fix:** register the hook and the decorator on the root instance; the test now asserts status codes.
**Commits:** `61b5fef` (broken) → `f9cdd82` (fix).

### D4 — Corrected: `desc` sort was not descending
**Mistake (S1):** the `issueDate` sort key has two columns (`issued_local_date, issued_local_dt`);
the direction was appended to the last column only, producing "date ascending, time descending".
**How it was found:** reading the smoke-test output — the default (`desc`) listing was identical to
the `asc` one. The test only asserted the ascending case.
**Fix:** apply the direction to every column of the key; assert both directions.
**Commits:** `2b7b6ab` (broken) → `a2d58a0` (fix).

### D5 — Corrected: frontend 401 on first load (subagent output)
**Mistake (S2 code, found by S1):** `setActor()` ran in a parent `useEffect`, but React runs child
effects first, so the list and course requests fired before the token was set.
**How it was found:** a real browser test at 11:18 CST showed "Unauthorized (401): Missing
X-Actor-Token header" in both panels, while every curl-based check passed.
**Fix:** set the client actor synchronously (state initialiser and `changeActor`).
**Commit:** `100354c`. Note: its commit message ("chore(web): polish and fixes") does not describe
the fix — this entry is the description.

### D6 — Corrected: the 100k generator broke the data model's own invariant
**Mistake (S1):** the first generator version reused 250 learners across two courses, which the
partial unique index correctly rejected (`UNIQUE constraint failed`).
**Fix:** generate distinct learner rows that share 400 names (ties on `learnerName`) and 1,460
issue instants (ties on `issueDate`), one certificate each.
**Verification:** 100,000 rows + audit events in 1.3 s; a second run adds rows without collisions;
A6 run on the generated data (exports byte-identical, list served during export).
**Commit:** `49cdeca`.

### D7 — Corrected: a failing test was committed
**Mistake (S1):** the new preview test failed on a label mismatch (`issued` vs `eligible`), but
`npm test | grep …` hid the non-zero exit and the commit went through.
**Fix:** correct the comparison; commit only when `npm test` and `npm run verify` exit 0 (exit
status checked directly, no pipe).
**Commits:** `cbb4bf2` (broken) → `29c6e4b` (fix).

### D8 — Candidate feedback: preview before issuing
**(Candidate, 11:45 CST):** "is it better to just show those learners just after the courses are
selected instead of showing the list only at the time of issuing?"
**Change:** `GET /api/courses/:id/issuance-preview` + a preview table in the bulk-issue panel; both
the preview and the operation use the same `eligibilityOf()` rule.
**Verification:** browser test at 11:48 CST; `test/acceptance.test.ts` ("issuance preview …")
asserts preview == outcomes, the refreshed state after issuing, and tenant scoping.
**Commits:** `f15067c`, `cebec83`, `0578641` (README), `29c6e4b` (test fix).

### D9 — Scope and design trade-offs
* **`node:sqlite` (built into Node) instead of `better-sqlite3`.** Trade-off: no native build or
  binary download (a real risk on the candidate's network) versus an API marked experimental.
  Mitigation: the connection is isolated in `src/db/`; `npm audit` reports 0 vulnerabilities
  (`3654a91` upgraded `@fastify/static` to clear two advisories).
* **Tenant-local date stored on the row** instead of computed per read: sorting by local calendar
  date and 100k-row exports become index-friendly and list/CSV can never disagree. Trade-off: a
  later change of a tenant's time zone does not rewrite historical local dates (the issue date is
  what it was at issue time).
* **Revoking an already revoked certificate returns 200 `alreadyRevoked: true`**, not 409: the
  request is idempotent by design (A7 only forbids a second audit event).
* **CSV `issue_date` is the calendar date (`YYYY-MM-DD`)** with the local time in a fifth column,
  so both readings of "tenant-local issue date" are available.
