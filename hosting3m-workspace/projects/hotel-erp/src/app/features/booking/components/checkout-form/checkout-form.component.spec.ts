import { TestBed } from '@angular/core/testing';
import { TenantService } from 'core-auth';
import { CheckoutFormComponent } from './checkout-form.component';
import { BookingService } from '@features/booking/services/booking.service';

function setup(booking: Record<string, unknown>, canLeaveWithDebt = false, process: any = vi.fn(async (..._a: unknown[]) => ({ collected: 0, balanceLeft: 0, alreadyOut: false })), backdate = false) {
  TestBed.configureTestingModule({
    imports: [CheckoutFormComponent],
    providers: [
      { provide: BookingService, useValue: { processCheckout: process } },
      { provide: TenantService, useValue: { activeTenantId: () => 1 } }
    ]
  });
  const f = TestBed.createComponent(CheckoutFormComponent);
  f.componentRef.setInput('room', { id: 5, room_number: '105' });
  f.componentRef.setInput('reservation', { id: 70, ...booking });
  f.componentRef.setInput('canLeaveWithDebt', canLeaveWithDebt);
  f.componentRef.setInput('canBackdate', backdate);
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  const check = () => { f.componentInstance.checkoutForm.patchValue({ tvRemote: true, acRemote: true, keys: true }); f.detectChanges(); };
  const submit = async () => { await f.componentInstance.confirmFullCheckout(); f.detectChanges(); };
  return { f, el, check, submit, process };
}

describe('CheckoutFormComponent', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));

  it('shows the final account', () => {
    const { el } = setup({ total_amount: '1000', amount_paid: '400' });
    const text = el.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Total de la estancia');
    expect(text).toContain('$600.00');
  });

  it('with a balance, the button stays disabled until collecting is chosen', async () => {
    const { f, el, check, submit, process } = setup({ total_amount: 1000, amount_paid: 400 });
    check();
    const btn = el.querySelector('button[type=submit]') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    await submit();
    expect(process).not.toHaveBeenCalled();
    f.componentInstance.setMode('collect');
    f.detectChanges();
    expect(btn.disabled).toBe(false);
    expect(btn.textContent).toContain('Cobrar');
  });

  it('non-ADMIN never sees the debt option and cannot leave with debt', async () => {
    const { f, el, check, submit, process } = setup({ total_amount: 1000, amount_paid: 400 }, false);
    expect(el.textContent).not.toContain('Salir con adeudo');
    check();
    f.componentInstance.setMode('debt');
    await submit();
    expect(process).not.toHaveBeenCalled();
    expect(f.componentInstance.error()).toContain('administrador');
  });

  it('ADMIN can leave with debt: the service is told so', async () => {
    const { f, check, submit, process } = setup({ total_amount: 1000, amount_paid: 400 }, true);
    check();
    f.componentInstance.setMode('debt');
    await submit();
    expect(process).toHaveBeenCalledWith(expect.anything(), 70, expect.any(String), expect.anything(), { collect: undefined, leaveWithDebt: true, allowDebt: true });
    expect(f.componentInstance.result()).not.toBeNull();
  });

  it('collect sends the chosen method and shows the success state', async () => {
    const process: any = vi.fn(async (..._a: unknown[]) => ({ collected: 600, balanceLeft: 0, alreadyOut: false }));
    const { f, el, check, submit } = setup({ total_amount: 1000, amount_paid: 400 }, false, process);
    check();
    f.componentInstance.setMode('collect');
    f.componentInstance.setMethod('transfer');
    await submit();
    expect(process.mock.calls[0][4]).toEqual({ collect: { method: 'transfer' }, leaveWithDebt: false, allowDebt: false });
    expect(el.textContent).toContain('Check-out completado');
    expect(el.textContent).toContain('$600.00');
  });

  it('ignores a second submit while writing and shows the error on failure, allowing a retry', async () => {
    let release!: () => void;
    const process: any = vi.fn((..._a: unknown[]) => new Promise<any>((res, rej) => { release = () => rej(new Error('Fallo DB')); }));
    const { f, el, check } = setup({ total_amount: 100, amount_paid: 100 }, false, process);
    check();
    const first = f.componentInstance.confirmFullCheckout();
    await f.componentInstance.confirmFullCheckout();
    expect(process).toHaveBeenCalledTimes(1);
    expect(f.componentInstance.submitting()).toBe(true);
    release(); await first; f.detectChanges();
    expect(f.componentInstance.submitting()).toBe(false);
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Fallo DB');
    expect((el.querySelector('button[type=submit]') as HTMLButtonElement).disabled).toBe(false);
  });

  describe('backdated departure (ADMIN)', () => {
    const paid = { total_amount: 1000, amount_paid: 1000, check_in: '2026-12-19T15:00:00-06:00', check_out: '2026-12-21T00:00:00.000Z' };

    it('does not show the departure choice to a non-admin', () => {
      const { el } = setup(paid, false, undefined, false);
      expect(el.textContent).not.toContain('Salida en otra fecha');
    });

    it('warns once before saving "now" for a stay whose booked departure passed, then goes through', async () => {
      const { f, check, submit, process } = setup(paid, false, undefined, true);
      check();
      await submit();
      expect(process).not.toHaveBeenCalled();
      expect(f.componentInstance.error()).toContain('AHORA');
      await submit();
      expect(process).toHaveBeenCalledTimes(1);
      expect((process.mock.calls[0] as any[])[4].checkOutAt).toBeUndefined();
    });

    it('does not warn when the guest leaves on the booked day or earlier', async () => {
      const { check, submit, process } = setup({ ...paid, check_out: '2099-01-01T00:00:00.000Z' }, false, undefined, true);
      check();
      await submit();
      expect(process).toHaveBeenCalledTimes(1);
    });

    it('sends the chosen real departure', async () => {
      const { f, check, submit, process } = setup(paid, false, undefined, true);
      check();
      f.componentInstance.setDepartureMode('past');
      f.componentInstance.departureAt.set('2026-12-21T11:30');
      await submit();
      expect((process.mock.calls[0] as any[])[4].checkOutAt).toBe('2026-12-21T11:30');
    });

    it('refuses "other date" with an empty or incomplete date-time instead of saving now', async () => {
      const { f, check, submit, process } = setup(paid, false, undefined, true);
      check();
      f.componentInstance.setDepartureMode('past');
      f.componentInstance.departureAt.set('');
      await submit();
      expect(process).not.toHaveBeenCalled();
      expect(f.componentInstance.error()).toContain('completas');
    });
  });
});
