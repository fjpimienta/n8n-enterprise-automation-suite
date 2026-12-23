/**
 * Agro ERP: own product for cattle ranches and oil-palm plantations in operation. Copy for the /agro-erp page.
 * Rules: no client names and no usage figures (owner decision 2026-12-17: only "en operación"), no price (visitors request it by
 * WhatsApp or the contact form), and features still in development are listed as such, without dates or promises.
 * Every "Qué hace hoy" item is backed by code in projects/agro-erp (evidence table in the analysis document of 2026-12-17).
 * The mock uses only "Rancho Demo" with fictitious data and is labeled "Ejemplo ilustrativo".
 */
import { SUPPORT_CONTACT } from '../core/business';
import { whatsappLink } from '../core/site.config';
import { SERVICE_LABELS } from './service-labels';

/** Pre-filled WhatsApp text for the quote request (the site never shows the price). */
// MARKETING-REVIEW: WhatsApp message
export const AGRO_WHATSAPP_TEXT = 'Hola, quiero información y el precio del Agro ERP para mi rancho.';

export const AGRO_CTA = {
  price: { label: 'Solicitar cotización por WhatsApp', href: whatsappLink(AGRO_WHATSAPP_TEXT) },
  contact: { label: 'Pedir una demo', service: SERVICE_LABELS.demoAgro, message: 'Quiero una demo del Agro ERP.' },
  page: { label: 'Conocer el Agro ERP', path: '/agro-erp' },
} as const; // MARKETING-REVIEW (button labels and form message)

/** Status line of the page (same date as the systems tabs). */
export const AGRO_SINCE = 'En operación desde noviembre de 2026';

/** Questions people search for. Rendered on /agro-erp and published as FAQPage JSON-LD (same text, so both always match). */
export interface AgroFaq {
  readonly q: string;
  readonly a: string;
}

// MARKETING-REVIEW: FAQ
export const AGRO_FAQ: readonly AgroFaq[] = [
  {
    q: '¿Necesito instalar algo?',
    a: 'No. El panel se abre en el navegador y el registro se hace por WhatsApp, que tu personal ya usa.',
  },
  {
    q: '¿Mi personal puede vender o dar de baja animales sin que yo sepa?',
    a: 'No. Una venta o una baja por mortandad pedida por chat queda pendiente hasta que un administrador la aprueba.',
  },
  {
    q: '¿Puedo mandar audios?',
    a: 'Sí. El asistente entiende audios y los números de arete dictados.',
  },
  {
    q: '¿Qué pasa si tengo varios ranchos o socios?',
    a: 'Cada rancho lleva su UPP. Si tienes más de una, el asistente te pregunta a cuál te refieres antes de registrar. Cada persona ve solo las empresas a las que pertenece.',
  },
  {
    q: '¿Me ayuda con SENASICA y SINIIGA?',
    a: 'Lleva tu padrón y valida el arete SINIIGA, la guía de tránsito y las pruebas sanitarias al vender. Los trámites ante SENASICA los sigues haciendo tú.',
  },
  {
    q: '¿Emite facturas?',
    a: 'No. Lee las facturas XML de tus gastos y revisa que estén vigentes en el SAT, pero no timbra.',
  },
  {
    q: '¿Funciona sin internet?',
    a: 'Todavía no. El uso sin conexión está en desarrollo.',
  },
  {
    q: '¿Atienden en todo México?',
    a: 'Por ahora atendemos solo el sureste.',
  },
  {
    q: '¿Cuánto cuesta?',
    a: 'Depende de la cantidad de animales. Escríbenos por WhatsApp y te enviamos la cotización.',
  },
];

export interface AgroFeature {
  readonly title: string;
  readonly text: string;
}

export const AGRO_PAGE = {
  eyebrow: 'SISTEMAS PROPIOS',
  title: 'Agro ERP: tu rancho y tu plantación, al día desde WhatsApp',
  lead:
    'Tu encargado reporta pesos, vacunas, nacimientos o gastos por WhatsApp, con texto o con un audio. Tú ves el hato, sus números y lo que falta por aprobar desde el panel.', // MARKETING-REVIEW
  whoTitle: 'Para quién es',
  who:
    'Para productores del sureste de México con uno o varios ranchos o plantaciones: ganado bovino, ovino y equino, y palma de aceite. Cada rancho lleva su UPP, y cada persona ve solo las empresas a las que pertenece, con su propio rol.', // MARKETING-REVIEW
  livestockTitle: 'Qué hace hoy: ganadería',
  livestock: [
    { title: 'Registro por WhatsApp o chat web', text: 'Pesos, vacunas, tratamientos, nacimientos, empadre, palpaciones, desparasitación, castración, compras y cambios de lote, con texto o audio.' },
    { title: 'Ventas y bajas con tu aprobación', text: 'Lo que pide el personal queda pendiente hasta que el administrador lo aprueba en el panel.' },
    { title: 'Órdenes de venta por lote', text: 'Una sola orden para muchos animales, aunque estén en distintas UPP.' },
    { title: 'Arete SINIIGA y fierro', text: 'Valida el arete, guarda el historial de cambios de arete y avisa de números de fuego repetidos. La cría hereda el fierro de la madre.' },
    { title: 'Padrón de tus UPP', text: 'Superficie, tenencia y censos tal como vienen en tu documento de SENASICA, más alertas de cumplimiento.' },
    { title: 'Revisión sanitaria al vender', text: 'Antes de una venta revisa el arete, la guía de tránsito y las pruebas TB/BR o la constancia de hato libre.' },
    { title: 'Tablero del hato', text: 'Cabezas activas, valor estimado, peso promedio por lote y animales que requieren atención, con vistas de cría, engorda y reproducción.' },
    { title: 'Palpaciones por campaña', text: 'Compara campañas, sigue a las vacas vacías y descarga esas listas en CSV.' },
    { title: 'Gastos y resultado', text: 'Gastos, costo por animal, ingresos por venta y resultado del periodo.' },
    { title: 'Gastos desde la factura', text: 'Adjuntas el XML del CFDI en el chat, el sistema revisa que esté vigente en el SAT y registra el gasto después de que lo confirmas.' },
  ] as readonly AgroFeature[], // MARKETING-REVIEW (feature list)
  palmTitle: 'Qué hace hoy: palma de aceite',
  palm: [
    { title: 'Plantaciones, lotes y filas', text: 'Conteo de plantas vivas por fila, con historial de cada conteo.' },
    { title: 'Gastos por plantación o lote', text: 'Captura en el panel o por chat; los montos solo los ve el administrador.' },
    { title: 'Ventas', text: 'Resumen, kilos vendidos, precio promedio por kilo y comparación de ingresos contra gastos.' },
  ] as readonly AgroFeature[], // MARKETING-REVIEW (feature list)
  includesTitle: 'Qué incluye el servicio',
  includes: [
    'Alta de tus ranchos, UPP y hato inicial',
    'Carga de tu padrón',
    'Capacitación para ti y tu personal',
    'Alojamiento del sistema y respaldo diario',
    `Soporte por ${SUPPORT_CONTACT}`,
  ], // MARKETING-REVIEW (service scope)
  pricingModel: 'Se cobra por servicio, según la cantidad de animales.', // MARKETING-REVIEW (pricing model, no amounts)
  excludesTitle: 'No incluye',
  excludes: ['Lectores RFID', 'Aretes', 'Celulares', 'Trámites ante SENASICA'], // MARKETING-REVIEW (service scope)
  faqTitle: 'Preguntas frecuentes',
  roadmapTitle: 'En desarrollo',
  roadmapIntro: 'Estas funciones están en desarrollo todavía; no forman parte del servicio actual:', // MARKETING-REVIEW
  roadmap: [
    'Lectura de aretes con lector RFID',
    'Uso sin conexión a internet',
    'Ventas de palma desde la factura XML',
  ], // MARKETING-REVIEW (in-development list)
  suiteText: 'El Agro ERP es parte de los sistemas propios de Hosting3M, junto al ERP hotelero y Jornada.', // MARKETING-REVIEW
  suiteLink: 'Ver el portafolio',
  ctaTitle: 'Pide la cotización para tu rancho',
  ctaText: 'Cuéntanos cuántos animales y cuántos ranchos tienes, y te enviamos la cotización por WhatsApp.', // MARKETING-REVIEW
} as const;

/** Admin panel mock for /agro-erp (fictitious data, labeled "Ejemplo ilustrativo"). No money figures. */
export const AGRO_PANEL_MOCK = {
  title: 'Resumen del hato',
  company: 'Rancho Demo',
  label: 'Pantalla de ejemplo del panel del Agro ERP, Rancho Demo: resumen del hato, palpaciones, autorizaciones pendientes y tablero de palma',
  stats: [
    { label: 'Cabezas activas', value: '248', note: '', warn: false },
    { label: 'Peso promedio', value: '386', note: 'kg', warn: false },
    { label: 'Por aprobar', value: '2', note: 'solicitudes', warn: true },
  ],
  palpation: {
    title: 'Palpaciones · campaña reciente',
    rows: [
      { label: 'Palpadas', value: '64', tone: 'plain' },
      { label: 'Preñadas', value: '41 · 64 %', tone: 'ok' },
      { label: 'Vacías', value: '23 · 36 %', tone: 'warn' },
    ],
  },
  approvals: {
    title: 'Autorizaciones pendientes',
    rows: [
      { animal: 'VACA · BOVINO', event: 'Venta', by: 'Pedido por WhatsApp' },
      { animal: 'BORREGA · OVINO', event: 'Baja por mortandad', by: 'Pedido por chat web' },
    ],
    actions: ['Aprobar', 'Rechazar'],
  },
  palm: {
    title: 'Palma · Plantación Demo',
    rows: [
      { label: 'Lotes activos', value: '6' },
      { label: 'Plantas vivas', value: '1,652 de 1,700' },
      { label: 'Faltantes', value: '48 · 2.8 %' },
    ],
  },
} as const;

export const AGRO_PANEL_SECTION = {
  title: 'Así lo ve el administrador', // MARKETING-REVIEW
  text: 'El hato por lote y categoría, los resultados de palpación, lo que falta por aprobar y el estado de tus plantaciones, sin abrir una hoja de cálculo.', // MARKETING-REVIEW
} as const;
