import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { NewsService, formatNewsDate, sanitizeNews } from '../core/news';
import { NewsSection } from './news-section';

describe('NewsSection', () => {
  it('renders live items with a date without throwing (no Angular locale data is registered)', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(NewsService).items.set(
      sanitizeNews([{ title: 'Nota con fecha', url: 'https://example.com/a', source: 'Fuente', published_at: '2026-12-15T10:00:00Z' }]),
    );
    const fixture = TestBed.createComponent(NewsSection);
    expect(() => fixture.detectChanges()).not.toThrow();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Nota con fecha');
    expect(el.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-15T10:00:00.000Z');
    expect(el.querySelector('time')?.textContent).toContain('2026');
  });

  it('formats dates in es-MX and UTC', () => {
    expect(formatNewsDate(new Date('2026-12-31T23:30:00Z'))).toMatch(/31.*dic.*2026/);
  });
});
