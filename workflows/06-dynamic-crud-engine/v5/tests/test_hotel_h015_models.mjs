// Offline test (pglite, no network): the two H015 models (hotel_cash_tracking, hotel_payment_method_corrections) behind the v5 gateway.
// Runs the REAL code of Model Allowlist, Build Query and Normalize Data with the upstream nodes stubbed: tenant scope from the token, a client id_company is
// discarded, protected columns are not settable, and the H015 database error codes are mapped to short Spanish messages without leaking SQL.
// Run: node test_hotel_h015_models.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';

const wf = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../v5-crud.json'), 'utf8'));
const code = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const require_ = createRequire(import.meta.url);
let pass = 0; let fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };
const node = (json) => ({ first: () => ({ json }), item: { json } });
const run = (src, nodes, { input, json } = {}) => new Function('$', '$input', 'require', '$json', src)((n) => nodes[n], { first: () => ({ json: input }), all: () => (input || []).map((j) => ({ json: j })) }, require_, json)[0].json;

const MODELS = {
  hotel_cash_tracking: { table: 'hotel_cash_tracking', pk: 'id_company', fields: ['id_company', 'start_date'] },
  hotel_payment_method_corrections: { table: 'hotel_payment_method_corrections', pk: 'id', fields: ['id_company', 'payment_id', 'new_method', 'reason'] },
};
const db = new PGlite();
await db.exec(`
CREATE FUNCTION hotel_set_actor(p_email text, p_role text, p_company integer) RETURNS integer LANGUAGE plpgsql AS $f$ BEGIN
  IF p_email IS NULL OR length(btrim(p_email)) = 0 THEN RAISE EXCEPTION 'actor'; END IF;
  PERFORM set_config('hotel.actor_email', p_email, true), set_config('hotel.actor_role', p_role, true), set_config('hotel.actor_company', p_company::text, true);
  RETURN p_company; END $f$;
CREATE TABLE hotel_cash_tracking (id_company int PRIMARY KEY, start_date date NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE hotel_payment_method_corrections (id serial PRIMARY KEY, id_company int NOT NULL, payment_id int NOT NULL, old_method text NOT NULL DEFAULT 'cash', new_method text NOT NULL,
  reason text NOT NULL, paid_at date NOT NULL DEFAULT '2027-01-05', corrected_by text NOT NULL DEFAULT 'db', created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO hotel_cash_tracking VALUES (1, '2027-01-01'), (2, '2030-01-01');
INSERT INTO hotel_payment_method_corrections (id_company, payment_id, new_method, reason) VALUES (1, 10, 'transfer', 'company one'), (2, 20, 'cash', 'company two');
`);
const build = (model, op, body, tenant) => {
  const m = MODELS[model];
  const cfg = { table_name: m.table, model_name: model, operation: op, primary_key: m.pk, allowed_fields: m.fields, default_filter: null, joins: [] };
  return run(code('Build Query'), { 'Security Validation': node(cfg), WebhookCRUD: node({ body, headers: {} }), 'Extract Auth Context': node({ user: { role: 'ADMIN' }, actor: 'tester@example.test', id_company: tenant }) });
};
const exec = async (q) => (await db.query(q.query, q.values)).rows;

console.log('== Model Allowlist');
const allow = (model) => run(code('Model Allowlist'), { WebhookCRUD: node({ params: { model } }) }, { input: { model_name: model } });
ok(allow('hotel_cash_tracking').model_allowed === true && allow('hotel_payment_method_corrections').model_allowed === true, 'both H015 models are served by v5');
ok(allow('users').code === 'MODEL_NOT_ALLOWED', 'users is still refused');

console.log('== tenant scope');
let rows = await exec(build('hotel_cash_tracking', 'getall', {}, 1));
ok(rows.length === 1 && rows[0].start_date.toISOString?.().startsWith('2027-01-01') || String(rows[0].start_date).includes('2027'), 'tracking: company 1 sees only its row');
rows = await exec(build('hotel_cash_tracking', 'getall', { filters: { id_company: 2 } }, 1));
ok(rows.length === 1 && rows[0].id_company === 1, 'tracking: a spoofed id_company=2 is ignored');
rows = await exec(build('hotel_payment_method_corrections', 'getall', { fields: { id_company: 2 } }, 1));
ok(rows.length === 1 && rows[0].reason === 'company one', 'corrections: a spoofed id_company=2 is ignored');
rows = await exec(build('hotel_payment_method_corrections', 'insert', { fields: { id_company: 2, payment_id: 11, new_method: 'transfer', reason: 'forged company', id: 99, old_method: 'x', corrected_by: 'forged', paid_at: '2020-01-01' } }, 1));
ok(rows.length === 1 && rows[0].id_company === 1 && rows[0].id !== 99 && rows[0].old_method === 'cash' && rows[0].corrected_by === 'db' && String(rows[0].paid_at).includes('2027'),
   'corrections: tenant from the token; id, old_method, corrected_by and paid_at are not settable by the client');
ok((await exec(build('hotel_payment_method_corrections', 'getall', {}, 2))).length === 1, 'corrections: company 2 untouched');

console.log('== fail-closed');
const throws = (fn) => { try { fn(); return false; } catch (e) { return e.message; } };
ok(throws(() => build('hotel_payment_method_corrections', 'getall', {}, null)), 'no company in the token -> error');
ok(throws(() => build('hotel_payment_method_corrections', 'insert', { fields: { payment_id: 1, new_method: 'cash', reason: 'abcde' } }, 0)), 'company 0 -> error');

console.log('== H015 error codes (Normalize Data)');
const FAILED = 'Failed query: INSERT INTO hotel_cash_movements (id_company) VALUES ($1) WHERE id_company = hotel_set_actor($2,$3,$4)';
const norm = (message) => new Function('$', '$input', code('Normalize Data'))((n) => ({ first: () => ({ json: { operation: 'insert', model_name: 'hotel_cash_movements', hooks: {} } }) }), { all: () => [{ json: { message, error: { description: FAILED } } }] })[0].json;
const cases = {
  OPENING_EXISTS: /ya tiene saldo inicial/, OPENING_DATE_MISMATCH: /fecha de inicio/, OPENING_NO_TRACKING: /fecha de inicio de seguimiento/, OPENING_ADMIN_ONLY: /administrador/,
  CORRECTION_ADMIN_ONLY: /administrador/, CORRECTION_NO_CHANGE: /ya tiene ese método/, CORRECTION_PAYMENT_NOT_FOUND: /No se encontró el cobro/,
};
for (const [c, re] of Object.entries(cases)) {
  const r = norm(`${c}: detail 2027-01-01 hotel_cash_movements_one_opening_idx`);
  ok(r.error === true && r.code === c && re.test(r.message) && r.data === null && !/INSERT|VALUES|hotel_set_actor|_idx|\$\d/.test(JSON.stringify(r)), `${c} -> stable code, Spanish message, no SQL`);
}
ok(norm('PERIOD_CLOSED: INSERT of hotel_payment_method_corrections dated 2026-10-15 is in a period closed through 2026-10-31').message === 'El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.', 'PERIOD_CLOSED still wins for a closed payment date');
ok(norm('duplicate key value violates unique constraint "x"').code === 'DB_ERROR', 'anything else stays generic');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
