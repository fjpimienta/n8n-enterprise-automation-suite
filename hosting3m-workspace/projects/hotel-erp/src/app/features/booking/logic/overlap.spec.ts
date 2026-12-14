import { findConflicts, overlapsAny, stayOverlap, blocksRoom } from './overlap';

// Real-time stays are stored with the CDMX offset; date-only ones as plain dates (00:00 UTC).
const real = (ci: string, co: string, o: Record<string, unknown> = {}) => ({ id: 1, room_id: 5, status: 'confirmed', total_amount: 1000, check_in: ci, check_out: co, ...o });
const dated = (ci: string, co: string, o: Record<string, unknown> = {}) => real(ci, co, o);

describe('stayOverlap', () => {
  describe('both with real times (instants)', () => {
    it('overlap -> time-overlap', () => {
      expect(stayOverlap(real('2026-12-10T15:00:00-06:00', '2026-12-12T12:00:00-06:00'), real('2026-12-11T15:00:00-06:00', '2026-12-13T12:00:00-06:00', { id: 2 }))).toBe('time-overlap');
    });
    it('same-day turnover (out 12:00, in 15:00) does not clash', () => {
      expect(stayOverlap(real('2026-12-10T15:00:00-06:00', '2026-12-12T12:00:00-06:00'), real('2026-12-12T15:00:00-06:00', '2026-12-13T12:00:00-06:00', { id: 2 }))).toBeNull();
    });
    it('a plain-date check-out counts as 12:00: a real arrival at 18:00 that day does not clash', () => {
      expect(stayOverlap(real('2026-12-10T15:00:00-06:00', '2026-12-12'), real('2026-12-12T18:00:00-06:00', '2026-12-13', { id: 2 }))).toBeNull();
    });
    it('same-day turnover is not a clash even for an early arrival (they share no night; same criterion as the KPIs)', () => {
      expect(stayOverlap(real('2026-12-10T15:00:00-06:00', '2026-12-12'), real('2026-12-12T10:00:00-06:00', '2026-12-13', { id: 2 }))).toBeNull();
    });
    it('a plain-date check-out counts as 12:00 for stays that do share a night', () => {
      // A: nights 10, 11, 12 (out 12:00 on the 13th); B arrives on the 12th at 10:00 -> overlaps A until 12:00 of the 13th.
      expect(stayOverlap(real('2026-12-10T15:00:00-06:00', '2026-12-13'), real('2026-12-12T10:00:00-06:00', '2026-12-14', { id: 2 }))).toBe('time-overlap');
      expect(stayOverlap(real('2026-12-10T15:00:00-06:00', '2026-12-13'), real('2026-12-13T10:00:00-06:00', '2026-12-14', { id: 2 }))).toBeNull();
    });
    it('is symmetric', () => {
      const a = real('2026-12-10T15:00:00-06:00', '2026-12-12T12:00:00-06:00');
      const b = real('2026-12-11T15:00:00-06:00', '2026-12-13T12:00:00-06:00', { id: 2 });
      expect(stayOverlap(b, a)).toBe(stayOverlap(a, b));
    });
  });

  describe('date-only entries (a shared night is a clash)', () => {
    it('share a night -> date-only', () => {
      expect(stayOverlap(dated('2026-12-10', '2026-12-12'), dated('2026-12-11', '2026-12-13', { id: 2 }))).toBe('date-only');
    });
    it('back to back (out day = in day) does not clash', () => {
      expect(stayOverlap(dated('2026-12-10', '2026-12-12'), dated('2026-12-12', '2026-12-14', { id: 2 }))).toBeNull();
    });
    it('date-only against a real stay that shares a night clashes', () => {
      expect(stayOverlap(dated('2026-12-10', '2026-12-12'), real('2026-12-11T20:00:00-06:00', '2026-12-13T12:00:00-06:00', { id: 2 }))).toBe('date-only');
    });
    it('midnight UTC timestamps are date-only too', () => {
      expect(stayOverlap(dated('2026-12-10T00:00:00.000Z', '2026-12-12T00:00:00.000Z'), dated('2026-12-11', '2026-12-13', { id: 2 }))).toBe('date-only');
    });
    it('same day in and out counts as one night', () => {
      expect(stayOverlap(dated('2026-12-10', '2026-12-10'), dated('2026-12-10', '2026-12-11', { id: 2 }))).toBe('date-only');
    });
  });

  describe('hourly stays (0 < total < 400)', () => {
    const hourly = (ci: string, co: string) => real(ci, co, { id: 9, total_amount: 250 });
    it('two hourly stays: only real instants', () => {
      expect(stayOverlap(hourly('2026-12-14T10:00:00-06:00', '2026-12-14T12:00:00-06:00'), hourly('2026-12-14T12:00:00-06:00', '2026-12-14T13:00:00-06:00'))).toBeNull();
      expect(stayOverlap(hourly('2026-12-14T10:00:00-06:00', '2026-12-14T12:00:00-06:00'), hourly('2026-12-14T11:00:00-06:00', '2026-12-14T13:00:00-06:00'))).toBe('time-overlap');
    });
    it('against a date-only night stay it uses the 15:00 to 12:00 window', () => {
      const night = dated('2026-12-14', '2026-12-15');
      expect(stayOverlap(hourly('2026-12-14T10:00:00-06:00', '2026-12-14T12:00:00-06:00'), night)).toBeNull();   // before 15:00
      expect(stayOverlap(hourly('2026-12-14T14:00:00-06:00', '2026-12-14T16:00:00-06:00'), night)).toBe('time-overlap'); // crosses 15:00
      expect(stayOverlap(hourly('2026-12-15T12:00:00-06:00', '2026-12-15T14:00:00-06:00'), night)).toBeNull();   // after the 12:00 check-out
      expect(stayOverlap(hourly('2026-12-15T10:00:00-06:00', '2026-12-15T11:30:00-06:00'), night)).toBe('time-overlap'); // before 12:00 of the out day
    });
  });

  it('a stay with unreadable dates never clashes', () => {
    expect(stayOverlap(dated('', ''), dated('2026-12-10', '2026-12-12'))).toBeNull();
    expect(stayOverlap(dated('nope', 'nope'), dated('2026-12-10', '2026-12-12'))).toBeNull();
  });
});

describe('findConflicts', () => {
  const existing = [
    real('2026-12-10', '2026-12-12', { id: 1 }),
    real('2026-12-10', '2026-12-12', { id: 2, status: 'cancelled' }),
    real('2026-12-10', '2026-12-12', { id: 3, status: 'checked_out' }),
    real('2026-12-10', '2026-12-12', { id: 4, room_id: 6 }),
    real('2026-12-12', '2026-12-14', { id: 5 })
  ];
  const candidate = { room_id: 5, check_in: '2026-12-11', check_out: '2026-12-13' };

  it('same room only; cancelled and checked_out never block', () => {
    expect(findConflicts(candidate, existing).map(r => r.id)).toEqual([1, 5]);
  });
  it('the reservation being edited does not conflict with itself', () => {
    expect(findConflicts(candidate, existing, { ignoreId: 1 }).map(r => r.id)).toEqual([5]);
    expect(findConflicts(candidate, existing, { ignoreId: '5' }).map(r => r.id)).toEqual([1]);
  });
  it('overlapsAny and blocksRoom', () => {
    expect(overlapsAny(candidate, existing)).toBe(true);
    expect(overlapsAny({ room_id: 5, check_in: '2026-12-20', check_out: '2026-12-21' }, existing)).toBe(false);
    expect(['pending', 'confirmed', 'checked_in', ' CONFIRMED '].map(blocksRoom)).toEqual([true, true, true, true]);
    expect(['cancelled', 'checked_out', '', undefined].map(blocksRoom)).toEqual([false, false, false, false]);
  });
});
