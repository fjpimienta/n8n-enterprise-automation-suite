import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRouteSnapshot, NavigationEnd, Router, TitleStrategy } from '@angular/router';
import { filter } from 'rxjs';
import { SITE } from './site.config';

/** Social preview (1200x630 JPG: crawlers do not all support WebP/AVIF). */
export const OG_IMAGE = {
  url: `${SITE.url}/images/og-image.jpg`,
  width: 1200,
  height: 630,
  alt: 'Logotipo de Hosting3M junto a una persona trabajando con una laptop bajo una nube con íconos de servidores, inteligencia artificial y sitios web',
} as const;

/** Per-route social previews, chosen with the route's `data.ogImage`; any other route uses OG_IMAGE. Same 1200x630 JPG format. */
export const OG_IMAGES: Readonly<Record<string, { readonly url: string; readonly width: number; readonly height: number; readonly alt: string }>> = {
  jornada: {
    url: `${SITE.url}/images/og-jornada.jpg`,
    width: 1200,
    height: 630,
    alt: 'Jornada, de Hosting3M: registro electrónico de jornada laboral. Entrada y salida desde el celular, hora del servidor y ubicación validada, reportes en PDF y CSV',
  },
  agro: {
    url: `${SITE.url}/images/og-agro.jpg`,
    width: 1200,
    height: 630,
    alt: 'Agro ERP, de Hosting3M: ganadería y palma de aceite, al día desde WhatsApp. Registro con texto o audio, arete SINIIGA, palpaciones y padrón de UPP, ventas y bajas con tu aprobación',
  },
};

/** Title, description, canonical and social tags per route. Structured data is not here: each page publishes its own (core/json-ld.ts). */
@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly titleStrategy = inject(TitleStrategy);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);

  init(): void {
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)).subscribe((e) => {
      const snapshot = this.router.routerState.snapshot;
      const data = this.deepest(snapshot.root).data;
      // The router emits NavigationEnd before its TitleStrategy updates <title>, so read the new route's title from the
      // snapshot; Title.getTitle() would still return the previous page's title (the home title on every prerendered page).
      const title = this.titleStrategy.buildTitle(snapshot) ?? this.title.getTitle();
      this.apply(e.urlAfterRedirects, title, data['description'] as string | undefined, data['ogImage'] as string | undefined);
    });
  }

  private deepest(route: ActivatedRouteSnapshot): ActivatedRouteSnapshot {
    return route.firstChild ? this.deepest(route.firstChild) : route;
  }

  private apply(url: string, title: string, description: string | undefined, ogImage: string | undefined): void {
    const image = (ogImage && OG_IMAGES[ogImage]) || OG_IMAGE;
    const path = url.split(/[?#]/)[0];
    const canonical = `${SITE.url}${path === '/' ? '/' : path.replace(/\/$/, '')}`;

    this.setLink('canonical', canonical);
    if (description) this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:title', content: title });
    if (description) this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:url', content: canonical });
    this.meta.updateTag({ property: 'og:type', content: 'website' });
    this.meta.updateTag({ property: 'og:locale', content: 'es_MX' });
    this.meta.updateTag({ property: 'og:site_name', content: SITE.name });
    this.meta.updateTag({ property: 'og:image', content: image.url });
    this.meta.updateTag({ property: 'og:image:width', content: String(image.width) });
    this.meta.updateTag({ property: 'og:image:height', content: String(image.height) });
    this.meta.updateTag({ property: 'og:image:alt', content: image.alt });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary_large_image' });
    this.meta.updateTag({ name: 'twitter:image', content: image.url });
    this.meta.updateTag({ name: 'twitter:image:alt', content: image.alt });
  }

  private setLink(rel: string, href: string): void {
    let link = this.document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!link) {
      link = this.document.createElement('link');
      link.setAttribute('rel', rel);
      this.document.head.appendChild(link);
    }
    link.setAttribute('href', href);
  }
}
