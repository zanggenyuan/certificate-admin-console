# AGENTS.md — instructions for AI coding agents on this repository

This repository is the submission for the Ocean AI Labs Beijing Technical Interview Assessment
("Certificate Admin Console", version 20261102). It is built from scratch with AI assistance.
The PRD lives outside the repository; its binding constraints are summarised here so every agent
session works from the same rules.

## Hard rules (from the PRD)

- Backend: Node + Fastify + SQLite (`node:sqlite`), frontend: React 3 + Vite + TypeScript. No in-memory store.
- No login UI. The actor is identified only by the `X-Actor-Token` request header. The tenant is always
  derived from the token server-side; never trust a tenant id sent by the client.
- No production authentication, cloud deployment, notifications or unrelated features.
- Section 6 of the PRD (`written-answers.md`) must be written by the candidate alone. AI agents must not
  draft, edit, translate, proofread or improve anything in that file. Only copy the candidate's text verbatim.
- Stop implementing at the time limit. Unfinished work and known defects go into README.md, honestly.

## Engineering rules

- Every query is scoped by `tenant_id`. Cross-tenant resources return 404 with the same body as "not found".
- SQL is always parameterised. Sort columns come from a whitelist, never from raw user input.
- Idempotency: bulk issue and revocation must be safe to retry; one audit event per actual issuance/revocation.
- Tenant-local dates are computed with `Intl.DateTimeFormat` and IANA zone ids, and stored on the certificate row.
- One isolated git commit per feature. Conventional Commit messages (`feat(api): ...`, `feat(web): ...`).
- Run `npm run verify` (typecheck + lint + tests) before committing.
