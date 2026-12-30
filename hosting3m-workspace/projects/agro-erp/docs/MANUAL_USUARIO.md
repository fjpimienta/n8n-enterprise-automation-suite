# Manual de Agro ERP para la gente del rancho

Cómo registrar animales, pesos, vacunas, partos, ventas y gastos, paso a paso. Es para ranchos de **ganado**. Si tu empresa es de palma, usa el [manual de palma](MANUAL_USUARIO_PALMA.md).

Lo que va entre corchetes lo cambias por tu dato. Por ejemplo, donde dice `[arete]` escribes el número del arete.

| Quiero… | Ve a |
|---|---|
| Entrar al sistema | [1](#1-entrar-al-sistema) |
| Hablar con el asistente (chat o WhatsApp) | [2](#2-el-asistente-chat-y-whatsapp) |
| Buscar un animal | [3](#3-buscar-un-animal) |
| Dar de alta un animal | [4](#4-dar-de-alta-un-animal) |
| Anotar un peso | [5](#5-anotar-un-peso) |
| Anotar una vacuna u otro tratamiento | [6](#6-vacunas-y-otros-tratamientos) |
| Anotar un parto | [7](#7-partos) |
| Vender animales | [8](#8-ventas) |
| Avisar que un animal murió | [9](#9-animales-muertos) |
| Anotar un gasto | [10](#10-gastos) |
| Aprobar ventas y bajas (administrador) | [11](#11-aprobar-o-rechazar-solo-el-administrador) |
| Corregir un error o resolver un problema | [12](#12-si-algo-sale-mal) |

## Lo más importante

1. **Casi todo se puede hacer hablando con el asistente.** En el celular es lo más fácil.
2. **Si el asistente pregunta "¿Confirmas? (Sí/No)", todavía no ha guardado.** Lee el resumen y contesta **Sí** o **No**.
3. **Las ventas y las muertes las aprueba el administrador el mismo día.** Si no las aprueba antes de la medianoche (hora de México), se vencen y hay que pedirlas otra vez.
4. **Sin internet no se guarda nada.** Anota en tu libreta y captura cuando tengas señal.

### Quién puede hacer qué

| Tu rol | Qué haces |
|---|---|
| **Administrador** | Todo. Además aprueba ventas y bajas, y ve los gastos y precios |
| **Operador / Caporal** | Registra lo del día. Las ventas y las muertes las pide y el administrador las aprueba |
| **Solo lectura** | Consulta. Lo único que puede reportar es una muerte, con el asistente; el administrador la aprueba |

Tu rol lo pone el administrador. Al entrar al sistema puede aparecer en inglés: `ADMIN`, `EDITOR` (operador) o `CUSTOMER` (solo lectura).

### Palabras que vas a ver

| Palabra | Qué es |
|---|---|
| **Arete (SINIIGA)** | El número del arete oficial. En bovinos tiene 10 dígitos |
| **Nº a fuego** | El número del fierro. Si lleva guion, escríbelo con guion |
| **Chip RFID** | El número del chip electrónico, de 15 dígitos |
| **S/N** | El animal no tiene arete |
| **UPP** | La unidad de producción: el predio registrado |
| **Lote** | El grupo de animales dentro de la UPP |
| **Guía** | La guía de tránsito para mover ganado |
| **TB** | La prueba de tuberculosis |

## 1. Entrar al sistema

1. Abre la página de Agro ERP que te dio tu administrador.
2. Escribe tu **Usuario / Email** y tu **Contraseña**.
3. Pulsa **Ingresar al Sistema**.
4. Si trabajas en más de un rancho, elige uno en **Seleccionar Empresa / Rancho** y pulsa **Confirmar y Entrar**.

Arriba aparece el rancho en el que estás. **Revísalo antes de capturar.** Si es otro, cámbialo en la lista de arriba.

En el celular, el menú se abre con el botón de las tres rayas. Para salir, pulsa el círculo con tu inicial y luego **Cerrar Sesión**.

No prestes tu contraseña: lo que se captura queda a tu nombre.

## 2. El asistente: chat y WhatsApp

Es el mismo ayudante en dos lugares. Le escribes como le hablarías a un compañero.

| | Chat de la página | WhatsApp |
|---|---|---|
| Cómo se abre | El botón redondo con el logotipo de Agro ERP | Mensaje a `[número de WhatsApp del asistente]` |
| Texto | Sí | Sí |
| Notas de voz | No | Sí. También te contesta con voz |
| Fotos | No las lee | No las lee |
| Factura en archivo XML | Sí | No |
| En qué rancho trabaja | El que está elegido arriba en la página | Si tienes varios, te pregunta. Contesta con el nombre |

Para usar WhatsApp, el administrador debe tener registrado tu número en tu usuario. Un número no puede ser de dos personas del mismo rancho.

### Cómo pedir las cosas

1. Di **qué animal es**: su arete, su número a fuego o su chip.
2. Di **qué pasó** y las cantidades.
3. Si falta algo, el asistente te lo pregunta.
4. Lee la respuesta. **Solo está guardado cuando te dice que quedó registrado.**

Hay dos formas de guardar:

| Se guarda de inmediato | Primero te pide un Sí |
|---|---|
| Pesos, vacunas, tratamientos, palpaciones, montas, destetes, un parto, cambio de lote | Altas, gastos, facturas, ventas, muertes, castraciones, varios partos juntos, chip o número a fuego |

### Preguntas que puedes hacer

- "¿Cuántas vacas hay?"
- "¿Cuántos animales hay en el lote [lote]?"
- "¿Qué peso tiene el [arete]?"
- "¿Qué lotes hay?"
- "¿Qué vacas están por parir en los próximos 60 días?"
- "¿Qué vacas toca palpar?"
- "¿Qué solicitudes están pendientes?"

### Consejos

- Si dictas un arete por voz, dilo despacio y **revisa los números** en la respuesta.
- Si contesta que no encontró el animal, revisa el número y vuelve a escribirlo.
- El asistente no borra registros ni cambia lo que ya se guardó. Tampoco da reportes de dinero.

## 3. Buscar un animal

1. En el menú, entra a **Censo Biológico**.
2. Escribe el arete, el número a fuego o el chip en **Buscar por Arete, Fuego o Chip RFID...**
3. Si no aparece, cambia **Estado** a **Todos**. La lista empieza solo con los animales activos.

También puedes filtrar por especie y por lote. Los botones de cada animal (**Pesar**, **Sanidad** y otros) están al final de su renglón. En el celular, desliza la tabla hacia la izquierda.

## 4. Dar de alta un animal

**Una cría que nació en el rancho no se da de alta aquí.** Se registra como parto ([sección 7](#7-partos)) y el sistema crea a la cría.

### Con el asistente (recomendado)

Queda con su UPP y, si lo dices, con su lote.

**Si lo compraste**, di qué animal es, para qué es (cría, engorda o reproducción), cuánto costó y a quién se lo compraste:

> Compré una vaca para cría, arete [arete], en [monto] pesos, a [nombre del vendedor], va al lote [lote]

**Si ya estaba en el rancho y nunca se capturó**, di también su edad aproximada en meses. Si es bovino, además el arete y el folio de la guía:

> Registra una vaca para cría que ya estaba en el rancho, arete [arete], de unos [número] meses, guía [folio de la guía]

Después:

1. El asistente te muestra una vista previa. Revisa el arete, la UPP y el lote.
2. Contesta **Sí**.
3. Espera a que diga que quedó registrado.

Si dice que **ese arete ya existe**, no lo captures de otra forma. Avisa al administrador.

### En la página

1. Entra a **Censo Biológico** y pulsa **Nuevo Registro**.
2. Llena **Arete (SINIIGA)**. Si no tiene, deja `S/N`.
3. Si los tiene, llena **Nº a Fuego** y **Chip RFID**.
4. Elige el **Modelo de Negocio** y la **Categoría**.
5. Escribe el **Peso Inicial** y la **Fecha de Nacimiento**. El sistema pone la fecha de hoy: **cámbiala** por la del animal.
6. Pulsa **Guardar Evento en Ledger**. Ese es el botón de guardar.
7. Debe salir el aviso **Registro guardado correctamente.**

Esta pantalla no pide lote, UPP ni especie, y solo tiene cuatro categorías: vaca, toro, novillo y becerra. Si necesitas algo de eso, usa el asistente.

### Ponerle chip o cambiar el arete

- **Chip o número a fuego a un animal que no lo tiene:** "Ponle el chip [chip] al [arete]". Revisa y contesta **Sí**.
- **Cambiar un arete perdido o roto:** "Cambia el arete [arete anterior] por [arete nuevo], se perdió". Es una solicitud: el arete cambia hasta que el administrador la aprueba, el mismo día.

## 5. Anotar un peso

**Con el asistente**, para un peso de hoy:

> El [arete] pesó [kilos] kilos

Se guarda de inmediato, con la fecha de hoy.

**En la página**, para hoy o para otro día:

1. Busca el animal en **Censo Biológico**.
2. Pulsa **Pesar**.
3. Escribe el **Nuevo Peso Registrado (kg)**.
4. Revisa la **Fecha de Báscula**.
5. Pulsa **Guardar Evento en Ledger**.

**Ojo:** el último peso que captures queda como el peso actual, aunque le pongas una fecha vieja. Si vas a capturar varios pesos atrasados, empieza por el más viejo y termina con el más reciente.

## 6. Vacunas y otros tratamientos

### Con el asistente (recomendado)

Guarda por separado la vacuna, la dosis y el refuerzo.

> Vacuné al [arete] con [vacuna], [cantidad] ml

Si hay refuerzo, agrega la fecha: "refuerzo el [fecha]". Si no dices el día, usa el de hoy.

Otros ejemplos:

| Para… | Escribe |
|---|---|
| Desparasitar | "Desparasité al [arete] con [producto], [cantidad] ml inyectable" |
| Suplemento o vitamina | "Le di [cantidad] ml de [suplemento] al [arete]" |
| Enfermedad o herida | "El [arete] trae una herida en la pata, le puse [medicina]" |
| Palpación | "Palpé a la [arete], preñada de [número] días" |
| Monta o inseminación | "A la [arete] la montó el toro [arete del toro] hoy" |
| Destete | "Desteté al [arete] hoy" |

Si reportas varios animales, revisa que el asistente confirme cada uno.

### En la página

1. Busca el animal en **Censo Biológico** y pulsa **Sanidad**.
2. En **Tipo de Evento**, elige **Vacunación / Desparasitación**.
3. Revisa la **Fecha del Evento**.
4. En **Notas / Medicina Aplicada**, escribe el producto y la dosis.
5. Pulsa **Guardar Evento en Ledger**.

Para una palpación, elige **Palpación (Diagnóstico)** y llena el resultado.

## 7. Partos

**Registra los partos con el asistente o desde Sanidad.** Así se crea la cría, queda ligada a su madre, y la madre deja de aparecer como preñada.

### Un parto

> La vaca [arete de la madre] parió una hembra hoy, lote [lote]

1. Di la **madre** y si la cría es **macho o hembra**. El peso es opcional.
2. Si no dices el lote, te lo pregunta una vez. Si no sabes, contesta "sin lote".
3. Se guarda de inmediato. Lee la respuesta para ver en qué lote quedó.

Si la madre ya tiene un parto reciente, te pregunta si es gemelo u otro parto. No contestes que sí si solo lo estás repitiendo.

### Varios partos juntos

Mándalos en un solo mensaje, hasta 50:

> Partos de ayer: la [arete] macho, la [arete] hembra, la [arete] hembra

Te muestra la lista completa y pide un solo **Sí**. Si un renglón está mal, no se guarda ninguno hasta corregirlo.

### Desde la pantalla

En **Censo Biológico**, busca a la madre y abre **Sanidad**. Elige **Parto Registrado**, la fecha y el sexo de la cría; el peso es opcional. Al guardar se crea la cría, ligada a su madre.

Si avisa que la madre ya tiene un parto cercano, usa **Registrar otra cría** solo si es un gemelo u otro parto.

## 8. Ventas

Tú pides la venta y el administrador la aprueba. **Nadie da el precio en el chat:** lo pone el administrador al aprobar.

### Antes de pedirla

Si son **bovinos**, ten a la mano la guía de tránsito. Cada animal necesita también su arete oficial. Las pruebas de TB y brucelosis deben tener 60 días o menos, salvo que la UPP tenga dictamen de hato libre. Los borregos, búfalos y caballos no llevan guía en el sistema.

### Pedir la venta

Por arete:

> Vendí los animales [arete], [arete] y [arete], guía [folio de la guía]

Por lote:

> Vendí los [número] becerros del lote [lote], guía [folio de la guía]

1. El asistente revisa los animales y te muestra el resumen.
2. Si algún animal tiene un problema, te dice cuál y por qué. Corrige el dato o pide seguir sin él.
3. Revisa cuántos son, el lote y la guía. Contesta **Sí**.
4. Anota el número de orden: empieza con `OV-`.
5. Avisa al administrador para que la apruebe **hoy**.

Mientras no se apruebe, los animales siguen en el rancho como activos.

### Cancelar una venta que pediste

> Cancela la venta del [arete], porque [motivo]

Solo puedes cancelar las tuyas y mientras estén pendientes.

### Cuidado con el botón del camión

En **Censo Biológico**, el administrador ve un botón con un camión en cada animal. **Ese botón vende en ese momento:** no guarda precio ni guía, y no se puede deshacer desde ahí. Para una venta normal, usa el asistente. Si eres operador, no te aparece: pide la venta con el asistente.

Con el botón de editar (el lápiz) no se registran ventas ni muertes. Un animal vendido o muerto muestra su estatus, pero no se cambia desde ahí.

## 9. Animales muertos

También es una solicitud que aprueba el administrador.

> Se murió el [arete] ayer, por enfermedad

1. Di el animal, el día y la causa: **enfermedad, accidente, depredación, natural o desconocida**.
2. Revisa el resumen y contesta **Sí**.
3. Avisa al administrador para que la apruebe **hoy**.

Si es una cría sin arete, de menos de 90 días, da el arete de la madre: "Se murió la cría de la [arete de la madre]".

Si ese animal tiene una venta pendiente, primero hay que cancelarla.

## 10. Gastos

### Con el asistente

Lo pueden usar el administrador y el operador.

> Compré [cantidad] bultos de alimento por [monto] pesos

1. Di **en qué se gastó** y **el total**. Si fue otro día, dilo: "ayer", "el lunes".
2. El asistente elige la categoría y te muestra el resumen con la fecha.
3. Si algo está mal, dile qué cambiar. Si está bien, contesta **Sí**.

La compra de animales no va aquí: se registra como alta ([sección 4](#4-dar-de-alta-un-animal)).

### Con una factura (solo en el chat de la página)

Necesitas el archivo **XML** de la factura. El PDF y las fotos no sirven.

1. En el chat, pulsa el clip 📎 y elige el archivo.
2. Escribe un mensaje, por ejemplo "Registra esta factura". Sin texto, el botón de enviar no se activa.
3. Revisa el proveedor, el total y la categoría.
4. Contesta **Sí**.

No captures el mismo gasto a mano: quedaría dos veces.

### En la página (solo el administrador)

1. Entra a **Panel de Control** y pulsa **Registrar Gasto**.
2. Escribe el **Costo total (MXN)**.
3. Elige la **Categoría** y revisa la **Fecha del gasto**.
4. Si el gasto fue para un solo animal, búscalo en **Animal Afectado (opcional)**.
5. Si quieres anotar cantidad o descripción, abre **Más detalles (opcional)**.
6. Pulsa **Guardar gasto**.

La ventana se cierra cuando el gasto se guardó. Si algo falla, sale un aviso en rojo y tus datos siguen ahí. **Lee el aviso:** si dice que no se pudo confirmar, busca el gasto en el historial antes de repetirlo.

Los gastos ya guardados están en **Panel de Control → Historial de Gastos**.

## 11. Aprobar o rechazar (solo el administrador)

Las solicitudes se vencen a la medianoche del mismo día, hora de México. Revísalas todas las tardes.

1. En el menú, entra a **Autorizaciones Pendientes**.
2. Revisa el animal, quién lo pidió y, si es venta, la guía.

**Para aprobar una venta:**

1. Pulsa **Aprobar**. Si es una orden completa, pulsa **Aprobar orden** o **Aprobar guía**.
2. Elige el **Modo de venta**: por pieza, por kilo o por genética.
3. Llena el importe, el **Comprador** y la **Forma de pago**. Si es por kilo, también el peso.
4. Si son varios animales, revisa el total y marca **Confirmo el total del lote**.
5. Pulsa el botón para aprobar. No se puede deshacer.

Si sale un aviso de **normativa sanitaria**, falta el arete oficial o una prueba vigente. La solicitud sigue pendiente. El sistema puede ofrecer **Aprobar con excepción sanitaria**; pide una justificación y queda registrada.

**Para aprobar una muerte o un cambio de arete:** pulsa **Aprobar** y confirma. El cambio de arete aparece como `CAMBIO_ARETE`.

**Para rechazar:** pulsa **Rechazar** y escribe el motivo.

En el chat de la página, el administrador también puede aprobar muertes y rechazar cualquier solicitud. Por WhatsApp no se aprueba ni se rechaza nada.

Para revisar lo que se ha capturado, entra a **Panel de Control → Cattle Event Log**. Ahí están los pesos, vacunas, partos, compras y solicitudes, y puedes filtrar por animal, tipo y fecha.

## 12. Si algo sale mal

| Qué pasa | Qué hacer |
|---|---|
| Capturé un dato equivocado | Avisa al administrador con el animal, el dato malo y el correcto. No lo captures dos veces |
| Me equivoqué en un peso | Captura el peso correcto: queda como el actual. El equivocado sigue en el historial |
| El asistente dice que hubo un error | Espera un minuto y revisa si quedó guardado antes de repetir |
| No sé si se guardó | Pregunta por el animal o búscalo antes de repetir |
| Capturé con el asistente y no lo veo en la página | En **Panel de Control**, pulsa **Actualizar**, o recarga la página |
| Dice "Mostrando datos guardados" | No hay internet. Puedes consultar, pero nada se guarda |
| WhatsApp dice que tu número es de más de un usuario | Pide al administrador que corrija tu teléfono |
| WhatsApp dice que no encontró ninguna propiedad | Pide al administrador que registre tu número |
| La solicitud se venció | Pídela otra vez y avisa al administrador |
| No aparece un botón o un menú | Puede ser por tu rol. Pregunta al administrador |
| Al editar un animal, la categoría sale en blanco | Déjala así. Si eliges otro, cambias el dato |
| Ves animales de otro rancho que no es tuyo | **Avisa de inmediato** al administrador. No captures nada |

**Para pedir ayuda:** habla con `[nombre y teléfono de quien da soporte]`. Di qué querías hacer, qué mensaje salió y a qué hora. No mandes tu contraseña.
