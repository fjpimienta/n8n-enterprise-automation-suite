import { buildReportItems, ReportItemsInput } from './report-pdf-items';

const paid = { room_id: 1, status: 'checked_out', payment_status: 'paid', total_amount: '600', check_in: '2026-12-10T00:00:00.000Z' };
const pending = { ...paid, room_id: 2, payment_status: 'pending', total_amount: '400' };
const cancelled = { ...paid, room_id: 3, status: 'cancelled', total_amount: '900' };
const expense = { category: 'Limpieza', description: 'Jabón', payment_method: 'cash', amount: '150', registered_by_name: 'Ana' };

const input = (extra: Partial<ReportItemsInput> = {}): ReportItemsInput => ({
  transactions: [paid, pending, cancelled], incomeGroups: null, expenses: [expense], expenseGroups: null, roomNumber: id => `10${id}`, ...extra
});
const counted = (i: ReportItemsInput) => buildReportItems(i).reduce((sum, row) => row.excludeFromTotal ? sum : sum + row.total, 0);

describe('buildReportItems', () => {
  it('adds income minus expenses and leaves cancelled bookings out', () => {
    expect(counted(input())).toBe(850);
    const row = buildReportItems(input())[2];
    expect(row.description).toContain('CANCELADO');
    expect(row.total).toBe(900);
  });

  it('gives the same total grouped and ungrouped: a group header is never added', () => {
    const grouped = input({
      incomeGroups: [{ label: 'Todas', items: [paid, pending, cancelled], total: 1000 }],
      expenseGroups: [{ label: 'Limpieza', items: [expense], total: 150 }]
    });
    expect(counted(grouped)).toBe(counted(input()));
    expect(buildReportItems(grouped).filter(r => r.concept.includes('[GRUPO]')).map(r => r.total)).toEqual([1000, -150]);
  });

  it('prints the person responsible only when it is known', () => {
    const describe = (ex: any) => buildReportItems(input({ transactions: [], expenses: [ex] }))[0].description;
    expect(describe(expense)).toContain('| Resp: Ana');
    expect(describe({ ...expense, registered_by_name: undefined })).toBe('Jabón | Método: cash');
  });
});
