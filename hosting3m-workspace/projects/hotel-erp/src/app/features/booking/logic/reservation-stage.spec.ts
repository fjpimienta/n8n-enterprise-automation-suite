import { reservationStage, statusForPayment } from './reservation-stage';

const row = (status: string, total: unknown, paid: unknown, o: object = {}) => ({ status, total_amount: total, amount_paid: paid, ...o });

describe('reservation stage', () => {
  it('is confirmed only when paid in full', () => {
    expect(reservationStage(row('pending', '1000', '0'))).toBe('pending');
    expect(reservationStage(row('pending', '1000', '100'))).toBe('prereservation');
    expect(reservationStage(row('confirmed', '1000', '1000'))).toBe('confirmed');
  });

  it('shows bookings confirmed before the rule by what they paid', () => {
    expect(reservationStage(row('confirmed', '1000', '300'))).toBe('prereservation');
    expect(reservationStage(row('confirmed', '1000', '0'))).toBe('pending');
    expect(reservationStage(row('confirmed', '1000', '0', { payment_status: 'paid' }))).toBe('confirmed');
  });

  it('a courtesy keeps its stored status; an in-house stay is never a pre-reservation', () => {
    expect(reservationStage(row('confirmed', '0', '0'))).toBe('confirmed');
    expect(reservationStage(row('pending', null, null))).toBe('pending');
    expect(reservationStage(row('checked_in', '1000', '100'))).toBe('checked_in');
    expect(reservationStage(row('cancelled', '1000', '100'))).toBe('other');
  });

  it('stores confirmed on full payment, pending otherwise, and leaves other statuses alone', () => {
    expect(statusForPayment('pending', '0.30', 0.1 + 0.2)).toBe('confirmed');
    expect(statusForPayment('pending', 1000, 999.99)).toBe('pending');
    expect(statusForPayment('confirmed', 1500, 1000)).toBe('pending');
    expect(statusForPayment('confirmed', 0, 0)).toBe('confirmed');
    expect(statusForPayment('checked_in', 1000, 0)).toBe('checked_in');
  });
});
