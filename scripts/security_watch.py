#!/usr/bin/env python3
"""Repository integrity and high-confidence credential-pattern monitor.

This detects committed changes to sensitive repository paths and common,
high-confidence credential formats. It does not detect file reads, clones,
account sign-ins, or activity outside this repository.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAX_FILE_BYTES = 1_000_000
SKIP_PARTS = {".git", "node_modules", ".venv", "venv", "__pycache__"}
TEXT_SUFFIXES = {
    ".md", ".txt", ".py", ".js", ".ts", ".json", ".yml", ".yaml", ".toml",
    ".ini", ".cfg", ".sh", ".html", ".css", ".xml", ".svg", ".env", ".properties",
}
SECRET_PATTERNS = {
    "private_key_header": re.compile(r"-----BEGIN (?:RSA |OPENSSH |EC |DSA |PGP )?PRIVATE KEY-----"),
    "github_classic_token": re.compile(r"\bgh[pousr]_[A-Za-z0-9_]{30,}\b"),
    "github_fine_grained_token": re.compile(r"\bgithub_pat_[A-Za-z0-9_]{22,}\b"),
    "aws_access_key_id": re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    "google_api_key": re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b"),
    "slack_token": re.compile(r"\bxox[baprs]-[0-9A-Za-z-]{20,}\b"),
    "stripe_live_secret": re.compile(r"\bsk_live_[0-9A-Za-z]{24,}\b"),
}
PROTECTED_EXACT = {
    "SECURITY.md", "CODEOWNERS", ".github/CODEOWNERS",
    "docs/SECURITY.md", ".gitignore",
}
PROTECTED_PREFIXES = (".github/workflows/",)
PROTECTED_FILES = {"scripts/security_watch.py", "tests/test_security_watch.py"}


def run_git(*args: str) -> str:
    result = subprocess.run(
        ["git", "-C", str(ROOT), *args],
        check=True, capture_output=True, text=True, timeout=20,
    )
    return result.stdout


def is_protected_path(path: str) -> bool:
    normalized = path.replace("\\", "/")
    if normalized.startswith("./"):
        normalized = normalized[2:]
    return (
        normalized in PROTECTED_EXACT
        or normalized in PROTECTED_FILES
        or any(normalized.startswith(prefix) for prefix in PROTECTED_PREFIXES)
        or Path(normalized).name.lower() in {".env", ".env.local", "credentials.json", "secrets.json"}
    )


def changed_paths(base: str | None, head: str | None) -> list[str]:
    if not base or not head or set(base) == {"0"}:
        return []
    return sorted(set(run_git("diff", "--name-only", f"{base}...{head}").splitlines()))


def tracked_paths() -> list[str]:
    raw = subprocess.run(
        ["git", "-C", str(ROOT), "ls-files", "-z"],
        check=True, capture_output=True,
    ).stdout
    return [p.decode("utf-8", "replace") for p in raw.split(b"\0") if p]


def scan_text(content: str) -> list[dict]:
    findings = []
    for line_number, line in enumerate(content.splitlines(), start=1):
        for pattern_name, pattern in SECRET_PATTERNS.items():
            if pattern.search(line):
                findings.append({"type": "credential_pattern", "pattern": pattern_name, "line": line_number})
    return findings


def scan_file(path: Path, relative: str) -> list[dict]:
    try:
        if path.stat().st_size > MAX_FILE_BYTES or path.suffix.lower() not in TEXT_SUFFIXES and path.name not in {".env", "Dockerfile", "Makefile"}:
            return []
        content = path.read_text(encoding="utf-8", errors="ignore")
    except (OSError, UnicodeError):
        return []
    return [dict(item, path=relative) for item in scan_text(content)]


def build_report(base: str | None, head: str | None, scan_all: bool = False) -> dict:
    changed = changed_paths(base, head)
    findings = [
        {"type": "protected_path_modified", "path": path}
        for path in changed if is_protected_path(path)
    ]
    paths = tracked_paths() if scan_all else changed
    for relative in paths:
        findings.extend(scan_file(ROOT / relative, relative))
    # Stable de-duplication makes repeated runs idempotent.
    unique = {}
    for finding in findings:
        key = json.dumps(finding, sort_keys=True)
        unique[key] = finding
    return {
        "schema_version": 1,
        "changed_path_count": len(changed),
        "scan_scope": "all_tracked_text_files" if scan_all else "changed_files",
        "finding_count": len(unique),
        "findings": list(unique.values()),
        "limitations": [
            "Does not detect file reads, repository clones, account sign-ins, or activity outside this repository.",
            "Pattern matching is not a substitute for GitHub Secret Scanning or a full security review.",
        ],
    }


def write_outputs(report: dict, report_path: Path) -> None:
    report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    alert = "true" if report["finding_count"] else "false"
    output_path = os.environ.get("GITHUB_OUTPUT")
    if output_path:
        with open(output_path, "a", encoding="utf-8") as stream:
            stream.write(f"alert={alert}\n")
            stream.write(f"finding_count={report['finding_count']}\n")
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as stream:
            stream.write("# Repository security watch\n\n")
            stream.write(f"- Scan scope: {report['scan_scope']}\n")
            stream.write(f"- Changed paths: {report['changed_path_count']}\n")
            stream.write(f"- Findings: {report['finding_count']}\n\n")
            if report["findings"]:
                stream.write("| Type | Path | Line | Pattern |\n|---|---|---:|---|\n")
                for item in report["findings"]:
                    stream.write(
                        f"| {item['type']} | {item.get('path','')} | "
                        f"{item.get('line','')} | {item.get('pattern','')} |\n"
                    )
                stream.write("\nNo credential values or source snippets are included.\n")
            else:
                stream.write("No monitored changes or high-confidence credential patterns found.\n")
            stream.write("\n**Limitations:** this monitor does not observe reads, clones, sign-ins, or other services.\n")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default=os.environ.get("BASE_SHA"))
    parser.add_argument("--head", default=os.environ.get("HEAD_SHA"))
    parser.add_argument("--scan-all", action="store_true")
    parser.add_argument("--report", type=Path, default=Path("security-watch-report.json"))
    args = parser.parse_args()
    try:
        report = build_report(args.base, args.head, args.scan_all)
        write_outputs(report, args.report)
        print(f"Security watch complete: {report['finding_count']} finding(s); report contains no secret values.")
        return 0
    except (OSError, subprocess.SubprocessError) as exc:
        print(f"Security watch failed: {type(exc).__name__}: {exc}")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
