import { describe, expect, it } from 'vitest';
import { formatNextReservation } from './next-reservation';

const TODAY = '2026-12-12';

describe('formatNextReservation', () => {
  it('formats date first, without the year, in the current year', () => {
    const l = formatNextReservation('2026-12-18T00:00:00.000Z', 'Ana Pérez', TODAY)!;
    expect(l.date).toBe('18 dic');
    expect(l.guest).toBe('Ana Pérez');
    expect(l.title).toBe('Próxima reserva: 18 dic · Ana Pérez');
    expect(l.ariaLabel).toBe('próxima reserva de Ana Pérez, 18 dic');
  });
  it('adds the year when it is not the current one', () => {
    expect(formatNextReservation('2027-01-03', 'Luis', TODAY)!.date).toBe('3 ene 2027');
    expect(formatNextReservation('2025-03-09 00:00:00', 'Luis', TODAY)!.date).toBe('9 mar 2025');
  });
  it('handles the end of the month and the year without a day shift', () => {
    expect(formatNextReservation('2026-12-31T00:00:00.000Z', '', TODAY)!.date).toBe('31 dic');
    expect(formatNextReservation('2026-02-28', '', '2026-02-01')!.date).toBe('28 feb');
    expect(formatNextReservation('2028-02-29', '', TODAY)!.date).toBe('29 feb 2028');
  });
  it('reads the day from the text, so the local zone cannot move it', () => {
    expect(formatNextReservation('2026-12-01T00:00:00.000Z', 'A', TODAY)!.date).toBe('1 dic');
  });
  it('works without a name: only the date', () => {
    for (const g of ['', '   ', '—', null, undefined, 5]) {
      const l = formatNextReservation('2026-12-18', g, TODAY)!;
      expect(l.guest).toBe('');
      expect(l.title).toBe('Próxima reserva: 18 dic');
      expect(l.ariaLabel).toBe('próxima reserva 18 dic');
    }
  });
  it('keeps a very long name whole (the UI truncates it, never the date)', () => {
    const long = 'María de los Ángeles Fernández-Villalobos y Rodríguez de la Cruz Montes de Oca';
    const l = formatNextReservation('2026-12-18', long, TODAY)!;
    expect(l.guest).toBe(long);
    expect(l.title.endsWith(long)).toBe(true);
    expect(l.date).toBe('18 dic');
  });
  it('trims and collapses spaces in the name', () => {
    expect(formatNextReservation('2026-12-18', '  Ana   Pérez ', TODAY)!.guest).toBe('Ana Pérez');
  });
  it('returns null when there is no next reservation date', () => {
    for (const d of [null, undefined, '', 'pronto', 20261218]) expect(formatNextReservation(d, 'Ana', TODAY)).toBeNull();
  });
});
