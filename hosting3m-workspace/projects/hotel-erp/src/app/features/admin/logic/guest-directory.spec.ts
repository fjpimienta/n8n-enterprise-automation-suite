import { describe, expect, it } from 'vitest';
import { Guest } from '@core/models/hotel.types';
import {
  buildDirectory, findDuplicates, groupGuests, inView, matchesGuest, missingGuestData, planMerge, safeToMerge, sortGuests, suggestGuests
} from './guest-directory';

const TODAY = '2026-12-26';
const g = (id: number, full_name: string, extra: Partial<Guest> = {}): Guest =>
  ({ id, full_name, id_company: 1, email: `no-email-${id}@hosting3m.com`, doc_id: `INT-${id}`, country: '', vip_status: false, requires_invoice: false, is_active: true, created_at: '', ...extra });
const b = (id: number, guest_id: number, status: string, check_in: string, check_out: string, extra = {}) =>
  ({ id, guest_id, room_id: 1, status, check_in: `${check_in}T00:00:00.000Z`, check_out: `${check_out}T00:00:00.000Z`, total_amount: '1000.00', amount_paid: '1000.00', payment_status: 'paid', ...extra });
const dir = (guests: Guest[], bookings: any[] = []) => buildDirectory(guests, bookings, TODAY);
const ids = (cards: readonly { id: number }[]) => cards.map(c => c.id);

describe('buildDirectory', () => {
  it('adds up stays, nights, money, the current stay and the next reservation', () => {
    const [c] = dir([g(1, '  Ismael   Prueba ')], [
      b(1, 1, 'checked_out', '2026-10-01', '2026-10-03'),
      b(2, 1, 'checked_in', '2026-12-25', '2026-12-27', { amount_paid: '400.00', payment_status: 'partial' }),
      b(3, 1, 'confirmed', '2027-02-01', '2027-02-02'), b(4, 1, 'pending', '2027-01-10', '2027-01-11', { amount_paid: '0', payment_status: 'pending' }),
      b(5, 1, 'cancelled', '2026-11-01', '2026-11-09'), b(6, 99, 'checked_out', '2026-11-01', '2026-11-09')
    ]);
    expect(c).toMatchObject({ name: 'Ismael Prueba', email: '', doc: '', stays: 2, nights: 4, paid: 2400, balance: 600, lastDay: '2026-12-25' });
    expect([c.current.id, c.next.id]).toEqual([2, 4]);
    expect(ids(c.bookings)).toEqual([3, 4, 2, 5, 1]);
  });

  it('hides a merged record only while it has no bookings', () => {
    const merged = g(2, 'Ana Prueba', { notes: '[Unificado con #1 el 2026-12-26] Reservas movidas: 3.' });
    expect(dir([merged])).toEqual([]);
    expect(ids(dir([merged], [b(3, 2, 'confirmed', '2027-01-01', '2027-01-02')]))).toEqual([2]);
  });
});

describe('search, views and order', () => {
  const cards = dir([
    g(1, 'José Núñez', { phone: '993 123 4567', city: 'Cárdenas' }), g(2, 'Descanso'), g(3, 'Ana Prueba', { vip_status: true, email: 'ana@example.test' })
  ], [b(1, 1, 'checked_out', '2026-11-01', '2026-11-02'), b(2, 2, 'checked_out', '2026-12-20', '2026-12-20'), b(3, 3, 'checked_in', '2026-12-26', '2026-12-27')]);

  it('searches without accents, by phone digits, city and e-mail', () => {
    const find = (t: string) => ids(cards.filter(c => matchesGuest(c, t)));
    expect([find('nunez jose'), find('9931234'), find('cardenas'), find('ana@ex'), find('zzz')]).toEqual([[1], [1], [1], [3], []]);
  });

  it('keeps the nameless hourly rentals apart from people', () => {
    expect(ids(cards.filter(c => inView(c, 'all')))).toEqual([1, 3]);
    expect(ids(cards.filter(c => inView(c, 'hourly')))).toEqual([2]);
    expect(ids(cards.filter(c => inView(c, 'in_house')))).toEqual([3]);
    expect(ids(cards.filter(c => inView(c, 'vip')))).toEqual([3]);
    expect(ids(cards.filter(c => inView(c, 'no_contact')))).toEqual([]);
  });

  it('sorts and groups', () => {
    const people = cards.filter(c => !c.generic);
    expect(ids(sortGuests(people, 'recent'))).toEqual([3, 1]);
    expect(groupGuests(people, 'visit', TODAY).map(x => x.label)).toEqual(['Hospedados ahora', 'De 1 a 3 meses']);
    expect(groupGuests(people, 'city', TODAY).map(x => x.label)).toEqual(['Cárdenas', 'Sin ciudad']);
    expect(groupGuests(people, 'initial', TODAY).map(x => x.label)).toEqual(['A', 'J']);
  });

  it('suggests registered people by the start of each word or by phone, never the hourly rentals', () => {
    expect(ids(suggestGuests(cards, 'jos nu'))).toEqual([1]);
    expect(ids(suggestGuests(cards, '', '+52 993 123 4567'))).toEqual([1]);
    expect(suggestGuests(cards, 'jo')).toEqual([]);
    expect(suggestGuests(cards, 'Descanso')).toEqual([]);
  });
});

describe('duplicates', () => {
  it('groups by full name, phone or e-mail and proposes the record with more stays', () => {
    const cards = dir([
      g(1, 'Abel Rolando Prueba'), g(2, 'abel  rolando prueba'), g(3, 'A. Prueba', { phone: '9931234567' }), g(4, 'Otro Nombre', { phone: '+52 993 123 4567' }),
      g(5, 'Juan'), g(6, 'Juan'), g(7, 'Descanso'), g(8, 'Descanso'), g(9, 'Uno Solo', { phone: '0000000000' }), g(10, 'Dos Solo', { phone: '0000000000' })
    ], [b(1, 2, 'checked_out', '2026-11-01', '2026-11-02')]);
    const groups = findDuplicates(cards);
    expect(groups.map(x => [x.reason, ids(x.cards)])).toEqual([['Mismo teléfono', [3, 4]], ['Mismo nombre', [2, 1]]]);
  });

  it('groups names that differ by one letter, but not Mario/María, Daniel/Daniela or short words', () => {
    const groups = findDuplicates(dir([
      g(1, 'Alejandro Prueba Demo'), g(2, 'Alejandro Pruebe Demo'), g(3, 'Alejandro Prueba Demo'), g(4, 'Laura Gonzalez'), g(5, 'Laura Gonzales'),
      g(6, 'Mario Ejemplo'), g(7, 'María Ejemplo'), g(8, 'Daniel Ejemplo'), g(9, 'Daniela Ejemplo'), g(10, 'Luis Ejemplo'), g(11, 'Luisa Ejemplo'), g(12, 'Ana Ruiz'), g(13, 'Ana Ruis')
    ]));
    expect(groups.map(x => [x.reason, ids(x.cards)])).toEqual([['Mismo nombre · Nombre casi igual', [1, 2, 3]], ['Nombre casi igual', [4, 5]]]);
  });

  it('marks beforehand only the same full name without contradictory data', () => {
    const phone = (n: number) => ({ phone: `000000001${n}` });
    const safe = (keep: number, ...list: Guest[]) => [...safeToMerge(dir(list), keep)];
    // 3 brings a phone, so 4 (another phone) contradicts it; 5 only has a similar name.
    expect(safe(1, g(1, 'Ana Prueba Demo'), g(2, 'ana prueba demó'), g(3, 'Ana Prueba Demo', phone(1)), g(4, 'Ana Prueba Demo', phone(2)), g(5, 'Ana Pruebe Demo'))).toEqual([2, 3]);
    // Two words are common among different people: only with the same phone, e-mail or document.
    expect(safe(1, g(1, 'Ana Prueba', phone(1)), g(2, 'Ana Prueba'), g(3, 'Ana Prueba', phone(1)), g(4, 'Otra Prueba', phone(1)))).toEqual([3]);
  });

  it('completes only what is missing and never takes placeholders', () => {
    expect(missingGuestData(g(1, 'X', { phone: '1', city: '' }), { phone: '2', city: ' Cárdenas ', email: 'no-email-9@hosting3m.com', doc_id: 'INE1' }))
      .toEqual({ city: 'Cárdenas', doc_id: 'INE1' });
  });

  it('plans a merge that can be traced and releases the unique data first', () => {
    const plan = planMerge(g(1, 'Ana', { notes: 'Planta baja' }), g(2, 'Ana', { email: 'ana@example.test', phone: '99', notes: 'Alergia', vip_status: true }), [7, 8], TODAY);
    expect(plan.keep).toEqual({ phone: '99', email: 'ana@example.test', vip_status: true, notes: 'Planta baja\nAlergia' });
    expect(plan.releases).toEqual(['email']);
    expect(plan.note).toBe('Alergia\n[Unificado con #1 el 2026-12-26] Reservas movidas: 7, 8. Correo: ana@example.test.');
  });
});
