/**
 * Service landing pages (owner-approved 2026-12-18): one page per search intent, so Google has a page for each service.
 * Facts only from what the site already states (terms, FAQ, catalog): no prices (the catalog shows them on the home page),
 * no delivery times, no SLA, no client names.
 */
import { SERVICE_LABELS } from './service-labels';
import { SERVICE_PATHS, ServicePageKey } from './service-paths';
import { CONSULTING_TOPICS } from './profile-consulting';

export type { ServicePageKey };

export interface ServicePageCopy {
  readonly key: ServicePageKey;
  readonly path: string;
  readonly name: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly lead: string;
  readonly whatsappText: string;
  readonly service: string;
  readonly formMessage: string;
  readonly problemsTitle: string;
  readonly problems: readonly string[];
  readonly examplesTitle?: string;
  readonly examples?: readonly string[];
  readonly includesTitle: string;
  readonly includes: readonly string[];
  /** Own "how we work" steps; default: the home page steps (STEPS_SECTION), which describe installing a service. */
  readonly steps?: readonly { readonly title: string; readonly text: string }[];
  readonly proof: { readonly text: string; readonly link?: { readonly label: string; readonly path?: string; readonly fragment?: string; readonly href?: string } };
  readonly faq: readonly { readonly q: string; readonly a: string }[];
}

export const SERVICE_PAGE_COMMON = {
  whatsappCta: 'Cotiza por WhatsApp',
  formCta: 'Escríbeme por el formulario',
  stepsTitle: 'Así trabajo contigo',
  faqTitle: 'Preguntas frecuentes',
  ctaTitle: 'Cuéntame qué necesitas',
  ctaText: 'Te respondo en un día hábil, dentro del horario de atención. Sin compromiso.',
  diagnosisText: '¿No sabes qué te conviene?',
  diagnosisLink: 'Haz el diagnóstico gratis de 1 minuto',
} as const; // MARKETING-REVIEW

// MARKETING-REVIEW: service page copy (all four pages)
export const SERVICE_PAGES: Readonly<Record<ServicePageKey, ServicePageCopy>> = {
  web: {
    key: 'web',
    path: SERVICE_PATHS.web,
    name: 'Páginas web para negocios',
    eyebrow: 'PÁGINAS WEB · MÉRIDA, YUCATÁN',
    title: 'Una página web que te consiga clientes',
    lead: 'Sitios modernos, rápidos y optimizados para buscadores, con botón de WhatsApp y formulario de contacto, para que quien te busca en Google te encuentre y te escriba.',
    whatsappText: 'Hola, quiero cotizar una página web para mi negocio.',
    service: SERVICE_LABELS.web,
    formMessage: 'Quiero cotizar una página web para mi negocio.',
    problemsTitle: 'Es para ti si…',
    problems: [
      'Tus clientes te buscan en Google y no te encuentran',
      'Tu página es vieja, lenta o no se ve bien en el celular',
      'Solo tienes redes sociales y quieres un sitio propio',
      'Quieres recibir mensajes por WhatsApp desde tu sitio',
    ],
    includesTitle: 'Qué incluye',
    includes: [
      'Diseño responsivo: se ve bien en celular, tableta y computadora',
      'Optimización para buscadores: títulos, descripciones y mapa del sitio',
      'Botón de WhatsApp y formulario de contacto',
      'Si lo necesitas, también dominio, correo con tu dominio y hosting, con un solo proveedor',
      'Publicación y soporte directo',
    ],
    proof: { text: 'Este mismo sitio es un ejemplo: sus páginas se entregan ya generadas, se ven bien en el celular y están optimizadas para Google.' },
    faq: [
      { q: '¿Cuánto cuesta una página web?', a: 'Depende de cuántas páginas y funciones necesites. El precio se acuerda por escrito, en pesos mexicanos, antes de empezar.' },
      { q: '¿Necesito tener dominio?', a: 'No. Si no tienes uno, te ayudo a registrarlo; si ya lo tienes, lo usamos.' },
      { q: '¿Quién me atiende?', a: 'Hablas directamente con la persona que hace, publica y da soporte a tu sitio, sin tickets ni intermediarios.' },
    ],
  },
  automation: {
    key: 'automation',
    path: SERVICE_PATHS.automation,
    name: 'Automatización con n8n e IA',
    eyebrow: 'AUTOMATIZACIÓN · n8n · IA',
    title: 'Deja que el trabajo repetitivo se haga solo',
    lead: 'Con n8n y modelos de lenguaje (IA) conecto tus formularios, tu correo, tu CRM y tus hojas de cálculo para que la información viaje sola, sin copiar y pegar.',
    whatsappText: 'Hola, quiero automatizar un proceso de mi negocio.',
    service: SERVICE_LABELS.automation,
    formMessage: 'Quiero automatizar este proceso: ',
    problemsTitle: 'Es para ti si…',
    problems: [
      'Copias datos de un lado a otro todos los días',
      'Los mensajes de tus clientes se pierden entre correo, formularios y WhatsApp',
      'Armas los mismos reportes a mano cada semana',
      'Quieres usar IA en tu negocio y no sabes por dónde empezar',
    ],
    examplesTitle: 'Flujos que ya funcionan en los sistemas de Hosting3M',
    examples: [
      'Formulario web → registro del contacto → aviso por correo, como el formulario de este sitio',
      'Registro por WhatsApp con texto o audio, como en el Agro ERP',
      'Un asistente de IA que responde preguntas sobre tu información, como el del Agro ERP',
      'Noticias generadas con IA, como la sección de noticias de este sitio',
    ],
    includesTitle: 'Qué incluye',
    includes: [
      'Revisión de tu proceso y propuesta con precio por escrito',
      'n8n administrado, instalado en infraestructura de IONOS',
      'Desarrollo y prueba de los flujos',
      'Operación y soporte directo',
    ],
    proof: {
      text: 'Hosting3M publica su suite de automatización con licencia MIT: puedes revisar el código que usa.',
      link: { label: 'Ver la suite en GitHub', href: 'https://github.com/fjpimienta/n8n-enterprise-automation-suite' },
    },
    faq: [
      { q: '¿Qué es n8n?', a: 'Una plataforma de automatización de código abierto que conecta aplicaciones y servicios con flujos visuales. Hosting3M la instala, configura y opera por ti.' },
      { q: '¿Necesito saber programar?', a: 'No. Me cuentas tu proceso y yo armo, pruebo y opero los flujos.' },
      { q: '¿Cuánto cuesta?', a: 'Depende del proceso. El precio se acuerda por escrito antes de contratar.' },
    ],
  },
  vps: {
    key: 'vps',
    path: SERVICE_PATHS.vps,
    name: 'Servidores VPS administrados',
    eyebrow: 'SERVIDORES VPS · LINUX Y WINDOWS',
    title: 'Tu servidor, instalado y cuidado por alguien de confianza',
    lead: 'Servidores virtuales Linux y Windows con infraestructura de IONOS y factura de Hosting3M. En la modalidad administrada, Hosting3M instala, configura, administra y da soporte a tu servicio.',
    whatsappText: 'Hola, quiero cotizar un servidor VPS.',
    service: SERVICE_LABELS.vps,
    formMessage: 'Quiero cotizar un servidor VPS.',
    problemsTitle: 'Es para ti si…',
    problems: [
      'Tu sistema o tu sitio es lento o se cae',
      'Tu hosting compartido ya se quedó chico',
      'Necesitas un servidor para tu sistema, n8n o una base de datos',
      'No tienes quién administre tu servidor',
    ],
    includesTitle: 'Qué incluye',
    includes: [
      'Infraestructura de IONOS con factura de Hosting3M',
      'Modalidad autoadministrada o administrada por Hosting3M',
      'En la administrada: instalación, configuración, administración y soporte',
      'Atención directa, sin tickets ni intermediarios',
    ],
    proof: { text: 'Los paquetes y sus precios, autoadministrados y administrados, están publicados en pesos mexicanos.', link: { label: 'Ver los paquetes', path: '/', fragment: 'paquetes' } },
    faq: [
      { q: '¿Qué diferencia hay con contratar directo con IONOS?', a: 'Contratas la misma infraestructura, con una persona de contacto directa y factura de Hosting3M. En la modalidad administrada, Hosting3M instala, configura, administra y da soporte; en la autoadministrada tú lo administras y la instalación inicial se cotiza aparte.' },
      { q: '¿Linux o Windows?', a: 'Los dos. Te ayudo a elegir según el sistema que vas a instalar.' },
      { q: '¿Cuánto cuesta?', a: 'Los precios de cada paquete, en pesos mexicanos, están en la sección Paquetes del inicio. Las configuraciones especiales se cotizan.' },
    ],
  },
  // Consulting (asesoría): no price, format, client, testimonial or delivery time until the owner approves them.
  consulting: {
    key: 'consulting',
    path: SERVICE_PATHS.consulting,
    name: 'Asesoría tecnológica',
    eyebrow: 'ASESORÍA · SISTEMAS · AUTOMATIZACIÓN · PROYECTOS DE TI',
    title: 'Una segunda opinión antes de invertir en tecnología',
    lead: 'Asesoría directa con Francisco Jesús Pérez Pimienta, ingeniero en Sistemas Computacionales y maestro en Administración de Proyectos, para decidir qué sistema, servidor o automatización le conviene a tu negocio y cómo llevar tu proyecto de TI.',
    whatsappText: 'Hola, quiero una asesoría sobre: ',
    service: SERVICE_LABELS.consulting,
    formMessage: 'Quiero una asesoría sobre: ',
    problemsTitle: 'Es para ti si…',
    problems: [
      'Vas a contratar o cambiar un sistema y quieres saber si te conviene',
      'Quieres automatizar con n8n o IA y no sabes por dónde empezar',
      'Tu proyecto de TI se retrasa o no tiene un plan claro',
      'Necesitas decidir dónde y cómo alojar tus sistemas y tus datos',
    ],
    examplesTitle: 'Temas de asesoría',
    examples: CONSULTING_TOPICS,
    includesTitle: 'Cómo es la asesoría',
    includes: [
      'Revisión de tu caso antes de empezar',
      'Alcance, formato y precio acordados por escrito antes de empezar',
      'Atención directa con quien te asesora, sin intermediarios',
      'Recomendaciones concretas para tu caso',
    ],
    steps: [
      { title: 'Me cuentas tu caso', text: 'Por WhatsApp o por el formulario, sin compromiso.' },
      { title: 'Acordamos el alcance', text: 'Formato y precio por escrito, en pesos mexicanos y más IVA.' },
      { title: 'Revisamos tu caso', text: 'Tu situación, tus opciones y sus ventajas y riesgos.' },
      { title: 'Te dejo recomendaciones', text: 'Para que decidas con información.' },
    ],
    proof: { text: 'Conoce la trayectoria y la formación de quien te asesora.', link: { label: 'Ver el perfil', path: '/fjpimienta' } },
    faq: [
      { q: '¿Qué tipo de asesoría das?', a: 'Asesoría tecnológica y de proyectos de TI: sistemas, automatización, servidores y bases de datos. No es asesoría legal, fiscal ni laboral.' },
      { q: '¿Cuánto cuesta?', a: 'Depende de tu caso. El alcance y el precio se acuerdan por escrito antes de empezar.' },
      { q: '¿Quién me atiende?', a: 'Francisco Jesús Pérez Pimienta, fundador de Hosting3M, directamente.' },
    ],
  },
};
