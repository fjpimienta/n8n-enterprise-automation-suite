import { TestBed } from '@angular/core/testing';
import { RfidScannerService } from './rfid-scanner.service';
import { RFID_SERIAL } from './rfid-serial.types';
import { FakePort, FakeSerial, domError, flush } from './testing/fake-serial';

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
