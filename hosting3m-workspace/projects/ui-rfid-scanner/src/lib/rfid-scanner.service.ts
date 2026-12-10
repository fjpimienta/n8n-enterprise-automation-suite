import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { parseFdxbFrame } from './rfid-frame';
import {
  RFID_BAUD_RATE,
  RFID_SERIAL,
  RFID_USB_FILTER,
  SerialEventLike,
  SerialPortLike,
} from './rfid-serial.types';

const DEBOUNCE_MS = 1500;
/** A frame is ~27 bytes; anything longer without a line break is noise and is dropped. */
const MAX_BUFFER_CHARS = 256;

export type RfidScannerStatus =
  | 'unsupported'
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export type RfidScannerErrorCode =
  | 'unsupported'
  /** The browser or the user denied access to the serial port. */
  | 'permission-denied'
  /** The chooser closed without a reader: cable unplugged, wrong cable, or the dialog was dismissed. */
  | 'no-port-selected'
  /** The port could not be opened: another tab or program is reading the reader. */
  | 'port-busy'
  /** The reader was removed while connected. */
  | 'device-unplugged'
  | 'read-failed'
  | 'unknown';

export interface RfidScannerError {
  code: RfidScannerErrorCode;
  message: string;
}

/**
 * Reads the V8-BT2 FDX-B reader directly from the browser through the Web Serial API.
 *
 * The service is domain-agnostic: it only emits validated 15-digit ISO numbers. It knows nothing
 * about companies, animals or tenants; those checks belong to the consumer and the backend.
 *
 * The legacy xdotool reader must not run at the same time: only one process can own the port.
 */
@Injectable({ providedIn: 'root' })
export class RfidScannerService implements OnDestroy {
  private readonly serial = inject(RFID_SERIAL);

  private readonly statusState = signal<RfidScannerStatus>(
    this.serial ? 'disconnected' : 'unsupported',
  );
  private readonly errorState = signal<RfidScannerError | null>(
    this.serial ? null : { code: 'unsupported', message: 'Web Serial is not available.' },
  );
  private readonly scanSubject = new Subject<string>();

  readonly status = this.statusState.asReadonly();
  /** Last error; cleared by the next successful connection. */
  readonly error = this.errorState.asReadonly();
  readonly isSupported = computed(() => this.statusState() !== 'unsupported');
  readonly isConnected = computed(() => this.statusState() === 'connected');
  /** Emits every validated 15-digit ISO number read by the reader. */
  readonly scan$: Observable<string> = this.scanSubject.asObservable();

  private port: SerialPortLike | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private loop: Promise<void> | null = null;
  private opening = false;
  private stopRequested = false;
  private lastId: string | null = null;
  private lastTime = 0;

  private readonly onSerialConnect = (): void => {
    void this.autoConnect();
  };
  private readonly onSerialDisconnect = (event: SerialEventLike): void => {
    if (this.port && event.target === this.port) {
      this.markUnplugged();
    }
  };

  constructor() {
    this.serial?.addEventListener('connect', this.onSerialConnect);
    this.serial?.addEventListener('disconnect', this.onSerialDisconnect);
  }

  ngOnDestroy(): void {
    this.serial?.removeEventListener('connect', this.onSerialConnect);
    this.serial?.removeEventListener('disconnect', this.onSerialDisconnect);
    void this.disconnect();
  }

  /** Must be called from a user gesture (click): the browser asks the user to pick the port. */
  async connect(): Promise<void> {
    if (!this.serial || this.opening || this.statusState() === 'connected') return;
    this.opening = true;
    this.statusState.set('connecting');
    this.errorState.set(null);
    try {
      let port: SerialPortLike;
      try {
        port = await this.serial.requestPort({ filters: [{ ...RFID_USB_FILTER }] });
      } catch (error) {
        this.fail(error, 'request');
        return;
      }
      try {
        await this.open(port);
      } catch (error) {
        this.fail(error, 'open');
      }
    } finally {
      this.opening = false;
    }
  }

  /** Reuses a port the user already granted; safe to call on app start (no gesture needed). */
  async autoConnect(): Promise<void> {
    if (!this.serial || this.opening) return;
    const status = this.statusState();
    if (status === 'connected' || status === 'connecting') return;
    this.opening = true;
    try {
      const port = (await this.serial.getPorts()).find((candidate) => this.isReaderPort(candidate));
      if (!port) return;
      this.statusState.set('connecting');
      this.errorState.set(null);
      await this.open(port);
    } catch (error) {
      this.fail(error, 'open');
    } finally {
      this.opening = false;
    }
  }

  /** Stops reading and closes the port; resolves once the port is released. */
  async disconnect(): Promise<void> {
    this.stopRequested = true;
    try {
      await this.reader?.cancel();
    } catch {
      // The reader may already be closed.
    }
    await this.loop;
  }

  private isReaderPort(port: SerialPortLike): boolean {
    const info = port.getInfo();
    return (
      info.usbVendorId === RFID_USB_FILTER.usbVendorId &&
      info.usbProductId === RFID_USB_FILTER.usbProductId
    );
  }

  private async open(port: SerialPortLike): Promise<void> {
    this.stopRequested = false;
    await port.open({ baudRate: RFID_BAUD_RATE });
    this.port = port;
    this.statusState.set('connected');
    this.loop = this.readLoop(port);
  }

  private async readLoop(port: SerialPortLike): Promise<void> {
    const decoder = new TextDecoder();
    let buffer = '';
    let failure: unknown = null;
    try {
      while (port.readable && !this.stopRequested && !failure) {
        const reader = port.readable.getReader();
        this.reader = reader;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split(/[\r\n]+/);
            buffer = (lines.pop() ?? '').slice(-MAX_BUFFER_CHARS);
            for (const line of lines) this.handleLine(line);
          }
        } catch (error) {
          failure = error;
        } finally {
          reader.releaseLock();
          this.reader = null;
        }
      }
    } finally {
      try {
        await port.close();
      } catch {
        // Port already closed (cable unplugged).
      }
      if (this.port === port) this.port = null;
    }

    if (this.stopRequested) {
      this.statusState.set('disconnected');
    } else if (failure && !isUnplugError(failure)) {
      this.fail(failure, 'read');
    } else {
      this.markUnplugged();
    }
  }

  private handleLine(line: string): void {
    const iso = parseFdxbFrame(line);
    if (!iso) return;
    const now = Date.now();
    if (iso === this.lastId && now - this.lastTime < DEBOUNCE_MS) return;
    this.lastId = iso;
    this.lastTime = now;
    this.scanSubject.next(iso);
  }

  private markUnplugged(): void {
    this.errorState.set({ code: 'device-unplugged', message: 'The reader was disconnected.' });
    this.statusState.set('disconnected');
  }

  private fail(error: unknown, stage: 'request' | 'open' | 'read'): void {
    const name = (error as { name?: string } | null)?.name ?? '';
    const message = error instanceof Error ? error.message : String(error);
    let code: RfidScannerErrorCode;
    if (name === 'NotFoundError' && stage === 'request') {
      code = 'no-port-selected';
    } else if (name === 'SecurityError' || name === 'NotAllowedError') {
      code = 'permission-denied';
    } else if (stage === 'open') {
      code = 'port-busy';
    } else if (stage === 'read') {
      code = 'read-failed';
    } else {
      code = 'unknown';
    }
    this.errorState.set({ code, message });
    // A dismissed chooser is not a fault of the scanner: keep it ready to try again.
    this.statusState.set(code === 'no-port-selected' ? 'disconnected' : 'error');
  }
}

/** Chrome reports a removed USB device as a NetworkError on the pending read. */
function isUnplugError(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'NetworkError';
}
