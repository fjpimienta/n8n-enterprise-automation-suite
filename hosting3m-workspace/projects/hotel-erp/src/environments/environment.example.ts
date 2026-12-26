/**
 * Template of the deployment environment file. The real file, `environment.ts`, is git-ignored and is written by the deployment: copy this
 * file to `environment.ts` in the deployment checkout and replace every placeholder. Nothing in this file is used by any build.
 *
 * `paymentInstructions` is optional (a list of strings). Each line is printed, in order, under "Forma de Pago" in the reservation PDF. When the key
 * is missing, empty or still holds placeholders, the PDF prints "Instrucciones de pago disponibles bajo solicitud." instead.
 *
 * `apiUrl_crud_v6` is optional: the staff screen uses `crud/v6`, and derives its URL from `apiUrl_crud` when that ends in `/crud/v5`.
 *
 * `chatEnabled` is optional (a boolean). Only `false` hides the AI chat widget; a missing key or `true` keeps it.
 */
export const environment = {
  production: true,
  apiUrl: '<API_URL>',
  apiUrl_ai: '<API_URL>/<AI_CHAT_PATH>',
  apiUrl_crud: '<API_URL>/<CRUD_PATH>',
  apiUrl_token: '<API_URL>/<TOKEN_PATH>',
  apiUrl_upload: '<UPLOAD_URL>',
  system_id: 'dashboard',
  paymentInstructions: ['<PAYMENT_INSTRUCTION_LINE_1>', '<PAYMENT_INSTRUCTION_LINE_2>'],
  chatEnabled: true
};
