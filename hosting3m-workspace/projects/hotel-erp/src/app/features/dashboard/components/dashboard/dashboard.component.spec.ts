import { ComponentFixture, TestBed } from '@angular/core/testing';

import { DashboardComponent } from './dashboard.component';
import { TenantService } from 'core-auth';
import { provideTestAuthEnv } from '../../../../../testing/auth-env.testing';

// --- PARCHE MANUAL PARA VITEST/JSDOM ---
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: any) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});
// ---------------------------------------

describe('DashboardComponent', () => {
  let component: DashboardComponent;
  let fixture: ComponentFixture<DashboardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [provideTestAuthEnv()]
    })
    .compileComponents();

    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('submitPayment', () => {
    const shown = { id: 7, status: 'confirmed', total_amount: '1000', amount_paid: '0', payment_status: 'pending' };
    let service: any;
    beforeEach(() => {
      service = (component as any).bookingService;
      vi.spyOn(TestBed.inject(TenantService), 'activeTenantId').mockReturnValue(1 as any);
      vi.spyOn(service, 'registerPayment').mockResolvedValue(undefined);
      vi.spyOn(service, 'loadRooms').mockImplementation(() => {});
      vi.spyOn(component as any, 'refresh').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      component.openPayment({ booking: shown });
    });

    it('charges nothing when another device already collected part of the balance', async () => {
      vi.spyOn(service, 'readBookings').mockResolvedValue([{ ...shown, amount_paid: '400', payment_status: 'partial' }]);
      await component.submitPayment({ amount: 500, method: 'cash' } as any);
      expect(service.registerPayment).not.toHaveBeenCalled();
      expect(component.paymentError()).toMatch(/El saldo cambió/);
      expect(component.paymentBalance()).toBe(600);
    });

    it('charges nothing when the saved balance cannot be read', async () => {
      vi.spyOn(service, 'readBookings').mockRejectedValue(new Error('down'));
      await component.submitPayment({ amount: 500, method: 'cash' } as any);
      expect(service.registerPayment).not.toHaveBeenCalled();
      expect(component.paymentError()).toMatch(/No se registró ningún cobro/);
    });

    it('adds the payment to the saved row when the balance is the same', async () => {
      // Another device added a charge of 200 and collected it: same balance, different amount_paid.
      vi.spyOn(service, 'readBookings').mockResolvedValue([{ ...shown, total_amount: '1200', amount_paid: '200', payment_status: 'partial' }]);
      await component.submitPayment({ amount: 500, method: 'cash' } as any);
      expect(service.registerPayment).toHaveBeenCalledWith(expect.objectContaining({ id: 7, amount_paid: '200' }), 500, 'cash', undefined);
    });
  });
});
