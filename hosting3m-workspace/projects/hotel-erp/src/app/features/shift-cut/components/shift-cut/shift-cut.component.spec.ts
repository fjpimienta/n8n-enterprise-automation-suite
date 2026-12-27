import { TestBed } from '@angular/core/testing';
import { OpenShift } from '../../logic/shift-cut';
import { ShiftCutService } from '../../services/shift-cut.service';
import { ShiftCutComponent } from './shift-cut.component';

const shift: OpenShift = { previousId: 3, openedAt: '2026-12-26T14:00:00Z', opening: 500, cashIn: 700, cashInCount: 2, cashOut: 100, cashOutCount: 1, cancelled: 0, late: 0, expected: 1100 };

describe('ShiftCutComponent', () => {
  const setup = async (loads: any[], saved: any = { status: 'done' }) => {
    const calls: any[] = [];
    let n = 0;
    const service = { load: async () => loads[Math.min(n++, loads.length - 1)], save: async (r: any) => { calls.push(r); return saved; } };
    TestBed.configureTestingModule({ imports: [ShiftCutComponent], providers: [{ provide: ShiftCutService, useValue: service }] });
    const fixture = TestBed.createComponent(ShiftCutComponent);
    const settle = async () => { fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges(); };
    await settle();
    const el = fixture.nativeElement as HTMLElement;
    const text = (t: string) => el.querySelector(`[data-test="${t}"]`)?.textContent?.trim();
    const click = async (t: string) => { (el.querySelector(`[data-test="${t}"]`) as HTMLElement).click(); await settle(); };
    return { c: fixture.componentInstance, el, text, click, calls, settle };
  };
  const ok = (s: OpenShift = shift) => ({ status: 'ok', shift: s, cuts: [] });

  it('shows the expected amount only after the count', async () => {
    const t = await setup([ok()]);
    expect(t.el.textContent).not.toContain('1,100');
    await t.click('compare');
    expect(t.text('form-error')).toContain('Escribe el efectivo');
    t.c.edit('counted', 1080);
    await t.click('compare');
    expect(t.text('expected')).toContain('1,100');
    expect(t.text('difference')).toMatch(/^Faltan .*20/);
  });

  it('asks for a note, then saves what was on screen', async () => {
    const t = await setup([ok()]);
    t.c.edit('counted', 1080); t.c.edit('withdrawn', 580);
    await t.click('compare');
    await t.click('save');
    expect(t.text('form-error')).toContain('nota');
    expect(t.calls).toEqual([]);
    t.c.note.set('Faltó cambio');
    await t.click('save');
    expect(t.calls).toEqual([{ previous_id: 3, expected_cash: 1100, counted_cash: 1080, withdrawn_cash: 580, note: 'Faltó cambio' }]);
    expect(t.text('notice')).toBe('Corte guardado.');
    expect(t.c.counted()).toBeNull();
  });

  it('shows the new amounts when something was recorded meanwhile, keeping the count', async () => {
    const t = await setup([ok(), ok(), ok({ ...shift, cashIn: 750, expected: 1150 })], { status: 'changed', message: 'Hubo movimientos nuevos.' });
    t.c.edit('counted', 1100);
    await t.click('compare');
    await t.click('save');
    expect(t.text('form-error')).toContain('movimientos nuevos');
    expect(t.text('expected')).toContain('1,150');
    expect(t.c.counted()).toBe(1100);
  });

  it('goes back to the first step when the count changes', async () => {
    const t = await setup([ok()]);
    t.c.edit('counted', 1100);
    await t.click('compare');
    t.c.edit('counted', 1101); await t.settle();
    expect(t.el.querySelector('[data-test="save"]')).toBeNull();
  });

  it('explains the first cut and the states without data', async () => {
    let t = await setup([ok({ ...shift, previousId: null, openedAt: null, opening: 0, expected: null })]);
    expect(t.text('first')).toContain('primer corte');
    t.c.edit('counted', 800);
    await t.click('compare');
    expect(t.el.querySelector('[data-test="difference"]')).toBeNull();
    for (const [status, test] of [['unavailable', 'unavailable'], ['mixed_companies', 'mixed'], ['no_tenant', 'no-tenant']]) {
      TestBed.resetTestingModule();
      t = await setup([{ status }]);
      expect(t.text(test)).toBeTruthy();
      expect(t.el.querySelector('[data-test="counted"]')).toBeNull();
    }
  });
});
