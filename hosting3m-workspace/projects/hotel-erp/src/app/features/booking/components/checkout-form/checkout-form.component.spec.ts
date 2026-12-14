import { TestBed } from '@angular/core/testing';
import { TenantService } from 'core-auth';
import { CheckoutFormComponent } from './checkout-form.component';
import { BookingService } from '@features/booking/services/booking.service';

function setup(booking: Record<string, unknown>, canLeaveWithDebt = false, process: any = vi.fn(async (..._a: unknown[]) => ({ collected: 0, balanceLeft: 0, alreadyOut: false }))) {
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
});
