> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, la pantalla nueva falla en producción.

# H017: corte de caja por turno

Qué instala: la tabla `hotel_shift_cuts`, la función `hotel_shift_state`, la vista `vw_hotel_shift_open` y dos modelos del gateway `v5`
(`hotel_shift_cuts` y `hotel_shift_open`). Las reglas del cálculo están al inicio de `H017_shift_cash_cuts.sql`. **Nada de esto se ha ejecutado en
producción**: se probó en un PostgreSQL 16 desechable (`H017_tests.sql`) y con los nodos reales del gateway (`npm test` en
`workflows/06-dynamic-crud-engine/v5/tests`).

Requisitos: H010, H013, H015 y H016 aplicadas (lo comprueba el propio script). No cambia ninguna fila existente.

Si el frontend llegara antes que las partes 1 y 2, la pantalla diría «El corte de caja aún no está habilitado en el servidor»; el resto del sistema no se afecta.

**Se hace en la computadora del dueño**, en la carpeta del repositorio. No ejecutes la parte 1 en el minuto :00, :15, :30 o :45 (tareas de n8n).

## Parte 1. Base de datos

1. Prepara la terminal. Escribe tus valores solo ahí, nunca en un archivo del repositorio:

   ```bash
   VPS=<ALIAS_SSH>; CONT=<DB_CONTAINER>; DBU=<DB_USER>; DBN=<DB_NAME>
   git fetch origin
   h017() { f="$1"; shift; git show "origin/develop:hosting3m-workspace/projects/hotel-erp/database/proposals/$f" | ssh "$VPS" "docker exec -i $CONT psql -X -U $DBU -d $DBN -v ON_ERROR_STOP=1 $* -f -"; }
   ```

2. **Respaldo** (queda en el servidor, fuera del repositorio):

   ```bash
   ssh "$VPS" "umask 077; mkdir -p ~/backups && docker exec $CONT pg_dump -U $DBU -Fc $DBN > ~/backups/pre_h017.dump && ls -lh ~/backups/pre_h017.dump && docker exec -i $CONT pg_restore --list < ~/backups/pre_h017.dump | wc -l"
   ```

   El archivo no debe estar vacío y el último número debe ser mayor que cero.

3. **Estado antes.** Debe terminar en `before`:

   ```bash
   h017 H017_state_check.sql -v company=1 -v expect=before
   ```

4. **Simulación y ensayo.** El primero debe terminar en `H017 DRY RUN` y el segundo en `H017 REHEARSAL`. Ninguno guarda nada:

   ```bash
   h017 H017_shift_cash_cuts.sql
   h017 H017_shift_cash_cuts.sql -v rehearse=true
   ```

5. **Aplicar.** Debe terminar en `H017 COMMITTED` y el estado en `applied`, con `triggers = 4` y `models_enabled = 2`:

   ```bash
   h017 H017_shift_cash_cuts.sql -v apply=true
   h017 H017_state_check.sql -v company=1 -v expect=applied
   ```

   Si algún paso muestra `ERROR` o `ABORT`, no se guardó nada: detente y manda el texto.

## Parte 2. n8n y Cloudflare

1. En n8n abre `v5/CRUD`, **⋯ → Download**, y guárdalo en `~/Descargas` como `v5-antes.json`. Es también el respaldo.
2. Genera el archivo completo para importar:

   ```bash
   chmod 600 ~/Descargas/v5-antes.json
   W=workflows/06-dynamic-crud-engine/v5
   git show origin/main:$W/v5-crud.json > /tmp/v5-main.json
   git show origin/develop:$W/v5-crud.json > /tmp/v5-develop.json
   git show origin/develop:$W/workflow_import_tools.py > /tmp/wf_tools.py
   python3 -I /tmp/wf_tools.py compare ~/Descargas/v5-antes.json /tmp/v5-main.json \
     && python3 -I /tmp/wf_tools.py build ~/Descargas/v5-antes.json /tmp/v5-develop.json ~/Descargas/v5-nuevo.json --nodes "Model Allowlist" "Build Query" "Normalize Data" \
     && chmod 600 ~/Descargas/v5-nuevo.json \
     && python3 -I /tmp/wf_tools.py compare /tmp/v5-develop.json ~/Descargas/v5-nuevo.json --no-placeholders
   ```

   Debe decir `No differences.` dos veces. Si la primera comparación muestra diferencias, producción tiene un cambio que no está en el repositorio: detente.

3. En n8n, dentro de `v5/CRUD`: haz clic en el lienzo, **Ctrl+A**, **Supr**, **⋯ → Import from file…**, elige `v5-nuevo.json`, **Save** y **Publish**.
4. Descárgalo otra vez como `v5-despues.json` y comprueba:

   ```bash
   chmod 600 ~/Descargas/v5-despues.json
   python3 -I /tmp/wf_tools.py compare ~/Descargas/v5-nuevo.json ~/Descargas/v5-despues.json --meta
   ```

   Debe decir `No differences.`
5. **Cloudflare:** en la regla «Block v5 CRUD except hotel models» agrega `hotel_shift_cuts` y `hotel_shift_open` (quedan 18 modelos, iguales a los del
   nodo `Model Allowlist`).
6. **Comprobación.** Abre el Hotel ERP y confirma que el Panel y Reservas cargan como siempre. Después, con la dirección de `v5` que usa el sistema:

   ```bash
   curl -s -w '\nHTTP %{http_code}\n' -X POST "<URL_CRUD_V5>/hotel_shift_open" -H 'Content-Type: application/json' -d '{"operation":"getall"}'
   ```

   Sin sesión debe responder 403 con `message` en JSON. Una página HTML de Cloudflare significa que falta el paso 5; `MODEL_NOT_ALLOWED`, que falta publicar en n8n.

## Parte 3. Pantalla (solo si 1 y 2 están bien)

Release `develop` → `main`. Después, en **Corte de caja**, haz el primer corte: cuenta el efectivo y guarda. Ese corte solo registra el fondo inicial.

## Regresar

- **Pantalla:** revertir el commit.
- **n8n:** vacía el lienzo, importa `v5-antes.json`, **Save** y **Publish**.
- **Base:** `h017 H017_rollback.sql` (simulación) y `h017 H017_rollback.sql -v apply=true`. Apaga los dos modelos y conserva la tabla y todos los cortes. Para
  encender de nuevo: `h017 H017_rollback.sql -v enable=true -v apply=true`.

Al terminar, borra los tres archivos `v5-*.json` de `~/Descargas` (conserva `v5-antes.json` unos días) y anota el estado en [`README.md`](README.md).
