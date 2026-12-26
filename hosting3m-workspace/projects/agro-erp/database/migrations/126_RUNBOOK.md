> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación. Este cambio no toca pantallas: no hay Parte 3 de frontend, solo llevar
> `develop` a `main` al final, para que la siguiente comparación de n8n coincida.

> **Estado: Partes 1 y 2 COMPLETAS (2026-12-25).** Base aplicada y verificada en LOCAL (copia de producción) y en producción: `STATE OK: applied`, huellas de datos
> iguales antes y después. En n8n, el workflow descargado de nuevo coincide con el archivo importado (`No differences.`). El dueño aprobó la prueba con el agente el 2026-12-25 (resultados en la Parte 2).

# Runbook 126: edad de los animales, reportes de partos y confirmaciones del agente con el día de Ciudad de México

## Por qué

`CURRENT_DATE` en la base es el día UTC. Desde las 18:00 de Ciudad de México ya es mañana:

| Caso | Antes | Con la 126 |
|---|---|---|
| Edad en meses, la última noche de cada mes desde las 18:00 | Un mes de más, también para elegir vaquillas para empadre | La edad real hasta la medianoche |
| Número de fuego del mes siguiente, esa misma noche | Se acepta como válido | Sin estimación, como el resto del mes |
| "¿Qué partos hubo?" sin fechas, desde las 18:00 | El periodo termina mañana | Termina hoy |
| El agente confirma una vacuna, un suplemento o un pesaje sin fecha, desde las 18:00 | Puede decir el día siguiente | Dice el día de hoy |

Los datos guardados están bien y no cambian.

## Qué cambia

| Parte | Objeto | Cambio |
|---|---|---|
| 1 | `vw_animal_effective_birth`, `fn_estimate_birth_from_fire_number`, `sp_repro_list_births`, `sp_repro_births_summary` | `CURRENT_DATE` pasa a `fn_livestock_chat_today()` |
| 2 | `log_vaccination_event`, `log_supplement_event`, `log_cattle_weight` en `v6/MCP Server Cattle` | Devuelven el día con `fn_event_ts_cdmx()`, la regla de la Bitácora. Siguen guardando el instante en UTC |
| 2 | `find_calf_by_dam`, mismo workflow | Los 90 días se cuentan hasta el día de Ciudad de México |

No cambian tablas, filas, permisos, `crud_models`, prompts, conexiones, credenciales ni filtros por empresa. Las dos partes son independientes:
la 2 usa funciones que ya existen (067 y 099). Aplica a todas las empresas.

## Parte 1: base de datos

**Primero en LOCAL y luego en producción, en la misma sesión.** En LOCAL son los mismos pasos sin `ssh vps '...'`. Corre todo desde
`hosting3m-workspace/projects/agro-erp/database/migrations`, un paso a la vez, y sigue solo si el resultado es el esperado.

0. **Pruebas, solo en LOCAL** (todo se revierte; los animales y partos son ficticios):

   ```sh
   docker cp 126_repro_cdmx_day.sql n8n-enterprise-db:/tmp/
   docker cp 126_tests.sql n8n-enterprise-db:/tmp/
   docker exec n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v tenant=3 -U n8n_user -d hosting3m_db -f /tmp/126_tests.sql
   ```

   Esperado: `126 tests: ALL OK` y `ROLLBACK`.

1. **Estado ANTES (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 126_state_check.sql 2>&1 | tee ~/126_before.txt
   ```

   Esperado: `STATE OK: before`. Con `STATE FAIL`, **detente**.

2. **Respaldo, y comprobar que se puede leer** (debe mostrar el tamaño y un número mayor que 0):

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_126.dump && ls -lh ~/backups/pre_126.dump && docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_126.dump | grep -c "TABLE DATA"'
   ```

3. **Dry run** (hace todo y lo revierte):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 126_repro_cdmx_day.sql
   ```

   Esperado: cuatro líneas `changed`, `126: OK` y `*** DRY RUN: 126 rolled back ***`. Con cualquier `ABORT`, **detente**: no se cambió nada.

4. **Aplicar:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 126_repro_cdmx_day.sql
   ```

   Debe terminar en `*** 126 COMMITTED ***`.

5. **Estado DESPUÉS (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 126_state_check.sql 2>&1 | tee ~/126_after.txt
   ```

   Esperado: `STATE OK: applied`. El bloque `FINGERPRINTS` debe ser igual al del paso 1, salvo que alguien haya registrado algo entre los dos.

El bloque `EVERYTHING THAT STILL USES THE UTC DAY` es informativo. Lo que quede ahí como `function default` solo se usa si quien llama no manda la fecha.

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

Sigue [`OPERACION.md`](../../docs/OPERACION.md), sección 4, con el workflow `v6/MCP Server Cattle` y estos nodos:

```sh
NODOS=(find_calf_by_dam log_cattle_weight log_supplement_event log_vaccination_event)
```

- Producción contra `main` debe decir `No differences.`
- El respaldo contra `NUEVO.json` debe marcar **solo** esos cuatro nodos.
- Después de publicar, la descarga nueva contra `NUEVO.json` debe decir `No differences.`

**Prueba de comportamiento, solo en la empresa de pruebas (3), después de las 18:00**, en Chat Web y en WhatsApp:

| Mensaje | Esperado |
|---|---|
| "Registra que vacuné a `<animal de prueba>` con 2 ml de `<vacuna>`" | La confirmación dice la fecha de hoy, no la de mañana |
| "¿Qué partos hubo en los últimos 30 días?" | El periodo termina hoy |

El primer mensaje guarda un evento. Úsalo solo con un animal de prueba.

**Resultados:**

| Cuándo (Ciudad de México) | Prueba | Resultado |
|---|---|---|
| 2026-12-25, 03:02, empresa 3 | Partos de los últimos 30 días | Responde sin error. Periodo del 2026-11-25 al 2026-12-25, correcto. **No comprueba la corrección:** a esa hora el día UTC y el de Ciudad de México son el mismo |
| 2026-12-25, 18:04 y 18:06, empresa 3 | Partos de los últimos 30 días | **Aprobada.** El agente dio como periodo del 2026-11-25 al 2026-12-25 |
| 2026-12-25, 18:21, empresa 3 | Vacuna a un animal de prueba, "el día de hoy" | **Aprobada.** `log_vaccination_event` devolvió `event_date` 2026-12-25; el agente contestó "el día de hoy" |

A esa hora el día UTC ya era el 26, así que las dos comprueban la corrección. Se hicieron en Chat Web. No se repitieron en WhatsApp, que usa
las mismas herramientas de `v6/MCP Server Cattle`. Un intento a las 18:10 falló porque la cuenta de OpenAI no tenía saldo, no por la 126.

## Al final

Lleva `develop` a `main` ([`OPERACION.md`](../../docs/OPERACION.md), sección 2). No cambia ninguna pantalla.

## Rollback

**Base:** regresa la vista y las funciones al día UTC. No borra nada ni toca filas.

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 126_rollback.sql                  # dry run
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 126_rollback.sql    # aplicar
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 126_state_check.sql
```

**n8n:** vacía el lienzo, importa el respaldo, **Save** y **Publish**.

## Pruebas hechas

En una base desechable (PostgreSQL 15.5) con tablas mínimas y las funciones de las migraciones 067, 084 y 099:

- `126_tests.sql`: T1 a T4 en verde (edad en el cambio de mes, número de fuego, periodos de partos y acceso por empresa).
- Las mismas pruebas sin la migración (`-v baseline=true`) fallan en T1. Regresar cualquiera de los once reemplazos hace fallar las pruebas.
- Ciclo completo: antes, dry run, aplicar, repetir, rollback y aplicar otra vez. Con una función alterada a mano, se detiene sin cambiar nada.
- En LOCAL, con la copia de los datos reales, T1 a T4 también pasaron el 2026-12-25.
- `workflows/09-MCP-Agent-Cattle/v6/tests/test_event_day_tools.mjs`: el SQL real de las tres herramientas a las 19:30, a mediodía y a medianoche.

## Fuera de este cambio

- Los valores por omisión `CURRENT_DATE` de varias funciones: ninguna herramienta ni pantalla las llama sin fecha.
- El nombre del archivo CSV de la bitácora de eventos usa el día UTC. Los datos del archivo están bien.
