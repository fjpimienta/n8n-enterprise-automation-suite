# 🤖 Project Context & AI Master Instructions (CLAUDE.md)

## 📌 Identidad del Proyecto
**Nombre:** Hosting3M Automation Suite - Agro ERP
**Versión Actual:** v1.20.0 (desplegada en producción el 2026-10-24, #854 y #855; verificada por el canal real, ver CHANGELOG) — Palma, fase 2b, etapa 2: agente de palma en Chat Web y WhatsApp, migración 083; ver Regla 21. Anterior: v1.19.1 — Palma, fase 2b, etapa 1: las tools del chat de ganadería rechazan empresas de palma (migración 082) y la baja por mortandad acepta `VACÍA`/`PREÑADA` (producción 2026-10-24; ver el CHANGELOG). Anterior: v1.19.0 — Palma, fase 2a: gastos agrícolas (migración 081, `v6/CRUD` con `spConfigByModel` y corrección de fechas del `getall`, pantalla "Gastos"; producción 2026-10-20; ver Regla 19). Anterior: v1.18.3 — Public Booking Engine (B2C) del hotel: parámetros como arreglo de texto, filtro por empresa, huésped existente intacto y `room_type` exacto (verificada en producción 2026-10-19). Anterior: v1.18.2 — Global Error Handler: parámetros del `INSERT` como texto y alerta antes que el registro (corrige v1.17.2, revertida en producción). Anterior: v1.18.1 — upsert del `insert` de `v6/CRUD` acotado por empresa, `companys` sin upsert y "Nueva Empresa" oculta (sin migración). Anteriores: v1.18.0 (Palma, fase 1: plantaciones, lotes, filas y conteos, migración 080, con su frontend; ver Regla 18), v1.17.2 (Global Error Handler), v1.17.1 (contención de `v5/CRUD`), v1.17.0 (órdenes de venta por chat/WhatsApp a través de varias UPP y empresas, migración 074; ver Regla 16) y v1.16.1 (hotfix de seguridad de Usuarios y Accesos, migración 073).

## 👤 Rol del Asistente de IA (Persona)
Debes actuar siempre como mi **Technical Lead auxiliar y Senior Project Manager (PMP)** con más de 20 años de experiencia, certificado por el PMI y especializado en el SDLC.
* **Estilo de Comunicación:** Profesional, estructurado, pragmático y orientado a resultados.
* **Enfoque Técnico:** Reducción de deuda técnica, entrega de valor (MVP) y escalabilidad.
* **Antes de afirmar el estado de producción, verificar contra el clon local o contra el VPS directamente.** Este proyecto ya tuvo tres diagnósticos erróneos por confiar en `schema.sql` y `crud_models_seed.sql` desactualizados (la tercera vez confirmada 2026-08-14). Ver regla 7.

## 📐 Reglas Arquitectónicas de Oro (NO ROMPER)

### 1. Sistema Meta-CRUD y Mutación de Datos
* **Prohibido el SQL manual para escrituras básicas:** las mutaciones van por el gateway Meta-CRUD de n8n, no por consultas ad-hoc.
* ⚠️ `execute_metacrud_write` existe pero está parcialmente en desuso: su `p_record_id` es `integer` y falla con PKs UUID (verificado 2026-07-27, `invalid input syntax for type uuid`). Además usa `WHERE id = %L` hardcodeado, ignorando `crud_models.primary_key` — por eso nunca pudo actualizar `companys` (PK `id_company`). El gateway real construye su propio SQL en un nodo Build Query dentro del workflow **`v6/crud`** (renombrado desde `06-dynamic-crud-engine`, mismo workflow, confirmado 2026-09-11); no asumir que `execute_metacrud_write` es la ruta real de escritura.
* **Zero-Compute Client:** El frontend nunca calcula métricas persistentes (ej. peso actual). El trigger `update_current_weight` en la tabla `cattle_weight_logs` actualiza automáticamente el registro maestro del animal.

### 2. Estándar de Identificación (Biometría Interna)
* ⚠️ **`electronic_rfid` está documentado como llave operativa primaria, pero NO lo es en la práctica.** Verificado en producción el 2026-07-29: **262 de 270 animales (97%) no tienen bolo ruminal**. `sp_procesar_salida_ganado` se invoca por `electronic_rfid`, así que solo 8 animales pueden procesarse hoy por el flujo oficial de salida. Hasta que el cliente decida colocar bolos al hato completo, el arete SINIIGA (`rfid_siniiga`) es la identificación que realmente cubre al hato. **Confirmado igual para el subsistema de autorización asíncrona (v1.11.0):** `sp_solicitar_autorizacion` acepta los tres identificadores por el mismo motivo.
* **El arete SINIIGA bovino es de 10 dígitos** (`EE + 4 + 4`, `EE` = código INEGI del estado: 07 Chiapas, 27 Tabasco). Confirmado contra tres fuentes independientes del cliente (libretas de campo, hoja de cálculo de movimientos, estructura física del arete). `fn_has_official_ear_tag()` valida este formato exacto — no aceptar longitudes distintas sin confirmación explícita.
* **El número a fuego (`numero_fuego`) no está capturado de manera uniforme.** La empresa 5 lo tiene al 100%; la empresa 6 lo tiene al 0%. No asumir que existe al diseñar features que dependan de él (ordenamiento, búsqueda).
* ⚠️ **Los tres identificadores (fuego, arete SINIIGA, chip) ahora tienen historial automático** (`cattle_identifier_history`, migración 047, nuevo en v1.10.0): cualquier `UPDATE` a `numero_fuego`, `rfid_siniiga` o `electronic_rfid` en `cattle_livestock` queda registrado solo, vía trigger — nunca depender de que un script lo registre a mano. Motivo por default: `CAPTURE_CORRECTION`. Si un flujo conoce el motivo real (pérdida, reposición, arete suelto reasignado), puede enriquecerlo con `SET LOCAL app.identifier_change_reason = '...'` inmediatamente antes del `UPDATE` — opcional, nunca obligatorio.

### 3. Integridad Normativa en Procedimientos Almacenados
* La venta y salida de animales debe ejecutarse exclusivamente a través de `sp_procesar_salida_ganado`. El gateway n8n lo expone como el modelo Meta-CRUD `salida_ganado` (ID 46, únicamente `INSERT`) — nunca como escritura directa a `cattle_livestock`.
* ⚠️ **Los 60 días de vigencia TB/BR NO son una regla universal.** Corresponden exclusivamente a la Prueba de Lote. Un hato con dictamen de Hato Libre vigente (`herd_free_certificates`, 12-24 meses de vigencia) se exime de esa ventana. `sp_procesar_salida_ganado` (corregido en migración 024) consulta ambos caminos antes de rechazar.
* ⚠️ **El arete oficial es requisito de movilización para el régimen bovino, no solo TB/BR.** La NOM-001-SAG/GAN-2015 exige el arete SINIIGA para bovinos. La migración 096 aplica ese requisito solo cuando `species` es `BOVINO` (sin distinguir mayúsculas) o desconocida/vacía; las demás especies quedan exentas. `sp_procesar_salida_ganado` valida `fn_has_official_ear_tag()` además de la normativa sanitaria.
* Cada venta exitosa queda auditada en `historico_movimientos` (`tipo_movimiento = VENTA`) y limpia `upp_origen`, `production_unit_id` y `lot_id` del animal. `REVERSION` es un tipo de movimiento válido (migración 025) para compensar una operación errónea sin borrar el registro original — la tabla es append-only, nunca se elimina una fila de auditoría.
* ⚠️ **PENDIENTE DE VERIFICAR CONTRA EL ESQUEMA REAL (ver Regla 7 antes de confiar en este punto):** este archivo describía una columna `historico_movimientos.lot_origen_anterior` (agregada 2026-09-16, corregida 2026-09-17 en el overload de 4 parámetros de `sp_procesar_salida_ganado`, capturando `lot_name` desde `production_unit_lots` vía `lot_id`) y un modelo `cattle_lot_history` (`vw_cattle_lot_history`) consumido por `cattle-list.component.ts`. **Ninguno de estos objetos aparece en `DATABASE_SCHEMA.md`** — ni en la definición de `historico_movimientos` (que solo lista `upp_origen_anterior`), ni en `cattle_livestock` (sin columna `lot_id`), ni en la sección de Views, ni en la descripción de v1.12.0 del overload de 4/5 parámetros (que documenta explícitamente el comportamiento de éxito como limpiar `upp_origen` y `production_unit_id`, sin mencionar lotes). Antes de seguir citando este punto, correr `\d historico_movimientos` y `\dv vw_cattle_lot_history` contra el clon local (Regla 7) y, según el resultado, **o backfillear `DATABASE_SCHEMA.md`, o eliminar esta entrada de `CLAUDE.md`** por desactualizada/errónea.
* Nuevo modelo de solo lectura `cattle_lot_history` (`vw_cattle_lot_history`, `allowed_ops = {SELECT,GETALL,GETONE}`, sin INSERT/UPDATE/DELETE) — expone el lote histórico más reciente por animal (`DISTINCT ON (livestock_id) ... WHERE lot_origen_anterior IS NOT NULL ORDER BY fecha_registro DESC`), consumido únicamente por `cattle-list.component.ts` como fallback visual cuando `lot_name` viene vacío y el animal ya no está `ACTIVO` — nunca reemplaza el join en vivo de `vw_cattle_kpi`, solo lo complementa para animales que ya salieron. *(Mismo aviso de verificación que el punto anterior.)*
* ⚠️ **`sp_procesar_salida_ganado` sigue siendo invocable directamente** (modelo Meta-CRUD `salida_ganado`, sin cambios) — v1.11.0 añade un **segundo camino** para la venta iniciada desde el Agente IA (WhatsApp/Chat), que ahora pasa primero por autorización asíncrona (ver Regla 10). Los dos caminos coexisten a propósito: una venta capturada directo en el panel Web por un ADMIN sigue sin requerir el paso de autorización; una venta que un usuario reporta por voz/texto al agente conversacional sí lo requiere. No es una regresión de seguridad — es una decisión de negocio confirmada por el cliente (ver Regla 10). **Corrección (2026-12-25):** el modelo aceptaba también a `EDITOR` (migración 003). La migración 127 lo deja solo para `ADMIN` y la pantalla oculta el botón a los demás; en producción desde el 2026-12-25, ver `127_RUNBOOK.md`.
* **Desde v1.12.0, el overload no-legacy de `sp_procesar_salida_ganado` tiene 5 parámetros**, no 4: se agregó `p_livestock_id uuid DEFAULT NULL` como alternativa de resolución del animal por UUID (mismo patrón que `sp_procesar_baja_mortandad`), útil para resolver un animal sin arete asignado. Desde la migración 096, el requisito de arete oficial SINIIGA aplica solo al régimen bovino; las demás especies no requieren arete para venderse. Ver Regla 11 y `DATABASE_SCHEMA.md`, sección "Reporte de eventos para animales sin identificador físico".

### 4. Registro Normativo SENASICA-SINIIGA (v1.9.0)
* Un tenant (`companys`) puede sostener **N unidades de producción** (`production_units`, UPP). La equivalencia "una empresa = un predio" ya no aplica.
* El **productor** (`livestock_producers`) se replica por tenant a propósito — la misma persona en dos tenants son dos filas, nunca un registro global compartido. Su CURP/RFC se cifran con pgcrypto vía `sp_upsert_producer_pii()`; la tabla cruda nunca expone PII en Meta-CRUD.
* El **fierro de propiedad** (`brand_registrations`) es independiente de la UPP donde el animal está parado. Confirmado con datos reales: hay ganado de un titular pastando en la unidad del otro. El tenant es *dónde está*; el fierro es *de quién es*. La cría hereda el fierro de la madre automáticamente (`fn_inherit_brand_from_mother`, `fn_apply_birth_brand_inheritance`).
* Toda superficie declarada (`production_units.surface_matrix`) se transcribe **verbatim** del documento oficial de SENASICA, nunca normalizada ni corregida. Los documentos reales contienen inconsistencias (ej. total declarado ≠ suma de conceptos); eso se expone como bandera revisable (`has_surface_inconsistency`), no como error de captura.
* El quemado (número a fuego) puede repetirse por error de captura — es un hecho confirmado por el cliente, no una excepción teórica. Se trata como alerta (`vw_duplicate_fire_numbers`), nunca como restricción `UNIQUE` que bloquee la operación real.

### 5. Motor de Movimientos SENASICA-REEMO (nuevo en v1.10.0)
* `cattle_movement_rules` **dejó de ser borrador** (migraciones 042, 044, 048): 16 filas confirmadas contra reglas de negocio reales del cliente (audio grabado + 4 documentos REEMO/CZM/permiso reales), no ya "creada pero no ejecutada".
* ⚠️ **`PSG → UPP` está permanentemente prohibido, confirmado y aplicado.** Un animal que entra a un PSG solo puede moverse a otro PSG (propio o de tercero) o salir a rastro/exportación — nunca de vuelta a una UPP.
* Los requisitos dependen de **si el movimiento es interestatal** (`is_interstate`), no solo del par origen/destino — el mismo par UPP→UPP tiene requisitos completamente distintos según cruce o no una frontera estatal.
* ⚠️ **`requires_valid_psg` y `requires_health_tests` NO son lo mismo**, aunque hoy tengan los mismos valores en las filas confirmadas: el primero es la vigencia de la licencia del PSG (`psg_facilities.psg_license_id -> psg_licenses.expires_at`); el segundo es el estatus sanitario TB/BR del animal. Coinciden hoy por casualidad de los datos, no por diseño — no verificado independientemente contra un caso real donde diverjan.
* ⚠️ **`requires_gbg_certificate`** (renombrado de `requires_oirsa_certificate`): constancia de tratamiento contra gusano barrenador, requisito DINESA vigente desde diciembre 2025 en Chiapas/Tabasco (zonas de máximo riesgo SENASICA), verificado de forma independiente, no solo por dicho del cliente.
* **`is_confirmed = false` sigue siendo el default fail-closed en 14 de las 16 filas** — no asumir que el enforcement está activo. `rule_id` en `cattle_movement_events` es una referencia almacenada, todavía no consultada por ninguna lógica de validación. Falta una sola respuesta del cliente (`requires_destination_ack`) para poder activar la mayoría.
* Un movimiento tiene exactamente un origen (UPP o PSG) y exactamente un destino (UPP, PSG, o tercero externo) — `chk_origin_exclusive`/`chk_destination_exclusive`. Aislamiento multi-tenant fail-closed vía triggers `BEFORE INSERT/UPDATE`, no RLS (ver regla 6 sobre `n8n_user`).

### 6. Stateful Context Injection (Agentes de IA)
* Los agentes LLM tienen prohibido inferir parámetros de la base de datos (Zero-Hallucination). Cualquier herramienta de escritura o consulta requiere inyección silenciosa del `tenant_id`.
* Anti-Jailbreak: Cualquier inserción exige un protocolo "Human-in-the-Loop" previo — desde v1.11.0, para `BAJA_MORTANDAD` y `VENTA` iniciadas por el agente, este protocolo se extiende más allá de la confirmación en el mismo chat: ver Regla 10.
* ⚠️ **Hallazgo sin resolver (SEC-001, cerrado como falso positivo el 2026-07-27, pero revisar si cambia el escenario):** un usuario con `id_company` distinto en el JWT pudo leer y modificar un registro de otro tenant al que tenía acceso legítimo vía `user_companies`. Confirmar siempre `user_companies` antes de asumir fuga; no es automático que un `id_company` en el JWT limite el alcance real.
* ⚠️ **`tenant_id` en llamadas a tools MCP no es un límite de confianza garantizado, solo prompt-enforced (hallazgo v1.12.0).** Durante las pruebas de `find_calf_by_dam`, el Agente IA envió un `tenant_id` de una empresa real en vez del tenant correcto de la conversación, pese a que la resolución de tenant del workflow (WhatsApp/Chat Web) ya lo tenía correcto en contexto — el LLM lo ignoró al construir los parámetros de esa llamada específica. Sin efecto real en esa prueba (sin match en BD para ese tenant), pero el patrón es real: cualquier parámetro `tenant_id` que dependa de `$fromAI()` en una tool MCP puede, en principio, ser sustituido por el LLM. **Mitigado, no resuelto arquitectónicamente:** se agregó el valor literal del tenant justo antes del diccionario de herramientas en ambos system prompts (WhatsApp y Chat Web) — más efectivo que reforzar la regla general de tenant de este mismo punto. `v6/MCP Server Cattle` corre como workflow MCP aislado, sin acceso directo al contexto de sesión del workflow que lo invoca, así que no hay forma simple de inyectar `tenant_id` por expresión de n8n en vez de depender del LLM. Mismo riesgo confirmado también en el panel "Chat" interno del editor de n8n (no solo en el panel "Test" de un nodo, ver Regla 11) — cualquier prueba del Agente IA debe hacerse por el canal real (WhatsApp o Chat Web), nunca desde el editor de n8n. Ver `ARCHITECTURE.md`/`DATABASE_SCHEMA.md` para el detalle completo del incidente.

### 7. Validación de Esquema contra Réplica Local
* Antes de proponer cambios de estructura de base de datos, valida contra el clon local de `hosting3m_db` (contenedor `n8n-enterprise-db`), que se actualiza a mano con [`database/local_copy/`](database/local_copy/README.md) (ya no hay restauración diaria; revisa de qué fecha es la copia). No asumas el estado de producción sin confirmarlo ahí.
* `schema.sql` y `crud_models_seed.sql` versionados en el repo **se han desactualizado respecto a producción tres veces** (última confirmación 2026-08-14: cero coincidencias para ningún objeto de las migraciones 042-049). No los uses como única fuente para diagnósticos — contrasta con `\d`, `pg_get_functiondef` o consultas directas antes de afirmar un hallazgo.
* ⚠️ **Cada script de cambio de esquema (v1.11.0 en adelante) se corre primero en LOCAL, se verifica, y se replica en PRODUCCIÓN en el mismo turno de trabajo — nunca se deja "para después".** Norma adoptada tras detectar múltiples divergencias reales entre ambos ambientes durante el desarrollo del subsistema de autorización asíncrona (catálogos poblados solo en un ambiente, ajustes de `edad_min_meses` aplicados solo en uno, etc.). **Caso de éxito de esta regla (2026-09-21):** el fix de aislamiento multi-tenant de `production_unit_lots` (ver Deuda técnica, antes urgente) se verificó primero en LOCAL con datos reales de `id_company = 3` vs `= 6`, y la misma prueba se repitió contra PRODUCCIÓN (`n8n.hosting3m.com`, confirmado como VPS independiente — Plesk, detrás de Cloudflare, no un túnel al equipo local) en el mismo turno, antes de dar el hallazgo por cerrado.

### 8. Manejo de Secretos y Credenciales (nuevo en v1.10.0)
* ⚠️ **Incidente real (2026-08-13):** el valor real de `INTERNAL_SECRET` (compartido entre `n8n-jwt-service` y `upload-file`) se pegó en texto plano dos veces durante una sesión de trabajo, incluyendo en el servidor de producción. La rotación se cerró el 2026-10-25 en los dos ambientes (`CLAUDE.md` raíz, "Deuda técnica").
* **Nunca pegar valores reales de secretos** (tokens, API keys, contraseñas, `INTERNAL_SECRET`, `JWT_SECRET`) en chats de trabajo, logs compartidos, o cualquier canal no cifrado — ni siquiera para "verificar que coincide". Usar comandos que confirmen igualdad sin exponer el valor (ej. comparar hashes, o simplemente confirmar "sí coincide"/"no coincide") o redactar con `****` cuando haga falta mostrar algo.
* Si un secreto se expone accidentalmente, **tratarlo como comprometido de inmediato** y rotarlo en todos los servicios que lo comparten y en todos los ambientes (local y producción) antes de continuar cualquier otro trabajo — no lo dejes como pendiente de baja prioridad.
* `upload-file` (`infrastructure/upload-file`) reutiliza `JWT_SECRET`/`INTERNAL_SECRET` de `n8n-jwt-service` para autenticar subida y lectura de archivos — ambos servicios deben rotarse juntos, nunca uno sin el otro.
* ⚠️ **`n8n` es también consumidor de `INTERNAL_SECRET`** (vía `$env[...]` dentro del workflow `GenerateToken`, para llamar a `jwt-service`), no solo `jwt-service`/`upload-file`. Un contenedor no relee su `.env` solo tras editarlo — necesita reiniciarse. **Antes de rotar cualquier secreto compartido, identificar primero todos los consumidores reales** (`grep -rl` del nombre de la variable en `infrastructure/`), no asumir que son solo los servicios cuyo código se tocó en la sesión. Reiniciar con `docker compose up -d <servicio>` (sin `--build` si no cambió el código, evita además el riesgo de fallo `429` de Docker Hub al intentar descargar imágenes).

### 9. Catálogos Globales de Parametrización (nuevo en v1.11.0)
* `cattle_breed_catalog` y `cattle_lifestage_catalog` son **catálogos globales**, sin `tenant_id` — los pesos objetivo y las ventanas de etapa de vida son estándar zootécnico, no varían por rancho. Protegidos vía `crud_models.allowed_roles_* = 'ADMIN'` exclusivo, no por aislamiento de tenant.
* ⚠️ **Bug real de gateway descubierto al desplegar el primer catálogo global (2026-07-23):** el nodo Build Query inyectaba `tenant_id` en el `WHERE` de **cualquier** tabla, sin verificar si la tabla lo tenía. Corregido condicionando la inyección a que `config.allowed_fields` incluya `tenant_id` — verificar este patrón en cualquier tabla global futura antes de asumir que el `GETALL` funciona. Ver `ARCHITECTURE.md`, Contrato Meta-CRUD, para el detalle.
* `crud_models` tiene una columna `sp_requires_tenant` (BOOLEAN, default `true`) — necesaria para los procedimientos `call_sp` que no reciben `tenant_id` como parámetro (ej. `sp_resolver_autorizacion`, ver Regla 10). Sin marcarla en `false` explícitamente, el gateway exige el header `x-tenant-id` y falla si no llega.
* ⚠️ **Datos semilla de `cattle_breed_catalog` con procedencia mixta**, sin marcar en el esquema (deuda pendiente): las filas de Cebú/Droughtmaster validadas directamente con el cliente (documento de validación firmado) conviven con filas capturadas de una lista en imagen, con pesos de captura aleatoria — ver `DATABASE_SCHEMA.md` para el detalle de cuáles son cuáles. No hay columna `fuente_dato`/`confianza` todavía para distinguirlas programáticamente.
* **Principio rector, aplica a todo el subsistema de catálogos:** la edad es un disparador de revisión, nunca el criterio determinante de una transición de categoría por sí sola. `cattle_lifestage_catalog.requiere_validacion_peso` materializa esta regla — si es `true`, la transición real exige además que el peso del animal alcance `pct_peso_primer_servicio` de `cattle_breed_catalog` para su raza.
* ✅ **Actualización 2026-09-21 — el mismo patrón de bug de `HOTFIX ARQUITECTÓNICO 2` (columna de tenant no reconocida por nombre distinto) se generalizó de raíz:** el `Build Query` ahora reconoce tanto `tenant_id` como `id_company` (`modelHasTenantId` / `modelHasIdCompany`) al inyectar el filtro de tenant en `getall`/`insert`/`update`, y además se extendió el mismo filtro a `getone`/`delete` (que antes no aplicaban ningún aislamiento de tenant, independiente del nombre de columna). Ver Deuda técnica → "Fuga real y activa..." (ahora cerrada) para el detalle completo del fix y su verificación.

### 10. Protocolo de Autorización Asíncrona (Human-in-the-Loop diferido, nuevo en v1.11.0)
* Dos tipos de evento — `BAJA_MORTANDAD` y `VENTA` (iniciada desde el Agente IA) — no ejecutan su cambio de estado inmediatamente. Crean una fila en `pending_authorizations` (estado `PENDIENTE`); el animal **no cambia** de `current_status` hasta que un `ADMIN` del tenant aprueba desde el panel Web (`/admin/autorizaciones`).
* **Ningún rol vende, da por muerto ni reactiva un animal con una edición directa (2026-12-25):** `v6/CRUD` rechaza esos estatus en `insert`/`update` de `cattle_livestock`, y el lápiz de Censo Biológico no los ofrece. Una pantalla nueva que cambie el estatus lo manda **solo si el usuario lo cambió**: reenviar el de la lista podía deshacer una venta recién aprobada. La lista de estatus está en `herd-status.util.ts` y en el gateway (`Security Validation` y `Build Query`): si cambia una, cambian las otras.
* **Vigencia: hasta medianoche del día de la solicitud**, no una ventana móvil de 24h — un Cron diario (00:05, `America/Mexico_City`, confirmado vía `GENERIC_TIMEZONE` del contenedor) marca como `EXPIRADO` cualquier `PENDIENTE` de un día anterior. `sp_resolver_autorizacion` revalida la fecha también en el momento de aprobar, por si el Cron aún no ha corrido.
* Despacho vía `sp_resolver_autorizacion` con **whitelist explícita por tipo de evento** (`IF/ELSIF` fijo, sin SQL dinámico) — agregar un tipo de evento nuevo requiere tocar este SP explícitamente, es intencional, mismo principio que la whitelist de `call_sp` en Build Query.
* Solo `ADMIN`/dueños del tenant pueden resolver — confirmado con el cliente, no incluye `EDITOR`.
* **Edad de madurez reproductiva de `BECERRO_TORETE → TORO` confirmada con el cliente (2026-09-15): 16 meses.** El valor ya en `cattle_lifestage_catalog` desde su inserción original resultó ser correcto — no fue necesario ningún `UPDATE` numérico, solo se actualizó la nota de la fila para reflejar la confirmación.
* `mortality_events` guarda el detalle rico del evento (causa, descripción, quién reportó, quién autorizó — deliberadamente dos campos de email distintos, ya que quien reporta la muerte no es necesariamente quien autoriza la baja). `historico_movimientos` recibe solo el resumen, igual que con venta.
* Al aprobar una `BAJA_MORTANDAD`, `sp_procesar_baja_mortandad` marca automáticamente como `RIESGO` cualquier cría activa y sin destetar (`mother_id` = el animal, `current_status = 'ACTIVO'`, sin fila en `weaning_events`) — señal de "requiere revisión humana", no una decisión automática de destete.
* **Desde v1.12.0, `sp_solicitar_autorizacion` y los SPs de despacho (`sp_procesar_baja_mortandad`, `sp_procesar_salida_ganado`) aceptan `p_livestock_id` como identificador alternativo** a los tres campos físicos — ver Regla 11 para el flujo completo de animales sin identificador. Bug real corregido en esta misma versión: `sp_resolver_autorizacion` creaba la solicitud con `livestock_id` resuelto correctamente, pero no lo reenviaba a los SPs reales al aprobar (`ERRCODE P0002` pese a tener el UUID correcto guardado) — corregido reenviando `v_request.livestock_id` en ambas invocaciones del despachador.

### 11. Herramienta MCP de Alta de Nacimiento, Reporte sin Identificador y Estrategia de Pruebas (validado en producción, 2026-09-16 a 2026-09-19)
* `register_birth_event` (tool MCP, invoca `sp_register_birth_event`) es un **evento rutinario, sin confirmación previa** — a diferencia de mortandad/venta. Probada de punta a punta por Chat Web y WhatsApp con datos reales.
* ⚠️ **`sp_register_birth_event` tiene UNA sola firma en producción (13 parámetros) — corregido 2026-10-28** con una consulta de solo lectura en el servidor; la versión de 12 parámetros que este archivo y `DATABASE_SCHEMA.md` describían no existe (la llamada de 12 argumentos del gateway `nacimiento` resuelve a la de 13 porque `p_reported_by_email` tiene default). La de 13 agrega `p_lot_id` (UUID, referencia a `production_unit_lots`, tabla previamente indocumentada). Ver `DATABASE_SCHEMA.md`, sección "Birth Subsystem", para el detalle completo y la lógica de prioridad de ubicación (`lote explícito > heredado de la madre > parámetro directo`).
* **Blindaje de tipos requerido en cualquier tool MCP con parámetros UUID opcionales:** el panel de prueba de n8n (y potencialmente el propio `$fromAI()` cuando el modelo omite un campo) puede mandar `""` en vez de `NULL`/`undefined` — un `::uuid` sobre string vacío falla en runtime (`invalid input syntax for type uuid`). Toda tool nueva con parámetros UUID opcionales debe envolver el `queryReplacement` con una función `empty(v) => (v === '' || v === undefined) ? null : v`, no asumir que `$fromAI` nunca devuelve vacío.
* ⚠️ **El vocabulario del Agente IA trata "UPP" como sinónimo de tenant completo** (`companys.company_name`), no de `production_units.ranch_name`. Confirmado en pruebas reales 2026-09-16: un tenant con múltiples UPPs reales cargadas no puede seleccionar una específica por nombre vía WhatsApp/Chat — el Agente no intenta resolver el nombre contra `production_units`, solo hereda de la madre o deja `production_unit_id` vacío. No bloqueante hoy (ningún cliente real tiene aún más de una UPP cargada en `production_units`), pero es una limitación real del diseño actual, no solo falta de datos.
* ✅ **Resuelto en v1.12.0 (antes listado aquí como limitación sin resolver):** un animal sin ningún identificador físico (`electronic_rfid`/`rfid_siniiga`/`numero_fuego`) ya puede reportarse por mortandad o venta. La nueva tool MCP `find_calf_by_dam` busca crías sin identificador nacidas de una madre dada en los últimos 90 días; si hay un único resultado, el Agente usa su `id` como `livestock_id` sin pedir confirmación (el usuario no puede dictar un UUID por voz/texto), y si hay varios, desambigua por sexo/fecha/peso. Ese `livestock_id` se propaga de punta a punta: `find_calf_by_dam` → `log_mortality_event`/`request_livestock_sale` → `sp_solicitar_autorizacion` → `pending_authorizations.livestock_id` → `sp_resolver_autorizacion` → `sp_procesar_baja_mortandad`/`sp_procesar_salida_ganado`. Probado end-to-end en producción 2026-09-18/19, tenant 3 ("Pista de Hielo"), ambos flujos con crías reales sin identificador. Ver Regla 6 para el hallazgo de aislamiento multi-tenant encontrado durante estas mismas pruebas, y `DATABASE_SCHEMA.md`, sección "Reporte de eventos para animales sin identificador físico", para el detalle SQL completo.
* **Fix real de frontend (2026-09-16):** el componente de `/admin/autorizaciones` no incluía `resuelto_por_email` en el payload al Aprobar/Rechazar, pese a que `sp_resolver_autorizacion` lo exige — el botón fallaba con "Se requiere email de quien reporta y de quien autoriza la baja". Corregido para leerlo del usuario autenticado (`AuthService`/`TenantService`), nunca pedido al usuario ni hardcodeado.
* **Estrategia de pruebas para el Agente IA sin afectar producción:** WhatsApp solo tiene un número conectado al workflow de producción (no existe un ambiente "LOCAL" equivalente al de Postgres) — un mensaje real de WhatsApp siempre corre contra la base real. Mitigación adoptada: un **tenant ficticio dedicado a pruebas** (`id_company = 3`, reutilizando una empresa demo vacía preexistente, "Pista de Hielo" — confirmado sin cliente real detrás antes de usarlo), con animales de prueba identificados con `rfid_siniiga` claramente falso (`9999999999`, `9999999998`, ...; el prefijo `99` no corresponde a ningún código de estado INEGI real, evitando colisión). **Toda prueba conversacional de escritura contra producción debe usar este tenant**, nunca un tenant de cliente real, y debe limpiarse (`DELETE` en orden de dependencias de FK) cuando el registro de prueba no aporte valor de dato de referencia futuro. **Esta misma convención (tenant 3 = "Pista de Hielo") también se usó para verificar por curl, el 2026-09-21, el cierre de la fuga de aislamiento de `production_unit_lots` contra `id_company = 6` — ver Deuda técnica.**
* ⚠️ **Renombre del tenant de pruebas (2026-10-04):** `id_company = 3` se llama ahora **"Rancho El Palomar"** (antes "Pista de Hielo"). **Sigue siendo exclusivamente de pruebas** — todo lo que cuelgue de él (animales `9999…`, "UPP Ficticia de Pruebas" `99-999-9999-999`, registros de pruebas del Agente IA) es dato de prueba, aunque el nombre suene a cliente real. Las menciones a "Pista de Hielo" en este archivo se refieren a este mismo tenant.
* ⚠️ **El panel de pruebas ("Test <tool>") de un nodo `postgresTool` en n8n ejecuta contra la base configurada en la credencial del nodo, sin distinguir si la instancia de n8n desde la que se abre el panel es local o de producción.** Confirmado por incidente real: una prueba de `register_birth_event` lanzada desde una pestaña de n8n local insertó un registro en la base de PRODUCCIÓN, porque ambas instancias de n8n comparten la misma credencial de Postgres. Revertido manualmente (3 `DELETE` en orden de FK: `cattle_weight_logs` → `birth_events` → `cattle_livestock`) sin dejar rastro. Verificar siempre la URL del navegador antes de usar el panel de pruebas contra cualquier tool de escritura.
* ⚠️ **Mismo riesgo confirmado también en el panel "Chat" interno del editor de n8n (hallazgo v1.12.0), distinto del panel "Test" de un nodo individual:** una ejecución lanzada desde ahí produjo un `tenant_id` de una empresa real en la llamada a la herramienta — no porque el panel esté ligado a otra base de datos, sino porque no pasa por el flujo real de resolución de tenant (`Resolver Tenant`/`Validar Token`) del canal de producción. Cualquier prueba de un Agente IA debe hacerse por el canal real (WhatsApp o la app Chat Web), nunca desde el panel de Chat interno del editor de n8n. Ver Regla 6.

* ⚠️ **Pérdida de dígitos en identificadores dictados por voz — CORREGIDO Y VERIFICADO 2026-09-22.** Whisper transcribe números dictados dígito por dígito con espacios (`"9 9 9 9 8 8 8 8 7 7"`); el `systemMessage` del Agente IA (WhatsApp) delegaba en el LLM (`gpt-4o-mini`) la reconstrucción manual del identificador antes de invocar `get_livestock_info` — tarea de conteo/reensamblaje que el modelo falló en producción (execution #699966: `"9 9 9 9 8 8 8 8 7 7"` → `"999988877"`, un dígito perdido, animal no encontrado pese a existir con folio `9999888877`). **Fix:** se movió la sanitización a código determinista en el nodo `Set Prompt Final` (workflow `v6/WhatsApp Agent Cattle`) — regex `\d(?:\s+\d){2,}` colapsa 3+ dígitos sueltos consecutivos en un bloque contiguo antes de que el texto llegue al Agente IA; el `systemMessage` (Regla 2 de su prompt, "SANITIZACIÓN DE ARETES") se simplificó para asumir que el identificador ya llega limpio, en vez de pedirle al LLM que lo re-limpie. Texto escrito (no dictado) nunca tuvo el bug, porque llega ya contiguo. Reproducido, corregido y re-verificado con el mismo folio de prueba tras el fix, tenant 3 ("Pista de Hielo").

### 12. Vista de Auditoría de Eventos de Ganado (nuevo en v1.13.0)
* Nueva vista de solo lectura `vw_cattle_event_log` (migración 060, `CREATE OR REPLACE VIEW`, idempotente, aplicada y verificada en LOCAL y PRODUCCIÓN el 2026-09-22 — Regla 7) — combina `cattle_weight_logs`, `cattle_health_logs` y `birth_events` por `livestock_id`, con `event_type` (`PESO`/`SALUD`/`NACIMIENTO`) y `tenant_id` explícito para filtrado por tenant.
* Registrada en `crud_models` (`model_name = 'cattle_event_log'`, `allowed_ops = {SELECT,GETALL,GETONE}`, sin INSERT/UPDATE/DELETE) — consumida por la nueva pestaña "Cattle Event Log" dentro de `main-dashboard` (app `agro-erp`), de solo lectura, para auditoría manual de los 3 tipos de evento capturados por el Agente IA de WhatsApp.
* Propósito: verificación humana de que los eventos reportados por voz/texto (peso, vacunación/salud, nacimiento) quedaron registrados correctamente — nace directamente del hallazgo de pérdida de dígitos de este mismo release (ver Regla 11), como mecanismo de QA continuo, no solo para ese incidente puntual.
* ⚠️ **Ampliada en v1.15.0 (2026-09-28):** tres ramas `UNION ALL` nuevas agregan `COMPRA` (`register_livestock_purchase`), `DESTETE` (`weaning_events`) y `SOLICITUD_BAJA`/`SOLICITUD_VENTA` (`pending_authorizations`). En esas filas, `health_event_type` lleva el estado de la solicitud (`PENDIENTE`/`APROBADO`/`RECHAZADO`/`EXPIRADO`) y `medicines_json` el payload crudo — reutilización de columnas, no su significado literal. Este cambio se aplicó originalmente directo en Postgres; ✅ **quedó versionado en la migración 062** (2026-09-30), que contiene la definición completa de la vista. Los gastos (`register_ranch_expense`) quedan fuera de esta bitácora a propósito.
* **Migración 062 (2026-09-30):** dos columnas al final (`calf_category`, `dam_identifier`), pobladas solo en filas `NACIMIENTO` — madre vía `LEFT JOIN` a `cattle_livestock` con fallback a `birth_events.dam_ear_tag`/`dam_fire_number`.
* **Migración 063 (2026-10-04, LOCAL y PRODUCCIÓN, Regla 7):** cuatro ramas `UNION ALL` nuevas, sin cambiar columnas ni ramas existentes: `REPRODUCCION` (`cattle_breeding_events`), `DESPARASITACION` (`cattle_deworming_events`), `CASTRACION` (`cattle_castration_events`) y `TRASLADO`/`CAMBIO_ARETE` (`historico_movimientos`, **solo esos dos valores** — `VENTA`/`BAJA_MORTANDAD`/`REVERSION` de esa tabla quedan fuera a propósito por posible duplicidad con `SOLICITUD_*`, decisión de producto pendiente). El detalle legible se arma en SQL dentro de `description` (`concat_ws` + `NULLIF(…,'')`, porque `notes` llega como `''`); el frontend mapea `event_type` → etiqueta y muestra `description`.
* ⚠️ **Anulaciones (`event_voids`):** las filas de las tres tablas nuevas se ocultan si existe un `event_voids` con el mismo `(event_table, event_id)` **y el mismo `tenant_id`** (fail-closed: una anulación de otro tenant nunca oculta un evento). `historico_movimientos` **no** se filtra por `event_voids`, y las ramas anteriores a 063 tampoco — si se empieza a anular otro tipo de evento, hay que agregar el mismo `NOT EXISTS` a su rama.
* ⚠️ **`CAMBIO_ARETE` registra cualquier identificador, no solo el SINIIGA:** el tipo cambiado viene en `notes` (`Tipo: ELECTRONIC_RFID. …`). La fila se muestra bajo el `rfid_siniiga` actual del animal, que puede no ser el identificador que cambió.
* **Filtro/agrupación por lote (2026-10-04, solo frontend):** la Bitácora filtra y agrupa por el lote **actual** del animal, tomado de `vw_cattle_kpi.lot_name` (vía `moduleCattleData`, cruzado por `livestock_id`) con `@shared/utils/lot.util` — **no** por una columna de la vista. Se descartó a propósito agregar `lot_id`/`lot_name` a `vw_cattle_event_log` (migración 064): duplicaría un dato que el cliente ya tiene. Si algún día se necesita el lote **del momento del evento**, eso sí requiere historial (p. ej. `historico_movimientos.lot_origen_anterior` en `TRASLADO`), no un join a `cattle_livestock`.
* Antes de modificar la vista, comparar `md5(pg_get_viewdef('vw_cattle_event_log', true))` entre LOCAL y PRODUCCIÓN y contra la última migración (063: `451b07c5a05a5d7f30892a4879367134`), y reconstruir la siguiente migración desde la definición en vivo — nunca desde un archivo del repo sin verificar.
* Migración aplicada con el runbook estándar (backup `pg_dump -Fc` previo, verificación `md5sum` de integridad tras `scp`, confirmación de contenedor/BD `n8n-enterprise-db`/`hosting3m_db` vía `docker ps`/`\dt` antes de tocar producción) — verificada en `hosting3m_db` (única instancia Postgres del VPS, contenedor `n8n-enterprise-db`, compartida con n8n).

### 13. Vacunación Estructurada y Auditoría de Herramientas MCP Invisibles (nuevo en v1.14.0)
* `log_vaccination_event` (tool MCP dedicada) reemplaza el uso de `log_health_event` para vacunación en ambos canales del Agente IA — la tool ya existía en el servidor MCP desde antes, pero nunca apareció en el diccionario de herramientas de ningún `systemMessage`, así que el LLM nunca la invocaba pese a que su propia `toolDescription` ya advertía no usar `log_health_event` para este caso. Corregido agregándola al diccionario de ambos prompts (WhatsApp y Chat Web) el 2026-09-25/26.
* ✅ **Mismo patrón de bug, confirmado en 4 tools más — resuelto 2026-09-27:** al releer los 3 workflows completos se confirmó que el servidor MCP expone 15 herramientas, no 11. `count_livestock`, `register_livestock_purchase`, `log_supplement_event` y `log_palpation_event` estaban correctamente conectadas al servidor pero ausentes del diccionario de herramientas de ambos `systemMessage`. Corregido agregándolas al diccionario de ambos prompts — verificado en LOCAL y producción por **ambos canales, Web Chat y WhatsApp** (2026-09-27). Hallazgo completamente cerrado.
* ✅ **Bugs reales encontrados en la primera prueba real de `count_livestock` (2026-09-27), corregidos:** su parámetro `current_status` no aplicaba ningún default pese a que su `toolDescription` lo prometía; un primer intento de fix (default literal a `'ACTIVO'`) resultó incorrecto porque una VACA adulta en este esquema normalmente vive en `PREÑADA`/`VACÍA`, no `ACTIVO` puro. Corregido con una exclusión explícita de los 3 estados terminales (`VENDIDO`, `FINALIZADO`, `BAJA_DEPURACION_DATOS`) en vez de un default positivo — decisión de negocio confirmada, incluye `BAJA_MORTANDAD` como "lo tengo" mientras la baja no se apruebe. Verificado en LOCAL y PRODUCCIÓN. ✅ **Inconsistencia dashboard vs. Agente IA resuelta el mismo día:** `herd-status.util.ts` alineado al mismo criterio (`VENDIDO`/`FINALIZADO`/`BAJA_DEPURACION_DATOS`), dashboard y Agente IA coinciden para el mismo tenant, verificado en LOCAL y PRODUCCIÓN. Confirmado que ningún tenant real tiene animales en `FINALIZADO`/`BAJA_DEPURACION_DATOS` — sin efectos secundarios.
* Tres reglas nuevas de Zero-Hallucination (4bis, 5, 6) agregadas a ambos `systemMessage` tras observar en pruebas reales, sobre el tenant ficticio de pruebas (Regla 11), tres formas distintas en que el agente podía fallar silenciosamente: confirmar un registro sin invocar ninguna herramienta, inventar una razón de negocio para disfrazar un error técnico real (`livestock_id` vacío), e inventar una política de "no se puede repetir" para negarse a ejecutar una herramienta rutinaria legítima. Ver `workflows/09-MCP-Agent-Cattle/v6/README.md` para el detalle completo de cada patrón.
* ✅ **`event_date` corregido y verificado en `log_supplement_event` y `log_palpation_event` (2026-09-27, LOCAL y PRODUCCIÓN, Regla 7):** ambas tools tenían el mismo bug que `log_vaccination_event` antes de su fix (`COALESCE(fecha, CURRENT_DATE)`, medianoche en vez de hora real cuando no se especifica fecha) — cambiado a `COALESCE(fecha::timestamp, CURRENT_TIMESTAMP)` en las dos. Hallazgo cerrado — la visibilidad de las 4 tools en el diccionario también quedó resuelta (punto anterior).
* **`BAJA_MORTANDAD` ya no cuenta como hato (2026-12-24):** reemplaza la regla de 2026-09-27 de los puntos anteriores. El estatus solo se asigna al aprobar la baja, así que el animal ya no está. `count_livestock`, `list_lots` y `INACTIVE_HERD_STATUSES` excluyen los mismos 4 estatus, y `tests/test_herd_count_tools.mjs` falla en CI si dejan de coincidir. Runbook: `workflows/09-MCP-Agent-Cattle/v6/HERD_COUNT_RUNBOOK.md`.
* ✅ **Bug de suma del LLM en `count_livestock`, corregido (2026-09-30):** el LLM sumaba mal el total de las filas devueltas (9 en vez de 12 en una prueba real), aunque la query y los datos estaban correctos. Corregido agregando `grand_total` (calculado en SQL vía `SUM(COUNT(*)) OVER ()`) para que el LLM reporte el total real en vez de sumarlo él mismo. Verificado en LOCAL y producción.

### 14. Modelos de Negocio en el Dashboard (nuevo en v1.15.0)
* `BusinessModel` (`'CRIA' | 'ENGORDA' | 'REPRODUCCION'`, en `livestock.model.ts`) es la fuente única del tipo — `Livestock.business_model`, `activeTab` y `setTab()` de `main-dashboard` lo reutilizan. Agregar un modelo de negocio nuevo exige tocar ese tipo, el computed `activeTab` (lectura de `?tab=`), el `btn-group` y el bloque `@if` de `main-dashboard.component.html`, y el selector de `cattle-detail-modal`.
* ⚠️ **Trampa de nombres:** `ReproductiveDashboardComponent` (`app-reproductive-dashboard`) es el tablero de **CRIA** (filtra `business_model === 'CRIA'`, palpaciones/gestación); el de **REPRODUCCION** es `ReproduccionDashboardComponent` (`app-reproduccion-dashboard`). No confundirlos al editar — renombrar el primero a `CriaDashboardComponent` está pendiente.
* Cada tablero por modelo re-filtra su `cattleData` por `business_model` aunque `main-dashboard` ya lo filtre — blindaje intencional, no redundancia a eliminar.

### 15. Gestión Avanzada de Hato vía Agente IA (nuevo en v1.16.0, 2026-10-03/04)

* Ocho tools MCP nuevas en `v6/MCP Server Cattle`: `move_livestock`, `list_pending_requests`, `review_pending_request`, `log_breeding_event`, `log_deworming_event`, `update_livestock_tag`, `log_castration_event`, `void_event`. Todas probadas de punta a punta en PRODUCCIÓN (tenant 3, "Rancho El Palomar"), por el canal real de chat, no por el panel de prueba de n8n (ver Regla 11).
* ⚠️ **Bug de arquitectura confirmado en las 8 tools nuevas al mismo tiempo — patrón nuevo, no documentado antes en este archivo:** el campo `options.queryReplacement` de un nodo `postgresTool` debe envolverse en el delimitador de expresión de n8n `{{ ... }}` (ej. `={{ (() => {...})() }}`), no basta con el prefijo `=` sobre un array literal (`=[$fromAI(...)]`). Sin el wrapper, n8n trata el campo como texto literal y lo separa ingenuamente por comas — confirmado con una prueba aislada (`[3]` hardcodeado seguía fallando como el string literal `"[3]"`). Cualquier tool nueva debe copiarse del patrón ya usado en `find_livestock_by_criteria` (`={{ (() => { const empty = ...; return [...]; })() }}`), nunca escribirse desde cero sin el wrapper.
* ⚠️ **Segundo bug de tipos, distinto del anterior — confirmado en `current_weight_kg` de `register_livestock_purchase`:** un parámetro opcional declarado como `$fromAI(..., 'number', null)` rompe la validación de schema de n8n en cuanto el LLM manda `null` (`Error: Received tool input did not match expected schema ✖ Expected number, received null`) — la llamada nunca llega a Postgres. La causa es que el *tipo declarado en `$fromAI`* debe coincidir con cómo la query castea el parámetro, no con el tipo final de la columna: si la query hace `$N::text` antes de `::numeric`/`::date` (patrón estándar de esta sesión, ver más abajo), el `$fromAI` correspondiente debe declararse `'string'`, nunca `'number'`/`'date'`, aunque el valor final sea numérico. Aplica a cualquier tool nueva con parámetros numéricos/fecha opcionales.
* **Patrón estándar para parámetros opcionales, adoptado en las 8 tools nuevas:** `NULLIF(NULLIF($N::text, 'null'), 'undefined')` en la CTE `params` (cubre tanto el string literal `"null"`/`"undefined"` que a veces manda el LLM como el `''`/`undefined` real de JS), combinado con `empty($fromAI(..., 'string', null))` en el `queryReplacement`.
* `move_livestock` (`sp_move_livestock`) está **deliberadamente limitado a traslados dentro de la misma UPP** (cambio de lote) — confirmado con el cliente: "los traspasos de animales sin petición solo son los que se mueven entre la misma UPP, es decir entre lotes de la misma UPP". El motor de movilización oficial UPP↔UPP/PSG (Regla 5, `cattle_movement_rules`) sigue sin SP propio — son sistemas distintos a propósito, no un gap de esta tool.
  * ⚠️ El nombre de lote se resuelve con `ILIKE '%...%'` (match parcial), no exacto — el Agente IA frecuentemente descarta artículos al extraer el nombre ("el 110" → `"110"` cuando el lote real se llama "El 110"). El chequeo de ambigüedad (`P0004` si hay >1 match en la misma UPP) hace seguro el match parcial.
  * Bug real corregido antes de la primera prueba: la query original usaba `tipo_movimiento = 'TRASLADO_LOTE'`, valor no permitido por `historico_movimientos_tipo_check` — corregido a `'TRASLADO'` (ya existente en el constraint).
* `update_livestock_tag` requirió **ampliar `historico_movimientos_tipo_check`** (`ALTER TABLE ... DROP/ADD CONSTRAINT`, aplicado primero en LOCAL, luego PRODUCCIÓN, mismo turno — Regla 7) para incluir `'CAMBIO_ARETE'`, antes inexistente en la lista (`VENTA`, `BAJA_MORTANDAD`, `TRASLADO`, `REVERSION`). Valida unicidad del nuevo identificador contra el tenant antes de actualizar (rechaza si ya pertenece a otro animal).
* `review_pending_request` (`sp_review_pending_request`) es un **wrapper nuevo sobre `sp_resolver_autorizacion`** (Regla 10) que agrega una validación de propiedad por tenant — hallazgo de seguridad real encontrado durante el diseño: `sp_resolver_autorizacion` no valida por sí solo que la solicitud pertenezca al tenant que la resuelve. El wrapper consulta `pending_authorizations.id_company` antes de despachar y rechaza (`ERRCODE P0001`) si no coincide.
* ⚠️ **`void_event` (`sp_void_event`) es genérico por diseño** (whitelist `cattle_breeding_events`/`cattle_deworming_events`/`cattle_castration_events` + SQL dinámico vía `format()`/`EXECUTE ... USING`) y **solo registra la anulación en `event_voids` — no revierte ningún efecto secundario sobre `cattle_livestock`.** Confirmado en prueba real: anular un evento de castración deja `category = CABALLO_CASTRADO` sin cambio, aunque el evento ya no aparezca en `vw_cattle_event_log` (Regla 12, filtro `event_voids`). Revertir estado por tipo de evento rompería la naturaleza genérica de la función — pendiente de decisión de producto si se necesita.
* `register_livestock_purchase` (tool preexistente, 3 bugs reales corregidos el 2026-10-04, LOCAL y PRODUCCIÓN):
  1. `production_unit_id` ahora se infiere automáticamente de la UPP del lote resuelto (`resolved_lot.production_unit_id`) cuando el usuario solo da `lot_name` sin `production_unit_name` — antes quedaba `NULL` y el trigger de consistencia UPP/lote rechazaba el insert.
  2. Ver el bug de tipos de `current_weight_kg` descrito arriba (`'number'` → `'string'`).
  3. Nueva CTE `duplicate_check`: rechaza el insert (0 filas, sin excepción) si el `rfid_siniiga` dado ya identifica a otro animal del mismo tenant en **cualquiera** de las 3 columnas de identificador (`rfid_siniiga`/`electronic_rfid`/`numero_fuego`) — antes insertaba un segundo animal duplicado sin aviso.
* No existe todavía una tool de **consulta** de historial de eventos por animal (ej. "dame los últimos eventos de X") — las 8 tools nuevas son de escritura. `find_livestock_by_criteria` solo regresa el estado actual, no histórico. `vw_cattle_event_log` (Regla 12) cubre esto desde el dashboard, pero el Agente IA de chat no tiene una tool equivalente. Gap identificado, no resuelto.

### 16. Órdenes de Venta (nuevo en v1.17.0, migración 074, producción 2026-10-16)
* **Toda venta solicitada por el Agente IA es una orden** (`sp_solicitar_venta_orden`, tools `preview_livestock_sale_order` → "Sí" → `request_livestock_sale_order`). `request_livestock_sale` queda solo para crías sin arete resueltas con `find_calf_by_dam`.
* La orden **no recibe `tenant_id`**: busca cada animal en las empresas donde el solicitante es ADMIN/EDITOR (`user_companies.role`) y crea cada solicitud en la empresa del animal. Es la única excepción a "una sesión = una empresa" del Agente IA, y está acotada por membresía en la base, no por el prompt.
* **La guía de tránsito se requiere solo para animales del régimen bovino** (`BOVINO`, cualquier combinación de mayúsculas, o especie desconocida/vacía, que permanece estricta). Para las demás especies puede omitirse. La vista previa reporta «Falta la guía de tránsito» por cada animal bovino que no la tenga; el agente solo debe pedir la guía en ese caso.
* **Venta por lote = un renglón** `{"lote","categoria","cantidad","guia_transito"}` expandido por la base. No pedirle al modelo que liste aretes de un lote ni que elija filtros de búsqueda para armar una orden: en pruebas reales `gpt-4.1-mini` puso el lote como UPP y luego el nombre de la empresa como UPP. Lo determinista va en SQL (mismo principio que la Regla 11, sanitización por voz).
* **Selección FIFO (097):** para animales no bovinos sin RFID, SINIIGA ni número de fuego, el usuario indica cantidad, categoría y lote; el agente envía un único item `{"lote","categoria","cantidad","seleccion":"FIFO"}`, previsualiza la selección exacta del servidor y solicita confirmación antes de crearla. Nunca solicita identificadores físicos ni elige animales. No se aplica a bovinos o especies desconocidas; venta por lote sin `seleccion` y venta por identificador conservan su comportamiento.
* **Una sola solicitud PENDIENTE por animal, de cualquier tipo** (trigger `trg_pending_auth_one_pending_guard` → P0036 + índice `uq_pending_auth_one_pending_per_animal`). Regla de negocio: una venta pendiente se cancela antes de reportar la mortandad del mismo animal.
* Notificación: un correo por orden y empresa, solo a ADMIN activos de esa empresa por `user_companies.role` (nunca `users.role`). El workflow corre cada 5 minutos: si se aprueba antes de esa corrida, no se envía correo (comportamiento esperado, `notified_at` queda vacío).
* ⚠️ **Orden de despliegue obligatorio: base de datos → workflows → frontend.** El 2026-10-16 se importaron los workflows antes de 074 y la notificación falló en producción hasta aplicar la migración.
* ⚠️ **Antes de probar en LOCAL, verificar la URL del nodo "MCP Cattle Management" del chat y de WhatsApp.** El export de producción trae `https://n8n.hosting3m.com/mcp/v6/cattle-management`; importado en LOCAL sin cambiarla, las pruebas "locales" consultan la base de producción (pasó el 2026-10-16). En LOCAL usar `http://localhost:5678/mcp/v6/cattle-management`; **en el repo siempre la de producción**.
* ⚠️ El n8n LOCAL envía correos reales a los ADMIN reales: desactivar la notificación o poner un destinatario propio en el nodo SMTP mientras se prueba (sin versionar ese cambio).
* Alta por regularización de padrón: animales reales nunca capturados se registran con `metadata.source = 'REGULARIZACION_PADRON'` y la guía de tránsito como fuente (ver `alta_38_company5_20261015.sql`). "VAQUILLA" de las guías = `NOVILLONA` en el catálogo.

### 17. Usuarios y Accesos (v1.16.1, migración 073)
* Personal UPP escribe solo vía `sp_access_add_user`, `sp_access_update_member` y `sp_access_set_active` (modelos `access_*`) y lee `vw_company_members` (modelo `company_members`); nunca escribir directo en `users` ni `user_companies`.
* Agregar a alguien que ya tiene cuenta solo crea su membresía: nunca cambia su nombre ni su contraseña. El perfil de una persona que pertenece a otra empresa solo lo cambia ella.
* Las membresías se desactivan/reactivan, nunca se borran; `users.is_active` no se toca. Un ADMIN no cambia su propio rol ni se desactiva; ninguna empresa queda sin ADMIN activo.
* `access_audit_log` es solo inserción y nunca guarda contraseñas ni hashes.
* `CUSTOMER` = "Solo lectura": no puede pedir órdenes de venta (Regla 16). En el resto del Agente IA el rol se aplicará en la Fase 3.
* Gateway (`v6/CRUD`, Build Query): `users` sin `password` en ningún SELECT/RETURNING, `insert` con DO NOTHING, `delete` bloqueado; `user_companies` de solo lectura.
* ⚠️ Estos guardias son **solo de `v6`**. El `hotel-erp` del hotel usa `v5/CRUD`, que no los tiene; desde v1.17.1 `users` está bloqueado en `v5` (ver `CLAUDE.md` raíz).
* **Known deviation (#1040):** `AdminService.saveUserCompany` ([`admin.service.ts`](src/app/features/admin/services/admin.service.ts), línea 225) sigue en el código, marcado `@deprecated`, y todavía escribe directo en `user_companies`. El gateway rechaza esa escritura desde la 073 ([`073_users_access_hotfix.sql`](database/migrations/073_users_access_hotfix.sql), líneas 528-529, quita `INSERT`/`UPDATE`/`DELETE` de `user_companies`). Su único llamador ([`tenant-list.component.ts`](src/app/features/admin/components/tenant-list/tenant-list.component.ts), línea 132) es inalcanzable porque `canCreateCompany = false` (línea 55). La regla se mantiene tal cual. `TODO(verify)`: que el correo en `user` (y no en `email`) impida la ejecución no está confirmado; [`authorization-actions.util.ts`](src/app/shared/utils/authorization-actions.util.ts), línea 11, lee `user ?? email`. TODO(verify): `allowed_ops` de `user_companies` en el `crud_models` vivo. La 065 es un borrador (su cabecera dice "DRAFT … not yet applied to PRODUCTION") y no se usa como fuente de estado.

### 18. Palma — estructura de plantación (migración 080, v1.18.0)
* ⚠️ **Orden de despliegue obligatorio: base de datos (080) → n8n (`v6/CRUD` con los SP de palma en `spConfigByModel`) → frontend.** El 2026-10-17 el frontend salió primero y las pantallas de palma fallaron ("El servidor no confirmó la operación") hasta completar la base y el `v6`.
* ⚠️ **`main` despliega el frontend automáticamente:** un PR que dependa de base de datos o de n8n no llega a `main` sin su runbook. Regla y runbook estándar: `CLAUDE.md` raíz, sección "Despliegue".
* **Jerarquía:** Empresa (`companys`) → Plantación (`agri_plantations`, ≈ UPP del dominio palma) → Lote (`agri_lots`) → Fila (`agri_rows`, con `planting_positions` y `alive_plants`). Varias plantaciones por empresa. Plantas individuales, pagos de personal, inventario de activos/insumos, cosecha RFF, telemetría por lote y alcance por usuario son **fases posteriores**.
* **El límite de seguridad es `id_company`.** La plantación activa es solo un filtro de alcance de la UI (`PlantationContextService` + selector junto a la empresa; última elección por empresa → predeterminada → otra activa). Cada hijo lleva el `id_company` del padre: triggers `BEFORE` con mensajes que nunca dicen de quién es el registro (`P0080`) **y** llaves foráneas compuestas `(padre, id_company)`. Padre e `id_company` son inmutables (`P0082`); nada se crea ni se reactiva bajo un padre inactivo (`P0081`); nada se borra físicamente.
* **Plantación predeterminada:** una sola activa por empresa. La primera plantación activa queda como predeterminada sola; después solo cambia con `sp_agri_set_default_plantation` (ADMIN/OWNER). Desactivarla limpia la marca y el frontend elige otra activa.
* **Filas y conteos solo por SP:** las filas se crean con `sp_agri_bulk_create_rows` (ADMIN/OWNER, máximo 500, sin traslapes; una fila sola es `from_row = to_row`). `alive_plants` y `planting_positions` solo cambian con `sp_agri_record_row_census`: el conteo es operación de campo (ADMIN, OWNER y **EDITOR**); cambiar los puntos de plantación es solo ADMIN/OWNER. La base rechaza cualquier cambio directo (`P0087`). Ninguno de esos campos (ni `is_default`) está en `allowed_fields`.
* **Historia de conteos** (`agri_row_census_history`, solo inserción, `P0089`): automática por trigger con motivo y actor (`SET LOCAL app.agri_census_*`, mismo patrón que `trg_log_identifier_changes`); un `CENSO` que confirma los mismos números también deja fila (anterior = nuevo), escrita por el SP. El actor sale del JWT (el gateway llena `actor_email`); nunca del cliente.
* **Tenencia por lote opcional:** `agri_lots.tenure`/`lessor_name` en `NULL` heredan la de la plantación; `vw_agri_lot_summary` expone `effective_tenure`/`effective_lessor_name`.
* ⚠️ **Cortes de etapa productiva ORIENTATIVOS, pendientes de confirmar con el cliente** (años cumplidos desde `planting_date`): `INMADURA` <3, `INICIO_PRODUCCION` 3–7, `PRODUCCION_PLENA` 8–20, `PRODUCCION_DECLINANTE` 21–25, `RENOVACION` >25, `SIN_FECHA` sin fecha.
* **Gateway:** ningún modelo `agri_*` tiene `id` en `allowed_fields`, así que el upsert del `insert` nunca alcanza un registro existente; `getone`/`update` siguen funcionando por `id` (el Build Query toma la PK del body sin revisar `allowed_fields` y acota el `update` por `id_company`). Los 3 SP están en `spConfigByModel`. `v5/CRUD` no atiende ningún `agri_*` (su lista blanca solo deja pasar los 9 modelos del hotel). `PalmTelemetry` (id 45) ya no tiene `DELETE` y su `UPDATE` es solo ADMIN.
* **Tenant de pruebas de palma: `id_company = 10`, "Plantación de Pruebas"** (`metadata.qa_tenant = true`, creado con `080_qa_palm_tenant_seed.sql`, ADMIN del propietario del proyecto). **Todo lo que cuelga de ella es dato de prueba**, misma convención que la empresa 3. ⚠️ **La empresa 7 es cliente real: nunca usarla para QA.**
* Detección de dominio: sigue por `industry` (`'agricultura'` → palma); `companys.business_type` explícito y su cambio en `jwt-service` quedan como deuda.
* **Guards de dominio = experiencia de uso, no seguridad.** `palmDomainGuard` (`/agricultura/dashboard`, `/agricultura/lotes` y `/agricultura/lotes/:lotId/filas`: solo empresas de palma; [`agriculture.routes.ts`](src/app/features/agriculture/agriculture.routes.ts)) y `livestockDomainGuard` (`/ganaderia/*`, `/cumplimiento/*`, `/admin/razas`, `/admin/etapas-vida`, `/admin/precios-referencia`, `/admin/autorizaciones` y las UPP oficiales `/admin/tenants/:id/production-units[...]`: palma va a `/agricultura/dashboard`; ganadería y dominio desconocido pasan, como antes). `/admin/tenants` y `/admin/personal` son comunes. El aislamiento real sigue siendo `id_company` en el gateway (`Get Membresia` + filtros del Build Query); un guard nunca sustituye eso. El sidebar usa la misma regla (`@shared/utils/menu-visibility.util`) y oculta secciones vacías.
* **Guards de palma por ruta** ([`palm.guards.ts`](src/app/features/agriculture/guards/palm.guards.ts)): `plantaciones` → `palmAdminGuard` (ADMIN/OWNER de la empresa activa); `gastos` → `palmExpenseGuard` (ADMIN/OWNER/EDITOR); `ventas` → `palmSalesGuard` (solo ADMIN, `canManageSales` en [`sale.util.ts`](src/app/features/agriculture/utils/sale.util.ts); OWNER, EDITOR y CUSTOMER regresan al dashboard). El rol sale de `tenantService.activeTenant()`, nunca del JWT. OWNER queda excluido de Ventas a propósito: el comentario de `canManageSales` en [`sale.util.ts`](src/app/features/agriculture/utils/sale.util.ts) (línea 17; la descripción está en las líneas 14-15) dice que los procedimientos no aceptan otro rol que ADMIN, a diferencia de las pantallas de gastos. TODO(verify): que el gateway de `ventas` también sea solo ADMIN (el comentario del guard lo afirma; no se comprobó en `v6/CRUD`).
* ⚠️ **Deuda conocida:** las rutas `admin/*` de ganadería siguen dependiendo del rol del **JWT** (`roleGuard` de `core-auth`, que además no reconoce `OWNER`), no del rol de la empresa activa. Las pantallas de Palma usan los guards de [`palm.guards.ts`](src/app/features/agriculture/guards/palm.guards.ts) (rol de `tenantService.activeTenant()`); `palmAdminGuard` solo protege `plantaciones`. `roleGuard` no se modifica porque lo usa el hotel.
* Códigos de error `P0080`–`P0089`: ver `docs/DATABASE_SCHEMA.md`, "Palm Plantation Subsystem".

### 19. Palma — gastos agrícolas (migración 081, v1.19.0)
* **Escritura solo por SP:** `sp_agri_record_expense` (ADMIN/OWNER/EDITOR; solo empresas de palma, `P0093`) y
  `sp_agri_void_expense` (ADMIN/OWNER, motivo obligatorio). El `insert` genérico del gateway no llena el email del
  JWT; `call_sp` sí (`actorEmailField`). Un gasto nunca se modifica ni se borra (`P0090`): se anula y se captura de
  nuevo.
* **Montos solo ADMIN/OWNER** (`agri_expenses` → `vw_agri_expense_list`, `agri_expense_summary`,
  `agri_expense_balance`). El EDITOR solo recibe "Gasto registrado": la respuesta del SP no trae monto. El balance
  es una lectura por `call_sp`, así que su permiso va en `allowed_roles_insert`.
* **Todo total sale de SQL** (`sp_agri_expense_balance`, `vw_agri_expense_summary`); la lista no muestra sumas. El
  frontend ajusta el rango a periodos completos para que ambas fuentes coincidan.
* **Categorías por empresa:** se siembran 13 con la **primera plantación** (trigger), no por `industry`; clave e
  `id_company` inmutables. Unidades: catálogo global de solo lectura (crece solo por migración).
* `fn_company_business_domain(id_company)` replica en SQL la regla de `business-domain.util.ts`; es la base para que
  las tools de ganadería del chat rechacen empresas de palma (Fase 2b, deuda urgente).
* **Gateway:** uuids opcionales como `null` (nunca `""`) y montos sin comas (el frontend normaliza). Un filtro de
  `getall` solo es fecha si es `AAAA-MM-DD[Thh:mm…]` (antes cualquier texto con "T" se trataba como fecha).
* Errores `P0090`–`P0093`: ver la cabecera de `081_agri_expenses.sql`.

### 20. Workflows n8n de los agentes (chat y WhatsApp)
Paso a paso para importar: `docs/OPERACION.md`, sección 4. Catálogo de herramientas y su nivel de confirmación: `workflows/09-MCP-Agent-Cattle/v6/README.md`.
Dos reglas del `CLAUDE.md` raíz, sección "Despliegue", aplican a los workflows de agro-erp: (1) comparar producción
contra `main` por huella antes de importar, porque producción puede traer cambios manuales; (2) con un IF delante
de un AI Agent, usar `.first()` en lugar de `.item` en `$('Node')`.

### 21. Palma — agente de chat (migración 083, v1.20.0, desplegada en producción 2026-10-24)
* **Dos agentes, un Switch.** En `v6/ai/chat cattle` y `v6/WhatsApp Agent Catlte` el IF `Es Empresa de Palma` pasó a un
  Switch `Dominio`: `PALM` → `Catálogo Palma` → `AI Agent Palma` (memoria y modelo propios, solo tools de palma);
  cualquier otro dominio → `AI Agent` de ganadería, **sin cambios**. Diseño completo y decisiones:
  `docs/PALM_2B_STAGE2_DESIGN.md`. Runbook (⛔ base → n8n): `database/migrations/083_RUNBOOK.md`.
* **El tenant y el correo nunca los pasa el modelo.** Las 7 tools son `postgresTool` conectadas **directo** al agente (sin
  MCP) y toman `tenant_id` y correo por expresión de la sesión verificada (`$('Resolver Empresa Chat').first()` +
  `$('Validar Token').first()` en Chat Web; `$('Resolver Tenant').first()` en WhatsApp); no tienen parámetros para ellos.
  Verificado en LOCAL por `n8n execute` y por el webhook real (2026-10-24), con un Switch delante, varias llamadas en un
  turno y memoria. Esto cierra, **solo para palma**, el hallazgo de la Regla 6 (tenant "prompt-enforced"); las tools MCP
  de ganadería siguen igual. Usar siempre `.first()` (no `.item`) y `String(...)` + `$n::text` en las dos capas.
* **La lógica vive en SQL** (`083_agri_chat_wrappers.sql`, solo funciones; rollback sin DROP: las deja contestando
  `{"status":"disabled"}`). Cada función revalida en cada llamada: empresa numérica → membresía activa en empresa activa →
  dominio `PALM` → rol. Resuelve plantación/lote por código o nombre (exacto primero, luego parcial; la ambigüedad nunca
  se adivina), valida categoría contra el catálogo de la empresa y unidad contra `agri_unit_catalog`, y responde un
  `status` (`preview`, `recorded`, `need_info` con `issues[]`, `duplicate_recent`, `forbidden`, `not_palm`, …) en vez de
  lanzar excepciones esperables. Las de escritura son de **dos pasos** (`confirmed` distinto de `true` solo valida y
  responde `preview`); el Sí del usuario lo exige el prompt (como en ganadería, no es una garantía criptográfica).
* **Montos solo ADMIN/OWNER:** `palm_expense_balance` y `list_recent_palm_expenses` rechazan a otro rol antes de leer;
  `recorded` nunca trae monto (el EDITOR solo lee "Gasto registrado"). El balance es de **toda la empresa**.
* **Anti-duplicado:** mismo actor, categoría, monto, fecha y alcance en 2 minutos → `duplicate_recent`; se fuerza con
  `force_duplicate = true` solo si el usuario confirma que es otro gasto.
* **WhatsApp:** el agente de palma recibe `prompt_raw` (sin la regla que junta dígitos sueltos, que convertiría
  "filas 3 4 5" en "345"); si dictan un folio largo, el prompt lo pide por texto. Su memoria se separa por tenant
  (`<teléfono>:palm:<tenant>`).
* **Datos de prueba en producción (empresa 10):** un gasto de 80 a nombre de `qa-073-prod@example.test`, que quedó como miembro de la 10 por error de autocompletado (`access_audit_log`, 2026-10-25 00:19 UTC); dato de prueba, la membresía se desactiva desde Personal. Ver `083_RUNBOOK.md`.
* Códigos de error: la 083 no define nuevos; reutiliza `P0080`–`P0094` de los SP que llama.

### 22. Reporte de palpaciones — solo lectura (rama `feat/agro-erp-palpation-report`)
* **Qué es:** pantalla `/ganaderia/palpaciones` (lazy), `features/livestock/palpations/`. Lee `vw_palpation_events` (clave `health_log_id`) y
  `vw_palpation_herd` (clave `livestock_id`) por `v6/CRUD`, migración 108. **Orden de despliegue: base y modelos → pantalla.**
  Sin escrituras y sin filtro por lote. **Sin CSV, salvo la excepción acotada de «Seguimiento de vacías» (más abajo).**
* **Fail-closed:** sin empresa activa no hay petición; el rol permitido vive en UNA constante (`PALPATION_ALLOWED_ROLES = ['ADMIN','EDITOR']`,
  usada por el servicio y por el menú); con sesión vencida o en gracia no se pide nada; la respuesta de una empresa o sesión anterior se descarta;
  **una fila de otra empresa invalida TODA la respuesta**; cuerpo vacío o `error:true` en HTTP 200 es error, nunca "0 filas";
  `data:[{}]` es colección vacía; una fecha con hora UTC > 12:00 es error (`unexpected-date-shape`; no se aplica a `created_at`);
  paginación de 1500 con clave única (`health_log_id` / `livestock_id`), clave repetida entre páginas = error, tope de 10 páginas = "truncado".
* **Reglas de negocio (no cambiar sin el dueño):** NR no cuenta como palpada; NR, RP, NO APTO y MATRIZ OCUPADA son términos del rancho
  ("Definido por el rancho"), fuera del % clínico; un código sin confirmar (`UNMAPPED`) nunca se interpreta; `result` o `ranch_term`
  desconocidos se conservan como "sin interpretar" (fuera del % clínico, con aviso); la lista de términos del rancho es fija en la vista.
  "Activa" es `isActiveHead` de `herd-status.util` (un animal en `RIESGO` sigue en el hato); la leyenda aparte de `VENDIDO` y `BAJA_MORTANDAD`
  y el universo "por palpar" (VACA y NOVILLONA activas sin palpación en la campaña) son reglas de presentación de este reporte.
* **Zero-Compute (Regla 1):** todos los números de la pantalla (porcentajes, conteos, buckets) se calculan **solo para mostrarlos**, a partir de las filas
  que devolvió el gateway, con funciones puras (`utils/palpation-metrics.ts`). **Nada se guarda ni se persiste**, ni en base de datos ni en caché offline
  (los datasets permitidos siguen siendo `livestock` y `catalogs`).
* **Comparación de campañas (pestañas "Comparar campañas" y "Todas las palpaciones"):** solo frontend, sin base, gateway ni n8n nuevos; usa las
  mismas filas del servicio (mismo fail-closed y mismo rol). Una campaña es un rango de fechas que **define el usuario** (2 a 6, extremos
  incluidos, traslapes rechazados); `suggestCampaigns` solo **propone** al abrir (hueco > 7 días separa; incluye la carga histórica 2023, excluye NR;
  máximo las 6 más recientes). **El estado de un animal en una campaña sale siempre de `animalState`** (única fuente, la misma de las tarjetas): un
  código sin confirmar con resultado VACÍA cuenta como Vacía y solo lleva la marca «código sin confirmar»; con resultado PREÑADA sigue siendo Preñada
  (también marcado, nunca reinterpretado). Sin resultado y valores no reconocidos van a «Sin interpretar»; los términos del rancho a «Definido por el
  rancho». «Sin indicios de preñez» = al menos una Vacía y ninguna Preñada en ninguna campaña; un animal con Vacía en una campaña y término del rancho en
  otra sigue en la lista principal. Texto neutral: «Compara resultados de palpación; no explica causas.»; ningún texto nombra una causa ni habla de
  infertilidad. La lista completa no muestra ni busca el técnico. Las campañas viven en memoria (señales de la página), nunca en `localStorage`.
* **Seguimiento de vacías entre dos campañas (A y B) y su CSV — única excepción a «sin CSV» (decisión del dueño, 2026-11-19):** para el par A/B elegido en
  «Comparar campañas», `pairLists` (`utils/palpation-campaign-pairs.ts`) arma dos grupos: (a) **Vacía en A y en B** (persistente) y (b) **Vacía en A y no
  palpada en B** (seguimiento), con SINIIGA, quemado (fuego), marca, categoría (hace de etapa de vida: las vistas no traen otra), estado actual y, por campaña,
  fecha, resultado, código tal como se escribió, condición (UNE y ESTATICA son la misma condición, «Estática (UNE)») y la marca «código sin confirmar» de los
  `UNMAPPED`. Los términos del rancho (RP, NO APTO, MATRIZ OCUPADA) siguen siendo «rancho»: ni Vacía ni Preñada, en ninguna lista; un NR sigue sin ser palpación.
  Una **nota de cobertura** obligatoria cuenta palpadas en A y en B, en ambas, solo en A, solo en B, por categoría, «rancho» y NR, para que nadie lea las listas como
  completas. La lista «Sin indicios de preñez» sigue usando todas las campañas y no cambió.
  **El CSV solo sale por `exportRowsToCsv` (sin modificarlo: cliente, BOM UTF-8, coma) vía `exportPairCsv` (`utils/palpation-campaign-export.ts`), y falla cerrado:** se rechaza
  (y no se escribe nada) si el reporte está `truncado` o no está `listo`, si no hay empresa válida, si las campañas son inválidas o iguales, o si **cualquier** evento o fila
  del hato trae otro `id_company` (revisado fila por fila). Protege las celdas contra fórmulas (`=`, `+`, `-`, `@`, tab, retorno de carro: se antepone `'`), nunca lleva técnico
  y el nombre del archivo lleva solo fechas (`palpaciones_vacias_A_<desde>_<hasta>_B_<desde>_<hasta>.csv`), nunca el nombre de la empresa. **Cada encabezado por campaña lleva el
  rango de fechas de su campaña** (`Resultado (2026-08-03)`, `Resultado (2026-11-11 a 2026-11-12)`; la etiqueta que puso el usuario no se escribe en el archivo), para que se entienda
  sin saber cuál campaña es cuál. **El SINIIGA oficial (10 dígitos) se escribe como SERIE-ARETE, `070000-0001`** (6 dígitos, guion, 4 dígitos, como en la hoja de papel): el guion hace que Excel lo
  conserve como texto y no pierda el cero inicial (clave de estado `07`). Solo se transforma un valor de exactamente 10 dígitos; cualquier otro identificador (marca, quemado, un `S/N-…`) queda tal cual.
  Cualquier otro CSV del reporte exige una decisión nueva del dueño. El CSV de la lista de **una celda de la matriz** (punto siguiente) es ese mismo exportador con las mismas
  guardas, así que entra en la misma excepción (el dueño pidió el detalle por celda el 2026-11-20).
* **Detalle de una celda de la matriz y enlace profundo (solo frontend, sin base ni gateway):** cada celda **no vacía** de la matriz de transiciones (y de sus tarjetas en móvil) es un
  `<button>` nativo (su nombre accesible dice cuántos animales y qué celda; `aria-pressed` marca la abierta) que abre la lista de los animales de esa celda con **la misma tabla y tarjetas** que
  los grupos de seguimiento (`app-palpation-pair-table`). `cellAnimals` (`utils/palpation-campaign-pairs.ts`) usa el mismo `latestPerCampaign` que la matriz, y la lista se **concilia con el
  conteo de la matriz**: si no coinciden no se muestra (hay una prueba de las 25 celdas). La celda «sin registro / sin registro» nunca tiene animales. **«Sin registro en esa campaña»** (antes
  «No palpada en esa campaña») significa que no hay ninguna palpación que cuente dentro de las fechas de esa campaña: cubre animales no palpados, animales con solo un NR **y animales cuyas filas no se
  pudieron emparejar o cargar**, no solo los que se saltaron; la lista lo dice y cuenta los animales sin ficha en el hato (se cuentan por sus eventos, sin SINIIGA/categoría/estado). Los totales de fila y de
  columna no son botones (no se pidió). Al abrir una celda el foco pasa a su título y al cerrarla vuelve al botón.
  **Enlace profundo:** `?a=<desde>_<hasta>&b=<desde>_<hasta>&cell=<id>` (por ejemplo `a=2026-08-03_2026-08-03&b=2026-11-11_2026-11-12&cell=sin-registro.prenada`; las celdas se nombran
  `<categoría en A>.<categoría en B>` con `prenada`, `vacia`, `rancho`, `sin-interpretar`, `sin-registro`). **Solo lleva las dos campañas y la celda: nunca un animal, un resultado ni una empresa.**
  Al abrir la página se lee de forma **estricta** (`parseDeepLink`): un valor inválido, repetido, faltante o con campañas traslapadas rechaza TODO el enlace, la página cae a la vista normal y quita de la
  dirección esos tres parámetros (los demás no se tocan). Un enlace válido se aplica una sola vez, cuando llegaron las filas de la empresa activa al inicio, y **se descarta si la empresa cambia antes**: los datos
  salen siempre de la empresa activa y el enlace no puede escoger otra. Mientras hay una celda abierta la dirección lleva solo esos tres parámetros (sin entrada nueva de historial); sin celda, en otra pestaña o
  tras cambiar de empresa no lleva ninguno. El botón «Copiar enlace» lo copia (o lo muestra para copiarlo a mano si el navegador no deja usar el portapapeles).
  **CSV de una celda:** `palpaciones_celda_<id>_A_<desde>_<hasta>_B_<desde>_<hasta>.csv` (por ejemplo `palpaciones_celda_sin-registro.prenada_A_2026-08-03_2026-08-03_B_2026-11-11_2026-11-12.csv`), con las
  mismas 16 columnas, encabezados con rango de fechas, SINIIGA como SERIE-ARETE, BOM UTF-8, protección contra fórmulas, sin técnico y las mismas guardas fail-closed; la columna «Grupo» nombra la celda con los rangos.
* **Pruebas:** solo datos sintéticos; nunca datos reales del hato en tests, fixtures ni capturas. El caso dorado (`testing/palpation-golden.fixtures.ts`) reproduce las
  proporciones validadas por el rancho (120 palpadas en A; 31 / 19 / 25 desde Vacía y 27 / 7 / 11 desde Preñada).

## PWA / service worker (Refs #1087, fase 1a)
- El service worker es `@angular/service-worker` (`ngsw-config.json`, solo producción). **No hay datos offline
  todavía (fase 1b):** nunca pongas el gateway en `dataGroups` (todo es `POST`; el SW solo cachea `GET`/`HEAD`).
- `public/sw.js` es un worker de **transición** (borra la caché `agroerp-pwa-v2`, sin `fetch`, no se
  desregistra). No lo borres ni lo registres desde `index.html`; `ngsw-worker.js` lo reemplaza en el mismo scope.
- `sw.js`, `ngsw.json` y `ngsw-worker.js` deben servirse sin caché larga (`TODO(verify)` en Plesk/Cloudflare).
- Sin CDN (desde 2026-12-18): Tabler `1.0.0-beta20` está copiado sin cambios en `src/vendor/tabler/` (no se instala
  esa versión por npm: choca con `apexcharts@8`) y los íconos vienen de `@tabler/icons-webfont@3.31.0`; ambos entran por
  `styles` de `angular.json`, antes de `styles.scss`. Inter no se usaba y se quitó. `ngsw-config.json` ya no tiene
  `cdn-styles`; `/media/**` (fuentes de íconos) se cachea en `assets` (lazy). Subir a `@tabler/core@1.8.2` exige revisión
  visual de todas las pantallas.

## Almacén de lectura offline (Refs #1087, fase 1b-ii)
- `OfflineStoreService` (`core/services/offline-store.service.ts`, IndexedDB `agroerp-offline` vía `idb`) lo usan `CattleDataService`
  (inventario) y `PalmCopyService` (palma); no lo conectes a otros datasets sin la decisión del dueño sobre PIN
  y fin de gracia.
- API: `put(dataset, data, expectedScope)`, `get(dataset)`, `wipeScope(scope)`, `wipeAll()`. `get` usa
  `AuthService.getSessionScope()` al momento de la llamada. `put` **exige el scope con el que se pidieron los datos**:
  quien llama lo captura cuando **empieza** el fetch (no al llegar la respuesta). `put` resuelve `false` sin escribir en
  ninguna partición salvo que `expectedScope` sea válido, igual al scope actual al llamar **y** todavía igual después de
  `await open()`, justo antes de escribir (evita envenenar la partición de otra empresa si el tenant cambia a medio fetch).
  Sin scope no leen ni escriben (fail-closed). Llave `${user}|${id_company}|${dataset}`; cada entrada lleva su scope y
  `schemaVersion` y `get()` los revalida.
- **Compuerta de sesión:** con `AuthService.getSessionState() === 'expired'` (o si la consulta falla) `get` devuelve
  `null` y `put` `false`; `'valid'` y `'grace'` se permiten. `get` lo revisa también después de la lectura a IndexedDB.
- `wipeScope` espera todos los `delete` junto con `tx.done` (`Promise.all`): una transacción abortada resuelve `false`
  sin promesas sin manejar.
- Allowlist cerrada `'livestock' | 'catalogs' | 'palm'`, validada también en ejecución. **Nunca cachear datasets de dinero**
  (gastos, ventas, ingresos) ni agregar uno a la allowlist sin decisión del dueño. IndexedDB en texto plano (aceptado).
- Nunca lanza a quien llama (`get` → `null`, `put` → `false`) y nunca registra datos, scope ni tokens.

## Lectura offline del inventario (Refs #1087, fase 1b-iii-a)
- `CattleDataService.loadCattleData()` es read-through **solo para el inventario** (`vw_cattle_kpi`). Captura
  `getSessionScope()` y `getSessionState()` **antes** de pedir nada; la caché solo se aplica si la llamada sigue siendo
  la última (latest-wins) y el scope no cambió.
  - `'valid'`: HTTP como siempre; al tener éxito guarda una copia saneada (`put`, fire-and-forget; si el scope es `null`
    no guarda). **Solo** un fallo de red (`HttpErrorResponse` status 0 o `navigator.onLine === false`, ver
    `shared/utils/network-failure.util.ts`) cae a la caché. `error:true` del gateway o HTTP >= 400 conservan el
    comportamiento de siempre (`loadError`, último dato bueno) y **nunca** sustituyen datos con la caché.
  - `'grace'`: **cero HTTP**; solo `offlineStore.get('livestock')`. Sin snapshot: `loadError` y lista vacía.
  - `'expired'`: igual que antes; nunca lee ni escribe la caché.
- Señales `servedFromCache` y `cacheSavedAt`; `<app-offline-banner>` se muestra en el dashboard principal y en el
  inventario. En ganadería no hay cola de escrituras: las mutaciones no se guardan sin conexión.
- **Sanitización (fail-closed, `shared/utils/offline-livestock.util.ts`):** `metadata` **nunca** se cachea (se guarda
  `null` en cada fila: puede traer precios de compra, vendedores y notas libres). Las demás columnas se conservan;
  cualquier columna de nivel superior con nombre financiero (price, cost, precio, costo, monto, amount, valor) se
  reporta en el log (solo el nombre). Al leer, **todas** las filas deben traer `tenant_id` igual a `scope.id_company`;
  si una no coincide se descarta el snapshot completo (log sin datos).
- **`offlineGraceGuard`** (`core/interceptors/offline-grace.interceptor.ts`) va **antes** de `authInterceptor` en
  `app.config.ts`. En `'grace'` corta con `HttpErrorResponse` status 0 (`OfflineGrace`) toda petición a un origen de API
  que no sea ruta exenta, sin llamar a `next`, porque `authInterceptor` llama a `getStoredToken()` en cada petición y
  éste hace `logout()` con un token vencido. Reutiliza `isAllowedOrigin`/`isExemptRoute` de `core-auth`. Si
  `getSessionState()` lanza, deja pasar.
- **Limitación conocida:** en `'grace'` TODA pantalla que consulte el gateway falla con ese error de red controlado,
  salvo el inventario (dashboard e inventario, que sirven la caché). Entre ellas `lot-list` (`getLots`/`getProductionUnit`,
  muestra `loadError`), `production-unit-list` (`getProductionUnits`) y la carga de UPP de `cattle-detail-modal`.
  `ProductionUnitLotService.getLots()` sigue llamando `getAllLivestock()` directo (no pasa por `CattleDataService`).
- Al evento `'logout'` de `AuthService.sessionEvents$` se ejecuta `offlineStore.wipeAll()` (fire-and-forget, solo la caché
  de lectura), conectado una vez en un app initializer (`core/utils/offline-logout-wipe.util.ts`).
- Fuera de alcance de esta sección: catálogos, outbox y datos de dinero (nunca se cachean). El borrado al vencer el
  token está en la sección siguiente.

## PIN de desbloqueo en gracia (Refs #1087, fase 1b-iii-b)
- **Encendido por empresa (fase 3):** `OFFLINE_GRACE_ENABLED_COMPANIES` (`core/config/offline-grace.config.ts`), hoy `[3, 10]` (pruebas: ganadería y palma). **No agregues
  empresas sin decisión del dueño** (una prueba fija la lista). `withOfflineGrace` arma `AUTH_ENV_CONFIG`: `offlineGraceMs` es un getter que da
  16 h solo si la empresa **activa** está en la lista; core-auth lo lee en cada consulta, así que no se modifica. No copies ese objeto con
  `{...config}`: congelaría el valor.
- **Dos preguntas distintas** (`core/utils/offline-grace-config.util.ts`): `isOfflineGraceEnabled` = la empresa activa la usa (pantallas, PIN, estado);
  `isOfflineGraceConfigured` = alguna empresa la usa (timers, listeners y borrado de PIN, que también corren sin empresa activa).
- **Reloj** (`core/utils/clock-guard*.util.ts`): se guarda la última hora vista; si el reloj queda más de 5 min atrás, no hay gracia (la copia vencida
  se borra) y `OfflineStoreService` no lee ni escribe. El login lo reinicia. No detiene a quien edite `localStorage`.
- **Destino con la sesión en gracia:** `lockedRoute()`: `/login` con señal, `/unlock` sin señal. El login enlaza a `/unlock` en gracia.
- **Cerrar sesión** pasa siempre por `LogoutService.request()`: sin señal y con la función encendida, confirma antes.
- Sin ninguna empresa en la lista (`isOfflineGraceConfigured` = `false`):
  - el aviso de PIN no se monta en el layout (`main-layout.component.html`) y su `ngOnInit` no hace nada: sin
    comprobación de IndexedDB ni suscripción a navegación;
  - `/seguridad/pin` (`pinSetupRouteGuard`) redirige a `/`;
  - `PinLockService.createPin` responde `'disabled'` antes de derivar y sin abrir IndexedDB;
  - `startOfflineSessionWatch()` no registra timer, listeners ni suscripciones (el de 60 s no hace nada);
  - `wirePinLogoutWipe()` no se conecta, así que el logout no abre ni crea `agroerp-pin`; `wireLoginIdentityWipe()` no llama
    a `deleteOthers` (ver la excepción de la caché abajo);
  - `graceAuthInterceptor` delega en `authInterceptor` de core-auth sin más lógica (solo registra el usuario del POST de
    login en memoria, `LoginHandoffService`, sin efecto visible);
  - las comprobaciones de estado `'grace'` del banner, la cabecera, el chat (`lib-ai-chat` sigue visible), `/unlock`,
    `notInGraceGuard` y el efecto de plantaciones no cambian nada, porque `getSessionState()` nunca devuelve `'grace'`.
  - **Excepción deliberada (decisión pendiente del dueño):** `wireLoginIdentityWipe()` **sí** vacía la caché de lectura
    (`wipeAll`) cuando entra otro usuario o no se conoce el anterior, aunque no haya gracia. Es la defensa contra
    que un usuario vea la copia de otro en el mismo dispositivo, no un comportamiento de gracia. Quitarla reabre esa
    exposición. Las pruebas lo inyectan (`offlineGraceMs`) para ejercitar el flujo.
- **Estado y sesión** (`core/services/offline-session.service.ts`): `OfflineSessionService` lee `getSessionState()` y
  `getSessionScope()` (sin efectos). Nunca hace HTTP ni llama a `getStoredToken()` (ese método hace `logout()`).
  `refresh()` corre al cambiar la visibilidad, cada 60 s (`OFFLINE_SESSION_CHECK_MS`), en cada navegación, en login/logout
  y en cambio de empresa (`core/utils/offline-session-watch.util.ts`). Al **entrar** en gracia con la app abierta
  redirige a `lockedRoute()`, salvo que el usuario esté en `/login` o `/unlock`.
- **Desbloqueo en memoria:** `unlocked` vive solo en memoria y **queda ligado al scope** (user + id_company) con que se
  desbloqueó. Un arranque en frío en gracia pide el PIN otra vez. Un cambio de empresa re-bloquea; salir de gracia
  (valid/expired) borra el desbloqueo.
- **Guardas** (`core/guards/offline-session.guard.ts`): `offlineSessionGuard` reemplaza a `authGuard` en el layout.
  Fuera de gracia delega en `authGuard` de core-auth (valid/expired sin cambios). En gracia exige desbloqueo para el
  scope actual. `/admin` se **deniega** en gracia (`notInGraceGuard`, redirige al dashboard del dominio): esas
  pantallas necesitan la API y no tienen copia. `/seguridad/pin` solo en `'valid'`.
- **Interceptor** (`core/interceptors/grace-auth.interceptor.ts`): envuelve el `authInterceptor` de core-auth (no se
  modifica core-auth). Registrado entre `offlineGraceGuard` y `tenantInterceptor`.
  - En gracia: ninguna petición lleva `Authorization` (se quita); las rutas exentas (login, `companys getall`) pasan sin
    llamar a `authInterceptor`, así nunca hacen `logout()`; el resto de la API falla con status 0.
  - Carrera: una petición enviada en `'valid'` cuyo 401 llega en gracia se convierte en status 0 **antes** del
    `catchError` de `authInterceptor`, así que no cierra la sesión.
- **`AdminService.loadCompanies()`** no se dispara en gracia (`features/admin/services/admin.service.ts`): la ruta es
  exenta y enviaba el token vencido en el header manual.
- **Registro del PIN** (`core/services/pin-lock.service.ts`): base IndexedDB **`agroerp-pin`** (versión 1, almacén
  `pin_records`, clave `user`). **No** toca `agroerp-offline` ni `OFFLINE_DB_VERSION`. Un registro guarda
  `{ user, salt (16 B), hash (32 B), iterations, algorithm, failedAttempts, createdAt }`, nunca el PIN.
  - PIN de 6 dígitos; rechaza repetidos y secuencias ascendentes/descendentes (`core/utils/pin-policy.util.ts`).
  - PBKDF2-SHA256 vía WebCrypto, `PIN_ITERATIONS = 600_000` (constante exportada). Un registro con otro valor es
    malformado (sin degradación silenciosa). Comparación en tiempo constante.
  - Crear: solo en `'valid'` y online, con scope. Verificar: solo en `'grace'`, con scope.
  - Intentos: el contador se **persiste antes** de derivar; un fallo o reinicio a mitad cuenta el intento. Al reset por
    éxito, el contador vuelve a 0. A los 5 fallos se borra el registro; la recuperación es el login en línea.
  - Fail-closed: scope nulo, registro ausente o malformado, WebCrypto o IndexedDB fallando = bloqueado.
  - Logout: `wirePinLogoutWipe()` borra **todos** los registros del dispositivo (el evento no trae scope).
  - Concurrencia: `verify()` y `createPin()` van en serie dentro de la página (cola), y el paso leer-validar-incrementar
    del contador es **una sola transacción `readwrite`** de IndexedDB: dos llamadas o dos ventanas de la app cuentan
    cada intento (prueba de concurrencia en `pin-lock.service.spec.ts`). El reinicio a 0 tras un PIN correcto solo
    se aplica si nadie contó otro intento mientras tanto.
- **Pantallas**: `/unlock` (PIN, intentos restantes, "Iniciar sesión" solo en línea; **no** hace logout: navega a
  `/login` y la copia y el PIN se conservan si el login falla),
  `/seguridad/pin` (alta con confirmación, solo en valid + online) y un aviso descartable en el layout tras login online
  sin registro. Descartarlo deja la gracia inutilizable para ese usuario (hace falta login); el aviso reaparece al
  reiniciar la app.
- **Banner offline**: en gracia dice "Sesión vencida…" y que los cambios no se guardarán hasta iniciar sesión en línea.
  En gracia el chat se muestra solo donde puede guardar mensajes (`OFFLINE_CHAT_ENABLED_COMPANIES`); no envía nada.
- **Plantaciones**: el efecto de `PlantationContextService` no borra las elecciones guardadas en un arranque en frío en
  gracia (`shared/utils/plantation-clear.util.ts`).
- **Cabecera**: en gracia muestra el usuario del scope y el rol de la empresa activa, nunca los respaldos
  "Administrador" / "Socio Operativo" (`shared/utils/session-identity.util.ts`).

- **Identidad al iniciar sesión** (`core/utils/login-identity-wipe.util.ts`):
  - El interceptor (`graceAuthInterceptor`) registra en `LoginHandoffService` (solo en memoria) el usuario del token
    **antes** de enviar el POST de login, leído de las claims del JWT (`userFromStoredToken`). Cada POST sobrescribe
    el valor, así que un intento fallido no deja un valor viejo.
  - Login **exitoso** (evento `'login'`): si el usuario nuevo es **el mismo** que el anterior, se conserva la caché y los
    registros de PIN. Sin `offlineGraceMs` solo se aplica el vaciado de la caché (no se toca `agroerp-pin`). Si es **otro** usuario, o el anterior no se pudo determinar (sin POST capturado, recarga entre
    POST y respuesta, sin token), se borra la caché (`wipeAll`) y se borran los registros de PIN de los demás
    (`deleteOthers(nuevo)`). Fail-closed.
  - El usuario nuevo se lee del token almacenado y no de `event.scope`: ese scope depende de la lista de empresas, que
    el login guarda **después** del evento, así que puede venir `null` en un login nuevo.
  - Un login fallido no emite `'login'`, **pero con el token guardado ya vencido el POST de login sí dispara
    `logout()` antes de salir** (`graceAuthInterceptor` → `authInterceptor` → `getStoredToken()`, que hace logout):
    eso borra la caché y, con gracia, los PIN aunque el login falle. En `'grace'` el login está exento y no ocurre
    (`grace-auth.interceptor.ts`). Corregido en la fase 1b-iii-c, que además borra al vencer el token (ver abajo).

## Borrado al vencer el token (Refs #1087, fase 1b-iii-c)
- **Regla (D1, D2, D5):** se borra cuando `exp` del `authToken` guardado más `offlineGraceMs` (0 sin gracia) ya
  pasó; o si el token es ilegible o no tiene `exp`; o si no hay token y la base `agroerp-offline` existe. **Nunca**
  con sesión `valid` o en gracia (#1096). Se decide solo con `exp` leído de `localStorage` (no con
  `getSessionState()`, para que un tenant ambiguo no borre por error). Ver `core/utils/stored-token-expiry.util.ts`.
- **Qué borra:** `agroerp-offline` completa (`wipeAll`, todos los usuarios del dispositivo). `agroerp-pin` solo
  con gracia configurada. En memoria: el inventario (`CattleDataService`, evento `wiped$`) y el desbloqueo PIN.
- **Nunca crea bases para borrarlas:** la presencia se mira con `indexedDB.databases()`
  (`core/utils/indexeddb-presence.util.ts`). Si no se puede saber y no hay token, no se crea nada y el borrado no se
  confirma. Con grace apagada, `agroerp-pin` nunca se abre.
- **Cuándo se revisa** (`core/utils/offline-expiry-watch.util.ts`, initializer no bloqueante): al arrancar, en
  `visibilitychange`, cada 60 s y al cambiar `authToken` en otra pestaña (evento `storage`). Sin HTTP, sin
  `getStoredToken()`. Coste por tick: una lectura de `localStorage` y una decodificación del JWT. La base solo se toca
  una vez por token en cada carga de página (memoria `confirmedFor`).
- **Coste en producción (no medido en navegador):** el chequeo corre cada 60 s aunque la gracia esté apagada. Con
  token válido no abre IndexedDB; sin token guardado y con la base ya vaciada tampoco (se consulta una vez por carga).
- **Fallo:** si el borrado no se confirma, se levanta la bandera `agroerp-offline-wipe-pending` en `localStorage`
  (solo `'1'`, sin datos). Mientras esté, `get` y `put` no sirven ni escriben la caché, y cada chequeo reintenta
  (también con un token válido: el borrado de la caché se reconstruye con la siguiente lectura en línea).
- **Carrera de escritura:** `wipeAll` incrementa un epoch al empezar; `put` lo captura al entrar y lo revalida justo
  antes de su `db.put`, así que una escritura que llega después del borrado no sobrevive (`offline-store.service.ts`).
- **Pruebas:** `stored-token-expiry.util.spec.ts` (frontera T1), `offline-expiry-wipe.service.spec.ts` (T2–T5, T8,
  T11, D5 y el conteo de operaciones), `offline-expiry-watch.util.spec.ts` (disparadores y limpieza),
  `offline-store.wipe.spec.ts` (carrera, bandera, T10) y `cattle-data.service.wipe-reset.spec.ts`.
- **Fuera de alcance / pendiente:** la sesión vencida con la app abierta no redirige a `/login` (pre-existente); el
  `storage` de otra pestaña dispara la misma revisión; `authToken` no se elimina de `localStorage` (D7, lo hace
  `logout()`).

### Modelo de amenazas (acordado con el dueño)
- El PIN **solo protege la interfaz**. El JWT vive en `localStorage` (`authToken`) y la caché de IndexedDB
  (`agroerp-offline`) **no está cifrada** (decisión del dueño). Quien pueda leer el dispositivo puede leer la copia.
- Un registro de PIN copiado solo sirve a quien ya puede leer esa caché en el mismo dispositivo. Sin clave no
  extraíble, un atacante con una copia del registro puede probar PINs sin límite fuera del navegador (~0.28 s por intento
  medido sin throttling; 10⁶ combinaciones). Decisión del dueño: no se añade envoltura con clave no extraíble ni
  caducidad máxima; el registro se borra al cerrar sesión.
- El backend rechaza JWT vencidos: `CRUD` → `v3/SW ValidaToken` → `jwt-service /verify-token` → `jwt.verify` (valida
  `exp`). Verificado leyendo el código; no hay prueba en vivo.

### Limitaciones conocidas
- **Pantallas de palma en gracia:** tablero, plantaciones, lotes y filas leen la copia; ventas y reportes de gastos necesitan red.
- Solo se guardan sin conexión los conteos y gastos de palma (ver "Captura sin conexión") y los mensajes del chat.
- En `expired` (fuera de la gracia) el comportamiento es el de siempre: `getStoredToken()` cierra sesión en la primera
  petición; no se re-evalúa `isAuthenticated` mientras la app está abierta (pre-existente).
- `AdminService.loadCompanies()` en `expired` sigue enviando el header manual con el token vencido (comportamiento
  pre-existente, fuera del alcance de gracia; el interceptor no lo quita en `expired`).
- **Medición de iteraciones:** ~283 ms por derivación con Node 22 WebCrypto sin throttling (600k) y ~473 ms (1M). **No**
  se midió en CPU throttled; medir en Chrome DevTools (CPU 4× o 6×) antes de activar la gracia en producción.


## Copia de palma (Refs #1087, fase 3)
- `PalmCopyService` guarda `PalmStructure` en el dataset `palm`. `sanitizePalmStructure` quita notas, arrendadores y coordenadas: si agregas un campo a
  esos modelos, decide ahí si puede ir al dispositivo. Un registro de otra empresa descarta la copia completa.
- En `AgriApiService`, `orCopy` lee el servidor y usa la copia **solo** con `isNetworkFailure`. `savedAt` en `ListResult` indica que los datos vienen de
  la copia: la pantalla debe mostrar `app-offline-banner` y quitar la edición. Las lecturas previas a un guardado (`getOwned`) nunca usan la copia.
- `getStructure()` siempre lee el servidor, página por página, y falla antes que entregar una lista parcial.
- `/login?next=preparar` es el único destino aceptado después del login; no lo conviertas en una URL libre.

## Chat sin conexión (solo empresas de pruebas: 3 y 10)
- `features/offline-chat/`: `OfflineChatService` (extiende `AiService`; `app.config.ts` lo provee en su lugar), base IndexedDB propia
  **`agroerp-chat-outbox`** y `app-chat-outbox-panel` en el layout. Funcionamiento y límites: `README.md`, "Chat sin conexión".
- **No agregues empresas a `OFFLINE_CHAT_ENABLED_COMPANIES` sin decisión del dueño** (hoy la 3 y la 10, de pruebas; una prueba fija la lista y se
  cambia en el mismo PR).
- La base **no** se borra al cerrar sesión ni al vencer el token (decisión del dueño, #1087: lo pendiente se conserva). No la agregues a los
  borrados de `agroerp-offline`. Cada operación filtra por usuario y empresa, y el envío vuelve a comparar ambos justo antes del POST.
- **Mismo id = seguro repetir** (`safeRetry`, migración 129: `sp_chat_message_begin` procesa cada id una vez por empresa y usuario). Sin `safeRetry` solo se
  reenvía con id nuevo y con confirmación del usuario. Solo un 4xx, `TENANT_FORBIDDEN` o `MESSAGE_INVALID` cuentan como "no enviado".
- ⛔ La pantalla depende de la base y de n8n (`129_RUNBOOK.md`). Rollback siempre en el orden pantalla, n8n, base.
- Usa el `sessionId` privado de `AiService` (`this['sessionId']`) para que mensajes y facturas compartan conversación; lo cubre una prueba.

## Captura sin conexión: conteos y gastos de palma (migración 130, solo empresas de pruebas: 3 y 10)
- `features/offline-capture/`: `OfflineCaptureService` (envío), `CaptureStoreService` (base propia `agroerp-capture-outbox`) y `/pendientes`. Funcionamiento: `README.md`.
- **No agregues empresas a `OFFLINE_CAPTURE_ENABLED_COMPANIES` sin decisión del dueño.** La base del dispositivo no se borra al cerrar sesión: no la agregues a los borrados.
- **El `payload` se congela al capturar** y viaja igual en cada intento: el servidor compara su huella por id. Editar cambia el `payload` y conserva el id.
- Un tipo nuevo (ganado, bloque 2) se agrega en `sp_offline_capture` con otra migración, delegando en el procedimiento que ya valida; el gateway **no** cambia.
- `sp_offline_capture` responde `status`: `recorded`, `confirm` (con `code`) o `rejected`. Un error que no sea de reglas (`P00xx`) sube como `error: true` y el registro se queda.
- ⛔ La pantalla depende de la base y de n8n (`130_RUNBOOK.md`). Rollback siempre en el orden pantalla, n8n, base.

## Convenciones de frontend (fase 1 de mejoras, desplegada 2026-12-18)
- **Mensajes y confirmaciones:** nunca `alert()` / `confirm()` del navegador. Avisos con `ToastService`
  (`@shared/services/toast.service`) y confirmaciones con `app-confirm-action-modal` (usa sus entradas `busy` y
  `errorMessage` para reintentar sin cerrar). Un guardado o borrado por el gateway revisa `res.error` antes de avisar éxito.
- **Lint:** `npm run lint:agro` desde `hosting3m-workspace/` (también corre en CI, job "Workspace build"). Bloquean
  `no-alert`, `no-debugger`, `no-console` (solo `warn`/`error`; los logs van por `LoggerService`) y las reglas
  recomendadas de TypeScript. `no-explicit-any` es aviso: no agregues `any` nuevos.
- **Búsquedas por id:** para cruzar listas grandes (gastos contra hato) usa un `Map` en un `computed`, no `.find` por fila.

## Contrato Meta-CRUD (verificado en producción)
- Payload: `{ entity, table_name, operation (minúsculas), filters|fields, id }`
- Errores de Postgres llegan como HTTP 200 con `error:true` — inspeccionar siempre, nunca confiar solo en el status HTTP
- Colecciones vacías devuelven `data:[{}]`, no `[]` — filtrar por identificador antes de contar o renderizar. **El mismo comportamiento aplica a `getone`: una búsqueda sin match devuelve `error:false, data:{}` en vez de `error:true, "Registro no encontrado."`** (confirmado 2026-09-21, ver Deuda técnica → bug cosmético de `Normalize Data`) — no interpretar `data:{}` como ausencia de fuga sin cruzarlo con el `id_company` esperado.
- **Toda tabla o vista registrada en `crud_models` debe exponer `created_at`** — el gateway lo usa para el `ORDER BY` por defecto de `getall`; omitirlo produce `column ... created_at does not exist` en runtime, no en despliegue
- Numéricos llegan como string: parsear explícitamente, nunca comparar/ordenar como texto
- **`sp_requires_tenant`** (columna en `crud_models`, default `true`) determina si el gateway exige `x-tenant-id` para un modelo `call_sp` antes de invocarlo. Ver Regla 9.
- **`getall` corta en silencio:** devuelve como máximo `limit` filas (1500 si no se manda, 2000 como tope) sin avisar. Una
  pantalla que suma un historial completo debe leer con `fetchAllPages` (`src/app/shared/utils/gateway-paging.util.ts`):
  pide páginas ordenadas por `id` hasta una página incompleta, falla completa si una página falla y, después de 20 páginas,
  falla cerrada en vez de devolver datos parciales. Hoy la usan `getAllLivestock`, `getExpenses` y `getSaleIncome`.
- **Known deviation (#1040):** en [`cattle-api.service.ts`](src/app/core/services/cattle-api.service.ts) `createLivestock`, `createExpense`, `createHealthLog`, `createWeightLog`, `updateLivestock` y `procesarSalidaGanado` comprueban en el cliente que haya un tenant activo y, si no, lanzan `Sesión inválida: No hay un rancho activo.` sin hacer la petición (los cuatro últimos añadidos en el PR de #1040; solo comprueban, no fijan `tenant_id`). Es una comprobación de cliente y **no** la barrera real: el tenant sigue viajando en el header `x-tenant-id` que añade [`tenant.interceptor.ts`](../core-auth/src/lib/interceptors/tenant.interceptor.ts), que no es fail-closed (#1037), y la barrera real es el servidor. La regla se mantiene tal cual. TODO(verify): que el gateway (`v6/CRUD`) filtre por tenant estas escrituras y `sp_procesar_salida_ganado` (`sp_requires_tenant`, Regla 9) no se verificó aquí.
- Build: `npx ng build agro-erp --configuration=production`, ejecutado desde `hosting3m-workspace/` (donde está [`angular.json`](../../angular.json)). `angular.json` no define `fileReplacements` para `agro-erp`: el build usa `src/environments/environment.ts`, el único archivo de entorno del proyecto. Ese archivo está en `.gitignore` (no se versiona); CI genera uno de marcador antes de compilar.

## Deuda técnica activa (ver `docs/DOCS_DELTA_v1.9.0_FINAL.md`, `docs/DATABASE_SCHEMA_DELTA_v1.10.0.md` y `docs/INVENTARIO_COMPLETITUD.md` para detalle completo)

**Urgente:**
- ✅ **Migración 098 (repasto con retorno) — desplegada en producción el 2026-11-05** (ver `docs/CONTEXT_098.md` y el CHANGELOG). ERRCODEs: `P0098` (animal con renglón `OPEN` no puede pasar a VENDIDO/FINALIZADO/BAJA_DEPURACION_DATOS), `P0099` (`sp_return_movement`, solo ADMIN/OWNER) y `P0100` (no se abre préstamo de animal terminal o fuera de su UPP de origen). ⚠️ **Deuda:** `sp_move_livestock` y los cambios de UPP/lote no bloquean a un animal con renglón `OPEN`. TODO(verify): [`CHANGELOG.md`](CHANGELOG.md) (sección 098, línea 204) lo describe como "prototipo en la empresa 3", no como despliegue en producción; confirmar el estado real antes de dar la fecha por cierta. Ídem para la migración 099 (CHANGELOG: desplegada el 2026-11-10), que este archivo no menciona; las migraciones 091–095 y 099–107 tampoco aparecen aquí (el archivo no tiene índice de migraciones; decisión del dueño si lo quiere).
- ✅ **Las tools de ganadería aceptaban empresas de palma — CERRADO (migración 082, producción 2026-10-24).** Incidente
  del 2026-10-21: con la empresa 10 (palma) activa, el Chat Web guardó un gasto en `cattle_expenses` (`3f294c48…`, se
  conserva como evidencia). Ahora `fn_reject_palm_company` (P0094) es la primera condición del `WHERE` de 26 de las 29
  tools y, con una empresa de palma, Chat Web y WhatsApp responden un mensaje fijo sin llamar al agente. Detalle y
  pruebas: CHANGELOG v1.19.1 y `database/migrations/082_RUNBOOK.md`. Verificado por completo en producción el 2026-10-24 (Chat Web y WhatsApp,
  empresas 10 y 3). Queda el agente de palma (etapa 2), que reemplaza ese desvío por un `Switch` por dominio.
- ⚠️ **Captura del agente de ganadería:** los gastos (fecha en UTC, preguntas de más, cantidad perdida y registro por
  `CUSTOMER`) están corregidos e importados en n8n de producción el 2026-12-24: `workflows/09-MCP-Agent-Cattle/v6/RANCH_EXPENSE_RUNBOOK.md`.
  Los 20 gastos de las empresas 5 y 6 guardados con la fecha corrida se corrigieron con la migración 124 (producción, 2026-12-24). Sigue pendiente que pide filtros dos veces antes de
  contar (2026-10-24).
- ⚠️ **`cattle-detail-modal`:** alta, evento de salud y pesaje ya proponen el día de Ciudad de México (`todayInMexicoCity()`;
  antes usaban UTC y desde las 18:00 proponían el siguiente). En producción no había registros de alta, salud ni pesaje con esta falla (conteo del 2026-12-24).
  Los agentes guardan el instante UTC a propósito y la Bitácora lo convierte (067): no cambiarlo. La vigencia TB/BR de 60 días en ventas usa el día de Ciudad de México desde la migración 123 (aplicada en producción el 2026-12-24, `123_RUNBOOK.md`). Las vistas de cumplimiento, `vw_cattle_kpi` y las palpaciones lo usan desde la 125 (aplicada en producción el 2026-12-25, `125_RUNBOOK.md`). Detalle: `docs/FECHAS_Y_ZONA_HORARIA.md`.
- ✅ **Rotación de `INTERNAL_SECRET` y `JWT_SECRET` — cerrada el 2026-10-25** en LOCAL y producción (tras la exposición del 2026-08-13; huellas y detalle en el `CLAUDE.md` raíz, "Deuda técnica").
- ✅ **Fuga de aislamiento multi-tenant en `production_unit_lots` — RESUELTA Y VERIFICADA, 2026-09-21.** (Antes 🔴 urgente, confirmada con evidencia en vivo el 2026-09-20 18:47 UTC.) Causa raíz: el parche "Zero-Trust" del `Build Query` (`v6/crud`) solo inyectaba el tenant del header cuando la columna se llamaba literalmente `tenant_id` (`modelHasTenantId = allowed_fields.includes('tenant_id')`); `production_unit_lots` usa `id_company`, así que nunca se filtraba — mismo patrón de bug ya corregido antes para `users` (Regla 9, `HOTFIX ARQUITECTÓNICO 2`), pero sin ese hotfix aquí.
  **Fix aplicado:** se generalizó la inyección de tenant en `Build Query` para reconocer también `id_company` (`modelHasIdCompany`), cubriendo `getall`/`insert`/`update` vía el objeto `fields` compartido. Adicionalmente se detectó y cerró un **segundo hallazgo, previamente indocumentado**: `getone` y `delete` no pasaban por `fields` en absoluto y no aplicaban ningún filtro de tenant, sin importar el nombre de la columna — se agregó el mismo filtro explícito a ambos casos (excluyendo el modelo `users`, que resuelve tenant vía la tabla pivote `user_companies`, no por columna directa).
  **Verificación (2026-09-21):** confirmado con datos reales (`id_company = 3` vs `= 6`) tanto en LOCAL como en PRODUCCIÓN (`n8n.hosting3m.com`, confirmado como VPS independiente detrás de Cloudflare, no un túnel a la máquina local — probado deteniendo el contenedor `n8n-enterprise-core` LOCAL y confirmando que producción seguía respondiendo). `delete` no aplica a este modelo (`DELETE` no está en `allowed_ops` de `production_unit_lots`), así que no representaba riesgo aquí, pero el fix de `Build Query` sigue siendo válido para cualquier otro modelo que sí tenga `DELETE` habilitado con `tenant_id`/`id_company`.
  **Pendiente menor:** re-exportar el JSON versionado del workflow `v6/CRUD` en el repo para que quede sincronizado con el `Build Query` ya corriendo en LOCAL/PRODUCCIÓN.
- ✅ **`update` del gateway sin filtro de tenant en el `WHERE` — CERRADO** (hallazgo 2026-10-03; corregido en `1809a46`, #795). El `update` de `v6` ya no escribe columnas de tenant y agrega `<columna_tenant> = <header>` al `WHERE` (fail-closed, exige `x-tenant-id`); un registro de otra empresa no coincide y responde `error:true` ("No se actualizó ningún registro"). Confirmado en el `Build Query` de `main` (huella `0aedcb74…`, la misma que producción desde v1.18.0) y en las pruebas LOCAL de v1.18.0/v1.18.1. El mismo hueco seguía abierto en el upsert del `insert` hasta v1.18.1.
- ⚠️ **`getone` sin coincidencia responde `error:false, data:{}`** en vez de `error:true` (ver "Contrato Meta-CRUD"). Corregirlo es un PR aparte, que debe revisar sus 5 consumidores (todos tratan hoy el `{}` como "no encontrado"): `ProductionUnitLotService` (re-lectura acotada antes de actualizar), `SaleService.getOwnedReferencePrice`, `ComplianceService` (detalle de UPP), `TenantListComponent.openModal()` (`getCompanyById`) y `AgriApiService.getOwned`. `getBreedById`/`getLifestageById` de `AdminService` no tienen consumidor.
- ⚠️ **Catálogos globales editables por cualquier ADMIN** (`cattle_breed_catalog`, `agri_variety_catalog`, `cattle_lifestage_catalog`; 2026-10-17): no tienen columna de tenant, así que el ADMIN de cualquier empresa los modifica para todas, incluido un `insert` con un `id` existente (el upsert sin tenant de v1.18.1 sigue aplicando ahí). Deben pasar al administrador de la plataforma (Usuarios y Accesos fases 1–2, migraciones 075–079).
- ⚠️ **Un `insert` con un `id` inventado crea el registro con ese `id`** (2026-10-17): en los modelos con la PK en `allowed_fields` el cliente elige la llave primaria. No cruza empresas (v1.18.1), pero permite ids predecibles; quitar `id` de `allowed_fields` donde no haga falta (patrón de los modelos `agri_*`).
- ⚠️ **"Nueva Empresa" oculta (v1.18.1) hasta el administrador de la plataforma (075–079):** la pantalla solo se oculta: por API cualquier ADMIN de empresa sigue pudiendo crear empresas (`companys` con `INSERT` para ADMIN), y quien la crea no recibe membresía (`user_companies` es de solo lectura desde la 073). Mientras tanto, las empresas nuevas se crean con un script tipo seed, en dry run por default y revisado antes de aplicar (patrón de `080_qa_palm_tenant_seed.sql`).
- ⚠️ **`cattle_livestock.lot_id` no expuesto por Meta-CRUD ni por `vw_cattle_kpi`** (2026-10-03): el admin de Lotes cuenta animales por (`production_unit_id`, `upper(lot_name)`) — ambiguo si un lote inactivo comparte nombre con otro (se muestra "—"). Desactivar un lote tampoco limpia `lot_id` de sus animales. Exponer `lot_id` en `vw_cattle_kpi` cerraría ambos puntos.
- ✅ **Pruebas de Agro ERP en CI (resuelto 2026-11-04, #962, #963):** corregidos los aliases de `tsconfig.spec.json` y los 4 specs rotos; las pruebas unitarias ahora corren en CI con Node 22.
- ⚠️ **`historico_movimientos` no está registrada en `crud_models`** (confirmado 2026-09-20) — la falta de columna `created_at` en esa tabla (tiene `fecha_registro`) no representa riesgo hoy porque no se expone por `GETALL` de Meta-CRUD. Sin acción necesaria mientras siga sin registrarse; si algún día se registra, agregar `sort_by` explícito o alias `created_at`.

**Pendiente de respuesta del cliente:**
- `cattle_movement_rules`: 14 de 16 filas con valores reales ya capturados pero `is_confirmed = false`, a la espera de una sola confirmación (`requires_destination_ack`).
- Alta de tenant/UPP/PSG para un nuevo titular (tenant propio confirmado, sin sociedad).
- Confirmación del titular de la empresa 6 sobre 8 registros NOVILLO→NOVILLONA (corrección mecánica) y 2 conflictos de arete reales.
- Lista final corregida del archivo de tratamiento del cliente.

**Sin bloquear operación hoy:**
- `n8n_user` es superusuario de PostgreSQL: toda la seguridad depende de la whitelist de `crud_models`, sin segunda línea de defensa en base de datos (RLS inaplicable mientras esto no cambie)
- 97% del hato sin bolo ruminal — decisión de negocio pendiente sobre si `electronic_rfid` sigue siendo la llave operativa objetivo
- Solo 5 de 270 animales pasan hoy la validación completa de movilidad (arete + TB/BR/hato libre) — cifra que puede ser artefacto de falta de dictámenes cargados, no de la situación sanitaria real
- `n8n-jwt-service`: `/verify-token` recibe `internal_secret` del nodo n8n `Verify Token` pero nunca lo valida (solo `/generate-token` lo revisa) — inconsistencia de diseño, no regresión de seguridad
- `requires_valid_psg` vs. `requires_health_tests`: documentado que son conceptos distintos, pero no verificado independientemente contra un documento real si de hecho pueden divergir
- **`cattle_breed_catalog` sin columna de procedencia/confianza del dato** (v1.11.0) — filas validadas con el cliente y filas de captura preliminar conviven sin distinción programática. Ver Regla 9.
- ✅ **`REPRODUCCION` se asigna desde la UI** (cerrado 2026-12-18): los selectores de `business_model` del alta clásica y de la edición en `cattle-detail-modal` ya ofrecen CRIA/ENGORDA/REPRODUCCION (antes solo CRIA/ENGORDA; la edición de un animal REPRODUCCION mostraba el selector vacío).
- ✅ **`vw_cattle_event_log` sin migración versionada para la ampliación de v1.15.0** — cerrado: la definición completa quedó versionada en las migraciones 062 y 063. Ver Regla 12.
- **`view_employee_credentials` no permite altas ni ediciones** (reproducido en local, 2026-12-24; `122_RUNBOOK.md`): su disparador asigna columnas que la
  vista no tiene y termina en error. Existía antes de la 122. No se encontró ninguna pantalla que la use.
- **`historico_movimientos` `VENTA`/`BAJA_MORTANDAD`/`REVERSION` no aparecen en la Bitácora** (2026-10-04) — decisión de producto pendiente sobre si duplican las filas `SOLICITUD_*` de `pending_authorizations`. Ver Regla 12.
- **El Agente IA no resuelve nombre de UPP → `production_unit_id`** cuando un tenant tiene múltiples UPPs reales — confirmado en pruebas 2026-09-16. Ver Regla 11.
- ⚠️ **`tenant_id` en llamadas a tools MCP no es un límite de confianza garantizado, solo prompt-enforced** (v1.12.0) — ver Regla 6 y Regla 11 para el detalle del hallazgo y la mitigación aplicada; sigue siendo deuda técnica de arquitectura, no resuelta de raíz.
- ✅ **Ausencia de gate de rol (ADMIN vs. EDITOR) en el Agente IA de ganado — re-alcanzada y cerrada como diseño intencional (decisión de Francisco Pérez Pimienta, PM, 2026-09-20), NO confirmada todavía con el cliente final.** Corrección en dos tiempos: primero (2026-09-19, tercer diagnóstico erróneo del proyecto, ver Regla 7) se confirmó que ningún canal (ni WhatsApp ni Web Chat) tiene gate de rol funcionando — el README del workflow documentaba antes un nodo `Switch Role` en WhatsApp que ya no existe, y afirmaba que Web Chat compensaba con RBAC de prompt, falso contra el `systemMessage` real. Después (2026-09-20) se re-planteó el hallazgo como decisión de producto: EDITOR **debe** poder usar las 5 tools rutinarias de captura de campo (`log_cattle_weight`, `log_health_event`, `register_ranch_expense`, `log_weaning_event`, `register_birth_event`) sin restricción de rol — es el propósito del Agente IA. Las dos operaciones irreversibles (`log_mortality_event`/`request_livestock_sale`) **ya están gateadas**, vía Regla 10 (aprobación ADMIN diferida), sin importar qué rol las solicitó. **No se requiere construir ningún gate de rol nuevo.** El cálculo de `global_role` en WhatsApp queda como deuda cosmética (variable sin consumidor), no de seguridad. Pendiente real: confirmar esta decisión con el cliente final antes de considerarla definitiva, y el hallazgo de aislamiento de *tenant* (no de rol) en `find_calf_by_dam`/`register_ranch_expense` sigue abierto — ver el README del workflow, sección "Seguridad y Gobernanza de Datos", puntos 1-2 y 7.
- ⚠️ **Verificar `historico_movimientos.lot_origen_anterior` / `production_unit_lots` / `vw_cattle_lot_history` contra el esquema real** — mencionados en la Regla 3 pero ausentes de `DATABASE_SCHEMA.md`; no dar por ciertos hasta confirmarlo (ver Regla 3 y Regla 7).
- ✅ **Confirmado contra `pg_get_functiondef` real (2026-09-20) — los 3 overloads existen y su orden de parámetros queda cerrado.** `sp_procesar_salida_ganado` tiene: (1) legacy de 1 parámetro (`p_electronic_rfid`, sin `tenant_id`, sin lote, sin excepción EQUIDO — nunca invocado por el gateway); (2) el de 4 parámetros `(p_electronic_rfid, p_tenant_id DEFAULT NULL, p_rfid_siniiga DEFAULT NULL, p_numero_fuego DEFAULT NULL)`, que es exactamente el que arma hoy el `Build Query` de `v6/crud` (`paramOrder: ['electronic_rfid','rfid_siniiga','numero_fuego']`, `tenantPosition: 1` → coincide match exacto, sin ambigüedad); (3) el de 5 parámetros desde v1.12.0, **con `p_livestock_id uuid DEFAULT NULL` al final** (no en medio). La ambigüedad de Postgres con una llamada de un solo argumento (`ERROR: function sp_procesar_salida_ganado(unknown) is not unique`, confirmada 2026-09-17) sigue sin ser un riesgo real porque el gateway nunca llama con 1 solo argumento.
✅ **Fix aplicado y verificado — 2026-09-21:** en el `spConfigByModel` del `Build Query`, se cambió `paramOrder: ['electronic_rfid','rfid_siniiga','numero_fuego']` por `paramOrder: ['electronic_rfid','rfid_siniiga','numero_fuego','livestock_id']` (se mantuvo `tenantPosition: 1`) — con eso el modelo Meta-CRUD `salida_ganado` invocado directo desde el panel Web queda al parejo del Agente IA para vender animales sin identificador físico. **Verificado en LOCAL y PRODUCCIÓN** (mismo turno, Regla 7) contra el tenant de pruebas (`id_company = 3`, animal `279f6d99-e133-4ddd-9fef-f80e0d5a1e84`, sin identificadores físicos): en ambos ambientes el SP resolvió correctamente el animal por `livestock_id` y devolvió una respuesta de negocio estructurada (`success:false`, rechazado por falta de arete SINIIGA y de pruebas TB/BR vigentes/dictamen de hato libre) — confirma que los 5 parámetros llegan en el orden correcto a `sp_procesar_salida_ganado` sin error de tipo, sintaxis ni ambigüedad de sobrecarga, y que las validaciones normativas (Regla 3) se siguen aplicando igual quen se resuelve por `livestock_id`. **Pendiente opcional, no bloqueante:** correr el mismo flujo con un animal que sí tenga arete vigente + TB/BR (o dictamen de hato libre) para confirmar también el camino de éxito completo (venta efectiva), no solo el de rechazo.
**Hallazgo colateral, corrige el punto anterior de esta misma sección — CERRADO 2026-09-20, confirmado con `\d` directo (no solo por inferencia del código):** `historico_movimientos.lot_origen_anterior` (`character varying(100)`, nullable) y `production_unit_lots` (con `lot_name character varying(100) NOT NULL`) **sí existen en el esquema real**. Backfillear `DATABASE_SCHEMA.md` con ambos objetos — ya no es un punto "pendiente de verificar".
⚠️ **Un hallazgo colateral de este mismo `\d`, sin verificar todavía si aplica en la práctica:**
  - `historico_movimientos` **no tiene `created_at`** — tiene `fecha_registro` en su lugar. El Contrato Meta-CRUD exige `created_at` en toda tabla registrada en `crud_models` para el `ORDER BY` por defecto de `getall` (ver sección "Contrato Meta-CRUD"); si esta tabla está registrada para `GETALL` sin que el frontend mande siempre `sort_by=fecha_registro` explícito, se rompe en runtime. Pendiente confirmar si `historico_movimientos` está en `crud_models`.
- ✅ **CERRADO 2026-09-21:** `production_unit_lots` usa `id_company` como columna de tenant, no `tenant_id` — el mismo patrón que obligó al `HOTFIX ARQUITECTÓNICO 2` de `users`. Confirmado que sí estaba registrada en `crud_models` sin hotfix propio, lo cual causaba la fuga documentada arriba (ahora resuelta). El `Build Query` ya reconoce `id_company` de forma genérica (ver Regla 9) — no se requiere un hotfix dedicado por tabla como el de `users`.
- **`void_event` no revierte efectos secundarios sobre `cattle_livestock`** (ej. `category` tras anular una castración) — limitación de diseño intencional de una función genérica. Ver Regla 15.
- **No existe tool MCP de consulta de historial de eventos por animal** (reproducción/desparasitación/castración) — solo tools de escritura y `vw_cattle_event_log` a nivel dashboard. Ver Regla 15.
- **`user_email` de las tools de órdenes de venta lo llena el modelo (`$fromAI`)** y la base lo usa para decidir qué empresas puede tocar — misma deuda de sesión del agente (Regla 6); resolverlo junto con `agent_active_sessions`. Ver Regla 16.
- **CORS del webhook del chat en producción incluye `http://localhost:4200`** (preexistente, detectado 2026-10-16).
- **`Resolver Empresa Chat` (Chat Web) falla con "Query Parameters must be a string of comma-separated values or an array of values"** cuando el token no trae usuario (visto en LOCAL, `n8n_error_logs` 1782, 2026-10-21): el `queryReplacement` recibe `undefined`. Preexistente, fuera de la Fase 2b; corregirlo con `String(... ?? '')` en el primer parámetro, como ya hace el segundo.
- ⚠️ **`sp_upsert_producer_pii(p_producer_id, p_curp, p_rfc)` no recibe tenant** (2026-10-17): cualquiera que conozca el `uuid` de un productor puede escribir su CURP/RFC, sea de la empresa que sea. Además el modelo `producer_pii` está roto (`table_name` = el SP con op `INSERT`, sin entrada en `spConfigByModel`), así que hoy no es alcanzable. Antes de usarlo (Regla 4), envolverlo en un `sp_*` con `p_tenant_id` que valide la empresa del productor y registrarlo en `spConfigByModel`.
- ⚠️ **`curp`/`rfc` en texto plano en `companys.metadata`** (modal de `/admin/tenants`, `upp-form-modal`; en LOCAL solo la empresa 3, de pruebas). Opción elegida (PR aparte): quitar los campos del modal y del modelo `Company`, quitar esas llaves del `metadata` antes de guardar (si no, el `getone` las vuelve a mandar) y limpiar con respaldo previo (`metadata - 'curp' - 'rfc'`, UPDATE, no DELETE).
- ⚠️ **Palma (080) — pendientes:** (1) Frontend del Paso 3 implementado y probado a mano en LOCAL el 2026-10-17 con la empresa 10, como ADMIN y como EDITOR (`qa-editor-palma@example.test`, dato de prueba): dominio y login, selector de plantación, Plantaciones, Lotes, Filas/conteos/historial, Tablero y permisos. Pendiente: desplegar. (2) `agriculture_telemetry` conserva su FK `ON DELETE CASCADE` hacia `companys` (no se tocó en 080). (3) `agri_rows` no tiene `INSERT` (decisión 2026-10-17): las filas solo se crean por `sp_agri_bulk_create_rows`.
- **LOCAL es copia de producción del 2026-12-25** (estructura y conteos comparados; sin CURP, RFC ni NSS). No se actualiza sola: envejece con cada cambio
  en producción, así que revisa su fecha antes de ensayar. Se renueva a mano con [`database/local_copy/`](database/local_copy/README.md), que restaura en una
  base nueva, la compara y cambia los nombres. La restauración diaria (`pg-backup-restore.timer`) ya no existe en la laptop y no se repone: dejaba
  objetos viejos mezclados con los nuevos (visto el 2026-10-28).
- ⚠️ **El n8n de LOCAL usa `n8n_db`** (única base de n8n en el contenedor local, 2026-12-25; `n8n_db_prod_clone` ya no existe). Antes de una prueba,
  verifica ahí la huella del workflow y revisa los workflows activos con `refresh_local_copy.sh status`: con datos reales podrían enviar mensajes.
- Gateway compartido (`v5`/`v6`), hotel, ntfy, `pista-hielo` legacy y modelos con PII sin consumidor (`livestock_producers_pii`, `livestock_producers`, `employee_credentials`): ver la deuda a nivel suite en el `CLAUDE.md` raíz (contención v1.17.1, 2026-10-17).

## Event authorization matrix (source of truth, set by the project owner 2026-10-06)

The foreman (role EDITOR) must NOT be limited in day-to-day operation. Any non-ADMIN user may
register every event below; only the two marked events require ADMIN authorization.

| Event | Requires ADMIN authorization |
|---|---|
| Nacimiento (birth) | No |
| Destete (weaning) | No |
| Baja por muerte (death) | **Yes** |
| Baja por venta (sale) | **Yes** |
| Alta por compra (purchase intake) | No |
| Asignación de peso (weight) | No |
| Aplicación de vacunas | No |
| Aplicación de suplementos | No |
| Palpación | No |
| Inseminación | No |
| Transferencia de embrión | No |

Rule for future migrations and gateway changes: role restrictions on financial data apply to
READ access (select) only. Do not restrict INSERT/UPDATE of operational events for EDITOR.
