# PWA icon generator (dashboard)

Generates the dashboard's installable-app icons from two SVG sources. **Standalone**: it has its own `package.json` and lockfile and is not part of the workspace install, so the hosting panel's `npm install` never sees it.

## Sources

- `src/icon.svg`: room key with a chat bubble and a spark, on `#0B3D2E` (accent `#F5B83D`). Full-bleed background; the mark stays inside the 80 % maskable safe zone (radius 205 px around the centre; measured 187 px).
- `src/icon-monochrome.svg`: the same silhouette, one colour, transparent background, real cut-outs (Android themed icons).

## Run

```sh
cd hosting3m-workspace/tools/pwa-icons
npm ci
npm run generate   # writes the files below
npm run check      # renders in memory and fails if a committed file differs
```

Output goes to `projects/hotel-erp/public/assets/images/` (the `demo` build ignores that folder: nothing generated here may be written anywhere else under `public/`):

| File | Size | Notes |
|---|---|---|
| `icon-v2-192x192.png`, `icon-v2-512x512.png` | 192, 512 | purpose `any`; 8-bit RGB, no alpha channel |
| `icon-v2-maskable-512x512.png` | 512 | purpose `maskable`; full-bleed, RGB |
| `apple-touch-icon-v2-180x180.png` | 180 | iOS; RGB, opaque |
| `icon-v2-monochrome-512x512.png` | 512 | purpose `monochrome`; RGBA, one colour |
| `favicon-v2.ico` | 16, 32, 48 | PNG images inside an ICO |

The generator refuses to write an opaque icon that has any non-opaque pixel. The PNGs are committed; CI does not run the generator. Output is deterministic (renderer pinned by the lockfile, fixed zlib level, no timestamps).

## Rules

- The names carry `-v2` on purpose: `public/sw.js` serves PNGs cache-first, so a changed icon needs a new name (or a new `CACHE_NAME`).
- Never copy the real hotel's brand artwork here, and never write the icons into `public-demo/`: the demo keeps its own neutral icon.
- After a change, update the precache list in `public/sw.js` and the icon entries in `public/manifest.webmanifest`.
