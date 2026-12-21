import { Routes } from '@angular/router';
import { ARTICLES } from './data/articles';
import { SERVICE_PATHS } from './data/service-paths';

const SITE_NAME = 'Hosting3M';

/**
 * Legacy URLs are redirected by nginx first (see docs/nginx-legacy-redirects.conf).
 * The redirects below are a client-side safety net only.
 * `/webcard` and `/g` are Sitejet asset folders on the server: they must NOT be routed here.
 */
export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: `${SITE_NAME} | Servicios en la nube, VPS y automatización con n8n`,
    data: {
      jsonLd: 'home',
      description:
        'Hosting3M en Mérida, Yucatán: VPS, n8n administrado, dominios y correo, y una suite de automatización de código abierto. Cotiza por WhatsApp.',
    },
    loadComponent: () => import('./pages/home').then((m) => m.Home),
  },
  {
    path: 'portfolio',
    title: `Portafolio | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: { description: 'Sistemas propios de Hosting3M: ERP hotelero, Agro ERP con asistente de IA y Jornada, registro electrónico de jornada laboral.' },
    loadComponent: () => import('./pages/portfolio').then((m) => m.Portfolio),
  },
  {
    path: 'jornada',
    title: `Jornada: registro electrónico de jornada laboral | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: {
      jsonLd: 'jornada',
      ogImage: 'jornada',
      description:
        'Registro electrónico de jornada laboral para empresas en México: marcas desde el celular, hora del servidor, ubicación validada y reportes en PDF y CSV.',
    },
    loadComponent: () => import('./pages/jornada').then((m) => m.Jornada),
  },
  // Service landing pages (one per search intent): same component, copy from data/service-pages.ts.
  {
    path: SERVICE_PATHS.web,
    title: `Páginas web para negocios en Mérida | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: {
      servicePage: 'web',
      description: 'Páginas web modernas, rápidas y optimizadas para Google, hechas en Mérida, Yucatán, con botón de WhatsApp y formulario. Cotiza por WhatsApp.',
    },
    loadComponent: () => import('./pages/service-page').then((m) => m.ServicePage),
  },
  {
    path: SERVICE_PATHS.automation,
    title: `Automatización de procesos con n8n e IA | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: {
      servicePage: 'automation',
      description: 'Automatiza tareas repetitivas de tu negocio con n8n e inteligencia artificial: formularios, correo, CRM y WhatsApp. Instalado y operado por Hosting3M.',
    },
    loadComponent: () => import('./pages/service-page').then((m) => m.ServicePage),
  },
  {
    path: SERVICE_PATHS.vps,
    title: `Servidores VPS administrados, Linux y Windows | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: {
      servicePage: 'vps',
      description: 'Servidores VPS Linux y Windows con infraestructura de IONOS y factura de Hosting3M, autoadministrados o administrados con instalación y soporte.',
    },
    loadComponent: () => import('./pages/service-page').then((m) => m.ServicePage),
  },
  {
    path: SERVICE_PATHS.consulting,
    title: `Asesoría tecnológica y de proyectos de TI en Mérida | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: {
      servicePage: 'consulting',
      description: 'Asesoría tecnológica en Mérida: sistemas, automatización con n8n e IA, servidores, bases de datos y proyectos de TI. Alcance y precio por escrito.',
    },
    loadComponent: () => import('./pages/service-page').then((m) => m.ServicePage),
  },
  {
    path: 'erp-hotelero',
    title: `ERP hotelero: reservas, check-in y caja | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: {
      jsonLd: 'hotel',
      description:
        'Sistema para hoteles pequeños en México: reservas, check-in y check-out, mantenimiento, inventario, caja e indicadores, desde el celular. Pide una demo.',
    },
    loadComponent: () => import('./pages/hotel-erp').then((m) => m.HotelErp),
  },
  {
    path: 'agro-erp',
    title: `Agro ERP: control de ganado y palma por WhatsApp | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: {
      jsonLd: 'agro',
      ogImage: 'agro',
      description:
        'Software para ranchos y plantaciones del sureste: hato, arete SINIIGA, palpaciones, gastos con factura y registro por WhatsApp con texto o audio.',
    },
    loadComponent: () => import('./pages/agro-erp').then((m) => m.AgroErp),
  },
  {
    path: ARTICLES['registro-electronico-de-jornada-laboral-2027'].slug,
    title: `${ARTICLES['registro-electronico-de-jornada-laboral-2027'].seoTitle} | ${SITE_NAME}`,
    data: {
      jsonLd: 'article',
      article: 'registro-electronico-de-jornada-laboral-2027',
      ogImage: 'jornada',
      description: ARTICLES['registro-electronico-de-jornada-laboral-2027'].description,
    },
    loadComponent: () => import('./pages/article-jornada-2027').then((m) => m.ArticleJornada2027),
  },
  {
    path: 'fjpimienta',
    title: `Francisco Jesús Pérez Pimienta: asesoría tecnológica | ${SITE_NAME}`,
    // MARKETING-REVIEW: page title and description
    data: {
      jsonLd: 'person',
      description: 'Francisco Jesús Pérez Pimienta, ingeniero en Sistemas Computacionales y fundador de Hosting3M en Mérida, Yucatán. Asesoría tecnológica y de proyectos de TI.',
    },
    loadComponent: () => import('./pages/profile').then((m) => m.Profile),
  },
  {
    path: 'aviso-de-privacidad',
    title: `Aviso de privacidad | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: { legal: 'privacy', description: 'Aviso de privacidad de Hosting3M: qué datos recabamos, para qué, con quién los compartimos y cómo ejercer tus derechos ARCO.' },
    loadComponent: () => import('./pages/legal/legal-page').then((m) => m.LegalPage),
  },
  {
    path: 'politica-de-cookies',
    title: `Política de cookies | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: { legal: 'cookies', description: 'Política de cookies de Hosting3M: qué cookies usa el sitio, para qué y cómo aceptarlas o rechazarlas.' },
    loadComponent: () => import('./pages/legal/legal-page').then((m) => m.LegalPage),
  },
  {
    path: 'terminos-y-condiciones',
    title: `Condiciones de servicio | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: { legal: 'terms', description: 'Condiciones de servicio de Hosting3M: precios, cobro, renovación, soporte, disponibilidad y responsabilidad.' },
    loadComponent: () => import('./pages/legal/legal-page').then((m) => m.LegalPage),
  },
  {
    // The path /eliminardatosusuarios is referenced by Meta: do not rename it or add a redirect.
    path: 'eliminardatosusuarios',
    title: `Eliminación de datos de usuario | ${SITE_NAME}`,
    // MARKETING-REVIEW: page description
    data: { legal: 'deletion', description: 'Cómo solicitar la cancelación y supresión de tus datos personales en Hosting3M: pasos, plazos, costo y conservación.' },
    loadComponent: () => import('./pages/legal/legal-page').then((m) => m.LegalPage),
  },

  // Renamed legal pages and the old Sitejet URL: nginx answers 301 first (docs/nginx-legacy-redirects.conf); these are the client-side safety net.
  { path: 'politica-de-privacidad', redirectTo: 'aviso-de-privacidad', pathMatch: 'full' },
  { path: 'condiciones-de-servicio', redirectTo: 'terminos-y-condiciones', pathMatch: 'full' },
  { path: 'privacy', redirectTo: 'aviso-de-privacidad' },
  { path: 'news', redirectTo: '' },
  { path: 'noticias-elemento/:post', redirectTo: '' },
  {
    path: '**',
    title: `Página no encontrada | ${SITE_NAME}`,
    data: { description: 'La página que buscas no existe.' },
    loadComponent: () => import('./pages/not-found').then((m) => m.NotFound),
  },
];
