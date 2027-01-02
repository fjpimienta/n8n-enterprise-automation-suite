# Fechas y zona horaria en Agro ERP

Regla: **"hoy" es el día calendario de Ciudad de México** (`America/Mexico_City`, UTC-6 sin horario de verano), no el día UTC
ni el del navegador. Desde las 18:00 de Ciudad de México, en UTC ya es el día siguiente; por eso un "hoy" calculado en UTC
funciona toda la mañana y falla cada tarde.

Estados usados aquí: *comprobado* = leído en el código o probado; *deducido* = se desprende del código, sin confirmar con datos.

## 1. Parte técnica

### Qué función usar

| Función | Dónde | Zona | Uso |
|---|---|---|---|
| `todayInMexicoCity()` | `src/app/features/livestock/panel-livestock.util.ts` | Ciudad de México | Fecha propuesta en los formularios de ganadería |
| `daysSinceInMexicoCity()` | `src/app/features/livestock/panel-livestock.util.ts` | Ciudad de México | Días transcurridos desde una fecha |
| `todayCdmx()` | `src/app/features/agriculture/utils/agri.util.ts` | Ciudad de México | Lo mismo en palma |
| `todayLocal()` | `src/app/features/livestock/palpations/utils/palpation-dates.ts` | La del navegador | Solo el reporte de palpaciones; no usarla para guardar |
| `healthEventDay()` | `src/app/features/livestock/panel-livestock.util.ts` | Ciudad de México | Mostrar el día de un evento leído de `cattle_health_logs` |
| `fn_livestock_chat_today()` | Base de datos | Ciudad de México | "Hoy" del alta por panel, del chat, de las ventas (123) y de las vistas (125 y 126) |

No usar `new Date().toISOString().split('T')[0]` ni `.slice(0, 10)` para obtener "hoy". Sí es correcto para dar formato a una
fecha construida con `Date.UTC(...)`, como en los periodos de los reportes.

### Dónde se propone la fecha de hoy en ganadería

| Pantalla | Campo | Columna | Estado |
|---|---|---|---|
| Alta clásica | Fecha de nacimiento | `cattle_livestock.birth_date` (`DATE`) | Corregido en #1536 |
| Alta por panel (empresas habilitadas) | Fecha de nacimiento | La recibe `sp_register_livestock_panel`, que rechaza fechas futuras | Ya era correcta |
| Sanidad | Fecha del evento | `cattle_health_logs.event_date` (`TIMESTAMP`) | Corregido en #1536 |
| Pesar | Fecha del pesaje | `cattle_weight_logs.log_date` (`TIMESTAMP`) | Corregido en #1536 |
| Gastos | Fecha del gasto | `cattle_expenses.expense_date` (`DATE`) | Corregido en el release #1515 |

Los cuatro formularios del animal están en `cattle-detail-modal.component.ts`. La fecha se calcula una vez, al abrir la ventana:
si queda abierta después de la medianoche conserva la del día en que se abrió. El usuario puede cambiarla. En el alta clásica,
Sanidad y Pesar, el formulario **no** impide elegir una fecha futura.

### Cómo se guardan los pesajes y eventos

`log_date` y `event_date` admiten dos formas, y la migración 067 las distingue por la hora:

| Origen | Se guarda | Cómo se lee |
|---|---|---|
| Formularios web, o una fecha dicha al agente | El día a las 00:00 | Es el día calendario; no se convierte |
| Agente sin fecha (`CURRENT_TIMESTAMP`) | El instante en UTC, con hora | `fn_event_ts_cdmx()` lo pasa a Ciudad de México |

La Bitácora (`vw_cattle_event_log`) ya aplica esa conversión, así que los registros nocturnos del agente salen con el día
correcto. **No cambies las herramientas del agente para que guarden la hora de Ciudad de México:** la vista restaría seis horas
otra vez. Toda consulta nueva sobre estas columnas debe usar `fn_event_ts_cdmx()`, no `::date`.

### Monta, castración, desparasitación, parto, destete y muerte (agente)

*Comprobado en el JSON del repositorio.* No tienen la falla: el agente siempre manda la fecha y la calcula con el `HOY ES` de su
prompt, que ya usa `America/Mexico_City` en Chat Web y WhatsApp. `register_birth_checked`, `births_batch_register` y `log_empadre_entry`, sin fecha, usan el día de Ciudad
de México. Varias de esas funciones de la base conservan `CURRENT_DATE` como valor por omisión, pero ninguna herramienta la llama sin fecha.
**Una herramienta o pantalla nueva debe mandar siempre la fecha**, y el prompt debe conservar esa línea.

### Pesajes, salud general y mensajes escritos sin conexión (migración 129, en producción desde el 2026-12-29)

`log_cattle_weight` y `log_health_event` aceptan `event_date` opcional: sin ella, o si es hoy, guardan el instante; con otro día, ese día a las 00:00; una fecha
futura no guarda nada. Un mensaje de otro día le llega al asistente con la línea `[ESCRITO SIN CONEXIÓN el …]`, que dice qué día es «hoy» en ese mensaje.

WhatsApp usa la misma línea con la hora que manda Meta (migración 132, en producción desde el 2027-01-02). ⚠️ Esa hora parece ser la de cuando Meta recibe el mensaje, no la de cuando se escribió: para
un mensaje escrito sin señal, **no cuentes con que quede el día en que se escribió** hasta probarlo en un teléfono. Mientras tanto, el usuario debe decir el día ([`132_RUNBOOK.md`](../database/migrations/132_RUNBOOK.md)).

### Pruebas

`cattle-detail-modal.component.spec.ts`, bloque `default dates`: a las 18:00 en punto propone el mismo día y a la medianoche de
Ciudad de México cambia al siguiente. Toda pantalla nueva que proponga "hoy" debe probar esas dos horas con el reloj simulado
(`vi.useFakeTimers({ toFake: ['Date'], now: ... })`); una prueba con la hora real pasa casi todo el día aunque el código falle.

### Vigencia de 60 días de TB y brucelosis en ventas

Las funciones de venta comparaban contra `CURRENT_DATE`, el día UTC, y desde las 18:00 contaban un día más. Desde la migración 123
([`123_RUNBOOK.md`](../database/migrations/123_RUNBOOK.md), aplicada en producción el 2026-12-24) usan `fn_livestock_chat_today()`. La
ventana de salida cuenta igual con `daysSinceInMexicoCity()`. Si cambias una, cambia la otra.

### Vistas de cumplimiento, tablero de hato, palpaciones y formulario de gastos

La migración 125 ([`125_RUNBOOK.md`](../database/migrations/125_RUNBOOK.md)) pasa al día de Ciudad de México `vw_cattle_kpi`, las vistas de
cumplimiento y la fecha de las palpaciones (`vw_palpation_events` y `fn_repro_palpations`, que usa el agente). Aplicada en producción
el 2026-12-25. En el mismo cambio, la lista de eventos sanitarios del formulario de gastos usa `healthEventDay()`, con la
regla de `fn_event_ts_cdmx()`. `production_units.last_update_at` no se convierte: guarda la hora local impresa en la constancia.

### Edad de los animales, reportes de partos y confirmaciones del agente

La migración 126 ([`126_RUNBOOK.md`](../database/migrations/126_RUNBOOK.md), en producción desde el 2026-12-25) pasa al día de Ciudad de México
`vw_animal_effective_birth`, `fn_estimate_birth_from_fire_number`, `sp_repro_list_births` y `sp_repro_births_summary`. Su parte de n8n hace que
`log_vaccination_event`, `log_supplement_event` y `log_cattle_weight` **devuelvan** el día con `fn_event_ts_cdmx()`; lo que guardan no cambia.

### Pendientes

- **Nombre del CSV de la bitácora de eventos:** `cattle-event-log` usa el día UTC en el nombre del archivo, no en los datos.
- **Registros anteriores:** contados en producción el 2026-12-24. Solo había gastos corridos: los 20 de las empresas 5 y 6 se corrigieron ese día
  con la migración 124 ([`124_RUNBOOK.md`](../database/migrations/124_RUNBOOK.md)). Quedan sin corregir 4 gastos y 2 compras de la empresa 3, que es de pruebas.
- **Dos pesajes de la empresa 5** (capturados el 2026-05-21 antes de las 18:00) tienen la fecha del 22. No vienen de esta falla.

## 2. Parte operativa

### Qué cambia para el usuario

En **Nuevo Registro**, **Sanidad** y **Pesar**, la fecha propuesta es la de hoy a cualquier hora. Antes, desde las 18:00 aparecía
la de mañana. Todo lo demás funciona igual.

### Publicar

Es un cambio solo de frontend: no lleva migración ni importación en n8n. Un merge a `main` lo publica con la tarea del
servidor, que revisa cada 5 minutos ([cómo funciona](../../../../docs/ops/panel_autodeploy/README.md)).

### Comprobar en producción

Hazlo **después de las 18:00** de Ciudad de México; antes de esa hora la versión con la falla también muestra la fecha correcta.

1. Abre Agro ERP y recarga la página dos veces: la app instalada puede mostrar la versión anterior en la primera carga.
2. En el inventario de ganadería, pulsa **Pesar** en cualquier animal. La fecha debe ser la de hoy. Cierra **sin guardar**.
3. Repite con **Sanidad** y, si tu usuario puede dar de alta, con el botón de nuevo registro. Cierra sin guardar.

### Si aparece la fecha de mañana

| Revisa | Qué hacer |
|---|---|
| Sigue la versión anterior | Cierra todas las pestañas de la app, ábrela de nuevo y recarga |
| El sitio no se publicó | Revisa la tarea del servidor con su guía, enlazada arriba |
| El reloj del equipo está mal | Corrige la hora: la app toma la del equipo y la convierte a Ciudad de México |

### Si ya se guardó un registro con la fecha equivocada

- **Fecha de nacimiento:** se corrige en el inventario, con **Editar ficha del animal**.
- **Evento de sanidad o pesaje:** la app no permite editarlos ni borrarlos. No los vuelvas a capturar, porque quedarían
  duplicados. Anota el animal, la fecha guardada y la correcta, y pasa el caso al dueño del sistema.
- Para contarlos, usa [`shifted_dates_count.sql`](../database/discovery/shifted_dates_count.sql): solo lee y muestra conteos por empresa.
- Corregir varios registros exige primero una consulta de solo lectura, por empresa, y después una migración numerada con
  respaldo, dry run y runbook. Nunca SQL suelto.

### Regresar a la versión anterior

Se revierte el PR #1536 con un PR a `develop` y un release a `main`. No hay nada que deshacer en la base ni en n8n. Mientras tanto,
el usuario puede corregir la fecha a mano antes de guardar.
