import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient } from '@angular/common/http';
import { map, catchError, of, finalize, firstValueFrom } from 'rxjs';
import { CHAT_CONFIG_TOKEN } from '../tokens/chat.token';
import { ChatConfig } from '../interfaces/chat-config';
import { DEFAULT_CHAT_TEXTS } from '../interfaces/chat-texts';
import { AUTH_ENV_CONFIG, AuthService, TenantService } from 'core-auth';
import { checkAttachment, readAsBase64, resolveAttachmentsConfig } from '../utils/attachment.util';
import { ChatSessionOwner, newSessionId, readSessionId, writeSessionId } from '../utils/session-store.util';

export interface ChatMessage {
  text: string;
  sender: 'user' | 'bot';
  timestamp: Date;
  /** Metadata only: file content and Base64 never live in the history. */
  file?: { name: string; type: string; size: number; previewUrl?: string };
}

/** Not `providedIn: 'root'` on purpose: the host provides it together with `CHAT_CONFIG_TOKEN`. */
@Injectable()
export class AiService {
  private http = inject(HttpClient);
  private config = inject(CHAT_CONFIG_TOKEN);
  private tenantService = inject(TenantService);

  private readonly texts = { ...DEFAULT_CHAT_TEXTS, ...this.config.texts };
  /** Hosts without `core-auth` configured (public sites) have no user: their conversation is never stored. */
  private readonly authSession = inject(AUTH_ENV_CONFIG, { optional: true }) ? inject(AuthService) : null;

  private conversationKey = this.currentKey();
  /** Changes with every new conversation; an answer that belongs to an earlier one is dropped. */
  private conversation = 0;
  private sessionId = this.restoreSessionId();

  // Signals
  messages = signal<ChatMessage[]>([this.welcomeMessage()]);
  isLoading = signal<boolean>(false);

  constructor() {
    // Runs inside `setActiveTenant()` and `logout()`: the next user or company never sees or continues this conversation.
    this.tenantService.activeTenantChanges$?.pipe(takeUntilDestroyed()).subscribe(id => {
      if (id !== null && this.currentKey() === this.conversationKey) return; // same user and company, e.g. renamed
      this.startNewConversation();
    });
  }

  /** Clears the messages and starts a conversation the assistant does not relate to the previous one. */
  startNewConversation(): void {
    this.conversation++;
    this.conversationKey = this.currentKey();
    this.sessionId = newSessionId();
    writeSessionId(this.sessionOwner(), this.sessionId);
    this.messages.set([this.welcomeMessage()]);
  }

  /** Continues the conversation `id` chosen by the host (`[sessionId]`). It is not stored: the host owns it. */
  useSession(id: string): void {
    const chosen = id.trim();
    if (chosen) this.sessionId = chosen;
  }

  /**
   * Resolves to true when the message was delivered, false when it was refused or failed
   * (the draft and file can then be offered again by the caller).
   */
  sendMessage(query: string, file?: File): Promise<boolean> {
    // One message at a time: the answer of the first one would otherwise turn off the loading state of the second.
    if (this.isLoading()) return Promise.resolve(false);
    if (file) return this.sendWithFile(query, file);
    if (!query.trim() || !this.config.apiUrl_ai) return Promise.resolve(false);

    const currentTenantId = this.getActiveTenantId();
    if (currentTenantId === null) {
      this.updateChat(this.texts.tenantRequired, 'bot');
      return Promise.resolve(false);
    }

    const conversation = this.conversation;
    this.updateChat(query, 'user');
    this.isLoading.set(true);

    this.http.post<{ output: string }>(this.config.apiUrl_ai, {
      chatInput: query,
      sessionId: this.sessionId,
      tenant_id: currentTenantId
    }).pipe(
      map(response => response?.output || this.texts.emptyResponse),
      catchError(err => {
        console.error('Error AI:', err);
        return of(this.texts.connectionError);
      }),
      finalize(() => this.isLoading.set(false))
    ).subscribe((responseText) => {
      if (conversation === this.conversation) this.updateChat(responseText, 'bot');
    });
    return Promise.resolve(true);
  }

  private async sendWithFile(query: string, file: File): Promise<boolean> {
    const attachments = resolveAttachmentsConfig(this.config.attachments);
    if (!query.trim() || !this.config.apiUrl_ai || !attachments.enabled) return false;

    const currentTenantId = this.getActiveTenantId();
    if (currentTenantId === null) {
      this.updateChat(this.texts.tenantRequired, 'bot');
      return false;
    }

    // Size and type are checked BEFORE reading the file.
    const check = checkAttachment(file, attachments);
    if (!check.ok) {
      this.updateChat(this.texts.attachmentRejected, 'bot');
      return false;
    }

    const userMessage: ChatMessage = {
      text: query,
      sender: 'user',
      timestamp: new Date(),
      file: { name: check.name, type: check.type, size: check.size }
    };
    const conversation = this.conversation;
    this.messages.update(msgs => [...msgs, userMessage]);
    this.isLoading.set(true);

    try {
      // The Base64 lives only in this request scope: no signal, history, storage or log.
      const base64 = await readAsBase64(file, attachments.maxBytes);
      if (conversation !== this.conversation) return false;
      const requestTenantId = this.getActiveTenantId();
      if (requestTenantId === null) {
        this.messages.update(msgs => msgs.filter(m => m !== userMessage));
        this.updateChat(this.texts.tenantRequired, 'bot');
        return false;
      }

      const response = await firstValueFrom(this.http.post<{ output: string }>(this.config.apiUrl_ai, {
        chatInput: query,
        sessionId: this.sessionId,
        tenant_id: requestTenantId,
        file: { name: check.name, type: check.type, size: check.size, base64 }
      }));
      if (conversation === this.conversation) this.updateChat(response?.output || this.texts.emptyResponse, 'bot');
      return true;
    } catch {
      // Deliberately no logging of the error: it must never carry request content.
      if (conversation !== this.conversation) return false;
      this.messages.update(msgs => msgs.filter(m => m !== userMessage));
      this.updateChat(this.texts.attachmentFailed, 'bot');
      return false;
    } finally {
      this.isLoading.set(false);
    }
  }

  private welcomeMessage(): ChatMessage {
    return { text: this.texts.welcome.replace('{title}', () => this.config.title || 'Asistente'), sender: 'bot', timestamp: new Date() };
  }

  /** A page reload in the same tab, with the same user and company, keeps the assistant's memory of the conversation. */
  private restoreSessionId(): string {
    const owner = this.sessionOwner();
    const id = readSessionId(owner) ?? newSessionId();
    writeSessionId(owner, id);
    return id;
  }

  /** Null without a signed-in user or an active company: then nothing is stored. */
  private sessionOwner(): ChatSessionOwner | null {
    // The token carries the e-mail in `user`; `UserPayload` only declares `email`.
    const payload = this.authSession?.currentUser() as { user?: string; email?: string } | null | undefined;
    const user = payload?.user || payload?.email;
    const id_company = this.getActiveTenantId();
    return user && id_company !== null ? { user, id_company } : null;
  }

  private currentKey(): string {
    return JSON.stringify([this.sessionOwner()?.user ?? null, this.getActiveTenantId()]);
  }

  private getActiveTenantId(): number | null {
    const tenantId = this.tenantService.activeTenant()?.id_company;
    return typeof tenantId === 'number' && Number.isSafeInteger(tenantId) && tenantId > 0
      ? tenantId
      : null;
  }

  private updateChat(text: string, sender: 'user' | 'bot') {
    this.messages.update(msgs => [...msgs, { text, sender, timestamp: new Date() }]);
  }
}