/** WhatsApp links and the reservation message. Opening a link sends nothing: the person reviews the text and presses send. Pure. */
import { bookingDay } from '../../finance/logic/cash-ledger';
import { balanceOf, formatMoney } from '../../../next/logic/balance-due';
import { reservationStage } from './reservation-stage';
import { stayAccount } from './stay-account';
import { webRequestInfo } from './web-request';

/** Chat link for a Mexican number of 10 digits (with or without 52 / 521 in front); '' for anything else. */
export function whatsappUrl(phone: unknown, text = ''): string {
  const digits = String(phone ?? '').replace(/\D/g, '').replace(/^521?(?=\d{10}$)/, '');
  if (digits.length !== 10) return '';
  return `https://wa.me/52${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** "lunes 28 de diciembre de 2026" from an ISO day. */
function longDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d))).replace(',', '');
}

/**
 * Text for the guest, worded by the stage of the booking: only one paid in full is called a confirmed reservation.
 * '' when the booking is not ahead (in house, finished or cancelled) or has no dates.
 * `reminder`: the text for a guest who arrives tomorrow; the caller checks the day.
 */
export function reservationMessage(row: any, context: { hotel: string; roomType?: string; reminder?: boolean }): string {
  const stage = reservationStage(row);
  const checkIn = bookingDay(row?.check_in), checkOut = bookingDay(row?.check_out);
  if ((stage !== 'pending' && stage !== 'prereservation' && stage !== 'confirmed') || !checkIn || !checkOut) return '';

  const name = (webRequestInfo(row)?.name || row.hotel_guests_data?.full_name || row.guest_name || '').trim();
  const opening = {
    pending: `Le escribimos de ${context.hotel} sobre su solicitud de reserva.`,
    prereservation: `Le compartimos los datos de su prerreserva en ${context.hotel}.`,
    confirmed: `Su reserva en ${context.hotel} está confirmada.`
  }[stage];
  const named = { pending: 'solicitud de reserva', prereservation: 'prerreserva', confirmed: 'reserva' }[stage];
  const closing = {
    pending: 'Para confirmarla, responda a este mensaje y le indicamos cómo realizar su pago.',
    prereservation: 'Quedará confirmada al cubrir el saldo pendiente.',
    confirmed: '¡Le esperamos!'
  }[stage];

  const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000);
  const type = String(context.roomType ?? '').trim().toLowerCase();
  const { total, paid } = stayAccount(row);
  const balance = balanceOf(row);
  return [
    name ? `Hola, ${name}:` : 'Hola:',
    context.reminder ? `Le recordamos su ${named} para mañana, ${longDay(checkIn)}, en ${context.hotel}.` : opening,
    '',
    `*Folio:* ${row.id}`,
    ...(type ? [`*Habitación:* ${type}`] : []),
    ...(context.reminder ? [] : [`*Entrada:* ${longDay(checkIn)}`]),
    `*Salida:* ${longDay(checkOut)}${nights > 0 ? ` (${nights} ${nights === 1 ? 'noche' : 'noches'})` : ''}`,
    ...(total > 0 ? [`*Total:* ${formatMoney(total)}`] : []),
    ...(total > 0 && paid > 0 && balance > 0 ? [`*Abonado:* ${formatMoney(paid)}`] : []),
    ...(total > 0 ? [balance > 0 ? `*Saldo pendiente:* ${formatMoney(balance)}` : '*Pagado en su totalidad*'] : []),
    '',
    closing,
    ...(context.reminder && stage !== 'pending' ? ['Si ya sabe a qué hora llega o cambió algo, responda a este mensaje.'] : [])
  ].join('\n');
}
