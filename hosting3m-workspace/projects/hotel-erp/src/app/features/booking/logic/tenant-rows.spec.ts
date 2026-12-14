import { inTenant, onlyTenant } from './tenant-rows';

describe('tenant rows (fail-closed)', () => {
  it('accepts only rows of the active company, numeric or text', () => {
    expect(inTenant({ id_company: 1 }, 1)).toBe(true);
    expect(inTenant({ id_company: '1' }, 1)).toBe(true);
    expect(inTenant({ id_company: 2 }, 1)).toBe(false);
  });
  it('refuses rows without a company and an unknown tenant', () => {
    expect(inTenant({}, 1)).toBe(false);
    expect(inTenant({ id_company: null }, 1)).toBe(false);
    expect(inTenant({ id_company: 1 }, null)).toBe(false);
    expect(inTenant({ id_company: 1 }, 0)).toBe(false);
    expect(inTenant(null, 1)).toBe(false);
  });
  it('filters a list and returns nothing when the tenant is unknown', () => {
    const rows = [{ id: 1, id_company: 1 }, { id: 2, id_company: 2 }, { id: 3 }];
    expect(onlyTenant(rows, 1).map(r => r.id)).toEqual([1]);
    expect(onlyTenant(rows, undefined)).toEqual([]);
  });
});
