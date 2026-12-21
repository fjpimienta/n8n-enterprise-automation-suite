import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FAQ } from '../data/faq';
import { FAQ_SECTION, NEWS_SECTION, STEPS_SECTION, WHY_SECTION } from '../data/home-copy';
import { SERVICE_PATHS } from '../data/service-paths';
import { NewsSection } from './news-section';

/** Section 6 (light): "Así de simple", "Por qué Hosting3M", FAQ and the news cards (kept from the previous site). */
@Component({
  selector: 'app-steps-faq',
  imports: [RouterLink, NewsSection],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './steps-faq.html',
})
export class StepsFaq {
  readonly steps = STEPS_SECTION;
  readonly why = WHY_SECTION;
  readonly consultingPath = `/${SERVICE_PATHS.consulting}`;
  readonly faqTitle = FAQ_SECTION.title;
  readonly faq = FAQ;
  readonly newsTitle = NEWS_SECTION.title;
}
