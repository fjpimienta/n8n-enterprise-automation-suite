import { ChangeDetectionStrategy, Component, afterNextRender, inject } from '@angular/core';
import { NewsService, formatNewsDate } from '../core/news';

@Component({
  selector: 'app-news-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="grid gap-6 md:grid-cols-3">
      @for (item of news.items(); track item.url + item.title) {
        <li class="flex flex-col overflow-hidden rounded-xl border border-cream-line bg-white">
          @if (item.image) {
            <img [src]="item.image" alt="" width="640" height="360" loading="lazy" decoding="async"
              referrerpolicy="no-referrer" class="aspect-video w-full object-cover" />
          }
          <div class="flex flex-1 flex-col p-5">
            <h3 class="text-lg font-semibold">
              <a [href]="item.url" target="_blank" rel="noopener noreferrer" class="hover:underline">{{ item.title }}</a>
            </h3>
            @if (item.summary) { <p class="mt-2 text-muted">{{ item.summary }}</p> }
            <p class="mt-auto pt-4 text-sm text-muted">
              {{ item.source }}@if (item.publishedAt) { · <time [attr.datetime]="item.publishedAt.toISOString()">{{ formatDate(item.publishedAt) }}</time> }
            </p>
          </div>
        </li>
      }
    </ul>
  `,
})
export class NewsSection {
  readonly news = inject(NewsService);
  /**
   * Intl instead of DatePipe: the app registers no Angular locale data, so `date: ...: 'es-MX'` threw NG02100 as soon
   * as a live item had a date, which aborted change detection and left the sections after it (contact) without text.
   */
  readonly formatDate = formatNewsDate;

  constructor() {
    afterNextRender(() => this.news.load());
  }
}
