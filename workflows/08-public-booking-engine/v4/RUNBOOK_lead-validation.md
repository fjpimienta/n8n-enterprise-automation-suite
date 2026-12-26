> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (n8n, verificada con la comparación del paso 6).
> Este cambio no toca la base de datos ni el frontend: `hotel-website` no depende de él y no se despliega nada más.

# Runbook: validación de los datos de la reserva web

**Qué cambia:** solo los `parameters` de dos nodos de `v4/Public Booking Engine (B2C)`: `Validate Email Format` (código) y
`Respond Bad Request` (cuerpo de la respuesta). Conexiones, credenciales, rutas y los demás nodos quedan igual.

**No importes el JSON del repositorio:** es una copia saneada, sin credenciales ni los datos bancarios del correo. El cambio se
pega a mano en los dos nodos.

## Parte 1. n8n

1. **Respaldo.** En n8n de producción abre `v4/Public Booking Engine (B2C)`, **⋯ → Download**, y guárdalo como
   `~/booking-antes.json`. Contiene datos bancarios: no lo subas al repositorio ni a un chat.
2. **Comparación previa**, en tu clon del repositorio:

   ```bash
   chmod 600 ~/booking-antes.json
   git fetch origin
   git show origin/main:workflows/08-public-booking-engine/v4/v4_public_booking_engine.json > /tmp/booking-main.json
   git show origin/develop:workflows/08-public-booking-engine/v4/v4_public_booking_engine.json > /tmp/booking-develop.json
   git show origin/develop:workflows/06-dynamic-crud-engine/v5/workflow_import_tools.py > /tmp/wf_tools.py
   python3 -I /tmp/wf_tools.py compare ~/booking-antes.json /tmp/booking-main.json
   ```

   Esperado: una sola línea, `parameters differ: Send Email` (diferencia intencional). **Si aparece otra, detente.**
3. **Saca los dos textos que vas a pegar:**

   ```bash
   python3 -I - <<'PY'
   import json
   nodes = {n['name']: n['parameters'] for n in json.load(open('/tmp/booking-develop.json', encoding='utf-8'))['nodes']}
   open('/tmp/1-validate.js', 'w', encoding='utf-8').write(nodes['Validate Email Format']['jsCode'])
   open('/tmp/2-respond.txt', 'w', encoding='utf-8').write(nodes['Respond Bad Request']['responseBody'].removeprefix('='))
   PY
   cat /tmp/1-validate.js; echo; echo -----; cat /tmp/2-respond.txt; echo
   ```

4. **Pega.** En el nodo `Validate Email Format`, reemplaza todo el código por el de `/tmp/1-validate.js`. En `Respond Bad Request`,
   reemplaza todo el **Response Body** (en modo *Expression*) por el de `/tmp/2-respond.txt`. No renombres ningún nodo.
5. **Save** y después **Publish**.
6. **Comprobación.** Descarga otra vez el workflow como `~/booking-despues.json`:

   ```bash
   chmod 600 ~/booking-despues.json
   python3 -I /tmp/wf_tools.py compare ~/booking-despues.json /tmp/booking-develop.json
   ```

   Esperado: otra vez solo `parameters differ: Send Email`. Si aparece uno de los dos nodos, revisa lo pegado.
7. **Pruebas sin escrituras** (las dos se rechazan antes de llegar a la base y no envían correo):

   ```bash
   curl -s -w '\nHTTP %{http_code}\n' -X POST https://n8n.hosting3m.com/webhook/public/lead -H 'Content-Type: application/json' \
     -d '{"email":"qa@example.test","checkin":"2027-12-01","checkout":"2027-12-02","room_type":"Kingsize"}'
   curl -s -w '\nHTTP %{http_code}\n' -X POST https://n8n.hosting3m.com/webhook/public/lead -H 'Content-Type: application/json' \
     -d '{"name":"QA Prueba","email":"qa@example.test","checkin":"2027-12-02","checkout":"2027-12-02","room_type":"Kingsize"}'
   ```

   Esperado: `HTTP 400` con `"code":"INVALID_NAME"` y `HTTP 400` con `"code":"CHECKOUT_NOT_AFTER_CHECKIN"`.

**Rollback:** en los mismos dos nodos, pega los valores de `~/booking-antes.json`, **Save** y **Publish**; repite el paso 2 con una
descarga nueva.

## Parte 2. Release

Solo si la parte 1 está bien: publicar `develop` → `main`. No despliega ninguna pantalla.

## Prueba hecha antes del cambio

n8n 2.29.0 y PostgreSQL 16 temporales, con datos ficticios y `Send Email` desactivado; 20 peticiones a la versión anterior y a la
nueva. La nueva respondió lo esperado en las 20. La anterior respondía HTTP 200 vacío sin nombre o con una fecha inválida, y guardaba
reservas con la salida igual o anterior a la entrada, o con fechas pasadas.
