import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { ContactForm } from '../sections/contact-form';
import { AgroErp } from './agro-erp';
import { ArticleJornada2027 } from './article-jornada-2027';
import { HotelErp } from './hotel-erp';
import { Jornada } from './jornada';
import { Portfolio } from './portfolio';
import { Profile } from './profile';

const providers = () => ({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });

describe('Profile page (/fjpimienta)', () => {
  function render() {
    TestBed.configureTestingModule(providers());
    const fixture = TestBed.createComponent(Profile);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the approved content: name, title, location, summary, areas and education', () => {
    const el = render();
    const text = el.textContent ?? '';
    expect(el.querySelector('h1')?.textContent).toContain('Francisco Jesús Pérez Pimienta');
    expect(text).toContain('Ingeniero en Sistemas Computacionales, Maestro en Administración de Proyectos');
    expect(text).toContain('Mérida, Yucatán');
    expect(text).toContain('Fundó Hosting3M en enero de 2020');
    expect(text).toContain('Universidad para la Cooperación Internacional');
    expect(text).toContain('Instituto Tecnológico de Villahermosa');
    expect(el.querySelectorAll('section[aria-labelledby="areas-title"] li')).toHaveLength(6);
    expect(text).not.toContain('TODO_');
  });

  it('has the optimized photo with dimensions and alt, LinkedIn and Facebook, and business contact data', () => {
    const el = render();
    const img = el.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/images/profile-400.webp');
    expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual(['400', '400']);
    expect(img.getAttribute('alt')).toBe('Fotografía de Francisco Jesús Pérez Pimienta');
    const hrefs = Array.from(el.querySelectorAll('a')).map((a) => a.getAttribute('href') ?? '');
    expect(hrefs).toContain('https://www.linkedin.com/in/fjpimienta');
    expect(hrefs).toContain('https://www.facebook.com/fjpimienta/');
    expect(hrefs.some((h) => h.includes('github'))).toBe(false);
    expect(hrefs).toContain('mailto:contacto@hosting3m.com');
    expect(hrefs.some((h) => h.startsWith('tel:'))).toBe(false);
    expect(el.querySelector('[data-testid="profile-company-whatsapp"]')?.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/5219834711729\?/);
    expect(el.textContent).toContain('+52 983 471 1729');
  });

  it('sends sales and consulting to the founder WhatsApp, and labels both numbers', () => {
    const el = render();
    for (const id of ['profile-direct-whatsapp', 'profile-direct-number', 'profile-consulting-whatsapp']) {
      expect(el.querySelector(`[data-testid="${id}"]`)?.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/5219932424002\?text=/);
    }
    const contact = el.querySelector('section[aria-labelledby="contacto-perfil-title"]')?.textContent ?? '';
    expect(contact).toContain('Mi WhatsApp: +52 993 242 4002');
    expect(contact).toContain('WhatsApp de Hosting3M: +52 983 471 1729');
  });

  it('offers consulting with its own WhatsApp text, links to the consulting page and to every service, with no price', () => {
    const el = render();
    const block = el.querySelector('[data-testid="profile-consulting"]')!;
    expect(block.querySelector('h2')?.textContent).toContain('Asesorías');
    expect(block.textContent).toContain('no es asesoría legal, fiscal ni laboral');
    const wa = block.querySelector('[data-testid="profile-consulting-whatsapp"]')!.getAttribute('href')!;
    expect(decodeURIComponent(wa)).toContain('quiero una asesoría');
    expect(block.querySelector('[data-testid="profile-consulting-page"]')?.getAttribute('href')).toBe('/asesoria-tecnologica-merida');
    const services = Array.from(el.querySelectorAll('[data-testid="profile-services"] a')).map((a) => a.getAttribute('href'));
    expect(services).toEqual(['/asesoria-tecnologica-merida', '/paginas-web-merida', '/automatizacion-con-ia', '/vps-administrado', '/jornada', '/erp-hotelero', '/agro-erp']);
    expect(el.textContent).not.toMatch(/\$\s?\d/);
  });

  it('never mentions certifications, employers, language level, courses, GitHub or a personal email', () => {
    const text = render().textContent ?? '';
    expect(text).not.toMatch(/PMP|certific|nivel de ingl|inglés|curso|github|gmail|fjpimienta@/i);
  });
});

@Component({ imports: [Portfolio, ContactForm], template: '<app-portfolio /><app-contact-form />' })
class PortfolioHost {}

describe('Portfolio page', () => {
  function setup() {
    TestBed.configureTestingModule(providers());
    const fixture = TestBed.createComponent(PortfolioHost);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('presents the two own ERPs with their dates, using the shared mocks, and nothing invented', () => {
    const { el } = setup();
    const text = el.textContent ?? '';
    expect(text).toContain('ERP hotelero');
    expect(text).toContain('En operación desde enero de 2026');
    expect(text).toContain('Agro ERP con asistente de IA');
    expect(text).toContain('En operación desde noviembre de 2026');
    expect(text).toContain('Jornada: registro electrónico de jornada laboral');
    expect(el.querySelectorAll('app-demo-mock')).toHaveLength(4); // hotel, agro chat, agro WhatsApp, Jornada
    expect(text).toContain('Ejemplo ilustrativo');
    expect(text).not.toMatch(/Pista de Hielo|TODO_|testimonio|clientes? (satisfechos|activos)|\d+\s*(clientes|usuarios)/i);
    expect(el.querySelector('[style]')).toBeNull();
    expect(el.querySelector('[data-testid="page-agro"]')!.getAttribute('href')).toBe('/agro-erp');
  });

  it('"Pedir demo" preselects the service and prefills the message, replacing its own text but not the visitor\'s', async () => {
    const { fixture, el } = setup();
    const select = el.querySelector<HTMLSelectElement>('#cf-service')!;
    const message = el.querySelector<HTMLTextAreaElement>('#cf-message')!;
    const click = async (id: string) => {
      el.querySelector<HTMLAnchorElement>(`[data-testid="${id}"]`)!.click();
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    await click('demo-hotel');
    expect(select.value).toBe('ERP hotelero (solicitud de demo)');
    expect(message.value).toBe('Quiero una demo del ERP hotelero.');
    await click('demo-agro');
    expect(select.value).toBe('Agro ERP (solicitud de demo)');
    expect(message.value).toBe('Quiero una demo del Agro ERP.');
    message.value += ' Somos tres personas.';
    message.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await click('demo-hotel');
    expect(message.value).toBe('Quiero una demo del Agro ERP. Somos tres personas.');
  });
});

@Component({ imports: [Jornada, ContactForm], template: '<app-jornada /><app-contact-form />' })
class JornadaHost {}

describe('Jornada page (/jornada)', () => {
  function setup() {
    TestBed.configureTestingModule(providers());
    const fixture = TestBed.createComponent(JornadaHost);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the product, the LFT reason, what exists today and what is still in development, with no price', () => {
    const { el } = setup();
    const text = el.textContent ?? '';
    expect(el.querySelector('h1')?.textContent).toContain('Jornada');
    expect(text).toContain('artículo 132');
    // STPS calendar (DOF, Dec 2026): large companies from 1 May 2027; never say it is mandatory for everyone on 1 Jan 2027.
    expect(text).toContain('1 de mayo de 2027');
    expect(text).not.toMatch(/a partir del 1 de enero de 2027, los patrones deben/);
    expect(el.querySelectorAll('section[aria-labelledby="jornada-features"] li')).toHaveLength(9);
    expect(text).toContain('En desarrollo');
    expect(el.querySelectorAll('section[aria-labelledby="jornada-roadmap"] li')).toHaveLength(2);
    expect(el.querySelectorAll('section[aria-labelledby="jornada-faq"] h3')).toHaveLength(14);
    expect(el.querySelectorAll('[data-testid="jornada-includes"] li')).toHaveLength(4);
    expect(el.querySelector('[data-testid="jornada-pricing-model"]')?.textContent).toContain('por persona activa al mes');
    expect(text).toContain('¿Es obligatorio llevar un registro electrónico de la jornada?');
    expect(text).toContain('Ejemplo ilustrativo');
    const page = el.querySelector('app-jornada')!.textContent ?? '';
    // Owner decision 2026-12-17: the pricing model (per active person per month, 12-month contract) may be shown; amounts may not.
    expect(page).not.toMatch(/\$\s?\d|\bMXN\b|\bIVA\b|\d[\d.,]*\s*(pesos|al mes)|TODO_/);
    expect(page).not.toMatch(/clientes? (satisfechos|activos)|testimonio/i);
    expect(el.querySelector('[style]')).toBeNull();
    // Mock screens show the 2027 limit (46 h), never the old 48 h.
    expect(el.querySelector('app-demo-mock')?.textContent).toContain('38.5 / 46 h');
    const panel = el.querySelector('app-jornada-panel-mock')!;
    expect(panel.querySelector('figure[role="img"]')?.getAttribute('aria-label')).toContain('Empresa Demo');
    expect(panel.textContent).toContain('Límite semanal: 46 h');
    expect(panel.textContent).toContain('Reporte PDF');
  });

  it('tells each company size when the register becomes mandatory and offers WhatsApp with that size', () => {
    const { fixture, el } = setup();
    const result = () => el.querySelector('[data-testid="calendar-result"]')!.textContent ?? '';
    expect(result()).toContain('Elige una opción');
    expect(el.querySelector('[data-testid="calendar-whatsapp"]')).toBeNull();
    const pick = (id: string) => {
      el.querySelector<HTMLInputElement>(`[data-testid="calendar-${id}"]`)!.click();
      fixture.detectChanges();
    };
    pick('grande');
    expect(result()).toContain('1 de mayo de 2027');
    const wa = decodeURIComponent(el.querySelector('[data-testid="calendar-whatsapp"]')!.getAttribute('href') ?? '');
    expect(wa).toContain('251 o más personas');
    pick('mediana');
    expect(result()).toContain('1 de enero de 2029');
    pick('pequena');
    expect(result()).toContain('1 de enero de 2030');
    pick('micro');
    expect(result()).toContain('quedan exentos');
    expect(result()).toContain('46 horas');
  });

  it('asks for the price by WhatsApp and prefills the contact form with the Jornada service', async () => {
    const { fixture, el } = setup();
    const price = el.querySelector<HTMLAnchorElement>('[data-testid="jornada-price"]')!;
    expect(decodeURIComponent(price.getAttribute('href') ?? '')).toContain('precio de Jornada');
    el.querySelector<HTMLAnchorElement>('[data-testid="jornada-contact"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(el.querySelector<HTMLSelectElement>('#cf-service')!.value).toBe('Jornada (solicitud de información)');
    expect(el.querySelector<HTMLTextAreaElement>('#cf-message')!.value).toBe('Quiero información y el precio de Jornada para mi empresa.');
  });
});

describe('Article: registro electrónico de jornada 2027', () => {
  function render() {
    TestBed.configureTestingModule(providers());
    const fixture = TestBed.createComponent(ArticleJornada2027);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('quotes the law, shows the weekly-limit table, links to /jornada and cites the official decree', () => {
    const el = render();
    const text = el.textContent ?? '';
    expect(el.querySelector('h1')?.textContent).toContain('a quién le toca y desde cuándo');
    expect(el.querySelector('blockquote')?.textContent).toContain('Registrar de manera electrónica la jornada laboral de cada persona trabajadora');
    const [calendar, hours] = Array.from(el.querySelectorAll('tbody'));
    expect(Array.from(calendar.querySelectorAll('tr')).map((r) => r.firstElementChild?.textContent?.trim())).toEqual(['1 de mayo de 2027', '1 de enero de 2029', '1 de enero de 2030']);
    expect(Array.from(hours.querySelectorAll('tr')).map((r) => r.lastElementChild?.textContent?.trim())).toEqual(['48', '46', '44', '42', '40']);
    expect(text).toContain('1 a 10 personas');
    expect(text).toContain('250 a 5,000');
    expect(el.querySelector('[data-testid="article-jornada"]')!.getAttribute('href')).toBe('/jornada');
    const hrefs = Array.from(el.querySelectorAll('a')).map((a) => a.getAttribute('href') ?? '');
    expect(hrefs).toContain('https://www.diputados.gob.mx/LeyesBiblio/ref/lft/LFT_ref52_01may26.pdf');
    expect(hrefs).toContain('https://dof.gob.mx/nota_detalle.php?codigo=5807804');
    expect(text).toContain('no sustituye la asesoría');
    expect(text).not.toMatch(/\$\s?\d|\bMXN\b|\bIVA\b|TODO_/);
    expect(el.querySelector('[style]')).toBeNull();
  });
});

@Component({ imports: [AgroErp, ContactForm], template: '<app-agro-erp /><app-contact-form />' })
class AgroHost {}

describe('Agro ERP page (/agro-erp)', () => {
  function setup() {
    TestBed.configureTestingModule(providers());
    const fixture = TestBed.createComponent(AgroHost);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows livestock and palm features, the service, what is in development and the FAQ, with no price or client data', () => {
    const { el } = setup();
    const text = el.textContent ?? '';
    expect(el.querySelector('h1')?.textContent).toContain('Agro ERP');
    expect(text).toContain('En operación desde noviembre de 2026');
    expect(el.querySelectorAll('section[aria-labelledby="agro-livestock"] li')).toHaveLength(10);
    expect(el.querySelectorAll('section[aria-labelledby="agro-palm"] li')).toHaveLength(3);
    expect(el.querySelectorAll('section[aria-labelledby="agro-roadmap"] li')).toHaveLength(3);
    expect(el.querySelectorAll('section[aria-labelledby="agro-faq"] h3')).toHaveLength(9);
    expect(el.querySelectorAll('[data-testid="agro-includes"] li')).toHaveLength(5);
    expect(el.querySelectorAll('[data-testid="agro-excludes"] li')).toHaveLength(4);
    expect(el.querySelector('[data-testid="agro-pricing-model"]')?.textContent).toContain('cantidad de animales');
    // Unfinished features are only listed under "En desarrollo", never as current ones.
    const roadmap = el.querySelector('section[aria-labelledby="agro-roadmap"]')!.textContent ?? '';
    expect(roadmap).toContain('lector RFID');
    expect(roadmap).toContain('sin conexión');
    const today = (el.querySelector('section[aria-labelledby="agro-livestock"]')!.textContent ?? '') + (el.querySelector('section[aria-labelledby="agro-palm"]')!.textContent ?? '');
    expect(today).not.toMatch(/RFID|sin conexión|timbra/i);
    expect(text).toContain('Ejemplo ilustrativo');
    // The shared WhatsApp mock shows a fictitious expense amount ($580); the price rule applies to the page copy around it.
    const pageEl = el.querySelector('app-agro-erp')!.cloneNode(true) as HTMLElement;
    pageEl.querySelectorAll('app-demo-mock').forEach((m) => m.remove());
    const page = pageEl.textContent ?? '';
    // Owner decision 2026-12-17: the pricing model (by number of animals) may be shown; amounts and usage figures may not.
    expect(page).not.toMatch(/\$\s?\d|\bMXN\b|\bIVA\b|\d[\d.,]*\s*(pesos|al mes)|TODO_/);
    expect(page).not.toMatch(/clientes? (satisfechos|activos)|testimonio|\d+\s*(ranchos|clientes|productores)|Pista de Hielo|El Palomar|Bendici|Catazaja|gmail/i);
    expect(el.querySelector('[style]')).toBeNull();
    const panel = el.querySelector('app-agro-panel-mock')!;
    expect(panel.querySelector('figure[role="img"]')?.getAttribute('aria-label')).toContain('Rancho Demo');
    expect(panel.textContent).toContain('Autorizaciones pendientes');
  });

  it('asks for a quote by WhatsApp and prefills the contact form with the Agro ERP service', async () => {
    const { fixture, el } = setup();
    const price = el.querySelector<HTMLAnchorElement>('[data-testid="agro-price"]')!;
    expect(price.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\d+\?text=/);
    expect(decodeURIComponent(price.getAttribute('href') ?? '')).toContain('precio del Agro ERP');
    el.querySelector<HTMLAnchorElement>('[data-testid="agro-contact"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(el.querySelector<HTMLSelectElement>('#cf-service')!.value).toBe('Agro ERP (solicitud de demo)');
    expect(el.querySelector<HTMLTextAreaElement>('#cf-message')!.value).toBe('Quiero una demo del Agro ERP.');
  });
});

@Component({ imports: [HotelErp, ContactForm], template: '<app-hotel-erp /><app-contact-form />' })
class HotelHost {}

describe('Hotel ERP page (/erp-hotelero)', () => {
  function setup() {
    TestBed.configureTestingModule(providers());
    const fixture = TestBed.createComponent(HotelHost);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the features, the service, and the FAQ, with no price or client data', () => {
    const { el } = setup();
    const text = el.textContent ?? '';
    expect(el.querySelector('h1')?.textContent).toContain('ERP hotelero');
    expect(text).toContain('En operación desde enero de 2026');
    expect(el.querySelectorAll('section[aria-labelledby="hotel-features"] li')).toHaveLength(16);
    // Every listed feature is in production (2026-12-18), so the page has no "En desarrollo" section.
    expect(text).not.toContain('En desarrollo');
    expect(el.querySelectorAll('section[aria-labelledby="hotel-faq"] h3')).toHaveLength(8);
    expect(el.querySelectorAll('[data-testid="hotel-includes"] li')).toHaveLength(4);
    expect(el.querySelectorAll('[data-testid="hotel-excludes"] li')).toHaveLength(4);
    // What the code does not do is stated as excluded, never as a current feature.
    const excludes = el.querySelector('[data-testid="hotel-excludes"]')!.textContent ?? '';
    expect(excludes).toContain('CFDI');
    expect(excludes).toContain('Booking');
    const today = el.querySelector('section[aria-labelledby="hotel-features"]')!.textContent ?? '';
    expect(today).not.toMatch(/CFDI|timbra|Booking|Airbnb|WhatsApp|asistente/i);
    for (const feature of ['Conciliación bancaria', 'Cierre de mes', 'Bitácora de cambios', 'Tablero de limpieza']) expect(today).toContain(feature);
    expect(text).toContain('Ejemplo ilustrativo');
    // The shared hotel mock shows fictitious amounts; the price rule applies to the page copy around it.
    const pageEl = el.querySelector('app-hotel-erp')!.cloneNode(true) as HTMLElement;
    pageEl.querySelectorAll('app-demo-mock').forEach((m) => m.remove());
    const page = pageEl.textContent ?? '';
    expect(page).not.toMatch(/\$\s?\d|\bMXN\b|\d[\d.,]*\s*(pesos|al mes)|TODO_/);
    expect(page).not.toMatch(/clientes? (satisfechos|activos)|testimonio|\d+\s*(hoteles|clientes)|San Jos|Catazaja|Pista de Hielo|El Palomar|gmail/i);
    expect(el.querySelector('[style]')).toBeNull();
  });

  it('asks for a demo by WhatsApp and prefills the contact form with the hotel ERP service', async () => {
    const { fixture, el } = setup();
    const price = el.querySelector<HTMLAnchorElement>('[data-testid="hotel-price"]')!;
    expect(price.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\d+\?text=/);
    expect(decodeURIComponent(price.getAttribute('href') ?? '')).toContain('ERP hotelero');
    el.querySelector<HTMLAnchorElement>('[data-testid="hotel-contact"]')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect(el.querySelector<HTMLSelectElement>('#cf-service')!.value).toBe('ERP hotelero (solicitud de demo)');
    expect(el.querySelector<HTMLTextAreaElement>('#cf-message')!.value).toBe('Quiero una demo del ERP hotelero.');
  });
});
