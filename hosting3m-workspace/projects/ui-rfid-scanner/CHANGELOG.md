# Changelog

All notable changes to the `ui-rfid-scanner` library will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]
First version, `package.json` `0.0.1`. Added on 2026-12-09 and 2026-12-10; not released under its own version number yet.

### ✨ Added
- Web Serial reader for the V8-BT2 FDX-B ear-tag reader (CP2102 USB bridge, 9600 8N1): `RfidScannerService`,
  `RfidInputDirective` (`libRfidInput`), `rfidIso15Validator` and pure frame helpers. It emits validated 15-digit strings and
  has no tenant or backend logic.
- Bluetooth Classic (SPP) as a second way to connect (`connectBluetooth()`).
- Manual disconnect that is remembered per browser profile (`localStorage` flag), with a button in `ui-chat`.
- Wired into agro-erp: the chat input and the `electronic_rfid` fields.

### 🐛 Fixed
- In the Bluetooth flow, a port is rejected only when `getInfo()` positively identifies it as USB.
- One CR+LF is written after opening a Bluetooth reader, and a CR+LF nudge (up to 3 tries) when a frame arrives incomplete.
  Nothing is ever written to a USB port. Parser buffering tests cover split, CR-only and back-to-back frames.

See the [README](README.md) for field findings and limits.
