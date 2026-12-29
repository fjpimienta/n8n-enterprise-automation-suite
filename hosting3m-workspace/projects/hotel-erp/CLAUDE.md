# CLAUDE.md — Hotel ERP (`hotel-erp`, antes `dashboard`)

## Alcance

Este archivo solo cubre lo propio de `hotel-erp`. Las reglas de la suite (seguridad en producción, aislamiento por
empresa, patrón Meta-CRUD, secretos, Conventional Commits en inglés) están en el `CLAUDE.md` raíz y aplican aquí.

Arquitectura: @ARCHITECTURE.md · Reglas de negocio: [docs/REGLAS-DE-NEGOCIO.md](docs/REGLAS-DE-NEGOCIO.md) · Pantallas y comandos: [README.md](README.md) · Contrato con el gateway:
[docs/contrato-backend.md](docs/contrato-backend.md) · Índice de documentos: [docs/README.md](docs/README.md).

**Idioma:** la documentación de este proyecto se escribe en español de México. Código, identificadores, comentarios
de código, mensajes de commit y descripciones de PR van en inglés (regla de la suite). Los registros históricos en
inglés (`docs/changes/`, runbooks `H###`) se quedan como están; los documentos vigentes ya están en español.

## Identidad

- Intranet del hotel: panel de habitaciones, reservas, check-in/out, cobros, limpieza, mantenimiento, huéspedes,
  inventario, corte de caja, caja y gastos, indicadores, conciliación, cierre de periodos y bitácora.
- Angular 21 standalone con signals; el estado derivado usa `computed()`.
- Backend: gateway `v5/CRUD` de n8n; Personal ya usa `v6/CRUD`. Migración del resto pendiente (deuda de la suite).
- **Producción:** `hotelerp.hosting3m.com`, compilado con `production-next` (interfaz next; confirmado por el dueño
  2026-12-18). Se despliega desde `main` con la tarea del servidor de `docs/ops/panel_autodeploy/`: todo merge a `main` llega a producción.
- **Usuarios reales (2026-12-18):** un ADMIN (el dueño) y una cuenta de recepción. No escribir correos ni nombres
  de usuarios en el repo.
- **Renombre `dashboard` → `hotel-erp` (2026-12):** cambió la carpeta, el proyecto Angular, `dist/hotel-erp/` y los
  alias `@hotel-erp-*`. **No** cambiaron, a propósito: `system_id` de los environments, las rutas `/dashboard/...`, la
  carpeta `features/dashboard/` y `DashboardComponent`. No renombrarlos sin un cambio aparte y verificado.

## Reglas de este proyecto

- **Zona horaria.** El hotel opera en UTC-6. Nunca uses `toISOString()` para obtener un día: después de las 18:00
  devuelve el día siguiente (bug real, v0.11.0). Para el día de hoy usa `todayInMexico()`
  ([cash-ledger.ts](src/app/features/finance/logic/cash-ledger.ts)) o `toLocalDateString()`
  ([data-utils.service.ts](src/app/shared/services/data-utils.service.ts)).
  - El día de un `check_in` o `check_out` guardado se obtiene con `bookingDay()`, nunca cortando el texto: después de las 18:00 el
    texto trae el día siguiente.
  - Deuda conocida (#1039): `toISOString()` se sigue usando para timestamps completos (`check_in`/`check_out`,
    `created_at`) en `booking.service.ts`, `maintenance.service.ts`, `dashboard.component.ts` y
    `maintenance-monitor-modal.component.ts`. La política de zona para timestamps guardados no está decidida.
- **Errores silenciosos del gateway.** `v5` responde HTTP 200 con `error: true`. Toda mutación nueva debe revisar
  el cuerpo y mostrar el error al usuario. `BookingService` ya lanza excepción en todas sus mutaciones, también con una respuesta vacía (`assertWritten`); usa
  [`gateway-error.ts`](src/app/features/finance/logic/gateway-error.ts) para traducir códigos (`PERIOD_CLOSED`, etc.).
  Para guardar usa `assertWritten`; para leer listas, `readRows`. Códigos y detalles: [docs/contrato-backend.md](docs/contrato-backend.md),
  secciones 4 y 5.
- **`data: [{}]` y números como texto:** filtra filas sin `id` antes de contar y convierte números explícitamente.
- **Pantalla "no habilitada".** Las pantallas que dependen de una propuesta `H###` (conciliación, cierres, bitácora)
  deben mostrar "aún no está habilitada en el servidor" cuando el modelo no se sirve, nunca fallar ni mostrar datos
  parciales. Si una respuesta mezcla empresas, no mostrar nada.
- **Cierre de periodo.** Cobros, movimientos de caja y gastos con fecha dentro de un mes cerrado los rechaza la base
  (H014). No intentes evitarlo desde el cliente; muestra el mensaje y pide reabrir el mes.
- **Permisos de la interfaz next:** solo en [`next/logic/permissions.ts`](src/app/next/logic/permissions.ts) y
  [`next/logic/nav.ts`](src/app/next/logic/nav.ts). Son ayudas de interfaz, no seguridad.
- **Etapa de una reserva:** usa `reservationStage()` para mostrarla y `statusForPayment()` para guardarla. Una prerreserva se guarda como `confirmed`;
  con `pending`, la página web vuelve a vender la habitación (bug real, #1597).
- **Notas con significado:** `Web Lead:`, `[Unificado con #N ...]` y `[No llegó: ...]` en `notes` son la única marca de esos casos. No las borres ni las reescribas.
- **Impuestos (IVA/ISH) en reservas:** no tocar antes de enero de 2027 (decisión del dueño).
- **Reglas en `logic/`.** Toda regla de negocio nueva va como función pura en `features/<área>/logic/` o
  `next/logic/`, con su `*.spec.ts`.
- **Interfaz next vs clásica.** Cambios para producción van en la variante next (`production-next`). La clásica
  (`production`) se conserva como rollback; no le agregues funciones nuevas salvo que se pida.
- **Cambios de base de datos.** Nunca SQL suelto: cada cambio es una propuesta `database/proposals/H###_*.sql` con
  dry run por defecto, `_tests.sql` (solo en contenedor desechable), `_rollback.sql`, `_state_check.sql` y
  `_RUNBOOK.md`. El runbook abre con el recuadro ⛔ del `CLAUDE.md` raíz. Todo modelo nuevo se agrega al
  `Model Allowlist` de `v5` y a la regla de Cloudflare de `crud/v5/`.
- **Repo público.** Sin saldos, montos reales, nombres de clientes, correos de usuarios ni datos del servidor. Usa
  marcadores (`<BANK_BALANCE>`) o cifras inventadas marcadas como ejemplo.

## Errores ya cometidos (no repetir)

- **ID en la raíz del payload (v0.11.0):** el `id` de un `UPDATE` va en la raíz del cuerpo. Anidado provocó HTTP 500
  que el navegador mostró como error de CORS.
- **Walk-in vs reserva futura (v0.11.0):** registrar un walk-in hoy no debe sobrescribir el `id` de una reserva
  futura de la misma habitación (`room-detail-modal`).
- **Environment de CI (2026-11-28):** `environment.ts` está en `.gitignore`; todo workflow que compile la app debe
  crearlo antes (la primera publicación del demo falló por eso).

## Deuda conocida

- **Personal (`/dashboard/personal`)** usa `crud/v6` (única pantalla del hotel que lo hace) con los modelos `company_members` y
  `access_*` de la migración 073 de agro-erp: `MemberService` y `logic/member-access.ts`. Nunca escribir en `users` ni en
  `user_companies`. La URL de `v6` se deriva de `apiUrl_crud`
  cambiando la versión **y el id del webhook** (cada workflow de n8n tiene el suyo: `/webhook/<id>/crud/v6`). El resto de las pantallas sigue en `v5` (deuda de la suite).
- **Escrituras:** toda escritura nueva pasa por `assertWritten` (`finance/logic/gateway-error.ts`): rechaza `error: true` y también la
  respuesta vacía, que es como contesta una ejecución fallida de n8n. Las lecturas de mantenimiento, inspecciones e inventario
  usan `readRows` y muestran el error con «Reintentar».
- CI corre `ng test hotel-erp` y compila `production-next` desde 2026-12.
- **Comentario desactualizado** en `ui-variant/ui-variant.ts`: dice que solo `demo` reemplaza el archivo; también lo
  hace `production-next`.
- **Insert como upsert en `v5`:** el export del repositorio ya lo impide para gastos: quien no puede hacer `update` no puede insertar con un `id` existente
  (`UPSERT_REQUIRES_UPDATE_ROLE` en `Build Query`). Los demás modelos conservan el upsert dentro de su empresa.
- **Cobros simultáneos:** el saldo se vuelve a leer antes de guardar, pero la operación no es atómica en el servidor.

## Comandos

Desde `hosting3m-workspace/`:

- Instalar: `npm ci`
- Librerías (antes de compilar o probar): `npx ng build ui-pdf-export && npx ng build ui-chat`
- Pruebas: `npx ng test hotel-erp --watch=false` (Vitest; 100 archivos, 1143 pruebas en CI el 2026-12-29)
- Desarrollo sin backend: `npx ng serve hotel-erp --configuration=demo`
- Producción: `npx ng build hotel-erp --configuration=production-next`

## Estilo de código

- Totales y saldos con `computed()`, nunca en plantillas.
- El panel de habitaciones carga primero; reservas, huéspedes y usuarios se cargan después.
- Los modales polimórficos (por ejemplo `AssetFormModal`, bodega vs habitación) no se separan en componentes.
