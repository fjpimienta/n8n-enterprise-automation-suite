import { Signal } from '@angular/core';
import { Observable } from 'rxjs';

export type ChatScannerStatus = 'unsupported' | 'disconnected' | 'connecting' | 'connected' | 'error';

export interface ChatScannerError {
  /** Stable code; `ui-chat` maps the ones it knows to a message and falls back to a generic one. */
  code: string;
  message: string;
}

/**
 * Optional barcode/RFID source for the chat input. The host app provides it through
 * `CHAT_SCANNER_TOKEN` (for example with `ui-rfid-scanner`'s `RfidScannerService`, which satisfies
 * this interface structurally), so `ui-chat` does not depend on any scanner library and carries no
 * tenant logic: it only puts the scanned text into the draft. The user still reviews and sends it.
 */
export interface ChatScanner {
  readonly status: Signal<ChatScannerStatus>;
  readonly error: Signal<ChatScannerError | null>;
  /** Emits one validated 15-digit tag number per scan. */
  readonly scan$: Observable<string>;
  /** Needs a user gesture the first time. */
  connect(): Promise<void>;
  /**
   * Optional second transport (for example Bluetooth). When present, the chat shows a second action
   * next to the first one. Needs a user gesture too.
   */
  connectBluetooth?(): Promise<void>;
  /** Reuses an already granted device; no gesture needed. */
  autoConnect(): Promise<void>;
}
