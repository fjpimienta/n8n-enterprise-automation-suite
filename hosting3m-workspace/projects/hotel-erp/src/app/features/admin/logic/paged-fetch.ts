/**
 * Reads every page of a gateway `getall`. The v5 CRUD caps one answer at `limit` rows (default 1500, client max 2000)
 * and, without a stable order, silently drops the rest. Callers sort by `id` so `offset` paging is stable.
 * Pure: the page reader is injected, so it runs without HTTP.
 */
export const PAGE_LIMIT = 2000;
export const MAX_PAGES = 20;

export interface PagedResult<T> {
  rows: T[];
  pages: number;
  /** True when the ceiling was reached with a full last page: there may be more rows than were read. */
  truncated: boolean;
}

export interface PagedOptions<T> {
  limit?: number;
  maxPages?: number;
  /** Rows to keep (real id, active company...). The page size is judged on the RAW page, before this filter. */
  accept?: (row: T) => boolean;
}

/**
 * Pages until a page returns fewer than `limit` raw rows (an exact multiple of `limit` ends on the empty page that
 * follows). A page that adds nothing new (the server ignored `offset`) also ends the loop, so it can never spin.
 * A failed page rejects: a partial list would give wrong balances, so nothing is returned.
 */
export async function fetchAllPages<T extends { id?: unknown }>(
  readPage: (offset: number, limit: number) => Promise<T[]>,
  options: PagedOptions<T> = {}
): Promise<PagedResult<T>> {
  const limit = options.limit ?? PAGE_LIMIT;
  const maxPages = options.maxPages ?? MAX_PAGES;
  const accept = options.accept ?? (() => true);
  const rows: T[] = [];
  const seen = new Set<string>();
  let pages = 0;
  for (let page = 0; page < maxPages; page++) {
    const raw = await readPage(page * limit, limit);
    pages++;
    let added = 0;
    for (const row of raw) {
      if (!accept(row)) continue;
      const key = String(row.id);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(row);
      added++;
    }
    if (raw.length < limit) return { rows, pages, truncated: false };
    if (added === 0) return { rows, pages, truncated: false };
  }
  return { rows, pages, truncated: true };
}
