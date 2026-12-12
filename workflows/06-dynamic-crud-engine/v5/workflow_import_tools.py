#!/usr/bin/env python3
"""Helpers to import v5-crud.json into production WITHOUT importing the sanitized template as is.

v5-crud.json is a sanitized template: credential ids and settings.errorWorkflow are REPLACE_ME and the
WebhookCRUD webhookId is null. Importing it directly would break the credentials and change the public webhook path.

  build    PRODUCTION_EXPORT.json REPO.json OUT.json --nodes "Model Allowlist" "Build Query"
           Copies from REPO only the `parameters` of the named nodes into a copy of the production export.
  compare  A.json B.json [--meta] [--no-placeholders]
           Compares nodes (by name: parameters) and connections. With --meta it also compares typeVersion,
           credentials, webhookId and settings (use it as: compare PRODUCTION_EXPORT.json OUT.json --meta).
           --no-placeholders fails when the second file still contains REPLACE_ME.
Exit code 0 only when there are no differences. Read-only except for the OUT file of `build`.
"""
import argparse
import json
import sys
from pathlib import Path


def load(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def by_name(wf):
    return {n["name"]: n for n in wf["nodes"]}


def build(prod_path, repo_path, out_path, names):
    prod, repo = load(prod_path), load(repo_path)
    prod_nodes, repo_nodes = by_name(prod), by_name(repo)
    for name in names:
        if name not in prod_nodes or name not in repo_nodes:
            sys.exit(f"Node not found in both files: {name}")
        prod_nodes[name]["parameters"] = repo_nodes[name]["parameters"]
    Path(out_path).write_text(json.dumps(prod, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {out_path} (parameters copied for: {', '.join(names)})")


def compare(a_path, b_path, meta, no_placeholders):
    a, b = load(a_path), load(b_path)
    an, bn = by_name(a), by_name(b)
    problems = []
    for name in sorted(an.keys() | bn.keys()):
        if name not in an or name not in bn:
            problems.append(f"node only in one file: {name}")
        elif an[name].get("parameters", {}) != bn[name].get("parameters", {}):
            problems.append(f"parameters differ: {name}")
        elif meta:
            for key in ("typeVersion", "credentials", "webhookId"):
                if an[name].get(key) != bn[name].get(key):
                    problems.append(f"{key} differs: {name}")
    ac, bc = a.get("connections", {}), b.get("connections", {})
    for name in sorted(ac.keys() | bc.keys()):
        if ac.get(name) != bc.get(name):
            problems.append(f"connections differ: {name}")
    if meta and a.get("settings") != b.get("settings"):
        problems.append("settings differ")
    if no_placeholders and "REPLACE_ME" in Path(b_path).read_text(encoding="utf-8"):
        problems.append("REPLACE_ME is still present")
    if problems:
        print("\n".join(problems))
        return 1
    print("No differences.")
    return 0


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build"); b.add_argument("prod"); b.add_argument("repo"); b.add_argument("out"); b.add_argument("--nodes", nargs="+", required=True)
    c = sub.add_parser("compare"); c.add_argument("a"); c.add_argument("b"); c.add_argument("--meta", action="store_true"); c.add_argument("--no-placeholders", action="store_true")
    args = p.parse_args()
    if args.cmd == "build":
        build(args.prod, args.repo, args.out, args.nodes)
    else:
        sys.exit(compare(args.a, args.b, args.meta, args.no_placeholders))
