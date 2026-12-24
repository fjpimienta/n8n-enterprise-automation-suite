> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (base de datos, verificada con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación. Este cambio no trae pantallas ni workflows: la Parte 2 (n8n) y la Parte 3 (frontend) no aplican.

> **Estado: APLICADA en producción el 2026-12-24 (PostgreSQL 15.20) y verificada: `STATE OK: applied`, 7 valores cifrados de nuevo, las cuatro
> huellas `DATA` iguales antes y después, y `RESPALDO OK`.** La Parte 1 está completa; no la repitas (la migración se detiene si ya está aplicada).

# Runbook 122 — rotación de la clave que cifra CURP, RFC y NSS

## Por qué

La clave de pgcrypto estaba en texto plano en `011_livestock_producers.sql`, en un repositorio público. Se considera comprometida.
Quitarla del archivo no basta: sigue en el historial de git. Por eso se cambia la clave y se vuelve a cifrar todo.

La clave sola no expone datos: hace falta además una copia de la base. **Los respaldos anteriores a la 122 siguen abriéndose con la clave
publicada**, así que hay que guardarlos con acceso restringido.

## Qué cambia

| Objeto | Cambio |
|---|---|
| `agro_private.pii_keys` | tabla nueva en un esquema privado, sin permisos para `PUBLIC`. La clave nueva se genera dentro de la base: nadie la ve ni la escribe. **Nunca se registra en `crud_models`.** |
| `agro_private.pii_key_objects` | texto anterior de los objetos reemplazados, para el rollback |
| columnas `*_enc` de `public` | se descifran con la clave actual y se cifran con la nueva; ninguna otra columna cambia |
| `fn_pii_key()` | lee la clave activa de la tabla; sin permiso de ejecución para `PUBLIC` |
| vistas que llevan la clave escrita (`view_employee_credentials`) | llaman a `fn_pii_key()`; mismas columnas y permisos |
| `trigger_manage_credentials()` (disparador de esa vista) | mismo código, con `fn_pii_key()` en lugar de la clave |
| permisos de `backup_readonly_user` | puede leer `agro_private` y ejecutar `fn_pii_key()`. Sin eso, `pg_dump` con ese usuario se detendría en el esquema nuevo. No gana acceso: ya podía leer la clave anterior y las vistas descifradas |
| `011_livestock_producers.sql` | ya no lleva la clave (valor de ejemplo) y se detiene si la función ya existe |

No cambian: las columnas `*_hash`, el gateway, `crud_models`, los workflows ni las pantallas. La clave es una para toda la base, así que la
rotación cubre todas las empresas. Ninguna fila cambia de empresa.

**`employee_credentials`, su vista y su disparador no están versionados en el repositorio.** Su definición se leyó en producción el 2026-12-24 (sin
la clave). La migración se detiene, sin cambiar nada, si encuentra algo que no sabe convertir: otra función o un workflow de n8n con la clave escrita, un valor que no abre
con la clave actual, una columna cifrada con otro nombre u otro rol sin superusuario que lea datos descifrados (no cuenta uno que herede de `n8n_user`: conserva su acceso).

**Lo que no puede detectar:** un programa fuera de esta base que cifre con la clave anterior. Los workflows de n8n viven en otra base (`n8n_db`):
los revisa el paso 2.

**Falla que ya existía y no se corrige aquí:** `trigger_manage_credentials()` asigna columnas (`curp_enc`, `nss_enc`, `nss_hash`) que la vista no
tiene, así que toda alta o edición por `view_employee_credentials` termina en error (`record "new" has no field "curp_enc"`), antes y después de la
122. Reproducido en local.

## Parte 1 — base de datos

**Primero en LOCAL y luego en producción, en la misma sesión.** En LOCAL son los mismos pasos sin `ssh vps '...'`. Cada ambiente genera su propia clave.

Ejecuta los comandos desde `hosting3m-workspace/projects/agro-erp/database/migrations`. Haz un paso a la vez y sigue solo si el resultado es el
esperado. Ningún comando muestra la clave, una CURP ni un RFC.

1. **Estado ANTES (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 122_state_check.sql 2>&1 | tee ~/122_before.txt
   ```

   Esperado: `STATE OK: before`. En «WHERE THE KEY IS EMBEDDED» deben salir solo `fn_pii_key()`, `trigger_manage_credentials()` y
   `view_employee_credentials`. Si sale otra función o dice `FAIL`, **detente**. (Ejecutado el 2026-12-24: OK; 4 + 1 CURP, 1 NSS y 1 CURP de fierro.)

2. **Workflows de n8n (solo lectura, no muestra la clave):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -q -v ON_ERROR_STOP=1 -v n8n_db=n8n_db -U n8n_user -d hosting3m_db' < 122_n8n_check.sql
   ```

   Esperado: varios workflows leídos, ninguno con la clave y 0 versiones guardadas con ella. Si aparece alguno activo, **detente**: después de la
   rotación escribiría datos que nadie podría leer.

3. **Espacio y respaldo completo.** La ruta queda en el servidor y no se borra hasta terminar:

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_122.dump && ls -lh ~/backups/pre_122.dump'
   ```

4. **Comprobar que el respaldo se puede leer:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_122.dump | grep -c "TABLE DATA"'
   ```

   Debe ser un número mayor que 0.

5. **Dry run** (hace todo y lo revierte; bloquea por un momento la escritura en las tablas de productores, fierros y empleados):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 122_rotate_pii_key.sql
   ```

   Esperado: `122: preconditions OK`, una línea por columna, `122: OK` y `*** DRY RUN: 122 rolled back ***`. Los conteos deben coincidir con
   los del paso 1. Con cualquier `ABORT`, **detente**: no se cambió nada.
   Corre también aquí el comando del paso 8: debe decir `RESPALDO OK` **antes** de aplicar, para poder comparar después.

6. **Aplicar:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 122_rotate_pii_key.sql
   ```

   Debe terminar en `*** 122 COMMITTED ***`.

7. **Estado DESPUÉS (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 122_state_check.sql 2>&1 | tee ~/122_after.txt
   ```

   Esperado: `STATE OK: applied`. Las líneas `DATA` deben ser iguales a las del paso 1 (mismos conteos y huellas), salvo que alguien haya
   editado un productor. La huella de la clave debe ser distinta.

8. **Comprobar que los respaldos con `backup_readonly_user` siguen funcionando** (solo lectura, no guarda nada):

   ```sh
   ssh vps 'docker exec n8n-enterprise-db sh -c "pg_dump -U n8n_user --role=backup_readonly_user -d hosting3m_db >/dev/null && echo RESPALDO OK"'
   ```

## Rollback

Solo si algo dejó de leer CURP o RFC. **Vuelve a poner en uso la clave publicada.** Conserva lo capturado después de la 122 y no borra nada.

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 122_rollback.sql                  # dry run
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 122_rollback.sql    # aplicar
ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 122_state_check.sql
```

Después se puede aplicar la 122 otra vez: genera otra clave.

## Pruebas locales

`122_tests.sql` corre en una base desechable cuyo nombre contenga `test` o `rehearsal`, con las migraciones 011, 018 y 028, sin la 122 y sin `employee_credentials`:

```sh
psql -X -v ON_ERROR_STOP=1 -d <base_rehearsal> -f 122_tests.sql    # "29 assertions passed"; los ABORT 122 que imprime son casos esperados
```

También se probó el ciclo completo con commits (antes, dry run, aplicar, rollback, aplicar de nuevo) y un respaldo restaurado en otra base, donde
los datos se siguen leyendo.

## Límites

- `n8n_user` es superusuario: quien pueda ejecutar SQL con esa cuenta puede leer la clave. Sacarla de la base (KMS) es otro trabajo.
- Los respaldos hechos después de la 122 llevan la clave nueva junto con los datos: guárdalos con acceso restringido.
- `curp_hash` y `rfc_hash` son SHA-256 sin sal, así que se pueden adivinar por fuerza bruta. No cambia aquí porque afecta la detección de
  duplicados.
