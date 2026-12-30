import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { TenantService } from 'core-auth';
import { AdminService } from '@features/admin/services/admin.service';

import { REPORT_PAGE_SIZE, ReportService } from './report.service';

describe('ReportService', () => {
  let service: ReportService;
  let post: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    post = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: { post } },
        { provide: TenantService, useValue: { activeTenantId: () => 1 } },
        { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } },
      ],
    });
    service = TestBed.inject(ReportService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('a date-only check-out takes the hotel check-out time (11:00 = 17:00Z); a real one is not touched', async () => {
    post.mockReturnValue(of({ data: [
      { id: 1, check_in: '2026-12-10T00:00:00.000Z', check_out: '2026-12-11T00:00:00.000Z' },
      { id: 2, check_in: '2026-12-10T21:00:00.000Z', check_out: '2026-12-11T18:25:00.000Z' },
    ] }));
    expect(await service.getRawBookingsForReport()).toEqual([
      { id: 1, check_in: '2026-12-10T15:00:00.000Z', check_out: '2026-12-11T17:00:00.000Z' },
      { id: 2, check_in: '2026-12-10T21:00:00.000Z', check_out: '2026-12-11T18:25:00.000Z' },
    ]);
  });

  describe('fetchAllPages', () => {
    const rows = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: from + i }));

    it('reads past the 1,500-row gateway page with limit/offset at the body root', async () => {
      post.mockImplementation((_url: string, body: any) => of({
        data: body.offset === 0 ? rows(1, REPORT_PAGE_SIZE) : rows(REPORT_PAGE_SIZE + 1, 200)
      }));
      const all = await service.fetchAllPages('hotel_expenses');
      expect(all.length).toBe(REPORT_PAGE_SIZE + 200);
      expect(post).toHaveBeenCalledTimes(2);
      const bodies = post.mock.calls.map(c => c[1]);
      expect(bodies[0]).toMatchObject({ limit: REPORT_PAGE_SIZE, offset: 0, sort_by: 'id', table_name: 'hotel_expenses' });
      expect(bodies[1].offset).toBe(REPORT_PAGE_SIZE);
    });

    it('treats the empty-collection [{}] as no rows', async () => {
      post.mockReturnValue(of({ data: [{}] }));
      expect(await service.fetchAllPages('hotel_capital')).toEqual([]);
    });

    it('stops when a page adds nothing new (gateway ignoring offset)', async () => {
      post.mockReturnValue(of({ data: rows(1, REPORT_PAGE_SIZE) }));
      const all = await service.fetchAllPages('hotel_bookings');
      expect(all.length).toBe(REPORT_PAGE_SIZE);
      expect(post).toHaveBeenCalledTimes(2);
    });

    it('fails instead of returning a partial history', async () => {
      post.mockReturnValueOnce(of({ data: rows(1, REPORT_PAGE_SIZE) }))
        .mockReturnValueOnce(throwError(() => new Error('boom')));
      await expect(service.fetchAllPages('hotel_expenses')).rejects.toThrow();
    });

    it('fails on an error:true payload served with HTTP 200', async () => {
      post.mockReturnValue(of({ error: true, message: 'db down', data: [] }));
      await expect(service.fetchAllPages('hotel_expenses')).rejects.toThrow(/db down/);
    });
  });

  describe('calculateReportForRange', () => {
    const range = { start: '2026-03-01', end: '2026-03-31' };
    const bookings = [
      { id: 1, check_in: '2026-03-05T15:00:00.000Z', payment_status: 'paid', amount_paid: 0, total_amount: 1000 },
      { id: 2, check_in: '2026-03-06T15:00:00.000Z', payment_status: 'partial', amount_paid: 300, total_amount: 1000 },
      { id: 3, check_in: '2026-03-07T15:00:00.000Z', payment_status: 'pending', amount_paid: 0, total_amount: 500 },
      { id: 4, check_in: '2026-03-08T15:00:00.000Z', payment_status: 'paid', status: 'cancelled', amount_paid: 900, total_amount: 900 },
      { id: 5, check_in: '2026-04-01T15:00:00.000Z', payment_status: 'paid', amount_paid: 700, total_amount: 700 },
    ];
    const expenses = [
      { id: 10, expense_date: '2026-03-10', amount: '200', status: 'APPROVED', description: 'Insumos', category: 'Insumos', payment_method: 'Efectivo' },
      { id: 11, expense_date: '2026-03-11', amount: '3000', status: 'APPROVED', description: 'Solar', expense_type: 'CAPEX', payment_method: 'Transferencia' },
      { id: 128, expense_date: '2026-03-12', amount: '10000', status: 'APPROVED', description: 'Tanda', payment_method: 'Efectivo' },
      { id: 12, expense_date: '2026-03-13', amount: '50', status: 'PENDING', description: 'No aprobado', payment_method: 'Efectivo' },
    ];

    it('collects with amount_paid rules, splits OPEX / CAPEX / tanda and keeps the result operating-only', () => {
      const r = service.calculateReportForRange(bookings, expenses, range);
      expect(r.paid_in).toBe(1300);          // 1000 (paid, amount_paid 0) + 300 (partial)
      expect(r.pending).toBe(1200);          // 700 (partial) + 500 (pending)
      expect(r.operating_expenses).toBe(200);
      expect(r.capex_expenses).toBe(3000);
      expect(r.financing_expenses).toBe(10000);
      expect(r.total_expenses).toBe(13200);
      expect(r.balance).toBe(1100);          // 1300 - 200
    });

    it('counts collected advances of future bookings in paid_in and reports how much they are', () => {
      const year = { start: '2026-01-01', end: '2026-12-31' };
      const rows = [
        { id: 1, check_in: '2026-12-10T15:00:00.000Z', payment_status: 'paid', amount_paid: 500, total_amount: 500 },
        { id: 2, check_in: '2026-12-18T15:00:00.000Z', payment_status: 'paid', amount_paid: 0, total_amount: 800 },
        { id: 3, check_in: '2026-12-19T15:00:00.000Z', payment_status: 'partial', amount_paid: 300, total_amount: 900 },
        { id: 4, check_in: '2026-12-19T15:00:00.000Z', payment_status: 'paid', status: 'cancelled', amount_paid: 700, total_amount: 700 },
      ];
      const r = service.calculateReportForRange(rows, [], year, undefined, undefined, 'Año', '2026-12-11');
      expect(r.paid_in).toBe(1600);          // 500 + 800 + 300
      expect(r.balance).toBe(1600);
      expect(r.future_advances_amount).toBe(1100);
      expect(r.future_advances_count).toBe(2);
      // a period that ends today does not contain them
      const untilToday = service.calculateReportForRange(rows, [], { start: '2026-01-01', end: '2026-12-11' }, undefined, undefined, 'x', '2026-12-11');
      expect(untilToday.paid_in).toBe(500);
      expect(untilToday.future_advances_count).toBe(0);
    });

    it('returns empty results for an incomplete custom range', () => {
      const r = service.calculateReportForRange(bookings, expenses, null);
      expect(r.transactions).toEqual([]);
      expect(r.paid_in).toBe(0);
    });
  });
});
