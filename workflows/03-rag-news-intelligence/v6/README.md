# 03 RAG News Intelligence v6: noticias del sitio

Exports saneados de los workflows de noticias que alimentan la sección de noticias de `hosting3m-site`. Son referencia
para comparar; los cambios en producción siguen el procedimiento de n8n 2.x del `CLAUDE.md` raíz.

| Workflow | Archivo | Disparador | Qué hace |
|---|---|---|---|
| `v6/news` | [`news.json`](news.json) | `POST v6/news` (público, CORS con lista fija de orígenes) | Devuelve las 6 noticias activas más recientes de `news_articles` (`title`, `url`, `source`, `image`, `published_at`). |
| `v6/news-ingest` | [`news-ingest.json`](news-ingest.json) | Horario, 06:00 y 14:00 (`America/Mexico_City`) | Lee ocho feeds RSS/Atom, filtra y limpia, quita duplicados, guarda hasta 10 artículos nuevos con un solo `INSERT … ON CONFLICT (url) DO NOTHING` y termina en error si fallan todos los feeds o si no llega ningún artículo antes del filtro. |

- `v6/news-ingest` usa un rol de base de datos de privilegios mínimos (solo `SELECT` e `INSERT` sobre `news_articles`).
  Diseño, pruebas, aplicación y reversión: [`NEWS_INGEST_RUNBOOK.md`](NEWS_INGEST_RUNBOOK.md). Según ese runbook se aplicó
  en producción el 2026-11-29 y reemplaza las escrituras de noticias de `v4/news`, que sigue publicado sin producir filas.
- El export de `v6/news-ingest` está inactivo a propósito (`active: false`); el de `v6/news` conserva el estado exportado.
- Los dos usan el Global Error Handler como `errorWorkflow`.

## Pendientes

- ⏳ `allowedOrigins` de `v6/news` todavía incluye el origen del entorno beta, que se eliminó el 2026-11-27. Falta
  confirmar si la versión viva lo conserva.
- ⏳ El runbook pide verificar las primeras ejecuciones programadas; el resultado no está registrado en el repositorio.
