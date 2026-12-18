import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Diagnosis } from './diagnosis';

describe('Diagnosis (diagnóstico gratis)', () => {
  const render = () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Diagnosis);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const pick = (label: string) => {
      const button = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="group"] button')).find((b) => b.textContent?.trim() === label);
      if (!button) throw new Error(`no choice "${label}"`);
      button.click();
      fixture.detectChanges();
    };
    const text = (id: string) => el.querySelector(`[data-testid="${id}"]`)?.textContent?.trim();
    return { fixture, el, pick, text };
  };

  it('asks one question at a time and can go back', () => {
    const { el, pick, text, fixture } = render();
    expect(text('diagnosis-progress')).toBe('Pregunta 1 de 5');
    expect(el.querySelector('[data-testid="diagnosis-back"]')).toBeNull();
    pick('Hotel u hospedaje');
    expect(text('diagnosis-progress')).toBe('Pregunta 2 de 5');
    el.querySelector<HTMLButtonElement>('[data-testid="diagnosis-back"]')!.click();
    fixture.detectChanges();
    expect(text('diagnosis-question')).toBe('¿A qué se dedica tu negocio?');
    expect(el.querySelector('[aria-pressed="true"]')?.textContent?.trim()).toBe('Hotel u hospedaje');
  });

  it('recommends a solution and builds a WhatsApp message with the answers, never a price', () => {
    const { el, pick, text } = render();
    ['Hotel u hospedaje', '11 a 50', 'Controlar asistencia y horas del personal', 'Papel o libreta', 'Lo antes posible'].forEach(pick);
    expect(text('diagnosis-title')).toBe('Jornada');
    expect(text('diagnosis-secondary')).toContain('ERP hotelero');
    const href = el.querySelector<HTMLAnchorElement>('[data-testid="diagnosis-whatsapp"]')!.getAttribute('href')!;
    expect(href.startsWith('https://wa.me/5219993902625?text=')).toBe(true);
    const message = decodeURIComponent(href.split('text=')[1]);
    expect(message).toContain('Negocio: Hotel u hospedaje.');
    expect(message).toContain('Me recomendaron: Jornada y ERP hotelero.');
    expect(el.querySelector('[data-testid="diagnosis-result"]')?.textContent).not.toMatch(/\$\s?\d/);
    expect(el.querySelector('[style]')).toBeNull(); // no inline styles (CSP)
  });

  it('starts over', () => {
    const { el, pick, text, fixture } = render();
    ['Otro', '1 a 10', 'Otra cosa', 'Nada todavía', 'Solo estoy explorando'].forEach(pick);
    expect(text('diagnosis-title')).toBe('Platiquemos tu caso');
    el.querySelector<HTMLButtonElement>('[data-testid="diagnosis-restart"]')!.click();
    fixture.detectChanges();
    expect(text('diagnosis-progress')).toBe('Pregunta 1 de 5');
  });
});
