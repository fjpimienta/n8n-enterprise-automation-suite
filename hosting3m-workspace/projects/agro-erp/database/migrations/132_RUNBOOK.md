> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación. Aquí el frontend no cambia, pero si n8n se importa antes que la base, **WhatsApp deja de contestar en todas las empresas**.

> **Estado (2027-01-02):** partes 1 y 2 aplicadas en producción por el dueño: `STATE OK: applied`, huellas iguales, respaldo legible (2.1 MB, 139 tablas) y el workflow publicado, con `No differences.` antes de publicar.
> La parte 3 pasó, salvo la prueba de un día para otro, que sigue pendiente. No depende de la 131.

# Runbook 132: WhatsApp procesa cada mensaje una sola vez

## Por qué

WhatsApp ya guarda en el teléfono lo que se escribe sin señal y lo manda solo al volver la red. Quedan dos problemas del lado del servidor: Meta puede entregar el mismo
mensaje más de una vez, y el asistente registra los eventos rutinarios sin preguntar; y un mensaje que Meta entrega al servidor otro día
queda con la fecha en que llegó.

⚠️ **No promete el día en que se escribió.** La hora que manda Meta parece ser la de cuando recibe el mensaje; [su documentación](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/text)
no habla de la hora de escritura. Si es así, lo escrito sin señal queda con el día en que salió del teléfono. Se decide con la prueba de la Parte 3.

## Qué cambia

| Parte | Objeto | Cambio |
|---|---|---|
| 1 | `agro_whatsapp_messages` (tabla nueva) | Huella del id de cada mensaje y dos horas. Sin teléfono, texto, usuario ni empresa. Cerrada en `crud_models` |
| 1 | `sp_whatsapp_message_begin`, `fn_whatsapp_date_note` (nuevas) | Deciden si el mensaje es nuevo y arman el aviso de la fecha |
| 1 | `pending_user_query.sent_at` (columna nueva) | La pregunta que esperó a que el usuario eligiera la UPP conserva su propio día |
| 2 | `v6/WhatsApp Agent Catlte` | 2 nodos nuevos al inicio y 3 nodos con `parameters` cambiados |

- ⚠️ **Aplica a todas las empresas que usan WhatsApp:** hay un solo número y un solo workflow, sin interruptor por empresa.
- **Un repetido termina sin contestar:** la primera entrega ya contestó. Vale igual para notas de voz. Si la primera falló a medias, el usuario debe escribirlo otra vez.
- **Va antes de resolver la empresa**, para que un repetido tampoco cambie la empresa elegida. No lee ni escribe datos de ninguna empresa; después, la empresa se resuelve y se valida como hoy.
- **El aviso de otro día empieza con `[ESCRITO SIN CONEXIÓN el …`**, igual que en el chat (129): es el texto que nombran `log_cattle_weight` y `log_health_event`.
- **Prompts:** se revisaron los dos agentes, en WhatsApp y en Chat Web. No cambian: el aviso va en el mensaje, igual que en el chat desde la 129.

## Parte 1: base de datos

**Primero en LOCAL y luego en producción, en la misma sesión.** En LOCAL son los mismos pasos sin `ssh vps '...'`. Corre todo desde
`hosting3m-workspace/projects/agro-erp/database/migrations`, un paso a la vez, y sigue solo si el resultado es el esperado.

0. **Pruebas, solo en LOCAL** (todo se revierte; mensajes ficticios):

   ```sh
   for f in 132_whatsapp_message_ledger.sql 132_rollback.sql 132_tests.sql; do docker cp $f n8n-enterprise-db:/tmp/; done
   docker exec n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db -f /tmp/132_tests.sql
   ```

   Esperado: `132 tests: ALL OK` y `ROLLBACK`.

1. **Estado ANTES (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 132_state_check.sql 2>&1 | tee ~/132_before.txt
   ```

   Esperado: `STATE OK: before`. Con `STATE FAIL`, **detente**.

2. **Respaldo, y comprobar que se puede leer** (debe mostrar el tamaño y un número mayor que 0):

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_132.dump && ls -lh ~/backups/pre_132.dump && docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_132.dump | grep -c "TABLE DATA"'
   ```

3. **Dry run** (hace todo y lo revierte):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 132_whatsapp_message_ledger.sql
   ```

   Esperado: `132: OK` y `*** DRY RUN: 132 rolled back ***`. Con `ABORT`, **detente**: no se cambió nada.

4. **Aplicar:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 132_whatsapp_message_ledger.sql
   ```

   Debe terminar en `*** 132 COMMITTED ***`.

5. **Estado DESPUÉS (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 132_state_check.sql 2>&1 | tee ~/132_after.txt
   ```

   Esperado: `STATE OK: applied` y el bloque `FINGERPRINTS` igual al del paso 1, salvo que alguien haya usado WhatsApp entre los dos.

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

Fuera de las horas de captura y solo con la Parte 1 aplicada en producción. Sigue [`OPERACION.md`](../../docs/OPERACION.md), sección 4, con
`ARCHIVO=workflows/09-MCP-Agent-Cattle/v6/v6_WhatsApp_Agent_Cattle.json` y estas diferencias, porque hay nodos nuevos:

1. **⋯ → Download** y prepara las variables (pasos 1 y 2 de la guía). Si el PR todavía no está en `develop`, usa su rama para `develop.json`.
2. Compara el respaldo con `main` (paso 3 de la guía). Esperado: `No differences.` Si no, **detente**.
3. Construye el archivo. Toma los nodos del repositorio y conserva de producción las credenciales y los identificadores:

   ```sh
   python3 -I - "$B/RESPALDO.json" "$B/develop.json" "$B/WHATSAPP_132.json" <<'PY'
   import json,sys
   backup,develop,out=sys.argv[1:4]
   prod=json.load(open(backup,encoding='utf-8'));new=json.load(open(develop,encoding='utf-8'))
   old={n['name']:n for n in prod['nodes']}
   for n in new['nodes']:
       if n['name'] in old:
           n.update({k:old[n['name']][k] for k in('id','credentials','webhookId') if k in old[n['name']]})
       elif n['type'].endswith('.postgres'):
           n['credentials']=old['Get User Role']['credentials']
   prod['nodes'],prod['connections']=new['nodes'],new['connections']
   json.dump(prod,open(out,'w',encoding='utf-8'),indent=2,ensure_ascii=False)
   PY
   node workflows/09-MCP-Agent-Cattle/v6/tests/diff_workflow_exports.mjs "$B/RESPALDO.json" "$B/WHATSAPP_132.json"
   ```

   Esperado, y nada más: 2 nodos agregados (`Registrar Mensaje`, `Mensaje Nuevo`), 0 quitados, 3 cambiados solo en `parameters` (`Guardar Pregunta Pendiente`,
   `Recuperar Pregunta Pendiente`, `Set Prompt Final`), 46 idénticos y 3 conexiones. Nodos cambiados **solo** en `position` son normales.
4. Vacía el lienzo, importa `WHATSAPP_132.json`, revisa que ningún nodo marque una credencial faltante, **Save** y **Publish**.
5. Descárgalo otra vez, actualiza `DESCARGA` y compara: `No differences.`

   ```sh
   python3 "$B/tools.py" compare "$DESCARGA" "$B/WHATSAPP_132.json" --meta
   ```

6. **Comprueba enseguida que WhatsApp conteste** a un texto y a una nota de voz. Si no contesta, haz el rollback de n8n.

## Parte 3: pruebas en un teléfono (solo si las Partes 1 y 2 están OK)

Con el número de pruebas, empresa 3 y animales de prueba:

| Prueba | Esperado |
|---|---|
| En modo avión, "La (arete) pesa 210 kg". Quita el modo avión | Una sola respuesta y un solo pesaje, con la fecha de hoy |
| Nota de voz (el botón redondo del chat; el micrófono del teclado solo dicta texto) | Una sola respuesta |
| Escribe sin señal "Hoy vacuné a la (arete)" (con vacuna y dosis) y conéctate **al día siguiente** | Ver abajo |

**La última decide si la fecha funciona sin señal.** Compara el día guardado con el día en que se escribió. Lo más probable es que quede con el día en que se conectó:
el día en que se escribió no llega al servidor, y el usuario tendrá que **decirlo** en el mensaje ("ayer vacuné…"). Anota aquí el resultado.

Repetidos detectados (solo lectura):

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -U n8n_user -d hosting3m_db' <<'SQL'
SELECT count(*) AS messages, sum(repeats) AS repeats, count(*) FILTER (WHERE received_at - sent_at > interval '10 minutes') AS arrived_late FROM agro_whatsapp_messages;
SQL
```

Al terminar, lleva `develop` a `main` para que la siguiente comparación no marque una diferencia.

**Resultado (dueño, 2027-01-02, empresa 3):** pregunta por texto, pesaje escrito en modo avión y nota de voz: una respuesta cada uno. La base registró 4 mensajes, 0 repetidos y 0 tardíos. Meta no entregó ningún
repetido durante la prueba, así que descartar uno solo está comprobado en las pruebas de la base y del workflow. En la nota de voz, el número del audio de respuesta no se entendió: era de la generación del audio, que esta migración no cambia, y se corrigió el mismo día (#1760).

## Rollback

Siempre en este orden: n8n y base.

- **n8n:** vacía el lienzo, importa el respaldo, **Save** y **Publish**.
- **Base:** desactiva las funciones. No borra nada:

  ```sh
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 132_rollback.sql                  # dry run
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 132_rollback.sql    # aplicar
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 132_state_check.sql
  ```

## Pruebas hechas (nada contra LOCAL ni producción)

- **Base desechable (PostgreSQL 16; producción usa 15) con tablas mínimas:** `132_tests.sql`; el ciclo antes, dry run, aplicar, rollback y aplicar otra vez, con huellas
  iguales; y seis entregas simultáneas del mismo mensaje: una se procesó.
- **Workflow:** `tests/test_whatsapp_ledger.mjs` ejecuta las expresiones y el código reales de los nodos con datos simulados. También corre en el CI.
- **Base de pruebas con la estructura de producción (dueño, 2027-01-02):** `132 tests: ALL OK` y el ciclo aplicar, rollback y aplicar.
- **No probado:** un repetido real de Meta y la hora que manda Meta para un mensaje escrito sin señal un día antes.

## Límites

- Si el usuario escribe dos veces lo mismo, son dos mensajes distintos y se procesan los dos, como hoy.
- Varios mensajes escritos sin señal llegan casi juntos y se procesan en paralelo: el orden de las respuestas puede variar, como hoy.
- Las imágenes siguen sin procesarse.
