import { whatsappTextFor } from './whatsapp-button';

describe('WhatsApp floating button text', () => {
  it('uses the page topic, ignoring query, fragment and trailing slash', () => {
    expect(whatsappTextFor('/jornada?utm_source=x#faq')).toContain('Jornada');
    expect(whatsappTextFor('/erp-hotelero/')).toContain('ERP hotelero');
    expect(whatsappTextFor('/agro-erp')).toContain('Agro ERP');
  });

  it('falls back to the generic text', () => {
    expect(whatsappTextFor('/')).toBe('Hola, quiero información sobre sus servicios.');
    expect(whatsappTextFor('/aviso-de-privacidad')).toBe('Hola, quiero información sobre sus servicios.');
  });
});
