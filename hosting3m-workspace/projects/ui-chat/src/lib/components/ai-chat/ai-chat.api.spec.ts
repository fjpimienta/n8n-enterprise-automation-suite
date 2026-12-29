import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TenantService } from 'core-auth';
import { AiChatComponent } from './ai-chat.component';
import { AiService } from '../../services/ai.service';
import { CHAT_CONFIG_TOKEN } from '../../tokens/chat.token';
import { parseChatMarkdown } from '../../utils/chat-markdown.util';
import { readableTextOn } from '../../utils/contrast.util';

const URL_AI = 'http://localhost:test/chat';

@Component({
  standalone: true,
  imports: [AiChatComponent],
  template: '<lib-ai-chat [sessionId]="id" [(isOpen)]="open" (onMessageSent)="sent.push($event)" (onClose)="closed = closed + 1" />',
})
class HostComponent {
  id = 'host-1';
  open = signal(true);
  sent: string[] = [];
  closed = 0;
}

function create(primaryColor = '#6c9a40') {
  TestBed.configureTestingModule({
    providers: [
      AiService, provideHttpClient(), provideHttpClientTesting(),
      { provide: TenantService, useValue: { activeTenant: () => ({ id_company: 7 }) } },
      { provide: CHAT_CONFIG_TOKEN, useValue: { apiUrl_ai: URL_AI, title: 'T', logoUrl: '', primaryColor } },
    ],
  });
  const fixture = TestBed.createComponent(HostComponent);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  const chat = fixture.debugElement.children[0].componentInstance as AiChatComponent;
  return { fixture, el, chat, host: fixture.componentInstance, http: TestBed.inject(HttpTestingController) };
}

describe('AiChatComponent public API (#1038)', () => {
  it('opens from the host, sends with its session id and reports what was sent', async () => {
    const { el, chat, host, http } = create();
    expect(el.querySelector('.chat-window')).not.toBeNull();
    chat.userInput = 'hola';
    await chat.send();
    expect(http.expectOne(URL_AI).request.body.sessionId).toBe('host-1');
    expect(host.sent).toEqual(['hola']);
  });

  it('reports closing once and updates the host', () => {
    const { chat, host } = create();
    chat.toggleChat();
    expect([host.closed, host.open()]).toEqual([1, false]);
    chat.toggleChat();
    expect([host.closed, host.open()]).toEqual([1, true]);
  });

  it('shows bold text and lists, and HTML from the assistant as plain text', async () => {
    const { fixture, el, chat, http } = create();
    chat.userInput = '**mío**';
    await chat.send();
    http.expectOne(URL_AI).flush({ output: 'Hay **2** libres:\n- <img src=x onerror=alert(1)>\n- **<script>x</script>**' });
    fixture.detectChanges();
    const bot = [...el.querySelectorAll('.chat-bubble.bot')].at(-1)!;
    expect([...bot.querySelectorAll('strong')].map(e => e.textContent)).toEqual(['2', '<script>x</script>']);
    expect(bot.querySelectorAll('li')).toHaveLength(2);
    expect(bot.querySelector('img, script')).toBeNull();
    expect(bot.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(el.querySelector('.chat-bubble.user .message-content')!.textContent!.trim()).toBe('**mío**');
  });

  it('applies the configured color with a readable text color', () => {
    const style = (create().el.querySelector('lib-ai-chat') as HTMLElement).style;
    expect(style.getPropertyValue('--primary-color')).toBe('#6c9a40');
    expect(style.getPropertyValue('--on-primary-color')).toBe('#1a1a1a');
  });

  it('keeps the default colors without a configured color', () => {
    const style = (create('').el.querySelector('lib-ai-chat') as HTMLElement).style;
    expect(style.getPropertyValue('--primary-color')).toBe('');
    expect(style.getPropertyValue('--on-primary-color')).toBe('');
  });
});

describe('parseChatMarkdown', () => {
  const types = (text: string) => parseChatMarkdown(text).map(b => b.type);

  it('groups list lines and keeps the numbers as written', () => {
    expect(types('Uno\n\n- a\n- b\n1. c\n2. d\n5. e')).toEqual(['text', 'ul', 'ol', 'ol']);
    expect(parseChatMarkdown('5. e')[0]).toMatchObject({ type: 'ol', start: 5 });
  });

  it('leaves unpaired markers, amounts and dates alone', () => {
    for (const text of ['a ** b', '2 * 3 * 4', '**abierto', '-5 kg', '2026-12-29']) {
      expect(parseChatMarkdown(text)).toEqual([{ type: 'text', segments: [{ text, bold: false }] }]);
    }
  });

  it('shows a heading in bold', () => {
    expect(parseChatMarkdown('### Resumen')).toEqual([{ type: 'text', segments: [{ text: 'Resumen', bold: true }] }]);
  });
});

describe('readableTextOn', () => {
  it('picks the text with more contrast, or nothing when the color is not hex', () => {
    expect(readableTextOn('#206bc4')).toBe('#ffffff');
    expect(readableTextOn('#6c9a40')).toBe('#1a1a1a');
    expect(readableTextOn('#fff')).toBe('#1a1a1a');
    expect(readableTextOn('green')).toBeNull();
  });
});
