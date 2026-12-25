> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

> ✅ **Estado actual: aplicada en la base de producción.** Lo comprobó el dueño el 2026-12-19 con [`migration_status_check.sql`](migration_status_check.sql). No la repitas.
> La parte de n8n también está: el 2026-12-24 producción se comparó contra `main` en `v6/ai/chat cattle` y solo difirieron `Venta Palma XML` y un ajuste, que no son de esta migración.
> El recuadro de arriba y el estado de abajo son de cuando se escribió. Hoy `main` se publica solo, cada 5 minutos ([cómo](../../../../../docs/ops/panel_autodeploy/README.md)).

> **Status when written: tested on throwaway LOCAL databases only. NOT applied to production. NOT imported into n8n.**
> Part 1 (database) is blocked until it is applied and verified in production. Part 2 (the n8n workflow `v6/ai/chat cattle`, two nodes) is imported only after Part 1.
> Part 3 (frontend): none. This pull request changes no screen.
> Requires 092 and 111 applied in production (and, through 111, 080, 081, 083, 091, 104, 109, 110).

# Runbook 120 — palm expense invoices: confirm registers exactly the last preview

## What it does

Incident: `sp_agri_expense_invoice_confirm` (111) refuses with `preview_required` unless the md5 of (category, description, date, plantation, lot) passed at confirm equals the hash stored by the last preview. The chat agent previewed with the category only (draft in company 7), then called the register tool with extra or different arguments copied from the summary; the hash never matched, and on `preview_required` it printed text instead of previewing again, so it looped. After 120 the agent sends only the draft id and the database registers exactly the last previewed arguments.

| Object | Change |
|---|---|
| `expense_invoice_drafts.previewed_params` | new nullable `jsonb` (no default; metadata-only `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`): `{category, description, expense_date, plantation, lot}`, each text or JSON null, normalised with `fn_agri_chat_txt` exactly like the hash. |
| `fn_trg_expense_invoice_drafts_guard()` | the 092 text, but `previewed_params` may change together with `previewed_hash` / `previewed_at` / `consumed_at`. Every other column stays immutable (`P0095`), `consumed_at` cannot change once set, rows are never deletable or truncatable (`P0095`). The two triggers are not recreated. |
| `sp_agri_expense_invoice_preview` (8 args) | when the register dry run answers `preview` it also stores `previewed_params` with the hash and the time. Any other status writes nothing. |
| `sp_agri_expense_invoice_confirm` (8 args, backward compatible) | same checks in the same order (ctx / role gate ADMIN-OWNER, tenant + user ownership, `not_found`, `already_registered`, `draft_expired`); then the preview must exist: `previewed_at` within 15 minutes, `previewed_hash` and `previewed_params` not null **and the stored params must hash to `previewed_hash`** (an addition: after a rollback, the 111 preview changes the hash and leaves old params; this check keeps them from being used). If ALL five arguments are NULL / blank after normalisation the stored params are the effective arguments. If ANY is supplied, `fn_agri_expense_invoice_params_hash(args) = previewed_hash` is required (else `preview_required`, as in 111) and the supplied arguments are used. Then `sp_agri_expense_invoice_register(..., 'true')` and `consumed_at`, exactly as in 111. |
| Everything else | untouched: `sp_agri_expense_invoice_register`, `sp_agri_expense_invoice_draft_create`, the 092 cattle functions, the 110 role gate, any fiscal or amount logic, `crud_models`. |

Drafts previewed before 120 have NULL `previewed_params` and answer `preview_required` until previewed again (drafts live 30 minutes, previews 15).

## Files

| File | Purpose |
|---|---|
| `120_expense_confirm_stored_params.sql` | the change (dry run by default; preconditions; drift guard on the three functions; `lock_timeout` 10s; post-checks with the md5 of the three new texts) |
| `120_rollback.sql` | restores the 092 guard and the 111 preview / confirm (md5 checked, drift guarded); keeps the nullable column (harmless; dropping a column is not part of a rollback); deletes and rewrites nothing |
| `120_state_check.sql` | `-v expect=before\|applied\|rolled_back`, read-only, fingerprints identical in every state |
| `120_tests.sql` | one rolled-back transaction (throwaway database only), 82 assertions, includes drift guard, rollback and re-apply; `-v mutation=M1..M15` breaks one rule |
| `120_mutation_check.sh` | control run plus 15 mutants; all must make the tests fail |
| `111_tests.sql` | updated: includes 120 after 111 (it tests the 120 text); see "Existing tests adjusted" |

### md5 constants (computed locally)

`md5(pg_get_functiondef(oid))` on **PostgreSQL 15.4** (container `n8n-enterprise-db`, image `ankane/pgvector`), in a scratch database restored from a copy of the local chain (080 … 111 applied; the 111 file was re-applied from the repository to make sure the text is the repository one):

| Function | 092 / 111 text (before) | 120 text (after) |
|---|---|---|
| `fn_trg_expense_invoice_drafts_guard()` | `70ae5e5865813df62f4f89b443022482` | `f0fbdd4f07314cfa3cbb0f1c71b160e7` |
| `sp_agri_expense_invoice_preview(text × 8)` | `c505de13b69e73acedfcd1d86110e431` | `5eec2c914f8f491115a1580dcbde5b79` |
| `sp_agri_expense_invoice_confirm(text × 8)` | `ccb84216872be74eb82dc5704673869f` | `fa33ce750354953dab3b5add115b70ea` |

The "after" values were obtained by a first dry run with the check replaced by a `RAISE NOTICE` of the three md5, then written into the file; the real file asserts them inside the same transaction (post-check), so a wrong text is found in the dry run and never reaches a COMMIT. The deparsing depends on the PostgreSQL major version: compare `SELECT version();` in production with `15.4` before trusting the md5 step.

## Part 1 — database

### 1.1 Local first (throwaway database, name must contain `test` or `rehearsal`)

```sh
psql -X -v ON_ERROR_STOP=1 -v expect=before -f 120_state_check.sql            # STATE OK: before
psql -X -v ON_ERROR_STOP=1 -f 120_expense_confirm_stored_params.sql           # dry run: "120: OK" then ROLLBACK
psql -X -v ON_ERROR_STOP=1 -f 120_tests.sql                                   # "120 TESTS: 82 assertions passed (mutation=none)"
psql -X -v ON_ERROR_STOP=1 -f 111_tests.sql                                   # "111 TESTS: 147 assertions passed"
psql -X -v ON_ERROR_STOP=1 -v apply=true -f 120_expense_confirm_stored_params.sql
psql -X -v ON_ERROR_STOP=1 -v expect=applied -f 120_state_check.sql           # STATE OK: applied
psql -X -v ON_ERROR_STOP=1 -v apply=true -f 120_rollback.sql
psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -f 120_state_check.sql       # STATE OK: rolled_back
psql -X -v ON_ERROR_STOP=1 -v apply=true -f 120_expense_confirm_stored_params.sql   # re-apply (idempotent)
bash 120_mutation_check.sh                                                    # M0 PASS, 15 killed, 0 survived (set PSQL=... when the database is in a container)
```

`120_tests.sql` prints expected errors on purpose: D1 and D3 run the migration over an edited function and the drift guard must abort ("ABORT 120 (drift) ..." followed by "current transaction is aborted" lines). The run still ends with the assertions line and exit code 0. `120_tests.sql` was run on a database before 120, with 120 applied and after a rollback: 82 assertions each.

Results of the local run (2026-12-04): `120_tests.sql` 82 assertions; mutation check 15 of 15 killed; `111_tests.sql` 147 assertions and `111_mutation_check.sh` M0 + 6 of 6 detected; `092_tests.sql` and `093_tests.sql` ("ALL ... TESTS OK") run against a database with 120 applied; `110_tests.sql` 84 assertions (it needs a database before 110 and does not touch any 120 object).

### Existing tests adjusted (only assertions that encode "confirm needs the five arguments")

1. `111_tests.sql`, header: after `\ir 111_palm_expense_invoices.sql` it now also includes `\ir 120_expense_confirm_stored_params.sql`, so the whole 111 suite runs against the 120 text (the 111 file alone would put the 111 functions back).
2. `111_tests.sql`, **G3** (a sale refused at confirm with the preview mark set): the test forced the preview mark by an `UPDATE` of `previewed_at` and `previewed_hash`. The 120 confirm also requires `previewed_params`, so the `UPDATE` sets it too (all five NULL, matching the hash). The assertion (refused with `ROLE_SALE`, nothing written) is unchanged.
3. `111_tests.sql`, **H23** ("confirmed without the plantation: preview_required"): that expected the old requirement. After 120 a confirm with no arguments registers the stored preview arguments, so H23 now asserts that a confirm without arguments after a preview with plantation `TP-A1` records an expense with that plantation. It uses its own draft so H24 to H27 keep their draft and assertions.

`092_tests.sql`, `093_tests.sql` and `110_tests.sql` needed no change. They test the cattle functions and the 110 role gate; the 092 and 093 suites include their own migration file (so they test the 092 guard text) and passed against a database with 120 applied.

### 1.2 Production (only after 1.1 passes)

1. **Before:** `120_state_check.sql -v expect=before` → `STATE OK: before`. Save the output (blocks `FINGERPRINTS`, `120 OBJECTS`, `PRIVILEGES AND ATTRIBUTES`). Also `111_state_check.sql -v expect=applied`.
2. **Drift check (read-only; the owner runs this, nothing here was verified against production):**
   ```sql
   SELECT version();
   SELECT md5(pg_get_functiondef('public.fn_trg_expense_invoice_drafts_guard()'::regprocedure))                                               AS guard,
          md5(pg_get_functiondef('public.sp_agri_expense_invoice_preview(text,text,text,text,text,text,text,text)'::regprocedure))           AS preview,
          md5(pg_get_functiondef('public.sp_agri_expense_invoice_confirm(text,text,text,text,text,text,text,text)'::regprocedure))           AS confirm;
   SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'expense_invoice_drafts' AND column_name = 'previewed_params') AS has_column;
   ```
   Expected: PostgreSQL 15.4; `70ae5e58…`, `c505de13…`, `ccb84216…` (full values in the table above); `has_column = f`. If any differs, STOP: the migration aborts by itself (nothing changed), but do not go further until it is understood (production may have a manual change, as it happened on 2026-10-24).
3. **Backup:** the standard `pg_dump -Fc` first, kept outside the repository with restricted permissions.
4. **Dry run:** `psql -X -v ON_ERROR_STOP=1 -f 120_expense_confirm_stored_params.sql` → `120: OK` and `DRY RUN ... rolled back`.
5. **Apply:** `psql -X -v ON_ERROR_STOP=1 -v apply=true -f 120_expense_confirm_stored_params.sql` → `*** 120 COMMITTED ***`. The `ALTER TABLE` takes a short exclusive lock (no rewrite); `lock_timeout` is 10 seconds, so it fails and changes nothing instead of waiting behind a long query. Run it outside peak hours and retry if it times out.
6. **After:** `120_state_check.sql -v expect=applied` → `STATE OK: applied`. The FINGERPRINTS block must be identical to step 1; the `PRIVILEGES AND ATTRIBUTES` block must not change.
7. **Behaviour check on the TEST company 10 only** ("Plantación de Pruebas", never company 7 or any real company), inside `BEGIN ... ROLLBACK`, with a synthetic voucher. Set `:admin` to an ADMIN or OWNER of company 10 (do not paste e-mails or RFCs anywhere):
   ```sql
   \set admin '<ADMIN_OR_OWNER_EMAIL_OF_COMPANY_10>'
   BEGIN;
   SELECT public.sp_agri_expense_invoice_draft_create('10', :'admin', 'CHAT_WEB',
       jsonb_build_object('uuid', upper(gen_random_uuid()::text), 'serie', 'T', 'folio', '1',
           'fechaEmision', (public.fn_agri_today_cdmx() - 3)::text || 'T08:00:00', 'fechaTimbrado', (public.fn_agri_today_cdmx() - 3)::text || 'T08:00:13',
           'emisor', jsonb_build_object('rfc', 'TEX010101EX1', 'nombre', 'EMISOR DE PRUEBA'),
           'receptor', jsonb_build_object('rfc', (SELECT rfc FROM public.company_issuer_rfcs WHERE id_company = 10 AND is_active ORDER BY rfc LIMIT 1), 'nombre', 'RECEPTOR DE PRUEBA', 'usoCfdi', 'G03'),
           'moneda', 'MXN', 'tipoComprobante', 'I', 'formaPago', '03', 'metodoPago', 'PUE', 'subtotalCents', 10000, 'descuentoCents', 0, 'totalCents', 11600,
           'traslados', jsonb_build_array(jsonb_build_object('impuesto', '002', 'tipoFactor', 'Tasa', 'tasaOCuota', '0.160000', 'baseCents', 10000, 'importeCents', 1600)),
           'retenciones', '[]'::jsonb, 'sourceSha256', repeat('b', 64),
           'conceptos', jsonb_build_array(jsonb_build_object('claveProdServ', '15101505', 'descripcion', 'Diesel', 'claveUnidad', 'LTR', 'cantidad', '3', 'valorUnitario', '33.33', 'importeCents', 10000)))::text,
       '10/2026/12/' || repeat('b', 64) || '.xml', 'VIGENTE') ->> 'draft_id' AS draft \gset
   SELECT public.sp_agri_expense_invoice_confirm('10', :'admin', :'draft') ->> 'status';                       -- never previewed: preview_required
   SELECT public.sp_agri_expense_invoice_preview('10', :'admin', :'draft', 'OTROS') ->> 'status';              -- preview
   SELECT previewed_params FROM public.expense_invoice_drafts WHERE id = :'draft'::uuid;                       -- {"category":"OTROS", other keys null}
   SELECT public.sp_agri_expense_invoice_confirm('10', :'admin', :'draft', 'OTROS', 'inventada') ->> 'status'; -- preview_required (arguments the preview did not have)
   SELECT public.sp_agri_expense_invoice_confirm('10', :'admin', :'draft') ->> 'status';                       -- recorded (draft id only)
   SELECT public.sp_agri_expense_invoice_confirm('10', :'admin', :'draft') ->> 'status';                       -- already_registered
   SELECT count(*) FROM public.agri_expense_invoices WHERE original_path = '10/2026/12/' || repeat('b', 64) || '.xml';   -- 1 inside the transaction
   ROLLBACK;
   SELECT count(*) FROM public.agri_expense_invoices WHERE original_path = '10/2026/12/' || repeat('b', 64) || '.xml';    -- 0 after the ROLLBACK
   ```
   If company 10 has no active own RFC, or the test company flag is missing, the draft or the SAT check may answer a status instead of `draft_created`: stop and ask, do not use another company. Nothing is kept: the transaction is rolled back (the 15-minute and 30-minute windows do not matter).
8. **Rollback** (only if needed): `120_rollback.sql` (dry run, then `-v apply=true`), then `120_state_check.sql -v expect=rolled_back`. Nothing is deleted. If part 2 is already imported, import the n8n backup first (see part 2): with the 111 text the new register tool (draft id only) would answer `preview_required` every time.

### Risks

* **Order matters.** New n8n (register sends only the draft id) against the old 111 database: the all-NULL hash never equals the stored one, so every register answers `preview_required` and the agent loops. Database first, then n8n. The old n8n against the new database works (supplied arguments are compared with the hash as before).
* **Drafts in flight at the moment of the apply:** a draft previewed before 120 answers `preview_required` once; the new prompt calls preview again. Apply outside peak hours.
* The model can still choose to call register without a preview or after a mismatch; the database refuses it (`preview_required`), and with the draft id only it can register nothing but the last preview.

## Part 2 — n8n (only after Part 1 is applied and verified)

Workflow `v6/ai/chat cattle` (`workflows/09-MCP-Agent-Cattle/v6/v6_ai_chat_cattle.json`). Exactly two nodes change, only in `parameters` (no id, position, connection, credential, `webhookId`, `typeVersion` or setting change):

* `register_palm_expense_invoice`: `queryReplacement` keeps the 8 positional parameters; tenant and e-mail still come from the verified session, `draft_id` is the only `$fromAI`, and the five argument slots are fixed `null`. `toolDescription`: it sends only the draft id, registers exactly what the last preview showed, and is used only after the user answered Sí to that preview.
* `AI Agent Palma`, `options.systemMessage`, paragraph FACTURA XML: step 6 = call register with "SOLO el draft_id" (never category, description, date, plantation or lot); step 7 = on `preview_required` FIRST call `preview_palm_expense_invoice` again with the arguments the user actually chose, then show the new summary and ask "¿Confirmas? Sí / No" once; never answer with a summary that was not just obtained from the preview tool. The rest of the prompt is unchanged (the `repro-phase5` consistency check verifies that only that paragraph differs).

`v6_WhatsApp_Agent_Cattle.json` and `v6_MCP_Server_Cattle.json` do **not** call `sp_agri_expense_invoice_confirm` (checked with `grep`); only the chat workflow does. They are not changed.

Fingerprints of the `parameters` (SHA-256 of the canonical JSON with sorted keys, first 8 characters; information, the comparison below is the check): `register_palm_expense_invoice` before `1d192083`, after `9c01a024`; `AI Agent Palma` before `4cc302c0`, after `cba5e691`.

Follow the standard workflow runbook of the root `CLAUDE.md` ("Runbook de despliegue de workflows en n8n 2.x"): back up the production workflow (**⋯ → Download**, `chmod 600`); compare production against `origin/main` by node name, parameters and connections with the snippet (expected: `No differences.`; if production differs, stop and incorporate that change first); compare production against the candidate (expected: exactly `AI Agent Palma` and `register_palm_expense_invoice`, no connection change; credentials, `webhookId`, `typeVersion` and `settings` equal); import from the file in the editor (no `n8n import:workflow`), re-check the credentials the editor does not carry over, **Save** and **Publish**; download again and compare with the candidate (`No differences.`).

Behaviour check by the real channel (Chat Web, company 10, never the editor's chat panel; synthetic voucher, placeholders only): (1) attach the voucher, answer the scope question, "Sí" → "Gasto registrado" and the execution shows `register_palm_expense_invoice` with only the draft id; (2) preview with the category only and then "Sí": recorded with the voucher date and description; (3) a second "Sí": "ya se procesó"; (4) open the latest execution and check the route. Void the test expense from the Gastos screen (never delete).

Rollback: import the backup of the workflow, **Save**, **Publish** (the database stays on 120: the old tool sends the arguments of the preview and the hash matches).

## Part 3 — frontend

None.

## What the owner must verify in production before applying

1. `SELECT version();` is PostgreSQL 15.4 (the md5 constants are for that deparsing).
2. The three md5 values of step 2 equal the "before" column; `previewed_params` does not exist yet.
3. `111_state_check.sql -v expect=applied` passes (111 is the base).
4. The production workflow `v6/ai/chat cattle` equals `origin/main` before the import (manual changes in production have happened before).
5. The test company 10 has an ADMIN/OWNER, an active own RFC and a palm plantation, for step 7.

Not verified here: anything against production or the production n8n; the real channel (Chat Web) behaviour of the new prompt (the model is not run by the offline tests); PostgreSQL versions other than 15.4.
