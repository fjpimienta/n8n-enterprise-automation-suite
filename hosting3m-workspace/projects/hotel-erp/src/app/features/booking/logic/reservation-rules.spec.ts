import { CHECKOUT_AFTER_CHECKIN_TEXT, EDIT_DENIED_TEXT, INVALID_DATES_TEXT, PAST_EDIT_DENIED_TEXT, canModifyReservation, defaultCheckOutDay, nextDayOf, validateReservationDates } from './reservation-rules';

describe('check-out defaults and validation', () => {
  it('default check-out is the next calendar day (month and year ends included)', () => {
    expect(defaultCheckOutDay('2026-12-14')).toBe('2026-12-15');
    expect(nextDayOf('2026-12-31')).toBe('2027-01-01');
    expect(nextDayOf('2028-02-28')).toBe('2028-02-29');
    expect(nextDayOf('bad')).toBe('');
  });
  it('accepts a later check-out day', () => {
    expect(validateReservationDates('2026-12-14', '2026-12-15')).toEqual({ ok: true, checkInDay: '2026-12-14', checkOutDay: '2026-12-15' });
  });
  it('rejects equal or earlier check-out days', () => {
    expect(validateReservationDates('2026-12-14', '2026-12-14')).toEqual({ ok: false, error: CHECKOUT_AFTER_CHECKIN_TEXT });
    expect(validateReservationDates('2026-12-14', '2026-12-10')).toEqual({ ok: false, error: CHECKOUT_AFTER_CHECKIN_TEXT });
  });
  it('rejects missing or unreadable dates', () => {
    expect(validateReservationDates('', '2026-12-15')).toEqual({ ok: false, error: INVALID_DATES_TEXT });
    expect(validateReservationDates('2026-12-14', 'x')).toEqual({ ok: false, error: INVALID_DATES_TEXT });
  });
  it('two real timestamps compare as instants (an hourly stay is valid within a day)', () => {
    expect(validateReservationDates('2026-12-14T10:00:00-06:00', '2026-12-14T12:00:00-06:00').ok).toBe(true);
    expect(validateReservationDates('2026-12-14T12:00:00-06:00', '2026-12-14T10:00:00-06:00').ok).toBe(false);
  });
});

describe('canModifyReservation', () => {
  const today = '2026-12-14';
  it('ADMIN may touch past reservations', () => expect(canModifyReservation('ADMIN', '2026-12-01', today)).toEqual({ ok: true }));
  it('EDITOR may touch reservations that check out today or later', () => {
    expect(canModifyReservation('EDITOR', '2026-12-14', today)).toEqual({ ok: true });
    expect(canModifyReservation('EDITOR', '2026-12-20T00:00:00.000Z', today)).toEqual({ ok: true });
  });
  it('EDITOR cannot touch a reservation whose check-out is before today', () => {
    expect(canModifyReservation('EDITOR', '2026-12-13', today)).toEqual({ ok: false, error: PAST_EDIT_DENIED_TEXT });
  });
  it('EDITOR cannot move a reservation into the past', () => {
    expect(canModifyReservation('EDITOR', '2026-12-20', today, '2026-12-10')).toEqual({ ok: false, error: PAST_EDIT_DENIED_TEXT });
    expect(canModifyReservation('ADMIN', '2026-12-20', today, '2026-12-10')).toEqual({ ok: true });
  });
  it('unknown roles and unreadable dates fail closed', () => {
    expect(canModifyReservation('CUSTOMER', '2026-12-20', today)).toEqual({ ok: false, error: EDIT_DENIED_TEXT });
    expect(canModifyReservation(undefined, '2026-12-20', today)).toEqual({ ok: false, error: EDIT_DENIED_TEXT });
    expect(canModifyReservation('EDITOR', 'garbage', today)).toEqual({ ok: false, error: PAST_EDIT_DENIED_TEXT });
  });
});
