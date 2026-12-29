# n8n Enterprise Automation Suite 🚀

### Self-Hosted Architecture: Orquestación de IA & Microservicios Soberanos

> **Arquitecto:** Francisco Jesus Pérez Pimienta (Senior Systems Engineer | PMP | Full Stack)
> **Core Stack:** n8n (VPS baseline), Docker, PostgreSQL (pgvector + JSONB), Node.js (Upload Service), OpenAI, Angular 21 (Signals).
> **Infraestructura:** CloudFree VPS (Hardened Linux) + Private Media CDN (autenticado, ver módulo 15).

---

## 🎯 Objetivo del Proyecto

Suite de automatización empresarial de **grado industrial** diseñada bajo la filosofía de **"Soberanía de Datos"**. Esta arquitectura transforma la automatización convencional en un **Hub de Servicios Inteligente** que ahora integra la formalización legal, comercial, y la captación directa de clientes.

1. **Soberanía Total:** Despliegue 100% Self-Hosted.
2. **Calidad Enterprise:** Uso de modelos comerciales robustos.
3. **Formalización Digital:** Generación de documentos PDF profesionales (`ui-pdf-export`) directamente desde el cliente.
4. **Seguridad Corporativa:** Gestión de identidad RBAC Multi-Tenant, Context Switcher centralizado y validación RS256.
5. **Interfaz Pública:** Sitio del hotel con reserva en línea conectada a n8n (encendida desde el 2026-12-26); el chat está oculto y las reseñas, apagadas.

> 📚 Mapa de toda la documentación: [`docs/README.md`](docs/README.md).

---

## 🏗 Arquitectura e Infraestructura (IaC)

El ecosistema opera en un entorno de alta densidad, maximizando los recursos del VPS mediante una arquitectura de microservicios:

| Servicio | Tecnología | Función Crítica |
| --- | --- | --- |
| **Orquestador** | n8n (VPS baseline) | Motor lógico central y procesamiento de Webhooks. |
| **Media Server** | Node.js / Express | Servicio privado de almacenamiento persistente. |
| **Capa de Datos** | PostgreSQL + pgvector | Almacenamiento Relacional + Vectorial (RAG). |
| **Auth Gateway** | Node.js / JWT (`jwt-service`) | Gestión de Sesiones Multi-Tenant e Identidad (RBAC). Mismo secreto compartido que protege el Media Server. |
| **CFDI Service** | Node.js (`cfdi-service`) | Lectura de XML CFDI 4.0, consulta de estatus en el SAT y guardado del XML original. Solo en la red interna de Docker. |
| **FEA Signer** | .NET 10 (`fea-signer-service`) | Propuesta pausada (no en operación): firma PAdES de PDF con el certificado montado en el contenedor. Solo en la red interna de Docker. |
| **Frontends** | Angular 21 (Signals) | Cuatro aplicaciones activas (tres SPAs más el sitio público estático `hosting3m-site`), una aplicación histórica fuera de producción y cuatro librerías compartidas dentro del workspace Angular. |

---

## 📦 Catálogo de módulos y proyectos (documentación auditada al 2026-12-29)

El changelog raíz registra los cambios de suite por fecha desde 2026-08-14; no existe una
versión SemVer global vigente. Cada módulo conserva su versión independiente. La última
entrada registrada en el changelog raíz es 2026-12-29.

### Proyectos Angular del workspace

El workspace contiene **9 proyectos Angular** (registrados en `hosting3m-workspace/angular.json`):
cinco aplicaciones y cuatro librerías compartidas. PistaHielo está registrado históricamente en el workspace, pero está fuera de
producción y no forma parte del ciclo activo.

| Tipo | Proyecto | Estado | Función |
|---|---|---|---|
| SPA principal | `agro-erp` | Activo — v1.20.0 | ERP agropecuario y agrícola; ver [README del producto](hosting3m-workspace/projects/agro-erp/README.md). |
| SPA principal | `hotel-erp` | Activo — v0.12.0 más lo publicado en diciembre, aún sin número | Operación administrativa del hotel; ver [README](hosting3m-workspace/projects/hotel-erp/README.md). |
| SPA pública | `hotel-website` | Activo, con reserva en línea; chat oculto y reseñas deshabilitadas en el código | Sitio público del hotel; ver [README](hosting3m-workspace/projects/hotel-website/README.md). |
| Sitio público estático | `hosting3m-site` | Activo | Sitio público de Hosting3M (reemplaza al export de Sitejet); despliegue por rama de artefacto construida en CI; ver [README](hosting3m-workspace/projects/hosting3m-site/README.md). |
| SPA histórica | `pista-hielo` | **Legacy / fuera de producción** | Aplicación histórica; ver [README](hosting3m-workspace/projects/pista-hielo/README.md). |
| Librería compartida | `core-auth` | Activa | Autenticación, guards e identidad/contexto de empresa. |
| Librería compartida | `ui-chat` | Activa | Widget conversacional Angular conectado a webhooks configurados por la aplicación host. |
| Librería compartida | `ui-pdf-export` | Activa | Generación client-side de documentos PDF. |
| Librería compartida | `ui-rfid-scanner` | Activa | Lectura del lector de chips FDX-B (V8-BT2) en el navegador vía Web Serial (USB o Bluetooth). La usa `agro-erp` y se conecta a `ui-chat` mediante `CHAT_SCANNER_TOKEN`; ver [README](hosting3m-workspace/projects/ui-rfid-scanner/README.md). |

El catálogo de módulos de automatización incluye además workflows y servicios que no son
proyectos Angular; sus números no representan versiones de las aplicaciones.

### Arquitectura y límites de confianza

```mermaid
graph LR
    Agro["Agro ERP"]
    Dashboard["Hotel ERP (hotel-erp)"]
    Website["Hotel website"]
    Legacy["PistaHielo\nlegacy; fuera de producción"]
    CoreAuth["core-auth"]
    Chat["ui-chat"]
    PDF["ui-pdf-export"]
    RFID["ui-rfid-scanner\nWeb Serial"]
    V6["n8n Meta-CRUD v6\nAgro ERP y Personal del hotel"]
    V5["n8n Meta-CRUD v5\nhotel-erp"]
    Booking["Public Booking Engine v4\nsin sesión"]
    Auth["Auth Gateway\nJWT / tenant context"]
    Media["Media Server\nJWT or internal auth"]
    UploadHost["Host app with an implemented upload flow"]
    DB[("PostgreSQL")]

    Agro --> CoreAuth
    Agro --> Chat
    Agro --> RFID
    Chat -. "CHAT_SCANNER_TOKEN (host provides it)" .-> RFID
    Dashboard --> CoreAuth
    Dashboard --> Chat
    Dashboard --> PDF
    Website --> Chat
    Agro --> Auth
    Dashboard --> Auth
    Agro --> V6
    Dashboard --> V5
    Dashboard -. "solo Personal" .-> V6
    Website --> Booking
    UploadHost --> Media
    CoreAuth -. "JWT interceptor for configured upload URL" .-> Media
    Legacy -. historical only .-> Chat
    V6 --> DB
    V5 --> DB
    Booking --> DB
```

Los gateways Meta-CRUD son componentes distintos y se documentan según los proyectos que
los utilizan. La integración con el Media Server se configura en la aplicación host mediante
las librerías compartidas.

La suite se compone de módulos interconectados que operan como una malla de servicios:

### 1. 🔐 Secure Token Gateway (Backend)
Sistema centralizado de **Gestión de Identidad**. Administra la validación de peticiones externas, orquesta el acceso Multi-Tenant y auto-genera tokens bajo un esquema "Zero Trust". Los workflows de n8n reciben las peticiones y el microservicio `jwt-service` firma y verifica los tokens (`/generate-token`, `/verify-token`).

### 2. 🛠️ Contact & CRM Bridge
Orquestador de entrada de leads. Realiza validación estricta de tipos (`Strong Typing`) y sanitización de datos antes de la persistencia en el CRM PostgreSQL. El sitio `hosting3m-site` usa los webhooks públicos de [`v6`](workflows/02-leads-contact/v6/README.md): `v6/contact`, con Turnstile y honeypot, y `v6/plans`.

### 3. 📰 Automated News Curator
Motor de inteligencia competitiva con **Sovereign Media** e inyección DALL-E 3 (`v4`). La sección de noticias del sitio lee de [`v6`](workflows/03-rag-news-intelligence/v6/README.md): `v6/news` (webhook público) y `v6/news-ingest` (lee feeds RSS/Atom dos veces al día con un rol de base de datos de privilegios mínimos).

### 4. 📢 Social Media Orchestrator (v4.0)
Orquestador omnicanal con arquitectura **Self-Hosted** y persistencia binaria avanzada.
* **Campañas:** [`campaigns/jornada-2026`](workflows/04-omnichannel-social/campaigns/jornada-2026/README.md) publica 8 posts de Jornada (18 dic 2026 al 14 ene 2027) en Facebook y LinkedIn con textos fijos, imágenes servidas por el sitio y enlaces con UTM; plantilla saneada y runbook.

### 5. 🤖 Multi-Service WhatsApp Hub
Agente multimodal con **enrutamiento inteligente** y memoria persistente `pgvector`.

### 6. 🛠️ Dynamic CRUD Engine
Capa de abstracción SQL que actúa como un **Backend as a Service (BaaS)** con persistencia híbrida (SQL + JSONB).
* **Cuentas de usuario (2026-10-12, `v6/CRUD`):** `users` es una tabla global compartida por todas las apps. El gateway nunca selecciona ni devuelve `password` (columnas explícitas, además del filtro de `Normalize Data`), no la acepta como filtro, búsqueda ni orden, no sobrescribe una cuenta existente en `insert`, solo actualiza a miembros exclusivos de la empresa del `x-tenant-id` y bloquea `delete`. Las membresías (`user_companies`) se escriben solo vía `sp_access_*` (migración 073 de agro-erp).

### 7. 🏨 MCP Server: Hotel Management
Implementación del **Model Context Protocol** para consultas de inventario mediante IA en lenguaje natural.

### 🏨 08. Hotel ERP (`hotel-erp`, antes AdminHotel Dashboard)
Operación diaria del hotel: panel, reservas, check-in y check-out, cobros, corte de caja, limpieza, mantenimiento, huéspedes, personal, caja y gastos, indicadores,
conciliación, cierre de meses y bitácora. Cómo se usa: [guía de operación](hosting3m-workspace/projects/hotel-erp/docs/GUIA-OPERACION.md). Qué decide el sistema y por qué:
[reglas de negocio](hosting3m-workspace/projects/hotel-erp/docs/REGLAS-DE-NEGOCIO.md).

### ⛸️ 09. PistaHielo Operations Center — Legacy / Histórico
Aplicación Angular histórica para gestión de centros de entretenimiento. **Fuera de
producción y del ciclo activo de la suite**; su descripción funcional no implica operación
vigente.

### 💬 10. Shared AI Chat Library (`@hosting3m/ui-chat`)
Librería agnóstica de chat IA inyectada transversalmente en el ecosistema (`CHAT_CONFIG_TOKEN`).

### 📄 11. UI PDF Export Library (`@hosting3m/ui-pdf-export`)
Librería para la estandarización de documentos salientes con motor de cálculo fiscal automático (IVA/ISH).

### 🌍 12. Hotel Eco-Website
Sitio público del hotel. La reserva en línea está encendida desde el 2026-12-26 (`bookingEnabled`): consulta fechas, muestra el total y envía una solicitud que recepción
atiende en el Hotel ERP. El chat está oculto (`chatEnabled = false`) y las reseñas, apagadas (`reviewsEnabled = false`), las dos en `app.ts`.

### 🌾 13. Agro ERP Suite (Ganadería & Agricultura Digital)
*Documentación de producto actualizada para agro-erp v1.20.0 — ver
`hosting3m-workspace/projects/agro-erp/README.md` y su `CHANGELOG.md` para el detalle
técnico y el estado de despliegue.*

ERP agroindustrial multi-dominio para ganadería, agricultura (Palma), cumplimiento
SENASICA-SINIIGA y movilización REEMO.
* **Server-Side BI:** Cálculo de KPIs complejos (ADG, Litros por Hectárea) directamente en Vistas SQL.
* **Trazabilidad Resiliente IoT:** Implementación estricta de chips subcutáneos y bolos ruminales (rechazando aretes físicos por baja durabilidad en campo), con historial automático de cambios de identificador vía trigger de base de datos.
* **Inteligencia Artificial de Campo:** Uso del **WhatsApp Field Agent** (MCP) blindado con directivas *Zero-Hallucination* y validación *Human-in-the-Loop* operando bajo el *Context Switcher* Multi-Empresa.
* **Registro Normativo SENASICA-SINIIGA:** múltiples unidades de producción (UPP) por tenant, propiedad por fierro independiente de la ubicación física del animal, dictámenes de hato libre.
* **Motor de Movimientos SENASICA-REEMO:** reglas de movimiento UPP↔PSG confirmadas contra reglas de negocio reales del cliente, bitácora de traslados con aislamiento multi-tenant fail-closed, y cadena documental de cumplimiento (guía REEMO, Certificado Zoosanitario, constancia de gusano barrenador, permiso de internación estatal).
* **Usuarios y Accesos (migración 073, hotfix de seguridad):** Personal UPP administra solo las membresías de la empresa activa mediante procedimientos almacenados (`sp_access_*`, modelos `company_members`, `access_add_user`, `access_update_member`, `access_set_active`); ya no hay escrituras directas a `users`/`user_companies`. Cerrado el secuestro de cuentas compartidas entre empresas, "eliminar" reemplazado por desactivar/reactivar la membresía, y bitácora de solo inserción `access_audit_log` que nunca guarda contraseñas.

### 🤖 14. MCP Field Agent (Cattle)
Agente IA agropecuario especializado, blindado con directivas Zero-Hallucination y protocolo Anti-Jailbreak (Human-in-the-Loop). Documentado previamente solo en la tabla técnica de abajo; añadido aquí para que la lista de prosa quede alineada con ella. Ver `workflows/09-MCP-Agent-Cattle/v6/README.md`.

### 🛡️ 15. Core Auth Library (`@hosting3m/core-auth`)
*Actualizado 2026-08-14 (v0.0.1 → v0.0.2).*

Librería central de seguridad para todo el monorepo. Gestiona el ciclo de vida del JWT, Interceptors, Guards y provee el **Context Switcher Defensivo** para el enrutamiento y la inyección reactiva de temas visuales entre Unidades de Negocio. Extendida con `apiUrl_upload` (campo opcional en `AUTH_ENV_CONFIG`) para que el interceptor funcional proteja también las peticiones hacia el Media Server — cambio aditivo, no afecta a las apps que no suben archivos.

**Sobre el Media Server (`upload-file`), protegido por esta librería:** endurecido 2026-08-13
(antes sin autenticación desde su lanzamiento en `[0.9.0]`) y reforzado el 2026-08-15 con
rate limiting, sanitización de extensión de archivo y protección contra path traversal
(detectada por análisis estático CodeQL). Exige JWT válido o el secreto interno compartido
(`INTERNAL_SECRET`; detalles operativos de credenciales no se publican aquí) en toda subida y
lectura — mismo mecanismo de confianza que ya usa el Auth Gateway (módulo 1), sin un
mecanismo paralelo. El Media Server no tiene número de módulo propio en la tabla técnica porque
es infraestructura compartida; sus endpoints, límites y despliegue están en
[`infrastructure/upload-file/README.md`](infrastructure/upload-file/README.md).

### 🌐 16. Hosting3M Site (`hosting3m-site`)
Sitio público de marketing de Hosting3M (Angular 21, Tailwind v4, prerenderizado, sin lógica de servidor). Consume tres webhooks públicos de n8n (`v6/contact`, `v6/news`, `v6/plans`) y no envía identificadores de empresa desde el navegador. Se construye en GitHub Actions y se publica como artefacto (rama `deploy/prod`, solo producción) que el panel de hosting descarga en modo manual; el script de servidor verifica sumas SHA-256, respalda y copia sin borrar. Ver el [registro de cambios](hosting3m-workspace/projects/hosting3m-site/docs/changes/2026-11-27_hosting3m-site-rebuild-and-launch.md) y el [runbook de despliegue](hosting3m-workspace/projects/hosting3m-site/docs/deploy/README.md).

Desde diciembre de 2026 incluye las páginas de producto `/jornada` (registro electrónico de jornada laboral), `/erp-hotelero` y `/agro-erp`, las páginas de servicio `/paginas-web-merida`, `/automatizacion-con-ia` y `/vps-administrado`, el artículo `/registro-electronico-de-jornada-laboral-2027`, un diagnóstico de 5 preguntas en la home y eventos de conversión en GA4 (solo con consentimiento). Ver el [registro de cambios de diciembre](hosting3m-workspace/projects/hosting3m-site/docs/changes/2026-12-18_jornada-and-service-pages.md).

### 📡 17. RFID Scanner Library (`ui-rfid-scanner`)
Librería que lee el lector de chips FDX-B (ISO 11784, 15 dígitos) directamente en el navegador con Web Serial, por cable USB o Bluetooth (SPP). No conoce empresas ni tenants: solo emite cadenas de 15 dígitos validadas, y la app host decide qué hacer con ellas. Solo Chrome/Edge de escritorio en contexto seguro; el soporte en Android no está verificado (ver su README).

### 🧩 Microservicios de backend

Servicios propios que corren junto a n8n en `infrastructure/docker-compose.yml`, sin puertos publicados (solo red interna de Docker). Contenedores, variables y scripts: [`infrastructure/README.md`](infrastructure/README.md).

| Servicio | Stack | Función | Documentación |
|---|---|---|---|
| `jwt-service` | Node.js, Express | Emite y verifica los JWT del Auth Gateway (`/generate-token`, `/verify-token`), con límite de intentos. Lo llaman los workflows de `01-auth-jwt-gateway`. | [README](microservices/jwt-service/README.md) |
| `cfdi-service` | Node.js 20, sin framework | Lee XML CFDI 4.0 de ingreso, consulta el estatus del UUID en el SAT y guarda el XML original. Exige el header `x-internal-token`. Lo usa el agente agropecuario (`09-MCP-Agent-Cattle/v6`) para ventas desde XML. | [README](microservices/cfdi-service/README.md) |
| `fea-signer-service` | .NET 10, iText 9 | Firma PAdES de un PDF (`POST /api/sign/internal`) con el certificado y la llave montados en solo lectura. ⏸️ **Propuesta, no en operación** (dueño, 2026-12-21): ningún workflow ni app lo llama; queda pausado mientras se evalúa si se comercializa. El compose lo deja en el perfil `fea`: `docker compose up`, `build` y `deploy.sh` no lo construyen ni lo arrancan; solo `--profile fea` lo hace. | [README](microservices/fea-signer-service/README.md) |

### ⚙️ Workflows de soporte

Índice completo, con la versión en uso de cada uno: [`workflows/README.md`](workflows/README.md).

* **`00-global-error-handler`:** workflow de errores (`errorWorkflow`) de los gateways CRUD y otros; registra en `n8n_error_logs` y avisa por correo al administrador. Ver [README](workflows/00-global-error-handler/README.md).
* **`08-public-booking-engine`:** motor público de reservas del sitio del hotel (`/public/lead`, [v4](workflows/08-public-booking-engine/v4/README.md)) y la cancelación programada de pre-reservas vencidas ([v5](workflows/08-public-booking-engine/v5/README.md)).
* **`10-hotel-phone-agent`:** agente telefónico del hotel (Retell AI + Twilio): precios, disponibilidad, recados y resumen por correo. Publicado en n8n y probado por voz; en pausa hasta enero de 2027, sin número telefónico. Ver [README](workflows/10-hotel-phone-agent/v1/README.md).

---

## 📚 Documentación Técnica por Módulo

| ID | Módulo / Servicio | Función Principal | Stack & Integraciones | Documentación |
| :---| :--- | :--- | :--- | :---: |
| `01`|**Auth JWT Gateway**| Middleware de seguridad. Valida tokens Multi-Tenant.| `Node.js` `Crypto` `JWT` | [📖 Ver Docs](workflows/01-auth-jwt-gateway/README.md)|
| `02`|**Contact & CRM Bridge**|Sistema de captura de leads de Hosting3m.|`Webhook` `JWT` `Postgres`|[📖 Ver Docs](workflows/02-leads-contact/v4/README.md) · [v6 del sitio](workflows/02-leads-contact/v6/README.md)|
| `03`|**RAG News Intelligence**|Curaduría de noticias automatizada.|`OpenAI` `Pinecone/PgVector`|[📖 Ver Docs](workflows/03-rag-news-intelligence/v4/README.md) · [v6 del sitio](workflows/03-rag-news-intelligence/v6/README.md)|
| `04`|**Omnichannel Social**|Orquestador de publicación de contenido en redes.|`Twitter API` `LinkedIn`|[📖 Ver Docs](workflows/04-omnichannel-social/v4/README.md)|
| `05`|**AI WhatsApp Agent**|Asistente conversacional con memoria a largo plazo.|`WhatsApp` `OpenAI`|[📖 Ver Docs](workflows/05-ai-whatsapp-agent/v4/README.md)|
| `06`|**Dynamic CRUD Engine**|Capa de abstracción BaaS híbrida (SQL + JSONB).|`Postgre` `JS Logic`|[📖 Ver Docs](workflows/06-dynamic-crud-engine/README.md)|
| `07`|**MCP Server Hotel**| Integración LLM-DB para gestión de cuartos.|`MCP` `Postgres`|[📖 Ver Docs](workflows/07-MCP-server-hotel/v3/README.md)|
| `08`|**Hotel ERP (`hotel-erp`)**|Frontend administrativo de hospedaje.|`Angular 21` `Tabler`|[📖 Ver Docs](hosting3m-workspace/projects/hotel-erp/README.md)|
| `09`|**PistaHielo Ops (Legacy)**|Aplicación histórica; fuera de producción y del ciclo activo.|`Angular 21` `Signals`|[📖 Ver Docs](hosting3m-workspace/projects/pista-hielo/README.md)|
| `10`|**Shared AI Chat Lib**|Componente reutilizable de UI Conversacional.|`Angular 21` `InjectionToken`|[📖 Ver Docs](hosting3m-workspace/projects/ui-chat/README.md)|
| `11`|**UI PDF Export Lib**|Motor de renderizado vectorial PDF.|`jsPDF` `TypeScript`|[📖 Docs](hosting3m-workspace/projects/ui-pdf-export/README.md)|
| `12`|**Hotel Eco-Website**|Sitio público con reserva en línea; chat oculto y reseñas deshabilitadas.|`Angular` `Tailwind`|[📖 Docs](hosting3m-workspace/projects/hotel-website/README.md)|
| `13`|**Agro ERP Suite**|ERP multi-dominio (Ganadería, Agricultura, Registro Normativo y Movimientos REEMO).|`Angular 21` `SQL Views` `PL/pgSQL`|[📖 Docs](hosting3m-workspace/projects/agro-erp/README.md)|
| `14`|**MCP Field Agent**|Agente IA agropecuario con Zero-Hallucination.|`n8n` `MCP` `OpenAI`|[📖 Docs](workflows/09-MCP-Agent-Cattle/v6/README.md)|
| `15`|**Core Auth Lib**|Núcleo Auth y Context Switcher Defensivo. Protege también el Media Server (`apiUrl_upload`).|`Angular 21` `RxJS`|[📖 Docs](hosting3m-workspace/projects/core-auth/README.md)|
| `16`|**Hosting3M Site**|Sitio público de marketing (reemplaza al export de Sitejet); despliegue por artefacto construido en CI.|`Angular 21` `Tailwind v4`|[📖 Docs](hosting3m-workspace/projects/hosting3m-site/README.md)|
| `17`|**RFID Scanner Lib**|Lector de chips FDX-B en el navegador (Web Serial, USB/Bluetooth).|`Angular 21` `Web Serial`|[📖 Docs](hosting3m-workspace/projects/ui-rfid-scanner/README.md)|

> ✅ Nota (corregida 2026-08-15): la numeración de esta tabla (`14` MCP Field Agent, `15`
> Core Auth Lib) antes no coincidía con la lista de prosa de módulos arriba (Core Auth
> aparecía como 14 en un lado y 15 en el otro; MCP Field Agent faltaba en la prosa). Ambas
> secciones ya están alineadas — ver la lista de módulos arriba para la versión corregida.

---

## 📈 Roadmap & Gestión de Proyectos (SDLC)

### ✅ Completado (H1 2026)
* [x] **Monorepo Scaling:** Optimización de `tsconfig` e implementación de librerías compartidas (`core-auth`, `ui-chat`, `ui-pdf-export`; `ui-rfid-scanner` se sumó en diciembre de 2026).
* [x] **Sovereign Media:** Implementación de `upload-service` propio y DALL-E 3.
* [x] **Public Interface:** `hotel-website` con reserva en línea conectada a n8n desde el 2026-12-26 (`bookingEnabled`). El chat está oculto (`chatEnabled = false`) y las reseñas, apagadas (`reviewsEnabled = false`).
* [x] **Core Resilience:** Implementación de MetaCRUD Boundary Shields y motor de pagos en cascada (Hotel).
* [x] **WhatsApp Field Agent (Agro):** Agente IA con NLP integrado. Certificado con protocolos Anti-Jailbreak para la fase obligatoria de recolección de datos.
* [x] **Agro ERP Transition:** Refactorización arquitectónica a entorno Multi-Dominio (Feature-Driven), habilitando la gestión paralela de Ganadería y Agricultura de Palma mediante el mismo motor Meta-CRUD.

### ✅ Completado (2026-08, ver módulo 13/14/15 arriba)
* [x] **Registro Normativo SENASICA-SINIIGA:** UPP/PSG multi-tenant, propiedad por fierro, dictámenes de hato libre.
* [x] **Motor de Movimientos SENASICA-REEMO:** reglas de movimiento confirmadas, bitácora de traslados, cadena documental de cumplimiento.
* [x] **Endurecimiento del Media Server:** autenticación JWT/secreto interno en `upload-file`, extensión de `core-auth`.

### ✅ Completado (2026-10, ver módulos 06 y 13 arriba)
* [x] **Hotfix de seguridad de cuentas de usuario:** cerrado el secuestro de cuentas entre empresas en el gateway Meta-CRUD (afectaba a agro-erp y al `hotel-erp` del hotel); membresías solo vía procedimientos con reglas en la base y bitácora `access_audit_log` (migración 073; introducido en agro-erp v1.16.1 e integrado en la documentación vigente v1.20.0; fecha de liberación al desplegarse).

### ✅ Completado (2026-12, Hotel)
* [x] **Operación del hotel:** reservas por etapa de pago, directorio de huéspedes, personal y accesos, corte de caja, corrección de pagos, resumen del día y disponibilidad ([registro](hosting3m-workspace/projects/hotel-erp/docs/changes/2026-12-27_hotel-operation-release.md)).
* [x] **Reserva en línea** en el sitio del hotel, con total y aviso por correo.
* [x] **Respaldos:** los archivos subidos entran al respaldo diario; primera prueba de recuperación de la base de las aplicaciones ([`docs/ops/`](docs/README.md#operación-del-servidor-ops)).

### 🏗️ En Progreso / Backlog
* [ ] **IVA e ISH en reservas con factura (Hotel):** enero de 2027, por decisión del dueño.
* [ ] **Hotel de `v5/CRUD` a `v6/CRUD`:** por etapas; Personal ya usa `v6`.
* [ ] **Huéspedes CRM:** Segmentación y analítica de comportamiento (el directorio y el historial ya existen).
* [ ] **Eco-Metrics:** Módulo de sustentabilidad para medición de huella hídrica y eléctrica en instalaciones.
* [ ] **Conversion & Sales:** A/B Testing en la landing page y conexión con pasarelas de pago directo (Stripe/PayPal).
* [ ] **Agro-Finance (OPEX Consolidation):** Abstracción del módulo `cattle_expenses` para consolidar costos transversales por kilo de biomasa o litro de agroquímico en la nueva vertical.
* [ ] **Enforcement activo de reglas de movimiento (Agro ERP):** pendiente de una sola confirmación del cliente para activar el bloqueo automático de movimientos no permitidos.

---

## 📦 Authors

**Francisco Jesus Pérez Pimienta**
*Senior Systems Architect & Project Lead*
Hosting3M Automation Suite

---
*Built with the assistance of AI-powered development tools.*