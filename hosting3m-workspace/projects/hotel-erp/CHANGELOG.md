# Changelog

Cambios notables del **Hotel ERP** (`hosting3m-workspace/projects/hotel-erp`). Formato basado en
[Keep a Changelog](https://keepachangelog.com/es-ES/1.0.0/) y versiones con [Semantic Versioning](https://semver.org/lang/es/).

## [Sin publicar]

> Todo lo de esta sección **ya está en producción** (releases #1590 a #1678, del 2026-12-25 al 2026-12-27). "Sin publicar" solo significa que no se le ha asignado número de
> versión. Los puntos marcados con #1730 y #1732 son posteriores: están en `main` desde el 2026-12-29. Los de #1737 y #1738, en producción desde el 2026-12-30 (release #1740). Resumen por PR: [`docs/changes/2026-12-27_hotel-operation-release.md`](docs/changes/2026-12-27_hotel-operation-release.md).

### Agregado

* **Preparación para `crud/v6` (sin publicar, sin cambios visibles):** un solo archivo decide qué modelos del hotel usan el gateway nuevo; hoy, ninguno. La sesión también se cierra
  si `v6` responde que la persona ya no tiene acceso. Requiere importar `v6/CRUD` antes de mover el primer modelo.
* **Corregir pago (solo ADMIN):** en Caja y gastos, el administrador dice cuánto se cobró de verdad por una reserva y el motivo. La pantalla muestra antes de
  guardar qué cambia en la caja y en la reserva; queda en la Bitácora con el usuario. Sirve para reservas marcadas como pagadas sin dinero, cobros
  que no se registraron y cobros repetidos. Respeta los meses cerrados. Requiere la propuesta H018 (en producción desde el 2026-12-26); sin ella los botones no aparecen. Sin cambios en n8n.
* **Recordatorio de llegada:** el Panel avisa cuántos huéspedes llegan mañana y cuánto falta por cobrar. Al tocarlo abre Reservas con esas llegadas
  y un botón que deja el recordatorio escrito en WhatsApp, con folio y saldo. No envía nada por su cuenta. Sin cambios de base de datos ni de n8n.
* **Corte de caja:** al terminar el turno, recepción captura el efectivo contado y el sistema muestra cuánto debía haber y la diferencia. Con
  diferencia pide una nota. Cada corte guarda quién lo hizo, lo que se retiró y lo que quedó para el siguiente turno, y no se puede editar ni
  borrar. Requiere la propuesta H017 y el cambio de `v5` en n8n (en producción desde el 2026-12-26); sin ellos, la pantalla avisa que no está habilitada.
* **Quitar un acceso surte efecto de inmediato:** antes, una sesión abierta seguía sirviendo hasta 8 horas. Ahora el servidor revisa el acceso y el rol
  en cada petición, y la sesión se cierra con una explicación. Requiere el cambio de `v5` en n8n.
* **Solicitudes web en el Panel:** un aviso con cuántas solicitudes de la página web siguen sin atender y cuándo llega la más próxima; al tocarlo
  abre Reservas con esas solicitudes. En la lista llevan la etiqueta «Web» con las personas y, si son distintos, el nombre y teléfono
  capturados en la página. Editar una solicitud ya no borra esos datos.
* **Reserva por WhatsApp:** botón en cada reserva por llegar que abre el chat del huésped con el mensaje escrito (folio, fechas, total, abonado y
  saldo). Solo dice «confirmada» si está pagada por completo. No envía nada por su cuenta. Sin cambios de base de datos ni de n8n.
* **Huéspedes:** buscador (nombre, teléfono, ciudad, correo o documento), filtros con conteo (hospedados, por llegar, frecuentes, VIP, con
  saldo, sin contacto), orden y agrupación. Cada huésped abre una ficha con sus estancias, noches, pagos y saldo, y «Nueva reserva» lleva
  sus datos al formulario. Las rentas por hora sin nombre («Descanso») quedan aparte.
* **Reutilizar huéspedes:** el check-in sin reserva y la reserva nueva sugieren a los ya registrados al escribir nombre o teléfono. Lo que se
  captura en el check-in y le faltaba al huésped (documento, teléfono, ciudad) ahora sí se guarda. Una reserva de varias habitaciones usa un
  solo registro.
* **Captura atrasada** también sugiere a los huéspedes registrados: la estancia queda en su historial y ya no crea otro registro. Si
  falla al guardar, el reintento tampoco duplica al huésped.
* **Captura atrasada con fecha de ayer:** la salida sugerida quedaba en el futuro (antes de las 12:00) o antes de la llegada, y no dejaba
  guardar. Ahora se sugiere una salida válida o se deja vacía para que la captures, y el aviso explica qué hacer si el huésped sigue hospedado.
* **Unificar repetidos (solo ADMIN):** une dos registros de la misma persona. Mueve las reservas y completa los datos que falten; no borra nada
  (el registro repetido conserva una nota con las reservas movidas) y no toca fechas ni pagos. Sin cambios de base de datos ni de n8n.
* **Unir muchos repetidos a la vez:** ya vienen marcados los que tienen el mismo nombre completo y ningún dato distinto, y un botón une los marcados
  de un grupo o de todos, con avance y «Detener». Los dudosos (nombre corto, otro teléfono) quedan sin marcar. También se sugieren nombres que
  cambian en una letra. La etiqueta «Se queda» ya no se corta en el celular.
* La lista de huéspedes lee todas las páginas y avisa si no pudo cargar, en lugar de decir que no hay huéspedes.

* **Día correcto después de las 18:00:** las llegadas, salidas y rentas por hora de la tarde-noche aparecían un día después en el rack, el
  detalle de la habitación, el check-in y la edición. Al ampliar o editar una estancia así, además se recorría la llegada; ahora se
  conserva la original con su hora.

* **Reservas aprovecha mejor la pantalla:** sin el título repetido, con márgenes más chicos en el celular y con Entrada y Salida en la misma fila.
  «Abono» y «PDF» están en el encabezado de la lista, porque actúan sobre las reservas marcadas; en el celular quedan a la vista al
  bajar mientras haya alguna marcada.
* **Personal aprovecha mejor la pantalla:** sin el título repetido, con márgenes más chicos en el celular y con el rol en la misma fila que
  «Editar» y «Quitar acceso». Arriba dice cuántas personas hay.
* **Huéspedes, Inventario y Corte de caja aprovechan mejor la pantalla:** sin el título repetido y con márgenes más chicos en el celular. En
  Huéspedes, el buscador y «Nuevo» van en la misma fila. En Inventario, los tres totales van en una fila y «Nuevo» está junto a los filtros. En
  Corte de caja, «Efectivo contado» y «Se retira» van en la misma fila.
* **Calendario, Captura atrasada, Caja y gastos, Indicadores, Conciliación, Cierre de periodos y Bitácora aprovechan mejor la pantalla:** sin
  el título repetido y con márgenes más chicos en el celular. En Caja y gastos, los periodos ya no se salen de la pantalla (en el celular no se
  alcanzaba «Día»), «Personalizado» ahora se llama «Rango», y los totales van de dos en dos, igual que los indicadores.
* **Resumen del día (solo ADMIN):** ocupación, cobros y gastos por método, llegadas, salidas y saldos por habitación, de hoy o de ayer, con un
  botón que abre WhatsApp con el texto escrito. No envía nada por su cuenta ni incluye datos de huéspedes. Sin cambios de base de datos ni de n8n.
* **Disponibilidad:** habitaciones libres entre dos fechas, por tipo y con el total de la estancia. «Reservar» abre el formulario con las fechas y
  la habitación elegidas. Usa la misma regla de traslapes que las reservas.
* **Guía de operación** al día: Panel por tipos, Disponibilidad, Resumen del día, Captura atrasada y avisos de error.

* **Captura atrasada (solo ADMIN).** Nueva pantalla `/dashboard/captura-atrasada` para registrar en una sola sesión lo
  que no se capturó en días pasados: estancias que ya terminaron, estancias que siguen «en casa» en el sistema y
  reservas con llegada pasada sin check-in. Los cobros quedan con la fecha en que ocurrieron y no se toca el estado de
  las habitaciones en estancias pasadas.
* Fecha y hora real de salida en el check-out y fecha del cobro en el modal de abono, visibles solo para ADMIN. Una llegada,
  salida o cobro anterior a hoy lo rechaza el servicio si el rol no es ADMIN; el cierre de periodo (H014) sigue rechazando
  cobros de un mes cerrado.
* Aviso en el inicio (ADMIN) con los últimos 7 días sin check-in, check-out ni cobros, con enlace a la captura atrasada.
* El check-out de un ADMIN ahora pregunta «¿Cuándo salió el huésped?» con «Salida ahora» o «Salida en otra fecha», y avisa antes de guardar "ahora" si ya pasó la fecha de salida reservada (antes avisaba en toda estancia de más de un día). Antes, un campo de fecha a medio llenar se tomaba como vacío y la salida quedaba con la fecha de captura.
* Nueva acción `backdateCapture` en `next/logic/permissions.ts` (solo ADMIN). Sin cambios de base de datos ni de n8n.

* **Reservas:** botón «Confirmar» para las pendientes (web o cotización), que revisa antes que sigan pendientes y que la
  habitación esté libre; buscador por huésped, teléfono, habitación o número; filtros por estado y fecha de entrada. En celular
  ya se puede cancelar, y los estados se muestran en español.

* **Avisos cuando una lista no carga:** mantenimiento, rondines, inventario, costos por habitación y tickets del gasto muestran el error
  y un botón «Reintentar» en lugar de aparecer vacíos. Un rondín no se puede guardar si no se pudo leer el de hoy, y una habitación en
  mantenimiento no se libera si no se pudieron leer sus otras fallas.
* **Asignar un activo desde la habitación** ahora sí lo guarda; antes el formulario se cerraba sin guardar.

* **Menú en celular:** «Cerrar sesión» y el cambio de modo quedan siempre visibles al pie; antes, el menú del administrador los
  empujaba fuera de la pantalla y no se podía desplazar. Las secciones del administrador ahora se pliegan: abren Operaciones y la de la
  pantalla actual. Recepción conserva su menú completo. El botón «Nuevo empleado» ya no se sale de su borde.

* **Corrección de Personal:** la lista no cargaba porque la dirección de `crud/v6` conservaba el id del webhook de `v5`. Los errores
  de conexión y de sesión ahora se distinguen.

* **Personal vuelve a funcionar (solo ADMIN):** alta de empleados con contraseña inicial, cambio de rol y contraseña, y quitar o
  devolver el acceso. Usa `crud/v6` y los procedimientos `sp_access_*` que ya usa Agro ERP; sin cambios de base de datos ni de n8n.
  Se retira la vista de usuarios sin acceso del panel.

* **Corregir el nombre y teléfono del huésped desde la reserva**, sin eliminarla ni tocar fechas o pagos. Avisa cuando el huésped
  tiene más reservas, porque el cambio se ve en todas. La pantalla Huéspedes ahora muestra el error si el servidor rechaza un cambio.

### Cambiado

* **Una reserva se confirma solo con el pago total.** Con un abono parcial queda como «Prerreserva»; antes, cualquier abono la
  confirmaba. La lista, los filtros y el calendario distinguen Pendiente, Prerreserva y Confirmada, y muestran cuánto falta. Las
  reservas guardadas antes con saldo también se ven así, sin modificar sus datos. El abono grupal ya no confirma habitaciones sin pagar.
* **Corrección:** una prerreserva vuelve a apartar la habitación en la página web. Se guardaba como `pending`, estado que el motor
  público de reservas ignora, así que la habitación seguía a la venta. Ahora se guarda como `confirmed` y las pantallas siguen
  mostrando «Prerreserva» según el saldo.
* **Corrección:** mantenimiento, limpieza, inspecciones e inventario muestran el error cuando el servidor rechaza un guardado o contesta
  vacío; antes se daba por hecho. Si el ticket se crea pero la habitación no pasa a mantenimiento, se avisa para no duplicarlo.
* **Corrección:** el reporte diario muestra la fecha del gasto tal como se capturó; podía verse un día antes y con una hora inventada.
* El PDF de una prerreserva lleva ese título, lo abonado y lo que falta por pagar. La leyenda «Cotización válida por 15 días» solo
  aparece en presupuestos.

### Corregido

* **Hora de salida a las 11:00** (antes 12:00; #1737): se corrige la hora que se muestra en el Panel, Reservas y Disponibilidad, la salida sugerida
  en Captura atrasada, y las revisiones de choques, de check-in y de noches duplicadas en Indicadores. Las horas reales ya guardadas no cambian. Sin cambios de base de datos ni de n8n.
* **Noches en Caja y gastos:** la lista de ingresos mostraba "2 noches" en reservas de una sola noche. Ahora cuenta días de calendario, igual que los Indicadores. Los importes no
  cambian. Sin cambios de base de datos ni de n8n (#1738).
* **Saldo inicial en Caja y gastos:** el saldo inicial capturado sustituye a lo acumulado hasta ese día, en lugar de sumarse, y la diferencia aparece como «Ajuste de
  conciliación». Los periodos anteriores no cambian. Sin cambios de base de datos ni de n8n (#1730, [registro](docs/changes/2026-12-29_opening-balance-anchor.md)).
* El PDF de Caja y gastos ya no imprime `Resp: undefined` en los gastos sin responsable (#1732).
* **PDF de Corte de caja:** «TOTAL NETO» sumaba 18 % de impuestos sin mostrarlo, contaba dos veces los importes al agrupar e incluía las reservas
  canceladas. Ahora es la suma de los ingresos menos los gastos listados; las canceladas se imprimen, pero no suman. En reportes largos, los totales
  ya no quedan fuera de la hoja. No cambia el PDF de reservas con factura. Sin cambios de base de datos ni de n8n (#1041).
* Los encabezados de las tablas no se leían en modo oscuro.

* **Abono grupal sin cobro doble.** Si el pago fallaba a la mitad, reintentar volvía a cobrar las primeras habitaciones. Ahora
  cada intento parte del saldo guardado en el servidor, avisa qué quedó cobrado y ofrece solo lo que falta. Si el saldo cambió
  desde que se abrió la ventana, no cobra y pide revisar.
* «Buscar Disponibilidad» avisa cuando falla la consulta y ya no descarga todo el historial. Una respuesta vacía del servidor
  se trata como error; antes mostraba todas las habitaciones como libres.
* Las fechas de la lista de reservas usan el día del hotel; una entrada registrada después de las 18:00 aparecía un día después.

* **Reservas se quedaba en «Sincronizando calendario…».** Al entrar desde el Panel (o cualquier pantalla que ya hubiera
  leído las reservas) el indicador no se apagaba nunca. Ahora termina con la lectura; si esta falla o tarda más de 45 s,
  se muestra el error con un botón «Reintentar».
* Al editar una reserva desde la página 2 en adelante, la lista ya no aparece vacía.
* **Una respuesta vacía del servidor ya no cuenta como éxito** al registrar entrada o salida, crear, editar, mover o cancelar una reserva, agregar un
  cargo, cambiar la limpieza o resolver un reporte de mantenimiento. La pantalla avisa que no se confirmó y pide actualizar la lista antes de
  reintentar, porque el cambio pudo haberse guardado. Sin cambios de base de datos ni de n8n (#1039).

### Documentación

* Documentación reescrita en español y alineada con el código: README, ARCHITECTURE y CLAUDE.md. Nuevos: guía de
  operación diaria (`docs/GUIA-OPERACION.md`), índice (`docs/README.md`), contrato con el backend
  (`docs/contrato-backend.md`) y despliegue a producción (`docs/deploy/produccion.md`). El README de propuestas de base de
  datos pasa a español con su estado en producción.
* Se quitaron de la documentación pública los saldos y montos reales y el nombre de un cliente.
* Traducidos al español los documentos vigentes que seguían en inglés: indicadores, posición inicial de caja,
  `production-next`, `environment` (ahora con todas sus claves) y publicación de la demo.
* El contrato con el backend lista todos los códigos de error de H014 a H016 y del gateway, y qué pantallas los
  muestran. Se documentan tres servicios que aún no revisan `error: true` (mantenimiento, rondín e inventario).

## [0.12.0] - 2026-12-18

Versión que agrupa lo publicado entre marzo y diciembre de 2026. Producción usa la interfaz next (`production-next`).

### Añadido

* Calendario (`/dashboard/calendario`): línea de tiempo por habitación y mover reservas pendientes o confirmadas, respetando los meses cerrados.
* Indicadores hoteleros (`/dashboard/indicadores`, solo ADMIN): ocupación, ADR y RevPAR con comparación contra el periodo anterior (`docs/HOTEL-KPIS.md`).
* Caja y gastos con saldos acumulados por periodo y libro de banco y efectivo (propuestas H010 a H012): cobros como filas propias, depósitos y retiros.
* Conciliación banco y efectivo (`/dashboard/conciliacion`, solo ADMIN, propuesta H015): saldos iniciales, depósitos y retiros, y corrección del método de pago de un cobro con motivo.
* Cierre de periodos (`/dashboard/cierres`, solo ADMIN, propuesta H014): cerrar meses completos y reabrir con motivo; la base rechaza cambios en meses cerrados.
* Motivo obligatorio al corregir el método de pago de un gasto (propuesta H016).

* Errores de base de datos visibles en el ERP: si un cobro, movimiento de caja o gasto cae en un periodo cerrado, el formulario muestra «El periodo hasta dd/mm/aaaa está cerrado. Reabre el mes para modificar.» en lugar de aparentar que se guardó. El gateway v5 (`Normalize Data`) devuelve un código y un mensaje seguros y nunca el texto SQL. Requiere importar el nodo `Normalize Data` en n8n (ver `workflows/06-dynamic-crud-engine/v5/README.md`).
* Pantalla «Bitácora» (`/dashboard/bitacora`, solo ADMIN, solo lectura): quién cambió qué y cuándo en cobros, caja, gastos y campos de pago de reservas, con valor anterior y nuevo; filtros por tabla, fecha (día de CDMX), reserva y usuario. Requiere la propuesta H013 en base de datos y n8n; mientras no esté, la pantalla avisa que no está habilitada. Si la respuesta mezcla empresas, no muestra nada.
* Panel de operación rediseñado (solo interfaz "next", sin cambios de backend): las tarjetas de indicadores son los filtros (Disponibles por defecto, se recuerda el último por usuario y empresa), panel único "Para hoy" (salidas, llegadas y limpieza por urgencia, arriba de las habitaciones en móvil), mosaico denso o lista y acciones directas (check-in, check-out, marcar limpia, reportar).
* Nueva interfaz de operación ("next"): panel con KPIs, Room Rack compacto, navegación móvil y tema `theme-hotel` (claro y oscuro). Solo disponible en la configuración "demo"; la compilación de producción sigue mostrando la interfaz actual.
* Configuración de compilación "demo" con datos sintéticos, sin conexión a servicios reales.
* Módulo 'Limpieza' en la interfaz 'next': tablero de prioridades de limpieza por habitación (cambio el mismo día, sucias con llegada hoy, otras sucias, salidas de hoy, listas y bloqueadas por mantenimiento) y acción 'Finalizar limpieza'. Solo disponible en la configuración 'demo'; en el demo la acción se aplica en memoria y se reinicia al recargar. Sin cambios para los usuarios actuales de producción.
* Tablero de Mantenimiento de solo lectura en la interfaz `next` (solo build `demo`): fallas abiertas por prioridad y antigüedad, habitaciones «Bloqueada» o «Con falla pendiente». Sin cambios para los usuarios actuales de producción.

* Publicación del demo como artefacto git: workflow `hotel-demo-artifact.yml` (solo en `main`), empaquetado sin source maps, revisión de fugas, service worker de limpieza, `robots.txt`/noindex y reglas de servidor (`.htaccess` y alternativa nginx). Runbook en `docs/deploy/hotel-demo-publish.md`.
* El demo ya está publicado en su propio subdominio, mediante una descarga manual de la rama `deploy/demo` en el panel (modo manual). Corrección del CI: el workflow ahora crea `environment.ts` (ignorado por git) a partir del archivo de marcadores `environment.demo.ts`; la primera ejecución en `main` falló por esa causa y no publicó nada.

### Cambiado

* La interfaz next ya está en producción con la configuración `production-next` (antes solo en la demo). Las entradas de abajo que dicen "solo disponible en demo" describen el momento en que se agregaron.
* Proyecto Angular renombrado de `dashboard` a `hotel-erp` (carpeta, nombre de compilación y salida `dist/hotel-erp/`). Las rutas `/dashboard/...` y los `system_id` no cambiaron.

* Nuevo icono de la app instalada (PWA) y metadatos de instalación, en `production` y `production-next`: llave de habitación con burbuja de chat y chispa, fondo verde `#0B3D2E` a sangre completa (sin esquinas negras), iconos `any`, `maskable` y `monochrome`, `apple-touch-icon` de 180 px y favicon de 16/32/48 px, todos con nombre versionado (`-v2`). El manifest pasa a "AdminHotel ERP" / "Hotel ERP", `id` `/dashboard` (igual que el `start_url` actual), `lang` `es-MX`, colores de tema y de splash `#0B3D2E` y atajos "Reservaciones" y "Mantenimiento". `sw.js` sube a `hotel-pwa-v3`. Generador reproducible en `tools/pwa-icons/` (con su propio `package.json`, fuera de la instalación del workspace). La demo no cambia. Las apps ya instaladas en Android pueden necesitar reinstalarse para mostrar el icono nuevo. Detalle: `docs/changes/2026-12-08_pwa-icon-refresh.md`.

### Notas

* Las pantallas de conciliación, cierres y bitácora muestran "aún no está habilitada en el servidor" mientras su propuesta de base de datos no esté aplicada.

## [0.11.0] - 2026-03-25

### 🛡️ Seguridad & Arquitectura (Boundary Resilience)

* **MetaCRUD Silent Error Shield:** Implementación de un escudo de validación estricta en `BookingService`. El sistema ahora intercepta respuestas `HTTP 200 OK` de n8n que contienen la bandera interna `error: true`. Las violaciones de base de datos (ej. `idx_prevent_double_checkin_global`) se capturan y lanzan como excepciones reales hacia la UI, evitando que la interfaz y la base de datos se desincronicen.
* **Payload Sanitization:** Limpieza profunda de los paquetes de datos (`INSERT` y `UPDATE`) enviados a PostgreSQL para evitar colisiones de esquemas y errores 500 (CORS bloqueados). El ID de actualización fue movido a la raíz de la petición REST.
* **Signal Binding Fix:** Resolución de errores de inyección de Signals en el DOM (`activeBooking()`), garantizando la transmisión de datos primitivos a los modales hijos.

### 💰 Motor Financiero & Flujos (Business Logic)

* **Soft-Booking vs Hard-Booking:** Arquitectura dual de reservas. El sistema ahora permite registrar "Cotizaciones" (`pending`) que bloquean el inventario sin exigir pago, y evolucionan automáticamente a "Reservas Confirmadas" (`confirmed`) al detectar un abono.
* **Pagos en Cascada (Bulk Waterfall Payments):** Nuevo botón de "Abono Grupal" en el Gestor de Reservas. Permite seleccionar múltiples habitaciones de un cliente (ej. empresas) y distribuir un pago único matemáticamente entre todas las estancias seleccionadas.
* **Extensiones de Estancia Activas:** Los huéspedes con estatus `checked_in` ahora son editables. Al extender los días, el motor financiero recalcula el nuevo `total_amount` vs `amount_paid` y degrada dinámicamente la cuenta de `paid` a `partial` para activar el cobro.
* **Impuestos Dinámicos:** Los PDFs de exportación ahora evalúan el estado de la reserva y la bandera `is_invoiced` para titular el documento de forma inteligente ("PRESUPUESTO DE HOSPEDAJE" vs "COMPROBANTE DE RESERVA").

### 🕒 UX & Timezone Integrity

* **Timezone Offset Shield:** Reemplazo de funciones `toISOString()` por evaluadores de tiempo local (`getFullYear`, `getMonth`). Se erradicó el bug que causaba que el sistema "saltara" al día siguiente después de las 18:00 hrs (UTC-6 CDMX/Mérida).
* **Walk-in Decoupling:** Modificación en `room-detail-modal` para independizar el flujo de *Walk-ins* de las reservas futuras. Si una habitación tiene una reserva para dentro de 3 días, el sistema ahora permite ingresar a un huésped de "Descanso" hoy mismo sin sobrescribir el ID de la reserva futura.
* **Dark Mode UI Fix:** Limpieza de clases estáticas (`bg-light`) en formularios financieros que rompían la jerarquía visual del modo oscuro.

## [0.10.0] - 2026-02-19

### 📄 Documentación Digital & Exportación

* **Motor de Renderizado:** Creación de `projects/ui-pdf-export`, librería agnóstica basada en `jspdf-autotable`.
* **Motor Financiero:** Desglose automático de Base Imponible, IVA (16%) e ISH (2%).
* **Agrupación Inteligente:** Algoritmo que detecta habitaciones del mismo tipo para resumirlas en una partida.

## [0.9.0] - 2026-02-18

### 🚀 Eco-Hotel Optimization (Phase II)

* **Rutas Hijas (Child Routes):** Implementación de arquitectura distribuida para `/mantenimiento`, `/finanzas`, `/inventario`.
* **Estrategia de Carga Asíncrona:** Priorización del Hilo Principal (`Room Rack`) sobre datos secundarios difiriendo la carga.

## [0.8.0] - 2026-02-14

### 🚀 Eco-Hotel Transformation (Phase I)

* **Finanzas & CAPEX:** Separación de OPEX y CAPEX mediante `project_phase`.
* **Mantenimiento (Tickets):** Sistema de incidencias con automatización de estados físicos de cuarto.
* **Gestión de Activos:** Auditoría de equipos físicos en recámaras (TVs, AC).

## [0.7.0] - 2026-02-09
* **AI Concierge Module:** Integración de Asistente Virtual y protocolo MCP con PostgreSQL.

## [0.6.0] - 2026-01-27
* **Finance Module:** Lógica de Check-in con descuentos, y rediseño Mobile-First (Fat-Finger).

## [0.5.0] - 2026-01-13
* **Hotel Core:** MCP Server, Auth Gateway v2.

## [0.3.0] - 2025-12-20
* Lanzamiento Inicial.

## 📦 Authors
**Francisco Jesus Pérez Pimienta**
*Senior Systems Architect & Project Lead*
Hosting3M Automation Suite