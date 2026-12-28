# Hotel ERP (AdminHotel)

Intranet administrativa del hotel: panel de habitaciones, reservas, check-in y check-out, cobros, limpieza,
mantenimiento, huéspedes, inventario, caja y gastos, indicadores, conciliación, cierre de periodos y bitácora.
Aplicación Angular 21 del monorepo Hosting3M Automation Suite que trabaja contra el gateway Meta-CRUD `v5/CRUD` de n8n.

- **Para quién:** un hotel pequeño o mediano que opera con un administrador y personal de recepción.
- **Sitio de producción:** `hotelerp.hosting3m.com`, compilado con la configuración `production-next` (interfaz nueva).
- **Demo pública:** compilación `demo`, con datos ficticios y sin conexión a servicios reales
  ([docs/deploy/hotel-demo-publish.md](docs/deploy/hotel-demo-publish.md)).
- **Versión documentada:** ver [CHANGELOG.md](CHANGELOG.md).

> Documentación del proyecto: [índice de `docs/`](docs/README.md) · [Guía de operación diaria](docs/GUIA-OPERACION.md) ·
> [Arquitectura](ARCHITECTURE.md) · [Contrato con el backend](docs/contrato-backend.md) ·
> [Propuestas de base de datos](database/proposals/README.md) · [Reglas para el asistente](CLAUDE.md)

## Pantallas

Rutas registradas en [`src/app/app.routes.ts`](src/app/app.routes.ts). Todas exigen sesión (`authGuard`); la columna
"Rol" indica las que además exigen `roleGuard(['ADMIN'])`. El guard corre en el navegador; la autorización real la
aplica el gateway y la base de datos.

| Ruta | Pantalla | Rol | Qué hace |
|---|---|---|---|
| `/dashboard` | Panel de operación | Todos | Tarjetas de indicadores que filtran las habitaciones, panel "Para hoy" y acciones rápidas (check-in, check-out, marcar limpia, reportar falla). |
| `/dashboard/limpieza` | Limpieza | Todos | Prioridades de limpieza por habitación y "Finalizar limpieza". Solo interfaz next. |
| `/dashboard/mantenimiento` | Mantenimiento | Todos | En next: fallas abiertas por prioridad y antigüedad; "Resolver falla" solo ADMIN. En clásica: monitor de tickets. |
| `/dashboard/reservas` | Reservas | Todos | Alta y edición de reservas, abono grupal y PDF de cotización o comprobante. |
| `/dashboard/calendario` | Calendario | Todos | Línea de tiempo por habitación; mover reservas pendientes o confirmadas. |
| `/dashboard/disponibilidad` | Disponibilidad | Todos | Habitaciones libres entre dos fechas, por tipo y con el total; «Reservar» abre el formulario lleno. Solo interfaz next. |
| `/dashboard/resumen` | Resumen del día | ADMIN | Ocupación, cobros, gastos, llegadas, salidas y saldos de hoy o ayer, con el texto listo para WhatsApp. Solo lectura, solo interfaz next. |
| `/dashboard/captura-atrasada` | Captura atrasada | ADMIN | Registra estancias, salidas y cobros de días sin captura, con la fecha real. |
| `/dashboard/huespedes` | Huéspedes | Todos | Búsqueda, filtros, grupos, historial por huésped y «Nueva reserva». ADMIN: unificar registros repetidos. |
| `/dashboard/personal` | Personal | ADMIN | Alta de empleados, rol, contraseña y acceso. Usa `crud/v6` (`company_members` y `access_*`). |
| `/dashboard/inventario` | Inventario | ADMIN | Activos por habitación o bodega (categoría, estado, costo, fecha de compra). |
| `/dashboard/finanzas` | Caja y gastos | ADMIN | Ingresos, gastos y saldos por periodo; saldos de banco y efectivo; "Registrar depósito / retiro"; PDF. |
| `/dashboard/indicadores` | Indicadores hoteleros | ADMIN | Ocupación, ADR y RevPAR ([docs/HOTEL-KPIS.md](docs/HOTEL-KPIS.md)). Solo lectura. |
| `/dashboard/conciliacion` | Conciliación | ADMIN | Saldos iniciales, depósitos y retiros, y corrección del método de pago con motivo. |
| `/dashboard/cierres` | Cierre de periodos | ADMIN | Cerrar un mes terminado o reabrirlo con motivo. |
| `/dashboard/bitacora` | Bitácora | ADMIN | Quién cambió qué y cuándo en cobros, caja, gastos y pagos de reservas. Solo lectura. |
| `/login`, `/unauthorized` | Acceso | — | Inicio de sesión y aviso de acceso denegado. |

Conciliación, Cierre de periodos y Bitácora dependen de tablas creadas por las propuestas H010 a H016 (todas
aplicadas en producción, verificado el 2026-12-18); el corte de caja, de H017, y «Corregir pago», de H018 (aplicadas el 2026-12-26). Si la tabla no existe o el gateway no la sirve, la pantalla muestra
"aún no está habilitada en el servidor" en lugar de fallar. Estado de cada propuesta:
[database/proposals/README.md](database/proposals/README.md).

## Interfaz clásica y nueva ("next")

El archivo [`src/app/ui-variant/ui-variant.ts`](src/app/ui-variant/ui-variant.ts) se sustituye al compilar
(`fileReplacements` en `angular.json`) para elegir la interfaz. No hay interruptor en tiempo de ejecución.

| Configuración | Interfaz | Entorno | Uso |
|---|---|---|---|
| `production` | clásica | `environment.ts` del despliegue | Interfaz anterior (respaldo y rollback). |
| `production-next` | next | `environment.ts` del despliegue | **Producción actual** ([docs/deploy/production-next.md](docs/deploy/production-next.md)). |
| `demo` | next | `environment.demo.ts` (marcadores) | Demo pública con datos ficticios en memoria. |
| `local` / `development` | clásica | `environment.local.ts` / `environment.ts` | Desarrollo. |

## Cómo correrlo

Desde `hosting3m-workspace/`:

```bash
npm ci
npx ng build ui-pdf-export
npx ng build ui-chat
npx ng serve hotel-erp --configuration=demo     # interfaz next con datos ficticios, sin backend
npx ng test hotel-erp --watch=false             # pruebas unitarias (Vitest)
npx ng build hotel-erp --configuration=production-next
```

- `environment.ts` está en `.gitignore`. Para compilar `production` o `production-next` en local, copia
  [`environment.example.ts`](src/environments/environment.example.ts) a `environment.ts` y reemplaza los marcadores
  ([docs/deploy/environment.md](docs/deploy/environment.md)).
- ⚠️ Si `environment.ts` apunta al gateway de producción, `ng serve` lee y escribe datos reales. Para revisar la
  interfaz usa la configuración `demo`.
- Parámetros del demo: `?demo=empty` (colecciones vacías), `?demo=error` (lecturas con error) y `?demo=writeerror`
  (toda escritura falla).

## Integraciones

| Integración | Estado | Dónde |
|---|---|---|
| n8n `v5/CRUD` (datos) | Activa | `apiUrl_crud`; ver [contrato con el backend](docs/contrato-backend.md) |
| n8n `v3` (token) vía `core-auth` | Activa | `apiUrl_token`; login, empresa activa, guards e interceptor |
| Chat de IA (`ui-chat`) | Activa, sin adjuntos | `apiUrl_ai`; se oculta con `chatEnabled: false` |
| PDF (`ui-pdf-export`) | Activa | Cotización y comprobante (IVA 16 %, ISH 2 % si requiere factura) y reporte de caja |
| PWA | Activa | [`public/manifest.webmanifest`](public/manifest.webmanifest), [`public/sw.js`](public/sw.js); sin datos sin conexión |
| Pasarela de pago, CFDI/SAT, OTAs, WhatsApp | No existen en esta app | Los pagos se registran a mano con su método |

## Limitaciones conocidas

Revisado contra el código el 2026-12-18.

1. **CI del hotel (resuelto, 2026-12).** `.github/workflows/ci.yml` corre las pruebas de `hotel-erp` y compila `production-next`,
   la configuración de producción.
2. **Quitar el acceso no cierra una sesión abierta:** `v5` confía en el token, que dura hasta 8 horas.
3. **Aislamiento por empresa en la aplicación, no en PostgreSQL:** el gateway `v5` toma la empresa del token y
   rechaza con `403 NO_TENANT`; no hay RLS y `n8n_user` es superusuario. Detalle en
   [docs/contrato-backend.md](docs/contrato-backend.md).
4. **Fechas:** las claves de día usan hora local (`toLocalDateString()`), pero algunos timestamps siguen usando
   `toISOString()` (UTC). Lista exacta en [CLAUDE.md](CLAUDE.md#reglas-de-este-proyecto).
5. **Algunas escrituras pueden perderse en silencio:** el gateway responde HTTP 200 con `error: true`. Reservas,
   cobros, caja, conciliación y cierres lo detectan y lo muestran; reportar falla, terminar mantenimiento, rondín e
   inventario todavía no ([docs/contrato-backend.md](docs/contrato-backend.md), sección 5).
6. **Sin funciones sin conexión:** el service worker guarda estáticos, no datos.

## Licencia y autoría

n8n Sustainable Use License. Francisco Jesus Pérez Pimienta, Hosting3M Automation Suite.
