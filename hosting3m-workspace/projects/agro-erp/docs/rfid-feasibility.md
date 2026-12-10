# RFID ear-tag reader (V8-BT2, USB) — feasibility, Phase 0

Status: **Phase 0 draft, 2026-12-09. No application code has been written.**
Scope: scan FDX-B / ISO 11784 tags (15 digits) with a V8-BT2 reader over USB, deliver the
number to the Agro ERP web AI chat and the `electronic_rfid` field, and decide whether the
same flow can work in a mobile PWA and through WhatsApp.

Legend: **[V]** verified (source or repo read in this session) · **[A]** assumption ·
**[T]** needs a physical test.

## 1. Mobile PWA

### 1.1 What the repo already ships (all [V], read from the repo)

| Item | Finding |
|---|---|
| Manifest | `projects/agro-erp/public/manifest.webmanifest`: `display: standalone`, `start_url: /`, 192/512 icons. `dashboard` also has one. |
| Service worker | `agro-erp` only: `ngsw-config.json` and `provideServiceWorker` in `src/app/app.config.ts`. |
| HTTPS | Production API and chat URLs are `https://n8n.hosting3m.com/...`; the chat webhook allows origin `https://agroerp.hosting3m.com`. Web Serial needs a secure context, so production is fine and `http://localhost:4200` is also a secure context. |
| Permissions-Policy | Only `hosting3m-site` sets one (`usb=()`), and that file is for the marketing site. **[A]** The agro-erp host sends none; confirm on the real response headers, because a `serial=()` or `usb=()` header would block the API. |

### 1.2 Web Serial on Chrome for Android

Verified facts:

- **[V]** blink-dev "Intent to Ship: Web Serial API on Android" (24–25 Mar 2026): estimated
  milestone *Shipping on Android 148*, Finch feature `WebSerialWiredDevicesAndroid`, "ship
  enabled for all users". A Chromium engineer states: "The API will be available on Android 17
  this year. All Android devices have that API, but only devices configured to expose wired serial
  ports will return non-empty lists of serial ports." Source:
  https://groups.google.com/a/chromium.org/g/blink-dev/c/HBJ-uYFvkpM
- **[V]** The same thread does **not** say anything about CP210x/CP2102, nor which mechanism
  or OEM configuration exposes the ports.
- **[V]** `developer.chrome.com/docs/capabilities/serial` still describes Android USB support as
  "possible using the WebUSB API and the Serial API polyfill", limited to hardware reachable via WebUSB.
  It lists desktop only for native support. It says nothing about installed PWAs.
  Source: https://developer.chrome.com/docs/capabilities/serial
- **[V]** `getPorts()` returns ports the site has already been granted; `forget()` revokes
  (Chrome 103+); `requestPort()` needs a user gesture. Same page.
- **[V]** Web Serial over Bluetooth RFCOMM also shipped on Android, and WebView is excluded
  (blink-dev "Web serial over Bluetooth on Android"). At the time of the first draft the reader's
  Bluetooth was considered unusable; section 7 now covers it as a second, optional transport. A
  Capacitor app would run in a WebView, which is excluded.

Conflicts and gaps (do not rely on any of these):

- **[V, conflicting]** caniuse/MDN tables disagree on the Chrome-for-Android version (148, 150,
  156 appear across pages) and some still show "not supported". The primary source above wins:
  milestone 148 announced, **but gated on Android 17 + device configuration**.
- **[A]** CP2102 works through the Android-native path. Not documented anywhere I could reach.
  Android's own USB host stack has CP210x drivers only in third-party libraries (for example
  `usb-serial-for-android`), so whether the Android 17 platform serial API enumerates a CP2102 is open.
- **[A]** Permission persistence in an installed (standalone) PWA behaves like the browser tab
  (origin-scoped grant, `getPorts()` after reload). Not stated by any source found.
- **[V, negative]** One forum report (Elektroda, Mar 2026) says Web Serial on Android appeared to
  work only for Bluetooth, not USB. Anecdotal, unverified.

**Consequence:** with today's evidence a phone may well return an empty `getPorts()`/chooser even with
the reader attached. Only a test on a real Android 17 phone, running Chrome 148+, tells us.

### 1.3 Fallback inside a PWA: WebUSB driver

**[A]** WebUSB is shipped on Chrome for Android for years and the CP2102 is a vendor-specific USB
device (class 0xFF), so a small WebUSB driver (enable UART, set baud 9600 8N1 with control transfers, read the bulk-in
endpoint) is feasible and does not depend on Android 17. This is the same mechanism the official
polyfill uses, but the polyfill ships a CDC-ACM driver only, so a CP210x one would be ours to write
and test. Needs `[T]`.

## 2. WhatsApp channel and the web chat

All **[V]**, from `workflows/09-MCP-Agent-Cattle/v6` exports and its README.

### 2.1 Web chat (`v6_ai_chat_cattle`)

- Endpoint: `POST https://n8n.hosting3m.com/webhook/v6/ai/chat-cattle`.
- Auth: `Validar Token` sub-workflow (`v3/SW ValidaToken`) reads the Bearer token.
- Tenant: node `Resolver Empresa Chat` checks the `x-tenant-id` **header** against an active row of
  `user_companies` for the token's e-mail, with active user and active company; otherwise
  `Respond Empresa No Valida`. This is fail-closed and membership based.
- Client side: `core-auth` `tenant.interceptor.ts` sets `X-Tenant-ID` from the active tenant.
- ⚠️ `ui-chat` `AiService` **also** puts `tenant_id` in the JSON body. The workflow decides from the
  header, but the body field exists. See decision D2.

### 2.2 WhatsApp (`v6_WhatsApp_Agent_Cattle`)

- Receiver: `WhatsApp Trigger` node (Meta webhook subscription, kept alive by
  `v6_infra-whatsapp-trigger-resync`). Text arrives in `messages[0].text.body`, sender in
  `messages[0].from`.
- Person mapping: `Get User Role` matches `users.phone` to the **last 10 digits** of the sender
  and joins `user_companies` to build `available_tenants`.
- Tenant mapping: `Resolver Tenant` picks the company: single company, company named in the message,
  or the cached choice in `user_tenant_selection`; ambiguous or shared phone blocks the flow.
- The tool `get_livestock_info` and the write tools already accept `electronic_rfid` as an identifier.

### 2.3 Cleanest way to hand a scanned tag to these flows

1. **Web chat / PWA (recommended):** the PWA puts the 15 digits in the chat input or calls the existing
   endpoint with the user's own session. Tenant stays derived server side from the token plus
   `x-tenant-id` membership check. **No new endpoint, no n8n change.**
2. **WhatsApp:** Meta does not let a website post into a user's WhatsApp conversation. The only
   zero-backend route is a `https://wa.me/<business number>?text=<tag>` link, which opens WhatsApp with
   the text prefilled and the user presses send. The message then goes through the normal phone → user →
   company mapping. Costs one tap per scan; the number would be an environment value, not hard-coded.
   **[A]** A new authenticated endpoint that injects a message into the WhatsApp agent is not
   needed and would duplicate the web chat.

## 3. Options

| | PWA + Web Serial | PWA + WebUSB CP210x driver | Reader in HID (keyboard) mode | Capacitor + native USB plugin |
|---|---|---|---|---|
| Works on phone | Only Android 17 + OEM-exposed serial + CP2102 recognised **[T]** | Chrome Android, no OS dependency **[A]** | If the reader has such a mode **[A, not verified]** | Yes, `usb-serial-for-android` supports CP210x **[A]** |
| Effort | Low (library draft) | Medium: write and test a driver | Lowest: a focused input | High: app, store or APK distribution, signing, CI |
| Risk | High: platform gate | Medium: driver quirks, flaky reconnects | Low if available | Medium: second delivery channel next to the PWA |
| Offline | Page works through the service worker; chat needs network, field tag capture still works | Same | Same | Same, plus native storage |
| Desktop | Works today (Chrome/Edge) | Works (WebUSB) | Works | n/a |

**Recommendation:** ship Web Serial on desktop now (verified path, the Phase 1 scope), design the lib
behind one transport interface, and run the Android checklist below **before** investing in anything else.
If Android returns no port, the next step is the WebUSB CP210x driver (same lib, second transport),
not Capacitor. Capacitor only if WebUSB also fails on the target phones. Ask the vendor whether the
V8-BT2 has a documented HID/keyboard mode; it would remove all of this.

## 4. Existing data check (report only)

- **LOCAL (`hosting3m_db`, read-only transaction, 2026-12-09):** 89 animals in 3 companies, **0** with
  `electronic_rfid`. So no bit-reversed values exist locally.
- **Production: not queried** (no access from this session; production is not touched).
  Run this read-only query there and send me the result; do not modify anything:

```sql
BEGIN READ ONLY;
SELECT tenant_id, count(*) AS with_rfid,
       count(*) FILTER (WHERE electronic_rfid ~ '^[0-9]{15}$') AS fifteen_digits,
       count(*) FILTER (WHERE electronic_rfid !~ '^[0-9]{15}$') AS other_format
FROM cattle_livestock
WHERE coalesce(electronic_rfid, '') <> ''
GROUP BY 1 ORDER BY 1;
-- Suspected wrong decoder: 15 digits whose first 3 digits are not a plausible country code
-- (reference pair: 475252807970817 is the reversed form of 900255004141903).
SELECT id, tenant_id, electronic_rfid FROM cattle_livestock
WHERE electronic_rfid ~ '^[0-9]{15}$'
  AND left(electronic_rfid, 3)::int NOT BETWEEN 900 AND 999 AND left(electronic_rfid, 3) <> '484';
ROLLBACK;
```
  Note: CLAUDE.md (2026-07-29) recorded only 8 of 270 animals with a chip in production.
  The first query also shows current coverage. The first 3 digits of valid tags are not limited to
  900 (900 is a shared code) so a real-country prefix such as 484 (Mexico) is legitimate;
  review hits manually.

## 5. Decisions (answered by the owner, 2026-12-09) and what was built

- **D1 Tarball:** found in `~/Descargas/`; reviewed and adapted (see "Draft review" below).
- **D2 Tenant:** the scan sends **only the tag text**. `ui-chat` keeps its existing request contract
  (`chatInput`, `sessionId`, `tenant_id` from `TenantService`) and the workflow keeps deciding the company from the
  `x-tenant-id` header against the user's membership. Nothing was added to the payload and the legacy body
  `tenant_id` was not touched (a test pins the request keys).
- **D3 Chat behaviour:** the scan fills the draft; it never sends it.
- **D4 Validation:** exactly 15 digits through `rfidIso15Validator` on the three `electronic_rfid` fields of
  `cattle-detail-modal` (create/alta, edit, and the panel form, which also checks it before calling the SP).
- **Scope (no answer given, default applied):** Web Serial on desktop now, behind the `RFID_SERIAL` token. No WebUSB
  transport was written; it is the next step only if the Android test (section 6) finds no port.
- Residual risk: an existing animal whose stored chip is not 15 digits can no longer be saved from the edit form until
  the chip is fixed. Run the production query in section 4 first.
- There is no ESLint config in the workspace, so "lint" means the strict TypeScript/Angular build plus Prettier.

### Draft review (what changed from `ui-rfid-scanner.tar.gz`)

- Frame parser: the decimal frame accepted a 12-digit ID followed by more digits (truncating it); it now rejects it.
  Tests added for the shared `900` prefix, leading zeros and the old bit-reversed result. The `*42FB` checksum is not
  verified (undocumented).
- Service: unplugging the cable surfaced as a generic error; there are now explicit codes
  (`unsupported`, `permission-denied`, `no-port-selected`, `port-busy`, `device-unplugged`, `read-failed`).
  `autoConnect` now ignores other granted serial devices (filters by `10c4:ea60`); it also reacts to the serial
  `disconnect` event; `disconnect()` waits for the port to close; the line buffer is capped; a second `connect()`
  while connecting or connected is ignored; the serial API comes from the `RFID_SERIAL` token so tests use a fake port.
- Directive: it previously overwrote any field; it now skips disabled and read-only inputs, validates the 15 digits
  again, and has an `insert` mode. The selector uses the workspace `lib` prefix (`libRfidInput`).
- `ui-chat` does not import the scanner library: it exposes an optional `CHAT_SCANNER_TOKEN` and the host binds
  `RfidScannerService` to it in `app.config.ts`.

## 6. Physical test checklist (Android phone + real reader)

1. Phone model, Android version (needs 17), Chrome version (needs 148+); OEM that enables wired serial.
2. USB-OTG cable/adapter powers the reader; Chrome chooser lists the CP2102 (`0x10c4:0xea60`).
3. Same in the **installed** PWA (standalone), not only a tab.
4. First scan, then reload and reopen: does `getPorts()` return the port without a prompt?
5. Unplug and replug during use: disconnect event, reconnect without a page reload.
6. Frame arrives whole at 9600 baud; 20 consecutive scans, no loss; 15 digits match the printed tag.
7. Same with WebUSB driver if step 2 fails.
8. Sleep/lock the screen and return; does the stream survive?
9. `wa.me` prefilled message arrives in the WhatsApp agent and resolves the right company.
10. Legacy xdotool reader process not running at the same time.

## 7. Bluetooth Classic (SPP) as a second transport

Added on branch `feat/rfid-bluetooth-spp`. The USB path (CP2102, 9600 8N1) is unchanged. The lib adds
`connectBluetooth()`; the chat shows a second action "Conectar por Bluetooth" next to "Conectar lector".
Both need a click. Requests are:

```ts
navigator.serial.requestPort({
  allowedBluetoothServiceClassIds: ['00001101-0000-1000-8000-00805f9b34fb'], // SPP
  filters: [{ bluetoothServiceClassId: '00001101-0000-1000-8000-00805f9b34fb' }],
});
```

### 7.1 What the sources say (read 2026-12-10)

- **[V] WICG Web Serial spec** (https://wicg.github.io/serial/, source `index.bs`):
  - `SerialPortRequestOptions` has `allowedBluetoothServiceClassIds`; `SerialPortFilter` has
    `bluetoothServiceClassId`; `SerialPortInfo.getInfo()` returns `bluetoothServiceClassId` for a port that
    is a service on a Bluetooth device.
  - A filter with `bluetoothServiceClassId` plus `usbVendorId`/`usbProductId` makes `requestPort()` reject
    with a `TypeError`, so the two requests are separate.
  - The Serial Port Profile UUID `00001101-0000-1000-8000-00805f9b34fb` is the one standard UUID the
    blocklist lets through; other standard 16-bit-derived UUIDs are blocked.
  - `baudRate` is the only required `SerialOptions` member (`open()` rejects with `TypeError` for 0).
  - `getPorts()` returns ports granted by a previous `requestPort()`; `open()` has no gesture check, only
    `requestPort()` needs transient activation. `connect`/`disconnect` events for a wireless port follow
    "active connections to the wireless device (e.g. an open Bluetooth L2CAP channel)".
- **[V] Chrome for Developers** (https://developer.chrome.com/docs/capabilities/serial): says Web Serial
  reaches "removable USB and Bluetooth devices that emulate a serial port", and that for "some USB and
  Bluetooth devices that emulate a serial port" the baud rate "may be safely set to any value as it is
  ignored". It documents only USB filters and does not mention `allowedBluetoothServiceClassIds`,
  RFCOMM, or the Bluetooth `getInfo()` field.
- **[V] caniuse** (https://caniuse.com/web-serial): Chrome for Android listed as supported from 158;
  Android WebView has no row. This conflicts with the 148 milestone in section 1.2 (see "Conflicts").
- **[V] blink-dev** "Web serial over Bluetooth on Android" (cited in section 1.2): shipped on Android,
  WebView excluded. Not re-read in this pass.

**Is the baud rate ignored for RFCOMM? Not confirmed.** The spec requires the value and is silent about
RFCOMM; Chrome's docs only say it is ignored by *some* Bluetooth serial emulations. The lib therefore
passes the same 9600 as for USB. Whether the V8-BT2 cares is unverified.

**Does `getPorts()` return a previously granted Bluetooth port and reconnect without a gesture?** The spec
says `getPorts()` returns ports granted through `requestPort()` and `open()` needs no gesture, and it does
not carve out Bluetooth. **No official page confirms it for Bluetooth specifically**, so it is
unverified. The lib's `autoConnect()` accepts a granted port that is either the CP2102 or has
`bluetoothServiceClassId` = SPP, and `connect` events trigger it too.

### 7.2 Behavior where Bluetooth is not supported

Older Chrome, Firefox and Safari have no Web Serial (status `unsupported`; both actions hidden). A
Chrome without the Bluetooth members may reject with `TypeError` or ignore the filter and offer any
port. The lib maps the `TypeError` to the `bluetooth-unsupported` error.

For a port it did get back, the lib rejects it (calling `forget()` when available, and ending in
`bluetooth-unsupported`) **only when `getInfo()` positively identifies it as USB**: `usbVendorId` or
`usbProductId` is defined and `bluetoothServiceClassId` is not the SPP UUID. If `getInfo()` returns `{}`,
throws, or only carries the Bluetooth id, the port is opened normally. Reason: Chrome's docs do not say
which `getInfo()` fields a Bluetooth port has, so requiring the Bluetooth id would risk rejecting a valid
reader. `error().portInfo` keeps the last `getInfo()` result and a failed open logs it once with
`console.debug`, so the field test reveals what Chrome returns. The USB action keeps working.
A Bluetooth port whose `getInfo()` is empty is treated as Bluetooth for the session (`transport()`), but
`autoConnect()` can only recognize ports that expose the CP2102 ids or the SPP id, so such a port would
need the button again after a reload. That is one more reason to read `portInfo` in the field test.

### 7.2b Field evidence (real phone, 2026-12-10)

Chrome 158 on Android 15, V8-BT2 over Bluetooth SPP:

- **First scan only delivers `U`.** The rest (`FDXB    900 255004141903*42FB`) arrived only after the host
  wrote something (a serial terminal sent CR+LF with an empty input). With one CR+LF written right after
  connecting, the first scan arrived complete and later scans needed no further writes. The lib now writes
  exactly one CR+LF (`RFID_BLUETOOTH_WAKE_BYTES`) after a Bluetooth port opens, also on the `getPorts()`
  reconnect path, never to USB, never anything else. A failed write does not fail the connection (see
  `diagnostic()` and one `console.debug`).
- **The reader ends frames with CR only** (no LF); frames can arrive back to back. The parser now also
  separates frames with no separator (split before each `UFDXB`).
- **Auto-reconnect worked:** after a force-stop and reopen the ERP reconnected the reader through
  `getPorts()`. This answers item 5 of 7.3 for the phone browser tab/PWA that was tested.
- **`getInfo()`:** not captured in the report. Still read `error().portInfo` / `diagnostic().portInfo`.
- **No way to release the reader:** the chat had no disconnect and the PWA kept the port open, blocking
  other apps. Added `disconnect()` and a "Desconectar lector" button; the choice is kept in
  `localStorage` (`ui-rfid-scanner.manual-disconnect`) so `autoConnect()` does not re-take the port after
  a reload. Limits: per profile and origin, lost if site data is cleared, and best effort if storage is
  blocked. Pressing either connect button clears it.

### 7.2c Field evidence 2: the first write is not enough (real phone, serial terminal log)

- The single CR+LF sent right after opening does not last: a scan about 25-30 s later delivered only `U`,
  and the rest of the frame stayed held by the reader until the host wrote again.
- While held, a second scan produced no bytes at all until the next host write; then the rest of frame 1 and
  the whole of frame 2 arrived together, 0.4-0.9 s after the write.
- A CR+LF written a few seconds before a scan made the scan arrive complete.
- **Hypothesis, unconfirmed:** the link idles and any host write releases queued data.

Response in the lib (Bluetooth only): a reactive nudge. If the buffer holds an incomplete frame and nothing
completes it within 150 ms, write CR+LF again, up to 3 times, 300 ms apart, per incomplete frame
(`RFID_BLUETOOTH_NUDGE_*`). Timers are cancelled on disconnect, destroy and read errors; failures never
fail the connection and are recorded in `diagnostic()` (with a `nudges` counter for the field test). The
one-time write after opening is kept. Tests use a fake port that holds the rest of the frame until it is
written to. Caveat visible in those tests: with the 0.4-0.9 s release latency, the 300 ms retry sends one
or two redundant CR+LF after a nudge that worked.

### 7.3 NOT verified (needs the real phone and the V8-BT2)

1. That the V8-BT2 exposes the Serial Port Profile at all, and that its Bluetooth is usable: the original
   brief said "Bluetooth does not work". Pairing, PIN and whether it advertises SPP are unknown.
2. That Chrome on the target phone (Android) lists the reader in the Bluetooth chooser, and which Chrome
   version and Android version are really needed (caniuse 158 vs the 148 milestone).
3. That the same 9600 8N1 `open()` works over RFCOMM, and whether the baud rate is ignored.
4. That the frames over Bluetooth have the same format as over USB (`UFDXB 900 255004141903*42FB\r` or the
   hex form); the parser is shared but only tested with USB-style frames.
5. That a Bluetooth port granted once is returned by `getPorts()` after a page reload and reconnects
   without a gesture, in a tab and in the installed PWA.
6. Reconnect after the reader sleeps, goes out of range, or is switched off, and the `disconnect`/`connect`
   events for a Bluetooth port.
7. Battery and latency effects, screen lock, and a second Bluetooth device competing for the link.
8. Behavior of Chrome desktop (Linux, macOS, Windows) with a paired SPP device.
9. Whether the production `Permissions-Policy` header allows `serial` (same open item as for USB).
10. Whether the browser really rejects or ignores the Bluetooth filter in older Chrome: the fallback in
    7.2 is covered by unit tests with a fake port only.
11. What `getInfo()` returns for a real Bluetooth port (`{}`, the SPP id, or something else); read it from
    `error().portInfo` or the `console.debug` line, and decide whether `autoConnect()` needs another way to
    recognize the port.

12. Whether the wake-up write is still needed after a long idle or after the reader sleeps (it was only
    observed right after connecting), and whether one CR+LF is enough every time.
13. Reconnection after the reader is turned off and on (and out of range), with or without the wake-up write.
14. That `getPorts()` returns the port after a reload on every Chrome/Android combination (seen once).
15. Whether the nudge always releases the held data (only the hypothesis and the log support it), and the
    right delay and retry values (150 ms / 300 ms / 3 attempts are a first guess; the retry is shorter than the
    observed release latency).
16. Whether a periodic keep-alive write would be needed instead of, or besides, the reactive nudge, and how
    often; and what that costs in battery.
17. Why the connection was lost after about 3 minutes in the log (reader auto power-off, phone Bluetooth
    power saving, the browser, or the app); not investigated.

All service tests use a fake serial port; nothing in this section has run against a real device.
