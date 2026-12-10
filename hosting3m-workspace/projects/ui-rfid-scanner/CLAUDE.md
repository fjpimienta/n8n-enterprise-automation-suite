# ui-rfid-scanner

Shared library for the V8-BT2 ear-tag reader (Web Serial). Read [`README.md`](README.md) and
[`../agro-erp/docs/rfid-feasibility.md`](../agro-erp/docs/rfid-feasibility.md).

- Code, comments and identifiers in English. Standalone + Signals only; no NgModules.
- **No tenant, company or backend logic in this library.** It emits validated 15-digit strings; the
  host app decides what to do with them and the backend scopes by `id_company` from the session.
- Validation is exactly 15 digits (`isValidIso15`). Do not treat the `900` prefix as a country.
- Tests use `FakeSerial`/`FakePort` (`src/lib/testing`); never require a real device.
- Build: `ng build ui-rfid-scanner` from `hosting3m-workspace/` before building an app that
  consumes it through `dist` (apps resolve it from source through `tsconfig` paths).
