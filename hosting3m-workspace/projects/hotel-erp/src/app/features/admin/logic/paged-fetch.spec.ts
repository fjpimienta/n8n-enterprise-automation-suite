import { MAX_PAGES, PAGE_LIMIT, fetchAllPages } from './paged-fetch';

const rows = (from: number, n: number, extra: Record<string, unknown> = {}) => Array.from({ length: n }, (_, i) => ({ id: from + i, id_company: 1, ...extra }));
/** A fake gateway holding `all` rows, answering `limit` rows from `offset`. */
const gateway = (all: { id: number }[]) => vi.fn(async (offset: number, limit: number) => all.slice(offset, offset + limit));

describe('fetchAllPages', () => {
  it('single page: one request, everything returned', async () => {
    const read = gateway(rows(1, 120));
    const r = await fetchAllPages(read, { limit: 500 });
    expect(r).toMatchObject({ pages: 1, truncated: false });
    expect(r.rows).toHaveLength(120);
    expect(read).toHaveBeenCalledWith(0, 500);
  });

  it('multiple pages: reads offsets 0, limit, 2*limit and merges them all (the 1609-row case)', async () => {
    const read = gateway(rows(1, 1609));
    const r = await fetchAllPages(read, { limit: 700 });
    expect(r.rows).toHaveLength(1609);
    expect(r.pages).toBe(3);
    expect(read.mock.calls.map(c => c[0])).toEqual([0, 700, 1400]);
    expect(r.truncated).toBe(false);
  });

  it('uses the production limit of 2000 by default', async () => {
    const read = gateway(rows(1, 1609));
    await fetchAllPages(read);
    expect(read).toHaveBeenCalledWith(0, PAGE_LIMIT);
    expect(PAGE_LIMIT).toBe(2000);
  });

  it('exact multiple of the limit: ends on the following empty page, nothing lost or repeated', async () => {
    const read = gateway(rows(1, 1000));
    const r = await fetchAllPages(read, { limit: 500 });
    expect(r.rows).toHaveLength(1000);
    expect(r.pages).toBe(3);
    expect(r.truncated).toBe(false);
  });

  it('the gateway empty marker [{}] ends the loop and is dropped', async () => {
    const read = vi.fn(async (offset: number) => (offset === 0 ? rows(1, 500) : [{}]));
    const r = await fetchAllPages<any>(read, { limit: 500, accept: row => Number(row.id) > 0 });
    expect(r.rows).toHaveLength(500);
    expect(r.pages).toBe(2);
  });

  it('ceiling reached: stops, keeps what was read and flags truncation', async () => {
    const read = gateway(rows(1, 100));
    const r = await fetchAllPages(read, { limit: 10, maxPages: 3 });
    expect(r).toMatchObject({ pages: 3, truncated: true });
    expect(r.rows).toHaveLength(30);
    expect(read).toHaveBeenCalledTimes(3);
    expect(MAX_PAGES).toBe(20);
  });

  it('drops rows of another tenant, and judges the page size on the raw page', async () => {
    const all = [...rows(1, 6), ...rows(7, 4, { id_company: 2 })];
    const read = gateway(all);
    const r = await fetchAllPages(read, { limit: 5, accept: (row: any) => row.id_company === 1 });
    expect(r.rows.map(x => x.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.pages).toBe(3); // pages 1 and 2 are full (5 raw rows each, foreign ones included); the empty third ends it
  });

  it('a server that ignores offset cannot make it loop forever', async () => {
    const read = vi.fn(async () => rows(1, 5));
    const r = await fetchAllPages(read, { limit: 5 });
    expect(r.rows).toHaveLength(5);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('a failed page rejects: no partial list', async () => {
    const read = vi.fn(async (offset: number) => { if (offset > 0) throw new Error('boom'); return rows(1, 5); });
    await expect(fetchAllPages(read, { limit: 5 })).rejects.toThrow('boom');
  });
});
