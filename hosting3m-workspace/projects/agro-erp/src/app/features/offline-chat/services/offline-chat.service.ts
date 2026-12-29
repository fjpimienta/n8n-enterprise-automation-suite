import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AuthService, SessionScope, TenantService } from 'core-auth';
import { AiService, CHAT_CONFIG_TOKEN, ChatMessage } from 'ui-chat';
import { isSameScope } from '@core/services/offline-session.service';
import { todayInMexicoCity } from '@features/livestock/panel-livestock.util';
import { OFFLINE_CHAT_COMPANIES, isOfflineChatEnabled } from '../offline-chat.config';
import { CHAT_OUTBOX_MAX_ITEMS, CHAT_OUTBOX_MAX_TEXT, ChatOutboxItem } from '../models/chat-outbox.model';
import { ChatDelivery, classifyChatFailure, classifyChatResponse } from '../utils/chat-delivery.util';
import { ChatOutboxStoreService } from './chat-outbox-store.service';
import { ConnectionProbeService } from './connection-probe.service';

const SAVED_MESSAGE = '📴 Sin conexión. Guardé tu mensaje en «Pendientes». Cuando tengas señal, revísalo y envíalo desde ahí.';
const UNKNOWN_MESSAGE = '⚠️ No llegó la respuesta. Tu mensaje quedó en «Pendientes»: toca «Reintentar» cuando tengas señal. No se registra dos veces.';
const FAILED_MESSAGE = '⚠️ El asistente no terminó. Tu mensaje quedó en «Pendientes» como «Sin confirmar»: revisa si se registró antes de reenviarlo.';
const UNKNOWN_UNSAVED_MESSAGE = '⚠️ No pude confirmar si el asistente procesó tu mensaje. Revisa si se registró antes de repetirlo.';
const SESSION_MESSAGE = '🔒 Tu sesión venció. Tu mensaje sigue en «Pendientes»: inicia sesión otra vez para enviarlo.';
const REFUSED_MESSAGE = '⚠️ El servidor no aceptó el mensaje. Sigue en «Pendientes».';

/** While the server says it is still processing the message, ask again this often and this many times (about a minute and a half). */
const RUNNING_RETRY_MS = 5000;
const RUNNING_RETRIES = 18;

/**
 * Agro ERP's chat service: `ui-chat`'s `AiService` plus an outbox for text messages written without a connection.
 * With the feature off for the active company every call goes straight to `AiService`.
 *
 * Nothing is sent by itself: the user reviews and sends each saved message, because the assistant records routine events
 * without asking for confirmation. A message is sent only under the user and company that wrote it. Every message carries an id,
 * and the server runs each id once (migration 129), so repeating the same id is safe.
 */
@Injectable({ providedIn: 'root' })
export class OfflineChatService extends AiService {
  private readonly httpClient = inject(HttpClient);
  private readonly chatConfig = inject(CHAT_CONFIG_TOKEN);
  private readonly auth = inject(AuthService);
  private readonly tenants = inject(TenantService);
  private readonly companies = inject(OFFLINE_CHAT_COMPANIES);
  private readonly store = inject(ChatOutboxStoreService);
  private readonly probe = inject(ConnectionProbeService);

  private readonly _items = signal<ChatOutboxItem[]>([]);
  private readonly _online = signal<boolean>(typeof navigator === 'undefined' || navigator.onLine !== false);
  private refreshSeq = 0;

  /** Saved messages of the current user and company, oldest first. */
  readonly items = this._items.asReadonly();
  readonly online = this._online.asReadonly();
  readonly enabled = computed(() => isOfflineChatEnabled(this.companies, this.tenants.activeTenantId()));

  constructor() {
    super();
    if (typeof window === 'undefined') return;
    const onOnline = () => { this._online.set(true); void this.refresh(); };
    const onOffline = () => this._online.set(false);
    const onVisible = () => { if (document.visibilityState === 'visible') void this.refresh(); };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    const subscriptions = [
      this.auth.sessionEvents$.subscribe(() => this.resetAndRefresh()),
      this.tenants.activeTenantChanges$.subscribe(() => this.resetAndRefresh()),
    ];
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      subscriptions.forEach(s => s.unsubscribe());
    });
    void this.refresh();
  }

  /** Resolves false only when the message was neither sent nor saved: the chat then gives the draft back. */
  override async sendMessage(query: string, file?: File): Promise<boolean> {
    const scope = this.activeScope();
    // Attachments keep the library's behavior: on failure it returns the draft and the file to the user.
    if (file || !scope || !query.trim() || !this.chatConfig.apiUrl_ai) return super.sendMessage(query, file);
    if (this.isLoading()) return false;

    this.isLoading.set(true);
    const bubble = this.say(query, 'user');
    try {
      const sessionOk = this.hasValidSession();
      const reachable = sessionOk && await this.probe.isReachable();
      if (!isSameScope(scope, this.activeScope())) {
        this.unsay(bubble);
        return false;
      }
      const saved = await this.store.add(scope, query, reachable ? 'sending' : 'pending');

      if (!reachable) {
        this.unsay(bubble);
        if (!saved.ok) {
          this.say(this.notSavedText(saved.reason), 'bot');
          return false;
        }
        void this.requestPersistence();
        this.say(sessionOk ? SAVED_MESSAGE : SESSION_MESSAGE, 'bot');
        return true;
      }

      // A device that cannot save must not lose the online chat: it is sent anyway, only without a saved copy.
      const outcome = await this.post(scope, { id: saved.ok ? saved.item.id : crypto.randomUUID(), text: query });
      if (!outcome) {
        this.unsay(bubble);
        if (saved.ok) await this.store.remove(scope, saved.item.id, 'sending');
        return false;
      }
      return await this.settle(scope, saved.ok ? saved.item.id : null, outcome, bubble, 'pending', false);
    } finally {
      this.isLoading.set(false);
      await this.refresh();
    }
  }

  /**
   * Sends one saved message after the user reviewed it. Returns true when a request left the device.
   * An unconfirmed message whose id is not safe to repeat goes out as a new one: the panel asks the user first.
   */
  async sendSaved(id: string): Promise<boolean> {
    const scope = this.activeScope();
    const item = this._items().find(i => i.id === id);
    if (!scope || !item || item.status === 'sending' || this.isLoading()) return false;
    if (item.user !== scope.user || item.id_company !== scope.id_company) return false;

    this.isLoading.set(true);
    try {
      if (!this.hasValidSession()) {
        this.say(SESSION_MESSAGE, 'bot');
        return false;
      }
      if (!await this.probe.isReachable()) {
        this.say('📴 Todavía no hay conexión. Tu mensaje sigue en «Pendientes».', 'bot');
        return false;
      }
      const claimed = await this.store.claim(scope, id, item.status);
      if (!claimed) return false;
      const bubble = this.say(claimed.text, 'user');
      const outcome = await this.post(scope, claimed, ageInSeconds(claimed));
      if (!outcome) {
        this.unsay(bubble);
        await this.store.release(scope, claimed.id, item.status, !!item.safeRetry);
        return false;
      }
      await this.settle(scope, claimed.id, outcome, bubble, item.status, !!item.safeRetry);
      return true;
    } finally {
      this.isLoading.set(false);
      await this.refresh();
    }
  }

  async editSaved(id: string, text: string): Promise<boolean> {
    const scope = this.activeScope();
    const item = this._items().find(i => i.id === id);
    if (!scope || !item) return false;
    const ok = await this.store.updateText(scope, id, text.trim());
    await this.refresh();
    return ok;
  }

  async discardSaved(id: string): Promise<boolean> {
    const scope = this.activeScope();
    const item = this._items().find(i => i.id === id);
    if (!scope || !item) return false;
    const ok = await this.store.remove(scope, id, item.status);
    await this.refresh();
    return ok;
  }

  isFromEarlierDay(item: ChatOutboxItem): boolean {
    return item.capturedDay !== todayInMexicoCity();
  }

  /** Re-reads the saved messages. A slower read of a previous user or company never wins. */
  async refresh(): Promise<void> {
    const seq = ++this.refreshSeq;
    const scope = this.activeScope();
    const rows = scope ? await this.store.list(scope) : [];
    if (seq !== this.refreshSeq || rows === null) return;
    this._items.set(rows);
  }

  private resetAndRefresh(): void {
    this._items.set([]);
    void this.refresh();
  }

  /** Null when the feature is off or the session has no unambiguous user and company (fail-closed). */
  private activeScope(): SessionScope | null {
    if (!this.enabled()) return null;
    try {
      return this.auth.getSessionScope();
    } catch {
      return null;
    }
  }

  private hasValidSession(): boolean {
    try {
      return this.auth.getSessionState() === 'valid';
    } catch {
      return false;
    }
  }

  /**
   * Null = nothing was sent because the user or company changed. The check runs in the same synchronous step as the request:
   * the tenant interceptor reads the ACTIVE company at that moment.
   */
  private async post(scope: SessionScope, message: { id: string; text: string }, capturedAgeSeconds?: number): Promise<ChatDelivery | null> {
    let outcome = await this.postOnce(scope, message, capturedAgeSeconds);
    for (let i = 0; outcome?.kind === 'running' && i < RUNNING_RETRIES; i++) {
      await new Promise(resolve => setTimeout(resolve, RUNNING_RETRY_MS));
      // The first request did leave: after a company change its result is unknown, never "nothing was sent".
      outcome = await this.postOnce(scope, message, capturedAgeSeconds) ?? { kind: 'unknown', text: null };
    }
    return outcome;
  }

  private async postOnce(scope: SessionScope, message: { id: string; text: string }, capturedAgeSeconds?: number): Promise<ChatDelivery | null> {
    if (!isSameScope(scope, this.activeScope())) return null;
    try {
      return classifyChatResponse(await firstValueFrom(this.httpClient.post<unknown>(this.chatConfig.apiUrl_ai, {
        chatInput: message.text,
        messageId: message.id,
        // Only for saved messages, and as an age: the server works out the day, so a wrong clock on the device does not move it.
        ...(capturedAgeSeconds === undefined ? {} : { capturedAgeSeconds }),
        // Same conversation as the messages (and invoices) sent by the library; TypeScript allows this access on purpose.
        sessionId: this['sessionId'],
        tenant_id: scope.id_company,
      })));
    } catch (err) {
      return classifyChatFailure(err);
    }
  }

  private async settle(scope: SessionScope, id: string | null, outcome: ChatDelivery, bubble: ChatMessage,
    before: 'pending' | 'unconfirmed', wasSafe: boolean): Promise<boolean> {
    // `AiService` starts a new conversation when the user or company changes: an answer that arrives later is not shown there.
    const answer = (text: string) => { if (isSameScope(scope, this.activeScope())) this.say(text, 'bot'); };
    if (outcome.kind === 'delivered') {
      if (id) await this.store.remove(scope, id, 'sending');
      answer(outcome.text);
      return true;
    }
    if (outcome.kind === 'not-sent') {
      // A refused resend says nothing about the first attempt: it goes back to the state it had.
      if (id) await this.store.release(scope, id, before, wasSafe);
      this.unsay(bubble);
      answer(outcome.text ?? (id ? REFUSED_MESSAGE : '⚠️ El servidor no aceptó el mensaje.'));
      return !!id;
    }
    const failed = outcome.kind === 'failed';
    if (id) await this.store.release(scope, id, 'unconfirmed', !failed);
    if (failed && outcome.text) answer(outcome.text);
    answer(!id ? UNKNOWN_UNSAVED_MESSAGE : failed ? FAILED_MESSAGE : UNKNOWN_MESSAGE);
    return true;
  }

  private notSavedText(reason: 'full' | 'too-long' | 'unavailable'): string {
    switch (reason) {
      case 'full': return `⚠️ Sin conexión, y ya tienes ${CHAT_OUTBOX_MAX_ITEMS} mensajes pendientes. Envía o borra alguno para guardar más.`;
      case 'too-long': return `⚠️ Sin conexión, y el mensaje es muy largo para guardarlo (máximo ${CHAT_OUTBOX_MAX_TEXT} caracteres).`;
      case 'unavailable': return '⚠️ Sin conexión, y este dispositivo no permitió guardar el mensaje. Tu texto sigue en el cuadro.';
    }
  }

  private say(text: string, sender: ChatMessage['sender']): ChatMessage {
    const message: ChatMessage = { text, sender, timestamp: new Date() };
    this.messages.update(list => [...list, message]);
    return message;
  }

  private unsay(message: ChatMessage): void {
    this.messages.update(list => list.filter(m => m !== message));
  }

  /** Best effort: asks the browser not to evict the saved messages when storage runs low. */
  private async requestPersistence(): Promise<void> {
    try {
      await navigator.storage?.persist?.();
    } catch {
      // optional
    }
  }
}

function ageInSeconds(item: ChatOutboxItem): number {
  return Math.round((Date.now() - Date.parse(item.capturedAt)) / 1000);
}
