import { DatePipe, formatDate } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DATE_LOCALE } from './date-locale';

// The same pipe expressions the reservations table and the room card use, with a fictional reservation.
@Component({
  selector: 'app-date-host',
  standalone: true,
  imports: [DatePipe],
  template: `<td class="in">{{ checkIn | date:'dd MMM':'UTC':'es-MX' }}</td><td class="out">{{ checkOut | date:'dd MMM':'UTC':'es-MX' }}</td>
    <span class="card">{{ checkIn | date:'dd MMM':undefined:'es-MX' }}</span>`
})
class DateHostComponent {
  checkIn = '2026-12-18T00:00:00.000Z';
  checkOut = '2026-12-20T00:00:00.000Z';
}

describe('es-MX date locale', () => {
  it('uses the es-MX locale id', () => {
    expect(DATE_LOCALE).toBe('es-MX');
  });

  it.each([
    ['2026-12-18T00:00:00.000Z', 'dd MMM', '18 dic'],
    ['2026-12-20T00:00:00.000Z', 'dd MMM', '20 dic'],
    ['2026-01-05T00:00:00.000Z', 'dd MMM', '05 ene'],
    ['2026-04-30T00:00:00.000Z', 'dd MMM', '30 abr'],
    ['2026-08-01T00:00:00.000Z', 'dd MMM', '01 ago']
  ])('formats %s with %s in Spanish (UTC, so the stored day is the shown day)', (value, pattern, expected) => {
    expect(formatDate(value, pattern, DATE_LOCALE, 'UTC')).toBe(expected);
  });

  it('keeps the numeric patterns untouched', () => {
    expect(formatDate('2026-12-18T15:30:00.000Z', 'dd/MM HH:mm', DATE_LOCALE, 'UTC')).toBe('18/12 15:30');
  });

  it('does not change the value: the same instant prints the same day in English', () => {
    expect(formatDate('2026-12-18T00:00:00.000Z', 'dd MMM', 'en-US', 'UTC')).toBe('18 Dec');
  });

  it('renders the table cells in Spanish through the date pipe', () => {
    const fixture = TestBed.createComponent(DateHostComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.in')?.textContent).toBe('18 dic');
    expect(el.querySelector('.out')?.textContent).toBe('20 dic');
    expect(el.querySelector('.card')?.textContent).toMatch(/^\d{2} dic$/);
  });
});
