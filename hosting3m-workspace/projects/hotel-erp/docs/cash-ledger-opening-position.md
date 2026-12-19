# Libro de banco y efectivo: posición inicial y límites conocidos

Fecha: 2026-12-12. Solo documentación. Explica cómo el libro de banco y efectivo (H010, H011, H012) llegó a los saldos
reales de la empresa 1 y qué puede y qué no puede decir esa historia. El dueño decidió no auditar más la división
histórica entre banco y efectivo, porque la captura durante el año tuvo poco control.

## 1. Posición inicial

- La contabilidad empieza el 2026-01-01 con saldo inicial 0 en BANCO y en EFECTIVO. No hubo aportación de capital
  inicial.
- La cuenta bancaria se abrió a mitad de año y se alimentó sobre todo con depósitos de efectivo después del mes de
  mayores ingresos (marzo).
- Saldos reales al cierre del 2026-12-10: `<BANK_BALANCE>` en BANCO y `<CASH_BALANCE>` en EFECTIVO (las cifras
  reales se guardan fuera de este repositorio público). El total incluye anticipos de reservas futuras, que cuentan el
  día en que se recibieron.

## 2. Qué escribió H012 (corte 2026-12-10, empresa 1)

Dos filas derivadas e inmutables en `hotel_cash_movements`:

| Fila | Monto | Significado |
|---|---|---|
| Traspaso de calibración, EFECTIVO a BANCO | `<T>` | **No es un depósito registrado.** Es una inferencia para que el libro llegue a los saldos reales. |
| Ajuste de conciliación en BANCO | `<A>` | Diferencia sin explicar, mostrada aparte y nunca oculta. |

Los valores de referencia dependen de los datos al 2026-12-12 06:23, incluido un gasto creado después de una corrida
anterior y la corrección de zona horaria de H011. Correrlo otra vez con otros datos da otras cifras.

## 3. Por qué existe el traspaso

Por método de pago, los gastos pagados desde BANCO superan los ingresos de clientes recibidos en BANCO:

| Concepto | MXN (omitido en este repositorio público) |
|---|---|
| Gastos a BANCO: Transferencia | `<omitido>` |
| Gastos a BANCO: Tarjeta Corp | `<omitido>` |
| **Gastos a BANCO, total** | `<omitido>` |
| Ingresos de clientes a BANCO | `<omitido>` |
| Gastos a EFECTIVO (Efectivo) | `<omitido>` |

La diferencia tuvo que entrar al banco como depósitos de efectivo que nunca se capturaron. El traspaso la representa.

## 4. Límites conocidos

- `hotel_expenses` no usa ninguna marca de factura: `is_tax_deductible` es falso y `receipt_url` es NULL en todos los
  gastos aprobados hasta el 2026-12-10. No se puede clasificar por factura.
- Los métodos de pago de los gastos anteriores al control bancario pueden ser inexactos.
- Las fechas de pago de reservas antiguas son aproximadas (fecha de check-in o, si hace falta, de creación). Esos
  pagos quedan marcados como aproximados (`date_source`).
- Por decisión del dueño no se auditó el estado de cuenta del año. No leas la división histórica BANCO/EFECTIVO como
  exacta.

## 5. Cómo mejorarlo después (opcional)

- Registrar los depósitos y retiros reales con el botón **Registrar depósito / retiro**, usando el estado de cuenta.
  Eso reduce el traspaso derivado.
- Comparar con regularidad los saldos de la pantalla contra el banco y la caja.
- Tratar cualquier diferencia nueva como movimientos posteriores al 2026-12-10, no como motivo para tocar las filas
  derivadas.

## 6. Reglas que se mantienen

- Las filas derivadas nunca se editan ni se borran (el gateway niega `update` y `delete`).
- H012 se aplica una sola vez por empresa y fecha de corte.

Orden de aplicación, verificación y rollback: `database/proposals/H010_RUNBOOK.md`.
