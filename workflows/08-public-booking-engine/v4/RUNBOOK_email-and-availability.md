> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (n8n, verificada con la comprobación del paso 5).
> No toca la base de datos. `hotel-website` no depende de este cambio: su reserva en línea sigue apagada.

# Runbook: correo que no sale y disponibilidad por fechas

**Qué cambia** en `v4/Public Booking Engine (B2C)`, en cinco nodos. Conexiones, credenciales y rutas quedan igual.

| Nodo | Cambio | Efecto |
|---|---|---|
| `Check Availability SQL` | Consulta | Ya no ofrece para hoy una habitación ocupada (ver abajo) |
| `Check Availability SQL` | **Always Output Data** encendido | Sin habitaciones, el flujo ya no se corta |
| `Get Specific Room SQL` | Consulta | La misma regla al guardar la solicitud |
| `Respond Availability` | Response Body | Sin habitaciones responde `"data":[]`; antes, HTTP 200 vacío |
| `Did Email Fail?` | Operador *String → exists* | Detecta el correo que no salió; antes lo tomaba como enviado |
| `Respond Email Bounce` | Response Body | El 422 dice que la solicitud sí se guardó y trae `booking_id` |

**Habitaciones ocupadas que se ofrecían.** La consulta anterior tomaba el día en UTC. Un huésped que llega después de las 18:00 quedaba
registrado "mañana", y su habitación aparecía libre esa noche. También aparecía libre la de un huésped que sigue hospedado después de su
fecha de salida. La consulta nueva usa el día de la Ciudad de México y conserva las fechas sin hora, que se guardan a las 00:00 UTC.

**No importes el JSON del repositorio:** es una copia saneada, sin credenciales ni los datos bancarios del correo.

## Parte 1. n8n

1. **Respaldo.** En n8n de producción abre `v4/Public Booking Engine (B2C)`, **⋯ → Download**, y guárdalo en `~/Descargas` como
   `correo-antes.json`. Contiene datos bancarios: no lo subas al repositorio ni a un chat.
2. **Comparación previa**, en tu clon del repositorio:

   ```bash
   chmod 600 ~/Descargas/correo-antes.json
   git fetch origin
   git show origin/main:workflows/08-public-booking-engine/v4/v4_public_booking_engine.json > /tmp/booking-main.json
   git show origin/develop:workflows/08-public-booking-engine/v4/v4_public_booking_engine.json > /tmp/booking-develop.json
   git show origin/develop:workflows/06-dynamic-crud-engine/v5/workflow_import_tools.py > /tmp/wf_tools.py
   python3 -I /tmp/wf_tools.py compare ~/Descargas/correo-antes.json /tmp/booking-main.json
   ```

   Esperado: una sola línea, `parameters differ: Send Email` (diferencia intencional). **Si aparece otra, detente.**
3. **Saca los textos que vas a pegar:**

   ```bash
   python3 -I - <<'PY'
   import json
   nodes = {n['name']: n['parameters'] for n in json.load(open('/tmp/booking-develop.json', encoding='utf-8'))['nodes']}
   for title, text in [
       ('1. Check Availability SQL -> Query', nodes['Check Availability SQL']['query']),
       ('2. Get Specific Room SQL -> Query', nodes['Get Specific Room SQL']['query']),
       ('3. Respond Availability -> Response Body', nodes['Respond Availability']['responseBody'].removeprefix('=')),
       ('4. Respond Email Bounce -> Response Body', nodes['Respond Email Bounce']['responseBody'].removeprefix('=')),
   ]:
       print(f'\n===== {title} =====\n{text}')
   PY
   ```

   **Cambios en el editor**, sin renombrar nodos ni tocar **Query Parameters**. No copies las líneas `=====`:
   1. `Check Availability SQL`: reemplaza toda la **Query** por el texto 1. En la pestaña **Settings**, enciende **Always Output Data**.
   2. `Get Specific Room SQL`: reemplaza toda la **Query** por el texto 2.
   3. `Respond Availability`: reemplaza todo el **Response Body** (modo *Expression*) por el texto 3.
   4. `Did Email Fail?`: en la única condición, deja `{{ $json.error }}` a la izquierda y elige el operador **String → exists**.
   5. `Respond Email Bounce`: reemplaza todo el **Response Body** (modo *Expression*) por el texto 4.

4. **Save** y después **Publish**.
5. **Comprobación.** Descarga otra vez el workflow en `~/Descargas` como `correo-despues.json`:

   ```bash
   chmod 600 ~/Descargas/correo-despues.json
   python3 -I /tmp/wf_tools.py compare ~/Descargas/correo-despues.json /tmp/booking-develop.json
   python3 -I - <<'PY'
   import json, os
   nodes = {n['name']: n for n in json.load(open(os.path.expanduser('~/Descargas/correo-despues.json'), encoding='utf-8'))['nodes']}
   print('Always Output Data:', nodes['Check Availability SQL'].get('alwaysOutputData'))
   print('Operador:', nodes['Did Email Fail?']['parameters']['conditions']['conditions'][0]['operator'])
   PY
   ```

   Esperado: `parameters differ: Send Email`, `Always Output Data: True` y
   `Operador: {'type': 'string', 'operation': 'exists', 'singleValue': True}`. La comparación no revisa **Always Output Data**; por
   eso se imprime aparte.
6. **Prueba sin escrituras:**

   ```bash
   curl -s -w '\nHTTP %{http_code}\n' -X POST https://n8n.hosting3m.com/webhook/public/availability -H 'Content-Type: application/json' \
     -d '{"checkin":"2027-12-01","checkout":"2027-12-02"}'
   ```

   Esperado: `HTTP 200` con `"status":"success"` y la lista de habitaciones en `data`.

**Rollback:** regresa los cinco nodos a los valores de `~/Descargas/correo-antes.json`, **Save** y **Publish**; repite el paso 2 con
una descarga nueva.

## Parte 2. Release

Solo si la parte 1 está bien: publicar `develop` → `main`. Publica `hotel-website`, que por fuera se ve igual, y `hotel-erp`,
con la corrección del día en estancias que empiezan o terminan después de las 18:00. Ninguno depende de n8n.

## Límite

El 422 solo ocurre cuando el servidor de correo rechaza el envío en ese momento. Si lo acepta y lo devuelve después (rebote
tardío), n8n no se entera: hay que revisar la bandeja del remitente.

## Prueba hecha antes del cambio

n8n 2.29.0, PostgreSQL 16 y un servidor de correo, todos temporales y con datos ficticios. Con un destinatario rechazado, la versión
anterior respondía éxito y la nueva responde 422 con `booking_id`. Sin habitaciones, la anterior respondía HTTP 200 vacío y la nueva
`"data":[]`. En 13 situaciones de fechas, la nueva respondió lo esperado en todas; la anterior
ofrecía dos habitaciones ocupadas y negaba una libre. Las 20 peticiones de la validación de datos siguen respondiendo lo esperado.
