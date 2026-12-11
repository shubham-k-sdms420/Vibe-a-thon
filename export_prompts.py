#!/usr/bin/env python3
"""Export the prompts you typed in a project's Claude Code sessions -> PROMPTS.md

Usage: python3 export_prompts.py [project_dir] [output_file]
Defaults: project_dir = cwd, output_file = <project_dir>/PROMPTS.md
"""
import json, os, re, sys, glob, datetime

NOISE = re.compile(
    r"^<(local-command|command-name|command-message|command-args|bash-|system-reminder)"
    r"|^Caveat: The messages below"
    r"|^\[Request interrupted"
    r"|^<task-notification",
    re.I,
)
STRIP_TAGS = re.compile(r"<system-reminder>.*?</system-reminder>", re.S)

# Never let a pasted credential reach PROMPTS.md.
AI_SECTION = """# AI tools and prompts — Maitre

How AI was used to build this, and how AI is used inside the product. Part 2
is the complete, unedited list of every prompt I typed.

---

# Part 1 — the AI used

## Building it

| What | Which | Used for |
|---|---|---|
| Agent | **Claude Code** (CLI) | All of the build: code, tests, debugging, refactors |
| Model | **Claude Opus 5** | The whole session; Fable is not allowed under the rules |
| MCP — Playwright | browser automation | Driving the real UI to find bugs, and every screenshot in `docs/` |
| MCP — Context7 | live library docs | Recharts and Tailwind v4 APIs, rather than trusting stale memory |
| MCP — chrome-devtools | console and network | Debugging the front end |
| MCP — shadcn | component registry | Looked at, not used; the UI is hand-written |
| Skill — dataviz | chart method + palette validator | Chose the chart forms and **proved** the colours are colourblind-safe |

### Things AI got wrong, and how I caught them

Worth saying plainly, because it is the honest part of "using AI well":

- It first wrote the prompt extractor in bash. Multi-line prompts broke it and
  it reported 92 prompts that did not exist. Rewritten in Python.
- Its first chart palette **failed** the accessibility validator twice. The
  numbers, not taste, settled it: final pair is `#0b8457` + `#D98262`.
- It thought `claude-3.5-sonnet` was a current OpenRouter model. It is not.
  The live model list settled that too.
- Playwright caught a blocking message that contradicted itself, and a table
  that looked seatable but would have been refused by the server.

The pattern: **the model proposes, a check decides.** 28 automated tests, a
palette validator, and a real browser.

## Inside the product

Two places, both deliberately narrow.

**1. Reading plain English.** `Sharma, 4, 8pm, birthday` becomes a structured
booking. A time in the text makes it a reservation; no time makes it a walk-in.

**2. The shift brief.** Press *Brief me* and the floor reads itself back as the
two or three things that need the host now.

The split is the point: **the engine computes every fact, the model only picks
which ones matter and phrases them.** The model is handed calculated statements,
never the raw floor, so it cannot invent a table or a time.

Model: `anthropic/claude-haiku-5.5` via **OpenRouter**, called only from the
server. The key lives in `.env`, which is gitignored and never shipped to the
browser.

> One real bug: the brief returned nothing at all on the first attempt. Haiku
> was spending its whole token budget on internal reasoning and emitting empty
> content. Reasoning is switched off for that call — the engine has already
> done the reasoning.

### Where AI is deliberately NOT used

**No seating decision is made by a model.** Which table, which tables are
excluded and why, how long a wait is, every number on the Insights tab — all of
it is ordinary code in `app/src/engine.ts`, and all of it is unit tested.

That is a choice, not a shortcut. A host needs the same answer twice for the
same floor, and needs to see the reason. A model gives neither guarantee.

---

"""

SECRETS = [
    (re.compile(r"sk-or-v1-[A-Za-z0-9]{16,}"),            "sk-or-v1-<REDACTED>"),
    (re.compile(r"sk-ant-[A-Za-z0-9_\-]{16,}"),           "sk-ant-<REDACTED>"),
    (re.compile(r"sk-proj-[A-Za-z0-9_\-]{16,}"),          "sk-proj-<REDACTED>"),
    (re.compile(r"sk-[A-Za-z0-9]{32,}"),                  "sk-<REDACTED>"),
    (re.compile(r"gsk_[A-Za-z0-9]{20,}"),                 "gsk_<REDACTED>"),
    (re.compile(r"AIza[A-Za-z0-9_\-]{30,}"),              "AIza<REDACTED>"),
    (re.compile(r"gh[pousr]_[A-Za-z0-9]{20,}"),           "ghp_<REDACTED>"),
    (re.compile(r"xox[baprs]-[A-Za-z0-9\-]{10,}"),        "xox-<REDACTED>"),
    (re.compile(r"AKIA[0-9A-Z]{16}"),                     "AKIA<REDACTED>"),
    (re.compile(r"(?i)\b(api[_-]?key|secret|token|password|passwd)\b\s*[:=]\s*\S+"),
     r"\1=<REDACTED>"),
]


def redact(t):
    for pat, repl in SECRETS:
        t = pat.sub(repl, t)
    return t


def text_of(content):
    """Return the human-typed text of a user message, or '' if it isn't one."""
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        # A real prompt is text blocks only. Any tool_result block => not a prompt.
        if any(isinstance(b, dict) and b.get("type") == "tool_result" for b in content):
            return ""
        return "\n".join(
            b.get("text", "") for b in content
            if isinstance(b, dict) and b.get("type") == "text"
        )
    return ""


def main():
    proj = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.getcwd())
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(proj, "PROMPTS.md")
    slug = proj.replace("/", "-")
    d = os.path.join(os.path.expanduser("~"), ".claude", "projects", slug)
    if not os.path.isdir(d):
        sys.exit(f"No Claude Code transcripts found at {d}")

    prompts, seen = [], set()
    for f in sorted(glob.glob(os.path.join(d, "*.jsonl")), key=os.path.getmtime):
        for line in open(f, encoding="utf-8", errors="replace"):
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue
            rtype = rec.get("type")
            if rtype == "queue-operation":
                # messages typed while Claude was mid-turn
                if rec.get("operation") != "enqueue":
                    continue
                t = rec.get("content") or ""
            elif rtype == "user":
                t = text_of((rec.get("message") or {}).get("content"))
            else:
                continue
            t = redact(STRIP_TAGS.sub("", t).strip())
            if not t or NOISE.match(t):
                continue
            key = " ".join(t.split())
            if key in seen:
                continue
            seen.add(key)
            prompts.append((rec.get("timestamp", ""), t, os.path.basename(f)[:8]))

    now = datetime.datetime.now().astimezone()
    with open(out, "w", encoding="utf-8") as fh:
        fh.write(AI_SECTION)
        fh.write("# Part 2 — the prompt log\n\n")
        fh.write("Every instruction I gave Claude Code while building this project, in order "
                 "and unedited. Auto-extracted from the local session transcripts by "
                 "`export_prompts.py`.\n\n")
        fh.write(f"- Prompts: **{len(prompts)}**\n")
        if prompts:
            fh.write(f"- First: `{prompts[0][0]}`\n- Last: `{prompts[-1][0]}`\n")
        fh.write(f"- Generated: `{now:%Y-%m-%d %H:%M:%S %Z}`\n\n---\n")
        for i, (ts, t, sess) in enumerate(prompts, 1):
            fh.write(f"\n## {i}. `{ts}`\n\n<sub>session {sess}</sub>\n\n")
            fence = "````" if "```" in t else "```"
            fh.write(f"{fence}text\n{t}\n{fence}\n")

    print(f"Wrote {out}  ({len(prompts)} prompts)")


if __name__ == "__main__":
    main()
