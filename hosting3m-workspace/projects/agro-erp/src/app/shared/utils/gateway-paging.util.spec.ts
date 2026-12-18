import { describe, expect, it, vi } from 'vitest';
import { fetchAllPages, GatewayPagingLimitError, sortByDateDesc } from './gateway-paging.util';

const rows = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ id: from + i }));

describe('fetchAllPages', () => {
  it('makes a single request when the first page is short', async () => {
    const fetchPage = vi.fn().mockResolvedValue(rows(1, 3));
    const result = await fetchAllPages(fetchPage, { pageSize: 5 });
    expect(result).toHaveLength(3);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith({ limit: 5, offset: 0, sort_by: 'id' });
  });

  it('keeps reading while pages come back full', async () => {
    const fetchPage = vi.fn()
      .mockResolvedValueOnce(rows(1, 5))
      .mockResolvedValueOnce(rows(6, 5))
      .mockResolvedValueOnce(rows(11, 2));
    const result = await fetchAllPages<{ id: number }>(fetchPage, { pageSize: 5 });
    expect(result.map(r => r.id)).toEqual(rows(1, 12).map(r => r.id));
    expect(fetchPage.mock.calls.map(c => c[0].offset)).toEqual([0, 5, 10]);
  });

  it('asks one more page when the total is an exact multiple of the page size', async () => {
    const fetchPage = vi.fn().mockResolvedValueOnce(rows(1, 5)).mockResolvedValueOnce([]);
    expect(await fetchAllPages(fetchPage, { pageSize: 5 })).toHaveLength(5);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('drops rows repeated across pages', async () => {
    const fetchPage = vi.fn().mockResolvedValueOnce(rows(1, 3)).mockResolvedValueOnce([{ id: 3 }, { id: 4 }]);
    const result = await fetchAllPages<{ id: number }>(fetchPage, { pageSize: 3 });
    expect(result.map(r => r.id)).toEqual([1, 2, 3, 4]);
  });

  it('fails closed instead of returning a partial list past maxPages', async () => {
    const fetchPage = vi.fn().mockImplementation(async ({ offset }) => rows(offset + 1, 2));
    await expect(fetchAllPages(fetchPage, { pageSize: 2, maxPages: 3 })).rejects.toBeInstanceOf(GatewayPagingLimitError);
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it('propagates a page error (no partial result)', async () => {
    const fetchPage = vi.fn().mockResolvedValueOnce(rows(1, 2)).mockRejectedValueOnce(new Error('gateway'));
    await expect(fetchAllPages(fetchPage, { pageSize: 2 })).rejects.toThrow('gateway');
  });
});

describe('sortByDateDesc', () => {
  it('orders newest first, keeps ties stable and puts missing dates last', () => {
    const input = [
      { id: 'a', created_at: '2026-01-01T10:00:00Z' },
      { id: 'b', created_at: null },
      { id: 'c', created_at: '2026-03-01T10:00:00Z' },
      { id: 'd', created_at: '2026-01-01T10:00:00Z' },
      { id: 'e', created_at: 'not a date' }
    ];
    expect(sortByDateDesc(input, 'created_at').map(r => r.id)).toEqual(['c', 'a', 'd', 'b', 'e']);
    expect(input[0].id).toBe('a'); // the input is not mutated
  });
});
