/** "Resumen del día": the figures the owner wants at a glance and the text to send by WhatsApp. Pure: no Angular, no HTTP. */
import {
  LedgerSource, addDays, bookingDay, buildMovements, buildPeriodReport, todayInMexico
} from '@features/finance/logic/cash-ledger';
import { isHourlyRental } from '@features/finance/logic/hotel-kpis';
import { webRequestSummary } from '@features/booking/logic/web-request';
import { balanceByRoom, formatMoney } from './balance-due';
import { RoomView } from './room-view';

export interface DoneAndPending { done: number; pending: number }

export interface DailySummary {
  day: string;
  isToday: boolean;
  /** Today: rooms occupied now, like the panel. A past day: rooms that were slept in that night. */
  occupied: number;
  totalRooms: number;
  hourlyRentals: number;
  /** Money received and spent that day, whatever the date of the stay. */
  income: { total: number; cash: number; transfer: number; card: number; other: number };
  expenses: { total: number; cash: number; bank: number; other: number };
  arrivals: DoneAndPending;
  departures: DoneAndPending;
  /** Pending balances as of now, by room: the same rule as the "Por cobrar" card. */
  receivable: { total: number; rooms: { number: string; amount: number }[] };
  /** Only for today. */
  tomorrow: { arrivals: number; departures: number } | null;
  webRequests: number;
}

const statusOf = (b: any): string => String(b?.status ?? '').toLowerCase().trim();
const pesos = (cents: number): number => Math.round(cents) / 100;

export function buildDailySummary(src: LedgerSource, rooms: readonly RoomView[], day: string, today: string = todayInMexico()): DailySummary {
  const isToday = day === today;
  const active = new Map(rooms.map(r => [r.id, r]));
  // Rentals by the hour come and go within the day: they are counted apart from arrivals and departures.
  const nights = src.bookings.filter(b => !isHourlyRental(b.total_amount));
  const count = (test: (status: string, b: any) => boolean, list = nights) => list.filter(b => test(statusOf(b), b)).length;
  const came = (s: string) => s === 'checked_in' || s === 'checked_out';
  const expected = (s: string) => s === 'pending' || s === 'confirmed';

  const slept = new Set(nights.filter(b => {
    const inDay = bookingDay(b.check_in), outDay = bookingDay(b.check_out);
    const stillIn = statusOf(b) === 'checked_in'; // also when the check-out day has passed
    return came(statusOf(b)) && !!inDay && inDay <= day && (stillIn || day < outDay || day === inDay) && active.has(Number(b.room_id));
  }).map(b => Number(b.room_id)));

  const range = { start: day, end: day };
  const income = buildPeriodReport(src, range, today).incomeByMethod;
  let cash = 0, bank = 0, other = 0;
  for (const m of buildMovements(src)) {
    if (m.date !== day || !['OPEX', 'CAPEX', 'TANDA_PAGO'].includes(m.cls)) continue;
    const cents = Math.round(-m.amount * 100);
    if (m.account === 'CASH') cash += cents; else if (m.account === 'BANK') bank += cents; else other += cents;
  }

  const owed = [...balanceByRoom(src.bookings, { includeDeparted: true })]
    .filter(([id]) => active.has(id))
    .map(([id, amount]) => ({ number: active.get(id)!.room_number, amount }))
    .sort((a, b) => a.number.localeCompare(b.number, 'es', { numeric: true }));
  const tomorrow = addDays(day, 1);

  return {
    day, isToday,
    occupied: isToday ? rooms.filter(r => r.status === 'occupied').length : slept.size,
    totalRooms: rooms.length,
    hourlyRentals: count((s, b) => came(s) && isHourlyRental(b.total_amount) && bookingDay(b.check_in) === day, src.bookings),
    income: { total: income.total, cash: income.cash, transfer: income.transfer, card: income.credit_card, other: income.other },
    expenses: { total: pesos(cash + bank + other), cash: pesos(cash), bank: pesos(bank), other: pesos(other) },
    arrivals: {
      done: count((s, b) => came(s) && bookingDay(b.check_in) === day),
      pending: count((s, b) => expected(s) && bookingDay(b.check_in) === day)
    },
    departures: {
      done: count((s, b) => s === 'checked_out' && bookingDay(b.check_out) === day),
      pending: count((s, b) => s === 'checked_in' && bookingDay(b.check_out) === day)
    },
    receivable: { total: pesos(owed.reduce((sum, r) => sum + r.amount * 100, 0)), rooms: owed },
    tomorrow: isToday ? {
      arrivals: count((s, b) => expected(s) && bookingDay(b.check_in) === tomorrow),
      departures: count((s, b) => s === 'checked_in' && bookingDay(b.check_out) === tomorrow)
    } : null,
    webRequests: webRequestSummary(src.bookings, today)?.count ?? 0
  };
}

export interface SummaryLine { label: string; value: string; detail: string[] }

/** What the screen and the message show, in the same words. */
export function summaryLines(s: DailySummary): SummaryLine[] {
  const parts = (items: [string, number][]) => items.filter(([, n]) => n !== 0).map(([label, n]) => `${label}: ${formatMoney(n)}`);
  const moves = (m: DoneAndPending, pending: string) =>
    `${m.done + m.pending}${m.pending > 0 ? ` (${m.pending} ${pending})` : ''}`;
  const percent = s.totalRooms > 0 ? Math.round((s.occupied / s.totalRooms) * 100) : 0;
  const line = (label: string, value: string, detail: string[] = []): SummaryLine => ({ label, value, detail });

  return [
    line('Ocupación', `${s.occupied} de ${s.totalRooms} (${percent}%)`),
    ...(s.hourlyRentals > 0 ? [line('Rentas por hora', String(s.hourlyRentals))] : []),
    line('Cobros', formatMoney(s.income.total),
      parts([['Efectivo', s.income.cash], ['Transferencia', s.income.transfer], ['Tarjeta', s.income.card], ['Otro', s.income.other]])),
    line('Gastos', formatMoney(s.expenses.total), parts([['Efectivo', s.expenses.cash], ['Banco', s.expenses.bank], ['Otro', s.expenses.other]])),
    line('Llegadas', moves(s.arrivals, s.isToday ? 'por llegar' : 'sin check-in')),
    line('Salidas', moves(s.departures, s.isToday ? 'por salir' : 'sin check-out')),
    line(s.isToday ? 'Por cobrar' : 'Por cobrar al día de hoy', formatMoney(s.receivable.total),
      s.receivable.rooms.map(r => `Hab. ${r.number}: ${formatMoney(r.amount)}`)),
    ...(s.tomorrow ? [line('Mañana', `${s.tomorrow.arrivals} ${s.tomorrow.arrivals === 1 ? 'llegada' : 'llegadas'} y ${s.tomorrow.departures} ${s.tomorrow.departures === 1 ? 'salida' : 'salidas'}`)] : []),
    ...(s.webRequests > 0 ? [line('Solicitudes web por atender', String(s.webRequests))] : [])
  ];
}

/** Message for WhatsApp. It carries room numbers and amounts, never names or phones of guests. */
export function summaryMessage(s: DailySummary, context: { hotel: string; date: string }): string {
  return [
    `*${context.hotel}: resumen del día*`,
    context.date,
    '',
    ...summaryLines(s).flatMap(l => [`*${l.label}:* ${l.value}`, ...l.detail])
  ].join('\n');
}
