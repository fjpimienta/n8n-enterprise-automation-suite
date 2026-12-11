# Dashboard environment file (`environment.ts`)

The build reads its endpoints and a few text values from `projects/hotel-erp/src/environments/environment.ts`. That file is **git-ignored** and is written by the deployment; the repository only holds placeholder files (`environment.example.ts` as the template, `environment.local.ts` for local development and `environment.demo.ts` for the demo build).

## `paymentInstructions` (optional)

| Key | Type | Used by |
|---|---|---|
| `paymentInstructions` | `string[]` | The "Forma de Pago" block of the reservation PDF: each line is printed, in order, under that title |

- **Template:** `paymentInstructions: ['<PAYMENT_INSTRUCTION_LINE_1>', '<PAYMENT_INSTRUCTION_LINE_2>']`. Replace the placeholders in the deployment's `environment.ts`; the real lines are never committed.
- **Missing, empty, not a list of strings, or still holding placeholders:** the PDF prints the neutral line "Instrucciones de pago disponibles bajo solicitud." The layout and the tax logic of the PDF do not change.
- **Demo build:** `environment.demo.ts` carries the neutral line.
- **Deploy order:** add the key to the deployment's `environment.ts` **before** deploying a version that reads it; without it, the PDF prints the neutral line.
- The key is read as an optional value, so an `environment.ts` without it still compiles.
