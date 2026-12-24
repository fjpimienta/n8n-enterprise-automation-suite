import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { publishJsonLd } from '../core/json-ld';
import { OG_IMAGE, OG_IMAGES } from '../core/seo';
import { SITE } from '../core/site.config';
import { ARTICLES, ArticleMeta } from '../data/articles';
import { JORNADA_2027_INTRO, JORNADA_2027_NOTE, JORNADA_2027_SECTIONS, JORNADA_2027_SOURCES } from '../data/articles/registro-jornada-2027';
import { JORNADA_CTA } from '../data/jornada';

/** schema.org Article for one of the own articles, published by the business. */
export function buildArticleJsonLd(article: ArticleMeta): Record<string, unknown> {
  const url = `${SITE.url}/${article.slug}`;
  const business = { '@type': 'Organization', '@id': `${SITE.url}/#business`, name: SITE.name, url: `${SITE.url}/` };
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    '@id': `${url}#article`,
    headline: article.title,
    description: article.description,
    url,
    mainEntityOfPage: url,
    inLanguage: 'es-MX',
    datePublished: article.datePublished,
    dateModified: article.dateModified,
    image: (OG_IMAGES[article.ogImage] ?? OG_IMAGE).url,
    author: business,
    publisher: business,
  };
}

/** Article: "Registro electrónico de jornada laboral: a quién le toca y desde cuándo". Static text, links to /jornada. */
@Component({
  selector: 'app-article-jornada-2027',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './article-jornada-2027.html',
})
export class ArticleJornada2027 {
  readonly meta = ARTICLES['registro-electronico-de-jornada-laboral-2027'];
  readonly intro = JORNADA_2027_INTRO;
  readonly sections = JORNADA_2027_SECTIONS;
  readonly note = JORNADA_2027_NOTE;
  readonly sources = JORNADA_2027_SOURCES;
  readonly cta = JORNADA_CTA;

  constructor() {
    publishJsonLd(() => buildArticleJsonLd(this.meta));
  }
}
