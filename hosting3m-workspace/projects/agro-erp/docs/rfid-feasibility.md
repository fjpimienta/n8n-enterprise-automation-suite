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
  (blink-dev "Web serial over Bluetooth on Android"). Irrelevant here: this reader's Bluetooth is
  unusable (see the task brief) and a Capacitor app would run in a WebView.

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

## 5. Decisions needed before coding

- **D1 Tarball:** `ui-rfid-scanner.tar.gz` is not in the repo, home, or Downloads; I cannot review the draft.
- **D2 Tenant in `ui-chat` body:** today the client also sends `tenant_id` in the body. For the scanned tag I would
  send **only the tag text** as the chat message and rely on the existing header + token check, adding no
  body field. Should I also remove the legacy body `tenant_id`? That touches an existing contract
  and the n8n flow, so I would not unless you ask.
- **D3 Where the tag goes in the chat:** fill the input for the user to review and send (safer, my default), or auto-send.
- **D4 `electronic_rfid` validation:** forms currently use `minLength(15)`; I would change to a
  `^\d{15}$` validator only on fields the directive is attached to.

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
