# Tabler 1.0.0-beta20 (vendored)

`tabler-1.0.0-beta20.min.css` is `dist/css/tabler.min.css` from the npm package
`@tabler/core@1.0.0-beta20`, unchanged (MIT, see `LICENSE`). Agro ERP used to load this exact file
from jsDelivr; it is bundled now so the app does not depend on a CDN and works offline from the
first visit.

It is vendored instead of installed because `@tabler/core@1.0.0-beta20` declares a peer of
`apexcharts@^3`, which conflicts with the workspace's `apexcharts@8`. The workspace already
depends on `@tabler/core@1.8.2`; moving Agro ERP to it is a separate change that needs a visual
review of every screen.

SHA-256: `952de72b130c6622884491bb5205289ce1d8baf1e05b979c9048ef1cc6316fd4`
Source: https://registry.npmjs.org/@tabler/core/-/core-1.0.0-beta20.tgz
