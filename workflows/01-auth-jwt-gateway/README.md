# 01 Auth JWT gateway: workflow exports

This folder holds the n8n workflows that issue and validate the tokens used by the dashboard, the other Angular applications and the CRUD engines. The token itself is signed by a separate internal service; these workflows only call it.

**The files for `v3/GeneraToken`, `v4/GeneraToken`, `v3/SW Genera Token` and `v3/SW ValidaToken` are sanitized exports of the LIVE active versions (exported by the owner on 2026-12-01).** They replace older raw copies that were outdated or mislabeled. They are references for comparison: **they are not imported or published from the repository** (see the n8n 2.x procedure of the root `CLAUDE.md`).

## Workflows and what they do (no ids)

| Workflow | File | Function | Live and used |
|---|---|---|---|
| `v3/GeneraToken` | `v3/v3_GeneraToken.json` | Public webhook that takes the login data of the request, asks the internal token service for a token and answers it. The applications point their token URL at it. | **Live and used** (dashboard, agro-erp and the shared auth library use its path). This is the **live version**. |
| `v4/GeneraToken` | `v4/v4_GeneraToken.json` | The same flow with a single JSON body instead of separate fields. | **Live and in use in production** (verified on 2026-12-01 from the n8n execution history; owner-reported). No application of this repository points at it, so the callers are outside the repository. This file replaces a copy that carried the name `v3/GeneraToken` by mistake. |
| `v3/SW Genera Token` | `v3/v3_SW Genera Token.json` | Sub-workflow (execute-workflow trigger) that gets a token for a caller that passes the user data; used by workflows such as the news and omnichannel ones. | Published. Recorded as used on 2026-12-01; see the note about `FIX` below. **New in the repository** (there was no copy). |
| `v3/SW ValidaToken` | `v3/v3_SW ValidaToken.json` | Sub-workflow that validates the token of a request against the internal token service and answers the validation result with the user data. Called by the CRUD engines that are still live (`v5/CRUD`, `v6/CRUD`) and by others. | **Live and used**. This is the **live version** (seven nodes, including a review-bypass branch, see below). It is never retired. |

### Unpublished on 2026-12-30, without an export here

The owner unpublished both on 2026-12-30 because no use was found. They were not deleted: if something turns out to need one, publish it again in n8n.

Read by the owner from the published versions in the n8n database on 2026-12-30, with secrets masked. The descriptions below come from that reading; there is no JSON file to compare against.

| Workflow | Steps | What it answers |
|---|---|---|
| `v3/ValidaToken` | Public webhook `POST v3/valida-token` → `POST /verify-token` of `jwt-service` → response | `200` with `status`, `message` and `data` (`id_company`, `user.role`, `user.user`) when the token is valid; `401` with `Token inválido o expirado` when it is not |
| `v3/SW Genera Token FIX` | Sub-workflow (execute-workflow trigger) → `POST /generate-token` of `jwt-service` with `user` and `pass` → `If` → fixed output | `status`, `token`, `data` (`id_company`, `role`) and `message`, or `status: error` with `Credenciales inválidas` |

* **No known use.** No other published workflow refers to their ids, no file of this repository calls `v3/valida-token`, and n8n kept no execution of either one that day. This does not rule out
  an external caller of the webhook: old executions are pruned, and whether these workflows save theirs was not read.
* **They are not the ones in use.** The CRUD engines validate with `v3/SW ValidaToken`, a different workflow with a similar name. Do not unpublish that one.
* **What "FIX" corrects.** `jwt-service` answers the token inside `data`. `v3/SW Genera Token` reads it only at the top level, so with the current service its exported version always ends in
  `Credenciales inválidas`; the `FIX` one reads both places. The callers of `v3/SW Genera Token` in this repository (`v3` and `v4` of news and omnichannel, and the `v3` chats) are not in the
  [list of published workflows](../README.md).
* `v3/ValidaToken` allows any origin (`*`), like the `GeneraToken` webhooks.
* TODO(verify): the value of the `Authorization` header that `v3/ValidaToken` sends (it was masked), and whether either workflow has an error workflow.

`v1/` and `v2/` hold older versions kept for history; whether any of them is live is **not verified**.

## How these files were sanitized

Removed: the workflow `id`, every version id, the `webhookId` of the webhook nodes, `meta.instanceId` and `pinData`. Replaced: `settings.errorWorkflow` (a workflow id) by `REPLACE_ME`, and `active` is `false`. **No credential reference was present**, so none was replaced. **Nothing else was changed**: node names, types, versions, positions, `parameters` and `connections` are exactly those of the live version, so the comparison of the root `CLAUDE.md` (node `parameters` and `connections`) against the version downloaded from the editor gives `No differences.` Node ids are kept as exported (they change at every import and are not significant).

**No secret is embedded in any of the four files.** The shared secret between n8n and the token service is only **referenced by the name of an environment variable** (`INTERNAL_SECRET`); its value lives in the environment of the n8n container and is never part of an export.

## Notes

1. **`06-dynamic-crud-engine/v4/v4_SW ValidaToken.json` was not touched.** It is an older, unsanitized copy of `v3/SW ValidaToken` that is almost identical to the live version (only a workflow setting differs). The file in this folder is the reference to use.
2. **The review-bypass branch is published on purpose.** `v3/SW ValidaToken` has a branch (`Bypass para Reseñas?` and `Gafete PUBLIC`) that answers a public badge without validating a token for one kind of request. This design will be **reviewed together with the product decision about public reviews** (whether they are public or are removed from the site); until then it is recorded here as the current behaviour.
3. **`allowedOrigins` of the two `GeneraToken` webhooks is a wildcard (`*`) and the webhook also sets an `Access-Control-Allow-Credentials` response header: this is the CURRENT DESIGN, recorded unchanged.** Changing it would be a separate change of a live authentication workflow, with its own runbook.
4. The internal token service is reached by its internal service name; the URL is kept as exported so that the comparison stays exact.
5. Other exports in the repository still cite these workflows by id in their execute-workflow nodes; those ids are not repeated here.
