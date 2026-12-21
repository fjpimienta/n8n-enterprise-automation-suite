import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ContactPrefill } from '../core/contact-prefill';
import { whatsappLink } from '../core/site.config';
import { STEPS_SECTION } from '../data/home-copy';
import { SITE } from '../core/site.config';
import { SERVICE_PAGE_COMMON, SERVICE_PAGES, ServicePageKey } from '../data/service-pages';

const JSON_LD_ID = 'ld-service';

/**
 * schema.org graph for a service page: the Service (no offer: prices live in the catalog) and its FAQ.
 * Built here, not in core/seo.ts, so the page copy stays out of the initial bundle.
 */
export function buildServiceJsonLd(key: ServicePageKey): Record<string, unknown> {
  const page = SERVICE_PAGES[key];
  const url = `${SITE.url}/${page.path}`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Service',
        '@id': `${url}#service`,
        name: page.name,
        description: page.lead,
        url,
        areaServed: { '@type': 'Country', name: 'México' },
        provider: { '@type': 'Organization', '@id': `${SITE.url}/#business`, name: SITE.name, url: `${SITE.url}/` },
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        mainEntity: page.faq.map((item) => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
      },
    ],
  };
}

/** /paginas-web-merida, /automatizacion-con-ia, /vps-administrado, /asesoria-tecnologica-merida: one component, copy picked by the route data `servicePage`. */
@Component({
  selector: 'app-service-page',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './service-page.html',
})
export class ServicePage implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  private readonly prefill = inject(ContactPrefill);
  private readonly key = toSignal(inject(ActivatedRoute).data.pipe(map((d) => d['servicePage'] as ServicePageKey)), { initialValue: 'web' as ServicePageKey });

  readonly common = SERVICE_PAGE_COMMON;
  readonly steps = STEPS_SECTION.steps;
  readonly copy = computed(() => SERVICE_PAGES[this.key()] ?? SERVICE_PAGES.web);
  readonly whatsappHref = computed(() => whatsappLink(this.copy().whatsappText));

  constructor() {
    // Own JSON-LD script (its own id, so SeoService never removes it); also present in the prerendered HTML.
    effect(() => {
      const key = this.copy().key;
      let script = this.document.getElementById(JSON_LD_ID);
      if (!script) {
        script = this.document.createElement('script');
        script.id = JSON_LD_ID;
        script.setAttribute('type', 'application/ld+json');
        this.document.head.appendChild(script);
      }
      // Static, trusted data; "<" is escaped so the payload can never close the script element.
      script.textContent = JSON.stringify(buildServiceJsonLd(key)).replace(/</g, '\\u003c');
    });
  }

  ngOnDestroy(): void {
    this.document.getElementById(JSON_LD_ID)?.remove();
  }

  /** The anchor goes to the home contact form; this preselects the service and a message (never over the visitor's own text). */
  toForm(): void {
    this.prefill.apply(this.copy().service, this.copy().formMessage);
  }
}
