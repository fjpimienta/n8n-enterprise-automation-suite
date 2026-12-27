// Offline test (pglite, no network): the H017 models hotel_shift_cuts and hotel_shift_open behind the v5 gateway. Runs the REAL code of Model Allowlist, Build Query and
// Normalize Data against the REAL H010, H013, H014, H015, H016 and H017 migrations, with the allowed_fields and roles those migrations write in crud_models.
// Run: node test_hotel_h017_models.mjs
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
const run = (src, nodes, { input, json } = {}) => new Function('$', '$input', 'require', '$json', src)((n) => nodes[n], { first: () => ({ json: input }), all: () => (input || []).map((j) => ({ json: j })) }, require_, json)[0].json;

const db = new PGlite();
await db.exec(/CREATE TABLE companys[\s\S]*?sp_requires_tenant boolean\);/.exec(fs.readFileSync(path.join(proposals, 'H017_tests.sql'), 'utf8'))[0]);
await db.exec("INSERT INTO hotel_bookings (id_company, status, payment_status, total_amount, check_in) VALUES (1, 'confirmed', 'pending', 1000, now()), (2, 'confirmed', 'pending', 500, now())");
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
await migrate('H016_expense_method_corrections.sql');
await migrate('H017_shift_cash_cuts.sql');

const build = async (model, op, body, tenant, role = 'EDITOR') => {
  const m = (await db.query('SELECT * FROM crud_models WHERE model_name = $1', [model])).rows[0];
  const cfg = { ...m, operation: op, joins: [] };
  return run(code('Build Query'), { 'Security Validation': node(cfg), WebhookCRUD: node({ body, headers: {} }), 'Extract Auth Context': node({ user: { role }, actor: 'reception@example.test', id_company: tenant }) });
};
const gw = async (...args) => { const q = await build(...args); return (await db.query(q.query, q.values)).rows; };
const norm = (message) => new Function('$', '$input', code('Normalize Data'))(() => ({ first: () => ({ json: { operation: 'insert', model_name: 'hotel_shift_cuts', hooks: {} } }) }), { all: () => [{ json: { message, error: { description: 'Failed query: INSERT INTO hotel_shift_cuts' } } }] })[0].json;
const refused = async (...args) => { try { await gw(...args); return null; } catch (e) { return norm(e.message); } };
const today = (await db.query("SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d")).rows[0].d;

console.log('== Model Allowlist');
const allow = (model) => run(code('Model Allowlist'), { WebhookCRUD: node({ params: { model } }) }, { input: { model_name: model } });
ok(allow('hotel_shift_cuts').model_allowed === true && allow('hotel_shift_open').model_allowed === true, 'both H017 models are served by v5');
ok(allow('vw_hotel_shift_open').code === 'MODEL_NOT_ALLOWED', 'the view name is not a model');

console.log('== open shift and first cut');
let open = await gw('hotel_shift_open', 'getall', { limit: 1 }, 1);
ok(open.length === 1 && Number(open[0].id_company) === 1 && open[0].previous_id === null && open[0].expected_cash === null, 'getall: one row, only the company of the token, no expected amount before the first cut', JSON.stringify(open));
open = await gw('hotel_shift_open', 'getall', { filters: { id_company: 2 } }, 1);
ok(open.length === 1 && Number(open[0].id_company) === 1, 'a spoofed id_company is ignored');
let [cut] = await gw('hotel_shift_cuts', 'insert', { fields: { previous_id: null, expected_cash: null, counted_cash: 1500, withdrawn_cash: 1000, note: null } }, 1);
ok(Number(cut.left_cash) === 500 && Number(cut.difference) === 0 && cut.closed_by === 'reception@example.test' && cut.closed_by_role === 'EDITOR', 'EDITOR saves the first cut; the actor comes from the token', JSON.stringify(cut));

console.log('== a shift');
await gw('hotel_booking_payments', 'insert', { fields: { booking_id: 1, paid_at: today, amount: 700, method: 'cash' } }, 1);
[open] = await gw('hotel_shift_open', 'getall', {}, 1);
ok(Number(open.expected_cash) === 1200 && Number(open.cash_in_count) === 1, 'the payment recorded through the gateway is in the open shift', JSON.stringify(open));
let r = await refused('hotel_shift_cuts', 'insert', { fields: { previous_id: cut.id, expected_cash: '500.00', counted_cash: 500 } }, 1);
ok(r?.error === true && r.code === 'SHIFT_CHANGED' && /movimientos nuevos/.test(r.message), 'an amount read before the payment is refused', JSON.stringify(r));
r = await refused('hotel_shift_cuts', 'insert', { fields: { previous_id: open.previous_id, expected_cash: open.expected_cash, counted_cash: 1190 } }, 1);
ok(r?.code === 'SHIFT_NOTE_REQUIRED', 'a difference without a note is refused', JSON.stringify(r));
[cut] = await gw('hotel_shift_cuts', 'insert', { fields: { id: 1, id_company: 2, previous_id: open.previous_id, expected_cash: open.expected_cash, counted_cash: '1190', withdrawn_cash: '690', note: 'faltó cambio', difference: 0, closed_by: 'forged' } }, 1);
ok(cut.id !== 1 && cut.id_company === 1 && Number(cut.difference) === -10 && cut.closed_by === 'reception@example.test', 'the client cannot set id, company, difference or actor', JSON.stringify(cut));
ok((await gw('hotel_shift_cuts', 'getall', {}, 1)).length === 2 && (await gw('hotel_shift_cuts', 'getall', {}, 2)).length === 0, 'the history is scoped by company');
const audit = (await db.query("SELECT actor_email, actor_source FROM hotel_audit_log WHERE table_name = 'hotel_shift_cuts'")).rows;
ok(audit.length === 2 && audit.every((a) => a.actor_source === 'GATEWAY' && a.actor_email === 'reception@example.test'), 'each cut is in the audit log with its user');
const models = (await db.query("SELECT allowed_ops FROM crud_models WHERE model_name LIKE 'hotel_shift_%'")).rows;
ok(models.length === 2 && models.every((m) => !m.allowed_ops.includes('UPDATE') && !m.allowed_ops.includes('DELETE')), 'no UPDATE and no DELETE operation');

console.log('== error codes (Normalize Data)');
for (const c of ['SHIFT_CHANGED', 'SHIFT_NOTE_REQUIRED', 'SHIFT_COUNT_INVALID', 'SHIFT_WITHDRAWN_INVALID', 'SHIFT_ROLE_NOT_ALLOWED']) {
  const n = norm(`${c}: detail`);
  ok(n.error === true && n.code === c && n.data === null && !/SHIFT_|INSERT|\$\d/.test(n.message), `${c} -> stable code and Spanish message`);
}
ok(norm('EXPENSE_METHOD_DELETED: x').code === 'EXPENSE_METHOD_DELETED' && norm('duplicate key value').code === 'DB_ERROR', 'the other codes are unchanged');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
