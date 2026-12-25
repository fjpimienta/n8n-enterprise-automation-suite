> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, el tablero y el agente dan totales distintos.

> **Estado: COMPLETA.** Partes 1 y 2 en producción desde el 2026-12-24 (salida del dueño). El workflow descargado de nuevo coincide con el archivo importado (#1549) y el Chat Web da el total sin las muertas. La Parte 3 se publicó el 2026-12-25 (#1551), comprobado en el código que sirve el sitio. La Parte 4 se importó el 2026-12-25 (#1552): el workflow descargado coincide con el archivo y el Chat Web contestó bien "vacas activas", borregos y total.

# Runbook: el conteo del hato no incluye animales muertos

## Qué cambia

| Archivo | Workflow | Nodos que cambian |
|---|---|---|
| `v6_MCP_Server_Cattle.json` | `v6/MCP Server Cattle` | `count_livestock`, `list_lots` |

- **`count_livestock`:** sin un estatus pedido, ya no cuenta `BAJA_MORTANDAD`. Antes "¿Cuántas vacas hay?" sumaba las muertas. Preguntar por un estatus ("¿cuántas murieron?") sigue funcionando.
- **`list_lots`:** los animales de cada lote ahora son solo los del hato. Antes contaba cualquier estatus, incluidos vendidos y muertos.
- **Aplicación web:** `INACTIVE_HERD_STATUSES` (`herd-status.util.ts`) usa la misma lista. Desde el 2026-09-27 el tablero y el agente deben dar el mismo número (decisión del cliente); por eso cambian juntos.

**Por qué cambia la regla:** el 2026-09-27 se dejó `BAJA_MORTANDAD` dentro del conteo "mientras la baja siga sin aprobar". Ese estatus solo se asigna **al aprobar** la baja; con la solicitud pendiente el animal conserva su estatus anterior y sigue contando.

No cambian prompts, conexiones, credenciales ni otras herramientas. Solo son consultas: no se escribe ningún dato.

## Parte 1: base de datos

Nada que aplicar.

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

1. **Respaldo:** abre `v6/MCP Server Cattle` en producción, **⋯ → Download**, fuera del repositorio, con `chmod 600`.
2. **Producción contra `main`** (desde la raíz del repositorio):
   ```sh
   git fetch origin
   git show origin/main:workflows/09-MCP-Agent-Cattle/v6/v6_MCP_Server_Cattle.json > /tmp/main.json
   python3 workflows/09-MCP-Agent-Cattle/v6/repro-phase5/compare_workflow_export.py <respaldo> /tmp/main.json
   ```
   Esperado: `RESULT: IDENTICAL`. **Cualquier diferencia detiene el proceso.**
3. **Archivo a importar**, construido desde el respaldo:
   ```sh
   T=workflows/06-dynamic-crud-engine/v5/workflow_import_tools.py
   git show origin/develop:workflows/09-MCP-Agent-Cattle/v6/v6_MCP_Server_Cattle.json > /tmp/develop.json
   python3 $T build <respaldo> /tmp/develop.json NUEVO.json --nodes count_livestock list_lots
   python3 $T compare <respaldo> NUEVO.json --meta
   ```
   Deben diferir solo `count_livestock` y `list_lots`.
4. **Importación:** vacía el lienzo, **⋯ → Import from file…** con `NUEVO.json`, revisa las credenciales, **Save** y **Publish**.
5. **Comprobación:** descarga otra vez y corre `python3 $T compare <descarga nueva> NUEVO.json --meta`. Esperado: `No differences.`

### Prueba de comportamiento (solo la empresa 3, de pruebas; en Chat Web y en WhatsApp; solo lecturas)

| Mensaje | Esperado |
|---|---|
| "¿Cuántas vacas hay?" | El total sin la dada de baja por mortandad, que ya no aparece en el desglose. |
| "¿Cuántas vacas activas tengo?" | El mismo total, o solo las de estatus `ACTIVO` si antes dio el desglose (así respondió en producción el 2026-12-24). |
| "¿Cuántas vacas han muerto?" | Las que están en `BAJA_MORTANDAD`. |
| "¿Qué lotes hay?" | Cada lote con sus animales del hato. |

Hasta publicar la Parte 3, el tablero todavía cuenta las muertas y puede dar un número mayor que el agente.

## Parte 3: frontend (solo si 1 y 2 están OK)

Se publica con el release a `main`. Los animales muertos salen de "Cabezas Totales Activas", del filtro "Activos", de las gráficas y del conteo por lote, y aparecen en "Solo bajas y ventas".

- No cambian el valor estimado, la biomasa ni la pérdida por mortandad: ya trataban aparte a los muertos.
- En la vista "Activos", el gasto por cabeza se divide entre menos animales, y los gastos ligados a un animal muerto pasan de su UPP a "Gastos generales" (igual que ya pasa con los vendidos). El gasto total no cambia; con el filtro "Todos" se ven como antes.

## Parte 4: conteo por especie y "activas" (n8n; no depende de la base ni del frontend)

Cambia solo `count_livestock` en `v6/MCP Server Cattle`:

- Recibe `species`. Antes la descripción lo ofrecía, pero la consulta no lo usaba.
- "Activas" es todo el hato, como "Cabezas Totales Activas" del tablero. En el desglose, el estatus `ACTIVO` sale como "ACTIVO (sin estado reproductivo)".

Repite los pasos 1 a 5 de la Parte 2 con `--nodes count_livestock`. En el paso 2, `main` ya incluye las partes anteriores. Prueba en la empresa 3, solo lecturas:

| Mensaje | Esperado |
|---|---|
| "¿Cuántas vacas activas tengo?" | El mismo total que "¿Cuántas vacas hay?". |
| "¿Cuántos borregos hay?" | Machos y hembras de la especie borrego, no todo el hato. |
| "¿Cuántos caballos hay?" | Solo équidos; 0 si no hay. |

## Rollback

Vacía el lienzo, importa el respaldo del paso 1, **Save** y **Publish**. Frontend: revertir el PR.
