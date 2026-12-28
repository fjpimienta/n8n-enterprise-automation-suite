import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { publishJsonLd } from '../core/json-ld';
import { SITE, whatsappLink } from '../core/site.config';
import { PROFILE } from '../data/profile';
import { CONSULTING_TOPICS, PROFILE_CONSULTING, PROFILE_SERVICES } from '../data/profile-consulting';

/**
 * schema.org Person for /fjpimienta. Built only from what that page shows (data/profile.ts): name, title as written, location,
 * photo, the LinkedIn and Facebook links, the business it works for and the consulting topics. No certifications, employers, clients or personal contact data.
 */
export function buildPersonJsonLd(): Record<string, unknown> {
  const [locality, region] = PROFILE.location.split(',').map((part) => part.trim());
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    '@id': `${SITE.url}/fjpimienta#person`,
    name: PROFILE.name,
    url: `${SITE.url}/fjpimienta`,
    jobTitle: PROFILE.title,
    image: `${SITE.url}${PROFILE.photo.src}`,
    address: { '@type': 'PostalAddress', addressLocality: locality, addressRegion: region },
    worksFor: { '@type': 'Organization', '@id': `${SITE.url}/#business`, name: SITE.name, url: `${SITE.url}/` },
    knowsAbout: [...CONSULTING_TOPICS],
    sameAs: [PROFILE.linkedin.url, PROFILE.facebook.url],
  };
}

@Component({
  selector: 'app-profile',
  imports: [NgOptimizedImage, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile.html',
})
export class Profile {
  readonly profile = PROFILE;
  readonly consulting = PROFILE_CONSULTING;
  readonly services = PROFILE_SERVICES;
  readonly site = SITE;
  readonly whatsappHref = whatsappLink('Hola, quiero información sobre sus servicios.');
  readonly directWhatsappHref = whatsappLink(PROFILE.directWhatsappText, SITE.founderWhatsappNumber);
  readonly consultingWhatsappHref = whatsappLink(PROFILE_CONSULTING.whatsappText, SITE.founderWhatsappNumber);

  constructor() {
    publishJsonLd(buildPersonJsonLd);
  }
}
