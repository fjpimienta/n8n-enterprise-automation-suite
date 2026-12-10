# ui-rfid-scanner

Reads the V8-BT2 FDX-B (ISO 11784, 15-digit) ear-tag reader in the browser through the Web Serial
API: no xdotool, no external process. The reader's USB cable is a Silicon Labs CP2102 bridge
(`10c4:ea60`, 9600 baud, 8N1).

The library is **domain-agnostic**. It emits validated 15-digit strings and knows nothing about
companies, animals or tenants. Isolation by `id_company` is the job of the host app and the backend
(see [`docs/rfid-feasibility.md`](../agro-erp/docs/rfid-feasibility.md)).

## Public API

| Export | Purpose |
|---|---|
| `RfidScannerService` | `status`, `error`, `isSupported`, `isConnected`, `transport` (`'usb' \| 'bluetooth' \| null`) signals; `scan$`; `connect()` (USB), `connectBluetooth()` (SPP), `autoConnect()`, `disconnect()` (manual: remembers the choice), `manuallyDisconnected`, `diagnostic` |
| `RfidInputDirective` (`libRfidInput`) | Fills a focused `<input>`/`<textarea>`; `libRfidInputMode="replace" \| "insert"` |
| `rfidIso15Validator` | Reactive-forms validator: empty or exactly 15 digits (`{ rfidIso15: true }`) |
| `parseFdxbFrame`, `decodeFdxbHexToIso15`, `isValidIso15` | Pure frame helpers |
| `RFID_BLUETOOTH_WAKE_BYTES`, `RFID_MANUAL_DISCONNECT_KEY` | The only bytes ever written (CR+LF, Bluetooth only) and the localStorage key of the manual-disconnect flag |
| `RFID_SERIAL` | Injection token for `navigator.serial` (override it in tests) |

Frames: `UFDXB 900 255004141903*42FB\r` (USB) and the legacy `UFDXB 8001E13B5F6E694F` both resolve to
`900255004141903`. Validation is exactly 15 digits: country `900` is a shared manufacturer code, so
it is **not** treated as a country. The `*42FB` checksum is not verified (undocumented).

## Usage

```ts
const rfid = inject(RfidScannerService);
void rfid.autoConnect();      // reuse a port the user already granted (no gesture needed)
// in a click handler (first connection needs a user gesture):
void rfid.connect();            // USB cable
void rfid.connectBluetooth();   // Bluetooth Classic (SPP), also needs a click
```

Bluetooth uses Web Serial over RFCOMM (`requestPort({ allowedBluetoothServiceClassIds: [SPP_UUID],
filters: [{ bluetoothServiceClassId: SPP_UUID }] })`) with the same parser and the same open settings
(9600 8N1; the spec requires `baudRate` and does not say whether RFCOMM ignores it). A browser that
does not support it ends in the `bluetooth-unsupported` error. A port is rejected (and `forget()`-ed) only
when `getInfo()` positively shows USB ids (`usbVendorId` or `usbProductId` defined) without the SPP class; an
empty or Bluetooth-less `getInfo()` answer is opened normally, because Chrome's docs do not say which fields it
fills for a Bluetooth port. Errors carry the last `getInfo()` result in `error().portInfo`, and a failed open
logs it once with `console.debug`, so a field test shows what Chrome returned. See
[`docs/rfid-feasibility.md`](../agro-erp/docs/rfid-feasibility.md) for sources and what is unverified.

```html
<input libRfidInput formControlName="electronic_rfid" />
```

States: `unsupported` · `disconnected` · `connecting` · `connected` · `error`. `error()` carries a
`code`: `unsupported`, `permission-denied`, `no-port-selected`, `port-busy`, `device-unplugged`,
`bluetooth-unsupported`, `read-failed`, `unknown`.

## Notes

- Chrome/Edge only (desktop). Chrome for Android needs Android 17 plus a phone that exposes wired
  serial ports; CP2102 on Android is **unverified** (see the feasibility study).
- Needs a secure context (HTTPS or `localhost`).
- **The legacy xdotool reader and this library must not run at the same time**: only one process can own the serial
  port. Stop the xdotool autostart script first.
- The service only emits; nothing is sent to a backend from this library.

## Field findings (V8-BT2 over Bluetooth SPP, Chrome 158 on Android 15)

- **First scan after connecting:** only `U` arrives; the rest of the frame (`FDXB    900 255004141903*42FB`)
  is delivered after the host writes something. A serial terminal sending CR+LF with an empty input was
  enough. So, after a **Bluetooth** port opens (a request or the `autoConnect()` / `connect`-event path), the
  service writes exactly one CR+LF (`RFID_BLUETOOTH_WAKE_BYTES`, `0x0D 0x0A`) through `port.writable` and
  releases the writer lock right away. Nothing else is ever sent (the reader's command protocol is unknown)
  and **nothing is ever written to a USB port**. It is best effort: a failed write or a missing `writable`
  never fails the connection; it is recorded in `diagnostic()` (`wakeWriteFailure` plus `portInfo`) and
  logged once with `console.debug`.
- **Frame terminator:** the reader ends each frame with CR only (no LF), so frames can arrive back to back.
  The buffer splits on CR/LF and, inside a line, before each `UFDXB`, so two frames with no separator at
  all are read as two. Tests cover a split at every byte, CR-only, back to back, extra spaces after the
  prefix, leading garbage and a duplicate inside the 1.5 s debounce window.
- **Reconnect:** after a force-stop and reopen, the ERP reconnected the Bluetooth reader through
  `getPorts()` without a gesture.

## Manual disconnect

`disconnect()` cancels the reader, closes the port, releases the locks and ends in `disconnected` with **no
error**. Because the chat kept the port open and blocked other apps, it also stores a flag in
`localStorage` (`ui-rfid-scanner.manual-disconnect` = `1`; no tenant, user or scan data) so `autoConnect()`
(including the serial `connect` event) stays idle after a reload. Pressing either connect button clears it.
Limits: it is per browser profile and origin (not synced between devices); if storage is blocked the choice
lasts only for the current page load (every access is in try/catch); a destroyed service does **not** set
it; clearing site data resets it; a request that the user then cancels still clears it.
