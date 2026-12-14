/**
 * Pure rules for MOVING a reservation to another room and/or date (calendar drag, "Mover" dialog, service re-check).
 * A move changes only room_id, check_in and check_out, keeps the number of nights and never touches amounts or payments.
 * Only `pending` and `confirmed` reservations can be moved (a `checked_in` stay is out of scope).
 */
import { bookingDay } from '../../finance/logic/cash-ledger';
import { firstOpenDay } from '../../period-close/logic/period-close';
import { can } from '../../../next/logic/permissions';
import { StayRow, findConflicts } from './overlap';
import { canModifyReservation, validateReservationDates } from './reservation-rules';

export const MOVABLE_STATUSES: readonly string[] = ['pending', 'confirmed'];
export const NOT_MOVABLE_TEXT = 'Solo se pueden mover reservas pendientes o confirmadas.';
export const NOTHING_TO_MOVE_TEXT = 'Elija otra habitación u otra fecha de entrada.';
export const BAD_TARGET_TEXT = 'Elija una habitación y una fecha de entrada válidas.';
export const CLOSED_UNKNOWN_TEXT = 'No se pudo verificar el cierre de periodos: no se puede mover la reserva.';
export const CLOSED_PERIOD_TEXT = 'La reserva toca un periodo cerrado y no se puede mover.';
export const MAYBE_CLOSED_TEXT = 'La reserva toca un periodo que puede estar cerrado: pida a un administrador que la mueva.';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const STORED = /^(\d{4})-(\d{2})-(\d{2})(.*)$/s;

const utc = (day: string): number => { const m = DAY.exec(day); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };

/** Calendar days from `a` to `b` (`b - a`), NaN when either is not a date. */
export function diffDays(a: string, b: string): number { return Math.round((utc(b) - utc(a)) / 86_400_000); }

export function addDaysTo(day: string, delta: number): string {
  const t = utc(day);
  return Number.isNaN(t) ? '' : new Date(t + delta * 86_400_000).toISOString().slice(0, 10); // calendar arithmetic only
}

/** Shifts the date part of a stored value by whole days and keeps the rest (time and zone) as it was. '' when unreadable. */
export function shiftStored(value: unknown, delta: number): string {
  const m = STORED.exec(String(value ?? '').trim());
  if (!m) return '';
  const day = addDaysTo(`${m[1]}-${m[2]}-${m[3]}`, delta);
  return day ? `${day}${m[4]}` : '';
}

export interface MoveInput {
  booking: StayRow & { room_id?: unknown };
  role: unknown;
  /** Today in Mexico City (YYYY-MM-DD). */
  today: string;
  newRoomId: number;
  newCheckIn: string;
  newCheckOut: string;
  /**
   * Last closed day for ADMIN: a date, `null` when nothing is closed, `undefined` when it could not be read (a move is
   * then refused). Non-ADMIN roles cannot read it, so they are kept out of any month that may already be closed.
   */
  closedThrough?: string | null;
  /** Skip the closed-period check (only for the live drop preview; the dialog and the service always check). */
  previewOnly?: boolean;
}

/** Everything except the overlap: movable status, role/date gate, valid dates, closed periods. `null` when the move is allowed. */
export function validateMove(i: MoveInput): string | null {
  const status = String(i.booking.status ?? '').toLowerCase().trim();
  if (!MOVABLE_STATUSES.includes(status)) return NOT_MOVABLE_TEXT;
  if (!Number.isFinite(Number(i.newRoomId)) || Number(i.newRoomId) <= 0) return BAD_TARGET_TEXT;

  const allowed = canModifyReservation(i.role, i.booking.check_out, i.today, i.newCheckOut);
  if (!allowed.ok) return allowed.error;

  const dates = validateReservationDates(i.newCheckIn, i.newCheckOut);
  if (!dates.ok) return dates.error;

  const oldIn = bookingDay(i.booking.check_in);
  if (!oldIn) return BAD_TARGET_TEXT;
  const newIn = dates.checkInDay;
  if (Number(i.newRoomId) === Number(i.booking.room_id) && newIn === oldIn) return NOTHING_TO_MOVE_TEXT;

  if (!i.previewOnly) {
    if (can(i.role, 'editPastReservation')) {
      if (i.closedThrough === undefined) return CLOSED_UNKNOWN_TEXT;
      if (i.closedThrough !== null && (oldIn <= i.closedThrough || newIn <= i.closedThrough)) return CLOSED_PERIOD_TEXT;
    } else {
      const open = firstOpenDay(i.today);
      if (oldIn < open || newIn < open) return MAYBE_CLOSED_TEXT;
    }
  }
  return null;
}

export interface RoomLite { id: number; room_number?: string; price_night?: number | string; status?: string }

export interface PlanInput {
  booking: StayRow & { room_id?: unknown };
  target: { roomId: number; checkInDay: string };
  role: unknown;
  today: string;
  rooms: readonly RoomLite[];
  /** Other bookings of the company already loaded (the service re-checks against fresh data before writing). */
  bookings: readonly StayRow[];
  closedThrough?: string | null;
  previewOnly?: boolean;
}

export type MovePlan =
  | { ok: true; patch: { room_id: number; check_in: string; check_out: string }; nights: number; newOutDay: string; warnings: string[] }
  | { ok: false; error: string };

const fmt = (n: unknown) => `$${(Number(n) || 0).toFixed(2)}`;

/** Full plan of a move: new dates (same nights), all rules, overlap against `bookings`, and the different-price warning. */
export function planMove(i: PlanInput): MovePlan {
  const inDay = bookingDay(i.booking.check_in);
  const outDay = bookingDay(i.booking.check_out);
  if (!inDay || !outDay || !DAY.test(i.target.checkInDay)) return { ok: false, error: BAD_TARGET_TEXT };
  const nights = Math.max(1, diffDays(inDay, outDay));
  const delta = diffDays(inDay, i.target.checkInDay);
  const newCheckIn = shiftStored(i.booking.check_in, delta);
  const newCheckOut = shiftStored(i.booking.check_out, delta);
  if (!newCheckIn || !newCheckOut) return { ok: false, error: BAD_TARGET_TEXT };

  const room = i.rooms.find(r => Number(r.id) === Number(i.target.roomId));
  if (!room) return { ok: false, error: BAD_TARGET_TEXT };

  const error = validateMove({
    booking: i.booking, role: i.role, today: i.today, newRoomId: room.id, newCheckIn, newCheckOut,
    closedThrough: i.closedThrough, previewOnly: i.previewOnly
  });
  if (error) return { ok: false, error };

  const conflicts = findConflicts({ room_id: room.id, check_in: newCheckIn, check_out: newCheckOut, total_amount: i.booking.total_amount }, i.bookings, { ignoreId: i.booking.id });
  if (conflicts.length) {
    const c = conflicts[0];
    return { ok: false, error: `La habitación ${room.room_number ?? room.id} ya tiene la reserva #${c.id} del ${bookingDay(c.check_in)} al ${bookingDay(c.check_out)}.` };
  }

  const warnings: string[] = [];
  const from = i.rooms.find(r => Number(r.id) === Number(i.booking.room_id));
  if (from && Number(from.price_night) !== Number(room.price_night)) {
    warnings.push(`La habitación destino tiene otra tarifa (${fmt(room.price_night)} frente a ${fmt(from.price_night)} por noche). El total de la reserva no se recalcula.`);
  }
  if (room.status === 'maintenance') warnings.push('La habitación destino está en mantenimiento.');
  return { ok: true, patch: { room_id: room.id, check_in: newCheckIn, check_out: newCheckOut }, nights, newOutDay: bookingDay(newCheckOut), warnings };
}
