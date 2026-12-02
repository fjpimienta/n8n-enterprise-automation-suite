/**
 * Demo configuration: no payment or tax-identity data. Replaces `payment-footer.ts` only in the `demo` build (angular.json `fileReplacements`).
 */
import type { PaymentFooter } from './brand.model';

export const PAYMENT_FOOTER: PaymentFooter = {
  title: 'Forma de Pago',
  lines: ['Instrucciones de pago disponibles bajo solicitud.']
};
