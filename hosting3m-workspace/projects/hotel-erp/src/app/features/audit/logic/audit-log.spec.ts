import {
  AuditEntry, EMPTY_FILTERS, entryBookingId, entryChanges, entryDay, filterEntries, realEntries, serverWindow, singleCompanyOrNull,
} from './audit-log';

const e = (o: Partial<AuditEntry>): AuditEntry => ({
  id: 1, id_company: 1, table_name: 'hotel_expenses', record_id: '7', action: 'UPDATE', old_values: null, new_values: null, changed_fields: null,
  actor_email: 'ana@example.test', actor_role: 'ADMIN', actor_source: 'GATEWAY', occurred_at: '2026-10-05T15:00:00Z', ...o,
});

describe('audit-log logic', () => {
  it('drops the empty-collection placeholder', () => {
    expect(realEntries([{}])).toEqual([]);
    expect(realEntries(undefined)).toEqual([]);
    expect(realEntries([{ id: 3 }, {}])).toHaveLength(1);
  });

  it('fails closed when companies are mixed or missing', () => {
    expect(singleCompanyOrNull([e({}), e({ id: 2 })])).toBe(true);
    expect(singleCompanyOrNull([e({}), e({ id: 2, id_company: 2 })])).toBe(false);
    expect(singleCompanyOrNull([e({ id_company: '' })])).toBe(false);
    expect(singleCompanyOrNull([])).toBe(true);
  });

  it('uses the Mexico City day, not the UTC day', () => {
    expect(entryDay('2026-10-06T02:30:00Z')).toBe('2026-10-05'); // 20:30 in CDMX
    expect(entryDay('garbage')).toBe('');
  });

  it('widens the server window by one day on each side', () => {
    expect(serverWindow({ ...EMPTY_FILTERS, from: '2026-10-01', to: '2026-10-31' })).toEqual({ _gte: '2026-09-30', _lte: '2026-11-01' });
    expect(serverWindow(EMPTY_FILTERS)).toEqual({});
  });

  it('finds the booking of a payment and of a booking change', () => {
    expect(entryBookingId(e({ table_name: 'hotel_booking_payments', new_values: { booking_id: 12 } }))).toBe('12');
    expect(entryBookingId(e({ table_name: 'hotel_booking_payments', action: 'DELETE', old_values: { booking_id: 9 } }))).toBe('9');
    expect(entryBookingId(e({ table_name: 'hotel_bookings', record_id: '5' }))).toBe('5');
    expect(entryBookingId(e({}))).toBe('');
  });

  it('filters by table, exact CDMX day, booking and user', () => {
    const rows = [
      e({ id: 1, occurred_at: '2026-10-06T02:30:00Z' }), // CDMX 2026-10-05
      e({ id: 2, table_name: 'hotel_booking_payments', new_values: { booking_id: 12 }, actor_email: 'Luis@example.test', occurred_at: '2026-10-10T16:00:00Z' }),
    ];
    expect(filterEntries(rows, { ...EMPTY_FILTERS, to: '2026-10-05' }).map(r => r.id)).toEqual([1]);
    expect(filterEntries(rows, { ...EMPTY_FILTERS, from: '2026-10-06' }).map(r => r.id)).toEqual([2]);
    expect(filterEntries(rows, { ...EMPTY_FILTERS, table: 'hotel_booking_payments' }).map(r => r.id)).toEqual([2]);
    expect(filterEntries(rows, { ...EMPTY_FILTERS, bookingId: '12' }).map(r => r.id)).toEqual([2]);
    expect(filterEntries(rows, { ...EMPTY_FILTERS, actor: 'luis' }).map(r => r.id)).toEqual([2]);
  });

  it('lists only changed fields on UPDATE and hides ids', () => {
    const c = entryChanges(e({ old_values: { amount: 100, status: 'APPROVED' }, new_values: { amount: 150, status: 'APPROVED' }, changed_fields: ['amount'] }));
    expect(c).toEqual([{ field: 'amount', label: 'Monto', before: '100', after: '150' }]);
    const i = entryChanges(e({ action: 'INSERT', new_values: { id: 5, id_company: 1, amount: 20, note: null } }));
    expect(i.map(x => x.field)).toEqual(['amount', 'note']);
    expect(i[1].after).toBe('—');
  });
});
