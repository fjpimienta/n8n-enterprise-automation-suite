# 06 Dynamic CRUD engine: workflow exports

Versions `v1` to `v6` of the generic CRUD engine (`crud/<version>/:model`). See the README of each version for its flow and its security rules.

## Status of the exports

| Folder | Export | Status |
|---|---|---|
| `v5/` | `v5-crud.json` | **Sanitized export of the LIVE active version** (exported by the owner on 2026-12-01). It is a reference for comparison and is **not imported or published from the repository**. |
| `v6/` | `v6-crud.json` | **Raw copy, unchanged. Its sanitizing is pending** (see below). |
| `v1/` to `v4/` | legacy engines | Raw copies kept for history. They are being retired; see `hosting3m-workspace/projects/hotel-erp/docs/changes/2026-11-29_legacy-crud-retirement-plan.md`. |

## `v5-crud.json`: how it was sanitized

Removed: the workflow `id`, every version id, the `webhookId`, `meta.instanceId` and `pinData`. Replaced: credential references by `{"id": "REPLACE_ME", "name": "<descriptive name>"}`, `settings.errorWorkflow` by `REPLACE_ME`, and `active` is `false`. Nodes, `parameters` and `connections` are exactly those of the live version (the comparison of the root `CLAUDE.md` gives `No differences.`); the repository copy was already identical to the live one apart from these fields. **No secret is embedded**; the node that validates the token is an execute-workflow node that calls the shared token-validation sub-workflow by reference.

**Current design, recorded unchanged:** the webhook of the engine accepts any origin (`allowedOrigins` is a wildcard). Reviewing it would be a separate change of a live workflow.

## `v6-crud.json`: sanitizing pending

The sanitized export of `v6/CRUD` is **deliberately not part of this change**. The offline change-control test `v6/tests/test_agri_sale_sp.mjs` (run by CI) compares the whole workflow file, except its `Build Query` node, with the version of the base branch by exact text equality. A sanitized file (no `id`, no `webhookId`, placeholder credentials) would differ from the base and fail that check. The sanitizing will be done in a **separate pull request, together with the agro-erp owner**, adjusting that test so that it ignores the sanitized fields on both sides.

**Public `companys` exception.** The `If` node of `v6-crud.json` uses the same effective operation as `Security Validation` (`action` first, then `operation`; `getall`, `list` and `select` count as `getall`). The change-control block of `test_agri_sale_sp.mjs` accepts exactly this one `If` condition change and keeps every other comparison strict. Details: [`v6/README.md`](./v6/README.md).

**Child models.** `Build Query` of `v6-crud.json` scopes the child models without a tenant column through their parent tenant (`PARENT_SCOPE`). The change-control block of `test_agri_sale_sp.mjs` accepts exactly that block, pinned in `v6/tests/parent_scope_edits.json`. Details: [`v6/README.md`](./v6/README.md).
