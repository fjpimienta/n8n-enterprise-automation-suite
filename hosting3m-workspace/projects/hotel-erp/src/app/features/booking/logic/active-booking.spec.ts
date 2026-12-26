import { pickActiveStay, pickReleasableStay } from './active-booking';

const row = (o: Record<string, unknown>) => ({ id: 1, id_company: 1, room_id: 5, status: 'checked_in', ...o });

describe('pickActiveStay', () => {
  it('returns the checked_in stay of the company', () => {
    expect(pickActiveStay([row({ id: 9, status: 'confirmed' }), row({ id: 7 })], 1)).toMatchObject({ id: 7 });
  });
  it('never falls back to another row (future reservation, past stay, first row)', () => {
    expect(pickActiveStay([row({ id: 9, status: 'confirmed' }), row({ id: 8, status: 'checked_out' })], 1)).toBeNull();
  });
  it('ignores rows of another company and the empty marker', () => {
    expect(pickActiveStay([row({ id_company: 2 })], 1)).toBeNull();
    expect(pickActiveStay([{}], 1)).toBeNull();
    expect(pickActiveStay(null, 1)).toBeNull();
  });
  it('a future confirmed reservation listed first does not hide the real stay', () => {
    expect(pickActiveStay([row({ id: 20, status: 'confirmed', check_in: '2026-12-30' }), row({ id: 3 })], 1)).toMatchObject({ id: 3 });
  });
});

describe('pickReleasableStay', () => {
  it('finds the stay closed today, newest id first', () => {
    const rows = [row({ id: 4, status: 'checked_out', check_out: '2026-12-14T15:00:00Z' }), row({ id: 6, status: 'checked_out', check_out: '2026-12-14 09:00:00' }), row({ id: 2, status: 'checked_out', check_out: '2026-12-10' })];
    expect(pickReleasableStay(rows, 1, '2026-12-14')).toMatchObject({ id: 6 });
  });
  it('uses the Mexico City day of an evening check-out', () => {
    const rows = [row({ status: 'checked_out', check_out: '2026-12-15T02:00:00Z' })]; // 2026-12-14 20:00
    expect(pickReleasableStay(rows, 1, '2026-12-14')).toMatchObject({ id: 1 });
    expect(pickReleasableStay(rows, 1, '2026-12-15')).toBeNull();
  });
  it('ignores older stays and other companies', () => {
    expect(pickReleasableStay([row({ status: 'checked_out', check_out: '2026-12-10' })], 1, '2026-12-14')).toBeNull();
    expect(pickReleasableStay([row({ status: 'checked_out', check_out: '2026-12-14', id_company: 2 })], 1, '2026-12-14')).toBeNull();
  });
});
