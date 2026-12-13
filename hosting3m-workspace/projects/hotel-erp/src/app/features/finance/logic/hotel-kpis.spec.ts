import { HOURLY_PRICE_THRESHOLD, compareHotelKpis, computeHotelKpis, daysInRange, isHourlyRental, pctChange, previousRange } from './hotel-kpis';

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
      [bk('2026-06-10', '2026-06-11', 590, 'cancelled'), bk('2026-06-10', '2026-06-11', 590, 'pending'),
       bk('2026-06-10', '2026-06-11', 590, 'no_show'), bk('2026-06-10', '2026-06-11', 590, 'checked_out')],
      5, june);
    expect(k.soldNights).toBe(1);
    expect(k.revenue).toBe(500);
  });

  it('prorates bookings crossing the period boundaries', () => {
    // 4 nights May 29..Jun 2 (nights 29,30,31,1) -> 1 night in June; 1180 gross -> 1000 net -> 250/night
    const k = computeHotelKpis([bk('2026-05-29', '2026-06-02', 1180)], 1, june);
    expect(k.soldNights).toBe(1);
    expect(k.revenue).toBe(250);
    // night of Jun 30 -> Jul 2: only Jun 30 counts
    expect(computeHotelKpis([bk('2026-06-30', '2026-07-02', 1180)], 1, june).soldNights).toBe(1);
  });

  it('check-out day is not a sold night; same-day stay counts as one', () => {
    expect(computeHotelKpis([bk('2026-05-30', '2026-06-01', 1180)], 1, june).soldNights).toBe(0);
    expect(computeHotelKpis([bk('2026-06-05', '2026-06-05', 1180)], 1, june).soldNights).toBe(1);
  });

  it('returns zeros with no rooms or no sales', () => {
    const k = computeHotelKpis([], 0, june);
    expect(k).toMatchObject({ availableNights: 0, soldNights: 0, revenue: 0, occupancy: 0, adr: 0, revPar: 0, totalRevenue: 0, totalRevenueGross: 0 });
    expect(k.hourly).toEqual({ count: 0, revenue: 0, revenueGross: 0, averageTicket: 0, perRoomPerDay: 0 });
    expect(k.quality).toEqual({ shortStays: [], duplicateNights: [], invertedCheckouts: [], total: 0 });
  });

  it('compares with the previous period', () => {
    const c = compareHotelKpis([bk('2026-05-20', '2026-05-21', 590), bk('2026-06-05', '2026-06-07', 2360)], 2, june);
    expect(c.previous.soldNights).toBe(1);
    expect(c.current.soldNights).toBe(2);
    expect(pctChange(c.current.revenue, c.previous.revenue)).toBe(300);
    expect(pctChange(5, 0)).toBeNull();
  });
});

/* ---------- Hourly rentals and duplicated room-nights (real November 2026 cases) ---------- */

const nov = { start: '2026-11-01', end: '2026-11-30' };
interface Row { id: number; room_id: number; status: string; total_amount: number; check_in: string; check_out: string; guest?: string }
const row = (id: number, room_id: number, total_amount: number, check_in: string, check_out: string, status = 'checked_out', guest = 'Huésped'): Row =>
  ({ id, room_id, total_amount, check_in, check_out, status, guest });

// Times are UTC instants; CDMX is UTC-6, so 20:00Z is 14:00 local and every instant below stays on the same CDMX day.
const R13_A = row(1513, 13, 300, '2026-11-12T20:00:00Z', '2026-11-12T20:00:09Z');   // two hourly rentals, room 13
const R13_B = row(1514, 13, 300, '2026-11-12T22:00:00Z', '2026-11-12T22:00:05Z');
const R12_HOURLY = row(1553, 12, 300, '2026-11-21T19:00:00Z', '2026-11-21T19:00:03Z');
const R12_NIGHT = row(1555, 12, 500, '2026-11-21T23:00:00Z', '2026-11-22T17:00:00Z');
const R1_SHORT = row(1571, 1, 500, '2026-11-26T16:00:00Z', '2026-11-26T22:00:00Z');   // 500 for 6 hours: a night stay by price
const R1_NIGHT = row(1575, 1, 500, '2026-11-27T03:00:00Z', '2026-11-27T17:00:00Z');   // 21:00 local on the 26th, out on the 27th
const R16_A = row(1572, 16, 500, '2026-11-26T20:00:00Z', '2026-11-27T17:00:00Z');
const R16_B = row(1574, 16, 500, '2026-11-27T02:00:00Z', '2026-11-27T17:00:00Z');
const R19_SECONDS = row(1512, 19, 650, '2026-11-12T20:00:00Z', '2026-11-12T20:00:09Z'); // 9 seconds
const R1_COURTESY = row(1470, 1, 0, '2026-11-11T16:00:00Z', '2026-11-12T17:00:00Z');
const R_DESCANSO_500 = row(1486, 7, 500, '2026-11-14T20:00:00Z', '2026-11-15T17:00:00Z', 'checked_out', 'Descanso');
const net = (n: number) => Math.round((n / 1.18) * 100) / 100;

describe('isHourlyRental', () => {
  it('is hourly only for 0 < total < 400, with the edges exact', () => {
    expect(HOURLY_PRICE_THRESHOLD).toBe(400);
    expect(isHourlyRental(399.99)).toBe(true);
    expect(isHourlyRental(400)).toBe(false);
    expect(isHourlyRental(0.01)).toBe(true);
    expect(isHourlyRental(0)).toBe(false);
    expect(isHourlyRental('300.00')).toBe(true);
    expect(isHourlyRental(null)).toBe(false);
    expect(isHourlyRental(-50)).toBe(false);
    expect(isHourlyRental('abc')).toBe(false);
  });
  it('applies at the booking level: 399.99 is hourly, 400 is a night', () => {
    const k = computeHotelKpis([row(1, 1, 399.99, '2026-11-05T18:00:00Z', '2026-11-05T19:00:00Z'), row(2, 2, 400, '2026-11-05T18:00:00Z', '2026-11-06T17:00:00Z')], 20, nov);
    expect(k.hourly.count).toBe(1);
    expect(k.soldNights).toBe(1);
  });
});

describe('hourly rentals (room 13 on 12 Nov, room 12 on 21 Nov)', () => {
  it('counts two 300 rentals of the same room and day as two rentals and no night', () => {
    const k = computeHotelKpis([R13_A, R13_B], 20, nov);
    expect(k.hourly.count).toBe(2);
    expect(k.hourly.revenueGross).toBe(600);
    expect(k.hourly.revenue).toBe(net(600));
    expect(k.hourly.averageTicket).toBeCloseTo(net(600) / 2, 2);
    expect(k.hourly.perRoomPerDay).toBeCloseTo(2 / (20 * 30), 10);
    expect(k.soldNights).toBe(0);
    expect(k.revenue).toBe(0);
    expect(k.occupancy).toBe(0);
    expect(k.adr).toBe(0);
    expect(k.revPar).toBe(0);
    expect(k.quality.duplicateNights).toEqual([]);
  });
  it('splits a 300 rental and a 500 booking of the same room and day: one rental, one night', () => {
    const k = computeHotelKpis([R12_HOURLY, R12_NIGHT], 20, nov);
    expect(k.hourly.count).toBe(1);
    expect(k.soldNights).toBe(1);
    expect(k.revenue).toBe(net(500));
    expect(k.adr).toBe(net(500));
    expect(k.totalRevenue).toBe(Math.round((500 / 1.18 + 300 / 1.18) * 100) / 100);
    expect(k.totalRevenueGross).toBe(800);
  });
  it('keeps the guest name out of the rule: "Descanso" at 500 is a night, a normal name at 300 is hourly', () => {
    const k = computeHotelKpis([R_DESCANSO_500, { ...R13_A, guest: 'Ana Pérez' }], 20, nov);
    expect(k.soldNights).toBe(1);
    expect(k.hourly.count).toBe(1);
    const named = computeHotelKpis([{ ...R_DESCANSO_500, hotel_guests_data: { full_name: 'Descanso' } }], 20, nov);
    expect(named.soldNights).toBe(1);
    expect(named.hourly.count).toBe(0);
  });
  it('ignores cancelled, pending and no-show hourly rentals', () => {
    const k = computeHotelKpis([{ ...R13_A, status: 'cancelled' }, { ...R13_B, status: 'pending' }, { ...R12_HOURLY, status: 'no_show' }, R13_B], 20, nov);
    expect(k.hourly.count).toBe(1);
  });
  it('assigns an hourly rental to the period of its check-in day, never prorates it', () => {
    const k = computeHotelKpis([row(1, 1, 300, '2026-10-31T20:00:00Z', '2026-11-01T20:00:00Z')], 20, nov);
    expect(k.hourly.count).toBe(0);
    const inside = computeHotelKpis([row(1, 1, 300, '2026-11-30T20:00:00Z', '2026-12-01T20:00:00Z')], 20, nov);
    expect(inside.hourly.count).toBe(1);
  });
});

describe('the same room-night sold twice is counted once', () => {
  it('room 1 on 26 Nov (6 h at 500 and overnight at 500): one sold night, both revenues, flagged', () => {
    const k = computeHotelKpis([R1_SHORT, R1_NIGHT], 20, nov);
    expect(k.soldNights).toBe(1);
    expect(k.revenue).toBe(Math.round((1000 / 1.18) * 100) / 100);
    expect(k.adr).toBe(k.revenue);
    expect(k.occupancy).toBeCloseTo(1 / 600, 10);
    expect(k.quality.duplicateNights).toEqual([{ roomId: 1, night: '2026-11-26', bookingIds: [1571, 1575] }]);
  });
  it('room 16 on 26 Nov (two 500): one sold night, flagged', () => {
    const k = computeHotelKpis([R16_A, R16_B], 20, nov);
    expect(k.soldNights).toBe(1);
    expect(k.quality.duplicateNights).toEqual([{ roomId: 16, night: '2026-11-26', bookingIds: [1572, 1574] }]);
  });
  it('different rooms on the same night are different room-nights', () => {
    const k = computeHotelKpis([R1_NIGHT, R16_B], 20, nov);
    expect(k.soldNights).toBe(2);
    expect(k.quality.duplicateNights).toEqual([]);
  });
  it('multi-night overlap flags only the shared nights', () => {
    const k = computeHotelKpis([row(1, 3, 1000, '2026-11-10T18:00:00Z', '2026-11-13T17:00:00Z'), row(2, 3, 1000, '2026-11-12T18:00:00Z', '2026-11-14T17:00:00Z')], 20, nov);
    expect(k.soldNights).toBe(4); // nights 10, 11, 12, 13
    expect(k.quality.duplicateNights.map(d => d.night)).toEqual(['2026-11-12']);
  });
  it('bookings without a room never merge with each other', () => {
    const a = { id: 1, status: 'confirmed', total_amount: 1000, check_in: '2026-11-10T18:00:00Z', check_out: '2026-11-11T17:00:00Z' };
    const k = computeHotelKpis([a, { ...a, id: 2 }], 20, nov);
    expect(k.soldNights).toBe(2);
  });
});

describe('data quality', () => {
  it('flags the 9-second night stay of room 19 (650) and still counts it as a night', () => {
    const k = computeHotelKpis([R19_SECONDS], 20, nov);
    expect(k.soldNights).toBe(1);
    expect(k.quality.shortStays).toEqual([{ id: 1512, roomId: 19 }]);
    expect(k.quality.invertedCheckouts).toEqual([]);
    expect(k.quality.total).toBe(1);
  });
  it('does not flag hourly rentals as short stays (a short rental is normal)', () => {
    expect(computeHotelKpis([R13_A], 20, nov).quality.shortStays).toEqual([]);
  });
  it('flags a check-out that is not after the check-in, for nights and hourly rentals', () => {
    const night = row(10, 4, 800, '2026-11-12T20:00:00Z', '2026-11-12T20:00:00Z');
    const hourly = row(11, 5, 300, '2026-11-12T20:00:00Z', '2026-11-10T20:00:00Z');
    const k = computeHotelKpis([night, hourly], 20, nov);
    expect(k.quality.invertedCheckouts).toEqual([{ id: 10, roomId: 4 }, { id: 11, roomId: 5 }]);
    expect(k.quality.shortStays).toEqual([]);
    expect(k.soldNights).toBe(1); // an inverted night stay still counts one night
  });
  it('a stay of exactly 5 minutes is not short; of 4 min 59 s it is', () => {
    const k = computeHotelKpis([row(1, 1, 800, '2026-11-12T20:00:00Z', '2026-11-12T20:05:00Z'), row(2, 2, 800, '2026-11-12T20:00:00Z', '2026-11-12T20:04:59Z')], 20, nov);
    expect(k.quality.shortStays).toEqual([{ id: 2, roomId: 2 }]);
  });
  it('ignores unreadable timestamps and bookings outside the period', () => {
    const k = computeHotelKpis([row(1, 1, 800, '2026-11-12T20:00:00Z', 'not a date'), row(2, 2, 800, '2026-10-12T20:00:00Z', '2026-10-12T20:00:09Z')], 20, nov);
    expect(k.quality.total).toBe(0);
  });
});

describe('courtesy (total 0)', () => {
  it('stays a night with 0 revenue and lowers ADR, as before', () => {
    const k = computeHotelKpis([R1_COURTESY], 20, nov);
    expect(k.hourly.count).toBe(0);
    expect(k.soldNights).toBe(1);
    expect(k.revenue).toBe(0);
    expect(k.adr).toBe(0);
    const mix = computeHotelKpis([R1_COURTESY, R_DESCANSO_500], 20, nov);
    expect(mix.soldNights).toBe(2);
    expect(mix.adr).toBeCloseTo(net(500) / 2, 2);
  });
});

describe('a mixed month keeps the three indicators on night stays only', () => {
  const all = [R13_A, R13_B, R12_HOURLY, R12_NIGHT, R1_SHORT, R1_NIGHT, R16_A, R16_B, R19_SECONDS, R1_COURTESY, R_DESCANSO_500];
  const k = computeHotelKpis(all, 20, nov);
  it('counts nights, hourly rentals and revenue apart', () => {
    // distinct nights: room 12 (21), room 1 (26 and 11 courtesy), room 16 (26), room 19 (12), room 7 (14)
    expect(k.soldNights).toBe(6);
    expect(k.hourly.count).toBe(3);
    expect(k.hourly.revenueGross).toBe(900);
    const nightGross = 500 + 500 + 500 + 500 + 500 + 650 + 0 + 500;
    expect(k.revenue).toBe(Math.round((nightGross / 1.18) * 100) / 100);
    expect(k.totalRevenueGross).toBe(nightGross + 900);
    expect(k.availableNights).toBe(600);
    expect(k.occupancy).toBeCloseTo(6 / 600, 10);
    expect(k.adr).toBeCloseTo(k.revenue / 6, 6);
    expect(k.revPar).toBeCloseTo(k.revenue / 600, 6);
  });
  it('reports every issue once', () => {
    expect(k.quality.duplicateNights.map(d => d.bookingIds)).toEqual([[1571, 1575], [1572, 1574]]);
    expect(k.quality.shortStays).toEqual([{ id: 1512, roomId: 19 }]);
    expect(k.quality.total).toBe(k.quality.shortStays.length + k.quality.duplicateNights.length + k.quality.invertedCheckouts.length);
  });
  it('is deterministic whatever the order of the rows', () => {
    expect(computeHotelKpis([...all].reverse(), 20, nov)).toEqual(k);
  });
});
