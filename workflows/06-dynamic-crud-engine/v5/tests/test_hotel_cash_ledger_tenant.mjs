// Offline test (pglite, no network): the two phase 2 models (hotel_booking_payments, hotel_cash_movements; migration H010) behind the v5 gateway.
// It runs the REAL code of the Model Allowlist, Security Validation and Build Query nodes with the upstream nodes stubbed and checks tenant isolation:
// every row read or written is scoped by the company of the verified token, a client-supplied id_company is discarded, protected columns cannot be set,
// UPDATE/DELETE are denied, and a table that is not in TENANT_COLUMN is still refused. Run: node test_hotel_cash_ledger_tenant.mjs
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
const run = (src, nodes, { input, json } = {}) => new Function('$', '$input', 'require', '$json', src)((n) => nodes[n], { first: () => ({ json: input }) }, require_, json)[0].json;

// Allowed fields exactly as H010 registers them (id, created_at, date_source and derived are NOT client fields).
const MODELS = {
  hotel_booking_payments: { table: 'hotel_booking_payments', fields: ['id_company', 'booking_id', 'paid_at', 'amount', 'method'], ops: ['SELECT', 'INSERT', 'GETALL', 'GETONE'], roles: { select: 'ADMIN,EDITOR', insert: 'ADMIN,EDITOR', update: 'ADMIN', delete: 'ADMIN' } },
  hotel_cash_movements: { table: 'hotel_cash_movements', fields: ['id_company', 'movement_date', 'type', 'account', 'amount', 'note'], ops: ['SELECT', 'INSERT', 'GETALL', 'GETONE'], roles: { select: 'ADMIN', insert: 'ADMIN', update: 'ADMIN', delete: 'ADMIN' } },
};

const db = new PGlite();
await db.exec(`
CREATE FUNCTION hotel_set_actor(p_email text, p_role text, p_company integer) RETURNS integer LANGUAGE plpgsql AS $f$ BEGIN
  IF p_email IS NULL OR length(btrim(p_email)) = 0 THEN RAISE EXCEPTION 'actor'; END IF;
  PERFORM set_config('hotel.actor_email', p_email, true), set_config('hotel.actor_role', p_role, true), set_config('hotel.actor_company', p_company::text, true);
  RETURN p_company; END $f$;
CREATE TABLE hotel_booking_payments (id serial PRIMARY KEY, id_company int NOT NULL, booking_id int NOT NULL, paid_at date NOT NULL, amount numeric NOT NULL, method text NOT NULL,
  date_source text NOT NULL DEFAULT 'RECORDED', created_by int, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE hotel_cash_movements (id serial PRIMARY KEY, id_company int NOT NULL, movement_date date NOT NULL, type text NOT NULL, account text, amount numeric NOT NULL,
  derived boolean NOT NULL DEFAULT false, note text, created_by int, created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO hotel_booking_payments (id_company, booking_id, paid_at, amount, method) VALUES (1, 10, '2026-03-01', 100, 'cash'), (2, 20, '2026-03-02', 999, 'transfer');
INSERT INTO hotel_cash_movements (id_company, movement_date, type, amount) VALUES (1, '2026-03-01', 'TRANSFER_CASH_TO_BANK', 50), (2, '2026-03-02', 'TRANSFER_CASH_TO_BANK', 7777);
`);

const build = (model, op, body, tenant) => {
  const m = MODELS[model];
  const cfg = { table_name: m.table, model_name: model, operation: op, primary_key: 'id', allowed_fields: m.fields, default_filter: null, joins: [] };
  return run(code('Build Query'), { 'Security Validation': node(cfg), WebhookCRUD: node({ body, headers: {} }), 'Extract Auth Context': node({ user: { role: 'ADMIN' }, actor: 'tester@example.test', id_company: tenant }) });
};
const exec = async (q) => (await db.query(q.query, q.values)).rows;

console.log('== Model Allowlist');
const allow = (model) => run(code('Model Allowlist'), { WebhookCRUD: node({ params: { model } }) }, { input: { model_name: model } });
ok(allow('hotel_booking_payments').model_allowed === true, 'hotel_booking_payments is served by v5');
ok(allow('hotel_cash_movements').model_allowed === true, 'hotel_cash_movements is served by v5');
ok(allow('users').code === 'MODEL_NOT_ALLOWED' && allow('companys').code === 'MODEL_NOT_ALLOWED', 'users and companys are still refused');
ok(allow('hotel_booking_payments;drop').code === 'MODEL_NOT_ALLOWED', 'a malformed model name is refused');

console.log('== tenant scope (getall / getone)');
let rows = await exec(build('hotel_booking_payments', 'getall', {}, 1));
ok(rows.length === 1 && Number(rows[0].amount) === 100, 'payments: company 1 sees only its rows');
rows = await exec(build('hotel_booking_payments', 'getall', { filters: { id_company: 2 } }, 1));
ok(rows.length === 1 && Number(rows[0].amount) === 100, 'payments: a spoofed id_company=2 is ignored');
rows = await exec(build('hotel_cash_movements', 'getall', { fields: { id_company: 2 } }, 1));
ok(rows.length === 1 && Number(rows[0].amount) === 50, 'movements: a spoofed id_company=2 is ignored');
rows = await exec(build('hotel_cash_movements', 'getall', {}, 2));
ok(rows.length === 1 && Number(rows[0].amount) === 7777, 'movements: company 2 sees only its rows');
rows = await exec(build('hotel_booking_payments', 'getone', { id: 2 }, 1));
ok(rows.length === 0, 'payments: getone of another company\'s row returns nothing');

console.log('== insert (tenant forced, protected columns not settable)');
rows = await exec(build('hotel_booking_payments', 'insert', { fields: { id_company: 2, booking_id: 11, paid_at: '2026-04-01', amount: 55, method: 'cash', date_source: 'APPROXIMATED_CHECK_IN', created_at: '2020-01-01', id: 2, created_by: 77 } }, 1));
ok(rows.length === 1 && rows[0].id_company === 1, 'payments: id_company comes from the token, not from the client');
ok(rows[0].date_source === 'RECORDED' && rows[0].created_by === null && rows[0].id !== 2 && new Date(rows[0].created_at).getFullYear() >= 2025, 'payments: date_source, created_at, created_by and id cannot be set by the client');
ok((await exec(build('hotel_booking_payments', 'getall', {}, 2))).length === 1, 'payments: company 2 still has only its own row');
rows = await exec(build('hotel_cash_movements', 'insert', { fields: { id_company: 2, movement_date: '2026-04-01', type: 'TRANSFER_CASH_TO_BANK', amount: 10, derived: true, id: 1 } }, 1));
ok(rows.length === 1 && rows[0].id_company === 1 && rows[0].derived === false && rows[0].id !== 1, 'movements: tenant forced; derived and id cannot be set by the client');
ok((await db.query('SELECT 1 FROM hotel_cash_movements WHERE id_company = 2')).rows.length === 1, 'movements: company 2 rows untouched');

console.log('== fail-closed');
const throws = (fn) => { try { fn(); return false; } catch (e) { return e.message; } };
ok(throws(() => build('hotel_booking_payments', 'getall', {}, null)), 'no company in the token -> error');
ok(throws(() => build('hotel_cash_movements', 'insert', { fields: { amount: 1 } }, 0)), 'company 0 -> error');
ok(throws(() => run(code('Build Query'), { 'Security Validation': node({ table_name: 'hotel_unmapped', model_name: 'hotel_unmapped', operation: 'getall', primary_key: 'id', allowed_fields: ['id'], joins: [] }), WebhookCRUD: node({ body: {}, headers: {} }), 'Extract Auth Context': node({ user: { role: 'ADMIN' }, id_company: 1 }) })), 'a table outside TENANT_COLUMN is still denied');

console.log('== Security Validation (roles and immutable operations)');
const sv = (model, operation, role) => {
  const m = MODELS[model];
  const cfg = { model_name: model, table_name: m.table, allowed_ops: m.ops, allowed_roles_select: m.roles.select, allowed_roles_insert: m.roles.insert, allowed_roles_update: m.roles.update, allowed_roles_delete: m.roles.delete };
  return run(code('Security Validation'), { WebhookCRUD: node({ body: { operation } }), 'Schema Validate': node(cfg) }, { json: { user: { role } } });
};
ok(sv('hotel_booking_payments', 'update', 'ADMIN').error === true && sv('hotel_booking_payments', 'update', 'ADMIN').status === 403, 'payments: UPDATE is denied even for ADMIN');
ok(sv('hotel_booking_payments', 'delete', 'ADMIN').error === true, 'payments: DELETE is denied even for ADMIN');
ok(sv('hotel_cash_movements', 'update', 'ADMIN').error === true && sv('hotel_cash_movements', 'delete', 'ADMIN').error === true, 'movements: UPDATE and DELETE are denied');
ok(sv('hotel_booking_payments', 'insert', 'EDITOR').error === false, 'payments: EDITOR can register a payment');
ok(sv('hotel_cash_movements', 'insert', 'EDITOR').code === 'SECURITY_VALIDATION', 'movements: only ADMIN can register a transfer');
ok(sv('hotel_cash_movements', 'getall', 'CUSTOMER').error === true && sv('hotel_booking_payments', 'getall', 'CUSTOMER').error === true, 'CUSTOMER cannot read either model');

console.log('== audit actor (H013): hotel_set_actor wraps the tenant value of every write');
{
  const q = build('hotel_booking_payments', 'insert', { booking_id: 10, paid_at: '2026-03-03', amount: 5, method: 'cash', id_company: 2 }, 1);
  ok(/hotel_set_actor\(\$\d+, \$\d+, \$\d+\)/.test(q.query) && q.values.slice(-2).join('|') === 'tester@example.test|ADMIN', 'insert: tenant value wrapped, actor and role appended');
  await exec(q);
  const other = await exec(build('hotel_booking_payments', 'getall', {}, 2));
  ok(other.length === 1 && Number(other[0].amount) === 999, 'insert lands in the token company: company 2 is untouched (client id_company=2 discarded)');
  const g = build('hotel_booking_payments', 'getall', {}, 1);
  ok(!/hotel_set_actor/.test(g.query), 'reads are not wrapped');
  const noActor = () => run(code('Build Query'), { 'Security Validation': node({ table_name: 'hotel_booking_payments', model_name: 'hotel_booking_payments', operation: 'insert', primary_key: 'id', allowed_fields: MODELS.hotel_booking_payments.fields, joins: [] }), WebhookCRUD: node({ body: { booking_id: 10, paid_at: '2026-03-03', amount: 5, method: 'cash' }, headers: {} }), 'Extract Auth Context': node({ user: { role: 'ADMIN' }, id_company: 1 }) });
  ok(throws(noActor), 'a write without an actor in the token is refused (fail-closed)');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
