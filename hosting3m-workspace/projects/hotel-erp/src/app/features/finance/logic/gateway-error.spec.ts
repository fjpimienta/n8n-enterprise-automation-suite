import { friendlyError, GatewayError, gatewayMessage, periodClosedMessage, throwIfGatewayError } from './gateway-error';

describe('gateway-error', () => {
  it('builds the period closed message with a dd/mm/yyyy date', () => {
    expect(periodClosedMessage('2026-10-31')).toBe('El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.');
  });

  it('uses the code and date the gateway sends', () => {
    const m = gatewayMessage({ error: true, code: 'PERIOD_CLOSED', closed_through: '2026-10-31', message: 'ignored' }, 'fallback');
    expect(m).toEqual({ message: 'El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.', code: 'PERIOD_CLOSED', closedThrough: '2026-10-31' });
  });

  it('understands the raw text of an older gateway', () => {
    const m = gatewayMessage({ error: true, message: 'PERIOD_CLOSED: INSERT of hotel_expenses dated 2026-10-12 is in a period closed through 2026-10-31' }, 'fallback');
    expect(m.message).toBe('El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.');
  });

  it('never passes SQL text or internals to the user', () => {
    for (const leak of ['Failed query: INSERT INTO hotel_expenses (a) VALUES ($1)', 'select x from y where z', 'error in hotel_set_actor($1, $2)']) {
      expect(gatewayMessage({ error: true, message: leak }, 'No se pudo guardar.').message).toBe('No se pudo guardar.');
    }
  });

  it('throws only on error: true and keeps a safe Spanish message', () => {
    expect(() => throwIfGatewayError({ data: [] }, 'x')).not.toThrow();
    try { throwIfGatewayError({ error: true, code: 'DB_ERROR', message: 'No se pudo guardar el cambio.' }, 'x'); throw new Error('should not reach'); }
    catch (e) { expect(e).toBeInstanceOf(GatewayError); expect((e as GatewayError).code).toBe('DB_ERROR'); expect(friendlyError(e, 'fb')).toBe('No se pudo guardar el cambio.'); }
    expect(friendlyError(new Error('boom'), 'fb')).toBe('fb');
  });
});
