import { TestBed } from '@angular/core/testing';
import { AuditLogComponent } from './audit-log.component';
import { AuditLogService } from '../../services/audit-log.service';

const entry = { id: 1, id_company: 1, table_name: 'hotel_expenses', record_id: '7', action: 'UPDATE', old_values: { amount: 100 }, new_values: { amount: 150 },
  changed_fields: ['amount'], actor_email: 'ana@example.test', actor_role: 'ADMIN', actor_source: 'DB', occurred_at: '2026-10-05T15:00:00Z' };

describe('AuditLogComponent', () => {
  const setup = async (result: any) => {
    TestBed.configureTestingModule({ imports: [AuditLogComponent], providers: [{ provide: AuditLogService, useValue: { load: async () => result } }] });
    const fixture = TestBed.createComponent(AuditLogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('shows the entries with the previous and new value and flags direct DB changes', async () => {
    const el = await setup({ status: 'ok', entries: [entry] });
    const text = el.textContent ?? '';
    expect(text).toContain('ana@example.test');
    expect(text).toContain('Gastos');
    expect(text).toContain('100');
    expect(text).toContain('150');
    expect(text).toContain('BD');
    expect(el.querySelector('[data-test="count"]')?.textContent).toContain('1 de 1');
  });

  it('shows explicit messages instead of data for unavailable, forbidden and mixed companies', async () => {
    expect((await setup({ status: 'unavailable' })).querySelector('[data-test="unavailable"]')).toBeTruthy();
    TestBed.resetTestingModule();
    expect((await setup({ status: 'forbidden' })).querySelector('[data-test="forbidden"]')).toBeTruthy();
    TestBed.resetTestingModule();
    const el = await setup({ status: 'mixed_companies' });
    expect(el.querySelector('[data-test="mixed"]')).toBeTruthy();
    expect(el.querySelector('[data-test="table"]')).toBeNull();
  });
});
