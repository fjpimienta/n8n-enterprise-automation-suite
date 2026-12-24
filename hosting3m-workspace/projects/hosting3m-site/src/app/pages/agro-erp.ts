import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ContactPrefill } from '../core/contact-prefill';
import { publishJsonLd } from '../core/json-ld';
import { OG_IMAGES } from '../core/seo';
import { SITE } from '../core/site.config';
import { AGRO_CTA, AGRO_FAQ, AGRO_PAGE, AGRO_PANEL_SECTION, AGRO_SINCE } from '../data/agro-erp';
import { SYSTEMS_SECTION } from '../data/systems-demo';
import { DemoMock } from '../sections/demo-mock';
import { AgroPanelMock } from './agro-erp-panel-mock';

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

/** /agro-erp: product page for the cattle and oil-palm ERP. No price: visitors request a quote by WhatsApp or the contact form. */
@Component({
  selector: 'app-agro-erp',
  imports: [RouterLink, DemoMock, AgroPanelMock],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './agro-erp.html',
})
export class AgroErp {
  private readonly prefill = inject(ContactPrefill);
  readonly copy = AGRO_PAGE;
  readonly cta = AGRO_CTA;
  readonly since = AGRO_SINCE;
  readonly faq = AGRO_FAQ;
  readonly panel = AGRO_PANEL_SECTION;
  readonly illustrative = SYSTEMS_SECTION.illustrative;

  constructor() {
    publishJsonLd(buildAgroJsonLd);
  }

  /** The anchor goes to the home contact form; this preselects the Agro ERP service and a message (never over the visitor's own text). */
  requestInfo(): void {
    this.prefill.apply(this.cta.contact.service, this.cta.contact.message);
  }
}
