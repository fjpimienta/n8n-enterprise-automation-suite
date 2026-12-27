import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { PaymentCorrectionService } from '../../services/payment-correction.service';
import { GatewayError } from '../../logic/gateway-error';
import { correctionSource } from '../../logic/payment-correction';
import { PaymentCorrectionModalComponent } from './payment-correction-modal.component';

const BOOKING = { id: 7, room_id: 1, status: 'checked_out', payment_status: 'paid', total_amount: '1000', amount_paid: '1000', check_in: '2026-12-18T00:00:00.000Z', check_out: '2026-12-19T00:00:00.000Z', hotel_guests_data: { full_name: 'Ana Demo' } };
const read = (payments: any[] = []) => ({ booking: BOOKING, payments, source: correctionSource(BOOKING, payments) });

describe('PaymentCorrectionModalComponent', () => {
  let fixture: ComponentFixture<PaymentCorrectionModalComponent>;
  let service: { loadCorrectionSource: ReturnType<typeof vi.fn>; correctPayment: ReturnType<typeof vi.fn> };
  const settle = async () => { await fixture.whenStable(); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };
  const html = () => (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');

  const open = async (bookingId: number | null, payments: any[] = []) => {
    service = { loadCorrectionSource: vi.fn().mockResolvedValue(read(payments)), correctPayment: vi.fn().mockResolvedValue(undefined) };
    TestBed.configureTestingModule({ imports: [PaymentCorrectionModalComponent], providers: [{ provide: PaymentCorrectionService, useValue: service }] });
    fixture = TestBed.createComponent(PaymentCorrectionModalComponent);
    fixture.componentRef.setInput('bookings', [BOOKING]);
    fixture.componentRef.setInput('roomNumber', () => '5');
    fixture.componentRef.setInput('bookingId', bookingId);
    fixture.componentRef.setInput('open', true);
    await settle();
  };

  it('finds the booking by guest and shows both amounts', async () => {
    await open(null);
    expect(service.loadCorrectionSource).not.toHaveBeenCalled();
    fixture.componentInstance.query.set('ana');
    await settle();
    (fixture.nativeElement.querySelector('[data-test="pick-7"]') as HTMLElement).click();
    await settle();
    expect(service.loadCorrectionSource).toHaveBeenCalledWith(7);
    expect(html()).toContain('Reserva #7 · Ana Demo');
    expect(html()).toContain('Cobros en caja');
  });

  it('marked paid without money: explains that the cash does not change, saves and tells the parent', async () => {
    await open(7);
    const c = fixture.componentInstance, saved = vi.fn();
    c.saved.subscribe(saved);
    c.setCollected('0');
    await settle();
    expect(html()).toContain('La caja no cambia.');
    expect(html()).toContain('La reserva queda sin pago, con saldo de $1,000.00.');
    expect(fixture.nativeElement.querySelector('#pc-method')).toBeNull();
    await c.submit();
    expect(c.error()).toContain('motivo');
    expect(service.correctPayment).not.toHaveBeenCalled();
    c.reason.set('Se marcó pagada por error');
    await c.submit();
    expect(service.correctPayment).toHaveBeenCalledWith(expect.objectContaining({ bookingId: 7, correctedTotal: 0, reason: 'Se marcó pagada por error' }));
    expect(saved).toHaveBeenCalledTimes(1);
    expect(c.done()).toContain('Bitácora');
    await c.submit();
    expect(service.correctPayment).toHaveBeenCalledTimes(1);
  });

  it('suggests the only method that has money when some must be taken out', async () => {
    await open(7, [{ id: 1, booking_id: 7, amount: '1000', method: 'credit_card' }, { id: 2, booking_id: 7, amount: '1000', method: 'credit_card' }]);
    fixture.componentInstance.setCollected('1000');
    await settle();
    expect(fixture.componentInstance.method()).toBe('credit_card');
    expect(html()).toContain('De la caja se quitan $1,000.00.');
  });

  it('does not save over a payment recorded meanwhile', async () => {
    await open(7);
    const c = fixture.componentInstance;
    c.setCollected('0'); c.reason.set('Se marcó por error');
    service.loadCorrectionSource.mockResolvedValue(read([{ id: 9, booking_id: 7, amount: '500', method: 'cash' }]));
    await c.submit();
    expect(service.correctPayment).not.toHaveBeenCalled();
    expect(c.error()).toContain('Hubo un cambio');
    expect(c.source()!.recorded).toBe(50000);
  });

  it('shows the reason of a refusal and keeps the form', async () => {
    await open(7);
    const c = fixture.componentInstance;
    c.setCollected('0'); c.reason.set('Se marcó por error');
    service.correctPayment.mockRejectedValue(new GatewayError('El periodo hasta 30/11/2026 está cerrado.'));
    await c.submit();
    expect(c.error()).toContain('está cerrado');
    expect([c.done(), c.saving(), c.reason()]).toEqual(['', false, 'Se marcó por error']);
  });
});
