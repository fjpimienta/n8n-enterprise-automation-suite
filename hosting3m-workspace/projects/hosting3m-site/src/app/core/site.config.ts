/**
 * Public, non-secret business constants. Never add tokens, keys or tenant ids here.
 * The only credential-like value allowed in this app is the public Turnstile sitekey (added in phase 2).
 */
import { BUSINESS } from './business';

const PHONE_DIGITS = BUSINESS.phone.replaceAll(' ', '');
const FOUNDER_PHONE_DIGITS = BUSINESS.founderPhone.replaceAll(' ', '');

export const SITE = {
  name: 'Hosting3M',
  url: 'https://hosting3m.com',
  locale: 'es-MX',
  phoneDisplay: `+52 ${BUSINESS.phone}`,
  phoneTel: `+52${PHONE_DIGITS}`,
  whatsappNumber: `521${PHONE_DIGITS}`,
  founderPhoneDisplay: `+52 ${BUSINESS.founderPhone}`,
  founderWhatsappNumber: `521${FOUNDER_PHONE_DIGITS}`,
  emails: {
    general: BUSINESS.email,
    projects: 'proyectos@hosting3m.com',
  },
  city: 'Mérida, Yucatán, México',
  ga4Id: 'G-MVJRDZ7TD8',
  githubSuiteUrl: 'https://github.com/fjpimienta/n8n-enterprise-automation-suite',
  /** Public company pages (never the admin URLs). Shown in the footer and listed in the LocalBusiness `sameAs`. */
  social: {
    linkedin: 'https://www.linkedin.com/company/90332415/',
    facebook: 'https://www.facebook.com/profile.php?id=100064033183018',
  },
} as const;

/** Links to the company number unless another one is given (only /fjpimienta passes the founder's). */
export function whatsappLink(message: string, number: string = SITE.whatsappNumber): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
