> ⛔ **DO NOT MERGE TO `main` UNTIL PARTS 1 AND 2 ARE COMPLETE** (database and gateway verification, with their state checks).
> `main` is deployed automatically from the hosting panel (automatic mode). This change has no frontend and no n8n workflow change; the frontend does not depend on it.

> ✅ **Estado actual: aplicada en la base de producción.** Lo comprobó el dueño el 2026-12-19 con [`migration_status_check.sql`](migration_status_check.sql). No la repitas.
> El recuadro de arriba y el estado de abajo son de cuando se escribió. Hoy `main` se publica solo, cada 5 minutos ([cómo](../../../../../docs/ops/panel_autodeploy/README.md)).

# Runbook 119: the `users` gateway model becomes read-only

Status when written: **proposed, not applied anywhere.** Files: `119_users_model_read_only.sql`, `119_rollback.sql`, `119_state_check.sql`.

## 1. Scope

| Object | Change |
|---|---|
| `crud_models` row `users` | `allowed_ops` becomes `SELECT, GETALL, GETONE`; `allowed_roles_insert`, `allowed_roles_update` and `allowed_roles_delete` become `NONE` (`allowed_roles_select` stays `ADMIN`); `allowed_fields` becomes `id, names, lastname, email, phone, tenant_id, created_at`. The row stays registered and is never deleted. |
| `crud_models_backup_20261202_119` (new table) | A copy of the row before the change (the name carries the preparation date, as in 073, 106 and 118). |

The users model is read-only through the gateway; account management uses the `sp_access_*` procedures (migration 073). `tenant_id` stays in `allowed_fields` because `Build Query` uses it to scope the listing to the active company. No other `crud_models` row, table, function, workflow or frontend file changes. No cache and no restart is needed: the gateway reads `crud_models` on every request.

## 2. Prerequisites (the owner confirms each one)

1. Read-only look at the live row: the six columns must equal the expected pre-state written in `119_users_model_read_only.sql` (the script aborts on any difference). The column types must be `allowed_ops text[]`, `allowed_fields jsonb` and four `text` roles (the script checks them).
2. The request logs of the gateway for the `users` model path show no write caller over the period the owner chooses (expected: none).
3. A restored copy on the exact production image (as in `H004_RUNBOOK.md`, section 4): run steps 1 to 8 below on the copy first, with `CONT` set to the copy.
4. Apply **away from the minutes :00, :15, :30 and :45** (the same clock rule as the H00x runbooks).

```bash
CONT=<DB_CONTAINER>   # production. On the restored copy: the throwaway container
run() { docker exec -i "$CONT" psql -X -v ON_ERROR_STOP=1 -U <DB_USER> -d <DB_NAME> "$@" -f - ; }
```

## 3. Steps

1. State check: `run -v expect=before < 119_state_check.sql`. Save the output.
2. Dry run: `run < 119_users_model_read_only.sql`. Expect `119 dry run: every precondition holds` and `DRY RUN: rolled back, nothing changed`. It takes no lock.
3. Rehearsal: `run -v rehearse=true < 119_users_model_read_only.sql`. It takes the lock and runs the whole path, then ends in `ROLLBACK`.
4. Apply (only with the owner's go-ahead): `run -v apply=true < 119_users_model_read_only.sql`. Expect `*** 119 COMMITTED ***`.
5. State check: `run -v expect=applied < 119_state_check.sql`. The `other_crud_models` fingerprint must equal the one of step 1.
6. Repeat the dry run: it must say `already applied`.
7. Verification through the gateway (section 4).
8. Post-checks (section 6).

Any `ABORT` line means nothing was changed: read it before doing anything else.

## 4. Verification requests (the human, test account and `<TEST_TENANT_A>` only)

`POST <GATEWAY_URL>/crud/v6/users` with the header `x-tenant-id: <TEST_TENANT_A>` and the bearer token of the ADMIN test account of that tenant.

| Body | Before the apply | After the apply |
|---|---|---|
| `{"operation": "getall"}` | `200` | `200` (unchanged) |
| `{"operation": "insert", "fields": {"email": "<TEST_EMAIL>", "names": "<TEST_NAME>"}}` | the current answer of the model | `403`, `{"error": true, "status": 403, "message": "Operación no permitida para este modelo."}` |
| `{"operation": "update", "email": "<TEST_EMAIL>", "fields": {"names": "<TEST_NAME>"}}` | the current answer of the model | `403`, same body |

Run the insert and update requests **only after** the apply (and with a placeholder address that does not belong to a real person); before the apply, run only the `getall` request. The membership screens of `agro-erp` (Personal UPP) must keep working: they use the `sp_access_*` procedures.

## 5. Rollback

1. Dry run: `run < 119_rollback.sql` (expect `ROLLBACK DRY RUN: nothing changed`).
2. Restore: `run -v apply=true < 119_rollback.sql` (expect `*** 119 ROLLBACK COMMITTED ***`).
3. `run -v expect=rolled_back < 119_state_check.sql`; the `other_crud_models` fingerprint must still be the same.
4. A second rollback must say `already rolled back`. The backup table is kept.

The rollback restores only `allowed_ops`, the four `allowed_roles_*` and `allowed_fields` of the `users` row, by `model_name` and backup id, and never deletes a row.

## 6. Post-checks

- `119_state_check.sql` at each step, with the fingerprint block identical in every state.
- In `agro-erp`, the Personal UPP screen lists, adds and edits members (procedures `sp_access_*`).
- The count of recent executions in error of the gateway workflow does not grow.

## 7. Not verified here

- The live content of the `users` row (the repository has no definition of it) and the absence of triggers on `crud_models`: the scripts abort on any difference.
- That no client outside this repository writes the `users` model through the gateway (prerequisite 2).
- The scripts were read through but **not run** against any database.
