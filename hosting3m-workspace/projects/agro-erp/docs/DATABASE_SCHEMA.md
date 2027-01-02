# 🗄️ Database Schema & Baseline (v2)

**Historial de versiones documentado en este archivo:**
- Línea base (`v2`) — Cattle Management Subsystem original
- v1.9.0 (2026-07-27 a 2026-07-29) — Regulatory Registry Subsystem; corrección de
  `cattle_livestock` (identificación) y `sp_procesar_salida_ganado`
- v1.10.0 (2026-08-10 a 2026-08-14) — Movement Subsystem; Identifier History Subsystem;
  extensión de `compliance_certificates`
- v1.11.0 (2026-07-23 a 2026-09-11) — Global Parametrization Catalogs; Mortality & Async
  Authorization Subsystem; documentación retroactiva de `weaning_events` y comportamiento
  completo de `sp_register_birth_event` (ya existían en producción, sin documentar); corrección
  de `cattle_livestock.category` (no es un ENUM real de Postgres)
- v1.11.1 (2026-09-16) — *[entrada retroactiva, nunca agregada a este archivo]* Herramienta
  MCP `register_birth_event` validada en producción — ver `ARCHITECTURE.md` para el detalle
  completo de esta versión.
- v1.12.0 (2026-09-18 a 2026-09-19) — Reporte de mortandad/venta para animales sin
  identificador físico (`find_calf_by_dam`, `livestock_id` agregado a
  `sp_solicitar_autorizacion` / `sp_procesar_baja_mortandad` / `sp_procesar_salida_ganado` /
  `sp_resolver_autorizacion`); documentación retroactiva del overload de 4 parámetros de
  `sp_procesar_salida_ganado` (existía en producción desde v1.9.0, nunca documentado);
  corrección de `sp_solicitar_autorizacion` en este archivo (la firma documentada estaba
  desactualizada — ya tenía `livestock_id` en producción antes de esta versión); hallazgo y
  corrección de un caso real de incumplimiento de aislamiento multi-tenant en el Agente IA
- v1.13.0 (2026-09-22) — Nueva vista `vw_cattle_event_log` (migración 060) que combina
  `cattle_weight_logs`/`cattle_health_logs`/`birth_events` por animal, para auditoría
  manual de eventos capturados por el Agente IA de WhatsApp; sin cambios de esquema en las
  3 tablas fuente. Ver `ARCHITECTURE.md` y `CLAUDE.md` para el fix de sanitización de
  identificadores dictados por voz de esta misma versión (sin impacto en este archivo, es
  un cambio de n8n, no de base de datos).
- v1.16.0 (2026-10-03 a 2026-10-04) — Gestión Avanzada de Hato vía Agente IA: tres tablas
  nuevas de evento (`cattle_breeding_events`, `cattle_deworming_events`,
  `cattle_castration_events`), tabla genérica de anulación (`event_voids`); extensión del
  `CHECK` de `historico_movimientos.tipo_movimiento` para incluir `CAMBIO_ARETE`; corrección
  de un bug real en `sp_move_livestock` (`'TRASLADO_LOTE'` → `'TRASLADO'`, y match de lote
  por `ILIKE` parcial en vez de exacto); migración 063 de `vw_cattle_event_log` (4 ramas
  `UNION ALL` nuevas: `REPRODUCCION`/`DESPARASITACION`/`CASTRACION`/`TRASLADO`+
  `CAMBIO_ARETE`); tres bugs reales corregidos en `register_livestock_purchase` (SQL inline
  en n8n, no un SP) — inferencia de UPP desde el lote, bug de tipos `number`/`null` en
  `current_weight_kg`, validación de identificador duplicado.
- v1.17.0 (2026-10-16) — Órdenes de venta (migración 074): `sale_orders`,
  `pending_authorizations.sale_order_id`, `sp_solicitar_venta_orden` (por aretes o por lote),
  una sola solicitud PENDIENTE por animal (trigger + índice único parcial), `notified_at` versionada

> ⚠️ **Nota de higiene de documentación (2026-08-14):** el `schema.sql` versionado en el
> repo **no refleja ninguna tabla ni columna de v1.10.0** (verificado: cero coincidencias
> para `cattle_identifier_history`, `requires_gbg_certificate`,
> `cattle_movement_event_health_certs`, `chk_normative_type_fixed_mapping`,
> `compliance_certificates_type_subject_check`). Regenerar con `pg_dump --schema-only`
> contra producción antes de usarlo como referencia de diagnóstico — mismo patrón de
> desactualización ya señalado en `CLAUDE.md`, regla 7, y van tres veces. **El mismo patrón
> aplica ahora también a las tablas de v1.16.0** (`cattle_breeding_events`,
> `cattle_deworming_events`, `cattle_castration_events`, `event_voids`) — documentadas aquí
> a partir de las pruebas reales de esta sesión, no de una captura de `pg_dump` formal.
> Confirmar con `pg_dump --schema-only` antes de usar esta sección como referencia exacta
> de columnas/constraints.

## 📌 Core Directives
* **RDBMS:** PostgreSQL
* **Security:** Tenant isolation via `tenant_id` (`companys.id_company`).
* **Primary Keys:** UUID v4 default for high-concurrency environments.
* **Gateway `users` model (migration 119):** the users model is read-only through the gateway (`allowed_ops` `SELECT`, `GETALL`, `GETONE`; `allowed_fields` `id`, `names`, `lastname`, `email`, `phone`, `tenant_id`, `created_at`); account management uses the `sp_access_*` procedures. The row stays registered; a copy of the previous row is kept in `crud_models_backup_20261202_119`.

## 🏗️ Cattle Management Subsystem

### `cattle_livestock` (Core Entity)
Registry of biomass with embedded compliance rules.
* `id` (UUID, PK)
* `tenant_id` (INT, FK -> `companys`)
* `rfid_siniiga` (VARCHAR, UNIQUE) - Official SINIIGA ear tag. Format confirmed 2026-07-29:
  10 digits, EE + 4 + 4, where EE is the INEGI state code (07 Chiapas, 27 Tabasco).
  Validated by `fn_has_official_ear_tag()`. ⚠️ In practice this is the identifier that
  actually covers the herd: 262 of 270 animals (97%, verified in production 2026-07-29)
  carry no `electronic_rfid` at all. *(corregido en v1.9.0 — la premisa original decía lo
  contrario)*
* `electronic_rfid` (VARCHAR, UNIQUE) - Documented as the primary operational key (rumen
  bolus / subcutaneous microchip), and is what `sp_procesar_salida_ganado` keys on. In
  practice only 8 of 270 animals carry one. Pending client decision: whether to tag the
  full herd or shift the operational key to `rfid_siniiga`. *(corregido en v1.9.0)*
* `numero_fuego` (VARCHAR) - Physical brand/iron mark identifier, i.e. the traditional
  fire-branded number, distinct from `brand_id` (ownership brand, see below). Capture is
  NOT uniform across tenants: 100% present in tenant 5, 0% in tenant 6
  (company 6). Do not assume presence when designing sort/search on this field. *(añadido en
  v1.9.0)*
* `brand_id` (UUID, FK -> `brand_registrations`, nullable) - Ownership brand. Independent
  of `production_unit_id`: an animal may stand in one holder's unit while belonging to the
  other holder. Inherited automatically from the dam via `fn_inherit_brand_from_mother`
  (trigger on INSERT/UPDATE of `mother_id`/`brand_id`); an explicit value always wins over
  inheritance. Populated for 0 of 270 animals as of 2026-07-29 — no source exists to infer
  it retroactively; requires a physical field pass. *(añadido en v1.9.0)*
* `mother_id` (UUID, FK -> `cattle_livestock` self-reference, nullable) - Dam. Field
  notebooks record every birth as "parió <dam tag> - <dam fire number> - <calf sex/brand>",
  so lineage exists on paper back to 2023 and is not yet loaded into the database. Populated
  automatically going forward by `sp_register_birth_event` when the dam is resolved. Also the
  reference used by `sp_procesar_baja_mortandad` (v1.11.0) to find and flag dependent calves
  when a dam dies. *(añadido en v1.9.0, uso extendido en v1.11.0)*
* `paddock_id` (UUID, FK -> `production_unit_paddocks`, nullable) - Current paddock.
  Guarded by `fn_guard_livestock_paddock()`: a paddock belongs to exactly one production
  unit, and the trigger rejects assigning it to an animal standing in a different unit.
  *(añadido en v1.9.0)*
* `lot_id` (UUID, FK -> `production_unit_lots`, nullable) - Current administrative lot
  (distinct from `paddock_id`, see `production_unit_lots` below for that distinction).
  Updated by `sp_move_livestock` (v1.16.0, intra-UPP lot transfers via the AI Agent) and by
  the Lotes admin screen (v1.15.0). ⚠️ **Not exposed by any Meta-CRUD model nor by
  `vw_cattle_kpi`** — the frontend lot filter/count derives it indirectly via
  `vw_cattle_kpi.lot_name` matched by name, not by this column directly (see "Módulo de
  administración de Lotes por UPP" in `CHANGELOG.md`, v1.Unreleased known limitations).
* `production_unit_id` (UUID, FK -> `production_units`, nullable) - Real FK that replaces
  the free-text `upp_origen` as the authoritative link to a UPP. Guarded by
  `fn_guard_livestock_production_unit()` (fail-closed against cross-tenant assignment).
  `upp_origen` is retained as a denormalized label, kept in sync via migration 023, but is
  no longer the source of truth. *(añadido en v1.9.0)*
* `business_model` (ENUM: CRIA, ENGORDA, REPRODUCCION)
* `category` (VARCHAR + CHECK constraint — **no es un ENUM real de Postgres**, confirmado
  vía `pg_type` el 2026-09-09, corrigiendo la documentación previa que lo listaba como
  ENUM): VACA, TORO, NOVILLO, NOVILLONA, BECERRA, BECERRO, BECERRO_TORETE *(añadido en
  v1.11.0, ver más abajo)*, BUFALA, BUFALO, BUCERRO, BUCERRA, BORREGO, BORREGA, CABALLO,
  YEGUA, POTRO, POTRANCA, CABALLO_CASTRADO *(destino de `log_castration_event`, v1.16.0, al
  castrar un `CABALLO`)*. Alterable vía `ALTER TABLE ... DROP/ADD CONSTRAINT` (no
  `ALTER TYPE`, precisamente porque no es un ENUM). El CHECK es global a toda la plataforma
  multi-tenant — incluye categorías equinas no usadas por este cliente, compartidas con
  otro tenant de la suite.
* `current_status` (ENUM: ACTIVO, EN_TRANSITO, VENDIDO, BAJA_MORTANDAD, PREÑADA, VACÍA, DESARROLLO, RIESGO, FINALIZADO, CUARENTENA)
* `birth_date` (DATE)
* `current_weight_kg` (NUMERIC 10,2) - Auto-updated via trigger.
* `metadata` (JSONB) - Flexible attribute bag for vertical-specific data not worth normalizing.
  Used by `register_livestock_purchase` (ver más abajo) para `source`/`purchase_price`/
  `seller_name`/`purchase_date`/`notes` de una compra.
* `species` (VARCHAR, Default: 'BOVINO')
* `upp_origen` (VARCHAR) - Origin ranch / cost center (e.g. "UPP Ejemplo"). Automatically set to `NULL` on exit (`VENDIDO`) by `sp_procesar_salida_ganado`. ⚠️ **`sp_procesar_baja_mortandad` (v1.11.0) deliberadamente NO limpia este campo** — a diferencia de venta, se conserva para permitir análisis de mortalidad por lote/UPP.
* `tb_test_date` / `br_test_date` (DATE) - Compliance metrics. Regulatory validity window: 60 days.

#### `register_livestock_purchase` — alta por compra (SQL inline en n8n, no un SP; 3 bugs reales corregidos en v1.16.0)

*A diferencia del resto de las tools MCP de este archivo, `register_livestock_purchase` no
invoca una función PL/pgSQL — es un `INSERT` armado directamente en el campo Query del nodo
`postgresTool` de `v6/MCP Server Cattle`. Documentado aquí porque afecta directamente esta
tabla, no por tener un SP propio que documentar.*

* **Bug 1 — UPP no inferida del lote:** cuando el usuario solo menciona el lote destino
  (sin nombrar la UPP), `production_unit_id` quedaba `NULL` y el trigger
  `fn_guard_livestock_production_unit()`/de consistencia UPP↔lote rechazaba el alta.
  Corregido resolviendo `production_unit_id` también desde la UPP propietaria del lote
  resuelto (`production_unit_lots.production_unit_id`) cuando no se da UPP explícita.
* **Bug 2 — tipo `current_weight_kg` y peso inventado:** el parámetro opcional de peso se
  declaraba `$fromAI(..., 'number', null)` pese a que la query lo castea `$N::text` antes de
  `::numeric` — n8n rechaza la llamada completa (`Expected number, received null`) antes de
  que llegue a Postgres en cuanto el LLM omite el peso. El síntoma visible en producción era
  más grave que el error técnico: el Agente **inventaba** un peso (120kg, luego 100kg) en
  vez de omitirlo. Corregido cambiando el tipo declarado a `'string'` (igual que el resto de
  parámetros opcionales de esta tool) y reforzando el `toolDescription` para prohibir
  explícitamente estimar el peso.
* **Bug 3 — sin validación de identificador duplicado:** el `INSERT` no comprobaba si
  `rfid_siniiga` ya identificaba a otro animal del tenant (en cualquiera de las 3 columnas:
  `rfid_siniiga`, `electronic_rfid`, `numero_fuego`) — permitía registrar un segundo animal
  con un arete ya usado. Corregido con una CTE `duplicate_check` + `AND NOT EXISTS (...)` en
  el `WHERE` del `INSERT`. Confirmado en producción: repetir un arete ya registrado hace que
  el `INSERT` no inserte ninguna fila (0 filas, sin error — el Agente lo reporta como
  rechazo de negocio).
* Las 3 correcciones están **verificadas en producción** con pruebas reales (ver
  `CHANGELOG.md`, sección `[Unreleased]`, para el detalle completo de cada prueba).

### `cattle_weight_logs` (Telemetry)
* `id` (UUID, PK)
* `livestock_id` (UUID, FK -> `cattle_livestock`, `ON DELETE CASCADE`)
* `weight_kg` (NUMERIC 10,2) - Triggers `update_current_weight()` on insert.
* `log_date` (TIMESTAMP)
* `source_device` (VARCHAR) - Identifies the originating scale/RFID reader (IoT ingestion). Values observed in practice include `'AI_Agent'`, `'BIRTH_EVENT'` and `'WEANING_EVENT'` (both *añadido en v1.11.0* documentation, see Birth/Weaning Subsystems below) in addition to physical device identifiers.

### `cattle_health_logs` (Sanitary Events)
* `id` (UUID, PK)
* `livestock_id` (UUID, FK -> `cattle_livestock`, `ON DELETE CASCADE`)
* `event_type` (VARCHAR) - e.g. `PALPACION`, vaccination, diagnosis.
* `description` (TEXT)
* `medicines_json` (JSONB) - Non-relational dosage/treatment payload.
* `event_date` (TIMESTAMP)
* Immutable by design: exposed via Meta-CRUD as `SELECT, INSERT, GETALL` only (no `UPDATE`/`DELETE`, for audit integrity).

### `cattle_expenses` (Opex Tracking)
* `id` (UUID, PK)
* `tenant_id` (INT, FK -> `companys`)
* `livestock_id` (UUID, FK -> `cattle_livestock`, `ON DELETE SET NULL`)
* `health_event_id` (UUID, FK -> `cattle_health_logs`, `ON DELETE SET NULL`) - Optional link to the sanitary event that generated the cost.
* `expense_date` (DATE), `category` (VARCHAR), `amount` (NUMERIC 12,2), `quantity` (NUMERIC 10,2), `unit_measure` (VARCHAR), `description` (TEXT), `receipt_url` (TEXT)

### `cattle_task_evidence` (Field Audit Trail)
* `id` (UUID, PK)
* `livestock_id` (UUID, FK -> `cattle_livestock`, `ON DELETE SET NULL`)
* `task_name` (VARCHAR), `evidence_url` (TEXT)
* `status` (ENUM: PENDIENTE, COMPLETADO, RECHAZADO)
* `uploaded_by` (VARCHAR)

### `cattle_tenants` (Ranch / Organization Catalog)
* `id` (UUID, PK)
* `tax_id` (VARCHAR), `name` (VARCHAR)
* `org_type` (ENUM: GANADERO, UNION, GOBIERNO)
* Reserved for `ADMIN`-only writes; `SELECT` open to `ADMIN, EDITOR`. *(Before migration 118; see the note below.)*
* ⚠️ **DEPRECATED (migration 010, 2026-07-27).** *(añadido en v1.9.0)* Single row, generic RFC
  (`XAXX010101000`), zero foreign keys referencing it in the entire schema. Not dropped
  (production-safety guardrail): retained read-only. Meta-CRUD model downgraded to
  `{SELECT,GETONE,GETALL}`, `allowed_roles_insert/update/delete = NONE`. `org_type` was
  migrated to `companys.org_type` (CHECK: GANADERO/UNION/GOBIERNO, nullable for
  non-livestock tenants).
* **Gateway model disabled (migration 118):** the model is disabled (`allowed_ops '{}'`, the four `allowed_roles_*` set to `NONE`); its row stays registered and no client calls it through the gateway. The table is untouched. A copy of the previous row is kept in `crud_models_backup_20261201_118`; `118_rollback.sql` restores it.

### `historico_movimientos` (Movement Audit Log)
* `id` (UUID, PK)
* `livestock_id` (UUID, FK -> `cattle_livestock`)
* `electronic_rfid` (VARCHAR)
* `tenant_id` (INT)
* `tipo_movimiento` (VARCHAR + CHECK `historico_movimientos_tipo_check`: VENTA,
  BAJA_MORTANDAD, TRASLADO, REVERSION *(añadido en migración 025, ver "Compensating
  reversal" más abajo)*, CAMBIO_ARETE *(añadido en v1.16.0, migración ad-hoc
  `ALTER TABLE ... DROP/ADD CONSTRAINT`, aplicada LOCAL y PRODUCCIÓN mismo turno)*).
* `upp_origen_anterior` (VARCHAR) - Snapshot of the ranch of origin at the moment of the movement.
* `lot_origen_anterior` (`varchar(100)`, nullable) — nombre del lote antes de la salida (migración 059). `vw_cattle_lot_history` expone el más
  reciente por animal; modelo de solo lectura `cattle_lot_history`.
* `fecha_registro` (TIMESTAMP)
* `notes` (TEXT) — *(añadido en v1.11.0)* usado por `sp_procesar_baja_mortandad` para
  resumir causa y descripción; el detalle rico vive en `mortality_events` (ver más abajo).
  *(v1.16.0)* También usado por `sp_move_livestock` (resumen de lote origen/destino) y por
  `update_livestock_tag` (resumen de identificador anterior/nuevo, `tipo_movimiento =
  'CAMBIO_ARETE'`) para quedar visibles en `vw_cattle_event_log` (migración 063).
* Write-only side effect of `sp_procesar_salida_ganado` (`VENTA` case), de
  `sp_procesar_baja_mortandad` (`BAJA_MORTANDAD` case, *añadido en v1.11.0*), de
  `sp_move_livestock` (`TRASLADO` case, *v1.16.0 — originalmente escribía el valor inválido
  `'TRASLADO_LOTE'`, corregido a `'TRASLADO'`, ya permitido desde la línea base*) y de
  `update_livestock_tag` (`CAMBIO_ARETE` case, *v1.16.0*); not exposed as a direct Meta-CRUD
  model.

### `agriculture_telemetry` (Agriculture Module - Hybrid Table)
* `id` (UUID, PK)
* `tenant_id` (INT, FK -> `companys`)
* `zone_name` (VARCHAR), `activity_type` (VARCHAR)
* `execution_date` (TIMESTAMP)
* `telemetry_data` (JSONB, GIN-indexed) - Drone/sensor payloads without a rigid schema.
* Not yet registered in `crud_models`; reserved for the Agriculture domain rollout.

---

## 🧬 Global Parametrization Catalogs (v1.11.0)

*Añadido 2026-07-23 en adelante.* Catálogos globales (sin `tenant_id`) de estándares
zootécnicos, poblados progresivamente con datos validados directamente con el cliente vía
un documento de validación formal.

**Principio rector, aplica a todo el subsistema:** la edad es un disparador de revisión,
nunca el criterio determinante de una transición de categoría por sí sola — el sistema debe
cruzar edad + peso real antes de promover un animal, nunca promover solo por edad.

### `cattle_breed_catalog`
* `id` (UUID, PK), `especie` (VARCHAR, CHECK: BOVINO/BUFALO/BORREGO)
* `raza_grupo`/`raza_variante` (VARCHAR, `raza_variante` nullable — no todas las razas
  tienen subdivisión). `UNIQUE (especie, raza_grupo, raza_variante)` +
  `UNIQUE (especie, raza_grupo) WHERE raza_variante IS NULL`.
* `peso_adulto_hembra_kg`/`peso_adulto_macho_kg` (NUMERIC, CHECK > 0)
* `pct_peso_primer_servicio` (NUMERIC, default 65.00 — ajustado a 70.00 tras validación
  real del cliente)
* `edad_min_pubertad_meses` (NUMERIC, nullable) — **orientativo, nunca determinante por sí
  solo**.
* `dias_gestacion_promedio` (INTEGER)
* `created_at` (TIMESTAMP)
* ⚠️ **Procedencia de datos mixta, sin columna que lo distinga todavía:** las filas
  `CEBU/Brahman Rojo`, `CEBU/Nelore`, `DROUGHTMASTER/Puro`, `DROUGHTMASTER/Cruza` fueron
  primero pobladas con valores de captura preliminar (lista recuperada de una imagen,
  2026-08-11, pesos de captura aleatoria) y **corregidas** el 2026-09 con los valores del
  documento de validación formal firmado por el cliente (rangos de peso → punto medio, %
  primer servicio, edad). La fila `Otras / Sin especificar` es un fallback explícito para
  razas no listadas. No existe columna `fuente_dato`/`confianza` para distinguir
  programáticamente cuáles filas están validadas y cuáles no — deuda técnica abierta, ver
  `CLAUDE.md`.

### `cattle_lifestage_catalog`
* `id` (UUID, PK), `especie` (VARCHAR, CHECK: BOVINO/BUFALO/BORREGO/EQUIDO)
* `categoria_origen`/`categoria_destino` (VARCHAR, CHECK contra la misma lista de valores
  válidos de `cattle_livestock.category` — duplicado intencional del CHECK, no una FK, ya
  que `category` no es un tipo enumerado real referenciable)
* `edad_min_meses` (NUMERIC, CHECK > 0) — mínimo orientativo de revisión, no un disparador
  automático de promoción.
* `requiere_validacion_peso` (BOOLEAN, default `true`) — si `true`, la transición real
  además requiere que el peso del animal alcance `pct_peso_primer_servicio` de
  `cattle_breed_catalog` para su raza. `Becerra→Novillona` y `Becerro→Novillo` son `false`
  (dependen solo de destete); `Novillona→Vaca` y `BecerroTorete→Toro` son `true`.
* `notas` (TEXT, nullable), `created_at` (TIMESTAMP)
* `UNIQUE (especie, categoria_origen, categoria_destino)`,
  `CHECK (categoria_origen <> categoria_destino)`.
* **Rama macho corregida (2026-09):** la transición original `NOVILLO → TORO` era
  biológicamente incorrecta — un Novillo (macho castrado, destinado a engorda) nunca se
  convierte en reproductor. Eliminada y reemplazada por dos filas: `BECERRO →
  BECERRO_TORETE` (designación del ganadero en destete, no depende de peso) y
  `BECERRO_TORETE → TORO` (edad placeholder 16 meses, ⚠️ pendiente confirmación específica
  para machos — ver `CLAUDE.md`, deuda técnica).
* Valores confirmados con el cliente (especie BOVINO; Búfalo/Borrego quedan sin filas
  todavía — este cliente solo maneja Bovino en la práctica): destete 5 meses, etapa
  reproductiva (femenina) 16 meses.
* ⚠️ **Sin fila para `CABALLO → CABALLO_CASTRADO` (v1.16.0):** `log_castration_event` aplica
  la transición de categoría directamente en código SQL, sin consultar este catálogo — la
  castración equina no pasa por `requiere_validacion_peso` ni por ninguna regla de edad/peso
  aquí. Consistente con que `cattle_lifestage_catalog` nunca cubrió especie `EQUIDO` en la
  práctica (ver nota arriba: "Búfalo/Borrego quedan sin filas todavía").

---

## 🏛️ Regulatory Registry Subsystem (SENASICA-SINIIGA)

*Añadido en v1.9.0.* Introduced to model the client's real padrón: N production units per tenant,
two title holders, two independent ownership brands, and the SENASICA-SINIIGA compliance
lifecycle. Deployed to production 2026-07-27 through 2026-07-29 (migrations 010-030).

### `livestock_producers` (Producer / Holder)
* `id` (UUID, PK), `id_company` (INT, FK -> `companys`, `ON DELETE CASCADE`)
* `full_name`, `producer_role` (TITULAR / SOCIO / REPRESENTANTE)
* `curp_enc`/`rfc_enc` (BYTEA, pgcrypto) + `curp_hash`/`rfc_hash` (SHA-256, equality lookup
  without decrypting). Written exclusively via `sp_upsert_producer_pii()`.
* **Encryption key (migration 122, in production since 2026-12-24):** `fn_pii_key()` reads the active key from
  `agro_private.pii_keys`, generated inside the database. Never write the key in a function, view, workflow
  or file, and never register that table in `crud_models`.
* **Deliberately replicated per tenant, not global.** The same physical person (confirmed:
  some holders have title across multiple tenants) gets one
  row per tenant. A shared global producer row would be a cross-tenant PII leak by design.
* Partial unique index: exactly one active TITULAR per tenant.

### `production_units` (UPP)
* `upp_code` (CHECK `^\d{2}-\d{3}-\d{4}-\d{3}$`), unique among active units.
* `state_code`/`municipality_code` — GENERATED from `upp_code` (INEGI encoding). Read-only.
* `total_surface_ha`, `is_partial_surface` (constancia distinguishes "Total" from "Parcial").
* `surface_matrix` (JSONB, GIN) — verbatim SENASICA grid `[riego,temporal] × 6 conceptos`.
  Never normalized/corrected: real constancias are internally inconsistent (one unit
  declares 42.00 ha total with every concept cell at 0.00) and a sum-CHECK would reject the
  client's own official document.
* `grazing_surface_ha` — GENERATED (agostadero + praderas + cultivos forrajeros).
  ⚠️ Currently 0.00 for all 4 loaded units (either NULL matrix or all-zero grid): treat as
  "not available" in any UI, never as a literal zero divisor for stocking-rate math.
* `registry_status` (ACTIVA/BLOQUEADA/SUSPENDIDA/BAJA) — distinct from `is_active`.
  BLOQUEADA means the unit exists and its history stays queryable but cannot move
  livestock (client-confirmed real state for the company 8 unit, 2026-07-29).
* `fire_brand_patent` — links to `brand_registrations` by patent number where known
  (e.g. a loaded UPP carries a patent matching brand `R`'s municipal registry).
* **Editable desde el panel Web (v1.Unreleased, ver `CHANGELOG.md`):** nombre, clave UPP,
  estado, municipio y localidad. `state_code`/`municipality_code` y `surface_matrix` quedan
  deliberadamente fuera del formulario (generados / transcripción verbatim del documento
  oficial, respectivamente).

### `production_unit_lots` (Lote administrativo) — previamente indocumentada

*Documentada por primera vez en v1.11.1 (existía desde antes, sin documentación); uso
ampliado en v1.16.0.*

* `id` (UUID, PK), `id_company` (INT) — tenant-scoped.
* `production_unit_id` (UUID, FK -> `production_units`).
* `lot_name` (VARCHAR) — único por UPP entre lotes activos (`uq_lot_name_per_unit`,
  case-insensitive), **no único por tenant**: dos UPPs del mismo tenant pueden tener un lote
  con el mismo nombre. ⚠️ Esto es la base del hallazgo señalado en `CHANGELOG.md` sobre el
  filtro de lote de la Bitácora: filtra por **nombre**, no por `id`, y hoy ningún tenant
  repite nombre de lote entre sus propias UPPs (verificado 2026-10-04) — si eso cambiara,
  ambos lotes se mezclarían en ese filtro.
* `tenencia` (VARCHAR, CHECK, valores observados: PROPIA/RENTADA — u otros, no
  completamente enumerados en esta sesión), `lessor_name` (VARCHAR, nullable) — solo
  poblado cuando `tenencia = 'RENTADA'` (`production_unit_lots_lessor_only_if_rented_check`).
* `is_active` (BOOLEAN) — no hay `DELETE` físico, solo baja lógica. Desactivar un lote **no**
  limpia `cattle_livestock.lot_id` de los animales asignados a él (limitación conocida,
  documentada en `CHANGELOG.md`).
* **Sin datos en producción hasta v1.9.0** ("`production_unit_lots` está vacía en
  producción al 2026-09-16"); poblada progresivamente desde v1.15.0/v1.16.0 conforme se usa
  el módulo de administración de lotes y la tool `move_livestock`.
* **Consumida por `sp_register_birth_event` (v1.9.0+, `p_lot_id`), `sp_move_livestock`
  (v1.16.0, resuelve destino vía `ILIKE '%...%'` parcial sobre `lot_name`, no exacto — ver
  más abajo) y por el módulo de administración de Lotes (frontend, v1.15.0).**

### `psg_licenses` (Prestador de Servicios Ganaderos)
* Belongs to the **person**, not the predio — operational, gates livestock movement.
* `psg_code` (CHECK `^\d{2}-\d{3}-\d{4}-P\d{2}$`), unique **per tenant** (deliberate: the
  same PSG legitimately replicates across a titular's several tenants).
* `expires_at` nullable — constancias print no expiry; resolved via `fn_psg_validity_status()`
  with a per-tenant default window (`companys.metadata->>'psg_validity_months'`, default 12).

### `compliance_certificates` (Folio History) — append-only, extended migrations 044/046

*Extendido en v1.10.0 — reemplaza la entrada original de v1.9.0.*

* `certificate_type` — 8 values total: the original 3 unit-registration types
  (`PGN_UPP_REGISTRATION`/`PGN_UPP_UPDATE`/`PGN_PSG_UPDATE`) plus 5 movement-document types
  added in migration 044: `REEMO_TRANSIT_GUIDE`, `CZM_MOVEMENT_CERTIFICATE`,
  `GBG_TREATMENT_CERTIFICATE`, `STATE_INTRODUCTION_PERMIT`, `OWNERSHIP_TRANSFER_LETTER`
  (cesión de derechos — used for same-owner interstate UPP-to-UPP movements per a March 2026
  SCJN ruling, Controversia Constitucional 216/2025, that removed some state-level movement
  *permit* requirements but left property/possession documentation requirements intact; that
  ruling's general applicability beyond the Nayarit case it addressed is a legal question
  outside this schema's scope — the client independently confirmed the Tabasco/Chiapas state
  introduction permit is still required in current practice regardless).
* `movement_event_id` (UUID, FK -> `cattle_movement_events`, nullable, migration 044) — links
  a certificate to the specific movement it supports.
* `expires_at` (TIMESTAMPTZ, nullable, migration 044) — every movement-document type observed
  in real examples carries a short validity window, typically 5 days from issuance.
* **Subject constraints, corrected in migration 046** (the original migration-044 rollout had
  a real gap, not merely an unenforced one):
  * `compliance_certificates_single_subject_check`: widened from
    `num_nonnulls(production_unit_id, psg_license_id) = 1` to
    `num_nonnulls(production_unit_id, psg_license_id, movement_event_id) = 1`. Before this
    fix, it was **impossible** to insert any movement-document type at all without also
    forcing an unrelated `production_unit_id`/`psg_license_id` — a blocking bug present from
    044 through 046, not caught until the follow-up review.
  * `compliance_certificates_type_subject_check` (new, 046): ties each `certificate_type` to
    its correct subject — the 3 `PGN_*` types must use `production_unit_id`/`psg_license_id`
    (never `movement_event_id`); the 5 movement-document types must use `movement_event_id`
    exclusively.
* No UPDATE/DELETE: a re-issued constancia is a new row, never an edit.

### `compliance_documents` (File Custody) — append-only
* Polymorphic (`entity_type` + `entity_id`, no FK — integrity enforced at the write path).
* `storage_key` (external object, outside the web root), `sha256_hash` (integrity proof).
* Resolved only via an authenticated endpoint validating `id_company` against
  `user_companies`. **0 files archived as of 2026-07-29** — structure exists, nothing loaded.
* El servicio de almacenamiento que respalda esta tabla (`upload-file`) se endureció con
  autenticación JWT/`INTERNAL_SECRET` en v1.10.0 — ver `ARCHITECTURE.md`, sección "File
  Storage Security", para el detalle. Sin cambios de esquema en esta tabla por ese trabajo.

### `livestock_census_snapshots` (Declared Census) — append-only
* Point-in-time declared headcount from a constancia. Reconciliation against
  `cattle_livestock` is deliberately **out of scope** (client decision): declared and
  biometric inventory diverge for legitimate reasons (unregistered births, capture lag).

### `herd_free_certificates` (Dictamen de Hato Libre)
* Scoped to the **production unit** (the whole herd is certified as a unit), one row per
  `disease` (TB / BR — issued and expire independently).
* Consulted by `sp_procesar_salida_ganado` (migration 024) as the exemption path for the
  60-day lot-test window. **0 certificates loaded as of 2026-07-29** — this is the single
  largest driver of the low movement-readiness figure (5/270 animals).
* **Registered in `crud_models` as of migration 045** *(añadido en v1.10.0)* (existed in
  schema since migration 024 but was never exposed via Meta-CRUD before — the frontend could
  not read or write it until this). `is_active` toggling restricted to `ADMIN` only (not
  `EDITOR`), since deactivating a sanitary certificate is a sensitive action.
* Linked to specific movements via the bridge table `cattle_movement_event_health_certs`
  (see Movement Subsystem below), not a direct FK — the same certificate legitimately
  supports multiple movements during its validity window. *(añadido en v1.10.0)*

### `brand_registrations` (Fierro Marcador) — GLOBAL catalog, not tenant-scoped
* A registered branding iron is publicly filed with the state (SEDAFOP in Tabasco), and the
  client requires **consolidated financial reporting by brand across tenants** — the reason
  this catalog is deliberately global, unlike the tenant-scoped registry tables above.
* `owner_curp_enc`/`owner_curp_hash` — same encrypt-and-hash pattern as `livestock_producers`.
* Confirmed real state (2026-07-29): brand `R` (rancho brand, state registry number on file) is fully documented; brand `aR` (a second holder's own title) is registered
  with the state but its credential has not been supplied — row exists, marked incomplete.
* `fn_apply_birth_brand_inheritance()` resolves the brand on a `birth_events` row from
  either a resolved `dam_id` or a free-text `dam_fire_number` match, so capture from a field
  notebook does not require the dam to already be linked.

### `production_unit_paddocks` (Potreros)
* Scoped to a `production_unit_id`: "potrero 2" only means something inside its own UPP.
* `cattle_livestock.paddock_id` tracks current location only — no occupancy history yet
  (paddock rotation is a larger feature, out of scope for v1.9.0).

### `birth_events` (Parto)
* Mirrors the field-notebook shape exactly: `dam_ear_tag`/`dam_fire_number` as **free text**
  (deliberately not a hard FK — dams may lack a tag, and the client confirmed fire numbers
  can repeat by capture error), `calf_sex`, `calf_brand_id` (defaults via inheritance),
  `calf_id` **nullable** because the calf is born untagged and linked only later, once
  ear-tagged (notebooks show this as a separate event, sometimes weeks after birth).
* `dam_id` (nullable FK) is filled in once a human disambiguates the free-text reference
  against the herd — never inferred automatically on a duplicate fire number.
* Source for backfill: field notebooks (2023-2026) and a historical 2020 births spreadsheet (417 births,
  not yet loaded).
* Ver la sección "Birth Subsystem" más abajo (*añadido en v1.11.0*) para el comportamiento
  completo de `sp_register_birth_event`, previamente indocumentado.

### `cattle_movement_rules`
* **Ver la sección "Movement Subsystem" más abajo.** *(nota añadida en v1.10.0 — esta tabla
  vivía documentada aquí como borrador sin desplegar; la entrada completa y actualizada
  ahora vive junto al resto del subsistema de movimientos para no duplicar contenido.)*

---

## 🚚 Movement Subsystem (SENASICA-REEMO, migrations 020, 039–046, 048–049)

*Añadido en v1.10.0.* Models real livestock movements — UPP↔UPP, UPP↔PSG, PSG↔PSG — and the compliance-document
chain that supports an interstate movement. Complements the Regulatory Registry Subsystem
above; a movement changes *where* an animal is, the registry subsystem records *who* is
certified to hold it there.

> ⚠️ **No confundir con `sp_move_livestock` (v1.16.0, Agente IA).** Este subsistema modela
> movilización oficial UPP↔UPP/PSG con folio REEMO y cadena documental de cumplimiento.
> `sp_move_livestock` es un movimiento **interno, intra-UPP** (cambio de lote dentro de la
> misma unidad de producción) — no toca `cattle_movement_events` ni ninguna tabla de este
> subsistema, solo `cattle_livestock.lot_id` e `historico_movimientos`. Son dos motores de
> movimiento completamente separados, confirmado con el cliente (ver "Gestión Avanzada de
> Hato vía Agente IA" más abajo).

### `cattle_movement_rules` (Policy Catalog) — restructured, migration 042
* `id` (UUID, PK), no `id_company` (global policy, applies to all tenants equally).
* `origin_type`/`destination_type` (`UPP`/`PSG`, destination also allows `RASTRO`/
  `EXPORTACION`), `is_interstate` (BOOLEAN) — together form the natural key
  (`UNIQUE (origin_type, destination_type, is_interstate)`), 16 rows total.
* `is_allowed`, `requires_valid_psg`, `requires_health_tests`, `requires_gbg_certificate`
  (renamed from `requires_oirsa_certificate`, migration 044), `requires_introduction_permit`,
  `requires_destination_ack`, `is_confirmed` (BOOLEAN each).
* `is_confirmed = false` is the fail-closed default; any future enforcement layer must treat
  it as "rule unavailable", never as an implicit allow (original design intent, migration
  020, unchanged through every subsequent revision).
* Current data: `PSG→UPP` (both interstate variants) fully confirmed and disallowed. 12 other
  `UPP`/`PSG` combination rows have real values stored but `is_confirmed = false`, pending
  client sign-off on `requires_destination_ack` specifically. 4 `RASTRO`/`EXPORTACION` rows
  remain draft in full (values and confirmation both unconfirmed).
* Original draft (migration 020, "DRAFT — NOT DEPLOYED") shipped with six open operational
  questions. Two are now closed by design: individual animal vs. batch (see
  `cattle_movement_event_animals` below — same mechanism handles both) and PSG validity
  semantics (see `requires_valid_psg` note below). Four remain genuinely open, tracked in
  `INVENTARIO_COMPLETITUD.md`.
* **`requires_valid_psg` vs. `requires_health_tests` — documented, not redundant** (migration
  048, `COMMENT ON COLUMN` only, no data change): `requires_valid_psg` means the PSG
  facility's *own operating license* must be current
  (`psg_facilities.psg_license_id -> psg_licenses.expires_at`); `requires_health_tests` means
  the *animal's* TB/BR status must be current. Both were set identically for every confirmed
  row in migration 042 under the working assumption they were the same concept — now known to
  be two different checks that happen to coincide on today's confirmed rows, not verified
  independently against real documents yet.
* **`requires_gbg_certificate`**: whether a GBG (Gusano Barrenador del Ganado)
  treatment/inspection constancia is required — a DINESA-emergency-measure prerequisite for
  CZM issuance (DOF, Dec 2, 2025; Chiapas and Tabasco are SENASICA-listed maximum-risk
  zones), confirmed applicable to interstate movements. Independently web-verified during
  design, not solely client-asserted.

### `psg_facilities` (PSG as a physical location) — migration 039
* `id` (UUID, PK), `id_company` (INT, tenant-scoped, unlike the policy catalog above)
* `psg_license_id` (UUID, FK -> `psg_licenses`, nullable) — links the physical facility to
  its operating license; the two are related but distinct concepts.
* `name`, `location`, `notes`, `created_at`.

### `external_destinations` (Third-party / non-tenant destinations) — migration 039, extended 041/049
* `id` (UUID, PK), `id_company` (INT)
* `destination_type` (`THIRD_PARTY_RANCH`/`BUYER`/`SLAUGHTERHOUSE`/`EXPORT`/`OTHER`) — the
  *commercial* classification.
* `normative_type` (`UPP`/`PSG`/`RASTRO`/`EXPORTACION`, migration 041, `NOT NULL`) — the
  *compliance* classification, set explicitly by whoever registers the destination. Bridges
  to `cattle_movement_rules.destination_type` without embedding business logic in a trigger.
* `chk_normative_type_fixed_mapping` (migration 049): enforces the three unambiguous pairs
  (`SLAUGHTERHOUSE→RASTRO`, `EXPORT→EXPORTACION`, `THIRD_PARTY_RANCH→UPP`); `BUYER`/`OTHER`
  are deliberately left free to take any `normative_type` value, since a buyer's real
  operation may legally be any of the four.

### `cattle_movement_events` (Movement Event Log) — migration 039, extended 043
* `id` (UUID, PK), `id_company` (INT)
* **Origin** (exactly one, `chk_origin_exclusive`, migration 043): `production_unit_origin_id`
  (nullable since 043) or `psg_facility_origin_id` (added 043).
* **Destination** (exactly one, `chk_destination_exclusive`, migration 039):
  `production_unit_destination_id`, `psg_facility_destination_id`, or
  `external_destination_id`.
* `rule_id` (UUID, FK -> `cattle_movement_rules`, nullable) — stored for future enforcement,
  not yet consulted by any validation logic while `is_confirmed = false` dominates the table.
* `reemo_folio`, `movement_date` (authoritative date for PSG-validity/health-test checks —
  distinct from `captured_at`, which reflects when the WhatsApp/system entry was actually
  made and may lag `movement_date` by days).
* `status` (`COMPLETED`/`PENDING_ACK`/`ACKNOWLEDGED`, default `COMPLETED`) — defaults to
  today's real single-party workflow (photo + REEMO folio, no destination confirmation in
  the system); the other two values are reserved for a possible future two-party
  acknowledgement flow, activatable without another migration.
* Fail-closed tenant isolation via `trg_check_movement_event_tenant`
  (`trg_validate_movement_event_tenant()`), extended in migration 043 to validate whichever
  origin type (`production_unit` or `psg_facility`) is actually set, mirroring the existing
  three-way destination logic.

### `cattle_movement_event_animals` (Movement Detail — Bridge) — migration 039
* `id` (UUID, PK), `event_id` (FK -> `cattle_movement_events`, `ON DELETE CASCADE`),
  `cattle_livestock_id` (FK -> `cattle_livestock`, authoritative reference)
* `fire_number_snapshot` (TEXT) — non-authoritative copy of `numero_fuego` at the time of the
  movement, for field lookups only. Never a join key: fire numbers can repeat by capture
  error (see Regulatory Registry Subsystem, `vw_duplicate_fire_numbers`).
* `UNIQUE (event_id, cattle_livestock_id)` — same mechanism handles a single-animal movement
  or a full batch; batch size is just row count.

### `cattle_movement_event_health_certs` (TB/BR citations — Bridge) — migration 045
* `id` (UUID, PK), `event_id` (FK -> `cattle_movement_events`, `ON DELETE CASCADE`),
  `herd_free_certificate_id` (FK -> `herd_free_certificates`)
* `UNIQUE (event_id, herd_free_certificate_id)`. Many-to-many by design: a single valid
  TB/BR certificate can back several movements during its validity window (confirmed by real
  CZM documents), unlike the one-time-use documents in `compliance_certificates` above.

---

## 🏷️ Identifier History Subsystem (migration 047)

*Añadido en v1.10.0. Cambió con las migraciones 114 a 116; donde difiera, manda la sección siguiente.*

### Identifier change control (migraciones 114 a 116, en producción desde el 2026-11-27)

* **114:** `cattle_identifier_history` agrega `id_company` (`NOT NULL`, la toma del animal un disparador) y queda **solo de inserción**: rechaza `UPDATE`,
  `DELETE` y `TRUNCATE`. `reason` acepta también `INITIAL_ASSIGNMENT` y `AUTHORIZED_CHANGE`. El modelo del gateway ya no permite `INSERT`.
* **115:** `sp_assign_livestock_identifier` (llenar un chip o fuego vacío, con vista previa en `tag_change_previews`), `sp_request_tag_change`,
  `sp_cancel_tag_change` y `sp_apply_tag_change` (al aprobar). Reglas comunes en `fn_tag_rules`; búsqueda en `fn_resolve_identifier`, que también encuentra
  valores anteriores. `pending_authorizations.tipo_evento` acepta `CAMBIO_ARETE`.
* **116:** `sp_review_pending_request` (chat) no puede aprobar un `CAMBIO_ARETE` (`P0136`); sí rechazarlo.
* ⚠️ **Las tres columnas de `cattle_livestock` no están bloqueadas** para un `UPDATE` hecho fuera de estas funciones: el lápiz del panel las cambia directo.
* Registro completo: [`changes/2026-11-27_identifier-change-control.md`](changes/2026-11-27_identifier-change-control.md).

### `cattle_identifier_history`
* `id` (UUID, PK), `cattle_livestock_id` (FK -> `cattle_livestock`)
* `identifier_type` (`FUEGO`/`SINIIGA`/`CHIP`) — generic dimension covering all three
  identifiers on `cattle_livestock` (`numero_fuego`, `rfid_siniiga`, `electronic_rfid`); one
  table instead of three, since the query pattern ("what value did this animal have
  before/after a date") is identical across all three.
* `previous_value`/`new_value` (TEXT, both nullable — `previous_value` is `NULL` only when an
  identifier goes from unset to set for the first time via `UPDATE`, not `INSERT`)
* `reason` (`LOST`/`REPLACED`/`CAPTURE_CORRECTION`/`FOUND_LOOSE_REASSIGNED`, `NOT NULL`,
  defaults to `CAPTURE_CORRECTION` when the triggering `UPDATE` didn't specify a reason
  explicitly)
* `changed_by`, `notes`, `changed_at`

**Populated automatically**, never by application code directly, via
`trg_cattle_livestock_identifier_history` (`AFTER UPDATE ON cattle_livestock`,
`trg_log_identifier_changes()`). Fires on any change to any of the three identifier columns;
logs one row per changed column when a single `UPDATE` touches more than one. Reads two
optional session-local Postgres settings to enrich the log without requiring every caller to
change:

```sql
SET LOCAL app.identifier_change_reason = 'FOUND_LOOSE_REASSIGNED';
SET LOCAL app.identifier_change_user = 'jperez';
UPDATE cattle_livestock SET rfid_siniiga = '...' WHERE id = '...';
```

Neither `SET LOCAL` is required — both fall back to `NULL`/`CAPTURE_CORRECTION` if omitted,
so every existing load script keeps working unmodified. Verified against a real animal
(`ccc04259-e7a9-4b89-8a87-ef994df162af`, tenant 6) in both environments: a `NULL→NULL` no-op
update on `numero_fuego` correctly produced zero history rows; a real `rfid_siniiga` change
correctly produced one row with the `CAPTURE_CORRECTION` default and no `changed_by`.

⚠️ **v1.16.0:** `update_livestock_tag` (ver más abajo) hace su `UPDATE` sin pasar ningún
`SET LOCAL` de los anteriores — cualquier cambio de arete/fuego/chip vía Agente IA queda
registrado con `reason = 'CAPTURE_CORRECTION'` y `changed_by = NULL` por default, igual que
cualquier otro `UPDATE` que no los especifique. No se consideró necesario distinguir el
origen Agente IA en esta columna; si se requiere en el futuro, `update_livestock_tag` podría
emitir `SET LOCAL app.identifier_change_user` con el email del usuario antes del `UPDATE`.

---

## ⚰️ Mortality & Async Authorization Subsystem (v1.11.0 – v1.12.0)

*Añadido 2026-09.* Ver `ARCHITECTURE.md`, sección "Async Authorization Subsystem", para las
decisiones de diseño completas (el "por qué"). Esta sección cubre el DDL.

### `mortality_events` (detalle rico, no forzado append-only por trigger — convención)
* `id` (UUID, PK), `id_company` (INT, FK -> `companys`)
* `livestock_id` (UUID, FK -> `cattle_livestock`, `ON DELETE CASCADE`)
* `death_date` (DATE, default `CURRENT_DATE`)
* `causa_mortandad` (VARCHAR, CHECK: ENFERMEDAD/ACCIDENTE/DEPREDACIÓN/DESCONOCIDA/NATURAL)
* `descripcion` (TEXT, nullable)
* `reported_by_email`/`authorized_by_email` (VARCHAR, ambos NOT NULL — deliberadamente
  distintos: quien reporta el evento no es necesariamente quien autoriza la baja)
* `created_at`

### `pending_authorizations` (genérica, reutilizable por tipo de evento)
* `id` (UUID, PK), `id_company` (INT, FK -> `companys`)
* `livestock_id` (UUID, FK -> `cattle_livestock`, `ON DELETE CASCADE`)
* `tipo_evento` (VARCHAR, CHECK: BAJA_MORTANDAD/VENTA/CAMBIO_ARETE, este último desde la 115)
* `payload` (JSONB, default `{}`) — parámetros exactos que necesita el SP real al aprobar;
  deliberadamente flexible en vez de columnas fijas por tipo de evento, dado que
  mortandad y venta requieren datos distintos.
* `solicitado_por_email` (VARCHAR NOT NULL), `fecha_solicitud` (TIMESTAMP, default now())
* `estado` (VARCHAR, CHECK: PENDIENTE/APROBADO/RECHAZADO/EXPIRADO/CANCELADO, este último desde la 069; default PENDIENTE)
* `resuelto_por_email`/`fecha_resolucion`/`notas_resolucion` (nullable, poblados al resolver)
* `notified_at` (TIMESTAMP, nullable) — evita reenviar el correo de notificación en cada
  ciclo del Cron de sondeo (cada 5 min).
* No hay `UNIQUE` a nivel de constraint sobre `(livestock_id, tipo_evento, estado)`, pero
  `sp_solicitar_autorizacion` reutiliza una solicitud `PENDIENTE` existente del mismo
  animal+tipo en vez de duplicar, a nivel de lógica de aplicación.
* **Herramientas MCP de lectura/resolución (v1.16.0):** `list_pending_requests` (lista
  `estado = 'PENDIENTE'` del tenant, para que el usuario pregunte "¿qué tengo pendiente de
  aprobar?" sin entrar al panel Web) y `review_pending_request` — ver "Gestión Avanzada de
  Hato vía Agente IA" más abajo para el wrapper de seguridad que esta última agrega sobre
  `sp_resolver_autorizacion`.

### `sale_orders` (migración 074, v1.17.0)
| Columna | Tipo | Notas |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` |
| `order_number` | bigint identity | puede tener huecos |
| `order_code` | text generated | `'OV-' || lpad(order_number, 6, '0')` |
| `requested_by_email` | varchar(255) | solicitante (cualquier ADMIN/EDITOR) |
| `fecha_evento` | date | fecha de la venta |
| `channel` | varchar(20) | `AGENTE` por default |
| `created_at` | timestamp | UTC naive |

Abarca empresas: **sin `id_company` y sin modelo en `crud_models`**; cada empresa ve su parte por
`pending_authorizations.id_company`.

**Cambios en `pending_authorizations` (074):** `sale_order_id uuid NULL REFERENCES sale_orders(id)` (+ índice),
`notified_at timestamp NULL` versionada, trigger `trg_pending_auth_one_pending_guard` (BEFORE INSERT, P0036) e
índice único parcial `uq_pending_auth_one_pending_per_animal (livestock_id) WHERE estado = 'PENDIENTE'`.
Payload de una solicitud de orden: `fecha_evento`, `guia_transito`, `orden_venta`, `rfid_siniiga`,
`numero_fuego`, `electronic_rfid`, `orden_total_animales`, `orden_total_empresas`.

**`sp_solicitar_venta_orden(p_items jsonb, p_solicitado_por_email varchar, p_fecha_evento date DEFAULT NULL, p_preview boolean DEFAULT true, p_channel varchar DEFAULT 'AGENTE') RETURNS jsonb`**
— vista previa o creación todo-o-nada; renglones por animal o por lote; resultado
`{fecha_evento, total, validos, errores[], grupos[{empresa, upp, guia_transito, cantidad, por_categoria, aretes}]}`
y, al crear, `order_id`, `orden_venta`, `solicitudes`. Desde 097, un item de lote puede incluir
`"seleccion":"FIFO"` junto con `lote`, `categoria` y `cantidad` positiva para seleccionar en el servidor los
animales no identificados más antiguos de una categoría no bovina. La vista previa agrega `seleccion:"FIFO"` al
grupo y `seleccionados:[{livestock_id,categoria,lote,capturado}]` para esa selección; `livestock_id` se usa para
identificar internamente las solicitudes. Sin `seleccion`, el comportamiento anterior de lote completo permanece.
Códigos P0031–P0037 (ver CHANGELOG).
Desde migración 096, `guia_transito` es obligatoria solo para animales del régimen bovino (`BOVINO`, sin distinguir
mayúsculas, o especie desconocida/vacía). La vista previa informa `Falta la guía de tránsito` por cada animal
bovino sin guía; las demás especies pueden incluirse sin ella. La resolución de especie ocurre después de
resolver cada animal en las empresas del solicitante.

**`sp_procesar_venta_autorizada(p_livestock_id uuid, p_tenant_id integer, p_excepcion_sanitaria boolean DEFAULT false, p_autorizado_por_email varchar DEFAULT NULL, p_notas text DEFAULT NULL, p_fecha_evento date DEFAULT NULL) RETURNS jsonb`**
— procesa la venta al aprobar una autorización. Desde migración 096, valida el arete oficial y los requisitos
TB/Brucelosis solo para el régimen bovino (`BOVINO`, sin distinguir mayúsculas, o especie desconocida/vacía).
Las demás especies no requieren esos requisitos para completar la venta; las reglas de especie desconocida
permanecen estrictas.

### `sp_procesar_baja_mortandad(p_electronic_rfid, p_rfid_siniiga, p_numero_fuego, p_tenant_id, p_causa_mortandad, p_fecha_evento, p_descripcion, p_reportado_por_email, p_autorizado_por_email, p_livestock_id)`
* Mismo patrón de desambiguación multi-identificador que `sp_procesar_salida_ganado`
  (acepta `electronic_rfid`/`rfid_siniiga`/`numero_fuego`, `FOR UPDATE`, rechaza ambigüedad
  con `ERRCODE P0004`, error duro si no hay match con `P0002`).
* **`p_livestock_id uuid DEFAULT NULL`** *(añadido en v1.12.0, 10º parámetro, no rompe
  llamadas existentes)*: cuando viene informado, resuelve el animal directo por UUID
  (validando `tenant_id`) en lugar de por los 3 identificadores físicos — necesario para
  animales recién nacidos sin arete/fuego/chip asignado. Si `p_livestock_id` es `NULL`, el
  comportamiento es idéntico al de antes de v1.12.0. Ver la sección "Reporte de eventos para
  animales sin identificador físico" más abajo.
* Rechaza (error duro) si el animal ya está `VENDIDO` o `BAJA_MORTANDAD`. Sin regla
  especial para `PREÑADA` (confirmado explícitamente por el cliente — no bloquea).
* Al éxito: `current_status = 'BAJA_MORTANDAD'`. **`upp_origen` se conserva** (a diferencia
  de venta, que lo limpia) — decisión de negocio: útil para análisis de mortalidad por
  lote/UPP.
* **Marca automáticamente crías dependientes para revisión:** cualquier cría con
  `mother_id` = el animal, `current_status = 'ACTIVO'`, y sin fila en `weaning_events`, pasa
  a `current_status = 'RIESGO'`. Retorna el array de UUIDs afectados en el resultado JSONB.
* Inserta en `mortality_events` (detalle) y en `historico_movimientos`
  (`tipo_movimiento = 'BAJA_MORTANDAD'`, resumen en `notes`) — `v_audit_identifier` cae a
  `livestock_id::varchar` cuando no hay identificador físico *(v1.12.0)*.

### `sp_solicitar_autorizacion(p_electronic_rfid, p_rfid_siniiga, p_numero_fuego, p_livestock_id, p_tenant_id, p_tipo_evento, p_payload, p_solicitado_por_email)`
* ⚠️ **Corrección de documentación (v1.12.0):** la firma listada aquí en versiones previas
  de este archivo (7 parámetros, sin `p_livestock_id`) estaba desactualizada — el parámetro
  `p_livestock_id uuid DEFAULT NULL` ya existía en producción antes de v1.12.0. Confirmado
  vía `pg_get_function_identity_arguments` (dos overloads coexisten: uno de 7 parámetros
  legacy y uno de 8 con `p_livestock_id`).
* Valida animal e identificador con el mismo patrón que los SPs anteriores — ahora también
  acepta `p_livestock_id` como identificador alternativo (el `pending_authorizations.
  livestock_id` resultante se usa después para despachar sin depender de arete/fuego/chip).
  No muta `cattle_livestock` en ningún caso — solo crea o reutiliza la fila en
  `pending_authorizations`.
* Rechaza (error duro) si el animal ya está `VENDIDO` o `BAJA_MORTANDAD`.

### `sp_resolver_autorizacion(p_request_id, p_decision, p_resuelto_por_email, p_notas, p_datos_venta)`
* **Firma vigente (071):** `p_datos_venta jsonb DEFAULT NULL`; la versión de 4 parámetros se eliminó. Aprobar una `VENTA` exige los datos de venta
  (ver "Ingresos por venta", abajo).
* **Decisiones (069):** `APROBADO`, `APROBADO_CON_EXCEPCION` (solo ventas, con motivo) o `RECHAZADO` (con motivo). Otra responde `P0010`.
* **Quién resuelve (069):** solo un ADMIN activo de la empresa **de la solicitud**, revisado en la base antes de mirar su estado (`P0016`).
* Si el procedimiento de la venta o la baja responde `success: false` (por ejemplo, rechazo sanitario), la solicitud sigue `PENDIENTE`.
* Errores: `P0002` no existe, `P0011` ya resuelta, `P0012` vencida, `P0013` tipo sin despachador, `P0014` excepción en algo que no es venta,
  `P0015` excepción sin motivo, `P0018` rechazo sin motivo.
* Desde la 115 también despacha `CAMBIO_ARETE`.
* Ver `ARCHITECTURE.md` para el diseño del despachador (whitelist fija por `tipo_evento`,
  sin SQL dinámico).
* **Desde v1.12.0, reenvía `v_request.livestock_id` a ambos SPs despachados**
  (`p_livestock_id := v_request.livestock_id` en las llamadas a
  `sp_procesar_baja_mortandad` y `sp_procesar_salida_ganado`). Antes de este fix, la
  solicitud se creaba correctamente con `livestock_id` resuelto pero el despachador nunca lo
  propagaba — un animal sin identificador físico llegaba a aprobación y el SP real fallaba
  con `ERRCODE P0002` ("Ningún animal coincide con el identificador proporcionado"), pese a
  que la solicitud sí tenía el UUID correcto guardado. Bug real detectado y corregido en
  pruebas de producción (2026-09-18/19), no solo teórico.
* Valida vigencia (`fecha_solicitud::date < CURRENT_DATE` → auto-expira la solicitud y
  rechaza con `ERRCODE P0012`) y estado (`estado <> 'PENDIENTE'` → rechaza con
  `ERRCODE P0011`, evita doble resolución) antes de despachar.
* Registrado en `crud_models` con `sp_requires_tenant = false` — no recibe `tenant_id` como
  parámetro; la validación de tenant ya ocurrió al crear la solicitud original en
  `sp_solicitar_autorizacion`.
* ⚠️ **v1.16.0 — hallazgo de seguridad real, mitigado en la capa de la tool, no en el SP:**
  este SP por sí solo **no valida** que la solicitud que resuelve pertenezca al tenant del
  usuario que la resuelve — solo valida vigencia y estado. La tool MCP
  `review_pending_request` agrega esa validación de propiedad por tenant antes de invocarlo
  (ver "Gestión Avanzada de Hato vía Agente IA" más abajo). El SP en sí no fue modificado en
  v1.16.0 — el wrapper vive en la query del nodo n8n, no en PL/pgSQL. **Cerrado por la 069:** el procedimiento ya valida la
  empresa y el rol de quien resuelve.

### `sp_cancelar_autorizacion(p_request_id, p_tenant_id, p_cancelado_por_email, p_motivo)` (migración 069)
* Solo quien creó la solicitud, con membresía activa, y mientras siga `PENDIENTE` y sea del mismo día. El animal no cambia.
* Deja la solicitud en `CANCELADO`, con el motivo en `notas_resolucion`.
* Errores: `P0003` faltan datos, `P0020` sin motivo, `P0002` no existe en esa empresa, `P0019` no es quien la creó, `P0011` ya no está pendiente,
  `P0012` vencida. Modelo del gateway: `cancelar_autorizacion`.
* `fn_is_active_company_admin(p_email, p_id_company)` responde si el correo es de un ADMIN activo de la empresa. La usan también los
  procedimientos de acceso (073).

### Ingresos por venta (migración 071)
El operador pide la venta sin precio; el ADMIN captura los datos al aprobar. El ingreso se guarda en la misma transacción que la aprobación, así que
una solicitud rechazada, cancelada o vencida nunca genera ingreso.

**`cattle_sale_income`** (una fila por animal vendido):

| Columna | Regla |
|---|---|
| `id` | UUID, PK |
| `tenant_id`, `livestock_id` | Obligatorias; FK a `companys` y `cattle_livestock` |
| `pending_authorization_id` | FK a la solicitud, única: una solicitud no genera dos ingresos |
| `sale_date` | La fecha del evento pedida o, si falta, el día de la solicitud en la Ciudad de México |
| `sale_mode` | `POR_PIEZA`, `POR_KG` o `POR_GENETICA` |
| `amount` | Mayor que 0. Es el importe del animal |
| `weight_kg`, `price_per_kg` | Obligatorias en `POR_KG`. El precio por kilo se calcula: importe entre peso |
| `buyer_name`, `payment_method` | Obligatorias. Pago: `EFECTIVO` o `TRANSFERENCIA` |
| `invoiced`, `invoice_folio` | Si se facturó, y su folio |
| `banked` | Se deriva: verdadero si fue `TRANSFERENCIA` |
| `guia_transito`, `requested_by_email`, `approved_by_email`, `notes`, `created_at` | Trazabilidad |

Si se captura el peso, se agrega además un pesaje en `cattle_weight_logs` con `source_device = 'VENTA'`.

**`cattle_sale_reference_prices`**: precio sugerido por empresa, categoría y modo de venta, con vigencia (`valid_from`, `valid_to`, `is_active`). Debe traer
`reference_amount` o `reference_price_per_kg`. Solo llena el formulario: el importe válido es el que confirma el ADMIN.

**`fn_normalize_sale_data(jsonb)`** valida los datos antes de tocar al animal: `P0021` faltan datos de venta, `P0022` modo, `P0023` importe, `P0024`
comprador, `P0025` forma de pago o `facturado`, `P0026` peso.

Las dos tablas tienen modelo en el gateway, solo para ADMIN; `cattle_sale_income` es de solo lectura.

---

### Reporte de eventos para animales sin identificador físico (v1.12.0)

*Añadido 2026-09-18/19.* Resuelve la limitación #2 señalada en v1.11.1 (Birth Subsystem,
más abajo): una cría recién nacida sin arete/fuego/chip no podía reportarse por mortandad ni
venta, porque `sp_solicitar_autorizacion` (y, hasta este fix, los SPs de despacho) solo
aceptaban los 3 identificadores físicos.

**Herramienta MCP `find_calf_by_dam`** (`v6/MCP Server Cattle`):
* Busca crías **sin ningún identificador físico** (`rfid_siniiga`, `numero_fuego`,
  `electronic_rfid` los 3 `NULL`) nacidas de una madre específica en los últimos 90 días.
  Madre identificada por `electronic_rfid`/`rfid_siniiga`/`numero_fuego` (texto libre, mismo
  patrón que `register_birth_event`).
* No filtra por `current_status` de la madre ni de la cría — una cría ya `BAJA_MORTANDAD`
  sigue apareciendo en los resultados (comportamiento verificado, no un bug: el filtro solo
  mira ausencia de identificador + ventana de fecha).
* Si regresa exactamente un resultado, el Agente usa su `id` como `livestock_id` sin pedir
  confirmación al usuario (el usuario no puede dictar un UUID por voz/texto). Si regresa
  varios, el Agente debe desambiguar listando sexo/fecha/peso — **verificado en producción
  que esto funciona correctamente** tras el fix de tenant_id (ver abajo).

**Flujo completo:** `find_calf_by_dam` (resuelve `livestock_id`) → `log_mortality_event` /
`request_livestock_sale` (pasan `livestock_id` a `sp_solicitar_autorizacion`) →
`pending_authorizations.livestock_id` poblado, con `electronic_rfid`/`rfid_siniiga`/
`numero_fuego` vacíos en el `payload` → aprobación vía `/admin/autorizaciones` →
`sp_resolver_autorizacion` reenvía `livestock_id` → `sp_procesar_baja_mortandad` /
`sp_procesar_salida_ganado` resuelven el animal por UUID directo.

**⚠️ Hallazgo real durante las pruebas — el `tenant_id` de una llamada MCP no es un límite
de confianza garantizado.** El Agente IA, al invocar `find_calf_by_dam`, en una ejecución
envió `tenant_id: 5` (una empresa real) en vez de `tenant_id: 3`
(tenant de pruebas), **pese a que la resolución de tenant en el workflow de WhatsApp ya
había determinado correctamente `tenant_id = 3`** para esa conversación — el LLM ignoró el
valor correcto al construir los parámetros de esa herramienta específica. Sin match en la
BD, la llamada no tuvo efecto (no se filtró ni escribió nada en tenant 5), pero el patrón es
real: cualquier parámetro `tenant_id` que dependa de `$fromAI()` en una tool MCP puede, en
principio, ser sustituido por el LLM.
* **Mitigación aplicada:** se agregó una línea con el valor **literal** del tenant
  (`{{ $('Resolver Tenant').item.json.tenant_id }}` / `{{ $('Validar Token').item.json.data.
  id_company }}`) justo antes del diccionario de herramientas en ambos system prompts
  (WhatsApp y Chat Web) — la proximidad al punto de decisión del LLM resultó ser más
  efectiva que reforzar la regla general de tenant (Regla 4), que ya existía y no fue
  suficiente por sí sola.
* **No es una garantía arquitectónica**, solo un refuerzo de prompt — `v6/MCP Server Cattle`
  corre como workflow MCP separado, sin acceso directo al contexto de sesión del workflow
  que lo invoca, así que no hay forma simple de inyectar `tenant_id` por expresión de n8n en
  vez de depender del LLM. Queda como deuda técnica de arquitectura, ver `CLAUDE.md`. **El
  mismo riesgo aplica íntegramente a las 8 tools nuevas de v1.16.0** — ninguna de ellas
  cambia este mecanismo; ver la sección correspondiente más abajo.

**Probado end-to-end en producción (2026-09-18/19), tenant 3 ("Pista de Hielo"):**
mortandad ✅ (madre `9999999999`, cría `aab8e413-f94b-40ef-afdb-5577b091703f` →
`BAJA_MORTANDAD`, `mortality_events` insertado correctamente) y venta ✅ (cría
`4d8dbcb3-f73c-4cff-b5e3-72eac8cca738` → `APROBADO`, `sp_procesar_salida_ganado`
ejecutado sin error).

---

## 🐄 Weaning Subsystem — previamente indocumentado, tabla/función ya existentes en producción

*Corrección de gap de documentación, detectado 2026-09.* `weaning_events` y
`sp_register_weaning_event` ya existían en producción y no estaban en ninguna versión
anterior de este archivo — no son nuevos de v1.11.0, solo su documentación lo es.

### `weaning_events`
* `id` (UUID, PK), `id_company` (INT), `livestock_id` (UUID, FK, `ON DELETE CASCADE`)
* `weaning_date` (DATE), `weaning_method` (VARCHAR, CHECK: NATURAL/INDUCED/EARLY, default
  NATURAL)
* `weight_log_id` (UUID, FK -> `cattle_weight_logs`, nullable) — si se captura peso al
  momento del destete, queda enlazado.
* `reported_by_email` (VARCHAR NOT NULL), `notes`, `created_at`
* `UNIQUE (livestock_id)` — un animal se desteta una sola vez.
* Consultada por `sp_procesar_baja_mortandad` (v1.11.0) para decidir si una cría cuenta como
  "activa sin destetar" y debe marcarse en `RIESGO` al morir su madre.

### `sp_register_weaning_event(p_id_company, p_livestock_id, p_weaning_date, p_weaning_method, p_reported_by_email, p_weight_kg, p_notes)`
* Rechaza si `category` no está en (BECERRO, BECERRA, BUCERRO, BUCERRA, POTRO, POTRANCA,
  BORREGO, BORREGA) o si `current_status <> 'ACTIVO'`, o si ya existe un destete previo
  para el animal.
* Inserta opcionalmente en `cattle_weight_logs` (`source_device = 'WEANING_EVENT'`) si se
  proporciona peso.
* Retorna `(weaning_event_id, weight_log_id)`.

## 🐄 Birth Subsystem — `sp_register_birth_event`, comportamiento previamente indocumentado

* Ya documentada la tabla `birth_events` (v1.9.0); el comportamiento del SP no estaba
  descrito hasta ahora.
* Asigna categoría automáticamente por especie+sexo (`BOVINO_MACHO → BECERRO`,
  `BOVINO_HEMBRA → BECERRA`, equivalentes para BUFALO/BORREGO/EQUIDO).
* **Si la madre estaba `PREÑADA`, la pasa automáticamente a `VACÍA`** al registrar el parto
  — parte del ciclo reproductivo ya automatizado, más allá de lo que se documentó en
  v1.9.0/v1.10.0.
* Inserta opcionalmente en `cattle_weight_logs` (`source_device = 'BIRTH_EVENT'`) si se
  proporciona peso al nacer.
* Inserta en `birth_events` con `source = 'MOBILE_APP'` para altas capturadas por este
  camino (distinto de `'FIELD_NOTEBOOK'`/`'SPREADSHEET_IMPORT'` usados en backfill histórico).

### ⚠️ Una sola firma en producción (13 parámetros) — CORREGIDO 2026-10-28

Esta sección decía (2026-09-16) que `sp_register_birth_event` existía en **dos firmas simultáneas**. Una consulta de solo lectura en el servidor de producción el 2026-10-28 mostró **una sola función, la de 13 parámetros** (md5 de `pg_get_functiondef` `8eaf6f52716165a6bc59f8f4a6a7ce4a`). La versión de 12 parámetros (sin `p_lot_id`), cuya lógica se describía aquí como `COALESCE(v_dam_production_unit, p_production_unit_id)`, **no existe** en producción; una llamada de 12 argumentos (la del gateway `nacimiento`) resuelve a la de 13 porque `p_reported_by_email` tiene `DEFAULT NULL`. Desde la migración 087 la función lleva además una comprobación de membresía (cuando llega el correo), detección de reintento exacto y guarda `birth_events.reported_by_email`.

* **Versión de 13 parámetros** (con `p_lot_id uuid DEFAULT NULL`, la vigente para la tool
  MCP `register_birth_event`, ver más abajo): agrega la tabla **`production_unit_lots`**
  (documentada arriba, sección "Regulatory Registry Subsystem"). Si `p_lot_id` viene
  poblado, se valida que exista y pertenezca al tenant (`RAISE EXCEPTION ... P0002` si no),
  y **de ahí se deriva `production_unit_id` automáticamente** — no hace falta mandar ambos.
* **Prioridad de ubicación real (versión de 13 parámetros):**
  `v_final_lot_id := COALESCE(p_lot_id, v_dam_lot_id)`
  `v_final_production_unit := COALESCE(v_explicit_lot_unit, v_dam_production_unit, p_production_unit_id)`
  — es decir: lote explícito del payload (si se manda) determina la UPP por encima de
  cualquier otra fuente; si no hay lote explícito, se hereda lo que tenga la madre; si la
  madre tampoco tiene nada, se usa `p_production_unit_id` tal cual.
* `production_unit_lots` está vacía en producción al 2026-09-16 (0 filas para todos los
  tenants existentes) — en la práctica, hoy `p_lot_id` siempre debe omitirse/ir `NULL`.
  ⚠️ **Esto cambió a partir de v1.15.0/v1.16.0** conforme se usa el módulo de Lotes y
  `move_livestock` — ver la entrada de `production_unit_lots` arriba.

### `offline_capture_ledger` y `sp_offline_capture` (migración 130, en producción desde el 2026-12-29)

`offline_capture_ledger`: registros enviados desde un dispositivo. PK `(id_company, user_email, capture_id)`; `kind` (`PALM_EXPENSE`, `PALM_CENSUS`), `payload_md5`, `result`
(solo ids), `accepted`, `recorded_at`. Sin montos ni notas. Cerrada en `crud_models`.

`sp_offline_capture(p_tenant_id integer, p_capture_id, p_kind, p_payload, p_accept: text, p_actor_email varchar) RETURNS jsonb`: registra cada id una vez, en la misma
transacción, con `sp_agri_record_expense` o `sp_agri_record_row_census`. Responde `recorded`, `confirm` (`OLD_DATE`, `POSSIBLE_DUPLICATE`, `COUNT_CHANGED`) o `rejected`.
Modelo del gateway: `offline_capture`. También agrega `agri_row_census_history.census_date` (día del conteo; `NULL` en renglones anteriores).

**Migración 131 (en producción desde el 2027-01-02):** agrega los tipos `LIVESTOCK_WEIGHT`, `LIVESTOCK_HEALTH`, `LIVESTOCK_EXPENSE` y `LIVESTOCK_BIRTH`, y la pregunta
`ANIMAL_LEFT` (el animal ya salió del hato). Los roles se leen de `allowed_roles_insert` del modelo de cada formulario. `offline_livestock_backup_131` guarda el código anterior para el rollback.

### `agro_whatsapp_messages` (migración 132, en producción desde el 2027-01-02)

Mensajes de WhatsApp ya recibidos: `message_md5` (PK, huella del id), `sent_at`, `received_at`, `repeats`. Sin teléfono, texto, usuario ni empresa. Solo escribe
`sp_whatsapp_message_begin(p_message_id text, p_sent_at text)`, que responde `process` una sola vez y después `repeat`. `fn_whatsapp_date_note(timestamptz)` da el aviso de
la fecha. `pending_user_query.sent_at` guarda el día de la pregunta que esperó la UPP. Cerrada en `crud_models`.

### `agro_chat_messages` (migración 129, en producción desde el 2026-12-29)

Mensajes del chat web ya recibidos. PK `(id_company, user_email, message_id)`. `text_md5` (nunca el texto), `status` (`IN_PROGRESS`, `DONE`, `FAILED`), `reply`
(se vacía a los 30 días), `captured_at`, `received_at`, `finished_at`, `repeats`. Solo escriben `sp_chat_message_begin` (devuelve `action`: `process` una sola vez;
después `replay`, `wait` o `refuse`) y `sp_chat_message_finish`. Cerrada en `crud_models`.

### `sp_register_birth_panel` (migración 128, en producción desde el 2026-12-25)

`(p_tenant_id integer, p_dam_id, p_calf_sex, p_birth_date, p_birth_weight_kg, p_notes, p_force, p_actor_email: text) RETURNS jsonb`. Parto desde Sanidad.
Exige `ADMIN` o `EDITOR` activo en la empresa, toma la especie de la madre y delega en `sp_repro_register_birth` (087). Responde `recorded`,
`duplicate_skipped`, `possible_duplicate`, `invalid`, `not_found`, `forbidden` o `disabled` (tras el rollback). Modelo del gateway: `register_birth_panel`.

### Herramienta MCP `register_birth_event` (Agente IA, v1.11.0+)

* Expone la versión de 13 parámetros al Agente conversacional (WhatsApp/Chat Web). Acepta
  a la madre por `dam_id` (UUID, si ya se resolvió vía `get_livestock_info`) o por
  `dam_ear_tag`/`dam_fire_number` (texto libre) — no exige resolución previa a UUID, a
  diferencia de la mayoría de las demás tools.
* **Evento rutinario, sin protocolo de confirmación previa** (a diferencia de mortandad y
  venta) — coherente con la clasificación de eventos confirmada por el cliente: solo
  "Baja por muerte" y "Baja por venta" requieren autorización/confirmación.
* Probada de punta a punta en producción (Chat Web y WhatsApp, 2026-09-16), incluyendo el
  caso de madre sin ubicación asignada (el Agente pregunta explícitamente por la UPP, no
  la asume) y el caso de madre con estatus distinto a `PREÑADA` (el SP informa que no
  modificó su estatus, sin tratarlo como error).
* ⚠️ Ver `CLAUDE.md`, Regla 11, para una limitación confirmada en pruebas reales que sigue
  abierta: el Agente no resuelve un nombre de UPP mencionado en texto libre contra
  `production_units.ranch_name` cuando el tenant tiene varias UPPs — solo reconoce nombres
  de tenant.
* ✅ **Resuelto en v1.12.0** (antes listada aquí como limitación #2): un animal recién
  nacido sin identificador físico asignado ahora **sí** puede reportarse por mortandad/venta,
  vía la herramienta MCP `find_calf_by_dam` + el parámetro `livestock_id` agregado a toda la
  cadena de autorización asíncrona. Ver "Reporte de eventos para animales sin identificador
  físico" arriba.

---

## 🐂 Gestión Avanzada de Hato vía Agente IA (v1.16.0)

*Añadido 2026-10-03/04.* Ocho herramientas MCP nuevas probadas de punta a punta en
PRODUCCIÓN por el canal real de chat (WhatsApp/Web Chat). ⚠️ **Nota de procedencia:** las 3
tablas de evento y `event_voids` descritas aquí se documentan a partir del comportamiento
observado en pruebas reales de esta sesión, no de una captura `pg_get_functiondef`/
`pg_dump --schema-only` formal — confirmar columnas/constraints exactos contra producción
antes de usar esta sección como referencia de diagnóstico (mismo patrón de higiene ya
señalado en la nota al inicio de este archivo).

### `cattle_breeding_events` (Reproducción) — tabla de evento, whitelisted en `event_voids`
* Respalda `log_breeding_event`. Columnas observadas: `livestock_id`, `tenant_id`,
  `breeding_date`, método de monta/inseminación, semental, fecha de parto estimada, notas.
* Alimenta la rama `REPRODUCCION` de `vw_cattle_event_log` (migración 063, ver más abajo).

### `cattle_deworming_events` (Desparasitación) — tabla de evento, whitelisted en `event_voids`
* Respalda `log_deworming_event`. Columnas observadas: `livestock_id`, `tenant_id`,
  `application_date`, producto, dosis, fecha de refuerzo, notas.
* Alimenta la rama `DESPARASITACION` de `vw_cattle_event_log`.

### `cattle_castration_events` (Castración) — tabla de evento, whitelisted en `event_voids`
* Respalda `log_castration_event`. Columnas observadas: `livestock_id`, `tenant_id`,
  `castration_date`, categoría anterior, categoría nueva, método, notas.
* El `UPDATE` de `cattle_livestock.category` que acompaña el registro (ej.
  `CABALLO → CABALLO_CASTRADO`) se hace en la misma transacción que el `INSERT` en esta
  tabla, **sin pasar por `cattle_lifestage_catalog`** (ver nota en esa sección arriba).
* Alimenta la rama `CASTRACION` de `vw_cattle_event_log`.

### `event_voids` (Anulación genérica) — whitelist-only
* Mecanismo genérico de "borrado lógico" para las 3 tablas de evento anteriores
  (`cattle_breeding_events`/`cattle_deworming_events`/`cattle_castration_events`) — whitelist
  fija de 3 nombres de tabla, sin SQL dinámico sobre tablas arbitrarias.
* `UNIQUE (event_table, event_id)` — un mismo evento no puede anularse dos veces.
* Filtrado en `vw_cattle_event_log` vía `NOT EXISTS (... WHERE event_table = X AND
  event_id = Y AND tenant_id = <mismo tenant>)` — **fail-closed por tenant**: una anulación
  de un tenant distinto nunca oculta el evento de otro tenant (verificado).
* ⚠️ **`void_event` NO revierte efectos secundarios sobre `cattle_livestock`.** Confirmado en
  producción: anular una castración deja `category = CABALLO_CASTRADO` sin cambio — el
  animal sigue mostrando la categoría post-castración aunque el evento ya no aparezca en la
  Bitácora. Limitación de diseño (genérico/table-agnostic por whitelist), no un bug — decisión
  de producto pendiente sobre si corregirlo (ver `CLAUDE.md`, deuda técnica).

### `sp_move_livestock` (o lógica equivalente en el nodo n8n de `move_livestock`)
* **Alcance deliberadamente limitado a traslados intra-UPP** (cambio de lote dentro de la
  misma unidad de producción) — confirmado con el cliente que esto es distinto del motor de
  movilización oficial UPP↔UPP/PSG (ver nota al inicio de "Movement Subsystem" arriba).
* **Bug real corregido antes de la primera prueba:** escribía `tipo_movimiento =
  'TRASLADO_LOTE'` en `historico_movimientos` — valor no permitido por
  `historico_movimientos_tipo_check` en ese entonces (la tabla ya tenía `'TRASLADO'`
  permitido desde la línea base, solo el valor usado era incorrecto). Corregido a
  `'TRASLADO'`.
* **Resolución de lote por `ILIKE '%...%'` (match parcial), no exacto:** el Agente IA
  frecuentemente descarta artículos al extraer el nombre del lote de una frase en español
  ("muévelo a **el** 110" → extrae `"110"`, lote real `"El 110"`). El chequeo de ambigüedad
  (rechaza con error si hay más de un match dentro de la misma UPP) hace seguro el match
  parcial — mismo patrón de seguridad que el resto de los SPs de esta sección usan para
  identificadores físicos.
* Actualiza `cattle_livestock.lot_id` y escribe una fila en `historico_movimientos`
  (`tipo_movimiento = 'TRASLADO'`) con el resumen origen/destino en `notes`.

### `update_livestock_tag` (retirada el 2026-11-27; ver "Identifier change control")
* `UPDATE cattle_livestock SET rfid_siniiga|numero_fuego|electronic_rfid = <nuevo valor>` —
  dispara automáticamente `trg_cattle_livestock_identifier_history` (ver nota en esa
  sección arriba sobre `reason`/`changed_by` por default).
* Valida unicidad del nuevo identificador contra el tenant antes de actualizar (mismo
  principio que las columnas `UNIQUE` de `cattle_livestock`, pero validado explícitamente
  antes del `UPDATE` para dar un mensaje de error claro al Agente, en vez de depender del
  error crudo de constraint de Postgres).
* Escribe además una fila en `historico_movimientos` (`tipo_movimiento = 'CAMBIO_ARETE'`,
  requirió extender el CHECK — ver `historico_movimientos` arriba) con el identificador
  anterior/nuevo en `notes`, para que el cambio quede visible en `vw_cattle_event_log`
  (migración 063) además de en `cattle_identifier_history`.

### `list_pending_requests` / `review_pending_request` (sobre `pending_authorizations`)
* `list_pending_requests`: `SELECT ... FROM pending_authorizations WHERE id_company =
  $tenant AND estado = 'PENDIENTE'` — lectura simple, sin SP propio.
* `review_pending_request`: wrapper sobre `sp_resolver_autorizacion` que agrega la
  validación de propiedad por tenant que el SP no hace por sí solo (ver hallazgo de
  seguridad documentado en la sección de `sp_resolver_autorizacion` arriba).

### `void_event` (anulación genérica, sobre `event_voids`)
* `INSERT INTO event_voids (event_table, event_id, tenant_id, voided_by_email, ...)` contra
  la whitelist de 3 tablas — rechaza cualquier `event_table` fuera de la whitelist antes de
  insertar.
* Ver limitación de no-reversión documentada en `event_voids` arriba.

### Actualización de `vw_cattle_event_log` — migración 063

*Extiende la vista documentada en v1.13.0 (ver sección "Views (BI Layer)" más abajo); no
cambia ninguna de las columnas/ramas existentes (`PESO`/`SALUD`/`NACIMIENTO`/`COMPRA`/
`DESTETE`/`SOLICITUD_BAJA`/`SOLICITUD_VENTA`, migraciones 060/v1.15.0).*

* 4 ramas `UNION ALL` nuevas, misma forma común que las existentes (`livestock_id`,
  `tenant_id`, `event_type`, `event_date`, `created_at`, `detail` JSONB):
  * `REPRODUCCION` ← `cattle_breeding_events` (`event_date = breeding_date`)
  * `DESPARASITACION` ← `cattle_deworming_events` (`event_date = application_date`)
  * `CASTRACION` ← `cattle_castration_events` (`event_date = castration_date`)
  * `TRASLADO` / `CAMBIO_ARETE` ← `historico_movimientos`, filtrado a solo esos 2 valores de
    `tipo_movimiento` (`event_date = fecha_registro`) — **`VENTA`/`BAJA_MORTANDAD`/
    `REVERSION` quedan deliberadamente fuera**, decisión de producto pendiente (posible
    duplicidad con las ramas `SOLICITUD_BAJA`/`SOLICITUD_VENTA` ya existentes).
* Las 3 ramas de tabla de evento (no la de `historico_movimientos`) respetan `event_voids`
  vía `NOT EXISTS (...)`, mismo patrón fail-closed por tenant descrito arriba.
* Aplicada y verificada en LOCAL y PRODUCCIÓN el 2026-10-04, por una sesión distinta de
  Claude Code con acceso directo al repo `agro-erp` (ver `CLAUDE.md` para el detalle del
  traspaso) — **no ejecutada directamente desde esta sesión**, que no tiene acceso a ese
  repositorio. Verificación funcional (conteos reales por `event_type`), no por comparación
  de `md5(pg_get_viewdef(...))` — esos hashes resultaron no comparables de forma confiable
  entre sesiones/herramientas por diferencias de formato.

---

## 📊 Views (BI Layer)

### `vw_cattle_kpi`
* **Source:** `cattle_livestock` `LEFT JOIN` `companys`.
* **Computed columns:**
  * `tenant_name` (from `companys.company_name`)
  * `adg_lifetime_kg` - `current_weight_kg` / age in days since `birth_date`
  * `last_palpation_result` / `current_gestation_days` - latest `PALPACION` entry pulled from `cattle_health_logs.medicines_json`
  * Also passes through `species`, `upp_origen`, `tb_test_date`, `br_test_date`, `lot_name`
    (join contra `production_unit_lots` vía `cattle_livestock.lot_id`) — consultado por el
    filtro de lote de la Bitácora (v1.Unreleased, ver `CHANGELOG.md`) y por el módulo de
    administración de Lotes (v1.15.0), ninguno de los cuales requirió una migración nueva.
* ⚠️ **Column order constraint:** `CREATE OR REPLACE VIEW` requires existing columns to keep their name/position; new columns can only be appended at the end (see migration `004_vw_cattle_kpi_add_salida_fields.sql`).

* ⚠️ **Day boundary:** `adg_lifetime_kg` counts the age to the Mexico City day since migration 125, and so do the compliance views below. See "Views with the Mexico City day (migration 125)".

### `vw_upp_compliance_status` (20 columns)
*Añadido en v1.9.0.* Server-computed `update_status` (OK/WARNING/EXPIRED/UNKNOWN) from `last_update_at`, with
per-tenant thresholds via `companys.metadata` (defaults 300/365 days). Also exposes
`has_surface_inconsistency` and `active_head_in_system` (live count from `cattle_livestock`).

### `vw_psg_compliance_status` (16 columns)
*Añadido en v1.9.0.* `effective_expires_at` / `validity_status` resolved via `fn_psg_validity_status()`.

### `vw_livestock_movement_readiness`
*Añadido en v1.9.0.* Per-animal eligibility: `has_official_tag` + (`tb_herd_free` OR `tb_lot_test_valid`) +
(`br_herd_free` OR `br_lot_test_valid`) → `is_movable`. Does NOT evaluate zone sanitary
status, REEMO/CZM documents, or destination type — those remain unmodelled pending the
movement-rules definition (ver "Movement Subsystem" arriba para el estado actual de esas
reglas).

### `vw_livestock_by_brand`
*Añadido en v1.9.0.* Head count and biomass by `brand_id` × tenant × production unit × category. Animals with
`brand_id IS NULL` are excluded on purpose — an unassigned brand is missing data, not a
fourth owner. **Currently empty**: 0 of 270 animals have a brand assigned.

### `vw_duplicate_fire_numbers`
*Añadido en v1.9.0.* Alert, not a constraint. Surfaces `numero_fuego` values repeated within the same tenant —
the client confirmed this can happen by capture error and must be reviewable, never rejected
outright.

### `vw_birth_events_summary`
*Añadido en v1.9.0.* Read model for the birth log; `calf_tagged` distinguishes calves already linked to a
`cattle_livestock` row from those still identified only by the birth record.

### `vw_cattle_livestock_std` / `vw_cattle_expenses_std` / `vw_historico_movimientos_std`
*Añadido en v1.9.0.* Transitional compatibility shims exposing both `tenant_id` and `id_company` side by side,
pending the eventual column rename once no consumer reads `tenant_id`.

⚠️ **Contract note (all views above, and any future one registered in `crud_models`):**
must expose `created_at` — the n8n gateway's default `getall` ordering depends on it and
its absence fails at runtime, not at deploy time (see CLAUDE.md, Contrato Meta-CRUD).

## ⚙️ Stored Procedures & Triggers (Business Logic Layer)

### Altas por el asistente (migraciones 099 y 100)
`sp_register_livestock_purchase_chat` registra una **compra** y `sp_register_livestock_regularization`, un animal que **ya estaba en el rancho** y nunca
se capturó. La 099 solo agrega funciones: no crea tablas ni cambia registros.

* **Dos pasos:** la primera llamada devuelve una vista previa y su `preview_hash`; solo se guarda con `p_confirmed = 'true'` y ese mismo hash. Si los
  datos cambian, responde `preview_required`.
* **Quién:** ADMIN, OWNER o EDITOR con membresía activa, en una empresa que no sea de palma (`fn_livestock_chat_ctx`). El asistente no recibe la empresa ni
  el correo del modelo: los pone n8n desde la sesión verificada.
* **UPP:** si hay una sola activa, se usa; si hay varias, la pregunta. El nombre o la clave deben coincidir completos. El lote es opcional y debe ser de esa UPP.
* **Arete repetido:** no se guarda. Si es de otra empresa, lo avisa sin decir de cuál.

| | Compra | Regularización |
|---|---|---|
| Obligatorio | Precio mayor que 0 y vendedor real | Edad aproximada (0 a 240 meses) y, en bovinos, arete de 10 dígitos y folio de la guía |
| `metadata.source` | `COMPRA` | `REGULARIZACION_PADRON` |
| Fecha de nacimiento | La que diga el usuario | Estimada con la edad (`birth_date_estimated`) |

Estados: `preview`, `preview_required`, `recorded`, `need_info` (con todos los datos que faltan), `duplicate`, `duplicate_other_company`, `exists_without_upp`,
`duplicate_recent`, `forbidden`, `palm` e `invalid`. Códigos: `P0114` UPP, `P0115` lote, `P0116` arete, `P0117` datos de compra, `P0118` evidencia de la regularización.

La **100** guarda el folio de la guía en mayúsculas y con un solo espacio entre palabras (`fn_livestock_chat_folio`); los folios anteriores no cambian.

### `sp_register_livestock_panel` (migración 102)
*Función nueva, sin consumidores hasta los PR 2-4 (gateway y pantalla del panel); ver `database/migrations/102_RUNBOOK.md`.*
* **Firma:** `(p_tenant_id integer, p_upp, p_lot, p_species, p_category, p_business_model, p_ear_tag, p_fire_number,
  p_electronic_rfid, p_weight_kg, p_birth_date, p_origin_upp, p_tb_test_date, p_br_test_date, p_notes, p_confirmed,
  p_preview_hash, p_force_duplicate, p_actor_email text)` → `jsonb` con `status` (`preview`, `preview_required`, `recorded`,
  `need_info`, `duplicate`, `duplicate_other_company`, `exists_without_upp`, `duplicate_recent`, `forbidden`, `palm`, `invalid`).
* **Alta del panel web en dos pasos** (vista previa sin escritura → confirmación con `preview_hash` de 32 hex), con los ayudantes
  `fn_livestock_chat_*` de la 099 (sin modificarlos). `fn_livestock_chat_ctx` valida empresa, miembro activo, no palma y rol
  ADMIN/OWNER/EDITOR antes de leer o escribir. Peso, TB y BR opcionales (avisos en la vista previa); arete vacío o `S/N` →
  identificador único `S/N-<empresa>-<10 hex>` y `metadata.no_official_tag`; `metadata.source = 'PANEL_ALTA'`, `channel = 'PANEL_WEB'`,
  `migration = '102'`, sin `preview_hash`.
* `REVOKE ALL ... FROM PUBLIC`; depende de que `n8n_user` sea superusuario (como la 099). Rollback: `102_rollback.sql` (solo elimina la
  función; los animales registrados no se tocan).


### Modelo del gateway `register_livestock_panel` (migración 103)
*Una fila de `crud_models`; sin consumidores hasta la pantalla del panel; ver `database/migrations/103_RUNBOOK.md`.*
* `table_name = sp_register_livestock_panel`, `allowed_ops = {INSERT}` (el gateway valida `call_sp` como INSERT), `allowed_roles_insert =
  ADMIN,EDITOR` (sin OWNER, igual que el insert directo de `cattle_livestock`), `select/update/delete = NONE`, `is_global = false`,
  `sp_requires_tenant = true`. `allowed_fields`: los 18 argumentos después del tenant (sin `id`, `tenant_id` ni `id_company`). Rollback:
  `103_rollback.sql` (borra solo esa fila).

### Palm sales from a CFDI voucher (migration 104)
*Database layer only; no `crud_models` row, no n8n or frontend consumer yet. See `database/migrations/104_RUNBOOK.md`.*
* `company_flags (id_company PK, is_test, …)` and `company_issuer_rfcs (id, id_company, rfc, is_active, is_test, …)`: platform-managed
  (changed only inside a transaction with `app.platform_seed = on`, i.e. the two seed files), never deleted, `is_test` derived and fixed
  once the company has issuer RFCs or sales. `UNIQUE (id_company, rfc)`; `UNIQUE (rfc) WHERE is_active AND NOT is_test`.
* `agri_sale_invoices`: one row per sale voucher (uuid, issuer/buyer RFC and name, folio, `issued_at` (CFDI `Fecha`, local time), integer-cent
  subtotal/discount/total, `taxes` jsonb, payment form, payment method `PUE` or `PPD` (`ck_agri_sale_invoices_method`; PPD accepted since migration 117), product key, unit `KGM`, `quantity`/`unit_price` `numeric(18,6)`,
  `ticket_ref`/`ticket_warning`, optional plantation/lot with composite keys, `source_sha256`, `original_path`, `sat_status`, `is_test`,
  `status` ACTIVE/VOID with reason, actor and time). Partial unique indexes: `(id_company, uuid) WHERE status = 'ACTIVE'` and `(uuid) WHERE NOT is_test AND status = 'ACTIVE'` (a voided voucher can be
  loaded again by the same company; another real company cannot load a UUID held ACTIVE or VOID). Append-only guard
  (`P0110`): the only UPDATE is ACTIVE → VOID by `sp_agri_void_sale`.
* `agri_sale_audit`: append-only REGISTER / VOID / REJECT trail with a code and the actor; never a voucher UUID.
* `sp_agri_register_sale(integer, text, jsonb, text, text, text)`: direct load of a parsed voucher; ADMIN of a palm company only; no amount
  parameter; answers `OK | ALREADY_REGISTERED | FORBIDDEN | NOT_PALM | ISSUER_RFC_NOT_CONFIGURED | ISSUER_RFC_MISMATCH | INVALID_VOUCHER | DUPLICATE`.
* `sp_agri_void_sale(integer, text, uuid, text)`: ADMIN, any time, reason 5..300 characters, idempotent.
* `sp_agri_sales_balance(integer, date, date, varchar, uuid, uuid, varchar)`: ADMIN only; totals by period and plantation, voided excluded,
  previous period and `delta_pct`. Views `vw_agri_sale_list`, `vw_agri_sale_summary` (to be registered, ADMIN only, by a later pull request).
* Rollback: `104_rollback.sql` (procedures answer `disabled`; nothing is deleted).

### Gateway models for the palm sales (migration 105)
*Database only; nothing calls the models yet. See `database/migrations/105_RUNBOOK.md`.*
* View `vw_agri_sale_ui_list`: the sales of a company for the dashboard, reduced columns (`id, id_company, folio, sale_date, buyer_name, quantity, unit_code, unit_price, total_amount, payment_method,
  ticket_ref, ticket_warning, plantation_id/code/name, lot_id/code/name, status, void_reason, voided_at, is_test, created_at`); voided sales included with their `status`. No company filter of its own: the gateway adds `id_company`.
* `crud_models`: `agri_sales` (over that view) and `agri_sale_summary` (over `vw_agri_sale_summary`, active sales only), operations `SELECT, GETONE, GETALL`, read role `ADMIN`, no write role, `id_company` in `allowed_fields`.
  Four restricted models (`agri_sale_invoices`, `agri_sale_audit`, `company_flags`, `company_issuer_rfcs`): no operation and no role.
* Rollback: `105_rollback.sql` disables the two read models; the view and the four restricted models stay.

### Palm sales: several concepts per voucher and tonnes (migration 112)
*Database only. See `database/migrations/112_RUNBOOK.md`.*
* `agri_sale_invoices.concept_count` (`smallint NOT NULL DEFAULT 1`, 1..10) and `ticket_detail` (`jsonb NULL`): one element per concept in voucher order (`n`, `ticket` or null, `unit` KGM/TNE, `qty`, `kg`, `unit_price` per voucher unit, `amount_cents`). Rows registered before 112 keep `1` and `NULL`; `vw_agri_sale_list` and `vw_agri_sale_ui_list` append `concept_count` and a `ticket_detail` that is built from the row columns when the stored one is NULL.
* `sp_agri_register_sale` (same signature): 1..10 concepts, one product key, one unit (KGM or TNE; tonnes x 1000 with `numeric`), `quantity` = sum of kilograms, `unit_price` = `round(subtotal / kilograms, 6)` (the voucher price for one KGM concept), per-concept amount within one cent, sum of concept amounts within `n - 1` cents of the subtotal, optional ticket per concept, duplicate tickets inside a voucher refused. New reasons: `PRODUCT_KEY_MIXED`, `UNIT_MIXED`, `AMOUNTS_MISMATCH_SUBTOTAL`, `TICKET_DUPLICATE`.
* Trigger `trg_agri_sale_invoices_detail_guard` (BEFORE INSERT, `P0110`): the detail must match the row. Rollback: `112_rollback.sql` restores the 104 procedure; columns, trigger and view columns stay.

### Hotel models: `allowed_fields` aligned with the tenant column (migration 106)
*Data only, no visible behavior change; see `database/migrations/106_RUNBOOK.md`.*
* `crud_models` rows `hotel_rooms` and `hotel_maintenance_tickets`: `"id_company"` is added to `allowed_fields` (both tables have an `id_company` column), as tenant-scoped models list it. Nothing else in the two rows changes.
  A backup of exactly those two rows is kept in `crud_models_backup_20261112_106`; `106_rollback.sql` restores `allowed_fields` from it. A permanent offline test in the *v5 CRUD tests* CI job
  (`workflows/06-dynamic-crud-engine/v5/tests/test_hotel_models_fields.mjs`) checks that the SQL built by the v5 workflow for the two models is identical with and without the field.

### Palm sales: void and balance through the gateway (migration 107)
*Data only (two `crud_models` rows) plus two gateway entries; see `database/migrations/107_RUNBOOK.md`.*
* `crud_models`: `agri_sale_void` (procedure `sp_agri_void_sale`, primary key `sale_id`, `allowed_fields` `sale_id, reason, actor_email`) and `agri_sale_balance` (procedure `sp_agri_sales_balance`, primary key `date_from`,
  `allowed_fields` `date_from, date_to, grain, plantation_id, lot_id, actor_email`). Both: operations `{INSERT}` (the gateway validates `call_sp` as an insert), write role `ADMIN`, select / update / delete `NONE`, `sp_requires_tenant = true`.
  A `call_sp` model names a procedure in `table_name`, so the rule "a model lists the tenant column of its table" does not apply to it; the company comes from the verified header and the actor e-mail from the verified token.
* Answers: the void returns `{status, ...}` without a `success` key (`OK`, `ALREADY_VOID`, `NOT_FOUND`, `INVALID_REASON`, `FORBIDDEN`, `NOT_PALM`); the balance returns `success: true` and raises on a non-ADMIN actor (`P0084`), a plantation or lot of another company (`P0080`), an invalid range or grain and a non-palm company (codes in the header of migration 104).
* Backup of the rows: `crud_models_backup_20261112_107`; `107_rollback.sql` disables the two rows (no operation, no role) and deletes nothing.

### `vw_cattle_event_log`
*Añadido en v1.13.0, migración 060 (`CREATE OR REPLACE VIEW`, idempotente). Extendida en
v1.15.0 (compras/destetes/solicitudes) y en v1.16.0, migración 063 (reproducción/
desparasitación/castración/traslado/cambio de arete) — ver "Gestión Avanzada de Hato vía
Agente IA" arriba para el detalle de esta última extensión.*
* **Source:** `UNION ALL` de `cattle_weight_logs`, `cattle_health_logs`, `birth_events`,
  `cattle_breeding_events`, `cattle_deworming_events`, `cattle_castration_events` y
  `historico_movimientos` (solo `TRASLADO`/`CAMBIO_ARETE`), cada rama proyectada a una forma
  común:
  * `livestock_id`, `tenant_id`, `event_type` (literal por rama — `'PESO'`/`'SALUD'`/
    `'NACIMIENTO'`/`'COMPRA'`/`'DESTETE'`/`'SOLICITUD_BAJA'`/`'SOLICITUD_VENTA'`/
    `'REPRODUCCION'`/`'DESPARASITACION'`/`'CASTRACION'`/`'TRASLADO'`/`'CAMBIO_ARETE'`),
    `event_date`, `created_at`.
  * `detail` (JSONB) — payload específico por tipo (ver cada tabla fuente arriba para su
    contenido).
* **`tenant_id` expuesto explícitamente** (no vía join) para que el gateway pueda filtrar
  por tenant directamente sobre la vista, mismo patrón que `vw_cattle_kpi`.
* **Registrada en `crud_models`** como `cattle_event_log`, `allowed_ops = {SELECT, GETALL,
  GETONE}` — sin `INSERT`/`UPDATE`/`DELETE`, es puramente de lectura/auditoría.
* **Propósito:** verificación humana de que los eventos reportados por voz/texto al Agente
  IA de WhatsApp (peso, vacunación/salud, nacimiento, y ahora reproducción/desparasitación/
  castración/traslado/cambio de arete) quedaron registrados correctamente — nace
  directamente del hallazgo de pérdida de dígitos en identificadores dictados por voz de
  v1.13.0 (ver `CLAUDE.md`, Regla 11, y `ARCHITECTURE.md`, sección 7), como mecanismo de QA
  continuo, no solo para ese incidente puntual.
* **Consumida por:** pestaña "Cattle Event Log" en `main-dashboard` (app `agro-erp`), de
  solo lectura, con filtro y agrupación por Lote agregados en v1.Unreleased sin migración
  nueva (ver `vw_cattle_kpi.lot_name` arriba).
* Cumple el contrato de `created_at` señalado arriba (todas las tablas fuente ya lo tienen).
* **Migración 101:** rama nueva `REGULARIZACION` (una fila por animal con `cattle_livestock.metadata->>'source' = 'REGULARIZACION_PADRON'`, alta por chat de la 099), calcada de `COMPRA`; mismas 18 columnas y tipos. La descripción no incluye `preview_hash` ni el correo de quien registró.
* **Verificado en LOCAL y PRODUCCIÓN el 2026-09-22** (migración 060) **y el 2026-10-04**
  (migración 063) (`n8n-enterprise-db`/`hosting3m_db`), con backup previo y checksum de
  integridad tras transferir el archivo de migración — runbook estándar, ver `CLAUDE.md`.

### `execute_metacrud_write`
* **Purpose:** Centralized Zero-Compute Client mutation gateway.
* **Mechanism:** Validates against `crud_models` whitelist before executing dynamic INSERT/UPDATE.
* ⚠️ Ver `ARCHITECTURE.md`, sección "Hallazgos confirmados sobre `execute_metacrud_write`"
  (v1.9.0) — no es la ruta real de escritura del gateway; incompatible con PK UUID.

### `sp_procesar_salida_ganado(p_electronic_rfid)` — overload legacy de 1 parámetro

*Reemplazado en v1.9.0 — mecanismo actualizado dos veces desde el registro original.*

* **Purpose:** Business rule enforcement for livestock checkout (sale).
* **Signature and invocation unchanged since v1.0.0:** `SELECT sp_procesar_salida_ganado(rfid)`.

### `sp_procesar_salida_ganado(p_electronic_rfid, p_tenant_id, p_rfid_siniiga, p_numero_fuego, p_livestock_id)` — overload de 4/5 parámetros

⚠️ **Gap de documentación retroactivo, cerrado en v1.12.0:** este overload existe en
producción desde v1.9.0 (es el que realmente invoca el gateway Meta-CRUD vía
`spConfigByModel` en el nodo Build Query) y nunca se documentó por separado del overload
legacy de arriba — ambos coexisten como funciones distintas en Postgres (sobrecarga por
firma), no una sola función con parámetros opcionales agregados con el tiempo.

* Mismo patrón de desambiguación multi-identificador y mismas reglas normativas que el mecanismo general.
* **`p_livestock_id uuid DEFAULT NULL`** *(añadido en v1.12.0, 5º parámetro)*: mismo
  patrón que en `sp_procesar_baja_mortandad` — si viene informado, resuelve el animal
  directo por UUID en vez de por los 3 identificadores físicos. Necesario para venta de
  animales sin arete todavía asignado; este parámetro resuelve el *lookup*, no cambia los
  requisitos de venta según especie.
* Ver "Reporte de eventos para animales sin identificador físico" arriba para el flujo
  completo de venta de animales sin arete.
* **Mechanism (as of migration 024, 2026-07-29):**
  * `FOR UPDATE` row-level locking on `cattle_livestock`, unchanged since v1.0.0.
  * **Hard errors** (`RAISE EXCEPTION`, `ERRCODE` P0002/P0001): RFID not registered, or
    already `VENDIDO`.
  * **Regulatory rejections** (`success:false`, no exception — lets the n8n gateway
    distinguish a business rejection from a real data error), evaluated in this order:
    1. **Official ear tag missing** (`fn_has_official_ear_tag(rfid_siniiga)` false) for
       the bovine regime. NOM-001-SAG/GAN-2015 requires the SINIIGA tag for bovines; this
       check was ABSENT until migration 024 — the routine used to authorize non-compliant
       bovine exits. Since migration 096, non-bovine species are exempt from this check.
    2. **TB/BR not covered** for the bovine regime. The 60-day window is the validity of a LOT TEST only
       (`tb_test_date`/`br_test_date`). A production unit with a current entry in
       `herd_free_certificates` for that disease (`fn_is_herd_free`) is exempt from the
       60-day check entirely — a herd-free certificate is valid for 12-24 months.
       This exemption did NOT exist before migration 024: the routine used to reject
       legitimate sales from a certified herd.
    * Since migration 096, `fn_species_requires_bovine_compliance(species)` scopes both
      checks to `BOVINO` without case sensitivity and to unknown/empty species
      (fail-closed). Every other species, including `EQUIDO`, skips both checks.
  * **`fn_species_requires_bovine_compliance(p_species varchar) RETURNS boolean` (migration 096):**
    returns `true` for `BOVINO` in any letter case or for a null/blank species, and `false` for every other
    species. Used to scope the official ear-tag, TB/Brucellosis and transit-guide requirements to the bovine
    regime; unknown or empty species remain strict.
  * **On success:** sets `current_status = 'VENDIDO'`, clears both `upp_origen` AND
    `production_unit_id`, and inserts a `VENTA` row into `historico_movimientos`. Returns
    `tb_herd_free`/`br_herd_free` flags alongside the result for transparency.
* **Compensating reversal:** if a row is mistakenly marked `VENDIDO` (e.g. a test run
  against production), restore the animal by hand and insert a `REVERSION` row in
  `historico_movimientos` (added to the CHECK in migration 025) — never delete the
  original `VENTA` row. The audit table is append-only.
* ⚠️ **Segundo camino de invocación desde v1.11.0:** una venta iniciada por el Agente IA ya
  no llama a este SP directamente — pasa primero por `sp_solicitar_autorizacion`
  (`tipo_evento = 'VENTA'`), y este SP solo se ejecuta al aprobarse, vía el despachador
  `sp_resolver_autorizacion`. Firma e invocación sin cambios; el segundo camino es aditivo.

### `update_current_weight()`
* **Purpose:** Ensures `cattle_livestock.current_weight_kg` is an exact reflection of the latest `cattle_weight_logs` entry without client-side computation.
* **Mechanism:** `AFTER INSERT` trigger on `cattle_weight_logs`. Since migration 131 (production, 2027-01-02), a weigh-in of an earlier day (Mexico City) than another one of the same animal does not change the current weight; weigh-ins dated after today are left out of that comparison.

### `trg_validate_movement_event_tenant()` / `trg_check_movement_event_tenant`
*Añadido en v1.10.0.*
* **Purpose:** Fail-closed multi-tenant isolation for `cattle_movement_events`, since
  `n8n_user` is Postgres superuser and no RLS is in place.
* **Mechanism:** `BEFORE INSERT OR UPDATE` trigger. Resolves `id_company` for whichever
  origin (`production_unit` or `psg_facility`, migration 043) and whichever destination
  (`production_unit`, `psg_facility`, or `external_destination`, migration 039) is actually
  set on the row, and rejects if any of them belongs to a different tenant than
  `NEW.id_company`. Verified: cross-tenant insert rejected with an explicit error naming both
  tenant IDs; same-tenant insert succeeds.

### `trg_validate_movement_animal_tenant()` / `trg_check_movement_animal_tenant`
*Añadido en v1.10.0.*
* **Purpose:** Same fail-closed guarantee, one level down — an animal added to
  `cattle_movement_event_animals` must belong to the same tenant as its parent event.
* **Mechanism:** `BEFORE INSERT OR UPDATE` trigger, resolves the animal's tenant via
  `cattle_livestock -> production_units.id_company` and compares against the event's
  `id_company`.

### `trg_log_identifier_changes()` / `trg_cattle_livestock_identifier_history`
*Añadido en v1.10.0.*
* **Purpose:** Automatic, non-optional audit trail for the three animal identifiers.
* **Mechanism:** `AFTER UPDATE ON cattle_livestock`, `FOR EACH ROW`. Compares `OLD`/`NEW` for
  `numero_fuego`, `rfid_siniiga`, `electronic_rfid` (`IS DISTINCT FROM`, so `NULL→NULL` is
  correctly a no-op); inserts one `cattle_identifier_history` row per changed column. Reads
  `app.identifier_change_reason`/`app.identifier_change_user` (optional session-local
  settings) via `current_setting(..., true)`, defaulting to `CAPTURE_CORRECTION`/`NULL`.
  *(v1.16.0: `update_livestock_tag` depende de este trigger sin pasar ningún `SET LOCAL` —
  ver nota en "Identifier History Subsystem" arriba.)*

---

## Usuarios y accesos por empresa (migración 073)

`users` es global: una persona puede pertenecer a varias empresas. Una empresa administra su personal solo con los procedimientos `sp_access_*`; el modelo
`users` del gateway es de solo lectura desde la 119 y `user_companies` no admite escrituras desde la 073.

* **`access_audit_log`** (`id`, `id_company`, `actor_email`, `is_platform_admin`, `target_email`, `action`, `old_value`, `new_value`, `created_at`): bitácora de altas,
  cambios de rol y de perfil, y (des)activaciones. Solo admite inserciones (`P0120`). No tiene llaves foráneas, para sobrevivir a cambios de cuenta, y
  nunca guarda contraseñas: solo si cambió. El `CHECK` de `action` acepta también `SCOPE_GRANTED` y `SCOPE_REVOKED`, que ninguna función del
  repositorio escribe.
* **`vw_company_members`**: miembros de una empresa, sin `password`. `profile_managed_here = false` significa que la persona pertenece también a otra empresa,
  sin decir a cuál. Modelo del gateway: `company_members`.

| Procedimiento | Qué hace | Modelo |
|---|---|---|
| `sp_access_add_user(p_id_company, p_email, p_names, p_lastname, p_phone, p_role, p_password, p_actor_email)` | Agrega a la persona; crea la cuenta solo si no existe | `access_add_user` |
| `sp_access_update_member` (mismos parámetros) | Cambia el rol; nombre, teléfono y contraseña solo si la persona no pertenece a otra empresa | `access_update_member` |
| `sp_access_set_active(p_id_company, p_email, p_is_active, p_actor_email)` | Activa o desactiva el acceso a esa empresa | `access_set_active` |

Los tres exigen un ADMIN activo de la empresa. Roles que aceptan: `ADMIN`, `EDITOR` y `CUSTOMER`; `OWNER` no.

| Código | Motivo |
|---|---|
| `P0101`, `P0102` | Falta la empresa, o quien lo pide no es ADMIN activo de ella |
| `P0103` a `P0106` | Correo, rol, nombre o contraseña no válidos (mínimo 8 caracteres) |
| `P0107`, `P0108` | Ya pertenece a la empresa, o no pertenece |
| `P0109`, `P0110` | Un ADMIN no cambia su propio rol ni se desactiva; no se puede quitar al último ADMIN activo |
| `P0111` | Correo repetido por mayúsculas o espacios: requiere limpieza manual |
| `P0112` | El perfil es de alguien que también está en otra empresa |
| `P0113` | No se indicó si se activa o se desactiva |

## 🌴 Palm Plantation Subsystem (migration 080)
*Added in migration 080 (2026-10-17). The changelog records the initial database test as LOCAL only;
use the environment-specific state check before asserting deployment. Files: `080_agri_structure.sql`,
`080_tests.sql` (73 checks, always rolled back), `080_rollback.sql` (no DROP/DELETE),
`080_state_check.sql` (read-only), `080_qa_palm_tenant_seed.sql` (QA tenant, separate script).*

Hierarchy: `companys` → `agri_plantations` → `agri_lots` → `agri_rows` (plant count per row).
All timestamps are naive UTC (`timestamp`, `now() AT TIME ZONE 'UTC'`); "today" for date checks is
`America/Mexico_City` (`fn_agri_today_cdmx()`). Nothing is physically deleted (`is_active = false`).

### Tables
| Table | Key columns | Constraints worth knowing |
|---|---|---|
| `agri_variety_catalog` (global, no `id_company`) | `variety_code` (unique, `^[A-Z0-9_]+$`), `variety_name`, `notes`, `is_active`, `created_at` | Seed: `TENERA`, `DURA`, `HIBRIDO_OXG`, `OTRA_SIN_ESPECIFICAR` |
| `agri_plantations` | `id_company` (FK `companys`, no cascade), `plantation_code`, `plantation_name`, `state`, `municipality`, `locality`, `latitude`/`longitude`, `total_area_ha` (12,4), `tenure`, `lessor_name`, `is_default`, `is_active`, `notes`, `metadata`, `created_at`, `updated_at` | Code unique per company among active rows, case/space-insensitive (`uq_agri_plantations_code_active`); one active default per company (`uq_agri_plantations_default_active`); `total_area_ha > 0`; coordinates in range and both-or-none; `tenure` ∈ `PROPIA, RENTADA, EJIDAL, COMODATO`; `lessor_name` only if `RENTADA`; `UNIQUE (id, id_company)` |
| `agri_lots` | `id_company`, `plantation_id`, `lot_code`, `lot_name`, `area_ha` (> 0), `planting_date`, `planting_date_is_approx`, `variety_id`, `seed_supplier`, `planting_pattern` (`TRESBOLILLO, CUADRO, OTRO`), `spacing_m`, `design_density_plants_ha`, `water_regime` (`TEMPORAL, RIEGO`), `soil_type`, `tenure`/`lessor_name` (optional, NULL = inherited) | FK `(plantation_id, id_company)` → `agri_plantations (id, id_company)`; code unique per plantation among active rows; a lot `lessor_name` only if the lot's own tenure is `RENTADA` (NULL-safe: `tenure IS NOT DISTINCT FROM 'RENTADA'`) |
| `agri_rows` | `id_company`, `lot_id`, `row_number` (> 0), `planting_positions` (≥ 0), `alive_plants`, `last_census_date` | FK `(lot_id, id_company)`; `alive_plants BETWEEN 0 AND planting_positions`; row number unique per lot among active rows |
| `agri_row_census_history` (append-only) | `row_id`, `id_company`, `previous_/new_positions`, `previous_/new_alive`, `reason` (`CENSO, RESIEMBRA, PERDIDA, CORRECCION_CAPTURA, ALTA`), `changed_by`, `notes`, `changed_at`, `created_at` | FK `(row_id, id_company)` → `agri_rows`; updates, deletes and truncation rejected |

### Triggers
| Trigger | Table | Behavior |
|---|---|---|
| `trg_agri_plantations_guard` | `agri_plantations` | `id_company` immutable; no create/reactivate in an inactive company; on INSERT `is_default` is computed (first active plantation of the company), never taken from the client; deactivation clears `is_default`; any other `is_default` change outside `sp_agri_set_default_plantation` → `P0088` |
| `trg_agri_lots_guard` | `agri_lots` | plantation must exist in the same company (`P0080`); `id_company`/`plantation_id` immutable (`P0082`); no create/reactivate under an inactive plantation (`P0081`); no future `planting_date` (`P0083`); variety must be active |
| `trg_agri_rows_guard` | `agri_rows` | lot must exist in the same company; `id_company`/`lot_id` immutable; no create/reactivate when the lot or plantation is inactive; on INSERT `alive_plants := planting_positions`; `alive_plants`/`planting_positions` change only with the census procedure flag set (`P0087`) |
| `trg_agri_rows_census_history` | `agri_rows` (AFTER) | History on INSERT (`ALTA`) and on any `planting_positions`/`alive_plants` change (`IS DISTINCT FROM`); reason/actor/notes from `app.agri_census_reason`/`_user`/`_notes`, default `CORRECCION_CAPTURA` |
| `trg_agri_census_history_guard`, `trg_agri_census_history_no_truncate` | `agri_row_census_history` | Append-only (`P0089`); a history row must belong to the company of its row |
| `trg_agri_*_updated_at` | plantations, lots, rows | `updated_at` = UTC now |

### Procedures (all return `jsonb` with `success`)
| Procedure | Roles (checked in the DB by `fn_agri_actor_role`) | Notes |
|---|---|---|
| `sp_agri_set_default_plantation(p_tenant_id, p_plantation_id, p_actor_email)` | ADMIN, OWNER | Locks the company's plantations, clears the old default and sets the new one; `changed=false` if it already was the default |
| `sp_agri_bulk_create_rows(p_tenant_id, p_lot_id, p_from_row, p_to_row, p_positions_per_row, p_actor_email)` | ADMIN, OWNER | Max 500 rows, positions 0–10000, rejects overlaps with active rows (all-or-nothing); also used for a single row (`from = to`) |
| `sp_agri_record_row_census(p_tenant_id, p_row_id, p_alive_plants, p_reason, p_census_date, p_notes, p_actor_email, p_planting_positions DEFAULT NULL)` | count: ADMIN, OWNER, EDITOR; positions: ADMIN, OWNER | Only way to change `alive_plants`/`planting_positions`; validates against the final values; no future dates; a `CENSO` with unchanged numbers writes one explicit history row (previous = new) |

### Views (expose `id_company` and `created_at`)
* `vw_agri_lot_summary`: plantation and variety, own and `effective_tenure`/`effective_lessor_name`,
  `age_years` (completed years), `productive_stage` — **orientative cut-offs, pending confirmation with
  the client**: `INMADURA` <3, `INICIO_PRODUCCION` 3–7, `PRODUCCION_PLENA` 8–20, `PRODUCCION_DECLINANTE`
  21–25, `RENOVACION` >25, `SIN_FECHA` without date —, active rows, `planting_positions`, `alive_plants`,
  `missing_plants`, `real_density_plants_ha`, `density_pct_of_design`, `last_census_date`.
* `vw_agri_plantation_summary`: active lots, `planted_area_ha` (sum of active lots),
  `has_area_inconsistency` (planted > `total_area_ha`, review flag, not an error), plant totals.

### Error codes
| Code | Meaning |
|---|---|
| `P0080` | Not found or not in the active company (never says which company owns it) |
| `P0081` | Parent (company / plantation / lot) inactive |
| `P0082` | Immutable column changed (`id_company`, `plantation_id`, `lot_id`) |
| `P0083` | Future date (planting, census) |
| `P0084` | Role not allowed (incl. an EDITOR changing planting positions) |
| `P0085` | Invalid row range or size (bulk creation) |
| `P0086` | Row range overlaps active rows |
| `P0087` | Invalid census, or `alive_plants`/`planting_positions` changed outside the procedure |
| `P0088` | Default plantation: target inactive, or `is_default` changed outside the procedure |
| `P0089` | Census history is append-only |

### `crud_models` (10 models, none with `id` in `allowed_fields`, none with a DELETE op)
> **Scope note:** "10 models, none with a DELETE op" describes only the 10 palm (`agri_*`) models added by migration 080. It is
> not a statement about the whole table: in production, 24 `crud_models` rows have `DELETE` in `allowed_ops`.
> The gateway (`v6/CRUD`, `Build Query`, `delete` case) never issues a physical `DELETE`; it runs
> `UPDATE <table> SET is_active = false WHERE <pk> = …`. Of those 24 models, 6 have an `is_active` column and therefore get a
> logical deactivation: `cattle_sale_reference_prices`, `companys`, `customer_type`, `hotel_bookings`, `hotel_rooms` and
> `news_articles`. The other 18 have no `is_active` column, so a `delete` fails with a SQL error and changes nothing
> (`cattle_livestock` is one of them). `DELETE` in `allowed_ops` is therefore ineffective for those 18 models.
`agri_variety_catalog` (select all roles, write ADMIN), `agri_plantations` / `agri_lots` (select
ADMIN/OWNER/EDITOR/CUSTOMER, write ADMIN/OWNER), `agri_rows` (no INSERT: rows only via
`sp_agri_bulk_create_rows`; UPDATE ADMIN/OWNER; `planting_positions`, `alive_plants`,
`last_census_date` not writable), `agri_row_census_history` (select ADMIN/OWNER/EDITOR),
`agri_lot_summary` / `agri_plantation_summary` (read only), and the `call_sp` models
`agri_set_default_plantation`, `agri_bulk_create_rows` (ADMIN/OWNER), `agri_record_row_census`
(ADMIN/OWNER/EDITOR). `PalmTelemetry` (id 45): DELETE op removed, `UPDATE` only ADMIN (restored by the
rollback). Rollback backup table: `crud_models_backup_20261017_080`.


## 🌴 Palm Chat Agent Wrappers (migration 083)
*Added in migration 083 (2026-10-24; release details are in `CHANGELOG.md`). Functions only: no table, view or `crud_models`
change. Files: `083_agri_chat_wrappers.sql`, `083_tests.sql` (116 checks, always rolled back), `083_rollback.sql`
(no DROP: the tools answer `disabled`), `083_state_check.sql` (read-only), `083_RUNBOOK.md`.*

Each tool of the palm chat agent (Web Chat and WhatsApp, `postgresTool` wired straight to the AI Agent) is one
`SELECT` of one wrapper. `p_tenant_id` and `p_actor_email` (always the first two parameters, `text`) come from an n8n
expression over the verified session, never from the model. Every parameter is `text`; the wrapper parses it.

**Gate on every call (`fn_agri_chat_ctx`)**, in this order: tenant is `^[0-9]{1,9}$` → `fn_agri_actor_role` finds an
active membership (and the company is active) → `fn_company_business_domain = 'PALM'` → role allowed for the tool.
Otherwise the answer is `{"status":"forbidden"|"not_palm"}` and nothing is read or written.

| Function (n8n tool) | Roles | Notes |
|---|---|---|
| `sp_agri_chat_catalog` (prompt context) | any member | `company_name`, real `role`, categories, units, plantations with lots; names cut to 60 chars, no line breaks |
| `sp_agri_chat_structure` (`list_plantations_and_lots`) | any member | views `vw_agri_plantation_summary` / `vw_agri_lot_summary`, no amounts |
| `sp_agri_chat_lot_summary` (`get_lot_summary`) | any member | one lot; ambiguity never guessed |
| `sp_agri_chat_record_expense` (`register_palm_expense`) | ADMIN, OWNER, EDITOR | 2 steps (`confirmed`), 2-minute duplicate guard (`p_force_duplicate`), calls `sp_agri_record_expense`; the answer never has an amount |
| `sp_agri_chat_void_expense` (`void_palm_expense`) | ADMIN, OWNER | `p_expense_ref` = first 8+ hex characters of the id; reason required; 2 steps; calls `sp_agri_void_expense` |
| `sp_agri_chat_recent_expenses` (`list_recent_palm_expenses`) | ADMIN, OWNER | last 1–10 non-voided expenses with amount and `ref` |
| `sp_agri_chat_expense_balance` (`palm_expense_balance`) | ADMIN, OWNER | periods `TODAY, THIS_WEEK, THIS_MONTH, LAST_MONTH, THIS_YEAR, CUSTOM` (CDMX); whole-company totals; other roles are refused before any read |
| `sp_agri_chat_record_row_census` (`record_row_census`) | ADMIN, OWNER, EDITOR | lot + row number + alive plants, 2 steps, `preview` shows before → after; never changes `planting_positions` |

Helpers: `fn_agri_chat_txt` (NULL for `''`/`null`/`undefined`), `fn_agri_chat_key` (accent/case/punctuation-insensitive
key), `fn_agri_chat_num` (accepts `1,300` and `$1,300.50`), `fn_agri_chat_date` (`AAAA-MM-DD` only),
`fn_agri_chat_ctx` (the gate) and `fn_agri_chat_resolve_scope` (plantation/lot by code or name: exact first, then partial).

**Answer contract:** `status` ∈ `preview | recorded | voided | ok | need_info | duplicate_recent | already_void |
not_found | invalid | forbidden | not_palm | disabled`. `need_info` carries `issues[]` (`type` = `missing | ambiguous |
not_found | invalid`, `field`, `message`, `options`/`candidates`) so the agent asks everything that is missing in one
message. Errors `P00xx` raised by the 080/081 procedures come back as `invalid` with `code` and the Spanish message.
No new error codes.

## 📚 Additional Versioned Schema Migrations (081–093)

The following describes objects and changes present in the corresponding SQL files under
`database/migrations/`. It documents the versioned SQL and does not assert applied status for
databases other than production. As of 2026-11-02, production state checks pass as applied for
migrations 084–088 and 090; migration 089 remains optional and pending. See the
[`REPRO_PRODUCTION_RUNBOOK.md`](./REPRO_PRODUCTION_RUNBOOK.md) for the verified rollout status.

### Agricultural expenses (migration 081)

`agri_unit_catalog` is a global unit catalog (no `id_company`): `id`, `unit_code`,
`unit_name`, `sort_order`, `is_active`, `created_at`.

`agri_expense_categories` is company-scoped: `id`, `id_company`, `category_code`,
`category_name`, `sort_order`, `is_active`, `created_at`, `updated_at`. Active category codes
and normalized names are unique within a company.

`agri_expenses` stores agricultural expenses: `id`, `id_company`, `plantation_id`,
`lot_id`, `category_id`, `expense_date`, `amount`, `quantity`, `unit_code`,
`supplier_name`, `description`, `is_invoiced`, `invoice_folio`, `receipt_url`,
`reported_by_email`, `is_void`, `void_reason`, `voided_by_email`, `voided_at`,
`created_at`. The optional plantation, lot and category references are company-scoped;
a lot requires a plantation. CHECK constraints require a positive amount, positive
optional quantity, quantity/unit together, invoice folio only when `is_invoiced`,
and consistent void fields. Expenses are immutable except for the one-way void
record written by `sp_agri_void_expense`; neither physical deletion nor hard-delete
is used. `receipt_url` has no writer in this migration.

`vw_agri_expense_list` joins the expense with its category, optional plantation and lot,
and unit name. `vw_agri_expense_summary` aggregates non-voided expenses by `grain`,
`period_start`, `period_end`, plantation, lot and category, exposing `total_amount`,
`expense_count` and `created_at`. `sp_agri_expense_balance` returns filtered totals for
`DAY`, `WEEK`, `MONTH` or `YEAR`; it is restricted to `ADMIN` and `OWNER`.
`sp_agri_record_expense` permits `ADMIN`, `OWNER` and `EDITOR` in a palm company;
`sp_agri_void_expense` is restricted to `ADMIN` and `OWNER`.

### Livestock-chat domain guard (migration 082)

`fn_reject_palm_company(p_tenant_id integer)` raises `P0094` when the company domain
is `PALM`; otherwise it returns `true`. Migration 082 adds this function only and does
not add tables or columns. It is called by livestock chat statements before reads or
writes so those tools cannot operate on agricultural tenants. Its rollback replaces
the function body with `RETURN true`; it does not drop the function.

### Derived birth dates and read-only reproduction tools (migration 084)

Migration 084 adds functions, the `fire_number_estimate` type and the internal view
`vw_animal_effective_birth`; it adds no table, column, trigger or `crud_models` row.
The view/tools derive age from supported `numero_fuego` formats without writing the
estimate to `cattle_livestock.birth_date`. The new read tools are
`sp_repro_list_births`, `sp_repro_dam_birth_history`, `sp_repro_births_summary`,
`sp_repro_list_unregistered_historical_births` and
`sp_repro_identifier_quality_report`. They validate company membership and reject
PALM companies; ambiguous identifiers are reported rather than resolved arbitrarily.

### Reproduction: empadre (migration 085)

`repro_empadre_config` stores per-company settings: `id_company`, `min_age_months`,
`min_weight_kg`, `weight_stale_days`, `empadre_window_days`, `notify_enabled`,
`updated_by_email`, `updated_at`, `created_at`. Its defaults are 15 months, 300 kg,
60 days and 90 days when no company row exists; `notify_enabled` is constrained to
`false`. The ADMIN-only
`sp_repro_empadre_set_config` is the configuration interface and cannot enable
notifications.

`repro_empadre_entries` records entries: `id`, `id_company`, `heifer_id`, `bull_id`,
`entry_date`, `method`, `category_at_entry`, `eligibility_trigger`, `warning_code`,
`warning`, `criteria`, `notes`, `registered_by_email`, `batch_id`, `created_at`.
when non-NULL, `method` is constrained to `MONTA_NATURAL` or `INSEMINACION_ARTIFICIAL`;
`eligibility_trigger` is constrained to `EDAD`, `PESO`, `AMBAS`, `NINGUNO`,
`SIN_DATOS` or `NO_APLICA`.

`repro_empadre_voids` records append-only voids: `id`, `id_company`, `entry_id`,
`reason`, `voided_by_email`, `voided_at`; `entry_id` is unique and the reason is
required. The config is changed only by its ADMIN procedure; entries and voids reject
UPDATE, DELETE and TRUNCATE, and tenant guards reject cross-company references.
Procedures include `sp_repro_empadre_get_config`,
`sp_repro_empadre_set_config`, `sp_repro_list_heifers_eligible_for_empadre`,
`sp_repro_log_empadre_entry`, `sp_repro_log_empadre_entry_batch`,
`sp_void_empadre_entry`, `sp_repro_list_empadre_entries` and
`sp_repro_list_open_cows`.

### Reproduction: palpation details (migration 086)

`repro_condition_codes` maps per-company uterine codes: `id_company`, `code`,
`repro_condition`, `source`, `confirmed_by`, `confirmed_at`. `repro_condition` may
be `CICLANDO`, `ESTATICA`, `OTRO`, or NULL while a known code awaits confirmation.

`palpation_repro_details` is an append-only detail linked one-to-one to
`cattle_health_logs`: `id`, `id_company`, `health_log_id`, `livestock_id`, `result`,
`raw_code`, `repro_condition`, `ovary_side`, `mapping_status`, `registered_by_email`,
`created_at`. `result` is `PREÑADA` or `VACÍA`; `ovary_side` is `OI` or `OD`.
`mapping_status` is `MAPPED`, `UNMAPPED`, `EXPLICIT` or `NOT_APPLICABLE`.
A reproductive condition is recorded only for `VACÍA`; the detail preserves the
mapping at the time of the palpation.

The migration adds `sp_repro_log_palpation_batch`,
`sp_repro_list_palpation_due`, `sp_repro_list_upcoming_calvings`,
`sp_repro_list_unmapped_uterine_codes` and `sp_repro_condition_code_set`.
`palpation_repro_details.health_log_id` is unique; `repro_condition` is only allowed
for `VACÍA`, and `mapping_status` determines whether a condition must be present.
Direct UPDATE, DELETE and TRUNCATE of the details table are rejected; the code map
is per-company configuration rather than historical detail.

### Reproduction: births (migration 087)

The migration adds nullable `birth_events.reported_by_email`.

`repro_births_config` stores per-company `id_company`, `possible_duplicate_days`,
`updated_by_email`, `updated_at` and `created_at`; `possible_duplicate_days` defaults
to 240 when no row exists and is constrained to 30–730.

`repro_historical_births` records historical births without creating a calf or
changing the dam's status: `id`, `id_company`, `dam_id`, `birth_date`,
`date_precision`, `calf_sex`, `litter_position`, `source`, `notes`, `entered_by_email`,
`created_at`. `date_precision` is `DAY`, `MONTH` or `YEAR`; `calf_sex` may be
`MACHO` or `HEMBRA`; `source` is `HISTORICAL_NOTEBOOK`,
`HISTORICAL_SPREADSHEET` or `HISTORICAL_OTHER`.

`repro_historical_birth_voids` records append-only voids:
`id`, `id_company`, `historical_birth_id`, `reason`, `voided_by_email`, `voided_at`.
Each historical birth can have at most one void record. Historical rows and voids
reject UPDATE, DELETE and TRUNCATE; tenant guards check the dam/company association.
The date-precision check requires a month/year value to start on the first day of
that period. The single/batch register tools validate duplicate windows; batch
registration is all-or-nothing and limited to 50 lines.

Procedures include `sp_repro_births_get_config`, `sp_repro_births_set_config`,
`sp_repro_register_birth`, `sp_repro_births_batch_preview`,
`sp_repro_births_batch_register`, `sp_repro_register_historical_birth`,
`sp_repro_void_historical_birth` and `sp_repro_list_historical_births`.
`sp_repro_births_batch_preview` is read-only; batch registration revalidates the
input and is all-or-nothing. The migration also updates `sp_register_birth_event`
with the optional reporter email parameter.

### Reproduction: service-to-birth link (migration 088)

Adds nullable `cattle_breeding_events.birth_event_id`, referencing
`birth_events(id)`, with a partial index `idx_breeding_events_birth` for non-NULL
values. New service rows cannot set the link; `fn_trg_breeding_birth_link_guard`
restricts it to a one-time NULL-to-value update, and verifies that the birth has the
same company and dam and that the service is not voided. It rejects changes to other
columns through that update (`P0097`) and cross-company links (`P0096`).
`fn_repro_link_birth_service` links only one plausible, non-voided, unlinked service;
it does not backfill old rows. The migration also replaces
`sp_repro_get_dam_history`, `sp_log_breeding_event` and `sp_void_event`.

### Reversible disable of legacy birth gateway model (migration 089)

Migration 089 changes the existing `crud_models` row for model `nacimiento` /
`sp_register_birth_event` to `allowed_ops = '{}'` and sets its role fields to `NONE`.
It creates `crud_models_backup_089` to preserve the original row for rollback; it
does not delete the model or alter the birth procedure. The migration aborts if the
expected model row or the 085 append-only guard is missing.

### Reproduction: veterinary code meanings (migration 090)

Adds nullable `repro_condition_codes.meaning`, constrained to `NOT_EXAMINED`,
`POSTPARTUM` or `UNFIT`; a row with a `meaning` cannot also have
`repro_condition`. The migration updates the palpation parsing/listing procedures
and adds `fn_repro_code_meaning`, `fn_repro_palp_text` and
`fn_repro_palp_code_info`.
The code semantics are `NR` = `NOT_EXAMINED`, `RP` = `POSTPARTUM`, and
`NO APTO` = `UNFIT`; `MATRIZ OCUPADA` is recognized as a pregnant diagnosis
phrase, not as a stored `meaning`.

### CFDI registration for livestock expenses (migration 091)

`agri_expenses` is the Palma ledger; CFDI invoice records in this migration attach
only to the distinct livestock ledger `cattle_expenses`.

`company_tax_ids` stores receiver RFCs by company: `id_company`, `rfc`, `label`,
`is_active`, `qa_skip_sat`, `created_by_email`, `created_at`, `updated_at`.
The primary key is `(id_company, rfc)`. RFC syntax is checked; company/RFC identity
cannot be changed and rows cannot be deleted or truncated. Retire a receiver by
setting `is_active = false`; `qa_skip_sat` is only set by SQL seed.

`expense_invoices` stores append-only invoice records linked to `cattle_expenses`
(not `agri_expenses`): `id`, `id_company`, `uuid`, `emisor_rfc`, `emisor_name`,
`receptor_rfc`, `serie`, `folio`, `issued_at`, `stamped_at`, `currency`,
`subtotal_cents`, `discount_cents`, `total_cents`, `taxes`, `source_sha256`,
`original_path`, `sat_status`, `expense_id`, `registered_by_email`, `created_at`.
`expense_id` references `cattle_expenses(id)` with `ON DELETE RESTRICT` and is
unique; `(id_company, uuid)` is also unique. Checks constrain RFC/UUID/hash/path
formats, `currency = 'MXN'`, nonnegative subtotal/discount, positive bounded total,
and `sat_status` to `VIGENTE` or `SKIPPED_TEST`. The register validates that the
expense and invoice company match (`P0096`) and rejects UPDATE, DELETE and TRUNCATE
of invoice rows (`P0095`).

The migration adds `sp_company_tax_id_set` (ADMIN/OWNER) and
`sp_expense_invoice_register`; invoice records are written through the latter, not
through `crud_models`. Amounts are reconciled in integer cents
(`subtotal - discount + transfers - withholdings = total`); the procedure does not
calculate tax amounts. Applied in production on 2026-10-30; see `database/migrations/091_093_RUNBOOK.md`.

### CFDI invoice drafts (migration 092)

`expense_invoice_drafts` is server-side draft state:
`id`, `id_company`, `user_email`, `channel`, `invoice`, `source_sha256`,
`original_path`, `sat_status`, `previewed_hash`, `previewed_at`, `consumed_at`,
`created_at`, `expires_at`. `channel` is `CHAT_WEB` or `WHATSAPP`;
`sat_status` is `VIGENTE`, `CANCELADO`, `NO_ENCONTRADO` or `ERROR`.
The email must be normalized; hashes and the company-scoped XML path are validated.
Rows expire after 30 minutes and cannot be deleted or truncated. Updates are limited to
`previewed_hash`, `previewed_at` and `consumed_at`; once set, `consumed_at`
cannot change. The table is not in `crud_models`; drafts are scoped to company and
owner email by the procedures.

`sp_expense_invoice_draft_create` creates a draft,
`sp_expense_invoice_preview` records a preview mark, and
`sp_expense_invoice_confirm` requires a matching preview from the last 15 minutes
for the same draft, category, description and date before calling invoice
registration. Confirmation marks the draft consumed after a `recorded` or `duplicate`
result; expired, consumed and unpreviewed drafts are refused.

**Migration 120 (palm only; applied in production).** The table gets a nullable
`previewed_params jsonb` (`category`, `description`, `expense_date`, `plantation`, `lot`;
text or JSON null, normalised with `fn_agri_chat_txt` like the hash). The 092 guard
function now also lets `previewed_params` change together with `previewed_hash`,
`previewed_at` and `consumed_at`; every other column is still immutable (`P0095`),
`consumed_at` cannot change once set, rows are never deletable. The palm
`sp_agri_expense_invoice_preview` stores `previewed_params` with the hash when the
register dry run answers `preview` (any other status writes nothing). The palm
`sp_agri_expense_invoice_confirm` (same 8-argument signature) keeps its checks and
then requires a preview of the last 15 minutes with non-null `previewed_hash` and
`previewed_params` that hash to `previewed_hash`: with all five arguments NULL / blank it
registers the stored params; with any argument supplied the hash of the arguments
must equal `previewed_hash` (as in 111) and those arguments are used. Drafts previewed
before 120 (NULL params) answer `preview_required` until previewed again. The cattle
functions of 092 never read or write `previewed_params`.

### Automatic receiver RFC registration on confirmation (migration 093)

This migration changes no table, column, trigger or other function. It replaces
`sp_expense_invoice_register` with the same signature as migration 091. On preview,
an unregistered receiver RFC is reported without writing it. On confirmation, an
`ADMIN` or `OWNER` may register the new RFC in the same transaction as the expense,
provided the SAT status is `VIGENTE`; an `EDITOR` still receives
`rfc_not_registered`. An inactive RFC is not reactivated automatically.

## Sale validity and expense dates (migrations 123/124)

Both applied in production on 2026-12-24.

* **123** replaces `sp_procesar_salida_ganado` (4 and 5 parameters) and `sp_procesar_venta_autorizada`, same signatures. The 60 days of
  TB / brucellosis, the herd-free certificate and the movement date compare with `fn_livestock_chat_today()` (Mexico City day), not
  `CURRENT_DATE`. No table or data changes.
* **124** moves 20 `cattle_expenses.expense_date` values one day back and creates `cattle_expense_date_fixes_124`: `expense_id` (PK, FK to
  `cattle_expenses`), `tenant_id`, `old_date`, `new_date`, `fixed_at`, `rolled_back_at`. It is the record `124_rollback.sql` needs: do not
  delete it. It is not in `crud_models`.

## Views with the Mexico City day (migration 125)

Applied in production on 2026-12-25 (`database/migrations/125_RUNBOOK.md`).

* `vw_cattle_kpi`, `vw_upp_compliance_status`, `vw_psg_compliance_status` and `vw_livestock_movement_readiness` compare with
  `fn_livestock_chat_today()` instead of `CURRENT_DATE`. Same columns and limits.
* `vw_palpation_events` (and `vw_palpation_herd`, which reads it) and `fn_repro_palpations` take the day from
  `fn_event_ts_cdmx(event_date, created_at)`, as `vw_cattle_event_log` does.

## Repasto con retorno (migración 098, en producción desde el 2026-11-05)

* `cattle_movement_events` agrega `purpose` (`REPASTO`) y `expected_return_date`. `cattle_movement_event_animals` agrega `return_status`
  (`OPEN`, `RETURNED`, `CANCELLED` o `DIED_AWAY`) y `returned_at`; un animal solo puede tener un renglón `OPEN` (`uq_movement_animal_one_open`).
* `vw_livestock_out_on_loan`: animales prestados, con `is_overdue` según el día de Ciudad de México.
* `sp_return_movement(p_event_id, p_animals, p_return_date, p_actor_email)`: regreso parcial o total, solo ADMIN u OWNER. Sin pantalla ni herramienta que lo use.
* Errores: `P0098` (no se vende ni se finaliza un animal prestado), `P0099` (regreso) y `P0100` (no se puede prestar). Contexto: [`docs/CONTEXT_098.md`](../../../../docs/CONTEXT_098.md).

## Reporte de palpaciones (migración 108, en producción desde el 2026-11-18)

* `vw_palpation_events`: un renglón por palpación (`health_log_id`), con resultado, código, `ranch_term` y `counts_as_palpation` (`NR` no cuenta).
* `vw_palpation_herd`: un renglón por animal (`livestock_id`) con su última palpación. Las dos exponen `id_company`; lectura para ADMIN y EDITOR.

## CFDI: venta o gasto, y gastos de palma (migraciones 109 a 111 y 120)

* **109:** `sp_cfdi_classify(tenant, correo, RFC emisor, RFC receptor)` responde `SALE`, `EXPENSE`, `AMBIGUOUS` o `UNKNOWN`. Es la única entrada para n8n.
* **110:** `sp_expense_invoice_register` rechaza lo que no sea gasto (`not_an_expense`) y nunca da de alta un RFC genérico.
* **111:** `agri_expense_invoices` liga un CFDI con su gasto de palma; el UUID es único por empresa mientras esté `ACTIVE`, y anular el gasto lo libera.
  Procedimientos `sp_agri_expense_invoice_draft_create`, `_preview`, `_register` y `_confirm`.
* **120:** confirmar registra exactamente el último resumen mostrado. Estados y mensajes: [`FACTURAS_CFDI.md`](FACTURAS_CFDI.md).

## Venta directa solo de ADMIN (migración 127, en producción desde el 2026-12-25)

El modelo `salida_ganado` del gateway solo acepta `ADMIN`. La venta pedida al agente y aprobada en Autorizaciones no pasa por él.
Detalle: [`127_RUNBOOK.md`](../database/migrations/127_RUNBOOK.md).

## Hotel maintenance tickets (migrations 094/095)

Migration 094 adds `hotel_maintenance_tickets.id_company` as an `integer NOT NULL`
with `DEFAULT 1`, a foreign key to `companys(id_company)`, and an index on
`id_company`. Migration 095 removes the default, so the column is now `NOT NULL` with
no default. The hotel data belongs to company 1. Migrations 094 and 095 were applied on
2026-11-01.

The updated hotel CRUD workflow was live and verified before migration 095 was applied.
See `database/migrations/094_095_RUNBOOK.md` for the deployment sequence.
