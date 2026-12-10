import { InjectionToken } from '@angular/core';

/** Silicon Labs CP2102 USB-to-UART bridge used by the V8-BT2 reader cable. */
export const RFID_USB_FILTER = { usbVendorId: 0x10c4, usbProductId: 0xea60 } as const;
/**
 * Serial Port Profile (Bluetooth Classic RFCOMM) service class ID. The Web Serial spec's
 * blocklist exempts exactly this UUID among the standard ones.
 */
export const SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb';
/**
 * Same open settings for both transports. The spec requires `baudRate` and does not say whether an
 * RFCOMM link ignores it; Chrome's docs only say some Bluetooth serial emulations ignore it.
 */
export const RFID_BAUD_RATE = 9600;

/**
 * The only bytes the library ever writes to a reader: one CR+LF right after a Bluetooth port opens.
 * Field evidence (V8-BT2 over SPP): without a write the first scan delivers only "U" and the rest of
 * the frame stays queued until the host sends something. The reader's command protocol is unknown,
 * so nothing else is ever sent, and nothing is ever written to a USB port.
 */
export const RFID_BLUETOOTH_WAKE_BYTES: Readonly<Uint8Array> = new Uint8Array([0x0d, 0x0a]);

/**
 * Reactive "nudge" for a Bluetooth reader that holds back the rest of a frame. Field evidence: a scan
 * about 25-30 s after the last host write delivered only "U"; the rest arrived 0.4-0.9 s after the next
 * host write. When the receive buffer holds an incomplete frame and nothing completes it within
 * `RFID_BLUETOOTH_NUDGE_DELAY_MS`, the same `RFID_BLUETOOTH_WAKE_BYTES` are written again.
 * The cause (a link that idles, hypothesis, unconfirmed) and the right values are not verified.
 */
export const RFID_BLUETOOTH_NUDGE_DELAY_MS = 150;
/** Most nudges per incomplete frame; after that the service stops writing until the frame completes. */
export const RFID_BLUETOOTH_NUDGE_MAX_ATTEMPTS = 3;
/** Pause between one nudge and the next retry for the same incomplete frame. */
export const RFID_BLUETOOTH_NUDGE_RETRY_MS = 300;

/** How the reader is attached. */
export type RfidTransport = 'usb' | 'bluetooth';

// Minimal Web Serial typings: the API is not part of the default TypeScript DOM lib.
export interface SerialPortInfoLike {
  usbVendorId?: number;
  usbProductId?: number;
  /** Set for Bluetooth ports (Web Serial over RFCOMM). */
  bluetoothServiceClassId?: string;
}

export interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  writable?: WritableStream<Uint8Array> | null;
  getInfo(): SerialPortInfoLike;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  /** Revokes the permission; not available in every Chrome version. */
  forget?(): Promise<void>;
}

export interface SerialEventLike {
  target?: unknown;
}

export interface SerialLike {
  requestPort(options?: {
    filters: Array<{
      usbVendorId?: number;
      usbProductId?: number;
      bluetoothServiceClassId?: string;
    }>;
    allowedBluetoothServiceClassIds?: string[];
  }): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>;
  addEventListener(
    type: 'connect' | 'disconnect',
    listener: (event: SerialEventLike) => void,
  ): void;
  removeEventListener(
    type: 'connect' | 'disconnect',
    listener: (event: SerialEventLike) => void,
  ): void;
}

/**
 * The Web Serial entry point. Resolves to `navigator.serial`, or `null` when the browser does not
 * offer it. Override it in tests with a fake.
 */
export const RFID_SERIAL = new InjectionToken<SerialLike | null>('RFID_SERIAL', {
  providedIn: 'root',
  factory: () =>
    typeof navigator === 'undefined'
      ? null
      : ((navigator as unknown as { serial?: SerialLike }).serial ?? null),
});
