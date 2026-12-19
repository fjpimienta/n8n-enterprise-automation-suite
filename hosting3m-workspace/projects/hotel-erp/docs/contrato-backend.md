# Contrato con el backend (`v5/CRUD`)

Qué espera el Hotel ERP del gateway Meta-CRUD `v5/CRUD` de n8n y cómo interpreta sus respuestas. Revisado contra el
código y contra el export [`v5-crud.json`](../../../../workflows/06-dynamic-crud-engine/v5/v5-crud.json) el
2026-12-18. El export describe el repositorio, no necesariamente lo publicado en n8n: el detalle del workflow y cómo
importarlo están en el [README de v5](../../../../workflows/06-dynamic-crud-engine/v5/README.md).

## 1. Llamada

- `POST <apiUrl_crud>/<modelo>` con cuerpo JSON (`operation`: `getall`, `getone`, `insert`, `update`, `delete`, más
  filtros, `limit` y `offset`). El `id` de un `update` va en la raíz del cuerpo.
- El token lo agrega el interceptor de `core-auth`. La empresa sale del token verificado; el `id_company` que envíe la
  app se reemplaza. Sin empresa válida: HTTP 403, código `NO_TENANT`.
- Las lecturas largas se piden por páginas (`limit`/`offset`,
  [`paged-fetch.ts`](../src/app/features/admin/logic/paged-fetch.ts)); el gateway no aplica rangos de fecha a todas
  las tablas.

## 2. Modelos

Un modelo solo responde si está en el nodo `Model Allowlist` de `v5`, en `crud_models` (con operaciones y roles
permitidos) **y** en la regla de Cloudflare de `crud/v5/`. Los tres deben coincidir.

| Modelo | Usado por | Notas |
|---|---|---|
| `hotel_rooms` | panel, reservas, calendario, indicadores | |
| `hotel_bookings` | panel, reservas, calendario, caja | `insert` funciona como upsert en `v5` |
| `hotel_guests` | huéspedes, check-in, reservas | datos personales |
| `hotel_room_inspections` | rondín | |
| `hotel_maintenance_tickets` | mantenimiento | resolver: solo ADMIN en la interfaz |
| `hotel_assets` | inventario | |
| `hotel_expenses` | caja y gastos | `insert` como upsert (ver deuda en `CLAUDE.md`) |
| `hotel_capital` | caja y gastos | aportes y tanda |
| `hotel_booking_payments` | cobros, caja | H010; solo inserción |
| `hotel_cash_movements` | caja, conciliación | H010; solo inserción |
| `hotel_audit_log` | bitácora | H013; solo lectura, solo ADMIN |
| `hotel_period_closes` | cierres, calendario, bitácora | H014; cerrar y reabrir solo ADMIN (lo exige la base) |
| `hotel_cash_tracking` | conciliación | H015 |
| `hotel_payment_method_corrections` | conciliación | H015; solo inserción, con motivo |
| `hotel_expense_method_corrections` | caja y gastos | H016; solo inserción, con motivo |
| `hotel_reviews` | no lo usa esta app (sitio público) | sin aislamiento por empresa, decisión pendiente |
| `users` | personal | bloqueado en `v5` hasta migrar a `v6` |

Qué propuestas están aplicadas en producción: [database/proposals/README.md](../database/proposals/README.md).

## 3. Respuestas

- **Éxito:** `{ data: [...] }`. Una colección vacía llega como `data: [{}]`: descarta filas sin `id`.
- **Números como texto:** montos e ids pueden llegar como `"800.00"`. Convierte con `Number(...)` antes de sumar,
  comparar u ordenar.
- **Error de base de datos:** HTTP 200 con `error: true`, `code` y `message` seguro (el nodo `Normalize Data` nunca
  devuelve SQL). La app lo convierte en excepción con
  [`throwIfGatewayError`](../src/app/features/finance/logic/gateway-error.ts) y descarta cualquier mensaje que parezca
  SQL.
- **Rechazos que lanza `Build Query`:** pueden llegar como HTTP 200 con cuerpo vacío. Trata una respuesta sin `data`
  como error.

## 4. Códigos y mensajes

Regla general: si la respuesta trae `error: true`, la app muestra el `message` del gateway cuando es corto y no
parece SQL; si no, muestra un texto genérico de la pantalla. Solo estos códigos tienen manejo propio:

| Código | Origen | Qué hace la app |
|---|---|---|
| `MODEL_NOT_ALLOWED` (o 403 "Operación no permitida") | gateway | la pantalla pasa a "aún no está habilitada en el servidor" (`report.service.ts`, `payment-ledger.service.ts`, `expense.service.ts`, `reconciliation.service.ts`, `audit-log.service.ts`, `period-close.service.ts`) |
| `PERIOD_CLOSED` (+ `closed_through`) | base, H014 | "El periodo hasta dd/mm/aaaa está cerrado. Reabre el mes para modificar." (`gateway-error.ts`) |
| `PERIOD_ADMIN_ONLY` | base, H014 | "Solo el administrador puede cerrar o reabrir periodos." (`period-close.ts`) |

Otros códigos de la base, como `OPENING_EXISTS` (H015) o `EXPENSE_METHOD_REASON_REQUIRED` (H016), llegan con su
mensaje seguro y se muestran tal cual (así lo prueban `reconciliation.service.spec.ts` y
`expense.service.correction.spec.ts`). `NO_TENANT` (403 del gateway) no tiene manejo propio en la app.
TODO(verify): la lista completa de códigos que emite cada propuesta está en su `.sql`.

## 5. Antes de agregar un modelo

1. Propuesta `H###` con su runbook (base de datos primero).
2. `crud_models` con operaciones y roles mínimos.
3. `Model Allowlist` y `TENANT_COLUMN` de `Build Query` en `v5-crud.json`, importados según el runbook del
   `CLAUDE.md` raíz.
4. Regla de Cloudflare de `crud/v5/`.
5. Frontend al final, con estado "no habilitada" mientras falte cualquiera de los pasos anteriores.
