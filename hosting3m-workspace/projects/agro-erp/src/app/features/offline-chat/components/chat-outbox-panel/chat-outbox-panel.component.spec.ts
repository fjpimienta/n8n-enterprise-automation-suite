import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChatOutboxItem } from '../../models/chat-outbox.model';
import { OfflineChatService } from '../../services/offline-chat.service';
import { ChatOutboxPanelComponent } from './chat-outbox-panel.component';

const item = (id: string, over: Partial<ChatOutboxItem> = {}): ChatOutboxItem => ({
  id, user: 'ana', id_company: 7, text: `mensaje ${id}`, capturedAt: '2026-12-28T15:00:00Z', capturedDay: '2026-12-28',
  status: 'pending', sendingAt: null, schemaVersion: 1, ...over,
});

describe('ChatOutboxPanelComponent', () => {
  let fixture: ComponentFixture<ChatOutboxPanelComponent>;
  const chat = {
    enabled: signal(true), online: signal(true), items: signal<ChatOutboxItem[]>([]), isLoading: signal(false),
    isFromEarlierDay: vi.fn(), refresh: vi.fn().mockResolvedValue(undefined), sendSaved: vi.fn().mockResolvedValue(true),
    discardSaved: vi.fn().mockResolvedValue(true), editSaved: vi.fn().mockResolvedValue(true),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    chat.enabled.set(true); chat.online.set(true); chat.items.set([]); chat.isLoading.set(false);
    chat.isFromEarlierDay.mockReturnValue(false);
    TestBed.configureTestingModule({ imports: [ChatOutboxPanelComponent], providers: [{ provide: OfflineChatService, useValue: chat }] });
    fixture = TestBed.createComponent(ChatOutboxPanelComponent);
  });

  const el = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  const button = (text: string) => Array.from(el().querySelectorAll('button')).find(b => b.textContent?.trim() === text);
  const openPanel = () => el().querySelector<HTMLButtonElement>('[data-testid="outbox-pill"]')!.click();

  it('renders nothing when the feature is off, even with saved messages', () => {
    chat.enabled.set(false); chat.online.set(false); chat.items.set([item('1')]);
    expect(el().querySelector('button')).toBeNull();
  });

  it('is hidden online with nothing saved and shows the offline state', () => {
    expect(el().querySelector('button')).toBeNull();
    chat.online.set(false);
    expect(el().textContent).toContain('Sin conexión');
  });

  it('offers to send only the oldest pending message and announces it', () => {
    const sending = vi.fn();
    fixture.componentInstance.sending.subscribe(sending);
    chat.items.set([item('1'), item('2')]);
    openPanel();
    expect(el().querySelectorAll('[data-testid="outbox-send"]')).toHaveLength(1);
    button('Enviar')!.click();
    expect(chat.sendSaved).toHaveBeenCalledWith('1');
    expect(sending).toHaveBeenCalledOnce();
  });

  it('asks before resending an unconfirmed message', () => {
    chat.items.set([item('1', { status: 'unconfirmed' })]);
    openPanel();
    button('Reenviar')!.click();
    expect(chat.sendSaved).not.toHaveBeenCalled();
    button('Sí, reenviar')!.click();
    expect(chat.sendSaved).toHaveBeenCalledWith('1');
  });

  it('retries without asking when the server recognizes the message', () => {
    chat.items.set([item('1', { status: 'unconfirmed', safeRetry: true })]);
    openPanel();
    button('Reintentar')!.click();
    expect(chat.sendSaved).toHaveBeenCalledWith('1');
  });

  it('says that a message of an earlier day keeps its date', () => {
    chat.isFromEarlierDay.mockReturnValue(true);
    chat.items.set([item('1')]);
    openPanel();
    expect(el().textContent).toContain('con la fecha en que lo escribiste');
    expect(button('Enviar')).toBeDefined();
  });

  it('asks before deleting and cannot send offline', () => {
    chat.online.set(false);
    chat.items.set([item('1')]);
    openPanel();
    expect(button('Enviar')!.disabled).toBe(true);
    button('Borrar')!.click();
    expect(chat.discardSaved).not.toHaveBeenCalled();
    button('Sí, borrar')!.click();
    expect(chat.discardSaved).toHaveBeenCalledWith('1');
  });
});
