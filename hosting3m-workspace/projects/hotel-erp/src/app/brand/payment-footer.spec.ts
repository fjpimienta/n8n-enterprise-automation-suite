import { describe, expect, it } from 'vitest';
import { NEUTRAL_PAYMENT_LINE, buildPaymentFooter, paymentFooterFromEnvironment, pdfFooterFields } from './payment-footer';

// Fictional fixtures only: no real name, tax id or account.
const LINES = ['Pagos a nombre de: Titular Ficticio', 'Banco Ejemplo | Referencia: EJEMPLO-1'];

describe('buildPaymentFooter', () => {
  it('prints the configured lines, in order, under the same title', () => {
    const footer = buildPaymentFooter(LINES);
    expect(footer.title).toBe('Forma de Pago');
    expect(footer.lines).toEqual(LINES);
  });

  it('trims the lines and drops empty ones', () => {
    expect(buildPaymentFooter(['  línea uno  ', '', '   ']).lines).toEqual(['línea uno']);
  });

  it.each([undefined, null, [], [''], ['   '], 'una cadena', 42, { 0: 'x' }, [1, 2], [null]])('gives the neutral line for %j', raw => {
    expect(buildPaymentFooter(raw).lines).toEqual([NEUTRAL_PAYMENT_LINE]);
  });

  it('gives the neutral line when every line is an unreplaced placeholder', () => {
    expect(buildPaymentFooter(['<PAYMENT_INSTRUCTION_LINE_1>', '<PAYMENT_INSTRUCTION_LINE_2>']).lines).toEqual([NEUTRAL_PAYMENT_LINE]);
  });

  it('keeps the real lines and drops only the placeholders when they are mixed', () => {
    expect(buildPaymentFooter([LINES[0], '<PAYMENT_INSTRUCTION_LINE_2>']).lines).toEqual([LINES[0]]);
  });
});

describe('pdfFooterFields', () => {
  it('feeds the PDF with the title and a copy of the lines (the same two fields as before)', () => {
    const footer = buildPaymentFooter(LINES);
    const fields = pdfFooterFields(footer);
    expect(fields).toEqual({ footerTitle: 'Forma de Pago', footerText: LINES });
    expect(fields.footerText).not.toBe(footer.lines);
  });

  it('shows the neutral line when the footer comes from nothing', () => {
    expect(pdfFooterFields(buildPaymentFooter(undefined))).toEqual({ footerTitle: 'Forma de Pago', footerText: [NEUTRAL_PAYMENT_LINE] });
  });
});

describe('paymentFooterFromEnvironment (the key of the environment file)', () => {
  it('uses the lines of the environment file when the key is set', () => {
    expect(paymentFooterFromEnvironment({ production: true, paymentInstructions: LINES }).lines).toEqual(LINES);
  });

  it('uses the neutral line when the environment file has no such key', () => {
    expect(paymentFooterFromEnvironment({ production: true }).lines).toEqual([NEUTRAL_PAYMENT_LINE]);
  });

  it('uses the neutral line when the key is an empty list', () => {
    expect(paymentFooterFromEnvironment({ production: true, paymentInstructions: [] }).lines).toEqual([NEUTRAL_PAYMENT_LINE]);
  });

  it('shows the configured lines in the PDF fields, and the neutral line without the key', () => {
    expect(pdfFooterFields(paymentFooterFromEnvironment({ paymentInstructions: LINES }))).toEqual({ footerTitle: 'Forma de Pago', footerText: LINES });
    expect(pdfFooterFields(paymentFooterFromEnvironment({}))).toEqual({ footerTitle: 'Forma de Pago', footerText: [NEUTRAL_PAYMENT_LINE] });
  });
});

describe('the environment files of the repository', () => {
  it('give the demo configuration the neutral line, and the template placeholders only', async () => {
    const demo = (await import('../../environments/environment.demo')).environment;
    expect(paymentFooterFromEnvironment(demo).lines).toEqual([NEUTRAL_PAYMENT_LINE]);
    const example = (await import('../../environments/environment.example')).environment;
    expect(example.paymentInstructions).toEqual(['<PAYMENT_INSTRUCTION_LINE_1>', '<PAYMENT_INSTRUCTION_LINE_2>']);
    expect(paymentFooterFromEnvironment(example).lines).toEqual([NEUTRAL_PAYMENT_LINE]);
  });
});
