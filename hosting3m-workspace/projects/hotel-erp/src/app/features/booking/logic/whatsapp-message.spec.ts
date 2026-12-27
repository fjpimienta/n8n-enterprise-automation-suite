import { reservationMessage, whatsappUrl } from './whatsapp-message';

const row = (over: object = {}) => ({
  id: 15, status: 'confirmed', total_amount: '1700.00', amount_paid: '1700.00', payment_status: 'paid',
  check_in: '2026-12-28T00:00:00.000Z', check_out: '2026-12-30T00:00:00.000Z', hotel_guests_data: { full_name: 'Ana Ruiz' }, ...over
});
const text = (over: object = {}) => reservationMessage(row(over), { hotel: 'Hotel Prueba', roomType: 'DOBLE' });

describe('whatsappUrl', () => {
  it('takes Mexican numbers of 10 digits, with or without the country code', () => {
    for (const phone of ['0000000001', '000 000-0001', '+52 000 000 0001', '5210000000001']) expect(whatsappUrl(phone)).toBe('https://wa.me/520000000001');
    for (const phone of ['', null, '12345', '+1 000 000 0001']) expect(whatsappUrl(phone)).toBe('');
  });
  it('encodes the text', () => expect(whatsappUrl('0000000001', 'a & b\nc')).toBe('https://wa.me/520000000001?text=a%20%26%20b%0Ac'));
});

describe('reservationMessage', () => {
  it('confirms only a reservation paid in full', () => {
    const t = text();
    expect(t).toContain('Hola, Ana Ruiz:\nSu reserva en Hotel Prueba está confirmada.');
    expect(t).toContain('*Folio:* 15\n*Habitación:* doble\n*Entrada:* lunes 28 de diciembre de 2026\n*Salida:* miércoles 30 de diciembre de 2026 (2 noches)');
    expect(t).toContain('*Pagado en su totalidad*');
    expect(t).not.toContain('Saldo');
  });

  it('says prerreserva and what is owed after a partial payment, even when it is stored as confirmed', () => {
    const t = text({ amount_paid: '500', payment_status: 'partial' });
    expect(t).toContain('su prerreserva en Hotel Prueba');
    expect(t).toContain('*Abonado:* $500.00\n*Saldo pendiente:* $1,200.00');
    expect(t).not.toContain('está confirmada');
  });

  it('never says a request without payment is confirmed', () => {
    const t = text({ status: 'pending', amount_paid: '0', payment_status: 'pending', notes: 'Web Lead: 2 | Nombre en la web: Eva Sol' });
    expect(t).toContain('Hola, Eva Sol:');
    expect(t).toContain('sobre su solicitud de reserva');
    expect(t).toContain('*Saldo pendiente:* $1,700.00');
    expect(t).not.toContain('está confirmada');
    expect(t).not.toContain('Abonado');
  });

  it('reminds of tomorrow arrival with the stage and what is owed', () => {
    const remind = (over: object = {}) => reservationMessage(row(over), { hotel: 'Hotel Prueba', roomType: 'DOBLE', reminder: true });
    const owes = remind({ amount_paid: '500', payment_status: 'partial' });
    expect(owes).toContain('Le recordamos su prerreserva para mañana, lunes 28 de diciembre de 2026, en Hotel Prueba.');
    expect(owes).toContain('*Saldo pendiente:* $1,200.00');
    expect(owes).toContain('Quedará confirmada al cubrir el saldo pendiente.');
    expect(owes).not.toContain('*Entrada:*');
    expect(remind()).toContain('Le recordamos su reserva para mañana');
    expect(remind()).toContain('*Pagado en su totalidad*');
    expect(remind({ status: 'pending', amount_paid: '0', payment_status: 'pending' })).toContain('su solicitud de reserva para mañana');
    expect(remind({ status: 'cancelled' })).toBe('');
  });

  it('leaves out the amounts without a price, the name when unknown and the nights of a stay by the hour', () => {
    const t = text({ total_amount: null, amount_paid: null, payment_status: 'pending', hotel_guests_data: null, check_out: '2026-12-28T00:00:00.000Z' });
    expect(t.startsWith('Hola:\n')).toBe(true);
    expect(t).not.toMatch(/Total|Saldo|Pagado|noche/);
  });

  it('is empty for stays in house, finished or cancelled, and without dates', () => {
    for (const status of ['checked_in', 'checked_out', 'cancelled']) expect(text({ status })).toBe('');
    expect(text({ check_in: null })).toBe('');
  });
});
