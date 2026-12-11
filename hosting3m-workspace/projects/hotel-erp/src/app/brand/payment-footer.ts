/**
 * Payment instructions printed under "Forma de Pago" in the reservation PDF.
 *
 * The lines come from the runtime environment file (key `paymentInstructions`, a list of strings), which is git-ignored and written by the
 * deployment, so no payment or tax-identity data lives in the repository. When the key is missing, empty, not a list of strings, or still holds
 * unreplaced placeholders such as `<PAYMENT_INSTRUCTION_LINE_1>`, the neutral line below is printed instead.
 */
import { environment } from '@env/environment';
import type { PaymentFooter } from './brand.model';

export const NEUTRAL_PAYMENT_LINE = 'Instrucciones de pago disponibles bajo solicitud.';

const PAYMENT_TITLE = 'Forma de Pago';
const UNREPLACED_PLACEHOLDER = /^<[A-Z0-9_]+>$/;

/** Builds the footer from the raw `paymentInstructions` value of the environment file (anything that is not a usable list gives the neutral line). */
export function buildPaymentFooter(raw: unknown): PaymentFooter {
  const lines = Array.isArray(raw)
    ? raw
        .filter((line): line is string => typeof line === 'string')
        .map(line => line.trim())
        .filter(line => line.length > 0 && !UNREPLACED_PLACEHOLDER.test(line))
    : [];
  return { title: PAYMENT_TITLE, lines: lines.length > 0 ? lines : [NEUTRAL_PAYMENT_LINE] };
}

/** Reads the optional `paymentInstructions` key of an environment file: it is read as an unknown value so a file without the key still compiles. */
export function paymentFooterFromEnvironment(env: object): PaymentFooter {
  return buildPaymentFooter((env as Record<string, unknown>)['paymentInstructions']);
}

export const PAYMENT_FOOTER: PaymentFooter = paymentFooterFromEnvironment(environment);

/** The two PDF fields that carry the footer (same field names and shapes as before the lines moved to the environment file). */
export function pdfFooterFields(footer: PaymentFooter = PAYMENT_FOOTER): { footerTitle: string; footerText: string[] } {
  return { footerTitle: footer.title, footerText: [...footer.lines] };
}
