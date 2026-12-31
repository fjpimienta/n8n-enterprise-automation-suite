# Contrato con el backend (`v5/CRUD`)

Qué espera el Hotel ERP del gateway Meta-CRUD `v5/CRUD` de n8n y cómo interpreta sus respuestas. Revisado contra el
código y contra el export [`v5-crud.json`](../../../../workflows/06-dynamic-crud-engine/v5/v5-crud.json) el
2026-12-29. El export describe el repositorio, no necesariamente lo publicado en n8n: el detalle del workflow y cómo
importarlo están en el [README de v5](../../../../workflows/06-dynamic-crud-engine/v5/README.md).

## 1. Llamada

- `POST <apiUrl_crud>/<modelo>` con cuerpo JSON (`operation`: `getall`, `getone`, `insert`, `update`, `delete`, más
  filtros, `limit` y `offset`). El `id` de un `update` va en la raíz del cuerpo.
- El token lo agrega el interceptor de `core-auth`. La empresa sale del token verificado; el `id_company` que envíe la
  app se reemplaza. Sin empresa válida: HTTP 403, código `NO_TENANT`.
- Las lecturas largas se piden por páginas (`limit`/`offset`,
  [`paged-fetch.ts`](../src/app/features/admin/logic/paged-fetch.ts)); el gateway no aplica rangos de fecha a todas
  las tablas.

### Cambio a `crud/v6`

Los servicios siguen armando la URL de `v5`. [`hotel-gateway.interceptor.ts`](../src/app/core/gateway/hotel-gateway.interceptor.ts) envía a `crud/v6`, con la empresa activa en
`x-tenant-id`, solo los modelos de `V6_HOTEL_MODELS` ([`hotel-gateway.ts`](../src/app/core/gateway/hotel-gateway.ts)). **Hoy la lista está vacía.** Orden y requisitos:
[`HOTEL_MODELS_RUNBOOK.md`](../../../../workflows/06-dynamic-crud-engine/v6/HOTEL_MODELS_RUNBOOK.md). Códigos propios de `v6`: `TENANT_FORBIDDEN` (HTTP 403, sin acceso activo a la
empresa; cierra la sesión igual que `ACCESS_REVOKED`), `REQUIRED_FIELD` (falta un dato obligatorio) y `UPSERT_ADMIN_ONLY` (HTTP 403).

## 2. Modelos

Un modelo solo responde si está en el nodo `Model Allowlist` de `v5`, en `crud_models` (con operaciones y roles
permitidos) **y** en la regla de Cloudflare de `crud/v5/`. Los tres deben coincidir.

| Modelo | Usado por | Notas |
|---|---|---|
| `hotel_rooms` | panel, reservas, calendario, indicadores | |
| `hotel_bookings` | panel, reservas, calendario, caja | `insert` funciona como upsert en `v5`. Estados y etapas: [reglas de negocio](REGLAS-DE-NEGOCIO.md), sección 1 |
| `hotel_guests` | huéspedes, check-in, reservas | datos personales |
| `hotel_room_inspections` | rondín | |
| `hotel_maintenance_tickets` | mantenimiento | resolver: solo ADMIN en la interfaz |
| `hotel_assets` | inventario | |
| `hotel_expenses` | caja y gastos | `insert` como upsert; con un `id` existente solo lo acepta de un rol que pueda hacer `update` |
| `hotel_capital` | caja y gastos | aportes y tanda |
| `hotel_booking_payments` | cobros, caja | H010; solo inserción. Con H018 (aplicada el 2026-12-26) acepta `reason` y `corrected_total`: ver 4.6 |
| `hotel_cash_movements` | caja, conciliación | H010; solo inserción. Con H018 (aplicada el 2026-12-26) acepta `reason` y `corrected_total`: ver 4.6 |
| `hotel_audit_log` | bitácora | H013; solo lectura, solo ADMIN |
| `hotel_period_closes` | cierres, calendario, bitácora | H014; cerrar y reabrir solo ADMIN (lo exige la base) |
| `hotel_cash_tracking` | conciliación | H015 |
| `hotel_payment_method_corrections` | conciliación | H015; solo inserción, con motivo |
| `hotel_expense_method_corrections` | caja y gastos | H016; solo inserción, con motivo |
| `hotel_shift_cuts` | corte de caja | H017 (aplicada el 2026-12-26); solo inserción: la base calcula los montos |
| `hotel_shift_open` | corte de caja | H017 (aplicada el 2026-12-26); solo lectura, un renglón con el turno abierto |
| `hotel_reviews` | no lo usa esta app (sitio público) | sin aislamiento por empresa, decisión pendiente |
| `users` | ninguna pantalla | bloqueado en `v5`; el personal usa `crud/v6`: `company_members` (lectura) y `access_add_user`, `access_update_member`, `access_set_active` (`call_sp`), con `x-tenant-id` |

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

Cuando PostgreSQL rechaza una operación, el nodo `Normalize Data` de `v5` responde HTTP 200 con `error: true`, un
`code` estable y un `message` corto en español; nunca devuelve el texto SQL ni nombres de restricciones. La app muestra
ese `message` (si es corto y no parece SQL) o un texto genérico de la pantalla. Fuente: el código del nodo en
`v5-crud.json` y los `RAISE EXCEPTION` de cada propuesta, revisados el 2026-12-19.

### 4.1 Del gateway

| Código | Cuándo | Qué hace la app |
|---|---|---|
| `ACCESS_REVOKED` (HTTP 403) | La persona ya no tiene acceso activo a la empresa; `v5` lo consulta en cada petición, con el rol vigente | Cierra la sesión y lo explica en la entrada (`access-revoked.interceptor.ts`) |
| `NO_TENANT` (HTTP 403) | El token no trae una empresa válida | Sin manejo propio |
| `MODEL_NOT_ALLOWED` (o 403 "Operación no permitida") | El modelo no está en la lista permitida de `v5` | La pantalla pasa a "aún no está habilitada en el servidor" (`report.service.ts`, `payment-ledger.service.ts`, `expense.service.ts`, `reconciliation.service.ts`, `audit-log.service.ts`, `period-close.service.ts`) |
| `MODEL_NOT_FOUND` | El modelo no existe en `crud_models` | Sin manejo propio |
| `ACTOR_INVALID` | La base no pudo identificar al usuario (H013) | Muestra "No se pudo identificar al usuario de esta operación. Vuelve a iniciar sesión." |
| `DB_ERROR` | Cualquier otro error de la base | Muestra "No se pudo guardar el cambio. Intenta de nuevo o contacta al administrador." |

### 4.2 Cierre de periodos (H014)

| Código | Mensaje del gateway |
|---|---|
| `PERIOD_CLOSED` (+ `closed_through`) | "El periodo hasta dd/mm/aaaa está cerrado. Reabre el mes para modificar." La app lo arma también en `gateway-error.ts` |
| `PERIOD_DATE_REQUIRED` | "Este registro necesita una fecha mientras haya un periodo cerrado." |
| `PERIOD_ADMIN_ONLY` | "Solo el administrador puede cerrar o reabrir periodos." (también en `period-close.ts`) |
| `PERIOD_ACTOR_REQUIRED`, `PERIOD_COMPANY_MISMATCH`, `PERIOD_NOTHING_CLOSED`, `PERIOD_NOT_BACKWARD`, `PERIOD_NOT_FORWARD`, `PERIOD_NOT_COMPLETED`, `PERIOD_NOT_MONTH_END` | "No se pudo completar la operación de periodos." La pantalla de cierres valida estos casos antes de enviar (`period-close.ts`) |

### 4.3 Conciliación (H015)

| Código | Mensaje del gateway |
|---|---|
| `OPENING_EXISTS` | "Esa cuenta ya tiene saldo inicial. Corrígelo con un ajuste." |
| `OPENING_DATE_MISMATCH` | "El saldo inicial debe tener la fecha de inicio del seguimiento." |
| `OPENING_NO_TRACKING` | "La empresa no tiene fecha de inicio de seguimiento." |
| `OPENING_ADMIN_ONLY` | "Solo el administrador puede registrar saldos iniciales." |
| `CORRECTION_ADMIN_ONLY` | "Solo el administrador puede corregir el método de pago." |
| `CORRECTION_NO_CHANGE` | "El cobro ya tiene ese método de pago." |
| `CORRECTION_PAYMENT_NOT_FOUND` | "No se encontró el cobro." |
| `OPENING_ACTOR_REQUIRED`, `OPENING_COMPANY_MISMATCH`, `CORRECTION_ACTOR_REQUIRED`, `CORRECTION_COMPANY_MISMATCH`, `TRACKING_LOCKED` | Sin mensaje propio: llegan como `DB_ERROR` (o `ACTOR_INVALID` si el texto menciona al actor) |

### 4.4 Corrección del método de un gasto (H016)

| Código | Mensaje del gateway |
|---|---|
| `EXPENSE_METHOD_USE_CORRECTION` | "El método de pago de un gasto solo se cambia con una corrección que explique el motivo." |
| `EXPENSE_METHOD_ADMIN_ONLY` | "Solo el administrador puede corregir el método de pago de un gasto." |
| `EXPENSE_METHOD_REASON_REQUIRED` | "El motivo es obligatorio (mínimo 5 caracteres)." |
| `EXPENSE_METHOD_INVALID` | "Elige un método de pago válido: Efectivo, Transferencia o Tarjeta Corp." |
| `EXPENSE_METHOD_INVALID_INPUT` | Igual que los dos anteriores, cuando lo rechaza una restricción de la tabla y no el trigger |
| `EXPENSE_METHOD_NO_CHANGE` | "El gasto ya tiene ese método de pago." |
| `EXPENSE_METHOD_NOT_FOUND` | "No se encontró el gasto." |
| `EXPENSE_METHOD_DELETED` | "No se puede corregir un gasto eliminado." |
| `EXPENSE_METHOD_NO_DATE` | "El gasto no tiene fecha y no se puede corregir." |
| `EXPENSE_METHOD_ACTOR_REQUIRED`, `EXPENSE_METHOD_COMPANY_MISMATCH` | Sin mensaje propio: llegan como `DB_ERROR` (o `ACTOR_INVALID` si el texto menciona al actor) |

### 4.5 Corte de caja (H017)

El cliente envía `counted_cash`, `withdrawn_cash`, `note` y lo que tenía en pantalla (`previous_id`, `expected_cash`); la base calcula lo demás.

| Código | Mensaje del gateway |
|---|---|
| `SHIFT_CHANGED` | "Hubo movimientos nuevos u otro corte mientras contabas. Revisa las cantidades y guarda de nuevo." |
| `SHIFT_NOTE_REQUIRED` | "Hay una diferencia: escribe una nota que la explique (mínimo 5 caracteres)." |
| `SHIFT_COUNT_INVALID` | "Escribe el efectivo contado (cero o más)." |
| `SHIFT_WITHDRAWN_INVALID` | "El efectivo retirado no puede ser mayor que el contado." |
| `SHIFT_ROLE_NOT_ALLOWED` | "Tu usuario no puede hacer cortes de caja." |
| `SHIFT_ACTOR_REQUIRED`, `SHIFT_COMPANY_MISMATCH` | Sin mensaje propio: llegan como `DB_ERROR` |

### 4.6 Corrección de pagos (H018)

`insert` en `hotel_booking_payments` con `booking_id`, `paid_at`, `method`, `reason` y `corrected_total` (lo cobrado de verdad, en total). No se envía `amount`: la base
lo calcula, revisa que sea ADMIN y actualiza `amount_paid` y `payment_status` de la reserva en la misma transacción. La respuesta trae `corrected_total`; si no, no se aplicó.
Los rechazos (`PAYFIX_*`) no tienen mensaje propio en el gateway y llegan como `DB_ERROR`, para no cambiar n8n: la pantalla revisa antes las mismas reglas
(`finance/logic/payment-correction.ts`). `PERIOD_CLOSED` conserva su mensaje.

Al agregar un código nuevo en una propuesta, agrégalo a `Normalize Data` y a estas tablas en el mismo PR.

## 5. Cómo se revisan los errores en la app

Revisado en el código el 2026-12-29. Las funciones están en [`gateway-error.ts`](../src/app/features/finance/logic/gateway-error.ts):

| Función | Para qué | Qué trata como error |
|---|---|---|
| `assertWritten(res, texto)` | Guardar | Respuesta vacía o `error: true` |
| `readRows(res, texto)` | Leer listas | Lo anterior, y una respuesta sin lista. Quita la fila marcador sin `id` |
| `throwIfGatewayError(res, texto)` | Casos en que un cuerpo vacío es válido | Solo `error: true` |
| `friendlyError(error, texto)` | Mostrar el mensaje | Usa el del gateway solo si es seguro |

- Las mutaciones de reservas, cobros, huéspedes, mantenimiento, limpieza, rondines, inventario, gastos, conciliación, cierres y cortes avisan si no se guardó.
- Las listas de mantenimiento, rondines, inventario, huéspedes, costos por habitación y tickets muestran el error con «Reintentar»; nunca aparecen vacías por una falla.
- `v5` responde `403 ACCESS_REVOKED` cuando se quitó el acceso: [`access-revoked.interceptor.ts`](../src/app/core/auth/access-revoked.interceptor.ts) cierra la
  sesión y la entrada explica el motivo.
- Un aviso del tipo «La reserva se guardó, pero…» significa que la primera parte sí quedó: no hay que repetir la operación.

## 6. Antes de agregar un modelo

1. Propuesta `H###` con su runbook (base de datos primero).
2. `crud_models` con operaciones y roles mínimos.
3. `Model Allowlist` y `TENANT_COLUMN` de `Build Query` en `v5-crud.json`, importados según el runbook del
   `CLAUDE.md` raíz.
4. Regla de Cloudflare de `crud/v5/`.
5. Frontend al final, con estado "no habilitada" mientras falte cualquiera de los pasos anteriores.
