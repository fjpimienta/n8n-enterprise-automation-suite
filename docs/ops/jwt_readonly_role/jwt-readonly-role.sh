#!/usr/bin/env bash
# Gives jwt-service its own read-only PostgreSQL role instead of the n8n superuser. Run on the VPS as root.
#
# usage: jwt-readonly-role.sh check      reads only: changes nothing on the server
#        jwt-readonly-role.sh apply      creates the role, edits .env and the compose file, recreates jwt-service, tests it;
#                                        restores the previous compose file by itself if a test fails
#        jwt-readonly-role.sh rollback   puts the previous compose file back and recreates jwt-service
#
# No row of any table is written. Passwords and secrets are never printed. Runbook: README.md in this folder.
set -Eeuo pipefail
umask 077
ROOT="${ROOT:-/var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose/infrastructure}"
STATE="${STATE:-/root/backups/jwt-readonly-role}"
DB_CONTAINER="${DB_CONTAINER:-n8n-enterprise-db}"
JWT_CONTAINER="${JWT_CONTAINER:-n8n-jwt-service}"
SERVICE=jwt-service
ROLE=jwt_service_ro
MODE="${1:-}"
case "$MODE" in check|apply|rollback) ;; *) sed -n '4,8p' "$0"; exit 2;; esac

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
BAD=0
ok()   { echo "ok        $*"; }
bad()  { echo "DIFFERENT $*"; BAD=1; }
info() { echo "info      $*"; }
stop() { echo "STOP: $*"; exit 1; }

cd "$ROOT"
for f in docker-compose.yml .env; do [ -f "$f" ] || stop "$ROOT/$f does not exist"; done
for c in "$DB_CONTAINER" "$JWT_CONTAINER"; do
  [ "$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null || true)" = true ] || stop "container $c is not running"
done

jwt_env() { docker exec "$JWT_CONTAINER" printenv "$1" || true; }
DB="$(jwt_env n8n_hosting3m_db)"
[[ "$DB" =~ ^[A-Za-z0-9_]+$ ]] || stop "unexpected database name in $JWT_CONTAINER"
psql_admin() {   # SQL on stdin, as the superuser of the database container
  docker exec -i -e TARGET_DB="$DB" "$DB_CONTAINER" sh -c 'exec psql -U "$POSTGRES_USER" -d "$TARGET_DB" -X -q -A -t -v ON_ERROR_STOP=1'
}
psql_read() { { echo 'BEGIN READ ONLY;'; cat; echo 'ROLLBACK;'; } | psql_admin; }

wait_healthy() {
  local s=""
  for _ in $(seq 1 40); do
    s="$(docker inspect -f '{{.State.Health.Status}}' "$JWT_CONTAINER" 2>/dev/null || true)"
    [ "$s" != healthy ] || return 0
    sleep 2
  done
  echo "$JWT_CONTAINER is not healthy: $s"; return 1
}
recreate() { docker compose up -d --no-build --no-deps --force-recreate "$SERVICE" >/dev/null && wait_healthy; }

# Unknown user, real INTERNAL_SECRET: 404 proves that the service reaches the database and can run the login query.
smoke() {
  docker exec -i "$JWT_CONTAINER" node - <<'JS'
const base = 'http://127.0.0.1:4000';
const post = (path, body, headers) => fetch(base + path, {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
}).then((r) => r.status);
const expect = (label, got, want) => {
  console.log(`${got === want ? 'ok       ' : 'DIFFERENT'} ${label}: ${got}`);
  if (got !== want) process.exitCode = 1;
};
(async () => {
  expect('wrong internal secret', await post('/verify-token', {}, { internal_secret: 'wrong' }), 403);
  expect('login query, unknown user', await post('/generate-token',
    { user: 'readonly-check@invalid', pass: 'x', internal_secret: process.env.INTERNAL_SECRET }), 404);
})().catch((err) => { console.error('DIFFERENT', err.message); process.exit(1); });
JS
}

# Rewrites only the variables of jwt-service and compares what Docker reads before and after. Prints names, never values.
cat > "$TMP/compose.py" <<'PY'
import json, re, subprocess, sys

src, out, service, container, env_file, folder = sys.argv[1:7]
BLOCK = """    environment:
      - JWT_SECRET=${JWT_SECRET}
      - INTERNAL_SECRET=${INTERNAL_SECRET}
      - n8n_host=${n8n_host}
      - port_db=${port_db}
      - n8n_hosting3m_db=${n8n_hosting3m_db}
      - n8n_user=${JWT_DB_USER:?set JWT_DB_USER in .env, see docs/ops/jwt_readonly_role}
      - n8n_pass=${JWT_DB_PASS:?set JWT_DB_PASS in .env, see docs/ops/jwt_readonly_role}""".split("\n")
SAME = ["JWT_SECRET", "INTERNAL_SECRET", "n8n_host", "port_db", "n8n_hosting3m_db"]

def stop(message):
    sys.exit("DIFFERENT compose: " + message)

def docker(*cmd):
    done = subprocess.run(("docker",) + cmd, capture_output=True, text=True)
    if done.returncode:
        stop(f"docker {cmd[0]} failed")   # stderr is not shown: it could quote a value
    return json.loads(done.stdout)

lines = open(src).read().split("\n")
starts = [i for i, l in enumerate(lines) if re.match(rf"^  {re.escape(service)}:\s*(#.*)?$", l)]
if len(starts) != 1:
    stop(f"expected one {service} block, found {len(starts)}")
start = starts[0]
end = next((i for i in range(start + 1, len(lines)) if re.match(r"^ {0,2}[^\s#]", lines[i])), len(lines))
kept, at, skipping = [], None, False
for line in lines[start + 1:end]:
    if re.match(r"^    (env_file|environment):", line):
        skipping = True
        if at is None:
            at = len(kept)
        continue
    # a list may be written at the same indentation as its key
    if skipping and (re.match(r"^     +\S", line) or re.match(r"^    -", line)):
        continue
    skipping = False
    kept.append(line)
if at is None:
    stop("no env_file or environment in the service")
kept[at:at] = BLOCK
open(out, "w").write("\n".join(lines[:start + 1] + kept + lines[end:]))

def config(path):
    return docker("compose", "--project-directory", folder, "--env-file", env_file, "-f", path, "config", "--format", "json")
old, new = config(src), config(out)
a, b = old["services"].pop(service), new["services"].pop(service)
if old != new:
    stop("the edit would touch other services")
env = b.pop("environment")
a.pop("environment", None), a.pop("env_file", None), b.pop("env_file", None)
if a != b:
    stop("the edit would change " + ", ".join(sorted(k for k in a.keys() | b.keys() if a.get(k) != b.get(k))))
running = dict(e.split("=", 1) for e in docker("inspect", container)[0]["Config"]["Env"] if "=" in e)
changed = [k for k in SAME if not env.get(k) or str(env[k]) != running.get(k)]
if changed:
    stop("recreating the service would change or empty: " + ", ".join(changed))
print(f"ok        compose: only the variables of {service} change ({len(running)} now, {len(env)} after)")
PY
render() { python3 -I "$TMP/compose.py" docker-compose.yml "$TMP/new.yml" "$SERVICE" "$JWT_CONTAINER" "$1" "$ROOT"; }

checks() {
  local row
  row="$(psql_read <<'SQL'
SELECT string_agg(t || ':' || coalesce(c.relkind::text, 'missing') || ':' || coalesce(c.relrowsecurity::text, '-'), ' ' ORDER BY t)
FROM unnest(ARRAY['companys', 'user_companies', 'users']) t
LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || t);
SQL
)"
  if [ "$row" = "companys:r:false user_companies:r:false users:r:false" ]; then ok "three plain tables, no row security"
  else bad "tables (name:kind:row security): $row"; fi

  row="$(psql_read <<'SQL'
SELECT coalesce(string_agg(x.t || '.' || x.c, ' '), 'none')
FROM (VALUES ('users', 'email'), ('users', 'names'), ('users', 'password'),
             ('user_companies', 'email'), ('user_companies', 'role'), ('user_companies', 'id_company'), ('user_companies', 'is_active'),
             ('companys', 'id_company'), ('companys', 'company_name'), ('companys', 'industry')) x(t, c)
WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = x.t AND i.column_name = x.c);
SQL
)"
  if [ "$row" = none ]; then ok "the 10 columns of the login query exist"; else bad "missing columns: $row"; fi

  # What any role receives through PUBLIC. A SECURITY DEFINER function here would let the new role act as its owner.
  row="$(psql_read <<'SQL'
SELECT coalesce(string_agg(p.oid::regprocedure::text, ' ' ORDER BY 1), 'none')
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE');
SQL
)"
  if [ "$row" = none ]; then ok "no SECURITY DEFINER function open to PUBLIC"; else bad "SECURITY DEFINER functions open to PUBLIC: $row"; fi

  row="$(psql_read <<'SQL'
SELECT coalesce(string_agg(DISTINCT n.nspname || '.' || c.relname, ' '), 'none')
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace,
     LATERAL (SELECT c.relacl acl UNION ALL SELECT attacl FROM pg_attribute WHERE attrelid = c.oid AND attacl IS NOT NULL) s,
     LATERAL aclexplode(s.acl) a
WHERE a.grantee = 0 AND n.nspname NOT IN ('pg_catalog', 'information_schema');
SQL
)"
  if [ "$row" = none ]; then ok "no table open to PUBLIC"; else bad "tables open to PUBLIC: $row"; fi

  row="$(psql_read <<'SQL'
SELECT coalesce(string_agg(n.nspname, ' '), 'none') FROM pg_namespace n,
  LATERAL aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
WHERE a.grantee = 0 AND a.privilege_type = 'CREATE';
SQL
)"
  if [ "$row" = none ]; then ok "PUBLIC cannot create objects"; else bad "PUBLIC can create objects in: $row"; fi

  row="$(printf 'SELECT rolname || CASE WHEN rolsuper THEN %s ELSE %s END FROM pg_roles WHERE rolcanlogin ORDER BY 1;' "' (superuser)'" "''" | psql_read | paste -sd, -)"
  info "login roles: $row"
  info "$SERVICE connects now as: $(jwt_env n8n_user)"
  info "Node $(docker exec "$JWT_CONTAINER" node -v), $(echo 'SELECT version();' | psql_read | cut -d' ' -f1,2)"
}

role_exists() { [ "$(echo "SELECT count(*) FROM pg_roles WHERE rolname = '$ROLE';" | psql_read)" = 1 ]; }
env_has() { grep -qE "^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=" .env; }

if [ "$MODE" = rollback ]; then
  [ -f "$STATE/docker-compose.yml.before" ] || stop "there is no saved compose file in $STATE"
  [ "$(sha256sum < docker-compose.yml)" = "$(cat "$STATE/compose.applied.sha256")" ] ||
    stop "docker-compose.yml changed after this script edited it; restore only the $SERVICE block by hand"
  cat "$STATE/docker-compose.yml.before" > docker-compose.yml
  recreate || stop "the previous compose file is back but $SERVICE is not healthy; see: docker logs $JWT_CONTAINER"
  smoke || stop "the previous compose file is back but the test failed; see: docker logs $JWT_CONTAINER"
  mv "$STATE" "$STATE.rolled-back-$(date +%Y%m%d%H%M%S)"
  echo "ROLLED BACK: $SERVICE uses the previous user. Role $ROLE and its two lines in .env remain, unused and harmless."
  exit 0
fi

if [ "$(jwt_env n8n_user)" = "$ROLE" ]; then stop "already applied: $SERVICE connects as $ROLE"; fi
checks
if role_exists; then info "role $ROLE already exists (apply sets it up again)"; else ok "role $ROLE is free"; fi
if env_has JWT_DB_USER || env_has JWT_DB_PASS; then info ".env already has JWT_DB_* lines (apply reuses them)"; fi
cat .env > "$TMP/env"
printf '\nJWT_DB_USER=%s\nJWT_DB_PASS=placeholder\n' "$ROLE" >> "$TMP/env"
render "$TMP/env" || BAD=1

if [ "$BAD" != 0 ]; then stop "nothing was changed. Send this output."; fi
if [ "$MODE" = check ]; then echo "READY: nothing was changed. Send this output, or continue with apply."; exit 0; fi

# ---- apply ----
[ ! -e "$STATE/compose.applied.sha256" ] || stop "$STATE is from an earlier run; use rollback or move it away"
mkdir -p "$STATE"
cp -p docker-compose.yml "$STATE/docker-compose.yml.before"
cp -p .env "$STATE/env.before"
COMPOSE_CHANGED=0
undo() {
  trap - ERR
  if [ "$COMPOSE_CHANGED" = 1 ]; then
    cat "$STATE/docker-compose.yml.before" > docker-compose.yml
    if recreate && smoke; then echo "The previous configuration is back and works."
    else echo "WARNING: the previous compose file is back but $SERVICE does not answer; see: docker logs $JWT_CONTAINER"; fi
    rm -f "$STATE/compose.applied.sha256"
  else
    echo "$SERVICE was not touched."
  fi
  echo "STOP: apply failed. Send this output."
  exit 1
}
trap undo ERR

if ! env_has JWT_DB_USER && ! env_has JWT_DB_PASS; then
  # The leading newline protects a last line without line ending; >> keeps owner and permissions
  printf '\n# Read-only database role of jwt-service (docs/ops/jwt_readonly_role)\nJWT_DB_USER=%s\nJWT_DB_PASS=%s\n' \
    "$ROLE" "$(openssl rand -hex 32)" >> .env
fi
PASS="$(sed -n 's/^JWT_DB_PASS=//p' .env)"
[ "$(sed -n 's/^JWT_DB_USER=//p' .env)" = "$ROLE" ] && [[ "$PASS" =~ ^[0-9a-f]{64}$ ]] ||
  { echo "DIFFERENT JWT_DB_USER or JWT_DB_PASS in .env are not the ones this script writes"; false; }

# printf is a shell builtin and the SQL goes through stdin: the password never appears in the process list
{
  printf "\\\\set role_pass '%s'\n" "$PASS"
  cat <<SQL
BEGIN;
SET LOCAL log_statement = 'none';
SET LOCAL log_min_duration_statement = -1;
SET LOCAL log_min_error_statement = 'panic';
SELECT 'CREATE ROLE $ROLE' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$ROLE') \gexec
ALTER ROLE $ROLE WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 15 PASSWORD :'role_pass';
ALTER ROLE $ROLE SET default_transaction_read_only = on;
ALTER ROLE $ROLE SET statement_timeout = '10s';
GRANT CONNECT ON DATABASE "$DB" TO $ROLE;
GRANT USAGE ON SCHEMA public TO $ROLE;
GRANT SELECT (email, names, password) ON public.users TO $ROLE;
GRANT SELECT (email, role, id_company, is_active) ON public.user_companies TO $ROLE;
GRANT SELECT (id_company, company_name, industry) ON public.companys TO $ROLE;
COMMIT;
SQL
} | psql_admin
ok "role $ROLE created"

# The new login is tried from the running container, before the service is switched
printf 'RO_USER=%s\nRO_PASS=%s\n' "$ROLE" "$PASS" > "$TMP/ro.env"
docker exec -i --env-file "$TMP/ro.env" "$JWT_CONTAINER" node - <<'JS'
const { Client } = require('pg');
const db = new Client({
  host: process.env.n8n_host, port: process.env.port_db, database: process.env.n8n_hosting3m_db,
  user: process.env.RO_USER, password: process.env.RO_PASS, connectionTimeoutMillis: 5000,
});
const report = (good, label) => { console.log(`${good ? 'ok       ' : 'DIFFERENT'} ${label}`); if (!good) process.exitCode = 1; };
const denied = (label, sql) => db.query(sql).then(() => report(false, `${label}: allowed`), (e) => report(e.code === '42501', `${label}: ${e.code}`));
(async () => {
  await db.connect();
  const login = await db.query(`SELECT u.names, u.password, uc.role, uc.id_company, c.company_name, c.industry
    FROM users u INNER JOIN user_companies uc ON u.email = uc.email INNER JOIN companys c ON uc.id_company = c.id_company
    WHERE uc.is_active = true`);
  report(login.rowCount > 0, `login query as the new role: ${login.rowCount} active memberships`);
  // Read-only mode is only a default; turning it off shows that the grants themselves refuse. WHERE false: no row is ever touched.
  await db.query('SET default_transaction_read_only = off');
  await denied('update users', 'UPDATE users SET names = names WHERE false');
  await denied('delete user_companies', 'DELETE FROM user_companies WHERE false');
  await denied('read other columns', 'SELECT * FROM users LIMIT 0');
  const other = await db.query(`SELECT c.oid::regclass::text t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','v','m','p','f') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg\\_t%'
      AND (has_table_privilege(c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege(c.oid, 'SELECT,INSERT,UPDATE'))
      AND has_schema_privilege(n.oid, 'USAGE') ORDER BY 1`);
  const names = other.rows.map((r) => r.t).join(' ');
  report(names === 'companys user_companies users', `tables it can reach: ${names}`);
  await db.end();
})().catch((e) => { console.error('DIFFERENT', e.code || '', e.message); process.exit(1); });
JS

render .env
sha256sum < "$TMP/new.yml" > "$STATE/compose.applied.sha256"
COMPOSE_CHANGED=1
cat "$TMP/new.yml" > docker-compose.yml
recreate
smoke
[ "$(jwt_env n8n_user)" = "$ROLE" ]
LEFT="$(docker exec "$JWT_CONTAINER" printenv | cut -d= -f1 | grep -E '^(N8N_ENCRYPTION_KEY|OPENAI_|FIEL_|CFDI_|POSTGRES_)' | paste -sd' ' - || true)"
[ -z "$LEFT" ] || { echo "DIFFERENT the container still receives: $LEFT"; false; }
ok "the container no longer receives secrets of other services"
trap - ERR
echo "OK: $SERVICE connects as $ROLE. Now sign in to hotel-erp and to agro-erp; if either fails, run this script with: rollback"
