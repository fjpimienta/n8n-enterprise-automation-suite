/** Demo configuration: placeholder endpoints only. The mock interceptor answers every request. */
export const environment = {
  production: false,
  apiUrl: 'https://demo.invalid',
  apiUrl_ai: 'https://demo.invalid/ai/chat',
  apiUrl_crud: 'https://demo.invalid/crud',
  apiUrl_crud_v6: 'https://demo.invalid/crud-v6',
  apiUrl_token: 'https://demo.invalid/token',
  apiUrl_upload: 'https://demo.invalid/upload',
  system_id: 'dashboard',
  /** Lines of the payment instructions printed on the reservation PDF: a neutral line in the demo. */
  paymentInstructions: ['Instrucciones de pago disponibles bajo solicitud.'],
  /** The AI chat widget stays visible in the demo (the mock answers it). */
  chatEnabled: true
};
