> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (base de datos, verificada con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación. La Parte 2 (n8n) no aplica: este cambio no toca workflows.
> La pantalla de este cambio no depende de la base, pero se conserva el orden: primero la base, al final el frontend.

> **Estado: COMPLETO (Partes 1 y 3).** Aplicada y verificada en LOCAL y en producción el 2026-12-25 (`STATE OK: applied`, huellas de datos iguales antes y después).
> En producción, las únicas palpaciones que cambian de día son 8 de la empresa 3, que es de pruebas. La Parte 3 (frontend) se publicó el mismo día (#1559).

# Runbook 125: vistas de cumplimiento, tablero de hato y palpaciones con el día de Ciudad de México

## Por qué

`CURRENT_DATE` en la base es el día UTC. Desde las 18:00 de Ciudad de México ya es mañana:

| Caso, desde las 18:00 | Antes | Con la 125 |
|---|---|---|
| Licencia PSG en su último día | `EXPIRED` | `EXPIRING_SOON` hasta la medianoche |
| UPP: días sin actualizar | Un día de más | Los días reales |
| Prueba de TB o brucelosis en su día 60, dictamen en su último día (vista de movilización) | No vigente | Vigente hasta la medianoche |
| Ganancia diaria de peso (`vw_cattle_kpi`) | Edad con un día de más | Edad real |
| Palpación que el agente registró de noche sin fecha | Sale con el día siguiente, a cualquier hora | Sale con su día |

## Qué cambia

| Objeto | Cambio |
|---|---|
| `vw_cattle_kpi`, `vw_upp_compliance_status` | `CURRENT_DATE` pasa a `fn_livestock_chat_today()`, el día de Ciudad de México |
| `vw_psg_compliance_status`, `vw_livestock_movement_readiness` | lo mismo, también para `fn_psg_validity_status` y `fn_is_herd_free` |
| `vw_palpation_events` | la fecha sale de `fn_event_ts_cdmx()`, la regla de la Bitácora. `vw_palpation_herd` la lee y no se edita |
| `fn_repro_palpations` | la misma regla, para que el agente y el reporte digan el mismo día. Alimenta los listados de palpaciones y próximos partos |
| Formulario de gastos | la lista de eventos sanitarios muestra el día de Ciudad de México |

No cambian tablas, filas, columnas, permisos, límites, `crud_models`, workflows ni filtros por empresa. Aplica a todas las empresas.
Las fechas próximas de parto que se calculan desde una palpación nocturna también se corrigen un día.

## Parte 1: base de datos

**Primero en LOCAL y luego en producción, en la misma sesión.** En LOCAL son los mismos pasos sin `ssh vps '...'`. Corre todo desde
`hosting3m-workspace/projects/agro-erp/database/migrations`, un paso a la vez, y sigue solo si el resultado es el esperado.

1. **Estado ANTES (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 125_state_check.sql 2>&1 | tee ~/125_before.txt
   ```

   Esperado: `STATE OK: before`, y `other` en 0 en todas las empresas del bloque `PALPATIONS`. Con `STATE FAIL` o un `other` distinto de 0, **detente**.

2. **Respaldo, y comprobar que se puede leer** (debe mostrar el tamaño y un número mayor que 0):

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_125.dump && ls -lh ~/backups/pre_125.dump && docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_125.dump | grep -c "TABLE DATA"'
   ```

3. **Dry run** (hace todo y lo revierte):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 125_views_cdmx_day.sql
   ```

   Esperado: seis líneas `changed`, `125: OK` y `*** DRY RUN: 125 rolled back ***`. Con cualquier `ABORT`, **detente**: no se cambió nada.

4. **Aplicar:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 125_views_cdmx_day.sql
   ```

   Debe terminar en `*** 125 COMMITTED ***`.

5. **Estado DESPUÉS (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 125_state_check.sql 2>&1 | tee ~/125_after.txt
   ```

   Esperado: `STATE OK: applied`. El bloque `FINGERPRINTS` debe ser igual al del paso 1, salvo que alguien haya registrado algo entre los dos.

Los `md5` de `DEFINITIONS` sí cambian. No se comparan contra un valor fijo: la migración revisa que cada texto por reemplazar aparezca el número
exacto de veces y que, al deshacer los reemplazos, quede el texto original.

## Parte 3: frontend (solo si la Parte 1 está OK)

Merge del release a `main` ([`OPERACION.md`](../../docs/OPERACION.md), sección 2).

**Prueba en producción, solo en la empresa de pruebas:**

1. Por el Chat Web, después de las 18:00, registra un evento sanitario de un animal de prueba sin decir la fecha.
2. En Gastos, abre el formulario, elige ese animal y despliega **Más detalles**. El evento debe salir con la fecha de hoy. Cierra sin guardar.

## Rollback

Regresa las vistas y la función al día UTC. No borra nada ni toca filas. El frontend puede quedarse: no depende de la base.

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 125_rollback.sql                  # dry run
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 125_rollback.sql    # aplicar
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 125_state_check.sql
```

Después del rollback, dos vistas pueden tener otro `md5` que antes de la 125: PostgreSQL escribe distinto una conversión de tipos al volver a
guardar el texto. El resultado de la vista es el mismo.

## Pruebas hechas

En una base desechable (PostgreSQL 15.5; producción usa 15.20) con tablas mínimas y las vistas y funciones de las migraciones 014, 021, 024, 061, 067, 086, 099 y 108:

- `125_tests.sql`: T1 a T7 en verde (ganancia diaria, día 60 y 61, dictamen, límites de UPP y PSG, palpaciones y aislamiento por empresa).
- Las mismas pruebas sin la migración (`-v baseline=true`) fallan en T1. Quitar cualquiera de los nueve reemplazos hace fallar las pruebas.
- Ciclo completo: antes, dry run, aplicar, repetir, rollback y aplicar otra vez. Con una vista alterada a mano, se detiene sin cambiar nada.

En LOCAL, con las tablas y reglas reales, T1 a T7 también pasaron el 2026-12-25.

Para repetirlas, **solo en LOCAL o en una base desechable** (todo se revierte):

```sh
docker cp 125_views_cdmx_day.sql n8n-enterprise-db:/tmp/
docker cp 125_tests.sql n8n-enterprise-db:/tmp/
docker exec n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v tenant=<empresa> -U n8n_user -d hosting3m_db -f /tmp/125_tests.sql
```

`<empresa>` debe existir en esa base. Los animales, la UPP y las licencias son ficticios (`99125…`, `99-125-…`).

## Fuera de este cambio

- `vw_animal_effective_birth` (edad en meses, la usa el agente): toma el día UTC y suma un mes de más la última noche de cada mes, desde las 18:00.
- La fecha que dice el agente al confirmar una vacuna o un suplemento nocturno: la devuelve la herramienta de n8n sin convertir. El dato guardado es correcto.
- Los valores por omisión `CURRENT_DATE` de `fn_is_herd_free` y `fn_psg_validity_status`: las vistas ya mandan la fecha.
- `production_units.last_update_at` no se convierte: guarda la hora local impresa en la constancia.
