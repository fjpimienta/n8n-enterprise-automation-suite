# 🌍 Hotel Eco-Website

### 🏨 Public-Facing Landing Page & Lead Capture Engine

## 📝 Descripción

**hotel-website** es la interfaz pública del Hotel San José dentro del ecosistema Hosting3M. A diferencia del dashboard administrativo, esta aplicación presenta el hotel, capta reseñas (flujo deshabilitado por ahora) y ofrece una experiencia de consulta con diseño "Eco-Boutique".

Desarrollada como una **Angular SPA** dentro del monorepo, integra `ui-chat` y se comunica con webhooks de **n8n** y el gateway Meta-CRUD. La interfaz de disponibilidad y pre-reserva sigue en el código, pero su búsqueda está deshabilitada actualmente por un control preventivo (*kill switch*); el visitante ve un botón para consultar por WhatsApp.

---

## 🚀 Funcionalidad documentada

### 1. 🎨 Diseño "Eco-Boutique" y UI

* **Tailwind CSS v4:** Estilizado mediante un sistema de tokens personalizados (`eco`, `tierra`) con soporte para *Glassmorphism* (efectos de cristal).
* **Responsive & Fluid:** Optimizado para dispositivos móviles bajo el principio de "Fat-Finger Design" en formularios de reserva.

### 2. 🤖 AI Concierge (Shared Library)

* **Integración con `@hosting3m/ui-chat`:** La web reutiliza el widget de chat corporativo, inyectando un `CHAT_CONFIG_TOKEN` específico para atención al cliente público.
* El componente usa el webhook `apiUrl_ai` configurado por la aplicación. La integración no activa adjuntos ni PDF.

### 3. 📝 Reseñas y flujos HTTP

* El código de reseñas (`App.loadDbReviews()` y `App.submitReview()`) consulta y envía reseñas al endpoint Meta-CRUD `hotel_reviews`, pero está **deshabilitado**: `reviewsEnabled = false` en `app.ts` impide la carga inicial y la plantilla oculta la sección y el modal (`@if (reviewsEnabled)`). Mientras la bandera sea `false`, el sitio no envía peticiones de reseñas.
* El código conserva el formulario de disponibilidad, la selección de tipo de habitación y la captura de datos de huésped, pero `bookingEnabled = false` en `app.ts` oculta el formulario y muestra en su lugar un botón de WhatsApp y el teléfono. Además, `searchAvailability()` muestra el aviso de mantenimiento y retorna antes de hacer la solicitud al webhook. Por tanto, **la reserva online no está habilitada actualmente desde el sitio**.
* El código de envío del formulario de pre-reserva permanece detrás del paso de disponibilidad; su presencia no significa que el recorrido público completo esté disponible.

---

## 🏗️ Arquitectura Técnica

El proyecto sigue una estructura desacoplada para facilitar el mantenimiento:

* **Framework:** Angular 21 (Standalone Components).
* **Styling:** Tailwind CSS v4 (`tailwindcss` 4.3.5 según `package-lock.json`) con tokens `eco` y `tierra` definidos en `tailwind.config.js`.
* **Communication:** `HttpClient` hacia webhooks públicos y Meta-CRUD de n8n.
* **Shared Dependency:** `ui-chat`, configurada con `CHAT_CONFIG_TOKEN` y `apiUrl_ai`.
* **No integrado en esta aplicación:** `ui-pdf-export` y `core-auth`.
* **Componente raíz y rutas:** `App` (`src/app/app.ts`, plantilla `app.html`). No hay rutas (`app.routes.ts` exporta `[]`); la página es un único documento con anclas (`#esencia`, `#amenidades`, `#habitaciones`, `#contacto`).
* **Servicios:** `HttpClient` inyectado en `App`; `AiService` de `ui-chat` provisto en `app.config.ts`.

### Formularios y endpoints

* **Búsqueda de disponibilidad (paso 1):** `App.searchAvailability()` muestra el aviso de mantenimiento y sale; la petición `POST {apiUrl_public}/availability` está en código inactivo.
* **Pre-reserva (paso 3):** `App.submitForm()` envía `name`, `phone`, `email`, `checkin`, `checkout`, `room_type`, `guests`, `total_price_per_night` y `origen` a `POST {apiUrl_public}/lead`. Solo se muestra éxito si la respuesta trae `status: 'success'` y `booking_id`; cualquier otra respuesta 2xx (por ejemplo, un HTTP 200 vacío o con `error: true`) se muestra como error (#1061). 400 muestra correo inválido, 409 habitación agotada, 422 correo rebotado y cualquier otro error, error de conexión. Este paso no es alcanzable desde la UI.
* **Reseñas:** `App.loadDbReviews()` y `App.submitReview()` usan `POST {apiUrl_crud}/hotel_reviews` con `getall` o `insert` (`is_approved: false`). Las peticiones no llevan token: `app.config.ts` no registra interceptores. Deshabilitadas por `reviewsEnabled`.
* **Chat de atención:** `AiChatComponent` (`lib-ai-chat`) con `AiService` de `ui-chat`, que envía a `apiUrl_ai`. Sin adjuntos: `attachments` no se configura y `ui-chat` lo deja desactivado por defecto.
* **Bases de URL:** `apiUrl_public`, `apiUrl_crud` y `apiUrl_ai` vienen de los archivos de entorno, que no están versionados. TODO(verify): valores por entorno y su origen.
* **Tenant:** el sitio no envía `id_company` ni token en ninguna petición. En `/lead` la empresa es fija: el nodo `Site Config` de `workflows/08-public-booking-engine/v4/v4_public_booking_engine.json` asigna `id_company = 1` y todas las consultas lo usan. Cómo se determina la empresa en `hotel_reviews` no se puede comprobar desde este repositorio. TODO(verify): confirmarlo en los workflows de `hotel_reviews`.

### Recursos externos

* Tabler CSS (`@tabler/core@1.7.5`, jsdelivr) se importa con `@import` en `src/styles.css`. Clases como `avatar` y el encabezado de `ui-chat` dependen de esta hoja. No subir Tabler a 1.8.0 o posterior: agrega `.grid-cols-*` con `!important`, que anula `md:grid-cols-*` y `lg:grid-cols-*` de Tailwind.
* En `src/index.html`: Google Fonts (Inter) y Google tag (gtag).
* **Íconos:** están en `public/images/icons.svg` (trazos de Lucide); un ícono nuevo se agrega ahí como `<symbol>` y se usa con `<svg class="site-icon"><use href="images/icons.svg#nombre" /></svg>`. El de WhatsApp es un SVG en la plantilla. **No importar `@lucide/angular`:** su paquete trae todos los íconos en un solo archivo de 12 MB y sube la memoria del build de 1.7 GB a 5.4 GB; el servidor, que compila el sitio, se quedó sin memoria el 2026-12-24.
* **Títulos:** se muestran en Georgia. Tabler define `.font-serif` con `!important`, así que Merriweather nunca se veía y ya no se descarga.
* La versión de Tabler está fija: cambia solo con un commit. Sin hash de integridad (SRI).

### Current Tailwind build setup

The production build uses Tailwind CSS v4 through `@tailwindcss/postcss`, configured in
`.postcssrc.json`. `src/styles.css` loads Tailwind with `source(none)`, points to the
existing `tailwind.config.js`, and explicitly includes this project and `ui-chat` as
sources. A small compatibility layer preserves Tailwind v3's default border color and
`shadow-sm`; the existing eco/tierra tokens in `tailwind.config.js` are unchanged.

Run the production build from the workspace root:

```bash
npx ng build hotel-website --configuration production
```

The site is served through the Plesk Git deploy action.

A merge to `main` publishes the site without further steps: a server timer checks `main` every
5 minutes, backs up the published files, runs the Plesk action and restores the backup if the site
is left incomplete. The action empties the site before building, so it can be offline for about a
minute. See [`docs/ops/panel_autodeploy/`](../../../docs/ops/panel_autodeploy/README.md) to read the
log, pause it or roll back.

The build runs on the server, which has 3.8 GB of RAM shared with n8n and the database. Before adding
a dependency, compare the peak memory of the production build: on 2026-12-24 a 5.4 GB build exhausted
the server and took every site down.

#### Tailwind v4 deployment troubleshooting

If a build fails, check the deploy log first. A Tailwind/PostCSS error indicates an
incorrect change to `.postcssrc.json` or `src/styles.css`; compare those files with the
Tailwind v4 setup above.

---

## 🛠️ Configuración y Desarrollo

Para trabajar en este proyecto específico dentro del monorepo, sigue estos pasos:

### 1. Requisitos Previos

Asegúrate de haber compilado las librerías compartidas del monorepo:

```bash
ng build ui-chat

```

Los archivos `src/environments/environment.ts` y `src/environments/environment.prod.ts` no están en el repositorio (`.gitignore` los excluye). Deben crearse localmente con las claves `apiUrl_public`, `apiUrl_crud` y `apiUrl_ai`, que usan `app.ts` y `app.config.ts`. Ambos archivos se importan en cualquier configuración porque `angular.json` no define `fileReplacements`, así que los dos son necesarios para compilar. TODO(verify): valores de cada entorno; no documentar valores reales.

Según `tsconfig.json`, `ui-chat` se resuelve a su código fuente, así que el paso anterior puede no ser necesario. TODO(verify).

### 2. Servidor de Desarrollo

Ejecuta el proyecto localmente:

```bash
ng serve hotel-website

```

### 3. Build de Producción

Genera los archivos optimizados para despliegue:

```bash
ng build hotel-website --configuration=production

```

### 4. Pruebas

```bash
ng test hotel-website

```

`src/app/app.spec.ts` todavía espera el texto de la plantilla de ejemplo (`Hello, hotel-website`), que no existe en `app.html`. Además, el spec solo provee `App`, pero el componente inyecta `HttpClient` y `ui-chat` necesita `CHAT_CONFIG_TOKEN`. TODO(verify): no se ejecutó en esta revisión; con el código actual se espera que fallen las pruebas.

### 5. Rendimiento

* **Objetivo:** el `CLAUDE.md` del proyecto fija un presupuesto de carga de menos de 1.2 s (Core Web Vitals). Medición local del 2026-12-25 (Lighthouse, móvil, 4G lento y CPU 4x con `--throttling-method=devtools`, mediana de 3, sin Google Analytics): LCP de 4.3 s antes y 0.9 s después de los cambios de esa fecha. Sitio publicado, PageSpeed Insights móvil del 2026-12-24: LCP 0.8 s, rendimiento 96 y CLS 0.113 (lo recomendado es 0.1 o menos). Todavía no hay datos de usuarios reales (CrUX).
* **Presupuesto de build (`angular.json`):** bundle inicial con aviso a 500 kB y error a 1 MB; estilos de componente con aviso a 4 kB y error a 8 kB. Son límites de tamaño, no de tiempo.
* **Tailwind:** solo genera utilidades de los `@source` declarados (`src/` y `ui-chat/src`).
* **HTML prerenderizado:** el build escribe la página completa en `index.html` (`outputMode: static`), así el título se ve sin esperar a JavaScript. No hay servidor Node en producción. El código que corre al iniciar no debe usar `window` ni llamar a las APIs durante el build.
* **Chat:** `lib-ai-chat` se carga con `@defer (on idle)`, después del contenido.
* **Fotos:** la portada y el mural usan versiones WebP reducidas (`public/images/hero-*.webp`, `mural-*.webp`); los JPG originales se conservan como fuente. Si cambia una foto, hay que regenerar sus versiones.
* **AOT:** `angular.json` no fuerza AOT de forma explícita. TODO(verify): confirmar en el build de producción.

---

## 📋 Roadmap del Proyecto

* [ ] **A/B Testing:** Implementación de diferentes variantes del Hero-Section para medir conversión.
* [ ] **Reactivate Online Booking:** Retirar el kill switch y cambiar `bookingEnabled` a `true` solo después de validar disponibilidad, creación de pre-reservas y manejo de errores de punta a punta.
* [ ] **Direct Payment Integration:** Conexión con pasarelas de pago vía n8n.
* [ ] **Multi-language Support:** Soporte para i18n (Inglés/Español).

---

## 📦 Authors

**Francisco Jesus Pérez Pimienta**
*Senior Systems Architect & Project Lead*
Hosting3M Automation Suite

```
---
*Built with the assistance of AI-powered development tools.*

```