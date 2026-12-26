# Arquitectura del sitio público del hotel

Describe el código de `hotel-website` revisado el 2026-12-25 (hora UTC). Lo que no se puede comprobar desde el repositorio está marcado con
`TODO(verify)`. Para publicar o atender una falla, ve a [docs/OPERACION.md](docs/OPERACION.md).

## 1. Vista general

```mermaid
graph LR
    V["Visitante"] --> S["hotel-website<br/>HTML estático + Angular"]
    V -->|"enlace"| W["WhatsApp / teléfono"]
    S -.->|"oculto"| AI["n8n: webhook de IA<br/>apiUrl_ai"]
    S -.->|"deshabilitado"| B["n8n: Public Booking Engine<br/>apiUrl_public"]
    S -.->|"deshabilitado"| R["n8n: v5/CRUD<br/>apiUrl_crud"]
    B --> DB[("PostgreSQL")]
    R --> DB
```

Las líneas punteadas son integraciones que existen en el código, pero que hoy no reciben peticiones del sitio. El navegador
nunca se conecta directo a la base de datos.

| Dependencia del monorepo | Uso |
|---|---|
| `ui-chat` | Widget de chat, configurado con `CHAT_CONFIG_TOKEN` en `app.config.ts` |
| `core-auth` | Solo indirecto: `ui-chat` usa su `TenantService`. El sitio no tiene inicio de sesión ni interceptor |
| `ui-pdf-export` | No se usa |

## 2. Estructura del código

| Archivo | Qué contiene |
|---|---|
| `src/index.html` | Título, descripción, Open Graph, datos estructurados (`Hotel`), Google Fonts y Google Analytics |
| `src/app/app.ts` | Único componente: interruptores (`chatEnabled`, `bookingEnabled`, `reviewsEnabled`), menú, reserva y reseñas |
| `src/app/app.html` | Toda la página |
| `src/app/app.config.ts` | `HttpClient` sin interceptores, hidratación y configuración del chat |
| `src/app/app.config.server.ts`, `app.routes.server.ts`, `src/main.server.ts` | Prerender al compilar |
| `src/app/app.spec.ts` | Pruebas (Vitest) |
| `src/styles.css`, `tailwind.config.js`, `.postcssrc.json` | Estilos |
| `public/` | Fotos, íconos, `robots.txt`, `sitemap.xml` y favicon |

No hay rutas (`app.routes.ts` exporta `[]`); la navegación usa anclas. `app.scss` no se usa.

## 3. Build y prerender

- El builder es `@angular/build:application` con `outputMode: static`: escribe la página completa en
  `dist/hotel-website/browser/index.html`, y el navegador la hidrata. El título se ve sin esperar a JavaScript.
- El código que corre al iniciar también se ejecuta **durante el build**: no debe usar `window` ni `localStorage`, ni llamar a
  las APIs. Usa `isPlatformBrowser`, como hace `ngOnInit()`.
- `lib-ai-chat` está oculto con `chatEnabled = false`. Cuando se muestra, se carga con `@defer (on idle)`: aparece después del contenido y nunca se genera en el build, porque `ui-chat`
  necesita un navegador.
- **Presupuestos** (`angular.json`): paquete inicial con aviso a 500 kB y error a 1 MB; estilos por componente con aviso a 4 kB y
  error a 8 kB. El 2026-12-25 el paquete inicial medía 422 kB (111 kB comprimidos, estimado por Angular).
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

TODO(verify): qué workflow atiende `apiUrl_ai` en producción y cómo usa `tenant_id`.

### 4.2 Disponibilidad y pre-reserva (`apiUrl_public`), inactivas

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

**Empresa:** la fija el nodo `Site Config` del workflow (`id_company = 1`), no el sitio.

### 4.3 Reseñas (`apiUrl_crud`), inactivas

`POST /hotel_reviews` con `operation: 'getall'` o `'insert'` (este último con `is_approved: false`). Solo se muestran las
reseñas con `is_approved === true`.

**Empresa:** según el export de [`v5/CRUD`](../../../workflows/06-dynamic-crud-engine/v5/README.md) en el repositorio,
`hotel_reviews` es la única tabla **sin aislamiento por empresa**: no tiene esa columna y su código la marca como decisión
pendiente. Además, el gateway exige un token que el sitio no envía. TODO(verify): que lo publicado en n8n coincida con el export.

## 5. Funciones deshabilitadas

### Reserva en línea

Tiene **dos** seguros: `bookingEnabled = false` muestra el botón de WhatsApp en lugar del formulario, y
`availabilityPaused = true` hace que `searchAvailability()` muestre un aviso de mantenimiento y termine antes de llamar a n8n. El motivo que indica el código es evitar sobreventa.

Para reactivarla, con aprobación del dueño:

1. Resolver en n8n lo que lista el [`CLAUDE.md` de la raíz](../../../CLAUDE.md) sobre el Public Booking Engine: huéspedes ligados
   por correo y fechas guardadas a medianoche UTC.
2. Confirmar que producción ya tiene los cambios de
   [`RUNBOOK_email-and-availability.md`](../../../workflows/08-public-booking-engine/v4/RUNBOOK_email-and-availability.md).
3. Probar de punta a punta en un ambiente que **no** sea producción: disponibilidad, pre-reserva, correo y cada error.
4. Poner `availabilityPaused = false` y `bookingEnabled = true`.
5. Actualizar los textos («La reserva en línea no está disponible por ahora», la descripción de `index.html`) y retirar las dos
   pruebas marcadas para ello en `app.spec.ts`.

### Reseñas

`reviewsEnabled = false` evita cargar y enviar reseñas, y oculta la sección y su ventana. Para reactivarlas:

1. Decidir a qué empresa pertenecen y cómo se leen sin token (sección 4.3). Cambia datos y tenant: requiere al dueño.
2. Corregir `submitReview()`: hoy agradece la reseña ante cualquier 2xx, aunque no se haya guardado. También hay que mostrar un
   aviso si falla la carga.
3. Probar el envío, la moderación y la publicación.

## 6. Estilos y recursos

### Tailwind y Tabler

- Tailwind v4 corre con `@tailwindcss/postcss`. `styles.css` usa `source(none)` y declara a mano dos fuentes: este proyecto y
  `ui-chat/src`. Una clase usada en otra carpeta no se genera.
- Los tokens `eco` (verdes) y `tierra` (terracota) están en `tailwind.config.js`. Una capa pequeña conserva el borde y la sombra
  de Tailwind v3.
- Solo existen los tonos `eco` 50, 100, 500, 700 y 900, y `tierra` 100, 500 y 900. Otra clase, como `bg-eco-600` o
  `bg-tierra-50`, **no genera estilo**, y la plantilla todavía usa algunas.
- Tabler (`@tabler/core@1.7.5`) llega por jsDelivr en la capa más baja, `vendor`. La usan clases como `avatar` y el encabezado del
  chat. ⛔ **No subir a 1.8.0 o posterior:** agrega `.grid-cols-*` con `!important` y rompe las rejillas de Tailwind. La versión de
  `@tabler/core` en `package.json` es de otras apps y no afecta a este sitio.

### Recursos externos

| Recurso | Origen |
|---|---|
| Tabler CSS 1.7.5 | jsDelivr, sin hash de integridad (SRI) |
| Fuente Inter | Google Fonts |
| Google Analytics (`gtag`) | Google |

Los títulos usan Georgia, una fuente del sistema. Justifica cualquier recurso nuevo contra la meta de LCP menor a 1.2 s.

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
| `hero-1920.webp` (1920×864, 208 kB) | Portada | `IMG20260128091822.jpg` |
| `hero-portrait-900.webp` (900×1200, 110 kB) | Portada en pantallas verticales | El mismo |
| `mural-1280.webp` y `mural-720.webp` | Sección «Nuestra Esencia» | `IMG20260226143327.jpg` |
| `og-fachada-1200x630.jpg` (184 kB) | Vista previa al compartir el enlace | `IMG20260128091822.jpg` |

`IMG20260226143342.jpg` no se usa en la página.

## 7. Accesibilidad y SEO

Reglas que mantienen el 100 de accesibilidad:

- Sobre `tierra-500` el texto va en `eco-900` (6.6:1), nunca en blanco (2.3:1).
- Un botón que solo tiene un ícono necesita `aria-label`; el del menú también anuncia si está abierto (`aria-expanded`).
- Los íconos decorativos llevan `aria-hidden="true"`, y las animaciones continuas, `motion-reduce:animate-none`.
- Se conservan el enlace «Saltar al contenido», el `<main id="contenido">` y el orden de los títulos.

SEO: la descripción, la URL canónica, Open Graph y los datos estructurados son fijos y viven en `src/index.html`. La descripción
menciona la tarifa base y el número de habitaciones, así que cambia junto con ellos
([dónde se edita cada dato](docs/OPERACION.md#4-cambiar-el-contenido)).

## 8. Pruebas

`app.spec.ts` cubre los estados de `submitForm()` y de `searchAvailability()`, que las anclas existan, que WhatsApp reemplace al formulario, que no se prometa
disponibilidad en línea, los íconos por tipo de habitación y que la confirmación no muestre datos bancarios.

No cubre el chat, las reseñas ni la vista móvil: revísalos a mano. `should render title` está desactualizada.
