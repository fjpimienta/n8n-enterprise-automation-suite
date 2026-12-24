import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import { Router, provideRouter } from '@angular/router';
import { AGRO_FAQ } from '../data/agro-erp';
import { HOTEL_FAQ } from '../data/hotel-erp';
import { JORNADA_FAQ } from '../data/jornada';
import { ARTICLES } from '../data/articles';
import { buildAgroJsonLd } from '../pages/agro-erp';
import { buildArticleJsonLd } from '../pages/article-jornada-2027';
import { Home, buildJsonLd } from '../pages/home';
import { buildHotelJsonLd } from '../pages/hotel-erp';
import { Jornada, buildJornadaJsonLd } from '../pages/jornada';
import { OG_IMAGE, OG_IMAGES, SeoService } from './seo';

@Component({ template: '' })
class Blank {}

const ogTitle = () => document.head.querySelector('meta[property="og:title"]')?.getAttribute('content');

describe('buildJsonLd', () => {
  const graph = (buildJsonLd()['@graph'] as Record<string, unknown>[]);

  it('describes one LocalBusiness in Mérida plus its services', () => {
    const business = graph.find((n) => n['@type'] === 'LocalBusiness')!;
    expect((business['address'] as Record<string, string>)['addressLocality']).toBe('Mérida');
    expect(business['address']).toEqual({
      '@type': 'PostalAddress',
      streetAddress: 'Calle 12D #895, Fracc. Solana',
      addressLocality: 'Mérida',
      addressRegion: 'Yucatán',
      addressCountry: 'MX',
    });
    expect(business['openingHours']).toEqual(['Mo-Fr 09:00-17:00', 'Sa 09:00-14:00']);
    expect(graph.filter((n) => n['@type'] === 'Service').length).toBeGreaterThan(0);
  });

  it('lists the public company pages in sameAs, never the personal profiles or admin URLs', () => {
    const business = graph.find((n) => n['@type'] === 'LocalBusiness')!;
    expect(business['sameAs']).toEqual([
      'https://www.linkedin.com/company/90332415/',
      'https://www.facebook.com/profile.php?id=100064033183018',
      'https://github.com/fjpimienta/n8n-enterprise-automation-suite',
    ]);
    expect(JSON.stringify(business['sameAs'])).not.toMatch(/admin|\/in\/fjpimienta|facebook\.com\/fjpimienta/);
  });

  it('publishes only business contact data, never the personal email', () => {
    expect(JSON.stringify(graph)).not.toContain('gmail.com');
  });
});

describe('social image', () => {
  it('is an absolute 1200x630 JPG with Spanish alt text, shared by og:image and the JSON-LD image', () => {
    expect(OG_IMAGE.url).toBe('https://hosting3m.com/images/og-image.jpg');
    expect([OG_IMAGE.width, OG_IMAGE.height]).toEqual([1200, 630]);
    expect(OG_IMAGE.alt.length).toBeGreaterThan(20);
    const graph = buildJsonLd()['@graph'] as Record<string, unknown>[];
    expect(graph.find((n) => n['@type'] === 'LocalBusiness')!['image']).toBe(OG_IMAGE.url);
    expect(JSON.stringify(buildJsonLd())).not.toContain('TODO_');
  });
});

describe('og:title', () => {
  it('matches the title of the page being shown, not the previous one', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', pathMatch: 'full', component: Blank, title: 'Inicio | Hosting3M' },
          { path: 'portfolio', component: Blank, title: 'Portafolio | Hosting3M' },
        ]),
      ],
    });
    TestBed.inject(SeoService).init();
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    expect(ogTitle()).toBe('Inicio | Hosting3M');
    await router.navigateByUrl('/portfolio');
    expect(ogTitle()).toBe('Portafolio | Hosting3M');
    expect(document.title).toBe('Portafolio | Hosting3M');
  });
});

describe('Jornada structured data and share image', () => {
  it('describes the software and its FAQ with no price, rating or client data', () => {
    const graph = buildJornadaJsonLd()['@graph'] as Record<string, unknown>[];
    const app = graph.find((n) => n['@type'] === 'SoftwareApplication')!;
    expect(app['name']).toBe('Jornada');
    expect(app['url']).toBe('https://hosting3m.com/jornada');
    expect(app).not.toHaveProperty('offers');
    expect(app).not.toHaveProperty('aggregateRating');
    const faq = graph.find((n) => n['@type'] === 'FAQPage')!;
    const questions = faq['mainEntity'] as { name: string; acceptedAnswer: { text: string } }[];
    expect(questions.map((q) => q.name)).toEqual(JORNADA_FAQ.map((f) => f.q));
    expect(questions.map((q) => q.acceptedAnswer.text)).toEqual(JORNADA_FAQ.map((f) => f.a));
    expect(JSON.stringify(graph)).not.toMatch(/\$\s?\d|\bMXN\b|\bIVA\b|TODO_|gmail/);
  });

  it('uses the Jornada image and graph on /jornada and goes back to the defaults elsewhere', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', pathMatch: 'full', component: Home, title: 'Inicio' },
          { path: 'jornada', component: Jornada, title: 'Jornada', data: { ogImage: 'jornada' } },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    TestBed.inject(SeoService).init();
    const harness = await RouterTestingHarness.create();
    const ogImage = () => document.head.querySelector('meta[property="og:image"]')?.getAttribute('content');
    const ld = () => JSON.parse(document.head.querySelector('script#jsonld-site')!.textContent!);
    await harness.navigateByUrl('/jornada');
    expect(ogImage()).toBe(OG_IMAGES['jornada'].url);
    expect(ld()['@graph'].map((n: Record<string, unknown>) => n['@type'])).toEqual(['SoftwareApplication', 'FAQPage']);
    await harness.navigateByUrl('/');
    expect(document.head.querySelectorAll('script#jsonld-site')).toHaveLength(1);
    expect(ogImage()).toBe(OG_IMAGE.url);
    expect(ld()['@graph'][0]['@type']).toBe('LocalBusiness');
  });
});

describe('Article JSON-LD', () => {
  it('describes the article with its dates, the business as author and publisher, and the Jornada image', () => {
    const meta = ARTICLES['registro-electronico-de-jornada-laboral-2027'];
    const ld = buildArticleJsonLd(meta);
    expect(ld['@type']).toBe('Article');
    expect(ld['headline']).toBe(meta.title);
    expect(ld['url']).toBe('https://hosting3m.com/registro-electronico-de-jornada-laboral-2027');
    expect([ld['datePublished'], ld['dateModified']]).toEqual(['2026-12-16', '2026-12-18']);
    expect(ld['image']).toBe(OG_IMAGES['jornada'].url);
    expect((ld['author'] as Record<string, string>)['@id']).toBe('https://hosting3m.com/#business');
  });
});

describe('Agro ERP structured data', () => {
  it('describes the software and its FAQ with no price, rating or client data, and uses its own share image', () => {
    const graph = buildAgroJsonLd()['@graph'] as Record<string, unknown>[];
    const app = graph.find((n) => n['@type'] === 'SoftwareApplication')!;
    expect(app['name']).toBe('Agro ERP');
    expect(app['url']).toBe('https://hosting3m.com/agro-erp');
    expect(app['image']).toBe(OG_IMAGES['agro'].url);
    expect(OG_IMAGES['agro'].url).toBe('https://hosting3m.com/images/og-agro.jpg');
    expect(app).not.toHaveProperty('offers');
    expect(app).not.toHaveProperty('aggregateRating');
    const faq = graph.find((n) => n['@type'] === 'FAQPage')!;
    const questions = faq['mainEntity'] as { name: string; acceptedAnswer: { text: string } }[];
    expect(questions.map((q) => q.name)).toEqual(AGRO_FAQ.map((f) => f.q));
    expect(questions.map((q) => q.acceptedAnswer.text)).toEqual(AGRO_FAQ.map((f) => f.a));
    expect(JSON.stringify(graph)).not.toMatch(/\$\s?\d|\bMXN\b|\bIVA\b|TODO_|gmail/);
  });
});

describe('Hotel ERP structured data', () => {
  it('describes the software and its FAQ with no price, rating or client data, and uses the default share image', () => {
    const graph = buildHotelJsonLd()['@graph'] as Record<string, unknown>[];
    const app = graph.find((n) => n['@type'] === 'SoftwareApplication')!;
    expect(app['name']).toBe('ERP hotelero');
    expect(app['url']).toBe('https://hosting3m.com/erp-hotelero');
    expect(app['image']).toBe(OG_IMAGE.url);
    expect(app).not.toHaveProperty('offers');
    expect(app).not.toHaveProperty('aggregateRating');
    const faq = graph.find((n) => n['@type'] === 'FAQPage')!;
    const questions = faq['mainEntity'] as { name: string; acceptedAnswer: { text: string } }[];
    expect(questions.map((q) => q.name)).toEqual(HOTEL_FAQ.map((f) => f.q));
    expect(questions.map((q) => q.acceptedAnswer.text)).toEqual(HOTEL_FAQ.map((f) => f.a));
    expect(JSON.stringify(graph)).not.toMatch(/\$\s?\d|\bMXN\b|TODO_|gmail|San Jos/);
  });
});
