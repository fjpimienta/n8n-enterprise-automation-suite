# 🌾 Agro ERP Suite (Ganadería & Agricultura Digital)

### 🚜 Sistema de Trazabilidad Biométrica, Meta-CRUD, Agricultura y Movilización REEMO

> **Antes de analizar o cambiar algo, lee el [índice de la documentación](docs/README.md) y las [reglas de negocio](docs/REGLAS-DE-NEGOCIO.md).**
>
> ¿Recibes el mantenimiento del proyecto? Empieza por la [guía de traspaso](docs/HANDOFF.md) y el [prompt de arranque](docs/STARTER_PROMPT.md).

## 📝 Descripción

**agro-erp** es el sistema de planificación de recursos empresariales de grado industrial dentro de la Hosting3M Automation Suite. Está diseñado para modernizar la gestión agropecuaria mediante la trazabilidad biométrica inmutable, telemetría, gobernanza de datos en tiempo real y cumplimiento normativo SENASICA-SINIIGA para movilización de ganado.

Desarrollada como una **Angular 21 SPA** estructurada por dominios (*Feature-Driven*), interactúa con un motor analítico en PostgreSQL a través de la capa Meta-CRUD de **n8n**. Toda la lógica de mutación de datos está encapsulada en el servidor (PL/pgSQL), eliminando la carga computacional en el cliente y operando bajo estricta "Soberanía de Datos" — incluyendo el almacenamiento de archivos, servido por un microservicio propio (`upload-file`) en vez de depender de terceros.

---

## 🆕 Novedades posteriores a v1.17.0 — Código y migraciones versionadas

La última versión identificada como liberada en el [CHANGELOG.md](./CHANGELOG.md) es
**v1.20.0** (migración 083). Las notas de esta sección describen código y SQL versionados:
que un archivo exista en el repositorio no significa que se haya aplicado en cada ambiente.

Lo posterior a esa versión está en la sección `[Unreleased]` del [CHANGELOG.md](./CHANGELOG.md): `[Unreleased]` quiere decir **sin número de
versión**, no sin publicar. Al 2026-12-29, según el CHANGELOG, los runbooks y la consulta del dueño del 2026-12-19, están aplicadas en producción
096 a 130 (no hay 113 ni 121 en esta rama); 100 y 101 las comprobó el dueño ese día. La 089, opcional, **no** está aplicada. La pantalla de la 130 está en producción desde el 2026-12-29 (#1710). La base de la 131 está en producción desde el 2027-01-02; su pantalla sale con el release del PR #1750.

### 🌴 Palma: estructura y gastos (migraciones 080–083)
* La migración 080 define la jerarquía por empresa de plantaciones, lotes, filas y conteos con historial append-only. La 081 agrega unidades, categorías por empresa, gastos agrícolas, anulaciones y consultas de balance.
* Las rutas Angular actuales son `/agricultura/dashboard`, `/agricultura/plantaciones`, `/agricultura/lotes`, `/agricultura/lotes/:lotId/filas`, `/agricultura/gastos` y `/agricultura/ventas` (la última solo para ADMIN de la empresa activa; guardas en [palm.guards.ts](./src/app/features/agriculture/guards/palm.guards.ts)). La pantalla de gastos incluye balance, gastos registrados y categorías; la captura y la lectura financiera tienen permisos distintos.
* La migración 082 añade `fn_reject_palm_company` para impedir que las herramientas ganaderas operen sobre empresas PALM. La 083 define wrappers SQL para el agente de Palma; sus pruebas y estado de despliegue están descritos en el changelog.

### 🐄 Reproducción (migraciones 084–090)
* 084 agrega funciones, un tipo y una vista para derivar edad desde `numero_fuego` y consultar nacimientos e identificadores; no agrega tablas ni columnas.
* 085 agrega configuración y registros append-only de empadre; 086 agrega códigos de condición uterina y detalle append-only de palpaciones; 087 agrega configuración, registro validado y nacimientos históricos.
* 088 permite enlazar una sola vez un servicio con un nacimiento compatible y endurece el registro/anulación; 089 deshabilita reversiblemente el modelo Meta-CRUD `nacimiento`; 090 agrega significados para códigos veterinarios.
* Hay herramientas MCP versionadas en [workflows/09-MCP-Agent-Cattle/v6/repro-phase1/](../../../workflows/09-MCP-Agent-Cattle/v6/repro-phase1/) y fases posteriores. La fase 5 está desplegada en `main`; el kit completo de QA sigue pendiente (ver `docs/REPRO_PRODUCTION_RUNBOOK.md`). Estas migraciones no crean rutas Angular nuevas.

### 🧾 Facturas CFDI de gastos ganaderos (migraciones 091–093)
* 091 define RFC receptores por empresa y registros CFDI append-only vinculados a `cattle_expenses` (no a `agri_expenses`). El encabezado SQL dice **UNTESTED: never executed** y exige pruebas LOCAL.
* 092 define borradores de servidor, expiración a 30 minutos y confirmación solo tras una vista previa coincidente de los mismos parámetros dentro de 15 minutos. 093 actualiza el registro para permitir que ADMIN/OWNER agreguen un RFC receptor al confirmar.
* El flujo está representado en [`v6_ai_chat_cattle.json`](../../../workflows/09-MCP-Agent-Cattle/v6/v6_ai_chat_cattle.json) (lectura XML/estado SAT y creación del borrador) y [`v6_MCP_Server_Cattle.json`](../../../workflows/09-MCP-Agent-Cattle/v6/v6_MCP_Server_Cattle.json) (vista previa/confirmación), con el servicio [`cfdi-service`](../../../microservices/cfdi-service/). Estas piezas versionadas no sustituyen las pruebas LOCAL exigidas por 091 ni acreditan despliegue.
* Estas migraciones no agregan una pantalla Angular.

#### Ingesta desde UI Chat

El canal `CHAT_WEB` permite adjuntar directamente un XML CFDI al mensaje del chat y crear el borrador sin transcribir manualmente sus datos. UI Chat envía el archivo como Base64 en la solicitud al webhook de n8n; el workflow valida el adjunto, llama a `cfdi-service` para parseo, consulta de estado SAT y almacenamiento del original, y después crea el borrador con `sp_expense_invoice_draft_create`. La vista previa y el registro final se realizan por las herramientas MCP, con confirmación explícita del usuario.

El parser versionado admite CFDI 4.0 tipo Ingreso, no CFDI 3.3. La vista previa se presenta como respuesta conversacional del agente, no como una tarjeta CFDI dedicada de Angular. La UI usa el selector de archivos: no implementa arrastrar y soltar ni una subida previa por el Media Server. Ver el detalle en el [README de UI Chat](../ui-chat/README.md) y el flujo de integración en [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md). Las migraciones 091–093 y el flujo CFDI están desplegados en producción; las pruebas en vivo de factura duplicada, PDF, vista previa abandonada, rol `EDITOR` y mensaje sin archivo siguen pendientes (ver `CHANGELOG.md`).

Los detalles de tablas, integridad, procedimientos y límites de estado están en
[docs/DATABASE_SCHEMA.md](./docs/DATABASE_SCHEMA.md); las rutas y límites entre capas, en
[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

### 🩺 Reporte de palpaciones (solo lectura)

Pantalla `/ganaderia/palpaciones` (ruta diferida) para ver las palpaciones de la empresa activa: indicadores, tres gráficas,
tabla de animales y un historial por animal. La ven solo `ADMIN` y `EDITOR` de una empresa de ganadería
(constante `PALPATION_ALLOWED_ROLES`); cualquier otro rol ve "Sin permiso" y no se envía ninguna petición. Lee los dos
modelos de solo lectura del gateway `v6` (`vw_palpation_events` y `vw_palpation_herd`, migración 108): la base y los modelos
deben estar desplegados **antes** que esta pantalla.

- **Periodo por defecto:** "campaña reciente" = desde (la última fecha de palpaciones contables no históricas − 60 días).
  "Todo el historial" incluye la carga histórica 2023, marcada con la insignia "histórico (carga 2023)".
- **Cifras:** por animal se toma su última palpación del periodo; los porcentajes son sobre los animales con resultado clínico
  (preñada o vacía) y siempre se muestran con el número absoluto y su denominador. Un animal no examinado (NR) no cuenta como palpado.
- **Fuera de los porcentajes:** los términos del rancho (NR, RP, NO APTO, MATRIZ OCUPADA) llevan la insignia "Definido por el rancho";
  los códigos sin confirmar se muestran tal como se escribieron y nunca se interpretan; un valor que la app no reconoce se muestra
  como "Sin interpretar" y se avisa.
- **Gestación** solo en preñadas: meses y, entre paréntesis, días; "—" si falta. Los subtipos de vacía salen solo de los detalles estructurados.
- **Hato:** vigente / anterior / histórico / sin palpar; vendidos y baja por mortandad en leyenda aparte; "por palpar" = vacas y
  novillonas activas sin palpación en la campaña; toros, becerros y novillos sin palpaciones = "no aplica".
- **Estados de la pantalla:** cargando, vacío, error (motivo genérico y reintentar), sin permiso, sin empresa, sin campaña,
  reporte incompleto (tope de 10 páginas de 1500 filas) y aviso de valores no reconocidos.
- **Pestañas "Comparar campañas" y "Todas las palpaciones":** una campaña es un rango de fechas que define el usuario (de 2 a 6, con los
  extremos incluidos, sin traslapes). Al abrir la pantalla se **proponen** rangos agrupando las fechas de palpación (más de 7 días sin
  palpaciones separan una campaña; la carga 2023 cuenta, un NR no); el usuario los edita a su criterio. La comparación muestra el cambio de
  resultado entre dos campañas (Preñada, Vacía, Definido por el rancho, Sin interpretar, No palpada) con "n de N", y la lista «Sin indicios
  de preñez en ninguna campaña». Compara resultados; **no explica causas** ni da diagnósticos. No hay columna de técnico. No hace peticiones
  nuevas ni guarda nada: las campañas viven en memoria y se borran al cambiar de empresa.
- **Seguimiento de vacías entre dos campañas:** para el par A/B elegido, dos listas con SINIIGA, quemado, marca, categoría, estado actual y, por campaña, fecha,
  resultado, código y condición (con la marca «código sin confirmar»): **Vacía en A y en B (persistente)** y **Vacía en A y no palpada en B (seguimiento)**. Una nota de
  cobertura dice cuántos animales quedaron fuera (solo en A, solo en B, «definido por el rancho», NR) para que nadie lea la lista como completa. El botón «Exportar CSV»
  (UTF-8 con BOM, coma) solo funciona con el reporte completo y listo y con una empresa válida, y rechaza cualquier fila de otra empresa; el archivo lleva solo fechas en el nombre y no incluye al técnico.
  Cada columna por campaña lleva en su encabezado el rango de fechas de esa campaña (por ejemplo `Resultado (2026-11-11 a 2026-11-12)`), y el SINIIGA sale como SERIE-ARETE (`070000-0001`),
  con el guion que evita que Excel pierda el cero inicial.
- **Detalle de una celda de la matriz:** cada celda no vacía de la matriz de transiciones (y de sus tarjetas en móvil) es un botón que abre la lista de los animales de esa celda, con la misma tabla
  y tarjetas que los grupos de seguimiento. La lista se concilia con el conteo de la matriz. La fila y columna **«Sin registro en esa campaña»** (antes «No palpada…») incluye a los animales sin ninguna
  palpación que cuente en las fechas de la campaña, a los que solo tienen un NR y a los que sus filas no se pudieron emparejar o cargar, no solo a los que se saltaron; la lista lo explica. Un botón copia
  un **enlace** que abre esa celda (`?a=…&b=…&cell=…`: solo las dos campañas y la celda, ningún dato de animales; al abrirlo se valida de forma estricta y, si algo es inválido, se muestra la vista normal) y otro exporta el
  CSV de la celda con las mismas guardas (nombre con la celda y los rangos de fechas).

Los datos de prueba son siempre sintéticos (`features/livestock/palpations/testing/palpation.fixtures.ts`).

---

## 🚀 Key Features (v1.17.0) — Órdenes de venta

*Base de datos y workflows en producción desde 2026-10-16; la fecha de liberación se fija al desplegar el frontend.*

### 1. 🧾 Una orden para toda la venta
* El capataz pide por chat o WhatsApp "Vendí los 30 becerros del lote Ejemplo, guía 9999001" o una lista
  de aretes de varias UPP y empresas: el sistema arma **una sola orden** (`OV-000123`), muestra una vista
  previa agrupada por empresa / UPP / guía y la crea solo con su "Sí". Todo o nada.
* Cada animal queda como solicitud en **su propia empresa**; el ADMIN de cada empresa autoriza solo su parte.
* Puede pedir cualquier miembro ADMIN o EDITOR de la empresa del animal, sin importar la UPP; "Solo lectura" no.

### 2. 📦 Venta por lote sin dictar aretes
* El lote se envía como un solo renglón y la **base de datos** lo expande; si la cantidad no coincide, avisa.
  Mismo principio que la sanitización por voz de v1.13.0: lo que el modelo hace mal (elegir filtros,
  listar decenas de aretes) se movió a código determinista.

### 3. ✅ Aprobación por guía u orden
* Panel agrupado por orden y guía, aprobación en lote con precio por cabeza o por kilo, confirmación del total,
  progreso y resultado por animal. Aviso cuando la orden incluye animales de otras empresas.

### 4. ✉️ Un correo por orden y empresa
* Solo a los ADMIN activos de esa empresa, con resumen por guía y aretes. Revisión cada 5 minutos.

### 5. 🔒 Una solicitud pendiente por animal
* Trigger + índice único: un animal no puede tener a la vez una venta y una mortandad pendientes.

### 🗄️ Migración 074
`074_sale_orders.sql` (dry run por default), `074_tests.sql` (LOCAL, con `ROLLBACK`) y
`074_rollback.sql` (sin DROP ni DELETE: deshabilita las órdenes y conserva los datos).

---

## 🚀 Key Features (v1.16.1) — Hotfix de seguridad: Usuarios y Accesos

*Parche sobre v1.16.0. La fecha de liberación se fija al desplegarse en producción.*

### 1. 🔐 Personal UPP con acceso acotado por membresía
* La pantalla **Personal UPP** (`/admin/personal`) ya no escribe directo en `users` ni en `user_companies`: lee la vista `vw_company_members` (modelo `company_members`) y escribe solo a través de tres procedimientos almacenados, `sp_access_add_user`, `sp_access_update_member` y `sp_access_set_active` (modelos `access_add_user`, `access_update_member`, `access_set_active`).
* Las reglas viven en la base de datos, no en la UI: solo un ADMIN activo de la empresa administra su personal; correo normalizado (trim + minúsculas) y validado; un ADMIN no puede cambiar su propio rol ni desactivarse; ninguna empresa puede quedarse sin ADMIN activo.
* **"Eliminar" ya no existe:** se reemplazó por **Desactivar / Reactivar acceso a esta empresa**. Solo cambia la membresía de esa empresa; la cuenta global y el acceso a otras empresas no se tocan.
* El rol `CUSTOMER` se muestra como **"Solo lectura"** (aplica en el panel web; el Agente IA todavía no valida rol — Fase 3).

### 2. 🛡️ Cierre del secuestro de cuentas entre empresas
* **Hallazgo real:** el alta de usuario del gateway sobrescribía la contraseña y el perfil de una cuenta existente de otra empresa (upsert por correo), y la edición/baja de `users` no tenía alcance por empresa. Existían cuentas reales con acceso a varias empresas, así que era explotable entre cuentas reales.
* **Ahora:** agregar a una persona que ya tiene cuenta solo crea su membresía — nunca modifica su nombre ni su contraseña. El nombre, teléfono y contraseña de alguien que también pertenece a otra empresa solo los cambia esa persona.
* El gateway (`v6/CRUD`, nodo Build Query) aplica la misma regla al modelo `users` crudo, que todavía usa el `hotel-erp` del hotel: `insert` sin sobrescribir, `update` solo para miembros exclusivos de la empresa, `delete` bloqueado; `password` nunca se selecciona, nunca se devuelve y nunca se acepta como filtro, campo de búsqueda ni columna de orden. `SELECT` de `users` queda solo para ADMIN y `user_companies` es de solo lectura vía gateway.

### 3. 🧾 Bitácora de accesos (`access_audit_log`)
* Tabla de solo inserción con cada alta, cambio de rol, edición de perfil y activación/desactivación: quién, a quién, qué empresa, valor anterior y nuevo.
* Nunca guarda contraseñas ni hashes (solo `password_changed: true/false`).

### 4. 🗄️ Migración 073 y pruebas
* `database/migrations/073_users_access_hotfix.sql` — aditiva e idempotente; re-aplicarla después del rollback restaura su configuración completa.
* `073_users_access_hotfix_rollback.sql` — solo revierte lo que 073 cambió y desactiva (nunca borra) los modelos que creó. ⚠️ Revertir la migración exige volver a desplegar también el frontend anterior.
* `073_tests.sql` (21 pruebas funcionales, todo con `ROLLBACK`) y `073_state_check.sql` (verificación de solo lectura para la secuencia aplicar → rollback → re-aplicar).

### 🗄️ Inventario de migraciones versionadas

Inventario de cambios numerados observados en `database/migrations/`; las pruebas, seeds,
runbooks, state checks y rollbacks son archivos auxiliares, no migraciones funcionales
adicionales. Los huecos se conservan explícitamente.

| Migración | Contenido |
|---|---|
| `001–009` | Salida y trazabilidad ganadera, validación normativa, modelos Meta-CRUD y campos KPI; categoría NOVILLONA y catálogos globales de raza/etapa de vida |
| `010–019` | Organización de empresas y dominio; registro de productores, UPP, certificados/documentos, licencias PSG, censos, vistas y modelos de cumplimiento; datos iniciales |
| `020–029` | Reglas de movimiento, certificados de hato libre, reversiones, correcciones de padrón/aretes, fierros y linaje, y soporte de EQUIDO |
| `030–038` | Potreros y nacimientos, predios arrendados y protocolos; cargas de ganado/PSG generadas o específicas de unidades de producción |
| `039–049` | Reglas y eventos de movimiento, destinos, documentos de cumplimiento, vínculos TB/BR e historial de identificadores |
| `050–059` | Lotes de UPP, registro Meta-CRUD, datos/asignaciones de lotes, enriquecimiento de consultas y captura/lectura de lote histórico |
| `060–066` | Bitácora de eventos y extensiones; visibilidad financiera/auditoría, escrituras de empresas/accesos y excepción sanitaria de autorización de venta |
| `067` | Bitácora de eventos en hora de Ciudad de México (vista; aplicada 2026-10-08, versionada después) |
| `068` | Corrección de datos: fecha de compra de dos registros del tenant de pruebas (2026-10-08) |
| `069` | Autorizaciones: aprobar/rechazar solo ADMIN activo de la empresa; cancelación solo por el solicitante |
| `070` | Corrección de datos (tenant 6): seis ventas directas del 2026-10-03 autorizadas fuera del sistema |
| `071` | Ingresos por venta: el capataz solicita, el ADMIN fija el precio al aprobar; precios de referencia |
| `072` | Vencimiento de autorizaciones al final del día en hora de Ciudad de México |
| `073` | **Hotfix de seguridad: Usuarios y Accesos** (v1.16.1) |
| `074` | **Órdenes de venta** (v1.17.0): `sale_orders`, venta por lote, una solicitud pendiente por animal |
| `075–079` | No hay archivos numerados con estos prefijos en `database/migrations/` |
| `080` | Estructura agrícola de Palma: plantaciones, lotes, filas, conteos e historial |
| `081` | Gastos agrícolas de Palma: unidades, categorías, gastos, anulaciones y balance |
| `082` | Rechazo de empresas PALM en las herramientas de chat ganaderas |
| `083` | Wrappers SQL para las herramientas de chat de Palma |
| `084` | Herramientas de consulta de nacimientos y calidad de identificadores; edad derivada de `numero_fuego` |
| `085` | Configuración, registros y anulaciones append-only de empadre |
| `086` | Catálogo de códigos de condición uterina y detalles de palpación |
| `087` | Registro validado y por lote de nacimientos, y nacimientos históricos |
| `088` | Enlace de servicios reproductivos a nacimientos; validaciones de servicios y anulaciones |
| `089` | Deshabilitación reversible del modelo Meta-CRUD `nacimiento` |
| `090` | Significados veterinarios para códigos reproductivos |
| `091` | RFC por empresa y registros CFDI vinculados a gastos ganaderos (**aplicada en producción el 2026-10-30; el SQL conserva su nota de pruebas LOCAL**) |
| `092` | Borradores server-side de CFDI con vista previa y confirmación |
| `093` | Registro automático de RFC receptor al confirmar una factura |
| `094` | Tickets del hotel con columna de empresa (`094_hotel_tickets_tenant.sql`: agrega `id_company integer NOT NULL DEFAULT 1`, una FK a `companys` y un índice; no reescribe datos) |
| `095` | Tickets del hotel: retiro del default de la columna (`095_hotel_tickets_drop_default.sql`: solo quita el `DEFAULT 1` de `id_company`; runbook `094_095_RUNBOOK.md`) |
| `096` | Cumplimiento de venta por especie: requisito de arete SINIIGA solo para bovinos (`[Unreleased]`) |
| `097` | Venta FIFO de animales sin identificador (`097_fifo_sale_unidentified.sql`: reemplaza solo `sp_solicitar_venta_orden` con selección FIFO determinista para animales sin identificador en un lote; no cambia tablas ni datos) |
| `098` | Repasto con retorno: movimiento por guía a una UPP de tercero (`[Unreleased]`, prototipo en la empresa 3) |
| `099` | Alta por regularización de padrón y compra endurecida por chat (desplegada 2026-11-10 según el CHANGELOG) |
| `100` | Folio de guía normalizado en la regularización por chat |
| `101` | Bitácora: rama de altas por regularización en `vw_cattle_event_log` |
| `102` | Función `sp_register_livestock_panel` (alta del panel web en dos pasos) |
| `103` | Modelo `register_livestock_panel` en `crud_models` |
| `104` | Ventas de palma desde CFDI: banderas por empresa, RFC emisores, registro, `sp_agri_register_sale`, `sp_agri_void_sale`, `sp_agri_sales_balance` |
| `105` | Modelos de solo lectura de ventas de palma (`agri_sales`, `agri_sale_summary`) y vista `vw_agri_sale_ui_list` |
| `106` | `id_company` en `allowed_fields` de `hotel_rooms` y `hotel_maintenance_tickets` (solo datos) |
| `107` | Modelos `call_sp` de ventas de palma: `agri_sale_void` y `agri_sale_balance` (`sp_agri_void_sale`, `sp_agri_sales_balance`) |
| `108` | Reporte de palpaciones: vistas `vw_palpation_*` y dos modelos de solo lectura |
| `109` | Clasificador de CFDI (venta o gasto) según el RFC de la empresa: `fn_classify_cfdi_role_detail` |
| `110` | Gastos con factura: solo comprobantes recibidos por la empresa; los RFC genéricos del SAT no se registran |
| `111` | Palma: gastos con CFDI recibido (borrador, vista previa y confirmación) y tabla `agri_expense_invoices` |
| `112` | Ventas de palma: varios conceptos por comprobante (hasta 10) y unidad `TNE` además de `KGM`; columnas `concept_count` y `ticket_detail`; `sp_agri_register_sale` con la misma firma (solo base de datos; n8n y frontend en PR aparte) |
| `114` | Historial de identificadores: columna de empresa, append-only, actor y motivo |
| `115` | Cambio de arete con autorización: reglas por tipo (`fn_tag_rules`), solicitud y vista previa |
| `116` | El cambio de arete no se aprueba desde el chat, solo desde el panel |
| `117` | Ventas de palma: acepta comprobantes PPD (pago diferido) además de PUE |
| `118` | Desactiva los modelos `cattle_tenants` y `pending_user_query` en el gateway |
| `119` | Modelo `users` de solo lectura en el gateway |
| `120` | Palma: confirmar una factura de gasto registra exactamente la última vista previa (`previewed_params`) |
| `122` | Rotación de la clave que cifra CURP, RFC y NSS (`agro_private.pii_keys`). Aplicada en producción el 2026-12-24: [`122_RUNBOOK.md`](database/migrations/122_RUNBOOK.md) |
| `123` | Ventas: la vigencia de 60 días de TB y brucelosis, el dictamen de hato libre y la fecha del movimiento usan el día de Ciudad de México. Aplicada en producción el 2026-12-24: [`123_RUNBOOK.md`](database/migrations/123_RUNBOOK.md) |
| `124` | Corrige la fecha de 20 gastos guardados con el día siguiente (empresas 5 y 6) y crea `cattle_expense_date_fixes_124` como registro. Aplicada en producción el 2026-12-24: [`124_RUNBOOK.md`](database/migrations/124_RUNBOOK.md) |
| `125` | Vistas de cumplimiento, `vw_cattle_kpi` y fecha de las palpaciones con el día de Ciudad de México. Aplicada en producción el 2026-12-25: [`125_RUNBOOK.md`](database/migrations/125_RUNBOOK.md) |
| `126` | Edad de los animales y reportes de partos con el día de Ciudad de México. Aplicada en producción el 2026-12-25, junto con cuatro herramientas de n8n: [`126_RUNBOOK.md`](database/migrations/126_RUNBOOK.md) |
| `127` | La venta directa desde el censo solo la acepta el servidor de un `ADMIN`. Aplicada en producción el 2026-12-25: [`127_RUNBOOK.md`](database/migrations/127_RUNBOOK.md) |
| `128` | "Parto Registrado" en Sanidad da de alta a la cría (`sp_register_birth_panel`). Aplicada en producción el 2026-12-25, junto con el gateway `v6/CRUD`: [`128_RUNBOOK.md`](database/migrations/128_RUNBOOK.md) |
| `129` | El chat web reconoce mensajes repetidos y respeta el día en que se escribieron (`agro_chat_messages`). Aplicada en producción el 2026-12-29, junto con n8n y la pantalla: [`129_RUNBOOK.md`](database/migrations/129_RUNBOOK.md) |
| `130` | Conteos y gastos de palma capturados sin señal, registrados una sola vez (`sp_offline_capture`, `offline_capture_ledger`), y día del conteo en el historial. Base aplicada en producción el 2026-12-29: [`130_RUNBOOK.md`](database/migrations/130_RUNBOOK.md) |
| `131` | Pesajes, sanidad, partos y gastos de ganado capturados sin señal; un pesaje de un día anterior ya no reemplaza al peso más reciente. Aplicada en producción el 2027-01-02: [`131_RUNBOOK.md`](database/migrations/131_RUNBOOK.md) |
| `132` | WhatsApp procesa cada mensaje una sola vez y avisa al asistente si la hora que manda Meta es de un día anterior (`agro_whatsapp_messages`). **Preparada, sin aplicar**: [`132_RUNBOOK.md`](database/migrations/132_RUNBOOK.md) |

> **Estado en producción (2026-12-19):** las migraciones `102`–`120` (no existe `113`) están aplicadas en la base de producción, según una consulta de solo lectura que corrió el dueño y que busca un objeto de cada una. No existen `113` ni `121` en `develop` (la `121` está en un PR abierto de otro proyecto). Esa consulta no revisa n8n: los workflows se compararon aparte y coinciden con el repositorio (2026-12-25; [`docs/OPERACION.md`](docs/OPERACION.md), sección 4).
>
> Las migraciones `094`–`107` son el estado de `[Unreleased]` del [CHANGELOG.md](./CHANGELOG.md). Las descripciones de `094`, `095` y `097` se comprobaron contra el contenido de sus archivos SQL.

---

## 🚀 Key Features (v1.16.0)

### 1. 🐄 Gestión Avanzada de Hato vía Agente IA — 8 herramientas MCP nuevas
* **Traslado intra-UPP, reproducción, desparasitación, castración, cambio de identificador, autorización y anulación de eventos:** antes solo accesibles por escritura directa en base de datos, ahora disponibles por WhatsApp y Chat Web — `move_livestock`, `list_pending_requests`, `review_pending_request`, `log_breeding_event`, `log_deworming_event`, `update_livestock_tag`, `log_castration_event`, `void_event`.
* **Dos bugs reales de arquitectura de n8n, confirmados en las 8 tools a la vez:** el campo `queryReplacement` necesita el delimitador `{{ }}` o n8n lo trata como texto literal; y el tipo declarado en `$fromAI` debe seguir el casteo intermedio de la query (`::text` antes de `::numeric`/`::date`), no el tipo final de la columna, o n8n rechaza el parámetro antes de llegar a Postgres.
* `void_event` es genérico (whitelist de 3 tablas de evento) pero **no revierte** efectos secundarios en `cattle_livestock` — anular una castración, por ejemplo, no restaura la categoría anterior del animal. Documentado como limitación de diseño, no como bug.

### 2. 🛒 Tres bugs reales corregidos en `register_livestock_purchase`
* La UPP destino ahora se infiere automáticamente de la UPP del lote cuando el usuario solo menciona el lote — antes quedaba sin asignar y el trigger de consistencia rechazaba el alta.
* El Agente IA inventaba un peso cuando el usuario no lo mencionaba (mismo bug de tipos que las 8 tools nuevas) — corregido el tipo y reforzado el `toolDescription` para prohibir explícitamente estimar o inventar el peso.
* Nueva validación de identificador duplicado: rechaza el alta si el arete/fuego/chip ya pertenece a otro animal del mismo tenant — antes se podía duplicar sin aviso.

---

## 🚀 Key Features (v1.15.0)

### 1. 🐂 Módulo de Reproducción en el Dashboard
* **Nueva pestaña "Módulo de Reproducción"** en `main-dashboard`, junto a Cría y Engorda — el modelo de negocio `REPRODUCCION` ya existía en la base de datos pero no tenía vista propia.
* Tablero dedicado con cabezas del hato reproductor, peso promedio, hembras diagnosticadas preñadas y composición del hato por categoría. Accesible también por enlace directo (`?tab=reproduccion`).

### 2. 📋 Cattle Event Log con cobertura completa del Agente IA
* La bitácora de auditoría ahora incluye compras, destetes y solicitudes de baja/venta (con su estado de autorización) — antes, tres herramientas de escritura del Agente IA no dejaban rastro visible en ella.

---

## 🚀 Key Features (v1.14.1)

### 1. 🔓 Diccionario de Herramientas del Agente IA Completado
* Las 4 tools que quedaron invisibles para el LLM en v1.14.0 (`count_livestock`, `register_livestock_purchase`, `log_supplement_event`, `log_palpation_event`) ya están en el diccionario de ambos canales. Verificado por Web Chat y WhatsApp.

### 2. 🐛 Bugs reales de `count_livestock`, corregidos
* Su primera prueba real reveló que el default de `current_status` no funcionaba como documentado, y un primer intento de arreglo (fijarlo a `ACTIVO`) resultó peor — una vaca adulta normalmente no vive en ese estado en este esquema. Corregido con una exclusión explícita de los estados que sí significan "ya no lo tengo" (vendido, finalizado, depurado), en vez de un único valor por default.

### 3. ✅ Consistencia dashboard vs. Agente IA
* El dashboard y el Agente IA reportaban cifras distintas de "cabezas activas" para el mismo tenant. Resuelto alineando el criterio del dashboard con el de `count_livestock` — ambos coinciden, verificado en LOCAL y producción.

---

## 🚀 Key Features (v1.14.0)

### 1. 💉 Vacunación Estructurada en el Agente IA
* **Bug real corregido:** toda vacunación reportada por WhatsApp o Chat Web caía en el
  evento genérico de salud sin datos estructurados, porque la tool dedicada
  (`log_vaccination_event`) ya existía en el servidor MCP pero nunca apareció en el
  diccionario de herramientas del Agente IA.
* **Fix:** ambos canales ahora enrutan vacunación a `log_vaccination_event` — vacuna,
  dosis, unidad y fecha de refuerzo quedan estructurados, no en texto libre. Corregido de
  paso un bug de fecha (medianoche en vez de hora real).

### 2. 🛡️ Endurecimiento Zero-Hallucination
* Tres reglas nuevas en el *System Prompt* de ambos canales, tras observar en pruebas
  reales tres formas distintas en que el Agente IA podía fallar sin decírselo al usuario:
  confirmar un registro sin haber llamado a ninguna herramienta, inventar una razón de
  negocio para disfrazar un error técnico real, e inventarse una política de "ya se hizo
  antes" para negarse a registrar un evento legítimo.

### 3. 🔍 Auditoría de Herramientas MCP (hallazgo, corrección pendiente)
* Al auditar los workflows completos se confirmó que el servidor MCP del módulo ganadero
  expone **15 herramientas, no 11** — 4 de ellas (conteo de hato, alta de animal comprado,
  suplementos y palpaciones) están conectadas pero **invisibles para el LLM**, porque
  ningún *System Prompt* las menciona: el mismo patrón de fondo que causó el bug de
  vacunación de esta misma versión. Documentado como deuda técnica; corrección programada
  para la siguiente versión.

---

## 🚀 Key Features (v1.13.0)

### 1. 🎙️ Corrección de Sanitización de Identificadores Dictados por Voz
* **Bug real en producción:** Whisper transcribe folios/aretes dictados por voz dígito por dígito con espacios (ej. `"9 9 9 9 8 8 8 8 7 7"`). El Agente IA (WhatsApp) delegaba en el propio LLM la reconstrucción del identificador antes de consultar la base — una tarea de conteo/reensamblaje en la que el modelo falló en producción, perdiendo un dígito y devolviendo "animal no encontrado" pese a existir.
* **Fix:** la sanitización se movió a código determinista (expresión regular) en el nodo `Set Prompt Final` del workflow `v6/WhatsApp Agent Cattle`, antes de que el texto llegue al Agente IA — ya no depende de que el LLM cuente y reensamble dígitos correctamente.
* Verificado en producción con el mismo folio de prueba tras el fix, tenant de pruebas dedicado ("Pista de Hielo").

### 2. 📋 Vista de Auditoría de Eventos de Ganado
* **Nueva vista de solo lectura `vw_cattle_event_log`** (migración 060): combina peso, salud/vacunación y nacimiento en una sola bitácora por animal, filtrable por tenant.
* **Nueva pestaña "Cattle Event Log"** en `main-dashboard`, de solo lectura, para que cualquier admin pueda auditar manualmente los eventos capturados por el Agente IA de WhatsApp sin entrar a la base de datos.
* Nace directamente del hallazgo de pérdida de dígitos de esta misma versión, como mecanismo de QA continuo — no solo para ese incidente puntual.

---

## 🚀 Key Features (v1.12.0)

### 1. 🐄 Reporte de Mortandad/Venta para Animales sin Identificador Físico
* **Nueva herramienta MCP `find_calf_by_dam`:** localiza crías sin arete/fuego/chip nacidas de una madre dada en los últimos 90 días — resuelve el caso real de una cría recién nacida que muere o se vende antes de ser aretada, algo imposible de reportar hasta esta versión.
* **`livestock_id` (UUID interno) propagado de punta a punta** por toda la cadena de autorización asíncrona (`sp_solicitar_autorizacion` → `pending_authorizations` → `sp_resolver_autorizacion` → `sp_procesar_baja_mortandad`/`sp_procesar_salida_ganado`) como alternativa a los tres identificadores físicos.
* Probado end-to-end en producción (tenant de pruebas dedicado), ambos flujos — mortandad y venta — con crías reales sin identificador.

### 2. 🔍 Hallazgo y Mitigación de Aislamiento Multi-Tenant en el Agente IA
* Confirmado en pruebas reales: el `tenant_id` inyectado en una llamada a una tool MCP puede ser ignorado por el LLM al construir los parámetros, pese a estar correctamente resuelto en el contexto de la conversación — sin efecto real en la prueba que lo detectó, pero confirma que no es una garantía arquitectónica, solo *prompt-enforced*.
* **Mitigado** reforzando ambos system prompts (WhatsApp y Chat Web) con el valor literal del tenant justo antes del diccionario de herramientas. Sigue como deuda técnica de arquitectura — ver Roadmap.

---

## 🚀 Key Features (v1.11.0)

### 1. 🔒 Autorización Asíncrona para Bajas Irreversibles
* **Mortandad y venta (vía Agente IA) requieren aprobación humana diferida:** el reporte se captura de inmediato (WhatsApp/Chat), pero el cambio de estado del animal espera la aprobación explícita de un ADMIN/dueño desde el panel Web — vigencia hasta medianoche del día de la solicitud, sin importar la hora exacta en que se solicitó.
* **Notificación automática por correo** a los ADMIN del tenant correspondiente, con enlace directo al panel de aprobación.
* **Panel Web dedicado** (`/admin/autorizaciones`) con pestañas de Pendientes e Historial, trazabilidad completa de quién reportó y quién autorizó.
* **Marcado automático de crías en riesgo:** si el animal fallecido tiene crías dependientes sin destetar, quedan señaladas para revisión humana, sin decisiones automáticas sobre su destete o descarte.

### 2. 🧬 Catálogos Globales de Parametrización Zootécnica
* **Catálogo de Razas** (pesos objetivo, % de peso para primer servicio, gestación promedio) y **Catálogo de Etapas de Vida** (transiciones de categoría con validación dual edad+peso), poblados con datos validados directamente con el cliente.
* **Principio rector:** la edad es un disparador de revisión, nunca el criterio determinante por sí solo — toda transición reproductiva real cruza edad y peso antes de promover una categoría.
* Rama de reproductor macho (`Becerro Torete`) separada de la rama de engorda (`Novillo`), corrigiendo una transición previa biológicamente incorrecta que permitía a un macho castrado convertirse en toro reproductor.

---

## 🚀 Key Features (v1.10.0)

### 1. 🚚 Motor de Movimientos SENASICA-REEMO
* **Reglas de movimiento confirmadas:** el catálogo de reglas UPP↔PSG, creado como borrador meses atrás, ya está poblado con reglas de negocio reales del cliente (audio grabado + documentos REEMO/CZM/permiso reales). `PSG → UPP` queda permanentemente prohibido; los requisitos varían según el movimiento sea local o interestatal.
* **Bitácora real de movimientos:** cada traslado queda registrado con origen, destino, folio REEMO, y aislamiento multi-tenant fail-closed — un movimiento entre tenants distintos se rechaza automáticamente.
* **Cadena documental de cumplimiento:** guía de tránsito, Certificado Zoosanitario, constancia de gusano barrenador (GBG), permiso de internación estatal y carta de cesión de derechos, todos enlazados al movimiento que respaldan.
* **Historial automático de identificadores:** cualquier cambio de arete, número a fuego o chip queda registrado solo, sin depender de que un script se acuerde de hacerlo.

### 2. 🔐 Almacenamiento de Archivos Endurecido ("Sovereign Media Service")
* El microservicio propio de archivos (`upload-file`) pasó de ser completamente público a exigir autenticación JWT o secreto interno, reutilizando la infraestructura de `core-auth`/`jwt-service` ya existente — sin inventar un mecanismo de seguridad paralelo.
* Nombres de archivo aleatorios (antes predecibles), hash SHA-256 calculado en servidor, y credenciales fuera del control de versiones.

---

## 🚀 Key Features (v1.9.0)

### 1. 🏛️ Registro Normativo SENASICA-SINIIGA
* **Multi-UPP por tenant:** un rancho (`companys`) puede sostener múltiples unidades de producción registradas ante SENASICA — la equivalencia "una empresa = un predio" ya no aplica.
* **Propiedad independiente de ubicación:** el fierro de marca (`brand_registrations`) es un catálogo global, independiente de en qué UPP esté parado el animal — modela la realidad real del padrón (ganado de un titular pastando en tierra del otro).
* **Dictámenes de hato libre:** exención de la ventana de 60 días de pruebas TB/BR para hatos con certificado vigente de hasta 24 meses.
* **Linaje materno y herencia de fierro:** la cría hereda automáticamente el fierro de la madre al registrar un parto.
* ⚠️ **Esta versión también corrigió dos afirmaciones de las secciones "v1.8.0" de abajo**, verificadas contra producción el 2026-07-29 y el 2026-07-27 respectivamente — ver las notas de corrección insertadas ahí. `CHANGELOG.md` no tiene todavía una entrada `[1.9.0]` propia; pendiente agregarla.

---

## 🚀 Key Features (v1.8.0)

### 1. 🐾 Trazabilidad Multi-Especie y Biométrica (RFID / Bolo Ruminal)
* **Identidad Resiliente:** El sistema está diseñado en torno al uso de **Bolos Ruminales y Microchips Subcutáneos** (`electronic_rfid`) como estándar de retención física. Los aretes plásticos tradicionales (SINIIGA) se mantienen únicamente como metadato normativo secundario debido a su alta tasa de pérdida en campo.
  > ⚠️ **Corregido en v1.9.0 (verificado en producción 2026-07-29):** en la práctica es al revés — 262 de 270 animales (97%) no tienen bolo ruminal ni chip. El arete SINIIGA (`rfid_siniiga`) es hoy la identificación que realmente cubre al hato; `electronic_rfid` solo cubre 8 animales. Ver `CLAUDE.md`, Regla 2, y `DATABASE_SCHEMA.md`.
* **Soporte Universal:** Aislamiento de biomasa y KPIs de capitalización para hatos mixtos (Bovinos, Búfalos, Borregos) mediante la columna física `species`.

### 2. 🧠 Server-Side Business Intelligence (BI) y Meta-CRUD transaccional
* **Dynamic Gateway:** La función `execute_metacrud_write` orquesta todas las inyecciones de datos (INSERT/UPDATE) desde n8n de forma dinámica, validando permisos contra la tabla `crud_models`.
  > ⚠️ **Corregido en v1.9.0 (verificado en producción 2026-07-27):** `execute_metacrud_write` existe en la base pero **no es la ruta real de escritura** del gateway — su `p_record_id` es `integer` (incompatible con PKs UUID) y su `WHERE id = %L` está hardcodeado, ignorando `crud_models.primary_key`. El gateway real construye su propio SQL en el nodo Build Query del workflow `v6/crud`. Ver `ARCHITECTURE.md`, sección "Hallazgos confirmados sobre `execute_metacrud_write`", y `CLAUDE.md`, Regla 1.
* **Reglas Sanitarias Estrictas:** El procedimiento `sp_procesar_salida_ganado` bloquea ventas si el animal no cuenta con pruebas de Tuberculosis o Brucelosis vigentes (menos de 60 días de antigüedad).
* **Auditoría de Movimientos:** Cada venta, baja o traslado queda registrado de forma inmutable en `historico_movimientos`, preservando el `upp_origen` (rancho/centro de costos) del animal al momento del evento.
* **Sincronización de Biomasa:** Triggers en base de datos (`update_current_weight`) automatizan la actualización de la biomasa actual del animal cada vez que se registra un pesaje.

### 3. 🏢 Escalabilidad Multi-Dominio (Context Switcher)
* **Aislamiento de Negocios:** Capacidad nativa para gestionar simultáneamente Ranchos Ganaderos y Plantaciones desde una misma sesión mediante un selector reactivo, aislando el DOM y el estado en memoria.

### 4. 🤖 Inteligencia Artificial Contextual & Anti-Jailbreak
* **Desambiguación Contextual:** Inyección silenciosa del `tenant_id`. Protocolo estricto *Human-in-the-Loop* que requiere confirmación explícita para el Agente IA durante la fase de recolección de datos operativos de 12 meses.

---

## 🚀 Key Features (v1.7.0)

### 1. 🏢 Escalabilidad Multi-Dominio (Context Switcher)
* **Aislamiento de Negocios:** Capacidad nativa para gestionar simultáneamente Ranchos Ganaderos y Plantaciones (ej. Palma Africana) desde una misma sesión mediante un selector reactivo, aislando el DOM y el estado en memoria.
* **Lazy Loading:** Enrutamiento inteligente que solo descarga los módulos necesarios para la vertical operativa seleccionada.

### 2. 🚁 Arquitectura Híbrida para Telemetría (IoT & Drones)
* **Ingesta Flexible (JSONB):** Capacidad para absorber reportes de vuelo de aspersión agrícola, variables de clima y uso de agroquímicos sin romper esquemas relacionales.
* **Server-Side BI:** Delegación de cálculos pesados de rendimiento (litros por hectárea, OPEX) a Vistas Materializadas en PostgreSQL.

### 3. 🐾 Trazabilidad Multi-Especie y Biométrica
* **Identidad Resiliente:** Soporte nativo para lectura de Chip RFID (subcutáneo/ruminal) y Número a Fuego.
* **Filtrado Reactivo (Signals):** Interfaz ultra-rápida basada en `computed` signals que recalcula el valor del hato y ganancias de peso al instante.

### 4. 🤖 Inteligencia Artificial Contextual & Anti-Jailbreak
* **WhatsApp & Web Field Agents:** Desambiguación contextual dinámica inyectando silenciosamente el `tenant_id`. Protocolo estricto *Human-in-the-Loop* que requiere confirmación explícita para registrar información en la base de datos de producción.

---

## 📱 PWA y app shell (Refs #1087, fase 1a)

El app shell se sirve con `@angular/service-worker` (`ngsw-worker.js`), activo solo en builds de
producción (`provideServiceWorker`, `enabled: !isDevMode()`; el `serviceWorker` de `angular.json` solo
está en la configuración `production`). `ngsw-config.json` define `assetGroups`: `app-shell` (prefetch de
`index.html`, manifest, iconos, `*.css`, `*.js` y los chunks lazy) y `assets` (lazy: `/assets/**` y `/media/**`,
donde quedan las fuentes de íconos).

- **El service worker no guarda datos:** las llamadas al gateway son `POST` y `dataGroups` solo cachea `GET`/`HEAD`. Los datos sin
  conexión (inventario, copia de palma, chat y captura) viven en IndexedDB y se describen en las secciones "sin conexión" de este archivo.
- **Migración desde el `sw.js` anterior** (caché `agroerp-pwa-v2`): `public/sw.js` ahora es un worker de
  transición sin `fetch`; los clientes ya instalados lo reciben en su siguiente revisión de actualización
  (el navegador compara `/sw.js` byte a byte), borra la caché antigua y toma el control. La app registra
  `ngsw-worker.js` en el mismo scope (`/`), lo que reemplaza ese registro. Además, `purgeLegacySwCaches()`
  borra la caché antigua al arrancar la app. No borrar `public/sw.js` hasta que no queden instalaciones viejas.
- **Manifest:** `start_url: "/"` (la ruta raíz redirige al dashboard del dominio de la empresa activa);
  `id: "/agroerp"` conserva la identidad de la app ya instalada.
- **Estilos sin CDN (desde 2026-12-18):** Tabler `1.0.0-beta20` (el mismo archivo que antes servía jsDelivr) está
  en `src/vendor/tabler/` y los íconos vienen de `@tabler/icons-webfont@3.31.0`; ambos van en el CSS del build, así
  que la app se ve con estilos sin conexión desde la primera visita. Inter no se usaba y se quitó. Subir a
  `@tabler/core@1.8.2` (ya en el workspace) cambia el aspecto y necesita revisión visual.
- Pruebas en local: `ng build agro-erp` (genera `ngsw.json` y `ngsw-worker.js`) o
  `ng serve agro-erp --configuration=production`.

## 🏗️ Arquitectura Técnica

El proyecto está optimizado para entornos rurales de baja conectividad garantizando un rendimiento extremo:
* **Framework:** Angular 21 (Standalone Components, Signals).
* **Styling:** Tabler UI + SCSS dinámico (`theme-cattle` / `theme-palm`).
* **Communication:** REST API via n8n Meta-CRUD (workflow `v6/crud`, export en [v6-crud.json](../../../workflows/06-dynamic-crud-engine/v6/v6-crud.json)) & Webhooks.
* **Data Processing:** PostgreSQL 15+ (Views & JSONB GIN Indexes).
* **File Storage:** Microservicio propio (`upload-file`, Node/Express) autenticado vía JWT compartido con `core-auth`/`jwt-service` — sin dependencia de almacenamiento externo.

---

## 🛠️ Configuración y Desarrollo

Para levantar el módulo ganadero en entorno local:

### 1. Servidor de Desarrollo
Ejecuta el proyecto aisladamente desde la raíz del monorepo:
```bash
ng serve agro-erp

```

### 2. Build de Producción

Genera el compilado AOT para despliegue en el VPS:

```bash
ng build agro-erp --configuration=production

```

### 3. Pruebas unitarias

```bash
ng test agro-erp
```

### 4. Solución de problemas: simular un token vencido

Para probar el borrado al vencer el token en el navegador (sin tocar ningún servidor), abre la consola en
`http://localhost:4200` (en Firefox escribe `allow pasting` si lo pide), con una sesión iniciada. El script reescribe
el `exp` del `authToken` guardado a hace 60 s, conservando el encabezado y la firma (el cliente no verifica la firma):

```js
(() => {
  const k = 'authToken';
  const t = localStorage.getItem(k);
  const [h, p, s] = t.split('.');
  const dec = x => JSON.parse(decodeURIComponent(escape(atob(x.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(x.length / 4) * 4, '=')))));
  const enc = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const pay = dec(p);
  pay.exp = Math.floor(Date.now() / 1000) - 60;
  localStorage.setItem(k, [h, enc(pay), s].join('.'));
  console.log('exp now:', new Date(pay.exp * 1000).toString());
})();
```

Después, recarga la página o cambia de pestaña: la caché `agroerp-offline` debe quedar vacía (DevTools › Almacenamiento
› IndexedDB) y no debe haber peticiones a la API. Sin `offlineGraceMs` la sesión vence al instante; con la gracia
configurada solo vence cuando pasa la ventana. La `exp` reescrita queda inválida para el servidor: vuelve a iniciar
sesión para seguir usando la app.

### 5. Entorno de build (⚠️ riesgo abierto)

* La app lee sus URLs de `src/environments/environment.ts` (alias `@env/*` en `tsconfig.app.json`). Ese archivo **no está en git** (`.gitignore` excluye `projects/**/src/environments/environment.ts`): cada clon y el servidor tienen el suyo, y el repo no confirma su contenido. CI genera uno de marcador con `https://example.invalid` antes de compilar (`.github/workflows/ci.yml`, paso "Generate agro-erp environment file"); para compilar en local, ver [`docs/HANDOFF.md`](docs/HANDOFF.md). No existe `environment.production.ts` y `angular.json` no declara `fileReplacements` para `agro-erp`, así que `--configuration=production` compila el `environment.ts` que haya en esa copia.
* Producción compila con el `environment.ts` del servidor. El sitio publicado apunta a `n8n.hosting3m.com` y `upload.hosting3m.com`, sin direcciones locales (leído en sus archivos el 2026-12-29).

---

## 🔐 Tenant y gateway Meta-CRUD (verificado contra el código)

La app no exporta API pública (no es una librería). Esta sección documenta cómo se determina el tenant y qué valida el cliente antes y después de llamar al gateway `v6/CRUD`. Cada punto apunta al archivo que lo implementa; si cambia el código, cambia esta sección.

### Rutas y guardas

| Ruta | Guarda | Quién entra |
|---|---|---|
| `/login` | — | Pública |
| `/unlock` | `unlockRouteGuard` | Pide el PIN cuando la sesión venció y la empresa usa la ventana sin conexión |
| `/seguridad/pin`, `/seguridad/preparar` | `pinSetupRouteGuard` | Crear el PIN y preparar los datos sin señal; solo empresas con la ventana encendida |
| `/pendientes` | sesión (`offlineSessionGuard`) | Registros de palma capturados sin señal, por enviar |
| `/ganaderia/*` (`dashboard`, `inventario`, `pesajes`, `palpaciones`) | `offlineSessionGuard`, `livestockDomainGuard` | Empresa de dominio ganadero; `palpaciones` solo lee con rol ADMIN o EDITOR ([livestock.routes.ts](./src/app/features/livestock/livestock.routes.ts), [livestock-domain.guard.ts](./src/app/shared/guards/livestock-domain.guard.ts)) |
| `/agricultura/*` | `offlineSessionGuard`; guardas por pantalla (`palmDomainGuard`, `palmAdminGuard`, `palmExpenseGuard`, `palmSalesGuard`) | Empresa de dominio palma ([agriculture.routes.ts](./src/app/features/agriculture/agriculture.routes.ts)) |
| `/admin/tenants`, `/admin/personal`, `/admin/razas`, `/admin/etapas-vida`, `/admin/precios-referencia`, `/admin/autorizaciones` | `notInGraceGuard`, `roleGuard(['ADMIN'])` (de `core-auth`) | ADMIN con sesión vigente; las cuatro últimas además `livestockDomainGuard` ([admin.routes.ts](./src/app/features/admin/admin.routes.ts)) |
| `/admin/tenants/:tenantId/production-units` y `.../:uppId/lots` | `notInGraceGuard`, `roleGuard(['ADMIN'])`, `activeTenantRouteGuard`, `livestockDomainGuard` | ADMIN, y solo si `:tenantId` es la empresa activa ([active-tenant-route.guard.ts](./src/app/features/admin/guards/active-tenant-route.guard.ts)) |
| `/cumplimiento/upp`, `/cumplimiento/upp/:id` | `livestockDomainGuard` | Solo lectura ([compliance.routes.ts](./src/app/features/compliance/compliance.routes.ts)) |

Las guardas son solo UX. El aislamiento real lo hace `id_company` en el gateway (comentario explícito en [admin.routes.ts](./src/app/features/admin/admin.routes.ts) y [livestock-domain.guard.ts](./src/app/shared/guards/livestock-domain.guard.ts)).

### Cómo se determina el tenant

```mermaid
sequenceDiagram
    participant U as Usuario
    participant L as LoginComponent
    participant A as jwt-service (vía n8n, apiUrl_token)
    participant T as TenantService (core-auth)
    participant I as tenantInterceptor (core-auth)
    participant G as Gateway crud/v6

    U->>L: usuario, contraseña (y empresa si hay varias)
    L->>A: POST login (system_id)
    A-->>L: token + lista companies (+ company activa)
    L->>T: setAvailableTenants / setActiveTenant (localStorage)
    L->>I: cada petición HTTP
    I->>G: header X-Tenant-ID y x-tenant-id = id_company activo
    G-->>U: filas filtradas por id_company (según el gateway)
```

1. **Origen:** la lista de empresas y la empresa activa vienen de la respuesta de login ([login.component.ts](./src/app/features/admin/components/login/login.component.ts), `res.data.companies` y `res.data.company`). Si hay varias y no hay una activa, se toma la primera; con `select_company` el usuario elige.
2. **Estado cliente:** `TenantService` guarda la lista en `user_tenants` y la activa en `active_tenant_context` (localStorage). `activeTenantId()` es el único id que usa la app ([tenant.service.ts](../core-auth/src/lib/services/tenant.service.ts)). El selector de empresa cambia la activa sin volver a pedir el token ([tenant-selector.component.ts](./src/app/shared/components/tenant-selector/tenant-selector.component.ts)).
3. **Envío:** `tenantInterceptor` añade `X-Tenant-ID` y `x-tenant-id` solo a las peticiones cuyo origen coincide exactamente con `apiUrl_crud`, `apiUrl_token`, `apiUrl_ai` o `apiUrl_upload` mientras haya empresa activa, incluidas las de `upload-file` y `ui-chat` ([tenant.interceptor.ts](../core-auth/src/lib/interceptors/tenant.interceptor.ts)). El `Authorization` lo añade `authInterceptor` con la misma regla de origen ([auth.interceptor.ts](../core-auth/src/lib/auth/auth.interceptor.ts)).
4. **Gateway:** el tenant de una petición es el header, no el cuerpo. [v6-crud.json](../../../workflows/06-dynamic-crud-engine/v6/v6-crud.json) (nodo `Build Query`, código minificado) lee `x-tenant-id`, agrega el filtro `id_company`/`tenant_id` solo a modelos cuyo `allowed_fields` lo incluye, y lanza error si falta el header en `update`/`insert` de esos modelos. Según el mismo código, `getone`/`delete` filtran solo si el header llega. Antes de eso, `Get Membresia` busca una membresía activa en la empresa del header: sin `x-tenant-id` no la encuentra y la petición se rechaza (leído en el export de producción del 2026-12-29).

### Qué valida el cliente frente al gateway

| Validación | Dónde | Comportamiento |
|---|---|---|
| Empresa activa presente antes de cada llamada de palma y ventas | [agri-api.service.ts](./src/app/features/agriculture/services/agri-api.service.ts) (`requireTenant`), [sale.service.ts](./src/app/core/services/sale.service.ts) (`requireTenant`) | Sin empresa válida lanza `AgriTenantContextError` / `SaleTenantContextError`; no hay llamada |
| Filas re-filtradas por empresa | `agri-api.service.ts` (`raw.filter(r => toInt(r['id_company']) === tenant)`), `sale.service.ts` (`Number(row.tenant_id) === tenantId`), `admin.service.ts` (`loadMembers`) | Una fila de otra empresa se descarta, aunque el gateway la haya devuelto |
| Lectura por id antes de editar | `agri-api.service.ts` (`getOwned`), `sale.service.ts` (`getOwnedReferencePrice`) | `getone` y comparación de `id_company`/`tenant_id`; si no coincide, error. El id de la ruta o de la UI no se confía |
| Respuesta descartada si la empresa cambió | `admin.service.ts` (`loadMembers`) | Una respuesta de otra empresa activa no se aplica |
| Empresa activa en el cliente con `CattleApiService` | [cattle-api.service.ts](./src/app/core/services/cattle-api.service.ts) | `getAllLivestock`, `getCattleLotHistory`, `getExpenses` y `getCattleEventLog` no llaman sin empresa. `createLivestock`, `createExpense`, `createHealthLog`, `createWeightLog`, `updateLivestock` y `procesarSalidaGanado` lanzan `Sesión inválida: No hay un rancho activo.` sin llamar al servidor si no hay empresa activa (#1040); es solo una comprobación de cliente, la barrera real sigue siendo el gateway |
| `error: true` con HTTP 200 | `agri-api.service.ts` (`post`), `cattle-api.service.ts`, `sale.service.ts` | Se lanza como error; nunca se toma como "cero resultados" |
| Colección vacía `data: [{}]` | `gateway-empty-row.util.ts` (`stripPhantomRows`, `isPhantomRow`) | Se elimina antes de contar o renderizar |
| Numéricos como texto | `agri.util.ts` (`toInt`, `toNumber`), `sale-income.util.ts` (`parseOptionalNumber`) | Se parsean explícitamente |
| `call_sp` con éxito | `agri.util.ts` (`interpretSpResponse`, `interpretStatusSpResponse`) | Éxito solo con `error:false` y `data.success:true` (o `status` según el procedimiento) |
| Listado posiblemente truncado | `agri.util.ts` (`isPossiblyTruncated`) | Exactamente 1500 o 2000 filas se marcan como posible corte |
| Mutación sin tenant | Gateway | Sin `x-tenant-id` el gateway rechaza `update`/`insert` de modelos con tenant (ver arriba) |

La validación del cliente es una defensa en profundidad: el filtro de la base y del gateway es el que cuenta. Ver también las reglas de aislamiento de [CLAUDE.md](./CLAUDE.md): `n8n_user` es superusuario y no hay RLS, así que el aislamiento depende de cada capa de aplicación.

### Riesgos abiertos de tenant (RISK)

* **RISK — `tenantInterceptor` no es fail-closed.** Si no hay empresa activa, deja pasar la petición sin el header en lugar de detenerla. La protección depende de que el gateway rechace la petición. Esto contradice la guardia de fail-closed de `core-auth` (ver [CLAUDE.md](../core-auth/CLAUDE.md)); el cambio, si se decide, vive en `core-auth`, no en esta app.
* **Escrituras de ganado:** `cattle-api.service.ts` comprueba que haya una empresa activa antes de enviar (#1040). Es una comprobación de cliente; la barrera real sigue siendo el gateway.
* **RISK — empresa activa en `localStorage`.** Cualquiera con acceso al navegador puede editar `active_tenant_context`. El gateway debe validar la membresía en cada petición. Verificado en `v6-crud.json`: la única rama de `If` que no pasa por `Verify Token` es el listado público de `companys` (`model_name` `companys` con `operation` `getall`, #1064), que se salta el token y la membresía y va directo a `Get Model Config`. `Build Query` (`PUBLIC_COMPANYS_COLUMNS`, [`v6-crud.json`](../../../workflows/06-dynamic-crud-engine/v6/v6-crud.json), línea 463) la limita a devolver solo `id_company` y `company_name`; `Extract Auth Context` (línea 273) la describe como el selector de empresa del login, y un comentario de `Build Query` dice que ya no queda consumidor. El resto pasa por `IsValid` → `Get Membresia` → `Existe Membresia`, y sin fila de membresía responde `Respond Tenant Forbidden`.
* **RISK — build de producción con URLs de desarrollo** (ver "Entorno de build").

### Fechas y zona horaria

"Hoy" es siempre el día de Ciudad de México, nunca el UTC. Qué función usar, qué pantallas lo aplican, cómo comprobarlo en
producción y qué hacer con un registro mal fechado: [`docs/FECHAS_Y_ZONA_HORARIA.md`](docs/FECHAS_Y_ZONA_HORARIA.md).

### Operación

Publicar, aplicar una migración, importar un workflow, comprobar, regresar una versión y atender incidentes, paso a paso:
[`docs/OPERACION.md`](docs/OPERACION.md).

### Reglas de negocio

Qué permite el sistema, por qué y qué falta decidir: [`docs/REGLAS-DE-NEGOCIO.md`](docs/REGLAS-DE-NEGOCIO.md).

### Manual para la gente del rancho

Altas, pesos, vacunas, partos, ventas, gastos y uso del asistente, sin tecnicismos:
[`docs/MANUAL_USUARIO.md`](docs/MANUAL_USUARIO.md). Actualízalo cuando cambie una pantalla o una regla del agente. Cubre ganadería; el de palma es [`docs/MANUAL_USUARIO_PALMA.md`](docs/MANUAL_USUARIO_PALMA.md).

### Limitaciones

* **Impuestos:** la app no calcula IVA ni ISH. Los importes de una factura se leen del XML con `cfdi-service`, y los de venta (`agri_sales`, `sp_agri_sales_balance`) llegan de la base. No recalcular nada desde el cliente.
* PostgreSQL de producción: 15.20 (leído por el dueño el 2026-12-29).

---

## 📋 Roadmap del Proyecto (Hito Q3 2026)

* [x] **Refactoring Estructural (Fase 1):** Migración a `agro-erp` y aislamiento Multi-Negocio.
* [x] **Adaptación del Backend (Fase 2):** Tablas JSONB y despliegue del modelo `PalmTelemetry` en Meta-CRUD.
* [x] **Frontend Multi-Dominio (Fase 3):** Implementación de menús reactivos y Context Switcher.
* [x] **Registro Normativo SENASICA-SINIIGA:** UPP/PSG multi-tenant, propiedad por fierro, dictámenes de hato libre (v1.9.0).
* [x] **Motor de Movimientos SENASICA-REEMO:** reglas de movimiento confirmadas, bitácora de traslados, cadena documental de cumplimiento (v1.10.0).
* [x] **Endurecimiento de Almacenamiento de Archivos:** autenticación JWT/secreto interno en `upload-file` (v1.10.0).
* [x] **Catálogos Globales de Parametrización:** razas y etapas de vida, validados con el cliente (v1.11.0).
* [x] **Subsistema de Autorización Asíncrona:** mortandad y venta vía Agente IA requieren aprobación humana diferida, con notificación por correo y expiración diaria automática (v1.11.0).
* [x] **Palma, fase 1 — estructura de plantación activa (migración 080, LOCAL):** plantaciones, lotes, filas y conteos con historia, aislados por empresa.
* [x] **Palma, fase 1 — frontend (LOCAL, probado a mano):** contexto y selector de plantación, pantallas de plantaciones/lotes/filas/conteos, tablero de Palma.
* [x] **Palma, fase 2a — gastos agrícolas (migraciones 081):** ruta `/agricultura/gastos` y pantalla con balance, gastos registrados y categorías en el código actual.
* [x] **Palma, fase 2b — herramientas de chat (migraciones 082–083):** rechazo del dominio PALM en herramientas ganaderas y wrappers de estructura, conteos y gastos para Chat Web/WhatsApp; v1.20.0 según el changelog.
* [x] **Reproducción, backend SQL (084–088 y 090 aplicadas):** consultas de edad/nacimientos, empadre, palpaciones, partos históricos y vínculo de servicios presentes en SQL versionado; 089 sigue opcional y pendiente.
* [ ] **Reproducción, integración MCP (fase 5):** desplegada en `main`; el kit completo de QA y el paso 6b siguen pendientes (ver `docs/REPRO_PRODUCTION_RUNBOOK.md`).
* [ ] **CFDI de gastos ganaderos (migraciones 091–093):** desplegado en producción; las pruebas en vivo pendientes se detallan en `CHANGELOG.md`.
* [ ] **Palma, fases futuras:** pagos de personal (sin nómina formal); inventario de activos e insumos; cosecha de RFF; telemetría por lote; alcance por usuario/plantación (`user_scope`); herramientas de chat para cosecha.
* [ ] **Motor Financiero (Fase 4):** Integración transversal del OPEX para calcular costo por kilo de biomasa vs. costo por litro de agroquímico.
* [ ] **Dashboards Consolidados (Fase 5):** Estabilización final y pruebas E2E.
* [ ] **Enforcement activo de reglas de movimiento:** pendiente de una sola confirmación del cliente (`requires_destination_ack`) para activar el bloqueo automático de movimientos no permitidos.
* [ ] **Digitalización de expediente documental:** `compliance_documents` sigue en 0 archivos cargados — estructura y seguridad listas, sin datos reales aún.
* [x] **Confirmación de edad de madurez reproductiva para `BECERRO_TORETE`:** confirmada con el cliente (16 meses) el 2026-09-15.
* [x] **Herramienta de alta de nacimiento por Agente IA (`register_birth_event`):** validada en producción por Chat Web y WhatsApp, evento rutinario sin confirmación previa (v1.11.0).
* [ ] **Resolución de nombre de UPP en texto libre:** el Agente IA no distingue una UPP específica por nombre cuando un tenant tiene varias unidades de producción reales — solo reconoce el tenant completo.
* [x] **Reporte de mortandad/venta para animales sin identificador físico:** resuelto en v1.12.0 vía la herramienta MCP `find_calf_by_dam` y la propagación de `livestock_id` en toda la cadena de autorización asíncrona.
* [ ] **Garantía arquitectónica de `tenant_id` en tools MCP:** hoy la inyección correcta del tenant en llamadas a herramientas del Agente IA depende solo del refuerzo de prompt, no de un mecanismo verificable a nivel de arquitectura (hallazgo v1.12.0). Diagnóstico completo confirmado el 2026-09-27 sobre las 15 tools reales de entonces: todas reciben `tenant_id`/`user_email` vía `$fromAI()`, controlados por el LLM — el único freno real es el `auth_check` SQL (valida que la pareja tenant/email exista y esté activa, pero no que sea la resuelta para esta sesión específica). Solución diseñada y lista para implementar: resolver `tenant_id`/`user_email` server-side por `session_id` (tabla `agent_active_sessions`, TTL 30 min, escrita solo por el backend — nunca por el LLM), sacando esos dos parámetros del control del modelo en todas las tools, hoy 23 (las 15 originales + las 8 de v1.16.0). Implementación diferida — se hará en fases (piloto con Web Chat + `count_livestock`, luego el resto de tools de lectura, luego escritura rutinaria, luego las de baja irreversible, luego WhatsApp) en una sesión dedicada, no junto con trabajo de otro tipo.
- [x] **Corrección de sanitización de identificadores dictados por voz:** pérdida de dígitos en folios/aretes transcritos por Whisper, corregida moviendo la limpieza a código determinista antes del Agente IA (v1.13.0).
- [x] **Vista de auditoría de eventos de ganado:** `vw_cattle_event_log` (peso, salud, nacimiento) expuesta en una nueva pestaña de solo lectura en `main-dashboard` (v1.13.0).
- [x] **Vacunación estructurada del Agente IA:** `log_vaccination_event` correctamente enrutada en ambos canales, con Zero-Hallucination reforzado (v1.14.0).
- [x] **Bug de `event_date` en `log_supplement_event`/`log_palpation_event`:** corregido — usan `CURRENT_TIMESTAMP` en vez de `CURRENT_DATE`, mismo fix ya aplicado en `log_vaccination_event` (v1.14.0, 2026-09-27).
- [x] **Visibilidad completa de herramientas MCP para el Agente IA:** `count_livestock`, `register_livestock_purchase`, `log_supplement_event` y `log_palpation_event` agregadas al diccionario de ambos System Prompts, verificado por Web Chat y WhatsApp (v1.14.1, 2026-09-27).
- [x] **Consistencia dashboard vs. Agente IA en conteo de "activos":** resuelto — `herd-status.util.ts` alineado con el criterio de `count_livestock` (excluye solo `VENDIDO`/`FINALIZADO`/`BAJA_DEPURACION_DATOS`, ya no `BAJA_MORTANDAD`). Verificado en LOCAL y producción: dashboard y Agente IA coinciden para el mismo tenant. Confirmado además que ningún tenant en producción tiene animales reales en `FINALIZADO` o `BAJA_DEPURACION_DATOS` — el cambio de criterio no alteró ningún conteo existente (v1.14.1, 2026-09-27). Desde el 2026-12-24 el criterio común excluye también `BAJA_MORTANDAD` (`HERD_COUNT_RUNBOOK.md`).
- [x] **Módulo de Reproducción en el dashboard:** pestaña y tablero dedicados para el modelo de negocio `REPRODUCCION` (v1.15.0, 2026-09-28).
- [x] **Cattle Event Log con cobertura de las 15 tools MCP:** compras, destetes y solicitudes de baja/venta visibles en la bitácora (v1.15.0, 2026-09-28).
- [x] **Asignar `REPRODUCCION` desde la UI** (en producción desde el 2026-12-18). Antes, el formulario de alta/edición de ganado solo ofrecía Cría y Engorda.
- [x] **Gestión avanzada de hato vía Agente IA (8 tools nuevas):** traslado intra-UPP, reproducción, desparasitación, castración, cambio de identificador, listado/resolución de solicitudes pendientes y anulación de eventos — probadas de punta a punta en producción por chat real (v1.16.0, 2026-10-03/04).
- [x] **Tres bugs reales corregidos en `register_livestock_purchase`:** inferencia de UPP desde el lote, bug de tipos `number`/`null` en `current_weight_kg` (y el peso inventado por el Agente IA que ese bug disfrazaba), y validación de identificador duplicado (v1.16.0, 2026-10-04).
- [ ] **Anulación de eventos sin reversión de estado:** `void_event` no revierte efectos secundarios sobre `cattle_livestock` (ej. categoría tras anular una castración) — decisión de producto pendiente sobre si corregirlo.
- [ ] **Consulta de historial de eventos por animal:** no existe una tool MCP de lectura para reproducción/desparasitación/castración — las 8 tools nuevas de v1.16.0 son solo de escritura.
- [x] **Hotfix de seguridad de Usuarios y Accesos (migración 073):** secuestro de cuentas entre empresas cerrado, Personal UPP vía procedimientos con alcance por membresía, desactivar en vez de eliminar, bitácora `access_audit_log` (v1.16.1; fecha de liberación al desplegarse).
- [ ] **Usuarios y Accesos, fases 1–2 (migración 075+):** administrador de plataforma (`platform_admins`), alcance por UPP/lote (`user_scope`) y `fn_user_can_access`; además "Mi perfil" para que cualquier miembro cambie su propia contraseña.
- [ ] **Usuarios y Accesos, fase 3:** aplicar rol y alcance en el Agente IA (WhatsApp/Chat Web), las tools MCP y los procedimientos existentes — hoy "Solo lectura" solo aplica en el panel web.
- [x] **Órdenes de venta (migración 074):** una orden por venta, por lote o por aretes, a través de varias UPP y empresas; aprobación por guía/orden y un correo por orden y empresa (v1.17.0, 2026-10-16).
- [ ] **Correo del solicitante en tools MCP desde la sesión, no desde el modelo:** parte de la garantía arquitectónica de `tenant_id`/`user_email` (ver punto de arriba).

---

## 📶 Uso sin conexión

### 📶 Inventario sin conexión (Refs #1087, fase 1b-iii-a)

`CattleDataService` sirve el inventario desde la caché local cuando no hay red (solo ganado; nunca dinero):

- Sesión vigente + **fallo de red** (status 0 / sin conexión): muestra la última copia guardada y un aviso
  "Mostrando datos guardados el …". Errores del gateway o HTTP >= 400 **no** usan la caché.
- Sesión en **gracia** (token vencido dentro de `offlineGraceMs`): no se hace ninguna petición; solo se lee la copia.
  Sin copia, se muestra un error claro. `offlineGraceGuard` bloquea toda petición a la API en gracia para no cerrar la sesión.
- La copia **no incluye `metadata`** (puede contener precios y notas) y se descarta completa si alguna fila no es de la
  empresa activa. Al cerrar sesión se borra la caché de lectura. **Al vencer el token** (pasado `exp` más la gracia,
  o 0 sin gracia) también se borra, en producción y sin HTTP: ver "Borrado al vencer el token" abajo.
- **Limitación conocida:** en gracia el resto de las pantallas que consultan el gateway (p. ej. lotes y UPP) muestran un
  error de red. En ganadería los formularios no guardan sin conexión; en palma, conteos y gastos sí (abajo).
- **PIN de desbloqueo (encendido solo en las empresas de pruebas, 3 y 10):** 8 h de sesión y 16 h más con PIN. Se enciende por empresa en
  `OFFLINE_GRACE_ENABLED_COMPANIES` (`core/config/offline-grace.config.ts`), por decisión del dueño. Donde está apagado no hay aviso de PIN, `/seguridad/pin` redirige a inicio, `createPin` no escribe nada y no se abre la
  base `agroerp-pin`. En gracia se pide un PIN de 6 dígitos para abrir la copia; el PIN protege la interfaz, no la caché
  (que no está cifrada). Detalle, lista completa de lo que cambia con la gracia activa y modelo de amenazas en `CLAUDE.md`,
  sección "PIN de desbloqueo en gracia". Las pantallas de admin no están disponibles en gracia.
- **Con la sesión vencida y señal** se va directo al inicio de sesión (que ofrece el PIN por si la señal no sirve); sin señal, al PIN.
  Cerrar sesión sin señal pide confirmación, porque borra la copia y el PIN. Si el reloj del dispositivo se atrasa, la copia se cierra.

### 🌴 Copia de palma y «Preparar para salir sin señal» (Refs #1087, fase 3)

- `/seguridad/preparar` (menú lateral, solo donde la ventana sin conexión está encendida y con sesión vigente): renovar la sesión, crear el PIN,
  descargar los datos y comprobar que la app abre sin señal.
- En palma guarda plantaciones, resúmenes, lotes y filas (`PalmCopyService`, dataset `palm`). **Solo se descarga con ese botón**; el inventario
  ganadero además se actualiza cada vez que se consulta con señal. Sin notas, arrendadores, coordenadas ni dinero.
- `AgriApiService` usa la copia **solo ante un fallo de red**. Las pantallas muestran la fecha de la copia y quedan de solo lectura,
  salvo la captura de conteos y gastos (abajo). También trae las categorías y unidades de gasto, sin montos, para los roles que capturan.
- Reportes de gastos, ventas, historial de conteos y edición siguen necesitando conexión.

### 📋 Conteos y gastos de palma sin señal (solo empresas de pruebas, migración 130)

`features/offline-capture/` guarda en el dispositivo los conteos de fila y los gastos de palma. En `/pendientes` el usuario los revisa, corrige, envía o borra; nada se
envía solo.

- **Interruptor:** `OFFLINE_CAPTURE_ENABLED_COMPANIES` (hoy `[3, 10]`). Donde está apagado, las pantallas funcionan como antes. Agregar empresas es decisión del dueño.
- **Una sola vez:** cada registro lleva un id y siempre los mismos datos. Con señal también pasa por aquí, así que una respuesta perdida no duplica.
- **El servidor pregunta** si la fecha tiene más de 30 días, si hay un gasto igual o si la fila cambió desde que se contó. Un rechazo se queda en la lista con su motivo.
- **Base propia `agroerp-capture-outbox`**, por usuario y empresa. No se borra al cerrar sesión. Sin cifrar: incluye los montos que el usuario aún no envía.
- ⚠️ **Necesita** la base y el gateway de [`130_RUNBOOK.md`](database/migrations/130_RUNBOOK.md): sin ellos, en esas empresas no se registran conteos ni gastos.

### 🐄 Ganado sin señal (migración 131)

Pesajes, sanidad, partos y gastos de ganado usan la misma cola y la misma pantalla `/pendientes`. Un parto se envía como parto, nunca como evento de sanidad.

- **Interruptor propio:** `OFFLINE_LIVESTOCK_CAPTURE_ENABLED_COMPANIES` (hoy `[3]`). La empresa también debe estar en `OFFLINE_CAPTURE_ENABLED_COMPANIES`.
- **El servidor pregunta** si la fecha tiene más de 30 días, si hay un registro igual o si el animal ya salió del hato.
- **Pesaje atrasado:** queda en el historial y no reemplaza un peso más reciente. Vale para todos los canales.
- ⚠️ **Necesita** la base de [`131_RUNBOOK.md`](database/migrations/131_RUNBOOK.md); n8n no cambia.

### 💬 Chat sin conexión (solo empresas de pruebas)

`features/offline-chat/` guarda en el dispositivo los mensajes de texto del chat escritos sin red; el usuario los revisa y los envía
uno por uno. `OfflineChatService` extiende `AiService` de `ui-chat`, que empieza otra conversación al cambiar de empresa o cerrar sesión.

- **Interruptor:** `OFFLINE_CHAT_ENABLED_COMPANIES` en `offline-chat.config.ts`. `[]` = apagado para todas, una lista de
  `id_company` (hoy `[3, 10]`, las empresas de pruebas), o `'ALL'`. Agregar empresas es decisión del dueño. Apagarlo no borra lo guardado.
- **Estados:** *Pendiente* (seguro que no llegó), *Enviando* y *Sin confirmar* (pudo registrarse).
- **Repetidos (fase 2, migración 129):** cada mensaje lleva un id y el servidor lo procesa una sola vez. Si se perdió la respuesta, "Reintentar"
  usa el mismo id y no duplica. Si el asistente falló a medias, solo se reenvía, como mensaje nuevo, cuando el usuario lo confirma.
- **Fecha (fase 2):** se manda hace cuánto se escribió; el servidor calcula el día y se lo dice al asistente.
- ⚠️ La pantalla de la fase 2 **necesita** la base y n8n de [`129_RUNBOOK.md`](database/migrations/129_RUNBOOK.md): sin ellos, "Reintentar" puede duplicar.
- **Antes de enviar** se pide un archivo pequeño del propio sitio para saber si hay conexión de verdad (`ConnectionProbeService`).
- **Límites:** no guarda adjuntos, y los mensajes con adjunto no llevan id; con la sesión vencida se necesita internet para volver a entrar.

## 💾 Almacén de lectura offline (Refs #1087, fase 1b-ii) — inventario y palma

`OfflineStoreService` (`src/app/core/services/offline-store.service.ts`) es la caché de **solo lectura**
sobre IndexedDB (librería `idb`, base `agroerp-offline`, un object store). **Lo usan `PalmCopyService` (palma) y
`CattleDataService` (inventario, ver arriba)**. Las escrituras pendientes van en bases aparte (chat y captura). Se borra al cerrar sesión (`wipeAll()`) y
al vencer el token (ver abajo).

- **API (promesas):** `put(dataset, data, expectedScope): Promise<boolean>`, `get(dataset): Promise<{ data, savedAt } | null>`,
  `wipeScope(scope)` y `wipeAll()`. `get` lee `AuthService.getSessionScope()` en cada llamada. `put` recibe el scope
  con el que se pidieron los datos (quien llama lo captura **al iniciar** el fetch) y resuelve `false`, sin escribir
  en ninguna partición, salvo que sea válido, igual al scope actual al llamar y todavía igual tras abrir IndexedDB,
  justo antes de escribir. Sin scope (nulo, malformado o ambiguo) no leen ni escriben (`false` / `null`).
- **Compuerta de sesión:** con `getSessionState() === 'expired'` `get` devuelve `null` y `put` `false`
  (`'valid'` y `'grace'` se permiten); `get` lo revisa también después de la lectura asíncrona.
- **Partición obligatoria:** llave `${user}|${id_company}|${dataset}` (el usuario va codificado con
  `encodeURIComponent` para que un `|` no pueda mezclar particiones). Cada entrada guarda además su scope,
  dataset, `savedAt` (ISO UTC) y `schemaVersion`; `get()` los verifica contra el scope **actual** (también
  después de la lectura asíncrona) y devuelve `null` si no coinciden.
- **Allowlist cerrada:** `'livestock' | 'catalogs' | 'palm'` (tipo y validación en tiempo de ejecución). Cualquier otro
  nombre se rechaza. **No se cachean datasets de dinero** (gastos, ventas, ingresos), nunca.
- **Resiliencia:** IndexedDB no disponible, cuota, bloqueo o datos corruptos no lanzan excepciones; los logs solo
  llevan el nombre del error, nunca datos, scope ni tokens.
- Texto plano en IndexedDB (decisión del dueño); no hay cifrado.
- Pruebas: `fake-indexeddb` (devDependency) en `offline-store.service.spec.ts`.

---

## 📦 Authors

**Francisco Jesus Pérez Pimienta**
*Senior Systems Architect & Project Lead*
Hosting3M Automation Suite
