# Hotel San José: sitio web público (`hotel-website`)

Sitio público del Hotel San José, en Playas de Catazajá, Chiapas: <https://sanjose.hosting3m.com>. Presenta el hotel, sus
habitaciones y tarifas, recibe solicitudes de reserva y lleva al visitante a WhatsApp o al teléfono.

Es una sola página en Angular 21 y Tailwind CSS v4. Se genera como HTML estático al compilar: en producción no hay un
servidor Node.

## Documentación

| Documento | Para quién | Contenido |
|---|---|---|
| **[docs/README.md](docs/README.md)** | Todos | **Índice. Empieza aquí:** qué leer según lo que vas a hacer |
| Este README | Todos | Estado, instalación, comandos y pendientes técnicos |
| [docs/REGLAS-DE-NEGOCIO.md](docs/REGLAS-DE-NEGOCIO.md) | Dueño y desarrollo | Datos del hotel, tarifas, reserva en línea, qué se puede publicar y decisiones pendientes |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Desarrollo | Estructura, build, contratos con n8n, recursos, estilos y accesibilidad |
| [docs/OPERACION.md](docs/OPERACION.md) | Dueño y soporte | Publicar, comprobar, regresar a la versión anterior, cambiar tarifas o fotos, atender solicitudes y fallas |
| [CLAUDE.md](CLAUDE.md) | Asistente y desarrollo | Reglas que no se deben romper |
| [CHANGELOG.md](CHANGELOG.md) | Todos | Lista de cambios |
| [docs/changes/](docs/README.md#históricos) | Todos | Registros por fecha: qué se hizo, por qué y con qué resultado |

## Estado de cada función

Revisado en el código y en la página publicada el 2026-12-29. El diseño con el mural está en línea desde el 2026-12-27 y lo aprobó el dueño.

| Función | Estado | Detalle |
|---|---|---|
| Página informativa | Activa | Secciones `#cotiza` (hora de llegada y cuántos vienen), `#contacto` (reserva), `#tarifas` y `#servicios` |
| Contacto por WhatsApp y teléfono | Activo | Botón «Preguntar por WhatsApp», con la habitación y las personas ya escritas, y enlaces para llamar |
| Chat de atención (`ui-chat`) | Oculto | `chatEnabled = false`. Es obsoleto y se va a sustituir; ver [Pendientes](#pendientes), punto 1 |
| Reserva en línea | Activa | Consulta fechas y envía una solicitud pendiente de pago, que [no aparta la habitación](docs/REGLAS-DE-NEGOCIO.md#3-reserva-en-línea). Se apaga con `bookingEnabled = false` |
| Reseñas | Deshabilitadas | `reviewsEnabled = false` |
| Pagos en línea y otros idiomas | No existen | Solo son ideas a futuro |

No actives el chat ni las reseñas sin la aprobación del dueño y sin probar el flujo completo. Los requisitos están en
[ARCHITECTURE.md, sección 5](ARCHITECTURE.md#5-reserva-en-línea-y-funciones-deshabilitadas).

## Instalación local

Todos los comandos se corren desde `hosting3m-workspace/`, con Node 22 (la versión del CI).

**1. Instala las dependencias:**

```bash
npm ci
```

**2. Crea los archivos de entorno.** `environment.ts` y `environment.prod.ts` no están en el repositorio y Angular exige que
existan **los dos** (`app.ts` importa el primero y `app.config.ts` el segundo). Cópialos de `environment.local.ts`, que apunta a tu
máquina:

```bash
cd projects/hotel-website/src/environments
cp -n environment.local.ts environment.ts
cp -n environment.local.ts environment.prod.ts
cd -
```

`-n` conserva los archivos que ya tengas. En desarrollo (`ng serve` y `--configuration development`) el sitio usa siempre
`environment.local.ts`, aunque esos dos archivos tengan las URL de producción. El build de producción sí los usa. La plantilla para el
servidor es `environment.example.ts`.

| Clave | La usa | Para qué |
|---|---|---|
| `apiUrl_ai` | `app.config.ts` | Webhook del chat (oculto) |
| `apiUrl_public` | `app.ts` | Disponibilidad y pre-reserva |
| `apiUrl_crud` | `app.ts` | Reseñas (código inactivo) |

⚠️ `ng serve hotel-website --configuration production` y el build de producción usan las URL de `environment.ts` y
`environment.prod.ts`. Si son las reales, leen y escriben la base de datos de **producción**: no los uses para probar.

**3. Trabaja:**

```bash
npx ng serve hotel-website                                # desarrollo
npx ng build hotel-website --configuration production     # obligatorio antes de cada PR
npx ng test hotel-website --watch=false                   # pruebas
```

No hace falta compilar `ui-chat` antes: `tsconfig.json` la toma de su código fuente.

### Resultado esperado

- **Build:** termina bien, con un aviso porque el CSS del chat pasa de 4 kB (4.34 kB el 2026-12-29, en `ui-chat`). El resultado queda en
  `dist/hotel-website/browser`.
- **Pruebas:** pasan las 29. El CI compila este sitio, pero **no corre sus pruebas**.

## Cómo se trabaja un cambio

1. Crea una rama desde `develop` y abre un PR a `develop`, con commits `tipo(hotel-website): ...` en inglés.
2. Corre el build de producción y las pruebas. Si agregas una dependencia, mide también la memoria del build
   ([cómo medirla](docs/OPERACION.md#memoria-del-build)).
3. El dueño integra el PR y después el release `develop` → `main`. **El merge a `main` publica el sitio solo.** Los comandos
   están en [docs/OPERACION.md](docs/OPERACION.md#1-publicar-un-cambio).

## Pendientes

Tareas técnicas. Lo que necesita una decisión del dueño está en las [reglas de negocio, sección 6](docs/REGLAS-DE-NEGOCIO.md#6-decisiones-pendientes).

1. **Sustituir el chat.** El actual es obsoleto y está oculto. No podía enviar mensajes, porque `AiService` de `ui-chat` exige
   una empresa activa y este sitio, que no tiene inicio de sesión, nunca la define. El nuevo debe fijar la empresa en n8n, no en
   el navegador, y atender a visitantes anónimos sin acceso a datos de huéspedes.
2. **Tarifas sin pantalla:** Hotel ERP muestra la tarifa de cada habitación, pero no tiene dónde cambiarla
   ([cómo cambiar una tarifa](docs/OPERACION.md#cambiar-una-tarifa)).
3. **Medir el diseño nuevo en PageSpeed:** ya está publicado y falta la medición. El CLS anterior era 0.113; lo recomendado es 0.1 o menos.
4. **Contraste del título del chat:** 3.6:1; el mínimo es 4.5:1. Ya no se ve en este sitio; sigue en `ui-chat`, que usan otras
   apps.
5. **Límite de memoria para la publicación automática:** un build pesado todavía puede dejar sin memoria al servidor. Toca el
   servidor y las otras apps, fuera de este proyecto.
6. **Fotos originales publicadas:** los tres `IMG2026*.jpg` (5.8 MB) están en `public/images`, así que se publican aunque la
   página no los descarga. Podrían guardarse fuera de `public/`.
7. **Validación de la solicitud:** ni el sitio ni n8n comprueban los 10 dígitos del teléfono, y n8n acepta hasta 20 personas en cualquier
   habitación.
8. **`robots.txt`** bloquea `/dashboard/`, una ruta que este sitio no tiene. No causa daño; se puede quitar.

## Autor

**Francisco Jesus Pérez Pimienta**, Senior Systems Architect & Project Lead, Hosting3M Automation Suite.
