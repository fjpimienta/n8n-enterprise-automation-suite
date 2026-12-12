import { TestBed } from '@angular/core/testing';
import { GatewayError } from '@features/finance/logic/gateway-error';
import { TenantService } from 'core-auth';
import { BankReconciliationComponent } from './bank-reconciliation.component';
import { ReconciliationService } from '../../services/reconciliation.service';

const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
const START = '2026-06-01'; // already started (and not before the ledger's own start), whatever the real date is
const okLoad = (over: any = {}) => ({
  status: 'ok', start: START, corrections: [],
  source: { bookings: [{ id: 1, status: 'confirmed' }], expenses: [], capital: [],
    payments: [{ id: 7, id_company: 1, booking_id: 1, paid_at: TODAY, amount: 100, method: 'transfer' }],
    cashMovements: [{ id: 1, id_company: 1, movement_date: START, type: 'OPENING', account: 'BANK', amount: 1000, derived: false }] },
  ...over,
});

describe('BankReconciliationComponent', () => {
  const setup = async (load: any, svcOver: any = {}) => {
    const calls: any = { saveOpening: [], registerTransfer: [], correctPaymentMethod: [] };
    const svc = {
      load: vi.fn(async () => (typeof load === 'function' ? load() : load)),
      saveOpening: vi.fn(async (...a: any[]) => { calls.saveOpening.push(a); }),
      registerTransfer: vi.fn(async (...a: any[]) => { calls.registerTransfer.push(a); }),
      correctPaymentMethod: vi.fn(async (...a: any[]) => { calls.correctPaymentMethod.push(a); }),
      ...svcOver,
    };
    TestBed.configureTestingModule({ imports: [BankReconciliationComponent], providers: [
      { provide: ReconciliationService, useValue: svc },
      { provide: TenantService, useValue: { activeTenantId: () => 1, activeTenant: () => ({ company_name: 'Hotel' }) } }] });
    const fixture = TestBed.createComponent(BankReconciliationComponent);
    fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const q = (t: string) => el.querySelector(`[data-test="${t}"]`) as HTMLElement | null;
    const click = async (t: string) => { q(t)!.click(); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };
    const type = async (t: string, v: string) => { const i = q(t) as HTMLInputElement; i.value = v; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };
    return { fixture, el, q, click, type, svc, calls };
  };

  it('shows the active company, the start date and the derived balances', async () => {
    const { q } = await setup(okLoad());
    expect(q('company')!.textContent).toContain('Hotel');
    expect(q('company')!.textContent).toContain('1');
    expect(q('start')!.textContent).toContain('01/06/2026');
    expect(q('balance-BANK')!.textContent).toContain('1,100.00'); // 1000 opening + 100 transfer payment
  });

  it('shows explicit states instead of data', async () => {
    for (const [status, test] of [['unavailable', 'unavailable'], ['forbidden', 'forbidden'], ['mixed_companies', 'mixed'], ['no_tenant', 'no-tenant'], ['not_configured', 'not-configured']]) {
      TestBed.resetTestingModule();
      const { q } = await setup({ status });
      expect(q(test)).toBeTruthy();
      expect(q('balance-BANK')).toBeNull();
    }
  });

  it('shows an error state when the load fails', async () => {
    const { q } = await setup(() => { throw new GatewayError('Sin conexión'); });
    expect(q('error')!.textContent).toContain('Sin conexión');
  });

  it('asks for the openings while one is missing, and only offers the missing account', async () => {
    const { q, click } = await setup(okLoad());
    expect(q('needs-opening')).toBeTruthy();
    await click('open-opening');
    expect(q('open-cash')).toBeTruthy();
    expect(q('open-bank')).toBeNull();
  });

  it('saves the opening with isSubmitting, shows success and reloads', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => (release = r));
    const { q, click, type, svc, fixture } = await setup(okLoad(), { saveOpening: vi.fn(async () => { await gate; }) });
    await click('open-opening');
    await type('open-cash', '50');
    const done = (async () => { await click('save-opening'); })();
    fixture.detectChanges();
    expect((q('save-opening') as HTMLButtonElement | null)?.disabled).toBe(true);
    release(); await done; await fixture.whenStable(); fixture.detectChanges();
    expect(svc.saveOpening).toHaveBeenCalledWith({ bank: '', cash: '50' }, ['CASH'], START);
    expect(q('success')!.textContent).toContain('Saldos iniciales guardados');
    expect(svc.load).toHaveBeenCalledTimes(2);
  });

  it('shows a PERIOD_CLOSED refusal as an error, never as success', async () => {
    const msg = 'El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.';
    const { q, click, type, fixture } = await setup(okLoad(), { correctPaymentMethod: vi.fn(async () => { throw new GatewayError(msg, 'PERIOD_CLOSED', '2026-10-31'); }) });
    await click('correct-7');
    expect(q('correction-form')).toBeTruthy();
    (q('new-method') as HTMLSelectElement).value = 'cash'; q('new-method')!.dispatchEvent(new Event('change'));
    await type('reason', 'capturado mal');
    await click('save-correction');
    fixture.detectChanges();
    expect(q('form-error')!.textContent).toContain(msg);
    expect(q('success')).toBeNull();
    expect((q('save-correction') as HTMLButtonElement).disabled).toBe(false); // can retry
  });

  it('sends the correction with the payment, the new method and the reason', async () => {
    const { q, click, type, calls } = await setup(okLoad());
    await click('correct-7');
    (q('new-method') as HTMLSelectElement).value = 'cash'; q('new-method')!.dispatchEvent(new Event('change'));
    await type('reason', 'capturado mal');
    await click('save-correction');
    expect(calls.correctPaymentMethod[0][0]).toEqual({ paymentId: 7, newMethod: 'cash', reason: 'capturado mal' });
    expect(calls.correctPaymentMethod[0][1]).toBe('transfer');
    expect(q('success')!.textContent).toContain('corregido');
  });

  it('registers a deposit through the service with the start date', async () => {
    const { click, type, calls } = await setup(okLoad());
    await click('open-transfer');
    await type('tr-amount', '200');
    await click('save-transfer');
    expect(calls.registerTransfer[0][0]).toMatchObject({ type: 'TRANSFER_CASH_TO_BANK', amount: '200', date: TODAY });
    expect(calls.registerTransfer[0][1]).toBe(START);
  });

  it('does not submit twice while a write is running', async () => {
    let release!: () => void;
    const gate = new Promise<void>(r => (release = r));
    const { click, type, svc, fixture } = await setup(okLoad(), { registerTransfer: vi.fn(async () => { await gate; }) });
    await click('open-transfer');
    await type('tr-amount', '10');
    const first = click('save-transfer');
    await click('save-transfer');
    release(); await first; await fixture.whenStable();
    expect(svc.registerTransfer).toHaveBeenCalledTimes(1);
  });

  it('says tracking has not started when today is before the start date', async () => {
    const { q } = await setup(okLoad({ start: '2999-01-01' }));
    expect(q('not-started')).toBeTruthy();
    expect(q('balance-BANK')).toBeNull();
  });
});
