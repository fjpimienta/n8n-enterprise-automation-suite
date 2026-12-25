> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> `main` se despliega automáticamente desde el panel de hosting (modo automático): si el frontend se despliega antes, la pantalla nueva falla en producción.

> ✅ **Estado actual: aplicada en la base de producción.** Lo comprobó el dueño el 2026-12-19 con [`migration_status_check.sql`](migration_status_check.sql). No la repitas.
> La parte de n8n (`v6/palm sale from xml`) está publicada: se comparó con el repositorio el 2026-12-25 (`docs/OPERACION.md`, sección 4).
> El recuadro de arriba y el estado de abajo son de cuando se escribió. Hoy `main` se publica solo, cada 5 minutos ([cómo](../../../../../docs/ops/panel_autodeploy/README.md)).

> **Status when written: tested on throwaway LOCAL databases only. NOT applied to production. NOT imported into n8n.**
> Part 1 (database) is blocked until it is applied and verified in production. Part 2 (the n8n sub-workflow `v6/palm sale from xml`) is imported only after Part 1.
> Part 3 (frontend): none. This pull request changes no screen; the sales list already shows the stored method as text. Both parts must be done before any release to `main`.
> Requires 080, 081, 104, 105 and 112 applied in production. 106-111 and 113-116 are independent of this migration (113 was never used).

# Runbook 117 — palm sales: deferred-payment (PPD) vouchers are accepted

## What it does

Business decision of the owner: a sale voucher counts as a sale from its invoice date even when it is paid later (credit). Until now the registration accepted only `MetodoPago = PUE` and answered "solo se acepta pago en una sola exhibición (PUE)" for anything else.

| Object | Change |
|---|---|
| `sp_agri_register_sale(integer, text, jsonb, text, text, text)` | replaced in place (same signature, owner, ACL and attributes). `MetodoPago IN ('PUE', 'PPD')` is accepted and the REAL method is stored (it wrote the literal `PUE`). Any other value or none: `INVALID_VOUCHER` / `PAYMENT_METHOD`, as before. The answer `summary` gets one additive key, `payment_method`. Everything else is the 112 text, byte for byte. |
| `agri_sale_invoices.ck_agri_sale_invoices_method` | `CHECK (payment_method = 'PUE')` becomes `CHECK (payment_method IN ('PUE', 'PPD'))`, in one `ALTER TABLE` statement. The new CHECK is validated against the existing rows (all `PUE`). No row is read for writing, written or deleted. |
| Everything else | untouched: `sp_agri_void_sale`, `sp_agri_sales_balance`, `vw_agri_sale_summary` and the list views never looked at the method, so a PPD sale is counted from its voucher date exactly like a PUE one. No `crud_models` change. |

Unchanged on purpose: type `I`, `MXN`, units `KGM` / `TNE`, 1 to 10 concepts, amount rules, ADMIN-only, tenant and membership checks, the issuer RFC list, SAT status, idempotency per company (`ALREADY_REGISTERED`), the cross-company rule (`DUPLICATE`) and the audit row. The method is compared exactly: `PUE` and `PPD` in capitals, as the SAT catalogue writes them (the parser sends them as they come).

Not part of this change: tracking of the pending collection of a PPD sale (a PPD sale has no payment status of its own).

## Files

| File | Purpose |
|---|---|
| `117_agri_sale_ppd.sql` | the change (dry run by default; preconditions; drift guard on the procedure and on the CHECK; `lock_timeout`; post-checks) |
| `117_rollback.sql` | restores the exact 112 procedure and the PUE-only CHECK (md5 checked); **refuses, changing nothing, while any PPD sale exists**; deletes and rewrites nothing |
| `117_state_check.sql` | `-v expect=before\|applied\|rolled_back`, read-only, fingerprints (identical in every state) |
| `117_tests.sql` | one rolled-back transaction (throwaway database only), 86 assertions, includes the refused rollback, the successful rollback and the re-apply; `-v mutation=M1..M10 / C1..C2` breaks one rule |
| `117_mutation_check.sh` | control run plus 12 mutations, each must make the tests fail; the control also requires the rollback refusal message |
| `104_tests.sql`, `112_tests.sql`, `112_state_check.sql` | updated: T6 of 104 no longer asserts that PPD is refused (it uses an invalid method); the 112 tests go back to the 112 text first when 117 is applied; the 112 state check accepts the 117 text as "112 applied" |

## Part 1 — database

### 1.1 Local first (throwaway database, name must contain `test` or `rehearsal`)

Requires 080, 081, 104, 105 and 112 applied (the tests include 104, 105 and 112 when they are missing).

```sh
psql -X -v ON_ERROR_STOP=1 -v expect=before -f 117_state_check.sql            # STATE OK: before
psql -X -v ON_ERROR_STOP=1 -f 117_agri_sale_ppd.sql                           # dry run: "117: OK" then ROLLBACK
psql -X -v ON_ERROR_STOP=1 -f 117_tests.sql                                   # "117 TESTS: 86 assertions passed (mutation=none)"
psql -X -v ON_ERROR_STOP=1 -f 112_tests.sql                                   # 128 assertions, before and after 117
psql -X -v ON_ERROR_STOP=1 -v apply=true -f 117_agri_sale_ppd.sql
psql -X -v ON_ERROR_STOP=1 -v expect=applied -f 117_state_check.sql           # STATE OK: applied
psql -X -v ON_ERROR_STOP=1 -v expect=applied -f 112_state_check.sql           # STATE OK: applied (accepts the 117 text)
psql -X -v ON_ERROR_STOP=1 -v apply=true -f 117_rollback.sql                  # only with no PPD sale in the database
psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -f 117_state_check.sql       # STATE OK: rolled_back
psql -X -v ON_ERROR_STOP=1 -v apply=true -f 117_agri_sale_ppd.sql             # re-apply (idempotent)
bash 117_mutation_check.sh                                                    # M0 PASS, every mutation KILLED (set PSQL=... when the database is in a container)
```

`117_tests.sql` prints an expected error on purpose: T10 runs `117_rollback.sql` while PPD sales exist and the rollback must refuse ("ABORT 117 rollback: N sale(s) with payment method PPD exist ..."), followed by "current transaction is aborted" lines. The run still ends with the assertions line and exit code 0.

The FINGERPRINTS block of `117_state_check.sql` must be identical in "before", "applied" and "rolled_back". `104_tests.sql` includes migration 104 itself, so it only runs on a database that does not have 105 / 112 yet (an existing limitation: the 104 view cannot replace a view that already has more columns).

### 1.2 Production (only after 1.1 passes)

1. **Before:** `117_state_check.sql -v expect=before` → `STATE OK: before`; also `112_state_check.sql -v expect=applied`. Save the output, including the blocks `FINGERPRINTS`, `117 OBJECTS` and `PRIVILEGES AND ATTRIBUTES`. Write down `ppd_rows_info` (must be 0) and `sale_rows_info`.
2. **Drift check (read-only):** `SELECT md5(pg_get_functiondef('public.sp_agri_register_sale(integer,text,jsonb,text,text,text)'::regprocedure));` → must print `83a5d0a7bad97dcfe1372aa4db961d49` (the 112 text; same PostgreSQL major version as the local run, 15.4 — run `SELECT version();` on both sides). And `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'ck_agri_sale_invoices_method';` → `CHECK ((payment_method = 'PUE'::text))`. If either differs, STOP: the migration aborts by itself, but do not go further until it is understood.
3. **Backup:** the migration alters one constraint and replaces one procedure; take the standard `pg_dump -Fc` first, kept outside the repository with restricted permissions.
4. **Dry run:** `psql -X -v ON_ERROR_STOP=1 -f 117_agri_sale_ppd.sql` → `117: OK` and `DRY RUN ... rolled back`. The post-check asserts, inside the same transaction, that the replaced procedure has exactly the 117 md5 (`a811a12aa939591a1f65336e6991c4d2`), so a wrong text is found here and never reaches a COMMIT.
5. **Apply:** `psql -X -v ON_ERROR_STOP=1 -v apply=true -f 117_agri_sale_ppd.sql` → `*** 117 COMMITTED ***`. The `ALTER TABLE` takes a short exclusive lock and scans the table once; `lock_timeout` is 10 seconds, so it fails (and changes nothing) instead of waiting behind a long query. Run it outside peak hours and retry if it times out.
6. **After:** `117_state_check.sql -v expect=applied` → `STATE OK: applied`; `112_state_check.sql -v expect=applied` → `STATE OK: applied`. The FINGERPRINTS block must equal the one of step 1; the block `PRIVILEGES AND ATTRIBUTES` must not change. Save the output.
7. **Behaviour check on the TEST company only** (the palm test company, never any real company), inside `BEGIN ... ROLLBACK`, with synthetic vouchers, as in step 7 of `112_RUNBOOK.md`: one voucher with `'metodoPago', 'PPD'` and `'formaPago', '99'` must answer `OK` with `summary.payment_method = 'PPD'` and store `PPD`; the same voucher with `'metodoPago', 'XXX'` must answer `INVALID_VOUCHER` / `INVALID_VOUCHER_PAYMENT_METHOD`; the rows count inside the transaction is 1 and after the `ROLLBACK` it is 0. Do not print the issuer RFC.
8. **Rollback** (only if needed): `117_rollback.sql` (dry run, then `-v apply=true`). **It refuses while any PPD sale exists** (active or voided), with a clear message and nothing changed: those sales are real records and are never deleted or rewritten by a rollback. If PPD sales exist and the old rule must come back, that is a decision of the owner about those sales, not a rollback. Decide this before applying; see "Risks".

### Risks and how they are handled

* **The rollback door closes with the first PPD sale.** After the first PPD voucher is registered in production the database part cannot be rolled back by script. This is deliberate (no data is touched by a rollback). The first PPD sale should therefore be registered only after the check in 1.2 step 7 and on purpose.
* **Order matters.** If the n8n text goes first, a PPD voucher is answered by the old database rule with the new "PUE o PPD" text. If the database goes first and n8n later, a PPD sale registers and the reply is the old success text without the deferred-payment line (a missing note, not a wrong sale). So: database, then n8n.
* **Frontend:** the sales list and the balance count a PPD sale from its voucher date like a PUE one (owner decision). Nothing in `agro-erp/src` assumes `PUE` (checked by reading the code and the tests: `paymentMethodLabel` already maps `PPD`, and `PUE` only appears as sample data in specs); there is no payment status of a sale in the screens yet.

## Part 2 — n8n (only after Part 1 is applied and verified)

Workflow `v6/palm sale from xml` (`workflows/09-MCP-Agent-Cattle/v6/v6_palm_sale_from_xml.json`). Exactly one node changes, `Armar Respuesta` (a Code node; no connection, credential, `webhookId`, `typeVersion` or setting changes); the other nine nodes are byte-identical to `origin/develop`:

* `REASON_TEXT.PAYMENT_METHOD`: "solo se aceptan facturas con método de pago PUE o PPD" (was "solo se acepta pago en una sola exhibición (PUE)").
* Success reply: when `summary.payment_method` is exactly `PPD`, one extra line after the total: "Pago diferido (PPD): queda pendiente de cobro." Fixed Spanish text, no model involved; any other value (or an answer without the key) adds nothing.

Fingerprints of the node (SHA-256, first 8 characters): `jsCode` before `cb1b1232`, after `e91c8d51`; `parameters` (canonical JSON, sorted keys) before `1c743f80`, after `6981922b`. They are information; the comparison below is the check.

Follow the standard workflow runbook of the root `CLAUDE.md` ("Runbook de despliegue de workflows en n8n 2.x"): back up the production workflow (**⋯ → Download**, `chmod 600`); compare production against `origin/main` by node name, parameters and connections with the snippet (expected: `No differences.`; if production differs, stop and incorporate that change first); compare production against the candidate (expected: only `Armar Respuesta`); import from the file in the editor (no `n8n import:workflow`), **Save** and **Publish**; download again and compare with the candidate (`No differences.`).

Behaviour check (use placeholders; no real voucher in any document): (1) a synthetic PPD voucher through the chat as an ADMIN of the TEST company: "✅ Venta registrada." with the PPD line; (2) the same file again: "Esta factura ya estaba registrada"; (3) a voucher with an unknown method: the text "solo se aceptan facturas con método de pago PUE o PPD"; (4) a PUE voucher: no PPD line; (5) open the latest execution and check the route. Rollback: import the backup of step 2, **Save**, **Publish**. (The database rollback is a separate matter, see 1.2 step 8.)

Local evidence: `workflows/09-MCP-Agent-Cattle/v6/tests/test_palm_sale_route.mjs` (offline, 142 checks) and `e2e_palm_sale_local.mjs` (manual, throwaway database with 104 and 117 applied, 20 checks including a PPD voucher that registers, the same voucher again, and an unknown method).

## Part 3 — frontend

None. The frontend part of the release is empty (the sales screens already label `PPD`, see `sale.util.ts`), so the order is only database, then n8n, and both before any release to `main`.
