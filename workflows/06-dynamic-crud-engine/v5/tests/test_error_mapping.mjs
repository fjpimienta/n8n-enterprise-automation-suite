// Offline test: the "Normalize Data" node turns a Postgres error item into a safe answer (HTTP 200, error: true, stable code, short Spanish message).
// The raw message, the failed query text and constraint names must never reach the client. Run: node test_error_mapping.mjs
import fs from 'node:fs';
import path from 'node:path';

const wf = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../v5-crud.json'), 'utf8'));
const code = wf.nodes.find((n) => n.name === 'Normalize Data').parameters.jsCode;
let pass = 0; let fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };
const run = (items, operation = 'insert') => new Function('$', '$input', code)(
  (n) => ({ first: () => ({ json: { operation, model_name: 'hotel_expenses', hooks: {} } }) }),
  { all: () => items.map((json) => ({ json })) },
)[0].json;

const FAILED_QUERY = 'Failed query: INSERT INTO hotel_expenses (description) VALUES ($1) ON CONFLICT (id) DO UPDATE SET description = EXCLUDED.description WHERE hotel_expenses.id_company = hotel_set_actor($13, $14, $12) RETURNING *;';
const leaks = (r) => /INSERT INTO|VALUES|Failed query|\$\d|hotel_set_actor|ON CONFLICT/i.test(JSON.stringify(r));

console.log('== period closed');
let r = run([{ message: 'PERIOD_CLOSED: INSERT of hotel_expenses dated 2026-10-12 is in a period closed through 2026-10-31', error: { description: FAILED_QUERY } }]);
ok(r.error === true && r.code === 'PERIOD_CLOSED' && r.closed_through === '2026-10-31', 'PERIOD_CLOSED with the closed-through date');
ok(r.message === 'El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.', 'Spanish message with dd/mm/yyyy', r.message);
ok(!leaks(r), 'nothing of the failed query reaches the client', JSON.stringify(r));
ok(r.data === null, 'data is null');

console.log('== error given as a string (n8n continueOnFail item)');
r = run([{ error: 'PERIOD_CLOSED: UPDATE of hotel_booking_payments dated 2026-10-15 is in a period closed through 2026-10-31' }], 'update');
ok(r.code === 'PERIOD_CLOSED' && r.closed_through === '2026-10-31' && r.operation === 'update', 'string error is understood');

console.log('== other period rules');
ok(run([{ error: {}, message: 'PERIOD_DATE_REQUIRED: INSERT of a hotel_expenses row without a date is refused' }]).code === 'PERIOD_DATE_REQUIRED', 'PERIOD_DATE_REQUIRED');
ok(run([{ error: {}, message: 'PERIOD_ADMIN_ONLY: only the ADMIN role can close or reopen a period' }]).code === 'PERIOD_ADMIN_ONLY', 'PERIOD_ADMIN_ONLY');
ok(run([{ error: {}, message: 'PERIOD_NOT_MONTH_END: x' }]).code === 'PERIOD_NOT_MONTH_END', 'other PERIOD_* keep their code with a generic message');

console.log('== anything else is generic and leak free');
r = run([{ error: {}, message: 'duplicate key value violates unique constraint "hotel_guests_email_key"', error: { description: FAILED_QUERY } }]);
ok(r.error === true && r.code === 'DB_ERROR' && !/hotel_guests_email_key|duplicate/.test(r.message), 'constraint names are not exposed', r.message);
ok(!leaks(r), 'no SQL in the answer');
r = run([{ error: {}, message: 'hotel_set_actor: empty or oversized actor' }]);
ok(r.code === 'ACTOR_INVALID' && !leaks(r), 'actor errors map to ACTOR_INVALID');
r = run([{ error: { message: 'boom', description: FAILED_QUERY } }]);
ok(r.code === 'DB_ERROR' && !leaks(r), 'object error with only a description leaks nothing');

console.log('== normal results are unchanged');
r = run([{ id: 1, description: 'x' }]);
ok(r.error === false && r.data.id === 1 && r.code === undefined, 'a successful insert still returns the row');
r = run([], 'update');
ok(r.error === true && /No se actualizó/.test(r.message), 'update with no rows keeps its message');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
