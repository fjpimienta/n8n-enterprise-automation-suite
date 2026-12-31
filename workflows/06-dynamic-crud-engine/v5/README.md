# Dynamic CRUD Engine v5

## Hotel company scoping

The `Extract Auth Context` and `Build Query` nodes scope every hotel operation
(`getall`, `getone`, `insert`, `update`, and `delete`) to the company ID in the verified
token. A token without a valid company is rejected with HTTP 403 and code `NO_TENANT`.
Tables without a tenant mapping are denied. Hotel data belongs to company 1.

The migration runbook for the hotel maintenance ticket company column is
[`094_095_RUNBOOK.md`](../../../hosting3m-workspace/projects/agro-erp/database/migrations/094_095_RUNBOOK.md).

## Local tests

The tests cover the workflow nodes and migrations, using PostgreSQL in WebAssembly through
`@electric-sql/pglite`. From this directory, run:

```bash
cd tests
npm install
npm test
```

`test_hotel_v6_parity.mjs` also runs the nodes of `v6-crud.json`: the hotel models must answer the same through both gateways.

## Workflow overview

`v5/CRUD` ([`v5-crud.json`](./v5-crud.json)) is the Meta-CRUD gateway workflow behind the hotel apps. Its webhook is
`POST crud/v5/:model`. It turns a JSON request into a parameterized SQL statement for the model named in the URL,
using the model definition stored in `crud_models`. This section describes the export only, not what is deployed.

The export has a model allowlist (`Model Allowlist` node) that serves only the hotel models (eighteen; the node is the source of truth). Among them: `hotel_guests`,
`hotel_bookings`, `hotel_reviews`, `hotel_expenses`, `hotel_rooms`, `hotel_room_inspections`,
`hotel_maintenance_tickets`, `hotel_assets`, `hotel_capital`, `hotel_booking_payments`,
`hotel_cash_movements`, `hotel_audit_log` and `hotel_period_closes` (the last is the ADMIN-only period close history of migration H014: the database refuses closes and reopens from any other role; the second to last is the read-only ADMIN audit log of migration H013: `SELECT`, `GETALL`, `GETONE` only; every tenant-scoped write also passes the verified actor to the database through `hotel_set_actor()`, so H013 must be applied BEFORE this version of `Build Query` is published; the two before it are the cash ledger of migration H010; both are insert-only through the gateway: their `crud_models`
rows allow only `SELECT`, `INSERT`, `GETALL` and `GETONE`, and the tenant always comes from the token). The models of H015, H016 and H017 (`hotel_cash_tracking`, `hotel_payment_method_corrections`,
`hotel_expense_method_corrections`, `hotel_shift_cuts` and the read-only `hotel_shift_open`) follow the same rules. Any other model name is answered with `404` and
code `MODEL_NOT_ALLOWED`.

### Request flow by node

1. `WebhookCRUD` receives the request; `Get Model Name` takes the model from the URL and carries body and headers.
2. `Model Allowlist` and `Is Allowed Model`: a model outside the allowlist goes straight to `Respond to Webhook`.
3. `If` routes `companys` + `getall` to `Get Model Config` without a token; everything else goes to
   `Verify Token` (the `v3/SW ValidaToken` sub-workflow). Because `companys` is not in the allowlist, that public
   branch cannot be reached through this export.
4. `IsValid`: anything but `status = success` is answered by `Respond Denegate` with `401`.
5. `Get Model Config` reads the `crud_models` row; `ModelExist` false goes to `Model Not Registered` (`404`,
   code `MODEL_NOT_FOUND`). The AI auto-registration chain (`Get`, `Aggregate`, `Message a model`, `Parse IA`,
   `Execute a SQL query`) stays in the export but is disconnected.
   The access of the caller is read on every request: `Get Model Config` also returns `caller_role`, the role in `user_companies` for the token's
   e-mail and company. Without an active row, `Extract Auth Context` refuses with `403 ACCESS_REVOKED`, even if the token is still valid.
6. `Schema Validate` copies the config forward; `Extract Auth Context` takes the role and `id_company` from the
   verified token and rejects a token without a positive integer company with `403` and code `NO_TENANT`.
7. `Security Validation` checks the operation against `allowed_ops` and the role against `allowed_roles_<op>`;
   `Security Validation Gate` sends a rejection to `Respond Security Denial` (clean `{message, code}` JSON) and a
   success to `Build Query`.
8. `Build Query` builds the statement; `Execute SQL` runs it (`onError: continueRegularOutput`);
   `Normalize Data` shapes the response; `Check Post-Hooks` optionally goes through `Insert Logs`; then
   `Respond to Webhook` answers.

### Supported operations

`getall` (aliases `list`, `select`), `getone`, `insert` (upsert on the primary key), `update`, `delete` (soft
delete through `is_active = false`) and `call_sp`. `call_sp` accepts a single hard-coded function,
`sp_procesar_salida_ganado`, called with one argument (`electronic_rfid`). Every table must appear in the
`TENANT_COLUMN` map of `Build Query` (or be `hotel_reviews`, the only unscoped table); otherwise the node throws.
Other behavior shared with v6 (pagination capped at 2000 rows, filter operators `_gte/_lte/_gt/_lt`, SHA-256 on
`password`) is described in [`../v6/README.md`](../v6/README.md). Unlike v6, the v5 `Normalize Data` node does not strip `password` from responses.

### Differences from v6

| Aspect | v5 | v6 |
| :--- | :--- | :--- |
| Route | `crud/v5/:model` | `crud/v6/:model` |
| Models | eighteen hotel models (allowlist node) | any model in `crud_models` |
| Tenant | `id_company` from the verified token | `x-tenant-id` header checked against `user_companies` |
| Role | current role in `user_companies`, read on every request | membership role in the requested company |
| `call_sp` | one whitelisted function | per-procedure `spConfigByModel` map with tenant and actor handling |
| Unknown model | `404`; auto-registration disconnected | `ADMIN` membership can trigger auto-registration |
| Rejections | `Security Validation Gate` + `Respond Security Denial` | `If Error` returns the error JSON |

## Database errors reach the client as a safe answer

`Execute SQL` keeps `onError = continueRegularOutput`, so a Postgres error becomes an item with an `error`. `Normalize Data` turns it into HTTP 200 with `error: true` (the Silent Error Shield of the dashboard still works) plus a stable `code` and a short Spanish `message`; the raw message, the failed query text and constraint names are never returned. Known codes: `PERIOD_CLOSED` (also `closed_through`, `YYYY-MM-DD`; message "El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar."), `PERIOD_DATE_REQUIRED`, `PERIOD_ADMIN_ONLY`, other `PERIOD_*`, `ACTOR_INVALID`, and `DB_ERROR` for anything else. Frontends must inspect `error`, never only the HTTP status (`hotel-erp` does it in `gateway-error.ts`). To publish this change import only the `parameters` of the `Normalize Data` node (`--nodes "Normalize Data"` in step 3 below). Tests: `tests/test_error_mapping.mjs`.

## Importing into production (never import `v5-crud.json` as is)

`v5-crud.json` is a **sanitized template**: every credential `id` and `settings.errorWorkflow` are `REPLACE_ME`, and the
`WebhookCRUD` `webhookId` is `null`. Importing it directly into production would break the credentials, the error
workflow and the public webhook path. Always build the import file from the **production export**, copying from this
repository only the `parameters` of the nodes that changed. Procedure used on 2026-12-12 (cash ledger models; changed
nodes `Model Allowlist` and `Build Query`):

1. In production open `v5/CRUD`, **⋯ → Download**, and keep the file outside the repository (`chmod 600`).
2. Compare production with `origin/main` first (the "before" fingerprint of the root `CLAUDE.md` runbook). Stop on
   unexpected differences: production may carry manual changes that an import would erase.
3. Build the import file (helper: [`workflow_import_tools.py`](./workflow_import_tools.py), standard library only):
   ```sh
   python3 -I workflow_import_tools.py build /path/prod-export.json v5-crud.json /path/import.json \
     --nodes "Model Allowlist" "Build Query"
   ```
4. Verify the result **before** importing:
   ```sh
   # nodes (parameters) and connections equal the repository file
   python3 -I workflow_import_tools.py compare v5-crud.json /path/import.json              # expect: No differences.
   # typeVersion, credentials, webhookId and settings equal production, and no placeholder is left
   python3 -I workflow_import_tools.py compare /path/prod-export.json /path/import.json --meta --no-placeholders
   ```
   The second command must list **only** the changed nodes as `parameters differ` (here `Build Query` and
   `Model Allowlist`) and nothing else: no `typeVersion`, `credentials`, `webhookId` or `settings` line and no
   `REPLACE_ME`. Any other line means stop.
5. In the open production `v5/CRUD` workflow use **⋯ → Import from file…** with `import.json`, **Save** and **Publish**.
   Do not use `n8n import:workflow` (it deactivates the workflow).
6. Download the workflow again and run `compare v5-crud.json /path/after.json` (expect `No differences.`) and
   `compare /path/prod-export.json /path/after.json --meta` (only the changed nodes). Then the behavior checks of the
   root runbook (unauthenticated request: 403 with clean JSON; authenticated action works).
7. Rollback: import the backup of step 1, **Save**, **Publish**.

Public URL: the production webhook path includes the workflow `webhookId`
(`/webhook/<webhookId>/crud/v5/<model>`), which the template does not carry; this is one more reason never to import
the template over production.

**Cloudflare:** the WAF rule "Block v5 CRUD except hotel models" lists each allowed model path. Every model added to
the `Model Allowlist` node must also be added to that rule, or the gateway will answer through n8n but Cloudflare will
block the request (and the other way round, a model in the rule but not in the node is answered `404 MODEL_NOT_ALLOWED`).

