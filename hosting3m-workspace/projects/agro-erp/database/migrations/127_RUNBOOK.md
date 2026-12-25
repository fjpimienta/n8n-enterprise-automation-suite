> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (base de datos, verificada con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación. La Parte 2 (n8n) no aplica: este cambio no toca workflows.

> **Estado: COMPLETO en producción (2026-12-25), salvo la prueba en pantalla.** Resultados al final.

# Runbook 127: la venta directa desde el censo, solo para el administrador

## Por qué

El botón del camión en **Censo Biológico** vende al animal en ese momento, sin autorización, precio ni guía. El servidor lo acepta de un
`ADMIN` y también de un `EDITOR`. Ocultar el botón no basta: solo el gateway puede impedirlo.

## Qué cambia

| Parte | Objeto | Cambio |
|---|---|---|
| 1 | `crud_models`, modelo `salida_ganado` | `allowed_roles_insert` pasa de `ADMIN,EDITOR` a `ADMIN` |
| 3 | Pantalla Censo Biológico | El botón solo lo ve el `ADMIN` de la empresa activa, y la ventana avisa que no guarda precio ni guía |

Es un solo valor de una sola fila. No cambian tablas, funciones, animales, ventas ni filtros por empresa. El gateway lee `crud_models` en cada
petición, así que no hay que reiniciar nada. Aplica a todas las empresas. Las ventas pedidas con el asistente y aprobadas en Autorizaciones no usan
este modelo y siguen igual.

## Parte 1: base de datos

**Primero en LOCAL y luego en producción, en la misma sesión.** En LOCAL son los mismos pasos sin `ssh vps '...'`. Corre todo desde
`hosting3m-workspace/projects/agro-erp/database/migrations`, un paso a la vez, y sigue solo si el resultado es el esperado.

0. **Pruebas, solo en LOCAL y antes de aplicar** (todo se revierte):

   ```sh
   docker cp 127_direct_sale_admin_only.sql n8n-enterprise-db:/tmp/
   docker cp 127_rollback.sql n8n-enterprise-db:/tmp/
   docker cp 127_tests.sql n8n-enterprise-db:/tmp/
   docker exec n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db -f /tmp/127_tests.sql
   ```

   Esperado: `127 tests: ALL OK` y `ROLLBACK`. Antes del último `OK` sale un `ERROR: ABORT`: es parte de la prueba T7.

1. **Estado ANTES (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 127_state_check.sql 2>&1 | tee ~/127_before.txt
   ```

   Esperado: `STATE OK: before`. Con `STATE FAIL`, **detente**.

2. **Respaldo, y comprobar que se puede leer** (debe mostrar el tamaño y un número mayor que 0):

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_127.dump && ls -lh ~/backups/pre_127.dump && docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_127.dump | grep -c "TABLE DATA"'
   ```

3. **Dry run** (hace todo y lo revierte):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 127_direct_sale_admin_only.sql
   ```

   Esperado: `127: OK` y `*** DRY RUN: 127 rolled back ***`. Con `ABORT`, **detente**: no se cambió nada.

4. **Aplicar:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 127_direct_sale_admin_only.sql
   ```

   Debe terminar en `*** 127 COMMITTED ***`.

5. **Estado DESPUÉS (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 127_state_check.sql 2>&1 | tee ~/127_after.txt
   ```

   Esperado: `STATE OK: applied` y la misma huella (`models` y `md5`) del paso 1.

**Entre la Parte 1 y la 3**, un `EDITOR` todavía ve el botón, pero al confirmar recibe un aviso de error y el animal no cambia.

## Parte 3: pantalla (solo si la Parte 1 está OK)

Lleva `develop` a `main` ([`OPERACION.md`](../../docs/OPERACION.md), sección 2) y comprueba en la empresa de pruebas (3):

| Con | Esperado |
|---|---|
| Una cuenta `EDITOR` | El botón del camión no aparece |
| Una cuenta `ADMIN` | El botón aparece; abre la ventana, lee el aviso de precio y guía, y **cierra sin confirmar** |

## Rollback

Un `EDITOR` vuelve a poder vender directo. No borra nada.

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 127_rollback.sql                  # dry run
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 127_rollback.sql    # aplicar
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 127_state_check.sql
```

La pantalla se regresa revirtiendo el PR.

## Pruebas hechas

En una base desechable (PostgreSQL 16) con `crud_models` mínima y la fila de la migración 003: `127_tests.sql` (T1 a T7) y el ciclo completo antes,
dry run, aplicar, rollback y aplicar otra vez.

**Resultados del 2026-12-25:**

| Paso | Resultado |
|---|---|
| Pruebas en LOCAL (copia de producción) | T1 a T7 `OK` |
| Respaldo de producción | Legible, 135 tablas con datos |
| Aplicar en LOCAL y en producción | `127 COMMITTED` |
| Estado después, producción | `STATE OK: applied`; 104 modelos y la misma huella que antes |
| Release #1576 | Publicado; cambió el nombre de `main-*.js` |
| Botón con `EDITOR` y con `ADMIN`, empresa 3 | **Pendiente** |

## Fuera de este cambio

- **El botón de editar (el lápiz) también permite poner "Vendido", "Muerto" o "Baja"** a cualquier rol que edite animales, sin pasar por las reglas
  sanitarias ni dejar movimiento. Es un camino aparte (`update` de `cattle_livestock`) y esta migración no lo cierra.
- Las ventas directas que ya hizo un `EDITOR` no se tocan.
