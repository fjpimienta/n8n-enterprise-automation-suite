> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, la pantalla nueva falla en producción.

> **Estado: importado en PRODUCCIÓN el 2026-12-24** (salida del dueño). Los tres workflows, descargados de nuevo, coinciden con el archivo importado. LOCAL no se importó.

# Runbook: ejemplos ficticios en los prompts de los agentes

## Qué cambia

Los prompts y las descripciones de tools usaban como ejemplo nombres de lotes, un nombre de unidad, un folio de guía y un identificador `S/N` reales. Ahora son ficticios. Ninguna regla, consulta, conexión ni credencial cambia.

| Archivo | Workflow | Nodos que cambian |
|---|---|---|
| `v6_MCP_Server_Cattle.json` | `v6/MCP Server Cattle` | `count_livestock`, `find_livestock_by_criteria`, `move_livestock` |
| `v6_ai_chat_cattle.json` | `v6/ai/chat cattle` | `AI Agent` |
| `v6_WhatsApp_Agent_Cattle.json` | `v6/WhatsApp Agent Catlte` | `AI Agent` |

En `count_livestock` y `find_livestock_by_criteria` cambia también el texto de `queryReplacement`, pero solo dentro de la descripción de un parámetro `$fromAI`: no cambia ningún valor que llegue a la base.

## Parte 1: base de datos

Nada que hacer.

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

Un workflow a la vez, en el orden de la tabla. Los tres son independientes: si se detiene a la mitad, todo sigue funcionando.

1. **Respaldo:** abre el workflow en producción, **⋯ → Download**, guarda el archivo fuera del repositorio con `chmod 600`.
2. **Producción contra `main`:**
   ```sh
   git fetch origin
   git show origin/main:workflows/09-MCP-Agent-Cattle/v6/<archivo> > /tmp/main.json
   python3 workflows/09-MCP-Agent-Cattle/v6/repro-phase5/compare_workflow_export.py <respaldo> /tmp/main.json
   ```
   Esperado: `RESULT: IDENTICAL`, salvo en el chat web: `workflowId` de `Venta Palma XML` y el ajuste `saveDataSuccessExecution` son propios de producción. **Cualquier otra diferencia detiene el proceso:** producción puede traer cambios hechos a mano que hay que incorporar primero.
3. **Archivo a importar:** no uses el JSON del repositorio tal cual (perdería esos dos valores de producción). Constrúyelo desde el respaldo, copiando solo los nodos de la tabla:
   ```sh
   T=workflows/06-dynamic-crud-engine/v5/workflow_import_tools.py
   git show origin/develop:workflows/09-MCP-Agent-Cattle/v6/<archivo> > /tmp/develop.json
   python3 $T build <respaldo> /tmp/develop.json NUEVO.json --nodes "<nodo>" "<nodo>"
   python3 $T compare <respaldo> NUEVO.json --meta
   ```
   Deben diferir solo los nodos de la tabla. Dale un nombre que no se parezca al del respaldo: el 2026-12-24 se importó el respaldo por error y solo la comprobación del paso 5 lo detectó.
4. **Importación:** vacía el lienzo (selecciona todo y borra), **⋯ → Import from file…** con `NUEVO.json`, revisa que ningún nodo marque una credencial faltante, **Save** y **Publish**.
5. **Comprobación:** descarga otra vez y compara: `python3 $T compare <descarga nueva> NUEVO.json --meta`. Esperado: `No differences.`

### Prueba de comportamiento (solo la empresa 3, de pruebas; solo lecturas)

| Pregunta en el chat | Esperado |
|---|---|
| "¿Cuántas vacas hay?" | Un total, sin mencionar ningún lote de ejemplo. |
| "¿Cuántos animales hay en el lote <un lote de la empresa 3>?" | El conteo de ese lote. |
| "Quiero mover un animal" | Pide los datos que faltan; no propone lotes de ejemplo. Responde "No" para terminar. |

## Parte 3: frontend (solo si 1 y 2 están OK)

El frontend no depende de esta importación. La ficha del animal cambia las opciones fijas de "UPP de origen" por el nombre de la empresa activa y, si es distinto, el valor ya guardado en el animal.

## Rollback

Vacía el lienzo, importa el respaldo del paso 1, **Save** y **Publish**. Frontend: revertir el PR.
