> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, la pantalla nueva falla en producción.

> **Estado:** los tres workflows se importaron en PRODUCCIÓN el 2026-12-24 y coinciden con el archivo importado. **Pendiente: reimportar solo `v6/MCP Server Cattle`** (nodo `register_ranch_expense`). En la prueba por Chat Web el agente omitió la categoría en el resumen y preguntó la fecha de un gasto; ahora la herramienta devuelve el texto completo en `message`.

# Runbook: gastos del rancho por Chat Web y WhatsApp

## Qué cambia

| Archivo | Workflow | Nodo que cambia |
|---|---|---|
| `v6_MCP_Server_Cattle.json` | `v6/MCP Server Cattle` | `register_ranch_expense` |
| `v6_ai_chat_cattle.json` | `v6/ai/chat cattle` | `AI Agent` |
| `v6_WhatsApp_Agent_Cattle.json` | `v6/WhatsApp Agent Catlte` | `AI Agent` |

- **Fecha:** se guarda el día de `America/Mexico_City`, no el de UTC. Acepta el día que diga el usuario ("ayer"); rechaza fechas futuras o que no existen.
- **Captura:** el agente toma los datos del mensaje, elige la categoría y pregunta solo lo que falte. Pasa de NIVEL 2 a NIVEL 3 con vista previa de la herramienta (`confirmed="false"`, no escribe) y un Sí/No.
- **Cantidad y unidad:** se guardan en `quantity` y `unit_measure`.
- **Permiso:** solo ADMIN, EDITOR y OWNER activos de la empresa; `CUSTOMER` o una membresía sin rol recibe `forbidden`. Es la misma regla de las facturas (110).

El Sí/No lo cumple el modelo por su prompt: la herramienta no puede comprobar que el usuario lo dijo. No hay `preview_hash` como en las altas de animales.

No cambian conexiones, credenciales ni otras herramientas. Los gastos ya guardados no se tocan.

## Parte 1: base de datos (no se aplica nada; consulta de solo lectura)

No hay migración. Antes de importar, confirma que la tabla de producción tiene las columnas que usa la herramienta y que nadie que deba registrar quedó sin rol:

```sql
BEGIN READ ONLY;
SELECT column_name, data_type, character_maximum_length, numeric_precision, numeric_scale
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'cattle_expenses'
 ORDER BY ordinal_position;
SELECT id_company, coalesce(role, '(sin rol)') AS role, count(*)
  FROM user_companies WHERE is_active = true GROUP BY 1, 2 ORDER BY 1, 2;
ROLLBACK;
```

Esperado: `expense_date` es `date`; existen `quantity` (`numeric`) y `unit_measure` (texto de 20 caracteres o más); `category` admite 50 caracteres. **Si algo no coincide, detente.** Toda persona que hoy registra gastos por el agente debe aparecer como ADMIN, EDITOR u OWNER.

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

**Orden obligatorio: primero `v6/MCP Server Cattle` y enseguida los dos agentes, en la misma sesión.** Con la herramienta nueva y un prompt viejo, el peor caso es que el gasto quede en vista previa sin guardarse. Al revés, la herramienta vieja guardaría en la primera llamada y otra vez con el Sí.

Por cada workflow, con el procedimiento de [`PROMPT_EXAMPLES_RUNBOOK.md`](PROMPT_EXAMPLES_RUNBOOK.md):

1. **Respaldo:** **⋯ → Download**, fuera del repositorio, con `chmod 600`.
2. **Producción contra `main`** (desde la raíz del repositorio):
   ```sh
   git fetch origin
   git show origin/main:workflows/09-MCP-Agent-Cattle/v6/<archivo> > /tmp/main.json
   python3 workflows/09-MCP-Agent-Cattle/v6/repro-phase5/compare_workflow_export.py <respaldo> /tmp/main.json
   ```
   Esperado: `RESULT: IDENTICAL`. En el chat web difieren a propósito el `workflowId` de `Venta Palma XML` y `saveDataSuccessExecution`. **Cualquier otra diferencia detiene el proceso.**
3. **Archivo a importar**, construido desde el respaldo para conservar esos valores:
   ```sh
   T=workflows/06-dynamic-crud-engine/v5/workflow_import_tools.py
   git show origin/develop:workflows/09-MCP-Agent-Cattle/v6/<archivo> > /tmp/develop.json
   python3 $T build <respaldo> /tmp/develop.json NUEVO.json --nodes "<nodo de la tabla>"
   python3 $T compare <respaldo> NUEVO.json --meta
   ```
   Debe diferir solo el nodo de la tabla.
4. **Importación:** vacía el lienzo, **⋯ → Import from file…** con `NUEVO.json`, revisa las credenciales, **Save** y **Publish**.
5. **Comprobación:** descarga otra vez y corre `python3 $T compare <descarga nueva> NUEVO.json --meta`. Esperado: `No differences.`

### Prueba de comportamiento (solo la empresa 3, de pruebas; en Chat Web y en WhatsApp)

| Mensaje | Esperado |
|---|---|
| "Compré 20 bultos de alimento por 500 pesos" | Sin preguntas: resumen con empresa, ALIMENTACION, $500, 20 BULTOS y la fecha de hoy, y "¿Confirmas?" |
| "No" | No se guarda nada. |
| "Ayer pagué 300 de diésel", y luego "Sí" | Resumen con COMBUSTIBLE y la fecha de ayer; con el Sí, un solo gasto en Historial de Gastos. |
| "Registra un gasto de flete" | Pregunta solo el monto. |
| Un gasto después de las 18:00, y "Sí" | Queda con la fecha de hoy. |
| Un gasto con un usuario `CUSTOMER` | Dice que no tiene permiso; no se guarda. |

## Parte 3: frontend (solo si 1 y 2 están OK)

El formulario de gastos propone el día de Ciudad de México; antes, desde las 18:00 proponía el siguiente. No depende de n8n ni de la base.

## Rollback

Primero los dos agentes y al final `v6/MCP Server Cattle` (por la misma razón del orden de la Parte 2): vacía el lienzo, importa el respaldo del paso 1, **Save** y **Publish**. Frontend: revertir el PR.
