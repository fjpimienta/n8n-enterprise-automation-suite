// Offline test (pglite, no network): payment corrections (H018) through the UNCHANGED v5 gateway. Runs the REAL code of Build Query and Normalize Data against the REAL
// H010, H013, H014, H015 and H018 migrations, with the allowed_fields and roles those migrations write in crud_models. H018 needs no change in n8n: this test proves it.
// Run: node test_hotel_h018_models.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';

const wf = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../v5-crud.json'), 'utf8'));
const code = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const proposals = path.resolve(import.meta.dirname, '../../../../hosting3m-workspace/projects/hotel-erp/database/proposals');
const require_ = createRequire(import.meta.url);
let pass = 0; let fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };
const node = (json) => ({ first: () => ({ json }), item: { json } });
const run = (src, nodes, input = []) => new Function('$', '$input', 'require', src)((n) => nodes[n], { all: () => input.map((json) => ({ json })) }, require_)[0].json;

const db = new PGlite();
await db.exec(/CREATE TABLE companys[\s\S]*?sp_requires_tenant boolean\);/.exec(fs.readFileSync(path.join(proposals, 'H018_tests.sql'), 'utf8'))[0]);
await db.exec("INSERT INTO hotel_bookings (id_company, status, payment_status, total_amount, amount_paid, check_in) VALUES (1, 'checked_out', 'paid', 1000, 1000, now()), (2, 'confirmed', 'paid', 500, 500, now())");
/** Runs a migration as `psql -v apply=true` does: psql variables replaced, meta-commands and SET LOCAL left out. */
const migrate = async (file, vars = {}) => {
  let sql = fs.readFileSync(path.join(proposals, file), 'utf8').split('-- @@FINALIZE')[0];
  for (const [k, v] of Object.entries({ apply: 'true', rehearse: 'false', ...vars })) sql = sql.replaceAll(`:'${k}'`, `'${v}'`);
  sql = sql.split('\n').filter((l) => !/^\\/.test(l) && !/^BEGIN;$/.test(l) && !/^SET LOCAL/.test(l)).join('\n');
  await db.exec(`BEGIN;\n${sql}\nCOMMIT;`);
};
await migrate('H010_hotel_cash_ledger.sql');
await migrate('H013_hotel_audit_log.sql');
await migrate('H014_period_close.sql');
await migrate('H015_bank_cash_reconciliation.sql', { company: '1', start_date: '2027-01-01' });

const gw = async (model, op, body, tenant = 1, role = 'ADMIN') => {
  const m = (await db.query('SELECT * FROM crud_models WHERE model_name = $1', [model])).rows[0];
  const q = run(code('Build Query'), { 'Security Validation': node({ ...m, operation: op, joins: [] }), WebhookCRUD: node({ body, headers: {} }), 'Extract Auth Context': node({ user: { role }, actor: 'admin@example.test', id_company: tenant }) });
  return (await db.query(q.query, q.values)).rows;
};
const norm = (message) => run(code('Normalize Data'), { 'Security Validation': node({ operation: 'insert', model_name: 'hotel_booking_payments', hooks: {} }) }, [{ message, error: { description: 'Failed query: INSERT INTO hotel_booking_payments' } }]);
const refused = async (...args) => { try { await gw(...args); return null; } catch (e) { return { raw: e.message, ...norm(e.message) }; } };
const today = (await db.query("SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d")).rows[0].d;
const fix = (extra = {}) => ({ fields: { booking_id: 1, paid_at: today, method: 'cash', reason: 'marked paid by mistake', corrected_total: 0, ...extra } });
const booking = async (id) => (await db.query('SELECT status, payment_status, amount_paid::float8 AS paid FROM hotel_bookings WHERE id = $1', [id])).rows[0];

console.log('== before H018: a correction fails closed');
let r = await refused('hotel_booking_payments', 'insert', fix());
ok(r?.error === true && r.code === 'DB_ERROR' && (await booking(1)).paid === 1000, 'the gateway drops the unknown fields and the row without an amount is refused', JSON.stringify(r));
ok((await db.query('SELECT count(*)::int AS n FROM hotel_booking_payments')).rows[0].n === 0, 'nothing was written');

await migrate('H018_payment_corrections.sql');

console.log('== after H018');
let [row] = await gw('hotel_booking_payments', 'insert', fix());
ok(Number(row.amount) === 0 && Number(row.corrected_total) === 0 && row.id_company === 1, 'the answer carries corrected_total, which is how the screen knows H018 is installed', JSON.stringify(row));
let b = await booking(1);
ok(b.paid === 0 && b.payment_status === 'pending' && b.status === 'checked_out', 'the booking is corrected in the same request', JSON.stringify(b));
[row] = await gw('hotel_booking_payments', 'insert', fix({ id: 1, id_company: 2, amount: 9999, corrected_total: '750.50' }));
ok(Number(row.amount) === 750.5 && row.id !== 1 && row.id_company === 1, 'the client cannot set the amount, the id or the company', JSON.stringify(row));
const rows = await gw('hotel_booking_payments', 'getall', { filters: { booking_id: 1 }, sort_by: 'id' });
ok(rows.length === 2 && rows.every((x) => x.booking_id === 1), 'the payments of one booking can be read alone');
r = await refused('hotel_booking_payments', 'insert', fix({ booking_id: 2 }));
ok(/PAYFIX_BOOKING_NOT_FOUND/.test(r?.raw) && (await booking(2)).paid === 500, 'a booking of another company is not reachable', JSON.stringify(r));
r = await refused('hotel_booking_payments', 'insert', fix(), 1, 'EDITOR');
ok(/PAYFIX_ADMIN_ONLY/.test(r?.raw) && r.error === true && !/PAYFIX|INSERT/.test(r.message), 'EDITOR is refused and no internal text reaches the client', JSON.stringify(r));
[row] = await gw('hotel_booking_payments', 'insert', { fields: { booking_id: 1, paid_at: today, amount: 10, method: 'cash' } }, 1, 'EDITOR');
ok(Number(row.amount) === 10 && row.corrected_total === null, 'reception keeps recording ordinary payments');
const audit = (await db.query("SELECT table_name, actor_email, actor_source, new_values ->> 'reason' AS reason FROM hotel_audit_log ORDER BY id LIMIT 2")).rows;
ok(audit[0].table_name === 'hotel_booking_payments' && audit[0].reason === 'marked paid by mistake' && audit[1].table_name === 'hotel_bookings' && audit.every((a) => a.actor_source === 'GATEWAY' && a.actor_email === 'admin@example.test'),
  'the audit log has the payment with its reason and the booking, with the verified user', JSON.stringify(audit));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
