import { describe, expect, it } from 'vitest';
import {
  EXTRA_CHARGE_CONCEPTS, ExtraChargeInput, MAX_EXTRA_CHARGE, appendChargeNote, canAddExtraCharge, chargeNoteLine, cleanReason,
  conceptLabel, extraChargeWarnings, isChargeable, newBalanceAfter, newTotalAfter, paymentStatusFor, validateExtraCharge
} from './extra-charge';

const ok: ExtraChargeInput = { amount: '100', concept: 'extra_hours', reason: 'Se quedó 1 hora más', currentTotal: 250, bookingStatus: 'checked_in', tenantId: 1, role: 'EDITOR' };

describe('validateExtraCharge', () => {
  it('accepts a valid charge and cleans the reason', () =>
    expect(validateExtraCharge({ ...ok, reason: '  Se quedó   1 hora\nmás ' })).toEqual({ ok: true, value: { amount: 100, concept: 'extra_hours', reason: 'Se quedó 1 hora más' } }));
  it('rejects zero, negative, unreadable and oversized amounts', () => {
    for (const amount of ['0', '-5', '', 'abc']) expect(validateExtraCharge({ ...ok, amount }).ok).toBe(false);
    expect(validateExtraCharge({ ...ok, amount: MAX_EXTRA_CHARGE }).ok).toBe(true);
    expect(validateExtraCharge({ ...ok, amount: MAX_EXTRA_CHARGE + 0.01 }).ok).toBe(false);
  });
  it('requires a known concept', () => {
    for (const concept of ['', undefined, 'discount']) expect(validateExtraCharge({ ...ok, concept }).ok).toBe(false);
    expect(validateExtraCharge({ ...ok, concept: 'other' }).ok).toBe(true);
  });
  it('requires a short reason', () => {
    for (const reason of ['', '   ', 'ok', null, '\n\t']) expect(validateExtraCharge({ ...ok, reason }).ok).toBe(false);
    expect(validateExtraCharge({ ...ok, reason: 'x'.repeat(201) }).ok).toBe(false);
    expect(validateExtraCharge({ ...ok, reason: 'x'.repeat(200) }).ok).toBe(true);
  });
  it('is fail-closed without tenant', () => {
    for (const tenantId of [null, undefined, '', 0, 'x']) expect(validateExtraCharge({ ...ok, tenantId }).ok).toBe(false);
  });
  it('only ADMIN and EDITOR may charge; unknown roles are denied', () => {
    expect(canAddExtraCharge('admin')).toBe(true);
    expect(canAddExtraCharge(' EDITOR ')).toBe(true);
    for (const role of ['VIEWER', '', null, undefined, 'constructor', 42]) {
      expect(canAddExtraCharge(role)).toBe(false);
      expect(validateExtraCharge({ ...ok, role }).ok).toBe(false);
    }
  });
  it('refuses closed or cancelled bookings', () => {
    for (const bookingStatus of ['cancelled', 'checked_out', '', undefined]) expect(validateExtraCharge({ ...ok, bookingStatus }).ok).toBe(false);
    for (const bookingStatus of ['checked_in', 'confirmed', 'pending']) expect(isChargeable(bookingStatus)).toBe(true);
  });
});

describe('totals', () => {
  it('adds in cents', () => {
    expect(newTotalAfter(0.1, 0.2)).toBe(0.3);
    expect(newTotalAfter('250.00', 100)).toBe(350);
    expect(newTotalAfter(undefined, 100)).toBe(100);
  });
  it('the new balance is what the payment modal will cap at', () => {
    expect(newBalanceAfter(250, 250, 100)).toBe(100);
    expect(newBalanceAfter('250', '100', 100)).toBe(250);
    expect(newBalanceAfter(250, 400, 0)).toBe(0);
  });
  it('payment status follows the new total', () => {
    expect(paymentStatusFor(350, 250)).toBe('partial');
    expect(paymentStatusFor(350, 350)).toBe('paid');
    expect(paymentStatusFor(350, 0)).toBe('pending');
    expect(paymentStatusFor(0, 0)).toBe('pending');
  });
});

describe('hourly warning (KPI rule untouched)', () => {
  it('warns when an hourly rental reaches 400', () => {
    expect(extraChargeWarnings(300, 100).map(w => w.code)).toEqual(['hourly_becomes_night']);
    expect(extraChargeWarnings('250', '150.5')[0].message).toContain('$400.50');
  });
  it('does not warn while it stays under 400', () => expect(extraChargeWarnings(250, 100)).toEqual([]));
  it('does not warn for a night stay (already 400 or more) or a courtesy (0)', () => {
    expect(extraChargeWarnings(900, 100)).toEqual([]);
    expect(extraChargeWarnings(400, 100)).toEqual([]);
    expect(extraChargeWarnings(0, 500)).toEqual([]);
  });
  it('ignores unreadable amounts', () => expect(extraChargeWarnings(250, 'x')).toEqual([]));
});

describe('notes', () => {
  const v = { amount: 100, concept: 'extra_hours' as const, reason: 'Una hora más' };
  it('writes the line with the CDMX time (after 6 pm the UTC day is already tomorrow)', () =>
    expect(chargeNoteLine(v, new Date('2026-12-14T00:30:00Z'))).toBe('[Cargo extra 2026-12-13 18:30 CDMX] Horas extra $100.00: Una hora más'));
  it('appends without losing previous notes', () => {
    const now = new Date('2026-12-13T21:05:00Z');
    expect(appendChargeNote('Pago en recepción', v, now)).toBe('Pago en recepción\n[Cargo extra 2026-12-13 15:05 CDMX] Horas extra $100.00: Una hora más');
    expect(appendChargeNote(null, v, now).startsWith('[Cargo extra')).toBe(true);
  });
  it('cleans reasons and labels concepts', () => {
    expect(cleanReason('a\u0000b\n c')).toBe('a b c');
    expect(EXTRA_CHARGE_CONCEPTS.map(c => c.label)).toEqual(['Horas extra', 'Otro']);
    expect(conceptLabel('zzz')).toBe('Otro');
  });
});
