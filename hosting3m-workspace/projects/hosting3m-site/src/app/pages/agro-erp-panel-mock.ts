import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AGRO_PANEL_MOCK } from '../data/agro-erp';

/** Illustrative admin panel of the Agro ERP (fictitious data, static HTML/CSS, no money figures). Same visual language as the other mock screens. */
@Component({
  selector: 'app-agro-panel-mock',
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
            <p class="mb-2 text-xs text-mist-3">{{ mock.palpation.title }}</p>
            @for (r of mock.palpation.rows; track r.label) {
              <div class="flex justify-between py-1 text-sm"><span>{{ r.label }}</span>
                <span class="font-mono font-bold" [class]="r.tone === 'ok' ? 'text-mock-green' : r.tone === 'warn' ? 'text-mock-amber' : ''">{{ r.value }}</span></div>
            }
          </div>
          <div class="rounded-2xl bg-mock-hotel-card px-4 py-3.5">
            <p class="mb-2 text-xs text-mist-3">{{ mock.palm.title }}</p>
            @for (r of mock.palm.rows; track r.label) {
              <div class="flex justify-between py-1 text-sm"><span>{{ r.label }}</span><span class="font-mono font-bold">{{ r.value }}</span></div>
            }
          </div>
          <div class="rounded-2xl bg-mock-hotel-card px-4 py-3.5 md:col-span-2">
            <p class="mb-2 text-xs text-mist-3">{{ mock.approvals.title }}</p>
            @for (r of mock.approvals.rows; track r.animal) {
              <div class="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-mock-hotel-edge px-3 py-2 text-sm">
                <span><strong>{{ r.event }}</strong> · {{ r.animal }}<span class="block text-xs text-mist-3">{{ r.by }}</span></span>
                <span class="flex gap-2 text-xs font-bold">
                  <span class="rounded-lg border border-mock-green px-2.5 py-1 text-mock-green">{{ mock.approvals.actions[0] }}</span>
                  <span class="rounded-lg border border-mock-red px-2.5 py-1 text-mock-red">{{ mock.approvals.actions[1] }}</span>
                </span>
              </div>
            }
          </div>
        </div>
      </div>
    </figure>
  `,
})
export class AgroPanelMock {
  readonly mock = AGRO_PANEL_MOCK;
}
