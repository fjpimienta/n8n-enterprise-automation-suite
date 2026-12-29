import { Component, inject, signal, computed, input, model, output, untracked, ElementRef, ViewChild, effect, OnDestroy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule, DOCUMENT } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AiService } from '../../services/ai.service';
import { CHAT_CONFIG_TOKEN } from '../../tokens/chat.token';
import { CHAT_SCANNER_TOKEN } from '../../tokens/chat-scanner.token';
import { DEFAULT_CHAT_TEXTS } from '../../interfaces/chat-texts';
import { ChatTextBlock, parseChatMarkdown } from '../../utils/chat-markdown.util';
import { readableTextOn } from '../../utils/contrast.util';
import { checkAttachment, resolveAttachmentsConfig, sanitizeFileName } from '../../utils/attachment.util';

@Component({
  selector: 'lib-ai-chat',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './ai-chat.component.html',
  styleUrls: ['./ai-chat.component.css'],
  host: {
    '[style.--primary-color]': 'primaryColor',
    '[style.--on-primary-color]': 'onPrimaryColor'
  }
})
export class AiChatComponent implements OnDestroy {
  public config = inject(CHAT_CONFIG_TOKEN);
  public aiService = inject(AiService);
  /** Optional reader provided by the host; absent means no reader controls are shown. */
  public scanner = inject(CHAT_SCANNER_TOKEN, { optional: true });

  /** Optional conversation id chosen by the host. Without it `AiService` creates and keeps its own. */
  readonly sessionId = input<string>();
  /** Two-way: `[(isOpen)]`. */
  readonly isOpen = model(false);
  /** Text of each message that was accepted for sending. */
  readonly onMessageSent = output<string>();
  /** The user minimized the widget. */
  readonly onClose = output<void>();

  private readonly texts = { ...DEFAULT_CHAT_TEXTS, ...this.config.texts };
  /** Null keeps the default of the stylesheet. */
  readonly primaryColor = this.config.primaryColor || null;
  readonly onPrimaryColor = readableTextOn(this.config.primaryColor);

  /** Messages ready for the template; only the assistant's text is read as Markdown. */
  readonly rendered = computed(() => this.aiService.messages().map(msg => ({
    msg,
    blocks: msg.sender === 'bot' ? parseChatMarkdown(msg.text) : [] as ChatTextBlock[]
  })));

  private readonly view = inject(DOCUMENT).defaultView;
  /** What the device reports. Unknown (prerender, old browsers) counts as online, as before. */
  readonly online = signal(this.view?.navigator?.onLine !== false);
  private readonly updateOnline = () => this.online.set(this.view?.navigator?.onLine !== false);

  /**
   * The draft is a signal so a change made outside a template event (a scan from the reader loop)
   * schedules change detection by itself; in zoneless hosts a plain field would only render after
   * the next DOM event such as a blur.
   */
  readonly draft = signal('');
  get userInput(): string { return this.draft(); }
  set userInput(value: string) { this.draft.set(value); }

  readonly attachments = resolveAttachmentsConfig(this.config.attachments);
  readonly acceptAttr = this.attachments.accept.join(',');
  readonly maxSizeLabel = `${+(this.attachments.maxBytes / (1024 * 1024)).toFixed(2)} MB`;

  /** The File reference only (no content is read until the request is built). */
  selectedFile = signal<File | null>(null);
  previewUrl = signal<string | null>(null);
  attachmentError = signal<string | null>(null);
  private destroyed = false;

  @ViewChild('scrollContainer') private scrollContainer!: ElementRef;
  @ViewChild('chatInput') private chatInput?: ElementRef<HTMLInputElement>;

  /** Text of the reader status line (Spanish, like the rest of the chat UI). */
  readonly scannerText = computed(() => {
    const scanner = this.scanner;
    if (!scanner) return '';
    switch (scanner.status()) {
      case 'connected': return 'Lector RFID conectado';
      case 'connecting': return 'Conectando lector RFID…';
      case 'unsupported': return 'Lector RFID no disponible en este navegador (usa Chrome o Edge).';
      case 'disconnected':
        if (!scanner.error() && scanner.manuallyDisconnected?.()) {
          return 'Lector desconectado. Usa un botón para volver a conectarlo.';
        }
        return scannerErrorText(scanner.error()?.code) ?? 'Lector RFID desconectado';
      case 'error': return scannerErrorText(scanner.error()?.code) ?? 'Lector RFID desconectado';
    }
  });

  /** Shape + text cue so the state never depends on color alone (WCAG 1.4.1). */
  readonly scannerIcon = computed(() => {
    switch (this.scanner?.status()) {
      case 'connected': return '✔';
      case 'connecting': return '…';
      case 'error':
      case 'unsupported': return '⚠';
      default: return '○';
    }
  });
  readonly scannerPrefix = computed(() => (this.scanner?.status() === 'error' ? 'Error: ' : ''));

  constructor() {
    this.view?.addEventListener?.('online', this.updateOnline);
    this.view?.addEventListener?.('offline', this.updateOnline);

    this.scanner?.scan$.pipe(takeUntilDestroyed()).subscribe((tag) => this.onScan(tag));
    // Reuses a reader the user already granted; harmless when there is none (needs no gesture).
    void this.scanner?.autoConnect();

    effect(() => {
      const id = this.sessionId();
      if (id) untracked(() => this.aiService.useSession(id));
    });

    effect(() => {
      this.aiService.messages();
      setTimeout(() => this.scrollToBottom(), 100);
    });
  }

  /** Must run from a click: the browser asks the user to choose the reader the first time. */
  connectReader() {
    void this.scanner?.connect();
  }

  /** Same, over Bluetooth; only offered when the host's scanner supports a second transport. */
  connectReaderBluetooth() {
    void this.scanner?.connectBluetooth?.();
  }

  /** Releases the reader so other apps can use it; only offered when the host's scanner supports it. */
  disconnectReader() {
    void this.scanner?.disconnect?.();
  }

  /**
   * Puts a scanned tag number into the draft; never sends it. Ignored while the chat is closed or
   * while another text field (for example a form's tag input) has the focus, which owns the scan.
   */
  onScan(tag: string) {
    if (!this.isOpen() || !/^\d{15}$/.test(tag)) return;
    const input = this.chatInput?.nativeElement;
    const active = document.activeElement;
    if (
      active &&
      active !== input &&
      (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)
    ) {
      return;
    }
    const current = this.userInput;
    this.userInput = current && !/\s$/.test(current) ? `${current} ${tag}` : `${current}${tag}`;
    input?.focus();
  }

  toggleChat() {
    this.isOpen.update(v => !v);
    if (!this.isOpen()) this.onClose.emit();
  }

  async send() {
    // Enter also gets here while a message is pending: the draft and the file stay as they are.
    if (this.aiService.isLoading()) return;
    const file = this.selectedFile();
    if (!file) {
      const text = this.userInput;
      this.userInput = '';
      const delivered = await this.aiService.sendMessage(text);
      if (this.destroyed) return;
      if (delivered) this.onMessageSent.emit(text);
      else if (!this.userInput) this.userInput = text;
      return;
    }

    const text = this.userInput;
    this.userInput = '';
    this.clearFile(); // revokes the preview URL on send
    const delivered = await this.aiService.sendMessage(text, file);
    if (this.destroyed) return;
    if (delivered) {
      this.onMessageSent.emit(text);
    } else {
      // Keep the draft and the file so the user can retry.
      if (!this.userInput) this.userInput = text;
      if (!this.selectedFile()) this.selectFile(file);
    }
  }

  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allows re-picking the same file
    if (!file) return;

    const check = checkAttachment(file, this.attachments);
    if (!check.ok) {
      this.attachmentError.set(
        check.reason === 'size' ? this.texts.attachmentTooLarge.replace('{max}', () => this.maxSizeLabel)
        : check.reason === 'empty' ? this.texts.attachmentEmpty
        : this.texts.attachmentType
      );
      return;
    }
    this.selectFile(file);
  }

  removeFile() {
    this.clearFile();
    this.attachmentError.set(null);
  }

  displayName(file: { name: string }): string {
    return sanitizeFileName(file.name);
  }

  isImage(type: string): boolean {
    return type.startsWith('image/');
  }

  /** Effective type for display (selected files were already validated). */
  selectedType(): string {
    const file = this.selectedFile();
    if (!file) return '';
    const check = checkAttachment(file, this.attachments);
    return check.ok ? check.type : '';
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.view?.removeEventListener?.('online', this.updateOnline);
    this.view?.removeEventListener?.('offline', this.updateOnline);
    this.revokePreview();
  }

  private selectFile(file: File) {
    this.revokePreview();
    this.attachmentError.set(null);
    this.selectedFile.set(file);
    const check = checkAttachment(file, this.attachments);
    if (check.ok && this.isImage(check.type)) this.previewUrl.set(URL.createObjectURL(file));
  }

  private clearFile() {
    this.revokePreview();
    this.selectedFile.set(null);
  }

  private revokePreview() {
    const url = this.previewUrl();
    if (url) URL.revokeObjectURL(url);
    this.previewUrl.set(null);
  }

  private scrollToBottom(): void {
    if (this.scrollContainer) {
      try {
        this.scrollContainer.nativeElement.scrollTop = this.scrollContainer.nativeElement.scrollHeight;
      } catch (err) { }
    }
  }
}

function scannerErrorText(code: string | undefined): string | null {
  switch (code) {
    case undefined: return null;
    case 'unsupported': return 'Lector RFID no disponible en este navegador (usa Chrome o Edge).';
    case 'permission-denied': return 'Permiso denegado para usar el puerto del lector.';
    case 'no-port-selected': return 'No se seleccionó ningún lector.';
    case 'bluetooth-unsupported': return 'Bluetooth no disponible en este navegador (usa Chrome o Edge actualizado).';
    case 'port-busy': return 'El lector está en uso por otro programa o pestaña.';
    case 'device-unplugged': return 'Lector desconectado. Vuelve a conectarlo.';
    default: return 'Error al leer el lector RFID.';
  }
}
