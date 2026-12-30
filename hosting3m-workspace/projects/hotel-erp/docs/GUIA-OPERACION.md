# Guía de operación diaria del Hotel ERP

Para quien opera el hotel: administrador y recepción. Describe la interfaz que está en producción (interfaz
"next", compilación `production-next`). Los nombres de botones y mensajes están copiados del código al
2026-12-29; si una pantalla cambia, actualiza esta guía en el mismo PR.

> Las pantallas marcadas con 🔒 solo las ve el administrador (rol ADMIN). Recepción entra con su propia cuenta,
> nunca con la del administrador.
>
> ¿Por qué el sistema hace algo de cierta forma? Está en [Reglas de negocio](REGLAS-DE-NEGOCIO.md).

## 1. Entrar

1. Abre el sitio del ERP en el navegador e inicia sesión con tu correo y contraseña.
2. En el celular puedes instalarlo como aplicación: en el menú del navegador elige "Instalar app" o "Agregar a
   pantalla de inicio". Necesita conexión a internet; sin conexión no guarda ni muestra datos.
3. Si aparece "No hay una empresa activa verificada. Vuelve a iniciar sesión.", cierra sesión y vuelve a entrar.
4. Para salir, abre el menú (en celular, **Más**) y pulsa **Cerrar sesión**, siempre visible al pie. El administrador ve el menú por
   secciones; toca el nombre de una sección para abrirla o cerrarla.

## 2. Panel de operación (pantalla de inicio)

Arriba hay tarjetas con números del día. **Cada tarjeta es un filtro**: tócala para ver solo esas habitaciones. El
sistema recuerda el último filtro que usaste.

| Tarjeta | Qué cuenta |
|---|---|
| Disponibles | Listas para usar |
| Salen hoy | Ocupadas con salida hoy |
| Llegan hoy | Con reserva que llega hoy |
| Por limpiar | Sucias |
| Ocupadas | Con huésped |
| Mantenimiento | Con reporte de falla |
| Por cobrar | Estancias con saldo pendiente |

- **Para hoy** (a la derecha, o arriba en el celular) ordena salidas, llegadas y limpiezas por urgencia. También
  muestra lo que está "Por cobrar" y lo que "Sale mañana".
- Cada habitación muestra una **acción rápida** según su estado: **Check-out** si está ocupada, **Marcar limpia** si
  está sucia, **Check-in** si está disponible. El icono de reporte abre "Reportar daño".
- En el celular, **Para hoy** aparece en una sola línea; tócala para abrirla.
- Las habitaciones van agrupadas por tipo y cada grupo dice cuántas hay libres, por ejemplo «2 libres de 6». Toca el nombre del tipo para plegarlo.
  Las sucias y las que reciben una llegada hoy no cuentan como libres.
- Puedes ver las habitaciones como mosaico o como lista y usar «Buscar habitación…». El botón de **actualizar** está arriba, junto al de modo
  oscuro, con la hora de la última lectura; también está en Limpieza, Mantenimiento, Disponibilidad y Resumen del día.
- El botón **+ / Registrar gasto** (abajo) abre el formulario de gasto desde cualquier pantalla.

Al tocar una habitación se abre su detalle, con todas las acciones disponibles: Registrar Check-in (walk-in),
Reservaciones, Realizar Check-out, Registrar Abono, Ampliar Estancia, Agregar cargo extra, Finalizar Limpieza,
Reportar Falla, Realizar Rondín, Registrar Gasto en esta habitación y Cancelar Reserva.

### Resumen del día 🔒

Menú **Resumen del día**. Muestra la ocupación, las rentas por hora, los cobros y gastos por método, las llegadas, las salidas, lo que está por
cobrar en cada habitación y lo que viene mañana. Con **Ayer** ves el día anterior.

- **Enviar por WhatsApp** abre WhatsApp con el resumen escrito; tú eliges a quién mandarlo. **Copiar texto** sirve para pegarlo en otro lado.
- El texto lleva números de habitación y montos, nunca nombres ni teléfonos de huéspedes.
- **Cobros** es el dinero recibido ese día, aunque sea de una reserva futura. **Por cobrar** es siempre lo que se debe en este momento.
- El resumen abarca el día completo; el **Corte de caja** abarca lo cobrado y pagado en efectivo desde el corte anterior. Por eso sus cantidades pueden ser distintas.
- Si falta información, no se muestra un resumen a medias: aparece el botón **Reintentar**.

## 3. Reservas y cotizaciones

Menú **Reservas**.

1. **Crear Reserva**: elige habitación, fechas de entrada y salida y los datos del huésped. La salida debe ser
   posterior a la entrada.
2. Los tres estados antes de la llegada dependen de lo pagado. Los tres apartan la habitación dentro del sistema; en la
   página web solo la apartan los que tienen algún pago (una **Pendiente** sigue disponible para el público):
   - **Pendiente** (cotización): no hay ningún pago.
   - **Prerreserva**: hay un abono, pero falta saldo. La lista muestra cuánto falta y el botón **Abonar**.
   - **Confirmada**: está pagada por completo. Cambia sola con el abono que cubre el total.

   Si editas una reserva pagada y el total sube, vuelve a prerreserva. Las reservas de la página web llegan con
   su total desde el 2026-12-26; si una anterior no lo tiene, edítala para capturarlo. El botón **Confirmar** solo aparece cuando no hay saldo (por ejemplo, una cortesía).
3. **Imprimir PDF** (en el encabezado de la lista; actúa sobre las reservas marcadas) genera el presupuesto (sin pago), la prerreserva (con lo abonado y lo que falta) o el comprobante (pagada). Si la reserva requiere factura, el PDF desglosa IVA (16 %) e
   ISH (2 %); si no, muestra el total sin desglose.
4. **Abono Grupal** (junto a Imprimir PDF): selecciona varias habitaciones de un mismo cliente y registra un solo pago; el sistema lo reparte
   entre ellas. Si el pago falla a la mitad, la ventana indica qué habitaciones quedaron cobradas y cuánto falta; al
   reintentar solo se cobra lo pendiente.
5. La lista se puede buscar por huésped, teléfono, habitación o número de reserva, y filtrar por estado y fecha de entrada.
6. **Corregir el nombre o teléfono del huésped**: pulsa el lápiz de la reserva, cambia el dato en **Huésped** y pulsa
   **Guardar corrección**. No hace falta eliminar la reserva; fechas y pagos no cambian. Si el huésped tiene más reservas, el
   sistema avisa, porque el cambio se ve en todas.
7. **Solicitudes de la página web**: el Panel avisa cuántas siguen sin atender; al tocar el aviso se abren en Reservas (filtro **Solicitudes
   web por atender**). Una solicitud sale del aviso cuando se registra un abono, se confirma o se cancela. El Panel se
   actualiza al entrar o con el botón de actualizar.
8. **Enviar por WhatsApp**: abre el chat del huésped con los datos de la reserva ya escritos, según su estado (solicitud, prerreserva o
   confirmada). Revisa el texto y envíalo tú. El botón no aparece si el teléfono no tiene 10 dígitos o si el huésped ya llegó.
9. **Recordatorio de llegada**: el Panel avisa cuántas llegadas hay mañana y cuánto falta por cobrar. Toca **Recordar** para abrirlas en Reservas
   (filtro **Llegan mañana**) y pulsa **Enviar recordatorio** (en la computadora, **Recordar**) en cada una: se abre WhatsApp con el texto escrito, con folio y saldo, y tú lo
   envías. El botón cambia a **Recordatorio abierto** para no repetir; esa marca se borra al salir de la pantalla.
10. Recepción puede editar reservas vigentes. Solo el administrador puede modificar una reserva cuya salida ya pasó.

**Calendario**: muestra las reservas por habitación en una línea de tiempo. Con **Mover…** cambias habitación o fecha
de una reserva **pendiente o confirmada**. No se puede mover una reserva que toca un mes cerrado.

**Disponibilidad** (para contestar rápido una llamada): elige entrada y salida, y verás las habitaciones libres de cada tipo con el total de la
estancia. **Reservar** abre el formulario con esas fechas y esa habitación.

- Si la entrada es hoy, avisa cuáles están **Por limpiar** u **Ocupada ahora: confirma la salida**, y no ofrece las que están en mantenimiento.
- Para otras fechas, una habitación con falla abierta sí aparece, con la nota **Hoy en mantenimiento**.
- El total es el precio por noche multiplicado por las noches. Un descuento se captura en el formulario.

## 4. Check-in

Desde la acción rápida **Check-in** o desde el detalle de la habitación:

- **Confirmar Check-in / Usar datos de reserva** si el huésped ya tenía reserva.
- **Registrar Check-in / Huésped sin reserva (Walk-in)** si llega sin reserva. Esto no borra una reserva futura de la
  misma habitación.

En el formulario:

1. **Identificación**: nombre completo, documento (INE o pasaporte), correo, teléfono, ciudad, estado y país. Si la persona ya se
   hospedó, aparece debajo del nombre al escribirlo (o al escribir su teléfono): tócala y sus datos se llenan solos. Lo que le
   faltaba y captures aquí se guarda en su ficha.
2. **Tipo de estancia**: 🌙 Noche o ⏱️ Por hora (Descanso), con la fecha y hora real de llegada y la salida.
3. **Acuerdo de pago**: Paga al finalizar (pendiente), Liquida ahora (cobrado total) o Deja un anticipo (pago
   parcial). Método: Efectivo, Tarjeta de crédito o Transferencia.
4. Marca **Requiere Factura** si el huésped la pide y **Huésped VIP** si aplica. Si das descuento, el motivo es
   obligatorio.

## 5. Durante la estancia

- **💰 Registrar Abono**: muestra total, pagado y saldo; captura monto y método de pago.
- **✏️ Ampliar Estancia**: agrega noches; el saldo se recalcula y la cuenta vuelve a "parcial" si falta pagar.
- **➕ Agregar cargo extra**: horas extra u otro cargo.
- **📋 Realizar Rondín**: inspección de calidad de la habitación.

## 6. Check-out

1. Usa **Check-out** en la habitación ocupada.
2. Revisa total de la estancia, pagado y saldo, y verifica la devolución de artículos: control de TV, control de A/C
   y llaves. Anota observaciones o daños.
   El administrador también elige entre **Salida ahora** y **Salida en otra fecha**, por si se registra tarde.
3. Si queda saldo, cóbralo antes de cerrar. Solo el administrador puede marcar **Salir con adeudo**; el saldo queda
   en "Por cobrar".
4. Al terminar, la habitación queda **por limpiar**.

### Captura atrasada 🔒

Menú **Captura atrasada**, para lo que no se registró a tiempo. El Panel avisa al administrador cuando hay días recientes sin check-in,
check-out ni cobros.

1. Elige el **Día a capturar**.
2. Registra ahí las estancias que ya terminaron, la salida real de las que siguen «en casa» en el sistema y las reservas cuya llegada no se
   capturó.
3. Si el huésped de una reserva pasada no vino, pulsa **No llegó** (o **Ninguna llegó** para cerrar juntas todas las que no tienen pagos). La
   reserva queda cancelada con la nota «No llegó» y no cuenta como estancia. Si dejó un pago, el botón dice **No llegó, conservar pago**: el hotel lo
   conserva como penalización, el dinero sigue en la caja y lo que faltaba deja de cobrarse. Esas se cierran una por una.
4. Cada cobro queda con la fecha en que ocurrió. Si el mes está cerrado, primero hay que reabrirlo (sección 10).

## 7. Limpieza

Menú **Limpieza**. Ordena las habitaciones por prioridad: cambio el mismo día, sucias con llegada hoy, otras sucias,
salidas de hoy, listas y bloqueadas por mantenimiento. Al terminar una habitación usa **Finalizar limpieza** (en el
panel, la acción rápida se llama **Marcar limpia**).

## 8. Mantenimiento

- Para reportar: **Reportar daño** en la tarjeta de la habitación o **🛠 Reportar Falla** en su detalle.
- Menú **Mantenimiento**: fallas abiertas agrupadas por prioridad (Crítica, Normal, Baja). Se marcan como
  «Antiguo» las críticas desde 1 día y las demás desde 3 días. Las que tienen datos incompletos aparecen en
  «Revisar datos».
- **Resolver falla** y ver el costo de reparación: solo el administrador. Recepción puede consultarlas.
- Si el servidor rechaza un reporte, un rondín o un cambio de inventario, el sistema muestra el error: no quedó guardado. Si una lista no
  carga, usa **Reintentar**.

## 9. Gastos y caja

- **Registrar gasto** (botón + abajo, visible para todos, o desde la habitación): tipo, concepto, monto, fecha, categoría, método de pago
  (Efectivo, Transferencia o Tarjeta Corp) y, si aplica, habitación o ticket de mantenimiento.
- 🔒 **Caja y gastos**: ingresos, gastos y saldo por Día, Semana, Mes, Trimestre, Año o Rango; pestañas de
  Ingresos, Gastos y Por habitación; **Descargar PDF**.
- 🔒 **Registrar depósito / retiro**: cuando llevas efectivo al banco o retiras del banco a la caja chica.
- Cambiar el método de pago de un gasto ya guardado exige un motivo (queda registrado).

### Corregir un pago 🔒

Para una reserva marcada como pagada sin que entrara dinero, un cobro que no se registró o uno registrado dos veces.

1. En **Caja y gastos** toca **Corregir** en el aviso de la reserva, o **Corregir un pago** y busca por folio, huésped o habitación.
2. Escribe **cuánto se cobró de verdad, en total** (0 si no se cobró nada). El recuadro azul dice qué cambia en la caja y cómo queda la reserva.
3. Si la caja cambia, elige la forma de pago y la fecha. Si se quita dinero de dos formas de pago, corrige primero una y después la otra.
4. Escribe el **motivo** y guarda. Queda en la **Bitácora** con tu usuario.

Un mes cerrado no acepta correcciones: usa una fecha del mes abierto. En efectivo y con fecha de hoy, cuenta en el corte del turno abierto; si ese dinero ya se
había contado en un corte de hoy, explícalo en la nota del siguiente. Las reservas canceladas no se corrigen.

### Corte de caja (al terminar el turno)

1. Antes de contar, registra los cobros y gastos en efectivo que falten.
2. Cuenta todo el efectivo de la caja, con el fondo, y abre **Corte de caja**. Escribe lo que contaste y, si aplica, lo que se retira.
3. Toca **Comparar**. El sistema muestra lo que debe haber: lo que quedó en el corte anterior, más los cobros en efectivo, menos los gastos en
   efectivo registrados desde entonces. Con diferencia, escribe una nota.
4. Toca **Guardar corte**. No se puede editar ni borrar.

- El primer corte solo registra con cuánto empieza la caja.
- Cancelar una reserva que se cobró en efectivo cuenta como dinero devuelto. Si no lo devolviste, el corte marcará que sobra: explícalo en la nota.
- Lo que se captura con fecha de días anteriores al último corte no se suma; el sistema lo avisa.
- 🔒 El corte no mueve dinero al banco: si lo retirado se deposita, el administrador lo registra en **Registrar depósito / retiro**.

## 10. Fin de mes 🔒

1. Revisa **Conciliación**: compara los saldos de banco y efectivo del sistema con tu estado de cuenta y tu caja. El
   sistema no se conecta al banco; solo calcula con lo que capturas. Si un cobro tiene el método equivocado, usa
   **Corregir método** con su motivo.
   La primera vez, el día en que empieza el seguimiento, usa **Registrar saldos iniciales** con lo que de verdad había en caja y en el banco al empezar ese
   día, antes de los movimientos del día. **Caja y gastos** toma esas cifras como nuevo punto de partida.
2. Cuando el mes cuadre, ve a **Cierre de periodos** y usa **Cerrar mes** (solo meses completos). Desde ese momento
   cobros, caja y gastos con fecha igual o anterior ya no se pueden crear, cambiar ni borrar.
3. Si necesitas corregir algo de un mes cerrado, usa **Reabrir** con un motivo (mínimo 5 caracteres), corrige y
   vuelve a cerrar.
4. **Indicadores** muestra ocupación, tarifa promedio (ADR) y RevPAR del periodo.
5. **Bitácora** muestra quién cambió qué y cuándo en cobros, caja y gastos.

## 11. Mensajes frecuentes

| Mensaje | Qué significa | Qué hacer |
|---|---|---|
| "El periodo hasta dd/mm/aaaa está cerrado. Reabre el mes para modificar." | La fecha cae en un mes cerrado | Cambia la fecha o pide al administrador reabrir el mes |
| "… aún no está habilitada en el servidor." | Esa función necesita un cambio en el servidor que no se ha aplicado | Avisar al administrador del sistema |
| "Solo un administrador puede …" | Tu rol no tiene ese permiso | Pedirlo al administrador |
| "No hay habitaciones para mostrar. Si esperabas verlas, usa el botón Actualizar de arriba." | No llegaron datos | Actualizar; si sigue, revisar la conexión |
| "La respuesta no corresponde a la empresa activa; no se muestra por seguridad." | Respuesta inesperada del servidor | Cerrar sesión y volver a entrar; si sigue, avisar |

Si un guardado parece no reflejarse, usa **Actualizar** antes de capturarlo otra vez para no duplicarlo.

## 12. Lo que el sistema no hace (hoy)

- No factura (CFDI/SAT), no cobra con tarjeta en línea, no se conecta a Booking, Airbnb u otras agencias y no envía
  mensajes de WhatsApp por su cuenta: los deja escritos y tú los envías.
- Un empleado no puede cambiar su propia contraseña; la cambia un administrador en **Personal** (sección 13).

## 13. Personal y accesos (solo administrador)

Menú **Personal**.

1. **Dar de alta**: pulsa **Nuevo empleado**, captura correo, nombre, rol y una contraseña inicial de al menos 8 caracteres, y
   entrégale los datos en persona. Entra con su correo en minúsculas. Si ya tenía cuenta en otra empresa, conserva su contraseña.
2. **Roles**: **Recepcionista** (reservas, check-in, check-out, cobros, limpieza) y **Administrador** (además finanzas,
   personal y cierres).
3. **Cambiar rol o contraseña**: pulsa **Editar**. Si la persona pertenece a otra empresa, aquí solo se cambia su rol y su acceso.
4. **Quitar acceso**: no borra a la persona ni su historial, y se puede devolver con **Dar acceso**. Si tenía la sesión abierta, el sistema la
   cierra en cuanto intenta usarlo.

Un administrador no puede quitarse el acceso ni cambiar su propio rol. Cada cambio queda registrado en la base.

## 14. Huéspedes

Menú **Huéspedes**.

1. **Buscar**: por nombre, teléfono, ciudad, correo o documento. Los botones filtran (Hospedados, Por llegar, Frecuentes, VIP, Con saldo,
   Sin contacto) y puedes ordenar o agrupar la lista. Las rentas por hora sin nombre están en **Descanso (sin nombre)**.
2. **Ficha**: toca a un huésped para ver su historial, llamarle, escribirle por WhatsApp o **Editar** sus datos.
3. **Nueva reserva**: desde la ficha, abre Reservas con ese huésped ya elegido.
   Al escribir el nombre en un check-in, una reserva nueva o **Captura atrasada** 🔒, toca al huésped sugerido para no registrarlo otra vez.
4. **Posibles repetidos** 🔒: el círculo indica el registro que se queda. Ya vienen marcados los que tienen el mismo nombre completo y ningún
   dato distinto; quita la marca a quien sea otra persona y marca a los dudosos solo si los conoces. **Unir N con #…** une ese grupo y
   **Unir todos los marcados** une todos los grupos, uno tras otro; puedes pulsar **Detener**. Si se interrumpe, lo ya unido queda bien y se
   continúa pulsando otra vez. Las reservas pasan al que se queda; las fechas y los pagos no cambian. El sistema no lo deshace solo: el
   registro repetido guarda una nota con las reservas movidas.
