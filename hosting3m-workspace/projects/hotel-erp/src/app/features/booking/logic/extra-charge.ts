/**
 * Pure rules of the "Agregar cargo extra" flow (extra hours, other charges). No Angular, no HTTP.
 *
 * An extra charge RAISES `hotel_bookings.total_amount`; the money is then collected with the payment modal, which
 * stays capped at the pending balance. Extra income therefore always goes through a charge, never an overpayment.
 * The hourly rule of the KPIs (`isHourlyRental`, 0 < total < 400) is read, not changed.
 */
import { isHourlyRental, HOURLY_PRICE_THRESHOLD } from '../../finance/logic/hotel-kpis';
import { can } from '../../../next/logic/permissions';
import { formatLocal } from './stay-capture';
import { hasTenant, parseAmount } from './payment-form';

export type ExtraChargeConcept = 'extra_hours' | 'other';

export interface ExtraChargeConceptOption { value: ExtraChargeConcept; label: string; }

export const EXTRA_CHARGE_CONCEPTS: readonly ExtraChargeConceptOption[] = [
  { value: 'extra_hours', label: 'Horas extra' },
  { value: 'other', label: 'Otro' }
];

/** Typo guard (an extra "0" typed by mistake), not a pricing rule. */
export const MAX_EXTRA_CHARGE = 50_000;
export const MIN_REASON_LENGTH = 5;
export const MAX_REASON_LENGTH = 200;

/** Booking states that can no longer be charged. */
const CLOSED_STATUSES: ReadonlySet<string> = new Set(['cancelled', 'checked_out', 'no_show']);

const toCents = (v: unknown): number => Math.round((Number(v) || 0) * 100);

export function conceptLabel(concept: unknown): string {
  return EXTRA_CHARGE_CONCEPTS.find(c => c.value === concept)?.label ?? 'Otro';
}

export function isKnownConcept(concept: unknown): concept is ExtraChargeConcept {
  return EXTRA_CHARGE_CONCEPTS.some(c => c.value === concept);
}

/** UI gating only (same role table as the rest of the `next` UI); the gateway enforces its own roles. */
export function canAddExtraCharge(role: unknown): boolean {
  return can(role, 'addExtraCharge');
}

export function isChargeable(status: unknown): boolean {
  const s = String(status ?? '').trim().toLowerCase();
  return s !== '' && !CLOSED_STATUSES.has(s);
}

/** Reason text as it will be stored: trimmed, single spaces, no control characters. */
export function cleanReason(raw: unknown): string {
  // eslint-disable-next-line no-control-regex
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** New total in pesos, computed in cents so 0.1 + 0.2 never leaks into the stored amount. */
export function newTotalAfter(currentTotal: unknown, amount: number): number {
  return (toCents(currentTotal) + toCents(amount)) / 100;
}

export function newBalanceAfter(currentTotal: unknown, paid: unknown, amount: number): number {
  return Math.max(0, (toCents(currentTotal) + toCents(amount) - toCents(paid)) / 100);
}

/** payment_status after the total changed (same rule as updateReservation / registerPayment). */
export function paymentStatusFor(total: unknown, paid: unknown): 'paid' | 'partial' | 'pending' {
  const t = toCents(total), p = toCents(paid);
  if (t > 0 && p >= t) return 'paid';
  return p > 0 ? 'partial' : 'pending';
}

export interface ExtraChargeInput {
  amount: unknown;
  concept: unknown;
  reason: unknown;
  /** Total the booking has right now (gateway string or number). */
  currentTotal: unknown;
  bookingStatus: unknown;
  /** Active company; a missing one blocks the action (fail-closed). */
  tenantId: unknown;
  /** Role of the signed-in user (UI gating). */
  role: unknown;
}

export interface ExtraChargeValue { amount: number; concept: ExtraChargeConcept; reason: string; }

export type ExtraChargeResult = { ok: true; value: ExtraChargeValue } | { ok: false; error: string };

export function validateExtraCharge(i: ExtraChargeInput): ExtraChargeResult {
  if (!hasTenant(i.tenantId)) return { ok: false, error: 'No hay una empresa activa. Cierre sesión e ingrese de nuevo.' };
  if (!canAddExtraCharge(i.role)) return { ok: false, error: 'Tu rol no puede agregar cargos extra.' };
  if (!isChargeable(i.bookingStatus)) return { ok: false, error: 'La reserva ya está cerrada o cancelada: no admite cargos.' };
  const amount = parseAmount(i.amount);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'Ingrese un monto mayor a $0.' };
  if (amount > MAX_EXTRA_CHARGE) return { ok: false, error: `El cargo no puede ser mayor a $${MAX_EXTRA_CHARGE.toLocaleString('en-US')}.` };
  if (!isKnownConcept(i.concept)) return { ok: false, error: 'Seleccione el concepto.' };
  const reason = cleanReason(i.reason);
  if (reason.length < MIN_REASON_LENGTH) return { ok: false, error: `Escriba el motivo (mínimo ${MIN_REASON_LENGTH} caracteres).` };
  if (reason.length > MAX_REASON_LENGTH) return { ok: false, error: `El motivo no puede pasar de ${MAX_REASON_LENGTH} caracteres.` };
  return { ok: true, value: { amount, concept: i.concept, reason } };
}

export interface ChargeWarning { code: 'hourly_becomes_night'; message: string; }

/**
 * Non-blocking warnings. An hourly rental (0 < total < 400) whose new total reaches 400 or more would be
 * counted as a night stay by the KPIs (occupancy, ADR, RevPAR), so the operator is told before saving.
 */
export function extraChargeWarnings(currentTotal: unknown, amount: unknown): ChargeWarning[] {
  const add = parseAmount(amount);
  if (!Number.isFinite(add) || add <= 0) return [];
  const before = Number(currentTotal) || 0;
  const after = newTotalAfter(before, add);
  if (isHourlyRental(before) && !isHourlyRental(after)) {
    return [{
      code: 'hourly_becomes_night',
      message: `Es una renta por hora y el nuevo total ($${after.toFixed(2)}) llega a $${HOURLY_PRICE_THRESHOLD} o más: los indicadores la contarán como una noche, no como renta por hora.`
    }];
  }
  return [];
}

/**
 * Line appended to the booking notes so the reason stays with the booking (the audit log records who changed
 * `total_amount`, but has no field for the reason). Time in CDMX, no `toISOString()`.
 */
export function chargeNoteLine(v: ExtraChargeValue, now: Date = new Date()): string {
  return `[Cargo extra ${formatLocal(now).replace('T', ' ')} CDMX] ${conceptLabel(v.concept)} $${v.amount.toFixed(2)}: ${v.reason}`;
}

export function appendChargeNote(existing: unknown, v: ExtraChargeValue, now: Date = new Date()): string {
  const prev = typeof existing === 'string' ? existing.trimEnd() : '';
  const line = chargeNoteLine(v, now);
  return prev ? `${prev}\n${line}` : line;
}
