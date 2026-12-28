// Offline test: runs the REAL jsCode of v1_hotel_phone_agent.json with n8n stubbed, no network.
// Usage: node workflows/10-hotel-phone-agent/v1/tests/test_phone_agent.mjs
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const dir = path.resolve(import.meta.dirname, '..');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const workflow = JSON.parse(read('v1_hotel_phone_agent.json'));
const node = (name) => workflow.nodes.find((n) => n.name === name);
const requireStub = createRequire(import.meta.url);
const AsyncFunction = (async () => {}).constructor;

let failed = 0;
const ok = (condition, name, extra) => { if (!condition) failed++; console.log(condition ? '  PASS' : '  FAIL', name, condition ? '' : JSON.stringify(extra) ?? ''); };

const run = (name, item, nodes = {}, staticData = {}) => {
  const input = { first: () => item, all: () => [item] };
  const $ = (n) => ({ first: () => ({ json: nodes[n] }), all: () => [{ json: nodes[n] }] });
  const self = { helpers: { getBinaryDataBuffer: async () => Buffer.from(item.binary.data, 'utf8') } };
  return new AsyncFunction('$input', '$', 'require', '$getWorkflowStaticData', node(name).parameters.jsCode).call(self, input, $, requireStub, () => staticData);
};

const KEY = 'test-key-not-real';
const hmac = (key, value) => createHmac('sha256', key).update(value).digest('hex');
/** Signs like retell-sdk (`v=<ms>,d=<hex>` over body + timestamp) and runs the nodes up to "Check & Route". */
async function send(body, { key = KEY, at = Date.now(), header, tamper = (raw) => raw } = {}) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const signature = header === undefined ? `v=${at},d=${hmac(key, raw + at)}` : header;
  const [request] = await run('Read Request', { json: { headers: { 'x-retell-signature': signature } }, binary: { data: tamper(raw) } });
  const [result] = await run('Check & Route', { json: { ...request.json, expected: hmac(KEY, request.json.signed_value) } });
  return result.json;
}
const tool = (name, args, call = { call_id: 'call_1', from_number: '+529610000000' }) => send({ name, args, call });
const dayFromNow = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

console.log('== signature');
const probe = { name: 'consultar_disponibilidad', args: { entrada: dayFromNow(10), salida: dayFromNow(11) }, call: {} };
ok((await send(probe)).route === 'availability', 'signed request passes');
for (const [name, options] of Object.entries({
  'no header': { header: null }, 'malformed header': { header: 'v=1,d=zz' }, 'other key': { key: 'other' },
  'body changed after signing': { tamper: (raw) => raw.replace('consultar', 'Consultar') },
  'older than 5 minutes': { at: Date.now() - 301000 }, 'from the future': { at: Date.now() + 301000 },
})) {
  const r = await send(probe, options);
  ok(r.http_status === 401 && r.route === 'reply', name, r);
}
ok((await send('not json')).http_status === 400, 'signed but not JSON');

console.log('== consultar_disponibilidad');
for (const [name, args] of Object.entries({
  'no dates': {}, 'impossible day': { entrada: '2099-02-30', salida: '2099-03-02' }, 'past': { entrada: '2020-01-01', salida: '2020-01-02' },
  'same day': { entrada: '2099-01-01', salida: '2099-01-01' }, 'zero people': { entrada: '2099-01-01', salida: '2099-01-02', personas: 0 },
  'text instead of people': { entrada: '2099-01-01', salida: '2099-01-02', personas: 'dos' },
})) ok((await tool('consultar_disponibilidad', args)).reply?.estado === 'datos_invalidos', name);
ok((await tool('consultar_disponibilidad', { entrada: '2099-01-01', salida: '2099-03-01' })).reply?.estado === 'tomar_recado', 'more than 30 nights');

// Numbers come as strings, as PostgreSQL sends them.
const RATES = [{ type: 'Sencilla', available_count: '6', price: '500.00' }, { type: 'Kingsize', available_count: '4', price: '600.00' },
  { type: 'Doble', available_count: '7', price: '700.00' }, { type: 'Triple', available_count: '1', price: '900.00' }];
const availability = async (guests, response = { status: 'success', data: RATES }) => {
  const asked = (await tool('consultar_disponibilidad', { entrada: '2099-01-02', salida: '2099-01-04', personas: guests }));
  return (await run('Availability Reply', { json: response }, { 'Check & Route': asked }))[0].json.reply;
};
const pick = (r) => r.habitaciones?.map((h) => [h.tipo, h.precio_por_noche, h.total_estancia]);
ok(JSON.stringify(pick(await availability(2))) === '[["Matrimonial",500,1000],["King Size",600,1200],["Doble",700,1400],["Triple",900,1800]]', 'two people, two nights', await availability(2));
ok(JSON.stringify(pick(await availability(3)).slice(0, 2)) === '[["Matrimonial",600,1200],["King Size",600,1200]]', 'third person pays 100 in a Matrimonial', await availability(3));
ok(JSON.stringify(pick(await availability(8))) === '[["Triple",1100,2200]]', 'eight people only fit in a Triple', await availability(8));
const group = await availability(12);
const combo = (o) => [o.cuartos.map((c) => `${c.cuartos} ${c.tipo}`).join(' + '), o.total_por_noche, o.total_estancia].join(' | ');
ok(group.estado === 'varias_habitaciones' && combo(group.combinaciones[0]) === '1 Triple + 1 Doble + 1 Matrimonial | 2100 | 4200', 'twelve people: cheapest split (owner, 2026-12-28)', group.combinaciones);
ok(group.combinaciones.every((c, i, all) => !i || c.total_por_noche >= all[i - 1].total_por_noche), 'splits go from cheapest to dearest');
ok(group.habitaciones.find((h) => h.tipo === 'Matrimonial').precio_por_noche === 500, 'twelve people: price of each room without extras');
const scarce = await availability(12, { status: 'success', data: [{ type: 'doble', available_count: '1', price: '700' }, { type: 'sencilla', available_count: '4', price: '500' }] });
ok(combo(scarce.combinaciones[0]) === '1 Doble + 4 Matrimonial | 2700 | 5400', 'never offers more rooms than there are', scarce);
ok((await availability(200)).estado === 'tomar_recado', 'a group larger than the hotel');
ok((await availability(undefined)).habitaciones.length === 4, 'without number of people');
ok((await availability(2)).fechas === 'del viernes, 2 de enero de 2099 al domingo, 4 de enero de 2099', 'dates in words', (await availability(2)).fechas);
ok((await availability(2, { status: 'success', data: [] })).estado === 'sin_lugar', 'sold out');
for (const [name, r] of Object.entries({ 'empty body': {}, 'request error': { error: { message: 'timeout' } }, 'error status': { status: 'error' } })) ok((await availability(2, r)).estado === 'error', name);

console.log('== tomar_recado');
const message = { nombre: 'Ana <b>López</b>', telefono: '+52 1 961 123 4567', motivo: 'Factura', urgente: false };
const saved = await tool('tomar_recado', message);
ok(saved.route === 'message' && saved.phone === '9611234567' && saved.from_number === '+529610000000', 'valid message, phone normalized', saved);
ok((await tool('tomar_recado', { ...message, telefono: '961 123' })).reply?.estado === 'datos_invalidos', 'short phone');
ok((await tool('tomar_recado', { ...message, nombre: '' })).reply?.estado === 'datos_invalidos', 'no name');
ok((await tool('tomar_recado', { ...message, motivo: 'x'.repeat(5000) })).reason.length === 1000, 'long reason is cut');
ok((await run('Message Reply', { json: { messageId: 'x' } }))[0].json.reply.estado === 'guardado', 'mail accepted');
ok((await run('Message Reply', { json: { error: 'x' } }))[0].json.reply.estado === 'error', 'mail refused: the caller is told');
ok((await tool('buscar_huesped', { nombre: 'x' })).reply?.estado === 'error', 'unknown function');

console.log('== events');
const event = { event: 'call_analyzed', call: { call_id: 'call_9', from_number: '+525500000000', duration_ms: 61000, call_analysis: { call_summary: 'English', custom_analysis_data: { alerta: 'amenaza', resumen: 'Texto' } } } };
const analyzed = await send(event);
ok(analyzed.route === 'summary' && analyzed.alert === 'amenaza' && analyzed.summary === 'Texto' && analyzed.seconds === 61, 'summary', analyzed);
ok((await send({ ...event, call: { call_id: 'c' } })).route === 'summary', 'summary without analysis');
ok((await send({ ...event, event: 'call_started' })).route === 'reply', 'other events are ignored');
const memory = {};
const first = await run('Skip Duplicates', { json: {} }, { 'Check & Route': analyzed }, memory);
const second = await run('Skip Duplicates', { json: {} }, { 'Check & Route': analyzed }, memory);
ok(first.length === 1 && second.length === 0, 'a repeated event sends one e-mail');

console.log('== limits of the workflow');
const types = new Set(workflow.nodes.map((n) => n.type));
ok(![...types].some((t) => /postgres|mcp|langchain|executeCommand/i.test(t)), 'no access to the database or MCP', [...types]);
ok(!/hotel_guests|hotel_bookings/.test(JSON.stringify(workflow)), 'no guest or booking table is named');
// n8n refuses these property names inside {{ }} (found in a real run: the e-mail was never sent).
ok(!/\{\{[^}]*\.(caller|callee|arguments|prototype|constructor)\b/.test(JSON.stringify(workflow.nodes.map((n) => n.parameters))), 'no expression uses a name that n8n blocks');
ok(workflow.settings.saveDataSuccessExecution === 'none', 'successful runs are not stored');
const config = JSON.parse(read('agent_config.json'));
const names = config.llm.general_tools.map((t) => t.name).sort().join();
ok(names === 'consultar_disponibilidad,terminar_llamada,tomar_recado', 'functions of the agent', names);
for (const t of config.llm.general_tools) ok(read('agent_prompt.md').includes('`' + t.name + '`'), `the prompt explains ${t.name}`);
ok(!/\$\s?\d|\b[5-9]00\b/.test(read('agent_prompt.md')), 'no price is written in the prompt');

console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
