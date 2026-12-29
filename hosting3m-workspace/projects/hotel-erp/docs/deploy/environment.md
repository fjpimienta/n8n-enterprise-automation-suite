# Archivo de entorno del Hotel ERP (`environment.ts`)

La compilación lee sus endpoints y algunos textos de `projects/hotel-erp/src/environments/environment.ts`. Ese archivo
está en **`.gitignore`** y lo escribe el despliegue; el repositorio solo guarda archivos con marcadores:
`environment.example.ts` (plantilla), `environment.local.ts` (desarrollo local) y `environment.demo.ts` (compilación
demo).

## Claves

| Clave | Tipo | Uso |
|---|---|---|
| `production` | `boolean` | Modo de producción de Angular |
| `apiUrl`, `apiUrl_ai`, `apiUrl_crud`, `apiUrl_token`, `apiUrl_upload` | `string` | Endpoints de n8n (base, chat, CRUD `v5`, token `v3`) y del servidor de archivos |
| `apiUrl_crud_v6` | `string`, opcional | Endpoint de `crud/v6` para Personal. Si falta, se deriva de `apiUrl_crud` cuando termina en `/crud/v5` |
| `system_id` | `string` | Identidad del sistema ante `core-auth`. Sigue siendo `dashboard` después del renombre: no cambiarlo |
| `paymentInstructions` | `string[]`, opcional | Bloque "Forma de Pago" del PDF de la reserva |
| `chatEnabled` | `boolean`, opcional | Solo `false` oculta el chat de IA; si falta o es `true`, se muestra |

## `paymentInstructions`

- **Plantilla:** `paymentInstructions: ['<PAYMENT_INSTRUCTION_LINE_1>', '<PAYMENT_INSTRUCTION_LINE_2>']`. Reemplaza los
  marcadores en el `environment.ts` del despliegue; las líneas reales nunca se suben al repositorio.
- Cada línea se imprime, en orden, bajo el título "Forma de Pago".
- **Si falta, está vacía, no es una lista de textos o sigue con marcadores:** el PDF imprime la línea neutral
  "Instrucciones de pago disponibles bajo solicitud." El diseño y el cálculo de impuestos del PDF no cambian.
- **Compilación demo:** `environment.demo.ts` lleva la línea neutral.
- **Orden de despliegue:** agrega la clave al `environment.ts` del despliegue **antes** de desplegar una versión que la
  lea; sin ella, el PDF imprime la línea neutral.
- La clave se lee como opcional, así que un `environment.ts` sin ella sigue compilando.
