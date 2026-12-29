/**
 * Hotel ERP: own product for independent hotels, in operation. Copy for the /erp-hotelero page.
 * Rules: no client names and no usage figures, no price (visitors request it by WhatsApp or the contact form), and features still in
 * development are listed as such, without dates or promises. Every "Qué hace hoy" item is backed by code in projects/hotel-erp
 * (evidence table in the analysis document of 2026-12-17). Not claimed because the code does not do it: CFDI stamping, online card
 * payments, OTA or channel-manager sync, and an assistant that writes bookings (the hotel MCP tools are read-only).
 * The mock is the shared "Hotel Demo" screen with fictitious data, labeled "Ejemplo ilustrativo".
 */
import { SUPPORT_CONTACT } from '../core/business';
import { whatsappLink } from '../core/site.config';
import { SERVICE_LABELS } from './service-labels';

/** Pre-filled WhatsApp text for the demo and quote request (the site never shows the price). */
export const HOTEL_WHATSAPP_TEXT = 'Hola, quiero una demo y el precio del ERP hotelero para mi hotel.';

export const HOTEL_CTA = {
  price: { label: 'Pedir demo por WhatsApp', href: whatsappLink(HOTEL_WHATSAPP_TEXT) },
  contact: { label: 'Pedir información', service: SERVICE_LABELS.demoHotel, message: 'Quiero una demo del ERP hotelero.' },
  page: { label: 'Conocer el ERP hotelero', path: '/erp-hotelero' },
} as const;

/** Status line of the page (same date as the systems tabs). */
export const HOTEL_SINCE = 'En operación desde enero de 2026';

/** Questions people search for. Rendered on /erp-hotelero and published as FAQPage JSON-LD (same text, so both always match). */
export interface HotelFaq {
  readonly q: string;
  readonly a: string;
}

export const HOTEL_FAQ: readonly HotelFaq[] = [
  {
    q: '¿Para qué tipo de hotel es?',
    a: 'Para hoteles independientes, posadas y hoteles boutique que quieren dejar la libreta y las hojas de cálculo. No tiene un límite de habitaciones.',
  },
  {
    q: '¿Necesito instalar algo?',
    a: 'No. Se abre en el navegador de la computadora, la tablet o el celular, y se puede instalar en el celular como una app.',
  },
  {
    q: '¿Puedo usarlo desde el celular?',
    a: 'Sí. Puedes ver tus habitaciones, registrar un check-in o reportar una falla desde el teléfono.',
  },
  {
    q: '¿Emite facturas CFDI?',
    a: 'No. Marca qué estancias requieren factura y calcula IVA e ISH en la cotización, pero el timbrado lo haces en tu sistema de facturación.',
  },
  {
    q: '¿Se conecta con Booking o Airbnb?',
    a: 'No. Las reservas que llegan por esos canales se capturan en el sistema.',
  },
  {
    q: '¿Cobra con tarjeta en línea?',
    a: 'No. Registra cada pago con su método (efectivo, tarjeta o transferencia); el cobro lo haces con tu terminal o tu banco.',
  },
  {
    q: '¿Quién ve la caja y los indicadores?',
    a: 'Solo el administrador. Recepción opera habitaciones, reservas, huéspedes y mantenimiento.',
  },
  {
    q: '¿Cuánto cuesta?',
    a: 'Escríbenos por WhatsApp con el número de habitaciones de tu hotel y te enviamos la cotización.',
  },
];

export interface HotelFeature {
  readonly title: string;
  readonly text: string;
}

export const HOTEL_PAGE = {
  eyebrow: 'SISTEMAS PROPIOS',
  title: 'ERP hotelero: la operación de tu hotel en un solo lugar',
  lead:
    'Habitaciones, reservas, check-in y check-out, mantenimiento, inventario, caja e indicadores. Tu recepción lo usa en la computadora y tú lo revisas desde el celular.',
  whoTitle: 'Para quién es',
  who:
    'Para hoteles independientes, posadas y hoteles boutique que hoy llevan las reservas en una libreta, una hoja de cálculo o el chat. Recepción y administración trabajan sobre la misma información, cada quien con su rol.',
  featuresTitle: 'Qué hace hoy',
  features: [
    { title: 'Tus habitaciones de un vistazo', text: 'Libre, ocupada, sucia o en mantenimiento, con las llegadas y salidas del día.' },
    { title: 'Calendario sin reservas cruzadas', text: 'Una fila por habitación. Si mueves una reserva, el sistema revisa que no choque con otra.' },
    { title: 'De cotización a reserva', text: 'La cotización se confirma con el pago total; con un anticipo queda como prerreserva. Puedes extender una estancia y el saldo se recalcula.' },
    { title: 'Check-in en minutos', text: 'Datos del huésped, fechas, anticipo o pago completo, y método de pago: efectivo, tarjeta o transferencia.' },
    { title: 'Grupos y empresas', text: 'Un solo pago se reparte entre varias habitaciones del mismo cliente.' },
    { title: 'Cotizaciones en PDF', text: 'Presupuesto o comprobante, con desglose de IVA e ISH cuando el huésped pide factura.' },
    { title: 'Cargos extra', text: 'Horas extra u otros cargos con su motivo, cobrados al momento o al salir.' },
    { title: 'Revisión de habitación', text: 'Lista de control de 24 puntos: limpieza, baño, equipo y seguridad.' },
    { title: 'Mantenimiento', text: 'Reporta una falla con su prioridad; la habitación queda bloqueada hasta que se repara.' },
    { title: 'Inventario por habitación', text: 'Televisores, aires, muebles y blancos, con estado, costo y ubicación en habitación o bodega.' },
    { title: 'Caja y gastos', text: 'Ingresos y gastos por día, semana, mes o año, con reporte en PDF.' },
    { title: 'Indicadores', text: 'Ocupación, tarifa promedio (ADR) y RevPAR, comparados con el periodo anterior.' },
    { title: 'Conciliación bancaria', text: 'Saldos de efectivo y banco, conciliados con el estado de cuenta.' },
    { title: 'Cierre de mes', text: 'Nadie modifica cobros ni gastos de un mes cerrado.' },
    { title: 'Bitácora de cambios', text: 'Queda registro de los cambios en cobros, caja y gastos.' },
    { title: 'Tablero de limpieza', text: 'Las habitaciones por limpiar, ordenadas por urgencia.' },
  ] as readonly HotelFeature[],
  includesTitle: 'Qué incluye el servicio',
  includes: [
    'Alta de tus habitaciones, tipos y usuarios',
    'Capacitación para recepción y administración',
    'Alojamiento del sistema y respaldo diario',
    `Soporte por ${SUPPORT_CONTACT}`,
  ],
  pricingModel: 'Te enviamos la cotización según el número de habitaciones de tu hotel.',
  excludesTitle: 'No incluye',
  excludes: [
    'Facturación electrónica (CFDI)',
    'Cobro con tarjeta en línea',
    'Conexión con Booking, Expedia o Airbnb',
    'Computadoras, tablets o celulares',
  ],
  faqTitle: 'Preguntas frecuentes',
  suiteText: 'El ERP hotelero es parte de los sistemas propios de Hosting3M, junto al Agro ERP y Jornada.',
  suiteLink: 'Ver el portafolio',
  ctaTitle: 'Pide una demo para tu hotel',
  ctaText: 'Cuéntanos cuántas habitaciones tienes y te mostramos el sistema con datos de ejemplo.',
} as const;
