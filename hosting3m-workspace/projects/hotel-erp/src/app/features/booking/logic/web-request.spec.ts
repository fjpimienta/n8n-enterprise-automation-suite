import { isWebRequest, keepWebNote, webRequestInfo, webRequestSummary } from './web-request';

const row = (over: object = {}) => ({ id: 1, status: 'pending', total_amount: '900', amount_paid: '0', notes: 'Web Lead: 2', check_in: '2026-12-28', check_out: '2026-12-30', ...over });

describe('requests of the public site', () => {
  it('reads what the site wrote and ignores other bookings', () => {
    expect(webRequestInfo(row())).toEqual({ guests: 2, name: '', phone: '' });
    expect(webRequestInfo(row({ notes: 'Web Lead:  | Nombre en la web: Ana Ruiz | Teléfono en la web: 000 000 0001 | Llega tarde' })))
      .toEqual({ guests: null, name: 'Ana Ruiz', phone: '000 000 0001' });
    for (const notes of [null, undefined, '', 'Cotización (Bloqueo Temporal)', 'Dijo Web Lead: 2']) expect(webRequestInfo(row({ notes }))).toBeNull();
  });

  it('is waiting only while nothing was paid, confirmed or cancelled', () => {
    expect(isWebRequest(row())).toBe(true);
    expect(isWebRequest(row({ status: 'confirmed', amount_paid: '100' }))).toBe(false);
    expect(isWebRequest(row({ status: 'cancelled' }))).toBe(false);
    expect(isWebRequest(row({ notes: 'Reserva Futura' }))).toBe(false);
  });

  it('counts the open ones and gives the nearest arrival', () => {
    const rows = [row(), row({ id: 2, check_in: '2026-12-27T00:00:00.000Z', check_out: '2026-12-29' }), row({ id: 3, check_in: '2026-12-20', check_out: '2026-12-22' }), row({ id: 4, status: 'cancelled' })];
    expect(webRequestSummary(rows, '2026-12-26')).toEqual({ count: 2, nextArrival: '2026-12-27' });
    expect(webRequestSummary([rows[2], {}], '2026-12-26')).toBeNull();
  });

  it('keeps the mark of the site when the booking is edited, without repeating it', () => {
    expect(keepWebNote('Web Lead: 2', '')).toBe('Web Lead: 2');
    expect(keepWebNote('Web Lead: 2 | Teléfono en la web: 1', 'Llega tarde')).toBe('Web Lead: 2 | Teléfono en la web: 1 | Llega tarde');
    expect(keepWebNote('Web Lead: 2 | Llega tarde', 'Llega temprano')).toBe('Web Lead: 2 | Llega temprano');
    expect(keepWebNote('Reserva Futura', 'Otra')).toBe('Otra');
    expect(keepWebNote(null, undefined)).toBe('');
  });
});
