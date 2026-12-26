import { describe, expect, it } from 'vitest';
import { departureLooksForgotten, activityDays, atHour, checkBackdate, dayOfInput, describeDays, isValidDay, missingCaptureDays, paymentDay } from './backdate';

const today = '2026-12-24';

describe('isValidDay / dayOfInput', () => {
  it('accepts real calendar days only', () => {
    expect(isValidDay('2026-12-20')).toBe(true);
    for (const v of ['2026-02-31', '2026-13-01', '20-12-2026', '', null, 5]) expect(isValidDay(v)).toBe(false);
  });
  it('extracts the day of a date or a local date-time', () => {
    expect(dayOfInput('2026-12-20')).toBe('2026-12-20');
    expect(dayOfInput('2026-12-20T15:30')).toBe('2026-12-20');
    expect(dayOfInput('2026-12-20T25:00')).toBe('');
    expect(dayOfInput('garbage')).toBe('');
  });
});

describe('checkBackdate', () => {
  it('lets anyone record today or "now"', () => {
    expect(checkBackdate({ value: '', today, canBackdate: false })).toEqual({ ok: true, day: today, isPast: false });
    expect(checkBackdate({ value: '2026-12-24T09:00', today, canBackdate: false })).toEqual({ ok: true, day: today, isPast: false });
  });
  it('refuses a past day without the permission', () => {
    expect(checkBackdate({ value: '2026-12-21T10:00', today, canBackdate: false })).toMatchObject({ ok: false });
  });
  it('accepts a past day for an admin', () => {
    expect(checkBackdate({ value: '2026-12-21', today, canBackdate: true })).toEqual({ ok: true, day: '2026-12-21', isPast: true });
  });
  it('refuses the future, invalid days and days before the books started', () => {
    for (const value of ['2026-12-25', '2026-02-30', '2025-12-31']) expect(checkBackdate({ value, today, canBackdate: true }).ok).toBe(false);
  });
  it('is fail-closed without tenant', () => {
    for (const tenantId of [null, 0, '', 'x']) expect(checkBackdate({ value: '', today, canBackdate: true, tenantId }).ok).toBe(false);
    expect(checkBackdate({ value: '', today, canBackdate: true, tenantId: 1 }).ok).toBe(true);
  });
});

describe('paymentDay', () => {
  it('uses the chosen day, never a future or malformed one', () => {
    expect(paymentDay('2026-12-21T10:00', today)).toBe('2026-12-21');
    expect(paymentDay('2026-12-30', today)).toBe(today);
    expect(paymentDay('nonsense', today)).toBe(today);
    expect(paymentDay(undefined, today)).toBe(today);
  });
});

describe('atHour', () => {
  it('builds a local date-time', () => {
    expect(atHour('2026-12-21', '15:00')).toBe('2026-12-21T15:00');
    expect(atHour('bad', '15:00')).toBe('');
  });
});

describe('missingCaptureDays', () => {
  const rows = {
    bookings: [
      { check_in: '2026-12-19T10:00:00-06:00', check_out: '2026-12-19T12:00:00-06:00', status: 'checked_out' },
      { check_in: '2026-12-22T16:00:00-06:00', status: 'checked_in' },
      { check_in: '2026-12-23T00:00:00.000Z', status: 'confirmed' },
      { check_in: '2026-12-21T00:00:00.000Z', status: 'cancelled' }
    ],
    payments: [{ paid_at: '2026-12-19' }, { paid_at: '2026-12-22' }]
  };
  it('lists the days with no check-in, check-out or collection', () => {
    expect(missingCaptureDays(activityDays(rows), today, 5)).toEqual(['2026-12-20', '2026-12-21', '2026-12-23']);
  });
  it('ignores future reservations and cancellations as activity', () => {
    expect(activityDays(rows).has('2026-12-23')).toBe(false);
    expect(activityDays(rows).has('2026-12-21')).toBe(false);
  });
  it('never looks before the books started', () => {
    expect(missingCaptureDays(new Set(), '2026-01-03', 7)).toEqual(['2026-01-01', '2026-01-02']);
  });
  it('treats a missing ledger as no payments', () => {
    expect(activityDays({ bookings: [], payments: null }).size).toBe(0);
  });
});

describe('describeDays', () => {
  it('writes a readable Spanish list', () => {
    expect(describeDays([])).toBe('');
    expect(describeDays(['2026-12-20'])).toBe('20 de dic');
    expect(describeDays(['2026-12-20', '2026-12-21', '2026-12-22'])).toBe('20 de dic, 21 de dic y 22 de dic');
  });
});

describe('departureLooksForgotten', () => {
  const stay = (check_out: unknown, check_in: unknown = '2026-12-19T21:00:00.000Z') => ({ check_in, check_out });

  it('flags a stay whose booked departure day already passed', () => {
    expect(departureLooksForgotten(stay('2026-12-23T00:00:00.000Z'), today)).toBe(true);
    expect(departureLooksForgotten(stay('2026-12-23T20:00:00-06:00'), today)).toBe(true);
  });
  it('does not flag a departure on the booked day or earlier, however long the stay', () => {
    expect(departureLooksForgotten(stay('2026-12-24T00:00:00.000Z'), today)).toBe(false);
    expect(departureLooksForgotten(stay('2026-12-26T00:00:00.000Z'), today)).toBe(false);
  });
  it('uses the arrival day when the booked departure is missing or invalid', () => {
    expect(departureLooksForgotten(stay(null), today)).toBe(true);
    expect(departureLooksForgotten(stay('junk', '2026-12-24T09:00:00-06:00'), today)).toBe(false);
    expect(departureLooksForgotten(stay('', ''), today)).toBe(false);
  });
});
