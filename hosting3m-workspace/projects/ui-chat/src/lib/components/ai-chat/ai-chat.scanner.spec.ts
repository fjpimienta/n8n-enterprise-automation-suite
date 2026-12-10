import {
  ApplicationRef,
  EnvironmentInjector,
  createComponent,
  provideZonelessChangeDetection,
  Signal,
  signal,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';
import { TenantService } from 'core-auth';
import { AiChatComponent } from './ai-chat.component';
import { AiService } from '../../services/ai.service';
import { CHAT_CONFIG_TOKEN } from '../../tokens/chat.token';
import { CHAT_SCANNER_TOKEN } from '../../tokens/chat-scanner.token';
import { ChatScanner, ChatScannerError, ChatScannerStatus } from '../../interfaces/chat-scanner';

class FakeScanner implements ChatScanner {
  readonly status = signal<ChatScannerStatus>('disconnected');
  readonly error = signal<ChatScannerError | null>(null);
  readonly scan$ = new Subject<string>();
  connect = vi.fn(async () => undefined);
  connectBluetooth: (() => Promise<void>) | undefined = vi.fn(async () => undefined);
  disconnect: (() => Promise<void>) | undefined = vi.fn(async () => undefined);
  manuallyDisconnected: Signal<boolean> | undefined = signal(false);
  autoConnect = vi.fn(async () => undefined);
}

function create(scanner: FakeScanner | null) {
  TestBed.configureTestingModule({
    providers: [
      AiService,
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: TenantService, useValue: { activeTenant: () => ({ id_company: 7 }) } },
      {
        provide: CHAT_CONFIG_TOKEN,
        useValue: {
          apiUrl_ai: 'http://localhost:test/chat',
          title: 'T',
          logoUrl: '',
          primaryColor: '',
        },
      },
      ...(scanner ? [{ provide: CHAT_SCANNER_TOKEN, useValue: scanner }] : []),
    ],
  });
  const fixture = TestBed.createComponent(AiChatComponent);
  fixture.componentInstance.isOpen.set(true);
  fixture.detectChanges();
  return { fixture, cmp: fixture.componentInstance, http: TestBed.inject(HttpTestingController) };
}

/** The connect actions; the disconnect action has its own test id. */
const CONNECT_BUTTONS = '.btn-rfid:not([data-testid="rfid-disconnect"])';

const TAG = '900255004141903';

describe('AiChatComponent RFID reader', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows no reader controls without a scanner provider', () => {
    const { fixture } = create(null);
    expect(fixture.nativeElement.querySelector('[data-testid=rfid-status]')).toBeNull();
  });

  it('tries the already granted reader on start, without a gesture', () => {
    const scanner = new FakeScanner();
    create(scanner);
    expect(scanner.autoConnect).toHaveBeenCalledTimes(1);
    expect(scanner.connect).not.toHaveBeenCalled();
  });

  it('shows the connect button only when the reader can be connected', () => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.btn-rfid')).not.toBeNull();

    scanner.status.set('connected');
    fixture.detectChanges();
    expect(el.querySelector(CONNECT_BUTTONS)).toBeNull();
    expect(el.querySelector('[data-testid=rfid-status]')?.textContent).toContain('conectado');
  });

  it.each([
    ['connected', '✔'],
    ['connecting', '…'],
    ['disconnected', '○'],
    ['unsupported', '⚠'],
    ['error', '⚠'],
  ] as const)('shows a non-color cue for %s (icon %s) and exposes the state', (status, icon) => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    scanner.status.set(status);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const iconEl = el.querySelector('.rfid-icon') as HTMLElement;
    expect(iconEl.textContent?.trim()).toBe(icon);
    expect(iconEl.getAttribute('aria-hidden')).toBe('true');
    expect(el.querySelector('.rfid-text')?.getAttribute('data-state')).toBe(status);
  });

  it('prefixes errors with the word "Error" so they are not conveyed by color alone', () => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    scanner.status.set('error');
    scanner.error.set({ code: 'port-busy', message: 'busy' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.rfid-text')?.textContent?.trim()).toMatch(/^Error: /);
    scanner.status.set('disconnected');
    scanner.error.set(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.rfid-text')?.textContent?.trim()).not.toMatch(/^Error/);
  });

  it('keeps the connect button a real, focusable button with a text label', () => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    const btn = fixture.nativeElement.querySelector('.btn-rfid') as HTMLButtonElement;
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.type).toBe('button');
    expect(btn.tabIndex).toBe(0);
    expect(btn.textContent?.trim()).toBe('Conectar lector');
    btn.focus();
    expect(document.activeElement).toBe(btn);
  });

  it('shows no USB-only wording for any reader state', () => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    for (const code of ['no-port-selected', 'device-unplugged', 'port-busy', 'bluetooth-unsupported']) {
      scanner.status.set('disconnected');
      scanner.error.set({ code, message: code });
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[data-testid=rfid-status]')?.textContent).not.toMatch(/cable|USB/i);
    }
  });

  it('offers a second "Conectar por Bluetooth" action next to the first, both real buttons', () => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('.btn-rfid')) as HTMLButtonElement[];
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Conectar lector', 'Conectar por Bluetooth']);
    for (const b of buttons) {
      expect(b.type).toBe('button');
      expect(b.tabIndex).toBe(0);
    }
  });

  it('the Bluetooth action calls connectBluetooth() from the click and never connect()', () => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    (fixture.nativeElement.querySelector('[data-testid=rfid-connect-bluetooth]') as HTMLButtonElement).click();
    expect(scanner.connectBluetooth).toHaveBeenCalledTimes(1);
    expect(scanner.connect).not.toHaveBeenCalled();
  });

  it('hides the Bluetooth action when the host scanner has no second transport', () => {
    const scanner = new FakeScanner();
    scanner.connectBluetooth = undefined;
    const { fixture } = create(scanner);
    expect(fixture.nativeElement.querySelector('[data-testid=rfid-connect-bluetooth]')).toBeNull();
    expect(fixture.nativeElement.querySelector('.btn-rfid')).not.toBeNull();
  });

  it('hides both actions while connected or when Web Serial is unsupported', () => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    for (const status of ['connected', 'connecting', 'unsupported'] as const) {
      scanner.status.set(status);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector(CONNECT_BUTTONS)).toBeNull();
    }
  });

  it('shows "Desconectar lector" only while connected and only if the host offers disconnect()', () => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    const button = () =>
      fixture.nativeElement.querySelector('[data-testid=rfid-disconnect]') as HTMLButtonElement | null;
    expect(button()).toBeNull();
    for (const status of ['connecting', 'error', 'unsupported'] as const) {
      scanner.status.set(status);
      fixture.detectChanges();
      expect(button()).toBeNull();
    }
    scanner.status.set('connected');
    fixture.detectChanges();
    expect(button()?.tagName).toBe('BUTTON');
    expect(button()?.type).toBe('button');
    expect(button()?.textContent?.trim()).toBe('Desconectar lector');

    const bare = new FakeScanner();
    bare.disconnect = undefined;
    bare.status.set('connected');
    TestBed.resetTestingModule();
    const other = create(bare);
    expect(other.fixture.nativeElement.querySelector('[data-testid=rfid-disconnect]')).toBeNull();
  });

  it('the disconnect button calls disconnect() from the click', () => {
    const scanner = new FakeScanner();
    scanner.status.set('connected');
    const { fixture } = create(scanner);
    (fixture.nativeElement.querySelector('[data-testid=rfid-disconnect]') as HTMLButtonElement).click();
    expect(scanner.disconnect).toHaveBeenCalledTimes(1);
  });

  it('shows a neutral, non-error text after a manual disconnect and offers both connect buttons', () => {
    const scanner = new FakeScanner();
    scanner.manuallyDisconnected = signal(true);
    const { fixture } = create(scanner);
    const bar = fixture.nativeElement.querySelector('[data-testid=rfid-status]') as HTMLElement;
    expect(bar.textContent).toContain('Lector desconectado. Usa un botón para volver a conectarlo.');
    expect(bar.textContent).not.toContain('Error');
    expect(bar.querySelector('.rfid-text')?.getAttribute('data-state')).toBe('disconnected');
    expect(bar.querySelectorAll('button').length).toBe(2);
  });

  it('connect button calls connect() from the click', () => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    (fixture.nativeElement.querySelector('.btn-rfid') as HTMLButtonElement).click();
    expect(scanner.connect).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['unsupported', 'unsupported', 'Chrome o Edge'],
    ['error', 'permission-denied', 'Permiso denegado'],
    ['disconnected', 'no-port-selected', 'ningún lector'],
    ['error', 'bluetooth-unsupported', 'Bluetooth no disponible'],
    ['error', 'port-busy', 'en uso'],
    ['disconnected', 'device-unplugged', 'desconectado'],
    ['error', 'read-failed', 'Error al leer'],
  ] as const)('shows an explicit message for %s / %s', (status, code, text) => {
    const scanner = new FakeScanner();
    const { fixture } = create(scanner);
    scanner.status.set(status);
    scanner.error.set({ code, message: code });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid=rfid-status]')?.textContent).toContain(
      text,
    );
  });

  it('puts a scanned tag in the draft without sending it', () => {
    const scanner = new FakeScanner();
    const { cmp, http } = create(scanner);
    scanner.scan$.next(TAG);
    expect(cmp.userInput).toBe(TAG);
    scanner.scan$.next('900255004141904');
    expect(cmp.userInput).toBe(`${TAG} 900255004141904`);
    http.expectNone(() => true);
  });

  it('keeps the text already typed and separates the tag', () => {
    const scanner = new FakeScanner();
    const { cmp } = create(scanner);
    cmp.userInput = 'peso del animal';
    scanner.scan$.next(TAG);
    expect(cmp.userInput).toBe(`peso del animal ${TAG}`);
  });

  it('ignores scans while the chat is closed', () => {
    const scanner = new FakeScanner();
    const { cmp } = create(scanner);
    cmp.isOpen.set(false);
    scanner.scan$.next(TAG);
    expect(cmp.userInput).toBe('');
  });

  it('ignores anything that is not exactly 15 digits', () => {
    const scanner = new FakeScanner();
    const { cmp } = create(scanner);
    for (const bad of ['', '12345', `${TAG}1`, '90025500414190x', `${TAG}\n`])
      scanner.scan$.next(bad);
    expect(cmp.userInput).toBe('');
  });

  it('leaves the scan to another focused text field', () => {
    const scanner = new FakeScanner();
    const { cmp } = create(scanner);
    const other = document.createElement('input');
    document.body.appendChild(other);
    other.focus();
    scanner.scan$.next(TAG);
    expect(cmp.userInput).toBe('');
    other.remove();
  });

  it('sends only the typed text with the existing contract (no tenant field added by the scan)', async () => {
    const scanner = new FakeScanner();
    const { cmp, http } = create(scanner);
    scanner.scan$.next(TAG);
    const sent = cmp.send();
    const req = http.expectOne('http://localhost:test/chat');
    expect(Object.keys(req.request.body).sort()).toEqual(['chatInput', 'sessionId', 'tenant_id']);
    expect(req.request.body.chatInput).toBe(TAG);
    req.flush({ output: 'ok' });
    await sent;
  });
});

describe('AiChatComponent RFID draft refresh (zoneless)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows a scanned tag in the focused input without blur or manual detectChanges', async () => {
    const scanner = new FakeScanner();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        AiService,
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TenantService, useValue: { activeTenant: () => ({ id_company: 7 }) } },
        {
          provide: CHAT_CONFIG_TOKEN,
          useValue: {
            apiUrl_ai: 'http://localhost:test/chat',
            title: 'T',
            logoUrl: '',
            primaryColor: '',
          },
        },
        { provide: CHAT_SCANNER_TOKEN, useValue: scanner },
      ],
    });
    // Mounted on the ApplicationRef (not a ComponentFixture): only signals and markForCheck
    // schedule a render, exactly like the zoneless host app.
    const host = document.createElement('div');
    document.body.appendChild(host);
    const ref = createComponent(AiChatComponent, {
      environmentInjector: TestBed.inject(EnvironmentInjector),
      hostElement: host,
    });
    const appRef = TestBed.inject(ApplicationRef);
    appRef.attachView(ref.hostView);
    ref.instance.isOpen.set(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const input = host.querySelector('input[type=text].form-control') as HTMLInputElement;
    input.focus();

    scanner.scan$.next(TAG); // emitted outside any template event, like the serial read loop
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(input.value).toBe(TAG);
    expect(document.activeElement).toBe(input);
    expect((host.querySelector('.btn-primary') as HTMLButtonElement).disabled).toBe(false);

    // typing still updates the draft
    input.value = `${TAG} x`;
    input.dispatchEvent(new Event('input'));
    expect(ref.instance.userInput).toBe(`${TAG} x`);
    appRef.detachView(ref.hostView);
    ref.destroy();
    host.remove();
  });
});
