# AI decision log

Trace of the material decisions made while building the Certificate Admin Console with AI, as
required by PRD section 5 ("Complete AI Interaction Evidence"). Every entry links the decision to
the AI session, the verification evidence and the commit(s). The mistakes below are real: each one
is visible in the git history and in the exported transcripts under `ai/sessions/`. Nothing was
fabricated.

The first version of this file was written at 11:51 CST, inside the 60-minute window
(commit `50122cf`). It was rewritten after the window, at 12:20 CST, from the complete transcripts:
D2 and D5 were wrong in the first version (see "Corrections to the first version" at the end). The
first version remains in git history.

## Sessions

| Alias | OpenClaw session | Tool / model | Exports |
|---|---|---|---|
| `S1` | `agent:main:dashboard:b088a3be-b7c2-4060-857a-a631c70784aa` (sessionId `f932fca1-8fa7-4c2d-8122-f94fe3bc26bc`) | OpenClaw agent (WebChat), lead session, `zai/glm-5.4` | `ai/sessions/S1-main-transcript.jsonl`, `S1-main-session-part*.md`, `native/S1-main-trajectory/` |
| `S2` | `agent:main:dashboard:8d8a6a62-6ef8-4af6-8b1c-0247606ed411` (sessionId `68af8584-0170-4417-a398-1000df94edf6`) | OpenClaw subagent spawned by `S1` at 11:07:28, isolated context, `zai/glm-5.4` | `ai/sessions/S2-frontend-subagent-transcript.jsonl`, `S2-frontend-subagent-session-part*.md`, `native/S2-frontend-subagent-trajectory/` |

Which session made which commit: `ai/commit-session-map.csv` (24 by `S1`, 8 by `S2`, each matched
to its `git commit` command). Times below are Asia/Shanghai on 2026-12-03 and can be looked up in
the readable transcripts by that time.

Hashes in this file are the final ones. The transcripts were recorded before the author e-mail of
all commits was changed, so they quote different hashes for the same commits;
`ai/commit-hash-map.csv` maps old to new.

## Summary

| # | Type | Decision | Session | Verification evidence | Commit(s) |
|---|---|---|---|---|---|
| D1 | Accepted AI proposal | Bulk-issue idempotency as one `BEGIN IMMEDIATE` transaction with a payload hash, plus a partial unique index | S1 | tests A2/A3; README steps re-run on a fresh instance at 11:50 | `0f106d7` |
| D2 | Accepted AI proposal | Frontend built by a subagent in parallel, against a written contract | S1, S2 | typecheck + build gate on every S2 commit; lead's API and browser checks | 8 commits, listed below |
| D3 | Corrected AI mistake | Hook and decorator registered in a Fastify child plugin: every `/api` route returned 500 | S1 | smoke output 11:10:57, `SMOKE OK` after the fix | `6f5f80f` → `ef8790e` |
| D4 | Corrected AI mistake | Sort direction applied to the last column of a two-column sort key | S1 | smoke output 11:12:33 and 11:12:50 | `da641f6` → `944a6c7` |
| D5 | Corrected AI mistake (subagent's code; found by the lead, fixed by the subagent) | First page load sent requests before the actor token was set: 401 in every panel | S1 found, S2 fixed | S1 browser test 11:17; S2 production-bundle check 11:21; lead re-test 11:31 | `8ddb15b` |
| D6 | Corrected AI mistake | 100k generator violated the one-active-certificate-per-learner rule | S1 | `UNIQUE constraint failed` at 11:15:37; fixed at 11:15:41 | `e578887` |
| D7 | Corrected AI mistake | A commit was made although the new test failed | S1 | output at 11:48:36 (`pass 14`, `fail 1`) followed by the commit; fix at 11:49:00 | `bcc1816` → `a9007bc` |
| D8 | Candidate feedback, accepted | Show who would be issued or skipped as soon as a course is selected | S1 | browser check 11:47:57–11:48:03; test | `e5e8bba`, `c0970a7`, `b09c60c`, `bcc1816`, `a9007bc` |
| D9 | Scope and design trade-offs | `node:sqlite`; tenant-local date stored on the row; idempotent revoke; CSV date column | S1 | README A5–A7 reproduction; `npm audit` 0 vulnerabilities | `bf0c6bd`, `b63ea2e`, `15540fd`, `c04aa11` |
| D10 | Tooling decision (after the window) | The native export drops tool commands, so the evidence is a verified snapshot dump with narrow redactions | S1 | `ai/redaction-log.md` | `90ccc8f` |

## Details

### D1 — Accepted: one transaction for check-then-execute idempotency
**Proposal (S1, planning report at 11:03, approved by the candidate at 11:06):** store
`(tenant, idempotency_key)` together with a hash of the request; look up the key, detect a payload
conflict, issue the certificates and store the outcome inside a single `BEGIN IMMEDIATE`
transaction; add `UNIQUE ... WHERE status = 'ACTIVE'` as a database-level guard.
**Why accepted:** writers serialise on SQLite's write lock, so concurrent retries of the same key
cannot interleave, and the unique index makes double issuance impossible even if the service logic
is wrong.
**Verification:** A2 (same key twice, and five concurrent calls, give one operation with an identical
response) and A3 (same key with another course gives 409 and leaves the first result untouched) in
`test/acceptance.test.ts`; the README steps were re-run by hand at 11:50.
**Commit:** `0f106d7`.

### D2 — Accepted: a subagent builds the frontend in parallel
**Proposal (S1):** the lead builds the backend while a child session builds `web/` strictly against
a written contract (endpoints and types, demo tokens, ownership of `web/**` only, one commit per
feature, typecheck and build must pass before each commit). The candidate asked for this at
11:06:16 ("for parallelization, you could use a subagent"). The task is in
`ai/frontend-subagent-task.md`.
**Why accepted:** it halves the wall-clock time of a 45-minute build; the contract lets the two
halves be verified independently.
**Verification:** S2 gated every commit on typecheck and build; at least two attempts were blocked
by that gate and fixed before committing (S2 transcript, 11:10:40 and 11:10:47). The lead then ran
`npm run verify`, API smoke checks and browser tests against the production build.
**Known cost:** two agents committing to one working tree needed a lock-aware commit helper
(S2's script waited and retried while `.git/index.lock` existed). S2's browser checks used the
Vite development server and did not reveal a defect that only exists in the production build (D5).
**Commits (all by S2):** `95958c6`, `39325fa`, `3de1769`, `5ebdb75`, `4439a71`, `5011e56`,
`f7d92a1`, `8ddb15b`.

### D3 — Corrected: every `/api` route returned 500
**Mistake (S1):** `addHook` and `decorate('db')` were called inside `app.register(child)`. Fastify
scopes hooks and decorators to the plugin instance, so the sibling route plugins never saw them.
**How it was found and why it was committed anyway:** the smoke script printed `no token 500`,
`bad token 500` and `internal_error 500` for the authenticated routes at 11:10:57, but nothing in
the script asserted on those lines, and the same command went on to commit (`6f5f80f`).
**Fix (22 seconds later):** register the hook and the decorator on the root instance; the smoke
script then ended with `SMOKE OK` (`ef8790e`). Acceptance tests later assert status codes directly.
**Commits:** `6f5f80f` (broken) → `ef8790e` (fix).

### D4 — Corrected: the default listing was not descending
**Mistake (S1):** the `issueDate` sort key has two columns (local date, local time); the direction
was appended to the last column only, giving "date ascending, time descending".
**How it was found:** the smoke output at 11:12:33 printed the default (`desc`) listing in the same
order as the `asc` listing. The script did not assert the default order and committed (`da641f6`).
**Fix:** apply the direction to every column of the key; the next smoke run printed both orders
correctly (`944a6c7`, 11:13:04).
**Commits:** `da641f6` (broken) → `944a6c7` (fix).

### D5 — Corrected: 401 on the first page load (production build only)
**Mistake (S2's code):** `App.tsx` called `setActor(actor)` in a parent `useEffect`. React runs
child effects first, so the list and course requests were sent while the client's actor was still
unset and every panel showed "401 Missing X-Actor-Token header".
**How it was found (S1):** the lead loaded the built app at http://localhost:3000 in a real browser
at 11:17:36–11:17:47 and saw the error in both panels; API-level checks all passed. The lead
described the root cause to S2 in an inter-session message at 11:18:14 (delivered 11:18:28).
**Why S2 had not seen it:** S2's browser smoke tests (11:11 and 11:17–11:18) ran against the Vite
development server. `web/src/main.tsx` wraps the app in `<StrictMode>`, and in development React runs
each effect twice, so the second pass already has the actor set. This explanation is S2's; I verified
only that StrictMode is enabled.
**Fix (S2):** S2 reproduced the defect on the production bundle at 11:21, set the client actor
synchronously in the state initialiser and in `changeActor`, and removed the effect (`8ddb15b`,
11:22:07). The lead re-tested the UI in the browser at 11:31 and 11:48.
**Commit:** `8ddb15b`. Its message ("chore(web): polish and fixes") does not describe the fix; this
entry is the description. The preceding commit `f7d92a1` carries the same message but is unrelated
(a clearer error message when the API is unreachable).

### D6 — Corrected: the 100k generator broke the data model's own rule
**Mistake (S1):** the first version of the generator reused 250 learners across two courses; the
partial unique index rejected it (`UNIQUE constraint failed: certificates.tenant_id,
certificates.learner_id, certificates.course_id`, 11:15:37).
**Fix:** generate distinct learner rows that share a pool of 400 names (so many rows tie on
`learnerName`) and 365 days × 4 times of day (ties on `issueDate`), one certificate each. Result at
11:15:41: 100,000 rows plus audit events in 1.3 s; a second run added 1,000 rows without collisions.
The first version was never committed.
**Commit:** `e578887`.

### D7 — Corrected: a commit was made while a test was failing
**Mistake (S1):** at 11:48:36 the command that appended the new preview test ran
`npm test 2>&1 | grep ... | tail -8` and then committed unconditionally. The output showed
`pass 14`, `fail 1`, and the commit went through (`bcc1816`, 11:48:55): the pipeline's exit status
was that of `tail`, not of the test runner.
**Fix:** the test compared an outcome with the wrong label (`issued` instead of `eligible`); the
comparison was corrected and the commit made conditional on the test runner's own exit status,
captured before any pipe (`a9007bc`, 11:49:14; 15 of 15 tests pass).
**Commits:** `bcc1816` (with the failing test) → `a9007bc` (fix).

### D8 — Candidate feedback: preview before issuing
**Candidate (11:45:59):** "is it better to just show those learners just after the courses are
selected? instead of showing the list only really do a time of issuing".
**Change:** `GET /api/courses/:id/issuance-preview` (`e5e8bba`) and a preview table in the bulk-issue
panel (`c0970a7`), documented in the README (`b09c60c`). The preview and the operation use the same
`eligibilityOf()` rule, so they cannot drift.
**Verification:** browser check at 11:47:57–11:48:03 on the current data ("0 eligible to issue · 6
already certified · 2 not completed"), then issuing from the panel at 11:52 ("issued 0, skipped 8");
a test asserts that the preview matches the outcomes of the real operation and is tenant-scoped
(`bcc1816`, corrected in `a9007bc`).

### D9 — Scope and design trade-offs
* **`node:sqlite` (built into Node) instead of `better-sqlite3`.** No native build or binary
  download, at the price of an API marked experimental. Mitigation: the connection is isolated in
  `src/db/`. `npm audit` reports 0 vulnerabilities (`c04aa11` upgraded `@fastify/static` to clear
  two advisories).
* **The tenant-local date is stored on the row** (`bf0c6bd`), not computed per read: sorting by local
  calendar date and 100k-row exports stay index-friendly, and list and CSV cannot disagree. Trade-off:
  a later change of a tenant's time zone does not rewrite historical local dates.
* **Revoking an already revoked certificate returns 200 with `alreadyRevoked: true`** (`b63ea2e`),
  not 409: the request is idempotent, and A7 only forbids a second audit event.
* **The CSV `issue_date` column is the calendar date** (`15540fd`), with the local time in a fifth
  column, so both readings of "tenant-local issue date" are available.

### D10 — Tooling decision (after the window): where the evidence comes from
**Problem (S1, 12:07):** OpenClaw's native `export-trajectory` replaces any string containing `{`
that is not valid JSON with a placeholder. In the native bundles this removed most shell commands
and most file contents, including the command that wrote `written-answers.md`.
**Decision:** take a snapshot of the session store with the official command
(`openclaw backup sqlite create`), dump both sessions' transcript rows verbatim, and publish that as
the complete record, applying counted, narrow redactions. The native bundles are published next to
it for the runtime metadata.
**Verification:** the packager refuses to write if any file stops parsing, if any private term
remains, or if a commit cannot be matched to a session (`ai/redaction-log.md`).
**Commit:** `90ccc8f`.

## Corrections to the first version (11:51)
* D2 claimed that the subagent's checks were "curl-based". Wrong: S2 ran browser smoke tests and a
  production-bundle check. Its browser tests used the development server, on which the defect does
  not occur.
* D5 credited the fix to the right commit but did not say that S2 made it, and listed `f7d92a1`
  together with it although that commit is unrelated.
* D2 listed five of the eight subagent commits; `5011e56` had been attributed to the lead.
* These errors came from writing the first version from memory after a context compaction, instead
  of from the transcripts. The rewrite is based on the recorded commands and outputs.
