"""Copy this folder's raw agent sessions into ai/sessions.

Replaces keys, passwords and personal data with [redacted:...] and changes
nothing else. What counts as private is worked out from this machine at run
time, so none of it is written into this file.

Run: python3 -I ai/save_sessions.py
"""
import collections
import ipaddress
import json
import pathlib
import re
import subprocess
import sys

PROJECT = pathlib.Path(__file__).resolve().parent.parent
HOME = pathlib.Path.home()
SOURCE = HOME / ".claude-career/projects" / re.sub(r"[^A-Za-z0-9]", "-", str(PROJECT))
OUT = PROJECT / "ai/sessions"
MINE = PROJECT.parents[1]
OWN_GITHUB = "mstomar698"

PATTERNS = [
    ("token", r"\bwhsec_[A-Za-z0-9+/=]{24,}"),
    ("token", r"\bgh[opsur]_[A-Za-z0-9]{20,}"),
    ("token", r"\bgithub_pat_\w{20,}"),
    ("token", r"\b(?:sk|rk)[-_][A-Za-z0-9_-]{16,}"),
    ("token", r"\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}"),
    ("token", r"\b(?:AKIA[0-9A-Z]{16}|AIza[\w-]{30,}|xox[abp]-[\w-]{10,})"),
    ("email", r"(?:(?<=\\n)|(?<=\\t)|(?<![\\\w.+-]))(?!noreply@)[\w.+-]+@(?!example\.)[\w-]+(?:\.[\w-]+)*\.(?:com|in|org|net|io|dev|co|ai)\b"),
    ("account-id", r"(?:(?<=team_)|(?<=prj_))[A-Za-z0-9]{20,}"),
    ("account-id", r"(?<![\w-])mayankstomar125-\d+"),
    ("account-id", r'(?<="id": ")[A-Za-z0-9]{24}(?=")'),
    ("account-id", r'(?<=(?:Uuid|uuid)":")[\w-]{36}(?=","(?:organization|account))'),
]
ACCOUNT_KEYS = {"accountUuid", "organizationUuid", "account_uuid", "organization_uuid", "device_id", "deviceId"}


def escaped(text):
    """The form a string takes inside JSON nested in a string."""
    return json.dumps(text, ensure_ascii=False)[1:-1]


def env_files():
    for path in MINE.rglob(".env*"):
        if path.is_file() and "node_modules" not in path.parts:
            yield path


def private_literals():
    found = {}
    names = set()
    for path in env_files():
        for line in path.read_text(errors="replace").splitlines():
            match = re.match(r"\s*(?:export )?([A-Za-z_]\w*)=(.*)", line)
            if not match:
                continue
            name, value = match[1], match[2].strip().strip("\"'")
            names.add(name)
            secret = re.search(r"KEY|SECRET|TOKEN|PASSWORD|PEPPER|DSN", name, re.I) or re.search(r"://[^/]*:[^/]*@", value)
            if secret and len(value) >= 8:
                found[value] = "key"
            elif len(value) >= 12 and name != "APP_URL" and not re.match(r"https?://(localhost|127\.)", value):
                found[value] = "env-value"
            # A pooler user name is "postgres.<project ref>"; the ref also turns up alone.
            if name == "user" and "." in value:
                found[value.split(".")[-1]] = "env-value"

    hosts = HOME / ".config/gh/hosts.yml"
    if hosts.exists():
        for account in re.findall(r"^\s{8}([\w-]+):\s*$", hosts.read_text(), re.M):
            if account != OWN_GITHUB:
                found[account] = "other-account"
    status = subprocess.run(["gh", "auth", "status"], capture_output=True, text=True)
    for account in re.findall(r"account ([\w-]+)", status.stdout + status.stderr):
        if account != OWN_GITHUB:
            found[account] = "other-account"

    rules = HOME / ".claude-career/CLAUDE.md"
    if rules.exists():
        for line in rules.read_text().splitlines():
            line = line.strip()
            # Sentence by sentence too: a summary quotes them in pieces.
            for part in [line, *re.split(r"(?<=[.;:])(?:\*\*)?\s+|\s*\(|(?<=voice),?", line)]:
                part = part.strip(" *-0123456789.")
                if len(part) >= 20:
                    found[part] = "private-rules"
            # Names and paths the rules mention, wherever else they appear.
            for name in re.findall(r"\*\*([A-Z][\w ]{6,30})\*\*", line) + re.findall(r"`(/Users/[^`]+)`", line):
                found[name] = found[name.lower()] = "private-rules"
                if name.startswith("/"):
                    found["/".join(pathlib.Path(name).parts[-3:-1])] = "private-rules"

    # Permission rules in personal settings can name files from other work.
    settings = HOME / ".claude-career/settings.json"
    if settings.exists():
        for name in re.findall(r"rm:([\w.-]+\.\w+)", settings.read_text()):
            found[name] = "private-settings"
    # Database organisation IDs turn up in tool results, and addresses in echoed request headers.
    for path in SOURCE.rglob("*.jsonl"):
        text = path.read_text(errors="replace")
        for value in re.findall(r'organization_(?:id|slug)\\*":\s*\\*"([a-z]{20})', text):
            found[value] = "account-id"
        for header in re.findall(r'x-(?:forwarded-for|real-ip|vercel-forwarded-for)\\*":\s*\\*"([\d., ]+)', text):
            for value in re.findall(r"(?:\d{1,3}\.){3}\d{1,3}", header):
                if ipaddress.ip_address(value).is_global:
                    found[value] = "ip-address"
    return found, names


def rules():
    literals, env_names = private_literals()
    compiled = [(label, re.compile(pattern)) for label, pattern in PATTERNS]
    for text in sorted(literals, key=len, reverse=True):
        # Also as it is written inside a search pattern in some command.
        forms = "|".join({re.escape(f) for t in (text, re.escape(text)) for f in (t, escaped(t))})
        compiled.insert(0, (literals[text], re.compile(forms)))

    for entry in PROJECT.parent.iterdir():
        name = entry.name
        if name == PROJECT.name or name.startswith(".") or name == "README.md":
            continue
        quoted = re.escape(name)
        if re.fullmatch(r"[a-z]{1,8}", name):
            # An ordinary word: only hide it where it is a folder name.
            pattern = rf"(?<=dec-job-asgmnts/){quoted}\b|(?<=\d\d:\d\d ){quoted}(?=\n|\\n|$)"
        else:
            pattern = rf"(?<![\w-]){quoted}(?![\w-])"
        compiled.append(("other-project", re.compile(pattern)))
        stem = name.split("-")[0].split(".")[0]
        if len(stem) >= 7 and stem not in ("incident", "margaret"):
            compiled.append(("other-project", re.compile(rf"(?i)\b{re.escape(stem)}\b")))

    if env_names:
        one = "(?:" + "|".join(sorted(map(re.escape, env_names), key=len, reverse=True)) + ")"
        compiled.append(("other-project-settings", re.compile(rf"{one}(?:(?:\n|\\n){one}){{4,}}")))
    return compiled


def scrub(value, compiled, counts):
    """Redact every string in a record, leaving its shape alone."""
    if isinstance(value, str):
        for label, pattern in compiled:
            value, hits = pattern.subn(f"[redacted:{label}]", value)
            counts[label] += hits
        return value
    if isinstance(value, list):
        return [scrub(item, compiled, counts) for item in value]
    if isinstance(value, dict):
        clean = {}
        if value.get("type") == "auto_mode_rules" and "text" in value:
            counts["private-settings"] += 1
            value = {**value, "text": "[redacted:private-settings]"}
        for key, item in value.items():
            if key in ACCOUNT_KEYS and isinstance(item, str):
                counts["account-id"] += 1
                item = "[redacted:account-id]"
            clean[scrub(key, compiled, counts)] = scrub(item, compiled, counts)
        return clean
    return value


def redact_record(raw, compiled, counts):
    """Return the record untouched unless something in it had to be hidden."""
    record = json.loads(raw)
    clean = scrub(record, compiled, counts)
    if clean == record:
        return raw
    return json.dumps(clean, ensure_ascii=False, separators=(",", ":"))


def leftovers(compiled):
    """Keys and tokens still in the copy, which must never be committed."""
    checks = [(label, pattern) for label, pattern in compiled if label in ("key", "token")]
    found = collections.Counter()
    for path in OUT.rglob("*"):
        if path.is_file():
            text = path.read_text(errors="replace")
            for label, pattern in checks:
                found[label] += len(pattern.findall(text))
    return +found


def main():
    compiled = rules()
    counts = collections.Counter()
    for source in sorted(SOURCE.rglob("*.json*")):
        relative = source.relative_to(SOURCE)
        # precompact.json is a cache that comes and goes, not a record of the session.
        if relative.parts[0] == "memory" or relative.name == "precompact.json":
            continue
        text = source.read_text(errors="replace")
        if source.suffix == ".json":
            text = redact_record(text, compiled, counts)
        else:
            lines = []
            for line in text.split("\n"):
                if line.strip():
                    try:
                        line = redact_record(line, compiled, counts)
                    except json.JSONDecodeError:
                        # A record still being written; leave it for the next run.
                        continue
                lines.append(line)
            text = "\n".join(lines)
        target = OUT / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)
    print(dict(counts))
    survived = leftovers(compiled)
    if survived:
        sys.exit(f"Private values survived redaction, do not commit: {dict(survived)}")


if __name__ == "__main__":
    main()
