> ⛔ **NO MERGEAR A `main` HASTA COMPLETAR LA PARTE 1** (base de datos, verificada con `state_check`). Este cambio no lleva parte de n8n ni de Cloudflare.
> Un merge a `main` puede llegar a producción sin más confirmación: si el frontend se despliega antes, la función nueva no aparece en producción.

# H018: corregir el pago de una reserva desde el ERP

Un ADMIN dice cuánto se cobró de verdad por una reserva y por qué. La base calcula la diferencia contra los cobros en caja, guarda esa diferencia como un
renglón más de `hotel_booking_payments` y corrige la reserva en la misma transacción. Las reglas están al inicio de `H018_payment_corrections.sql`.

**Estado: aplicada en producción el 2026-12-26** (parte 1, verificada con `state_check`). Antes se probó en un PostgreSQL 16 desechable (`H018_tests.sql`) y con los nodos reales del gateway `v5` (`npm test` en
`workflows/06-dynamic-crud-engine/v5/tests`).

- **No cambia ninguna fila existente.** Agrega dos columnas vacías y dos triggers, y cambia la regla «monto distinto de cero» para admitir una corrección que no mueve dinero.
- **No cambia n8n ni Cloudflare.** Usa el modelo `hotel_booking_payments`, que ya está permitido; `v5` lee los campos permitidos de la base en cada petición.
- **Requisitos:** H010, H013, H014 y H015 (lo comprueba el script).

## Efecto en las demás pantallas

| Pantalla | Efecto |
|---|---|
| Caja y gastos | La diferencia cuenta en el día elegido, como cualquier cobro. Una corrección sin dinero no cambia la caja. |
| Conciliación | La diferencia aparece como un cobro con su forma de pago. «Corregir método» sigue igual. |
| Corte de caja | En efectivo y con fecha del último corte o posterior, cuenta en el turno abierto. Con fecha anterior aparece aparte, como captura atrasada. |
| Cierre de periodos | Un mes cerrado rechaza la corrección. Se usa una fecha del mes abierto o se reabre el mes. |
| Bitácora | Dos renglones: el cobro con el motivo y la reserva con el antes y el después, los dos con el usuario. |

Límite conocido: si el dinero ya se había contado en un corte de hoy, la corrección en efectivo con fecha de hoy entra también en el siguiente corte y ahí
aparece una diferencia. Se explica en la nota de ese corte.

## Parte 1. Base de datos

En la computadora del dueño, con `H018_install.sh`, `H018_payment_corrections.sql` y `H018_state_check.sql` en la misma carpeta:

```bash
bash H018_install.sh
```

Revisa el estado, respalda la base en el servidor, simula, ensaya, pregunta antes de instalar y comprueba. Termina en `TODO BIEN`. Si dice `DETENIDO`, no sigas y
manda el texto. Si se corre otra vez, avisa que ya estaba instalado. Evita solo los minutos de las tareas de n8n.

A mano, el orden es el mismo: respaldo, `H018_state_check.sql -v company=1 -v expect=before`, `H018_payment_corrections.sql` (simulación), con `-v rehearse=true`, con
`-v apply=true`, y `H018_state_check.sql -v company=1 -v expect=applied`.

## Parte 2. Pantalla (solo si la parte 1 está bien)

Merge a `develop` y release a `main`. En **Caja y gastos**, un ADMIN ve «Corregir un pago». Con la base sin H018 los botones no aparecen; lo demás funciona igual.

## Regresar

- **Pantalla:** revertir el commit.
- **Base:** `H018_rollback.sql` (simulación) y `H018_rollback.sql -v apply=true`. El gateway deja de aceptar correcciones; las ya hechas y los cobros normales no cambian.
  Para encender de nuevo: `-v enable=true -v apply=true`.

El respaldo contiene datos personales: queda en `~/backups` del servidor con permisos `600`. Bórralo cuando la función lleve unos días bien.
