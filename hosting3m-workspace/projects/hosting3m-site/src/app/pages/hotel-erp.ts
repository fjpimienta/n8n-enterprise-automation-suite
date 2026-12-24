import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ContactPrefill } from '../core/contact-prefill';
import { publishJsonLd } from '../core/json-ld';
import { OG_IMAGE } from '../core/seo';
import { SITE } from '../core/site.config';
import { HOTEL_CTA, HOTEL_FAQ, HOTEL_PAGE, HOTEL_SINCE } from '../data/hotel-erp';
import { SYSTEMS_SECTION } from '../data/systems-demo';
import { DemoMock } from '../sections/demo-mock';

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

/** /erp-hotelero: product page for the hotel ERP. No price: visitors request a demo and quote by WhatsApp or the contact form. */
@Component({
  selector: 'app-hotel-erp',
  imports: [RouterLink, DemoMock],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './hotel-erp.html',
})
export class HotelErp {
  private readonly prefill = inject(ContactPrefill);
  readonly copy = HOTEL_PAGE;
  readonly cta = HOTEL_CTA;
  readonly since = HOTEL_SINCE;
  readonly faq = HOTEL_FAQ;
  readonly illustrative = SYSTEMS_SECTION.illustrative;

  constructor() {
    publishJsonLd(buildHotelJsonLd);
  }

  /** The anchor goes to the home contact form; this preselects the hotel ERP service and a message (never over the visitor's own text). */
  requestInfo(): void {
    this.prefill.apply(this.cta.contact.service, this.cta.contact.message);
  }
}
