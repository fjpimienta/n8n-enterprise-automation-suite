> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (n8n, verificada con la comprobación del paso 5).
> No toca la base de datos. `hotel-website` no depende de este cambio: su reserva en línea sigue apagada.

# Runbook: correo que no sale y fechas sin habitaciones

**Qué cambia** en `v4/Public Booking Engine (B2C)`, en cuatro nodos. Conexiones, credenciales y rutas quedan igual.

| Nodo | Cambio | Efecto |
|---|---|---|
| `Check Availability SQL` | **Always Output Data** encendido | Sin habitaciones, el flujo ya no se corta |
| `Respond Availability` | Response Body | Sin habitaciones responde `"data":[]`; antes, HTTP 200 vacío |
| `Did Email Fail?` | Operador *String → exists* | Detecta el correo que no salió; antes lo tomaba como enviado |
| `Respond Email Bounce` | Response Body | El 422 dice que la solicitud sí se guardó y trae `booking_id` |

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
3. **Cambios en el editor**, sin renombrar nodos:
   1. `Check Availability SQL`: pestaña **Settings**, enciende **Always Output Data**.
   2. `Respond Availability`: reemplaza todo el **Response Body** (modo *Expression*) por:

      ```text
      {{ JSON.stringify({ status: "success", data: $input.all().map(item => item.json).filter(room => room.type) }) }}
      ```

   3. `Did Email Fail?`: en la única condición, deja `{{ $json.error }}` a la izquierda y elige el operador **String → exists**.
   4. `Respond Email Bounce`: reemplaza todo el **Response Body** (modo *Expression*) por:

      ```text
      {{ JSON.stringify({ status: "error", code: "EMAIL_NOT_SENT", message: "Guardamos tu solicitud, pero no pudimos enviarte el correo con las instrucciones de pago.", booking_id: $('Upsert Guest & Book').first().json.id }) }}
      ```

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

**Rollback:** regresa los cuatro nodos a los valores de `~/Descargas/correo-antes.json`, **Save** y **Publish**; repite el paso 2 con
una descarga nueva.

## Parte 2. Release

Solo si la parte 1 está bien: publicar `develop` → `main`. Publica `hotel-website`, que por fuera se ve igual.

## Límite

El 422 solo ocurre cuando el servidor de correo rechaza el envío en ese momento. Si lo acepta y lo devuelve después (rebote
tardío), n8n no se entera: hay que revisar la bandeja del remitente.

## Prueba hecha antes del cambio

n8n 2.29.0, PostgreSQL 16 y un servidor de correo, todos temporales y con datos ficticios. Con un destinatario rechazado, la versión
anterior respondía éxito y la nueva responde 422 con `booking_id`. Sin habitaciones, la anterior respondía HTTP 200 vacío y la nueva
`"data":[]`. Las 20 peticiones de la validación de datos siguen respondiendo lo esperado.
