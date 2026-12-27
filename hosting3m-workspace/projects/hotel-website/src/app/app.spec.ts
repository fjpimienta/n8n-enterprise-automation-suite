import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AiService, CHAT_CONFIG_TOKEN } from 'ui-chat';
import { App, ROOM_TYPES } from './app';

// The chat widget in the template needs its configuration (fictional values).
const CHAT_PROVIDERS = [
  AiService,
  { provide: CHAT_CONFIG_TOKEN, useValue: { apiUrl_ai: 'https://example.invalid/ai', logoUrl: 'logo.png', title: 'Test chat', primaryColor: '#000000' } },
];

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [...CHAT_PROVIDERS],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render title', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('De sol a sol');
  });
});

describe('App.submitForm', () => {
  let app: App;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...CHAT_PROVIDERS],
    });
    app = TestBed.createComponent(App).componentInstance;
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  const submit = (body: string | object | null, opts?: { status: number; statusText: string }) => {
    app.submitForm();
    const req = http.expectOne((r) => r.url.endsWith('/lead'));
    req.flush(body, opts);
  };

  it('sets success only for status success with a booking_id', () => {
    submit({ status: 'success', booking_id: 30 });
    expect(app.formStatus()).toBe('success');
    expect(app.isSubmitting()).toBe(false);
  });

  it('sets error on an empty 200 body', () => {
    submit(null);
    expect(app.formStatus()).toBe('error');
    expect(app.isSubmitting()).toBe(false);
  });

  it('sets error on a 200 body without booking_id or with error: true', () => {
    submit({ status: 'success' });
    expect(app.formStatus()).toBe('error');
    app.submitForm();
    http.expectOne((r) => r.url.endsWith('/lead')).flush({ error: true });
    expect(app.formStatus()).toBe('error');
  });

  it('sets error when the endpoint is down (HTTP 500)', () => {
    submit('fail', { status: 500, statusText: 'Server Error' });
    expect(app.formStatus()).toBe('error');
    expect(app.isSubmitting()).toBe(false);
  });
});

describe('App.submitForm results', () => {
  let app: App;
  let http: HttpTestingController;
  let page: () => string;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...CHAT_PROVIDERS],
    });
    const fixture = TestBed.createComponent(App);
    app = fixture.componentInstance;
    app.bookingStep.set(3);
    http = TestBed.inject(HttpTestingController);
    page = () => {
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
      return (fixture.nativeElement.querySelector('#contacto')!.textContent ?? '').replace(/\s+/g, ' ');
    };
  });

  const reject = (status: number, body: object | null) => {
    app.submitForm();
    http.expectOne((r) => r.url.endsWith('/lead')).flush(body, { status, statusText: 'Rejected' });
  };

  it('shows the reason the server gives for a 400, not always the e-mail', () => {
    reject(400, { status: 'error', code: 'CHECKIN_IN_THE_PAST', message: 'La fecha de entrada ya pasó.' });
    expect(page()).toContain('La fecha de entrada ya pasó.');
    expect(page()).toContain('Confirmar Pre-Reserva');
  });

  it('shows a general reason when the 400 has no message', () => {
    reject(400, null);
    expect(page()).toContain('Revisa tus datos e intenta de nuevo.');
  });

  it('says the booking is stored when only the e-mail failed, and does not send it twice', () => {
    reject(422, { status: 'error', code: 'EMAIL_NOT_SENT', message: 'x', booking_id: 41 });
    expect(page()).toContain('Guardamos tu solicitud con el folio 41');
    expect(page()).not.toContain('Confirmar Pre-Reserva');
    app.submitForm();
    http.expectNone((r) => r.url.endsWith('/lead'));
  });

  it('treats a 422 without booking_id as an error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    reject(422, { status: 'error' });
    expect(app.formStatus()).toBe('error');
  });

  it('clears the previous result when another room is chosen', () => {
    reject(409, { status: 'error' });
    expect(app.formStatus()).toBe('sold_out');
    app.selectRoom({ id: 'x', baseGuests: 2, maxGuests: 2, price: 1 });
    expect(app.formStatus()).toBe('idle');
  });
});

describe('App.searchAvailability', () => {
  let app: App;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...CHAT_PROVIDERS],
    });
    app = TestBed.createComponent(App).componentInstance;
    http = TestBed.inject(HttpTestingController);
    app.dates = { checkin: '2099-05-31', checkout: '2099-06-02' };
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  const search = (body: object | null, opts?: { status: number; statusText: string }) => {
    app.searchAvailability();
    http.expectOne((r) => r.url.endsWith('/availability')).flush(body, opts);
  };

  it('never calls n8n while online booking is switched off', () => {
    (app as { bookingEnabled: boolean }).bookingEnabled = false;
    app.searchAvailability();
    http.expectNone((r) => r.url.endsWith('/availability'));
  });

  it('adds up the whole stay, with the extra people of each night', () => {
    app.selectRoom({ id: 'sencilla', baseGuests: 2, maxGuests: 3, price: 500 });
    expect([app.nights, app.stayTotal]).toEqual([2, 1000]);
    app.guest.guests = 3;
    expect(app.stayTotal).toBe(1200);
    app.dates.checkout = '';
    expect(app.stayTotal).toBe(0);
  });

  it('lists the rooms', () => {
    search({ status: 'success', data: [{ type: 'Kingsize', available_count: '3', price: '550.00' }] });
    expect(app.bookingStep()).toBe(2);
    expect(app.availableRoomTypes()[0]).toMatchObject({ id: 'Kingsize', price: 550, availableCount: 3 });
    expect(app.searchError()).toBe('');
  });

  it('names the rooms as the page does', () => {
    search({ status: 'success', data: [
      { type: 'Sencilla', available_count: '3', price: '500.00' },
      { type: 'Suite', available_count: '1', price: '1500.00' },
    ] });
    expect(app.availableRoomTypes()[0]).toMatchObject({ id: 'Sencilla', name: 'Matrimonial', baseGuests: 2, maxGuests: 3 });
    expect(app.availableRoomTypes()[1]).toMatchObject({ id: 'Suite', name: 'Suite', maxGuests: 2 });
  });

  it('offers only the rooms where the party fits, and carries its size to the form', () => {
    search({ status: 'success', data: ['Sencilla', 'Kingsize', 'Doble', 'Triple'].map((type) => ({ type, available_count: '1', price: '1' })) });
    app.travelers.set(4);
    expect(app.fittingRooms().map((room) => [room.name, app.extraFor(room)])).toEqual([['Doble', 0], ['Triple', 0], ['King Size', 1]]);
    app.selectRoom(app.fittingRooms()[0]);
    expect(app.guest.guests).toBe(4);
    expect(app.extraGuestsCount).toBe(0);
    expect(app.guestOptions).toEqual([1, 2, 3, 4, 5, 6]);
    app.selectRoom(app.fittingRooms()[2]);
    expect(app.extraGuestsCount).toBe(1);
  });

  it('tells "no rooms" from a failed search', () => {
    search({ status: 'success', data: [] });
    expect(app.searchError()).toContain('No hay habitaciones disponibles');
    for (const failed of [null, { error: true }]) {
      search(failed);
      expect(app.searchError()).toContain('No pudimos consultar');
      expect(app.isSearching()).toBe(false);
    }
    search({}, { status: 500, statusText: 'Server Error' });
    expect(app.searchError()).toContain('No pudimos consultar');
    expect(app.bookingStep()).toBe(1);
  });

  it('rejects dates out of order without calling n8n', () => {
    expect(app.minCheckout).toBe('2099-06-01');
    app.dates.checkout = app.dates.checkin;
    app.searchAvailability();
    expect(app.searchError()).toContain('después de la llegada');
    app.dates = { checkin: '2020-01-01', checkout: '2020-01-02' };
    app.searchAvailability();
    expect(app.searchError()).toContain('ya pasó');
    http.expectNone((r) => r.url.endsWith('/availability'));
  });
});

describe('App page content', () => {
  function render(bookingEnabled?: boolean): HTMLElement {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...CHAT_PROVIDERS],
    });
    const fixture = TestBed.createComponent(App);
    if (bookingEnabled !== undefined) (fixture.componentInstance as { bookingEnabled: boolean }).bookingEnabled = bookingEnabled;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('links only to sections that exist', () => {
    const el = render();
    const targets = [...el.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')!);
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.filter((target) => !el.querySelector(target))).toEqual([]);
  });

  it('offers the date form and also WhatsApp', () => {
    const contact = render().querySelector('#contacto')!;
    expect(contact.querySelector('form #checkin')).not.toBeNull();
    expect(contact.querySelector('a[href^="https://wa.me/529931092457"]')).not.toBeNull();
    expect(contact.textContent).not.toContain('no está disponible');
  });

  it('offers only WhatsApp when online booking is switched off', () => {
    const contact = render(false).querySelector('#contacto')!;
    expect(contact.querySelector('form')).toBeNull();
    expect(contact.querySelector('a[href^="https://wa.me/529931092457"]')?.textContent).toContain('Consultar por WhatsApp');
  });

  it('does not render the chat while it is disabled', async () => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...CHAT_PROVIDERS],
    });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect(await fixture.getDeferBlocks()).toEqual([]);
    expect(fixture.nativeElement.querySelector('lib-ai-chat')).toBeNull();
  });

  it('does not promise online booking when it is switched off', () => {
    expect(render(false).textContent).not.toMatch(/tiempo real|\d+ Disp\.|Consulta las habitaciones libres/i);
  });
});

describe('App room suggestion', () => {
  it('suggests the cheapest room for each party size, with its rate in the WhatsApp message', () => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...CHAT_PROVIDERS],
    });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const suggested = [...el.querySelectorAll<HTMLButtonElement>('#cotiza button')].map((button) => {
      button.click();
      fixture.detectChanges();
      expect(button.getAttribute('aria-pressed')).toBe('true');
      return el.querySelector('[data-test=suggestion]')!.textContent!.match(/\$(\d+) *(.+?) *por noche/)!.slice(1).reverse().join(' ');
    });
    expect(suggested).toEqual(['Matrimonial 500', 'Matrimonial 500', 'King Size 600', 'Doble 700', 'Triple 900', 'Triple 900']);
    const message = decodeURIComponent(el.querySelector('#cotiza a[href*="Triple"]')!.getAttribute('href')!);
    expect(message).toContain('Triple para 6 personas? Vi la tarifa de $900 MXN por noche');
  });

  it('changes the light, the note and the WhatsApp message with the arrival time', () => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...CHAT_PROVIDERS],
    });
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const note = () => el.querySelector('[data-test=arrival]')!.textContent;
    expect(note()).not.toContain('cargo');
    expect(app.askForRoomUrl).not.toContain(encodeURIComponent('Llegaría'));

    const slider = el.querySelector<HTMLInputElement>('#llegada-hora')!;
    const arriveAt = (hour: number) => {
      slider.value = String(hour);
      slider.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      return [app.arrivalClock(), Number(el.querySelector<HTMLElement>('[data-test=night]')!.style.opacity)];
    };
    expect(arriveAt(12)).toEqual(['12:00 p. m.', 0]);
    expect(note()).toContain('puede haber un cargo');
    expect(arriveAt(15)[0]).toBe('3:00 p. m.');
    expect(note()).not.toContain('cargo');
    expect(arriveAt(24)).toEqual(['12:00 a. m.', 0.6]);
    expect(decodeURIComponent(app.askForRoomUrl)).toContain('Llegaría alrededor de las 12:00 a. m.');
    arriveAt(25);
    expect(decodeURIComponent(app.askForRoomUrl)).toContain('Llegaría alrededor de la 1:00 a. m.');
  });

  it('includes in the rate the same people as n8n', () => {
    // Same numbers as the CASE of "Upsert Guest & Book".
    expect(ROOM_TYPES.map((room) => [room.key, room.baseGuests])).toEqual([['sencilla', 2], ['king', 3], ['doble', 4], ['triple', 6]]);
  });
});

describe('App room options', () => {
  it('draws the icon of every room type the booking flow uses', () => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...CHAT_PROVIDERS],
    });
    const fixture = TestBed.createComponent(App);
    const icons = ['bed', 'user', 'crown', 'users', 'bed-double'];
    fixture.componentInstance.availableRoomTypes.set(icons.map((icon) => ({ id: icon, name: icon, desc: '', price: 1, icon })));
    fixture.componentInstance.bookingStep.set(2);
    fixture.detectChanges();
    const uses: Element[] = [...fixture.nativeElement.querySelectorAll('[data-test=rooms] button svg use')];
    expect(uses.map((use) => use.getAttribute('href'))).toEqual(icons.map((icon) => `images/icons.svg#${icon}`));
  });
});

describe('App success block (booking confirmation)', () => {
  const NEUTRAL_SENTENCE = 'Las instrucciones de pago se envían junto con la confirmación de tu reserva.';

  function renderSuccess(): HTMLElement {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...CHAT_PROVIDERS],
    });
    const fixture = TestBed.createComponent(App);
    fixture.componentInstance.guest.email = 'guest@example.invalid'; // fictional fixture
    fixture.componentInstance.bookingStep.set(3); // the success block lives inside the last booking step
    fixture.componentInstance.formStatus.set('success');
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('tells the guest the payment instructions come with the confirmation', () => {
    const text = renderSuccess().textContent ?? '';
    expect(text.replace(/\s+/g, ' ')).toContain(NEUTRAL_SENTENCE);
    expect(text).toContain('guest@example.invalid');
  });

  it('renders no bank details card: no label, no icon and no account-like number', () => {
    const el = renderSuccess();
    const text = el.textContent ?? '';
    expect(text).not.toMatch(/Datos Bancarios|Pago Directo|CLABE|Titular/i);
    expect(el.querySelector('[data-lucide="building-bank"]')).toBeNull();
    expect(text).not.toMatch(/\d{10,}/);
  });
});
