#!/usr/bin/env bash
# Installs H018 in production from the owner's computer: backup, state, dry run, rehearsal, a question, and only then the change.
# Needs the three H018_*.sql files in the same folder. Usage: bash H018_install.sh      Procedure: H018_RUNBOOK.md
# Defaults match the hotel's server; override with environment variables: VPS, CONT, DBN.
set -uo pipefail
VPS="${VPS:-vps}"; CONT="${CONT:-n8n-enterprise-db}"; DBN="${DBN:-hosting3m_db}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK="$(mktemp -d)"
OUT="$WORK/salida.txt"
SSH=(ssh -o ControlMaster=auto -o "ControlPath=$WORK/%C" -o ControlPersist=600)   # the key phrase is asked once
trap '"${SSH[@]}" -O exit "$VPS" >/dev/null 2>&1; rm -f "$OUT"; rmdir "$WORK" 2>/dev/null' EXIT

stop() { echo; echo "DETENIDO: $1"; [ -s "$OUT" ] && { echo "----- detalle -----"; tail -n 25 "$OUT"; }; echo "Manda este texto en el hilo. No repitas el paso."; exit 1; }
# run <file> <text that must appear> [psql options...]
run() {
  local file="$1" want="$2"; shift 2
  "${SSH[@]}" "$VPS" "docker exec -i $CONT sh -c 'exec psql -X -U \"\$POSTGRES_USER\" -d $DBN -v ON_ERROR_STOP=1 $* -f -'" < "$HERE/$file" > "$OUT" 2>&1 && grep -qF -- "$want" "$OUT"
}

for f in H018_payment_corrections.sql H018_state_check.sql; do [ -s "$HERE/$f" ] || { echo "Falta $f junto a este archivo."; exit 1; }; done

echo "1/6 Revisando el estado actual..."
if run H018_state_check.sql "=== VERDICT" -v company=1 -v expect=applied; then echo "Ya estaba instalado. No hay nada que hacer."; exit 0; fi
run H018_state_check.sql "=== VERDICT" -v company=1 -v expect=before || stop "el estado de la base no es el esperado."

echo "2/6 Respaldo de la base en el servidor (puede tardar unos minutos)..."
DUMP="backups/pre_h018_$(date +%Y%m%d_%H%M%S).dump"
"${SSH[@]}" "$VPS" "umask 077; mkdir -p ~/backups && docker exec $CONT sh -c 'exec pg_dump -U \"\$POSTGRES_USER\" -Fc $DBN' > ~/$DUMP && [ -s ~/$DUMP ] && docker exec -i $CONT pg_restore --list < ~/$DUMP | grep -c 'TABLE DATA'" < /dev/null > "$OUT" 2>&1 || stop "el respaldo no se completó. No se cambió nada."
echo "    Respaldo listo: ~/$DUMP"

echo "3/6 Simulación..."
run H018_payment_corrections.sql "H018 DRY RUN" || stop "la simulación falló. No se cambió nada."
echo "4/6 Ensayo completo (se deshace solo)..."
run H018_payment_corrections.sql "H018 REHEARSAL" -v rehearse=true || stop "el ensayo falló. No se cambió nada."

echo
echo "Todo salió bien y todavía no se ha cambiado nada."
read -r -p "Escribe SI para instalar: " answer
[ "${answer^^}" = "SI" ] || { echo "Cancelado. No se cambió nada."; exit 0; }
# Clock rule: n8n jobs run at :00, :15, :30 and :45
busy() { local m=$((10#$(date +%M) % 15)); [ "$m" -le 1 ] || [ "$m" -eq 14 ]; }
busy && echo "    Esperando a que pasen las tareas de n8n (hasta 3 minutos)..."
while busy; do sleep 10; done
echo "5/6 Instalando..."
run H018_payment_corrections.sql "H018 COMMITTED" -v apply=true || stop "la instalación no terminó bien."
echo "6/6 Comprobando..."
run H018_state_check.sql "=== VERDICT" -v company=1 -v expect=applied || stop "la comprobación final no coincide."
echo
echo "TODO BIEN: la corrección de pagos quedó instalada en la base de datos."
