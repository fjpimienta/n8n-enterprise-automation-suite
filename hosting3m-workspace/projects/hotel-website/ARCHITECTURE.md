# Arquitectura del sitio público del hotel

Describe el código de `hotel-website` revisado el 2026-12-29. Lo que no se puede comprobar desde el repositorio está marcado con
`TODO(verify)`. Para publicar o atender una falla, ve a [docs/OPERACION.md](docs/OPERACION.md); las reglas del
hotel están en [docs/REGLAS-DE-NEGOCIO.md](docs/REGLAS-DE-NEGOCIO.md) y el resto, en el [índice](docs/README.md).

## 1. Vista general

```mermaid
graph LR
    V["Visitante"] --> S["hotel-website<br/>HTML estático + Angular"]
    V -->|"enlace"| W["WhatsApp / teléfono"]
    S -.->|"oculto"| AI["n8n: webhook de IA<br/>apiUrl_ai"]
    S -->|"disponibilidad y solicitud"| B["n8n: Public Booking Engine<br/>apiUrl_public"]
    S -.->|"deshabilitado"| R["n8n: v5/CRUD<br/>apiUrl_crud"]
    B --> DB[("PostgreSQL")]
    R --> DB
```

Las líneas punteadas (chat y reseñas) son integraciones que existen en el código, pero que hoy no reciben peticiones del sitio. El navegador
nunca se conecta directo a la base de datos.

| Dependencia del monorepo | Uso |
|---|---|
| `ui-chat` | Widget de chat, configurado con `CHAT_CONFIG_TOKEN` en `app.config.ts` |
| `core-auth` | Solo indirecto: `ui-chat` usa su `TenantService`. El sitio no tiene inicio de sesión ni interceptor |
| `ui-pdf-export` | No se usa |

## 2. Estructura del código

| Archivo | Qué contiene |
|---|---|
| `src/index.html` | Título, descripción, Open Graph, datos estructurados (`Hotel`) y Google Analytics |
| `src/app/app.ts` | Único componente: interruptores (`chatEnabled`, `bookingEnabled`, `reviewsEnabled`), tarifas (`ROOM_TYPES`), reserva y reseñas |
| `src/app/app.html` | Toda la página |
| `src/app/app.config.ts` | `HttpClient` sin interceptores, hidratación y configuración del chat |
| `src/app/app.config.server.ts`, `app.routes.server.ts`, `src/main.server.ts` | Prerender al compilar |
| `src/app/app.spec.ts` | Pruebas (Vitest) |
| `src/styles.css`, `.postcssrc.json` | Estilos |
| `public/` | Fotos, íconos, fuente, `robots.txt`, `sitemap.xml` y favicon |

No hay rutas (`app.routes.ts` exporta `[]`); la navegación usa anclas. `app.scss` no se usa.

## 3. Build y prerender

- El builder es `@angular/build:application` con `outputMode: static`: escribe la página completa en
  `dist/hotel-website/browser/index.html`, y el navegador la hidrata. El título se ve sin esperar a JavaScript.
- El código que corre al iniciar también se ejecuta **durante el build**: no debe usar `window` ni `localStorage`, ni llamar a
  las APIs. Usa `isPlatformBrowser`, como hace `ngOnInit()`.
- `lib-ai-chat` está oculto con `chatEnabled = false`. Cuando se muestra, se carga con `@defer (on idle)`: aparece después del contenido y nunca se genera en el build, porque `ui-chat`
  necesita un navegador.
- **Presupuestos** (`angular.json`): paquete inicial con aviso a 500 kB y error a 1 MB; estilos por componente con aviso a 4 kB y
  error a 8 kB. El 2026-12-29 el paquete inicial medía 402 kB (109 kB comprimidos, estimado por Angular).
- **Memoria:** el build llega a unos 1.7 GB. El servidor que lo corre tiene 3.8 GB para todo, así que este número es un límite
  real ([Memoria del build](docs/OPERACION.md#memoria-del-build)).

## 4. Integraciones con n8n

El sitio no envía token ni `id_company` propio en ninguna petición.

**Regla general:** una ejecución fallida de n8n puede responder HTTP 200 vacío, y un error de base de datos llega como HTTP 200
con `error: true`. Solo cuenta como éxito una respuesta que lo diga de forma explícita; todo lo demás se muestra como error.

### 4.1 Chat (`apiUrl_ai`), oculto

`AiService` enviaría `{ chatInput, sessionId, tenant_id }` y espera `{ output }`. Sin archivos adjuntos.

Está oculto con `chatEnabled = false` porque es obsoleto y se va a sustituir. Tampoco funcionaría: sin una empresa activa en
`TenantService`, `AiService` rechaza el mensaje antes de la petición, y este sitio nunca define una. ⛔ No lo reactives enviando la
empresa desde el navegador ([pendientes del README](README.md#pendientes)).

Como el chat está oculto y no puede enviar, hoy ningún workflow recibe mensajes de este sitio. Su reemplazo debe definir de dónde sale la empresa.

### 4.2 Disponibilidad y pre-reserva (`apiUrl_public`)

Contrato completo:
[README del Public Booking Engine v4](../../../workflows/08-public-booking-engine/v4/README.md).

| Paso | Petición | Respuesta que acepta el sitio |
|---|---|---|
| Disponibilidad | `POST /availability` con `checkin` y `checkout` | `status: 'success'` y `data` (lista; `[]` significa sin habitaciones). Cualquier otra respuesta muestra un error |
| Pre-reserva | `POST /lead` con `name`, `phone`, `email`, `checkin`, `checkout`, `room_type`, `guests`, `total_price_per_night` y `origen` | `status: 'success'` **y** `booking_id` |

Estados de `submitForm()`:

| Respuesta de `/lead` | `formStatus` |
|---|---|
| 200 con `status: 'success'` y `booking_id` | `success` |
| Cualquier otro 2xx (vacío, `error: true`, sin `booking_id`) | `error` |
| 400 | `invalid`, con el `message` del servidor |
| 409 | `sold_out` |
| 422 con `booking_id` | `email_not_sent`: la reserva se guardó; muestra el folio y oculta el botón para no duplicarla |
| Otro código o sin conexión | `error` |

**Correos:** n8n escribe al huésped (folio, total y datos de pago) antes de responder, y al hotel (`Notify Hotel`) después; un aviso que falla no
cambia la respuesta del sitio.

**Empresa:** la fija el nodo `Site Config` del workflow (`id_company = 1`), no el sitio.

### 4.3 Reseñas (`apiUrl_crud`), inactivas

`POST /hotel_reviews` con `operation: 'getall'` o `'insert'` (este último con `is_approved: false`). Solo se muestran las
reseñas con `is_approved === true`.

**Empresa:** según el export de [`v5/CRUD`](../../../workflows/06-dynamic-crud-engine/v5/README.md) en el repositorio,
`hotel_reviews` es la única tabla **sin aislamiento por empresa**: no tiene esa columna y su código la marca como decisión
pendiente. Además, el gateway exige un token que el sitio no envía. Las reseñas están apagadas; antes de reactivarlas, compara el gateway publicado con el export.

## 5. Reserva en línea y funciones deshabilitadas

### Reserva en línea (activa)

Encendida con aprobación del dueño del 2026-12-26. Su apagador es `bookingEnabled` en `app.ts`: con `false`, la página muestra solo el
botón de WhatsApp y nunca llama a n8n.

- **Requisito en n8n:** los cambios de
  [`RUNBOOK_web-booking-total.md`](../../../workflows/08-public-booking-engine/v4/RUNBOOK_web-booking-total.md). Sin ellos, la solicitud
  se guarda sin importe y Hotel ERP permite confirmarla sin pago.
- **Total:** noches × (tarifa + $100 por persona extra). El sitio lo muestra (`stayTotal`) y n8n lo calcula por su cuenta con la tarifa de
  Hotel ERP; nunca usa el importe que manda el navegador. La regla está en los dos lados: cámbiala en ambos.
- **Personas incluidas:** `baseGuests` en `ROOM_TYPES` (2, 3, 4 y 6) debe ser igual a la base de `Upsert Guest & Book` y a la del
  [agente telefónico](../../../workflows/10-hotel-phone-agent/v1/README.md) (`src/availability_reply.js`). `maxGuests` agrega a
  las que pagan extra. Con «¿Cuántos vienen?», el sitio sugiere la más barata sin cargo extra y oculta aquellas donde no caben.
- **Impuestos:** todos los importes, también los de Hotel ERP, ya incluyen IVA 16% e ISH 2% (dueño, 2026-12-27). ⛔ No los sumes encima, ni
  cuando piden factura.
- **Nombre:** la «Sencilla» de Hotel ERP y n8n se muestra como «Matrimonial». El correo de n8n todavía dice «Sencilla».
- **No aparta la habitación:** la solicitud nace `pending` y varias pueden pedir la misma. Se aparta cuando el hotel registra un pago.
  Tampoco caduca sola ([detalle](docs/REGLAS-DE-NEGOCIO.md#3-reserva-en-línea)).
- **Un correo ya registrado** no modifica al huésped: si el nombre o el teléfono son otros, quedan en las notas de la reserva.

### Reseñas

`reviewsEnabled = false` evita cargar y enviar reseñas, y oculta la sección y su ventana. Para reactivarlas:

1. Decidir a qué empresa pertenecen y cómo se leen sin token (sección 4.3). Cambia datos y tenant: requiere al dueño.
2. Corregir `submitReview()`: hoy agradece la reseña ante cualquier 2xx, aunque no se haya guardado. También hay que mostrar un
   aviso si falla la carga.
3. Probar el envío, la moderación y la publicación.

## 6. Estilos y recursos

### Tailwind

- Tailwind v4 corre con `@tailwindcss/postcss`, sin `tailwind.config.js`. `styles.css` usa `source(none)` y declara a mano dos fuentes:
  este proyecto y `ui-chat/src`. Una clase usada en otra carpeta no se genera.
- Los colores `eco` y la fuente están en `@theme static`, en `styles.css`. `static` es necesario: sin él, Tailwind no escribe las variables
  que usan las clases propias (`.btn`, `.field`...) y los botones salen sin fondo.
- Solo existen los tonos `eco` 50, 100, 150, 200, 300, 500, 600, 700, 750, 800, 850 y 900, más `sol`, `sol-light` y `night`. Otra clase, como `bg-eco-400`, **no genera estilo**.
- El verde sale de la fachada y el portón; el amarillo (`sol`), del amanecer del mural. `sol` es para el botón principal y los datos
  que importan. El arco de `.window` y `.service` repite las ventanas del hotel.
- La hora de llegada (`arrivalHour`) solo cambia la luz del mural, la nota del horario y el mensaje de WhatsApp. **No** se envía con la
  reserva en línea.
- Tabler ya no se carga. El chat oculto (`ui-chat`) usaba su encabezado: si se reactiva, necesita estilos propios.

### Recursos externos

El único es Google Analytics (`gtag`). Se carga al abrir la página, sin pedir consentimiento
([decisión pendiente](docs/REGLAS-DE-NEGOCIO.md#6-decisiones-pendientes)). Las fuentes Young Serif (títulos y cifras) y Nunito Sans (texto), con licencia OFL,
se sirven desde `public/fonts/`, con `preload` en `index.html`.
Justifica cualquier recurso nuevo contra la meta de LCP menor a 1.2 s.

### Íconos

Están en `public/images/icons.svg` (trazos de Lucide). Para agregar uno, copia su trazo como `<symbol id="nombre">` y úsalo así:

```html
<svg class="site-icon w-6 h-6" aria-hidden="true"><use href="images/icons.svg#nombre" /></svg>
```

⛔ **No importes `@lucide/angular`:** subió la memoria del build a 5.4 GB y dejó sin memoria al servidor el 2026-12-24. El paquete
sigue en `package.json`, pero este sitio no lo usa. El ícono de WhatsApp va directo en la plantilla.

### Fotos

| Archivo | Uso | Original |
|---|---|---|
| `mural-1120.webp` y `mural-720.webp` | Portada: el mural completo | `IMG20260226143342.jpg` |
| `laguna-1790.webp` y `laguna-900.webp` | Franja de los manatíes | `IMG20260226143327.jpg` |
| `fachada-1600.webp` y `fachada-900.webp` | Pie de página: letrero y portón verde | `IMG20260128091822.jpg` |
| `og-fachada-1200x630.jpg` (184 kB) | Vista previa al compartir el enlace | `IMG20260128091822.jpg` |

## 7. Accesibilidad y SEO

Reglas que mantienen el 100 de accesibilidad:

- El texto usa `eco-500` o un tono más oscuro sobre `eco-50` y `eco-100`; `eco-300` es solo para líneas. Sobre `eco-750`, `eco-800` y `eco-850` va blanco, `eco-150` o `sol`; sobre `sol`, `eco-900`.
- Un botón que solo tiene un ícono necesita `aria-label`; los de «¿Cuántos vienen?» anuncian cuál está elegido (`aria-pressed`).
- Los íconos decorativos llevan `aria-hidden="true"`, y las animaciones continuas, `motion-reduce:animate-none`.
- Se conservan el enlace «Saltar al contenido», el `<main id="contenido">` y el orden de los títulos.

SEO: la descripción, la URL canónica, Open Graph y los datos estructurados son fijos y viven en `src/index.html`. La descripción
menciona la tarifa base y el número de habitaciones, así que cambia junto con ellos
([dónde se edita cada dato](docs/OPERACION.md#4-cambiar-el-contenido)).

## 8. Pruebas

`app.spec.ts` cubre los estados de `submitForm()` y de `searchAvailability()`, el total de la estancia, la habitación sugerida para 1 a 6 personas, que las anclas existan, el formulario y su apagador, los íconos por tipo de habitación y que la confirmación no muestre datos bancarios.

No cubre el chat, las reseñas ni la vista móvil: revísalos a mano.
