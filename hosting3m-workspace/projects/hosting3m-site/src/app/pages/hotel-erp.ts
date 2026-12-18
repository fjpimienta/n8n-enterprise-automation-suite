import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ContactPrefill } from '../core/contact-prefill';
import { HOTEL_CTA, HOTEL_FAQ, HOTEL_PAGE, HOTEL_SINCE } from '../data/hotel-erp';
import { SYSTEMS_SECTION } from '../data/systems-demo';
import { DemoMock } from '../sections/demo-mock';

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

  /** The anchor goes to the home contact form; this preselects the hotel ERP service and a message (never over the visitor's own text). */
  requestInfo(): void {
    this.prefill.apply(this.cta.contact.service, this.cta.contact.message);
  }
}
