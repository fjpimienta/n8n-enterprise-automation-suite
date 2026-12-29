# 🏛️ CLAUDE.md - UI Chat Library Governance & Technical Baseline

## 👤 User Profile & Roles
- **Lead Architect:** Francisco Jesus Pérez Pimienta (Senior Systems Architect & Project Lead).
- **Claude's Operating Mode:** Frontend Component Architect / Reusable Library Specialist.
- **Language Guardrail:** Accept inputs and functional designs in Spanish. ALWAYS generate library code, TypeScript types/interfaces, inline comments, and documentation strictly in English.
  - User-facing texts are in Spanish. Those of `AiService` and the attachment checks live in `chat-texts.ts` and a host can replace them with `texts`.

## 🛡️ Critical Risk Management (Guardrails)
- **Zero-Config Rigidity (Stateless Enforcement):** Absolute restriction. The library must NEVER store, import, or hardcode environment variables, backend URLs, or strict branding styles. All configuration values must be injected dynamically from the host application via Dependency Injection tokens.
- **Session Lifecycle Stability:** Ensure internal `sessionId` management relies on clean UUID v4 generation and proper persistence mechanisms to prevent conversational context loss inside the n8n orchestrator memory windows.
  - The id is stored in `sessionStorage` with its user and company, never with messages. A company change or logout must always clear the messages and the id (`AiService.startNewConversation()`): n8n keys the assistant's memory by this id.
- **Optimistic UI Consistency:** Maintain the optimistic update pattern. When a user triggers a message, render the input immediately along with a typing loader ("...") on the message stack before executing the HTTP transport client.

## 💻 Tech Stack & Architectural Constraints
- **Core Framework:** Angular (v18+ / v21) enforcing decoupled, standalone architectures (No NgModules allowed).
- **Design Pattern:** Strict Smart Service / Dumb Component architecture. The visual presentation layout (`AiChatComponent`) must remain stateless and UI-focused, delegating session handling and HTTP entirely to `AiService`.
  - `AiService` is the only service. There is no streaming: each message is one `http.post`.
- **State Management:** Reactive rendering powered exclusively by Angular Signals to handle message stack updates without causing unnecessary Zone.js overhead.
- **Communication Layer:** HTTP Client executing POST requests against configured n8n automation suite gateways. `AiService` requires a positive safe-integer `id_company` from `TenantService.activeTenant()` before sending. File requests check the tenant before reading and again before dispatch; when no valid tenant is available, the request is refused and the component retains the draft. Verified in `core-auth`: `TenantService.activeTenant()` can return `null`; it is a `signal<TenantContext | null>` initialized from storage (`core-auth/src/lib/services/tenant.service.ts:14`) and `clearContext()` sets it to `null` (`:62`).

## 🔧 Build & Workspace Commands
- **Compile Module:** `ng build ui-chat` (Mandatory execution from the workspace root before any host application build pipeline).

## 📝 Component API & Layout Checklist
- **Token Configuration Binding:** External app parameters must strictly map into the library using `CHAT_CONFIG_TOKEN` providing `apiUrl_ai`, `title`, `logoUrl`, and `primaryColor`.
  - `primaryColor` sets `--primary-color` on the host element; `contrast.util.ts` picks the text color.
- **Optional attachments:** `attachments` (`ChatAttachmentsConfig`: `enabled`, `maxSizeMb`, `accept`) in `CHAT_CONFIG_TOKEN`, declared in [chat-config.ts](src/lib/interfaces/chat-config.ts). Off by default; one file per message; size capped at 5 MB; the file is sent as `file: { name, type, size, base64 }` in the same POST only when attached. Details and the request contract are in the README, "Optional File Attachments".
- **Public Component Interface (`<lib-ai-chat>`):**
  - **Inputs:** `[sessionId]` (`string`, optional; `AiService` creates one by default), `[(isOpen)]` (`boolean`, defaults to `false`).
  - **Outputs:** `(onMessageSent)` (emits raw `string`), `(onClose)` (emits `void` on widget minimization).
- **UI UX Requirements:** Implement mandatory auto-scroll behaviors upon new incoming array updates, "Enter" key press triggers, distinct chat bubble styles to differentiate user vs assistant, and native markdown parsing support (handling bold structures and lists).
  - The assistant's text is untrusted: `chat-markdown.util.ts` returns data and the template writes text nodes. Never use `innerHTML` for it.