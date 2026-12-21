/**
 * Consulting (asesoría) offered by the founder, shown on /fjpimienta and on the consulting service page.
 * No price, format, client, testimonial or delivery time: scope and price are agreed in writing (terms of service).
 * Kept apart from data/profile.ts so core/seo.ts (initial bundle) only pulls CONSULTING_TOPICS.
 */
import { SERVICE_PATHS } from './service-paths';

// MARKETING-REVIEW: consulting topics (restate the approved work areas in data/profile.ts; owner to confirm)
export const CONSULTING_TOPICS: readonly string[] = [
  'Arquitectura y desarrollo de sistemas',
  'Integración de sistemas',
  'Automatización con n8n e IA',
  'Servidores, Docker y VPS Linux',
  'Bases de datos',
  'Planeación y seguimiento de proyectos de TI',
];

// MARKETING-REVIEW: consulting block (owner to confirm format)
export const PROFILE_CONSULTING = {
  title: 'Asesorías',
  text: 'Además de los servicios de Hosting3M, doy asesoría tecnológica y de proyectos de TI: te ayudo a decidir qué sistema, servidor o automatización le conviene a tu negocio y a planear tu proyecto. El alcance y el precio se acuerdan por escrito antes de empezar.',
  topicsTitle: 'Temas',
  topics: CONSULTING_TOPICS,
  note: 'Es asesoría tecnológica: no es asesoría legal, fiscal ni laboral.',
  whatsappCta: 'Pedir una asesoría',
  whatsappText: 'Hola Francisco, quiero una asesoría sobre: ',
  pageLink: { label: 'Conoce cómo funciona la asesoría', path: `/${SERVICE_PATHS.consulting}` },
} as const;

// MARKETING-REVIEW: links to the services (labels)
export const PROFILE_SERVICES = {
  title: 'Con qué te puedo ayudar',
  links: [
    { label: 'Asesoría tecnológica', path: `/${SERVICE_PATHS.consulting}` },
    { label: 'Páginas web', path: `/${SERVICE_PATHS.web}` },
    { label: 'Automatización con n8n e IA', path: `/${SERVICE_PATHS.automation}` },
    { label: 'Servidores VPS administrados', path: `/${SERVICE_PATHS.vps}` },
    { label: 'Jornada: registro de jornada laboral', path: '/jornada' },
    { label: 'ERP hotelero', path: '/erp-hotelero' },
    { label: 'Agro ERP', path: '/agro-erp' },
  ],
} as const;
