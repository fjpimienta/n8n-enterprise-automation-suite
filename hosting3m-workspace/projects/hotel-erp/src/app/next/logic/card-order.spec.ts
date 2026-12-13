import { describe, expect, it } from 'vitest';
import { CARD_DEFAULT_ORDER, INITIAL_ORDER_STATE, advanceOrder, sortCards, unlockOrder } from './card-order';

const zeros = { available: 0, departures: 0, arrivals: 0, cleaning: 0, occupied: 0, maintenance: 0, receivable: 0 };

describe('sortCards', () => {
  it('orders by count, descending', () => {
    expect(sortCards({ ...zeros, available: 15, occupied: 3, receivable: 1 }).slice(0, 3)).toEqual(['available', 'occupied', 'receivable']);
  });
  it('keeps the default order among ties', () => {
    expect(sortCards({ ...zeros, arrivals: 2, cleaning: 2, receivable: 2, available: 2 })).toEqual(
      ['available', 'arrivals', 'cleaning', 'receivable', 'departures', 'occupied', 'maintenance']);
  });
  it('puts zeros last, in default order', () => {
    expect(sortCards({ ...zeros, receivable: 1, maintenance: 4 })).toEqual(
      ['maintenance', 'receivable', 'available', 'departures', 'arrivals', 'cleaning', 'occupied']);
  });
  it('all zeros give the default order', () => expect(sortCards(zeros)).toEqual([...CARD_DEFAULT_ORDER]));
  it('puts unknown counts after the zeros, in default order', () => {
    expect(sortCards({ ...zeros, available: 5, departures: null, arrivals: null, occupied: 1 })).toEqual(
      ['available', 'occupied', 'cleaning', 'maintenance', 'receivable', 'departures', 'arrivals']);
  });
  it('treats missing and non-finite counts as unknown', () => {
    expect(sortCards({ available: NaN, cleaning: 2 })).toEqual(
      ['cleaning', 'available', 'departures', 'arrivals', 'occupied', 'maintenance', 'receivable']);
  });
  it('is stable on equal data and does not mutate its inputs', () => {
    const counts = { ...zeros, occupied: 3, cleaning: 3 };
    const order = [...CARD_DEFAULT_ORDER];
    const first = sortCards(counts, order);
    expect(sortCards(counts, order)).toEqual(first);
    expect(order).toEqual([...CARD_DEFAULT_ORDER]);
  });
  it('returns every card exactly once', () => {
    expect([...sortCards({ ...zeros, occupied: 3, cleaning: null })].sort()).toEqual([...CARD_DEFAULT_ORDER].sort());
  });
});

describe('advanceOrder', () => {
  const loaded = { loading: false, ready: true };
  it('keeps the default order while loading or before any room is known', () => {
    expect(advanceOrder(INITIAL_ORDER_STATE, { counts: { cleaning: 9 }, loading: true, ready: true })).toBe(INITIAL_ORDER_STATE);
    expect(advanceOrder(INITIAL_ORDER_STATE, { counts: { cleaning: 9 }, loading: false, ready: false })).toBe(INITIAL_ORDER_STATE);
  });
  it('sorts and locks when the first load finishes', () => {
    const s = advanceOrder(INITIAL_ORDER_STATE, { counts: { ...zeros, cleaning: 4 }, ...loaded });
    expect(s.locked).toBe(true);
    expect(s.order[0]).toBe('cleaning');
  });
  it('does not reorder on later data changes, even repeated loads', () => {
    const s = advanceOrder(INITIAL_ORDER_STATE, { counts: { ...zeros, cleaning: 4 }, ...loaded });
    expect(advanceOrder(s, { counts: { ...zeros, occupied: 20 }, ...loaded })).toBe(s);
  });
  it('reorders after unlock, once loading finishes', () => {
    const s = advanceOrder(INITIAL_ORDER_STATE, { counts: { ...zeros, cleaning: 4 }, ...loaded });
    const u = unlockOrder(s);
    expect(u.locked).toBe(false);
    expect(advanceOrder(u, { counts: { ...zeros, occupied: 20 }, loading: true, ready: true })).toBe(u);
    expect(advanceOrder(u, { counts: { ...zeros, occupied: 20 }, ...loaded }).order[0]).toBe('occupied');
  });
  it('unlocking an unlocked state changes nothing', () => expect(unlockOrder(INITIAL_ORDER_STATE)).toBe(INITIAL_ORDER_STATE));
});
