import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ConsentService } from '../core/consent';
import { whatsappLink } from '../core/site.config';
import { JORNADA_CALENDAR, JornadaSizeBand, jornadaCalendarWhatsappText } from '../data/jornada';

/** "¿Cuándo le toca a tu empresa?": picks a company-size band and shows its date from the STPS calendar, with a WhatsApp button. No data leaves the page. */
@Component({
  selector: 'app-jornada-calendar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="rounded-card border border-cream-line bg-white p-5 md:p-7" data-testid="jornada-calendar">
      <h2 id="jornada-calendar-title" class="h-display mb-2 text-2xl md:text-3xl">{{ copy.title }}</h2>
      <p class="mb-5 max-w-3xl text-base leading-relaxed text-body">{{ copy.intro }}</p>
      <fieldset class="mb-5">
        <legend class="mb-2.5 text-sm font-bold text-cta-ink">{{ copy.legend }}</legend>
        <div class="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
          @for (band of copy.bands; track band.id) {
            <label class="cursor-pointer rounded-xl outline-offset-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-teal px-3 py-3 text-center text-base font-bold text-cta-ink"
              [class]="selected()?.id === band.id ? 'border-2 border-teal bg-teal-tint' : 'border border-cream-line bg-white hover:border-teal'">
              <input type="radio" name="jornada-size" class="sr-only" [value]="band.id" [checked]="selected()?.id === band.id"
                (change)="choose(band)" [attr.data-testid]="'calendar-' + band.id" />
              {{ band.label }}
            </label>
          }
        </div>
      </fieldset>
      <div aria-live="polite" data-testid="calendar-result">
        @if (selected(); as band) {
          <p class="mb-1.5 text-xl font-bold text-cta-ink md:text-2xl">{{ band.result }}</p>
          <p class="mb-3 max-w-3xl text-base leading-relaxed text-body">{{ band.detail }}</p>
          <p class="mb-5 max-w-3xl text-base leading-relaxed text-body">{{ copy.hoursNote }}</p>
          <a [href]="whatsappHref()" target="_blank" rel="noopener noreferrer" class="btn-primary" data-testid="calendar-whatsapp">{{ copy.cta }}</a>
        } @else {
          <p class="text-base text-soft">{{ copy.prompt }}</p>
        }
      </div>
      <p class="mt-5 text-sm text-soft">{{ copy.legalNote }}</p>
    </div>
  `,
})
export class JornadaCalendar {
  private readonly consent = inject(ConsentService);
  readonly copy = JORNADA_CALENDAR;
  readonly selected = signal<JornadaSizeBand | null>(null);
  readonly whatsappHref = computed(() => {
    const band = this.selected();
    return band ? whatsappLink(jornadaCalendarWhatsappText(band)) : '';
  });

  choose(band: JornadaSizeBand): void {
    this.selected.set(band);
    this.consent.track('jornada_calendar', { size: band.id });
  }
}
