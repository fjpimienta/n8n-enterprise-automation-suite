#!/usr/bin/env bash
# refresh_local_copy.sh: puts a copy of the production hosting3m_db in the LOCAL container, next to the current local database.
#
#   status        read only: local databases, and the active local n8n workflows that run on a schedule or send messages
#   create        production dump -> NEW local database hosting3m_copy_<stamp> -> remove CURP / RFC -> compare with production
#   swap  NAME    rename hosting3m_db to hosting3m_before_<stamp> and NAME to hosting3m_db (one transaction)
#   undo  NAME    the reverse: hosting3m_db gets a hosting3m_undone_<stamp> name and NAME becomes hosting3m_db again
#
# Production is only read. No database is ever dropped or overwritten. See README.md in this folder.
set -euo pipefail
umask 077

SSH_HOST="${SSH_HOST:-vps}"
CONTAINER=n8n-enterprise-db
N8N_CONTAINER=n8n-enterprise-core
DB_USER=n8n_user
DB=hosting3m_db
MARK='sanitized local copy of production'
STAMP="$(date +%Y%m%d_%H%M%S)"
TMP=""

die() { echo "ABORT: $*" >&2; exit 1; }
# shellcheck disable=SC2317,SC2329  # called by the trap
cleanup() { if [[ -n "$TMP" && -d "$TMP" ]]; then find "$TMP" -type f -exec shred -u {} +; rmdir "$TMP"; fi; }
trap cleanup EXIT

lpsql() { local db="$1"; shift; docker exec -i "$CONTAINER" psql -X -q -At -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$db" "$@"; }
# Production session, forced to read only. The SQL always comes from stdin.
# shellcheck disable=SC2029  # the names are constants of this script, expanded here on purpose
ppsql() { ssh "$SSH_HOST" "docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on' $CONTAINER psql -X -q -At -v ON_ERROR_STOP=1 -U $DB_USER -d $DB"; }

# The container and database names are the same on the server and on the laptop, so they prove nothing:
# the docker socket must be local, and the two PostgreSQL servers must be different ones.
guard() {
  [[ "$(id -u)" != 0 ]] || die "running as root. This script is for the developer machine."
  local endpoint id_local id_prod q
  endpoint="${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}"
  [[ "$endpoint" == unix://* ]] || die "docker points to '$endpoint', not to a local socket."
  q="SELECT system_identifier || '|' || pg_postmaster_start_time() FROM pg_control_system()"
  id_local="$(lpsql postgres <<<"$q")"
  id_prod="$(ppsql <<<"$q")" || die "production cannot be read through 'ssh $SSH_HOST'."
  [[ -n "$id_local" && -n "$id_prod" ]] || die "could not identify the two servers."
  [[ "$id_local" != "$id_prod" ]] || die "the local container IS production. Nothing was done."
  echo "guard: local and production are different servers"
}

db_exists() { [[ "$(lpsql postgres -v n="$1" <<<"SELECT count(*) FROM pg_database WHERE datname = :'n'")" == 1 ]]; }

status() {
  local n8n_db
  echo "== local databases"
  lpsql postgres -F ' | ' <<<"SELECT datname, pg_size_pretty(pg_database_size(oid)), coalesce(shobj_description(oid, 'pg_database'), '') FROM pg_database WHERE NOT datistemplate ORDER BY 1"
  echo "== local n8n"
  n8n_db="$(docker exec "$N8N_CONTAINER" printenv DB_POSTGRESDB_DATABASE)" || { echo "container $N8N_CONTAINER is not running: no workflow can run"; return 0; }
  echo "database: $n8n_db"
  echo "active workflows (H = has a schedule, S = can send a message):"
  lpsql "$n8n_db" -F ' | ' <<'SQL'
SELECT CASE WHEN nodes::text ~ '(scheduleTrigger|n8n-nodes-base\.cron|\.interval")' THEN 'H' ELSE '-' END
    || CASE WHEN nodes::text ~* '(nodes-base\.(whatsApp"|gmail"|emailSend|telegram"|twilio|slack")|graph\.facebook\.com)' THEN 'S' ELSE '-' END, name
  FROM public.workflow_entity WHERE active ORDER BY 1 DESC, 2;
SQL
}

fingerprint_sql() {
  cat <<'SQL'
SELECT 'ROWS|' || n.nspname || '.' || c.relname || '|' || (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1;
SELECT 'COLUMN|' || c.relname || '.' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull
  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
 WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm') AND a.attnum > 0 AND NOT a.attisdropped ORDER BY 1;
SELECT 'FUNCTION|' || p.oid::regprocedure || '|' || md5(p.prosrc) FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e') ORDER BY 1;
SELECT 'INDEX|' || indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1;
SELECT 'CONSTRAINT|' || conrelid::regclass || '.' || conname FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1;
SELECT 'TRIGGER|' || tgrelid::regclass || '.' || tgname || '|' || tgenabled::text FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1;
SQL
}

create() {
  guard
  local new="hosting3m_copy_$STAMP" dump entries
  ! db_exists "$new" || die "$new already exists."
  TMP="$(mktemp -d)"; dump="$TMP/prod.dump"

  echo "== 1. production dump (read only; without the key that decrypts CURP / RFC)"
  # shellcheck disable=SC2029
  ssh "$SSH_HOST" "docker exec $CONTAINER pg_dump -Fc -U $DB_USER -d $DB --exclude-table-data=agro_private.pii_keys --exclude-table-data=agro_private.pii_key_objects" > "$dump"
  entries="$(docker exec -i "$CONTAINER" pg_restore --list < "$dump" | grep -c 'TABLE DATA')" || die "the dump is empty or unreadable."
  echo "dump: $(stat -c %s "$dump") bytes, $entries tables with data"

  echo "== 2. restore into the new database $new"
  lpsql postgres <<<"CREATE DATABASE $new TEMPLATE template0" >/dev/null
  docker exec -i "$CONTAINER" pg_restore -U "$DB_USER" -d "$new" --no-owner --no-privileges --exit-on-error < "$dump" \
    || die "the restore failed. $DB was not touched; $new is incomplete, do not use it."

  echo "== 3. compare with production"
  fingerprint_sql > "$TMP/fp.sql"
  lpsql "$new" < "$TMP/fp.sql" | LC_ALL=C sort > "$TMP/local.txt"
  ppsql < "$TMP/fp.sql" | LC_ALL=C sort > "$TMP/prod.txt"
  [[ -s "$TMP/prod.txt" ]] || die "production returned no fingerprint."
  diff <(grep -v '^ROWS|' "$TMP/prod.txt") <(grep -v '^ROWS|' "$TMP/local.txt") > "$TMP/structure.diff" \
    || { head -20 "$TMP/structure.diff"; die "the structure differs (< production, > copy). Do not use $new."; }
  echo "structure: identical ($(grep -vc '^ROWS|' "$TMP/local.txt") objects)"
  if diff <(grep '^ROWS|' "$TMP/prod.txt") <(grep '^ROWS|' "$TMP/local.txt") > "$TMP/rows.diff"; then
    echo "row counts: identical ($(grep -c '^ROWS|' "$TMP/local.txt") tables)"
  else
    echo "row counts that differ (< production, > copy). Expected only in tables written after the dump:"; cat "$TMP/rows.diff"
  fi

  # terse: an error must not print the row.
  echo "== 4. remove CURP / RFC from the copy and create a local key"
  lpsql "$new" -v VERBOSITY=terse -v new="$new" -v mark="$MARK" <<'SQL'
BEGIN;
SELECT set_config('copy.expected', :'new', true) \g /dev/null
DO $$
DECLARE
    c     record;
    v_key text := encode(public.gen_random_bytes(48), 'base64');
BEGIN
    IF current_database() <> current_setting('copy.expected') OR current_database() !~ '^hosting3m_copy_' THEN
        RAISE EXCEPTION 'wrong database: %', current_database();
    END IF;
    -- No audit, updated_at or encryption trigger may fire.
    SET LOCAL session_replication_role = replica;
    -- A column that does not accept NULL gets a fixed text encrypted with the local key, so the screens can still read it.
    FOR c IN SELECT a.attrelid::regclass AS tbl, a.attname, a.attnotnull FROM pg_attribute a JOIN pg_class k ON k.oid = a.attrelid
              WHERE k.relnamespace = 'public'::regnamespace AND k.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
                AND a.attname LIKE '%\_enc' AND a.atttypid = 'bytea'::regtype
    LOOP
        EXECUTE format('UPDATE %s SET %I = CASE WHEN $1 THEN public.pgp_sym_encrypt(''REMOVED'', $2) END WHERE %I IS NOT NULL', c.tbl, c.attname, c.attname)
          USING c.attnotnull, v_key;
    END LOOP;
    UPDATE public.companys SET metadata = metadata - 'curp' - 'rfc' WHERE metadata ?| ARRAY['curp', 'rfc'];
    IF to_regclass('agro_private.pii_keys') IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM agro_private.pii_keys) THEN RAISE EXCEPTION 'the production key is in the copy'; END IF;
        INSERT INTO agro_private.pii_keys (key_version, key_value, is_active, note)
        VALUES (1, v_key, true, 'local copy only');
    END IF;
END $$;
SELECT format('COMMENT ON DATABASE %I IS %L', :'new', :'mark') \gexec
COMMIT;
SQL
  echo "== DONE. $DB was not touched. Next:"
  echo "   bash refresh_local_copy.sh swap $new"
}

# rename CURRENT_TO CANDIDATE: hosting3m_db takes the name CURRENT_TO and CANDIDATE becomes hosting3m_db, both or none.
rename() {
  local keep="$1" cand="$2" busy
  ! db_exists "$keep" || die "$keep already exists."
  busy="$(lpsql postgres -v a="$DB" -v b="$cand" <<<"SELECT count(*) FROM pg_stat_activity WHERE datname IN (:'a', :'b')")"
  [[ "$busy" == 0 ]] || die "$busy open connection(s). Close any client, wait a minute and run it again (README, step 3)."
  lpsql postgres -v db="$DB" -v keep="$keep" -v cand="$cand" <<'SQL'
BEGIN;
ALTER DATABASE :"db" RENAME TO :"keep";
ALTER DATABASE :"cand" RENAME TO :"db";
COMMIT;
SQL
  echo "OK: $cand is now $DB. The previous one is kept as $keep. To go back:"
  echo "   bash refresh_local_copy.sh undo $keep"
}

swap() {
  [[ "$1" =~ ^hosting3m_copy_[0-9_]+$ ]] || die "swap needs the name printed by create."
  guard
  db_exists "$1" || die "$1 does not exist."
  [[ "$(lpsql postgres -v n="$1" <<<"SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = :'n'")" == "$MARK" ]] || die "$1 did not finish 'create'."
  rename "hosting3m_before_$STAMP" "$1"
}

undo() {
  [[ "$1" =~ ^hosting3m_(before|undone)_[0-9_]+$ ]] || die "undo needs the name printed by swap."
  guard
  db_exists "$1" || die "$1 does not exist."
  rename "hosting3m_undone_$STAMP" "$1"
}

case "${1:-}" in
  status) status ;;
  create) create ;;
  swap|undo) [[ $# == 2 ]] || die "missing database name."; "$1" "$2" ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
