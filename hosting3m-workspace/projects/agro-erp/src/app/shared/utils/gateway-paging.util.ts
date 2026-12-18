/**
 * Reads every row of a Meta-CRUD `getall`, page by page.
 *
 * The v6 gateway (`Build Query`, `sanitizePaginationParams`) answers at most `limit` rows
 * (1500 when the request sends none, 2000 at most) and says nothing when it cuts the list.
 * A screen that sums a whole history (herd, expenses, sale incomes) would silently show
 * partial totals once a company passes that size. This helper keeps asking until a page comes
 * back short.
 *
 * Pages are requested ordered by a unique column (`id` by default), because OFFSET paging over
 * a non-unique column (bulk loads share one `created_at`) can skip or repeat rows. Rows are
 * de-duplicated by `id` as a second guard. Callers re-sort the result for display.
 *
 * Fail-closed: past `maxPages` it throws instead of returning a partial list.
 */
export const GATEWAY_PAGE_SIZE = 1500;
export const GATEWAY_MAX_PAGES = 20;

export interface GatewayPage {
  limit: number;
  offset: number;
  sort_by: string;
}

export interface FetchAllPagesOptions {
  pageSize?: number;
  maxPages?: number;
  sortBy?: string;
}

export class GatewayPagingLimitError extends Error {
  constructor(maxPages: number, pageSize: number) {
    super(`La consulta superó ${maxPages * pageSize} registros; no se muestran datos parciales.`);
    this.name = 'GatewayPagingLimitError';
  }
}

export async function fetchAllPages<T>(
  fetchPage: (page: GatewayPage) => Promise<T[]>,
  options: FetchAllPagesOptions = {}
): Promise<T[]> {
  const pageSize = options.pageSize ?? GATEWAY_PAGE_SIZE;
  const maxPages = options.maxPages ?? GATEWAY_MAX_PAGES;
  const sortBy = options.sortBy ?? 'id';
  const rows: T[] = [];
  const seen = new Set<unknown>();

  for (let page = 0; page < maxPages; page++) {
    const batch = await fetchPage({ limit: pageSize, offset: page * pageSize, sort_by: sortBy });
    for (const row of batch) {
      const id = (row as { id?: unknown } | null)?.id;
      if (id !== undefined && id !== null) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      rows.push(row);
    }
    if (batch.length < pageSize) return rows;
  }
  throw new GatewayPagingLimitError(maxPages, pageSize);
}

/**
 * Sorts a copy newest first by a date-like column, rows without a valid value last
 * (same order as the gateway's `ORDER BY <col> DESC NULLS LAST`).
 */
export function sortByDateDesc<T>(rows: readonly T[], key: keyof T & string): T[] {
  const time = (row: T): number => {
    const value = row?.[key] as unknown;
    if (value === null || value === undefined || value === '') return Number.NEGATIVE_INFINITY;
    const parsed = Date.parse(String(value));
    return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
  };
  return rows
    .map((row, index) => ({ row, index, t: time(row) }))
    .sort((a, b) => (b.t === a.t ? a.index - b.index : b.t > a.t ? 1 : -1))
    .map(entry => entry.row);
}
