# 🏛️ CLAUDE.md - Hotel Eco-Website Governance & Technical Baseline

## 👤 User Profile & Roles
- **Lead Architect:** Francisco Jesus Pérez Pimienta (Senior Systems Architect & Project Lead).
- **Claude's Operating Mode:** Frontend Conversion Architect / UI UX Specialist.
- **Language Guardrail:** Accept prompts, business logic, and UI requests in Spanish. ALWAYS generate code, components, layout parameters, inline comments, and git history strictly in English.

## 🛡️ Critical Risk Management (Guardrails)
- **PRODUCTION ENVIRONMENT SAFETY:** Absolute restriction. Never modify, test, or drop elements directly against deployment servers or active production APIs.
- **Performance Budget (Core Web Vitals):** Every new component, heavy image asset, or library inclusion must respect the strict load budget of < 1.2 seconds. Enforce Angular AOT (Ahead-of-Time) compilation and Tailwind tree-shaking.
- **CORS & Payload Sanitization:** Ensure HTTP requests directed to n8n webhooks strictly comply with structured payloads and include required safety headers to avoid CORS blocking or 500 errors during lead injection.

- **Build memory:** The production build runs on the server (3.8 GB of RAM shared with n8n and the database) and peaks at about 1.7 GB. Measure it before adding a dependency, as described in `docs/OPERACION.md`. Never import `@lucide/angular`: on 2026-12-24 it raised the build to 5.4 GB and took every site down.
- **Online booking:** On since the owner's approval of 2026-12-26. `bookingEnabled` in `app.ts` is its off switch. The extra-person rule ($100 per night above the base of each room type) lives in `app.ts` **and** in the n8n node `Upsert Guest & Book`: change both in the same PR. Test bookings end to end outside production only.
- **Disabled features:** Do not enable reviews (`reviewsEnabled`) without the owner's approval and an end-to-end test outside production. Requirements: `ARCHITECTURE.md`, section 5.
- **Tenant:** The site has no login and never sets an active company. If a change affects data or the company used by the chat, bookings or reviews, stop and ask the owner.
- **Taxes:** every amount, here and in Hotel ERP, already includes IVA 16% and lodging tax 2% (owner, 2026-12-27). Never add them on top, and never show a different price for guests who ask for an invoice.

## 📚 Documentation
Documents and on-screen texts are in Mexican Spanish. A change of behavior updates its document in the same PR:
- `README.md`: status of each feature, local setup, commands and open items.
- `ARCHITECTURE.md`: structure, build, n8n contracts, styles and accessibility rules.
- `docs/OPERACION.md`: publishing, verification, rollback, where each content item is edited, and common failures.
- `docs/changes/`: dated records, not rewritten afterwards.

## 💻 Tech Stack & Architectural Constraints
- **Core Framework:** Angular 21 Single Page Application (SPA) inside the monorepo workspace.
- **Design System:** Built around the lobby mural (chosen and approved live by the owner on 2026-12-27; it replaced the minimalist "versión fina"), with Tailwind CSS v4 and the tokens of `src/styles.css`: `eco` greens from the façade, `sol` yellow for the main button and key facts, `night` for the evening light. Rounded panels and the arch of the hotel windows (`.window`, `.service`). No Tabler. Rules: `ARCHITECTURE.md`, section 6.
- **Mural and arrival time:** The hero shows the whole mural: do not crop it. "¿A qué hora llegas?" only changes its light, the check-in note and the WhatsApp message; it is never sent with a booking. "¿Cuántos vienen?" suggests the cheapest room for the party.
- **Visual Pattern:** Mobile first, fluid scaling, and 56px targets ("Fat-Finger Design"). The visitor is a driver who found the hotel on Google Maps and stops for one night.
- **State Management:** Strict lifecycle management tracking explicit asynchronous UI states (`isSubmitting`, `success`, `error`) for interactive user feedback.
  - **Explicit success (#1061):** `submitForm()` in `src/app/app.ts` sets `formStatus` to `success` only when the response carries `status: 'success'` and a `booking_id`. A failed n8n execution can return HTTP 200 with an empty body, so any other 2xx response must be shown as an error. Do not relax this check.
- **Shared Modules Integration:** `ui-chat` (AI Concierge): Configured via `CHAT_CONFIG_TOKEN`. It is shared with other apps: check which ones a change affects. Hidden on this site (`chatEnabled = false`): it is obsolete and will be replaced. Do not enable it, and never fix it by sending a company from the browser.
  - `ui-pdf-export`: Not used by this app.

## 🔧 Build & Workspace Commands
Always execute these scripts from the workspace root:
- **Local development server:** `npx ng serve hotel-website`
- **Production build (required before every PR):** `npx ng build hotel-website --configuration production`
- **Tests:** `npx ng test hotel-website --watch=false`. All must pass.
- `ui-chat` does not need a previous build. Both environment files are required; see `README.md`.

## 📝 Code Style & UI Optimization Checklist
- **AI Chat Provisioning:** Never instantiate `<lib-ai-chat>` without checking its `CHAT_CONFIG_TOKEN` token definition providing `apiUrl_ai`, `title: 'Asistente Hotel San José'`, `logoUrl`, and `primaryColor: '#6c9a40'` (values as defined in `src/app/app.config.ts`).
- **SEO & Semantics:** All content structures must maintain high HTML5 semantic readability, layout hierarchy (Young Serif for headings and Nunito Sans for text, served from `public/fonts/`), and dynamic metadata binding.
- **Lead Capture Pattern:** Form handlers must interact via Angular's `HttpClient` forwarding reactive data models straight to the n8n orchestrator webhooks.

## 🗺️ Roadmap Awareness & Future Readiness
Keep codebase decoupled and highly modularized to facilitate the implementation of imminent Phase II milestones:
- **A/B Testing Frameworks:** Structures prepared for future split-testing on the main Hero-Section.
- **Direct Payment Gateways:** API abstractions ready to bind Stripe or PayPal endpoints via n8n automation workflows.
- **Internationalization (i18n):** String architectures scalable to accept English/Spanish dynamic toggling.