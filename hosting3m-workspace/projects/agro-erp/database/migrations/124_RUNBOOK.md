> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (base de datos, verificada con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación. Las partes de n8n y frontend no aplican: este cambio solo corrige datos.

> **Estado: COMPLETA.** Aplicada y verificada en producción el 2026-12-24 (`STATE OK: applied`, las cinco huellas iguales antes y después).

# Runbook 124: gastos guardados con la fecha del día siguiente

## Por qué

Hasta el 2026-12-24 los gastos capturados desde las 18:00 de Ciudad de México proponían la fecha UTC, que ya era la de mañana
([`FECHAS_Y_ZONA_HORARIA.md`](../../docs/FECHAS_Y_ZONA_HORARIA.md)). El conteo de producción de ese día
([`shifted_dates_count.sql`](../discovery/shifted_dates_count.sql)) encontró:

| Registros | Empresa 5 | Empresa 6 | Empresa 3 (pruebas) |
|---|---|---|---|
| Gastos | 4 | 16 | 4 |
| Compras | 0 | 0 | 2 |

Ninguno cambió de mes. No hay pesajes, eventos de salud, nacimientos, partos, destetes, montas, desparasitaciones, muertes ni gastos de palma
con esta falla. Dos pesajes de la empresa 5 tienen una fecha futura por otra causa: se revisan aparte y **no** los toca esta migración.

## Qué cambia

- Resta un día a `cattle_expenses.expense_date` en esos 20 gastos de las empresas 5 y 6, para que coincida con el día de captura.
- Crea `cattle_expense_date_fixes_124`, con la fecha anterior y la nueva de cada uno. La usa el rollback.

No cambia montos ni otras columnas, otras empresas, totales por mes, permisos ni `crud_models`. La empresa 3 es de pruebas y se queda igual.
La migración se detiene sin cambiar nada si no encuentra exactamente 4 y 16 gastos, o si alguno viene de una factura.

## Parte 1: base de datos

Este cambio corrige filas que solo existen en producción, así que **no se aplica en LOCAL**: ahí se detendría porque no están esos gastos. El
ensayo es el dry run del paso 4. Corre todo desde `hosting3m-workspace/projects/agro-erp/database/migrations`, un paso a la vez.

1. **Estado ANTES (solo lectura).** Esperado: `STATE OK: before`. Con `STATE FAIL`, **detente**.

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 124_state_check.sql 2>&1 | tee ~/124_before.txt
   ```

2. **Respaldo:**

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_124.dump && ls -lh ~/backups/pre_124.dump'
   ```

3. **Comprobar que el respaldo se puede leer** (un número mayor que 0):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_124.dump | grep -c "TABLE DATA"'
   ```

4. **Dry run.** Muestra los 20 gastos (empresa, captura, fecha anterior y nueva) y lo revierte todo. Esperado: `124: OK, 20 expenses corrected` y
   `*** DRY RUN: 124 rolled back ***`. Con cualquier `ABORT`, **detente**: no se cambió nada.

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 124_fix_shifted_expense_dates.sql
   ```

5. **Aplicar.** Debe aparecer `*** 124 COMMITTED ***`.

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 124_fix_shifted_expense_dates.sql
   ```

6. **Estado DESPUÉS (solo lectura).** Esperado: `STATE OK: applied` y el bloque `FINGERPRINTS` igual al del paso 1, salvo que alguien haya
   registrado o editado un gasto entre los dos.

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 124_state_check.sql 2>&1 | tee ~/124_after.txt
   ```

## Rollback

Devuelve la fecha anterior a los 20 gastos. No borra nada. Se detiene si alguien editó la fecha de alguno después, para no perder ese cambio.

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 124_rollback.sql                  # dry run
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 124_rollback.sql    # aplicar
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 124_state_check.sql
```

## Pruebas hechas

En una base desechable (PostgreSQL 16) con tablas mínimas y datos ficticios:

- `124_tests.sql`, T1 a T5: corrige los 20, no toca los demás (otra empresa, 17:59, mismo día, otra fecha futura, captura posterior al arreglo),
  se puede repetir, el rollback devuelve las filas originales y se detiene ante una edición posterior.
- Ciclo completo con los comandos de este runbook: antes, dry run, aplicar, después, rollback.
- Se detiene si un gasto viene de una factura o si el conteo no es 4 y 16.
