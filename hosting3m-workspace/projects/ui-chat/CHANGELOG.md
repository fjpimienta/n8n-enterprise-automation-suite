# Changelog

All notable changes to the `ui-chat` library will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]
> Version note (2026-12-29): `package.json` said `0.0.1`; it is now `1.0.0`, the only release this file records.

### ✨ Features
- **Documented API** (#1038): `[sessionId]`, `[(isOpen)]`, `(onMessageSent)` and `(onClose)`; bold text, headings and lists in the assistant's answers, always written as text; `texts` in the configuration replaces the default messages.
- A page reload in the same tab continues the conversation. Only its id is stored, with its user and company.
- **Optional file attachment** (`attachments` in `CHAT_CONFIG_TOKEN`, disabled by default): one file per message, client-side type/size validation, Base64 only inside the in-flight request. No change for hosts that do not opt in. Enabled in agro-erp for CFDI invoices (#892).
- **Optional barcode/RFID source** (`CHAT_SCANNER_TOKEN`, provided by the host app, for example with `ui-rfid-scanner`): reader status, scan-to-draft, USB and Bluetooth connect actions with neutral status texts, and a disconnect button. Hosts that do not provide the token see no change.

### 🐛 Fixed
- A company change or logout clears the conversation and starts another one, and a late answer is dropped. The next user of the same tab used to see the previous messages, and the assistant continued that conversation (#1038).
- `primaryColor` is applied (header, user bubbles, send button), with a readable text color. It was ignored and the chat was always blue.
- One message at a time: Enter no longer sends a second message while the first is waiting for its answer, and the draft is kept (#1081).
- The header says "Sin conexión" when the device reports no connection; it used to always say "Online". It reads `navigator.onLine`, so a network without internet still shows "Online".
- The chat window no longer goes past the left or top edge on small phones; where there is room it keeps its 350×500 size.
- Messages are not sent without an active tenant (#1083).
- The draft refreshes right after an RFID scan; better contrast for the reader status and connect button.

## [1.0.0] - 2026-02-14
### 🚀 Initial Release
First stable release of the shared communication module for Hosting3M Ecosystem.
Designed to act as a bridge between Angular Frontends and n8n AI Agents.

### ✨ Features
- **Standalone Components:** Full support for Angular Standalone APIs.
- **AI Integration:** Native support for n8n Webhook communication via HTTP.
- **Smart UI:**
    - Chat bubbles with distinct styles for User vs. AI.
    - Markdown rendering support within responses.
    - Auto-scroll logic.
- **Session Management:** Built-in `sessionId` handling (UUID v4).

### 🏗 Architecture
- **Dependency Injection:** Implemented `CHAT_CONFIG_TOKEN` for environment agility.
- **Service Layer:** `AiService` decoupled from root injector to allow per-app configuration.

### 📦 Integration
- Exposed `AiChatComponent` and `AiService` for direct consumption by `dashboard` and `pista-hielo`.

## 📦 Authors

**Francisco Jesus Pérez Pimienta**
*Senior Systems Architect & Project Lead*
Hosting3M Automation Suite

```
---
*Built with the assistance of AI-powered development tools.*

```