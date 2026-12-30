import { describe, expect, it } from 'vitest';
import {
  HOURLY_GUEST_NAME, HOURLY_PRESETS, StayInput, addHoursLocal, defaultCheckOut, defaultGuestName, formatLocal, localToMs,
  nextDay, nightCheckOutMs, normalizeHours, nowInMexico, stayTimestamps, toStoredTimestamp, validateStay
} from './stay-capture';

const base: StayInput = {
  mode: 'night', arrival: '2026-12-13T15:00', checkOut: '2026-12-14', hours: 2, total: 900,
  now: '2026-12-13T15:00', checkOutEditable: true, tenantId: 1
};
const codes = (r: { errors: { code: string }[]; warnings: { code: string }[] }) => [r.errors.map(e => e.code), r.warnings.map(w => w.code)];

describe('CDMX clock', () => {
  it('formats an instant in Mexico City, not in the browser zone', () => {
    expect(formatLocal(new Date('2026-12-14T00:30:00Z'))).toBe('2026-12-13T18:30'); // after 18:00 local the UTC date is already tomorrow
    expect(nowInMexico(new Date('2026-12-14T05:59:00Z'))).toBe('2026-12-13T23:59');
    expect(nowInMexico(new Date('2026-12-14T06:00:00Z'))).toBe('2026-12-14T00:00');
  });
  it('round-trips a local value', () => expect(formatLocal(new Date(localToMs('2026-12-13T09:05')))).toBe('2026-12-13T09:05'));
  it('rejects invalid local values', () => {
    for (const v of ['', 'x', '2026-02-31T10:00', '2026-12-13T24:00', '2026-12-13', null, undefined]) expect(localToMs(v)).toBeNaN();
  });
  it('stores with the explicit CDMX offset', () => {
    expect(toStoredTimestamp('2026-12-13T15:30')).toBe('2026-12-13T15:30:00-06:00');
    expect(() => toStoredTimestamp('nope')).toThrow();
  });
});

describe('default check-out', () => {
  it('night: the next day', () => expect(defaultCheckOut('night', '2026-12-13T15:00')).toBe('2026-12-14'));
  it('night: month and year end', () => {
    expect(nextDay('2026-12-31')).toBe('2027-01-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
    expect(defaultCheckOut('night', '2026-12-31T23:50')).toBe('2027-01-01');
  });
  it('night: an arrival just after midnight still means tomorrow of that day', () =>
    expect(defaultCheckOut('night', '2026-12-13T00:20')).toBe('2026-12-14'));
  it('hourly presets add 1, 2 and 3 hours the same day', () => {
    expect(HOURLY_PRESETS).toEqual([1, 2, 3]);
    expect(HOURLY_PRESETS.map(h => defaultCheckOut('hourly', '2026-12-13T10:15', h))).toEqual(['2026-12-13T11:15', '2026-12-13T12:15', '2026-12-13T13:15']);
  });
  it('hourly after 6 pm stays on the CDMX day (UTC date is already tomorrow)', () =>
    expect(defaultCheckOut('hourly', '2026-12-13T18:30', 2)).toBe('2026-12-13T20:30'));
  it('hourly that crosses midnight rolls over to the next day', () => {
    expect(defaultCheckOut('hourly', '2026-12-13T23:30', 2)).toBe('2026-12-14T01:30');
    expect(addHoursLocal('2026-12-31T23:00', 3)).toBe('2027-01-01T02:00');
  });
  it('hourly from an invalid arrival gives nothing', () => expect(defaultCheckOut('hourly', 'bad', 2)).toBe(''));
  it('normalizes hours', () => {
    expect(normalizeHours('3')).toBe(3);
    expect(normalizeHours(0)).toBe(2);
    expect(normalizeHours(99)).toBe(12);
    expect(normalizeHours(NaN)).toBe(2);
  });
});

describe('guest name', () => {
  it('fills "Descanso" only when empty and hourly', () => {
    expect(defaultGuestName('hourly', '')).toBe(HOURLY_GUEST_NAME);
    expect(defaultGuestName('hourly', '  ')).toBe(HOURLY_GUEST_NAME);
    expect(defaultGuestName('hourly', 'Juan Pérez')).toBe('Juan Pérez');
    expect(defaultGuestName('night', '')).toBe('');
  });
});

describe('validateStay', () => {
  it('accepts a normal night stay', () => expect(codes(validateStay(base))).toEqual([[], []]));
  it('is fail-closed without tenant', () => {
    for (const tenantId of [null, undefined, '', 0]) expect(validateStay({ ...base, tenantId }).errors.map(e => e.code)).toContain('no_tenant');
  });
  it('rejects an arrival in the future and an unreadable one', () => {
    expect(validateStay({ ...base, arrival: '2026-12-13T15:01' }).errors.map(e => e.code)).toContain('future_arrival');
    expect(validateStay({ ...base, arrival: '' }).errors.map(e => e.code)).toContain('bad_arrival');
  });
  it('flags a late capture without blocking it', () => {
    const r = validateStay({ ...base, arrival: '2026-12-11T20:00', checkOut: '2026-12-12' });
    expect(r.canSubmit).toBe(true);
    expect(r.warnings.map(w => w.code)).toContain('late_capture');
  });
  it('late capture of an hourly rental days ago warns that the room will stay occupied', () => {
    const r = validateStay({ ...base, mode: 'hourly', arrival: '2026-12-11T20:00', checkOut: '2026-12-11T22:00', total: 250 });
    expect(r.canSubmit).toBe(true);
    expect(r.warnings.map(w => w.code)).toEqual(expect.arrayContaining(['late_capture', 'checkout_already_passed']));
  });
  it('blocks a check-out that is not after the arrival', () => {
    expect(validateStay({ ...base, checkOut: '2026-12-13', arrival: '2026-12-13T15:00' }).errors.map(e => e.code)).toContain('checkout_not_after_arrival');
    expect(validateStay({ ...base, mode: 'hourly', checkOut: '2026-12-13T15:00', total: 250 }).canSubmit).toBe(false);
    expect(validateStay({ ...base, mode: 'hourly', checkOut: '2026-12-13T14:00', total: 250 }).canSubmit).toBe(false);
  });
  it('only warns about the check-out when it belongs to an existing reservation', () => {
    const r = validateStay({ ...base, checkOut: '2026-12-13', checkOutEditable: false });
    expect(r.canSubmit).toBe(true);
    expect(r.warnings.map(w => w.code)).toContain('checkout_not_after_arrival');
  });
  it('a night check-out date stands for 11:00 (owner, 2026-12-30): arriving that day at 11:00 or later is not a stay', () => {
    expect(nightCheckOutMs('2026-12-14')).toBe(localToMs('2026-12-14T11:00'));
    const r = validateStay({ ...base, arrival: '2026-12-13T11:30', now: '2026-12-13T11:30', checkOut: '2026-12-13' });
    expect(r.errors.map(e => e.code)).toContain('checkout_not_after_arrival');
  });
  it('warns, without blocking, when a night stay ends less than 5 minutes after arrival', () => {
    const r = validateStay({ ...base, arrival: '2026-12-13T10:57', now: '2026-12-13T10:57', checkOut: '2026-12-13' });
    expect(r.canSubmit).toBe(true);
    expect(r.warnings.map(w => w.code)).toContain('night_too_short');
  });
  it('warns when the total is under $400 and the stay is not hourly', () => {
    expect(validateStay({ ...base, total: 250 }).warnings.map(w => w.code)).toContain('cheap_night');
    expect(validateStay({ ...base, total: 399.99 }).warnings.map(w => w.code)).toContain('cheap_night');
  });
  it('keeps the KPI rule: 400 and courtesy (0) are not flagged', () => {
    expect(validateStay({ ...base, total: 400 }).warnings.map(w => w.code)).not.toContain('cheap_night');
    expect(validateStay({ ...base, total: 0 }).warnings.map(w => w.code)).not.toContain('cheap_night');
    expect(validateStay({ ...base, total: '' }).warnings.map(w => w.code)).not.toContain('cheap_night');
  });
  it('an hourly rental at a normal price is accepted without the cheap-night warning', () => {
    const r = validateStay({ ...base, mode: 'hourly', checkOut: '2026-12-13T17:00', total: 250 });
    expect(codes(r)).toEqual([[], []]);
  });
  it('warns when an hourly rental is priced as a night', () =>
    expect(validateStay({ ...base, mode: 'hourly', checkOut: '2026-12-13T17:00', total: 900 }).warnings.map(w => w.code)).toContain('expensive_hourly'));
  it('validates the hours', () => {
    for (const hours of [0, 13, 1.5, NaN]) expect(validateStay({ ...base, mode: 'hourly', hours, checkOut: '2026-12-13T17:00', total: 250 }).errors.map(e => e.code)).toContain('bad_hours');
  });
  it('around midnight: an hourly rental from 23:30 to 01:30 is valid', () => {
    const r = validateStay({ ...base, mode: 'hourly', arrival: '2026-12-13T23:30', now: '2026-12-13T23:30', checkOut: '2026-12-14T01:30', total: 250 });
    expect(codes(r)).toEqual([[], []]);
  });
  it('a bad check-out is an error', () => expect(validateStay({ ...base, checkOut: '' }).errors.map(e => e.code)).toContain('bad_checkout'));
});

describe('stayTimestamps', () => {
  it('hourly sends two real timestamps', () =>
    expect(stayTimestamps('hourly', '2026-12-13T18:30', '2026-12-13T20:30')).toEqual({ check_in: '2026-12-13T18:30:00-06:00', check_out: '2026-12-13T20:30:00-06:00' }));
  it('night keeps the date-only check-out', () =>
    expect(stayTimestamps('night', '2026-12-13T18:30', '2026-12-14')).toEqual({ check_in: '2026-12-13T18:30:00-06:00', check_out: '2026-12-14' }));
  it('stored hourly stay is 2 hours long', () => {
    const s = stayTimestamps('hourly', '2026-12-13T23:30', '2026-12-14T01:30');
    expect(Date.parse(s.check_out) - Date.parse(s.check_in)).toBe(2 * 3600_000);
  });
});
