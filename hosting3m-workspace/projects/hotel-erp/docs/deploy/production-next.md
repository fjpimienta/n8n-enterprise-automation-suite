# `production-next` build (new UI for the hotel ERP site)

`production-next` is a build configuration of the `hotel-erp` app. It is the `production` build plus **one** compile-time swap: `ui-variant.ts` is replaced by `ui-variant.next.ts`, which serves the new ("next") login, shell, home, housekeeping and maintenance screens. It registers no HTTP interceptor and no synthetic data: every request goes through the same chain and the same gateway as the classic UI.

| | `production` | `production-next` | `demo` |
|---|---|---|---|
| UI | classic | next | next |
| Environment file | the deployment's `environment.ts` | the deployment's `environment.ts` | `environment.demo.ts` (placeholder endpoints) |
| Brand, index, manifest, `sw.js` | production | production (identical files) | demo |
| Mock interceptor | no | **no** | yes |

The row "Brand, index, manifest, `sw.js`" compares the three configurations with each other and stays true after the PWA icon refresh (see [`../changes/2026-12-08_pwa-icon-refresh.md`](../changes/2026-12-08_pwa-icon-refresh.md)): `production` and `production-next` still share the same `public/` files, now with the new icons, name ("AdminHotel ERP") and colours (`#0B3D2E`), and `demo` keeps its own. Records dated before 2026-12-08 that call the manifest or `sw.js` "byte-identical" describe those changes only, not the current files.

## Differences from `production`

- Only the variant swap changes behaviour.
- The `next` styles (`theme-hotel.scss`, scoped under `body.theme-hotel`) and its self-hosted fonts are added, because the `next` screens need them. They are the same files the `demo` build uses.
- Budgets, hashing, optimization and source-map settings are the same as `production`.

## Command for the hosting panel's deployment action

Same pattern as today, one flag different. The Angular project was renamed from `dashboard` to `hotel-erp` (2026-12): a
deployment action that still says `dashboard` fails after the rename reaches `main`.

```sh
npm run build -- hotel-erp --configuration production-next
```

The deployment keeps writing its own `environment.ts` (endpoints and `paymentInstructions`) before the build, as described in [`environment.md`](environment.md). Placeholders only in this repository.

## Rollback

Change the command in the deployment action back to `npm run build -- hotel-erp --configuration production` and deploy again. The `production` build is not modified by this configuration. Browsers that keep an installed copy (PWA) pick up the previous build on their next load.

## Other sites

The site that serves the classic UI keeps the `production` command and is unaffected. Only the site whose deployment action uses `production-next` serves the new UI.

## Checks before announcing

1. The build prints no budget error.
2. The output contains no mock or demo marker (`demo-mock`, `demo-store`, `demo.invalid`).
3. Sign in with a test-tenant account (ADMIN and non-ADMIN): login, company selection if asked, panel, housekeeping, maintenance, expense button.
4. Open a reservation PDF and check the payment block.
