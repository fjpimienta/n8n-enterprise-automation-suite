/**
 * Requests made on the public site. The booking engine stores them as `pending` with a note that starts with `Web Lead:`
 * (workflows/08-public-booking-engine/v4, node "Upsert Guest & Book"). There is no channel column, so the note is the only mark.
 * Pure: no Angular, no HTTP.
 */
import { bookingDay, todayInMexico } from '../../finance/logic/cash-ledger';
import { reservationStage } from './reservation-stage';

/** The part of the note written by the site; what the reception adds comes after it. */
const WEB_NOTE = /^\s*Web Lead:[^|]*(?:\|\s*Nombre en la web:[^|]*)?(?:\|\s*Teléfono en la web:[^|]*)?/;

export interface WebRequestInfo {
  /** People asked for on the site; `null` when it was left empty. */
  guests: number | null;
  /** Name and phone typed on the site, only when they differ from the registered guest. */
  name: string;
  phone: string;
}

/** What the site wrote in the booking, or `null` when it did not come from the site. */
export function webRequestInfo(row: any): WebRequestInfo | null {
  const note = WEB_NOTE.exec(String(row?.notes ?? ''))?.[0];
  if (!note) return null;
  const part = (label: string) => new RegExp(`${label}:([^|]*)`).exec(note)?.[1].trim() ?? '';
  const guests = Number(part('Web Lead'));
  return { guests: Number.isInteger(guests) && guests > 0 ? guests : null, name: part('Nombre en la web'), phone: part('Teléfono en la web') };
}

/** Still to be attended: it came from the site and nothing has been paid or confirmed. */
export function isWebRequest(row: any): boolean {
  return reservationStage(row) === 'pending' && webRequestInfo(row) !== null;
}

export interface WebRequestSummary {
  count: number;
  /** Earliest arrival day (`YYYY-MM-DD`). */
  nextArrival: string;
}

/** Requests to attend whose stay is not over, the same ones the reservations list shows. `null` when there are none. */
export function webRequestSummary(rows: readonly any[], today: string = todayInMexico()): WebRequestSummary | null {
  const open = rows.filter(r => isWebRequest(r) && !(bookingDay(r.check_out) < today));
  if (!open.length) return null;
  return { count: open.length, nextArrival: open.map(r => bookingDay(r.check_in)).filter(Boolean).sort()[0] ?? '' };
}

/** Note to store when a booking is edited: the form replaces the note, and the mark of the site must survive that. */
export function keepWebNote(current: unknown, next: unknown): string {
  const web = WEB_NOTE.exec(String(current ?? ''))?.[0].trim();
  const text = String(next ?? '').trim();
  if (!web || WEB_NOTE.test(text)) return text;
  return text ? `${web} | ${text}` : web;
}
