import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { OG_IMAGE, SeoService, buildJsonLd } from './seo';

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
