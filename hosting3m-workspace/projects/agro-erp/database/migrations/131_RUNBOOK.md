> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, en la empresa 3 no se podrán registrar pesajes, sanidad, partos ni gastos de ganado desde la pantalla.

> **Estado (2027-01-02):** parte 1 aplicada en producción: `STATE OK: applied`, huellas iguales, respaldo legible (2.1 MB, 138 tablas). Antes, el dueño corrió las 74 pruebas y el ciclo aplicar, rollback y aplicar en una base de pruebas en su equipo. La parte 2 no lleva cambios: solo se comprueba. Parte 3: pantalla publicada el mismo día (PR #1750, release #1753) y probada por el dueño en un teléfono, empresa 3; ver «Pruebas hechas».

# Runbook 131: ganado sin señal (pesajes, sanidad, gastos y partos)

## Por qué

En el corral no hay señal y hoy estos registros solo se guardan con conexión. La 130 ya resolvió lo mismo para palma. Además, un pesaje de un día anterior
reemplaza hoy al peso más reciente del animal, y sin señal los registros atrasados serán comunes.

## Qué cambia

| Parte | Objeto | Cambio |
|---|---|---|
| 1 | `sp_offline_capture` | Cuatro tipos nuevos: pesaje, sanidad, gasto y parto. Palma sigue igual |
| 1 | `offline_capture_ledger` | Su `CHECK` de tipo acepta los cuatro |
| 1 | ⚠️ `update_current_weight()` (disparador de `cattle_weight_logs`) | Un pesaje de un día anterior queda en el historial, pero **ya no cambia el peso actual**. Uno con fecha futura (error de captura) no impide que los siguientes lo cambien. Vale para todas las empresas y canales: pantalla, chat y WhatsApp. Los pesos guardados no se recalculan |
| 1 | `offline_livestock_backup_131` (tabla nueva) | Código anterior de las dos funciones, para el rollback. Cerrada en `crud_models` |
| 2 | n8n | **Nada.** El gateway ya recibe los tipos nuevos con la entrada de la 130 |
| 3 | Agro ERP, empresa 3 | Pesar, Sanidad y Registrar gasto se capturan sin señal y quedan en «Pendientes» |

- **La empresa y el usuario salen de la sesión**, nunca del registro. El animal y el evento de sanidad ligado al gasto deben ser de esa empresa. Una empresa de palma se rechaza.
- **Los roles son los de hoy:** se leen de `allowed_roles_insert` de `cattle_weight_logs`, `cattle_health_logs`, `cattle_expenses` y `register_birth_panel`.
- **El servidor pregunta** si la fecha tiene más de 30 días, si ya hay un registro igual (mismo animal, día y datos) o si el animal ya salió del hato.
- **Gemelos iguales:** si en los últimos 5 minutos se registró un parto igual (madre, fecha, sexo y peso), pregunta en vez de darlo por guardado. Un reenvío del mismo
  registro no pregunta ni se duplica.
- El parto usa el procedimiento de siempre (128). Los montos pendientes quedan sin cifrar en el teléfono hasta enviarse (aceptado por el dueño, 2026-12-29).

## Parte 1: base de datos

**Primero en LOCAL y luego en producción, en la misma sesión.** En LOCAL son los mismos pasos sin `ssh vps '...'`. Corre todo desde
`hosting3m-workspace/projects/agro-erp/database/migrations`, un paso a la vez, y sigue solo si el resultado es el esperado.

0. **Pruebas, solo en LOCAL** (todo se revierte; usuarios, animales y montos ficticios):

   ```sh
   for f in 131_offline_livestock.sql 131_rollback.sql 131_tests.sql; do docker cp $f n8n-enterprise-db:/tmp/; done
   docker exec n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v ranch=3 -v other=10 -U n8n_user -d hosting3m_db -f /tmp/131_tests.sql
   ```

   Esperado: `131 tests: ALL OK` y `ROLLBACK`.

1. **Disparadores actuales (solo lectura).** Su código no está en el repositorio; guarda la salida:

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -At -U n8n_user -d hosting3m_db' <<'SQL' | tee ~/131_triggers.txt
   SELECT c.relname, t.tgname, pg_get_functiondef(t.tgfoid) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    WHERE NOT t.tgisinternal AND c.relname IN ('cattle_weight_logs', 'cattle_health_logs', 'cattle_expenses') ORDER BY 1, 2;
   SQL
   ```

   Esperado: en `cattle_weight_logs`, un solo disparador con `update_current_weight()`, que solo actualiza `current_weight_kg` del animal. Si es distinto, la
   migración aborta sola en el paso 4: manda esta salida antes de seguir.

2. **Estado ANTES (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 131_state_check.sql 2>&1 | tee ~/131_before.txt
   ```

   Esperado: `STATE OK: before`. Muestra también los roles que podrán registrar cada tipo. Con `STATE FAIL`, **detente**.

3. **Respaldo, y comprobar que se puede leer** (debe mostrar el tamaño y un número mayor que 0):

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_131.dump && ls -lh ~/backups/pre_131.dump && docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_131.dump | grep -c "TABLE DATA"'
   ```

4. **Dry run** (hace todo y lo revierte):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 131_offline_livestock.sql
   ```

   Esperado: `131: OK` y `*** DRY RUN: 131 rolled back ***`. Con `ABORT`, **detente**: no se cambió nada.

5. **Aplicar:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 131_offline_livestock.sql
   ```

   Debe terminar en `*** 131 COMMITTED ***`.

6. **Estado DESPUÉS (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 131_state_check.sql 2>&1 | tee ~/131_after.txt
   ```

   Esperado: `STATE OK: applied` y el bloque `FINGERPRINTS` igual al del paso 2, salvo que alguien haya registrado algo entre los dos.

## Parte 2: n8n (no se importa nada)

Comprueba, **antes de publicar la pantalla**, que lo demás siga igual:

1. Agro ERP, empresa 3: registra un pesaje de hoy a un animal de prueba. Su peso actual cambia.
2. Al mismo animal, registra un pesaje de ayer con otro peso. Queda en el historial y **el peso actual no cambia**.
3. Agro ERP, empresa 10: registra un conteo de prueba. Se guarda como antes.

## Parte 3: pantalla (solo si las Partes 1 y 2 están OK)

Marca el PR como listo, mergéalo a `develop` y lleva `develop` a `main` ([`OPERACION.md`](../../docs/OPERACION.md), sección 2). Prueba en un teléfono, **solo en la
empresa 3**. Antes, con señal, entra a «Preparar para salir sin señal» y toca **Actualizar datos**.

| Prueba | Esperado |
|---|---|
| Modo avión. En el Censo Biológico: pesa un animal, registra una vacuna y un parto. En el tablero, registra un gasto | Aviso «Tienes 4 registros sin enviar» |
| En «Pendientes», edita el peso y borra la vacuna | Cambian ahí mismo; nada se ha enviado |
| Quita el modo avión y toca **Enviar** | Desaparecen de «Pendientes». Cada uno queda una sola vez, con su día. La cría aparece ligada a su madre |
| Registra dos partos de la misma madre con el mismo sexo, fecha y peso | El segundo pregunta. Al confirmar, quedan dos crías |
| Repite el mismo gasto (categoría, monto, fecha y animal) | Avisa que ya hay uno igual. **Bórralo sin confirmar** |
| Captura sin señal, cierra sesión y vuelve a entrar con el mismo usuario | El registro sigue en «Pendientes». Con otro usuario no aparece |

Registros recibidos (solo lectura, sin montos):

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -U n8n_user -d hosting3m_db' <<'SQL'
SELECT id_company, kind, accepted, count(*) FROM offline_capture_ledger GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
SQL
```

## Rollback

Siempre en este orden: pantalla y base.

- **Pantalla:** un PR con `OFFLINE_LIVESTOCK_CAPTURE_ENABLED_COMPANIES = []` y su release. Los formularios de ganado vuelven al camino anterior y palma no cambia. Lo
  pendiente todavía se puede enviar desde «Pendientes» mientras la base siga en la 131; pide que lo envíen antes de regresar la base.
- **Base:** regresa el código guardado de las dos funciones. No borra registros:

  ```sh
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 131_rollback.sql                  # dry run
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 131_rollback.sql    # aplicar
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 131_state_check.sql
  ```

  Para regresar también la 130, primero va este rollback y después el suyo.

## Pruebas hechas

- **Base desechable (PostgreSQL 16; producción usa 15) con tablas mínimas, y 067, 080, 081, 082 y 130 del repositorio:** `131_tests.sql` (roles, otra empresa, datos
  incompletos, repetidos, preguntas, gemelos iguales, pesaje atrasado, pesaje con fecha futura y rollback); el ciclo antes, dry run, aplicar, rollback y aplicar otra vez, con huellas iguales; las pruebas de
  palma de la 130 sobre la 131; seis envíos simultáneos del mismo pesaje: se registró uno; y un disparador distinto del esperado: la migración aborta. El 2027-01-02 se repitió con el código exacto del disparador de producción.
- **Pantalla:** build, lint y pruebas unitarias de `agro-erp`.
- **Base de pruebas con PostgreSQL 15 y la estructura real de producción (2027-01-02):** las 74 pruebas, con el procedimiento real de partos. Sin Docker LOCAL: contenedor
  `pgvector/pgvector:0.8.7-pg15-bookworm` sin red, `pg_dump --schema-only` y los datos de `crud_models`, y las empresas 3 y 10 ficticias.
- **Teléfono real, empresa 3 (dueño, 2027-01-02):** pesaje, vacuna, parto y gasto capturados en modo avión; pesaje editado y vacuna borrada antes de enviar; los tres restantes quedaron una sola
  vez en `offline_capture_ledger`. El segundo parto igual preguntó y se confirmó como gemelo; el gasto repetido preguntó y se borró; lo pendiente siguió después de cerrar sesión.
  Salieron tres correcciones de pantalla (#1754, #1755 y #1756, release #1758), entre ellas un error 504 al abrir la app sin señal poco después de un release.
- **No probado:** otro usuario en el mismo teléfono.

## Límites

- Sin señal no se pueden dar de alta animales, vender, dar de baja, editar la ficha ni ligar un gasto a un evento de sanidad. No se ven los gastos del animal.
- El peso que muestra la lista no cambia hasta enviar el pesaje.
- Dos pesajes del mismo día: vale el último que se registró, como hoy.
- Un pesaje con fecha futura, que el formulario en línea de las demás empresas todavía acepta, sí cambia el peso actual al registrarse, como hoy; el siguiente pesaje lo corrige.
- No vuelvas a aplicar la 130 sola después de la 131: quitaría los tipos de ganado.
