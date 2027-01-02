# Reglas de negocio de Agro ERP

Qué permite, exige o impide el sistema, y por qué. Es un resumen para decidir; el detalle técnico está en [`CLAUDE.md`](../CLAUDE.md) y en el
runbook o el SQL que se cita en cada regla. Revisado contra el código y las migraciones el 2026-12-29.

**Origen:** *Dueño* = el repositorio registra que la decidió o confirmó el dueño o el cliente. *Norma* = la exige una norma oficial. *Diseño* = así
está construido y no encontré registrada una decisión del dueño; confírmala antes de tratarla como definitiva. "Código" cita la migración (`database/migrations/NNN`) o el archivo que la aplica.

## 1. Empresas y dominios

| Regla | Origen | Código |
|---|---|---|
| Todo dato pertenece a una empresa (`id_company`). Si la empresa no es clara, el sistema se detiene | Dueño | Gateway `v6/CRUD`, procedimientos `sp_*` |
| La empresa es de ganadería o de palma. Manda `business_type`; si está vacío, se busca "agricultura" o "ganader" en el giro. Si no se reconoce, se trata como ganadería | Diseño | `business-domain.util.ts`, `fn_company_business_domain` |
| Las herramientas de ganadería del agente rechazan empresas de palma | Diseño | 082 |
| Una empresa puede tener varias UPP, y una UPP varios lotes. Un productor se registra por empresa, aunque sea la misma persona | Dueño | 018 en adelante, `CLAUDE.md` regla 4 |
| El fierro dice de quién es el animal; la empresa dice dónde está. La cría hereda el fierro de la madre | Dueño | `CLAUDE.md` regla 4 |
| Se prueba solo en las empresas de pruebas: 3 (ganadería) y 10 (palma) | Dueño | `CLAUDE.md` reglas 11 y 18 |

## 2. Quién puede hacer qué

| Acción | ADMIN | OWNER | EDITOR | CUSTOMER |
|---|---|---|---|---|
| Registrar nacimiento, destete, peso, vacuna, suplemento, palpación, inseminación o compra | Sí | Parcial | Sí | No |
| Pedir una venta o un cambio de arete | Sí | No | Sí | No |
| Reportar una muerte (solo con el asistente; el panel no tiene botón) | Sí | Sí | Sí | Sí |
| Aprobar o rechazar una venta, una baja o un cambio de arete | Sí | No | No | No |
| Ver gastos y ventas de ganado, y la Bitácora | Sí | No | No | No |
| Ver el reporte de palpaciones | Sí | No | Sí | No |
| Administrar plantaciones, lotes y filas de palma | Sí | Sí | No | No |
| Registrar conteos y gastos de palma | Sí | Sí | Sí | No |
| Ver montos, balance y categorías de palma, y anular un gasto | Sí | Sí | No | No |
| Ver y anular ventas de palma | Sí | No | No | No |
| Dar de alta personal y cambiar roles o accesos | Sí | No | No | No |

- **El caporal (EDITOR) no se limita en la captura diaria** (dueño, 2026-10-06). Solo la muerte y la venta piden autorización. Las
  restricciones de dinero aplican a **ver**, no a registrar. Matriz completa: [`CLAUDE.md`](../CLAUDE.md), "Event authorization matrix".
- **Muerte de un animal:** cualquier persona con acceso activo a la empresa la reporta; solo el ADMIN la autoriza (dueño, 2026-12-30).
  En el sistema, **el dueño de un rancho usa el rol ADMIN**, que es el único que autoriza (069). El rol OWNER no se puede asignar desde Personal (073) y nadie lo
  tenía activo en producción el 2026-12-30 (consulta del dueño), así que no se programó nada para él.
- **Venta:** solo ADMIN autoriza (dueño, 2026-12-29).
- **OWNER en ganadería está a medias:** da de alta animales y registra regresos de repasto (102, 098), pero no registra partos en el panel ni pide
  ventas o cambios de arete (128, 074, 115), ni ve el reporte de palpaciones (108). Ver la sección 12.
- Cuenta el rol en la **empresa activa**. Excepción conocida: las rutas de `/admin` usan el rol con que se inició sesión (deuda, regla 18).
- "Solo lectura" (CUSTOMER) hoy solo se aplica en el panel web; falta en los agentes ([README](../README.md), Roadmap). Al aplicarlo ahí, conserva el reporte de una muerte.
- Una cuenta se desactiva, no se borra. Ninguna empresa puede quedarse sin un ADMIN activo y nadie cambia su propio rol. Una empresa no puede
  modificar la cuenta de alguien que también pertenece a otra (073, 119).

## 3. El hato

| Regla | Origen | Código |
|---|---|---|
| Un animal está en el hato con cualquier estatus **excepto** `VENDIDO`, `BAJA_MORTANDAD`, `FINALIZADO` y `BAJA_DEPURACION_DATOS`. El tablero y los agentes usan la misma lista | Dueño | `herd-status.util.ts`, `count_livestock`; una prueba de CI falla si difieren |
| Editar un animal nunca lo vende, lo da por muerto ni lo regresa al hato, con ningún rol | Dueño | Gateway y diálogo de edición |
| La edad avisa que toca revisar una categoría; por sí sola no la cambia. De becerro/torete a toro: 16 meses | Dueño | `cattle_lifestage_catalog`, regla 9 |
| El peso actual sale del último pesaje; la pantalla no lo calcula | Diseño | Disparador `update_current_weight` |
| Mover por el agente solo cambia de lote dentro de la misma UPP | Dueño | `sp_move_livestock`, regla 15 |

## 4. Autorizaciones

- Una venta pedida al agente, una baja por muerte y un cambio de arete crean una **solicitud**. El animal no cambia hasta que un ADMIN la aprueba.
- Vence a **medianoche del día en que se pidió**, hora de Ciudad de México (072).
- Solo hay **una solicitud pendiente por animal**, de cualquier tipo (074).
- Rechazar exige motivo. Cancelar lo hace quien la pidió, con motivo y mientras siga pendiente (069); un cambio de arete también lo cancela un ADMIN (115).
- Al aprobar la muerte de una madre, sus crías sin destetar quedan en `RIESGO` para que alguien las revise. No se destetan solas.

## 5. Venta y salida de ganado

| Regla | Origen | Código |
|---|---|---|
| Toda venta pedida al agente es una orden (`OV-…`): entran todos los animales o ninguno. Puede abarcar varias empresas donde quien pide es ADMIN o EDITOR; cada animal se autoriza en la suya | Dueño (2026-10-16) | 074 |
| El precio lo pone el ADMIN al aprobar, por pieza, por kilo o por genética. Los precios de referencia solo sugieren | Dueño (2026-10-10) | 071 |
| Comprador, forma de pago (efectivo o transferencia) y si se facturó son obligatorios. "Bancarizado" sale de la forma de pago | Dueño (2026-10-10) | 071 |
| Los importes que traiga la guía o la factura no se usan como precio | Dueño (2026-10-10) | 071 |
| Bovinos, o especie desconocida: arete SINIIGA de 10 dígitos, prueba de tuberculosis y brucelosis de 60 días o menos **o** dictamen de hato libre vigente, y guía de tránsito. Las demás especies quedan exentas | Norma y dueño (2026-11-03) | 096, 123 |
| Un ADMIN puede aprobar con excepción sanitaria; queda registrada | Diseño | 066 |
| Venta directa desde el censo (botón del camión): solo ADMIN, sin precio ni guía | Dueño | 127 |
| Un animal en repasto no se vende ni se da de baja por depuración. Su regreso solo lo puede registrar un ADMIN u OWNER, y todavía no hay pantalla ni herramienta para hacerlo | Diseño | 098 |
| De un PSG nunca se regresa a una UPP | Dueño | 042, regla 5 |
| Las demás reglas de movilización están capturadas pero **no se aplican**: 14 de 16 no están confirmadas | Pendiente | `cattle_movement_rules` |

No existe forma de revertir una venta registrada por error (ver sección 12).

## 6. Altas e identificadores

- **Compra:** precio mayor a cero y vendedor obligatorios. **Regularización de padrón:** arete, folio de guía y edad aproximada, si es bovino (099).
- El agente muestra un resumen y solo guarda si se confirma ese mismo resumen. Un arete repetido se rechaza **sin decir de qué empresa es**.
- **Alta desde el panel** (102): peso y fechas de pruebas son opcionales. Sin arete, el sistema asigna una clave `S/N-…`. La fecha de nacimiento no
  puede ser futura ni de hace más de 40 años.
- **SINIIGA bovino: 10 dígitos. Chip: 15 dígitos.**
- Un chip o un número a fuego **vacío** lo llena un ADMIN o EDITOR. Poner o cambiar un arete, o reemplazar un chip o fuego ya capturado, pide
  autorización y se aprueba **solo en el panel**, nunca por chat (dueño; 115, 116). El motivo lleva de 3 a 500 letras y el historial no se edita ni
  se borra (114).
- ⚠️ **Esa regla hoy solo se cumple en los agentes.** El lápiz de Censo Biológico guarda arete, fuego y chip directo, sin autorización
  (`cattle-detail-modal.component.ts`, `updateLivestock`). El cambio queda en el historial. El dueño confirmó el 2026-12-29 que ahí también debe pedirse
  autorización; mientras se programa, el lápiz sigue igual. Ver la sección 12.
- El número a fuego **puede repetirse**: se avisa, no se bloquea (dueño, regla 4).

## 7. Reproducción

| Regla | Origen | Código |
|---|---|---|
| Del número a fuego se **estima** el nacimiento: `AA-CC-M` da el mes (2025 en adelante) y `AACC`, el año. La estimación nunca se guarda como fecha real; `2020-01-01` significa "sin fecha" | Dueño | 084 |
| Empadre: aviso desde 15 meses o 300 kg, configurable por empresa. Avisa, nunca bloquea | Diseño | 085 |
| Parto: la madre queda `VACÍA`. Peso de la cría de 0 a 150 kg y fecha de hasta 365 días atrás. Avisa si la misma madre ya tuvo otro parto en 240 días (configurable) | Diseño | 087, 128 |
| "Parto registrado" en Sanidad da de alta a la cría ligada a su madre | Dueño | 128 |
| Días entre servicio y parto: bovino 283 (238 a 328), ovino 152 (132 a 172), equino 340 (295 a 385), búfalo 310 (280 a 340) | Diseño | 088 |
| `NR` es "no revisada" y no cuenta como palpada. `RP`, `NO APTO` y `MATRIZ OCUPADA` son términos del rancho y no entran al porcentaje clínico. Un código sin confirmar no se interpreta | Dueño | 090, 108, regla 22 |
| El reporte de palpaciones compara resultados; no explica causas. Solo exporta el seguimiento de vacías | Dueño (2026-11-19) | Regla 22 |

## 8. Gastos del rancho y facturas

- El agente registra un gasto solo después de mostrar el resumen y recibir un "Sí".
- Registrar una factura es de ADMIN u OWNER, porque el resumen muestra importes.
- Una factura entra como gasto solo si la empresa la **recibió**. Una emitida por la empresa, dudosa o que no se pudo revisar no se registra (109, 110).
- Si el RFC receptor no está dado de alta en la empresa, el resumen lo avisa y al confirmar se agrega (093). Los RFC genéricos nunca se agregan.
- Un CFDI cancelado ante el SAT no se registra. El borrador dura 30 minutos y se confirma dentro de los 15 siguientes al resumen (092).

## 9. Palma

| Regla | Origen | Código |
|---|---|---|
| Empresa → plantación → lote → fila. Una sola plantación predeterminada. Nada se borra ni cambia de padre: se desactiva | Diseño | 080 |
| Las filas se crean por rango, máximo 500. Las plantas vivas solo cambian con un conteo, que deja historial | Diseño | 080 |
| Un gasto no se edita ni se borra: se **anula con motivo** y se captura otra vez | Dueño | 081 |
| Factura como gasto: solo ADMIN u OWNER, con la empresa como receptora. Se registra exactamente el último resumen mostrado. Solo el combustible recibe su categoría automáticamente | Diseño | 111, 120 |
| Venta: solo desde un CFDI **emitido** por la empresa, y solo ADMIN. El importe es el de la factura. De 1 a 10 conceptos, en kilos o toneladas; se guarda en kilos | Diseño | 104, 105, 112 |
| Las ventas de contado (PUE) y a crédito (PPD) cuentan en la **fecha de la factura**, no en la de cobro | Dueño | 117 |
| Una factura solo puede estar activa una vez. Al anular el registro se puede volver a usar | Diseño | 104, 111 |
| El balance es una cifra orientativa, no un resultado contable | Diseño | `income-expense.util.ts` |
| Etapas por edad: inmadura menos de 3 años, inicio 3 a 7, plena 8 a 20, declinante 21 a 25, renovación más de 25 | **Sin confirmar** | 080 |

## 10. Fechas

"Hoy" es el día de Ciudad de México en pantallas, base y agentes. Nunca el de UTC. Detalle: [`FECHAS_Y_ZONA_HORARIA.md`](FECHAS_Y_ZONA_HORARIA.md).

## 11. Uso sin conexión (solo empresas 3 y 10)

- Se trabaja 8 horas con la sesión y 16 más con un PIN de 6 dígitos. A los 5 intentos fallidos el PIN se borra.
- Se capturan mensajes del chat y conteos y gastos de palma. **Nada se envía solo:** el usuario lo revisa en "Pendientes" y lo envía.
- El servidor registra cada captura una sola vez. Pregunta si tiene más de 30 días, si hay un gasto igual o si la fila cambió.
- Pesajes, sanidad, partos y gastos de ganado: solo en la empresa 3 ([`131_RUNBOOK.md`](../database/migrations/131_RUNBOOK.md)). Mismos roles de hoy. También pregunta si el animal ya salió del hato, y un
  pesaje de un día anterior no reemplaza al peso más reciente. Dos partos iguales de la misma madre (gemelos) se registran si el usuario lo confirma.
- WhatsApp (todas las empresas): cada mensaje se procesa una sola vez. Si se escribió sin señal otro día, el usuario debe decir la fecha («ayer pesé…»): puede quedar con el día en que salió del teléfono. En producción desde el 2027-01-02 ([`132_RUNBOOK.md`](../database/migrations/132_RUNBOOK.md)).
- Nunca se guardan montos consultados. Los de un gasto propio sin enviar quedan sin cifrar en el teléfono (aceptado por el dueño, 2026-12-29).
- Encenderlo en otra empresa es decisión del dueño (`OFFLINE_*_ENABLED_COMPANIES`).

## 12. Decisiones pendientes

Al resolver una, muévela a su sección con fecha y bórrala de aquí.

**Del dueño**

1. **Cambio de identificadores desde el lápiz:** decidido el 2026-12-29 que también debe pedir autorización y que no se bloquea por ahora. Falta decidir
   cuándo se programa que el lápiz genere la solicitud.
2. **Revertir una venta registrada por error:** no hay pantalla ni procedimiento. Requiere diseño aprobado antes de programar.
3. **Uso sin conexión en empresas de clientes:** cuándo y en cuáles encenderlo. La captura y el envío de un conteo y un gasto en un teléfono real salieron bien el 2027-01-02 ([`130_RUNBOOK.md`](../database/migrations/130_RUNBOOK.md), parte 3) y el dueño aprobó las del chat y la jornada sin señal el 2026-12-31 ([`129_RUNBOOK.md`](../database/migrations/129_RUNBOOK.md)).
4. **Número de versión:** todo lo posterior a la v1.20.0 sigue en `[Unreleased]`, aunque la base ya está en producción.
5. **Bitácora:** si las ventas, bajas y reversiones de `historico_movimientos` deben aparecer, o si duplican las solicitudes.
6. **Anular un evento** no deshace su efecto en el animal; por ejemplo, anular una castración no regresa la categoría.
7. **Catálogos de razas y etapas:** son globales, y cualquier ADMIN de cualquier empresa los modifica para todas.
8. **"Nueva Empresa"** sigue oculta hasta que exista un administrador de plataforma.
9. **Chip como identificador principal:** casi todo el hato registrado no lo tiene (medición del 2026-07-29).
10. **Qué puede hacer OWNER en ganadería:** hoy depende de la pantalla (sección 2) y nadie tiene ese rol. Las muertes las autoriza solo el ADMIN (dueño,
    2026-12-30). Si algún día se asigna OWNER, falta decidir si ve palpaciones y si aprueba cambios de arete.
11. **Migración 089** (cerrar el alta antigua de nacimientos) es opcional. No está aplicada (comprobado por el dueño el 2026-12-29); falta decidir si se aplica.

**Del cliente o de un especialista**

1. `requires_destination_ack`: con esa respuesta se pueden activar casi todas las reglas de movilización.
2. Cortes de edad de las etapas de palma.
3. Que el caporal use los agentes sin límite de rol: lo aprobó el responsable del proyecto y falta confirmarlo con el cliente.
4. Significado clínico de los códigos `UTC2` y `MATRIZ OCUPADA`: falta la confirmación de un veterinario.
5. Regla del arete oficial para búfalo ([control de cambios](changes/2026-11-27_identifier-change-control.md), sección 3).
