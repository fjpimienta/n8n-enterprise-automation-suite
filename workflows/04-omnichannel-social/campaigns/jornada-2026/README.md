# Jornada social campaign (8 posts, 18 Dec 2026 to 14 Jan 2027)

Publishes the 8 posts of the Jornada social plan on their dates through n8n, reusing the Facebook and LinkedIn accounts and
credentials of `v4/OmniChannel`, with fixed copy (`posts.json`), one branded image per post (served by hosting3m.com) and UTM links.

- How to build, test, import and publish it: [`RUNBOOK.md`](RUNBOOK.md).
- `jornada-campaign.json` is a sanitized template: never import it directly; `build_import.py` writes the import files outside the repo.
- Tests: `node workflows/04-omnichannel-social/campaigns/jornada-2026/tests/test_campaign.mjs` (from the repository root).
- Content rules: no client names, no prices, features in development only as "en desarrollo", never "garantiza".
  `build_import.py --check` rejects prices and guarantee wording.
