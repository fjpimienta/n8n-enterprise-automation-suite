/**
 * Single source of truth for the legal entity, address and opening hours. The footer, the contact section, the
 * terms page and the schema.org JSON-LD all read from here: edit these values only in this file.
 */
export const BUSINESS = {
  legalName: 'Francisco Jesús Pérez Pimienta',
  /** Contact data of the controller (privacy notice, terms, footer). */
  email: 'contacto@hosting3m.com',
  /** One number for messages and calls, both on WhatsApp: link it with `whatsappLink()`, not `tel:`. */
  phone: '983 471 1729',
  /** The founder's own WhatsApp, for sales and consulting. Shown only on /fjpimienta: every other contact, support and legal text uses `phone`. */
  founderPhone: '993 242 4002',
  address: {
    street: 'Calle 12D #895, Fracc. Solana',
    locality: 'Mérida',
    region: 'Yucatán',
    country: 'MX',
  },
  /** Machine-readable (schema.org openingHours), Central Mexico time. */
  openingHours: ['Mo-Fr 09:00-17:00', 'Sa 09:00-14:00'],
  /** Human-readable versions of the same hours. */
  hoursText: 'Lunes a viernes de 9:00 a 17:00 y sábados de 9:00 a 14:00 (hora del Centro de México)',
  hoursShort: 'L-V 9:00-17:00 · Sáb 9:00-14:00',
} as const;

export const BUSINESS_ADDRESS_LINE = `${BUSINESS.address.street}, ${BUSINESS.address.locality}, ${BUSINESS.address.region}`;

/** Support line of the systems (Jornada, ERP hotelero, Agro ERP). */
export const SUPPORT_CONTACT = `WhatsApp al ${BUSINESS.phone}, de lunes a viernes de 9:00 a 17:00`;

/** Date shown in the privacy notice and the terms of service. Change it here only. */
export const LEGAL_LAST_UPDATED = '24 de diciembre de 2026';
