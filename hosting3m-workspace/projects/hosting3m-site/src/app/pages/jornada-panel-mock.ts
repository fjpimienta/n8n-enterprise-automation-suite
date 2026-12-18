import { ChangeDetectionStrategy, Component } from '@angular/core';
import { JORNADA_PANEL_MOCK } from '../data/jornada';

/** Illustrative admin panel of Jornada (fictitious data, static HTML/CSS). Same visual language as the other mock screens. */
@Component({
  selector: 'app-jornada-panel-mock',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <figure role="img" [attr.aria-label]="mock.label" class="m-0">
      <div class="rounded-[1.75rem] border border-night-line bg-mock-hotel p-5 text-mock-text md:p-6">
        <div class="mb-4 flex items-baseline justify-between gap-3">
          <p class="text-lg font-bold">{{ mock.title }}</p>
          <span class="text-[13px] text-mist-3">{{ mock.company }}</span>
        </div>
        <div class="mb-4 grid grid-cols-3 gap-2">
          @for (s of mock.stats; track s.label) {
            <div class="rounded-2xl bg-mock-hotel-card px-3 py-3">
              <p class="text-xs text-mist-3">{{ s.label }}</p>
              <p><strong class="text-2xl">{{ s.value }}</strong>
                @if (s.note) { <span class="text-xs" [class]="s.warn ? 'font-bold text-mock-amber' : 'text-mist-3'"> {{ s.note }}</span> }
              </p>
            </div>
          }
        </div>
        <div class="grid gap-4 md:grid-cols-2">
          <div class="rounded-2xl bg-mock-hotel-card px-4 py-3.5">
            <p class="mb-2 text-xs text-mist-3">{{ mock.chartLabel }}</p>
            <div class="flex h-28 items-end gap-2">
              @for (b of mock.bars; track $index) {
                <div class="flex flex-1 flex-col items-center gap-1">
                  <div class="w-full rounded-md {{ b.barClass }} {{ b.peak ? 'bg-mock-amber' : 'bg-mock-blue' }}"></div>
                  <span class="text-[11px] text-mist-3">{{ b.day }}</span>
                </div>
              }
            </div>
          </div>
          <div class="rounded-2xl bg-mock-hotel-card px-4 py-3.5">
            <p class="mb-2 text-xs text-mist-3">{{ mock.limitTitle }}</p>
            @for (p of mock.people; track p.name) {
              <div class="mb-3">
                <div class="mb-1 flex justify-between text-sm"><span>{{ p.name }}</span>
                  <span class="font-mono font-bold" [class]="p.warn ? 'text-mock-amber' : 'text-mock-green'">{{ p.hours }} h</span></div>
                <div class="h-2 rounded-full bg-mock-hotel-edge">
                  <div class="h-2 rounded-full {{ p.barClass }} {{ p.warn ? 'bg-mock-amber' : 'bg-mock-green' }}"></div>
                </div>
              </div>
            }
            <div class="mt-3 flex flex-wrap gap-2 text-xs font-bold">
              @for (e of mock.exports; track e) { <span class="rounded-xl border border-mock-hotel-edge px-3 py-1.5">{{ e }}</span> }
            </div>
          </div>
        </div>
      </div>
    </figure>
  `,
})
export class JornadaPanelMock {
  readonly mock = JORNADA_PANEL_MOCK;
}
