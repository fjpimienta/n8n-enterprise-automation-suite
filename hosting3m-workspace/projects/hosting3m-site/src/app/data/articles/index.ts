/**
 * Own articles (static, prerendered). Only the metadata lives here, because the router uses it for the page title and description;
 * each article body lives in its own file and is loaded with its page.
 */
export interface ArticleMeta {
  readonly slug: string;
  readonly title: string;
  /** Shorter browser/search title (about 60 characters with the site name). */
  readonly seoTitle: string;
  readonly description: string;
  /** ISO dates (YYYY-MM-DD). Update `dateModified` and the sitemap `lastmod` together when the article changes. */
  readonly datePublished: string;
  readonly dateModified: string;
  /** `datePublished` as shown on the page (es-MX). */
  readonly datePublishedLabel: string;
  readonly ogImage: string;
}

// MARKETING-REVIEW: article title and description
export const ARTICLES: Readonly<Record<string, ArticleMeta>> = {
  'registro-electronico-de-jornada-laboral-2027': {
    slug: 'registro-electronico-de-jornada-laboral-2027',
    title: 'Registro electrónico de jornada laboral: a quién le toca y desde cuándo',
    seoTitle: 'Registro electrónico de jornada: fechas y excepciones',
    description:
      'Qué dice la fracción XXXIV del artículo 132 de la LFT, el calendario de la STPS por tamaño de empresa (desde mayo de 2027), quién queda exento, cómo baja la jornada a 40 horas y qué conviene preparar.',
    datePublished: '2026-12-16',
    dateModified: '2026-12-18',
    datePublishedLabel: '16 de diciembre de 2026',
    ogImage: 'jornada',
  },
};
