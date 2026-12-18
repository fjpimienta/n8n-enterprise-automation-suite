/**
 * Portfolio page: the own products, with no client names, logos, real screenshots, client counts or metrics.
 * Mock screens are the same illustrative components used in the systems section (fictitious data).
 */
import { AGRO_CTA } from './agro-erp';
import { HOTEL_CTA } from './hotel-erp';
import { DEMO_CTAS, DEMO_TABS, DemoTab, SYSTEMS_SECTION } from './systems-demo';

export interface PortfolioItem {
  readonly id: 'hotel' | 'agro' | 'jornada';
  readonly title: string;
  readonly since: string;
  readonly text: string;
  readonly mocks: readonly DemoTab[];
  /** Optional product page, rendered as a link next to the demo button. */
  readonly page?: { readonly label: string; readonly path: string };
}

export const PORTFOLIO = {
  title: 'Portafolio',
  intro: 'Sistemas propios desarrollados por Hosting3M, ya en operación y en mejora continua.', // MARKETING-REVIEW
  illustrative: SYSTEMS_SECTION.illustrative,
  cta: 'Pedir demo',
  items: [
    {
      id: 'hotel',
      title: 'ERP hotelero',
      since: DEMO_TABS[0].since,
      text: 'Habitaciones, reservas, check-in y check-out, mantenimiento, inventario y caja, con un asistente de chat que consulta disponibilidad y reservas (en evolución).', // MARKETING-REVIEW
      mocks: ['hotel'],
      page: HOTEL_CTA.page,
    },
    {
      id: 'agro',
      title: 'Agro ERP con asistente de IA',
      since: DEMO_TABS[1].since,
      text: 'Capitalización y rendimiento del hato, censo por arete o RFID, palpaciones y cumplimiento normativo (UPP y licencias PSG), con asistente por chat web y por WhatsApp.', // MARKETING-REVIEW
      mocks: ['agro', 'whatsapp'],
      page: AGRO_CTA.page,
    },
    {
      id: 'jornada',
      title: 'Jornada: registro electrónico de jornada laboral',
      since: DEMO_TABS[3].since,
      text: 'Entradas y salidas desde celular o tablet con hora del servidor y ubicación validada, registros que no se alteran, panel con reportes en PDF y CSV y control del límite semanal de horas.', // MARKETING-REVIEW
      mocks: ['jornada'],
    },
  ] as readonly PortfolioItem[],
  demo: DEMO_CTAS,
} as const;
