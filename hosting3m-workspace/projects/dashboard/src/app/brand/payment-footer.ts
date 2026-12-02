/**
 * Payment instructions printed on the reservation PDF (production). The `demo` configuration replaces this file with
 * `payment-footer.demo.ts` (angular.json `fileReplacements`), so these lines never reach the demo bundle.
 */
import type { PaymentFooter } from './brand.model';

export const PAYMENT_FOOTER: PaymentFooter = {
  title: 'Forma de Pago',
  lines: [
    'Transferencia a nombre de: Diana Perez Pimienta | RFC: PEPD690214I76',
    'Banco BBVA | CLABE: 012180015615151108 | No. Cuenta: 1561515110',
  ]
};
