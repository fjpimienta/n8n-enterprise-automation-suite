> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (n8n, verificada con `TODO BIEN`).
> Un merge a `main` publica el sitio con impuestos incluidos: sin la parte 1, la reserva mostraría y guardaría el total sin impuestos. No toca la base de datos.

> 📅 **Aplicar el 1 de enero de 2027, no antes** (decisión del dueño, 2026-12-27): hasta el 31 de diciembre se cobran $500, $600, $700 y $900 con
> impuestos ya incluidos. El PR #1669 tampoco se integra a `develop` antes, para que otro release no lo publique.

# Runbook: precios con impuestos incluidos en la reserva web

**Qué cambia** en `v4/Public Booking Engine (B2C)`. Conexiones, credenciales y datos bancarios quedan igual.

| Nodo | Efecto |
|---|---|
| `Check Availability SQL` | El precio por noche incluye el 18% de impuestos: IVA 16% e impuesto sobre hospedaje 2% |
| `Upsert Guest & Book` | El total guardado incluye los impuestos, también los de las personas extra |
| `Send Email` | Dice «impuestos incluidos» y llama «Matrimonial» a la Sencilla |
| `Notify Hotel` | Dice «impuestos incluidos» |

⛔ **No subas las tarifas en Hotel ERP para incluir los impuestos:** n8n ya los suma y se cobrarían dos veces. Ahí siguen en $500, $600, $700 y $900.

## Parte 1. n8n

Hazla justo antes de la parte 2: mientras tanto, el sitio anterior anuncia $500 y su reserva ya cobra $590.

1. **Respaldo.** Abre el workflow, **⋯ → Download**, y guárdalo como `~/Descargas/impuestos-antes.json`. Contiene datos bancarios: no lo subas al
   repositorio ni a un chat.
2. **Genera el JSON completo [laptop]**, en tu clon del repositorio:

   ```bash
   chmod 600 ~/Descargas/impuestos-antes.json
   git fetch origin
   V=workflows/08-public-booking-engine/v4
   git show origin/develop:$V/v4_public_booking_engine.json > /tmp/booking-develop.json
   git show origin/develop:$V/build_import.py > /tmp/build_import.py
   python3 -I /tmp/build_import.py build /tmp/booking-develop.json ~/Descargas/impuestos-antes.json ~/Descargas/impuestos-nuevo.json
   ```

   Esperado: `Listo: 18 nodos. Cambian: Check Availability SQL, Notify Hotel, Send Email, Upsert Guest & Book`.
   **Si dice `ALTO` o aparece otro nodo, detente.** Si dice que falta el correo del hotel, primero aplica
   [`RUNBOOK_hotel-notice.md`](RUNBOOK_hotel-notice.md).
3. **Sustitúyelo.** Haz clic en el lienzo, **Ctrl+A**, **Supr** (debe quedar vacío), **⋯ → Import from file…**, `impuestos-nuevo.json`, **Save** y
   **Publish**.
4. **Comprueba [laptop].** Descárgalo otra vez como `~/Descargas/impuestos-despues.json`:

   ```bash
   chmod 600 ~/Descargas/impuestos-despues.json
   python3 -I /tmp/build_import.py check ~/Descargas/impuestos-nuevo.json ~/Descargas/impuestos-despues.json
   curl -s -X POST https://n8n.hosting3m.com/webhook/public/availability -H 'Content-Type: application/json' \
     -d '{"checkin":"2027-12-01","checkout":"2027-12-02"}'
   ```

   Esperado: `TODO BIEN` y los precios `590.00`, `708.00`, `826.00` y `1062.00`. Esta consulta no guarda nada. Si algún precio es otro, la tarifa
   de Hotel ERP no es la del sitio: detente y revísala.

## Parte 2. Sitio (solo si la parte 1 está OK)

Release `develop` → `main`. Después, en <https://sanjose.hosting3m.com>, consulta una fecha: el precio de cada habitación debe ser igual al de
**Tarifas**.

## Rollback

- **n8n:** repite el paso 3 con `impuestos-antes.json`.
- **Sitio:** revierte el PR y publica. Regresa los dos: uno solo dejaría precios distintos.
