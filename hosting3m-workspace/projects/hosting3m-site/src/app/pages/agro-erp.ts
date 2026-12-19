import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ContactPrefill } from '../core/contact-prefill';
import { AGRO_CTA, AGRO_FAQ, AGRO_PAGE, AGRO_PANEL_SECTION, AGRO_SINCE } from '../data/agro-erp';
import { SYSTEMS_SECTION } from '../data/systems-demo';
import { DemoMock } from '../sections/demo-mock';
import { AgroPanelMock } from './agro-erp-panel-mock';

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

  /** The anchor goes to the home contact form; this preselects the Agro ERP service and a message (never over the visitor's own text). */
  requestInfo(): void {
    this.prefill.apply(this.cta.contact.service, this.cta.contact.message);
  }
}
