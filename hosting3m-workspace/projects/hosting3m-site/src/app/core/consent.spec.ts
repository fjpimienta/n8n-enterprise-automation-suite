import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConsentService } from './consent';
import { CookieBanner } from '../sections/cookie-banner';
import { Footer } from '../layout/footer';
import { SITE } from './site.config';

type W = Window & { dataLayer?: unknown[]; gtag?: unknown; [k: string]: unknown };
const KEY = 'h3m_cookie_consent_v1';
const win = () => window as unknown as W;
const gaScripts = () => document.head.querySelectorAll('script[src*="googletagmanager.com"]');
const consentCalls = () => (win().dataLayer ?? []).map((e) => Array.from(e as ArrayLike<unknown>)).filter((a) => a[0] === 'consent');

function setup() {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  return TestBed.inject(ConsentService);
}

beforeEach(() => {
  localStorage.clear();
  delete win().dataLayer;
  delete win().gtag;
  gaScripts().forEach((s) => s.remove());
});
afterEach(() => vi.restoreAllMocks());

describe('ConsentService', () => {
  it('defaults to denied (Consent Mode v2), shows the banner and loads nothing', () => {
    const consent = setup();
    consent.init();
    expect(consent.choice()).toBeNull();
    expect(consent.bannerOpen()).toBe(true);
    expect(consentCalls()[0]).toEqual(['consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }]);
    expect(gaScripts()).toHaveLength(0);
  });

  it('accept loads analytics and grants only analytics_storage', () => {
    const consent = setup();
    consent.init();
    consent.accept();
    expect(gaScripts()).toHaveLength(1);
    expect((gaScripts()[0] as HTMLScriptElement).src).toContain(SITE.ga4Id);
    expect(consentCalls()[1]).toEqual(['consent', 'update', { analytics_storage: 'granted' }]);
    expect(consent.bannerOpen()).toBe(false);
    consent.accept();
    expect(gaScripts()).toHaveLength(1); // never loaded twice
  });

  it('reject never loads analytics', () => {
    const consent = setup();
    consent.init();
    consent.reject();
    expect(gaScripts()).toHaveLength(0);
    expect(consent.choice()).toBe('denied');
    expect(consentCalls().some((c) => (c[2] as Record<string, string>)['analytics_storage'] === 'granted')).toBe(false);
  });

  it('persists the choice and applies it on the next visit', () => {
    setup().init();
    TestBed.inject(ConsentService).accept();
    expect(localStorage.getItem(KEY)).toBe('granted');

    TestBed.resetTestingModule();
    delete win().gtag;
    delete win().dataLayer;
    gaScripts().forEach((s) => s.remove());
    const next = setup();
    next.init();
    expect(next.choice()).toBe('granted');
    expect(next.bannerOpen()).toBe(false);
    expect(gaScripts()).toHaveLength(1);
  });

  it('regression: clean storage and cookies => banner visible, no GA request, no _ga cookie, key not written', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const consent = setup();
    expect(localStorage.getItem(KEY)).toBeNull();
    consent.init();
    expect(consent.bannerOpen()).toBe(true);
    expect(consent.choice()).toBeNull();
    expect(gaScripts()).toHaveLength(0);
    expect(document.cookie).not.toMatch(/(^|;\s*)_ga/);
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEY)).toBeNull();
    // Every consent call before a click is a denial.
    expect(consentCalls().every((c) => c[1] === 'default')).toBe(true);
  });

  it('regression: reopening the banner, navigating or a second init never grants consent by itself', () => {
    const consent = setup();
    consent.init();
    consent.reopen();
    consent.init();
    expect(consent.choice()).toBeNull();
    expect(gaScripts()).toHaveLength(0);
    expect(consentCalls().some((c) => (c[2] as Record<string, string>)['analytics_storage'] === 'granted')).toBe(false);
  });

  it('keeps the choice in memory when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const consent = setup();
    consent.init();
    expect(() => consent.reject()).not.toThrow();
    expect(consent.choice()).toBe('denied');
    expect(gaScripts()).toHaveLength(0);
  });
});

@Component({ imports: [CookieBanner, Footer], template: '<app-cookie-banner /><app-footer />' })
class Host {}

describe('cookie banner and footer link', () => {
  it('shows two equal buttons and a privacy link, and the footer link reopens it after a choice', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const consent = TestBed.inject(ConsentService);
    consent.init();
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('section[aria-label="Preferencias de cookies"] button'));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Rechazar', 'Aceptar']);
    expect(buttons[0].className).toBe(buttons[1].className);
    expect(el.querySelector('section[aria-label="Preferencias de cookies"] a[href="/politica-de-cookies"]')).not.toBeNull();

    buttons[0].click();
    fixture.detectChanges();
    expect(el.querySelector('section[aria-label="Preferencias de cookies"]')).toBeNull();

    const link = Array.from(el.querySelectorAll<HTMLButtonElement>('footer button')).find((b) => b.textContent?.includes('Preferencias de cookies'))!;
    link.click();
    fixture.detectChanges();
    const banner = el.querySelector<HTMLElement>('section[aria-label="Preferencias de cookies"]');
    expect(banner).not.toBeNull();
    await new Promise((r) => setTimeout(r));
    expect(document.activeElement).toBe(banner);
  });
});

describe('revoking consent removes the GA cookies', () => {
  const expire = (name: string) => (document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`);
  const clean = () => ['_ga', '_ga_MVJRDZ7TD8', '_ga_OTHER', 'keepme'].forEach(expire);
  beforeEach(() => { vi.useFakeTimers(); clean(); });
  afterEach(() => { vi.useRealTimers(); clean(); });

  it('deletes _ga and _ga_* but not other cookies or localStorage keys', () => {
    localStorage.setItem('other_key', '1');
    const consent = setup();
    consent.init();
    consent.accept();
    document.cookie = '_ga=GA1.1.1; path=/';
    document.cookie = '_ga_MVJRDZ7TD8=GS2.1.x; path=/';
    document.cookie = 'keepme=1; path=/';
    consent.reject();
    expect(document.cookie).not.toMatch(/(^|;\s*)_ga/);
    expect(document.cookie).toContain('keepme=1');
    expect(localStorage.getItem('other_key')).toBe('1');
    expect(localStorage.getItem(KEY)).toBe('denied');
  });

  it('removes a cookie that Analytics rewrites right after the update (second pass on the next tick)', () => {
    const consent = setup();
    consent.init();
    consent.accept();
    document.cookie = '_ga_MVJRDZ7TD8=GS2.1.x; path=/';
    consent.reject();
    document.cookie = '_ga_MVJRDZ7TD8=late; path=/'; // late rewrite
    document.cookie = '_ga=late; path=/';
    expect(document.cookie).toMatch(/_ga_MVJRDZ7TD8=late/);
    vi.runAllTimers();
    expect(document.cookie).not.toMatch(/(^|;\s*)_ga/);
  });

  it('runs nothing before a choice: init and accept leave existing cookies alone', () => {
    document.cookie = '_ga=GA1.1.1; path=/';
    const consent = setup();
    consent.init();
    vi.runAllTimers();
    expect(document.cookie).toContain('_ga=GA1.1.1');
    consent.accept();
    vi.runAllTimers();
    expect(document.cookie).toContain('_ga=GA1.1.1');
    expect(consent.choice()).toBe('granted');
  });

  describe('conversion events', () => {
    const events = (name: string) =>
      (win().dataLayer ?? []).map((e) => Array.from(e as ArrayLike<unknown>)).filter((a) => a[0] === 'event' && a[1] === name);
    const clickWhatsapp = (testid: string) => {
      const a = document.createElement('a');
      a.href = 'https://wa.me/5219993902625?text=hola';
      a.setAttribute('data-testid', testid);
      a.addEventListener('click', (e) => e.preventDefault());
      document.body.appendChild(a);
      a.click();
      a.remove();
    };

    it('sends nothing before the visitor accepts analytics', () => {
      const consent = setup();
      consent.init();
      consent.track('generate_lead', { form: 'contacto' });
      clickWhatsapp('jornada-price');
      expect(events('generate_lead')).toHaveLength(0);
      expect(events('whatsapp_click')).toHaveLength(0);
    });

    it('after accepting, counts WhatsApp clicks once per click with the button id, and custom events', () => {
      const consent = setup();
      consent.init();
      consent.init(); // a second init must not double-count
      consent.accept();
      clickWhatsapp('jornada-price');
      expect(events('whatsapp_click')).toHaveLength(1);
      expect(events('whatsapp_click')[0][2]).toEqual(expect.objectContaining({ link_id: 'jornada-price' }));
      consent.track('generate_lead', { form: 'contacto', service: 'Jornada (solicitud de información)' });
      expect(events('generate_lead')[0][2]).toEqual(expect.objectContaining({ form: 'contacto', service: 'Jornada (solicitud de información)' }));
    });
  });
});
