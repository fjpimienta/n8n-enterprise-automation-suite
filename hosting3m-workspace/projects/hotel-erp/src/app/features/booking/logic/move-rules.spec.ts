import { BAD_TARGET_TEXT, CLOSED_PERIOD_TEXT, CLOSED_UNKNOWN_TEXT, MAYBE_CLOSED_TEXT, NOTHING_TO_MOVE_TEXT, NOT_MOVABLE_TEXT, addDaysTo, diffDays, planMove, shiftStored, validateMove } from './move-rules';
import { PAST_EDIT_DENIED_TEXT } from './reservation-rules';

const TODAY = '2026-12-14';
const rooms = [{ id: 5, room_number: '105', price_night: 800 }, { id: 6, room_number: '106', price_night: 800 }, { id: 7, room_number: '107', price_night: 1200 }, { id: 8, room_number: '108', price_night: 800, status: 'maintenance' }];
const res = (o: Record<string, unknown> = {}) => ({ id: 1, room_id: 5, status: 'confirmed', total_amount: 1600, check_in: '2026-12-20', check_out: '2026-12-22', ...o });
const plan = (o: Record<string, unknown> = {}) => planMove({ booking: res(), target: { roomId: 6, checkInDay: '2026-12-20' }, role: 'EDITOR', today: TODAY, rooms, bookings: [], ...o } as any);

describe('date helpers', () => {
  it('diffDays / addDaysTo across month and year ends', () => {
    expect(diffDays('2026-12-30', '2027-01-02')).toBe(3);
    expect(addDaysTo('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysTo('2026-03-01', -1)).toBe('2026-02-28');
    expect(diffDays('bad', '2026-01-01')).toBeNaN();
  });
  it('shiftStored keeps the time and zone of the stored value', () => {
    expect(shiftStored('2026-12-20', 3)).toBe('2026-12-23');
    expect(shiftStored('2026-12-20T00:00:00.000Z', -1)).toBe('2026-12-19T00:00:00.000Z');
    expect(shiftStored('2026-12-20 15:00:00-06', 2)).toBe('2026-12-22 15:00:00-06');
    expect(shiftStored('nope', 1)).toBe('');
  });
});

describe('planMove', () => {
  it('moves to another room keeping the dates and the nights', () => {
    const p = plan();
    expect(p).toMatchObject({ ok: true, nights: 2, newOutDay: '2026-12-22', patch: { room_id: 6, check_in: '2026-12-20', check_out: '2026-12-22' } });
  });

  it('shifting the date keeps the number of nights and only returns room, check_in and check_out', () => {
    const p: any = plan({ target: { roomId: 5, checkInDay: '2026-12-27' } });
    expect(p.ok).toBe(true);
    expect(p.patch).toEqual({ room_id: 5, check_in: '2026-12-27', check_out: '2026-12-29' });
    expect(Object.keys(p.patch).sort()).toEqual(['check_in', 'check_out', 'room_id']);
  });

  it('keeps the stored format of timestamps', () => {
    const p: any = plan({ booking: res({ check_in: '2026-12-20T00:00:00.000Z', check_out: '2026-12-22T00:00:00.000Z' }), target: { roomId: 6, checkInDay: '2026-12-21' } });
    expect(p.patch).toMatchObject({ check_in: '2026-12-21T00:00:00.000Z', check_out: '2026-12-23T00:00:00.000Z' });
  });

  it('only pending and confirmed can move', () => {
    for (const status of ['checked_in', 'checked_out', 'cancelled']) expect(plan({ booking: res({ status }) })).toEqual({ ok: false, error: NOT_MOVABLE_TEXT });
    expect(plan({ booking: res({ status: 'pending' }) }).ok).toBe(true);
  });

  it('same room and same date is not a move', () => {
    expect(plan({ target: { roomId: 5, checkInDay: '2026-12-20' } })).toEqual({ ok: false, error: NOTHING_TO_MOVE_TEXT });
  });

  it('refuses an unknown room or a bad date', () => {
    expect(plan({ target: { roomId: 99, checkInDay: '2026-12-20' } })).toEqual({ ok: false, error: BAD_TARGET_TEXT });
    expect(plan({ target: { roomId: 6, checkInDay: 'x' } })).toEqual({ ok: false, error: BAD_TARGET_TEXT });
  });

  describe('overlap (shared rule)', () => {
    const other = (o: Record<string, unknown>) => ({ id: 2, room_id: 6, status: 'confirmed', total_amount: 1600, check_in: '2026-12-21', check_out: '2026-12-23', ...o });
    it('rejects a busy target room and names the reservation', () => {
      const p: any = plan({ bookings: [other({})] });
      expect(p.ok).toBe(false);
      expect(p.error).toContain('#2');
    });
    it('cancelled, checked_out, other rooms and the moved reservation itself do not block', () => {
      expect(plan({ bookings: [other({ status: 'cancelled' }), other({ id: 3, status: 'checked_out' }), other({ id: 4, room_id: 7 }), res()] }).ok).toBe(true);
    });
    it('back-to-back stays are allowed', () => {
      expect(plan({ bookings: [other({ check_in: '2026-12-22', check_out: '2026-12-24' }), other({ id: 5, check_in: '2026-12-18', check_out: '2026-12-20' })] }).ok).toBe(true);
    });
  });

  describe('role and past dates', () => {
    it('EDITOR cannot move a reservation whose check-out is before today', () => {
      expect(plan({ booking: res({ check_in: '2026-12-01', check_out: '2026-12-03' }), target: { roomId: 6, checkInDay: '2026-12-20' } })).toEqual({ ok: false, error: PAST_EDIT_DENIED_TEXT });
    });
    it('EDITOR cannot move one into the past', () => {
      expect(plan({ target: { roomId: 6, checkInDay: '2026-12-05' } })).toEqual({ ok: false, error: PAST_EDIT_DENIED_TEXT });
    });
    it('unknown roles are refused', () => {
      expect(plan({ role: 'CUSTOMER' }).ok).toBe(false);
      expect(plan({ role: undefined }).ok).toBe(false);
    });
  });

  describe('closed periods', () => {
    const adminPast = { role: 'ADMIN', booking: res({ check_in: '2026-10-30', check_out: '2026-11-02' }), target: { roomId: 6, checkInDay: '2026-11-10' } };
    it('ADMIN: refuses when the original reservation touches a closed day', () => {
      expect(plan({ ...adminPast, closedThrough: '2026-10-31' })).toEqual({ ok: false, error: CLOSED_PERIOD_TEXT });
    });
    it('ADMIN: refuses when the target touches a closed day', () => {
      expect(plan({ role: 'ADMIN', target: { roomId: 6, checkInDay: '2026-10-15' }, closedThrough: '2026-10-31' })).toEqual({ ok: false, error: CLOSED_PERIOD_TEXT });
    });
    it('ADMIN: allowed when nothing is closed or both ranges are open', () => {
      expect(plan({ ...adminPast, closedThrough: null }).ok).toBe(true);
      expect(plan({ role: 'ADMIN', closedThrough: '2026-10-31' }).ok).toBe(true);
    });
    it('ADMIN: refuses when the closed date could not be read (fail-closed)', () => {
      expect(plan({ role: 'ADMIN', closedThrough: undefined })).toEqual({ ok: false, error: CLOSED_UNKNOWN_TEXT });
    });
    it('EDITOR: kept out of months that may be closed (before the first day of this month)', () => {
      const long = res({ check_in: '2026-11-28', check_out: '2026-12-16' });
      expect(plan({ booking: long, target: { roomId: 6, checkInDay: '2026-11-28' } })).toEqual({ ok: false, error: MAYBE_CLOSED_TEXT });
      expect(plan({ booking: long, target: { roomId: 6, checkInDay: '2026-12-14' } })).toEqual({ ok: false, error: MAYBE_CLOSED_TEXT }); // original touches November
    });
    it('the live preview skips only the closed-period check', () => {
      expect(plan({ role: 'ADMIN', closedThrough: undefined, previewOnly: true }).ok).toBe(true);
      expect(plan({ role: 'CUSTOMER', previewOnly: true }).ok).toBe(false);
    });
  });

  describe('warnings (never block)', () => {
    it('warns about a different price and says the total is not recalculated', () => {
      const p: any = plan({ target: { roomId: 7, checkInDay: '2026-12-20' } });
      expect(p.ok).toBe(true);
      expect(p.warnings[0]).toMatch(/otra tarifa.*no se recalcula/);
    });
    it('warns about a room in maintenance', () => {
      expect((plan({ target: { roomId: 8, checkInDay: '2026-12-20' } }) as any).warnings).toContain('La habitación destino está en mantenimiento.');
    });
    it('no warning for the same price', () => expect((plan() as any).warnings).toEqual([]));
  });
});

describe('validateMove', () => {
  it('is the same gate the service re-runs on the fresh row', () => {
    const base = { booking: res(), role: 'EDITOR', today: TODAY, newRoomId: 6, newCheckIn: '2026-12-20', newCheckOut: '2026-12-22' };
    expect(validateMove(base)).toBeNull();
    expect(validateMove({ ...base, newCheckOut: '2026-12-20' })).toMatch(/posterior/);
    expect(validateMove({ ...base, booking: res({ status: 'checked_in' }) })).toBe(NOT_MOVABLE_TEXT);
  });
});
