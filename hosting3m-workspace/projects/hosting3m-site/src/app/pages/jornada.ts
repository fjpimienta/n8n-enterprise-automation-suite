import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ContactPrefill } from '../core/contact-prefill';
import { publishJsonLd } from '../core/json-ld';
import { OG_IMAGES } from '../core/seo';
import { SITE } from '../core/site.config';
import { JORNADA_CTA, JORNADA_FAQ, JORNADA_PAGE, JORNADA_PANEL_SECTION, JORNADA_SINCE } from '../data/jornada';
import { SYSTEMS_SECTION } from '../data/systems-demo';
import { DemoMock } from '../sections/demo-mock';
import { JornadaCalendar } from '../sections/jornada-calendar';
import { JornadaPanelMock } from './jornada-panel-mock';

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

/** /jornada: product page for the electronic work-hours register. No price: visitors request it by WhatsApp or the contact form. */
@Component({
  selector: 'app-jornada',
  imports: [RouterLink, DemoMock, JornadaCalendar, JornadaPanelMock],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './jornada.html',
})
export class Jornada {
  private readonly prefill = inject(ContactPrefill);
  readonly copy = JORNADA_PAGE;
  readonly cta = JORNADA_CTA;
  readonly since = JORNADA_SINCE;
  readonly faq = JORNADA_FAQ;
  readonly panel = JORNADA_PANEL_SECTION;
  readonly illustrative = SYSTEMS_SECTION.illustrative;

  constructor() {
    publishJsonLd(buildJornadaJsonLd);
  }

  /** The anchor goes to the home contact form; this preselects the Jornada service and a message (never over the visitor's own text). */
  requestInfo(): void {
    this.prefill.apply(this.cta.contact.service, this.cta.contact.message);
  }
}
