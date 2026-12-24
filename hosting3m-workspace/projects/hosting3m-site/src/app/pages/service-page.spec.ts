import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { SERVICE_PAGES, ServicePageKey } from '../data/service-pages';
import { routes } from '../app.routes';
import { ServicePage, buildServiceJsonLd } from './service-page';

describe('Service pages', () => {
  const render = (key: ServicePageKey) => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: ActivatedRoute, useValue: { data: of({ servicePage: key }) } }] });
    const fixture = TestBed.createComponent(ServicePage);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  for (const key of Object.keys(SERVICE_PAGES) as ServicePageKey[]) {
    it(`renders /${SERVICE_PAGES[key].path} with one h1, a WhatsApp CTA, no price and no inline style`, () => {
      const el = render(key);
      expect(el.querySelectorAll('h1')).toHaveLength(1);
      expect(el.querySelector('h1')?.textContent?.trim()).toBe(SERVICE_PAGES[key].title);
      const wa = el.querySelector<HTMLAnchorElement>('[data-testid="svc-whatsapp"]')!.getAttribute('href')!;
      expect(decodeURIComponent(wa)).toContain(SERVICE_PAGES[key].whatsappText);
      expect(el.textContent).not.toMatch(/\$\s?\d/);
      expect(el.querySelector('[style]')).toBeNull();
      expect(el.querySelector('[data-testid="svc-diagnosis"]')?.getAttribute('href')).toBe('/#diagnostico');
      const ld = document.getElementById('jsonld-site')?.textContent ?? '';
      expect(ld).toContain(`"https://hosting3m.com/${SERVICE_PAGES[key].path}"`);
    });
  }

  it('has a prerendered route with title, description and a service JSON-LD builder for every page', () => {
    for (const page of Object.values(SERVICE_PAGES)) {
      const route = routes.find((r) => r.path === page.path);
      expect(route?.data?.['servicePage']).toBe(page.key);
      expect((route?.data?.['description'] as string).length).toBeLessThanOrEqual(160);
      const ld = buildServiceJsonLd(page.key) as { '@graph': Record<string, unknown>[] };
      expect(ld['@graph'][0]['@type']).toBe('Service');
      expect(ld['@graph'][0]['offers']).toBeUndefined();
      expect((ld['@graph'][1]['mainEntity'] as unknown[]).length).toBe(page.faq.length);
    }
  });
});
