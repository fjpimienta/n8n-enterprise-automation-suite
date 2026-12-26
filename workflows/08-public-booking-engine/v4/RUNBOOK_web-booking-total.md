> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (n8n, verificada con `TODO BIEN`).
> Un merge a `main` enciende la reserva en línea: sin la parte 1, las solicitudes se guardan sin importe. No toca la base de datos.

# Runbook: total de la reserva web

**Qué cambia** en `v4/Public Booking Engine (B2C)`. Conexiones, credenciales y datos bancarios quedan igual.

| Nodo | Efecto |
|---|---|
| `Upsert Guest & Book` | Guarda el total de la estancia. Antes quedaba vacío y Hotel ERP permitía confirmar sin pago |
| `Send Email` | Agrega folio, habitación, noches y total a pagar. Conserva el resto del correo de producción |
| `Get Specific Room SQL` | Elige la habitación con la tarifa que mostró el sitio |
| `Validate Email Format` | Rechaza nombres con código o enlaces, que irían en el correo |

## Parte 1. n8n

1. **Respaldo.** Abre el workflow, **⋯ → Download**, y guárdalo como `~/Descargas/total-antes.json`. Contiene datos bancarios: no lo subas
   al repositorio ni a un chat.
2. **Genera el JSON completo**, en tu clon del repositorio:

   ```bash
   chmod 600 ~/Descargas/total-antes.json
   git fetch origin
   V=workflows/08-public-booking-engine/v4
   git show origin/develop:$V/v4_public_booking_engine.json > /tmp/booking-develop.json
   git show origin/develop:$V/build_import.py > /tmp/build_import.py
   python3 -I /tmp/build_import.py build /tmp/booking-develop.json ~/Descargas/total-antes.json ~/Descargas/total-nuevo.json
   ```

   Esperado: `Listo: 17 nodos. Cambian: Get Specific Room SQL, Send Email, Upsert Guest & Book, Validate Email Format`.
   **Si dice `ALTO` o aparece otro nodo, detente.**
3. **Sustitúyelo.** Haz clic en el lienzo, **Ctrl+A**, **Supr** (debe quedar vacío), **⋯ → Import from file…**, `total-nuevo.json`, **Save** y
   **Publish**.
4. **Comprueba.** Descárgalo otra vez como `~/Descargas/total-despues.json`:

   ```bash
   chmod 600 ~/Descargas/total-despues.json
   python3 -I /tmp/build_import.py check ~/Descargas/total-nuevo.json ~/Descargas/total-despues.json
   curl -s -w '\nHTTP %{http_code}\n' -X POST https://n8n.hosting3m.com/webhook/public/lead -H 'Content-Type: application/json' \
     -d '{"name":"www.prueba.test","email":"qa@example.com","checkin":"2027-12-01","checkout":"2027-12-02","room_type":"sencilla"}'
   ```

   Esperado: `TODO BIEN` y `HTTP 400` con `INVALID_NAME`. Esta prueba no guarda nada.

## Parte 2. Sitio (solo si la parte 1 está OK)

Release `develop` → `main`. Después, en <https://sanjose.hosting3m.com>, consulta una fecha y revisa que aparezcan las habitaciones.
La primera solicitud real debe llegar a **Reservas** como pendiente y con importe.

## Rollback

- **n8n:** repite el paso 3 con `total-antes.json`.
- **Sitio:** PR con `bookingEnabled = false` en `hotel-website/src/app/app.ts` y release. Vuelve a mostrar solo WhatsApp.

## Pruebas hechas (n8n 2.29.0, PostgreSQL y correo locales, 2026-12-26)

20 de 20 validaciones, 10 de 10 totales y notas, y la reserva completa en navegador de escritorio y celular: éxito, correo rechazado,
nombre inválido, n8n sin respuesta y habitación ocupada mientras se llenaba el formulario.
