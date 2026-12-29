import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ChatOutboxItem } from '../../models/chat-outbox.model';
import { OfflineChatService } from '../../services/offline-chat.service';

type Confirmation = { id: string; action: 'discard' | 'resend' | 'send-undated' };

/** Saved chat messages, next to the chat button. Renders nothing while the feature is off for the active company. */
@Component({
  selector: 'app-chat-outbox-panel',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './chat-outbox-panel.component.html',
  styleUrl: './chat-outbox-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatOutboxPanelComponent {
  protected readonly chat = inject(OfflineChatService);

  /** A message is on its way: the layout opens the chat so the user can read and answer the assistant. */
  readonly sending = output<void>();

  readonly open = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly editText = signal('');
  readonly confirmation = signal<Confirmation | null>(null);
  readonly error = signal<string | null>(null);

  readonly visible = computed(() => this.chat.enabled() && (!this.chat.online() || this.chat.items().length > 0));
  readonly firstPendingId = computed(() => this.chat.items().find(i => i.status === 'pending')?.id ?? null);
  readonly label = computed(() => {
    const count = this.chat.items().length;
    const pending = count === 1 ? '1 pendiente' : `${count} pendientes`;
    if (this.chat.online()) return pending;
    return count ? `Sin conexión · ${pending}` : 'Sin conexión';
  });

  toggle(): void {
    this.open.update(v => !v);
    this.resetActions();
    if (this.open()) void this.chat.refresh();
  }

  needsDate(item: ChatOutboxItem): boolean {
    return !item.dateAdded && this.chat.isFromEarlierDay(item);
  }

  asks(id: string, action: Confirmation['action']): boolean {
    const c = this.confirmation();
    return c?.id === id && c.action === action;
  }

  ask(id: string, action: Confirmation['action']): void {
    this.resetActions();
    this.confirmation.set({ id, action });
  }

  startEdit(item: ChatOutboxItem): void {
    this.resetActions();
    this.editText.set(item.text);
    this.editingId.set(item.id);
  }

  async saveEdit(): Promise<void> {
    const id = this.editingId();
    if (!id) return;
    if (await this.chat.editSaved(id, this.editText())) this.resetActions();
    else this.error.set('No se guardó el cambio. Revisa que el mensaje no esté vacío ni sea demasiado largo.');
  }

  async addDate(id: string): Promise<void> {
    this.resetActions();
    if (!await this.chat.addCapturedDate(id)) this.error.set('No se pudo agregar la fecha. Edita el mensaje y escríbela.');
  }

  async discard(id: string): Promise<void> {
    this.resetActions();
    if (!await this.chat.discardSaved(id)) this.error.set('No se pudo quitar el mensaje. Vuelve a abrir la lista.');
  }

  async send(id: string): Promise<void> {
    this.resetActions();
    this.open.set(false);
    this.sending.emit();
    await this.chat.sendSaved(id);
  }

  resetActions(): void {
    this.editingId.set(null);
    this.confirmation.set(null);
    this.error.set(null);
  }
}
