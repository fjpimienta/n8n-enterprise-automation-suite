#!/usr/bin/env bash
# 117_mutation_check.sh: proves that the 117 tests notice the loss of each rule.
# M0 is the control (no mutation: all assertions pass, and the rollback refusal of T10 is in the output). Every other run breaks ONE thing in a copy of the
# function (or of the table CHECK) inside the test transaction (always rolled back; the files are never changed) and the tests must then fail:
#   M1 PPD refused again                  M2 the literal PUE is stored again     M3 any payment method accepted        M4 a missing payment method accepted
#   M5 the answer does not carry the method   M6 a real company may skip the SAT check   M7 idempotency not per company (cross-tenant answer)
#   M8 voucher type rule off              M9 any member may register (role gate off)    M10 issuer RFC of the company not checked
#   C1 table CHECK back to PUE only       C2 table CHECK accepts any method
# The refusal of 117_rollback.sql while a PPD sale exists is proven by the control: its message must be in the output of the unmutated run (T10).
# LOCAL / throw-away database only. Connection: standard libpq settings (PGHOST, PGPORT, PGUSER, PGDATABASE, ~/.pgpass), or PSQL="docker exec -i -w /tmp/m117 ... psql ..."
# (with the 104_*, 105_*, 112_*, 117_* files copied to that directory). A run that stops because the mutation did not change the text is reported as INVALID, not as killed.
set -u
cd "$(dirname "$0")"
PSQL="${PSQL:-psql} -X -v ON_ERROR_STOP=1"
fail=0; killed=0; survived=0
out=$($PSQL -v mutation=none -f 117_tests.sql 2>&1); rc=$?
if [ $rc -eq 0 ] && grep -q 'assertions passed' <<<"$out"; then
  echo "M0 control: PASS ($(grep -o '[0-9]* assertions passed' <<<"$out"))"
else
  echo "M0 control: UNEXPECTED FAILURE"; echo "$out" | tail -5; exit 1
fi
if grep -Eq 'ABORT 117 rollback: [0-9]+ sale\(s\) with payment method PPD exist' <<<"$out"; then
  echo "M0 control: the rollback refused while PPD sales existed (T10)"
else
  echo "M0 control: the rollback refusal message is missing"; fail=1
fi
for m in M1 M2 M3 M4 M5 M6 M7 M8 M9 M10 C1 C2; do
  out=$($PSQL -v mutation=$m -f 117_tests.sql 2>&1); rc=$?
  if grep -q 'did not change the function\|unknown mutation' <<<"$out"; then
    echo "$m: INVALID MUTATION ($(grep -oE 'mutation [A-Z0-9]+ did not change the function|unknown mutation [A-Z0-9]+' <<<"$out" | head -1))"; fail=1
  elif [ $rc -ne 0 ] && grep -qE 'ERROR' <<<"$out"; then
    echo "$m: KILLED -> $(grep -oE 'ERROR:  [^"]{0,90}' <<<"$out" | head -1)"; killed=$((killed + 1))
  else
    echo "$m: SURVIVED (rc=$rc)"; fail=1; survived=$((survived + 1))
  fi
done
echo "117 mutation check: $killed killed, $survived survived"
exit $fail
