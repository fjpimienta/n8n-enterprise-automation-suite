/**
 * Parsing of the frames sent by the V8-BT2 FDX-B reader (ISO 11784 / 11785).
 *
 * Two frame layouts are accepted:
 *  - USB serial (CP2102, 9600 baud): "UFDXB 900 255004141903*42FB\r"
 *  - Legacy hexadecimal layout:      "UFDXB 8001E13B5F6E694F\r"
 *
 * Both resolve to the 15-digit ISO number (3-digit country/manufacturer code + 12-digit
 * national ID). The trailing "*42FB" checksum of the USB layout is NOT verified: its algorithm
 * is not documented by the vendor, so the parser relies on the strict digit layout instead.
 *
 * Validation is deliberately limited to "exactly 15 digits": the 900 prefix is a shared
 * manufacturer code and says nothing about the animal's country.
 */
const ISO_15_PATTERN = /^\d{15}$/;
const FRAME_DECIMAL = /UFDXB\s+(\d{3})\s+(\d{12})(?!\d)/;
const FRAME_HEX = /UFDXB\s+([0-9A-Fa-f]{16})(?![0-9A-Fa-f])/;

/** True only for a string of exactly 15 ASCII digits. */
export function isValidIso15(value: unknown): value is string {
  return typeof value === 'string' && ISO_15_PATTERN.test(value);
}

/** ISO 11784 layout: bits 47-38 = country (10 bits), bits 37-0 = national ID (38 bits). */
export function decodeFdxbHexToIso15(hex: string): string {
  const value = BigInt('0x' + hex);
  const country = (value >> 38n) & 0x3ffn;
  const nationalId = value & 0x3fffffffffn;
  return country.toString().padStart(3, '0') + nationalId.toString().padStart(12, '0');
}

/** Returns the 15-digit ISO number found in a frame line, or null when the line is not a valid frame. */
export function parseFdxbFrame(line: string): string | null {
  const decimal = FRAME_DECIMAL.exec(line);
  if (decimal) {
    const iso = decimal[1] + decimal[2];
    return isValidIso15(iso) ? iso : null;
  }
  const hex = FRAME_HEX.exec(line);
  if (hex) {
    const iso = decodeFdxbHexToIso15(hex[1]);
    return isValidIso15(iso) ? iso : null;
  }
  return null;
}
