# Workflows de n8n

Índice de los exports de este repositorio. Un archivo aquí **no prueba** que esté publicado en n8n ni que sea igual al de producción: el campo `active` de un export tampoco lo
demuestra. Revisado el 2026-12-29.

> ⛔ **No importes un JSON del repositorio directo en producción.** Varios están saneados (credenciales `REPLACE_ME`, sin `webhookId`) y producción puede traer cambios hechos a
> mano. Procedimiento: [`CLAUDE.md`](../CLAUDE.md), "Runbook de despliegue de workflows en n8n 2.x".

| Carpeta | Qué hace | Versión de referencia | Quién la usa |
|---|---|---|---|
| [`00-global-error-handler`](00-global-error-handler/README.md) | Registra los errores y avisa por correo al administrador | Dos exports iguales; su README dice qué falta confirmar | Los demás workflows, como `errorWorkflow` |
| [`01-auth-jwt-gateway`](01-auth-jwt-gateway/README.md) | Emite y valida tokens con `jwt-service` | `v3` (`v4` también está en uso) | Todas las aplicaciones y los gateways |
| `02-leads-contact` | Formulario de contacto y planes | [`v6`](02-leads-contact/v6/README.md) | `hosting3m-site` |
| `03-rag-news-intelligence` | Noticias: ingesta y lectura | [`v6`](03-rag-news-intelligence/v6/README.md) | `hosting3m-site` |
| `04-omnichannel-social` | Publicación en redes | [`v4`](04-omnichannel-social/v4/README.md) y [campaña Jornada 2026](04-omnichannel-social/campaigns/jornada-2026/README.md) | Marketing de Hosting3M |
| `05-ai-whatsapp-agent` | Agente de WhatsApp de Hosting3M | [`v4`](05-ai-whatsapp-agent/v4/README.md) | WhatsApp de Hosting3M; desde `v2` también atiende temas del hotel |
| [`06-dynamic-crud-engine`](06-dynamic-crud-engine/README.md) | Gateway de datos | [`v5`](06-dynamic-crud-engine/v5/README.md) hotel; [`v6`](06-dynamic-crud-engine/v6/README.md) Agro ERP y Personal del hotel | Las aplicaciones |
| `07-MCP-server-hotel` | Herramientas de consulta del hotel para IA | [`v3`](07-MCP-server-hotel/v3/README.md) | Chat de IA |
| `08-public-booking-engine` | Reservas del sitio del hotel | [`v4`](08-public-booking-engine/v4/README.md) motor; [`v5`](08-public-booking-engine/v5/README.md) limpieza de prerreservas | `hotel-website` |
| `09-MCP-Agent-Cattle` | Agente de campo por WhatsApp y chat | [`v6`](09-MCP-Agent-Cattle/v6/README.md) | Agro ERP |
| `10-hotel-phone-agent` | Agente telefónico del hotel | [`v1`](10-hotel-phone-agent/v1/README.md) | En pausa hasta enero de 2027 |

Las carpetas con versiones menores se conservan como historia. Los motores CRUD `v1` a `v4` están en
[retiro](../hosting3m-workspace/projects/hotel-erp/docs/changes/2026-11-29_legacy-crud-retirement-plan.md).

### Publicados en producción (leído el 2026-12-29)

Leído en la base de n8n por versión publicada (`activeVersionId`). La columna `active` de n8n 2.x no es confiable para esto.

| Grupo | Publicados |
|---|---|
| Autenticación | `v3/GeneraToken`, `v3/ValidaToken`, `v3/Normalize`, `v3/SW Genera Token`, `v3/SW Genera Token FIX`, `v3/SW ValidaToken`, `v4/GeneraToken` |
| Gateway de datos | `v5/CRUD`, `v6/CRUD`; se conservan solo para `Mayo Contact`: `v4/CRUD`, `v4/Build Query`, `v4/Normalize` |
| Hosting3M | `v6/contact`, `v6/plans`, `v6/news`, `v6/news-ingest`, campaña Jornada 2026; `Mayo Contact`, de otro proyecto (en uso, confirmado por el dueño). `v4/news` se despublicó ese mismo día |
| Hotel | `v4/Public Booking Engine (B2C)`, `v5/Clean Prereservas`, `v1/Hotel Phone Agent (Retell)` (en pausa) |
| Agro ERP | `v6/ai/chat cattle`, `v6/MCP Server Cattle`, `v6/WhatsApp Agent`, `v6/Expiración Diaria`, `V6/Notificación de Autorizaciones Pendientes`, `v6/palm sale from xml` |
| Errores | `Global Error Handler`, `Global Error Handler v2` |

Lo que no está en la tabla no estaba publicado ese día, aunque su carpeta siga aquí: por ejemplo, el servidor MCP del hotel, la publicación en redes
`v4` y el agente de WhatsApp `v4` de Hosting3M. Tampoco lo está `v6/infra-whatsapp-trigger-resync`, y [debe quedarse apagado](09-MCP-Agent-Cattle/v6/README.md#por-qué-no-se-publica-el-reinicio-automático).

**Publicados sin copia en el repositorio:** `v3/ValidaToken` y `v3/SW Genera Token FIX`. Qué hacen, y por qué parecen no tener uso: [README de autenticación](01-auth-jwt-gateway/README.md#published-without-an-export-here).

## Cambiar un workflow

1. Descarga el de producción: es el respaldo y la base del archivo nuevo. Guárdalo fuera del repositorio, porque puede traer datos privados.
2. Compáralo con `main`. Si difieren, primero lleva la diferencia al repositorio.
3. Arma **un solo archivo completo** a partir del export de producción, copiando del repositorio solo los nodos que cambian. Herramientas:
   [`v5/workflow_import_tools.py`](06-dynamic-crud-engine/v5/workflow_import_tools.py) y [`08.../v4/build_import.py`](08-public-booking-engine/v4/build_import.py).
4. En n8n: vacía el lienzo, **Import from file**, **Save** y **Publish**. Descárgalo otra vez y compáralo.
5. Un modelo nuevo del gateway `v5` también se agrega a la regla de Cloudflare de `crud/v5/`.
6. El frontend que dependa del cambio llega a `main` al final.

Cada workflow de n8n tiene su propio id de webhook (`/webhook/<id>/crud/v6/...`): la URL de otra versión no se obtiene cambiando solo el número.
