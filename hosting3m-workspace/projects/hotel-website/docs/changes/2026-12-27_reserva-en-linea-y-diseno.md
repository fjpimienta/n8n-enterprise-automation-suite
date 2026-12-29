# Reserva en línea y diseño con el mural (26 y 27 de diciembre de 2026)

Registro histórico: describe lo que se hizo esos días y no se reescribe. Las fechas son hora del centro de México. El estado actual está en el
[README](../../README.md) y en las [reglas de negocio](../REGLAS-DE-NEGOCIO.md).

## Resultado

- El sitio recibe solicitudes de reserva: fechas, habitaciones libres, total de la estancia y folio.
- El hotel recibe un correo por cada solicitud.
- La página se rehízo alrededor del mural de la recepción. El dueño la aprobó ya publicada.

## Cambios

| PR | Cambio | Llegó a `main` |
|---|---|---|
| [#1611](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1611) | n8n valida los datos antes de guardar | #1617 |
| [#1619](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1619) | Cada respuesta de n8n tiene su mensaje; un correo que no sale ya no parece éxito | #1621 |
| [#1620](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1620) | La disponibilidad usa el día de la Ciudad de México | #1621 |
| [#1623](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1623) | **Se enciende la reserva en línea**, con el total calculado en el servidor | #1625 |
| [#1624](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1624) | 18 habitaciones, 7 de ellas dobles | #1625 |
| [#1638](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1638) | Aviso por correo al hotel | #1651 |
| [#1669](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1669) | Diseño minimalista ("versión fina") y datos del hotel confirmados | #1671 |
| [#1674](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1674) | **Diseño con el mural**, el actual | #1679 |

En Hotel ERP, el [#1644](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1644) agregó el aviso de solicitudes web por atender.

## Decisiones

- **Encender la reserva en línea** (dueño, 26 de diciembre). La prueba completa encontró que las solicitudes se guardaban sin importe y Hotel ERP
  permitía confirmarlas sin pago; por eso el total lo calcula el servidor.
- **La solicitud no aparta la habitación.** Se conserva la regla que ya tenía el motor: aparta el pago.
- **Reemplazar el diseño minimalista el mismo día** (dueño, 27 de diciembre). Publicado se veía demasiado simple y el mural, muy pequeño. Se combinaron
  dos de tres propuestas nuevas.
- **Las tarifas no suben** (dueño, 27 de diciembre). Se llegó a preparar un aumento para enero que agregaba los impuestos; se descartó porque los precios ya
  los incluyen y el huésped se va si cuesta más.
- **Mismo precio con o sin factura** (dueño, 27 de diciembre).
- **"Matrimonial" en lugar de "Sencilla"** solo en el sitio. n8n y Hotel ERP conservan el nombre anterior.

## Lo que no se probó

- Safari y PageSpeed con el diseño nuevo.
- No quedó registrada en el repositorio una reserva real completa en producción después del cambio.
