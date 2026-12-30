# 🏛️ Architecture Specification & Meta-CRUD Engine Blueprint

## 📝 Descripción

**Project:** Hosting3M Automation Suite (Agro ERP)
**Version:** v1.20.0 (agente de Palma, migración 083; versión de referencia en `CHANGELOG.md`)
**Stack:** Angular 21 (Signals) | n8n (API Gateway / MCP) | PostgreSQL (JSONB, Views & PL/pgSQL) | Tabler UI
**Author:** Francisco Jesus Pérez Pimienta

**Historial de versiones documentado en este archivo:**
- v1.8.0 — Multi-Domain, Hybrid Telemetry & PL/pgSQL Engine (línea base original)
- v1.9.0 (2026-07-27 a 2026-07-29) — Regulatory Registry Subsystem; hallazgos de producción
  sobre `execute_metacrud_write` y el contrato implícito del motor Meta-CRUD
- v1.10.0 (2026-08-10 a 2026-08-14) — Movement & Compliance-Document Subsystem; endurecimiento
  de seguridad de `upload-file`
- v1.11.0 (2026-07-23 a 2026-09-11) — Global Parametrization Catalogs; Async Authorization
  Subsystem para `BAJA_MORTANDAD` y `VENTA` iniciada por Agente IA; correcciones al gateway
  Meta-CRUD para tablas globales
- v1.11.1 (2026-09-16) — Herramienta MCP `register_birth_event` validada en producción;
  fixes de tipado UUID y de payload de autorización; confirmación de edad de madurez
  `BECERRO_TORETE`; hallazgos de resolución de UPP y de reporte de mortandad sin
  identificador
- v1.12.0 (2026-09-18 a 2026-09-19) — Reporte de mortandad/venta para animales sin
  identificador físico (`find_calf_by_dam`, `livestock_id` end-to-end en toda la cadena de
  autorización asíncrona); hallazgo y corrección de un caso real de incumplimiento de
  aislamiento multi-tenant en el Agente IA (tenant_id ignorado pese a estar correctamente
  resuelto en contexto); documentación retroactiva del overload de 4 parámetros de
  `sp_procesar_salida_ganado`
- v1.13.0 (2026-09-22) — Fix de pérdida de dígitos en identificadores dictados por voz vía
  WhatsApp (sanitización determinista movida del LLM a código, nodo `Set Prompt Final`);
  nueva vista de auditoría `vw_cattle_event_log` (peso/salud/nacimiento combinados) expuesta
  como modelo Meta-CRUD de solo lectura, consumida por una nueva pestaña en `main-dashboard`
- v1.16.0 (2026-10-03 a 2026-10-04) — Gestión Avanzada de Hato vía Agente IA: 8 herramientas
  MCP nuevas (`move_livestock`, `list_pending_requests`, `review_pending_request`,
  `log_breeding_event`, `log_deworming_event`, `update_livestock_tag`,
  `log_castration_event`, `void_event`), probadas de punta a punta en producción por el
  canal real de chat; dos bugs reales de arquitectura de n8n encontrados y corregidos en las
  8 tools a la vez; 3 bugs reales corregidos en `register_livestock_purchase` (tool
  preexistente, no nueva de esta versión); migración 063 de `vw_cattle_event_log`
- v1.18.0 — Estructura agrícola de Palma (migración 080): plantaciones, lotes, filas y
  conteos con historial por empresa; `vw_agri_lot_summary` y `vw_agri_plantation_summary`
- v1.19.0 — Gastos agrícolas de Palma (migración 081): catálogo global de unidades,
  categorías y gastos por empresa, anulaciones, balance y vistas de consulta
- v1.19.1 — Aislamiento del agente de ganadería frente a empresas PALM (migración 082).
- v1.20.0 — Wrappers SQL para el agente de Palma en Chat Web/WhatsApp (migración 083).
  La fase 5 de reproducción está desplegada en `main`; 084–088 y 090 constan aplicadas en
  producción, con 089 opcional y pendiente. CFDI (091–093) también está desplegado; las fechas
  y verificaciones están en `CHANGELOG.md`.

> **Índice de todos los documentos:** [`docs/README.md`](README.md). Lo posterior a la v1.20.0 (096 a 130) está resumido por tema en las
> secciones 12 a 14, en [`DATABASE_SCHEMA.md`](DATABASE_SCHEMA.md) y en el runbook de cada migración.

## 📝 1. Estructura del Workspace (Feature-Driven Architecture)

El frontend está desarrollado sobre un Monorepo en Angular 21 utilizando una arquitectura orientada a características (*Feature-Driven*), diseñada para un aislamiento estricto de dominios de negocio y carga perezosa (*Lazy Loading*)[cite: 1, 4].

```text
└── src/app/
    ├── core/
    ├── features/
    │   ├── agriculture/                # dashboard, plantaciones, lotes, filas, gastos y ventas
    │   ├── admin/                      # tenants, personal y catálogos
    │   ├── compliance/                 # dominio SENASICA-SINIIGA
    │   ├── livestock/                  # dashboard, inventario, pesajes y palpaciones
    │   ├── offline-capture/            # conteos y gastos de palma sin señal, /pendientes
    │   ├── offline-chat/               # mensajes del chat sin señal
    │   └── offline-session/            # PIN, desbloqueo y preparación
    ├── shared/
    ├── app.config.ts
    └── app.routes.ts                   # login y rutas lazy de los dominios
```

Las rutas declaradas en `app.routes.ts` y sus archivos lazy-loaded son:

| Dominio | Rutas Angular |
|---|---|
| Público | `/login`, `/unlock` (PIN) |
| Comunes | `/seguridad/pin`, `/seguridad/preparar`, `/pendientes` |
| Ganadería | `/ganaderia/dashboard`, `/ganaderia/inventario`, `/ganaderia/pesajes`, `/ganaderia/palpaciones` |
| Agricultura | `/agricultura/dashboard`, `/agricultura/plantaciones`, `/agricultura/lotes`, `/agricultura/lotes/:lotId/filas`, `/agricultura/gastos`, `/agricultura/ventas` |
| Administración | `/admin/tenants`, `/admin/tenants/:tenantId/production-units`, `/admin/tenants/:tenantId/production-units/:uppId/lots`, `/admin/personal`, `/admin/razas`, `/admin/etapas-vida`, `/admin/precios-referencia`, `/admin/autorizaciones` |
| Cumplimiento | `/cumplimiento/upp`, `/cumplimiento/upp/:id` |

---

## ⚙️ 2. Especificación Técnica del Motor Meta-CRUD (`crud_models`)

El sistema implementa el patrón **Meta-CRUD v3**, donde la lógica transaccional, validaciones y permisos no residen en controladores de código del backend, sino que son interpretados en tiempo de ejecución por el API Gateway de **n8n** (workflow **`v6/crud`**, renombrado desde `06-dynamic-crud-engine` — mismo workflow, confirmado 2026-09-11) a través del diccionario de metadatos de la tabla `crud_models`.

### 🔄 Diagrama de Componentes: frontend, n8n y persistencia

```mermaid
graph TD
    subgraph "Frontend Layer (Angular 21 - Lazy Loaded)"
        CS["TenantService / active domain"]
        UI_Cattle["/ganaderia/dashboard, /inventario, /pesajes"]
        UI_Palm["/agricultura/dashboard, /plantaciones, /lotes, /lotes/:lotId/filas, /gastos"]
        UI_Admin["/admin/*"]
        UI_Compliance["/cumplimiento/upp, /cumplimiento/upp/:id"]
        UIChat["Shared UI Chat\n(file picker; not an Angular route)"]
        Signals["Angular Signals"]

        CS --> Signals
        UI_Cattle <--> Signals
        UI_Palm <--> Signals
        UI_Admin <--> Signals
        UI_Compliance <--> Signals
    end

    subgraph "Integration Layer (n8n)"
        Auth["JWT Validator (core-auth)"]
        Router["Meta-CRUD v6/crud"]
        ChatWebhook["Chat Web webhook"]
        PalmAgent["Chat Web / WhatsApp: AI Agent Palma"]
        CattleAgent["Chat Web / WhatsApp: MCP Server Cattle"]
        InvoiceAgent["CFDI intake (Chat Web workflow)"]
        InvoiceMCP["MCP Server Cattle: invoice preview / confirm"]
        CFDIService["cfdi-service\n(parse, SAT status, store original)"]
        PalmWrappers["sp_agri_chat_* wrappers (083)"]
        Signals -->|REST + tenant context| Auth
        Auth --> Router
        UIChat -->|POST chatInput + XML Base64| ChatWebhook
        ChatWebhook --> InvoiceAgent
        PalmAgent --> PalmWrappers
        CattleAgent -->|Postgres tools in repro-phase files| ReproSP
        InvoiceAgent -->|HTTP parse / SAT status / store| CFDIService
        InvoiceAgent -->|create draft| InvoiceSP
        InvoiceMCP -->|preview / confirm| InvoiceSP
    end

    subgraph "Persistence & BI Layer (PostgreSQL 15)"
        Table_Cattle[("cattle_livestock, cattle_health_logs, cattle_weight_logs, cattle_expenses")]
        Table_Historico[("Audit Log: historico_movimientos")]
        Table_Palm[("Palm Structure: agri_plantations, agri_lots, agri_rows, agri_row_census_history")]
        Table_PalmExpenses[("Palm Expenses: agri_unit_catalog, agri_expense_categories, agri_expenses")]
        Table_Repro[("Reproduction: birth_events, repro_empadre_entries/voids, repro_condition_codes, palpation_repro_details, repro_historical_births/voids, cattle_breeding_events")]
        Table_Invoice[("CFDI: company_tax_ids, expense_invoice_drafts, expense_invoices")]
        Table_Auth[("pending_authorizations, mortality_events")]
        Table_Catalog[("cattle_breed_catalog, cattle_lifestage_catalog (global)")]
        View_BI{{"Views: vw_cattle_kpi, vw_agri_lot_summary, vw_agri_plantation_summary, vw_agri_expense_list/summary, vw_animal_effective_birth"}}
        SP_Salida["PL/pgSQL: sp_procesar_salida_ganado"]
        SP_Mortandad["PL/pgSQL: sp_procesar_baja_mortandad"]
        SP_Auth["PL/pgSQL: sp_solicitar_autorizacion / sp_resolver_autorizacion"]
        SP_Agri["PL/pgSQL: sp_agri_set_default_plantation / sp_agri_bulk_create_rows / sp_agri_record_row_census / sp_agri_record_expense / sp_agri_void_expense / sp_agri_expense_balance"]
        ReproSP["PL/pgSQL: sp_repro_* (empadre, palpation, births, history); sp_log_breeding_event / sp_void_event"]
        InvoiceSP["PL/pgSQL: sp_company_tax_id_set / sp_expense_invoice_register / sp_expense_invoice_draft_create / sp_expense_invoice_preview / sp_expense_invoice_confirm"]

        Router -->|CRUD / call_sp| Table_Cattle
        Router -->|CRUD / call_sp| Table_Palm
        Router -->|call_sp| SP_Agri
        PalmWrappers --> SP_Agri
        SP_Agri -->|structure and expense writes| Table_Palm
        SP_Agri -->|expense writes| Table_PalmExpenses
        Router -->|Select/GetAll, sin filtro tenant| Table_Catalog
        Router -->|Select/GetAll| View_BI
        ReproSP --> Table_Repro
        InvoiceSP --> Table_Invoice
        InvoiceSP -->|CFDI expense reference| Table_Cattle
        Router -->|model: salida_ganado| SP_Salida
        Router -->|model: baja_mortandad| SP_Mortandad
        Router -->|model: solicitar_autorizacion / resolver_autorizacion| SP_Auth
        SP_Salida -->|UPDATE status=VENDIDO| Table_Cattle
        SP_Salida -->|INSERT VENTA| Table_Historico
        SP_Mortandad -->|UPDATE status=BAJA_MORTANDAD| Table_Cattle
        SP_Mortandad -->|INSERT| Table_Auth
        SP_Auth -->|estado PENDIENTE| Table_Auth
        SP_Auth -->|al aprobar, despacha a| SP_Salida
        SP_Auth -->|al aprobar, despacha a| SP_Mortandad
    end

```

> El panel web usa el gateway REST `v6/crud`; los agentes n8n invocan herramientas SQL
> mediante `postgresTool`, fuera de `crud_models`. Las rutas de agricultura no representan
> las capacidades SQL de reproducción ni CFDI como pantallas. Las migraciones de reproducción
> 084–088 y 090 están aplicadas en producción, y la fase 5 está desplegada en `main`; 089
> sigue opcional y pendiente (ver `REPRO_PRODUCTION_RUNBOOK.md`). El flujo
> CFDI también está versionado como una integración sin ruta Angular: UI Chat envía el mensaje
> y el adjunto XML como Base64 directamente al webhook n8n; no hay una etapa previa de Media
> Server/Upload en este flujo. [`v6_ai_chat_cattle.json`](../../../../workflows/09-MCP-Agent-Cattle/v6/v6_ai_chat_cattle.json)
> conecta el ingreso con [`cfdi-service`](../../../../microservices/cfdi-service/) para parseo,
> estado SAT y almacenamiento del original, y crea el borrador mediante
> `sp_expense_invoice_draft_create`. [`v6_MCP_Server_Cattle.json`](../../../../workflows/09-MCP-Agent-Cattle/v6/v6_MCP_Server_Cattle.json)
> expone la vista previa y confirmación; la UI muestra la respuesta como texto conversacional,
> no como una tarjeta CFDI dedicada. El parser admite CFDI 4.0 tipo Ingreso, no CFDI 3.3.
> Las migraciones 091 y 092 se aplicaron en producción el 2026-10-30 y la 093 el 2026-10-31;
> el flujo CFDI se desplegó el 2026-10-31. Las pruebas en vivo pendientes están enumeradas en
> `CHANGELOG.md`; la nota de pruebas LOCAL del SQL de 091 es anterior a ese estado.

### ⚠️ Contrato del motor Meta-CRUD (restricciones implícitas, no declaradas en `crud_models`)

*Añadido en v1.9.0, extendido en v1.11.0.* Restricciones que el gateway impone en runtime y que no aparecen en ningún esquema ni
documentación previa. Cada una costó una ronda de depuración en producción antes de
identificarse.

**1. Toda tabla o vista registrada debe exponer `created_at`.**
El gateway lo usa para el `ORDER BY` por defecto de `getall`. Omitirlo produce, en tiempo de
ejecución (no en el despliegue):
```
{"error":true,"message":"column vw_upp_compliance_status.created_at does not exist"}
```
Corregido para las vistas de cumplimiento en la migración 021, tras detectarse ya en
producción con el módulo desplegado.

**2. Shape exacto del payload.** El modelo va en la URL **y** en el body:
```json
{ "entity": "<model>", "table_name": "<table>", "operation": "getall|getone|insert|update",
  "filters": { }, "fields": { }, "id": "<pk>" }
```
Las operaciones van en minúsculas. Un payload con otra forma (por ejemplo, con
`"operacion"` en español o sin `"entity"`) devuelve **HTTP 200 con cuerpo vacío**, sin
ningún indicio de error. Esto llevó a diagnosticar erróneamente un "bug crítico de
`allowed_fields`" que resultó ser, simplemente, un payload de prueba mal formado.

**3. Las colecciones vacías devuelven `data:[{}]`, no `[]`.** Verificado contra
`cattle_breed_catalog` con 0 filas reales: la UI mostraba "1/1 razas" con una tarjeta en
blanco. Cualquier consumidor debe filtrar por la clave primaria esperada antes de contar o
renderizar — un `Object.keys().length === 0` no basta, porque el objeto fantasma puede traer
claves con valor `null`.

**4. Los errores de PostgreSQL llegan como HTTP 200 con `error:true` y el mensaje real**
(ej. violación de CHECK). El "MetaCRUD Silent Error Shield" del frontend es la mitigación
correcta a este comportamiento del gateway, no un patrón defensivo redundante.

**5. `tenant_id` solo se inyecta si el modelo lo declara.** *Añadido en v1.11.0.* El nodo
Build Query agregaba `WHERE tabla.tenant_id = $1` a **cualquier** `GETALL`, sin verificar si
la tabla tenía esa columna — descubierto al desplegar `cattle_breed_catalog` (primer
catálogo global del proyecto), que fallaba con
`column cattle_breed_catalog.tenant_id does not exist`. Corregido condicionando la
inyección a `config.allowed_fields.includes('tenant_id')`. Cualquier tabla global futura
(sin `tenant_id`) depende de este fix.

**6. `sp_requires_tenant` en `crud_models`.** *Añadido en v1.11.0.* Columna BOOLEAN, default
`true`, que el gateway consulta antes de exigir el header `x-tenant-id` en una invocación
`call_sp`. Necesaria para procedimientos como `sp_resolver_autorizacion`, que no reciben
`tenant_id` como parámetro (la validación de tenant ya ocurrió al crear la solicitud
original).

**7. Una tool MCP sobre `postgresTool` vive fuera de este contrato por completo.**
*Añadido en v1.16.0, patrón ya presente desde v1.11.1 con `register_birth_event`.* Ninguna
de las 7 reglas anteriores aplica a las tools del Agente IA (`v6/MCP Server Cattle`): no hay
`crud_models`, no hay shape de payload fijo, no hay Silent Error Shield — cada tool define su
propio contrato de error dentro de su SQL (ver hallazgos de n8n en la sección 8). Un bug de
una tool MCP nunca es "el mismo bug del gateway Meta-CRUD" solo por síntoma parecido (HTTP 200
con error silencioso) — son dos motores de ejecución completamente distintos que comparten la
misma base de datos.

**8. `getall` devuelve como máximo `limit` filas y no avisa cuando corta.** *Añadido el 2026-12-18.* Sin `limit`
el `Build Query` de `v6` usa 1500 (tope 2000) y ordena por `created_at DESC`. Una pantalla que suma un historial
completo (hato, gastos, ingresos) vería totales parciales sin ningún error. El frontend lee esas listas con
`fetchAllPages` (`src/app/shared/utils/gateway-paging.util.ts`): páginas ordenadas por `id` (un `OFFSET` sobre
`created_at` repetido, como en las cargas masivas, puede saltar o repetir filas), deduplicación por `id`, error
completo si una página falla y falla cerrada después de 20 páginas. Con menos de 1500 filas sigue siendo una sola
petición.

### 📋 Anatomía de Campos del Motor Dinámico

Basado en la telemetría actual registrada en la base de datos `hosting3m_db`, cada registro del Meta-CRUD se compone de:

1. **`model_name` & `table_name`:** Identificadores lógicos y físicos de la entidad en PostgreSQL.
2. **`allowed_fields`:** Arreglo estricto de columnas permitidas en mutaciones (Filtro de seguridad contra inyecciones de parámetros).
3. **`schema_json`:** Validador de tipos y campos obligatorios en el *Runtime*. Convierte tipos de datos de payloads débiles (strings de la IA/Frontend) a tipos fuertemente tipados en Postgres.
4. **`allowed_ops`:** Restringe las operaciones HTTP/CRUD permitidas para el modelo (ej. `SELECT, INSERT, UPDATE, DELETE, GETONE, GETALL`).
5. **`hooks`:** Micro-orquestaciones (`pre` y `post`) ejecutadas antes o después de la transacción (ej. disparar un webhook de alerta en mortalidad).
6. **`allowed_roles_*`:** Matriz de Control de Acceso Basado en Roles (RBAC) evaluada en caliente por el Interceptor de Seguridad.
7. **`joins`:** Definición declarativa de hidratación relacional. Permite inyectar datos de tablas padre sin que el cliente Frontend construya consultas complejas.
8. **`sp_requires_tenant`** *(añadido en v1.11.0)*: BOOLEAN, default `true`. Solo relevante para modelos `call_sp` — ver contrato punto 6 arriba.

#### ⚠️ Hallazgos confirmados sobre `execute_metacrud_write` (2026-07-27)

*Añadido en v1.9.0.* Esta función existe en la base pero **no es la ruta real de escritura del gateway**.
Confirmado mediante prueba directa:

```sql
SELECT execute_metacrud_write('UPDATE','cattle_livestock','{"tb_test_date":"2026-07-20"}'::jsonb, 1);
-- {"status": "error", "message": "invalid input syntax for type uuid: \"1\""}
```

Tres defectos verificados:
1. **`p_record_id` es `integer`**, incompatible con cualquier tabla de PK UUID —
   es decir, todas las tablas `cattle_*` y todas las del registro normativo.
2. **`WHERE id = %L` está hardcodeado**, ignorando `crud_models.primary_key`. Nunca pudo
   actualizar `companys` (PK real: `id_company`).
3. `RETURNING to_jsonb(*)` es sintaxis inválida sin alias de tabla — cualquier INSERT/UPDATE
   que la alcance cae en el `EXCEPTION WHEN OTHERS` y responde `status:error` con HTTP 200.

**Confirmado por contraste:** el gateway sí escribe correctamente contra tablas de PK UUID
(prueba real: `UPDATE cattle_livestock` con `id` UUID via el endpoint `crud/v5`, exitoso).
Esto significa que el nodo **Build Query** del workflow **`v6/crud`** construye
su propio SQL dinámicamente y no invoca esta función — `execute_metacrud_write` es un
vestigio parcial, probablemente usado solo por flujos anteriores al módulo agropecuario
(hotel/pista de hielo). No asumir que es la ruta de escritura sin verificarlo primero contra
el workflow real.

---

## 📊 3. Modelos Operativos Registrados (Módulo Ganadero)

A continuación se detalla el comportamiento del motor para los modelos vigentes extraídos del sistema:

### 🐾 Modelo: `cattle_livestock` (ID: 37)

* **Permisos de Operación:** `SELECT, INSERT, UPDATE, DELETE, GETONE, GETALL` (CRUD Full).
* **RBAC Operativo:**
* *Lectura:* `ADMIN, EDITOR, CUSTOMER`
* *Escritura (Insert/Update):* `ADMIN, EDITOR`
* *Borrado:* `ADMIN` (exclusivo)
* **Declarative Joins:** Hidrata automáticamente el campo `tenant_id` hacia la tabla `companys` para retornar el alias comercial bajo la propiedad `tenant_name`.

### 🩺 Modelo: `cattle_health_logs` (ID: 39)

* **Permisos de Operación:** `SELECT, INSERT, GETALL` (Inmutable, no permite modificaciones directas por auditoría).
* **Estructura JSONB:** El campo `medicines_json` encapsula de forma no relacional la dosificación e insumos utilizados.
* **Declarative Joins:** Amarra el `livestock_id` con `cattle_livestock` para retornar de forma nativa el identificador nacional `rfid_siniiga`.

### ⚖️ Modelo: `cattle_weight_logs` (ID: 38)

* **Permisos de Operación:** `SELECT, INSERT, GETALL`
* **RBAC Especializado:** Habilita el rol `IOT` en inserción. Esto permite que básculas automáticas o lectores RFID periféricos inyecten telemetría de biomasa de manera segura a la base de datos sin comprometer otros modelos.
* **Declarative Joins:** Tracciona las columnas `category` (renombrada a `animal_category`) y `rfid_siniiga` de la entidad maestro de ganado.

### 💰 Modelo: `cattle_expenses` (ID: 44)

* **Permisos de Operación:** CRUD Completo.
* **Hydration Multidireccional:** Ejecuta un doble join nativo:
1. Con `cattle_livestock` para inyectar contexto de negocio (`numero_fuego`, `business_model`).
2. Con `cattle_health_logs` para asociar costos financieros directamente a tratamientos médicos específicos (`health_event_type`, `health_event_date`).

### 🚪 Modelo: `salida_ganado` (ID: 46)

* **Naturaleza:** Modelo Meta-CRUD atípico — `table_name` apunta a una función PL/pgSQL (`sp_procesar_salida_ganado`) en lugar de una tabla física, y `primary_key` es `electronic_rfid`.
* **Permisos de Operación:** `INSERT` únicamente (invocación de la rutina, no persistencia directa).
* **RBAC Operativo:**
* *Invocación:* `ADMIN` desde la migración 127 (2026-12-25; antes `ADMIN, EDITOR`)
* *Update/Delete:* `ADMIN` (sin efecto práctico, el modelo no expone esas operaciones)
* **Efecto Colateral:** Cada invocación exitosa muta `cattle_livestock` (`current_status = VENDIDO`, `upp_origen = NULL`) e inserta un registro `VENTA` en `historico_movimientos`. Ver [`DATABASE_SCHEMA.md`](./DATABASE_SCHEMA.md#sp_procesar_salida_ganadop_electronic_rfid--overload-legacy-de-1-parámetro) para las reglas normativas de rechazo (TB/Brucelosis > 60 días).
* **Registrado:** 2026-07-02, como parte del Sprint 1 de trazabilidad de salida de ganado (300 cabezas / empresas 5 y 6).
* **Reglas actualizadas dos veces desde el registro original** *(añadido en v1.9.0)*:
  - Migración 024 (2026-07-29): agrega validación de arete oficial SINIIGA
    (`fn_has_official_ear_tag`) y exención por dictamen de hato libre
    (`fn_is_herd_free`) a la ventana de 60 días TB/BR. Ver `DATABASE_SCHEMA.md` para el
    detalle completo de la rutina corregida.
  - La firma e invocación del modelo Meta-CRUD (`INSERT` sobre `electronic_rfid`) no
    cambiaron; solo el cuerpo de la función PL/pgSQL.
* ⚠️ **Segundo camino de invocación desde v1.11.0** (ver sección 6 abajo): una venta
  iniciada por el Agente IA ya no llama a este SP directamente — pasa primero por
  `sp_solicitar_autorizacion`, y solo se ejecuta al aprobarse. Este modelo (`salida_ganado`)
  sigue existiendo sin cambios para la captura directa en el panel Web.

### 📂 Modelos Secundarios:

* **`cattle_tenants` (ID: 36):** Catálogo de organizaciones ganaderas, uniones o instancias gubernamentales (DEPRECADO, migración 010). **Deshabilitado desde la migración 118** (`allowed_ops '{}'`, todos los roles `NONE`): el modelo queda deshabilitado, su fila sigue registrada y ningún cliente lo llama por el gateway. Antes de la 118: lectura `ADMIN, EDITOR`; insert/update/delete `NONE` (migración 010).
* **`cattle_task_evidence` (ID: 40):** Permite el almacenamiento de URLs de auditoría física (fotografías/videos de campo) vinculándolas al ciclo operativo del animal. CRUD completo, lectura abierta a `CUSTOMER`.

### 🏛️ Modelos del Registro Normativo (migraciones 018, 021 — 11 modelos)

*Añadido en v1.9.0. Estado descrito a continuación corresponde al corte 2026-07-29; ver la
sección "Movement & Compliance-Document Subsystem" más abajo para el estado actualizado de
`herd_free_certificates` y `cattle_movement_rules`, que cambió en v1.10.0.*

| Modelo | Tabla / Vista | Ops | RBAC escritura |
|---|---|---|---|
| `livestock_producers` | tabla (sin PII) | SELECT, INSERT, UPDATE, GETONE, GETALL | ADMIN, OWNER |
| `livestock_producers_pii` | `vw_livestock_producers` | SELECT, GETONE | — (solo lectura, PII descifrada) |
| `production_units` | tabla | SELECT, INSERT, UPDATE, GETONE, GETALL | ADMIN, OWNER |
| `psg_licenses` | tabla | SELECT, INSERT, UPDATE, GETONE, GETALL | ADMIN, OWNER |
| `compliance_certificates` | tabla | SELECT, INSERT, GETONE, GETALL | ADMIN, EDITOR (append-only) |
| `compliance_documents` | tabla | SELECT, INSERT, GETONE, GETALL | ADMIN, EDITOR (append-only) |
| `livestock_census_snapshots` | tabla | SELECT, INSERT, GETONE, GETALL | ADMIN, EDITOR (append-only) |
| `upp_compliance_status` | `vw_upp_compliance_status` | SELECT, GETONE, GETALL | — |
| `psg_compliance_status` | `vw_psg_compliance_status` | SELECT, GETONE, GETALL | — |
| `producer_pii` | `sp_upsert_producer_pii` | INSERT | ADMIN, OWNER |
| `cattle_tenants` | tabla (DEPRECADO) | ninguna (`'{}'`, deshabilitado en la migración 118) | NONE en los cuatro roles (antes de la 118: lectura `ADMIN, EDITOR` y escritura `NONE`, migración 010) |

**Nota sobre `cattle_livestock` (ID 37):** su `allowed_fields` se amplió en la migración 018
para incluir `production_unit_id` (16 → 17 campos). No hubo bug previo de exclusión de
`species`/`upp_origen`/`tb_test_date`/`br_test_date` — esos ya estaban correctamente listados
en producción; el diagnóstico inicial que lo sugería se basó en un `crud_models_seed.sql`
desactualizado en el repo, no en el estado real. Corregido en el registro de la sesión de
despliegue del 2026-07-27.

**`brand_registrations`, `production_unit_paddocks`, `birth_events`, `herd_free_certificates`
y `cattle_movement_rules`** (migraciones 028, 030, 020) existían en base de datos pero **aún
no estaban registrados en `crud_models`** al corte de 2026-07-29 — se diseñaron y probaron a
nivel de esquema; su exposición vía Meta-CRUD quedó pendiente en esa ronda.
**Actualización v1.10.0:** `herd_free_certificates` ya está registrado (migración 045, ver
más abajo); `cattle_movement_rules` es un catálogo de política global sin `id_company`, no se
registra como modelo CRUD editable del mismo modo — se consulta internamente, no se expone
para edición directa vía frontend.

---

## 🚚 4. Movement & Compliance-Document Subsystem (migrations 039–049, 2026-08-10 to 2026-08-14)

*Añadido en v1.10.0.* Models the real-world livestock movement lifecycle: a PSG as a physical destination/origin
(not merely a certificate), the event log of movements that actually happened, and the
compliance-document chain (REEMO guide, CZM, GBG constancia, state introduction permit,
ownership-transfer letter) that supports an interstate movement in practice.

> ⚠️ **No confundir con `sp_move_livestock` (sección 8, v1.16.0).** Este subsistema (4) es
> el motor de movilización **oficial** SENASICA-REEMO, UPP↔UPP/PSG, con folio y cadena
> documental. La tool MCP `move_livestock` de la sección 8 es un movimiento **interno**,
> intra-UPP (cambio de lote dentro de la misma unidad) — confirmado explícitamente con el
> cliente que son dos conceptos distintos, no una superposición ni un reemplazo parcial de
> este subsistema.

### Design decisions worth preserving (the "why", not just the "what")

* **PSG modeled as a physical facility (`psg_facilities`), not just a license.** The original
  039 design treated PSG purely as a `psg_licenses` row. Client confirmation (real document
  examples) showed a PSG is a place animals are physically transported to and from — the
  license is a separate, related concept (`psg_facilities.psg_license_id`).
* **Movement origin/destination is three-way exclusive** (`chk_origin_exclusive`,
  `chk_destination_exclusive`): exactly one of an internal production unit, an internal PSG
  facility, or an external (non-tenant) destination. `psg_facility_origin_id` was added in
  migration 043 — deliberately absent at first (039), added only once the client confirmed in
  practice that a producer with both a UPP and a PSG stages animals through their own PSG
  before an interstate move (YAGNI honored, then reversed on real evidence, not on
  speculation).
* **`external_destinations.normative_type`** (migration 041) bridges the commercial
  vocabulary (`destination_type`: `THIRD_PARTY_RANCH`/`BUYER`/`SLAUGHTERHOUSE`/`EXPORT`/
  `OTHER`) to the compliance vocabulary (`UPP`/`PSG`/`RASTRO`/`EXPORTACION`) as a column on
  the row, not a hardcoded `CASE` in trigger logic — because a `BUYER` may legally operate as
  any of the four, so the mapping cannot be fixed at the type level for that one value.
  Migration 049 then added `chk_normative_type_fixed_mapping` for the three pairs that *are*
  fixed (`SLAUGHTERHOUSE→RASTRO`, `EXPORT→EXPORTACION`, `THIRD_PARTY_RANCH→UPP`), leaving
  `BUYER`/`OTHER` deliberately unconstrained.
* **Fail-closed multi-tenant isolation via `BEFORE INSERT/UPDATE` triggers**, not a database
  role/RLS mechanism — consistent with the project's existing constraint that `n8n_user` is
  Postgres superuser (see `CLAUDE.md`, deuda técnica). Verified in both environments: a
  cross-tenant movement insert is rejected with an explicit error naming both tenant IDs; a
  same-tenant insert succeeds.
* **`compliance_certificates` extended, not replaced** (migration 044): `movement_event_id`
  (nullable FK) plus `expires_at` were added to the existing table rather than creating a new
  one, since every field a movement document needs (`folio`, `issued_at`, `issuing_officer`)
  already existed. The subject-exclusivity constraint from 013
  (`num_nonnulls(production_unit_id, psg_license_id) = 1`) had to be widened in a follow-up
  migration (046) — it initially made it *impossible* to insert a movement-type certificate at
  all, a real blocking bug rather than a merely-unenforced gap as first described.
* **TB/BR certificates linked via a bridge table, not a direct FK** (migration 045,
  `cattle_movement_event_health_certs`): `herd_free_certificates` models a *time-bound
  status* (`issued_at`/`valid_until`/`is_active`), and the same folio can legitimately support
  several different movements while it remains valid — confirmed by real CZM documents, which
  cite TB/BR folios as references, not as consumed single-use documents.
* **`cattle_identifier_history`** (migration 047): a single generic table
  (`identifier_type` ∈ `FUEGO`/`SINIIGA`/`CHIP`) rather than three parallel tables, populated
  automatically by an `AFTER UPDATE` trigger on `cattle_livestock`
  (`trg_log_identifier_changes`) whenever `numero_fuego`, `rfid_siniiga`, or `electronic_rfid`
  changes. `reason` defaults to `CAPTURE_CORRECTION`; a caller that knows the real reason
  (`LOST`/`REPLACED`/`FOUND_LOOSE_REASSIGNED`) can set `app.identifier_change_reason` (a
  session-local Postgres setting) immediately before the `UPDATE` to enrich the log — optional,
  so no existing load script needed to change. Verified end-to-end against a real animal in
  both environments, including a correctly-skipped `NULL→NULL` no-op update. *(v1.16.0: see
  section 8 — `update_livestock_tag` relies on this same trigger without setting either
  session variable, so every AI-Agent-driven tag change logs with the default reason/no
  `changed_by`.)*

### `cattle_movement_rules` — de borrador a confirmado (migrations 020, 042, 048)

Global catalog (no `id_company`) of permitted UPP↔PSG movements, now populated with real
SENASICA/REEMO business rules obtained directly from the client via a recorded audio
walkthrough (2026-08-11) plus four real REEMO/CZM/permit document examples they provided.

* **Restructured from 8 to 16 rows** (migration 042): the matrix gained `is_interstate` as a
  row dimension, since requirements differ substantially between a same-state and an
  interstate movement of the *same* origin/destination pair — not something a single boolean
  attribute on the pair could express.
* **`PSG → UPP` is permanently disallowed**, confirmed and enforced (`is_allowed = false`,
  `is_confirmed = true`, both interstate variants). Once an animal enters a PSG it can only
  move to another PSG (own or third-party) or exit to `RASTRO`/`EXPORTACION`, never back to a
  UPP. This was the one correction to what migration 020's draft had assumed.
* **Two of the six original open questions (migration 020) are now closed:** individual
  animal vs. batch (resolved by design — see `cattle_movement_event_animals` above, same
  mechanism handles both) and PSG validity semantics (see `requires_valid_psg` note below).
  **Four remain genuinely open**, tracked in `INVENTARIO_COMPLETITUD.md`.
* **`requires_valid_psg` vs. `requires_health_tests` — documented, not redundant** (migration
  048, `COMMENT ON COLUMN` only, no data change): `requires_valid_psg` means the PSG
  facility's *own operating license* must be current
  (`psg_facilities.psg_license_id -> psg_licenses.expires_at`); `requires_health_tests` means
  the *animal's* TB/BR status must be current. Both were set identically for every confirmed
  row in migration 042 under the working assumption they were the same concept — now known to
  be two different checks that happen to coincide on today's confirmed rows, not verified
  independently against real documents yet.
* **`requires_gbg_certificate`** (renamed from `requires_oirsa_certificate` in migration 044):
  whether a GBG (Gusano Barrenador del Ganado) treatment/inspection constancia is required —
  a DINESA-emergency-measure prerequisite for CZM issuance (DOF, Dec 2, 2025; Chiapas and
  Tabasco are SENASICA-listed maximum-risk zones), confirmed applicable to interstate
  movements. Independently web-verified during design, not solely client-asserted.
* **`is_confirmed` remains `false` on 14 of 16 rows**, withheld pending a single outstanding
  question sent to the client: whether `requires_destination_ack` (a two-party
  acknowledgement step at the destination) is needed, or whether today's single-party
  WhatsApp-photo-plus-REEMO-folio workflow is sufficient as-is. **No enforcement is active
  from this table today** — `rule_id` on `cattle_movement_events` remains a stored reference,
  not yet consulted by any validation logic.
* `RASTRO`/`EXPORTACION` rows remain unconfirmed drafts (not covered by the client audio),
  split into interstate/local rows for schema consistency only.

### New Meta-CRUD models (migrations 040, 045, 047)

| Model | Table | Ops | RBAC write | Notes |
|---|---|---|---|---|
| `psg_facilities` | table | SELECT, INSERT, UPDATE, GETONE, GETALL | ADMIN, OWNER | reference catalog |
| `external_destinations` | table | SELECT, INSERT, UPDATE, GETONE, GETALL | ADMIN, OWNER | reference catalog |
| `cattle_movement_events` | table | SELECT, INSERT, UPDATE, GETONE, GETALL | ADMIN, OWNER | editable per client decision — flagged as a candidate for an append-only correction pattern instead, since a REEMO folio is a compliance record; not yet revisited |
| `cattle_movement_event_animals` | table | SELECT, INSERT, UPDATE, GETONE, GETALL | ADMIN, OWNER | bridge, one row per animal per event |
| `herd_free_certificates` | table | SELECT, INSERT, UPDATE, GETONE, GETALL | ADMIN, EDITOR (insert) / ADMIN only (update) | existed since migration 024, never registered until 045 — frontend could not read/write it before this |
| `cattle_movement_event_health_certs` | table | SELECT, INSERT, UPDATE, GETONE, GETALL | ADMIN, OWNER | bridge, TB/BR folios cited per movement |
| `cattle_identifier_history` | table | SELECT, INSERT, GETONE, GETALL (no UPDATE/DELETE) | ADMIN, EDITOR (insert, for rare manual backfill) | populated automatically by trigger; manual INSERT reserved for pre-system historical events |

---

## 🔒 5. Async Authorization Subsystem (2026-07-23 a 2026-09-11)

> Desde la migración 115 hay un tercer tipo de evento, `CAMBIO_ARETE`, que solo se aprueba en el panel. El resto de la sección describe los dos originales.

*Añadido en v1.11.0.* Modela dos eventos irreversibles — baja por mortandad y baja por
venta iniciada desde el Agente IA — como una solicitud pendiente de aprobación humana,
separada en el tiempo de la captura original. Complementa (no reemplaza) el flujo de venta
directa por panel Web (`salida_ganado`, sección 3) y el Movement Subsystem (sección 4): un
movimiento de salida por venta puede originarse aquí o directo, según el canal de captura.

### Design decisions worth preserving

* **El animal no cambia de estado al solicitar, solo al aprobar.** `pending_authorizations`
  guarda el payload completo (JSONB) de la solicitud; `cattle_livestock.current_status`
  permanece intacto hasta que `sp_resolver_autorizacion` invoca el SP real correspondiente.
  Se consideró marcar el animal con un estado intermedio (`RIESGO` u otro) mientras se
  espera — se descartó a propósito para no inventar un valor nuevo en el CHECK de
  `current_status` sin necesidad real.
* **Despachador con whitelist fija, no SQL dinámico.** `sp_resolver_autorizacion` resuelve
  qué SP invocar (`sp_procesar_baja_mortandad` o `sp_procesar_salida_ganado`) vía
  `IF tipo_evento = ... ELSIF ...`, mismo principio de seguridad que la whitelist de
  funciones invocables en Build Query (`call_sp`) — un tipo de evento nuevo requiere tocar
  este SP explícitamente.
* **Vigencia hasta medianoche, no ventana móvil de 24h.** Confirmado con el cliente: una
  solicitud del día se cancela al iniciar el día siguiente, sin importar la hora exacta de
  creación. Un Cron diario (00:05, zona horaria confirmada vía `GENERIC_TIMEZONE` del
  contenedor n8n) marca `EXPIRADO`. `sp_resolver_autorizacion` también revalida la fecha en
  el momento de aprobar (`fecha_solicitud::date < CURRENT_DATE`), por si el Cron aún no ha
  corrido cuando alguien intenta aprobar una solicitud ya vencida.
* **Notificación por correo desacoplada de la creación de la solicitud**, vía sondeo (Cron
  cada 5 minutos sobre `notified_at IS NULL`), no un trigger de base de datos ni un webhook
  síncrono — evita depender de `pg_net`/extensiones adicionales no instaladas.
* **Solo `sp_solicitar_autorizacion` valida el animal e identificador** (mismo patrón de
  desambiguación multi-identificador que `sp_procesar_salida_ganado`: acepta
  `electronic_rfid`/`rfid_siniiga`/`numero_fuego`, rechaza con error explícito si hay más de
  un match). `sp_resolver_autorizacion` no vuelve a tocar la tabla `cattle_livestock`
  directamente — delega por completo en el SP real correspondiente. ⚠️ **Lo que sí NO valida
  por sí solo** (hallazgo v1.16.0, ver sección 8): que la solicitud resuelta pertenezca al
  tenant del usuario que la resuelve — solo vigencia y estado.
* **`mortality_events` con dos campos de email deliberadamente distintos**
  (`reported_by_email`/`authorized_by_email`) — quien reporta una muerte en campo no es
  necesariamente quien tiene autoridad para dar de baja el animal del sistema.
* **Marcado automático de crías dependientes.** Al aprobarse una `BAJA_MORTANDAD`,
  `sp_procesar_baja_mortandad` identifica crías con `mother_id` = el animal fallecido,
  `current_status = 'ACTIVO'` y sin fila en `weaning_events`, y las pasa a `RIESGO` — señal
  de "requiere revisión humana", nunca una decisión automática de destete o descarte.
* **Animales sin identificador físico resueltos por UUID, no por arete** *(v1.12.0)*: la
  cadena completa (`sp_solicitar_autorizacion` → `pending_authorizations.livestock_id` →
  `sp_resolver_autorizacion` → `sp_procesar_baja_mortandad`/`sp_procesar_salida_ganado`)
  acepta `livestock_id` como alternativa a los 3 identificadores físicos. Habilitado por la
  tool MCP `find_calf_by_dam`, que busca crías sin arete/fuego/chip por madre + ventana de
  90 días. Ver `DATABASE_SCHEMA.md` para el detalle SQL completo.
* **`tenant_id` en llamadas MCP no es un límite de confianza garantizado — solo
  prompt-enforced** *(hallazgo v1.12.0)*: durante las pruebas de `find_calf_by_dam`, el
  Agente envió `tenant_id` de una empresa real (5) en vez del tenant correcto de la
  conversación (3), pese a que la resolución de tenant del workflow ya lo tenía correcto en
  contexto — el LLM lo ignoró al construir esa llamada específica. Mitigado reforzando el
  prompt (valor literal del tenant justo antes del diccionario de herramientas, no solo en
  la regla general), pero sigue siendo una garantía de prompt, no de arquitectura — el
  workflow MCP server corre aislado, sin acceso directo al contexto de sesión del workflow
  que lo invoca, así que no hay forma simple de inyectarlo por expresión de n8n en su lugar.
  Deuda técnica de arquitectura abierta, ver `CLAUDE.md`. **Sigue sin resolverse en v1.16.0
  — las 8 tools nuevas de la sección 8 heredan exactamente el mismo riesgo, sin excepción.**

### Pantalla Web: `/admin/autorizaciones`

* Protegida con `roleGuard(['ADMIN'])`, mismo patrón que `/admin/tenants` y los catálogos
  globales (sección de Meta-CRUD arriba).
* Dos pestañas: **Pendientes** (con cuenta regresiva a medianoche, botones Aprobar/Rechazar
  con modal de confirmación) e **Historial** (solo lectura, badges por estado).
* Consume el gateway `v6/crud` directamente — `pending_authorizations` expone `SELECT,
  GETALL, GETONE` con un `join` declarativo hacia `cattle_livestock` (categoría/especie
  embebidos, sin llamada adicional); la resolución (Aprobar/Rechazar) invoca el modelo
  `resolver_autorizacion` (`call_sp`).
* ⚠️ **Desde v1.16.0 existe una segunda puerta de entrada al mismo flujo**, por chat
  (`list_pending_requests`/`review_pending_request`, ver sección 8) — ambas comparten el
  mismo `sp_resolver_autorizacion` subyacente, solo cambia el canal de invocación.

Ver `DATABASE_SCHEMA.md`, sección "Mortality & Async Authorization Subsystem", para el DDL
completo de `pending_authorizations` y `mortality_events`.

---

## 🔒 Modelos del Subsistema de Autorización Asíncrona y Catálogos Globales (v1.11.0)

| Modelo | Tabla / Función | Ops | RBAC | Notas |
|---|---|---|---|---|
| `cattle_breed_catalog` | tabla (global, sin tenant_id) | SELECT,INSERT,UPDATE,DELETE,GETONE,GETALL | ADMIN exclusivo | pesos objetivo por raza |
| `cattle_lifestage_catalog` | tabla (global, sin tenant_id) | SELECT,INSERT,UPDATE,DELETE,GETONE,GETALL | ADMIN exclusivo | transiciones de categoría, `requiere_validacion_peso` |
| `mortality_events` | tabla | SELECT,INSERT,GETALL,GETONE | ADMIN,EDITOR select/insert; ADMIN update/delete | detalle rico, análogo a `birth_events`/`weaning_events` |
| `baja_mortandad` | función `sp_procesar_baja_mortandad` | INSERT únicamente | ADMIN | modelo atípico, mismo patrón que `salida_ganado` |
| `pending_authorizations` | tabla | SELECT,GETALL,GETONE (sin INSERT/UPDATE directo) | ADMIN exclusivo | escritura solo vía los 2 SPs siguientes; `joins` hacia `cattle_livestock` |
| `solicitar_autorizacion` | función `sp_solicitar_autorizacion` | INSERT únicamente | ADMIN,EDITOR | crea la solicitud, no muta `cattle_livestock`; acepta `livestock_id` como identificador alternativo desde v1.12.0 |
| `resolver_autorizacion` | función `sp_resolver_autorizacion` | INSERT únicamente | ADMIN | `sp_requires_tenant = false`; despachador |

*(la fila anterior cierra la tabla del subsistema de autorización; `register_birth_event`, tabla siguiente, no pasa por `pending_authorizations` — es evento rutinario, sin autorización diferida)*

### Herramienta MCP `register_birth_event` — validada en producción 2026-09-16

| Modelo | Función | Ops | RBAC | Notas |
|---|---|---|---|---|
| `register_birth_event` | `sp_register_birth_event` (versión de 13 parámetros) | tool MCP, sin registro directo en `crud_models` (invocada vía nodo `postgresTool` en `v6/MCP Server Cattle`, no vía el gateway REST `v6/crud`) | filtrado por rol en el propio prompt del Agente | ver `DATABASE_SCHEMA.md`, sección Birth Subsystem, para las dos versiones sobrecargadas del SP y la lógica de resolución de ubicación |

**Validación end-to-end confirmada (2026-09-16):** Chat Web y WhatsApp, incluyendo caso de
madre sin ubicación asignada y madre con estatus distinto a `PREÑADA`. Una limitación de
diseño confirmada durante la prueba sigue abierta (ver `CLAUDE.md` Regla 11): resolución de
nombre de UPP por texto libre cuando el tenant tiene varias UPPs reales. La segunda
limitación identificada entonces (reporte de mortandad para animales sin identificador
físico) **quedó resuelta en v1.12.0** — ver tabla siguiente.

### Herramienta MCP `find_calf_by_dam` — validada en producción 2026-09-18/19

| Modelo | Función | Ops | RBAC | Notas |
|---|---|---|---|---|
| `find_calf_by_dam` | query directa (`executeQuery`, no invoca un SP) sobre `cattle_livestock`/`birth_events` | tool MCP, mismo patrón de registro que `register_birth_event` (sin `crud_models`) | filtrado por rol en el propio prompt del Agente | busca crías sin `rfid_siniiga`/`numero_fuego`/`electronic_rfid` (los 3 `NULL`) nacidas de una madre dada en los últimos 90 días; su resultado alimenta `livestock_id` en `log_mortality_event`/`request_livestock_sale` |

**Validación end-to-end confirmada (2026-09-18/19):** WhatsApp, tenant 3 ("Pista de
Hielo"), ambos flujos (mortandad y venta) probados con crías reales sin identificador. Ver
`DATABASE_SCHEMA.md`, sección "Reporte de eventos para animales sin identificador físico",
para el detalle completo, incluyendo el hallazgo de aislamiento multi-tenant encontrado y
corregido durante estas pruebas.

**Nota operativa sobre pruebas de tools MCP con panel "Test":** el panel de prueba de
un nodo `postgresTool` ejecuta contra la base de la credencial configurada en el nodo,
sin distinguir si el n8n desde el que se abre es la instancia local o la de producción.
Como ambas instancias comparten la misma credencial de Postgres en este proyecto, una
prueba lanzada "por error" desde la pestaña equivocada del navegador escribe en
producción igual que cualquier otra invocación real — confirmado por incidente real
durante el desarrollo de esta herramienta, revertido manualmente sin dejar rastro. Mitigado
en adelante con un tenant ficticio dedicado a pruebas (ver `CLAUDE.md`, Regla 11).

**Mismo riesgo confirmado en el panel "Chat" interno de n8n** *(v1.12.0)*: al depurar
`find_calf_by_dam`, una ejecución lanzada desde el panel de Chat del editor de n8n
(distinto del panel "Test" de un nodo individual) resultó en un `tenant_id` de una empresa
real (5) en la llamada a la herramienta — no porque el panel esté ligado a otra base de
datos, sino porque no pasa por el flujo real de resolución de tenant (`Resolver Tenant`/
`Validar Token`) del canal de producción (WhatsApp/Chat Web). Cualquier prueba de un Agente
IA debe hacerse por el canal real (WhatsApp o la app Chat Web), nunca desde el panel de
Chat interno del editor de n8n, precisamente por esta razón. **Regla seguida sin excepción
durante las pruebas de las 8 tools nuevas de v1.16.0 — ver sección 8.**

---

## 🔐 6. File Storage Security (`upload-file`, hardened 2026-08-13)

*Añadido en v1.10.0.* `upload-file` (`infrastructure/upload-file`, not previously documented anywhere in this
repo) is the self-hosted file service backing `compliance_documents` — a deliberate
architecture decision ("Sovereign Media Service") to avoid dependency on external temporary
links, predating this delta.

**State before this work:** fully public and unauthenticated. `POST /upload` accepted files
from any caller; `GET /uploads/:filename` served any file to any caller indefinitely;
filenames were `Date.now()`-based (sequential, guessable). Given `compliance_documents` will
store real identification credentials (confirmed by a client-provided "Cesión de Derechos"
document example), this was flagged as a real exposure risk, not a theoretical one.

**Solution: reuse the existing `n8n-jwt-service` trust infrastructure**, rather than invent a
parallel signed-URL scheme. Both `POST /upload` and `GET /uploads/:filename` now require
either:
1. A valid user JWT (`Authorization: Bearer <token>`), verified **locally** against the same
   `JWT_SECRET` already used by `jwt-service` — no network round-trip per request, which is
   the point of JWT over an opaque session token.
2. The shared `INTERNAL_SECRET` (`x-internal-secret` header), for trusted backend callers
   (n8n workflows) acting without a logged-in user — mirrors the exact two-tier trust model
   `jwt-service` itself already uses for `/generate-token`.

Additional hardening: filenames are now cryptographically random (32 bytes), not
timestamp-based; SHA-256 is computed server-side on upload and returned in the response
(`sha256_hash`, `original_name`, `mime_type`, `size_bytes`, `uploaded_by`) — these map
directly to `compliance_documents` columns, so **no schema migration was needed** for this
part. Secrets moved from the versioned `docker-compose.yml` to a git-ignored `.env`.

**`core-auth` extended (0.0.1 → 0.0.2)** to keep the frontend working with this change:
`apiUrl_upload` added to `AuthEnvironmentConfig` and to `authInterceptor`'s protected-APIs
check (optional field, additive, non-breaking for consumers like `hotel_app` that don't
upload files). Without this, the frontend's functional interceptor would never attach the
JWT to `upload-file` requests, since it only matched `apiUrl_crud`/`apiUrl_ai` before.

**⚠️ Operational note, not yet closed as of this delta:** during hardening, the real
`INTERNAL_SECRET` value was pasted in plaintext into a chat session used for this work (twice)
and must be treated as compromised. Rotation was instructed but **not confirmed completed**
as of 2026-08-14 — verify `INTERNAL_SECRET` (and consider `JWT_SECRET`) have been rotated in
both `n8n-jwt-service` and `upload-file`, in both the local mirror and the production VPS,
before treating this subsystem as fully secured.

**⚠️ Also flagged, not resolved:** `n8n-jwt-service`'s `/verify-token` endpoint receives an
`internal_secret` header from the n8n `Verify Token` node but never validates it — the check
exists only on `/generate-token`. Not a security regression (nothing currently depends on
`/verify-token` rejecting a missing/wrong internal secret), but an inconsistency worth
closing.

**⚠️ Deployment note:** `agro-erp`'s `environment.ts` is regenerated from scratch on every
Plesk Git deployment action (not a persisted file) — the deployment command itself had to be
updated to include `apiUrl_upload` in its `echo` string, or the field would be silently
dropped on every future deploy regardless of what's committed to `app.config.ts`.


---

## 🎙️ 7. WhatsApp Voice-Input Digit Sanitization & Cattle Event Audit View (2026-09-22)

*Added in v1.13.0.* Two related pieces of work from the same session: a production bug fix
in the WhatsApp Agent's voice-input handling, and a new read-only audit view born directly
from that bug's discovery.

### Design decisions worth preserving

* **Digit-reassembly is not a task to delegate to the LLM.** Whisper transcribes spoken
  digit sequences one digit at a time, separated by spaces (`"9 9 9 9 8 8 8 8 7 7"`). The
  original `systemMessage` for the WhatsApp Agent (Regla 2, "SANITIZACIÓN DE ARETES")
  instructed the model to manually strip spaces and reassemble the identifier before calling
  `get_livestock_info` — confirmed in production (execution #699966) to drop a digit under
  this instruction (`"9999888877"` → `"999988877"`), a token-counting/reassembly task the
  model is structurally unreliable at, independent of model size. **Fix:** sanitization moved
  to a deterministic regex (`\d(?:\s+\d){2,}` → collapsed) in the `Set Prompt Final` node of
  `v6/WhatsApp Agent Cattle`, upstream of the Agent — the LLM never sees the spaced-out form.
  Text input (typed, not dictated) never had this bug, since it arrives already contiguous.
* **The system prompt was simplified, not just supplemented**, once sanitization moved
  upstream — Regla 2 now tells the model the identifier already arrives clean and instructs
  it not to re-clean or reinterpret it, rather than layering a second (redundant, and
  previously the buggy one) cleaning instruction on top of the code-level fix.
* **The audit view exists because of this bug, not despite it.** `vw_cattle_event_log`
  (migration 060, `CREATE OR REPLACE VIEW`, idempotent) was built as a direct response to
  needing a way to manually verify that voice-reported events (weight, health, birth) landed
  correctly in the database — a general-purpose QA mechanism for the WhatsApp Agent's
  writes, not a one-off verification script for this incident alone.
* **Read-only, no new write path.** The view is a `UNION`-style projection over
  `cattle_weight_logs`, `cattle_health_logs`, and `birth_events` keyed by `livestock_id`,
  tagged with `event_type` (`PESO`/`SALUD`/`NACIMIENTO`) and `tenant_id`. Registered in
  `crud_models` with `allowed_ops = {SELECT,GETALL,GETONE}` only — consistent with how other
  audit-style views in this project (`vw_cattle_kpi`, `vw_cattle_lot_history`) are exposed.
  ⚠️ **Extendida en v1.16.0 (migración 063)** con 4 ramas más — ver sección 8.

### New Meta-CRUD model

| Model | Table/View | Ops | RBAC | Notes |
|---|---|---|---|---|
| `cattle_event_log` | `vw_cattle_event_log` (view, migration 060, extendida migración 063 — v1.16.0) | SELECT, GETONE, GETALL (no write) | read access per existing dashboard role gates | combines weight/health/birth/breeding/deworming/castration/lot-movement by `livestock_id`; consumed by the "Cattle Event Log" tab in `main-dashboard` (`agro-erp`), con filtro y agrupación por Lote agregados en v1.Unreleased |

**Verification (2026-09-22):** applied and verified against both LOCAL and PRODUCTION
(`n8n-enterprise-db`, `hosting3m_db` — same single Postgres instance shared with n8n, per
Regla 7 de `CLAUDE.md`). Migration applied via the standard runbook: pre-migration
`pg_dump -Fc` backup, `md5sum` integrity check after `scp` transfer, container/database
confirmed via `docker ps`/`\dt` before touching production.

---

## 🐂 8. Gestión Avanzada de Hato vía Agente IA (2026-10-03 a 2026-10-04)

> ⚠️ `update_livestock_tag`, descrita abajo, **se retiró el 2026-11-27**. La reemplazan `assign_livestock_identifier`, `request_tag_change` y
> `cancel_tag_change` (migraciones 114 a 116): poner o cambiar un arete pide autorización. Ver [`DATABASE_SCHEMA.md`](DATABASE_SCHEMA.md), "Identifier change control".

*Añadido en v1.16.0.* Ocho herramientas MCP nuevas (`v6/MCP Server Cattle`), probadas de
punta a punta en PRODUCCIÓN por el canal real de chat (WhatsApp/Web Chat), siguiendo el
mismo flujo de trabajo establecido en este proyecto: clonar un nodo `postgresTool`
funcionando, reemplazar nombre + `toolDescription` + `query` + `queryReplacement`, probar
una por una contra el canal real, corregir con los logs reales de ejecución de n8n (nunca
confiando solo en el texto del chat), documentar al final.

### Design decisions worth preserving

* **`move_livestock` modela un movimiento interno, no el oficial.** Confirmado
  explícitamente con el cliente: cambiar de lote dentro de la misma UPP es un concepto
  distinto del motor de movilización SENASICA-REEMO (sección 4) — `move_livestock` no toca
  `cattle_movement_events` ni ninguna tabla de ese subsistema, solo
  `cattle_livestock.lot_id` e `historico_movimientos`. Se decidió deliberadamente NO
  intentar unificar ambos motores en esta ronda.
* **Resolución de lote por `ILIKE` parcial, con el chequeo de ambigüedad como red de
  seguridad.** El Agente IA extrae nombres de lote de frases en español de forma
  inconsistente ("el 110" vs. el nombre real "El 110"), igual que ya se documentó para
  `find_calf_by_dam`/UPP por texto libre (sección 5). En vez de exigirle al LLM una extracción
  exacta (tarea en la que ya se sabe que falla, ver sección 7), se relajó el match a `ILIKE
  '%...%'` y se delegó la seguridad al chequeo de "más de un match → error", mismo principio
  usado en toda la cadena de desambiguación multi-identificador de este proyecto desde
  v1.0.0 (`sp_procesar_salida_ganado`).
* **Dos bugs reales de n8n, no de PL/pgSQL, encontrados en las 8 tools a la vez** — ambos ya
  se habían visto antes en este proyecto por separado, pero nunca juntos ni documentados como
  patrón recurrente de n8n hasta ahora:
  1. **`queryReplacement` sin el delimitador `{{ }}`:** el campo `options.queryReplacement`
     de un nodo `postgresTool` debe envolverse en `{{ (() => {...})() }}`; sin el wrapper,
     n8n trata el campo como texto literal y lo separa ingenuamente por comas. Confirmado
     con una prueba aislada (`[3]` hardcodeado seguía fallando como el string literal
     `"[3]"`). Corregido en las 8 tools copiando el patrón ya correcto de
     `find_livestock_by_criteria`.
  2. **El tipo declarado en `$fromAI` debe coincidir con el casteo intermedio de la query,
     no con el tipo final de la columna:** `$fromAI(key, desc, 'number', null)` rompe la
     validación de schema de n8n en cuanto el LLM manda `null`
     (`Expected number, received null`) — la llamada nunca llega a Postgres. Si la query
     castea `$N::text` antes de `::numeric`/`::date` (patrón ya establecido en este
     proyecto), el `$fromAI` debe declararse `'string'`. Afectó tanto a las tools nuevas
     como a `register_livestock_purchase` (tool preexistente, ver más abajo).
* **`void_event` es genérico por whitelist, no por SQL dinámico sin restricción** — mismo
  principio de seguridad que el despachador de `sp_resolver_autorizacion` (sección 5): una
  whitelist fija de 3 nombres de tabla (`cattle_breeding_events`/`cattle_deworming_events`/
  `cattle_castration_events`), nunca un nombre de tabla tomado del LLM sin validar.
  **Trade-off aceptado conscientemente, no descubierto después:** al ser genérico y
  table-agnostic, no revierte efectos secundarios sobre `cattle_livestock` (ej. categoría
  tras anular una castración) — corregir eso requeriría lógica específica por tipo de
  evento, perdiendo la ventaja de un único mecanismo genérico. Decisión de producto
  pendiente, no un bug a corregir de inmediato.
* **`review_pending_request` agrega una validación de seguridad que el SP subyacente no
  tiene.** Hallazgo real durante esta sesión: `sp_resolver_autorizacion` (sección 5) valida
  vigencia y estado de una solicitud, pero no valida que pertenezca al tenant de quien la
  resuelve. En vez de modificar el SP compartido con el panel Web (riesgo de romper ese
  flujo, fuera del alcance de esta sesión), la validación de propiedad por tenant se agregó
  como una capa extra en la query SQL de la tool MCP, antes de invocar el SP — mismo patrón
  de "envolver, no modificar" ya usado en otros puntos de este proyecto cuando tocar el
  componente compartido es más riesgoso que envolverlo.

### Nuevas herramientas MCP

| Tool | Mecanismo | Alcance / notas |
|---|---|---|
| `move_livestock` | `UPDATE cattle_livestock SET lot_id = ...` + `INSERT historico_movimientos` (`'TRASLADO'`) | intra-UPP únicamente; ver "Design decisions" arriba |
| `list_pending_requests` | `SELECT` directo sobre `pending_authorizations WHERE estado = 'PENDIENTE'` | lectura, sin SP propio |
| `review_pending_request` | wrapper SQL + `sp_resolver_autorizacion` | agrega validación de propiedad por tenant (ver arriba) |
| `log_breeding_event` | `INSERT cattle_castration_events`… *(sic, ver nota)* `cattle_breeding_events` | ver `DATABASE_SCHEMA.md` para columnas observadas |
| `log_deworming_event` | `INSERT cattle_deworming_events` | ver `DATABASE_SCHEMA.md` |
| `update_livestock_tag` | `UPDATE cattle_livestock SET <identificador> = ...` + `INSERT historico_movimientos` (`'CAMBIO_ARETE'`, nuevo valor de CHECK) | dispara `trg_log_identifier_changes` automáticamente (sección 4) |
| `log_castration_event` | `INSERT cattle_castration_events` + `UPDATE cattle_livestock.category` en la misma transacción | ver nota sobre `cattle_lifestage_catalog` en `DATABASE_SCHEMA.md` |
| `void_event` | `INSERT event_voids` contra whitelist de 3 tablas | no revierte `cattle_livestock` — ver "Design decisions" |

*(tabla corregida de una nota de transcripción: `log_breeding_event` inserta en
`cattle_breeding_events`, no en `cattle_castration_events` — dejado explícito aquí para
evitar confusión al leer este archivo.)*

Las 8 son tools MCP puras (nodos `postgresTool` en `v6/MCP Server Cattle`) — **no están
registradas en `crud_models`**, mismo patrón que `register_birth_event`/`find_calf_by_dam`
(sección 5) y sujetas al mismo contrato (punto 7 de la sección 2 de este archivo).

### `register_livestock_purchase` — 3 bugs reales corregidos (tool preexistente, no nueva de v1.16.0)

* No tiene un SP propio — es SQL inline en el campo Query del nodo n8n. Documentado aquí por
  haber sido depurada en la misma sesión que las 8 tools nuevas, con el mismo bug de tipos
  `$fromAI`/`null` descrito arriba (parámetro `current_weight_kg`).
* Ver `DATABASE_SCHEMA.md`, bajo `cattle_livestock`, para el detalle completo de los 3 fixes
  (inferencia de UPP desde el lote, el bug de tipos + peso inventado por el Agente, y la
  validación de identificador duplicado).

### Verificación

**Probadas de punta a punta en producción** (WhatsApp/Web Chat, tenant 3 "Pista de Hielo" y
transacciones reales confirmadas por el cliente), siguiendo la misma disciplina ya
establecida en este proyecto: cada bug se confirmó leyendo el log de ejecución real de n8n,
nunca confiando solo en lo que el chat mostró al usuario. Ver `CHANGELOG.md`, sección
`[Unreleased]`, para el detalle de cada prueba individual.

**Hallazgos de seguridad/diseño que quedan como deuda técnica, sin resolver en esta
versión** (ver `CLAUDE.md` para el detalle completo de cada uno):
* `tenant_id`/`user_email` en las 15 tools MCP previas + estas 8 (23 en total) siguen
  dependiendo solo de refuerzo de prompt, no de un mecanismo arquitectónico verificable
  (mismo hallazgo de la sección 5, sin cambios en v1.16.0).
* `void_event` no revierte efectos secundarios sobre `cattle_livestock`.
* No existe una tool MCP de **consulta** de historial de reproducción/desparasitación/
  castración — las 8 tools nuevas son todas de escritura.

---

## 🌴 9. Palm Plantation Structure (migration 080, 2026-10-17)

Company → plantation → lot → row, served only by `v6/CRUD` (the `v5` allowlist admits only the 9
hotel models). Full schema, triggers, procedures and error codes: `DATABASE_SCHEMA.md`, "Palm
Plantation Subsystem". Business rules: `CLAUDE.md`, Rule 18.

### New Meta-CRUD models
| Model | Table / procedure | Ops | Write roles |
|---|---|---|---|
| `agri_variety_catalog` | `agri_variety_catalog` (global) | SELECT, GETONE, GETALL, INSERT, UPDATE | ADMIN |
| `agri_plantations` | `agri_plantations` | SELECT, GETONE, GETALL, INSERT, UPDATE | ADMIN, OWNER |
| `agri_lots` | `agri_lots` | SELECT, GETONE, GETALL, INSERT, UPDATE | ADMIN, OWNER |
| `agri_rows` | `agri_rows` | SELECT, GETONE, GETALL, UPDATE (no INSERT: rows only via `sp_agri_bulk_create_rows`) | ADMIN, OWNER (update of `row_number`/`is_active`/`notes`/`metadata`) |
| `agri_row_census_history` | `agri_row_census_history` | SELECT, GETONE, GETALL | — |
| `agri_lot_summary` / `agri_plantation_summary` | `vw_agri_lot_summary` / `vw_agri_plantation_summary` | SELECT, GETONE, GETALL | — |
| `agri_set_default_plantation` | `sp_agri_set_default_plantation` (`call_sp`) | INSERT | ADMIN, OWNER |
| `agri_bulk_create_rows` | `sp_agri_bulk_create_rows` (`call_sp`) | INSERT | ADMIN, OWNER |
| `agri_record_row_census` | `sp_agri_record_row_census` (`call_sp`) | INSERT | ADMIN, OWNER, EDITOR |

### Design decisions worth preserving
* **No `id` in `allowed_fields`** for any `agri_*` model: the `insert` upsert (`ON CONFLICT (id) DO
  UPDATE`) can never reach an existing row because the id is always generated by the database.
  `getone`/`update` keep working by id: Build Query reads the primary key from `body.id`/`fields.id`
  without checking `allowed_fields`, and `update` adds `AND id_company = <x-tenant-id>` (commit
  `1809a46`). Verified by curl in LOCAL (2026-10-17): a client-sent `id` and `id_company` are ignored.
* **Fields that only procedures change** are kept out of `allowed_fields` (`is_default`,
  `planting_positions`, `alive_plants`, `last_census_date`) and the database rejects direct changes,
  so the gateway, future Agent tools and ad-hoc SQL all go through the same rules.
* **Tenant equality is enforced twice:** friendly `BEFORE` triggers plus composite FKs `(parent,
  id_company)`.
* **Role is checked inside each procedure** (`fn_agri_actor_role` over active `user_companies`), in
  addition to `crud_models.allowed_roles_insert`, so a future MCP tool cannot bypass it.
* Gateway behaviors confirmed while testing: an `update` that matches no row answers `error:true`
  ("No se actualizó ningún registro"); a `getone` without a match still answers `error:false` with
  empty data; an `update` with no writable field fails in Build Query and answers HTTP 200 with an
  empty body.

### Build Query change (`v6/CRUD`)
Only `spConfigByModel` changes: `sp_agri_set_default_plantation`, `sp_agri_bulk_create_rows` and
`sp_agri_record_row_census`, all with `tenantPosition: 0` and `actorEmailField: 'actor_email'` (actor
always from the verified JWT). Build Query fingerprint with this change on top of `main` (`3a6fa5c`):
`0aedcb746972f5a767b2d4c73ef898f4`; it changes when the v1.18.1 upsert hotfix lands on top of it.

### `users` model: read-only through the gateway (migration 119)
* The `users` model is read-only through the gateway (`allowed_ops` = `SELECT`, `GETALL`, `GETONE`; insert, update and delete roles `NONE`); account management uses the `sp_access_*` procedures (migration 073, Regla 17). `allowed_fields` keeps `tenant_id` (it scopes the company listing in `Build Query`) and no longer lists `password`, `role` or `is_active`. Database only; the row stays registered and `119_rollback.sql` restores it from `crud_models_backup_20261202_119`.

### Tenant-scoped insert upsert (`v6/CRUD`, v1.18.1)
* The `insert` upsert never writes tenant columns, and for models with a tenant column its `DO UPDATE`
  carries `WHERE <table>.<tenant> = EXCLUDED.<tenant>` (EXCLUDED always holds the header tenant). An `id`
  of another company's row matches nothing; Build Query flags the statement `require_row` and Normalize
  Data answers `error:true` when it returns 0 rows. The `DO NOTHING` paths (`users`, PK-only inserts) keep
  `error:false` with 0 rows.
* `companys` insert never takes `id_company` (it is both PK and tenant column) and is a plain `INSERT`.
* Fingerprints: Build Query `856b743c27c3dabb10d2a3b5fcb00b18`, Normalize Data
  `b7741e5edb892a7a6898c731871331eb` (before: `0aedcb74…`, `05153e7f…`).

## 🌴 10. Agricultural Expenses and Palm Chat (migrations 081–083)

Migration 081 adds the agricultural expense domain alongside, not inside, livestock finance:
`agri_expenses` belongs to a plantation/lot and uses company-scoped categories; `sp_agri_record_expense`
captures expenses, `sp_agri_void_expense` records a reasoned void, and
`sp_agri_expense_balance` serves financial totals. Capture is permitted to ADMIN, OWNER and EDITOR;
voids and amount-bearing reads are restricted to ADMIN/OWNER. The Angular surface is
`/agricultura/gastos`; route and component definitions are in `src/app/features/agriculture/`.

Migration 082 adds `fn_reject_palm_company` (P0094) as a domain boundary for livestock chat tools.
Migration 083 adds the `sp_agri_chat_*` wrapper layer for Web Chat and WhatsApp. The wrappers
resolve company membership and role in SQL and call the 080/081 procedures; the n8n artifacts are
under [`workflows/09-MCP-Agent-Cattle/v6/`](../../../../workflows/09-MCP-Agent-Cattle/v6/).
The release and deployment evidence for 083 is recorded in `CHANGELOG.md`; the migration files
alone are not deployment evidence.

## 🐄 11. Reproduction and CFDI integration boundaries (migrations 084–093)

The livestock Angular route file declares `/ganaderia/dashboard`, `/ganaderia/inventario` and
`/ganaderia/pesajes`; it does not declare separate routes for the SQL tools below.

* **084–090 — reproduction:** 084 adds the derived-birth-date type/view/functions and read tools;
  085 adds empadre settings, append-only entries and separate void records; 086 adds per-company
  uterine-code mappings and append-only palpation details; 087 adds validated and historical birth
  procedures and birth voids; 088 adds a guarded one-time service-to-birth link; 089 disables the
  legacy `nacimiento` Meta-CRUD row without deleting it; 090 adds constrained meanings to uterine
  codes. The procedures use the `sp_repro_*` namespace where defined, and migrations 088/090 also
  replace `sp_log_breeding_event`, `sp_void_event` and existing reproduction tool bodies.
* Reproduction MCP tool JSON and phase notes are versioned in
  [`workflows/09-MCP-Agent-Cattle/v6/`](../../../../workflows/09-MCP-Agent-Cattle/v6/).
  As of 2026-11-02, production state checks verify 084–088 and 090 as applied; 089 remains
  optional and pending. The MCP and agent exports are verified against production as recorded in
  [`REPRO_PRODUCTION_RUNBOOK.md`](./REPRO_PRODUCTION_RUNBOOK.md).
* **091–093 — CFDI:** `sp_company_tax_id_set` manages receiver RFCs;
  `sp_expense_invoice_register` writes invoice metadata; 092 adds draft creation, preview and
  confirmation procedures; 093 replaces the register function to support conditional RFC
  registration on confirmation. `expense_invoices.expense_id` points to `cattle_expenses`, not
  `agri_expenses`. Migrations 091–093 are
  in production (`README.md`, migration table); the header of the 091 file keeps its original LOCAL note. The source flow is in `v6_ai_chat_cattle.json`, `v6_MCP_Server_Cattle.json` and
  `microservices/cfdi-service`; the Angular route files do not declare a CFDI screen. Do not
  infer end-to-end validation or deployment from the presence of these files.

See `docs/DATABASE_SCHEMA.md` for exact table columns, constraints, void/append-only rules and
procedure contracts for migrations 080–093.

## 💰 12. Palm sales screen (frontend of migrations 104, 105 and 107)

* **Route and access.** `agricultura/ventas` (lazy, `agriculture.routes.ts`) behind `palmSalesGuard`; the sidebar flag is `palmSales` in `shared/utils/menu-visibility.util.ts`. The rule is **ADMIN of the ACTIVE palm company**
  (`canManageSales` in `utils/sale.util.ts`, role from `tenantService.activeTenant()`, never the JWT role). OWNER is not included, unlike the expense screens: the models `agri_sales`, `agri_sale_balance`, `agri_sale_void` and the
  procedures accept `ADMIN` only. Each component re-checks the role live and requests nothing otherwise.
* **Structure.** `sales/sale-page` (tabs and a refresh token), `sales/sale-balance` (Resumen) and `sales/sale-list` (list, detail, void dialog), built from the shared `exp-*` components of the expenses screens.
* **Data.** `getSales` (model `agri_sales`, limit 2000, `sort_by sale_date`, client filter by `id_company`, phantom rows stripped), `getSalesBalance` (`call_sp agri_sale_balance`, optional ids as `null`) and `voidSale`
  (tenant-scoped `getone` first, then `call_sp agri_sale_void {sale_id, reason}`). The company and the actor e-mail are never in the payload.
* **Procedure answers.** `sp_agri_void_sale` answers `{status}` without `success`; `interpretStatusSpResponse` (`utils/agri.util.ts`) treats `OK` and `ALREADY_VOID` as final and maps `NOT_FOUND`, `FORBIDDEN`,
  `NOT_PALM`, `INVALID_REASON` and any unknown status to fixed Spanish texts (the procedure messages carry no accents and are not shown).
* **Dates and instants.** `sale_date` is a date that arrives as an ISO timestamp at 06:00Z: only `String(value).slice(0, 10)` is used (no `Date`, no `date` pipe). `created_at` and `voided_at` are `timestamptz`, so they are
  real instants and are shown with `formatInstantInCdmx`; `formatAuthorizationTimestamp` is not used for them because it undoes the shift of naive-UTC columns and would show them six hours early.
* **Void reason.** 5 to 300 characters after turning control characters (line breaks included) into spaces and trimming, as the procedure does; the expense validator (500) is not reused.
* **Variation.** Like the expenses: a second balance call for the comparable previous range (`comparisonFor`); the quarter or year in progress has no comparison.

## 💰 13. Palm dashboard: income vs. expense block

* **Where.** Inside the expense overview of `dashboard/components/palm-dashboard/` (it shares the period and scope selectors); the pure rules live in `utils/income-expense.util.ts`.
* **Access.** `canSeeBalance = canManageSales(role of the active company)`, i.e. ADMIN only. The expense overview keeps its own ADMIN/OWNER rule, so an OWNER sees the expenses but the sales are never requested. Fail-closed:
  no company or no permission means no request; both figures are cleared on a company or role change.
* **Data.** Sales: `getSalesBalance` (`sp_agri_sales_balance`) with the dates, grain and plantation of the expense plan and the lot always null. Expenses: the current-period balance the overview already loads. Totals always come from the
  database; the client only subtracts the two totals, in integer cents (`toCents`, `netBalance`), and formats with `formatMoney` / `formatSignedMoney`.
* **No half balance.** `buildIncomeExpense` returns a balance only when both figures exist, are finite and both answers carry the requested `date_from` / `date_to`; `balanceAvailability` turns every other case into a status and a short
  Spanish reason ("No se pudieron cargar las ventas.", "...los gastos.", "Las cifras no corresponden al mismo periodo.", "Elige una plantación para ver el balance."). Each figure has its own loading and error signal.
* **Races.** The sales request uses the same `seq` / `live()` guard as the expense requests, so an answer of a previous selection or company is dropped; the range check is a second defense.
* **Basis of the figures.** Sales are the voucher total (taxes included) by voucher date; expenses are the amount as captured, by the captured date, with no tax breakdown. Neither procedure filters test records, so in a test company both sides include them.
  The block is labelled "Cifra orientativa, no es un resultado contable".

## 🧭 14. Cross-cutting rules set on 2026-12-24 and 2026-12-25

One rule per topic, each implemented in more than one layer. Changing one place without the others brings the original bug back.

| Rule | Places that must agree | Guard |
|---|---|---|
| "Today" is the `America/Mexico_City` day | `todayInMexicoCity()` / `daysSinceInMexicoCity()` (app), `fn_livestock_chat_today()` (database), the `HOY ES` line of both agent prompts, `register_ranch_expense` | Specs with a simulated clock at 18:00 and midnight; [`FECHAS_Y_ZONA_HORARIA.md`](./FECHAS_Y_ZONA_HORARIA.md) |
| The herd excludes `VENDIDO`, `BAJA_MORTANDAD`, `FINALIZADO` and `BAJA_DEPURACION_DATOS` | `INACTIVE_HERD_STATUSES` (`herd-status.util.ts`), `count_livestock`, `list_lots` | `tests/test_herd_count_tools.mjs` in CI |
| The tool, not the model, decides what is missing in an expense and writes the summary | `register_ranch_expense`; the section D6 of both prompts | `tests/test_ranch_expense_tool.mjs` in CI |
| The PII key lives only inside the database | `agro_private.pii_keys`, read by `fn_pii_key()` | `122_state_check.sql` |

**Why these choices**

* **Day.** Stored instants stay in UTC and are converted when read (`fn_event_ts_cdmx()`, migration 067). Only "today" and calendar dates use
  the Mexico City day. Storing local time in the agent tools would shift them twice in the event log.
* **Herd.** `BAJA_MORTANDAD` is set when the request is approved. While it is pending the animal keeps its status and still counts.
* **Expenses.** With `confirmed="false"` the tool returns a preview and writes nothing. The Sí/No is enforced by the prompt only: unlike the
  animal intake tools there is no `preview_hash`, so the server cannot prove that the user confirmed.
* **PII key.** It was generated inside the database, so nobody has seen it. `n8n_user` is a superuser and can read it; moving it to a KMS is separate work.
  Backups made before migration 122 still open with the old, published key.

**Deployment.** A merge to `main` publishes the app: a server timer checks every 5 minutes
([`panel_autodeploy`](../../../../docs/ops/panel_autodeploy/README.md)). The order is always database, n8n, frontend. Steps: [`OPERACION.md`](./OPERACION.md).
