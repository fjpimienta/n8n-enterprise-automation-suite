import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { AuthService, SessionScope, TenantService } from 'core-auth';
import { environment } from '@env/environment';
import { isSameScope } from '@core/services/offline-session.service';
import { isCompanyInRollout } from '@core/utils/company-rollout.util';
import { ConnectionProbeService } from '@features/offline-chat/services/connection-probe.service';
import { OFFLINE_CAPTURE_COMPANIES, OFFLINE_LIVESTOCK_CAPTURE_COMPANIES } from '../offline-capture.config';
import { CAPTURE_MAX_ITEMS, CaptureDraft, CaptureItem, CaptureOutcome, CaptureQuestion } from '../models/capture.model';
import { CaptureDelivery, classifyCaptureFailure, classifyCaptureResponse } from '../utils/capture-delivery.util';
import { CaptureStoreService } from './capture-store.service';

/** Shorter than CAPTURE_SENDING_STALE_MS: an attempt always ends before the record can be taken again. */
const SEND_TIMEOUT_MS = 45_000;

const SAVED_OFFLINE = 'Sin conexión: quedó en «Pendientes». Cuando tengas señal, revísalo y envíalo.';
const SAVED_SESSION = 'Tu sesión venció: quedó en «Pendientes». Inicia sesión otra vez para enviarlo.';
const STILL_OFFLINE = 'Todavía no hay conexión. Tus registros siguen en «Pendientes».';
const UNCONFIRMED = 'No llegó la respuesta: quedó en «Pendientes». Reintenta cuando tengas señal; no se registra dos veces.';
const UNCONFIRMED_UNSAVED = 'No llegó la respuesta y este dispositivo no pudo guardarlo. Revisa si se registró antes de capturarlo otra vez.';
const SCOPE_CHANGED = 'Cambió la sesión o la empresa. Vuelve a abrir la pantalla.';

/**
 * Records captured without a connection. Each one gets an id, and the server records each id once (migrations 130 and 131), so
 * sending it again after a lost answer never duplicates it. Nothing is sent by itself: what stays on the device waits for the user, and it is
 * sent only under the user and company that captured it, with a valid session.
 */
@Injectable({ providedIn: 'root' })
export class OfflineCaptureService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly tenants = inject(TenantService);
  private readonly companies = inject(OFFLINE_CAPTURE_COMPANIES);
  private readonly livestockCompanies = inject(OFFLINE_LIVESTOCK_CAPTURE_COMPANIES);
  private readonly store = inject(CaptureStoreService);
  private readonly probe = inject(ConnectionProbeService);

  private readonly _items = signal<CaptureItem[]>([]);
  private readonly _busy = signal(false);
  private refreshSeq = 0;

  /** Records of the current user and company still on this device, oldest first. */
  readonly items = this._items.asReadonly();
  readonly busy = this._busy.asReadonly();
  readonly enabled = computed(() => isCompanyInRollout(this.companies, this.tenants.activeTenantId()));
  /** The livestock forms use this service only when both lists include the company. */
  readonly livestockEnabled = computed(() => this.enabled() && isCompanyInRollout(this.livestockCompanies, this.tenants.activeTenantId()));

  constructor() {
    if (typeof window === 'undefined') return;
    const onOnline = () => void this.refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') void this.refresh(); };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    const reset = () => { this._items.set([]); void this.refresh(); };
    const subscriptions = [this.auth.sessionEvents$.subscribe(reset), this.tenants.activeTenantChanges$.subscribe(reset)];
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
      subscriptions.forEach(s => s.unsubscribe());
    });
    void this.refresh();
  }

  /** Records it now when there is a connection; otherwise it stays on the device. The answer is always final for the form. */
  async submit(draft: CaptureDraft): Promise<CaptureOutcome> {
    const scope = this.activeScope();
    if (!scope) return { kind: 'refused', message: SCOPE_CHANGED };
    return this.exclusive(async () => {
      const sessionOk = this.hasValidSession();
      const reachable = sessionOk && await this.probe.isReachable();
      if (!isSameScope(scope, this.activeScope())) return { kind: 'refused', message: SCOPE_CHANGED };

      const saved = await this.store.add(scope, draft, reachable ? 'sending' : 'pending');
      if (!reachable) {
        if (!saved.ok) return { kind: 'refused', message: notSavedText(saved.reason) };
        void navigator.storage?.persist?.().catch(() => undefined);
        return sessionOk ? { kind: 'saved', reason: 'offline', message: SAVED_OFFLINE } : { kind: 'saved', reason: 'session', message: SAVED_SESSION };
      }

      // A device that cannot save must not lose the online capture: it is sent anyway, only without a saved copy.
      const delivery = await this.post(scope, saved.ok ? saved.item : { ...draft, id: crypto.randomUUID(), accepted: [] });
      if (!saved.ok || delivery === null || delivery.kind === 'rejected' || delivery.kind === 'failed') {
        // The form is still open with what the user typed: nothing is left behind on the device.
        if (saved.ok) await this.store.remove(scope, saved.item.id, 'sending');
        if (delivery === null) return { kind: 'refused', message: SCOPE_CHANGED };
        if (delivery.kind === 'recorded') return delivery;
        return { kind: 'refused', message: delivery.kind === 'unknown' ? UNCONFIRMED_UNSAVED : delivery.message };
      }
      return this.settle(scope, saved.item.id, delivery, 'pending');
    });
  }

  /** Sends one saved record. `accept` is the server's question the user just answered with yes. */
  async send(id: string, accept?: CaptureQuestion): Promise<CaptureOutcome> {
    return this.exclusive(async () => {
      const blocked = await this.cannotSend();
      return blocked ?? this.sendOne(id, accept);
    });
  }

  /** Sends, one by one, the records the server has not questioned. Stops at the first one without an answer. */
  async sendAll(): Promise<{ recorded: number; stopped: string | null }> {
    let recorded = 0;
    const last = await this.exclusive(async () => {
      const blocked = await this.cannotSend();
      if (blocked) return blocked;
      for (const { id } of this.readyItems()) {
        const outcome = await this.sendOne(id);
        if (outcome.kind === 'recorded') recorded++;
        // A question or a rejection is about that record only; anything else would fail for the next ones too.
        else if (outcome.kind === 'refused' || !['question', 'rejected'].includes(outcome.reason)) return outcome;
        await this.refresh();
      }
      return null;
    });
    return { recorded, stopped: last && last.kind !== 'recorded' ? last.message : null };
  }

  /** Records that can be sent without another decision of the user. */
  readyItems(): CaptureItem[] {
    return this._items().filter(i => i.status !== 'sending' && !i.notice);
  }

  async update(id: string, draft: CaptureDraft): Promise<boolean> {
    const scope = this.activeScope();
    const ok = !!scope && await this.store.update(scope, id, draft);
    await this.refresh();
    return ok;
  }

  async discard(id: string): Promise<boolean> {
    const scope = this.activeScope();
    const item = this._items().find(i => i.id === id);
    const ok = !!scope && !!item && await this.store.remove(scope, id, item.status);
    await this.refresh();
    return ok;
  }

  /** Re-reads the records. A slower read of a previous user or company never wins. */
  async refresh(): Promise<void> {
    const seq = ++this.refreshSeq;
    const scope = this.activeScope();
    const rows = scope ? await this.store.list(scope) : [];
    if (seq === this.refreshSeq && rows) this._items.set(rows);
  }

  private async sendOne(id: string, accept?: CaptureQuestion): Promise<CaptureOutcome> {
    const scope = this.activeScope();
    const before = this._items().find(i => i.id === id)?.status === 'unconfirmed' ? 'unconfirmed' : 'pending';
    const claimed = scope && await this.store.claim(scope, id, accept);
    if (!scope || !claimed) return { kind: 'refused', message: 'Este registro ya no está disponible. Vuelve a abrir la lista.' };
    const delivery = await this.post(scope, claimed);
    if (delivery === null) {
      await this.store.release(scope, id, before, claimed.notice);
      return { kind: 'refused', message: SCOPE_CHANGED };
    }
    return this.settle(scope, id, delivery, before);
  }

  private async settle(scope: SessionScope, id: string, delivery: CaptureDelivery, before: 'pending' | 'unconfirmed'): Promise<CaptureOutcome> {
    switch (delivery.kind) {
      case 'recorded':
        await this.store.remove(scope, id, 'sending');
        return delivery;
      case 'unknown':
        await this.store.release(scope, id, 'unconfirmed', null);
        return { kind: 'saved', reason: 'unconfirmed', message: UNCONFIRMED };
      case 'question':
        await this.store.release(scope, id, 'pending', { message: delivery.message, question: delivery.question });
        return { kind: 'saved', reason: 'question', message: delivery.message };
      case 'rejected':
        await this.store.release(scope, id, 'pending', { message: delivery.message });
        return { kind: 'saved', reason: 'rejected', message: delivery.message };
      case 'failed':
        // Not about the data: it goes back to the state it had, ready to send, without a note on the record.
        await this.store.release(scope, id, before, null);
        return { kind: 'saved', reason: 'failed', message: delivery.message };
    }
  }

  /**
   * Null = nothing was sent because the user or company changed. The check runs in the same synchronous step as the request: the tenant
   * interceptor reads the ACTIVE company at that moment.
   */
  private async post(scope: SessionScope, item: Pick<CaptureItem, 'id' | 'kind' | 'payload' | 'accepted'>): Promise<CaptureDelivery | null> {
    if (!isSameScope(scope, this.activeScope())) return null;
    try {
      return classifyCaptureResponse(await firstValueFrom(this.http.post(`${environment.apiUrl_crud}/offline_capture`, {
        operation: 'call_sp',
        fields: { capture_id: item.id, kind: item.kind, payload: item.payload, accept: item.accepted.join(',') },
      }).pipe(timeout(SEND_TIMEOUT_MS))));
    } catch (err) {
      return classifyCaptureFailure(err);
    }
  }

  private async cannotSend(): Promise<CaptureOutcome | null> {
    if (!this.hasValidSession()) return { kind: 'refused', message: 'Tu sesión venció. Inicia sesión otra vez para enviar tus registros.' };
    return await this.probe.isReachable() ? null : { kind: 'refused', message: STILL_OFFLINE };
  }

  private async exclusive<T extends CaptureOutcome | null>(work: () => Promise<T>): Promise<T | CaptureOutcome> {
    if (this._busy()) return { kind: 'refused', message: 'Hay otro envío en curso. Espera a que termine.' };
    this._busy.set(true);
    try {
      return await work();
    } finally {
      await this.refresh();
      this._busy.set(false);
    }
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
}

function notSavedText(reason: 'full' | 'unavailable'): string {
  return reason === 'full'
    ? `Sin conexión, y ya tienes ${CAPTURE_MAX_ITEMS} registros pendientes. Envía o borra alguno para guardar más.`
    : 'Sin conexión, y este dispositivo no permitió guardar el registro. No cierres esta ventana.';
}
