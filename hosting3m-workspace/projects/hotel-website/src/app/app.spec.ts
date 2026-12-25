import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AiService, CHAT_CONFIG_TOKEN } from 'ui-chat';
import { App } from './app';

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
    expect(compiled.querySelector('h1')?.textContent).toContain('Hello, hotel-website');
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

describe('App page content', () => {
  function render(): HTMLElement {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting(), ...CHAT_PROVIDERS],
    });
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('links only to sections that exist', () => {
    const el = render();
    const targets = [...el.querySelectorAll('a[href^="#"]')].map((a) => a.getAttribute('href')!);
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.filter((target) => !el.querySelector(target))).toEqual([]);
  });

  // Remove these two tests when online booking is enabled again.
  it('offers WhatsApp instead of the date form while online booking is disabled', () => {
    const contact = render().querySelector('#contacto')!;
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

  it('does not promise online availability while the search is disabled', () => {
    expect(render().textContent).not.toMatch(/tiempo real|\d+ Disp\./i);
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
    const uses: Element[] = [...fixture.nativeElement.querySelectorAll('.overflow-y-auto .group svg use')];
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
