# Arquitectura del Hotel ERP

Revisado contra el código el 2026-12-29. Qué hace cada pantalla: [README.md](README.md). Reglas de trabajo:
[CLAUDE.md](CLAUDE.md). Contrato con el gateway: [docs/contrato-backend.md](docs/contrato-backend.md).

**Stack:** Angular 21 (componentes standalone y signals) · librerías `core-auth`, `ui-chat`, `ui-pdf-export` ·
webhooks de n8n (`v3` token, chat, `v5` CRUD y `v6` CRUD solo en Personal) · PostgreSQL detrás de n8n. Estilos: Tabler UI desde CDN en la
interfaz clásica; tema propio `theme-hotel` con fuentes locales en la interfaz next.

## 1. Estructura de carpetas

```text
src/app/
├── app.routes.ts          # rutas; las pantallas se importan directo (sin lazy loading)
├── app.config.ts          # router, interceptores, configuración de core-auth, ui-chat y ui-pdf-export
├── brand/                 # nombre, logo y dirección del hotel (brand.demo.ts en la demo)
├── core/                  # auth (incluye access-revoked.interceptor), interfaces, modelos, servicios base y formato es-MX
├── ui-variant/            # punto de cambio entre interfaz clásica y next (ver sección 2)
├── next/                  # interfaz next: login, shell, panel, limpieza, mantenimiento, disponibilidad, resumen y componentes ui/
│   └── logic/             # reglas puras (permisos, menú, acciones por habitación, indicadores, limpieza)
├── demo/                  # interceptor y datos ficticios, solo en la configuración demo
├── features/
│   ├── admin/             # login clásico, huéspedes, personal, inventario de activos
│   ├── booking/           # reservas, check-in/out, cobros, cargos extra, rondín, detalle de habitación, captura atrasada
│   ├── calendar/          # línea de tiempo y mover reservas
│   ├── dashboard/         # panel clásico, tickets de mantenimiento, HotelService
│   ├── finance/           # caja y gastos, indicadores, libro de banco y efectivo
│   ├── bank-reconciliation/ # saldos iniciales, depósitos/retiros, corrección de método de pago
│   ├── period-close/      # cierre y reapertura de meses
│   ├── shift-cut/         # corte de caja por turno
│   └── audit/             # bitácora (solo lectura)
└── shared/                # layout clásico, iconos, loaders, utilidades de fechas y datos
```

Cada feature separa `components/`, `services/` (llamadas al gateway) y `logic/` (funciones puras con su
`*.spec.ts`). Las reglas de negocio nuevas van en `logic/` para poder probarlas sin Angular.

## 2. Interfaz clásica y next (`ui-variant`)

`app.routes.ts` importa `LoginPageComponent`, `HomePageComponent`, `ShellLayoutComponent` y `uiChildRoutes` desde
`ui-variant/ui-variant.ts`. Cada configuración de `angular.json` reemplaza ese archivo al compilar:

| Archivo | Configuración | Qué aporta |
|---|---|---|
| `ui-variant.ts` | `production`, `local`, `development` (sin reemplazo) | Login, panel y layout clásicos; sin rutas extra |
| `ui-variant.next.ts` | `production-next` | Login, shell y panel next; rutas `limpieza`, `mantenimiento`, `disponibilidad` y `resumen` next; clase `theme-hotel` |
| `ui-variant.next.demo.ts` | `demo` | Lo anterior más el interceptor de datos ficticios |

Las rutas de `uiChildRoutes` van antes que las clásicas, así que en next `mantenimiento` usa la pantalla nueva.
El resto de las pantallas (reservas, calendario, finanzas, etc.) es el mismo componente en las dos interfaces.

## 3. Rutas y permisos

| Ruta | Componente | Guard |
|---|---|---|
| `/login` | variante | — |
| `/dashboard` | `HomePageComponent` (variante) | `authGuard` en el padre |
| `/dashboard/limpieza` | `HousekeepingNextComponent` | solo next |
| `/dashboard/mantenimiento` | `MaintenanceNextComponent` (next) o `MaintenanceMonitorModalComponent` (clásica) | — |
| `/dashboard/reservas` | `ReservationManagerComponent` | — |
| `/dashboard/calendario` | `CalendarComponent` | — |
| `/dashboard/disponibilidad` | `AvailabilityNextComponent` | solo next |
| `/dashboard/resumen` | `DailySummaryNextComponent` | solo next; `roleGuard(['ADMIN'])` |
| `/dashboard/corte` | `ShiftCutComponent` | — |
| `/dashboard/captura-atrasada` | `BackfillCaptureComponent` | `roleGuard(['ADMIN'])` |
| `/dashboard/huespedes` | `GuestListComponent` | — |
| `/dashboard/personal` | `UserListComponent` | `roleGuard(['ADMIN'])` |
| `/dashboard/inventario` | `InventoryManagerComponent` | `roleGuard(['ADMIN'])` |
| `/dashboard/finanzas` | `DailyReportModalComponent` | `roleGuard(['ADMIN'])` |
| `/dashboard/indicadores` | `HotelKpisComponent` | `roleGuard(['ADMIN'])` |
| `/dashboard/conciliacion` | `BankReconciliationComponent` | `roleGuard(['ADMIN'])` |
| `/dashboard/cierres` | `PeriodCloseComponent` | `roleGuard(['ADMIN'])` |
| `/dashboard/bitacora` | `AuditLogComponent` | `roleGuard(['ADMIN'])` |
| `/unauthorized` | `UnauthorizedComponent` | — |

`''` redirige a `/dashboard`; cualquier otra ruta, a `/login`.

Dentro de la interfaz next, [`next/logic/permissions.ts`](src/app/next/logic/permissions.ts) define qué acciones
tiene cada rol: ADMIN todas; EDITOR solo marcar limpia, agregar cargo extra y editar reservas vigentes. Resolver
fallas, ver costo de reparación, salir con adeudo, editar reservas pasadas, capturar con fecha anterior, unificar huéspedes y corregir pagos son solo ADMIN. El menú
([`next/logic/nav.ts`](src/app/next/logic/nav.ts)) oculta las pantallas ADMIN a los demás roles.

Estos controles corren en el navegador. La autorización que cuenta es la del gateway (rol del token y
`crud_models`) y la de la base (por ejemplo, el cierre de periodo solo acepta ADMIN).

## 4. Datos y backend

```mermaid
graph LR
    App["Hotel ERP (navegador)"]
    Auth["core-auth: login, empresa activa, guards, interceptor"]
    Chat["ui-chat"]
    PDF["ui-pdf-export (PDF en el navegador)"]
    N8N["n8n: v3 token, chat, v5 CRUD, v6 CRUD (Personal)"]
    PG[("PostgreSQL")]
    App --> Auth -->|apiUrl_token| N8N
    App -->|apiUrl_crud| N8N
    Chat -->|apiUrl_ai| N8N
    N8N --> PG
    App --> PDF
```

- El navegador nunca habla con PostgreSQL; todo pasa por `v5/CRUD`, salvo Personal, que usa `v6/CRUD`. El paso de cada
  modelo a `v6` se controla en `core/gateway/hotel-gateway.ts` (lista vacía por ahora).
- `v5` consulta en cada petición si la persona sigue activa y con qué rol. Si no, responde `403 ACCESS_REVOKED` y
  [`access-revoked.interceptor.ts`](src/app/core/auth/access-revoked.interceptor.ts) cierra la sesión.
- El interceptor de `core-auth` agrega el token solo a orígenes listados en `AUTH_ENV_CONFIG`.
- `v5/CRUD` toma la empresa del token verificado, rechaza sin empresa (`403 NO_TENANT`), reemplaza el
  `id_company` que mande el cliente y deniega tablas sin mapeo de empresa. El `id_company` que la app envía no es un
  control de seguridad. No hay RLS y `n8n_user` es superusuario.
- `apiUrl_upload` existe en la configuración de `core-auth`, pero esta app no sube archivos.

| Área | Servicios | Tablas |
|---|---|---|
| Panel y habitaciones | `BookingService`, `HotelService` | `hotel_rooms`, `hotel_bookings`, `hotel_room_inspections` |
| Reservas y cobros | `BookingService`, `PaymentLedgerService` | `hotel_bookings`, `hotel_guests`, `hotel_booking_payments` |
| Mantenimiento | `MaintenanceService`, `TicketResolutionService` | `hotel_maintenance_tickets` |
| Calendario | `CalendarService`, `PeriodCloseService` | `hotel_rooms`, `hotel_bookings`, `hotel_period_closes` |
| Huéspedes | `AdminService` | `hotel_guests` |
| Personal | `MemberService` (`crud/v6`) | `company_members`, `access_add_user`, `access_update_member`, `access_set_active` |
| Inventario | `AssetService` | `hotel_assets` |
| Caja y gastos | `ExpenseService`, `ReportService`, `PaymentLedgerService` | `hotel_expenses`, `hotel_capital`, `hotel_cash_movements`, `hotel_booking_payments`, `hotel_expense_method_corrections` |
| Corregir pago | `PaymentCorrectionService` | `hotel_booking_payments` (columnas de H018), `hotel_bookings` |
| Corte de caja | `ShiftCutService` | `hotel_shift_cuts`, `hotel_shift_open` (vista, solo lectura) |
| Conciliación | `ReconciliationService` | `hotel_cash_tracking`, `hotel_cash_movements`, `hotel_payment_method_corrections` |
| Cierres | `PeriodCloseService` | `hotel_period_closes` |
| Bitácora | `AuditLogService` | `hotel_audit_log` (solo lectura) |

Los datos ficticios del demo están en `src/app/demo/`; la configuración `demo` también reemplaza `brand.ts` y
`pdf-closing-message.ts`.

Las tablas de caja, conciliación, cierres y bitácora vienen de las propuestas H010 a H018
([database/proposals/README.md](database/proposals/README.md)). Si el gateway responde que el modelo no está
permitido, la pantalla muestra "aún no está habilitada en el servidor".

## 5. Errores del gateway

- `v5` responde HTTP 200 con `error: true` cuando falla PostgreSQL. `BookingService` lanza excepción en todas sus
  mutaciones; [`finance/logic/gateway-error.ts`](src/app/features/finance/logic/gateway-error.ts) da las tres funciones que usan los servicios
  (`assertWritten` para guardar, `readRows` para listas, `throwIfGatewayError`) y traduce los códigos
  conocidos (por ejemplo `PERIOD_CLOSED` → "El periodo hasta dd/mm/aaaa está cerrado…").
- Las colecciones vacías llegan como `data: [{}]` y los números como texto: filtrar por `id` y convertir siempre.
- Lista de códigos: [docs/contrato-backend.md](docs/contrato-backend.md).

## 6. Compilación y despliegue

- Configuraciones: `production`, `production-next` (producción actual), `demo`, `local`, `development`.
- `environment.ts` no está en git; lo escribe el despliegue ([docs/deploy/environment.md](docs/deploy/environment.md)).
- Producción: [docs/deploy/produccion.md](docs/deploy/produccion.md). Demo:
  [docs/deploy/hotel-demo-publish.md](docs/deploy/hotel-demo-publish.md).

## Autoría

Francisco Jesus Pérez Pimienta, Hosting3M Automation Suite.
