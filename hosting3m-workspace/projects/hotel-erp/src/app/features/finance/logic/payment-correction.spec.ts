import { describe, expect, it } from 'vitest';
import { correctionEffect, correctionSource, correctionsServed, sameSource, searchBookings, suggestedMethod, validateCorrection } from './payment-correction';

const booking = (extra: object = {}) => ({ id: 7, status: 'checked_out', payment_status: 'paid', total_amount: '1000.00', amount_paid: '1000.00', ...extra });
const pay = (id: number, amount: string, method = 'cash', booking_id = 7) => ({ id, booking_id, amount, method });
const input = (extra: object = {}) => ({ collected: '0', method: '', paidAt: '2026-12-27', reason: 'marcada por error', today: '2026-12-27', ...extra });

describe('payment correction', () => {
  it('reads the booking and its cash records from text amounts, ignoring other bookings and the [{}] marker', () => {
    const s = correctionSource(booking(), [pay(1, '0.10'), pay(2, '0.20', 'transfer'), pay(3, '99', 'cash', 8), {}]);
    expect(s).toMatchObject({ total: 100000, paid: 100000, recorded: 30, byMethod: { cash: 10, transfer: 20, credit_card: 0 } });
  });

  it('uses the corrected method of a payment, as the database does', () => {
    const s = correctionSource(booking(), [pay(1, '500')], [{ id: 1, payment_id: 1, new_method: 'credit_card' }]);
    expect(s.byMethod).toEqual({ cash: 0, transfer: 0, credit_card: 50000 });
  });

  it('booking marked paid without money: only the booking changes and no method or date is asked', () => {
    const s = correctionSource(booking(), []);
    expect(correctionEffect(s, '0')).toEqual({ delta: 0, collected: 0, balance: 1000, status: 'pending', changes: true });
    const r = validateCorrection(s, input({ paidAt: '' }));
    expect(r.ok && r.value).toEqual({ bookingId: 7, correctedTotal: 0, method: 'transfer', paidAt: '2026-12-27', reason: 'marcada por error' });
  });

  it('money received and never recorded needs its method', () => {
    const s = correctionSource(booking(), []);
    expect(validateCorrection(s, input({ collected: '1,000' }))).toEqual({ ok: false, error: 'Elige cómo se cobró el dinero.' });
    const r = validateCorrection(s, input({ collected: '400.50', method: 'cash', paidAt: '2026-12-18' }));
    expect(r.ok && [r.value.correctedTotal, r.value.paidAt, r.effect.delta, r.effect.status, r.effect.balance]).toEqual([400.5, '2026-12-18', 400.5, 'partial', 599.5]);
  });

  it('a duplicate is taken out of the method that has it', () => {
    const s = correctionSource(booking(), [pay(1, '1000'), pay(2, '1000')]);
    expect(correctionEffect(s, 1000)!.delta).toBe(-1000);
    expect(suggestedMethod(s, -1000)).toBe('cash');
    expect(validateCorrection(s, input({ collected: 1000, method: 'transfer' })).ok).toBe(false);
    expect(validateCorrection(s, input({ collected: 1000, method: 'cash' })).ok).toBe(true);
    const mixed = correctionSource(booking(), [pay(1, '400'), pay(2, '600', 'transfer')]);
    expect(suggestedMethod(mixed, -1000)).toBe('');
    expect(suggestedMethod(mixed, 100)).toBe('');
    const r = validateCorrection(mixed, input({ collected: 0, method: 'cash' }));
    expect(r.ok ? '' : r.error).toContain('En efectivo solo hay $400.00');
  });

  it('refuses what the database refuses', () => {
    const s = correctionSource(booking(), [pay(1, '500')]);
    const bad = (extra: object, src = s) => { const r = validateCorrection(src, input({ method: 'cash', ...extra })); return r.ok ? 'ok' : r.error; };
    expect(bad({ collected: '' })).toMatch(/cuánto se cobró/);
    expect(bad({ collected: '-1' })).toMatch(/cuánto se cobró/);
    expect(bad({ collected: '1000.01' })).toMatch(/mayor al total/);
    expect(bad({ reason: '  abc ' })).toMatch(/motivo/);
    expect(bad({ reason: 'a'.repeat(301) })).toMatch(/300/);
    expect(bad({ paidAt: '2026-12-28' })).toMatch(/futura/);
    expect(bad({ paidAt: '2025-12-31' })).toMatch(/anterior/);
    expect(bad({ paidAt: 'x' })).toMatch(/fecha/);
    expect(bad({}, correctionSource(booking({ status: 'cancelled' }), []))).toMatch(/cancelada/);
    expect(bad({ collected: '1000' }, correctionSource(booking(), [pay(1, '1000')]))).toMatch(/nada que corregir/);
  });

  it('a legacy booking marked paid with no amount is corrected even when the cash records are right', () => {
    const s = correctionSource(booking({ amount_paid: null }), [pay(1, '1000')]);
    expect(correctionEffect(s, 1000)).toMatchObject({ delta: 0, changes: true, status: 'paid' });
  });

  it('notices a change between two reads', () => {
    const a = correctionSource(booking(), [pay(1, '500')]);
    expect(sameSource(a, correctionSource(booking(), [pay(1, '500.00')]))).toBe(true);
    expect(sameSource(a, correctionSource(booking(), [pay(1, '500'), pay(2, '1')]))).toBe(false);
  });

  it('is offered only when the payments bring the new column', () => {
    expect(correctionsServed(null)).toBe(false);
    expect(correctionsServed([])).toBe(false);
    expect(correctionsServed([pay(1, '1')])).toBe(false);
    expect(correctionsServed([{ ...pay(1, '1'), corrected_total: null }])).toBe(true);
  });

  it('finds a booking by folio, room or guest, newest first and without cancelled ones', () => {
    const list = [
      { id: 5, room_id: 1, hotel_guests_data: { full_name: 'José Pérez' } }, { id: 12, room_id: 2, hotel_guests_data: { full_name: 'Ana' } },
      { id: 30, room_id: 1, hotel_guests_data: { full_name: 'JOSE LUIS' } }, { id: 31, room_id: 1, status: 'cancelled', hotel_guests_data: { full_name: 'Jose' } }];
    const room = (id: unknown) => (id === 1 ? '5' : '12');
    const ids = (q: string) => searchBookings(list, q, room).map(b => b.id);
    expect(ids('jose')).toEqual([30, 5]);
    expect(ids('#5')).toEqual([5, 30]);
    expect(ids('12')).toEqual([12]);
    expect(ids('  ')).toEqual([]);
  });
});
