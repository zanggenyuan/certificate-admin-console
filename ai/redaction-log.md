# Redaction log

Generated 2026-12-03T12:28:55+08:00 by `ai/scripts/package_evidence.py`.

## Published files and their sources

### S1 - S1 - main session (lead agent)

- `ai/sessions/S1-main-transcript.jsonl`: every row of OpenClaw's `transcript_events` table for this session, in order, taken from a verified snapshot made with `openclaw backup sqlite create --agent main`. Source of the readable transcript.
- `ai/sessions/S1-main-session*.md`: rendering of the JSONL above.
- `ai/sessions/native/S1-main-trajectory/`: OpenClaw's native `openclaw sessions export-trajectory` bundle.
- Strings that OpenClaw's own exporter had already replaced in the native bundle (by file): `{'artifacts.json': 0, 'events.jsonl': 1741, 'manifest.json': 0, 'metadata.json': 9, 'prompts.json': 0, 'session-branch.json': 58}`.

### S2 - S2 - frontend subagent (spawned by S1)

- `ai/sessions/S2-frontend-subagent-transcript.jsonl`: every row of OpenClaw's `transcript_events` table for this session, in order, taken from a verified snapshot made with `openclaw backup sqlite create --agent main`. Source of the readable transcript.
- `ai/sessions/S2-frontend-subagent-session*.md`: rendering of the JSONL above.
- `ai/sessions/native/S2-frontend-subagent-trajectory/`: OpenClaw's native `openclaw sessions export-trajectory` bundle.
- Strings that OpenClaw's own exporter had already replaced in the native bundle (by file): `{'artifacts.json': 0, 'events.jsonl': 727, 'manifest.json': 0, 'metadata.json': 9, 'prompts.json': 2, 'session-branch.json': 69, 'system-prompt.txt': 1}`.

## Rules applied (the terms themselves are not published)

| Rule | What it replaces |
|---|---|
| credential: known token format | provider/Cloud/Slack tokens, JWTs, long `Bearer`/`Basic` values, private keys |
| credential: password in URL | `user:password@` part of a URL |
| credential: secret in key=value | value of a `password/secret/api_key/token`-style assignment |
| personal e-mail address / domain | the candidate's work e-mail address and its domain |
| third-party e-mail address / domain | the recruiter's e-mail address and its domain |
| third-party name | the recruiter's name |
| private text pattern | text matched by the untracked patterns (titles and links of the candidate's other browser tabs, which a tab listing exposed) |
| local user name | the macOS account name in paths and in command output |
| personal keyword | a few words from the candidate's private notes that the model's reasoning had picked up |
| omitted: hidden model reasoning block | the text of `thinking` blocks (see the declaration) |
| omitted: image data | base64 image payloads in tool results |

## Replacement counts per file

| File | Rule | Count |
|---|---|---|
| `ai/sessions/S1-main-transcript.jsonl` | credential: password in URL | 16 |
| `ai/sessions/S1-main-transcript.jsonl` | local user name (bare word) | 9 |
| `ai/sessions/S1-main-transcript.jsonl` | local user name (home path) | 454 |
| `ai/sessions/S1-main-transcript.jsonl` | omitted: hidden model reasoning block | 162 |
| `ai/sessions/S1-main-transcript.jsonl` | omitted: image data | 1 |
| `ai/sessions/S1-main-transcript.jsonl` | personal e-mail address | 12 |
| `ai/sessions/S1-main-transcript.jsonl` | personal e-mail domain | 30 |
| `ai/sessions/S1-main-transcript.jsonl` | personal keyword | 182 |
| `ai/sessions/S1-main-transcript.jsonl` | private text pattern #1 | 2 |
| `ai/sessions/S1-main-transcript.jsonl` | private text pattern #2 | 2 |
| `ai/sessions/S1-main-transcript.jsonl` | private text pattern #3 | 2 |
| `ai/sessions/S1-main-transcript.jsonl` | private text pattern #4 | 10 |
| `ai/sessions/S1-main-transcript.jsonl` | third party e-mail address | 8 |
| `ai/sessions/S1-main-transcript.jsonl` | third party e-mail domain | 8 |
| `ai/sessions/S1-main-transcript.jsonl` | third-party name | 38 |
| `ai/sessions/S2-frontend-subagent-transcript.jsonl` | local user name (bare word) | 10 |
| `ai/sessions/S2-frontend-subagent-transcript.jsonl` | local user name (home path) | 192 |
| `ai/sessions/S2-frontend-subagent-transcript.jsonl` | omitted: image data | 1 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | credential: password in URL | 4 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | local user name (bare word) | 19 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | omitted: hidden model reasoning block | 299 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | personal e-mail address | 27 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | personal e-mail domain | 15 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | personal keyword | 16 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | private text pattern #1 | 2 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | private text pattern #2 | 2 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | private text pattern #3 | 2 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | private text pattern #4 | 2 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | third party e-mail address | 30 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | third party e-mail domain | 2 |
| `ai/sessions/native/S1-main-trajectory/events.jsonl` | third-party name | 2 |
| `ai/sessions/native/S1-main-trajectory/metadata.json` | personal e-mail domain | 1 |
| `ai/sessions/native/S1-main-trajectory/session-branch.json` | local user name (bare word) | 2 |
| `ai/sessions/native/S1-main-trajectory/session-branch.json` | omitted: hidden model reasoning block | 3 |
| `ai/sessions/native/S1-main-trajectory/session-branch.json` | third party e-mail address | 1 |
| `ai/sessions/native/S2-frontend-subagent-trajectory/events.jsonl` | local user name (bare word) | 6 |
| `ai/sessions/native/S2-frontend-subagent-trajectory/events.jsonl` | personal e-mail domain | 3 |
| `ai/sessions/native/S2-frontend-subagent-trajectory/metadata.json` | personal e-mail domain | 1 |

## Integrity checks

- All `.json`/`.jsonl` files under `ai/` parse after redaction: **yes**.
- Residual occurrences of any private term in the published files: **0**.
- Credential-pattern hits in the published files after redaction: **0**.
- Every commit was matched to the session that ran its `git commit` command: see `ai/commit-session-map.csv` (0 not in the transcript at export time, i.e. committed after the export).

