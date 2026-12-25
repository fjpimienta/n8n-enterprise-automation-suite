> ⛔ **DO NOT MERGE TO `main` UNTIL PARTS 1 AND 2 ARE COMPLETE** (database and gateway verification, with their state checks).
> `main` is deployed automatically from the hosting panel (automatic mode). This change has no frontend and no n8n workflow change; the frontend does not depend on it.

> ✅ **Estado actual: aplicada en la base de producción.** Lo comprobó el dueño el 2026-12-19 con [`migration_status_check.sql`](migration_status_check.sql). No la repitas.
> El recuadro de arriba y el estado de abajo son de cuando se escribió. Hoy `main` se publica solo, cada 5 minutos ([cómo](../../../../../docs/ops/panel_autodeploy/README.md)).

# Runbook 118: disable two unscoped gateway models

Status when written: **proposed, not applied anywhere.** Files: `118_disable_unscoped_models.sql`, `118_rollback.sql`, `118_state_check.sql`.

## 1. Scope

| Object | Change |
|---|---|
| `crud_models` rows `cattle_tenants` and `pending_user_query` | `allowed_ops` becomes `'{}'` and the four `allowed_roles_*` become `'NONE'`. The rows stay registered and are never deleted. |
| `crud_models_backup_20261201_118` (new table) | A copy of the two rows before the change (the name carries the preparation date, as in 073 and 106). |

Both models are disabled; their rows stay registered; no client calls them through the gateway (the two tables and the WhatsApp agent workflow, which uses direct SQL, are not touched). No other `crud_models` row, table, function, workflow or frontend file changes. No cache and no restart is needed: the gateway reads `crud_models` on every request.

## 2. Prerequisites (the owner confirms each one)

1. Read-only look at the two live rows (`SELECT model_name, table_name, allowed_ops, allowed_roles_* FROM crud_models WHERE model_name IN (...)`); the repository has no definition of `pending_user_query`.
2. The request logs of the gateway for the two model paths show no caller over the period the owner chooses (expected: none).
3. A recent database backup that has been restored at least once (as in `H004_RUNBOOK.md`, section 4) and a restored copy on the exact production image: run steps 1 to 8 below on the copy first, with `CONT` set to the copy.
4. Apply **away from the minutes :00, :15, :30 and :45** (the scheduled cleaner of the other runbooks runs then); the same clock rule as the H00x runbooks, even though this change touches no hotel table.

```bash
CONT=<DB_CONTAINER>   # production. On the restored copy: the throwaway container
run() { docker exec -i "$CONT" psql -X -v ON_ERROR_STOP=1 -U <DB_USER> -d <DB_NAME> "$@" -f - ; }
```

## 3. Steps

1. State check: `run -v expect=before < 118_state_check.sql`. Save the output.
2. Dry run: `run < 118_disable_unscoped_models.sql`. Expect `118 dry run: every precondition holds` and `DRY RUN: rolled back, nothing changed`. It takes no lock.
3. Rehearsal: `run -v rehearse=true < 118_disable_unscoped_models.sql`. It takes the lock and runs the whole path, then ends in `ROLLBACK`.
4. Apply (only with the owner's go-ahead): `run -v apply=true < 118_disable_unscoped_models.sql`. Expect `*** 118 COMMITTED ***`.
5. State check: `run -v expect=applied < 118_state_check.sql`. The `other_crud_models` fingerprint must equal the one of step 1.
6. Repeat the dry run: it must say `already applied`.
7. Verification through the gateway (section 4).
8. Post-checks (section 6).

Any `ABORT` line means nothing was changed: read it before doing anything else.

## 4. Verification requests (the human, test tenant and test account only)

`POST <GATEWAY_URL>/crud/v6/<MODEL>` with the header `x-tenant-id: <TEST_TENANT_A>` and the bearer token of the ADMIN test account of that tenant, body:

```json
{"operation": "getall"}
```

| Request | Before the apply | After the apply |
|---|---|---|
| `<MODEL>` = `cattle_tenants` | `200` with rows | `403`, `{"error": true, "status": 403, "message": "Operación no permitida para este modelo."}` |
| `<MODEL>` = `pending_user_query` | `200` or the current answer of the row | `403`, same body |
| `<MODEL>` = a normal model of the test tenant | `200` | `200`, unchanged |

## 5. Rollback

1. Dry run: `run < 118_rollback.sql` (expect `ROLLBACK DRY RUN: nothing changed`).
2. Restore: `run -v apply=true < 118_rollback.sql` (expect `*** 118 ROLLBACK COMMITTED ***`).
3. `run -v expect=rolled_back < 118_state_check.sql`; the `other_crud_models` fingerprint must still be the same.
4. A second rollback must say `already rolled back`. The backup table is kept.

The rollback restores only `allowed_ops` and the four `allowed_roles_*` of the two rows, by `model_name` and backup id, and never deletes a row.

## 6. Post-checks

- `118_state_check.sql` at each step, with the fingerprint block identical in every state.
- A test run of the WhatsApp agent shows its two nodes that use `pending_user_query` succeeding (they use direct SQL and do not read `crud_models`).
- The count of recent executions in error of the gateway workflow does not grow.

## 7. Not verified here

- The live content of the two rows and the absence of triggers on `crud_models` (the scripts abort if there is any).
- That no client outside this repository calls the two models (prerequisite 2).
- The scripts were read through but **not run** against any database.
