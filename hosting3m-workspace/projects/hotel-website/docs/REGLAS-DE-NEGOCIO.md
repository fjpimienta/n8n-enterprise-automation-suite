# Reglas de negocio y de contenido del sitio del hotel

Qué promete el sitio, qué decide el sistema y dónde está cada regla. Revisado contra el código el 2026-12-29. Para cambiar un dato, sigue
[OPERACION.md, sección 4](OPERACION.md#4-cambiar-el-contenido).

En la columna "Origen", **Dueño** es una decisión o un dato que dio el dueño en esa fecha; **Diseño**, algo que se eligió al construir y se puede cambiar.

## 1. Datos del hotel

| Dato | Origen |
|---|---|
| Teléfono y WhatsApp: 993 109 2457 | Dueño |
| 18 habitaciones: 6 Matrimonial, 4 King Size, 7 Doble y 1 Triple. El sitio solo publica el total | Dueño, 2026-12-26 |
| Se reciben huéspedes las 24 horas. Entrada desde las 3:00 p. m. y salida a las 11:00 a. m.; fuera de ese horario **puede** haber un cargo por uso de las instalaciones | Dueño, 2026-12-27 |
| Estacionamiento techado con lugares limitados | Dueño, 2026-12-27 |
| Factura sin costo extra | Dueño, 2026-12-27 |
| A 1.5 km de la carretera Villahermosa-Escárcega, y el enlace de Google Maps | Dueño, 2026-12-27 |
| Paneles solares que cubren **parte** del consumo | Dueño, 2026-12-27 |
| Aire acondicionado en todas las habitaciones, limpieza diaria y atención en recepción | En el sitio; TODO(verify) con el dueño, no hay registro de cuándo lo confirmó |
| "A unos pasos de la Laguna de Catazajá" (solo en los datos para buscadores de `index.html`) | En el sitio; TODO(verify) con el dueño |

El público principal es quien maneja entre el centro del país y la península, encuentra el hotel en Google Maps y se queda una noche.

## 2. Tarifas

| En el sitio | En Hotel ERP y n8n | Por noche | Personas incluidas | Máximo con cargo extra |
|---|---|---|---|---|
| Matrimonial | Sencilla | $500 | 2 | 3 |
| King Size | Kingsize | $600 | 3 | 4 |
| Doble | Doble | $700 | 4 | 6 |
| Triple | Triple | $900 | 6 | 8 |

- **Los precios ya incluyen IVA (16 %) e impuesto sobre hospedaje (2 %)**, también los de Hotel ERP (dueño, 2026-12-27). No se suman encima ni cambian
  si piden factura.
- **No suben en enero de 2027.** Esa idea se descartó el 2026-12-27; no la retomes sin que lo pida el dueño.
- **Persona extra: $100 por noche** arriba de las incluidas. El dueño confirmó que el cargo existe; el importe y las personas incluidas son los que ya
  estaban publicados. TODO(verify) con el dueño.
- **La tarifa vive en dos lugares.** La página muestra la de `ROOM_TYPES` (`app.ts`); la reserva cobra la de `hotel_rooms.price_night`. Si no son iguales, el
  visitante ve un precio y recibe otro.
- **Todas las habitaciones de un tipo deben costar lo mismo:** la disponibilidad muestra la más cara del tipo y la solicitud aparta esa misma tarifa.

## 3. Reserva en línea

Activa desde el 2026-12-26 con aprobación del dueño.

| Regla | Origen | Dónde está |
|---|---|---|
| Una solicitud **no aparta** la habitación. Se aparta cuando el hotel registra un pago | Diseño | `Upsert Guest & Book` la guarda como `pending`; la disponibilidad solo descuenta `confirmed` y `checked_in` |
| Dos personas pueden pedir la misma habitación y fechas; el hotel decide a quién confirma | Diseño | Igual que la anterior |
| Total = noches × (tarifa + $100 por persona extra). Lo calcula el servidor e ignora el importe del navegador | Diseño | `app.ts` y `Upsert Guest & Book` |
| Con «¿Cuántos vienen?» se sugiere la habitación más barata sin cargo extra y se ocultan aquellas donde no caben | Diseño | `suggestedRoom` y `fittingRooms` en `app.ts` |
| 7 personas o más: el sitio invita a escribir por WhatsApp. En una Triple, el formulario permite elegir hasta 8 | Diseño | `app.html` |
| La fecha de llegada no puede ser anterior a hoy, con el día de la Ciudad de México | Diseño | `app.ts` y `Validate Email Format` |
| La hora de llegada solo cambia la página y el mensaje de WhatsApp; no se guarda con la reserva | Diseño | `arrivalHour` en `app.ts` |
| El sitio nunca muestra datos bancarios; van en el correo al huésped | Diseño | Prueba en `app.spec.ts` |
| Un correo ya registrado no cambia los datos de ese huésped: lo distinto queda en las notas | Diseño | `Upsert Guest & Book` |

**Qué pasa después de enviarla**

1. El huésped recibe un correo con folio, total y datos de pago. Si no se pudo enviar, el sitio le muestra el folio y lo manda a WhatsApp.
2. El hotel recibe un aviso por correo (`Notify Hotel`) y la ve en Hotel ERP, en **Solicitudes web por atender**.
3. Recepción la confirma al registrar el pago, o la cancela. Los pasos están en [OPERACION.md, sección 5](OPERACION.md#5-atender-las-solicitudes-web).

**No se cancela sola:** la limpieza automática de n8n no toca las solicitudes web (comprobado por el dueño en producción el 2026-12-29).

**Límites conocidos**

- El servidor acepta de 1 a 20 personas en cualquier tipo de habitación. El máximo por tipo solo lo cuida la página.
- El formulario pide "10 dígitos" en el teléfono, pero ni el sitio ni n8n lo comprueban.
- Un correo que rebota después de salir no se detecta.

## 4. Qué se puede publicar

- **Solo hechos confirmados.** Sin testimonios, premios, certificaciones ni servicios que nadie confirmó.
- **Ecología:** solo los paneles solares, y siempre "parte", sin porcentaje, porque todavía se está midiendo. Nada sobre agua, residuos o certificaciones.
- **Cargo fuera de horario:** "puede haber un cargo", sin decir cuánto.
- **Disponibilidad:** no se promete en textos fijos. Solo la dice la consulta en línea.
- **Una solicitud no es una reserva confirmada:** no escribas "reservada", "bloqueada" ni "confirmada" antes del pago.
- **"De sol a sol, estás en casa"** es la frase de la portada, no el nombre del hotel, que es **Hotel San José**.
- **Fotos:** las del hotel. Mientras no haya de las habitaciones se usan el mural y la fachada. El mural de la portada se
  muestra completo; en el celular se ajusta a un cuadro y solo pierde la franja de abajo.
- **Reseñas:** apagadas. Si se activan, solo se muestran las aprobadas por el hotel.
- Textos en español de México, cortos y para leer en el celular.

## 5. Datos que se repiten en otras partes

Al cambiar uno, cambia todos en el mismo PR:

| Dato | También está en |
|---|---|
| Personas incluidas y $100 extra | `Upsert Guest & Book` de n8n y `workflows/10-hotel-phone-agent/v1/src/availability_reply.js` |
| Tarifa por tipo | `hotel_rooms.price_night` |
| Teléfono, horarios, servicios, distancia y total de habitaciones | `workflows/10-hotel-phone-agent/v1/agent_prompt.md` |
| Impuestos incluidos | [Reglas de Hotel ERP](../../hotel-erp/docs/REGLAS-DE-NEGOCIO.md), sección 11 |

Un cambio en n8n necesita su runbook aplicado **antes** de llegar a `main`.

## 6. Decisiones pendientes

Solo las del dueño. Las tareas técnicas están en [README, Pendientes](../README.md#pendientes).

| Tema | Qué falta decidir | Mientras tanto |
|---|---|---|
| **Aviso de privacidad** | El formulario pide nombre, teléfono y correo, y el sitio no enlaza un aviso de privacidad. Falta el texto y su responsable | Sin aviso |
| **Google Analytics** | Se carga al abrir la página, sin pedir permiso. Decidir si se pide consentimiento, como en `hosting3m-site` | Activo |
| **Solicitudes sin pago** | Si caducan y en cuánto tiempo | Se cancelan a mano |
| **Reseñas** | Si serán públicas y a qué empresa pertenecen | Apagadas |
| **Chat** | Con qué se sustituye | Oculto |
| **Agente telefónico** | Si se contrata el número | [En pausa](../../../../workflows/10-hotel-phone-agent/v1/RUNBOOK.md) hasta enero de 2027 |
| **Fotos de las habitaciones** | Las tomará el dueño cuando terminen de pintar | Mural y fachada |
| **"Matrimonial" o "Sencilla"** | Si el correo de n8n usa el nombre del sitio | El correo dice "Sencilla" |
| **Pagos en línea, inglés, pruebas A/B** | Ideas sin fecha ni compromiso | No existen |
