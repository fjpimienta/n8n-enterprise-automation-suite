import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ContactPrefill } from '../core/contact-prefill';
import { JORNADA_CTA, JORNADA_FAQ, JORNADA_PAGE, JORNADA_PANEL_SECTION, JORNADA_SINCE } from '../data/jornada';
import { SYSTEMS_SECTION } from '../data/systems-demo';
import { DemoMock } from '../sections/demo-mock';
import { JornadaCalendar } from '../sections/jornada-calendar';
import { JornadaPanelMock } from './jornada-panel-mock';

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

  /** The anchor goes to the home contact form; this preselects the Jornada service and a message (never over the visitor's own text). */
  requestInfo(): void {
    this.prefill.apply(this.cta.contact.service, this.cta.contact.message);
  }
}
