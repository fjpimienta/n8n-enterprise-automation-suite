# Documentación de Agro ERP

Mapa de todos los documentos del proyecto. **Todo trabajo empieza aquí:** busca tu tarea en la primera tabla, lee esos documentos y
compáralos con el código antes de proponer o cambiar algo. Si no coinciden, dilo y corrige el documento en el mismo PR.

## Qué leer según la tarea

Siempre primero: [`CLAUDE.md` raíz](../../../../CLAUDE.md), [`CLAUDE.md` del proyecto](../CLAUDE.md) y
[`REGLAS-DE-NEGOCIO.md`](REGLAS-DE-NEGOCIO.md).

| Voy a tocar… | Lee además |
|---|---|
| Una pantalla de ganadería | [README](../README.md) (rutas y empresa activa), `CLAUDE.md` reglas 12, 14 y 22, [manual de usuario](MANUAL_USUARIO.md) |
| Una pantalla de palma | `CLAUDE.md` reglas 18 y 19, [ARCHITECTURE.md](ARCHITECTURE.md) secciones 9, 10, 12 y 13, [manual de palma](MANUAL_USUARIO_PALMA.md) |
| Venta, baja o autorizaciones | `CLAUDE.md` reglas 3, 10 y 16 y la matriz de autorización de eventos |
| Arete, chip o número a fuego | `CLAUDE.md` reglas 2 y 15, [control de cambios de identificadores](changes/2026-11-27_identifier-change-control.md) |
| Reproducción y partos | [REPRO_PRODUCTION_RUNBOOK.md](REPRO_PRODUCTION_RUNBOOK.md), [reproduction-discovery.md](reproduction-discovery.md) |
| Facturas CFDI | [FACTURAS_CFDI.md](FACTURAS_CFDI.md), [`cfdi-service`](../../../../microservices/cfdi-service/README.md) y los runbooks 109, 110, 111 y 120 |
| Los agentes de Chat Web o WhatsApp | [Workflows de los agentes](../../../../workflows/09-MCP-Agent-Cattle/v6/README.md), `CLAUDE.md` reglas 6, 11, 13, 20 y 21 |
| El gateway `v6/CRUD` | [README del gateway](../../../../workflows/06-dynamic-crud-engine/v6/README.md), `CLAUDE.md` regla 1 y "Contrato Meta-CRUD" |
| La base de datos | [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md), el `NNN_RUNBOOK.md` de la última migración que tocó ese objeto y `CLAUDE.md` regla 7 |
| Uso sin señal, PIN o "Pendientes" | [README](../README.md), secciones "sin conexión", y las secciones offline del `CLAUDE.md` |
| Una fecha | [FECHAS_Y_ZONA_HORARIA.md](FECHAS_Y_ZONA_HORARIA.md) |
| Publicar o regresar un cambio | [OPERACION.md](OPERACION.md) |

## Vigentes

Describen el estado actual y se actualizan con cada cambio.

| Documento | Para quién | Contenido |
|---|---|---|
| [HANDOFF.md](HANDOFF.md) y [STARTER_PROMPT.md](STARTER_PROMPT.md) | Nuevo responsable | Traspaso: orden de lectura, accesos, primer día, estado y pendientes; prompt para un asistente |
| [REGLAS-DE-NEGOCIO.md](REGLAS-DE-NEGOCIO.md) | Dueño y desarrollo | Qué permite el sistema y por qué, y **decisiones pendientes** |
| [OPERACION.md](OPERACION.md) | Dueño | Publicar, aplicar una migración, importar un workflow, comprobar, regresar y atender fallas |
| [README del proyecto](../README.md) | Desarrollo | Funciones, rutas y permisos, empresa activa, uso sin conexión, inventario de migraciones |
| [CLAUDE.md](../CLAUDE.md) | Asistente y desarrollo | Reglas técnicas, errores ya cometidos, deuda, matriz de autorización de eventos |
| [CHANGELOG.md](../CHANGELOG.md) | Todos | Registro de cambios |
| [MANUAL_USUARIO.md](MANUAL_USUARIO.md) | Gente del rancho | Uso diario de ganadería |
| [MANUAL_USUARIO_PALMA.md](MANUAL_USUARIO_PALMA.md) | Gente de la plantación | Uso diario de palma: conteos, gastos, ventas y asistente |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Desarrollo | Capas, modelos del gateway y motivo de cada decisión de diseño |
| [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) | Desarrollo | Tablas, vistas y procedimientos |
| [FECHAS_Y_ZONA_HORARIA.md](FECHAS_Y_ZONA_HORARIA.md) | Desarrollo y dueño | Qué significa "hoy", y qué hacer con un registro mal fechado |
| [FACTURAS_CFDI.md](FACTURAS_CFDI.md) | Desarrollo | Gastos desde CFDI por el chat (en inglés) |
| [rfid-feasibility.md](rfid-feasibility.md) | Desarrollo | Lector de chips: viabilidad, decisiones del dueño y prueba física pendiente (en inglés) |
| [`database/local_copy`](../database/local_copy/README.md) | Dueño | Renovar la copia local de la base |

## Runbooks

Cada runbook es el registro de su cambio y manda sobre la guía general al aplicarlo. No se reescriben después. Los runbooks 100, 102, 103,
118 y 119 describen la publicación manual o automática del panel; hoy publica la tarea del servidor que explica [OPERACION.md](OPERACION.md).

**Migraciones** (el inventario completo, desde la 001, está en el [README](../README.md)):

| Tema | Runbooks |
|---|---|
| Palma: estructura, gastos y agente | [081](../database/migrations/081_RUNBOOK.md) · [082](../database/migrations/082_RUNBOOK.md) · [083](../database/migrations/083_RUNBOOK.md) |
| Reproducción | [084](../database/migrations/084_RUNBOOK.md) · [085](../database/migrations/085_RUNBOOK.md) · [086](../database/migrations/086_RUNBOOK.md) · [087](../database/migrations/087_RUNBOOK.md) · [088](../database/migrations/088_RUNBOOK.md) · [089](../database/migrations/089_RUNBOOK.md) · [090](../database/migrations/090_RUNBOOK.md) · [108](../database/migrations/108_RUNBOOK.md) · [128](../database/migrations/128_RUNBOOK.md) |
| Gastos desde CFDI | [091 a 093](../database/migrations/091_093_RUNBOOK.md) · [109](../database/migrations/109_RUNBOOK.md) · [110](../database/migrations/110_RUNBOOK.md) · [111](../database/migrations/111_RUNBOOK.md) · [120](../database/migrations/120_RUNBOOK.md) |
| Ventas y salidas de ganado | [096](../database/migrations/096_RUNBOOK.md) · [097](../database/migrations/097_RUNBOOK.md) · [098](../database/migrations/098_RUNBOOK.md) · [123](../database/migrations/123_RUNBOOK.md) · [127](../database/migrations/127_RUNBOOK.md) |
| Altas | [099](../database/migrations/099_RUNBOOK.md) · [100](../database/migrations/100_RUNBOOK.md) · [101](../database/migrations/101_RUNBOOK.md) · [102](../database/migrations/102_RUNBOOK.md) · [103](../database/migrations/103_RUNBOOK.md) |
| Ventas de palma | [104](../database/migrations/104_RUNBOOK.md) · [105](../database/migrations/105_RUNBOOK.md) · [107](../database/migrations/107_RUNBOOK.md) · [112](../database/migrations/112_RUNBOOK.md) · [117](../database/migrations/117_RUNBOOK.md) |
| Identificadores | [114](../database/migrations/114_RUNBOOK.md) · [115](../database/migrations/115_RUNBOOK.md) · [116](../database/migrations/116_RUNBOOK.md) · [116, WhatsApp](../database/migrations/116_whatsapp_RUNBOOK.md) |
| Seguridad y datos personales | [118](../database/migrations/118_RUNBOOK.md) · [119](../database/migrations/119_RUNBOOK.md) · [122](../database/migrations/122_RUNBOOK.md) |
| Fechas | [124](../database/migrations/124_RUNBOOK.md) · [125](../database/migrations/125_RUNBOOK.md) · [126](../database/migrations/126_RUNBOOK.md) |
| Uso sin conexión | [129](../database/migrations/129_RUNBOOK.md) (chat) · [130](../database/migrations/130_RUNBOOK.md) (conteos y gastos) · [131](../database/migrations/131_RUNBOOK.md) (ganado) · [132](../database/migrations/132_RUNBOOK.md) (WhatsApp, sin aplicar) |
| Del hotel, en esta carpeta por numeración | [094 y 095](../database/migrations/094_095_RUNBOOK.md) · [106](../database/migrations/106_RUNBOOK.md) |

**Workflows de n8n:** [conteo del hato](../../../../workflows/09-MCP-Agent-Cattle/v6/HERD_COUNT_RUNBOOK.md) ·
[guía de venta](../../../../workflows/09-MCP-Agent-Cattle/v6/SALE_GUIDE_RUNBOOK.md) ·
[gasto del rancho](../../../../workflows/09-MCP-Agent-Cattle/v6/RANCH_EXPENSE_RUNBOOK.md) ·
[ruta de los XML](../../../../workflows/09-MCP-Agent-Cattle/v6/XML_ROUTER_RUNBOOK.md) ·
[gasto de palma desde XML](../../../../workflows/09-MCP-Agent-Cattle/v6/PALM_EXPENSE_XML_RUNBOOK.md) ·
[factura de palma en el prompt](../../../../workflows/09-MCP-Agent-Cattle/v6/PALM_INVOICE_PROMPT_RUNBOOK.md) ·
[venta de palma por chat](../../../../workflows/09-MCP-Agent-Cattle/v6/PALM_SALE_CHAT_RUNBOOK.md) ·
[ejemplos de los prompts](../../../../workflows/09-MCP-Agent-Cattle/v6/PROMPT_EXAMPLES_RUNBOOK.md) ·
[bloqueo de estatus en el gateway](../../../../workflows/06-dynamic-crud-engine/v6/HERD_STATUS_RUNBOOK.md) ·
[mensaje de dato obligatorio en el gateway](../../../../workflows/06-dynamic-crud-engine/v6/REQUIRED_FIELD_RUNBOOK.md)

## Históricos

Registran un análisis o una decisión en su fecha. No los uses para saber cómo está el sistema hoy.

| Documento | Qué registra |
|---|---|
| [changes/2026-11-27_identifier-change-control.md](changes/2026-11-27_identifier-change-control.md) | Control de cambios de arete, chip y fuego (114 a 116) |
| [PALM_2B_STAGE2_DESIGN.md](PALM_2B_STAGE2_DESIGN.md) | Diseño del agente de palma (083) |
| [REPRO_PRODUCTION_RUNBOOK.md](REPRO_PRODUCTION_RUNBOOK.md) y [reproduction-discovery.md](reproduction-discovery.md) | Despliegue y análisis de reproducción (084 a 090) |
| [CONTEXT_098.md](../../../../docs/CONTEXT_098.md) | Repasto con retorno (098) |
| [pr-rfid-reader.md](pr-rfid-reader.md) | Texto del PR del lector de chips |
| [BRIEF_frontend_compliance.md](BRIEF_frontend_compliance.md) | Encargo original de las pantallas de cumplimiento |
| [INVENTARIO_COMPLETITUD.md](INVENTARIO_COMPLETITUD.md) | Inventario de avance al 2026-07-29. Hay otras dos versiones: [raíz del proyecto](../INVENTARIO_COMPLETITUD.md) y [2026-08-14](../INVENTARIO_COMPLETITUD_update_2026-08-14.md) |

## Reglas para documentar

- Español de México en los documentos; código, commits, changelog y descripciones de PR en inglés.
- El repositorio es público: sin claves, nombres de clientes o ranchos, aretes reales, CURP, RFC, correos, montos ni datos del servidor.
- Un tema, un documento. Actualiza el que ya existe; si creas uno, agrégalo a este índice en el mismo PR.
- Una regla de negocio nueva va en [REGLAS-DE-NEGOCIO.md](REGLAS-DE-NEGOCIO.md) con su origen. Una decisión sin tomar va en su última sección.
- Un cambio de base o de n8n lleva su runbook, su renglón en el inventario del README y su entrada en el changelog.
- Separa lo leído en el código de lo supuesto. Lo no comprobado lleva `TODO(verify)`, y el estado de producción lleva fecha.
