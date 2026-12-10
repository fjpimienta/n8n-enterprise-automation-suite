/*
 * Public API Surface of ui-rfid-scanner
 */
export { RFID_MANUAL_DISCONNECT_KEY, RfidScannerService } from './lib/rfid-scanner.service';
export type {
  RfidScannerDiagnostic,
  RfidScannerError,
  RfidScannerErrorCode,
  RfidScannerStatus,
} from './lib/rfid-scanner.service';
export { RfidInputDirective, applyScan } from './lib/rfid-input.directive';
export type { RfidInputMode } from './lib/rfid-input.directive';
export { rfidIso15Validator } from './lib/rfid-iso15.validator';
export { decodeFdxbHexToIso15, isValidIso15, parseFdxbFrame } from './lib/rfid-frame';
export { RFID_BLUETOOTH_WAKE_BYTES, RFID_SERIAL, SPP_UUID } from './lib/rfid-serial.types';
export type { RfidTransport, SerialLike, SerialPortLike } from './lib/rfid-serial.types';
