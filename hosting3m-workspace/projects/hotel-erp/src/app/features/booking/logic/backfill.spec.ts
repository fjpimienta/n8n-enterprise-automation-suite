import { describe, expect, it } from 'vitest';
import { appendNoShowNote, arrivalOf, defaultDeparture, defaultTimes, noShowRefusal, paymentStatusOf, pendingBookings, validateCompletedStay } from './backfill';

const ok = {
  roomId: 5, guestName: 'Descanso', arrival: '2026-12-20T15:00', departure: '2026-12-21T12:00', total: '800', paid: '800',
  method: 'cash', now: '2026-12-24T09:00', tenantId: 1, canBackdate: true
};

describe('validateCompletedStay', () => {
  it('accepts a finished stay and dates the collection on the arrival day', () => {
    const r = validateCompletedStay(ok);
    expect(r).toEqual({ ok: true, value: {
      roomId: 5, guestName: 'Descanso', guestId: null, checkIn: '2026-12-20T15:00:00-06:00', checkOut: '2026-12-21T12:00:00-06:00',
      total: 800, paid: 800, method: 'cash', paidAt: '2026-12-20'
    } });
  });
  it('allows a stay with nothing collected and no method', () => {
    expect(validateCompletedStay({ ...ok, paid: '', method: '' })).toMatchObject({ ok: true, value: { paid: 0, method: null } });
  });
  it('refuses without permission or company (fail-closed)', () => {
    expect(validateCompletedStay({ ...ok, canBackdate: false }).ok).toBe(false);
    for (const tenantId of [null, 0, '', 'x']) expect(validateCompletedStay({ ...ok, tenantId }).ok).toBe(false);
  });
  it('refuses missing room or guest', () => {
    expect(validateCompletedStay({ ...ok, roomId: '' }).ok).toBe(false);
    expect(validateCompletedStay({ ...ok, guestName: '  ' }).ok).toBe(false);
  });
  it('keeps the registered guest that was picked and refuses a broken id', () => {
    expect(validateCompletedStay({ ...ok, guestId: '33' })).toMatchObject({ ok: true, value: { guestId: 33 } });
    for (const guestId of [0, -1, 'x', 1.5]) expect(validateCompletedStay({ ...ok, guestId }).ok).toBe(false);
  });
  it('refuses bad, inverted or future times', () => {
    expect(validateCompletedStay({ ...ok, arrival: 'x' }).ok).toBe(false);
    expect(validateCompletedStay({ ...ok, departure: '2026-12-20T15:00' }).ok).toBe(false);
    expect(validateCompletedStay({ ...ok, departure: '2026-12-25T12:00' }).ok).toBe(false);
  });
  it('refuses bad money', () => {
    expect(validateCompletedStay({ ...ok, total: 'abc' }).ok).toBe(false);
    expect(validateCompletedStay({ ...ok, total: '-1' }).ok).toBe(false);
    expect(validateCompletedStay({ ...ok, paid: '900' }).ok).toBe(false);
    expect(validateCompletedStay({ ...ok, method: 'bitcoin' }).ok).toBe(false);
  });
});

describe('defaults and status', () => {
  it('suggests a night: 15:00 in, 12:00 next day out', () => {
    expect(defaultTimes('2026-12-31', '2027-01-05T09:00')).toEqual({ arrival: '2026-12-31T15:00', departure: '2027-01-01T12:00' });
  });
  it('capturing yesterday before noon leaves the departure empty, and saving asks for it', () => {
    const t = defaultTimes('2026-12-25', '2026-12-26T09:00');
    expect(t).toEqual({ arrival: '2026-12-25T15:00', departure: '' });
    expect(defaultTimes('2026-12-25', '2026-12-26T12:00').departure).toBe('2026-12-26T12:00');
    expect(validateCompletedStay({ ...ok, ...t, now: '2026-12-26T09:00' })).toMatchObject({ ok: false, error: expect.stringMatching(/cuándo salió.*check-in/) });
    // The same stay with its real departure, this morning, is accepted.
    expect(validateCompletedStay({ ...ok, ...t, departure: '2026-12-26T08:30', now: '2026-12-26T09:00' }).ok).toBe(true);
  });
  it('never suggests a departure before the arrival', () => {
    expect(defaultDeparture('2026-12-25T15:00', '2026-12-25', '2026-12-26T13:00')).toBe('2026-12-26T12:00');
    expect(defaultDeparture('2026-12-25T15:00', '2026-12-25', '2026-12-26T09:00')).toBe('');
    expect(defaultDeparture('2026-12-23T15:00', '2026-12-25', '2026-12-26T09:00')).toBe('2026-12-25T12:00');
  });
  it('reads the local arrival of a booking stored with or without time', () => {
    expect(arrivalOf('2026-12-25T00:00:00.000Z')).toBe('2026-12-25T15:00');
    expect(arrivalOf('2026-12-26T02:30:00.000Z')).toBe('2026-12-25T20:30');
    expect(arrivalOf(null)).toBe('');
  });
  it('derives the payment status', () => {
    expect(paymentStatusOf(800, 800)).toBe('paid');
    expect(paymentStatusOf(800, 100)).toBe('partial');
    expect(paymentStatusOf(800, 0)).toBe('pending');
    expect(paymentStatusOf(0, 0)).toBe('pending');
  });
});

describe('pendingBookings', () => {
  const rows = [
    { id: 1, id_company: 1, status: 'checked_in', check_in: '2026-12-20T15:00:00-06:00' },
    { id: 2, id_company: 1, status: 'confirmed', check_in: '2026-12-21' },
    { id: 3, id_company: 1, status: 'confirmed', check_in: '2026-12-26' },
    { id: 4, id_company: 2, status: 'checked_in', check_in: '2026-12-20' },
    { id: 5, id_company: 1, status: 'cancelled', check_in: '2026-12-20' },
    {}
  ];
  it('offers in-house stays and past reservations of the active company only', () => {
    const r = pendingBookings(rows, '2026-12-24', 1);
    expect(r.inHouse.map(x => x.id)).toEqual([1]);
    expect(r.missedArrivals.map(x => x.id)).toEqual([2]);
  });
});

describe('noShowRefusal', () => {
  const b = { id: 2, status: 'pending', check_in: '2026-12-19', payment_status: 'pending', amount_paid: '0', total_amount: '900' };
  it('allows a past arrival without payments, confirmed or pending', () => {
    expect(noShowRefusal(b, '2026-12-27')).toBe('');
    expect(noShowRefusal({ ...b, status: 'confirmed' }, '2026-12-27', [])).toBe('');
  });
  it('refuses any sign of money: amount, payment status or ledger rows', () => {
    for (const o of [{ amount_paid: '100' }, { payment_status: 'paid' }, { payment_status: 'partial' }]) {
      expect(noShowRefusal({ ...b, ...o }, '2026-12-27')).toMatch(/pagos registrados/);
    }
    expect(noShowRefusal(b, '2026-12-27', [{ amount: '50' }])).toMatch(/pagos registrados/);
  });
  it('refuses today, the future, an unreadable date and other statuses', () => {
    for (const check_in of ['2026-12-27', '2026-12-28', null]) expect(noShowRefusal({ ...b, check_in }, '2026-12-27')).toMatch(/todavía no pasa/);
    for (const status of ['checked_in', 'checked_out', 'cancelled', '']) expect(noShowRefusal({ ...b, status }, '2026-12-27')).toMatch(/cambió de estado/);
  });
  it('keeps the previous notes', () => {
    expect(appendNoShowNote('Llega tarde', '2026-12-27')).toBe('Llega tarde\n[No llegó: cerrada el 2026-12-27]');
    expect(appendNoShowNote(null, '2026-12-27')).toBe('[No llegó: cerrada el 2026-12-27]');
  });
});
