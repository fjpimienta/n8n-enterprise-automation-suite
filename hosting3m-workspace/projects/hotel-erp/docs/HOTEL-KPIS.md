# Indicadores hoteleros (ocupación, ADR, RevPAR)

Ruta: `/dashboard/indicadores` (solo ADMIN). Código: `src/app/features/finance/logic/hotel-kpis.ts` (funciones puras
con pruebas unitarias) y `components/hotel-kpis/`. Solo lectura: no escribe datos ni cambia SQL ni n8n.

| Regla | Definición |
|---|---|
| Noches vendidas | Noches de reservas con estado `confirmed`, `checked_in` o `checked_out`. `cancelled`, no-show (`no_show`), `pending` y estados desconocidos nunca cuentan. Desde la regla de prerreservas (2026-12), una reserva futura con pago parcial se muestra como prerreserva, pero se guarda como `confirmed` y sí cuenta; sin ningún pago es `pending` y no cuenta. |
| Noche | Del día de entrada (incluido) al día de salida (excluido), en días de Ciudad de México y con aritmética de texto. Una estancia del mismo día cuenta como 1 noche. |
| Límites del periodo | Las reservas se prorratean: solo cuentan las noches dentro del rango, y el ingreso se reparte por igual entre las noches de la reserva. |
| Ingreso | `total_amount / 1.18` (el total incluye IVA 16 % + ISH 2 %): ingreso por habitación antes de impuestos. |
| Noches disponibles | Habitaciones de la empresa × días del periodo. Las habitaciones en mantenimiento **no** se descuentan (no existe historial de estados). |
| Ocupación / ADR / RevPAR | vendidas ÷ disponibles / ingreso ÷ vendidas / ingreso ÷ disponibles. |
| Comparación | Periodo anterior de la misma duración, inmediatamente antes; ADR y RevPAR como cambio en %, ocupación en puntos porcentuales. |

Aislamiento por empresa: las filas vienen del gateway `v5`, que filtra por la empresa del token verificado (si no,
403 `NO_TENANT`). El `id_company` que manda el cliente es solo informativo.

Huésped que no llegó: aunque el hotel conserve su pago (`no_show`), esa reserva no suma noches ni ingreso aquí; el dinero sí aparece en Caja y gastos.

Límites conocidos: se usa el número actual de habitaciones (si se agregan o quitan después, los periodos pasados se
distorsionan); `/1.18` es una aproximación cuando una reserva se facturó sin ISH.
