import { RackFilter } from './room-view';

/** The fixed default order of the summary cards. Ties, zeros and unknown counts all fall back to it. */
export const CARD_DEFAULT_ORDER: readonly RackFilter[] =
  ['available', 'departures', 'arrivals', 'cleaning', 'occupied', 'maintenance', 'receivable'];

/** `null` = unknown (shown as "—"). */
export type CardCounts = Partial<Record<RackFilter, number | null>>;

function rank(count: number | null | undefined): 0 | 1 | 2 {
  if (count === null || count === undefined || !Number.isFinite(count)) return 2; // unknown
  return count > 0 ? 0 : 1; // known positive, then known zero
}

/**
 * Cards by count, descending: known positive counts first, then known zeros, then unknown counts last.
 * Equal counts, zeros and unknowns keep the default order, so the result is deterministic for any input.
 * Filters missing from `defaultOrder` are ignored; filters missing from `counts` are unknown.
 */
export function sortCards(counts: CardCounts, defaultOrder: readonly RackFilter[] = CARD_DEFAULT_ORDER): RackFilter[] {
  return defaultOrder
    .map((key, index) => ({ key, index, count: counts[key] ?? null }))
    .sort((a, b) => {
      const ra = rank(a.count);
      const rb = rank(b.count);
      if (ra !== rb) return ra - rb;
      if (ra === 0 && a.count !== b.count) return (b.count as number) - (a.count as number);
      return a.index - b.index;
    })
    .map(c => c.key);
}

/**
 * The order is frozen once the data has loaded, so a card never moves under the cursor. It is recomputed only
 * when loading finishes while unlocked: the first load, or after `unlockOrder` (the "Actualizar" button).
 */
export interface OrderState { order: readonly RackFilter[]; locked: boolean }

export const INITIAL_ORDER_STATE: OrderState = { order: CARD_DEFAULT_ORDER, locked: false };

export interface OrderInput {
  counts: CardCounts;
  /** True while rooms or reservations are being fetched. */
  loading: boolean;
  /** True once at least one room is known; an empty list cannot be told apart from a load that has not happened. */
  ready: boolean;
}

/** Returns the same object when nothing changes, so it is safe to call from an effect. */
export function advanceOrder(state: OrderState, input: OrderInput): OrderState {
  if (state.locked || input.loading || !input.ready) return state;
  return { order: sortCards(input.counts), locked: true };
}

/** "Actualizar": the next completed load may reorder the cards. */
export function unlockOrder(state: OrderState): OrderState {
  return state.locked ? { ...state, locked: false } : state;
}
