/**
 * Pure rules of the "add payment" (abono) form. No Angular, no HTTP.
 *
 * The method values are the ones the cash ledger already stores (`hotel_booking_payments.method`:
 * cash | transfer | credit_card). Cash goes to the CASH account and the other two to BANK in Caja y gastos
 * (`accountOf` in cash-ledger.ts); nothing here changes that mapping or applies any surcharge.
 */
import { bookingBalance } from '../../../next/logic/balance-due';
import { CollectionMethod, normalizeMethod } from '../../finance/services/payment-ledger.service';

export interface PaymentMethodOption { value: CollectionMethod; label: string; }

export const PAYMENT_METHOD_OPTIONS: readonly PaymentMethodOption[] = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'credit_card', label: 'Tarjeta' },
  { value: 'transfer', label: 'Transferencia' }
];

export const DEFAULT_PAYMENT_METHOD: CollectionMethod = 'cash';

export interface PaymentFormInput {
  /** Raw text or number typed by the user. */
  amount: unknown;
  /** Pending balance of the booking (or group) in pesos. */
  balance: number;
  method: unknown;
  /** Active company from the token context; a missing one blocks the action (fail-closed). */
  tenantId: unknown;
}

export interface PaymentFormValue { amount: number; method: CollectionMethod; }

export type PaymentFormResult =
  | { ok: true; value: PaymentFormValue }
  | { ok: false; error: string };

/** Parses a money amount typed by a person ("1,250.50", " 300 ") to pesos rounded to cents; NaN when unreadable. */
export function parseAmount(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : NaN;
  const text = String(raw ?? '').trim().replace(/[$\s,]/g, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return NaN;
  return Math.round(Number(text) * 100) / 100;
}

/** True only for the three methods the ledger accepts (unlike `normalizeMethod`, which falls back to cash). */
export function isKnownMethod(method: unknown): method is CollectionMethod {
  return PAYMENT_METHOD_OPTIONS.some(o => o.value === method);
}

export function methodLabel(method: unknown): string {
  return PAYMENT_METHOD_OPTIONS.find(o => o.value === normalizeMethod(method))?.label ?? 'Efectivo';
}

/** Pending balance of a booking from gateway values (numerics arrive as strings). */
export function pendingBalance(total: unknown, paid: unknown): number {
  return bookingBalance(total, paid);
}

export function hasTenant(tenantId: unknown): boolean {
  if (tenantId === null || tenantId === undefined || tenantId === '') return false;
  const n = Number(tenantId);
  return Number.isFinite(n) && n > 0;
}

export function validatePayment(input: PaymentFormInput): PaymentFormResult {
  if (!hasTenant(input.tenantId)) return { ok: false, error: 'No hay una empresa activa. Cierre sesión e ingrese de nuevo.' };
  const balance = Math.round((Number(input.balance) || 0) * 100) / 100;
  if (balance <= 0) return { ok: false, error: 'La reserva no tiene saldo pendiente.' };
  const amount = parseAmount(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Ingrese un monto mayor a $0.' };
  if (amount > balance) return { ok: false, error: 'El abono no puede ser mayor al saldo pendiente.' };
  if (!isKnownMethod(input.method)) return { ok: false, error: 'Seleccione el método de pago.' };
  return { ok: true, value: { amount, method: input.method } };
}
