import { ChangeDetectionStrategy, Component } from '@angular/core';
import { BUSINESS } from '../core/business';
import { CONTACT_SERVICES } from '../core/contact';
import { publishJsonLd } from '../core/json-ld';
import { OG_IMAGE } from '../core/seo';
import { SITE } from '../core/site.config';
import { ContactSection } from '../sections/contact-section';
import { Diagnosis } from '../sections/diagnosis';
import { Hero } from '../sections/hero';
import { PlansSection } from '../sections/plans-section';
import { ServicePicker } from '../sections/service-picker';
import { ServicesBento } from '../sections/services-bento';
import { StepsFaq } from '../sections/steps-faq';
import { SystemsDemo } from '../sections/systems-demo';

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
 * Home page, section by section (backgrounds alternate dark/light):
 * 1 hero (dark) · 2 Elige (light) · 2b diagnóstico (continues 2, light) · 3 servicios (dark) · 4 sistemas (light) · 5 Compara (dark) ·
 * 6 Así de simple + FAQ + noticias (light) · 7 Cotiza (dark) · 8 footer (light, in the app shell).
 */
@Component({
  selector: 'app-home',
  imports: [Hero, ServicePicker, Diagnosis, ServicesBento, SystemsDemo, PlansSection, StepsFaq, ContactSection],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home.html',
})
export class Home {
  constructor() {
    publishJsonLd(buildJsonLd);
  }
}
