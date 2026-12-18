#!/usr/bin/env python3
"""Build the n8n import file of the Jornada campaign workflow.

The repository keeps a sanitized template (jornada-campaign.json: REPLACE_ME credentials, ids and
errorWorkflow, no campaign copy). This script writes a ready-to-import file OUTSIDE the repository:

  * injects the copy of posts.json into the "Pick Post" node;
  * sets the mode ("dry-run" posts nothing and previews all 8 posts; "live" publishes on schedule);
  * copies the Facebook page id, the LinkedIn organization and person ids, the credential
    references and settings.errorWorkflow from an export of the running v4/OmniChannel workflow,
    so the campaign posts with exactly the same accounts and credentials.

Usage (from the repository root):
  python3 -I workflows/04-omnichannel-social/campaigns/jornada-2026/build_import.py --mode dry-run
  python3 -I workflows/04-omnichannel-social/campaigns/jornada-2026/build_import.py --mode live

Options:
  --source PATH   OmniChannel export to copy ids and credentials from
                  (default: workflows/04-omnichannel-social/v4/v4-omnichanel.json)
  --out-dir PATH  where to write the import file (default: ~/h3m-campaign)
  --check         validate posts.json and the template only; write nothing
"""
import argparse
import json
import os
import re
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
TEMPLATE = HERE / "jornada-campaign.json"
POSTS = HERE / "posts.json"
DEFAULT_SOURCE = REPO / "workflows/04-omnichannel-social/v4/v4-omnichanel.json"
SITE = REPO / "hosting3m-workspace/projects/hosting3m-site"
SITE_IMAGES = SITE / "public/images/social/jornada"
SITEMAP = SITE / "public/sitemap.xml"
SITE_SRC = SITE / "src/app"
CHANNELS = {"facebook_page", "linkedin_org", "linkedin_person"}
# Wording the campaign rules forbid (no price, no guarantees). Checked case-insensitively.
FORBIDDEN = [r"\$\s?\d", r"\bprecio", r"\bmxn\b", r"\bgarantiza", r"\bevita(?:r)? multas"]
MARKER = "/*POSTS_JSON*/null"


def fail(msg):
    sys.exit(f"ERROR: {msg}")


def node(workflow, name):
    for n in workflow["nodes"]:
        if n["name"] == name:
            return n
    fail(f"node '{name}' not found")


def site_paths():
    """Pages the site publishes, read from its sitemap (e.g. '/', '/jornada')."""
    urls = re.findall(r"<loc>https://hosting3m\.com(/[^<]*)</loc>", SITEMAP.read_text(encoding="utf-8"))
    return set(urls)


def site_ids():
    """Element ids written in the site templates, so a #fragment can only point to a section that exists."""
    ids = set()
    for f in [*SITE_SRC.rglob("*.html"), *SITE_SRC.rglob("*.ts")]:
        ids.update(re.findall(r'\bid="([a-z0-9-]+)"', f.read_text(encoding="utf-8")))
    return ids


def check_link(post, paths, ids):
    path = post.get("path")
    if path is not None and path not in paths:
        fail(f"post {post['slot']}: path {path} is not a page in the site sitemap")
    fragment = post.get("fragment")
    if fragment is not None and (not re.fullmatch(r"[a-z0-9-]+", fragment) or fragment not in ids):
        fail(f"post {post['slot']}: fragment #{fragment} is not an element id in the site templates")


def check_posts(campaign):
    posts = campaign["posts"]
    paths, ids = site_paths(), site_ids()
    if campaign["landing_path"] not in paths:
        fail(f"landing_path {campaign['landing_path']} is not a page in the site sitemap")
    if len(posts) != 8:
        fail(f"expected 8 posts, found {len(posts)}")
    dates = [p["date"] for p in posts]
    if dates != sorted(dates) or len(set(dates)) != len(dates):
        fail("post dates must be unique and in order")
    for p in posts:
        date.fromisoformat(p["date"])
        if p["text"].count("{LINK}") != 1:
            fail(f"post {p['slot']}: the text needs exactly one {{LINK}}")
        check_link(p, paths, ids)
        if not p["channels"] or not set(p["channels"]) <= CHANNELS:
            fail(f"post {p['slot']}: channels must be a non-empty subset of {sorted(CHANNELS)}")
        if not (SITE_IMAGES / p["image"]).is_file():
            fail(f"post {p['slot']}: image {p['image']} is not in {SITE_IMAGES.relative_to(REPO)}")
        full = f"{p['text']} {p.get('hashtags', '')}"
        for pattern in FORBIDDEN:
            if re.search(pattern, full, re.IGNORECASE):
                fail(f"post {p['slot']}: forbidden wording /{pattern}/")
        if len(full) > 2800:
            fail(f"post {p['slot']}: text too long for LinkedIn ({len(full)} chars)")
    return posts


def ids_from_source(source):
    get_page = node(source, "GetPageTokens")
    company = node(source, "Post Company")
    personal = node(source, "Post Personal")
    values = {
        "facebook_page_id": str(get_page["parameters"]["node"]).lstrip("="),
        "linkedin_org_id": str(company["parameters"]["organization"]).lstrip("="),
        "linkedin_person_id": str(personal["parameters"]["person"]).lstrip("="),
    }
    for key, value in values.items():
        if not re.fullmatch(r"[A-Za-z0-9_-]+", value):
            fail(f"{key} in the source export is not a plain id")
    creds = {
        "facebookGraphApi": get_page["credentials"]["facebookGraphApi"],
        "linkedInCommunityManagementOAuth2Api": company["credentials"]["linkedInCommunityManagementOAuth2Api"],
    }
    error_workflow = source.get("settings", {}).get("errorWorkflow")
    return values, creds, error_workflow


def mask(value):
    value = str(value)
    return value[:2] + "…" + value[-2:] if len(value) > 4 else "…"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mode", choices=["dry-run", "live"])
    ap.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    ap.add_argument("--out-dir", type=Path, default=Path.home() / "h3m-campaign")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    template = json.loads(TEMPLATE.read_text(encoding="utf-8"))
    campaign = json.loads(POSTS.read_text(encoding="utf-8"))
    posts = check_posts(campaign)
    pick = node(template, "Pick Post")
    if pick["parameters"]["jsCode"].count(MARKER) != 1:
        fail("Pick Post marker not found in the template")
    if args.check:
        print(f"OK: {len(posts)} posts, {posts[0]['date']} to {posts[-1]['date']}; template is sanitized.")
        return
    if not args.mode:
        fail("--mode dry-run or --mode live is required")

    source = json.loads(args.source.read_text(encoding="utf-8"))
    values, creds, error_workflow = ids_from_source(source)

    pick["parameters"]["jsCode"] = pick["parameters"]["jsCode"].replace(
        MARKER, json.dumps(campaign, ensure_ascii=False))
    config = node(template, "Config")
    code = config["parameters"]["jsCode"]
    code = code.replace("mode: 'dry-run',", f"mode: '{args.mode}',", 1)
    for key, value in values.items():
        code = code.replace(f"{key}: 'REPLACE_ME',", f"{key}: '{value}',", 1)
    if "'REPLACE_ME'" in code:
        fail("Config still has REPLACE_ME values")
    config["parameters"]["jsCode"] = code
    for n in template["nodes"]:
        for cred_type in list(n.get("credentials", {})):
            n["credentials"][cred_type] = dict(creds[cred_type])
    if error_workflow:
        template["settings"]["errorWorkflow"] = error_workflow
    else:
        del template["settings"]["errorWorkflow"]
        print("WARNING: the source has no errorWorkflow; set it in the workflow settings after importing.")
    leftovers = [n["name"] for n in template["nodes"]
                 for c in n.get("credentials", {}).values() if c.get("id") == "REPLACE_ME"]
    if leftovers or template["settings"].get("errorWorkflow") == "REPLACE_ME":
        fail(f"the import file still has REPLACE_ME credentials or errorWorkflow: {leftovers}")

    args.out_dir.mkdir(parents=True, exist_ok=True)
    os.chmod(args.out_dir, 0o700)
    target = args.out_dir / f"jornada-campaign.{args.mode}.json"
    target.write_text(json.dumps(template, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.chmod(target, 0o600)
    print(f"Wrote {target} (mode {args.mode}, {len(posts)} posts)")
    print("Copied from the source: " + ", ".join(f"{k}={mask(v)}" for k, v in values.items()))
    print("Credentials: " + ", ".join(f"{t} -> '{c['name']}'" for t, c in creds.items()))


if __name__ == "__main__":
    main()
