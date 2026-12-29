# Changelog - Hotel Website

Entries are grouped by the date they reached production; the site has no version numbers. Older entries keep the text of the day they were
written. Background and decisions: [`docs/changes/`](docs/README.md#históricos).

## [Unreleased]

### Fixed

* Development builds (`ng serve`, `--configuration development`) always use the new `environment.local.ts`, which points at this machine.
  They used to read the production addresses from `environment.ts` and `environment.prod.ts` (#1042). The production build does not change.

### Documentation

* New documentation index (`docs/README.md`), business and content rules with the pending decisions (`docs/REGLAS-DE-NEGOCIO.md`) and the record of
  December 26 and 27. `CLAUDE.md` asks to read the index first. This changelog is grouped by release date.

## [2026-12-27]

> Releases #1671 (minimalist design) and #1679 (mural design, the current one).

### Changed

* New design around the lobby mural, chosen by the owner on 2026-12-27 after seeing the minimalist version live, which it replaces. The
  arrival time changes the light of the mural and the check-in note, and the page suggests the cheapest room for the party. The booking
  flow, its messages and `bookingEnabled` stay the same.
* Facts from the owner (2026-12-27): rates include taxes and do not change, invoices at no extra cost, covered parking with limited spaces, arrivals 24 hours, check-in at
  3 pm, check-out at 11 am, 1.5 km from the highway, and the Google Maps link.
* "Sencilla" is shown as "Matrimonial". The search shows only the rooms where the party fits, with the extra people in the price.
* Removed: Tabler, Google Fonts, `tailwind.config.js`, the phone menu, the floating WhatsApp button and the number of rooms of each type.
  Young Serif and Nunito Sans are served from the site.

## [2026-12-26]

> Releases #1617, #1621 and #1625. The hotel notice by e-mail (#1638) was released in #1651.

### Added

* Online booking is on (`bookingEnabled`), approved by the owner on 2026-12-26: dates, free rooms, total of the whole stay and a request
  number. WhatsApp and the phone stay next to the form. `availabilityPaused` is gone: `bookingEnabled` is the only switch.
  Needs `RUNBOOK_web-booking-total.md` applied in n8n first.
* Rooms are real buttons, all visible without an inner scroll, and every field has its label.

### Fixed

* Booking form: a rejected request shows the reason the server gives instead of always blaming the e-mail,
  and a stored booking whose e-mail failed shows its number and cannot be sent twice.
* Availability search: an empty or failed response shows an error, "no rooms" has its own message, and
  dates are checked before calling n8n, with "today" taken in Mexico City time.
* The confirmation no longer says the room is blocked: a request without payment does not hold it.

## [2026-12-24] and earlier

> Pull requests: [record of December 24](docs/changes/2026-12-24_mejoras-del-sitio.md). Online booking was disabled at that time.

### Fixed

* The booking form shows success only on an explicit success response from the booking engine; anything else shows the
  error message (#1061).
* Only approved reviews are shown (#940).
* Texts no longer promise online availability while the search is disabled: the booking section points to WhatsApp and
  the room cards show how many rooms of each type the hotel has instead of "Disp.". Review them when booking is enabled.
* The "Arte Local" label on the mural photo is no longer a link: it pointed to `#galeria`, which does not exist.
* The heading "Comodidad y Cultura en un Solo Lugar" is white again: it was rendered almost black on dark green.

### Accessibility

* The mobile menu button has a name and announces whether the menu is open, the page has a main landmark and a skip
  link, headings follow their order, and the looping animations stop when the visitor asks for reduced motion.
* Text on the terracotta (`tierra-500`) blocks is dark green (`eco-900`, 6.6:1) instead of white (2.3:1), and the
  "Tarifa base" labels are darker. Do not put white text on `tierra-500`.

### SEO

* The page has a meta description and a canonical URL. The description states the base rate ($500 MXN) and the number of
  rooms (18): update it in `src/index.html` when either changes.
* The share image points to `images/og-fachada-1200x630.jpg`, a 184 KB crop of the façade photo; the previous URL named a
  file that is not in the repository. The page itself does not download it.

### Changed

* Guest reviews are behind a switch, `reviewsEnabled` in `app.ts`, currently `false`: the site neither loads nor sends
  reviews and hides the section and the modal (#941).
* A WhatsApp button and a phone link replace the date form, which only led to the maintenance notice. The form is behind
  `bookingEnabled` in `app.ts`, currently `false`; `availabilityPaused` keeps `searchAvailability()` from calling n8n.

* The chat is hidden behind `chatEnabled` in `app.ts`, currently `false`: it could not send messages from this site and it
  will be replaced. WhatsApp and the phone link stay.

### Performance

* The page is prerendered at build time, the hero and mural photos are served as resized WebP files, icons come from
  a local SVG sprite, and Font Awesome, Tabler Icons, Merriweather (never visible) and the Lucide CDN script are no
  longer downloaded. The chat widget loads after the main content.
* `@lucide/angular` is not used: compiling it raised the build to 5.4 GB of memory and exhausted the server on 2026-12-24.

### Documentation

* `README.md` and `ARCHITECTURE.md` are rewritten in Spanish to match the code, and `docs/OPERACION.md` is a new
  operations guide: publishing, verification, rollback, content changes and common failures.
* `docs/changes/2026-12-24_mejoras-del-sitio.md` records the improvements and the incident of that day.

### Security

* The booking success screen no longer shows bank account details. It tells the guest that the payment
  instructions are sent together with the booking confirmation e-mail. No tests, structured data or
  routes depended on the removed block.

### Build and deployment

* The production build now uses Tailwind CSS v4 through `@tailwindcss/postcss` and
  `.postcssrc.json`. `src/styles.css` explicitly configures Tailwind sources and retains
  the v3 default border color and `shadow-sm`; the eco/tierra tokens in
  `tailwind.config.js` are unchanged.
* Build from the workspace root with
  `npx ng build hotel-website --configuration production`.
* The site is served through the Plesk Git deploy action.

## [1.0.0] - 2026-03-02

### 🚀 Lanzamiento Inicial (Initial Release)

Establecimiento de la presencia web pública del hotel como una **Angular SPA** integrada en el Monorepo, diseñada para la conversión y atención automatizada.

#### 🏗️ Arquitectura & Core

* **Migración a Angular SPA:** Transición completa desde HTML/JS "vanilla" a un proyecto Angular nativo en `projects/hotel-website`, permitiendo la reutilización de lógica de negocio y componentes del monorepo.
* **Tailwind CSS Native Engine:** Implementación de **Tailwind v3** con compilación *Just-in-Time* (JIT). Configuración de `tailwind.config.js` para realizar *tree-shaking* sobre los componentes compartidos, optimizando los Core Web Vitals (LCP/FID).
* **Integración de Librerías Compartidas:** Inyección exitosa de la librería corporativa `@hosting3m/ui-chat`, habilitando el **AI Concierge** en la landing page sin duplicidad de código.

#### 🎨 UI/UX (Eco-Boutique Design)

* **Custom Design System:** Definición de tokens de diseño biófilos con paletas personalizadas (`eco` y `tierra`) y tipografía dual (Inter para legibilidad / Merriweather para elegancia).
* **Glassmorphism Experience:** Implementación de capas visuales con desenfoque de fondo (*backdrop-filter*) en navegación y modales para una estética moderna y fluida.
* **Componentes Reactivos:** Desarrollo de Hero-Sections inmersivos y galerías optimizadas con *lazy loading* nativo.

#### 🔌 Conectividad & Negocio

* **Reactive Lead Capture:** El formulario de reservas ahora utiliza el `HttpClient` de Angular, enviando payloads estructurados directamente a los **Webhooks de n8n** para iniciar el flujo de ventas.
* **State Management:** Implementación de estados de UI (`isSubmitting`, `success`, `error`) para feedback inmediato al usuario durante la solicitud de reserva.
* **CORS & Security:** Configuración de cabeceras de seguridad para la comunicación con el orquestador backend.

#### 📈 Optimización (Performance)

* **Bundle Optimization:** Reducción del peso final del sitio mediante la eliminación del CDN de Tailwind y el uso de compilación AOT (Ahead-of-Time).
* **SEO Ready:** Estructuración de etiquetas meta dinámicas y semántica HTML5 para mejorar el indexado en motores de búsqueda.

## 📦 Authors

**Francisco Jesus Pérez Pimienta**
*Senior Systems Architect & Project Lead*
Hosting3M Automation Suite

```
---
*Built with the assistance of AI-powered development tools.*

```