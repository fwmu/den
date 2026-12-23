#!/usr/bin/env python3
"""Whether a release was proved with Rust crates, which this repository doesn't have: uses_crates.py DEN NAME VERSION"""
import json, pathlib, sys

den, name, version = sys.argv[1:]
index = json.loads(pathlib.Path(den, "index", f"{name}.json").read_text())
proof = next(r for r in index["versions"] if r["version"] == version)["proof"]
sys.exit(0 if any(used.startswith("rox:") for used in proof["with"]) else 1)
