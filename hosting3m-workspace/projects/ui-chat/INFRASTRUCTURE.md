# 🏛️ Architecture Overview: UI Chat Library

## 📝 Descripción
**Project:** UI Chat (Shared Angular Library)  
**Type:** Angular Library (Standalone)  
**Version:** v1.0.0 (`package.json`)  
**Stack:** Angular 21 (Signals) | HTTP Client  
**Consumers:** `agro-erp`, `hotel-erp`, `hotel-website`; `pista-hielo` (legacy)

**UI Chat** es un micro-frontend encapsulado como librería, diseñado para proporcionar una interfaz de conversación ("Chat Widget") agnóstica. Su única responsabilidad es renderizar mensajes y gestionar la comunicación HTTP con el Agente de IA en n8n.

## 1. High-Level Design
La librería sigue el patrón **Smart Service / Dumb Component**. El servicio (`AiService`) gestiona la sesión y el transporte de datos; el componente muestra los mensajes y además guarda el borrador y el archivo adjunto (`userInput`, `selectedFile`, `previewUrl`, `attachmentError`). No hay streaming: cada mensaje es un `http.post` que resuelve con la respuesta completa (`output`).

```mermaid
graph LR
    Host["Host App (Dashboard)"] -->|"Config (provideUiChat)"| Lib["UI Chat Library"]
    Lib -->|"POST (User Prompt)"| N8N["n8n Webhook"]
    N8N -->|"JSON"| Lib
    Lib -->|"Render"| UI["Chat Bubble UI"]

```

### Principios de Diseño:

1. **Zero-Config Logic:** La librería maneja internamente el `sessionId` (`'web-' + crypto.randomUUID()`) y lo guarda en `sessionStorage` junto con el usuario y la empresa. Una recarga continúa la conversación; al cambiar de empresa o cerrar sesión empieza otra. Los mensajes no se guardan.
2. **Configurable Injection:** La configuración (`apiUrl_ai`, `logoUrl`, `title`, `primaryColor` y `attachments` opcional) se inyecta desde la aplicación padre con `provideUiChat(config)`, que registra `CHAT_CONFIG_TOKEN`, permitiendo que el mismo chat apunte a diferentes agentes sin cambiar el código. `primaryColor` pinta el encabezado, las burbujas del usuario y el botón de enviar.
3. **Reactive State:** Uso de **Signals** para la lista de mensajes (`messages`) y el estado de carga (`isLoading`).

---

## 2. Library Structure

```text
projects/ui-chat/src/lib/
├── components/
│   └── ai-chat/          # El Widget visual (Burbujas, Input, Scroll)
├── services/
│   └── ai.service.ts     # Cliente HTTP y Gestión de Estado (Signals); define ChatMessage
├── interfaces/
│   ├── chat-config.ts    # ChatConfig y ChatAttachmentsConfig
│   └── chat-texts.ts     # Textos configurables
├── tokens/
│   └── chat.token.ts     # CHAT_CONFIG_TOKEN
├── utils/
│   ├── attachment.util.ts # Validación y lectura Base64 de adjuntos
│   ├── chat-markdown.util.ts, contrast.util.ts # Formato de respuestas y contraste
│   └── session-store.util.ts # Id de la conversación en la pestaña
├── styles/
│   └── theme.scss
└── ui-chat-modele.ts     # Archivo del scaffold: vacío (0 bytes), sin exports y sin uso

projects/ui-chat/src/public-api.ts  # Punto de entrada: exporta componente, AiService, interfaces, token y provideUiChat()

```

### Componentes Clave

* **AiChatComponent:**
* **API:** `[sessionId]`, `[(isOpen)]`, `(onMessageSent)` y `(onClose)`; el encabezado sale de `title` en `ChatConfig`.
* **Features:** Auto-scroll al cambiar el historial de mensajes, envío con "Enter" (`keyup.enter`), indicador de escritura mientras `isLoading()` es verdadero, y adjunto opcional (un archivo por mensaje, desactivado por defecto).
* **Rendering:** Negritas, títulos y listas de Markdown en las respuestas del agente, siempre como texto y nunca como HTML. Detalle en el README.


* **AiService (único servicio):**
* **Http Client:** Envía POST a `apiUrl_ai`.
* **Session Handler:** Genera `'web-' + crypto.randomUUID()` y lo envía como `sessionId` en el cuerpo (no en headers) de cada request para que n8n mantenga la memoria.
* **Tenant:** Envía `tenant_id` (`TenantService.activeTenant()?.id_company` de `core-auth`) en el cuerpo. Sin una empresa activa válida no se envía nada.



---

## 3. Data Flow

1. **User Input:** El usuario escribe y presiona Enviar.
2. **Optimistic Update:** La UI muestra inmediatamente el mensaje del usuario y un loader ("...").
3. **Transport:** `AiService` envía el payload `{ chatInput: "...", sessionId: "web-<uuid>", tenant_id: <id_company> }` (más `file: { name, type, size, base64 }` si hay adjunto) y lee `response.output`.
4. **Response:**
* *Éxito:* Se agrega la respuesta de texto del agente (`output`) al historial y se apaga el loader. En mensajes de texto, `sendMessage` resuelve `true` al despachar la petición, antes de la respuesta; con adjunto, resuelve al terminar.
* *Error:* Se agrega un mensaje del bot en español con el aviso de error (no hay toast). Con adjunto, el mensaje del usuario se retira del historial y el borrador y el archivo se conservan para reintentar; sin adjunto, el mensaje del usuario permanece.

## 📦 Authors

**Francisco Jesus Pérez Pimienta**
*Senior Systems Architect & Project Lead*
Hosting3M Automation Suite

```
---
*Built with the assistance of AI-powered development tools.*

```