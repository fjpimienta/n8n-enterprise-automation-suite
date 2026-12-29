# Propuestas de base de datos del Hotel ERP

Los archivos de esta carpeta son **propuestas**. Ningún workflow, CI ni compilación las aplica: el dueño aplica cada
una a mano, después de aprobarla y de sacar un respaldo. No hay base de desarrollo; las pruebas corren en contenedores
desechables. El prefijo es `H###_` (las migraciones 094, 095 y 106 se quedan en `agro-erp` como historia).

## Archivos de cada propuesta

| Archivo | Para qué | Dónde se corre |
|---|---|---|
| `H###_<tema>.sql` | El cambio. Por defecto es **simulacro** (dry run); `-v rehearse=true` ensaya y hace ROLLBACK; `-v apply=true` aplica | Producción, después de ensayar en una copia restaurada |
| `H###_tests.sql` | Pruebas; terminan en ROLLBACK y se niegan a correr sin su variable `h###.sandbox` | **Solo** contenedor desechable |
| `H###_rollback.sql` | Deshace sin borrar filas (desactiva modelos, quita triggers o restricciones) | Producción, solo si hace falta |
| `H###_state_check.sql` | Solo lectura: dice `before`, `applied`, `disabled`, `partial` o `unexpected` | Producción, antes y después |
| `H###_RUNBOOK.md` | Procedimiento: respaldo, orden (base, n8n, Cloudflare, frontend), verificación y rollback | — |

Los runbooks se escribieron en inglés y se conservan así. Los comandos llevan marcadores (`<DB_CONTAINER>`,
`<BANK_BALANCE>`): los valores reales nunca se guardan en este repositorio público.

## Estado en producción

"Reportado" = lo dijo el dueño; "verificado" = confirmado con `state_check` en producción. Última revisión:
2026-12-18 (H010, H013, H014, H015 y H016 verificadas ese día en la base del hotel; H017, el 2026-12-26).

| Propuesta | Qué hace | Estado en producción |
|---|---|---|
| H001 | Empresa de pruebas del hotel (marcada como QA) con habitaciones, huéspedes, reservas, tickets e inspecciones sintéticos | Aplicada (reportado; fecha no registrada) |
| H002 | `id_company` lote 1: `NOT NULL`, índices, llaves foráneas y únicos por empresa en las tablas del hotel | Aplicada 2026-11-28 (reportado y verificado por el dueño) |
| H003 | Quita los tres únicos globales (`room_number`, `email`, `doc_id`) que H002 dejó junto a los únicos por empresa | Aplicada 2026-11-29 (reportado) |
| H004 | Quita el `DEFAULT 1` de `id_company` en siete tablas (un insert sin empresa ahora falla) | Aplicada 2026-11-29 (reportado) |
| H005 | Llaves foráneas compuestas: una fila hija no puede apuntar a un padre de otra empresa | Aplicada 2026-11-30, cerrada 2026-12-01 (reportado) |
| H006 | Rol de mínimo privilegio para el workflow de ingesta de noticias | Aplicada 2026-11-29 (reportado) |
| H007 | Borra dos filas de prueba del dueño en la empresa real (una reserva y su huésped) | Aplicada 2026-11-30 (reportado) |
| H008 | Llave compuesta `hotel_expenses (room_id, id_company)` → `hotel_rooms` | **No aplicada** (solo archivo) |
| H009 | `user_companies`: `ON DELETE CASCADE` → `RESTRICT` | Aplicada 2026-12-08 (reportado y verificado) |
| H010 | Libro de banco y efectivo: `hotel_booking_payments`, `hotel_cash_movements`, vista `vw_booking_payment_drift` y sus modelos (solo inserción) | **Verificada** con `state_check` en producción el 2026-12-18 (`applied`) |
| H011 | Relleno: un pago aproximado por reserva cobrada (fecha de check-in o de creación) | Aplicada (precondición del runbook de H015, reportada por el dueño 2026-12-12; no tiene `state_check` propio) |
| H012 | Traspaso de calibración y ajuste visible para que el libro llegue a los saldos reales al corte | Aplicada (igual que H011) |
| H013 | Bitácora de auditoría: `hotel_audit_log` (solo agregar), triggers en tablas de dinero, `hotel_set_actor()` | **Verificada** con `state_check` en producción el 2026-12-18 (`applied`) |
| H014 | Cierre de periodos: `hotel_period_closes` y triggers que rechazan cambios en meses cerrados; solo ADMIN | **Verificada** con `state_check` en producción el 2026-12-18 (`applied`); primer cierre hasta 2026-10-31 |
| H015 | Conciliación: `hotel_cash_tracking` (inicio 2027-01-01 para la empresa real), saldos iniciales y `hotel_payment_method_corrections` | **Verificada** con `state_check` en producción el 2026-12-18 (`applied`) |
| H016 | Motivo obligatorio al corregir el método de pago de un gasto: `hotel_expense_method_corrections` | **Verificada** con `state_check` en producción el 2026-12-18 (`applied`) |
| H017 | Corte de caja por turno: `hotel_shift_cuts`, vista `vw_hotel_shift_open` y sus modelos (solo inserción) | **Verificada** con `state_check` en producción el 2026-12-26 (`applied`) |
| H018 | Corrección de pagos con motivo: columnas `reason` y `corrected_total` en `hotel_booking_payments` y dos triggers; solo ADMIN. Sin cambios en n8n ni Cloudflare | **Verificada** con `state_check` en producción el 2026-12-26 (`applied`) |

Pendiente fuera de H016: en `v5` el `insert` funciona como upsert. El export del repositorio ya impide que un EDITOR sobrescriba un gasto existente
(`UPSERT_REQUIRES_UPDATE_ROLE` en `Build Query`); los demás modelos conservan el upsert dentro de su empresa.

## Cómo confirmar el estado

Cada `H###_state_check.sql` es de solo lectura. Con `-v expect=applied` termina en error si el estado no coincide.
Al confirmar, actualiza la tabla de arriba con la fecha y "verificado".

```sh
psql -X -v ON_ERROR_STOP=1 -v company=1 -v expect=applied -f H010_state_check.sql
psql -X -v ON_ERROR_STOP=1 -v expect=applied -f H013_state_check.sql
psql -X -v ON_ERROR_STOP=1 -v expect=applied -f H014_state_check.sql
psql -X -v ON_ERROR_STOP=1 -v company=1 -f H015_state_check.sql
psql -X -v ON_ERROR_STOP=1 -v company=1 -f H016_state_check.sql
psql -X -v ON_ERROR_STOP=1 -v company=1 -v expect=applied -f H017_state_check.sql
psql -X -v ON_ERROR_STOP=1 -v company=1 -v expect=applied -f H018_state_check.sql
```

## Antes de proponer una nueva

1. Archivo `.sql` con simulacro por defecto, una sola transacción y `lock_timeout`.
2. Pruebas en contenedor desechable con la misma versión de PostgreSQL de producción.
3. Rollback que no borre filas y `state_check` de solo lectura.
4. Runbook que abre con el recuadro ⛔ del `CLAUDE.md` raíz y sigue el orden base de datos, n8n, Cloudflare y al
   final frontend.
5. Una línea en la tabla de arriba.
