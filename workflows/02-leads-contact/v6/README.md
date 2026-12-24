# 02 Leads & Contact v6: formulario de contacto y catálogo de planes del sitio

Exports saneados de los dos workflows públicos que usa el sitio `hosting3m-site`
([README del sitio](../../../hosting3m-workspace/projects/hosting3m-site/README.md)). Son referencia para comparar:
cualquier cambio en producción sigue el procedimiento de n8n 2.x del `CLAUDE.md` raíz (respaldo, comparación por
`parameters` y `connections`, importación desde el editor, **Save** y **Publish**).

| Workflow | Archivo | Webhook |
|---|---|---|
| `v6/contact` | [`contact.json`](contact.json) | `POST v6/contact` |
| `v6/plans` | [`plans.json`](plans.json) | `POST v6/plans` |

Los dos responden con nodos *Respond to Webhook*, limitan CORS a una lista fija de orígenes (`allowedOrigins`) y
usan el Global Error Handler como `errorWorkflow` (ver [`00-global-error-handler`](../../00-global-error-handler/README.md)).
El navegador no envía identificador de empresa: la empresa está fija en el SQL (`id_company = 1`).

## `v6/contact`

Cadena: `Webhook Contact` → `Validate CloudFlare` (verificación de Turnstile) → `Success CloudFlare` → `Sanitize` →
`Valid?` → `Insert Contact` → `SendMail` → `SendMailContact` → `Respond to Webhook`.

- **Turnstile:** si Cloudflare no confirma el desafío, responde `401 {"mensaje": "Acceso denegado"}`.
- **Validación (`Sanitize`):** quita caracteres de control, recorta cada campo a un largo máximo, pasa el correo a
  minúsculas, exige `names`, `lastname`, `message` y un correo con formato válido, y descarta el envío si el campo
  trampa `empresa` (honeypot) trae algo. También prepara versiones con HTML escapado para los correos. Si no pasa,
  responde `400 {"mensaje": "Datos invalidos"}`.
- **Guardado:** `INSERT` parametrizado en `contact_requests` con la IP del visitante tomada de `cf-connecting-ip` o
  `x-forwarded-for`.
- **Correos:** uno de acuse al visitante y uno de aviso interno; después responde `200 {"success": true, ...}`.
- ⏳ **Pendiente:** ningún nodo tiene salida de error. Si falla un correo después del `INSERT`, la solicitud ya quedó
  guardada pero la ejecución termina en error; qué recibe el navegador en ese caso no se puede confirmar desde el
  export.

## `v6/plans`

Cadena: `Webhook Plans` → `Select Plans` → `Build Array` → `Respond Plans`.

- Lee `service_plans` activos y vigentes (`valid_until` nulo o no vencido) de la empresa 1, ordenados por `sort_order`.
- `Build Array` convierte los importes a número (Postgres devuelve los `numeric` como texto), normaliza `features` a
  arreglo y `currency` (por defecto `MXN`), y responde el arreglo con `200`.
- Si la consulta falla, `Select Plans` sigue por su salida de error y responde `503 {"mensaje": "Catalogo no disponible"}`.
- Los precios viven en la base, no en el repositorio.

## Pendientes

- ✅ Número de WhatsApp nuevo (983 471 1729) en el acuse al visitante: aplicado en n8n el 2026-12-23 con
  [`WHATSAPP_NUMBER_RUNBOOK.md`](WHATSAPP_NUMBER_RUNBOOK.md) (salida del dueño). Prueba del formulario en producción hecha
  el 2026-12-23 (reportado por el dueño).
- ⏳ `allowedOrigins` todavía incluye el origen del entorno beta, que se eliminó el 2026-11-27. En `v6/contact` la versión
  viva también lo conserva (2026-12-23); en `v6/plans` falta confirmarlo. Quitarlo en n8n con el procedimiento de despliegue.
- El 2026-12-23 `v6/contact` coincidía con este export, salvo el `ccEmail` real de `SendMailContact` (comparación de
  `parameters` y `connections`, salida del dueño). `v6/plans` no se ha comparado. Compara siempre antes de cualquier cambio.
