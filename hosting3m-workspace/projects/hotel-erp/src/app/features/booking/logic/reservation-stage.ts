/**
 * Commercial stage of a booking that has not checked in (owner rule, 2026-12-25): it is a confirmed reservation only when
 * it is paid in full. Until then it is `pending` (nothing paid) or a pre-reservation (partly paid).
 *
 * Bookings saved before the rule can be stored as `confirmed` with a balance, so screens show the stage, not the raw status.
 * A courtesy (total 0) has nothing to pay: its stored status decides. Pure: no Angular, no HTTP.
 */
import { BalanceBooking } from '../../../next/logic/balance-due';
import { stayAccount } from './stay-account';

export type ReservationStage = 'pending' | 'prereservation' | 'confirmed' | 'checked_in' | 'other';

export const STAGE_LABEL: Record<Exclude<ReservationStage, 'other'>, string> = {
  pending: 'Pendiente', prereservation: 'Prerreserva', confirmed: 'Confirmada', checked_in: 'Hospedado'
};

const statusOf = (row: BalanceBooking | null | undefined): string => String(row?.status ?? '').toLowerCase().trim();

export function reservationStage(row: BalanceBooking | null | undefined): ReservationStage {
  const status = statusOf(row);
  if (status === 'checked_in') return 'checked_in';
  if (status !== 'pending' && status !== 'confirmed') return 'other';
  const account = stayAccount(row);
  if (status === 'confirmed' && account.balance <= 0) return 'confirmed';
  return account.paid > 0 ? 'prereservation' : 'pending';
}

/** Status to store after a payment or an edit. Only bookings that have not checked in change, and never a courtesy. */
export function statusForPayment(status: unknown, total: unknown, paid: unknown): string {
  const current = String(status ?? '');
  const cents = Math.round((Number(total) || 0) * 100);
  if (!['pending', 'confirmed'].includes(current.toLowerCase().trim()) || cents <= 0) return current;
  return Math.round((Number(paid) || 0) * 100) >= cents ? 'confirmed' : 'pending';
}
