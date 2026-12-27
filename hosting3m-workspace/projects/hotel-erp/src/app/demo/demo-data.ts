/**
 * Synthetic data for the demo build. Every name, number and date here is invented.
 * 18 rooms: 5 Sencilla, 4 King, 8 Doble, 1 Triple. Numerics are strings and dates use the
 * gateway's midnight-UTC shape on purpose (parity with how real rows arrive).
 */
import { toLocalDateString } from '../shared/services/data-utils.service';
import { mexicoCityDateKey } from '../next/logic/maintenance';

export interface DemoRoom {
  id: number;
  room_number: string;
  type: string;
  status: 'available' | 'occupied' | 'maintenance';
  price_night: string;
  description: string;
  cleaning_status: 'clean' | 'dirty' | 'inspected';
  id_company: number;
}

export interface DemoBooking {
  id: number;
  room_id: number;
  guest_id: number;
  status: 'checked_in' | 'confirmed' | 'pending';
  payment_status: 'paid' | 'pending';
  check_in: string;
  check_out: string;
  total_amount: string;
  hotel_guests_data: { full_name: string; phone: string };
  /** The booking engine marks its requests with `Web Lead:`. */
  notes: string;
  id_company: number;
}

/** Ticket rows as the gateway may send them: some fields are deliberately missing or unknown in the synthetic set. */
export interface DemoTicket {
  id?: number;
  room_id: number;
  status: string;
  priority: string;
  issue_type?: string;
  description?: string;
  /** ISO instant, as `toISOString()` produces it in the classic app. */
  created_at: string;
  id_company: number;
}

/** Deliberately synthetic; not a real tenant id. */
export const DEMO_COMPANY_ID = 9001;

/** Local calendar day shifted by `days`, as the gateway's midnight-UTC string. */
export function dayOffsetStamp(days: number, base: Date = new Date()): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return `${toLocalDateString(d)}T00:00:00.000Z`;
}

type RoomSeed = [number, string, string, DemoRoom['status'], DemoRoom['cleaning_status'], string];

const ROOM_SEEDS: RoomSeed[] = [
  [1, '101', 'SENCILLA', 'occupied', 'clean', '1 cama individual'],
  [2, '102', 'SENCILLA', 'available', 'clean', '1 cama individual'],
  [3, '103', 'SENCILLA', 'available', 'dirty', '1 cama individual'],
  [4, '104', 'SENCILLA', 'available', 'clean', '1 cama individual'],
  [5, '105', 'SENCILLA', 'maintenance', 'clean', '1 cama individual'],
  [6, '201', 'KING', 'occupied', 'clean', '1 cama king size'],
  [7, '202', 'KING', 'available', 'clean', '1 cama king size'],
  [8, '203', 'KING', 'occupied', 'clean', '1 cama king size'],
  [9, '204', 'KING', 'available', 'clean', '1 cama king size'],
  [10, '301', 'DOBLE', 'occupied', 'clean', '2 camas matrimoniales'],
  [11, '302', 'DOBLE', 'occupied', 'clean', '2 camas matrimoniales'],
  [12, '303', 'DOBLE', 'available', 'clean', '2 camas matrimoniales'],
  [13, '304', 'DOBLE', 'available', 'dirty', '2 camas matrimoniales'],
  [14, '305', 'DOBLE', 'available', 'clean', '2 camas matrimoniales'],
  [15, '306', 'DOBLE', 'occupied', 'clean', '2 camas matrimoniales'],
  [16, '307', 'DOBLE', 'available', 'inspected', '2 camas matrimoniales'],
  [17, '308', 'DOBLE', 'occupied', 'clean', '2 camas matrimoniales'],
  [18, '401', 'TRIPLE', 'available', 'clean', '3 camas individuales']
];

const PRICE: Record<string, string> = { SENCILLA: '650.00', KING: '950.00', DOBLE: '850.00', TRIPLE: '1100.00' };

export function buildDemoRooms(): DemoRoom[] {
  return ROOM_SEEDS.map(([id, room_number, type, status, cleaning_status, description]) => ({
    id, room_number, type, status, cleaning_status, description,
    price_night: PRICE[type] ?? '0.00',
    id_company: DEMO_COMPANY_ID
  }));
}

type BookingSeed = [number, number, DemoBooking['status'], number, number, string, DemoBooking['payment_status']];

/** [id, room_id, status, check-in offset (days), check-out offset (days), guest initials, payment] */
const BOOKING_SEEDS: BookingSeed[] = [
  [1, 1, 'checked_in', -2, 0, 'M. R.', 'paid'],
  [2, 6, 'checked_in', -1, 2, 'A. L.', 'paid'],
  [3, 8, 'checked_in', -3, 0, 'J. P.', 'pending'],
  [4, 10, 'checked_in', -1, 1, 'C. T.', 'paid'],
  [5, 11, 'checked_in', 0, 3, 'D. V.', 'pending'],
  [6, 15, 'checked_in', -2, 0, 'L. G.', 'paid'],
  [7, 17, 'checked_in', -1, 2, 'R. S.', 'paid'],
  [8, 4, 'confirmed', 0, 2, 'E. H.', 'pending'],
  [9, 14, 'confirmed', 0, 1, 'F. M.', 'paid'],
  [10, 18, 'pending', 3, 5, 'K. O.', 'pending'],
  [11, 12, 'confirmed', 2, 4, 'N. B.', 'pending'],
  // Same-day turnover: room 101 leaves today and receives this booking today (occupied, so no arrivals KPI change).
  [12, 1, 'confirmed', 0, 2, 'P. Q.', 'pending'],
  // Dirty room with an arrival today (urgent for housekeeping). Raises the demo's arrivals KPI from 2 to 3.
  [13, 3, 'confirmed', 0, 1, 'S. T.', 'pending'],
  // Tomorrow's arrivals (reminders): one owes money and one is paid.
  [14, 7, 'confirmed', 1, 3, 'T. A.', 'pending'],
  [15, 9, 'confirmed', 1, 2, 'B. C.', 'paid']
];

export function buildDemoBookings(base: Date = new Date()): DemoBooking[] {
  return BOOKING_SEEDS.map(([id, room_id, status, inOff, outOff, initials, payment_status]) => ({
    id, room_id, status, payment_status,
    guest_id: 100 + id,
    check_in: dayOffsetStamp(inOff, base),
    check_out: dayOffsetStamp(outOff, base),
    total_amount: '1700.00',
    hotel_guests_data: { full_name: initials, phone: `00000000${String(id).padStart(2, '0')}` },
    notes: id === 10 ? 'Web Lead: 2' : '',
    id_company: DEMO_COMPANY_ID
  }));
}

/** One payment per paid booking, except the first: it is marked paid without money, so Caja y gastos shows the case that "Corregir pago" solves. */
export function buildDemoPayments(base: Date = new Date()): Record<string, unknown>[] {
  return buildDemoBookings(base).filter(b => b.payment_status === 'paid').slice(1).map((b, i) => ({
    id: i + 1, id_company: DEMO_COMPANY_ID, booking_id: b.id, paid_at: mexicoCityDateKey(base), amount: b.total_amount,
    method: ['cash', 'credit_card', 'transfer'][i % 3], reason: null, corrected_total: null
  }));
}

/** Guests of the demo bookings (ids 101 to 115) plus two repeated records. Initials only; phones start with 0, so they are never a real number. */
export function buildDemoGuests(): Record<string, unknown>[] {
  const cities = ['Villahermosa', 'Cárdenas', 'Mérida', ''];
  const guest = (id: number, full_name: string, n: number) => ({
    id, full_name, id_company: DEMO_COMPANY_ID, phone: n % 3 === 2 ? '' : `00000000${String(n).padStart(2, '0')}`,
    email: n % 4 ? `no-email-${id}@example.invalid` : `demo${n}@example.invalid`, doc_id: `INT-${id}`,
    city: cities[n % 4], state: '', country: 'México', notes: '', vip_status: n % 5 === 0, requires_invoice: n % 6 === 0, is_active: true, created_at: ''
  });
  return [
    ...BOOKING_SEEDS.map(([id, , , , , initials]) => guest(100 + id, initials, id)),
    guest(201, 'M. R.', 14), guest(202, 'A. L.', 16)
  ];
}

/** Noon in Mexico City (UTC-6, no DST) of the Mexico City day `daysAgo` days before `base`, as an ISO instant. */
export function ticketStamp(daysAgo: number, base: Date = new Date()): string {
  const [y, m, d] = (mexicoCityDateKey(base) ?? '1970-01-01').split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d - daysAgo));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}T18:00:00.000Z`;
}

/**
 * Synthetic tickets. Every OPEN ticket sits on room 5 (in maintenance) or room 9 (available), so the rooms flagged
 * by the tickets radar stay exactly {5, 9} (Panel KPI and Housekeeping board keep their figures). Ages (days):
 * 0, 1, 2, 3, 4, 5, 6 and 9. Includes the unhappy cases: unknown priority, missing id,
 * missing description and type, unknown and missing type. "Antiguo" thresholds: CRITICAL from 1 day, others from 3 days
 * (CRITICAL at 0 and at 1 day, NORMAL at 3 days and LOW at 2 days are all present). Room 5 holds four open faults, so
 * resolving them one by one shows both the "still blocked" and the "sent to cleaning" outcomes; room 9 keeps a
 * ticket without id, which cannot be resolved, so it always keeps open faults.
 */
export function buildDemoTickets(base: Date = new Date()): DemoTicket[] {
  const C = DEMO_COMPANY_ID;
  const at = (n: number) => ticketStamp(n, base);
  return [
    { id: 1, room_id: 5, status: 'PENDING', priority: 'CRITICAL', issue_type: 'ELECTRICO', description: 'Sin luz en el baño', created_at: at(4), id_company: C },
    { id: 2, room_id: 9, status: 'PENDING', priority: 'NORMAL', issue_type: 'PLOMERIA', description: 'Fuga en el lavabo', created_at: at(3), id_company: C },
    { id: 3, room_id: 5, status: 'PENDING', priority: 'CRITICAL', issue_type: 'AIRE_ACONDICIONADO', description: 'El aire no enfría', created_at: at(1), id_company: C },
    { id: 4, room_id: 9, status: 'PENDING', priority: 'LOW', issue_type: 'MOBILIARIO', description: 'Cajón del buró atorado', created_at: at(9), id_company: C },
    { id: 5, room_id: 9, status: 'PENDING', priority: 'CRITICAL', issue_type: 'TECNOLOGIA', description: 'Sin internet en la habitación', created_at: at(0), id_company: C },
    { id: 6, room_id: 5, status: 'PENDING', priority: 'URGENTE', issue_type: 'ALBAÑILERIA', description: 'Grieta en la pared', created_at: at(2), id_company: C },
    // No id (unhappy case).
    { room_id: 9, status: 'PENDING', priority: 'NORMAL', issue_type: 'PLOMERIA', description: 'Ticket sin identificador', created_at: at(1), id_company: C },
    // No type (shown as "Otro").
    { id: 8, room_id: 9, status: 'PENDING', priority: 'LOW', description: 'Pintar el marco de la puerta', created_at: at(2), id_company: C },
    // Unknown type (shown as "Otro").
    { id: 9, room_id: 5, status: 'PENDING', priority: 'NORMAL', issue_type: 'JARDINERIA', description: 'Maceta rota en el balcón', created_at: at(6), id_company: C },
    // No description and no type (review).
    { id: 10, room_id: 9, status: 'PENDING', priority: 'CRITICAL', created_at: at(5), id_company: C },
    // Resolved (never shown by the board).
    { id: 11, room_id: 2, status: 'RESOLVED', priority: 'LOW', issue_type: 'PLOMERIA', description: 'Cambio de empaque', created_at: at(12), id_company: C }
  ];
}

const hoursAgo = (hours: number, base: Date): string => new Date(base.getTime() - hours * 3600_000).toISOString();

/** Saved shift cuts (newest last cut 8 hours ago); amounts follow the same arithmetic as the database. */
export function buildDemoShiftCuts(base: Date = new Date()): Record<string, unknown>[] {
  const cut = (id: number, hours: number, opening: number, cashIn: number, cashOut: number, counted: number, withdrawn: number, note: string | null = null) => {
    const expected = opening + cashIn - cashOut;
    return {
      id, id_company: DEMO_COMPANY_ID, previous_id: id - 1, opened_at: hoursAgo(hours + 8, base), opening_cash: opening, cash_in: cashIn, cash_in_count: 3, cash_out: cashOut, cash_out_count: 1,
      cancelled_cash: 0, late_cash: 0, expected_cash: expected, counted_cash: counted, difference: counted - expected, withdrawn_cash: withdrawn, left_cash: counted - withdrawn,
      note, closed_by: 'recepcion@example.invalid', created_at: hoursAgo(hours, base)
    };
  };
  return [cut(12, 8, 1000, 2450, 180, 3270, 2270), cut(11, 16, 1000, 1600, 0, 2550, 1550, 'Se dio cambio de más a un huésped'), cut(10, 24, 1000, 3100, 420, 3680, 2680)];
}

/** The shift that is open now. */
export function buildDemoShiftOpen(base: Date = new Date()): Record<string, unknown>[] {
  return [{
    id_company: DEMO_COMPANY_ID, previous_id: 12, opened_at: hoursAgo(8, base), opening_cash: 1000, cash_in: 1850, cash_in_count: 2, cash_out: 250, cash_out_count: 1,
    cancelled_cash: 0, late_cash: 0, expected_cash: 2600
  }];
}
