#!/usr/bin/env python3
"""Package the complete AI-interaction evidence (PRD section 5) for this repository.

Run from the repository root, after the last source change and immediately before the final
evidence commit:

    python3 ai/scripts/package_evidence.py

Steps
  1. Take a verified snapshot of OpenClaw's session store with the official command
     (`openclaw backup sqlite create --agent main`) in a private temporary directory.
  2. Run OpenClaw's native export for both sessions (`openclaw sessions export-trajectory`) and
     copy the bundles to ai/sessions/native/.
  3. Dump both sessions' `transcript_events` rows, verbatim and in order, to
     ai/sessions/<id>-transcript.jsonl.  This step is required because the native exporter treats
     any string containing "{" as "diagnostic JSON" and replaces the whole string with
     "[Malformed diagnostic JSON redacted]" when it does not parse, which removes most shell
     commands and file contents from the native bundle.
  4. Apply the narrow redactions (RULES below) to every published file.
  5. Render readable transcripts (ai/sessions/<id>-session*.md).
  6. Verify the result and write ai/redaction-log.md, ai/session-index.csv and
     ai/commit-session-map.csv.

The terms that are redacted (e-mail domains, the local user name, personal keywords) are read
from an untracked file, ai/.redaction-terms.txt, so that neither this script nor any committed
document spells them out.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

TZ = timezone(timedelta(hours=8))
TZ_NAME = "Asia/Shanghai (UTC+08:00)"
PART_LIMIT = 280_000  # characters per readable-transcript part (GitHub renders < 512 KB)

SESSIONS = [
    {
        "alias": "S1",
        "slug": "S1-main",
        "title": "S1 - main session (lead agent)",
        "key": "agent:main:dashboard:b088a3be-b7c2-4060-857a-a631c70784aa",
        "id": "f932fca1-8fa7-4c2d-8122-f94fe3bc26bc",
        "tool": "OpenClaw agent, WebChat (lead session)",
        "purpose": (
            "Planning, PRD analysis, backend (src/, scripts/, test/), one-command start, tests, "
            "lint/security review, README, verification, candidate's UX change, evidence packaging; "
            "spawned and reviewed S2; still active at export time"
        ),
    },
    {
        "alias": "S2",
        "slug": "S2-frontend-subagent",
        "title": "S2 - frontend subagent (spawned by S1)",
        "key": "agent:main:dashboard:8d8a6a62-6ef8-4af6-8b1c-0247606ed411",
        "id": "68af8584-0170-4417-a398-1000df94edf6",
        "tool": "OpenClaw subagent (isolated context, spawned by S1)",
        "purpose": (
            "React frontend (web/**): list, detail/revoke, bulk-issue panel, CSV export, "
            "first-load 401 fix; reported back to S1"
        ),
    },
]

THINKING_KEYS = {"thinking", "reasoning", "reasoningContent", "reasoning_content"}
IMAGE_KEYS = {"data", "url", "base64", "image"}
OMIT_THINKING = (
    "[omitted: hidden model reasoning ({n} chars) - never shown to the candidate during the "
    "session; see ai/completeness-declaration.md]"
)
OMIT_IMAGE = "[omitted: image data ({n} chars) - binary content is not AI interaction evidence]"
PLACEHOLDERS = (
    "[Malformed diagnostic JSON redacted]",
    "[Oversized diagnostic JSON redacted]",
    "[Unserializable]",
    "[Truncated]",
)

RE_KNOWN_TOKEN = re.compile(
    r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}"
    r"|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_\-]{35}"
    r"|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})"
    r"|\b(?:Bearer|Basic)\s+[A-Za-z0-9+/._~=-]{24,}"
    r"|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----"
)
RE_URL_CRED = re.compile(r"([a-z][a-z0-9+.\-]*://)([^/\s:@\"']+):([^/\s@\"']+)@", re.I)
RE_KV = re.compile(
    r"\b(password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|"
    r"client[_-]?secret|private[_-]?key)\s*[=:]\s*[\"']?([A-Za-z0-9+/._~=-]{12,})",
    re.I,
)


# ----------------------------------------------------------------------------- helpers
def run(cmd: list[str]) -> str:
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        sys.exit(
            f"command failed ({proc.returncode}): {' '.join(map(str, cmd))}\n{proc.stderr[-1500:]}"
        )
    return proc.stdout


def hms(ms: int | float | None) -> str:
    if ms is None:
        return "--:--:--"
    return datetime.fromtimestamp(ms / 1000, TZ).strftime("%H:%M:%S")


def iso(ms: int | float | None) -> str:
    if ms is None:
        return ""
    return datetime.fromtimestamp(ms / 1000, TZ).strftime("%Y-%m-%dT%H:%M:%S+08:00")


def now_iso() -> str:
    return datetime.now(TZ).strftime("%Y-%m-%dT%H:%M:%S+08:00")


def load_terms(path: Path) -> dict[str, list[str]]:
    if not path.is_file():
        sys.exit(
            f"missing {path}. It lists the private terms to redact and is intentionally not "
            "committed. Recreate it (see ai/completeness-declaration.md) and re-run."
        )
    terms: dict[str, list[str]] = {}
    current = None
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("[") and line.endswith("]"):
            current = line[1:-1].strip()
            terms[current] = []
        elif current:
            terms[current].append(line)
    return terms


class Redactor:
    """Narrow, counted text replacements on decoded strings (never on raw JSON bytes)."""

    def __init__(self, terms: dict[str, list[str]]):
        self.terms = terms
        self.count: Counter[str] = Counter()
        self.rules: list[tuple[str, re.Pattern, object]] = [
            *((f"private text pattern #{index}", re.compile(pattern), _const("[REDACTED: private text]"))
              for index, pattern in enumerate(terms.get("regexes", []), 1)),
            ("credential: known token format", RE_KNOWN_TOKEN, lambda m: "<redacted>"),
            ("credential: password in URL", RE_URL_CRED, lambda m: m.group(1) + "[REDACTED]:[REDACTED]@"),
            ("credential: secret in key=value", RE_KV, lambda m: m.group(1) + "=[REDACTED: credential]"),
        ]
        for label, marker in (
            ("personal", "[REDACTED: personal email]"),
            ("third_party", "[REDACTED: third-party email]"),
        ):
            domains = terms.get(f"{label}_email_domains", [])
            if not domains:
                continue
            alt = "|".join(re.escape(d) for d in domains)
            self.rules.append((f"{label.replace('_', ' ')} e-mail address",
                               re.compile(r"[\w.+-]*@(?:%s)" % alt, re.I), _const(marker)))
            labels = "|".join(re.escape(d.split(".")[0]) for d in domains)
            self.rules.append((f"{label.replace('_', ' ')} e-mail domain",
                               re.compile(r"(?:%s)(?:\.com)?\b" % labels, re.I),
                               _const(marker.replace("email]", "email domain]"))))
        users = terms.get("local_usernames", [])
        if users:
            alt = "|".join(re.escape(u) for u in users)
            self.rules.append(("local user name (home path)",
                               re.compile("/Users/(?:%s)" % alt, re.I),
                               _const("/Users/[REDACTED: local username]")))
            self.rules.append(("local user name (bare word)",
                               re.compile(r"\b(?:%s)\b" % alt, re.I),
                               _const("[REDACTED: local username]")))
        keywords = terms.get("keywords", [])
        if keywords:
            self.rules.append(("personal keyword",
                               re.compile(r"\b(?:%s)\b" % "|".join(re.escape(k) for k in keywords), re.I),
                               _const("[REDACTED: personal keyword]")))
        names = terms.get("third_party_names", [])
        if names:
            self.rules.append(("third-party name",
                               re.compile(r"\b(?:%s)\b" % "|".join(re.escape(k) for k in names), re.I),
                               _const("[REDACTED: third-party name]")))

    def text(self, value: str) -> str:
        for label, pattern, repl in self.rules:
            if not pattern.search(value):
                continue

            def _sub(match: re.Match, _repl=repl) -> str:
                self.count[label] += 1
                return _repl(match) if callable(_repl) else _repl

            value = pattern.sub(_sub, value)
        return value


def _const(value: str):
    return lambda m, _v=value: _v


def scrub(obj, red: Redactor, key=None, parent_type=None):
    """Return a copy of obj with structural omissions and text redactions applied."""
    if isinstance(obj, str):
        if key in THINKING_KEYS and obj:
            red.count["omitted: hidden model reasoning block"] += 1
            return OMIT_THINKING.format(n=len(obj))
        if parent_type == "image" and key in IMAGE_KEYS and len(obj) > 256:
            red.count["omitted: image data"] += 1
            return OMIT_IMAGE.format(n=len(obj))
        return red.text(obj)
    if isinstance(obj, list):
        return [scrub(v, red, key, parent_type) for v in obj]
    if isinstance(obj, dict):
        return {k: scrub(v, red, k, obj.get("type")) for k, v in obj.items()}
    return obj


def load_transcript(db: Path, session_id: str) -> list[dict]:
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    rows = con.execute(
        "select seq, created_at, event_json from transcript_events where session_id=? order by seq",
        (session_id,),
    ).fetchall()
    con.close()
    out = []
    for seq, created_at, raw in rows:
        event = json.loads(raw)
        if json.dumps(event, ensure_ascii=False, separators=(",", ":")) != raw:
            sys.exit(f"transcript seq {seq} does not round-trip; refusing to re-serialise")
        out.append({"seq": seq, "created_at": created_at, "event": event})
    return out


def tool_calls(transcript: list[dict]):
    for row in transcript:
        message = row["event"].get("message") or {}
        if message.get("role") != "assistant":
            continue
        for block in message.get("content") or []:
            if isinstance(block, dict) and block.get("type") == "toolCall":
                yield message.get("timestamp"), block.get("name"), block.get("arguments") or {}


def user_texts(transcript: list[dict]):
    for row in transcript:
        message = row["event"].get("message") or {}
        if message.get("role") == "user":
            content = message.get("content")
            text = content if isinstance(content, str) else "".join(
                b.get("text", "") for b in content or [] if isinstance(b, dict))
            yield message.get("timestamp"), text


def git_log() -> list[tuple[str, int, str]]:
    out = run(["git", "log", "--reverse", "--format=%H%x09%at%x09%s"])
    return [(a, int(b), c) for a, b, c in (line.split("\t", 2) for line in out.splitlines() if line)]


def attribute_commits(commits: list[tuple[str, int, str]], calls_by_session: dict[str, list]):
    """Owner = the session whose `git commit` command carries the subject just before the commit."""
    rows = []
    for full, at, subject in commits:
        key = subject[:34]
        best = None
        for alias, calls in calls_by_session.items():
            for ts, name, args in calls:
                command = args.get("command") if isinstance(args, dict) else None
                if name != "exec" or not isinstance(command, str) or key not in command:
                    continue
                if "commit" not in command or ts is None:
                    continue
                delta = at - ts / 1000
                if -3 <= delta <= 300 and (best is None or delta < best[0]):
                    best = (delta, alias, ts)
        rows.append((full, at, subject, best[1] if best else "NOT IN TRANSCRIPT", best))
    return rows


# ----------------------------------------------------------------------------- rendering
def fence(text: str, lang: str = "") -> str:
    text = "" if text is None else str(text)
    longest = max((len(r) for r in re.findall(r"`+", text)), default=0)
    marker = "`" * max(3, longest + 1)
    return f"{marker}{lang}\n{text}\n{marker}"


def lang_for_path(path: str) -> str:
    suffix = Path(path).suffix.lstrip(".").lower()
    return {"ts": "ts", "tsx": "tsx", "js": "js", "mjs": "js", "cjs": "js", "json": "json",
            "md": "markdown", "css": "css", "html": "html", "py": "python", "sh": "bash",
            "yml": "yaml", "yaml": "yaml"}.get(suffix, "")


def render_args(name: str, args: dict) -> str:
    parts = []
    path = args.get("path") if isinstance(args.get("path"), str) else None
    for key, value in args.items():
        if isinstance(value, str) and key == "command":
            parts.append(f"`{key}`:\n{fence(value, 'bash')}")
        elif isinstance(value, str) and key in ("script", "fn"):
            parts.append(f"`{key}`:\n{fence(value, 'js')}")
        elif isinstance(value, str) and key == "content":
            target = f" -> `{path}`" if path else ""
            parts.append(f"`{key}`{target}:\n{fence(value, lang_for_path(path or ''))}")
        elif isinstance(value, list) and key == "edits":
            for index, edit in enumerate(value, 1):
                if isinstance(edit, dict):
                    where = f" -> `{edit.get('path')}`" if edit.get("path") else ""
                    parts.append(f"`edit {index}`{where}\nold:\n{fence(edit.get('oldText', ''))}"
                                 f"\nnew:\n{fence(edit.get('newText', ''))}")
        elif isinstance(value, str) and key in ("task", "message", "markdown", "text", "reason",
                                                "prompt", "description", "acknowledgment"):
            parts.append(f"`{key}`:\n{fence(value)}")
        else:
            parts.append(f"`{key}`:\n{fence(json.dumps(value, ensure_ascii=False, indent=1), 'json')}")
    return "\n\n".join(parts) if parts else "_(no arguments)_"


def render_chunks(transcript: list[dict]) -> list[str]:
    chunks = []
    for row in transcript:
        event = row["event"]
        stamp, seq = hms(row["created_at"]), row["seq"]
        kind = event.get("type")
        if kind != "message":
            chunks.append(f"\n### {stamp} - seq {seq} - EVENT `{kind}`\n"
                          f"{fence(json.dumps(event, ensure_ascii=False, indent=1))}")
            continue
        message = event["message"]
        role, content = message.get("role"), message.get("content")
        if role == "user":
            text = content if isinstance(content, str) else "".join(
                b.get("text", "") for b in content or [] if isinstance(b, dict) and b.get("type") == "text")
            chunks.append(f"\n### {stamp} - seq {seq} - USER\n{fence(text)}")
        elif role == "assistant":
            for block in content or []:
                if not isinstance(block, dict):
                    continue
                if block.get("type") == "text":
                    chunks.append(f"\n### {stamp} - seq {seq} - ASSISTANT\n"
                                  f"{fence(block.get('text', ''), 'markdown')}")
                elif block.get("type") == "thinking":
                    chunks.append(f"\n_{block.get('thinking', '')}_")
                elif block.get("type") == "toolCall":
                    chunks.append(f"\n### {stamp} - seq {seq} - TOOL CALL `{block.get('name')}` "
                                  f"`{block.get('id')}`\n{render_args(block.get('name'), block.get('arguments') or {})}")
        elif role == "toolResult":
            flag = " - **isError**" if message.get("isError") else ""
            body = []
            for block in content or []:
                if not isinstance(block, dict):
                    continue
                if block.get("type") == "text":
                    body.append(fence(block.get("text", "")))
                elif block.get("type") == "image":
                    body.append(f"_{block.get('data') or block.get('url') or 'image'}_")
            if message.get("details"):
                body.append("`details`:\n" + fence(json.dumps(message["details"], ensure_ascii=False, indent=1)))
            chunks.append(f"\n### {stamp} - seq {seq} - TOOL RESULT `{message.get('toolName')}` "
                          f"`{message.get('toolCallId')}`{flag}\n" + "\n\n".join(body))
    return chunks


def runs_table(native_events_file: Path) -> tuple[list[list[str]], str]:
    runs, current, model = [], None, ""
    if native_events_file.is_file():
        for line in native_events_file.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            event = json.loads(line)
            if event.get("type") == "session.started":
                current = {"n": len(runs) + 1, "trigger": (event.get("data") or {}).get("trigger", "?"),
                           "start": event.get("ts"), "end": "", "status": ""}
                model = f"{event.get('provider')}/{event.get('modelId')}"
            elif event.get("type") == "session.ended" and current:
                current["end"], current["status"] = event.get("ts"), (event.get("data") or {}).get("status", "")
                runs.append(current)
                current = None
    if current:
        current["end"], current["status"] = "", "in progress at export time"
        runs.append(current)

    def local(ts: str) -> str:
        if not ts:
            return ""
        moment = datetime.strptime(ts[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).astimezone(TZ)
        return moment.strftime("%H:%M:%S")

    table = [["Run", "Trigger", "Start", "End", "Recorded status"]]
    table += [[str(r["n"]), r["trigger"], local(r["start"]), local(r["end"]), r["status"]] for r in runs]
    return table, model


def md_table(rows: list[list[str]]) -> str:
    out = ["| " + " | ".join(rows[0]) + " |", "|" + "---|" * len(rows[0])]
    out += ["| " + " | ".join(cell.replace("|", "\\|") for cell in row) + " |" for row in rows[1:]]
    return "\n".join(out)


def split_parts(chunks: list[str], limit: int = PART_LIMIT) -> list[list[str]]:
    parts, current, size = [], [], 0
    for chunk in chunks:
        if current and size + len(chunk) > limit:
            parts.append(current)
            current, size = [], 0
        current.append(chunk)
        size += len(chunk)
    return parts + ([current] if current else [])


# ----------------------------------------------------------------------------- main
def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--db", help="reuse an existing snapshot instead of taking a new one")
    parser.add_argument("--out", default="ai/sessions")
    parser.add_argument("--terms", default="ai/.redaction-terms.txt")
    parser.add_argument("--keep-temp", action="store_true")
    args = parser.parse_args()

    root = Path.cwd().resolve()
    out = (root / args.out).resolve()
    native = out / "native"
    terms = load_terms(Path(args.terms))
    red = Redactor(terms)
    generated = now_iso()

    # 1. snapshot of the session store
    temp_root = None
    if args.db:
        db = Path(args.db)
    else:
        openclaw = shutil.which("openclaw")
        if not openclaw:
            sys.exit("openclaw CLI not found on PATH")
        temp_root = Path(tempfile.mkdtemp(prefix="oc-snapshot-"))
        stdout = run([openclaw, "backup", "sqlite", "create", "--agent", "main",
                      "--repository", str(temp_root), "--json"])
        snapshot = json.loads(stdout[stdout.index("{"):stdout.rindex("}") + 1])
        db = Path(snapshot["snapshotPath"]) / "database.sqlite"
        print(f"snapshot {snapshot['manifest']['artifact']['sha256'][:16]}… ({db.stat().st_size // 1048576} MB)")

    out.mkdir(parents=True, exist_ok=True)
    native.mkdir(parents=True, exist_ok=True)
    log: list[str] = []
    transcripts: dict[str, list[dict]] = {}
    calls: dict[str, list] = {}
    per_file: dict[str, Counter] = {}

    def record(name: str, counter_before: Counter) -> None:
        delta = Counter({k: red.count[k] - counter_before.get(k, 0) for k in red.count
                         if red.count[k] != counter_before.get(k, 0)})
        if delta:
            per_file[name] = delta

    # 2 + 3. native export, transcript dump
    workspace = Path.home() / ".openclaw" / "workspace"
    for session in SESSIONS:
        alias, slug = session["alias"], session["slug"]
        export_name = f"cac-evidence-{slug}"
        if shutil.which("openclaw"):
            run(["openclaw", "sessions", "export-trajectory", "--session-key", session["key"],
                 "--workspace", str(workspace), "--output", export_name])
            source = workspace / ".openclaw" / "trajectory-exports" / export_name
            target = native / f"{slug}-trajectory"
            if target.exists():
                shutil.rmtree(target)
            shutil.copytree(source, target)
            shutil.rmtree(source, ignore_errors=True)
            for item in sorted(target.iterdir()):
                name = f"ai/sessions/native/{slug}-trajectory/{item.name}"
                before = Counter(red.count)
                raw = item.read_text(encoding="utf-8")
                if item.suffix == ".jsonl":
                    text = "\n".join(
                        json.dumps(scrub(json.loads(line), red), ensure_ascii=False, separators=(",", ":"))
                        for line in raw.split("\n") if line.strip())
                elif item.suffix == ".json":
                    obj = json.loads(raw)
                    indent = 2 if raw.startswith("{\n  ") else None
                    if json.dumps(obj, ensure_ascii=False, indent=indent) != raw.rstrip("\n"):
                        sys.exit(f"{name}: not byte-identical on round-trip; refusing to rewrite")
                    text = json.dumps(scrub(obj, red), ensure_ascii=False, indent=indent)
                    text += "\n" if raw.endswith("\n") else ""
                else:
                    text = red.text(raw)
                if raw != text:
                    item.write_text(text, encoding="utf-8")
                record(name, before)
        transcript = load_transcript(db, session["id"])
        raw_counts = Counter(row["event"].get("type") for row in transcript)
        before = Counter(red.count)
        lines, scrubbed = [], []
        for row in transcript:
            event = scrub(row["event"], red)
            scrubbed.append({"seq": row["seq"], "created_at": row["created_at"], "event": event})
            lines.append(json.dumps({"seq": row["seq"], "created_at": row["created_at"], "event": event},
                                    ensure_ascii=False, separators=(",", ":")))
        (out / f"{slug}-transcript.jsonl").write_text("\n".join(lines) + "\n", encoding="utf-8")
        record(f"ai/sessions/{slug}-transcript.jsonl", before)
        transcripts[alias] = scrubbed
        calls[alias] = list(tool_calls(transcript))
        n_calls = len(calls[alias])
        log.append(f"- **{alias}** transcript: {len(transcript)} events, {n_calls} tool calls "
                   f"(by type: {dict(sorted(raw_counts.items()))}).")
        print(f"{alias}: {len(transcript)} events, {n_calls} tool calls")

    # 4. subagent task (AI instruction to S2), for reviewers
    spawn_sections = []
    for ts, name, args_ in calls["S1"]:
        if name == "sessions_spawn":
            body = "\n".join(f"**{k}**\n\n{fence(v) if isinstance(v, str) else fence(json.dumps(v))}"
                             for k, v in scrub(args_, red).items())
            spawn_sections.append(f"## Spawn at {hms(ts)}\n\n{body}")
    if spawn_sections:
        (root / "ai" / "frontend-subagent-task.md").write_text(
            "# Task given to the frontend subagent (S2)\n\n"
            "Verbatim arguments of the `sessions_spawn` call made by the lead session, extracted by "
            "`ai/scripts/package_evidence.py` from the S1 transcript (after the redactions listed in "
            "`ai/redaction-log.md`). The follow-up messages between the two agents are in both "
            "transcripts.\n\n" + "\n\n".join(swap for swap in spawn_sections) + "\n", encoding="utf-8")

    # 5. readable transcripts
    for session in SESSIONS:
        alias, slug = session["alias"], session["slug"]
        for stale in out.glob(f"{slug}-session*.md"):
            stale.unlink()
        table, model = runs_table(native / f"{slug}-trajectory" / "events.jsonl")
        users = [ts for ts, _ in user_texts(transcripts[alias]) if ts]
        last = transcripts[alias][-1]["created_at"] if transcripts[alias] else None
        info = [["Session key", f"`{session['key']}`"], ["Session ID", f"`{session['id']}`"],
                ["Tool", session["tool"]], ["Model (as recorded)", f"`{model}`"],
                ["First user message", iso(min(users)) if users else ""],
                ["Last exported event", iso(last)],
                ["Source", f"`ai/sessions/{slug}-transcript.jsonl` (verbatim rows of OpenClaw's "
                           f"session store); native bundle in `ai/sessions/native/{slug}-trajectory/`"]]
        parts = split_parts(render_chunks(transcripts[alias]))
        for index, part in enumerate(parts, 1):
            head = (f"# {session['title']} - readable transcript"
                    + (f" (part {index}/{len(parts)})" if len(parts) > 1 else "") + "\n\n"
                    f"Generated {generated} by `ai/scripts/package_evidence.py`. Times are {TZ_NAME}. "
                    "Every event of the session is rendered here in order. Nothing is filtered except "
                    "(a) the model's hidden reasoning blocks, shown as _[omitted …]_, and (b) the narrow "
                    "redactions counted in `ai/redaction-log.md`.\n\n"
                    + md_table(info) + "\n\n## Runs (from the native trajectory export)\n\n" + md_table(table) + "\n")
            suffix = f"-part{index}" if len(parts) > 1 else ""
            (out / f"{slug}-session{suffix}.md").write_text(head + "\n".join(part) + "\n", encoding="utf-8")
        log.append(f"- **{alias}** readable transcript: {len(parts)} part(s).")

    if temp_root is not None and not args.keep_temp:
        shutil.rmtree(temp_root, ignore_errors=True)

    # 6. verification
    published = sorted(p for p in root.glob("ai/**/*") if p.is_file() and ".redaction-terms" not in p.name
                       and p.name != "redaction-log.md")
    problems = []
    residual_patterns = []
    for group, values in terms.items():
        if group == "regexes":
            residual_patterns += [(pattern, re.compile(pattern)) for pattern in values]
            continue
        bounded = group in ("local_usernames", "keywords", "third_party_names")
        residual_patterns += [(t, re.compile((r"\b" if bounded else "") + re.escape(t)
                                           + (r"\b" if bounded else ""), re.I)) for t in values]
    residual_total = 0
    for path in published:
        text = path.read_text(encoding="utf-8", errors="replace")
        rel = str(path.relative_to(root))
        if path.suffix in (".json", ".jsonl"):
            try:
                if path.suffix == ".json":
                    json.loads(text)
                else:
                    for line in text.splitlines():
                        if line.strip():
                            json.loads(line)
            except Exception as exc:  # noqa: BLE001
                problems.append(f"{rel}: invalid JSON after redaction ({exc})")
        residual = sum(len(pattern.findall(text)) for _term, pattern in residual_patterns)
        residual_total += residual
        if residual:
            problems.append(f"{rel}: {residual} residual private term(s)")
        hits = RE_KNOWN_TOKEN.findall(text)
        if hits:
            problems.append(f"{rel}: {len(hits)} credential-pattern hit(s)")
    if problems:
        sys.exit("VERIFICATION FAILED\n  " + "\n  ".join(problems))

    # commit <-> session map + session index
    commits = git_log()
    attributed = attribute_commits(commits, calls)
    with (root / "ai" / "commit-session-map.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["commit", "authored_at", "subject", "session", "commit_command_seen_at"])
        for full, at, subject, alias, best in attributed:
            writer.writerow([full[:7], datetime.fromtimestamp(at, TZ).strftime("%Y-%m-%dT%H:%M:%S+08:00"),
                             subject, alias, hms(best[2]) if best else ""])
    index_rows = []
    for session in SESSIONS:
        alias = session["alias"]
        users = [ts for ts, _ in user_texts(transcripts[alias]) if ts]
        last = transcripts[alias][-1]["created_at"] if transcripts[alias] else None
        related = [full[:7] for full, _at, _s, owner, _b in attributed if owner == alias]
        files = [f"ai/sessions/{session['slug']}-transcript.jsonl"]
        files += sorted(str(p.relative_to(root)) for p in out.glob(f"{session['slug']}-session*.md"))
        files.append(f"ai/sessions/native/{session['slug']}-trajectory/")
        index_rows.append([session["id"], session["tool"], "zai/glm-5.4", iso(min(users)) if users else "",
                           iso(last), "; ".join(files), session["purpose"], " ".join(related)])
    with (root / "ai" / "session-index.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["session_id", "tool", "model", "started_at", "ended_at", "export_file",
                         "purpose", "related_commits"])
        writer.writerows(index_rows)

    # 7. redaction log
    lines = ["# Redaction log", "",
             f"Generated {generated} by `ai/scripts/package_evidence.py`.", "",
             "## Published files and their sources", ""]
    for session in SESSIONS:
        slug = session["slug"]
        native_dir = native / f"{slug}-trajectory"
        damaged = Counter()
        for item in sorted(native_dir.iterdir()) if native_dir.is_dir() else []:
            text = item.read_text(encoding="utf-8", errors="replace")
            damaged[item.name] = sum(text.count(p) for p in PLACEHOLDERS)
        lines += [f"### {session['alias']} - {session['title']}", "",
                  f"- `ai/sessions/{slug}-transcript.jsonl`: every row of OpenClaw's `transcript_events` "
                  f"table for this session, in order, taken from a verified snapshot made with "
                  f"`openclaw backup sqlite create --agent main`. Source of the readable transcript.",
                  f"- `ai/sessions/{slug}-session*.md`: rendering of the JSONL above.",
                  f"- `ai/sessions/native/{slug}-trajectory/`: OpenClaw's native "
                  f"`openclaw sessions export-trajectory` bundle.",
                  f"- Strings that OpenClaw's own exporter had already replaced in the native bundle "
                  f"(by file): `{dict(damaged) or 'none'}`.", ""]
    lines += ["## Rules applied (the terms themselves are not published)", "",
              "| Rule | What it replaces |", "|---|---|",
              "| credential: known token format | provider/Cloud/Slack tokens, JWTs, long `Bearer`/`Basic` values, private keys |",
              "| credential: password in URL | `user:password@` part of a URL |",
              "| credential: secret in key=value | value of a `password/secret/api_key/token`-style assignment |",
              "| personal e-mail address / domain | the candidate's work e-mail address and its domain |",
              "| third-party e-mail address / domain | the recruiter's e-mail address and its domain |",
              "| third-party name | the recruiter's name |",
              "| private text pattern | text matched by the untracked patterns (titles and links of the candidate's other browser tabs, which a tab listing exposed) |",
              "| local user name | the macOS account name in paths and in command output |",
              "| personal keyword | a few words from the candidate's private notes that the model's "
              "reasoning had picked up |",
              "| omitted: hidden model reasoning block | the text of `thinking` blocks (see the "
              "declaration) |",
              "| omitted: image data | base64 image payloads in tool results |", "",
              "## Replacement counts per file", "", "| File | Rule | Count |", "|---|---|---|"]
    for name in sorted(per_file):
        lines += [f"| `{name}` | {rule} | {count} |" for rule, count in sorted(per_file[name].items())]
    lines += ["", "## Integrity checks", "",
              f"- All `.json`/`.jsonl` files under `ai/` parse after redaction: **yes**.",
              f"- Residual occurrences of any private term in the published files: **{residual_total}**.",
              "- Credential-pattern hits in the published files after redaction: **0**.",
              f"- Every commit was matched to the session that ran its `git commit` command: see "
              f"`ai/commit-session-map.csv` ({sum(1 for r in attributed if r[3] == 'NOT IN TRANSCRIPT')} "
              f"not in the transcript at export time, i.e. committed after the export).", ""]
    (root / "ai" / "redaction-log.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    print("verification: OK")
    for session, row in zip(SESSIONS, index_rows):
        print(f"  {session['alias']}: {len(row[7].split())} commits attributed; index row written")
    print("\n".join(log))


if __name__ == "__main__":
    main()
