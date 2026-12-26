import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TenantService } from 'core-auth';
import { BookingService } from '@features/booking/services/booking.service';
import { ReportService } from '@features/finance/services/report.service';
import { todayInMexico } from '@features/finance/logic/cash-ledger';
import { DailySummaryNextComponent } from './daily-summary-next.component';

const today = todayInMexico();
const SOURCE = {
  bookings: [], capital: [], cashMovements: [],
  expenses: [{ id: 1, id_company: 1, status: 'APPROVED', expense_date: today, amount: '150.00', payment_method: 'Efectivo' }],
  payments: [{ id: 1, id_company: 1, booking_id: 9, paid_at: today, amount: '1200.00', method: 'cash' }]
};

async function setup(load: any = vi.fn(async () => SOURCE), rooms: any[] = [{ id: 1, id_company: 1, room_number: '101', type: 'DOBLE', status: 'occupied' }]) {
  TestBed.configureTestingModule({
    imports: [DailySummaryNextComponent],
    providers: [
      { provide: BookingService, useValue: { rooms: signal(rooms), loadingRooms: signal(false), loadRooms: vi.fn(), roomsLoadedAt: signal(new Date()) } },
      { provide: ReportService, useValue: { loadLedgerSource: load } },
      { provide: TenantService, useValue: { activeTenantId: () => 1 } }
    ]
  });
  const f = TestBed.createComponent(DailySummaryNextComponent);
  f.detectChanges(); await f.whenStable(); f.detectChanges();
  const link = () => f.nativeElement.querySelector('[data-test=whatsapp]') as HTMLAnchorElement | null;
  return { f, link, load, text: () => f.nativeElement.textContent as string };
}

describe('DailySummaryNextComponent', () => {
  it('shows the figures and opens WhatsApp without a number, with the same figures written', async () => {
    const { link, text } = await setup();
    expect(text()).toContain('1 de 1 (100%)');
    expect(text()).toContain('$1,200.00');
    expect(link()!.href).toMatch(/^https:\/\/wa\.me\/\?text=/);
    const message = decodeURIComponent(link()!.href.split('text=')[1]);
    expect(message).toContain('*Cobros:* $1,200.00');
    expect(message).toContain('*Gastos:* $150.00');
  });

  it('"Ayer" changes the figures without reading again', async () => {
    const { f, load, text } = await setup();
    f.componentInstance.show('yesterday');
    f.detectChanges();
    expect(text()).not.toContain('$1,200.00');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the history cannot be read', vi.fn(async () => { throw new Error('down'); }), undefined],
    ['a row belongs to another company', vi.fn(async () => ({ ...SOURCE, expenses: [{ ...SOURCE.expenses[0], id_company: 2 }] })), undefined],
    ['the rooms cannot be read', undefined, []]
  ])('offers nothing to send when %s', async (_name, load, rooms) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { link, text } = await setup(load, rooms as any);
    expect(link()).toBeNull();
    expect(text()).toContain('no se muestra un resumen incompleto');
  });
});
