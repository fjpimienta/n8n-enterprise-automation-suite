# Mejoras del sitio del 24 de diciembre de 2026

Registro histórico: describe lo que se hizo ese día y no se reescribe. Las fechas son hora del centro de México. El estado actual
está en el [README](../../README.md).

## Resultado

| Medición móvil | Antes | Después | Dónde se midió |
|---|---|---|---|
| LCP | 4.3 s | 0.9 s | Local, 4G lento, mediana de 3 |
| LCP | Sin medir | 0.8 s | Producción, PageSpeed |
| Rendimiento | Sin medir | 96 | Producción, PageSpeed |
| Peso de la página | 5.0 MB | 0.4 MB | Local |
| Accesibilidad | 78 | 100 | Producción, PageSpeed |
| SEO | 92 | 100 | Antes en producción, después en local |
| CLS | 1.03 en local | 0.113 en producción | No son comparables; la meta es 0.1 o menos |

## Cambios

| PR | Cambio |
|---|---|
| [#1516](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1516) | Los documentos coinciden con el código: el formulario ya exigía un éxito explícito |
| [#1517](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1517) | HTML prerenderizado, fotos WebP, íconos locales y chat después del contenido |
| [#1520](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1520) | Se retira `@lucide/angular` y se usa un archivo SVG propio |
| [#1522](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1522) | Se documentan la publicación automática y el límite de memoria |
| [#1523](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1523) | Menú accesible, navegación con teclado y contraste |
| [#1526](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1526) | Descripción para buscadores, URL canónica e imagen para compartir |
| [#1528](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1528) | Los textos dejan de prometer disponibilidad en línea |
| [#1530](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1530) | Se registra el LCP de producción |
| [#1531](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1531) | Un botón de WhatsApp reemplaza el formulario de fechas |

El último release del día fue el [#1532](https://github.com/fjpimienta/n8n-enterprise-automation-suite/pull/1532). El dueño comprobó
en su celular que el botón de WhatsApp funciona.

## Decisiones

- **Texto verde oscuro sobre terracota.** Se conserva el color de la marca; el contraste pasa de 2.3:1 a 6.6:1. La alternativa era
  un fondo café oscuro con texto blanco, con un cambio visual mayor.
- **Títulos en Georgia.** Así se veían ya: Tabler reemplazaba a Merriweather, que se descargaba sin usarse.
- **Total de habitaciones en lugar de «Disp.».** El número era fijo y no reflejaba disponibilidad real.
- **Formulario oculto, no borrado.** Permite reactivar la reserva cuando el flujo completo esté probado.

## Incidente: servidor sin memoria

- **Qué pasó:** el primer release del día agregó `@lucide/angular`. Compilar el sitio pasó de 0.95 GB a 5.4 GB de memoria, en un
  servidor de 3.8 GB. El sistema terminó el build y el servidor dejó de responder por un tiempo.
- **Impacto:** los sitios del servidor quedaron sin acceso. No se detectó pérdida de datos y los contenedores volvieron sanos.
- **Solución:** se pausó la publicación automática, se reinició el servidor y se publicó el #1520, que baja el build a 1.7 GB.
  Después se reactivó la publicación.
- **Causa de fondo:** la memoria del build no se midió antes de publicar.
- **Prevención:** medir la memoria antes de agregar dependencias
  ([cómo hacerlo](../OPERACION.md#memoria-del-build)). Sigue pendiente un límite de memoria en el servidor.
