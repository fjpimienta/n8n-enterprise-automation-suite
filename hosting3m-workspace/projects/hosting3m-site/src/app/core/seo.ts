import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, NavigationEnd, Router, TitleStrategy } from '@angular/router';
import { filter } from 'rxjs';
import { BUSINESS } from './business';
import { SITE } from './site.config';
import { CONTACT_SERVICES } from './contact';
import { ARTICLES, ArticleMeta } from '../data/articles';
import { AGRO_FAQ, AGRO_PAGE } from '../data/agro-erp';
import { HOTEL_FAQ, HOTEL_PAGE } from '../data/hotel-erp';
import { JORNADA_FAQ, JORNADA_PAGE } from '../data/jornada';
import { PROFILE } from '../data/profile';
import { CONSULTING_TOPICS } from '../data/profile-consulting';

const JSON_LD_ID = 'jsonld-site';

/** Social preview (1200x630 JPG: crawlers do not all support WebP/AVIF). */
export const OG_IMAGE = {
  url: `${SITE.url}/images/og-image.jpg`,
  width: 1200,
  height: 630,
  alt: 'Logotipo de Hosting3M junto a una persona trabajando con una laptop bajo una nube con íconos de servidores, inteligencia artificial y sitios web',
} as const;

/** Per-route social previews, chosen with the route's `data.ogImage`; any other route uses OG_IMAGE. Same 1200x630 JPG format. */
export const OG_IMAGES: Readonly<Record<string, { readonly url: string; readonly width: number; readonly height: number; readonly alt: string }>> = {
  jornada: {
    url: `${SITE.url}/images/og-jornada.jpg`,
    width: 1200,
    height: 630,
    alt: 'Jornada, de Hosting3M: registro electrónico de jornada laboral. Entrada y salida desde el celular, hora del servidor y ubicación validada, reportes en PDF y CSV',
  },
  agro: {
    url: `${SITE.url}/images/og-agro.jpg`,
    width: 1200,
    height: 630,
    alt: 'Agro ERP, de Hosting3M: ganadería y palma de aceite, al día desde WhatsApp. Registro con texto o audio, arete SINIIGA, palpaciones y padrón de UPP, ventas y bajas con tu aprobación',
  },
};

/** schema.org graph for the home page. Only verified facts (see core/business.ts): no ratings or prices. */
export function buildJsonLd(): Record<string, unknown> {
  const businessId = `${SITE.url}/#business`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'LocalBusiness',
        '@id': businessId,
        name: SITE.name,
        url: `${SITE.url}/`,
        telephone: SITE.phoneTel,
        email: SITE.emails.general,
        address: {
          '@type': 'PostalAddress',
          streetAddress: BUSINESS.address.street,
          addressLocality: BUSINESS.address.locality,
          addressRegion: BUSINESS.address.region,
          addressCountry: BUSINESS.address.country,
        },
        openingHours: [...BUSINESS.openingHours],
        image: OG_IMAGE.url,
        areaServed: { '@type': 'Country', name: 'México' },
        sameAs: [SITE.social.linkedin, SITE.social.facebook, SITE.githubSuiteUrl],
      },
      ...CONTACT_SERVICES.map((name) => ({
        '@type': 'Service',
        name,
        provider: { '@id': businessId },
        areaServed: { '@type': 'Country', name: 'México' },
      })),
    ],
  };
}

/**
 * schema.org Person for /fjpimienta. Built only from what that page shows (data/profile.ts): name, title as written, location,
 * photo, the LinkedIn and Facebook links, the business it works for and the consulting topics. No certifications, employers, clients or personal contact data.
 */
export function buildPersonJsonLd(): Record<string, unknown> {
  const [locality, region] = PROFILE.location.split(',').map((part) => part.trim());
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    '@id': `${SITE.url}/fjpimienta#person`,
    name: PROFILE.name,
    url: `${SITE.url}/fjpimienta`,
    jobTitle: PROFILE.title,
    image: `${SITE.url}${PROFILE.photo.src}`,
    address: { '@type': 'PostalAddress', addressLocality: locality, addressRegion: region },
    worksFor: { '@type': 'Organization', '@id': `${SITE.url}/#business`, name: SITE.name, url: `${SITE.url}/` },
    knowsAbout: [...CONSULTING_TOPICS],
    sameAs: [PROFILE.linkedin.url, PROFILE.facebook.url],
  };
}

/**
 * schema.org graph for /jornada: the product (SoftwareApplication, no offer or rating: the price is quoted on request and there are no reviews)
 * and its FAQ, built from the same data the page renders.
 */
export function buildJornadaJsonLd(): Record<string, unknown> {
  const url = `${SITE.url}/jornada`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        '@id': `${url}#software`,
        name: 'Jornada',
        description: JORNADA_PAGE.lead,
        url,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'es-MX',
        image: OG_IMAGES['jornada'].url,
        featureList: JORNADA_PAGE.features.map((f) => f.title),
        provider: { '@type': 'Organization', '@id': `${SITE.url}/#business`, name: SITE.name, url: `${SITE.url}/` },
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        mainEntity: JORNADA_FAQ.map((item) => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
      },
    ],
  };
}

/**
 * schema.org graph for /erp-hotelero: the product (SoftwareApplication, no offer or rating: the price is quoted on request and there are no
 * reviews) and its FAQ, built from the same data the page renders. Uses the default share image.
 */
export function buildHotelJsonLd(): Record<string, unknown> {
  const url = `${SITE.url}/erp-hotelero`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        '@id': `${url}#software`,
        name: 'ERP hotelero',
        description: HOTEL_PAGE.lead,
        url,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'es-MX',
        image: OG_IMAGE.url,
        featureList: HOTEL_PAGE.features.map((f) => f.title),
        provider: { '@type': 'Organization', '@id': `${SITE.url}/#business`, name: SITE.name, url: `${SITE.url}/` },
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        mainEntity: HOTEL_FAQ.map((item) => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
      },
    ],
  };
}

/**
 * schema.org graph for /agro-erp: the product (SoftwareApplication, no offer or rating: the price is quoted on request and there are no reviews)
 * and its FAQ, built from the same data the page renders.
 */
export function buildAgroJsonLd(): Record<string, unknown> {
  const url = `${SITE.url}/agro-erp`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        '@id': `${url}#software`,
        name: 'Agro ERP',
        description: AGRO_PAGE.lead,
        url,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'es-MX',
        image: OG_IMAGES['agro'].url,
        featureList: [...AGRO_PAGE.livestock, ...AGRO_PAGE.palm].map((f) => f.title),
        provider: { '@type': 'Organization', '@id': `${SITE.url}/#business`, name: SITE.name, url: `${SITE.url}/` },
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        mainEntity: AGRO_FAQ.map((item) => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
      },
    ],
  };
}

/** schema.org Article for one of the own articles (route data `article`), published by the business. */
export function buildArticleJsonLd(article: ArticleMeta): Record<string, unknown> {
  const url = `${SITE.url}/${article.slug}`;
  const business = { '@type': 'Organization', '@id': `${SITE.url}/#business`, name: SITE.name, url: `${SITE.url}/` };
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    '@id': `${url}#article`,
    headline: article.title,
    description: article.description,
    url,
    mainEntityOfPage: url,
    inLanguage: 'es-MX',
    datePublished: article.datePublished,
    dateModified: article.dateModified,
    image: (OG_IMAGES[article.ogImage] ?? OG_IMAGE).url,
    author: business,
    publisher: business,
  };
}

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly titleStrategy = inject(TitleStrategy);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);

  init(): void {
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)).subscribe((e) => {
      const snapshot = this.router.routerState.snapshot;
      const data = this.deepest(snapshot.root).data;
      // The router emits NavigationEnd before its TitleStrategy updates <title>, so read the new route's title from the
      // snapshot; Title.getTitle() would still return the previous page's title (the home title on every prerendered page).
      const title = this.titleStrategy.buildTitle(snapshot) ?? this.title.getTitle();
      const article = ARTICLES[data['article'] as string] as ArticleMeta | undefined;
      this.apply(e.urlAfterRedirects, title, data['description'] as string | undefined, data['jsonLd'] as string | undefined, data['ogImage'] as string | undefined, article);
    });
  }

  private deepest(route: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
    return route.firstChild ? this.deepest(route.firstChild) : route;
  }

  private apply(url: string, title: string, description: string | undefined, jsonLd: string | undefined, ogImage: string | undefined, article?: ArticleMeta): void {
    const image = (ogImage && OG_IMAGES[ogImage]) || OG_IMAGE;
    const path = url.split(/[?#]/)[0];
    const canonical = `${SITE.url}${path === '/' ? '/' : path.replace(/\/$/, '')}`;

    this.setLink('canonical', canonical);
    if (description) this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:title', content: title });
    if (description) this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:url', content: canonical });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.updateTag({ property: 'og:locale', content: 'es_MX' });
    this.meta.updateTag({ property: 'og:site_name', content: SITE.name });
    this.meta.updateTag({ property: 'og:image', content: image.url });
    this.meta.updateTag({ property: 'og:image:width', content: String(image.width) });
    this.meta.updateTag({ property: 'og:image:height', content: String(image.height) });
    this.meta.updateTag({ property: 'og:image:alt', content: image.alt });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary_large_image' });
    this.meta.updateTag({ name: 'twitter:image', content: image.url });
    this.meta.updateTag({ name: 'twitter:image:alt', content: image.alt });
    this.setJsonLd(jsonLd, article);
  }

  private setLink(rel: string, href: string): void {
    let link = this.document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!link) {
      link = this.document.createElement('link');
      link.setAttribute('rel', rel);
      this.document.head.appendChild(link);
    }
    link.setAttribute('href', href);
  }

  private setJsonLd(kind: string | undefined, article?: ArticleMeta): void {
    this.document.getElementById(JSON_LD_ID)?.remove();
    const payload = kind === 'home' ? buildJsonLd() : kind === 'person' ? buildPersonJsonLd() : kind === 'jornada' ? buildJornadaJsonLd() : kind === 'agro' ? buildAgroJsonLd() : kind === 'hotel' ? buildHotelJsonLd() : kind === 'article' && article ? buildArticleJsonLd(article) : null;
    if (!payload) return;
    const script = this.document.createElement('script');
    script.id = JSON_LD_ID;
    script.type = 'application/ld+json';
    // Static, trusted data; "<" is escaped so the payload can never close the script element.
    script.textContent = JSON.stringify(payload).replace(/</g, '\\u003c');
    this.document.head.appendChild(script);
  }
}
