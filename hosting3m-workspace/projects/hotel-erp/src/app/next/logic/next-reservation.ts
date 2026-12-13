import { datePart, formatDayMonth } from './es-mx';

/** Visible parts and texts of the "next reservation" line on a room that is not occupied. */
export interface NextReservationLine {
  /** Short es-MX date, e.g. "18 dic"; the year is added only when it is not the current one ("18 dic 2027"). */
  date: string;
  /** Trimmed guest name, "" when unknown. Never cut here: the full name always reaches `title` and `ariaLabel`. */
  guest: string;
  /** Full text for tooltips: "Próxima reserva: 18 dic · Ana Pérez". */
  title: string;
  /** Accessible phrase, e.g. "próxima reserva de Ana Pérez, 18 dic". */
  ariaLabel: string;
}

function cleanName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  return name === '—' ? '' : name;
}

/**
 * `date` is the gateway value of the next check-in; `today` is the local "YYYY-MM-DD" (callers pass the CDMX/local
 * day, never a `toISOString()` value). The date is read from the text, so it can never shift by time zone.
 * Returns null when there is no readable next date: nothing is shown then, not even a name.
 */
export function formatNextReservation(date: unknown, guest: unknown, today: string): NextReservationLine | null {
  const day = datePart(date);
  if (!day) return null;
  const short = formatDayMonth(day);
  if (short === '—') return null;
  const year = day.slice(0, 4);
  const currentYear = datePart(today)?.slice(0, 4);
  const shown = currentYear && year !== currentYear ? `${short} ${year}` : short;
  const name = cleanName(guest);
  return {
    date: shown,
    guest: name,
    title: name ? `Próxima reserva: ${shown} · ${name}` : `Próxima reserva: ${shown}`,
    ariaLabel: name ? `próxima reserva de ${name}, ${shown}` : `próxima reserva ${shown}`
  };
}
