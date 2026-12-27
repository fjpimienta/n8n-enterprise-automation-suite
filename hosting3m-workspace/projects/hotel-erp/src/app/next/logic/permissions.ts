/**
 * Who may do what in the `next` UI. UI-only gating: it hides or refuses actions in the browser; it is not a
 * security control and says nothing about what any server enforces.
 *
 * The rules are DATA (`ROLE_ACTIONS`), not scattered role checks: adding a role later (for example a maintenance
 * or housekeeping role) is one new row here, with no change in any component.
 *
 * `addExtraCharge`: ADMIN and EDITOR (Recepcionista), the two roles the app has, which are also the ones that already edit bookings
 * (extend stay, edit reservation). TODO(verify): `allowed_roles_update` of `hotel_bookings` in the live `crud_models`.
 *
 * `leaveWithDebt` (owner decision 2026-12-14): only ADMIN may let a guest check out with a pending balance; everyone else must collect it.
 *
 * `editReservation` / `editPastReservation` (owner decision 2026-12-14): ADMIN and EDITOR edit, move or extend reservations;
 * only ADMIN may touch one whose check-out is before today.
 *
 * `mergeGuests`: only ADMIN merges two guest records, because it moves the bookings of one to the other.
 *
 * `correctPayment` (owner decision 2026-12-26): only ADMIN corrects what a booking has paid; the database (H018) checks the role again.
 *
 * Owner decisions (2026-11-28): only ADMIN resolves a fault and sees repair cost; ADMIN and EDITOR mark a room clean.
 */
export type NextAction = 'resolveTicket' | 'finishCleaning' | 'viewRepairCost' | 'addExtraCharge' | 'leaveWithDebt' | 'editReservation' | 'editPastReservation' | 'backdateCapture' | 'mergeGuests' | 'correctPayment';

/** Role (upper-case) to the actions it may perform. A role that is not listed may do nothing. */
export const ROLE_ACTIONS: ReadonlyMap<string, ReadonlySet<NextAction>> = new Map<string, ReadonlySet<NextAction>>([
  ['ADMIN', new Set<NextAction>(['resolveTicket', 'finishCleaning', 'viewRepairCost', 'addExtraCharge', 'leaveWithDebt', 'editReservation', 'editPastReservation', 'backdateCapture', 'mergeGuests', 'correctPayment'])],
  ['EDITOR', new Set<NextAction>(['finishCleaning', 'addExtraCharge', 'editReservation'])]
]);

/** Trimmed, upper-cased role; `''` for anything that is not text. */
export function normalizeRole(role: unknown): string {
  return typeof role === 'string' ? role.trim().toUpperCase() : '';
}

/**
 * True only when the role is listed and holds the action. Fail-closed: a missing, empty, non-text or unknown role
 * (including names such as "constructor" that exist on every object) is denied.
 */
export function can(role: unknown, action: NextAction): boolean {
  return ROLE_ACTIONS.get(normalizeRole(role))?.has(action) ?? false;
}

export const DENIED_RESOLVE_TEXT = 'Solo un administrador puede resolver fallas. Aquí puedes consultarlas.';
export const DENIED_CLEANING_TEXT = 'Tu rol no puede marcar habitaciones como limpias.';
