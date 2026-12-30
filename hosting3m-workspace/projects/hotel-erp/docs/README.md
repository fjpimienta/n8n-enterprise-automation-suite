# Documentación del Hotel ERP

Mapa de todos los documentos del proyecto. Los **vigentes** describen el estado actual y se actualizan con cada
cambio y están en español. Los **históricos** registran una decisión o un cambio en su fecha y no se reescriben; están
en inglés porque se escribieron antes de pasar la documentación a español (2026-12-18).

## Vigentes

| Documento | Para quién | Contenido |
|---|---|---|
| [HANDOFF.md](HANDOFF.md) y [STARTER_PROMPT.md](STARTER_PROMPT.md) | Nuevo responsable | Guía de traspaso: lectura, accesos, primer día, pendientes; prompt de arranque para un asistente |
| [README del proyecto](../README.md) | Todos | Qué es, pantallas, configuraciones, cómo correrlo, limitaciones |
| [GUIA-OPERACION.md](GUIA-OPERACION.md) | Administrador y recepción | Uso diario: panel, reservas, check-in/out, cobros, limpieza, mantenimiento, gastos, fin de mes |
| [REGLAS-DE-NEGOCIO.md](REGLAS-DE-NEGOCIO.md) | Administrador y desarrollo | Qué decide el sistema y por qué: etapas de una reserva, cobros, corte, no llegadas, permisos y decisiones pendientes |
| [ARCHITECTURE.md](../ARCHITECTURE.md) | Desarrollo | Carpetas, interfaz clásica y next, rutas y permisos, tablas por pantalla |
| [contrato-backend.md](contrato-backend.md) | Desarrollo | Modelos de `v5/CRUD`, formato de respuestas, todos los códigos de error y cómo los revisa la app |
| [CLAUDE.md](../CLAUDE.md) | Asistente y desarrollo | Reglas del proyecto, errores ya cometidos, deuda, comandos |
| [CHANGELOG.md](../CHANGELOG.md) | Todos | Cambios por versión |
| [HOTEL-KPIS.md](HOTEL-KPIS.md) | Administrador y desarrollo | Definición de ocupación, ADR y RevPAR |
| [cash-ledger-opening-position.md](cash-ledger-opening-position.md) | Administrador | Cómo se llegó a los saldos de banco y efectivo y sus límites (cifras fuera del repo) |
| [deploy/produccion.md](deploy/produccion.md) | Dueño | Despliegue a producción, verificación y rollback |
| [deploy/production-next.md](deploy/production-next.md) | Desarrollo | Diferencias entre `production` y `production-next` |
| [deploy/environment.md](deploy/environment.md) | Dueño y desarrollo | Claves de `environment.ts` |
| [deploy/hotel-demo-publish.md](deploy/hotel-demo-publish.md) | Dueño | Publicación de la demo |
| [Propuestas de base de datos](../database/proposals/README.md) | Dueño y desarrollo | H001 a H018: qué hace cada una y si está aplicada |

## Históricos: registros de cambios (`changes/`)

| Fecha | Registro |
|---|---|
| 2026-11-27 | [MVP visual de la interfaz next (demo)](changes/2026-11-27_dashboard-erp-mvp-ui.md) |
| 2026-11-27 | [Tablero de limpieza (demo)](changes/2026-11-27_dashboard-housekeeping.md) |
| 2026-11-28 | [Bases: análisis de preparación y configuración local](changes/2026-11-28_dashboard-foundations.md) |
| 2026-11-28 | [Empresa de pruebas del hotel (H001)](changes/2026-11-28_dashboard-hotel-test-tenant.md) |
| 2026-11-28 | [Tablero de mantenimiento (demo)](changes/2026-11-28_dashboard-maintenance.md) |
| 2026-11-28 | [Reglas de operación en la interfaz next](changes/2026-11-28_dashboard-operating-rules.md) |
| 2026-11-28 | [Endurecimiento del CI de la demo](changes/2026-11-28_hotel-demo-ci-hardening.md) |
| 2026-11-28 | [Publicación de la demo como artefacto](changes/2026-11-28_hotel-demo-publish.md) |
| 2026-11-28 | [Restricciones de `id_company`, lote 1 (H002)](changes/2026-11-28_id-company-constraints-batch1.md) |
| 2026-11-29 | [Export saneado de `v5/Clean Prereservas`](changes/2026-11-29_export-v5-clean-prereservas.md) |
| 2026-11-29 | [Limpieza de filas de prueba del dueño (H007)](changes/2026-11-29_h007-owner-test-rows.md) |
| 2026-11-29 | [Plan del lote 3 de endurecimiento por empresa](changes/2026-11-29_hardening-batch3-plan.md) |
| 2026-11-29 | [Preparación del lote 2 (H003)](changes/2026-11-29_id-company-batch2-prep.md) |
| 2026-11-29 | [Preparación de H004](changes/2026-11-29_id-company-h004-prep.md) |
| 2026-11-29 | [Preparación de H005](changes/2026-11-29_id-company-h005-prep.md) |
| 2026-11-29 | [Plan para retirar los motores CRUD antiguos](changes/2026-11-29_legacy-crud-retirement-plan.md) |
| 2026-11-29 | [Ingesta de noticias con rol mínimo (H006)](changes/2026-11-29_news-ingest-prep.md) |
| 2026-12-08 | [Iconos y metadatos de la PWA](changes/2026-12-08_pwa-icon-refresh.md) |
| 2026-12-08 | [`user_companies` con `ON DELETE RESTRICT` (H009)](changes/2026-12-08_user-companies-restrict-h009.md) |
| 2026-12-11 | [Caja y gastos, fase 1: saldos acumulados](changes/2026-12-11_cash-bank-balance-phase1.md) |
| 2026-12-11 | [Libro de banco y efectivo, fase 2 (H010–H012)](changes/2026-12-11_cash-ledger-phase2.md) |
| 2026-12-12 | [Conciliación banco y efectivo (H015)](changes/2026-12-12_bank-cash-reconciliation.md) |
| 2026-12-13 | [Motivo obligatorio al corregir el método de un gasto (H016)](changes/2026-12-13_expense-method-correction.md) |
| 2026-12-27 | [Operación del hotel: reservas, huéspedes, personal, corte y correcciones](changes/2026-12-27_hotel-operation-release.md) |
| 2026-12-29 | [El saldo inicial reemplaza lo acumulado en Caja y gastos](changes/2026-12-29_opening-balance-anchor.md) |

## Reglas para documentar

- Español de México en documentos; código, commits y descripciones de PR en inglés.
- Repo público: sin saldos ni montos reales, nombres de clientes, correos de usuarios ni datos del servidor.
- Distingue lo que se leyó en el código de lo que se infiere, y marca lo no comprobado con `TODO(verify)`.
- Un cambio de pantalla actualiza README y la guía de operación en el mismo PR; una regla nueva o distinta, también
  [REGLAS-DE-NEGOCIO.md](REGLAS-DE-NEGOCIO.md). Un cambio importante agrega un
  registro en `changes/` con el formato `AAAA-MM-DD_tema.md` y una línea en esta tabla.
