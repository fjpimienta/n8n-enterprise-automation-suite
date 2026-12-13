import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { TenantService } from 'core-auth';
import { AdminService } from '@features/admin/services/admin.service';
import { buildMovements } from '../logic/cash-ledger';
import { ReportService } from './report.service';

describe('ReportService expenses with corrected payment methods (H016)', () => {
  let service: ReportService;
  let post: ReturnType<typeof vi.fn>;
  const answer = (map: Record<string, any>) => post.mockImplementation((url: string) => {
    const model = url.split('/').pop() as string;
    return of(map[model] ?? { data: [{}] });
  });

  beforeEach(() => {
    post = vi.fn();
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: { post } },
      { provide: TenantService, useValue: { activeTenantId: () => 1 } },
      { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } }] });
    service = TestBed.inject(ReportService);
  });

  const expenses = [
    { id: 1, id_company: 1, amount: 100, status: 'APPROVED', expense_date: '2027-01-05', category: 'Insumos', payment_method: 'Efectivo' },
    { id: 2, id_company: 1, amount: 50, status: 'DELETED', expense_date: '2027-01-05', category: 'Insumos', payment_method: 'Efectivo' },
  ];

  it('returns the effective method and keeps the original', async () => {
    answer({ hotel_expenses: { data: expenses }, hotel_expense_method_corrections: { data: [{ id: 1, expense_id: 1, new_method: 'Tarjeta Corp' }] } });
    const rows = await service.getRawExpensesForReport();
    expect(rows[0]).toMatchObject({ id: 1, payment_method: 'Tarjeta Corp', original_payment_method: 'Efectivo', method_corrected: true });
    expect(rows[1]).toMatchObject({ id: 2, payment_method: 'Efectivo', method_corrected: false });
  });

  it('the ledger moves the corrected expense to BANK and keeps ignoring the deleted one', async () => {
    answer({ hotel_expenses: { data: expenses }, hotel_expense_method_corrections: { data: [{ id: 1, expense_id: 1, new_method: 'Tarjeta Corp' }, { id: 2, expense_id: 2, new_method: 'Transferencia' }] } });
    const moves = buildMovements({ bookings: [], expenses: await service.getRawExpensesForReport(), capital: [], payments: [], cashMovements: [] } as any).filter(m => String(m.sourceId).startsWith('expense:'));
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ sourceId: 'expense:1', account: 'BANK' });
  });

  it('falls back to the original methods when the corrections model is not served yet', async () => {
    post.mockImplementation((url: string) => of(url.endsWith('/hotel_expense_method_corrections')
      ? { error: true, status: 404, code: 'MODEL_NOT_ALLOWED', message: 'Modelo no disponible.' } : { data: expenses }));
    const rows = await service.getRawExpensesForReport();
    expect(rows.map(r => r.payment_method)).toEqual(['Efectivo', 'Efectivo']);
  });

  it('a different failure of the corrections read is NOT hidden (a wrong balance is worse than an error)', async () => {
    post.mockImplementation((url: string) => of(url.endsWith('/hotel_expense_method_corrections') ? { error: true, message: 'boom' } : { data: expenses }));
    await expect(service.getRawExpensesForReport()).rejects.toThrow();
  });
});
