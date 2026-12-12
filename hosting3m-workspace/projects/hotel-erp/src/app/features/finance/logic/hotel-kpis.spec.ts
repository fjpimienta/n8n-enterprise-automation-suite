import { compareHotelKpis, computeHotelKpis, daysInRange, pctChange, previousRange } from './hotel-kpis';

const bk = (check_in: string, check_out: string, total_amount: number, status = 'confirmed') =>
  ({ check_in, check_out, total_amount, status });
const june = { start: '2026-06-01', end: '2026-06-30' };

describe('hotel-kpis', () => {
  it('counts days and previous range', () => {
    expect(daysInRange(june)).toBe(30);
    expect(previousRange(june)).toEqual({ start: '2026-05-02', end: '2026-05-31' });
  });

  it('computes occupancy, ADR and RevPAR net of 18% taxes', () => {
    // 2 nights, 2360 gross -> 2000 net
    const k = computeHotelKpis([bk('2026-06-10T00:00:00Z', '2026-06-12T00:00:00Z', 2360)], 10, june);
    expect(k.soldNights).toBe(2);
    expect(k.availableNights).toBe(300);
    expect(k.revenue).toBe(2000);
    expect(k.adr).toBe(1000);
    expect(k.revPar).toBeCloseTo(2000 / 300, 6);
    expect(k.occupancy).toBeCloseTo(2 / 300, 6);
  });

  it('excludes cancelled, pending and unknown statuses', () => {
    const k = computeHotelKpis(
      [bk('2026-06-10', '2026-06-11', 118, 'cancelled'), bk('2026-06-10', '2026-06-11', 118, 'pending'),
       bk('2026-06-10', '2026-06-11', 118, 'no_show'), bk('2026-06-10', '2026-06-11', 118, 'checked_out')],
      5, june);
    expect(k.soldNights).toBe(1);
    expect(k.revenue).toBe(100);
  });

  it('prorates bookings crossing the period boundaries', () => {
    // 4 nights May 29..Jun 2 (nights 29,30,31,1) -> 1 night in June; 1180 gross -> 1000 net -> 250/night
    const k = computeHotelKpis([bk('2026-05-29', '2026-06-02', 1180)], 1, june);
    expect(k.soldNights).toBe(1);
    expect(k.revenue).toBe(250);
    // night of Jun 30 -> Jul 2: only Jun 30 counts
    expect(computeHotelKpis([bk('2026-06-30', '2026-07-02', 236)], 1, june).soldNights).toBe(1);
  });

  it('check-out day is not a sold night; same-day stay counts as one', () => {
    expect(computeHotelKpis([bk('2026-05-30', '2026-06-01', 236)], 1, june).soldNights).toBe(0);
    expect(computeHotelKpis([bk('2026-06-05', '2026-06-05', 118)], 1, june).soldNights).toBe(1);
  });

  it('returns zeros with no rooms or no sales', () => {
    const k = computeHotelKpis([], 0, june);
    expect(k).toEqual({ availableNights: 0, soldNights: 0, revenue: 0, occupancy: 0, adr: 0, revPar: 0 });
  });

  it('compares with the previous period', () => {
    const c = compareHotelKpis([bk('2026-05-20', '2026-05-21', 118), bk('2026-06-05', '2026-06-07', 472)], 2, june);
    expect(c.previous.soldNights).toBe(1);
    expect(c.current.soldNights).toBe(2);
    expect(pctChange(c.current.revenue, c.previous.revenue)).toBe(300);
    expect(pctChange(5, 0)).toBeNull();
  });
});
