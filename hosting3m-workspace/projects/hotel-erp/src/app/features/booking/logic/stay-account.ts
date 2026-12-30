/**
 * Final account of a stay and the rules of the one-step check-out. Pure: no Angular, no HTTP, no tax math
 * (IVA 16% / ISH 2% stay where they are; here `total_amount` is used as stored).
 */
import { BalanceBooking, balanceOf, bookingBalance } from '../../../next/logic/balance-due';
import { CollectionMethod } from '../../finance/services/payment-ledger.service';
import { CHECK_OUT_HOUR } from './overlap';
import { hasTenant, isKnownMethod } from './payment-form';

export type AccountStatus = 'paid' | 'partial' | 'pending' | 'courtesy';

export interface StayAccount { total: number; paid: number; balance: number; status: AccountStatus }

const money = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

/** Total, paid and pending balance of a booking row (numerics arrive as strings). */
export function stayAccount(booking: BalanceBooking | null | undefined): StayAccount {
  const total = money(booking?.total_amount);
  const paid = money(booking?.amount_paid);
  const balance = balanceOf(booking); // paid / cancelled bookings owe nothing, whatever amount_paid says
  const status: AccountStatus = total <= 0 ? 'courtesy' : balance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'pending';
  return { total, paid, balance, status };
}

/** `collect`: the whole balance is collected in the same screen. `debt`: the guest leaves owing it (ADMIN only). */
export type CheckoutMode = 'collect' | 'debt';

export interface CheckoutInput {
  balance: number;
  mode: CheckoutMode | null;
  method: unknown;
  canLeaveWithDebt: boolean;
  tenantId: unknown;
}

export type CheckoutDecision =
  | { ok: true; collect: { amount: number; method: CollectionMethod } | null; debt: number }
  | { ok: false; error: string };

export const DEBT_DENIED_TEXT = 'Solo un administrador puede dejar saldo pendiente. Cobre el saldo para continuar.';

/** Decides what the check-out does with the balance. Fail-closed: no tenant, no balance decision, no check-out. */
export function decideCheckout(input: CheckoutInput): CheckoutDecision {
  if (!hasTenant(input.tenantId)) return { ok: false, error: 'No hay una empresa activa. Cierre sesión e ingrese de nuevo.' };
  const balance = Math.round((Number(input.balance) || 0) * 100) / 100;
  if (balance <= 0) return { ok: true, collect: null, debt: 0 };
  if (input.mode === 'debt') {
    if (!input.canLeaveWithDebt) return { ok: false, error: DEBT_DENIED_TEXT };
    return { ok: true, collect: null, debt: balance };
  }
  if (input.mode === 'collect') {
    if (!isKnownMethod(input.method)) return { ok: false, error: 'Seleccione el método de pago.' };
    return { ok: true, collect: { amount: balance, method: input.method }, debt: 0 };
  }
  return { ok: false, error: 'Hay saldo pendiente: elija «Cobrar ahora»' + (input.canLeaveWithDebt ? ' o «Salir con adeudo».' : '.') };
}

export interface CheckinSummary { total: number; paidAfter: number; balance: number; collectNow: number }

/**
 * Figures of the check-in form: what the stay costs, what will be paid once it is confirmed, the balance left and
 * what is collected in this step (only the increase over what the booking already had).
 */
export function checkinSummary(total: unknown, paidAfter: unknown, paidBefore: unknown, alreadyPaid = false): CheckinSummary {
  const t = money(total);
  // A reservation already marked paid owes nothing and collects nothing here, even if amount_paid < total (legacy data).
  if (alreadyPaid) return { total: t, paidAfter: t, balance: 0, collectNow: 0 };
  const after = Math.max(0, money(paidAfter));
  const before = Math.max(0, money(paidBefore));
  return { total: t, paidAfter: after, balance: bookingBalance(t, after), collectNow: Math.max(0, Math.round((after - before) * 100) / 100) };
}

/** Time shown for a check-out: the real time when the stored value has one, otherwise the hotel check-out time. */
export function checkoutTimeLabel(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const t = raw.replace(' ', 'T');
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(t) || /T00:00(:00(\.0+)?)?(Z|\+00(:?00)?)?$/.test(t);
  if (dateOnly) return CHECK_OUT_HOUR;
  const ms = Date.parse(/T.*(Z|[+-]\d{2}(:?\d{2})?)$/.test(t) ? t : `${t}Z`);
  if (Number.isNaN(ms)) return '';
  return new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' }).format(new Date(ms));
}
