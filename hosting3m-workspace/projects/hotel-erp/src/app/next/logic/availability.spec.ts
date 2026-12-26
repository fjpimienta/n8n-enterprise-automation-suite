import { availabilityByType, checkOutAfter, nightsOf, stayDatesError } from './availability';

const TODAY = '2026-12-26';
const room = (id: number, extra: Record<string, unknown> = {}) =>
  ({ id, room_number: String(100 + id), type: 'DOBLE', status: 'available', cleaning_status: 'clean', price_night: '850.00', ...extra });
const stay = { start: '2026-12-28', end: '2026-12-31' };

describe('availabilityByType', () => {
  it('groups the free rooms by type with the total of the stay', () => {
    const r = availabilityByType([room(2), room(1), room(3, { type: 'KING', price_night: '950.50' })], new Set([1, 2, 3]), stay, TODAY);
    expect(r).toMatchObject({ nights: 3, free: 3, total: 3 });
    expect(r.groups.map(g => [g.label, g.free.map(f => [f.number, f.total])])).toEqual([['King size', [['103', 2851.5]]], ['Doble', [['101', 2550], ['102', 2550]]]]);
  });

  it('keeps a type without free rooms, and drops inactive rooms and the empty marker', () => {
    const r = availabilityByType([room(1), room(2, { is_active: false }), {}], new Set([2]), stay, TODAY);
    expect(r).toMatchObject({ free: 0, total: 1 });
    expect(r.groups[0]).toMatchObject({ label: 'Doble', free: [], total: 1 });
  });

  it('a room in maintenance is not offered today, and carries a note for later dates', () => {
    const rows = [room(1, { status: 'maintenance' })];
    expect(availabilityByType(rows, new Set([1]), { start: TODAY, end: '2026-12-27' }, TODAY).free).toBe(0);
    expect(availabilityByType(rows, new Set([1]), stay, TODAY).groups[0].free[0].note).toBe('Hoy en mantenimiento');
  });

  it('notes the present state only for a stay that starts today', () => {
    const rows = [room(1, { status: 'occupied' }), room(2, { cleaning_status: 'dirty' }), room(3)];
    const notes = (s: { start: string; end: string }) => availabilityByType(rows, new Set([1, 2, 3]), s, TODAY).groups[0].free.map(f => f.note);
    expect(notes({ start: TODAY, end: '2026-12-27' })).toEqual(['Ocupada ahora: confirma la salida', 'Por limpiar', '']);
    expect(notes(stay)).toEqual(['', '', '']);
  });

  it('a room without a price has no total', () => {
    expect(availabilityByType([room(1, { price_night: null })], new Set([1]), stay, TODAY).groups[0].free[0]).toMatchObject({ price: null, total: null });
  });
});

describe('stay dates', () => {
  it('counts nights across a month and a year', () => {
    expect(nightsOf('2026-12-30', '2027-01-02')).toBe(3);
    expect(nightsOf('2026-12-30', '2026-12-30')).toBe(0);
    expect(nightsOf('', '2026-12-30')).toBe(0);
  });

  it('refuses incomplete, inverted and past dates', () => {
    expect(stayDatesError('', '2026-12-30', TODAY)).toContain('válidas');
    expect(stayDatesError('2026-12-30', '2026-12-30', TODAY)).toContain('posterior');
    expect(stayDatesError('2026-12-25', '2026-12-30', TODAY)).toContain('anterior a hoy');
    expect(stayDatesError(TODAY, '2026-12-27', TODAY)).toBe('');
  });

  it('moves the check-out only when it stops being later than the entry', () => {
    expect(checkOutAfter('2026-12-31', '2026-12-28')).toBe('2027-01-01');
    expect(checkOutAfter('2026-12-26', '2026-12-28')).toBe('2026-12-28');
  });
});
