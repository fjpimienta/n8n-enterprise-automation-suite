> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, en las empresas 3 y 10 no se podrán registrar conteos ni gastos de palma.

> **Estado (2026-12-29):** partes 1 y 2 completas en producción. Base: `STATE OK: applied`, huellas iguales, respaldo legible con 137 tablas. n8n: `v6/CRUD` importado y publicado, `No differences.` contra el archivo construido; pesaje, conteo y Personal del `hotel-erp` comprobados por el dueño.
> **Parte 3 (2027-01-02):** en un teléfono real, empresa 10: un conteo y un gasto capturados en modo avión y enviados al volver la señal; `offline_capture_ledger` muestra uno de cada uno. Antes de ese día no tenía registros: es probable que las pruebas anteriores hayan sido del chat. Faltan las demás filas de la tabla de la parte 3 (editar y borrar, gasto repetido, conteo cambiado, otro usuario).

# Runbook 130: conteos y gastos de palma sin señal

## Por qué

En la plantación no hay señal y hoy un conteo o un gasto solo se guarda con conexión. Además, si se pierde la respuesta y el usuario guarda otra vez,
queda registrado dos veces.

## Qué cambia

| Parte | Objeto | Cambio |
|---|---|---|
| 1 | `offline_capture_ledger` (tabla nueva) | Un renglón por empresa, usuario y registro enviado. Sin montos ni notas. Cerrada en `crud_models` |
| 1 | `sp_offline_capture` (nueva) y modelo `offline_capture` | Recibe lo capturado en el teléfono y lo registra **una sola vez**. Usa los procedimientos de siempre (080 y 081), con sus mismas reglas |
| 1 | `agri_row_census_history.census_date` (columna nueva) | El historial guarda el día del conteo, además del momento en que se registró. Los renglones viejos quedan vacíos |
| 1 | `sp_agri_record_row_census`, `fn_agri_row_census_history` | Los mismos de la 080, más esa columna |
| 2 | `v6/CRUD`, nodo `Build Query` | Una entrada nueva en `spConfigByModel` |
| 3 | Agro ERP, empresas 3 y 10 (los registros son de palma: en la práctica, la 10) | Conteo y gasto se capturan sin señal, quedan en «Pendientes» y el usuario los revisa y envía |

- ⚠️ **`v6/CRUD` es compartido** con todo Agro ERP y con la pantalla de Personal del Hotel ERP. La entrada solo agrega; no toca las demás.
- **El servidor pregunta antes de registrar** si la fecha tiene más de 30 días, si ya hay un gasto igual (categoría, monto, fecha y lugar) o si la fila cambió desde que
  se contó. Nada se reemplaza sin que el usuario lo confirme.
- La empresa y el usuario salen de la sesión comprobada, nunca del registro. Los roles son los de hoy: `ADMIN`, `OWNER` y `EDITOR`.
- Los cálculos y totales de gastos no cambian. Los montos pendientes quedan sin cifrar en el teléfono hasta que se envían (aceptado por el dueño, 2026-12-29).

## Parte 1: base de datos

**Primero en LOCAL y luego en producción, en la misma sesión.** En LOCAL son los mismos pasos sin `ssh vps '...'`. Corre todo desde
`hosting3m-workspace/projects/agro-erp/database/migrations`, un paso a la vez, y sigue solo si el resultado es el esperado.

0. **Pruebas, solo en LOCAL** (todo se revierte; usuarios, plantaciones y montos ficticios):

   ```sh
   for f in 130_offline_capture.sql 130_rollback.sql 130_tests.sql; do docker cp $f n8n-enterprise-db:/tmp/; done
   docker exec n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v palm=10 -v other=3 -U n8n_user -d hosting3m_db -f /tmp/130_tests.sql
   ```

   Esperado: `130 tests: ALL OK` y `ROLLBACK`.

1. **Estado ANTES (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 130_state_check.sql 2>&1 | tee ~/130_before.txt
   ```

   Esperado: `STATE OK: before`. Con `STATE FAIL`, **detente**: alguna función no es la del repositorio.

2. **Respaldo, y comprobar que se puede leer** (debe mostrar el tamaño y un número mayor que 0):

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_130.dump && ls -lh ~/backups/pre_130.dump && docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_130.dump | grep -c "TABLE DATA"'
   ```

3. **Dry run** (hace todo y lo revierte):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 130_offline_capture.sql
   ```

   Esperado: `130: OK` y `*** DRY RUN: 130 rolled back ***`. Con `ABORT`, **detente**: no se cambió nada.

4. **Aplicar:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 130_offline_capture.sql
   ```

   Debe terminar en `*** 130 COMMITTED ***`.

5. **Estado DESPUÉS (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 130_state_check.sql 2>&1 | tee ~/130_after.txt
   ```

   Esperado: `STATE OK: applied` y el bloque `FINGERPRINTS` igual al del paso 1, salvo que alguien haya registrado algo entre los dos.

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

[`OPERACION.md`](../../docs/OPERACION.md), sección 4, dice que el gateway no se importa desde esa guía porque es compartido. **Este runbook es la
excepción:** usa sus pasos con el workflow `v6/CRUD` y estas variables, fuera de las horas de captura:

```sh
DESCARGA="$HOME/Descargas/v6_CRUD.json"     # ajusta al nombre del archivo descargado
ARCHIVO=workflows/06-dynamic-crud-engine/v6/v6-crud.json
NODOS=("Build Query")
```

Si el PR todavía no está en `develop`, `develop.json` no trae el cambio: en el paso 2 de la guía usa la rama del PR (`git show origin/<rama-del-PR>:"$ARCHIVO" > "$B/develop.json"`).


- Producción contra `main` debe decir `No differences.` Si no, **detente**: hay un cambio hecho a mano.
- El respaldo contra `NUEVO.json` debe marcar **solo** `Build Query`.
- Después de publicar, la descarga nueva contra `NUEVO.json` debe decir `No differences.`
- Comprueba enseguida, **antes de publicar la pantalla**, que lo demás siga igual:
  1. Agro ERP, empresa 3: abre Censo Biológico y registra un pesaje a un animal de prueba.
  2. Agro ERP, empresa 10: registra un conteo y un gasto de prueba. Todavía usan el camino anterior.
  3. **Hotel ERP: abre Personal.** La lista debe cargar.

## Parte 3: pantalla (solo si las Partes 1 y 2 están OK)

Lleva `develop` a `main` ([`OPERACION.md`](../../docs/OPERACION.md), sección 2). Prueba en un teléfono, **solo en la empresa 10**. Antes, con señal, entra a
«Preparar para salir sin señal» y toca **Actualizar datos**: la copia anterior no trae las categorías de gasto.

| Prueba | Esperado |
|---|---|
| Modo avión. Cuenta dos filas y registra un gasto | Aviso «Tienes 3 registros sin enviar». La fila muestra «Pendiente» |
| En «Pendientes», edita un conteo y borra el otro | Cambian ahí mismo; nada se ha enviado |
| Quita el modo avión y toca **Enviar** | Desaparecen de «Pendientes». El conteo y el gasto quedan una sola vez, con el día en que se capturaron |
| Repite el mismo gasto (mismo lugar, monto y fecha) | Avisa que ya hay uno igual y no lo registra hasta confirmar. **Bórralo sin confirmar** |
| Sin señal, cuenta una fila. Desde otro equipo, registra otro número en esa fila. Envía | Muestra los dos números y pregunta |
| Cuenta sin señal, cierra sesión y vuelve a entrar con el mismo usuario | El registro sigue en «Pendientes». Con otro usuario no aparece |

Los gastos de prueba se anulan desde **Gastos registrados** con un usuario ADMIN.

Registros recibidos (solo lectura, sin montos):

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -U n8n_user -d hosting3m_db' <<'SQL'
SELECT id_company, kind, accepted, count(*) FROM offline_capture_ledger GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
SQL
```

## Rollback

Siempre en este orden: pantalla, n8n y base.

- **Pantalla:** un PR con `OFFLINE_CAPTURE_ENABLED_COMPANIES = []` y su release. Conteo y gasto vuelven al camino anterior. Lo pendiente se queda en el teléfono y
  no se puede enviar hasta encenderla otra vez; pide antes a los usuarios que lo envíen.
- **n8n:** vacía el lienzo, importa el respaldo, **Save** y **Publish**.
- **Base:** cierra el modelo, desactiva la función y regresa las dos funciones del conteo a la 080. No borra nada:

  ```sh
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 130_rollback.sql                  # dry run
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 130_rollback.sql    # aplicar
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 130_state_check.sql
  ```

## Pruebas hechas (nada contra LOCAL ni producción)

- **Base desechable (PostgreSQL 16) con tablas mínimas y las migraciones 080 y 081 del repositorio:** `130_tests.sql` (T1 a T10: datos incompletos, roles, otra
  empresa, repetidos, preguntas, conteo atrasado y rollback), el ciclo antes, dry run, aplicar, rollback y aplicar otra vez, y ocho envíos simultáneos del mismo
  gasto: se registró uno.
- **Gateway:** `test_v6_panel_sp.mjs` y `test_agri_sale_sp.mjs` ejecutan el código real de `Build Query`.
- **Navegador (pantalla de teléfono) con esa base y el código real de `Build Query`:** capturar sin red, enviar con la respuesta perdida, reintentar sin duplicar, y
  confirmar un gasto repetido y un conteo que cambió.
- **Teléfono real:** probado por el dueño el 2026-12-29, sin fallas.
- **No probado:** n8n completo, la copia de producción y el registro de gastos desde WhatsApp después del cambio.

## Límites

- Sin señal no se pueden cambiar los puntos de plantación, dar de alta filas, ver montos ni subir facturas XML.
- Si vas a subir el XML de una factura, no captures aquí ese gasto: quedaría doble. La pantalla lo avisa, pero el servidor no puede detectarlo.
- La 080 no debe volver a aplicarse sola después de la 130: quitaría el día del conteo del historial.
