import { formatDay } from '@features/finance/logic/gateway-error';
import { todayInMexico } from '@features/finance/logic/cash-ledger';

/** One row of hotel_period_closes (migration H014), as the gateway returns it. */
export interface PeriodCloseEntry {
  id: number | string;
  id_company: number | string;
  action: 'CLOSE' | 'REOPEN' | string;
  closed_through: string | null;
  previous_closed_through: string | null;
  reason: string | null;
  actor_email: string;
  actor_role: string;
  created_at: string;
}

export const MIN_REOPEN_REASON = 5;
export const MAX_REASON = 300;
/** How many month ends the pickers offer. */
export const MONTH_CHOICES = 24;

/** Rows come back as `[{}]` when empty: keep only real entries, newest first (numeric id: the gateway sends numbers as text). */
export function realEntries(rows: unknown): PeriodCloseEntry[] {
  return (Array.isArray(rows) ? rows : [])
    .filter((r: any) => r && r.id !== undefined && r.id !== null && r.id !== '')
    .sort((a: any, b: any) => Number(b.id) - Number(a.id)) as PeriodCloseEntry[];
}

/**
 * Fail-closed tenant guard. Every row must carry a company and equal the ACTIVE company of the session.
 * The gateway already scopes by the token; the screen refuses to show anything otherwise.
 */
export function belongsToCompany(entries: PeriodCloseEntry[], activeCompany: number | null): boolean {
  if (!activeCompany) return false;
  return entries.every(e => e.id_company !== null && e.id_company !== undefined && Number(e.id_company) === Number(activeCompany));
}

export const plainDate = (v: unknown): string | null => {
  const s = String(v ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

/** Effective closed-through date: the one of the LATEST row (null after a full reopen = nothing closed). */
export function currentClosedThrough(entries: PeriodCloseEntry[]): string | null {
  return entries.length ? plainDate(entries[0].closed_through) : null;
}

/** Last day of the month containing `day` (YYYY-MM-DD). */
export function monthEnd(day: string): string {
  const [y, m] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
}

/** First day of the current month in Mexico City: the database refuses to close it or anything after. */
export function firstOpenDay(today: string = todayInMexico()): string {
  return `${today.slice(0, 7)}-01`;
}

function previousMonthEnd(day: string): string {
  const [y, m] = day.split('-').map(Number);
  return monthEnd(new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10));
}

export const MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function monthLabel(monthEndDay: string): string {
  const [y, m] = monthEndDay.split('-').map(Number);
  return `${MONTHS_ES[m - 1]} ${y}`;
}

export interface MonthChoice { value: string; label: string }

const choice = (value: string): MonthChoice => ({ value, label: `${monthLabel(value)} (hasta ${formatDay(value)})` });

/** Month ends a CLOSE may use: completed months (before the current one) strictly after the current closed date, oldest first. */
export function closeChoices(current: string | null, today: string = todayInMexico()): MonthChoice[] {
  const limit = firstOpenDay(today);
  const out: string[] = [];
  let m = previousMonthEnd(limit);
  while (out.length < MONTH_CHOICES && (current === null || m > current)) { out.unshift(m); m = previousMonthEnd(m); }
  return out.map(choice);
}

/** Month ends a REOPEN may use: strictly before the current closed date, newest first. `''` (nothing closed) is offered separately by the screen. */
export function reopenChoices(current: string | null): MonthChoice[] {
  if (!current) return [];
  const out: string[] = [];
  let m = previousMonthEnd(current);
  while (out.length < MONTH_CHOICES) { out.push(m); m = previousMonthEnd(m); }
  return out.map(choice);
}

export interface CloseRequest { action: 'CLOSE' | 'REOPEN'; closed_through: string | null; reason: string | null }

/** Client-side mirror of the database rules, to explain a mistake before sending. The database stays the authority. */
export function validateRequest(
  action: 'CLOSE' | 'REOPEN', target: string | null, reason: string, current: string | null, today: string = todayInMexico(),
): { ok: true; request: CloseRequest } | { ok: false; message: string } {
  const text = reason.trim();
  if (text.length > MAX_REASON) return { ok: false, message: `El motivo no puede pasar de ${MAX_REASON} caracteres.` };
  if (action === 'CLOSE') {
    if (!target) return { ok: false, message: 'Elige el mes que quieres cerrar.' };
    if (target !== monthEnd(target)) return { ok: false, message: 'El cierre debe ser al último día de un mes.' };
    if (target >= firstOpenDay(today)) return { ok: false, message: 'Solo se pueden cerrar meses completos (anteriores al mes en curso).' };
    if (current && target <= current) return { ok: false, message: `El cierre debe avanzar: hoy está cerrado hasta ${formatDay(current)}.` };
    return { ok: true, request: { action, closed_through: target, reason: text || null } };
  }
  if (!current) return { ok: false, message: 'No hay periodo cerrado que reabrir.' };
  if (target && target !== monthEnd(target)) return { ok: false, message: 'La fecha debe ser el último día de un mes.' };
  if (target && target >= current) return { ok: false, message: `Debe ser anterior a ${formatDay(current)}.` };
  if (text.length < MIN_REOPEN_REASON) return { ok: false, message: `Escribe el motivo de la reapertura (mínimo ${MIN_REOPEN_REASON} caracteres).` };
  return { ok: true, request: { action, closed_through: target, reason: text } };
}

const CODE_MESSAGES: Record<string, string> = {
  PERIOD_ADMIN_ONLY: 'Solo el administrador puede cerrar o reabrir periodos.',
  PERIOD_ACTOR_REQUIRED: 'No se pudo verificar tu usuario. Cierra sesión y vuelve a entrar.',
  PERIOD_COMPANY_MISMATCH: 'La empresa activa no coincide con tu sesión. Cierra sesión y vuelve a entrar.',
  PERIOD_NOT_MONTH_END: 'La fecha debe ser el último día de un mes.',
  PERIOD_NOT_COMPLETED: 'Solo se pueden cerrar meses completos (anteriores al mes en curso).',
  PERIOD_NOT_FORWARD: 'El cierre debe avanzar respecto al periodo ya cerrado. Actualiza la pantalla.',
  PERIOD_NOT_BACKWARD: 'La reapertura debe retroceder respecto al periodo cerrado. Actualiza la pantalla.',
  PERIOD_NOTHING_CLOSED: 'No hay periodo cerrado que reabrir. Actualiza la pantalla.',
};

/** Safe Spanish message for a refused close/reopen, from the stable gateway code. Never shows raw database text. */
export function closeErrorMessage(code: string | undefined, fallback: string): string {
  return (code && CODE_MESSAGES[code]) || fallback;
}

export function actionText(a: string): string {
  return a === 'CLOSE' ? 'Cierre' : a === 'REOPEN' ? 'Reapertura' : a;
}
