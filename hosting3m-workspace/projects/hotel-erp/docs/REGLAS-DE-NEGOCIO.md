# Reglas de negocio del Hotel ERP

Qué decide el sistema, por qué y en qué archivo está cada regla. Revisado contra el código el 2026-12-29. Los pasos para usar cada pantalla están
en la [guía de operación](GUIA-OPERACION.md); los códigos de error, en el [contrato con el backend](contrato-backend.md).

"Dueño" en la columna de origen significa que el dueño decidió la regla; "Diseño", que se eligió al construirla y se puede cambiar. Las rutas de
código parten de `src/app/`.

## 1. Estados de una reserva

La etapa que ve el usuario **no siempre es** el valor guardado en `hotel_bookings.status`: antes del check-in se calcula con el saldo
([`reservation-stage.ts`](../src/app/features/booking/logic/reservation-stage.ts)).

| Etapa en pantalla | `status` guardado | Condición | ¿Aparta la habitación en la página web? |
|---|---|---|---|
| Pendiente | `pending` | Sin pagos | No |
| Pendiente | `confirmed` con saldo y sin pagos (reservas anteriores a la regla) | Sin pagos | Sí |
| Prerreserva | `confirmed` | Con abono y con saldo | Sí |
| Confirmada | `confirmed` | Sin saldo | Sí |
| Hospedado | `checked_in` | Check-in hecho | Sí |
| Finalizada | `checked_out` | Check-out hecho | No |
| Cancelada | `cancelled` | Cancelada, o no llegó y no había pagado | No |
| No llegó | `no_show` | No llegó y el hotel conserva el pago | No |

- **Confirmada solo con pago total** (dueño, 2026-12-25). La impresión de un abono parcial dice "Prerreserva" y el saldo.
- ⚠️ **Una prerreserva se guarda como `confirmed`, nunca como `pending`.** El motor público solo cuenta `confirmed` y `checked_in`; guardarla como
  `pending` volvió a poner a la venta habitaciones con abono (corregido en #1597).
- Una reserva sin costo (total 0) no tiene nada que pagar: se confirma con el botón **Confirmar**.
- Dentro del ERP, las tres etapas previas a la llegada apartan la habitación.

## 2. Fechas y traslapes

| Regla | Origen | Código |
|---|---|---|
| El día se calcula en la Ciudad de México. Una fecha guardada a las 00:00 UTC es una fecha sin hora y conserva su día | Diseño | `bookingDay()` en `finance/logic/cash-ledger.ts` |
| Dos estancias de la misma habitación chocan si comparten al menos una noche; con hora real en las dos, si se cruzan en el tiempo | Diseño | `booking/logic/overlap.ts` |
| Hora de salida: **11:00**, la misma que publica el sitio del hotel. Se usa cuando la salida guardada solo tiene fecha; una hora real guardada se respeta. Está en un solo lugar, `CHECK_OUT_HOUR` | Dueño, 2026-12-30 | `booking/logic/overlap.ts` |
| Entrada 15:00 cuando solo hay fecha | Diseño | `booking/logic/overlap.ts` |
| Las noches se cuentan por días de calendario, no por horas; una estancia del mismo día cuenta como 1 | Diseño | `stayNights()` en `finance/logic/hotel-kpis.ts` |
| Una renta con total mayor que 0 y menor que 400 se trata como renta por hora | Diseño | `booking/logic/overlap.ts`, `finance/logic/hotel-kpis.ts` |
| Mover conserva el número de noches y no toca importes; solo reservas pendientes o confirmadas, y nunca si tocan un mes cerrado | Diseño | `booking/logic/move-rules.ts` |
| Solo ADMIN modifica una reserva cuya salida ya pasó | Dueño, 2026-12-14 | `booking/logic/reservation-rules.ts` |
| Solo ADMIN captura llegadas, salidas y cobros con fecha de días anteriores | Diseño | `booking/logic/backdate.ts` |

## 3. Cobros, saldos y correcciones

- **Dos registros del mismo dinero:** `hotel_bookings.amount_paid` (lo pagado de la reserva) y `hotel_booking_payments` (cada cobro en caja). Deben
  coincidir. Si no, **Caja y gastos** avisa "tienen un «Pagado» distinto de la suma de sus cobros en caja". Ocurre, por ejemplo, si una reserva se marca pagada directamente en
  la base; se arregla con **Corregir pago**, no con SQL.
- **Saldo inicial de Conciliación:** es lo que la cuenta tenía de verdad al empezar ese día. En **Caja y gastos** reemplaza lo acumulado de esa cuenta, no se
  suma; la diferencia aparece como «Ajuste de conciliación» en el periodo que incluye ese día. Los periodos anteriores no cambian (`finance/logic/cash-ledger.ts`,
  `anchorOpenings`; [registro](changes/2026-12-29_opening-balance-anchor.md)).
- **Abono grupal:** se reparte en orden, cubriendo cada saldo antes de pasar al siguiente. Un reintento parte del saldo guardado en el servidor.
- **Corregir pago** (solo ADMIN, dueño 2026-12-26; H018): se captura cuánto se cobró **en total**, con motivo de 5 a 300 caracteres. La base calcula la
  diferencia y actualiza cobro y reserva en la misma transacción. No admite reservas canceladas, montos mayores que el total, fechas futuras ni meses
  cerrados. Código: `finance/logic/payment-correction.ts`.
- **Salir con adeudo:** solo ADMIN; los demás deben cobrar el saldo (dueño, 2026-12-14). Código: `booking/logic/stay-account.ts`.
- **Cuentas:** efectivo va a la caja; transferencia y tarjeta, al banco (`accountOf()` en `finance/logic/cash-ledger.ts`).
- **Límite conocido:** dos equipos que cobran la misma reserva en el mismo instante todavía pueden chocar; resolverlo exige un cambio en el servidor.

## 4. Corte de caja (H017)

La base hace el cálculo; la pantalla solo envía lo contado, lo retirado, la nota y lo que tenía a la vista.

- **Debe haber** = lo que quedó en el corte anterior + cobros en efectivo − gastos en efectivo aprobados, registrados desde ese corte.
- Las transferencias y tarjetas no pasan por la caja de recepción (dueño, 2026-12-26).
- El primer corte solo fija el fondo inicial.
- Cancelar una reserva cobrada en efectivo cuenta como dinero devuelto.
- Lo capturado con fecha anterior al día del último corte no se suma; se informa aparte.
- Una diferencia exige una nota de al menos 5 caracteres. Un corte guardado no se edita ni se borra.
- Si entró un cobro, un gasto u otro corte mientras se contaba, se rechaza con `SHIFT_CHANGED` y se revisa de nuevo.
- Los movimientos entre caja y banco no entran en el corte: se registran en **Registrar depósito / retiro**.

**PDF "Corte de caja" (reporte del periodo, distinto del corte por turno):** TOTAL NETO = importe de las reservas listadas − gastos listados, sin sumar
impuestos. Las canceladas y los subtotales de grupo se imprimen, pero no suman.

Reglas completas: inicio de [`H017_shift_cash_cuts.sql`](../database/proposals/H017_shift_cash_cuts.sql).

## 5. Huéspedes que no llegaron

En **Captura atrasada**, para reservas con llegada pasada y sin check-in (`booking/logic/backfill.ts`):

| Caso | Se guarda | Efecto en el dinero |
|---|---|---|
| Sin pagos | `cancelled` con la nota `[No llegó: ...]` | Ninguno |
| Con pago | `no_show`; el total pasa a ser lo pagado y el total original queda en la nota | El hotel **conserva** el pago como penalización (dueño, 2026-12-27) y sigue contando en caja |

No se usa `cancelled` cuando hay pago, porque la caja y el corte leen una cancelación como dinero devuelto. Si lo pagado no coincide con los
cobros de la caja, el cierre se rechaza y primero se corrige el pago. Los [indicadores](HOTEL-KPIS.md) no cuentan ninguno de los dos casos.

## 6. Solicitudes de la página web

- Llegan como `pending`, con una nota que empieza con `Web Lead:`. No hay columna de canal: **esa nota es la única marca**, así que no se debe borrar.
  Al editar la reserva, el ERP la conserva (`booking/logic/web-request.ts`).
- Está "por atender" mientras no tenga pago ni confirmación y su salida no haya pasado.
- El total lo calcula el servidor: noches × (precio + cargo por persona adicional). La regla está en dos lugares que se cambian juntos: el
  [motor público](../../../../workflows/08-public-booking-engine/v4/README.md) y `hotel-website`.
- Una tarea de n8n cancela cada 15 minutos las reservas `pending` sin pago con más de 2 horas cuyo `source` no sea `direct`
  ([`v5/Clean Prereservas`](../../../../workflows/08-public-booking-engine/v5/README.md)). Las solicitudes web quedan con `direct`, el valor por omisión de la
  columna, así que **no** se cancelan solas (comprobado por el dueño en producción el 2026-12-29).
- El hotel recibe un correo por cada solicitud guardada; lo envía n8n, no el ERP.

## 7. Mensajes de WhatsApp

El ERP **nunca envía** mensajes: abre WhatsApp con el texto escrito y la persona lo manda (`booking/logic/whatsapp-message.ts`). El texto solo dice
"confirmada" si la reserva está pagada por completo. El botón exige un teléfono mexicano de 10 dígitos. El **Resumen del día** lleva números de habitación y
montos, nunca nombres ni teléfonos.

## 8. Panel, disponibilidad y resumen

- **Libre en el Panel:** no cuentan como libres las sucias ni las que reciben una llegada hoy.
- **Disponibilidad:** usa la misma regla de traslapes que las reservas. Para una entrada hoy no ofrece habitaciones en mantenimiento; para otra fecha las
  ofrece con aviso. El total es precio por noche × noches (`next/logic/availability.ts`).
- **Resumen del día** (solo ADMIN): los cobros son el dinero recibido ese día, incluidos anticipos; "Por cobrar" siempre es el saldo de este momento, y las
  rentas por hora se cuentan aparte de llegadas y salidas (`next/logic/daily-summary.ts`).

## 9. Huéspedes repetidos

- **Unificar** es solo para ADMIN. Mueve las reservas al registro que se queda, completa los datos que le falten y no cambia fechas ni pagos.
- El registro repetido no se borra: queda con la nota `[Unificado con #N ...]`, que es **lo que lo oculta** de la lista. No la borres.
- Solo se marcan de antemano los de nombre completo idéntico, con tres palabras o más (o un contacto en común) y sin datos que se contradigan. Los demás los
  decide una persona, porque hay homónimos.
- "Frecuente" es quien tiene 3 estancias o más. Código: `admin/logic/guest-directory.ts`.

## 10. Personal y permisos

- Altas, roles y accesos pasan por `crud/v6` y los procedimientos `sp_access_*`; el ERP nunca escribe en `users` ni en `user_companies`.
- Una cuenta que también pertenece a otra empresa conserva su nombre y contraseña: aquí solo se cambia su rol y su acceso.
- Quitar un acceso surte efecto en la siguiente petición al gateway (`403 ACCESS_REVOKED`) y cierra la sesión. **Límite:** el servidor de archivos sigue aceptando
  el token hasta que vence (8 horas).

| Acción de la interfaz | ADMIN | EDITOR (recepción) |
|---|---|---|
| Marcar limpia, agregar cargo extra, editar reservas vigentes, hacer corte de caja | Sí | Sí |
| Resolver fallas y ver costos de reparación | Sí | No |
| Salir con adeudo | Sí | No |
| Editar reservas pasadas y capturar con fecha anterior | Sí | No |
| Unificar huéspedes y corregir pagos | Sí | No |

Fuente: [`next/logic/permissions.ts`](../src/app/next/logic/permissions.ts) y las rutas. Ocultar un botón no es un control de seguridad: el rol lo revisan
el gateway y, en caja y cierres, la base.

## 11. Pendientes de decisión

| Tema | Estado |
|---|---|
| **IVA e ISH en reservas con factura** | El PDF suma 16 % + 2 % sobre el total guardado y el sistema lleva el saldo sin ese 18 %. El dueño lo pospuso a enero de 2027 y pidió no tocarlo antes. El dueño confirmó el 2026-12-27 que el precio capturado **ya los incluye**, así que el PDF los suma dos veces |
| **Migrar el resto de las pantallas a `crud/v6`** | Etapa 1 lista: `v5` revisa el acceso vigente en cada petición. Etapa 2 preparada, sin importar en n8n: [runbook](../../../../workflows/06-dynamic-crud-engine/v6/HOTEL_MODELS_RUNBOOK.md). Huéspedes va primero; reservas y dinero, después del ajuste de IVA e ISH |
| **Reseñas del sitio público** | Apagadas; falta decidir si serán públicas |
