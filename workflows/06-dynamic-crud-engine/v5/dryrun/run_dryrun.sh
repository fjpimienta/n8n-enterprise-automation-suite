#!/usr/bin/env bash
# Dry-run of the expenses/EDITOR-upsert fix against a DISPOSABLE restore. Local docker only; it refuses any container that is not labelled
# purpose=v5-dryrun. Everything the cases write happens inside BEGIN ... ROLLBACK (per-case SAVEPOINT), and the fingerprints prove it.
# usage: run_dryrun.sh <container> <database> <company-id> <current-workflow.json> <patched-workflow.json>
set -euo pipefail
C="${1:?container}"; DB="${2:?database}"; COMPANY="${3:?company id}"; CURRENT="${4:?current workflow json}"; PATCHED="${5:?patched workflow json}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
[[ "$COMPANY" =~ ^[0-9]+$ ]] || { echo "company id must be a number"; exit 2; }
[[ "$(docker inspect -f '{{ index .Config.Labels "purpose" }}' "$C" 2>/dev/null)" == "v5-dryrun" ]] || { echo "REFUSED: $C is not a container labelled purpose=v5-dryrun"; exit 2; }
psqlc() { docker exec -i "$C" psql -U postgres -d "$DB" -X -q -v ON_ERROR_STOP=1 -At "$@"; }
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT

echo "== environment of the restore (company $COMPANY)"
psqlc -c "SELECT 'hotel_set_actor (H013): ' || (to_regprocedure('public.hotel_set_actor(text,text,integer)') IS NOT NULL);
          SELECT 'trg_hotel_audit on hotel_expenses: ' || EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.hotel_expenses'::regclass AND tgname = 'trg_hotel_audit' AND NOT tgisinternal);
          SELECT 'crud_models rows for hotel_expenses: ' || count(*) FROM crud_models WHERE model_name = 'hotel_expenses';"
psqlc -c "SELECT 'roles insert/update/delete: ' || allowed_roles_insert || ' | ' || allowed_roles_update || ' | ' || allowed_roles_delete FROM crud_models WHERE model_name = 'hotel_expenses';"
[[ "$(psqlc -c "SELECT count(*) FROM crud_models WHERE model_name = 'hotel_expenses'")" == "1" ]] || { echo "ABORT: expected exactly one crud_models row"; exit 1; }

psqlc -c "SELECT row_to_json(m) FROM crud_models m WHERE model_name = 'hotel_expenses'" > "$T/config.json"
# newest non-deleted expense of the company (most likely in an open period; a PERIOD_CLOSED refusal below means pick another one)
psqlc -c "SELECT row_to_json(e) FROM hotel_expenses e WHERE id_company = $COMPANY ORDER BY expense_date DESC NULLS LAST, id DESC LIMIT 1" > "$T/row.json"
[[ -s "$T/row.json" ]] || { echo "ABORT: company $COMPANY has no expenses in this restore"; exit 1; }
echo "expense used: id $(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).id)' "$T/row.json")"

node "$HERE/gen_cases.mjs" "$CURRENT" "$PATCHED" "$T/config.json" "$T/row.json" "$COMPANY" > "$T/cases.sql"
docker exec -i "$C" psql -U postgres -d "$DB" -X -P pager=off -P format=aligned < "$T/cases.sql"
