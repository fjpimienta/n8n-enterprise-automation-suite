# Documentación del sitio del hotel

Mapa de los documentos de `hotel-website`. **Léelo antes de analizar, proponer o cambiar algo.** Los vigentes describen el estado actual y se
actualizan con cada cambio; los históricos guardan lo que pasó en su fecha y no se reescriben. Revisado el 2026-12-29.

## Qué leer según lo que vas a hacer

| Vas a... | Lee |
|---|---|
| Empezar en el proyecto | [README](../README.md) y [reglas de negocio](REGLAS-DE-NEGOCIO.md) |
| Cambiar un texto, dato del hotel, foto o tarifa | [Reglas de negocio](REGLAS-DE-NEGOCIO.md) y [dónde se cambia cada dato](OPERACION.md#4-cambiar-el-contenido) |
| Cambiar la reserva en línea | [Reglas, sección 3](REGLAS-DE-NEGOCIO.md#3-reserva-en-línea), [contratos con n8n](../ARCHITECTURE.md#4-integraciones-con-n8n) y el [motor de reservas](../../../../workflows/08-public-booking-engine/v4/README.md) |
| Cambiar el diseño o agregar una dependencia | [ARCHITECTURE.md, secciones 3, 6 y 7](../ARCHITECTURE.md#6-estilos-y-recursos) |
| Publicar, comprobar o regresar una versión | [OPERACION.md](OPERACION.md) |
| Saber por qué algo es como es | [CHANGELOG.md](../CHANGELOG.md) y los [registros](#históricos) |

## Vigentes

| Documento | Para quién | Contenido |
|---|---|---|
| [README del proyecto](../README.md) | Todos | Estado de cada función, instalación local, comandos y pendientes técnicos |
| [REGLAS-DE-NEGOCIO.md](REGLAS-DE-NEGOCIO.md) | Dueño y desarrollo | Datos confirmados del hotel, tarifas, reserva en línea, qué se puede publicar y decisiones pendientes |
| [OPERACION.md](OPERACION.md) | Dueño y soporte | Publicar, comprobar, regresar, cambiar contenido, atender solicitudes y fallas |
| [ARCHITECTURE.md](../ARCHITECTURE.md) | Desarrollo | Estructura, build, contratos con n8n, estilos, accesibilidad y pruebas |
| [CLAUDE.md](../CLAUDE.md) | Asistente y desarrollo | Reglas que no se deben romper |
| [CHANGELOG.md](../CHANGELOG.md) | Todos | Cambios por fecha de publicación |

## Históricos

| Fecha | Registro |
|---|---|
| 2026-12-24 | [Mejoras del sitio e incidente del servidor sin memoria](changes/2026-12-24_mejoras-del-sitio.md) |
| 2026-12-26 y 27 | [Reserva en línea y diseño con el mural](changes/2026-12-27_reserva-en-linea-y-diseno.md) |

## Documentos de otras partes que usa este sitio

| Documento | Para qué |
|---|---|
| [Motor de reservas `v4`](../../../../workflows/08-public-booking-engine/v4/README.md) | Disponibilidad, solicitudes, correos y sus runbooks |
| [Limpieza de prerreservas `v5`](../../../../workflows/08-public-booking-engine/v5/README.md) | Qué cancela n8n solo, y por qué no toca las solicitudes web |
| [Reglas de Hotel ERP](../../hotel-erp/docs/REGLAS-DE-NEGOCIO.md) | Qué pasa con una solicitud cuando llega a recepción |
| [Agente telefónico](../../../../workflows/10-hotel-phone-agent/v1/README.md) | En pausa; repite datos y reglas de este sitio |
| [Publicación automática](../../../../docs/ops/panel_autodeploy/README.md) | Cómo llega `main` a producción |

## Reglas para documentar

- Documentos en español de México; código, commits y PR en inglés.
- El repositorio es público: sin claves, datos de huéspedes, datos bancarios, correos internos ni detalles de acceso al servidor.
- Un cambio de comportamiento actualiza su documento en el mismo PR. Un dato vive en un solo documento; los demás lo enlazan.
- Un dato del hotel se publica solo si lo confirmó el dueño: anota la fecha en [REGLAS-DE-NEGOCIO.md](REGLAS-DE-NEGOCIO.md).
- Lo que no se comprobó se marca con `TODO(verify)`.
- Un cambio importante agrega un registro en `changes/` (`AAAA-MM-DD_tema.md`) y una línea en esta tabla.
