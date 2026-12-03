# Completeness declaration

Written by the lead AI session (S1) at the candidate's direction. Every time below is Asia/Shanghai
(UTC+08:00) on 2026-12-03 and is taken from the exported transcripts and `git log`, not from memory.

## 1. Every AI tool used

| Tool | Role in this submission | Model | Evidence |
|---|---|---|---|
| OpenClaw 2026.8.1, agent `main`, WebChat | Lead session **S1**: planning, backend, one-command start, tests, lint/security review, README, verification, the candidate's UX change, evidence packaging | `zai/glm-5.4` (provider `zai`) | `ai/sessions/S1-*` |
| OpenClaw subagent, spawned by S1 at 11:07:28 | Frontend session **S2**: everything under `web/` | `zai/glm-5.4` | `ai/sessions/S2-*`, task in `ai/frontend-subagent-task.md` |

Tools the two sessions called: shell (`exec`), `write`, `read`, `edit`, OpenClaw's browser control
(`browser`, `view_image`), session tools (`sessions_spawn`, `sessions_send`, `sessions_history`),
`subagents`, `process`, `progress_card` and `automations`. The `automations` calls were five attempts
to create reminder timers for the 45- and 60-minute marks; all five failed with a parameter
validation error, so no scheduled job existed.

Not every run of S1 was started by the candidate: OpenClaw's periodic heartbeat poll (and once a
memory hook) also started runs. The trigger of every run is listed in the table at the top of
`ai/sessions/S1-main-session-part1.md`; the one that matters is in the timeline below.

No other AI tool was used, and no inline autocomplete was used. Candidate's confirmation: at
11:58:26 the lead asked the candidate to confirm (a) that OpenClaw (lead session plus one subagent)
was the only AI tool used, (b) that no inline autocomplete was used and (c) that Section 6 was
written without AI. The candidate's reply, verbatim (S1 transcript): "yeah, write the declaration
faithfully". The lead takes this as confirmation of all three points.

Non-AI tooling used only for packaging: `openclaw backup sqlite create`, `openclaw sessions
export-trajectory`, git, and GitHub. The public repository was created through the candidate's
logged-in browser session (account `zanggenyuan`, as the candidate directed). The push used HTTPS
with a one-time token from GitHub's device flow (scope: repositories), which the candidate approved
in that browser at 12:27; the token was deleted after the push. The `gh` CLI was tried first but
cannot connect from this machine: its TLS check rejects the certificate of the local egress proxy
that all HTTPS traffic here goes through. The candidate chose to keep the commit author name
`zhaoyingzhen` (from this machine's global git configuration) together with the personal e-mail
address.

## 2. Timeline

The one-hour sitting began with the candidate's first message at **10:58:14**; the hour ended at
**11:58:14**.

| Time | What happened | Recorded in |
|---|---|---|
| 10:58:14 | Candidate's brief: build the app from an empty repository in one hour; 45 minutes agent-assisted, the last 15 minutes for the no-AI Section 6; one commit per feature; verify together; export everything | S1 |
| 11:03:30 | Lead delivered the plan (requirements table, stack, data model, commit plan) | S1 |
| 11:06:16 | Candidate approved and asked for a subagent ("for parallelization, you could use a subagent") | S1 |
| 11:07:18 – 11:22:31 | Implementation. First commit 11:07:18; S2 spawned 11:07:28, finished 11:22:31 | git log, S1, S2 |
| 11:20:37 | The lead's main build run ended by an idle timeout, not by the candidate | run table |
| 11:23:08 – 11:28:01 | A heartbeat poll started a run in which the lead, on its own, continued with the remaining plan steps: tests, lint/typecheck, dependency security upgrade, README (`29bdcc3`, `f86289b`, `c04aa11`, `b3749ef`) | S1 |
| 11:30:18 | Candidate asked for a step-by-step verification SOP | S1 |
| 11:31 – 11:32 | Lead reset the demo database, restarted the server and delivered the SOP | S1 |
| 11:45:59 | Candidate: Section 6 finished; asked for the issuance preview to appear on course select; asked the lead to run the API checks | S1 |
| 11:46 – 11:53 | Lead: preview feature (`e5e8bba`, `c0970a7`), README (`b09c60c`, `9f74c15`), test (`bcc1816`, `a9007bc`), re-ran A1–A7 on a fresh instance (11:50), decision log (`50122cf`, 11:51:41). Last change to code or tests: 11:49:14. Implementation stopped at 11:53 | git log, S1 |
| 11:53:20 | Candidate's message with the Section 6 answers (processed after a context compaction at 11:54:35) | S1 |
| 11:55:36 | `written-answers.md` committed (`6b6af19`), byte-identical to the candidate's text | git, S1 |
| 11:58:26 | Candidate declared the build window closed and gave the packaging decisions (e-mail address, public repository, redaction, declaration) | S1 |
| 12:01 – 12:11 | Lead: audit of the repository state and of what the native export really contains | S1 |
| 12:11:26 | Author and committer e-mail of all 32 commits changed before the first push | git |
| 12:13 – 12:18 | Evidence packager written; first complete export committed (`90ccc8f`, 12:18) | git |
| 12:18 – 12:21 | Decision log corrected against the transcripts, this declaration, README evidence notes (`5a93329`, 12:21) | git |
| 12:22 | Public repository created on GitHub through the candidate's logged-in browser | GitHub |
| 12:25 – 12:27 | Device-flow authorization for the push approved in that browser | GitHub |
| from 12:28 | Final export, final evidence commit (exact time in `git log`), push | git |

**Inside the hour:** all implementation, tests, lint/security review, README, the first version of
the decision log, and the verbatim copy of `written-answers.md`.
**After the hour:** everything under "AI interaction evidence" (exports, index, redactions, this
declaration), the corrected decision log, the README evidence notes, the commit-e-mail change, and
the repository with its push.

### Deviations from the PRD, stated plainly
1. **Packaging was not completed inside the hour.** PRD section 1 asks the one-hour sitting to
   include documentation and packaging. The candidate instructed that packaging be done after the
   build window, and it was done from 12:01.
2. **Section 6 took the candidate more than 15 minutes.** The candidate's own note is kept,
   unchanged, as the last two lines of `written-answers.md`. The answers were written while the lead
   session was working in the same chat, not in a separate reserved block.
3. **A heartbeat-triggered run continued the build** (11:23:08–11:28:01) after the main run had timed
   out. The candidate had not asked for it. The candidate saw the result at 11:30 ("too much time
   taken") and took over the verification.
4. **Commit hashes quoted in the transcripts differ from the repository.** See section 3.
5. **The first decision log (11:51) contained wrong statements** about the 401 defect. They are
   corrected in `ai/decision-log.md`, which also lists what was wrong.

## 3. What is exported, and its limitations

| File | Content |
|---|---|
| `ai/sessions/S1-main-transcript.jsonl` | Every event of the lead session, in order: all user messages, all visible assistant messages, every tool call with its full arguments (commands, file contents) and every tool result, including the diffs reported by the file-writing tools |
| `ai/sessions/S1-main-session-part*.md` | The same events, rendered for reading (split into parts so that each file renders on GitHub) |
| `ai/sessions/S2-frontend-subagent-transcript.jsonl`, `…-session-part*.md` | The same for the frontend subagent |
| `ai/sessions/native/*-trajectory/` | OpenClaw's native `export-trajectory` bundles: runtime events, token usage, model identifiers, run status |
| `ai/session-index.csv` | One row per session, in the format required by PRD section 5 |
| `ai/commit-session-map.csv` | Every commit and the session whose `git commit` command created it |
| `ai/commit-hash-map.csv` | Old and new hash of the 32 commits whose author e-mail was changed |
| `ai/decision-log.md` | Accepted, corrected and trade-off decisions, each with evidence and commits |
| `ai/redaction-log.md` | What was replaced or omitted, with counts per file |
| `ai/frontend-subagent-task.md` | The task the lead gave to the subagent |
| `ai/instructions/agent-workspace-AGENTS.md` | The agent's general workspace instructions, in effect for both sessions (copied at 12:19). The project instruction file is `AGENTS.md` in the repository root, committed since the first commit |
| `ai/scripts/package_evidence.py` | The script that produced everything above from the session store |

Limitations:
1. **The native exporter drops tool commands.** OpenClaw's `export-trajectory` replaces any string
   that contains `{` and does not parse as JSON with `[Malformed diagnostic JSON redacted]`. In the
   native bundles this removed, up to 12:07, 42 of the lead session's 67 shell commands and 4 of its
   5 file writes (including the command that wrote `written-answers.md`), and 19 of the subagent's
   21 file writes. As PRD section 5 allows when commands or edits are absent from the native export,
   the complete tool activity is provided by the transcript dump, taken from a snapshot made with
   the official `openclaw backup sqlite create` command. Where the native bundle and the dump
   differ, the dump is the complete one.
2. **The system prompt is not included.** The native exporter does not emit it, and the transcript
   dump holds conversation events only. It consisted of OpenClaw 2026.8.1's built-in agent
   instructions and tool descriptions (open source), the agent's workspace instructions
   (`ai/instructions/agent-workspace-AGENTS.md`) and the project file `AGENTS.md`. The workspace
   also holds persona and personal-preference files that are unrelated to this assessment; they are
   not included.
3. **Hidden model reasoning is omitted.** Reasoning display was off, so the candidate never saw
   these blocks. They are replaced by a one-line marker that keeps their position and length. The
   lead's own reasoning had picked up private context from the workspace files, which must not be
   published. Everything the candidate saw, and every tool call and result, is complete.
4. **Narrow redactions.** Credentials that appeared in tool output, the candidate's work e-mail
   address and its domain, the recruiter's name and e-mail address, the local macOS user name, and
   a few personal keywords were replaced with labelled markers. The terms are deliberately not
   named anywhere in the repository; the rules and counts are in `ai/redaction-log.md`.
5. **Commit hashes.** All 32 commits made up to 11:55:36 were re-authored before the first push at
   the candidate's request (work e-mail replaced by the personal GitHub e-mail; file contents and
   timestamps unchanged, verified tree by tree). The transcripts, recorded earlier, quote the old
   hashes. `ai/commit-hash-map.csv` maps them.
6. **Images.** One screenshot per session, stored as base64 in a tool result, is replaced by a
   marker.
7. **Cut-off.** The exports were re-taken immediately before the final evidence commit. The only
   activity not in them is that commit, the push and the deletion of the one-time token. To re-take
   them: `python3 ai/scripts/package_evidence.py` (needs the untracked terms file described in the
   script).
8. **Tool results are as the tools returned them.** Many commands limited their own output with
   `head`, `tail` or `grep`.

## 4. Section 6 (written answers)

* `written-answers.md` is byte-identical to the text the candidate pasted at 11:53:20. This was
  verified by diffing the file against the stored message; sha256
  `54a5ee1328f5d5d54a8c9f70fcf34c67fd92d605e649ead38604cf187e54b146`.
* The AI did not write, translate, rephrase, proofread or improve any answer. Its only actions were
  copying the text into the file with one shell command and diffing the file against the message.
* The candidate confirmed that the answers were written without AI (section 1).

## 5. What was done by whom

* Every commit in the repository was created by a command of one of the two AI sessions
  (`ai/commit-session-map.csv`). The candidate's inputs are the chat messages in the S1 transcript
  (10:58:14, 11:06:16, 11:30:18, 11:45:59, 11:53:20, 11:58:26 and later) and the Section 6 answers.
  The transcripts do not show whether the candidate edited working-tree files by hand in between;
  none of the candidate's messages says so.
* The lead AI session wrote this declaration.
