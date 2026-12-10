import { InjectionToken } from '@angular/core';

/** Silicon Labs CP2102 USB-to-UART bridge used by the V8-BT2 reader cable. */
export const RFID_USB_FILTER = { usbVendorId: 0x10c4, usbProductId: 0xea60 } as const;
export const RFID_BAUD_RATE = 9600;

// Minimal Web Serial typings: the API is not part of the default TypeScript DOM lib.
export interface SerialPortInfoLike {
  usbVendorId?: number;
  usbProductId?: number;
}

export interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  getInfo(): SerialPortInfoLike;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
}

export interface SerialEventLike {
  target?: unknown;
}

export interface SerialLike {
  requestPort(options?: {
    filters: Array<{ usbVendorId: number; usbProductId?: number }>;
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
