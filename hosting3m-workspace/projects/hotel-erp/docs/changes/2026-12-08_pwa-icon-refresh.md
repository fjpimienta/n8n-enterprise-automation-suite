# Change record: PWA icon and install metadata refresh (dashboard)

Date: 2026-12-08. Frontend static files only; not applied anywhere by the assistant (no commit, push, deploy or production access).

## 1. Goal and context

The installed app showed a blurry icon with black corners and a white splash. Causes found in Gate 1: the icons were upscaled from a 95 px logo, they had transparent corners (so the OS mask filled them with black), `any maskable` was combined in one entry, iOS had no opaque 180 px icon, and the manifest colours were the Tabler blue and white.

## 2. What changed

- `tools/pwa-icons/` (new): `src/icon.svg`, `src/icon-monochrome.svg`, `generate.mjs`, its own `package.json` and `package-lock.json` (`@resvg/resvg-js` 2.6.2), `README.md`. Standalone: not part of the workspace install, so the dashboard `package.json` and lockfile are unchanged.
- `public/assets/images/` (new, versioned names): `icon-v2-192x192.png`, `icon-v2-512x512.png`, `icon-v2-maskable-512x512.png`, `apple-touch-icon-v2-180x180.png`, `icon-v2-monochrome-512x512.png`, `favicon-v2.ico` (16, 32, 48 px). Everything lives in `assets/images/` because the `demo` build ignores that folder.
- `public/manifest.webmanifest`: `id` `/dashboard`, name "AdminHotel ERP", short_name "Hotel ERP", neutral description, `lang` `es-MX`, `categories`, `theme_color` and `background_color` `#0B3D2E`, separate `any`, `maskable` and `monochrome` icons, shortcuts "Reservaciones" (`/dashboard/reservas`) and "Mantenimiento" (`/dashboard/mantenimiento`). `start_url`, `scope`, `display` and `orientation` are unchanged.
- `src/index.html`: `theme-color` `#0B3D2E`, one `apple-touch-icon` (180 px) in place of four tags, `lang="es"`, favicon link to `favicon-v2.ico`.
- `public/sw.js`: `CACHE_NAME` `hotel-pwa-v3`; precache list now names the six new files (all verified to exist).
- `CHANGELOG.md` (changed), `docs/deploy/production-next.md` (clarifying note under the configuration table), this record.

Left untouched on purpose: `public-demo/`, `index.demo.html`, `brand.demo.ts`, `angular.json`, `package.json` and lockfile of the dashboard and the workspace, the old `icon-192x192.png`, `icon-512x512.png` and `logo_hotel_san_jose.png` (still used by the brand and by clients that hold the old manifest; they are no longer referenced by the manifest or `index.html`), `src/favicon.ico` (still served at `/favicon.ico` by `angular.json`; browsers use the `<link rel="icon">` instead). DB changes: none. Workflows, MCP tools, gateways, environment files: none.

## 3. Decisions (owner)

Concept C (room key with a chat bubble and a spark), amber `#F5B83D` on `#0B3D2E`; one icon and name for `production` and `production-next`; manifest `id` equal to the current `start_url` so Android keeps the same app identity; only the two shortcuts above; the generator must not touch the dashboard dependencies (the hosting panel runs `npm install` on every deploy).

## 4. How to test

- Generator: `cd hosting3m-workspace/tools/pwa-icons && npm ci && npm run check` (renders in memory, compares with the committed files).
- Manifest: valid JSON; every referenced icon exists; DevTools, Application, Manifest shows no warnings (Lighthouse was not available).
- Builds: `production-next`, `production` and `demo` compile with no budget warning. The demo output contains none of the new files (hash comparison) and `package-demo.sh` plus the leak check pass.
- On a phone: install, check the icon, the splash colour and the two shortcuts (long press).

## 5. Rollback

Revert the commit. Clients that already cached `hotel-pwa-v3` get the old `sw.js` back and `activate` deletes the unknown cache. An installed Android app may keep the new icon until it updates or is reinstalled.

## 6. Notes

- An installed Android app (WebAPK) may keep the old icon until Chrome updates it or the app is reinstalled. Not verified on a device.
- Merging to `main` deploys `production` and `production-next` sites together (hosting panel, automatic mode).
- Opaque icons are 8-bit RGB (no alpha channel); only the monochrome icon has alpha.
