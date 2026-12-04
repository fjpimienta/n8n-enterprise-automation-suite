#!/usr/bin/env bash
# 120_mutation_check.sh: proves that the 120 tests notice the loss of each rule.
# M0 is the control (no mutation: all assertions pass). Every other run breaks ONE thing in a copy of a 120 function inside the test transaction (always rolled
# back; the files are never changed) and the tests must then fail:
#   M1 15-minute window dropped                 M2 tenant check dropped from the draft lookup      M3 hash ignored when arguments are supplied
#   M4 supplied (empty) args used instead of the stored ones when all are NULL                      M5 NULL previewed_params check removed
#   M6 consumed_at never set                    M7 stored-params / hash consistency check removed  M8 partial arguments treated as "all NULL"
#   M9 EDITOR passes the role gate              M10 user ownership of the draft dropped            M11 the stored lot dropped from the effective arguments
#   M12 preview stores params for every status  M13 preview does not store params                  M14 guard protects nothing
#   M15 consumed_at can change once set
# LOCAL / throw-away database only. Connection: standard libpq settings (PGHOST, PGPORT, PGUSER, PGDATABASE, ~/.pgpass), or
# PSQL="docker exec -i -w /tmp/m120 n8n-enterprise-db psql -U n8n_user -d <scratch db>" (with the migration files copied to that directory).
# A run that stops because the mutation did not change the text is reported as INVALID, not as killed.
set -u
cd "$(dirname "$0")"
PSQL="${PSQL:-psql} -X -v ON_ERROR_STOP=1"
fail=0; killed=0; survived=0
out=$($PSQL -v mutation=none -f 120_tests.sql 2>&1); rc=$?
if [ $rc -eq 0 ] && grep -q 'assertions passed' <<<"$out"; then
  echo "M0 control: PASS ($(grep -o '[0-9]* assertions passed' <<<"$out" | head -1))"
else
  echo "M0 control: UNEXPECTED FAILURE"; echo "$out" | tail -5; exit 1
fi
for m in M1 M2 M3 M4 M5 M6 M7 M8 M9 M10 M11 M12 M13 M14 M15; do
  out=$($PSQL -v mutation=$m -f 120_tests.sql 2>&1); rc=$?
  if grep -q 'did not change the function\|unknown mutation' <<<"$out"; then
    echo "$m: INVALID MUTATION ($(grep -oE 'mutation [A-Z0-9]+ did not change the function|unknown mutation [A-Z0-9]+' <<<"$out" | head -1))"; fail=1
  elif [ $rc -ne 0 ] && grep -qE 'FAIL \[' <<<"$out"; then
    echo "$m: KILLED -> $(grep -oE 'FAIL \[[^]]*\]' <<<"$out" | head -1)"; killed=$((killed + 1))
  elif [ $rc -ne 0 ] && grep -qE 'ERROR' <<<"$out"; then
    echo "$m: KILLED (error) -> $(grep -oE 'ERROR:  [^"]{0,90}' <<<"$out" | head -1)"; killed=$((killed + 1))
  else
    echo "$m: SURVIVED (rc=$rc)"; fail=1; survived=$((survived + 1))
  fi
done
echo "120 mutation check: $killed killed, $survived survived"
exit $fail
