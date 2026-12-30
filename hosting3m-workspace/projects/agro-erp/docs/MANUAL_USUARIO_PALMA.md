# Manual de Agro ERP para la plantación de palma

Cómo registrar gastos, conteos de plantas y ventas, paso a paso. Es para empresas de **palma**. Si tu empresa es de ganado, usa el [manual del rancho](MANUAL_USUARIO.md).

Lo que va entre corchetes lo cambias por tu dato. Por ejemplo, donde dice `[lote]` escribes la clave del lote.

| Quiero… | Ve a |
|---|---|
| Entrar al sistema | [1](#1-entrar-al-sistema) |
| Hablar con el asistente (chat o WhatsApp) | [2](#2-el-asistente-chat-y-whatsapp) |
| Anotar un conteo de plantas | [3](#3-contar-las-plantas-de-una-fila) |
| Anotar un gasto | [4](#4-gastos) |
| Registrar una venta | [5](#5-ventas-solo-el-administrador) |
| Ver cómo va la plantación | [6](#6-ver-cómo-va-la-plantación) |
| Dar de alta plantaciones, lotes y filas | [7](#7-plantaciones-lotes-y-filas-administrador-y-dueño) |
| Trabajar sin señal | [8](#8-trabajar-sin-señal) |
| Corregir un error o resolver un problema | [9](#9-si-algo-sale-mal) |

## Lo más importante

1. **Los gastos y los conteos se pueden hacer hablando con el asistente.** En el celular es lo más fácil.
2. **Si el asistente pregunta "¿Confirmas? Sí / No", todavía no ha guardado.** Lee el resumen y contesta.
3. **Las ventas son distintas:** al enviar la factura se registran de inmediato, sin preguntar.
4. **Un gasto o una venta no se edita ni se borra.** Si está mal, se anula con un motivo y se captura de nuevo.
5. **Sin internet no se guarda nada**, salvo que tu administrador te haya activado el uso sin señal ([sección 8](#8-trabajar-sin-señal)).

### Quién puede hacer qué

| | Administrador | Dueño | Operador | Solo lectura |
|---|---|---|---|---|
| Ver plantas, lotes y filas | Sí | Sí | Sí | Sí |
| Registrar conteos | Sí | Sí | Sí | No |
| Registrar gastos | Sí | Sí | Sí | No |
| Ver los montos y anular gastos | Sí | Sí | No | No |
| Dar de alta plantaciones, lotes y filas | Sí | Sí | No | No |
| Registrar, ver y anular ventas | Sí | No | No | No |

Tu rol lo pone el administrador. Puede aparecer en inglés: `ADMIN`, `OWNER` (dueño), `EDITOR` (operador) o `CUSTOMER` (solo lectura).

### Palabras que vas a ver

| Palabra | Qué es |
|---|---|
| **Plantación** | El predio completo. Una empresa puede tener varias |
| **Lote** | Una parte de la plantación, con su superficie y su fecha de siembra |
| **Fila** | Un surco del lote. Cada una tiene su número |
| **Puntos de plantación** | Los lugares de la fila donde va una planta, haya planta o no |
| **Plantas vivas** | Las que contaste en pie |
| **Faltantes** | Los puntos menos las plantas vivas |
| **General de la empresa** | Un gasto que no es de una plantación en especial |

## 1. Entrar al sistema

1. Abre la página de Agro ERP que te dio tu administrador.
2. Escribe tu **Usuario / Email** y tu **Contraseña**.
3. Pulsa **Ingresar al Sistema**.
4. Si trabajas en más de una empresa, elige una en **Seleccionar Empresa / Rancho** y pulsa **Confirmar y Entrar**.

Arriba aparecen la empresa y la plantación en la que estás. **Revísalas antes de capturar.** La plantación elegida arriba solo cambia lo que ves en pantalla.

En el celular, el menú se abre con el botón de las tres rayas. Para salir, pulsa el círculo con tu inicial y luego **Cerrar Sesión**.

No prestes tu contraseña: lo que se captura queda a tu nombre.

## 2. El asistente: chat y WhatsApp

Es el mismo ayudante en dos lugares. Le escribes como le hablarías a un compañero.

| | Chat de la página | WhatsApp |
|---|---|---|
| Cómo se abre | El botón redondo con el logotipo de Agro ERP | Mensaje a `[número de WhatsApp del asistente]` |
| Notas de voz | No | Sí |
| Factura en archivo XML | Sí | No |
| En qué empresa trabaja | La que está elegida arriba en la página | Si tienes varias, te pregunta. Contesta con el nombre |

Para usar WhatsApp, el administrador debe tener registrado tu número en tu usuario.

### Qué puede hacer

- Registrar un gasto y anotar conteos de filas.
- Decirte qué plantaciones y lotes hay, y el resumen de un lote.
- Al administrador y al dueño: mostrar los últimos gastos, anular uno y decir cuánto se ha gastado. Ese total es de **toda la empresa**.

Dar de alta plantaciones, lotes o filas se hace en la página.

### Preguntas que puedes hacer

- "¿Qué lotes hay?"
- "¿Cómo va el lote [lote]?"
- "¿Cuánto llevamos gastado este mes?" (administrador y dueño)

## 3. Contar las plantas de una fila

### Con el asistente

> En el lote [lote], la fila [número] tiene [cantidad] plantas vivas

Puedes mandar varias filas en un solo mensaje:

> Lote [lote]: fila [número] con [cantidad] vivas, fila [número] con [cantidad] vivas

1. El asistente muestra cuántas había y cuántas quedan.
2. Si está bien, contesta **Sí**. Una sola respuesta sirve para todas las filas del resumen.
3. Espera a que diga que el conteo quedó registrado.

### En la página

1. En el menú, entra a **Lotes y conteos**.
2. En tu lote, abre **Filas y conteos**.
3. En la fila, pulsa **Conteo**.
4. Escribe las **Plantas vivas**.
5. Elige el **Motivo** y revisa la **Fecha del conteo**.
6. Pulsa **Registrar conteo**.

Las plantas vivas no pueden ser más que los puntos de plantación. Si la fila tiene otro número de puntos, solo el administrador o el dueño lo corrigen, en esa misma ventana.

Registra el conteo **aunque no haya cambiado nada**: así queda la fecha en que se revisó. El botón **Historial de conteos** muestra los anteriores.

## 4. Gastos

### Con el asistente

> Compré [cantidad] litros de diésel por [monto] pesos para el lote [lote]

1. Di **en qué se gastó** y **cuánto**. Si fue otro día, dilo: "ayer", "el lunes".
2. El asistente elige la categoría y te muestra el resumen.
3. Revisa el monto, la fecha y el lote. Si no dijiste lote ni plantación, queda como **general de la empresa**.
4. Si algo está mal, dile qué cambiar. Si está bien, contesta **Sí**.

El asistente no pregunta por el proveedor, el lote ni la factura. Si los quieres guardar, dilos desde el principio.

Si avisa que parece repetido, revisa antes de contestar que es otro gasto.

### Con una factura (administrador y dueño, solo en el chat de la página)

Necesitas el archivo **XML** de la factura que te dio el proveedor. Debe estar a nombre de tu empresa. El PDF y las fotos no sirven.

1. En el chat, pulsa el clip 📎 y elige el archivo.
2. Escribe un mensaje, por ejemplo "Registra esta factura".
3. Contesta lo que te pregunte: la categoría y si el gasto es de una plantación, de un lote o general de la empresa.
4. Revisa el proveedor, el total y la categoría en el resumen. Contesta **Sí**.

No captures el mismo gasto a mano: quedaría dos veces.

### En la página

1. En el menú, entra a **Gastos** y pulsa **Registrar gasto**.
2. Escribe el **Monto (MXN)** y elige la **Categoría**.
3. Elige la **Plantación** y el **Lote**. Si no es de ninguna, elige **Gasto general de la empresa (sin plantación)**.
4. Elige la fecha: **Hoy**, **Ayer** u **Otra fecha**.
5. Si quieres anotar cantidad, proveedor, descripción o folio de factura, abre **Más detalles (opcional)**.
6. Guarda y espera el aviso **Gasto registrado**.

Si eres operador, no vas a ver la lista ni los montos después de guardar. Es normal.

### Revisar y anular (administrador y dueño)

En **Gastos** hay tres pestañas:

| Pestaña | Para qué |
|---|---|
| **Balance** | Cuánto se gastó en un periodo y en qué |
| **Gastos registrados** | Buscar un gasto, abrir su detalle y descargar la lista con **Exportar CSV** |
| **Categorías** | Agregar, editar o desactivar categorías |

Para anular, abre el gasto en **Gastos registrados**, pulsa **Anular gasto** y escribe el motivo. **No se puede deshacer.** El gasto deja de sumar, pero queda guardado como anulado.

## 5. Ventas (solo el administrador)

Una venta se registra con el **XML de la factura que tu empresa le hizo al comprador**. No hay formulario para capturarla a mano, y no se puede por WhatsApp.

1. Abre el chat de la página y **revisa que arriba esté la empresa correcta**.
2. Pulsa el clip 📎 y elige el archivo XML.
3. Escribe un mensaje, por ejemplo "Registra esta venta", y envíalo.
4. Espera la respuesta **Venta registrada** y revisa el folio, el comprador, los kilos y el total.

**Se guarda al enviar el archivo, sin pedirte un Sí.** Si mandas la misma factura dos veces, te avisa que ya estaba y no la repite.

La factura debe ser de tu empresa, en pesos, con la cantidad en kilos o toneladas, y de menos de un año. La venta cuenta en el día de la factura, no en el día en que la pagan.

### Revisar y anular

En el menú, entra a **Ventas**. **Resumen** muestra los totales y **Ventas registradas**, cada una.

Para anular, abre la venta, pulsa **Anular venta** y escribe el motivo (mínimo 5 letras). No se puede deshacer. Esto **no cancela la factura ante el SAT**: eso lo ve tu contador.

## 6. Ver cómo va la plantación

En el menú, entra a **Dashboard Agrícola**. Ahí están la superficie, los lotes, las plantas vivas y las faltantes de la plantación elegida arriba.

El administrador y el dueño ven también los gastos. Solo el administrador ve **Ingresos vs. gastos**. Es una guía para decidir, no es la contabilidad.

La **etapa** de cada lote se calcula con la edad de la palma. Es una referencia general.

## 7. Plantaciones, lotes y filas (administrador y dueño)

Se dan de alta en ese orden: primero la plantación, luego sus lotes y al final las filas.

### Plantación

1. En el menú, entra a **Plantaciones** y pulsa **Nueva plantación**.
2. Llena la **Clave**, el **Nombre**, la **Superficie total (ha)** y la **Tenencia**. Si es rentada, también el **Arrendador**.
3. La ubicación es opcional. Pulsa **Guardar**.

La primera queda como predeterminada: es la que se abre al entrar. Para cambiarla, usa **Hacer predeterminada** en otra.

### Lote

1. Elige la plantación arriba y entra a **Lotes y conteos**.
2. Pulsa **Nuevo lote**.
3. Llena la **Clave** y la **Superficie (ha)**. Pon también la **Fecha de siembra**: sin ella no se calcula la etapa.
4. Lo demás es opcional. Pulsa **Guardar**.

### Filas

1. En el lote, abre **Filas y conteos**.
2. Pulsa **Alta masiva** para varias filas iguales o **Alta de una fila** para una sola.
3. Escribe la **Fila inicial**, la **Fila final** y los **Puntos por fila**.
4. Pulsa **Registrar**.

Puedes crear hasta 500 filas a la vez. Cada fila nueva empieza con **todas** sus plantas vivas: si faltan plantas, registra después su conteo.

### Quitar algo que ya no se usa

Nada se borra. Pulsa **Desactivar**: deja de aparecer para capturar, pero se conserva su historial. Se puede **Reactivar**.

## 8. Trabajar sin señal

**Pregunta primero a tu administrador si tu empresa lo tiene activado.** Si en el menú no ves **Preparar para salir sin señal**, no lo está: anota en tu libreta y captura cuando tengas internet.

Si lo tienes activado:

1. **Antes de salir, con internet,** entra a **Preparar para salir sin señal** y deja todo listo: sesión, PIN, datos y aplicación.
2. En el campo, captura los conteos y los gastos como siempre. Se guardan en **Pendientes**, solo en ese teléfono.
3. Al volver a tener internet, abre **Pendientes**, revisa cada registro y pulsa **Enviar**.

**Nada se envía solo.** Mientras esté en **Pendientes**, los demás no lo ven. No borres los datos del navegador ni cambies de teléfono antes de enviarlo.

El asistente, las ventas y los reportes necesitan internet.

## 9. Si algo sale mal

| Qué pasa | Qué hacer |
|---|---|
| Me equivoqué en un conteo | Registra otro con el número correcto y el motivo **Corrección de captura** |
| Me equivoqué en un gasto | Pide al administrador o al dueño que lo anule. Después captúralo bien |
| Registré una venta equivocada | El administrador la anula. Si la factura está mal, hay que verlo con el contador |
| No sé si se guardó | Revisa la lista o pregunta al asistente antes de repetir. Si eres operador, pregunta al administrador |
| "El servidor no confirmó la operación" | Revisa la lista antes de intentarlo otra vez |
| "Las plantas vivas no pueden superar los puntos de plantación" | Revisa tu cuenta. Si la fila tiene más puntos, avisa al administrador |
| "El RFC emisor de la factura no corresponde a esta empresa" | Revisa que arriba esté la empresa correcta y que sea una factura de venta |
| El asistente dice que tu rol no lo permite | Pide al administrador que lo haga |
| No aparece un botón o un menú | Puede ser por tu rol. Pregunta al administrador |
| No veo mi lote | Revisa la plantación elegida arriba. También puede estar desactivado |
| WhatsApp no te reconoce | Pide al administrador que registre tu número |
| Ves datos de una empresa que no es la tuya | **Avisa de inmediato** al administrador. No captures nada |

**Para pedir ayuda:** habla con `[nombre y teléfono de quien da soporte]`. Di qué querías hacer, qué mensaje salió y a qué hora. No mandes tu contraseña.
