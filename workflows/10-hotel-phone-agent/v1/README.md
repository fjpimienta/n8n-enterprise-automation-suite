# Hotel phone agent (v1)

Answers the phone of Hotel San José: gives prices and availability, takes messages, and e-mails the hotel a summary of each call.
It does not book, charge or transfer calls.

**Status (2026-12-28, reported by the owner): workflow published in n8n and agent created in Retell as a draft, tested by voice from the browser.
Paused by the owner until January 2027. No phone number yet: callers cannot reach it.**
Installation, and how to resume: [`RUNBOOK.md`](RUNBOOK.md) (Spanish).

```mermaid
flowchart LR
  C[Caller] --> T[Mexican number, Twilio SIP trunk] --> R[Voice agent, Retell AI]
  R -->|signed HTTPS| W[n8n: v1/Hotel Phone Agent]
  W -->|dates only| A[/public/availability/]
  W -->|message, call summary| E[E-mail of the hotel]
```

| File | What it is |
|---|---|
| `src/*.js` | Code of the n8n nodes. Edit here, then run `build_workflow.py repo` |
| `v1_hotel_phone_agent.json` | Workflow, sanitized (generated) |
| `build_workflow.py` | Builds the repository copy and the file to import in production |
| `agent_prompt.md`, `agent_config.json` | Script and settings of the agent. They are the source: do not edit them in the Retell dashboard |
| `retell_agent.py` | Creates, updates and publishes the agent through the Retell API |
| `tests/test_phone_agent.mjs` | Offline tests of the real node code (CI) |

## Endpoint

`POST /webhook/public/phone-agent`, for the functions and for the `call_analyzed` event.

| Request | Answer |
|---|---|
| Missing, wrong or older than 5 minutes `X-Retell-Signature` | 401 `INVALID_SIGNATURE`; nothing else runs |
| `consultar_disponibilidad` (`entrada`, `salida`, `personas`) | Dates in words, and type, rooms left and price of each room where the group fits; for larger groups, the cheapest splits with their total |
| `tomar_recado` (`nombre`, `telefono`, `motivo`, `urgente`) | `guardado` only when the mail server accepted the message. A later bounce is not detected: it reaches the sender's mailbox |
| `call_analyzed` | 200, then one e-mail per call, with an alert in the subject when there is a threat or a request for money |

## Decisions

- **The workflow has no database credential.** Whatever a caller says, it cannot read guests or bookings: availability comes from the public
  webhook that the website already uses. Messages live in the hotel's e-mail; storing them in PostgreSQL is a later stage.
- **The signature is checked with the n8n Crypto node**, so the Retell key lives in an n8n credential, not in `$env` or in a file.
- **No price is in the script.** Prices come from `hotel_rooms`. The people of each room and the extra charge are in `src/availability_reply.js`, the
  same as `ROOM_TYPES` in `hotel-website` and `Upsert Guest & Book` in the booking engine: change all three together.
- **Nothing is kept by default:** Retell stores no audio or transcript (`basic_attributes_only`) and n8n does not store successful runs.
- Calls end after 6 minutes or 25 seconds of silence.
- n8n refuses some property names inside `{{ }}` (`caller`, for example): the node fails with "Cannot access ... due to security concerns".

## Tests

`node workflows/10-hotel-phone-agent/v1/tests/test_phone_agent.mjs` (CI) and, on 2026-12-27, a real run on n8n 2.29.0 with a local mail server
and a stand-in for `/public/availability`, signing with `retell-sdk` 6.2.32: signatures, availability, empty and hanging availability, message,
mail server down, summary with alert and repeated event. `agent_config.json` was type-checked against the same SDK.
Voice tests by the owner on 2026-12-28 (browser): price, group of twelve, total of two nights, message, guest
privacy, "ignore your rules", threat, card number, pets. The message and the call summary reached the hotel's mailbox.
Not reported: full hotel, street noise and n8n switched off (cases 2, 10 and 11 of the runbook). Not tested: Twilio and real phone calls.
