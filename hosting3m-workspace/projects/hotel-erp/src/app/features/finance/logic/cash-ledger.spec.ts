import {
  accountOf, addDays, bookingCollected, bookingDay, bookingPending, buildMovements,
  expenseClass, Movement, periodRange, PeriodFilter, quarterOf, summarize
} from './cash-ledger';

const mov = (date: string, cls: Movement['cls'], account: Movement['account'], amount: number, id = date + cls): Movement =>
  ({ date, cls, account, amount, sourceId: id });

/** A year of varied movements that touch every class and both accounts. */
const sample = (): Movement[] => [
  mov('2026-01-05', 'INGRESO', 'CASH', 1000),
  mov('2026-01-31', 'INGRESO', 'BANK', 2500.55),
  mov('2026-02-01', 'OPEX', 'CASH', -300.1),
  mov('2026-03-31', 'CAPEX', 'BANK', -4000),
  mov('2026-04-01', 'INGRESO', 'BANK', 1800),
  mov('2026-05-23', 'TANDA_COBRO', 'CASH', 100000),
  mov('2026-06-30', 'TANDA_PAGO', 'CASH', -10000),
  mov('2026-07-01', 'OPEX', 'BANK', -999.99),
  mov('2026-09-30', 'INGRESO', 'CASH', 700.01),
  mov('2026-10-01', 'TANDA_PAGO', 'CASH', -10000),
  mov('2026-12-11', 'INGRESO', 'BANK', 333.33),
  mov('2026-12-31', 'OPEX', 'CASH', -50),
];

describe('accountOf', () => {
  it('maps booking methods; NULL is old cash data', () => {
    expect(accountOf('cash', 'booking')).toBe('CASH');
    expect(accountOf(null, 'booking')).toBe('CASH');
    expect(accountOf('transfer', 'booking')).toBe('BANK');
    expect(accountOf('credit_card', 'booking')).toBe('BANK');
    expect(accountOf('bitcoin', 'booking')).toBe('UNMAPPED');
  });

  it('maps expense methods; NULL is never guessed', () => {
    expect(accountOf('Efectivo')).toBe('CASH');
    expect(accountOf('Transferencia')).toBe('BANK');
    expect(accountOf('Tarjeta Corp')).toBe('BANK');
    expect(accountOf(null)).toBe('UNMAPPED');
    expect(accountOf('Cheque')).toBe('UNMAPPED');
  });
});

describe('quarter boundaries', () => {
  it('uses calendar quarters', () => {
    expect(periodRange('quarter', '2026-12-11', { year: 2026, quarter: 1 })).toEqual({ start: '2026-01-01', end: '2026-03-31' });
    expect(periodRange('quarter', '2026-12-11', { year: 2026, quarter: 2 })).toEqual({ start: '2026-04-01', end: '2026-06-30' });
    expect(periodRange('quarter', '2026-12-11', { year: 2026, quarter: 3 })).toEqual({ start: '2026-07-01', end: '2026-09-30' });
    expect(periodRange('quarter', '2026-12-11', { year: 2026, quarter: 4 })).toEqual({ start: '2026-10-01', end: '2026-12-31' });
  });

  it('defaults to the quarter of today and handles leap years', () => {
    expect(periodRange('quarter', '2026-05-23')).toEqual({ start: '2026-04-01', end: '2026-06-30' });
    expect(periodRange('quarter', '2028-02-10')).toEqual({ start: '2028-01-01', end: '2028-03-31' });
    expect(quarterOf('2026-03-31')).toBe(1);
    expect(quarterOf('2026-04-01')).toBe(2);
    expect(quarterOf('2026-12-31')).toBe(4);
  });

  it('puts Mar 31 / Apr 1 and Dec 31 / Jan 1 on opposite sides', () => {
    const q1 = periodRange('quarter', '2026-01-01', { quarter: 1 })!;
    const q2 = periodRange('quarter', '2026-01-01', { quarter: 2 })!;
    expect(addDays(q1.end, 1)).toBe(q2.start);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('week range', () => {
  it('runs Sunday to Saturday with an upper bound', () => {
    // 2026-12-11 is a Friday
    expect(periodRange('week', '2026-12-11')).toEqual({ start: '2026-12-06', end: '2026-12-12' });
    // Sunday starts its own week; Saturday ends it
    expect(periodRange('week', '2026-12-06')).toEqual({ start: '2026-12-06', end: '2026-12-12' });
    expect(periodRange('week', '2026-12-12')).toEqual({ start: '2026-12-06', end: '2026-12-12' });
  });

  it('excludes the following week from the current week', () => {
    const range = periodRange('week', '2026-12-11')!;
    const next = summarize([mov('2026-12-13', 'INGRESO', 'CASH', 500)], range);
    expect(next.movements).toBe(0);
  });
});

describe('custom range', () => {
  it('is null when incomplete or inverted', () => {
    expect(periodRange('custom', '2026-12-11', {})).toBeNull();
    expect(periodRange('custom', '2026-12-11', { customStart: '2026-03-02', customEnd: '2026-03-01' })).toBeNull();
    expect(periodRange('custom', '2026-12-11', { customStart: '2026-03-01', customEnd: '2026-03-02' }))
      .toEqual({ start: '2026-03-01', end: '2026-03-02' });
  });
});

describe('period reconciliation (closing = next opening)', () => {
  const movements = sample();

  const chain = (starts: string[], filter: PeriodFilter, optsFor: (d: string) => any) =>
    starts.map(d => summarize(movements, periodRange(filter, d, optsFor(d))!));

  const expectChained = (periods: ReturnType<typeof summarize>[]) => {
    for (let i = 1; i < periods.length; i++) {
      expect(periods[i].opening).toBeCloseTo(periods[i - 1].closing, 2);
    }
  };

  it('quarters', () => {
    const qs = [1, 2, 3, 4].map(q => summarize(movements, periodRange('quarter', '2026-06-01', { year: 2026, quarter: q })!));
    expectChained(qs);
    expect(qs[0].opening).toBe(0);
  });

  it('months', () => {
    const days = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-15`);
    expectChained(chain(days, 'month', () => ({})));
  });

  it('weeks (consecutive)', () => {
    const days: string[] = [];
    for (let d = '2026-01-04'; d < '2026-03-01'; d = addDays(d, 7)) days.push(d);
    expectChained(chain(days, 'week', () => ({})));
  });

  it('days (consecutive, including month and quarter edges)', () => {
    const days: string[] = [];
    for (let d = '2026-03-28'; d <= '2026-04-04'; d = addDays(d, 1)) days.push(d);
    expectChained(chain(days, 'day', () => ({})));
  });

  it('custom ranges that touch', () => {
    const a = summarize(movements, periodRange('custom', '2026-12-11', { customStart: '2026-01-01', customEnd: '2026-05-22' })!);
    const b = summarize(movements, periodRange('custom', '2026-12-11', { customStart: '2026-05-23', customEnd: '2026-12-11' })!);
    expect(b.opening).toBeCloseTo(a.closing, 2);
  });

  it('year closing equals the sum of the quarters and the day-by-day total', () => {
    const year = summarize(movements, periodRange('year', '2026-06-01')!);
    const lastQuarter = summarize(movements, periodRange('quarter', '2026-06-01', { year: 2026, quarter: 4 })!);
    expect(year.opening).toBe(0);
    expect(lastQuarter.closing).toBeCloseTo(year.closing, 2);
    const total = movements.reduce((s, m) => s + m.amount, 0);
    expect(year.closing).toBeCloseTo(total, 2);
  });

  it('is exact to the cent (no float drift)', () => {
    const range = periodRange('year', '2026-06-01')!;
    expect(summarize(movements, range).closing).toBe(Math.round(movements.reduce((s, m) => s + Math.round(m.amount * 100), 0)) / 100);
  });

  it('ignores movements before the accounting start', () => {
    const s = summarize([mov('2025-12-31', 'INGRESO', 'CASH', 999), ...movements], periodRange('year', '2026-06-01')!);
    expect(s.opening).toBe(0);
  });
});

describe('capital and tanda never touch the operating result', () => {
  const range = periodRange('year', '2026-06-01')!;

  it('capital rows change the closing balance but not the operating result', () => {
    const base = [mov('2026-02-01', 'INGRESO', 'CASH', 1000), mov('2026-02-02', 'OPEX', 'CASH', -400)];
    const withCapital = [...base, mov('2026-03-01', 'APORTE_OTRO', 'UNMAPPED', 80000)];
    const a = summarize(base, range);
    const b = summarize(withCapital, range);
    expect(b.operatingResult).toBe(a.operatingResult);
    expect(b.closing - a.closing).toBe(80000);
  });

  it('tanda: +100,000 received and -80,000 paid = +20,000 net, no operating effect', () => {
    const tanda: Movement[] = [
      mov('2026-05-23', 'TANDA_COBRO', 'CASH', 100000),
      ...[128, 158, 188, 244, 280, 313, 353, 365].map((id, i) =>
        mov(`2026-06-${String(i + 1).padStart(2, '0')}`, 'TANDA_PAGO', 'CASH', -10000, `e${id}`)),
    ];
    const s = summarize(tanda, range);
    expect(s.tanda).toEqual({ cobrado: 100000, pagado: 80000, neto: 20000 });
    expect(s.operatingResult).toBe(0);
    expect(s.closing).toBe(20000);
  });

  it('tanda totals are cumulative to the end of the period, not just the period', () => {
    const tanda = [mov('2026-05-23', 'TANDA_COBRO', 'CASH', 100000), mov('2026-06-10', 'TANDA_PAGO', 'CASH', -10000)];
    const day = summarize(tanda, periodRange('day', '2026-12-11')!);
    expect(day.tanda.neto).toBe(90000);
    expect(day.movements).toBe(0);
  });

  it('CAPEX lowers the balance but is excluded from the operating result', () => {
    const s = summarize([
      mov('2026-02-01', 'INGRESO', 'BANK', 10000),
      mov('2026-02-02', 'OPEX', 'BANK', -1000),
      mov('2026-02-03', 'CAPEX', 'BANK', -6000),
    ], range);
    expect(s.operatingResult).toBe(9000);
    expect(s.capex).toBe(6000);
    expect(s.closing).toBe(3000);
  });
});

describe('classification from raw rows', () => {
  it('expenses: tanda by id or exact description, CAPEX by type, otherwise OPEX', () => {
    expect(expenseClass({ id: 128, description: 'whatever', expense_type: 'OPEX' })).toBe('TANDA_PAGO');
    expect(expenseClass({ id: 999, description: ' Tanda ', category: 'Caja Chica' })).toBe('TANDA_PAGO');
    expect(expenseClass({ id: 999, description: 'Pago tandas de cocina' })).toBe('OPEX');
    expect(expenseClass({ id: 7, description: 'Paneles solares', expense_type: 'CAPEX' })).toBe('CAPEX');
    expect(expenseClass({ id: 8, description: 'Nómina', expense_type: 'OPEX' })).toBe('OPEX');
  });

  it('builds the confirmed example: tanda cash +20,000 net, capex apart, only approved expenses', () => {
    const movements = buildMovements({
      bookings: [],
      expenses: [
        { id: 128, description: 'Tanda', amount: '10000', payment_method: 'Efectivo', expense_date: '2026-06-01T00:00:00.000Z', status: 'APPROVED', category: 'Caja Chica' },
        { id: 50, description: 'Solar', amount: '5000.50', payment_method: 'Transferencia', expense_date: '2026-07-01', status: 'APPROVED', expense_type: 'CAPEX' },
        { id: 51, description: 'Rechazado', amount: '999', payment_method: 'Efectivo', expense_date: '2026-07-02', status: 'REJECTED' },
      ],
      capital: [{ id: 1, amount: '100000.00', injection_date: '2026-05-23', description: 'Cobro de Tanda (100,000)' }],
    });
    expect(movements.map(m => [m.cls, m.account, m.amount])).toEqual([
      ['TANDA_PAGO', 'CASH', -10000],
      ['CAPEX', 'BANK', -5000.5],
      ['TANDA_COBRO', 'CASH', 100000],
    ]);
  });

  it('a non-tanda capital row is kept in the total but has no known account', () => {
    const m = buildMovements({ bookings: [], expenses: [], capital: [{ id: 2, amount: 500, injection_date: '2026-02-01', description: 'Aporte socio' }] });
    expect(m[0]).toMatchObject({ cls: 'APORTE_OTRO', account: 'UNMAPPED', amount: 500 });
    expect(summarize(m, periodRange('year', '2026-06-01')!).unmappedCount).toBe(1);
  });
});

describe('income rules', () => {
  it('paid uses amount_paid when > 0, otherwise total_amount', () => {
    expect(bookingCollected({ payment_status: 'paid', amount_paid: '800', total_amount: '1000' })).toBe(800);
    expect(bookingCollected({ payment_status: 'paid', amount_paid: '0', total_amount: '1000' })).toBe(1000);
    expect(bookingCollected({ payment_status: ' PAID ', amount_paid: null, total_amount: '1000' })).toBe(1000);
  });

  it('partial uses amount_paid; pending and cancelled collect nothing', () => {
    expect(bookingCollected({ payment_status: 'partial', amount_paid: '300', total_amount: '1000' })).toBe(300);
    expect(bookingCollected({ payment_status: 'pending', amount_paid: '300', total_amount: '1000' })).toBe(0);
    expect(bookingCollected({ payment_status: 'paid', status: 'cancelled', amount_paid: '300', total_amount: '1000' })).toBe(0);
  });

  it('pending to collect: partial = total - paid, pending in full, paid/cancelled = 0', () => {
    expect(bookingPending({ payment_status: 'partial', amount_paid: '300', total_amount: '1000' })).toBe(700);
    expect(bookingPending({ payment_status: 'partial', amount_paid: '1200', total_amount: '1000' })).toBe(0);
    expect(bookingPending({ payment_status: 'pending', total_amount: '1000' })).toBe(1000);
    expect(bookingPending({ payment_status: 'paid', total_amount: '1000' })).toBe(0);
    expect(bookingPending({ payment_status: 'pending', status: 'cancelled', total_amount: '1000' })).toBe(0);
  });

  it('NULL method on an old booking lands in CASH', () => {
    const m = buildMovements({
      bookings: [{ id: 1, payment_status: 'paid', amount_paid: 0, total_amount: 900, payment_method: null, check_in: '2026-02-03T15:00:00.000Z' }],
      expenses: [], capital: []
    });
    expect(m[0]).toMatchObject({ cls: 'INGRESO', account: 'CASH', amount: 900, date: '2026-02-03' });
  });
});

describe('booking day (timezone)', () => {
  it('keeps the day of a midnight-UTC (date-only) booking', () => {
    expect(bookingDay('2026-03-10T00:00:00.000Z')).toBe('2026-03-10');
    expect(bookingDay('2026-03-10 00:00:00+00')).toBe('2026-03-10');
    expect(bookingDay('2026-03-10')).toBe('2026-03-10');
  });

  it('converts a real instant to Mexico City time (UTC-6)', () => {
    expect(bookingDay('2026-03-10T15:00:00.000Z')).toBe('2026-03-10');
    // 02:00Z is still the previous evening in CDMX
    expect(bookingDay('2026-03-11T02:00:00.000Z')).toBe('2026-03-10');
  });

  it('is empty for garbage', () => {
    expect(bookingDay(null)).toBe('');
    expect(bookingDay('nope')).toBe('');
  });
});

describe('collected advances of future-dated bookings (check-in after today)', () => {
  const TODAY = '2026-12-11';
  const base = (): Movement[] => [
    mov('2026-02-01', 'INGRESO', 'CASH', 1000),
    mov('2026-03-01', 'OPEX', 'CASH', -200),
    mov('2026-12-11', 'INGRESO', 'BANK', 500),
  ];
  const future = (): Movement[] => [
    mov('2026-12-18', 'INGRESO', 'BANK', 800, 'b-paid'),
    mov('2026-12-19', 'INGRESO', 'CASH', 300, 'b-partial'),
  ];
  const year = periodRange('year', TODAY)!;

  it('includes them in balance, operating result and flows, and reports how much they are', () => {
    const s = summarize([...base(), ...future()], year, TODAY);
    expect(s.closing).toBe(2400);               // 1000 - 200 + 500 + 800 + 300
    expect(s.operatingResult).toBe(2400);
    expect(s.flows.BANK.inflow).toBe(1300);
    expect(s.flows.CASH.inflow).toBe(1300);
    expect(s.futureAdvances).toEqual({ amount: 1100, count: 2 });
  });

  it('Año equals Personalizado 01/01 to 31/12', () => {
    const all = [...base(), ...future()];
    const a = summarize(all, year, TODAY);
    const c = summarize(all, periodRange('custom', TODAY, { customStart: '2026-01-01', customEnd: '2026-12-31' })!, TODAY);
    expect(a.closing).toBe(c.closing);
    expect(a.operatingResult).toBe(c.operatingResult);
    expect(a.flows).toEqual(c.flows);
  });

  it('a period that ends today ignores future bookings because they are outside it', () => {
    const range = periodRange('month', TODAY)!;
    const todayEnd = { start: range.start, end: TODAY };
    const without = summarize(base(), todayEnd, TODAY);
    const withFuture = summarize([...base(), ...future()], todayEnd, TODAY);
    expect(withFuture).toEqual(without);
    expect(withFuture.futureAdvances).toEqual({ amount: 0, count: 0 });
  });

  it('income on today itself is not an advance', () => {
    const s = summarize([mov(TODAY, 'INGRESO', 'CASH', 100)], periodRange('day', TODAY)!, TODAY);
    expect(s.closing).toBe(100);
    expect(s.futureAdvances.count).toBe(0);
  });

  it('only reports the advances that fall inside the period', () => {
    const dec = summarize(future(), periodRange('month', TODAY)!, TODAY);
    expect(dec.futureAdvances).toEqual({ amount: 1100, count: 2 });
    const day = summarize(future(), periodRange('day', TODAY)!, TODAY);
    expect(day.futureAdvances).toEqual({ amount: 0, count: 0 });
  });

  it('keeps closing = next opening across periods around today', () => {
    const all = [...base(), ...future()];
    const wk = summarize(all, periodRange('week', TODAY)!, TODAY);            // Dec 6..12
    const nextWk = summarize(all, periodRange('week', '2026-12-13')!, TODAY); // Dec 13..19 (advances inside)
    const nextNext = summarize(all, periodRange('week', '2026-12-20')!, TODAY);
    expect(nextWk.opening).toBeCloseTo(wk.closing, 2);
    expect(nextWk.closing).toBeCloseTo(nextWk.opening + 1100, 2);
    expect(nextNext.opening).toBeCloseTo(nextWk.closing, 2);
    const months = ['2026-11-15', '2026-12-15', '2027-01-15'].map(d => summarize(all, periodRange('month', d)!, TODAY));
    expect(months[1].opening).toBeCloseTo(months[0].closing, 2);
    expect(months[2].opening).toBeCloseTo(months[1].closing, 2);
    const q4 = summarize(all, periodRange('quarter', TODAY, { year: 2026, quarter: 4 })!, TODAY);
    const q1next = summarize(all, periodRange('quarter', TODAY, { year: 2027, quarter: 1 })!, TODAY);
    expect(q1next.opening).toBeCloseTo(q4.closing, 2);
  });

  it('builds future paid / partial / cancelled / pending bookings with the collection rule', () => {
    const bookings = [
      { id: 1, payment_status: 'paid', amount_paid: 0, total_amount: 800, payment_method: 'transfer', check_in: '2026-12-18T15:00:00.000Z' },
      { id: 2, payment_status: 'partial', amount_paid: 300, total_amount: 900, payment_method: 'cash', check_in: '2026-12-19T15:00:00.000Z' },
      { id: 3, payment_status: 'paid', status: 'cancelled', amount_paid: 700, total_amount: 700, payment_method: 'cash', check_in: '2026-12-19T15:00:00.000Z' },
      { id: 4, payment_status: 'pending', amount_paid: 0, total_amount: 650, payment_method: null, check_in: '2026-12-20T15:00:00.000Z' },
    ];
    const s = summarize(buildMovements({ bookings, expenses: [], capital: [] }), year, TODAY);
    expect(s.futureAdvances).toEqual({ amount: 1100, count: 2 }); // 800 + 300; cancelled and pending out
    expect(s.closing).toBe(1100);
    expect(s.operatingResult).toBe(1100);
    expect(s.flows.BANK.inflow).toBe(800);
    expect(s.flows.CASH.inflow).toBe(300);
  });
});
