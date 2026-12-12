import { TestBed } from '@angular/core/testing';
import { TenantService } from 'core-auth';
import { PeriodCloseComponent } from './period-close.component';
import { PeriodCloseService } from '../../services/period-close.service';

const entry = { id: 1, id_company: 12, action: 'CLOSE', closed_through: '2026-10-31', previous_closed_through: null, reason: 'Octubre', actor_email: 'ana@example.test', actor_role: 'ADMIN', created_at: '2026-11-02T15:00:00Z' };

describe('PeriodCloseComponent', () => {
  const setup = async (load: any, submit: any = async () => ({ status: 'done' })) => {
    const svc = { load: jasmineLike(load), submit: jasmineLike(submit) };
    TestBed.configureTestingModule({ imports: [PeriodCloseComponent], providers: [
      { provide: PeriodCloseService, useValue: svc },
      { provide: TenantService, useValue: { activeTenantId: () => 12, activeTenant: () => ({ company_name: 'Prueba' }) } }] });
    const fixture = TestBed.createComponent(PeriodCloseComponent);
    fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, svc };
  };
  function jasmineLike(fn: any) { const calls: any[] = []; const f: any = async (...a: any[]) => { calls.push(a); return typeof fn === 'function' ? fn(...a) : fn; }; f.calls = calls; return f; }

  it('shows the company, the closed-through date and the history', async () => {
    const { el } = await setup({ status: 'ok', entries: [entry] });
    expect(el.querySelector('[data-test="company"]')?.textContent).toContain('Prueba');
    expect(el.querySelector('[data-test="company"]')?.textContent).toContain('12');
    expect(el.querySelector('[data-test="closed-through"]')?.textContent).toContain('31/10/2026');
    expect(el.querySelector('[data-test="history"]')?.textContent).toContain('ana@example.test');
  });

  it('shows explicit states instead of data', async () => {
    for (const [status, test] of [['unavailable', 'unavailable'], ['forbidden', 'forbidden'], ['mixed_companies', 'mixed'], ['no_tenant', 'no-tenant']]) {
      TestBed.resetTestingModule();
      const { el } = await setup({ status });
      expect(el.querySelector(`[data-test="${test}"]`)).toBeTruthy();
      expect(el.querySelector('[data-test="history"]')).toBeNull();
    }
  });

  it('requires a reason to reopen and sends nothing until confirmed', async () => {
    const { fixture, el, svc } = await setup({ status: 'ok', entries: [entry] });
    const click = (t: string) => { (el.querySelector(`[data-test="${t}"]`) as HTMLElement).click(); fixture.detectChanges(); };
    click('mode-reopen');
    fixture.componentInstance.target.set('2026-09-30');
    fixture.detectChanges();
    click('review');
    expect(el.querySelector('[data-test="form-error"]')?.textContent).toContain('motivo');
    expect(el.querySelector('[data-test="confirm"]')).toBeNull();
    fixture.componentInstance.reason.set('Corregir un gasto');
    click('review');
    expect(el.querySelector('[data-test="confirm"]')?.textContent).toContain('Prueba');
    expect(svc.submit.calls.length).toBe(0);
    click('confirm-yes'); await fixture.whenStable(); fixture.detectChanges();
    expect(svc.submit.calls[0][0]).toEqual({ action: 'REOPEN', closed_through: '2026-09-30', reason: 'Corregir un gasto' });
  });

  it('shows a database refusal instead of success', async () => {
    const { fixture, el } = await setup({ status: 'ok', entries: [entry] }, { status: 'refused', code: 'PERIOD_ADMIN_ONLY', message: 'Solo el administrador puede cerrar o reabrir periodos.' });
    fixture.componentInstance.mode.set('REOPEN'); fixture.componentInstance.target.set('2026-09-30'); fixture.componentInstance.reason.set('Corregir un gasto');
    await fixture.componentInstance.confirm(); fixture.detectChanges();
    expect(el.querySelector('[data-test="form-error"]')?.textContent).toContain('administrador');
    expect(el.querySelector('[data-test="notice"]')).toBeNull();
  });
});
