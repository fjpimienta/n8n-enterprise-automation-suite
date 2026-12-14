import { buildRows, clampDays, trimToWindow, windowDays, windowEnd, windowFilters } from './timeline';

const T = 1;
const b = (o: Record<string, unknown> = {}) => ({ id: 1, id_company: T, room_id: 10, status: 'confirmed', total_amount: 1000, amount_paid: 1000, check_in: '2026-12-16', check_out: '2026-12-18', hotel_guests_data: { full_name: 'Ana' }, ...o });
const rooms = [{ id: 10, id_company: 1, room_number: '101' }, { id: 11, id_company: 1, room_number: '102' }];
const S = '2026-12-14';

describe('window', () => {
  it('clamps the number of days and builds the day list', () => {
    expect(clampDays(undefined)).toBe(14);
    expect(clampDays(2)).toBe(7);
    expect(clampDays(99)).toBe(31);
    expect(windowDays('2026-12-30', 7)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05']);
    expect(windowDays('2026-12-14', 14)).toHaveLength(14);
    expect(windowEnd(S, 14)).toBe('2026-12-28');
  });
  it('asks the server for the range and for the stays in the house', () => {
    const [range, inHouse] = windowFilters(S, 14);
    expect(range).toEqual({ check_in: { _lte: '2026-12-28' }, check_out: { _gte: '2026-12-13' } });
    expect(inHouse).toEqual({ status: 'checked_in' });
  });
});

describe('trimToWindow (fail-closed)', () => {
  it('keeps only the active company, even a row that has no id_company', () => {
    const rows = trimToWindow([b(), b({ id: 2, id_company: 2 }), b({ id: 3, id_company: undefined }), b({ id: 4, id_company: null })], T, S, 14);
    expect(rows.map(r => r.id)).toEqual([1]);
  });
  it('without an active company nothing is shown', () => {
    expect(trimToWindow([b()], null, S, 14)).toEqual([]);
    expect(trimToWindow([b()], 0, S, 14)).toEqual([]);
  });
  it('drops cancelled, checked_out, unknown status, bad dates, empty placeholders and duplicates', () => {
    const rows = trimToWindow([b({ status: 'cancelled' }), b({ id: 2, status: 'checked_out' }), b({ id: 3, status: 'x' }), b({ id: 4, check_in: 'bad' }), {} as any, b({ id: 5 }), b({ id: 5 })], T, S, 14);
    expect(rows.map(r => r.id)).toEqual([5]);
  });
  it('exact trim: a stay that only touches the window edge is dropped', () => {
    const outside = [b({ check_in: '2026-12-10', check_out: '2026-12-14' }), b({ id: 2, check_in: '2026-12-28', check_out: '2026-12-30' })];
    expect(trimToWindow(outside, T, S, 14)).toEqual([]);
    expect(trimToWindow([b({ check_in: '2026-12-13', check_out: '2026-12-15' })], T, S, 14)).toHaveLength(1);
  });
  it('a stay in the house is shown wherever its dates are inside the window', () => {
    expect(trimToWindow([b({ status: 'checked_in', check_in: '2026-12-01', check_out: '2026-12-15' })], T, S, 14)).toHaveLength(1);
  });
});

describe('buildRows', () => {
  it('places a bar by night: column and span', () => {
    const [r1] = buildRows(rooms, [b()], T, S, 14);
    expect(r1.bars[0]).toMatchObject({ id: 1, guest: 'Ana', col: 3, span: 2, lane: 0, clippedStart: false, clippedEnd: false, hasBalance: false, movable: true });
  });
  it('clips at both ends of the window', () => {
    const [r1] = buildRows(rooms, [b({ check_in: '2026-12-10', check_out: '2026-12-30', status: 'checked_in' })], T, S, 14);
    expect(r1.bars[0]).toMatchObject({ col: 1, span: 14, clippedStart: true, clippedEnd: true, movable: false });
  });
  it('marks a pending balance and names the guest', () => {
    const [r1] = buildRows(rooms, [b({ amount_paid: '400', hotel_guests_data: null, guest_name: 'Luis' })], T, S, 14);
    expect(r1.bars[0]).toMatchObject({ hasBalance: true, balance: 600, guest: 'Luis' });
  });
  it('puts each reservation in its own room and stacks inconsistent overlaps in lanes', () => {
    const rows = buildRows(rooms, [b(), b({ id: 2, room_id: 11 }), b({ id: 3, check_in: '2026-12-17', check_out: '2026-12-19' })], T, S, 14);
    expect(rows[0].bars.map(x => [x.id, x.lane])).toEqual([[1, 0], [3, 1]]);
    expect(rows[0].lanes).toBe(2);
    expect(rows[1].bars).toHaveLength(1);
  });
  it('back-to-back stays share a lane', () => {
    const rows = buildRows(rooms, [b(), b({ id: 2, check_in: '2026-12-18', check_out: '2026-12-20' })], T, S, 14);
    expect(rows[0].bars.map(x => x.lane)).toEqual([0, 0]);
  });
  it('keeps only rooms of the active company: another company and a missing id_company are dropped', () => {
    const rows = buildRows([...rooms, { id: 12, id_company: 2 }, { id: 13, id_company: 1 }, { id: 14 }, { id: 15, id_company: null }, { id: 16, id_company: '' }], [], T, S, 14);
    expect(rows.map(r => r.room.id)).toEqual([10, 11, 13]);
  });
  it('without an active company no room is shown', () => {
    expect(buildRows(rooms, [b()], null, S, 14)).toEqual([]);
  });
  it('a row of another company never produces a bar', () => {
    expect(buildRows(rooms, [b({ id_company: 2 })], T, S, 14).every(r => r.bars.length === 0)).toBe(true);
  });
});
