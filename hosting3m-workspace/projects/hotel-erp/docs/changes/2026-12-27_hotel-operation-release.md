# Operación del hotel: reservas, huéspedes, personal, corte de caja y correcciones

Fecha: del 2026-12-25 al 2026-12-27. Alcance: `hotel-erp`, con cambios en `v5/CRUD`, el motor público de reservas y las propuestas H017 y H018.
**Todo está en producción** (última entrega del ERP: release #1678). Detalle de cada función: [`CHANGELOG.md`](../../CHANGELOG.md). Reglas que quedaron:
[`REGLAS-DE-NEGOCIO.md`](../REGLAS-DE-NEGOCIO.md).

## Qué cambió

| Área | Cambio | PR |
|---|---|---|
| Reservas | Fin de la carga infinita; abono grupal sin cobro doble; confirmar, buscar y filtrar | #1587, #1588 |
| Reservas | Confirmada solo con pago total; la prerreserva conserva la habitación en la página web | #1591, #1597 |
| Reservas | Corregir nombre y teléfono del huésped sin borrar la reserva | #1594 |
| Errores | Los guardados rechazados y las listas que fallan se muestran; las pruebas del ERP corren en CI | #1599, #1609 |
| Personal | Alta de empleados, rol, contraseña y acceso con `crud/v6` | #1603, #1606 |
| Menú | "Cerrar sesión" siempre visible en el celular | #1613 |
| Fechas | Día correcto después de las 18:00; aviso de salida solo si ya pasó la fecha | #1620, #1623 |
| Huéspedes | Directorio, historial, reutilizar registrados y unificar repetidos | #1627, #1631, #1634 |
| Captura atrasada | Salida sugerida válida al capturar el día anterior | #1637 |
| Panel | Habitaciones libres por tipo y botón de actualizar | #1641 |
| Página web | Aviso de solicitudes por atender y mensajes por WhatsApp | #1644 |
| Caja | Corte de caja por turno; quitar un acceso cierra la sesión (H017 y `v5`) | #1646 |
| Consulta | Resumen del día y Disponibilidad | #1648 |
| Diseño | Pantallas más compactas en el celular | #1654, #1656, #1658 |
| Caja | El pagado y los cobros se mantienen iguales; el aviso muestra las dos cantidades | #1660 |
| Llegadas | Recordatorio de llegadas de mañana por WhatsApp | #1663 |
| Caja | Corregir un pago con motivo (H018) | #1665 |
| No llegadas | Cerrar reservas cuyo huésped no llegó, conservando el pago si lo hubo | #1672, #1676 |

## Base de datos, n8n y Cloudflare

- **H017** y **H018**: aplicadas y verificadas con `state_check` el 2026-12-26 ([estado](../../database/proposals/README.md)).
- **`v5/CRUD`**: 18 modelos permitidos y revisión del acceso vigente en cada petición (`403 ACCESS_REVOKED`). La regla de Cloudflare de `crud/v5/` lista los
  mismos 18.
- **Motor público de reservas**: validación de datos, disponibilidad por día de la Ciudad de México, total de la estancia y correo de aviso al hotel
  ([README](../../../../../workflows/08-public-booking-engine/v4/README.md)).

## Lecciones

1. **El estado guardado lo leen otros sistemas.** #1591 guardó la prerreserva como `pending` y la página web volvió a vender esas habitaciones durante menos de una
   hora. Antes de cambiar un `status`, revisa quién más lo lee: motor público, limpieza de prerreservas, indicadores, caja y corte.
2. **Cada workflow de n8n tiene su propio id de webhook.** La URL de `v6` no se obtiene cambiando solo la versión en la de `v5`: Personal no cargó hasta #1606.
3. **Un cambio directo en la base no deja cobro en caja.** Una reserva marcada pagada por SQL aparece como descuadre. Usa **Corregir pago**.
4. **Un host externo nuevo detiene la demo** hasta agregarlo a `leak-allowed-hosts.txt` (#1630).
5. **Un cambio de n8n se entrega como un archivo completo**, armado sobre el export de producción, nunca importando el JSON saneado del repositorio
   ([procedimiento](../../../../../workflows/06-dynamic-crud-engine/v5/README.md#importing-into-production-never-import-v5-crudjson-as-is)).

## Sin comprobar

- El aislamiento entre dos cobros simultáneos de la misma reserva (límite conocido).

Comprobado después (2026-12-29, consulta de solo lectura del dueño): `hotel_bookings.source` vale `direct` por omisión, así que las solicitudes web no se cancelan
solas a las 2 horas ([motor público](../../../../../workflows/08-public-booking-engine/v4/README.md), "Vencimiento").
