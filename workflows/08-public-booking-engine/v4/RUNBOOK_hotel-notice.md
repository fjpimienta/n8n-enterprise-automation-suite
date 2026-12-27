> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (n8n, verificada con `TODO BIEN`).
> No toca la base de datos ni el sitio: ningún frontend depende de este cambio.

# Runbook: aviso al hotel por cada solicitud web

**Qué cambia** en `v4/Public Booking Engine (B2C)`. Los demás nodos, las credenciales y los datos bancarios quedan igual.

| Nodo | Efecto |
|---|---|
| `Notify Hotel` (nuevo) | Manda un correo al hotel después de responder al visitante |
| `Site Config` | Guarda el correo del hotel en `notify_email` |

El aviso sale de la misma cuenta que ya escribe a los huéspedes. El repositorio es público: el correo del hotel no se guarda en él.

## Parte 1. n8n

1. **Respaldo.** Abre el workflow, **⋯ → Download**, y guárdalo como `~/Descargas/aviso-antes.json`. Contiene datos bancarios: no lo subas
   al repositorio ni a un chat.
2. **Genera el JSON completo**, en tu clon del repositorio. Cambia `CORREO_DEL_HOTEL` por la dirección (si son varias, separadas por comas):

   ```bash
   chmod 600 ~/Descargas/aviso-antes.json
   git fetch origin
   V=workflows/08-public-booking-engine/v4
   git show origin/develop:$V/v4_public_booking_engine.json > /tmp/booking-develop.json
   git show origin/develop:$V/build_import.py > /tmp/build_import.py
   python3 -I /tmp/build_import.py build /tmp/booking-develop.json ~/Descargas/aviso-antes.json ~/Descargas/aviso-nuevo.json 'CORREO_DEL_HOTEL'
   ```

   Esperado: `Listo: 18 nodos. Cambian: Notify Hotel, Site Config`. **Si dice `ALTO` o aparece otro nodo, detente.**
3. **Sustitúyelo.** Haz clic en el lienzo, **Ctrl+A**, **Supr** (debe quedar vacío), **⋯ → Import from file…**, `aviso-nuevo.json`, **Save** y
   **Publish**.
4. **Comprueba.** Descárgalo otra vez como `~/Descargas/aviso-despues.json`:

   ```bash
   chmod 600 ~/Descargas/aviso-despues.json
   python3 -I /tmp/build_import.py check ~/Descargas/aviso-nuevo.json ~/Descargas/aviso-despues.json
   ```

   Esperado: `TODO BIEN`.
5. **Prueba real.** En <https://sanjose.hosting3m.com> haz una solicitud con tu propio correo y una fecha lejana. Deben llegar dos correos: el
   del huésped y el aviso al hotel (revisa también el correo no deseado). Al terminar, cancela esa reserva en **Reservas**.

## Parte 2. Release (solo si la parte 1 está OK)

`develop` → `main`, en el siguiente release. No publica nada nuevo en los sitios.

## Rollback

Repite el paso 3 con `aviso-antes.json`.

## Límite

Si el servidor de correo acepta el aviso y lo devuelve después, n8n no se entera. La solicitud siempre queda en **Reservas**.

## Pruebas hechas (n8n 2.29.0, PostgreSQL y correo locales, 2026-12-26)

| Caso | Sitio | Aviso |
|---|---|---|
| Solicitud normal, y otra sin teléfono | 200 | Llega a las dos direcciones configuradas |
| Correo del huésped rechazado | 422, como antes | Llega y pide contactar al huésped |
| Datos inválidos, o sin habitación | 400 / 409, como antes | No se manda |
| Correo del hotel caído | 200 en 0.2 s, como antes | 3 intentos; la ejecución termina en error |
