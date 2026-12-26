import { describe, expect, it } from 'vitest';
import { defaultTimes, paymentStatusOf, pendingBookings, validateCompletedStay } from './backfill';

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
    expect(defaultTimes('2026-12-31')).toEqual({ arrival: '2026-12-31T15:00', departure: '2027-01-01T12:00' });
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
