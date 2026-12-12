import { belongsToCompany, closeChoices, closeErrorMessage, currentClosedThrough, monthEnd, realEntries, reopenChoices, validateRequest } from './period-close';

const row = (id: number | string, over: any = {}) => ({ id, id_company: 1, action: 'CLOSE', closed_through: '2026-10-31', previous_closed_through: null, reason: null, actor_email: 'a@x.test', actor_role: 'ADMIN', created_at: '2026-12-01T10:00:00Z', ...over });
const TODAY = '2026-12-12';

describe('period-close logic', () => {
  it('drops the empty marker and sorts newest first by numeric id', () => {
    expect(realEntries([{}, row('9'), row('10'), row('2')]).map(e => String(e.id))).toEqual(['10', '9', '2']);
    expect(realEntries(null)).toEqual([]);
  });

  it('takes the effective date from the latest row; a full reopen means nothing closed', () => {
    expect(currentClosedThrough([])).toBeNull();
    expect(currentClosedThrough(realEntries([row(1), row(2, { action: 'REOPEN', closed_through: '2026-09-30' })]))).toBe('2026-09-30');
    expect(currentClosedThrough(realEntries([row(1), row(2, { action: 'REOPEN', closed_through: null })]))).toBeNull();
  });

  it('fails closed on tenant: needs an active company and every row of that company', () => {
    expect(belongsToCompany([row(1)] as any, null)).toBe(false);
    expect(belongsToCompany([row(1)] as any, 1)).toBe(true);
    expect(belongsToCompany([row(1, { id_company: '1' })] as any, 1)).toBe(true);
    expect(belongsToCompany([row(1), row(2, { id_company: 2 })] as any, 1)).toBe(false);
    expect(belongsToCompany([row(1, { id_company: null })] as any, 1)).toBe(false);
    expect(belongsToCompany([row(1)] as any, 12)).toBe(false);
  });

  it('computes month ends', () => {
    expect(monthEnd('2026-02-10')).toBe('2026-02-28');
    expect(monthEnd('2028-02-10')).toBe('2028-02-29');
    expect(monthEnd('2026-10-01')).toBe('2026-10-31');
  });

  it('offers only completed months after the closed date, oldest first', () => {
    expect(closeChoices('2026-10-31', TODAY).map(c => c.value)).toEqual(['2026-11-30']);
    expect(closeChoices('2026-11-30', TODAY)).toEqual([]);
    const fresh = closeChoices(null, TODAY).map(c => c.value);
    expect(fresh.at(-1)).toBe('2026-11-30');
    expect(fresh.length).toBe(24);
    expect(fresh.includes('2026-12-31')).toBe(false);
  });

  it('offers reopen targets strictly before the closed date, newest first', () => {
    expect(reopenChoices(null)).toEqual([]);
    const o = reopenChoices('2026-10-31').map(c => c.value);
    expect(o[0]).toBe('2026-09-30');
    expect(o.includes('2026-10-31')).toBe(false);
  });

  it('validates a close', () => {
    expect(validateRequest('CLOSE', '2026-11-30', ' ok ', '2026-10-31', TODAY)).toEqual({ ok: true, request: { action: 'CLOSE', closed_through: '2026-11-30', reason: 'ok' } });
    expect(validateRequest('CLOSE', '2026-11-30', '', null, TODAY)).toMatchObject({ ok: true, request: { reason: null } });
    expect(validateRequest('CLOSE', null, '', null, TODAY).ok).toBe(false);
    expect(validateRequest('CLOSE', '2026-11-15', '', null, TODAY).ok).toBe(false);   // not a month end
    expect(validateRequest('CLOSE', '2026-12-31', '', null, TODAY).ok).toBe(false);   // current month
    expect(validateRequest('CLOSE', '2026-10-31', '', '2026-10-31', TODAY).ok).toBe(false); // not forward
  });

  it('validates a reopen: backward, month end, reason of 5+ characters', () => {
    expect(validateRequest('REOPEN', '2026-09-30', 'Corregir gasto de octubre', '2026-10-31', TODAY)).toMatchObject({ ok: true, request: { closed_through: '2026-09-30' } });
    expect(validateRequest('REOPEN', null, 'Corregir todo', '2026-10-31', TODAY)).toMatchObject({ ok: true, request: { closed_through: null } });
    expect(validateRequest('REOPEN', '2026-09-30', 'ab', '2026-10-31', TODAY).ok).toBe(false);
    expect(validateRequest('REOPEN', '2026-10-31', 'motivo largo', '2026-10-31', TODAY).ok).toBe(false);
    expect(validateRequest('REOPEN', '2026-09-30', 'motivo largo', null, TODAY).ok).toBe(false);
    expect(validateRequest('REOPEN', '2026-09-15', 'motivo largo', '2026-10-31', TODAY).ok).toBe(false);
  });

  it('maps gateway codes to safe Spanish messages', () => {
    expect(closeErrorMessage('PERIOD_ADMIN_ONLY', 'x')).toContain('administrador');
    expect(closeErrorMessage('DB_ERROR', 'fallback')).toBe('fallback');
    expect(closeErrorMessage(undefined, 'fallback')).toBe('fallback');
  });
});
