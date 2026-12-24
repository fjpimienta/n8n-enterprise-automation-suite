/**
 * Jornada: electronic work-hours register (own product, in pilot). Copy for the systems tab, the mock screen and the /jornada page.
 * Rules: no client names (the pilot client is never named), no price (visitors request it by WhatsApp or the contact form),
 * and features still in development are listed as such, without dates or promises.
 * The mock uses only "Empresa Demo" with fictitious data and is labeled "Ejemplo ilustrativo".
 */
import { SUPPORT_CONTACT } from '../core/business';
import { whatsappLink } from '../core/site.config';
import { SERVICE_LABELS } from './service-labels';

/** Pre-filled WhatsApp text for the price request (the site never shows the price). */
// MARKETING-REVIEW: WhatsApp message
export const JORNADA_WHATSAPP_TEXT = 'Hola, quiero información y el precio de Jornada, el registro electrónico de jornada laboral.';

export const JORNADA_CTA = {
  price: { label: 'Solicitar precio por WhatsApp', href: whatsappLink(JORNADA_WHATSAPP_TEXT) },
  contact: { label: 'Pedir información de Jornada', service: SERVICE_LABELS.jornada, message: 'Quiero información y el precio de Jornada para mi empresa.' },
  page: { label: 'Conocer Jornada', path: '/jornada' },
} as const; // MARKETING-REVIEW (button labels and form message)

/** Status line shared by the tab and the page. */
export const JORNADA_SINCE = 'En piloto con un primer cliente'; // MARKETING-REVIEW

export const JORNADA_MOCK = {
  title: 'Jornada',
  company: 'Empresa Demo',
  site: 'Sede Centro',
  location: '✓ Ubicación verificada',
  clockLabel: 'Hora del servidor',
  clock: '08:57',
  action: 'Marcar entrada',
  today: [
    { label: 'Entrada', value: '08:57' },
    { label: 'Salida', value: '—' },
  ],
  week: { label: 'Esta semana', value: '38.5 / 46 h' },
} as const;

/** Questions people search for. Rendered on /jornada and published as FAQPage JSON-LD (same text, so both always match). */
export interface JornadaFaq {
  readonly q: string;
  readonly a: string;
}

// MARKETING-REVIEW: FAQ (legal answers are general information, not legal advice)
export const JORNADA_FAQ: readonly JornadaFaq[] = [
  {
    q: '¿Qué es el registro electrónico de jornada laboral?',
    a: 'Es el registro, en un sistema electrónico, de la hora de entrada y salida de cada trabajador. Con Jornada, cada persona marca desde el celular o una tablet, y el sistema guarda la hora del servidor y valida la ubicación contra la sede.',
  },
  {
    q: '¿Es obligatorio llevar un registro electrónico de la jornada?',
    a: 'Sí, por etapas según el tamaño de la empresa. La reforma a la Ley Federal del Trabajo agregó la fracción XXXIV al artículo 132, y las disposiciones de la STPS publicadas en diciembre de 2026 fijan las fechas: empresas grandes (251 o más personas) desde el 1 de mayo de 2027, medianas (51 a 250) desde el 1 de enero de 2029 y pequeñas (11 a 50) desde el 1 de enero de 2030. Las microempresas (1 a 10 personas), algunos giros y el personal de confianza quedan exentos, aunque cualquier empresa puede adoptarlo por su cuenta. Para revisar tu caso en particular, consulta a un especialista laboral.',
  },
  {
    q: '¿Jornada sustituye al reloj checador?',
    a: 'Sí: las marcas se hacen desde el celular o una tablet, sin comprar ni instalar un reloj checador. La hora la pone el servidor, no el teléfono.',
  },
  {
    q: '¿Jornada registra la ubicación de mi personal todo el día?',
    a: 'No. La ubicación se registra solo al momento de marcar la entrada o la salida, para validarla contra la sede.',
  },
  {
    q: '¿Quién entrega el aviso de privacidad a los empleados?',
    a: 'Tu empresa. Nosotros te damos el texto del aviso para que lo entregues a tu personal.',
  },
  {
    q: '¿Puedo usarlo en varias sucursales?',
    a: 'Sí. Damos de alta cada sucursal como una sede, y en el panel ves a tu personal por sede.',
  },
  {
    q: '¿Qué pasa si alguien se equivoca al marcar?',
    a: 'La marca original no se edita ni se borra. La corrección queda como un registro nuevo, aprobado por otra persona, y las dos quedan en el historial.',
  },
  {
    q: '¿Cómo ayuda con el límite de horas semanales?',
    a: 'Suma las horas de cada persona en la semana y las compara contra el límite vigente: 48 horas hasta el 31 de diciembre de 2026 y 46 horas desde el 1 de enero de 2027.',
  },
  {
    q: '¿Qué incluye la implementación?',
    a: `Damos de alta tus sedes, a tu personal y las tablets que uses para marcar, y capacitamos a tu equipo. El servicio incluye el alojamiento del sistema, respaldo diario y soporte por ${SUPPORT_CONTACT}.`,
  },
  {
    q: '¿Cuánto tarda la implementación?',
    a: 'La implementación tarda una semana.',
  },
  {
    q: '¿Tengo que comprar equipo?',
    a: 'No necesitas reloj checador. Tu personal marca desde su celular o desde una tablet en la sede; las tablets o celulares los pone la empresa.',
  },
  {
    q: '¿Funciona sin internet?',
    a: 'Todavía no: hoy las marcas necesitan conexión. Las marcas sin internet están en desarrollo.',
  },
  {
    q: '¿Cuánto cuesta?',
    a: 'Se cobra por persona activa al mes, con contrato de 12 meses y precio fijo durante el contrato. Escríbenos por WhatsApp o desde el formulario de contacto y te enviamos la cotización para tu empresa.',
  },
  {
    q: '¿Qué pasa con mis datos si cancelo?',
    a: 'Te entregamos los datos de tu empresa en archivos CSV en 30 días.',
  },
];

export interface JornadaFeature {
  readonly title: string;
  readonly text: string;
}

export const JORNADA_PAGE = {
  eyebrow: 'SISTEMAS PROPIOS',
  title: 'Jornada: registro electrónico de jornada laboral',
  lead:
    'Tu personal marca entrada y salida desde el celular o una tablet. La hora la pone el servidor, la ubicación se valida contra la sede y ningún registro se puede alterar.', // MARKETING-REVIEW
  whyTitle: '¿Por qué ahora?',
  why: [
    'La reforma a la Ley Federal del Trabajo agrega la fracción XXXIV al artículo 132, y la STPS ya fijó el calendario: el registro electrónico de la jornada será obligatorio para las empresas grandes (251 o más personas) desde el 1 de mayo de 2027, para las medianas desde el 1 de enero de 2029 y para las pequeñas desde el 1 de enero de 2030.',
    'La misma reforma reduce poco a poco el límite semanal, y eso sí aplica a todas las empresas: 48 horas hasta el 31 de diciembre de 2026 y 46 horas desde el 1 de enero de 2027. Llevar el registro desde ahora te ayuda a cuidar ese límite y a que tu empresa llegue preparada a su fecha.',
  ], // MARKETING-REVIEW (legal wording: confirm with the owner)
  articleLink: 'Lee la nota completa: a quién le toca y desde cuándo',
  legalNote: 'Información general; no sustituye la asesoría de un especialista laboral.', // MARKETING-REVIEW
  featuresTitle: 'Qué hace hoy',
  features: [
    { title: 'Marcas desde celular o tablet', text: 'Entrada y salida en un toque, sin reloj checador.' },
    { title: 'Hora del servidor', text: 'La hora de cada marca la pone el servidor, no el teléfono del empleado.' },
    { title: 'Ubicación validada', text: 'Cada marca se compara contra la ubicación de la sede.' },
    { title: 'Registros que no se alteran', text: 'Nada se edita ni se borra: una corrección queda como un registro nuevo, aprobado por otra persona.' },
    { title: 'Panel para administradores', text: 'Gráficas, personal por sede y reportes en PDF y CSV.' },
    { title: 'Control del límite semanal', text: 'Horas acumuladas por persona contra el límite vigente: 48 h hasta 2026 y 46 h desde 2027.' },
    { title: 'Turnos y horarios', text: 'Asigna a cada persona su turno y su horario de trabajo.' },
    { title: 'Altas desde el panel', text: 'Das de alta a tu personal desde el panel de administración.' },
    { title: 'Entrada con huella o rostro', text: 'Cada persona inicia sesión con la huella o el rostro de su propio celular (passkeys).' },
  ] as readonly JornadaFeature[], // MARKETING-REVIEW (feature list)
  includesTitle: 'Qué incluye el servicio',
  includes: [
    'Implementación: alta de tus sedes, de tu personal y de las tablets',
    'Capacitación para tu equipo',
    'Alojamiento del sistema y respaldo diario',
    `Soporte por ${SUPPORT_CONTACT}`,
  ], // MARKETING-REVIEW (service scope)
  pricingModel: 'Se cobra por persona activa al mes, con contrato de 12 meses y precio fijo durante el contrato.', // MARKETING-REVIEW (pricing model, no amounts)
  excludesTitle: 'No incluye',
  excludes: ['Tablets ni celulares', 'Integración con tu sistema de nómina'], // MARKETING-REVIEW (service scope)
  faqTitle: 'Preguntas frecuentes',
  roadmapTitle: 'En desarrollo',
  roadmapIntro: 'Estas funciones están en desarrollo todavía; no forman parte del servicio actual:', // MARKETING-REVIEW
  roadmap: [
    'Marcas sin conexión a internet',
    'Integración con WhatsApp',
  ], // MARKETING-REVIEW (in-development list)
  suiteText: 'Jornada es parte de los sistemas propios de Hosting3M, junto al ERP hotelero y el Agro ERP.', // MARKETING-REVIEW
  suiteLink: 'Ver el portafolio',
  ctaTitle: 'Pide el precio para tu empresa',
  ctaText: 'Escríbenos por WhatsApp o desde el formulario de contacto y te enviamos la cotización.', // MARKETING-REVIEW
} as const;

/** Admin panel mock for /jornada (fictitious data, labeled "Ejemplo ilustrativo"). Same figures as the social media image. */
export const JORNADA_PANEL_MOCK = {
  title: 'Panel del administrador',
  company: 'Empresa Demo',
  label: 'Pantalla de ejemplo del panel del administrador de Jornada, Empresa Demo',
  stats: [
    { label: 'En sede ahora', value: '18', note: 'de 21', warn: false },
    { label: 'Horas esta semana', value: '612', note: '', warn: false },
    { label: 'Correcciones', value: '2', note: 'por aprobar', warn: true },
  ],
  chartLabel: 'Horas por día',
  /** Bar heights as literal Tailwind classes (no inline styles: the CSP and a page test forbid them); `peak` marks the busiest day. */
  bars: [
    { day: 'L', barClass: 'h-[70px]', peak: false },
    { day: 'M', barClass: 'h-[81px]', peak: false },
    { day: 'M', barClass: 'h-[76px]', peak: false },
    { day: 'J', barClass: 'h-[90px]', peak: true },
    { day: 'V', barClass: 'h-[66px]', peak: false },
    { day: 'S', barClass: 'h-[32px]', peak: false },
  ],
  limitTitle: 'Límite semanal: 46 h',
  people: [
    { name: 'Carlos R.', hours: '38.5', barClass: 'w-[84%]', warn: false },
    { name: 'María P.', hours: '44.0', barClass: 'w-[96%]', warn: true },
  ],
  exports: ['Reporte PDF', 'Exportar CSV'],
} as const;

export const JORNADA_PANEL_SECTION = {
  title: 'Así lo ve el administrador', // MARKETING-REVIEW
  text: 'Quién está en sede, las horas de la semana, las correcciones por aprobar y quién se acerca al límite semanal. Los reportes se descargan en PDF y CSV.', // MARKETING-REVIEW
} as const;

/** Company-size bands of the STPS calendar (same dates as the FAQ and the 2027 article). */
export interface JornadaSizeBand {
  readonly id: 'micro' | 'pequena' | 'mediana' | 'grande';
  readonly label: string;
  readonly result: string;
  readonly detail: string;
  readonly whatsappSize: string;
}

// MARKETING-REVIEW: calculator copy (legal wording: general information, not legal advice)
export const JORNADA_CALENDAR = {
  title: '¿Cuándo le toca a tu empresa?',
  intro: 'Elige cuántas personas trabajan en tu empresa y te decimos desde cuándo es obligatorio el registro electrónico de la jornada.',
  legend: 'Personas que trabajan en tu empresa',
  prompt: 'Elige una opción para ver tu fecha.',
  hoursNote: 'El límite de 46 horas a la semana aplica a todas las empresas desde el 1 de enero de 2027.',
  legalNote: 'Información general. Algunos giros y el personal de confianza quedan exentos; para revisar tu caso, consulta a un especialista laboral.',
  cta: 'Pedir información por WhatsApp',
  bands: [
    {
      id: 'grande',
      label: '251 o más',
      result: 'Obligatorio desde el 1 de mayo de 2027',
      detail: 'Tu empresa está en la primera etapa. Conviene empezar a registrar antes de esa fecha para llegar con el sistema probado.',
      whatsappSize: '251 o más personas',
    },
    {
      id: 'mediana',
      label: '51 a 250',
      result: 'Obligatorio desde el 1 de enero de 2029',
      detail: 'Tienes tiempo para implementarlo con calma, y mientras tanto te ayuda a cuidar el límite de 46 horas.',
      whatsappSize: 'entre 51 y 250 personas',
    },
    {
      id: 'pequena',
      label: '11 a 50',
      result: 'Obligatorio desde el 1 de enero de 2030',
      detail: 'Mientras llega tu fecha, el registro te ayuda a cuidar el límite de 46 horas de cada persona.',
      whatsappSize: 'entre 11 y 50 personas',
    },
    {
      id: 'micro',
      label: '1 a 10',
      result: 'Tu empresa queda exenta del registro electrónico',
      detail: 'Las microempresas no están obligadas, pero cualquier empresa puede llevar el registro por su cuenta y cuidar el límite de 46 horas.',
      whatsappSize: 'de 1 a 10 personas',
    },
  ] as readonly JornadaSizeBand[],
} as const;

/** WhatsApp text for the calculator: says the company size so the first reply can already be specific. */
export function jornadaCalendarWhatsappText(band: JornadaSizeBand): string {
  return `Hola, mi empresa tiene ${band.whatsappSize} y quiero información y el precio de Jornada.`;
}
