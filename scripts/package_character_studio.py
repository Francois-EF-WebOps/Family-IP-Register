#!/usr/bin/env python3
"""Build and verify a deterministic, dependency-free Character Studio beta ZIP."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "character-studio"
FILES = [
    "index.html",
    "studio.css",
    "studio.js",
    "workflow.js",
    "characters.json",
    "schema.json",
    "workflow.schema.json",
    "README.md",
    "BETA-NOTICE.md",
]
EXTERNAL_RUNTIME = re.compile(r"""(?:src|href)\s*=\s*["']https?://""", re.I)


def build(output: Path) -> dict:
    missing = [name for name in FILES if not (APP / name).is_file()]
    if missing:
        raise SystemExit("Missing required package files: " + ", ".join(missing))

    html = (APP / "index.html").read_text(encoding="utf-8")
    if EXTERNAL_RUNTIME.search(html):
        raise SystemExit("External runtime resource found in index.html")

    fixtures = json.loads((APP / "characters.json").read_text(encoding="utf-8"))
    if set(fixtures.get("characters", {})) != {"fin", "nik"}:
        raise SystemExit("Expected exactly the approved Fin and Nik fixtures")

    output.parent.mkdir(parents=True, exist_ok=True)
    entries = {}
    for name in FILES:
        data = (APP / name).read_bytes()
        entries[name] = {
            "sha256": hashlib.sha256(data).hexdigest(),
            "size_bytes": len(data),
        }

    manifest = {
        "package": "Universal Character Studio",
        "version": "0.1.0-beta",
        "distribution": "free evaluation beta",
        "entrypoint": "index.html",
        "runtime_dependencies": [],
        "files": entries,
    }

    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name in FILES:
            archive.write(APP / name, arcname=f"Universal-Character-Studio/{name}")
        archive.writestr(
            "Universal-Character-Studio/PACKAGE-MANIFEST.json",
            json.dumps(manifest, indent=2, sort_keys=True) + "\n",
        )

    with zipfile.ZipFile(output, "r") as archive:
        bad = archive.testzip()
        if bad:
            raise SystemExit(f"ZIP CRC verification failed: {bad}")
        names = set(archive.namelist())
        expected = {f"Universal-Character-Studio/{name}" for name in FILES}
        expected.add("Universal-Character-Studio/PACKAGE-MANIFEST.json")
        if names != expected:
            raise SystemExit("ZIP contents do not match the release allowlist")
        packaged_fixtures = json.loads(
            archive.read("Universal-Character-Studio/characters.json")
        )
        if set(packaged_fixtures["characters"]) != {"fin", "nik"}:
            raise SystemExit("Packaged fixture verification failed")

    return {
        "output": str(output),
        "size_bytes": output.stat().st_size,
        "file_count": len(FILES) + 1,
        "sha256": hashlib.sha256(output.read_bytes()).hexdigest(),
        "verified": True,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(build(args.output), indent=2))


if __name__ == "__main__":
    main()
