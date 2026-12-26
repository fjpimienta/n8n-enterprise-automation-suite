/** Pure rules of the reservations list: status labels, search and filters. No Angular, no HTTP. */
import { bookingDay, todayInMexico } from '../../finance/logic/cash-ledger';
import { STAGE_LABEL, reservationStage } from './reservation-stage';
import { isWebRequest } from './web-request';

export type StatusFilter = 'all' | 'pending' | 'prereservation' | 'confirmed' | 'checked_in' | 'overstay' | 'web';

export interface ListFilter {
  /** Guest name, phone, room number or reservation number. */
  text: string;
  status: StatusFilter;
  /** Check-in day range, `YYYY-MM-DD`, both ends included; '' = open. */
  from: string;
  to: string;
}

export const EMPTY_FILTER: ListFilter = { text: '', status: 'all', from: '', to: '' };

export const STATUS_FILTER_OPTIONS: readonly { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'Todos los estados' },
  { value: 'web', label: 'Solicitudes web por atender' },
  { value: 'pending', label: 'Pendientes (sin pago)' },
  { value: 'prereservation', label: 'Prerreservas' },
  { value: 'confirmed', label: 'Confirmadas' },
  { value: 'checked_in', label: 'Hospedados' },
  { value: 'overstay', label: 'Salida demorada' }
];

/** The guest is still in the room after the check-out day. */
export function isOverstay(row: any, today: string = todayInMexico()): boolean {
  const out = bookingDay(row?.check_out);
  return row?.status === 'checked_in' && !!out && out < today;
}

export function statusLabel(row: any, today?: string): string {
  if (isOverstay(row, today)) return 'Demorada';
  const stage = reservationStage(row);
  return stage === 'other' ? String(row?.status ?? '') : STAGE_LABEL[stage];
}

const fold = (v: unknown): string => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const digits = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

export function isFiltering(f: ListFilter): boolean {
  return !!f.text.trim() || f.status !== 'all' || !!f.from || !!f.to;
}

/** Every word typed must appear in the guest name, room or reservation number; a phone matches by its digits. */
function matchesText(row: any, text: string, roomNumber: string): boolean {
  const wanted = fold(text);
  if (!wanted) return true;
  const guest = row.hotel_guests_data ?? {};
  const phone = digits(guest.phone || row.guest_phone);
  if (/^[\d\s()+-]+$/.test(wanted) && digits(wanted).length >= 4 && phone.includes(digits(wanted))) return true;
  const haystack = `${fold(guest.full_name || row.guest_name)} ${fold(roomNumber)} #${row.id}`;
  return wanted.split(/\s+/).every(word => haystack.includes(word));
}

function matchesStatus(row: any, status: StatusFilter, today: string): boolean {
  if (status === 'all') return true;
  if (status === 'overstay') return isOverstay(row, today);
  if (status === 'web') return isWebRequest(row);
  return reservationStage(row) === status;
}

export function filterReservations<T>(rows: readonly T[], f: ListFilter, roomNumber: (row: T) => string, today: string = todayInMexico()): T[] {
  return rows.filter((row: any) => {
    if (!matchesStatus(row, f.status, today)) return false;
    if (f.from || f.to) {
      const day = bookingDay(row.check_in);
      if (!day || (f.from && day < f.from) || (f.to && day > f.to)) return false;
    }
    return matchesText(row, f.text, roomNumber(row));
  });
}
