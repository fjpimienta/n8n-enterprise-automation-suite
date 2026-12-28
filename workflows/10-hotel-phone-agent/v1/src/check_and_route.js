// Fail closed: nothing below the signature check runs for a request that Retell did not sign.
const { timingSafeEqual } = require('crypto');
const { raw, signature, signed_at, expected } = $input.first().json;
const FIVE_MINUTES = 5 * 60 * 1000;

const out = (route, extra = {}) => [{ json: { route, http_status: 200, ...extra } }];
const answer = (estado, mensaje) => out('reply', { reply: { estado, mensaje } });
const denied = () => out('reply', { http_status: 401, reply: { message: 'Unauthorized', code: 'INVALID_SIGNATURE' } });

if (!signature || !/^[0-9a-f]{64}$/.test(String(expected))) return denied();
if (!timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'))) return denied();
if (Math.abs(Date.now() - signed_at) > FIVE_MINUTES) return denied();

let body;
try { body = JSON.parse(raw); } catch { body = null; }
if (!body || typeof body !== 'object') return out('reply', { http_status: 400, reply: { message: 'Invalid body', code: 'INVALID_BODY' } });

const text = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');
const call = body.call && typeof body.call === 'object' ? body.call : {};
const from_number = text(call.from_number, 40);

// --- Events ---
if (body.event) {
  if (body.event !== 'call_analyzed' || !call.call_id) return out('reply', { reply: { ok: true } });
  const analysis = call.call_analysis ?? {};
  const custom = analysis.custom_analysis_data ?? {};
  return out('summary', {
    reply: { ok: true },
    call_id: text(call.call_id, 100),
    from_number,
    seconds: Math.round(Number(call.duration_ms) / 1000) || 0,
    started_at: Number(call.start_timestamp) || null,
    ended_by: text(call.disconnection_reason, 60),
    alert: text(custom.alerta, 60),
    summary: text(custom.resumen, 2000) || text(analysis.call_summary, 2000),
  });
}

// --- Functions of the agent ---
const args = body.args && typeof body.args === 'object' ? body.args : {};

if (body.name === 'consultar_disponibilidad') {
  // Real calendar day in YYYY-MM-DD (2027-02-30 is rejected).
  const isDay = (v) => {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(v + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  };
  // Today at the hotel, not in UTC.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const { entrada, salida } = args;
  if (!isDay(entrada) || !isDay(salida)) return answer('datos_invalidos', 'Faltan las fechas o no existen. Pide de nuevo el día de entrada y el de salida.');
  if (entrada < today) return answer('datos_invalidos', `La fecha de entrada ya pasó. Hoy es ${today}. Confirma la fecha con la persona.`);
  if (salida <= entrada) return answer('datos_invalidos', 'La salida debe ser al menos un día después de la entrada. Confirma las fechas con la persona.');
  const nights = Math.round((Date.parse(salida) - Date.parse(entrada)) / 86400000);
  if (nights > 30) return answer('tomar_recado', 'Una estancia de más de 30 noches la atiende el personal. Ofrece tomar un recado.');
  const guests = args.personas === undefined || args.personas === null || args.personas === '' ? null : Number(args.personas);
  if (guests !== null && (!Number.isInteger(guests) || guests < 1)) return answer('datos_invalidos', 'El número de personas no es válido. Pregúntalo de nuevo.');
  return out('availability', { checkin: entrada, checkout: salida, nights, guests });
}

if (body.name === 'tomar_recado') {
  const name = text(args.nombre, 150);
  const reason = text(args.motivo, 1000);
  let phone = text(args.telefono, 40).replace(/\D/g, '');
  if (phone.length === 13 && phone.startsWith('521')) phone = phone.slice(3);
  if (phone.length === 12 && phone.startsWith('52')) phone = phone.slice(2);
  if (name.length < 2) return answer('datos_invalidos', 'Falta el nombre. Pregúntalo de nuevo.');
  if (phone.length < 10 || phone.length > 15) return answer('datos_invalidos', 'El teléfono debe tener 10 dígitos. Pídelo de nuevo, dígito por dígito.');
  if (reason.length < 3) return answer('datos_invalidos', 'Falta el motivo. Pregúntalo de nuevo.');
  return out('message', { name, phone, reason, urgent: args.urgente === true, from_number, call_id: text(call.call_id, 100) });
}

return answer('error', 'Esa función no existe. Ofrece tomar un recado.');
