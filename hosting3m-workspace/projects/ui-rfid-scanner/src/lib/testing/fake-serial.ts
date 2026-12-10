import {
  SerialEventLike,
  SerialLike,
  SerialPortInfoLike,
  SerialPortLike,
} from '../rfid-serial.types';

/** A fake Web Serial port whose incoming bytes are pushed by the test. */
export class FakePort implements SerialPortLike {
  readable: ReadableStream<Uint8Array> | null = null;
  openCalls: Array<{ baudRate: number }> = [];
  closed = false;
  forgotten = false;
  /** Bytes the service wrote to the port. */
  written: number[][] = [];
  failWriteWith: Error | null = null;
  withWritable = true;
  writable: WritableStream<Uint8Array> | null = null;
  failOpenWith: Error | null = null;
  private controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  private readonly encoder = new TextEncoder();

  constructor(
    private readonly info: SerialPortInfoLike = { usbVendorId: 0x10c4, usbProductId: 0xea60 },
  ) {}

  getInfo(): SerialPortInfoLike {
    return this.info;
  }

  async open(options: { baudRate: number }): Promise<void> {
    if (this.failOpenWith) throw this.failOpenWith;
    this.openCalls.push(options);
    this.closed = false;
    this.writable = this.withWritable
      ? new WritableStream<Uint8Array>({
          write: (chunk) => {
            if (this.failWriteWith) throw this.failWriteWith;
            this.written.push([...chunk]);
          },
        })
      : null;
    this.readable = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.controller = controller;
      },
    });
  }

  async forget(): Promise<void> {
    this.forgotten = true;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.readable = null;
    this.writable = null;
  }

  /** Emits text as if the reader had sent it. */
  push(text: string): void {
    this.controller?.enqueue(this.encoder.encode(text));
  }

  /** Simulates a cable pull: the pending read rejects with a NetworkError. */
  unplug(): void {
    const error = new Error('The device has been lost.');
    error.name = 'NetworkError';
    this.controller?.error(error);
  }
}

type Listener = (event: SerialEventLike) => void;

export class FakeSerial implements SerialLike {
  ports: FakePort[] = [];
  granted: FakePort[] = [];
  requestError: Error | null = null;
  /** Options of every requestPort() call, to assert which chooser the service asked for. */
  requests: unknown[] = [];
  private readonly listeners: Record<string, Set<Listener>> = {
    connect: new Set(),
    disconnect: new Set(),
  };

  async requestPort(options?: unknown): Promise<SerialPortLike> {
    this.requests.push(options);
    if (this.requestError) throw this.requestError;
    const port = this.ports[0] ?? new FakePort();
    if (!this.granted.includes(port)) this.granted.push(port);
    return port;
  }

  async getPorts(): Promise<SerialPortLike[]> {
    return [...this.granted];
  }

  addEventListener(type: 'connect' | 'disconnect', listener: Listener): void {
    this.listeners[type].add(listener);
  }

  removeEventListener(type: 'connect' | 'disconnect', listener: Listener): void {
    this.listeners[type].delete(listener);
  }

  emit(type: 'connect' | 'disconnect', target?: unknown): void {
    for (const listener of [...this.listeners[type]]) listener({ target });
  }

  listenerCount(type: 'connect' | 'disconnect'): number {
    return this.listeners[type].size;
  }
}

/** A Bluetooth (SPP) fake port. */
export const bluetoothPort = (): FakePort =>
  new FakePort({ bluetoothServiceClassId: '00001101-0000-1000-8000-00805f9b34fb' });

export function domError(name: string, message = name): Error {
  const error = new Error(message);
  error.name = name;
  return error;
}

/** Lets pending promise callbacks and stream reads run. */
export async function flush(times = 10): Promise<void> {
  for (let i = 0; i < times; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}
