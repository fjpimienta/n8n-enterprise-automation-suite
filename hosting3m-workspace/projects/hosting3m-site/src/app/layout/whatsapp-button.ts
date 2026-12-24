import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { whatsappLink } from '../core/site.config';
import { JORNADA_WHATSAPP_TEXT } from '../data/jornada-whatsapp';

const DEFAULT_TEXT = 'Hola, quiero información sobre sus servicios.';

/** Prefilled WhatsApp text per page (path without query or fragment), so the first message already says what the visitor was reading. */
// MARKETING-REVIEW: floating-button messages per page
export const WHATSAPP_TEXT_BY_PATH: Readonly<Record<string, string>> = {
  '/jornada': JORNADA_WHATSAPP_TEXT,
  '/registro-electronico-de-jornada-laboral-2027': JORNADA_WHATSAPP_TEXT,
  '/erp-hotelero': 'Hola, quiero información y una demo del ERP hotelero.',
  '/agro-erp': 'Hola, quiero información y una demo del Agro ERP.',
  '/portfolio': 'Hola, quiero información sobre sus sistemas.',
};

export function whatsappTextFor(url: string): string {
  const path = url.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  return WHATSAPP_TEXT_BY_PATH[path] ?? DEFAULT_TEXT;
}

@Component({
  selector: 'app-whatsapp-button',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="btn bg-whatsapp text-white hover:bg-whatsapp-dark fixed bottom-4 right-4 z-40 shadow-lg" [href]="href()" target="_blank" rel="noopener noreferrer" data-testid="whatsapp-float"
      aria-label="Escríbenos por WhatsApp (se abre en una pestaña nueva)">WhatsApp</a>
  `,
})
export class WhatsappButton {
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd), map((e) => e.urlAfterRedirects)),
    { initialValue: this.router.url },
  );
  readonly href = computed(() => whatsappLink(whatsappTextFor(this.url())));
}
