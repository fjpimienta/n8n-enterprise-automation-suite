import { decodeFdxbHexToIso15, isValidIso15, parseFdxbFrame } from './rfid-frame';

describe('rfid-frame', () => {
  it('parses the USB serial frame', () => {
    expect(parseFdxbFrame('UFDXB 900 255004141903*42FB')).toBe('900255004141903');
  });

  it('parses the USB serial frame without checksum and with a trailing CR', () => {
    expect(parseFdxbFrame('UFDXB 900 255004141903\r')).toBe('900255004141903');
  });

  it('parses the legacy hexadecimal frame', () => {
    expect(parseFdxbFrame('UFDXB 8001E13B5F6E694F')).toBe('900255004141903');
  });

  it('decodes the ISO 11784 hex payload', () => {
    expect(decodeFdxbHexToIso15('8001E13B5F6E694F')).toBe('900255004141903');
  });

  it('does not return the bit-reversed number of the old decoder', () => {
    expect(parseFdxbFrame('UFDXB 8001E13B5F6E694F')).not.toBe('475252807970817');
  });

  it('keeps leading zeros of the national ID', () => {
    expect(parseFdxbFrame('UFDXB 484 000000000007')).toBe('484000000000007');
  });

  it('accepts the shared 900 code and any other 3-digit prefix', () => {
    expect(parseFdxbFrame('UFDXB 900 000000000001')).toBe('900000000000001');
    expect(parseFdxbFrame('UFDXB 982 123456789012')).toBe('982123456789012');
  });

  it('ignores noise and partial frames', () => {
    expect(parseFdxbFrame('')).toBeNull();
    expect(parseFdxbFrame('UFDXB 900 2550041')).toBeNull();
    expect(parseFdxbFrame('hello')).toBeNull();
    expect(parseFdxbFrame('900 255004141903')).toBeNull();
  });

  it('rejects a national ID longer than 12 digits instead of truncating it', () => {
    expect(parseFdxbFrame('UFDXB 900 2550041419031')).toBeNull();
  });

  it('rejects hex payloads that do not fit 15 digits', () => {
    expect(parseFdxbFrame('UFDXB FFFFFFFFFFFFFFFF')).toBeNull();
  });

  it('validates exactly 15 digits', () => {
    expect(isValidIso15('900255004141903')).toBe(true);
    expect(isValidIso15('90025500414190')).toBe(false);
    expect(isValidIso15('9002550041419031')).toBe(false);
    expect(isValidIso15('90025500414190A')).toBe(false);
    expect(isValidIso15(' 900255004141903')).toBe(false);
    expect(isValidIso15('900255004141903\n')).toBe(false);
    expect(isValidIso15(900255004141903)).toBe(false);
    expect(isValidIso15(null)).toBe(false);
  });
});
