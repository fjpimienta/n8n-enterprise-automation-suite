import { TestBed } from '@angular/core/testing';
import { RFID_MANUAL_DISCONNECT_KEY, RfidScannerService } from './rfid-scanner.service';
import {
  RFID_BLUETOOTH_NUDGE_DELAY_MS,
  RFID_BLUETOOTH_NUDGE_MAX_ATTEMPTS,
  RFID_BLUETOOTH_NUDGE_RETRY_MS,
  RFID_BLUETOOTH_WAKE_BYTES,
  RFID_SERIAL,
  SPP_UUID,
} from './rfid-serial.types';
import { FakePort, FakeSerial, bluetoothPort, domError, flush } from './testing/fake-serial';

const FRAME = 'UFDXB 900 255004141903*42FB\r';

function setup(serial: FakeSerial | null = new FakeSerial()) {
  TestBed.configureTestingModule({ providers: [{ provide: RFID_SERIAL, useValue: serial }] });
  const service = TestBed.inject(RfidScannerService);
  const scans: string[] = [];
  service.scan$.subscribe((iso) => scans.push(iso));
  return { service, serial, scans };
}

describe('RfidScannerService', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('reports unsupported when the browser has no Web Serial', () => {
    const { service } = setup(null);
    expect(service.status()).toBe('unsupported');
    expect(service.isSupported()).toBe(false);
    expect(service.error()?.code).toBe('unsupported');
  });

  it('connects at 9600 baud and emits validated scans', async () => {
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.ports = [port];
    const { service, scans } = setup(serial);

    await service.connect();
    expect(service.status()).toBe('connected');
    expect(port.openCalls).toEqual([{ baudRate: 9600 }]);

    port.push(FRAME);
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });

  it('reassembles a frame split across chunks and ignores noise', async () => {
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.ports = [port];
    const { service, scans } = setup(serial);
    await service.connect();

    port.push('garbage\r');
    port.push('UFDXB 900 2550');
    port.push('04141903*42FB\r');
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });

  it('debounces the same tag but emits a different one', async () => {
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.ports = [port];
    const { service, scans } = setup(serial);
    await service.connect();

    port.push(FRAME + FRAME);
    port.push('UFDXB 900 255004141904\r');
    await flush();
    expect(scans).toEqual(['900255004141903', '900255004141904']);
  });

  it('emits the same tag again after the debounce window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const serial = new FakeSerial();
      const port = new FakePort();
      serial.ports = [port];
      const { service, scans } = setup(serial);
      await service.connect();
      port.push(FRAME);
      await flush();
      vi.setSystemTime(Date.now() + 2000);
      port.push(FRAME);
      await flush();
      expect(scans).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('auto-connects to a previously granted reader and ignores other serial devices', async () => {
    const serial = new FakeSerial();
    const other = new FakePort({ usbVendorId: 0x2341, usbProductId: 0x0043 });
    const reader = new FakePort();
    serial.granted = [other, reader];
    const { service } = setup(serial);

    await service.autoConnect();
    expect(service.status()).toBe('connected');
    expect(reader.openCalls).toHaveLength(1);
    expect(other.openCalls).toHaveLength(0);
  });

  it('stays disconnected without error when no port was granted', async () => {
    const { service } = setup();
    await service.autoConnect();
    expect(service.status()).toBe('disconnected');
    expect(service.error()).toBeNull();
  });

  it('auto-connects when the reader is plugged in', async () => {
    const serial = new FakeSerial();
    const reader = new FakePort();
    serial.granted = [reader];
    const { service } = setup(serial);

    serial.emit('connect');
    await flush();
    expect(service.status()).toBe('connected');
  });

  it('reports no-port-selected when the chooser is dismissed or no cable is present', async () => {
    const serial = new FakeSerial();
    serial.requestError = domError('NotFoundError');
    const { service } = setup(serial);
    await service.connect();
    expect(service.status()).toBe('disconnected');
    expect(service.error()?.code).toBe('no-port-selected');
  });

  it('reports permission-denied', async () => {
    const serial = new FakeSerial();
    serial.requestError = domError('SecurityError');
    const { service } = setup(serial);
    await service.connect();
    expect(service.status()).toBe('error');
    expect(service.error()?.code).toBe('permission-denied');
  });

  it('reports port-busy when the port cannot be opened', async () => {
    const serial = new FakeSerial();
    const port = new FakePort();
    port.failOpenWith = domError('NetworkError', 'Failed to open serial port.');
    serial.ports = [port];
    const { service } = setup(serial);
    await service.connect();
    expect(service.status()).toBe('error');
    expect(service.error()?.code).toBe('port-busy');
  });

  it('detects an unplugged cable while connected and can reconnect', async () => {
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.ports = [port];
    const { service, scans } = setup(serial);
    await service.connect();

    port.unplug();
    await flush();
    expect(service.status()).toBe('disconnected');
    expect(service.error()?.code).toBe('device-unplugged');
    expect(port.closed).toBe(true);

    await service.connect();
    expect(service.status()).toBe('connected');
    expect(service.error()).toBeNull();
    port.push('UFDXB 900 255004141905\r');
    await flush();
    expect(scans).toEqual(['900255004141905']);
  });

  it('handles the serial disconnect event of the active port', async () => {
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.ports = [port];
    const { service } = setup(serial);
    await service.connect();

    serial.emit('disconnect', new FakePort());
    expect(service.status()).toBe('connected');
    serial.emit('disconnect', port);
    expect(service.status()).toBe('disconnected');
    expect(service.error()?.code).toBe('device-unplugged');
  });

  it('closes the port on disconnect without reporting an error', async () => {
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.ports = [port];
    const { service } = setup(serial);
    await service.connect();

    await service.disconnect();
    expect(service.status()).toBe('disconnected');
    expect(service.error()).toBeNull();
    expect(port.closed).toBe(true);
  });

  it('ignores a second connect while already connected', async () => {
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.ports = [port];
    const { service } = setup(serial);
    await service.connect();
    await service.connect();
    expect(port.openCalls).toHaveLength(1);
  });

  it('removes its serial listeners when destroyed', () => {
    const serial = new FakeSerial();
    setup(serial);
    expect(serial.listenerCount('connect')).toBe(1);
    TestBed.resetTestingModule();
    expect(serial.listenerCount('connect')).toBe(0);
    expect(serial.listenerCount('disconnect')).toBe(0);
  });
});

describe('RfidScannerService transports (USB and Bluetooth SPP)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('USB option asks only for the CP2102 filter, opens at 9600 and reports the usb transport', async () => {
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.ports = [port];
    const { service, scans } = setup(serial);

    await service.connect();
    expect(serial.requests).toEqual([{ filters: [{ usbVendorId: 0x10c4, usbProductId: 0xea60 }] }]);
    expect(port.openCalls).toEqual([{ baudRate: 9600 }]);
    expect(service.transport()).toBe('usb');

    port.push(FRAME);
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });

  it('Bluetooth option asks for the SPP service class, opens with the same 9600 settings and parses the same frames', async () => {
    const serial = new FakeSerial();
    const port = bluetoothPort();
    serial.ports = [port];
    const { service, scans } = setup(serial);

    await service.connectBluetooth();
    expect(SPP_UUID).toBe('00001101-0000-1000-8000-00805f9b34fb');
    expect(serial.requests).toEqual([
      {
        allowedBluetoothServiceClassIds: [SPP_UUID],
        filters: [{ bluetoothServiceClassId: SPP_UUID }],
      },
    ]);
    expect(service.status()).toBe('connected');
    expect(service.transport()).toBe('bluetooth');
    expect(port.openCalls).toEqual([{ baudRate: 9600 }]);

    port.push('UFDXB 8001E13B5F6E694F\r');
    port.push(FRAME);
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });

  it('a cancelled Bluetooth chooser reports no-port-selected and stays ready', async () => {
    const serial = new FakeSerial();
    serial.requestError = domError('NotFoundError');
    const { service } = setup(serial);
    await service.connectBluetooth();
    expect(service.status()).toBe('disconnected');
    expect(service.error()?.code).toBe('no-port-selected');
    expect(service.transport()).toBeNull();
  });

  it('a browser that rejects the Bluetooth filter ends in bluetooth-unsupported', async () => {
    const serial = new FakeSerial();
    serial.requestError = domError('TypeError');
    const { service } = setup(serial);
    await service.connectBluetooth();
    expect(service.status()).toBe('error');
    expect(service.error()?.code).toBe('bluetooth-unsupported');
  });

  it('a port that getInfo() positively identifies as USB is rejected, forgotten and never opened', async () => {
    const serial = new FakeSerial();
    const usb = new FakePort();
    serial.ports = [usb];
    const { service } = setup(serial);
    await service.connectBluetooth();
    expect(usb.openCalls).toEqual([]);
    expect(usb.forgotten).toBe(true);
    expect(service.error()?.code).toBe('bluetooth-unsupported');
    expect(service.error()?.portInfo).toEqual({ usbVendorId: 0x10c4, usbProductId: 0xea60 });
    expect(service.status()).toBe('error');
  });

  it('a USB product id alone is also enough to reject', async () => {
    const serial = new FakeSerial();
    const usb = new FakePort({ usbProductId: 0xea60 });
    serial.ports = [usb];
    const { service } = setup(serial);
    await service.connectBluetooth();
    expect(usb.openCalls).toEqual([]);
    expect(usb.forgotten).toBe(true);
    expect(service.error()?.code).toBe('bluetooth-unsupported');
  });

  it('opens a Bluetooth port when getInfo() returns an empty object', async () => {
    const serial = new FakeSerial();
    const port = new FakePort({});
    serial.ports = [port];
    const { service, scans } = setup(serial);
    await service.connectBluetooth();
    expect(port.forgotten).toBe(false);
    expect(port.openCalls).toEqual([{ baudRate: 9600 }]);
    expect(service.status()).toBe('connected');
    expect(service.transport()).toBe('bluetooth');
    port.push(FRAME);
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });

  it('opens a Bluetooth port when getInfo() throws', async () => {
    const serial = new FakeSerial();
    const port = new FakePort({});
    port.getInfo = () => {
      throw new Error('not supported');
    };
    serial.ports = [port];
    const { service } = setup(serial);
    await service.connectBluetooth();
    expect(service.status()).toBe('connected');
    expect(service.transport()).toBe('bluetooth');
  });

  it('opens a port whose getInfo() returns only the Bluetooth id', async () => {
    const serial = new FakeSerial();
    const port = bluetoothPort();
    serial.ports = [port];
    const { service } = setup(serial);
    await service.connectBluetooth();
    expect(port.forgotten).toBe(false);
    expect(service.status()).toBe('connected');
    expect(service.transport()).toBe('bluetooth');
  });

  it('keeps the getInfo() result in the error and logs it once when opening fails', async () => {
    const serial = new FakeSerial();
    const port = new FakePort({});
    port.failOpenWith = domError('NetworkError', 'Failed to open serial port.');
    serial.ports = [port];
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const { service } = setup(serial);
    await service.connectBluetooth();
    expect(service.error()?.code).toBe('port-busy');
    expect(service.error()?.portInfo).toEqual({});
    expect(debug).toHaveBeenCalledTimes(1);
    expect(debug.mock.calls[0][1]).toEqual({});
    debug.mockRestore();
  });

  it('the USB path is not affected by Bluetooth being unsupported', async () => {
    const serial = new FakeSerial();
    const usb = new FakePort();
    serial.ports = [usb];
    const { service } = setup(serial);
    await service.connectBluetooth();
    expect(service.status()).toBe('error');
    await service.connect();
    expect(service.status()).toBe('connected');
    expect(service.transport()).toBe('usb');
  });

  it('auto-reconnects a previously granted Bluetooth port without a request', async () => {
    const serial = new FakeSerial();
    const bt = bluetoothPort();
    serial.granted = [new FakePort({ usbVendorId: 0x1234, usbProductId: 0x5678 }), bt];
    const { service, scans } = setup(serial);
    await service.autoConnect();
    expect(serial.requests).toEqual([]);
    expect(service.status()).toBe('connected');
    expect(service.transport()).toBe('bluetooth');
    expect(bt.openCalls).toEqual([{ baudRate: 9600 }]);
    bt.push(FRAME);
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });

  it('auto-reconnects a previously granted USB port without a request', async () => {
    const serial = new FakeSerial();
    const usb = new FakePort();
    serial.granted = [usb];
    const { service } = setup(serial);
    await service.autoConnect();
    expect(serial.requests).toEqual([]);
    expect(service.transport()).toBe('usb');
    expect(usb.openCalls).toEqual([{ baudRate: 9600 }]);
  });

  it('reconnects a Bluetooth reader when the serial connect event fires, and drops it on disconnect', async () => {
    const serial = new FakeSerial();
    const bt = bluetoothPort();
    const { service } = setup(serial);
    serial.granted = [bt];
    serial.emit('connect', bt);
    await flush();
    expect(service.transport()).toBe('bluetooth');
    serial.emit('disconnect', bt);
    expect(service.status()).toBe('disconnected');
    expect(service.error()?.code).toBe('device-unplugged');
    expect(service.transport()).toBeNull();
  });
});

describe('RfidScannerService frame buffering', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function connected() {
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.ports = [port];
    const ctx = setup(serial);
    await ctx.service.connect();
    return { ...ctx, port };
  }

  // Field evidence: over Bluetooth the first chunk can be just "U" and the rest arrives later.
  const SPACED = 'UFDXB    900 255004141903*42FB\r';

  for (let cut = 1; cut < SPACED.length; cut++) {
    it(`reassembles a frame split after byte ${cut}`, async () => {
      const { port, scans } = await connected();
      port.push(SPACED.slice(0, cut));
      await flush(3);
      port.push(SPACED.slice(cut));
      await flush();
      expect(scans).toEqual(['900255004141903']);
    });
  }

  it('reassembles the field-observed split: "U" first, the rest later', async () => {
    const { port, scans } = await connected();
    port.push('U');
    await flush(3);
    expect(scans).toEqual([]);
    port.push('FDXB    900 255004141903*42FB\r');
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });

  it('accepts a frame terminated by CR only, and the next one right after it', async () => {
    const { port, scans } = await connected();
    port.push('UFDXB 900 255004141903*42FB\rUFDXB 900 255004141904*42FB\r');
    await flush();
    expect(scans).toEqual(['900255004141903', '900255004141904']);
  });

  it('separates two frames that arrive back to back without any separator', async () => {
    const { port, scans } = await connected();
    port.push('UFDXB 900 255004141903*42FBUFDXB 900 255004141904*42FB\r');
    await flush();
    expect(scans).toEqual(['900255004141903', '900255004141904']);
  });

  it('separates back-to-back frames even when the second one is split across chunks', async () => {
    const { port, scans } = await connected();
    port.push('UFDXB 900 255004141903*42FBU');
    port.push('FDXB 900 255004141904*42FB\r');
    await flush();
    expect(scans).toEqual(['900255004141903', '900255004141904']);
  });

  it('accepts several spaces after the prefix', async () => {
    const { port, scans } = await connected();
    port.push('UFDXB          900 255004141903*42FB\r');
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });

  it('ignores leading garbage, with or without a line break before the frame', async () => {
    const { port, scans } = await connected();
    port.push('\u0000\u0007zz' + FRAME);
    await flush();
    expect(scans).toEqual(['900255004141903']);
    port.push('noise\rmore noise UFDXB 900 255004141904*42FB\r');
    await flush();
    expect(scans).toEqual(['900255004141903', '900255004141904']);
  });

  it('drops a duplicate frame that arrives inside the debounce window, even split across chunks', async () => {
    const { port, scans } = await connected();
    port.push(FRAME);
    await flush();
    port.push('U');
    port.push('FDXB 900 255004141903*42FB\r');
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });

  it('does not emit a frame whose terminator has not arrived yet', async () => {
    const { port, scans } = await connected();
    port.push('UFDXB 900 255004141903*42FB');
    await flush();
    expect(scans).toEqual([]);
    port.push('\r');
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });
});

describe('RfidScannerService Bluetooth wake-up write', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('keeps the wake-up bytes as CR+LF in a named constant', () => {
    expect([...RFID_BLUETOOTH_WAKE_BYTES]).toEqual([0x0d, 0x0a]);
  });

  it('writes exactly one CR+LF after opening a Bluetooth port and releases the writer lock', async () => {
    const serial = new FakeSerial();
    const port = bluetoothPort();
    serial.ports = [port];
    const { service } = setup(serial);
    await service.connectBluetooth();
    await flush();
    expect(port.written).toEqual([[0x0d, 0x0a]]);
    expect(port.writable?.locked).toBe(false);
    expect(service.status()).toBe('connected');
    expect(service.diagnostic()).toBeNull();
  });

  it('delivers the first scan completely after the wake-up write', async () => {
    const serial = new FakeSerial();
    const port = bluetoothPort();
    serial.ports = [port];
    const { service, scans } = setup(serial);
    await service.connectBluetooth();
    port.push('U');
    await flush(3);
    port.push('FDXB    900 255004141903*42FB\r');
    await flush();
    expect(scans).toEqual(['900255004141903']);
    expect(port.written).toEqual([[0x0d, 0x0a]]);
  });

  it('also writes it once when a granted Bluetooth port is reconnected by autoConnect()', async () => {
    const serial = new FakeSerial();
    const port = bluetoothPort();
    serial.granted = [port];
    const { service } = setup(serial);
    await service.autoConnect();
    await flush();
    expect(service.transport()).toBe('bluetooth');
    expect(port.written).toEqual([[0x0d, 0x0a]]);
  });

  it('never writes to a USB port, from a request or from autoConnect()', async () => {
    const serial = new FakeSerial();
    const requested = new FakePort();
    serial.ports = [requested];
    const { service } = setup(serial);
    await service.connect();
    await flush();
    expect(requested.written).toEqual([]);
    await service.disconnect();

    const granted = new FakePort();
    const other = new FakeSerial();
    other.granted = [granted];
    TestBed.resetTestingModule();
    const again = setup(other);
    await again.service.autoConnect();
    await flush();
    expect(granted.written).toEqual([]);
  });

  it('keeps the connection when the write fails, records it and logs once', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const serial = new FakeSerial();
    const port = bluetoothPort();
    port.failWriteWith = new Error('write refused');
    serial.ports = [port];
    const { service, scans } = setup(serial);
    await service.connectBluetooth();
    await flush();
    expect(service.status()).toBe('connected');
    expect(service.error()).toBeNull();
    expect(service.diagnostic()?.wakeWriteFailure).toBe('write refused');
    expect(service.diagnostic()?.portInfo).toEqual({ bluetoothServiceClassId: SPP_UUID });
    expect(debug).toHaveBeenCalledTimes(1);
    port.push(FRAME);
    await flush();
    expect(scans).toEqual(['900255004141903']);
  });

  it('keeps the connection when the port has no writable stream', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const serial = new FakeSerial();
    const port = bluetoothPort();
    port.withWritable = false;
    serial.ports = [port];
    const { service } = setup(serial);
    await service.connectBluetooth();
    await flush();
    expect(service.status()).toBe('connected');
    expect(service.diagnostic()?.wakeWriteFailure).toContain('no writable');
    expect(debug).toHaveBeenCalledTimes(1);
  });
});

describe('RfidScannerService manual disconnect', () => {
  beforeEach(() => localStorage.removeItem(RFID_MANUAL_DISCONNECT_KEY));
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    localStorage.removeItem(RFID_MANUAL_DISCONNECT_KEY);
  });

  it('closes the port, releases the locks and ends disconnected without an error', async () => {
    const serial = new FakeSerial();
    const port = bluetoothPort();
    serial.ports = [port];
    const { service } = setup(serial);
    await service.connectBluetooth();
    await flush();
    const writable = port.writable;
    await service.disconnect();
    expect(port.closed).toBe(true);
    expect(writable?.locked).toBe(false);
    expect(service.status()).toBe('disconnected');
    expect(service.error()).toBeNull();
    expect(service.transport()).toBeNull();
    expect(service.manuallyDisconnected()).toBe(true);
  });

  it('stores only a flag in localStorage, with no scan or tenant data', async () => {
    const { service } = setup();
    await service.disconnect();
    expect(localStorage.getItem(RFID_MANUAL_DISCONNECT_KEY)).toBe('1');
    expect(localStorage.length).toBe(1);
  });

  it('autoConnect() stays idle while the flag is set, including after a reload', async () => {
    localStorage.setItem(RFID_MANUAL_DISCONNECT_KEY, '1');
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.granted = [port];
    const { service } = setup(serial);
    expect(service.manuallyDisconnected()).toBe(true);
    await service.autoConnect();
    serial.emit('connect', port);
    await flush();
    expect(service.status()).toBe('disconnected');
    expect(port.openCalls).toEqual([]);
  });

  it('either connect button clears the flag, and autoConnect() works again', async () => {
    for (const via of ['connect', 'connectBluetooth'] as const) {
      localStorage.setItem(RFID_MANUAL_DISCONNECT_KEY, '1');
      TestBed.resetTestingModule();
      const serial = new FakeSerial();
      serial.ports = [via === 'connect' ? new FakePort() : bluetoothPort()];
      const { service } = setup(serial);
      await service[via]();
      expect(service.manuallyDisconnected()).toBe(false);
      expect(localStorage.getItem(RFID_MANUAL_DISCONNECT_KEY)).toBeNull();
      expect(service.status()).toBe('connected');
      await service.disconnect();
      await flush();
    }
  });

  it('does not set the flag when the service is destroyed', async () => {
    const serial = new FakeSerial();
    serial.ports = [new FakePort()];
    const { service } = setup(serial);
    await service.connect();
    TestBed.resetTestingModule();
    await flush();
    expect(localStorage.getItem(RFID_MANUAL_DISCONNECT_KEY)).toBeNull();
    expect(service.manuallyDisconnected()).toBe(false);
  });

  it('survives a localStorage that throws on every access', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const serial = new FakeSerial();
    serial.ports = [new FakePort()];
    const { service } = setup(serial);
    await service.connect();
    expect(service.status()).toBe('connected');
    await service.disconnect();
    expect(service.status()).toBe('disconnected');
    expect(service.error()).toBeNull();
  });

  it('can be reconnected with a connect button after a manual disconnect', async () => {
    const serial = new FakeSerial();
    serial.ports = [new FakePort()];
    const { service } = setup(serial);
    await service.connect();
    await service.disconnect();
    await flush();
    await service.connect();
    expect(service.status()).toBe('connected');
  });
});

describe('RfidScannerService Bluetooth nudge for an incomplete frame', () => {
  const REST = 'FDXB    900 255004141903*42FB\r';
  const WAKE = [0x0d, 0x0a];

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  async function btConnected(port: FakePort = bluetoothPort()) {
    const serial = new FakeSerial();
    serial.ports = [port];
    const ctx = setup(serial);
    await ctx.service.connectBluetooth();
    await vi.advanceTimersByTimeAsync(0);
    expect(port.written).toEqual([WAKE]); // the one-time write after opening is kept
    port.written.length = 0;
    return { ...ctx, port };
  }
  const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it('names its defaults: 150 ms, 3 attempts, 300 ms apart', () => {
    expect(RFID_BLUETOOTH_NUDGE_DELAY_MS).toBe(150);
    expect(RFID_BLUETOOTH_NUDGE_MAX_ATTEMPTS).toBe(3);
    expect(RFID_BLUETOOTH_NUDGE_RETRY_MS).toBe(300);
  });

  it('a lone "U" is released by one nudge', async () => {
    const { port, scans, service } = await btConnected();
    port.holdRest(REST, 1, 100);
    port.push('U');
    await advance(RFID_BLUETOOTH_NUDGE_DELAY_MS - 10);
    expect(port.written).toEqual([]);
    await advance(20);
    expect(port.written).toEqual([WAKE]);
    await advance(600);
    expect(scans).toEqual(['900255004141903']);
    expect(port.written).toEqual([WAKE]); // no extra write after the frame completes
    await advance(5000);
    expect(port.written).toEqual([WAKE]);
    expect(service.diagnostic()?.nudges).toBe(1);
    expect(service.status()).toBe('connected');
  });

  it('with the field latency (0.4-0.9 s after the write) the 300 ms retry fires before the data arrives', async () => {
    const { port, scans, service } = await btConnected();
    port.holdRest(REST, 1, 700);
    port.push('U');
    await advance(5000);
    expect(scans).toEqual(['900255004141903']);
    // The 1st nudge released the data, but it took 700 ms: the retries at +300 ms and +600 ms were
    // already sent. Harmless (one extra CR+LF each), and the reason the delay values are unverified.
    expect(port.written.length).toBe(3);
    expect(service.diagnostic()?.nudges).toBe(3);
  });

  it('is released only by the 2nd nudge, 300 ms after the 1st', async () => {
    const { port, scans, service } = await btConnected();
    port.holdRest(REST, 2, 100);
    port.push('U');
    await advance(RFID_BLUETOOTH_NUDGE_DELAY_MS + 10);
    expect(port.written.length).toBe(1);
    await advance(RFID_BLUETOOTH_NUDGE_RETRY_MS);
    expect(port.written.length).toBe(2);
    await advance(200);
    expect(scans).toEqual(['900255004141903']);
    await advance(5000);
    expect(port.written.length).toBe(2);
    expect(service.diagnostic()?.nudges).toBe(2);
  });

  it('is released only by the 3rd nudge', async () => {
    const { port, scans, service } = await btConnected();
    port.holdRest(REST, 3, 100);
    port.push('U');
    await advance(RFID_BLUETOOTH_NUDGE_DELAY_MS + 2 * RFID_BLUETOOTH_NUDGE_RETRY_MS + 20);
    expect(port.written.length).toBe(3);
    await advance(200);
    expect(scans).toEqual(['900255004141903']);
    await advance(5000);
    expect(port.written.length).toBe(3);
    expect(service.diagnostic()?.nudges).toBe(3);
  });

  it('never released: stops after 3 nudges, no more writes, no error shown', async () => {
    const { port, scans, service } = await btConnected();
    port.push('U');
    await advance(10_000);
    expect(port.written).toEqual([WAKE, WAKE, WAKE]);
    expect(scans).toEqual([]);
    expect(service.status()).toBe('connected');
    expect(service.error()).toBeNull();
    expect(service.diagnostic()?.nudges).toBe(3);
    expect(service.diagnostic()?.wakeWriteFailure).toBeUndefined();
  });

  it('a complete frame never causes a write', async () => {
    const { port, scans, service } = await btConnected();
    port.push(FRAME);
    await advance(5000);
    expect(scans).toEqual(['900255004141903']);
    expect(port.written).toEqual([]);
    expect(service.diagnostic()).toBeNull();
  });

  it('an empty or non-frame buffer never causes a write', async () => {
    const { port } = await btConnected();
    port.push('noise\r');
    port.push('hello');
    await advance(5000);
    expect(port.written).toEqual([]);
  });

  it('a frame that keeps arriving within the delay is not nudged', async () => {
    const { port, scans } = await btConnected();
    port.push('UFDXB    900 25');
    await advance(100);
    port.push('5004141903*42');
    await advance(100);
    port.push('FB\r');
    await advance(5000);
    expect(scans).toEqual(['900255004141903']);
    expect(port.written).toEqual([]);
  });

  it('two frames where the second is fully held: frame 1 completes, frame 2 is nudged once', async () => {
    const { port, scans } = await btConnected();
    port.push(FRAME);
    await advance(2000);
    expect(port.written).toEqual([]);
    port.holdRest('FDXB 900 255004141904*42FB\r', 1, 100);
    port.push('U');
    await advance(RFID_BLUETOOTH_NUDGE_DELAY_MS + 10);
    expect(port.written).toEqual([WAKE]);
    await advance(300);
    expect(scans).toEqual(['900255004141903', '900255004141904']);
    await advance(5000);
    expect(port.written).toEqual([WAKE]);
  });

  it('the attempts are counted per incomplete frame', async () => {
    const { port, scans } = await btConnected();
    port.push('U');
    await advance(10_000);
    expect(port.written.length).toBe(3);
    port.push(REST); // finally completes
    await advance(10);
    expect(scans).toEqual(['900255004141903']);
    port.push('U');
    await advance(10_000);
    expect(port.written.length).toBe(6);
  });

  it('never writes to a USB port, even with an incomplete frame', async () => {
    const serial = new FakeSerial();
    const port = new FakePort();
    serial.ports = [port];
    const { service, scans } = setup(serial);
    await service.connect();
    port.push('U');
    await advance(10_000);
    expect(port.written).toEqual([]);
    expect(scans).toEqual([]);
    expect(service.diagnostic()).toBeNull();
  });

  it('disconnect() mid-nudge leaves no timer and no further writes', async () => {
    const { port, service } = await btConnected();
    port.push('U');
    await advance(RFID_BLUETOOTH_NUDGE_DELAY_MS + 10);
    expect(port.written.length).toBe(1);
    await service.disconnect();
    expect(vi.getTimerCount()).toBe(0);
    await advance(10_000);
    expect(port.written.length).toBe(1);
    expect(service.status()).toBe('disconnected');
    expect(service.error()).toBeNull();
  });

  it('disconnect() before the first nudge leaves no timer', async () => {
    const { port, service } = await btConnected();
    port.push('U');
    await advance(50);
    await service.disconnect();
    expect(vi.getTimerCount()).toBe(0);
    await advance(10_000);
    expect(port.written).toEqual([]);
  });

  it('destroying the service leaves no timer', async () => {
    const { port } = await btConnected();
    port.push('U');
    await advance(50);
    TestBed.resetTestingModule();
    await advance(0);
    expect(vi.getTimerCount()).toBe(0);
    await advance(10_000);
    expect(port.written).toEqual([]);
  });

  it('a read error leaves no timer and no further writes', async () => {
    const { port, service } = await btConnected();
    port.push('U');
    await advance(RFID_BLUETOOTH_NUDGE_DELAY_MS + 10);
    expect(port.written.length).toBe(1);
    port.unplug();
    await advance(0);
    expect(service.status()).toBe('disconnected');
    expect(vi.getTimerCount()).toBe(0);
    await advance(10_000);
    expect(port.written.length).toBe(1);
  });

  it('a failing nudge write never fails the connection; logged once per connection', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const port = bluetoothPort();
    port.failWriteWith = new Error('write refused');
    const serial = new FakeSerial();
    serial.ports = [port];
    const { service, scans } = setup(serial);
    await service.connectBluetooth();
    await advance(0);
    port.push('U');
    await advance(10_000);
    expect(service.status()).toBe('connected');
    expect(service.error()).toBeNull();
    expect(service.diagnostic()?.wakeWriteFailure).toBe('write refused');
    expect(service.diagnostic()?.nudges).toBe(3);
    expect(debug).toHaveBeenCalledTimes(1); // the open write and the nudges share one log line
    port.push(REST);
    await advance(10);
    expect(scans).toEqual(['900255004141903']);
  });

  it('starts counting again on a new connection', async () => {
    const { port, service } = await btConnected();
    port.push('U');
    await advance(10_000);
    expect(service.diagnostic()?.nudges).toBe(3);
    await service.disconnect();
    await service.connectBluetooth();
    await advance(0);
    expect(service.diagnostic()).toBeNull();
  });
});
