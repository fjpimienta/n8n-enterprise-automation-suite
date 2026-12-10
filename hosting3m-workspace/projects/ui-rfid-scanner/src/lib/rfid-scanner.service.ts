import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { parseFdxbFrame } from './rfid-frame';
import {
  RFID_BAUD_RATE,
  RFID_BLUETOOTH_NUDGE_DELAY_MS,
  RFID_BLUETOOTH_NUDGE_MAX_ATTEMPTS,
  RFID_BLUETOOTH_NUDGE_RETRY_MS,
  RFID_BLUETOOTH_WAKE_BYTES,
  RFID_SERIAL,
  RFID_USB_FILTER,
  RfidTransport,
  SPP_UUID,
  SerialEventLike,
  SerialPortInfoLike,
  SerialPortLike,
} from './rfid-serial.types';

const DEBOUNCE_MS = 1500;
/** A frame is ~27 bytes; anything longer without a line break is noise and is dropped. */
const MAX_BUFFER_CHARS = 256;

/** Where the "user disconnected the reader" choice is kept, so a reload does not take the port back. */
export const RFID_MANUAL_DISCONNECT_KEY = 'ui-rfid-scanner.manual-disconnect';

export type RfidScannerStatus =
  'unsupported' | 'disconnected' | 'connecting' | 'connected' | 'error';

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
  /** The browser does not support Web Serial over Bluetooth (older Chrome, Firefox, Safari). */
  | 'bluetooth-unsupported'
  | 'read-failed'
  | 'unknown';

export interface RfidScannerError {
  code: RfidScannerErrorCode;
  message: string;
  /**
   * What `port.getInfo()` returned for the port involved (plain ids, no secrets), when there was one.
   * Chrome's docs do not say which fields it fills for a Bluetooth port; a field test reads this.
   */
  portInfo?: SerialPortInfoLike;
}

/** Non-fatal facts about the connection that the UI does not show as errors. */
export interface RfidScannerDiagnostic {
  /** The wake-up CR+LF could not be written after opening a Bluetooth port; the connection stays up. */
  wakeWriteFailure?: string;
  /** Nudges written on this connection (see `RFID_BLUETOOTH_NUDGE_DELAY_MS`); `diagnostic()` is `null` while it is 0 and nothing failed. */
  nudges: number;
  portInfo: SerialPortInfoLike;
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
  private readonly transportState = signal<RfidTransport | null>(null);
  private readonly diagnosticState = signal<RfidScannerDiagnostic | null>(null);
  private readonly manualState = signal(readManualFlag());
  private readonly scanSubject = new Subject<string>();

  readonly status = this.statusState.asReadonly();
  /** Last error; cleared by the next successful connection. */
  readonly error = this.errorState.asReadonly();
  readonly isSupported = computed(() => this.statusState() !== 'unsupported');
  readonly isConnected = computed(() => this.statusState() === 'connected');
  /** How the connected reader is attached; `null` while not connected. */
  readonly transport = computed(() => this.transportState());
  /** Non-fatal diagnostics of the current connection (for example a failed wake-up write). */
  readonly diagnostic = this.diagnosticState.asReadonly();
  /** True after the user disconnected the reader on purpose; `autoConnect()` then stays idle. */
  readonly manuallyDisconnected = this.manualState.asReadonly();
  /** Emits every validated 15-digit ISO number read by the reader. */
  readonly scan$: Observable<string> = this.scanSubject.asObservable();

  private port: SerialPortLike | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private loop: Promise<void> | null = null;
  private opening = false;
  private stopRequested = false;
  private lastId: string | null = null;
  private lastTime = 0;
  private nudgeTimer: ReturnType<typeof setTimeout> | null = null;
  private nudgeAttempts = 0;
  private nudgeCount = 0;
  private writing = false;
  private writeFailureLogged = false;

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
    void this.release();
  }

  /** USB cable (CP2102). Must be called from a user gesture (click): the browser asks for the port. */
  connect(): Promise<void> {
    return this.connectVia('usb');
  }

  /**
   * Bluetooth Classic (Serial Port Profile) through Web Serial. Must be called from a user gesture.
   * Where the browser does not support it, ends in `bluetooth-unsupported` without opening anything.
   */
  connectBluetooth(): Promise<void> {
    return this.connectVia('bluetooth');
  }

  private async connectVia(transport: RfidTransport): Promise<void> {
    if (!this.serial || this.opening || this.statusState() === 'connected') return;
    // Pressing a connect button is the user taking the reader back.
    this.setManualFlag(false);
    this.opening = true;
    this.statusState.set('connecting');
    this.errorState.set(null);
    try {
      let port: SerialPortLike;
      try {
        port = await this.serial.requestPort(
          transport === 'usb'
            ? { filters: [{ ...RFID_USB_FILTER }] }
            : {
                allowedBluetoothServiceClassIds: [SPP_UUID],
                filters: [{ bluetoothServiceClassId: SPP_UUID }],
              },
        );
      } catch (error) {
        this.fail(error, 'request', transport);
        return;
      }
      const info = safeInfo(port);
      if (transport === 'bluetooth' && isPositivelyUsb(info)) {
        // Only a port that getInfo() positively identifies as USB is rejected: a browser that ignores
        // the Bluetooth filter may offer any port. An empty or unknown answer is not a reason to
        // reject (the docs do not confirm which fields Chrome fills for a Bluetooth port).
        try {
          await port.forget?.();
        } catch {
          // Best effort.
        }
        this.fail(null, 'request', transport, 'bluetooth-unsupported', info);
        return;
      }
      try {
        await this.open(port, transport);
      } catch (error) {
        console.debug('[ui-rfid-scanner] open failed; getInfo() returned', info);
        this.fail(error, 'open', transport, undefined, info);
      }
    } finally {
      this.opening = false;
    }
  }

  /** Reuses a port the user already granted; safe to call on app start (no gesture needed). */
  async autoConnect(): Promise<void> {
    if (!this.serial || this.opening || this.manualState()) return;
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

  /**
   * Manual disconnect: stops reading, closes the port and releases its locks, ending in
   * `disconnected` with no error. The choice is remembered in localStorage (see
   * `RFID_MANUAL_DISCONNECT_KEY`) so `autoConnect()` does not re-take the reader after a reload; it
   * is cleared when the user presses a connect button. Resolves once the port is released.
   */
  async disconnect(): Promise<void> {
    this.setManualFlag(true);
    this.errorState.set(null);
    await this.release();
    if (this.statusState() === 'error') this.statusState.set('disconnected');
  }

  /** Closes the port without touching the manual-disconnect choice (also used on destroy). */
  private async release(): Promise<void> {
    this.stopRequested = true;
    this.cancelNudge();
    try {
      await this.reader?.cancel();
    } catch {
      // The reader may already be closed.
    }
    await this.loop;
  }

  private isReaderPort(port: SerialPortLike): boolean {
    return transportOf(port) !== null;
  }

  private async open(port: SerialPortLike, requested: RfidTransport | null = null): Promise<void> {
    this.stopRequested = false;
    await port.open({ baudRate: RFID_BAUD_RATE });
    this.port = port;
    this.transportState.set(transportOf(port) ?? requested);
    this.statusState.set('connected');
    this.diagnosticState.set(null);
    this.nudgeCount = 0;
    this.writeFailureLogged = false;
    this.loop = this.readLoop(port);
    if (this.transportState() === 'bluetooth') void this.sendWake(port);
  }

  /**
   * One CR+LF after a Bluetooth port opens (see `RFID_BLUETOOTH_WAKE_BYTES`). Best effort: a failure
   * is recorded in `diagnostic()` and logged once, and never fails the connection.
   */
  private async sendWake(port: SerialPortLike): Promise<void> {
    await this.writeWake(port);
  }

  /** Writes the wake-up bytes once; never throws. The lock is released right after the write. */
  private async writeWake(port: SerialPortLike): Promise<void> {
    if (this.writing) return;
    this.writing = true;
    let writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
    try {
      if (!port.writable) throw new Error('The port has no writable stream.');
      writer = port.writable.getWriter();
      await writer.write(RFID_BLUETOOTH_WAKE_BYTES.slice());
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const portInfo = safeInfo(port);
      if (this.port === port) {
        this.diagnosticState.set({ wakeWriteFailure: message, nudges: this.nudgeCount, portInfo });
      }
      if (!this.writeFailureLogged) {
        this.writeFailureLogged = true;
        console.debug('[ui-rfid-scanner] wake-up write failed; getInfo() returned', portInfo, message);
      }
    } finally {
      this.writing = false;
      try {
        writer?.releaseLock();
      } catch {
        // A pending write on a broken stream may refuse to release; nothing else to do.
      }
    }
  }

  /**
   * Called after every chunk on a Bluetooth port. While the buffer tail is an incomplete frame, writes
   * the wake-up bytes after `RFID_BLUETOOTH_NUDGE_DELAY_MS`, then every `RFID_BLUETOOTH_NUDGE_RETRY_MS`,
   * at most `RFID_BLUETOOTH_NUDGE_MAX_ATTEMPTS` times per frame. Everything is reset when the frame
   * completes or the buffer is cleared, and the timer never outlives the connection.
   */
  private armNudge(port: SerialPortLike, tail: () => string, completedLine: boolean): void {
    if (this.nudgeTimer !== null) {
      clearTimeout(this.nudgeTimer);
      this.nudgeTimer = null;
    }
    if (completedLine || !isPartialFrame(tail())) this.nudgeAttempts = 0;
    if (!isPartialFrame(tail()) || this.nudgeAttempts >= RFID_BLUETOOTH_NUDGE_MAX_ATTEMPTS) return;
    const wait = this.nudgeAttempts === 0 ? RFID_BLUETOOTH_NUDGE_DELAY_MS : RFID_BLUETOOTH_NUDGE_RETRY_MS;
    this.nudgeTimer = setTimeout(() => {
      this.nudgeTimer = null;
      if (this.stopRequested || this.port !== port || !isPartialFrame(tail())) return;
      this.nudgeAttempts++;
      this.nudgeCount++;
      const current = this.diagnosticState();
      this.diagnosticState.set({ ...(current ?? { portInfo: safeInfo(port) }), nudges: this.nudgeCount });
      void this.writeWake(port);
      this.armNudge(port, tail, false);
    }, wait);
  }

  private cancelNudge(): void {
    if (this.nudgeTimer !== null) clearTimeout(this.nudgeTimer);
    this.nudgeTimer = null;
    this.nudgeAttempts = 0;
  }

  private setManualFlag(value: boolean): void {
    this.manualState.set(value);
    writeManualFlag(value);
  }

  private async readLoop(port: SerialPortLike): Promise<void> {
    const decoder = new TextDecoder();
    const nudging = this.transportState() === 'bluetooth';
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
            if (nudging) this.armNudge(port, () => buffer, lines.length > 0);
          }
        } catch (error) {
          failure = error;
        } finally {
          reader.releaseLock();
          this.reader = null;
        }
      }
    } finally {
      this.cancelNudge();
      try {
        await port.close();
      } catch {
        // Port already closed (cable unplugged).
      }
      if (this.port === port) this.port = null;
    }

    this.transportState.set(null);
    if (this.stopRequested) {
      this.statusState.set('disconnected');
    } else if (failure && !isUnplugError(failure)) {
      this.fail(failure, 'read');
    } else {
      this.markUnplugged();
    }
  }

  /** A line can hold several frames when the reader sends them back to back without a separator. */
  private handleLine(line: string): void {
    for (const frame of line.split(/(?=UFDXB)/)) this.handleFrame(frame);
  }

  private handleFrame(frame: string): void {
    const iso = parseFdxbFrame(frame);
    if (!iso) return;
    const now = Date.now();
    if (iso === this.lastId && now - this.lastTime < DEBOUNCE_MS) return;
    this.lastId = iso;
    this.lastTime = now;
    this.scanSubject.next(iso);
  }

  private markUnplugged(): void {
    this.transportState.set(null);
    this.errorState.set({ code: 'device-unplugged', message: 'The reader was disconnected.' });
    this.statusState.set('disconnected');
  }

  private fail(
    error: unknown,
    stage: 'request' | 'open' | 'read',
    transport: RfidTransport = 'usb',
    forcedCode?: RfidScannerErrorCode,
    portInfo?: SerialPortInfoLike,
  ): void {
    const name = (error as { name?: string } | null)?.name ?? '';
    const message = error instanceof Error ? error.message : String(error ?? forcedCode ?? '');
    let code: RfidScannerErrorCode;
    if (forcedCode) {
      code = forcedCode;
    } else if (name === 'TypeError' && stage === 'request' && transport === 'bluetooth') {
      // The spec rejects with a TypeError for a filter the browser does not understand.
      code = 'bluetooth-unsupported';
    } else if (name === 'NotFoundError' && stage === 'request') {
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
    this.errorState.set(portInfo ? { code, message, portInfo } : { code, message });
    // A dismissed chooser is not a fault of the scanner: keep it ready to try again.
    this.statusState.set(code === 'no-port-selected' ? 'disconnected' : 'error');
  }
}

function readManualFlag(): boolean {
  try {
    return globalThis.localStorage?.getItem(RFID_MANUAL_DISCONNECT_KEY) === '1';
  } catch {
    return false;
  }
}

function writeManualFlag(value: boolean): void {
  try {
    if (value) globalThis.localStorage?.setItem(RFID_MANUAL_DISCONNECT_KEY, '1');
    else globalThis.localStorage?.removeItem(RFID_MANUAL_DISCONNECT_KEY);
  } catch {
    // Storage unavailable or blocked: the choice then only lasts for this page load.
  }
}

/**
 * True when the tail of the receive buffer is the start of a frame that is not complete yet: "U",
 * "UFDX", or "UFDXB ..." without its terminator. Anything else (empty, or text that cannot start a
 * frame) is not a reason to write to the reader.
 */
function isPartialFrame(tail: string): boolean {
  const text = tail.trimStart();
  return text !== '' && ('UFDXB'.startsWith(text) || text.startsWith('UFDXB'));
}

/** `getInfo()` as a plain copy; a throwing or missing `getInfo()` counts as an empty answer. */
function safeInfo(port: SerialPortLike): SerialPortInfoLike {
  try {
    return { ...port.getInfo() };
  } catch {
    return {};
  }
}

/** True only when `getInfo()` shows USB ids and does not show the Bluetooth SPP class. */
function isPositivelyUsb(info: SerialPortInfoLike): boolean {
  const hasUsbIds = info.usbVendorId !== undefined || info.usbProductId !== undefined;
  return hasUsbIds && info.bluetoothServiceClassId !== SPP_UUID;
}

/** Which transport a port belongs to, or `null` when it is not the reader (USB CP2102 or SPP). */
function transportOf(port: SerialPortLike): RfidTransport | null {
  const info = safeInfo(port);
  if (
    info.usbVendorId === RFID_USB_FILTER.usbVendorId &&
    info.usbProductId === RFID_USB_FILTER.usbProductId
  ) {
    return 'usb';
  }
  return info.bluetoothServiceClassId === SPP_UUID ? 'bluetooth' : null;
}

/** Chrome reports a removed USB device as a NetworkError on the pending read. */
function isUnplugError(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === 'NetworkError';
}
