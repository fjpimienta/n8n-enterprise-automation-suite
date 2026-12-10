import { TestBed } from '@angular/core/testing';
import { ChatScanner } from 'ui-chat';
import { RFID_SERIAL, RfidScannerService } from 'ui-rfid-scanner';

describe('RfidScannerService as the chat reader (CHAT_SCANNER_TOKEN)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('satisfies ChatScanner and exposes the optional actions the chat shows', () => {
    TestBed.configureTestingModule({ providers: [{ provide: RFID_SERIAL, useValue: null }] });
    // The host binds the token with `useExisting`, which is not type-checked: this assignment is.
    const scanner: ChatScanner = TestBed.inject(RfidScannerService);
    expect(typeof scanner.connectBluetooth).toBe('function');
    expect(typeof scanner.disconnect).toBe('function');
    expect(typeof scanner.manuallyDisconnected).toBe('function');
  });
});
