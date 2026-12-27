# v4/Public Booking Engine (B2C) Workflow Documentation

## 📝 Descripción
Este workflow actúa como el **Backend For Frontend (BFF)**, aislando de forma segura la base de datos de la web pública B2C. Gestiona la disponibilidad de inventario en tiempo real y el ciclo completo de captura de *leads* (pre-reservas) mediante una arquitectura tolerante a fallos, implementando la regla de negocio de *Soft Block* y *Quality Gates* para validación de correos.

## 🧜‍♂️ Diagrama de Flujo

```mermaid
flowchart TD
    %% Entrada única: el tenant sale de Site Config (v1.18.3)
    WA[Webhook Availability] -->|POST| SC[Site Config]
    WL[Webhook Capture Lead] -->|POST| SC
    SC --> ILR{Is Lead Request?}

    %% Rama 1: Disponibilidad
    ILR -->|false| CA[Check Availability SQL]
    CA --> RA[Respond Availability]

    %% Rama 2: Captura de Lead y Reserva
    ILR -->|true| VE[Validate Email Format]
    VE --> IEV{Is Email Valid?}
    
    %% Flujo Alterno: Correo Inválido (Sintaxis)
    IEV -->|false| RBR[Respond Bad Request 400]
    
    %% Flujo Principal
    IEV -->|true| GSR[Get Specific Room SQL]
    GSR --> IRF{Is Room Free?}
    
    %% Flujo Alterno: Race Condition (Sin cuartos)
    IRF -->|false| RSO[Respond Sold Out 409]
    
    %% Inserción y Notificación
    IRF -->|true| UGB[Upsert Guest & Book]
    UGB --> SE[Send Email]
    SE --> DEF{Did Email Fail?}
    
    %% Flujo Alterno: Fallo en Servidor SMTP
    DEF -->|true| REB[Respond Email Bounce 422]
    
    %% Éxito
    DEF -->|false| RS[Respond Success 200]

    %% Aviso al hotel, después de responder al visitante
    RS --> NH[Notify Hotel]
    REB --> NH
    
    %% Estilos (Basados en el estándar corporativo)
    style WA fill:#f9f,stroke:#333,stroke-width:4px;
    style WL fill:#f9f,stroke:#333,stroke-width:4px;
    style SC fill:#bbf,stroke:#333,stroke-width:4px;
    style ILR fill:#bbf,stroke:#333,stroke-width:4px;
    style RA fill:#bbf,stroke:#333,stroke-width:4px;
    style CA fill:#bbf,stroke:#333,stroke-width:4px;
    style VE fill:#bbf,stroke:#333,stroke-width:4px;
    style IEV fill:#bbf,stroke:#333,stroke-width:4px;
    style GSR fill:#bbf,stroke:#333,stroke-width:4px;
    style IRF fill:#bbf,stroke:#333,stroke-width:4px;
    style UGB fill:#bbf,stroke:#333,stroke-width:4px;
    style SE fill:#bbf,stroke:#333,stroke-width:4px;
    style DEF fill:#bbf,stroke:#333,stroke-width:4px;
    style RS fill:#bbf,stroke:#333,stroke-width:4px;
    style NH fill:#bbf,stroke:#333,stroke-width:4px;
    
    %% Estados de Error (Rojo claro)
    style RBR fill:#fbb,stroke:#333,stroke-width:4px;
    style RSO fill:#fbb,stroke:#333,stroke-width:4px;
    style REB fill:#fbb,stroke:#333,stroke-width:4px;

```

## 🔌 Dependencias

* **Credenciales:**
* `Postgres account`: Permite las consultas de lectura para disponibilidad y la ejecución de transacciones complejas (CTE/Upserts) blindadas contra inyección SQL.
* `SMTP Account`: Autenticación para el envío asíncrono de instrucciones bancarias y confirmaciones a los huéspedes (`reservas@hosting3m.com`).


* **Nodos Externos:**
* `Webhook`: Exposición de endpoints públicos (`/public/availability` y `/public/lead`) sin JWT.
* `Postgres`: Consultas parametrizadas con `queryReplacement` de tipo **arreglo** (cada valor como texto) y CTEs (`INSERT ... ON CONFLICT`). Ver "Parámetros y tenant (v1.18.3)".
* `Set` (`Site Config`): única fuente del `id_company` del sitio.
* `EmailSend`: Orquestador de notificaciones con tolerancia a fallos activada (`continueRegularOutput`).
* `Code`: Motor Regex para *Quality Gate* sintáctico de correos.



## 📖 Diccionario de Datos

### 1. Endpoint: Check de Disponibilidad

Consulta el inventario agrupado por tipo de habitación sin exponer IDs internos ni datos confidenciales.

* **Método y Ruta:** `POST /webhook/public/availability`
* **Request Body:**

```json
{
  "checkin": "YYYY-MM-DD",
  "checkout": "YYYY-MM-DD"
}

```

* **Response (200 OK):**

```json
{
  "status": "success",
  "data": [
    {
      "type": "Kingsize",
      "available_count": "3",
      "price": "550.00"
    },
    {
      "type": "sencilla",
      "available_count": "6",
      "price": "500.00"
    }
  ]
}

```

Una habitación está ocupada por sus reservas `confirmed` o `checked_in`, por noches y con el día de la Ciudad de México (una fecha
sin hora se guarda a las 00:00 UTC y conserva su día). Un huésped que sigue hospedado después de su salida también la ocupa hoy.

Sin habitaciones libres responde `"data": []`. Un cuerpo vacío es una ejecución fallida, no falta de habitaciones.

### 2. Endpoint: Captura de Lead (Pre-Reserva)

Procesa la intención de reserva, valida el correo electrónico, asegura la disponibilidad final, inserta/actualiza al huésped, crea la reserva en estado `pending` y envía instrucciones de pago.

* **Método y Ruta:** `POST /webhook/public/lead`
* **Request Body:**

```json
{
  "name": "Francisco Jesus Perez Pimienta",
  "phone": "9930000000",
  "email": "ejemplo@correo.com",
  "checkin": "YYYY-MM-DD",
  "checkout": "YYYY-MM-DD",
  "room_type": "Kingsize",
  "guests": "2"
}

```

* **Responses:**
* **✅ 200 OK (Success):** El lead fue guardado y el correo de instrucciones enviado correctamente.
```json
{
  "status": "success",
  "message": "Lead capturado y correo enviado exitosamente.",
  "booking_id": 30
}

```


* **❌ 400 Bad Request:** los datos no pasaron la validación; no se consulta ni se escribe la base. `code` es uno de `INVALID_EMAIL`,
  `INVALID_NAME` (2 a 150 caracteres, sin `<`, `>` ni enlaces, porque el nombre va en un correo HTML), `INVALID_DATES`, `CHECKIN_IN_THE_PAST` (hoy en la Ciudad de México sí se acepta),
  `CHECKOUT_NOT_AFTER_CHECKIN`, `INVALID_ROOM_TYPE` o `INVALID_GUESTS` (opcional; 1 a 20). El teléfono es opcional. Aplicación:
  [`RUNBOOK_lead-validation.md`](RUNBOOK_lead-validation.md).
```json
{
  "status": "error",
  "code": "INVALID_EMAIL",
  "message": "El formato del correo electrónico es inválido."
}

```


* **❌ 409 Conflict (Sold Out):** Otra transacción ocupó la habitación milisegundos antes (*Race Condition*).
```json
{
  "status": "error",
  "message": "No hay disponibilidad para el tipo de habitación seleccionado en estas fechas."
}

```


* **❌ 422 Unprocessable Entity (SMTP Bounce):** la reserva **sí se guardó**, pero el correo no salió. No hay que reenviar el lead: crearía otra reserva. Un rebote posterior al envío no se detecta. Aplicación: [`RUNBOOK_email-and-availability.md`](RUNBOOK_email-and-availability.md).
```json
{
  "status": "error",
  "code": "EMAIL_NOT_SENT",
  "message": "Guardamos tu solicitud, pero no pudimos enviarte el correo con las instrucciones de pago.",
  "booking_id": 30
}

```

## 🔒 Parámetros y tenant (v1.18.3)

* **Parámetros como arreglo, cada valor como texto.** Antes, los tres nodos SQL usaban `queryReplacement` como
  texto (`={{ a }}, {{ b }}`): n8n lo parte por comas y descarta los vacíos, así que un nombre con coma
  (`Pérez, Juan`) o un teléfono vacío recorría los parámetros. Probado en LOCAL con la versión anterior: el
  `INSERT` fallaba (`invalid input syntax for type integer: "<correo>"` o `there is no parameter $7`), la reserva
  **se perdía** y el sitio mostraba "éxito", porque la ejecución fallida responde HTTP 200 vacío. Ahora
  el `queryReplacement` es `={{ [ ... ].map(...) }}`: cada valor pasa por `String(...)` (objetos a JSON;
  `null`/`undefined` → `null`, nunca se descartan) y la consulta castea cada parámetro (`$n::text`, `::date`,
  `::int`). Mismo patrón que el Global Error Handler v1.18.2.
* **Teléfono vacío o ausente → `NULL`** (`NULLIF($2::text, '')`).
* **Tenant desde una sola configuración.** `Site Config` (nodo `Set`) define `id_company` (hoy `1`, la empresa
  que concentra los datos del hotel). Las dos rutas pasan por él y `Is Lead Request?`
  (`$('Webhook Capture Lead').isExecuted`) devuelve cada petición a su rama. Las consultas de `hotel_rooms` y
  `hotel_bookings` filtran por ese `id_company`, y el `INSERT` lo usa en `hotel_guests` y `hotel_bookings`.
* **Correo existente: no se modifica al huésped.** `ON CONFLICT (email) DO UPDATE SET email = hotel_guests.email
  RETURNING id` solo recupera el id para la reserva. Antes sobrescribía el teléfono del huésped existente con el
  que mandara cualquiera desde el endpoint público.
* **`room_type` por igualdad exacta** (`type = $3::text`). Antes era `ILIKE $3 || '%'`: `%`, `_`, un prefijo
  (`QA`) o mayúsculas distintas reservaban cualquier tipo. `hotel-website` devuelve tal cual el `type` que recibió
  de disponibilidad (`id: room.type`), así que no necesita coincidencias parciales.
* **Notas de la reserva:** `Web Lead: <huéspedes>`. Si el correo ya era de un huésped con otro nombre o teléfono, se agregan los que
  escribió el visitante: ` | Nombre en la web: …` y ` | Teléfono en la web: …`.
* **Impuestos incluidos (18%: IVA 16% e ISH 2%):** Hotel ERP guarda `price_night` sin impuestos. `Check Availability SQL` y
  `Upsert Guest & Book` los suman, así que el precio, el total y los correos ya los incluyen. Si `price_night` pasa a incluirlos, quita el
  `* 1.18` de los dos nodos o se cobrarían dos veces.
  Aplicación: [`RUNBOOK_taxes-included.md`](RUNBOOK_taxes-included.md).
* **Total de la reserva:** `Upsert Guest & Book` guarda `total_amount` = noches × (`price_night` + $100 por cada persona arriba de la base
  del tipo: sencilla 2, king 3, doble 4, triple 6) × 1.18. Ignora el importe que mande el navegador. La misma regla está en `app.ts` de
  `hotel-website`: cámbiala en los dos. El correo lleva folio, habitación, noches y total.
  Aplicación: [`RUNBOOK_web-booking-total.md`](RUNBOOK_web-booking-total.md).
* **Aviso al hotel:** `Notify Hotel` manda un correo a `notify_email` (en `Site Config`; varios, separados por comas) por cada solicitud
  guardada, con los datos de la estancia y si el correo del huésped no salió. Corre después de responder, así que no retrasa ni cambia la
  respuesta del sitio. Responder al aviso le escribe al huésped. Reintenta 3 veces; si no sale, la ejecución termina en error y avisa el
  Global Error Handler. Aplicación: [`RUNBOOK_hotel-notice.md`](RUNBOOK_hotel-notice.md).
* **Vencimiento:** la reserva web no define `source` y [`v5/Clean Prereservas`](../v5/README.md) solo cancela las que no son `direct`. TODO(verify)
  en producción: que el valor por omisión de la columna sea `direct`; con otro valor se cancelarían a las 2 horas.
* **Sin cambios:** las reservas web nacen `pending` y la disponibilidad solo cuenta `confirmed`/`checked_in`
  (*soft block*): dos leads pueden pedir la misma habitación y fechas; el personal confirma una.

### Consultas de solo lectura para producción

Historial de ejecuciones (base de n8n; el *pruning* de n8n puede haber borrado las antiguas):

```sql
SELECT status, mode, count(*), min("startedAt")::date AS desde, max("startedAt")::date AS hasta
FROM execution_entity WHERE "workflowId" = 'FImcPayB8gqFlxwq' GROUP BY 1, 2 ORDER BY 1, 2;
```

Ejecuciones que no terminaron bien: fecha, id y nodo donde se detuvo, **sin el texto del error** (puede traer
datos del visitante). Con `psql -v wf=FImcPayB8gqFlxwq -f <archivo>`; cada id se revisa en el editor
(Executions):

```sql
BEGIN TRANSACTION READ ONLY;
SELECT e.id AS execution_id,
       e."startedAt" AT TIME ZONE 'America/Mexico_City' AS started_cdmx,
       e.status, e.mode,
       (SELECT d.data::jsonb ->> ((el ->> 'lastNodeExecuted')::int)
          FROM jsonb_array_elements(d.data::jsonb) el
         WHERE jsonb_typeof(el) = 'object' AND el ? 'lastNodeExecuted'
         LIMIT 1) AS failed_node
FROM execution_entity e
LEFT JOIN execution_data d ON d."executionId" = e.id
WHERE e."workflowId" = :'wf' AND e.status NOT IN ('success', 'running', 'waiting', 'new')
ORDER BY e.id;
ROLLBACK;
```

Leads con campos recorridos (base del hotel; **solo conteos**, no imprime datos personales):

```sql
BEGIN TRANSACTION READ ONLY;
WITH lead AS (
    SELECT b.id AS booking_id, b.notes, b.id_company AS b_company, b.room_id,
           g.id AS guest_id, g.full_name, g.phone, g.email, g.id_company AS g_company,
           r.id_company AS r_company
    FROM hotel_bookings b
    LEFT JOIN hotel_guests g ON g.id = b.guest_id
    LEFT JOIN hotel_rooms r ON r.id = b.room_id
    WHERE b.notes LIKE 'Web Lead:%'
)
SELECT 'web lead bookings' AS check_name, count(*) AS n FROM lead
UNION ALL SELECT 'guest missing', count(*) FROM lead WHERE guest_id IS NULL
UNION ALL SELECT 'single-word full_name', count(*) FROM lead WHERE btrim(full_name) !~ '\s'
UNION ALL SELECT 'full_name starts or ends with space', count(*) FROM lead WHERE full_name <> btrim(full_name)
UNION ALL SELECT 'full_name looks like phone/email/date', count(*) FROM lead
    WHERE full_name ~ '@' OR full_name ~ '^\s*\+?[0-9 ()-]{7,}\s*$' OR full_name ~ '^\s*\d{4}-\d{2}-\d{2}'
UNION ALL SELECT 'phone with letters or @', count(*) FROM lead WHERE phone ~ '[A-Za-z@]'
UNION ALL SELECT 'phone looks like date', count(*) FROM lead WHERE phone ~ '^\s*\d{4}-\d{2}-\d{2}'
UNION ALL SELECT 'email without @', count(*) FROM lead WHERE email IS NOT NULL AND email !~ '@'
UNION ALL SELECT 'email starts or ends with space', count(*) FROM lead WHERE email <> btrim(email)
UNION ALL SELECT 'notes not "Web Lead: <number>"', count(*) FROM lead WHERE notes !~ '^Web Lead: \d+($| \|)'
UNION ALL SELECT 'guest company <> booking company', count(*) FROM lead WHERE g_company IS DISTINCT FROM b_company
UNION ALL SELECT 'room company <> booking company', count(*) FROM lead WHERE r_company IS DISTINCT FROM b_company
UNION ALL SELECT 'ALL guests', count(*) FROM hotel_guests
UNION ALL SELECT 'ALL guests: phone with letters or @', count(*) FROM hotel_guests WHERE phone ~ '[A-Za-z@]'
UNION ALL SELECT 'ALL guests: email without @', count(*) FROM hotel_guests WHERE email IS NOT NULL AND email <> '' AND email !~ '@';
ROLLBACK;
```

Validada en LOCAL (2026-10-17): 0 en todos los chequeos sobre los datos históricos; con las filas de prueba de la
versión anterior detecta el `room_type` recorrido (habitación de otra empresa) y las notas con formato distinto.

## 🚀 Despliegue v1.18.3 (runbook)

Solo workflow de n8n: sin migración y sin frontend (`hotel-website` manda el mismo cuerpo; no depende del
cambio). Script de huellas: `node_fingerprints.py` con soporte de `queryReplacement` (rama
`chore/deploy-fingerprint-script`; copiarlo a `~/node_fingerprints.py` antes de empezar).

1. **Antes.** En el editor de producción, descargar `v4/Public Booking Engine (B2C)` (`FImcPayB8gqFlxwq`) y
   guardarlo como respaldo. Correr `python3 -I ~/node_fingerprints.py <export>` y **detenerse si no coincide**:

   ```
   Check Availability SQL 20721848ffb04b0df48e035c5140ada3
   Check Availability SQL queryReplacement e9d5fe885cda0112e707bd569448931c
   Get Specific Room SQL  0ca23f94f526f6d11fb481cf724bba87
   Get Specific Room SQL  queryReplacement 41f526c0ce6b15c659e1f8bda32e6e56
   Send Email             disabled=False
   Upsert Guest & Book    7610a8d2812d625bd2f170b992732c45
   Upsert Guest & Book    queryReplacement b21e9fc24c23a3431b06bbabf9d0beb2
   webhook path=public/availability webhookId=1ce1fe4e-0c12-44cc-9e08-02d7c41b8182
   webhook path=public/lead webhookId=c1838c16-a10c-459c-b211-476a3ce6daea
   postgres nodes=3 credential names=['Postgres account']
   ```

2. **Importar desde el editor** el JSON de este directorio sobre el mismo workflow (mismo id y `webhookId`):
   revisar que los dos webhooks conservan sus rutas, que los 3 nodos SQL usan `Postgres account` y `Send Email`
   usa `SMTP account`; **guardar y Publish**.
3. **Después.** Descargar de nuevo y verificar (el `versionId` cambia; todo lo demás debe coincidir). Si no
   coincide, no está desplegado (pasó en v1.18.1):

   ```
   Check Availability SQL dc8e9d5fb868483df33e03387fec9c59
   Check Availability SQL queryReplacement 83df5d79015d24ca89a247f3954f08f8
   Get Specific Room SQL  962cfb993f7a37fe6a9d3c10c7ead62b
   Get Specific Room SQL  queryReplacement d0bf89c8fc9d2d06e14345463333a3ff
   Is Lead Request?       54c139edb1c803093b25f0bb41a23185
   Send Email             disabled=False
   Site Config            c0c1b8274a914d1e967869e9e5b3e350
   Upsert Guest & Book    bcf4a9e5e21ec0c0dfe41842c97852ed
   Upsert Guest & Book    queryReplacement fc539c000073dd78229f15fe34f9a731
   webhook path=public/availability webhookId=1ce1fe4e-0c12-44cc-9e08-02d7c41b8182
   webhook path=public/lead webhookId=c1838c16-a10c-459c-b211-476a3ce6daea
   postgres nodes=3 credential names=['Postgres account']
   ```

4. **Prueba en producción: una sola reserva de prueba** con el correo del operador (el correo de
   instrucciones le llega a él, no a un huésped; así no hay que desactivar `Send Email` ni volver a publicar).
   Nombre con coma y sin teléfono, fechas lejanas, tipo de habitación tomado de la respuesta de disponibilidad:

   ```bash
   curl -s -X POST https://n8n.hosting3m.com/webhook/public/availability \
     -H 'Content-Type: application/json' -d '{"checkin":"2027-12-01","checkout":"2027-12-02"}'
   curl -s -X POST https://n8n.hosting3m.com/webhook/public/lead -H 'Content-Type: application/json' \
     -d '{"name":"QA v1.18.3, Prueba (cancelar)","phone":"","email":"<correo-del-operador>","checkin":"2027-12-01","checkout":"2027-12-02","room_type":"<tipo>","guests":1}'
   ```

   Esperado: disponibilidad solo con tipos de la empresa 1; lead `200` con `booking_id` y el correo recibido.
   Verificar (solo lectura): el huésped con `full_name` completo (con la coma), `phone` `NULL` e `id_company = 1`;
   la reserva `pending`, `id_company = 1`, `notes = 'Web Lead: 1'` y habitación de la empresa 1; ninguna fila
   nueva de este workflow en `n8n_error_logs`.
   **Al final:** cancelar la reserva desde el `hotel-erp` (`status = 'cancelled'`). El huésped de prueba queda
   identificado por su nombre; su retiro se decide con el dueño.
5. **Rollback:** importar desde el editor el export del paso 1, publicar y verificar que la huella vuelve a
   coincidir con la de "antes".

## Sanitized export (English note)

`v4_public_booking_engine.json` is a **sanitized export of the LIVE active version** (exported by the owner on 2026-12-01); it is a reference for comparison and is **not imported or published from the repository**. Removed: the workflow `id`, version ids, every `webhookId`, `meta.instanceId` and `pinData`; credential references are `{"id": "REPLACE_ME", ...}`, `settings.errorWorkflow` is `REPLACE_ME` and `active` is `false`. No secret is embedded.

**Intentional differences with the live version (the only ones).** `Site Config.notify_email` and the `fromEmail` of `Notify Hotel` are `REPLACE_ME@example.invalid`; the rest are in the node `Send Email`: (1) `fromEmail` is `REPLACE_ME@example.invalid`; (2) in `html` the two bank account numbers of the payment instructions of the confirmation e-mail (a long account number and a shorter one) are replaced by the placeholders `<BANK_ACCOUNT_CLABE>` and `<BANK_ACCOUNT_NUMBER>`; (3) in the same `html` the account holder name is replaced by the placeholder `<ACCOUNT_HOLDER_NAME>`; nothing else in `html` changed. The payment details live in the HTML of the live workflow; moving them to a configuration node or a variable is a separate change of a live workflow, not part of this export.

**Current design, recorded unchanged:** both webhooks (`Webhook Availability` and `Webhook Capture Lead`) accept any origin (`allowedOrigins` is a wildcard).

