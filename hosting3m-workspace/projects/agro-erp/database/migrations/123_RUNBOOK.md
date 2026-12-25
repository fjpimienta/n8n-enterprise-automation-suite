> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (base de datos, verificada con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, la ventana de salida dirá 60 días y la base rechazará la venta. La Parte 2 (n8n) no aplica: este cambio no toca workflows.

> **Estado: Parte 1 COMPLETA.** Aplicada y verificada en LOCAL y en producción el 2026-12-24 (`STATE OK: applied`, huellas de datos iguales antes y después). Parte 3 publicada el mismo día (release #1545), comprobada en el código que sirve el sitio.

# Runbook 123: vigencia de TB y brucelosis con el día de Ciudad de México

## Por qué

Las funciones de venta comparaban contra `CURRENT_DATE`, que en la base es el día UTC. Desde las 18:00 de Ciudad de México ya es mañana:

| Caso | Antes, desde las 18:00 | Con la 123 |
|---|---|---|
| Prueba de TB o brucelosis en su día 60 | Venta rechazada (por la mañana se aceptaba) | Se acepta hasta la medianoche |
| Dictamen de hato libre en su último día | Se consideraba vencido | Vale hasta la medianoche |
| Fecha de movimiento de mañana, al aprobar una venta | Se aceptaba | Se rechaza |

El límite sigue siendo de 60 días.

## Qué cambia

| Objeto | Cambio |
|---|---|
| `sp_procesar_salida_ganado` (4 y 5 parámetros) | usa `fn_livestock_chat_today()`, el día de Ciudad de México, también para el dictamen |
| `sp_procesar_venta_autorizada` | lo mismo, y para la fecha del movimiento |
| Pantalla «Procesar salida» | los días mostrados se cuentan igual que en la base |

No cambian tablas, filas, permisos, `crud_models`, workflows ni filtros por empresa. Aplica a todas las empresas.

## Parte 1: base de datos

**Primero en LOCAL y luego en producción, en la misma sesión.** En LOCAL son los mismos pasos sin `ssh vps '...'`. Corre todo desde
`hosting3m-workspace/projects/agro-erp/database/migrations`, un paso a la vez, y sigue solo si el resultado es el esperado.

1. **Estado ANTES (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 123_state_check.sql 2>&1 | tee ~/123_before.txt
   ```

   Esperado: `STATE OK: before`. Con `STATE FAIL`, **detente**: la función de producción no es la del repositorio y hay que revisarla primero.

2. **Respaldo:**

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_123.dump && ls -lh ~/backups/pre_123.dump'
   ```

3. **Comprobar que el respaldo se puede leer** (debe ser un número mayor que 0):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_123.dump | grep -c "TABLE DATA"'
   ```

4. **Dry run** (hace todo y lo revierte):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 123_sale_validity_cdmx_day.sql
   ```

   Esperado: tres líneas `changed`, `123: OK` y `*** DRY RUN: 123 rolled back ***`. Con cualquier `ABORT`, **detente**: no se cambió nada.

5. **Aplicar:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 123_sale_validity_cdmx_day.sql
   ```

   Debe terminar en `*** 123 COMMITTED ***`.

6. **Estado DESPUÉS (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 123_state_check.sql 2>&1 | tee ~/123_after.txt
   ```

   Esperado: `STATE OK: applied`. El bloque `FINGERPRINTS` debe ser igual al del paso 1, salvo que alguien haya registrado algo entre los dos.

Huellas esperadas (`md5` de `pg_get_functiondef`):

| Función | Antes (096) | Después (123) |
|---|---|---|
| `sal4` | `2eb5cfdaa3a15f559bfcc3a3ce55fa0d` | `dce6d4ee5121ab819f7b3ad6b8d578c9` |
| `sal5` | `e622c753ff45193c226c775a13c87383` | `8f5c85a6e8a5f18d2504da617c5e088e` |
| `venta` | `22d46c3078c9cfffbe94fe7b9a193d57` | `355299d9c070f9e2a2db9861bab386f0` |

## Parte 3: frontend (solo si la Parte 1 está OK)

Merge del release a `main`. Entre la base y el frontend no hay riesgo: la pantalla solo muestra un día de más desde las 18:00.

**Prueba en producción, solo en una empresa de pruebas:** con un animal de prueba bovino, con arete y chip y con las dos pruebas fechadas hace 60 días,
abre «Procesar salida» después de las 18:00. Debe decir 60 días en verde y permitir la salida. Confirmar la salida lo deja como vendido.

## Rollback

Restaura el texto anterior de las tres funciones. No borra nada ni toca filas. Si el frontend ya se publicó, revierte también su PR.

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 123_rollback.sql                  # dry run
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 123_rollback.sql    # aplicar
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 123_state_check.sql
```

## Pruebas hechas

En una base desechable (PostgreSQL 16) con tablas mínimas y las funciones reales de 024, 096 y 099. Las definiciones anteriores a la 096 dieron
ahí las mismas huellas que la 096 registró de producción, así que las huellas de arriba son comparables.

- `123_tests.sql`: T1 a T7 en verde (día 60, día 61, sin pruebas, dictamen, fecha del movimiento y aislamiento por empresa).
- Las mismas pruebas sin la migración (`-v baseline=true`) fallan en T1: reproducen la falla.
- Quitar cualquiera de los tres reemplazos hace fallar las pruebas.
- Ciclo completo: antes, dry run, aplicar, repetir, rollback. Con una función alterada a mano, la migración se detiene sin cambiar nada.

En LOCAL, con las tablas y reglas reales, T1 a T7 también pasaron el 2026-12-24.

Para repetirlas, **solo en LOCAL o en una base desechable** (todo se revierte):

```sh
docker cp 123_sale_validity_cdmx_day.sql n8n-enterprise-db:/tmp/
docker cp 123_tests.sql n8n-enterprise-db:/tmp/
docker exec n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v tenant=<empresa> -U n8n_user -d hosting3m_db -f /tmp/123_tests.sql
```

`<empresa>` debe existir en esa base y tener una UPP. Los animales son ficticios (arete `99123…`).

## Fuera de este cambio

- La versión antigua de `sp_procesar_salida_ganado` con un parámetro: el gateway no la llama.
- Las vistas de cumplimiento y `vw_cattle_kpi` siguen usando el día UTC. El paso 1 enumera las funciones que todavía lo usan.
