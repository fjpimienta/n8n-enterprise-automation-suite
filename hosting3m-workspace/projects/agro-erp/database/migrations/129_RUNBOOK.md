> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LAS PARTES 1 Y 2** (base de datos y n8n, verificadas con sus huellas).
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, "Reintentar" puede registrar dos veces.

> **Estado: en producción desde el 2026-12-29**, encendida solo en las empresas de pruebas (3 y 10). Pruebas aprobadas por el dueño, incluida la fecha al día siguiente (2026-12-31). Ver "Resultados".

# Runbook 129: el chat web reconoce mensajes repetidos y respeta el día en que se escribieron

## Por qué

El asistente registra los eventos rutinarios sin pedir confirmación. Si un mensaje llega dos veces, se registra dos veces. Pasa cuando se pierde la
respuesta y el usuario reenvía, y también sin que nadie haga nada: en una prueba local, el navegador repitió solo un envío cuya conexión se cortó.
Además, un mensaje escrito sin red quedaba con la fecha en que llegó, no con la fecha en que se escribió.

## Qué cambia

| Parte | Objeto | Cambio |
|---|---|---|
| 1 | `agro_chat_messages` (tabla nueva) | Un renglón por empresa, usuario y mensaje. Guarda la respuesta y una huella del texto, nunca el texto. Cerrada en `crud_models` |
| 1 | `sp_chat_message_begin`, `sp_chat_message_finish` (nuevas) | Deciden si el mensaje se procesa (una sola vez) y guardan el resultado |
| 2 | `v6/MCP Server Cattle` | `log_cattle_weight` y `log_health_event` aceptan `event_date` opcional. Sin ella funcionan igual que hoy |
| 2 | `v6/ai/chat cattle` | 6 nodos nuevos alrededor del agente. Los 2 agentes reciben el aviso de la fecha. Un mensaje sin id sigue el camino de siempre |
| 3 | Agro ERP, solo empresas con el chat sin conexión encendido (hoy la 3) | Manda el id y la antigüedad del mensaje; "Reintentar" ya no pide revisar antes |

- **Repetido ya terminado:** recibe la misma respuesta, sin volver a registrar. **En proceso:** la pantalla espera. **El primer intento falló o se perdió:** no se
  repite solo, porque pudo registrar algo; la pantalla pide confirmarlo.
- **Fecha:** el teléfono manda hace cuánto se escribió, no la hora, así que un reloj mal puesto no mueve la fecha. Con más de 30 días, el asistente la pregunta.
- La empresa y el usuario salen de la sesión comprobada, nunca del mensaje. La respuesta guardada se vacía a los 30 días, cuando el mismo usuario
  vuelve a escribir. No se borra ningún renglón.
- Los prompts no cambian. **WhatsApp:** se revisó y no necesita cambios; usa las mismas herramientas, así que también podrá registrar un pesaje de ayer.

## Parte 1: base de datos

**Primero en LOCAL y luego en producción, en la misma sesión.** En LOCAL son los mismos pasos sin `ssh vps '...'`. Corre todo desde
`hosting3m-workspace/projects/agro-erp/database/migrations`, un paso a la vez, y sigue solo si el resultado es el esperado.

0. **Pruebas, solo en LOCAL** (todo se revierte; usuarios y mensajes ficticios). `other` es otra empresa activa:

   ```sh
   for f in 129_chat_message_ledger.sql 129_rollback.sql 129_tests.sql; do docker cp $f n8n-enterprise-db:/tmp/; done
   docker exec n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v tenant=3 -v other=5 -U n8n_user -d hosting3m_db -f /tmp/129_tests.sql
   ```

   Esperado: `129 tests: ALL OK` y `ROLLBACK`.

1. **Estado ANTES (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=before -U n8n_user -d hosting3m_db' < 129_state_check.sql 2>&1 | tee ~/129_before.txt
   ```

   Esperado: `STATE OK: before`. Con `STATE FAIL`, **detente**.

2. **Respaldo, y comprobar que se puede leer** (debe mostrar el tamaño y un número mayor que 0):

   ```sh
   ssh vps 'umask 077; mkdir -p ~/backups && docker exec n8n-enterprise-db pg_dump -Fc -U n8n_user -d hosting3m_db > ~/backups/pre_129.dump && ls -lh ~/backups/pre_129.dump && docker exec -i n8n-enterprise-db pg_restore --list < ~/backups/pre_129.dump | grep -c "TABLE DATA"'
   ```

3. **Dry run** (hace todo y lo revierte):

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 129_chat_message_ledger.sql
   ```

   Esperado: `129: OK` y `*** DRY RUN: 129 rolled back ***`. Con `ABORT`, **detente**: no se cambió nada.

4. **Aplicar:**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 129_chat_message_ledger.sql
   ```

   Debe terminar en `*** 129 COMMITTED ***`.

5. **Estado DESPUÉS (solo lectura):**

   ```sh
   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=applied -U n8n_user -d hosting3m_db' < 129_state_check.sql 2>&1 | tee ~/129_after.txt
   ```

   Esperado: `STATE OK: applied` y el bloque `FINGERPRINTS` igual al del paso 1.

## Parte 2: n8n (solo el dueño, desde el editor; nunca `n8n import:workflow`)

Fuera de las horas de captura, y en este orden.

### 2a. `v6/MCP Server Cattle`

Sigue [`OPERACION.md`](../../docs/OPERACION.md), sección 4, con:

```sh
DESCARGA="$HOME/Descargas/v6_MCP Server Cattle.json"     # ajusta al nombre del archivo descargado
ARCHIVO=workflows/09-MCP-Agent-Cattle/v6/v6_MCP_Server_Cattle.json
NODOS=(log_cattle_weight log_health_event)
```

Después de publicar, pide en Chat Web, en la empresa 3, un pesaje sin decir el día. Debe quedar con la fecha de hoy.

### 2b. `v6/ai/chat cattle`

Son los mismos pasos, salvo el 4: aquí hay nodos nuevos y el `build` de esa guía solo copia nodos que ya existen.

1. **⋯ → Download** y prepara las variables (pasos 1 y 2 de la guía) con `ARCHIVO=workflows/09-MCP-Agent-Cattle/v6/v6_ai_chat_cattle.json`.
2. Compara el respaldo con `main` (paso 3). Solo puede diferir `Venta Palma XML`. Con otra diferencia, **detente**.
3. Construye el archivo. Toma los nodos de `develop` y conserva de producción las credenciales, los identificadores y el subflujo de `Venta Palma XML`:

   ```sh
   python3 -I - "$B/RESPALDO.json" "$B/develop.json" "$B/CHAT_129.json" <<'PY'
   import json,sys
   backup,develop,out=(sys.argv[1:4])
   prod=json.load(open(backup,encoding='utf-8'));new=json.load(open(develop,encoding='utf-8'))
   old={n['name']:n for n in prod['nodes']}
   for n in new['nodes']:
       if n['name'] in old:
           n.update({k:old[n['name']][k] for k in('id','credentials','webhookId') if k in old[n['name']]})
       elif n['type'].endswith('.postgres'):
           n['credentials']=old['Resolver Empresa Chat']['credentials']
       if n['name']=='Venta Palma XML': n['parameters']['workflowId']=old[n['name']]['parameters']['workflowId']
   prod['nodes'],prod['connections']=new['nodes'],new['connections']
   json.dump(prod,open(out,'w',encoding='utf-8'),indent=2,ensure_ascii=False)
   PY
   node workflows/09-MCP-Agent-Cattle/v6/tests/diff_workflow_exports.mjs "$B/RESPALDO.json" "$B/CHAT_129.json"
   ```

   Esperado, y nada más: 6 nodos agregados (`Trae Id de Mensaje`, `Registrar Mensaje`, `Mensaje Nuevo`, `Respond Mensaje Repetido`,
   `Guardar Resultado?`, `Guardar Resultado`), 0 quitados, 2 cambiados (`AI Agent` y `AI Agent Palma`, solo `parameters`), 62 idénticos y 7 conexiones.
   Si además salen nodos cambiados **solo** en `position`, es normal: están dibujados en otro lugar del lienzo.
4. Vacía el lienzo, importa `CHAT_129.json`, revisa que ningún nodo marque una credencial faltante, **Save** y **Publish**.
5. Descárgalo otra vez y compara con `CHAT_129.json`: `No differences.`

   ```sh
   python3 "$B/tools.py" compare "$DESCARGA" "$B/CHAT_129.json" --meta
   ```
6. Comprueba enseguida que el chat conteste en una empresa **distinta de la 3**, y uno de Palma: su camino no debe cambiar.

## Parte 3: pantalla (solo si las Partes 1 y 2 están OK)

Lleva `develop` a `main` ([`OPERACION.md`](../../docs/OPERACION.md), sección 2). Prueba **solo en la empresa de pruebas (3)**, con animales de prueba.
Las respuestas del modelo no se pudieron probar antes: estas pruebas son las que valen.

| Prueba | Esperado |
|---|---|
| En modo avión, "La (arete) pesa 210 kg". Quita el modo avión y envía | Un solo pesaje, con la fecha de hoy |
| Envía un mensaje y activa el modo avión antes de la respuesta. Con red, abre "Pendientes" y toca "Reintentar" | Aparece la respuesta. **Un solo** registro en la bitácora del animal |
| Deja escrito sin red "Hoy vacuné a la (arete)" (con vacuna y dosis) y envíalo **al día siguiente** | La vacuna queda con el día en que lo escribiste |
| Lo mismo con un pesaje y con un gasto ("gasté 500 en diésel") | El pesaje y la vista previa del gasto traen ese día |

Mensajes recibidos y repeticiones detectadas (solo lectura, sin texto):

```sh
ssh vps 'docker exec -i n8n-enterprise-db psql -X -U n8n_user -d hosting3m_db' <<'SQL'
SELECT id_company, status, count(*) AS messages, sum(repeats) AS repeats FROM agro_chat_messages GROUP BY 1, 2 ORDER BY 1, 2;
SQL
```

## Rollback

Siempre en este orden: pantalla, n8n y base. Si se regresa n8n con la pantalla nueva publicada, "Reintentar" puede duplicar.

- **Pantalla:** un PR con `OFFLINE_CHAT_ENABLED_COMPANIES = []` y su release. Lo pendiente se queda en el teléfono.
- **n8n:** vacía el lienzo, importa el respaldo, **Save** y **Publish**. Primero el chat, luego el servidor de herramientas.
- **Base:** desactiva las funciones. No borra nada:

  ```sh
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < 129_rollback.sql                  # dry run
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v apply=true -U n8n_user -d hosting3m_db' < 129_rollback.sql    # aplicar
  ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -v expect=rolled_back -U n8n_user -d hosting3m_db' < 129_state_check.sql
  ```

## Pruebas hechas (nada contra LOCAL ni producción)

- **Base desechable (PostgreSQL 16) con tablas mínimas:** `129_tests.sql` (T1 a T7), el ciclo antes, dry run, aplicar, rollback y aplicar otra vez, y ocho copias
  simultáneas del mismo mensaje: una se procesó y siete esperaron.
- **n8n 2.29.0 desechable:** `tests/e2e_message_ledger_local.mjs` corre el workflow del repositorio con el agente y la validación del token simulados:
  copias simultáneas, conexión cortada, error del agente, texto con comas y comillas, fecha de otro día, otra empresa y Palma.
- **Navegador (Pixel 7 simulado) contra ese n8n:** el navegador mandó cuatro veces el mismo mensaje; hubo una ejecución y "Reintentar" mostró su respuesta.
- **No probado:** el modelo de lenguaje, sus herramientas dentro de n8n, el servicio de tokens y teléfonos reales.

## Resultados del 2026-12-29 al 2026-12-31

| Paso | Resultado |
|---|---|
| Respaldo de producción | Legible, 136 tablas con datos |
| Aplicar en LOCAL y en producción | `129 COMMITTED`; `STATE OK: applied`; las tres huellas iguales antes y después |
| `v6/MCP Server Cattle` | Igual a `main` antes de importar; `No differences.` después |
| `v6/ai/chat cattle` | Solo difería `Venta Palma XML`; `No differences.` después de importar. Los 64 nodos tenían otra `position` |
| Release #1699 | Publicado; cambió el nombre de `main-*.js` |
| Pruebas en el chat y en pantalla | Aprobadas por el dueño |
| Mensajes escritos sin señal y enviados al volver la red, con su fecha | Aprobada por el dueño (2026-12-31) |

## Límites

- Los mensajes con archivo adjunto y las empresas con el chat sin conexión apagado no llevan id: siguen como hoy.
- Un pesaje de otro día actualiza el peso actual aunque ya exista uno más reciente (el disparador `update_current_weight` no mira la fecha). Ya pasa hoy con el formulario **Pesar**.
