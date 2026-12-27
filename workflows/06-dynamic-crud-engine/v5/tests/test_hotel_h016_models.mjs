// Offline test (pglite, no network): the H016 model hotel_expense_method_corrections behind the v5 gateway, and the guard that makes the corrections the only way to change
// the payment method of an expense. Runs the REAL code of Model Allowlist, Build Query and Normalize Data with the upstream nodes stubbed, and the REAL function and trigger
// of H016 (read from the SQL file): the gateway upsert of an EDITOR with an existing id can not change payment_method, an ADMIN update can not either, other columns still work.
// Run: node test_hotel_h016_models.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';

const wf = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../v5-crud.json'), 'utf8'));
const code = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const sql = fs.readFileSync(path.resolve(import.meta.dirname, '../../../../hosting3m-workspace/projects/hotel-erp/database/proposals/H016_expense_method_corrections.sql'), 'utf8');
const require_ = createRequire(import.meta.url);
let pass = 0; let fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };
const node = (json) => ({ first: () => ({ json }), item: { json } });
const run = (src, nodes, { input, json } = {}) => new Function('$', '$input', 'require', '$json', src)((n) => nodes[n], { first: () => ({ json: input }), all: () => (input || []).map((j) => ({ json: j })) }, require_, json)[0].json;

// The real guard function and trigger of H016, taken from the proposal.
const guardFn = /CREATE FUNCTION public\.hotel_h016_expense_method_guard\(\)[\s\S]*?END \$f\$;/.exec(sql)?.[0];
const guardTrg = /CREATE TRIGGER trg_hotel_h016_method_guard[^;]*;/.exec(sql)?.[0];
if (!guardFn || !guardTrg) { console.log('FAIL could not read the guard from H016'); process.exit(1); }

const MODELS = {
  hotel_expense_method_corrections: { table: 'hotel_expense_method_corrections', pk: 'id', fields: ['id_company', 'expense_id', 'new_method', 'reason'] },
  hotel_expenses: { table: 'hotel_expenses', pk: 'id', fields: ['id', 'id_company', 'description', 'amount', 'payment_method', 'status'] },
};
const db = new PGlite();
await db.exec(`
CREATE FUNCTION hotel_set_actor(p_email text, p_role text, p_company integer) RETURNS integer LANGUAGE plpgsql AS $f$ BEGIN
  IF p_email IS NULL OR length(btrim(p_email)) = 0 THEN RAISE EXCEPTION 'actor'; END IF;
  PERFORM set_config('hotel.actor_email', p_email, true), set_config('hotel.actor_role', p_role, true), set_config('hotel.actor_company', p_company::text, true);
  RETURN p_company; END $f$;
CREATE TABLE hotel_expenses (id serial PRIMARY KEY, id_company int NOT NULL, description text, amount numeric NOT NULL DEFAULT 0, payment_method text, status text NOT NULL DEFAULT 'APPROVED', UNIQUE (id, id_company));
CREATE TABLE hotel_expense_method_corrections (id serial PRIMARY KEY, id_company int NOT NULL, expense_id int NOT NULL, old_method text DEFAULT 'Efectivo', new_method text NOT NULL,
  reason text NOT NULL, expense_date date NOT NULL DEFAULT '2026-12-05', corrected_by text NOT NULL DEFAULT 'db', created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO hotel_expenses (id, id_company, description, amount, payment_method) VALUES (1, 1, 'company one', 100, 'Efectivo'), (2, 2, 'company two', 200, 'Efectivo');
INSERT INTO hotel_expense_method_corrections (id_company, expense_id, new_method, reason) VALUES (1, 1, 'Transferencia', 'company one'), (2, 2, 'Tarjeta Corp', 'company two');
SELECT setval(pg_get_serial_sequence('hotel_expenses', 'id'), 100);
${guardFn}
${guardTrg}
`);
const build = (model, op, body, tenant, role = 'ADMIN') => {
  const m = MODELS[model];
  const cfg = { table_name: m.table, model_name: model, operation: op, primary_key: m.pk, allowed_fields: m.fields, default_filter: null, joins: [], allowed_roles_update: m.updateRoles ?? 'ADMIN' };
  return run(code('Build Query'), { 'Security Validation': node(cfg), WebhookCRUD: node({ body, headers: {} }), 'Extract Auth Context': node({ user: { role }, actor: 'tester@example.test', id_company: tenant }) });
};
const exec = async (q) => (await db.query(q.query, q.values)).rows;
const tryExec = async (q) => { try { return { rows: await exec(q) }; } catch (e) { return { error: e.message }; } };
// Like tryExec, but also reports a refusal thrown by Build Query itself (before any SQL runs).
const tryGw = async (...args) => { try { return await tryExec(build(...args)); } catch (e) { return { error: e.message }; } };

console.log('== Model Allowlist');
const allow = (model) => run(code('Model Allowlist'), { WebhookCRUD: node({ params: { model } }) }, { input: { model_name: model } });
ok(allow('hotel_expense_method_corrections').model_allowed === true, 'the H016 model is served by v5');
ok(allow('hotel_payment_method_corrections').model_allowed === true && allow('hotel_expenses').model_allowed === true, 'the H015 model and hotel_expenses are still served');
ok(allow('users').code === 'MODEL_NOT_ALLOWED', 'users is still refused');
const list = /ALLOWED_MODELS = new Set\(\[([^\]]*)\]/.exec(code('Model Allowlist'))[1].split(',').map((s) => s.trim().replace(/"/g, ''));
ok(list.length === 18 && new Set(list).size === 18, 'eighteen models in the allowlist (keep the Cloudflare rule identical)', String(list.length));

console.log('== tenant scope of the corrections model');
let rows = await exec(build('hotel_expense_method_corrections', 'getall', {}, 1));
ok(rows.length === 1 && rows[0].reason === 'company one', 'getall: company 1 sees only its row');
rows = await exec(build('hotel_expense_method_corrections', 'getall', { filters: { id_company: 2 } }, 1));
ok(rows.length === 1 && rows[0].id_company === 1, 'getall: a spoofed id_company=2 is ignored');
rows = await exec(build('hotel_expense_method_corrections', 'insert', { fields: { id_company: 2, expense_id: 1, new_method: 'Tarjeta Corp', reason: 'forged company', id: 99, old_method: 'x', corrected_by: 'forged', expense_date: '2020-01-01' } }, 1));
ok(rows.length === 1 && rows[0].id_company === 1 && rows[0].id !== 99 && rows[0].old_method === 'Efectivo' && rows[0].corrected_by === 'db' && String(rows[0].expense_date).includes('2026'),
   'insert: tenant from the token; id, old_method, corrected_by and expense_date are not settable by the client');
ok((await exec(build('hotel_expense_method_corrections', 'getall', {}, 2))).length === 1, 'company 2 untouched');
const throws = (fn) => { try { fn(); return false; } catch (e) { return e.message; } };
ok(throws(() => build('hotel_expense_method_corrections', 'getall', {}, null)), 'fail-closed: no company in the token -> error');
ok(throws(() => build('hotel_expense_method_corrections', 'insert', { fields: { expense_id: 1, new_method: 'Efectivo', reason: 'abcde' } }, 0)), 'fail-closed: company 0 -> error');

console.log('== the gateway upsert can not change payment_method (H016 guard), whatever the role');
const norm = (message) => new Function('$', '$input', code('Normalize Data'))((n) => ({ first: () => ({ json: { operation: 'insert', model_name: 'hotel_expenses', hooks: {} } }) }), { all: () => [{ json: { message, error: { description: 'Failed query: INSERT INTO hotel_expenses' } } }] })[0].json;
for (const role of ['EDITOR', 'ADMIN']) {
  const r = await tryGw('hotel_expenses', 'insert', { fields: { id: 1, description: 'overwrite attempt', amount: 1, payment_method: 'Tarjeta Corp' } }, 1, role);
  // ADMIN reaches the database, where the H016 guard refuses; an EDITOR is already refused by Build Query (existing-row guard).
  const expected = role === 'ADMIN' ? /EXPENSE_METHOD_USE_CORRECTION/ : /administrador/;
  ok(r.error && expected.test(r.error), `${role}: insert with an existing id and another method is refused`, r.error ?? JSON.stringify(r.rows));
  if (role === 'ADMIN') {
  const n = norm(r.error || '');
  ok(n.error === true && n.code === 'EXPENSE_METHOD_USE_CORRECTION' && /solo se cambia con una corrección/.test(n.message) && !/INSERT|\$\d/.test(JSON.stringify(n)), `${role}: the refusal reaches the client as error:true with a Spanish message and no SQL`);
  }
}
let r = await tryExec(build('hotel_expenses', 'update', { id: 1, fields: { payment_method: 'Transferencia' } }, 1, 'ADMIN'));
ok(r.error && /EXPENSE_METHOD_USE_CORRECTION/.test(r.error), 'ADMIN: a direct update of payment_method is refused', r.error ?? JSON.stringify(r.rows));
// Existing-row guard (fix/v5-crud-expenses-editor-upsert): an EDITOR may not UPDATE hotel_expenses, so an insert with an existing id is refused before the
// database. An ADMIN upsert with the same method still edits amount and description. Full matrix: test_hotel_expenses_editor_upsert.mjs.
let g;
try { build('hotel_expenses', 'insert', { fields: { id: 1, description: 'edited', amount: 150, payment_method: 'Efectivo' } }, 1, 'EDITOR'); g = null; } catch (e) { g = e.message; }
ok(g && /administrador/.test(g) && (await db.query('SELECT amount FROM hotel_expenses WHERE id = 1')).rows[0].amount == 100, 'EDITOR: an upsert with an existing id is refused by Build Query and the row is unchanged', String(g));
r = await tryExec(build('hotel_expenses', 'insert', { fields: { id: 1, description: 'edited', amount: 150, payment_method: 'Efectivo' } }, 1, 'ADMIN'));
ok(r.rows && r.rows[0].amount == 150 && r.rows[0].description === 'edited', 'ADMIN: an upsert with the SAME method still edits amount and description');
r = await tryExec(build('hotel_expenses', 'update', { id: 1, fields: { amount: 175 } }, 1, 'ADMIN'));
ok(r.rows && r.rows[0].amount == 175 && r.rows[0].payment_method === 'Efectivo', 'ADMIN: an update of the amount alone still works and keeps the method');
r = await tryGw('hotel_expenses', 'insert', { fields: { id: 2, description: 'cross tenant', amount: 1, payment_method: 'Efectivo' } }, 1, 'EDITOR');
ok((!r.rows || r.rows.length === 0 || r.rows[0].id_company !== 2) && (await db.query('SELECT description FROM hotel_expenses WHERE id = 2')).rows[0].description === 'company two', 'tenant: an upsert on an id of another company does not touch it (refused or a no-op)', r.error ?? '');
r = await tryExec(build('hotel_expenses', 'insert', { fields: { description: 'new one', amount: 5, payment_method: 'Tarjeta Corp' } }, 1, 'EDITOR'));
ok(r.rows && r.rows[0].payment_method === 'Tarjeta Corp', 'a NEW expense still chooses its method on insert');

console.log('== H016 error codes (Normalize Data)');
const cases = {
  EXPENSE_METHOD_USE_CORRECTION: /solo se cambia con una corrección/, EXPENSE_METHOD_ADMIN_ONLY: /administrador/, EXPENSE_METHOD_REASON_REQUIRED: /motivo es obligatorio/,
  EXPENSE_METHOD_INVALID: /método de pago válido/, EXPENSE_METHOD_NO_CHANGE: /ya tiene ese método/, EXPENSE_METHOD_NOT_FOUND: /No se encontró el gasto/, EXPENSE_METHOD_DELETED: /eliminado/, EXPENSE_METHOD_NO_DATE: /no tiene fecha/,
};
for (const [c, re] of Object.entries(cases)) {
  const n = norm(`${c}: detail 2026-12-05 hotel_expense_method_corrections`);
  ok(n.error === true && n.code === c && re.test(n.message) && n.data === null && !/INSERT|VALUES|hotel_set_actor|\$\d/.test(JSON.stringify(n)), `${c} -> stable code, Spanish message, no SQL`);
}
const c1 = norm('new row for relation "hotel_expense_method_corrections" violates check constraint "hotel_emc_reason_chk"');
ok(c1.error === true && /motivo es obligatorio/.test(c1.message), 'the reason constraint (backstop) gives the Spanish reason message');
ok(norm('PERIOD_CLOSED: INSERT of hotel_expense_method_corrections dated 2026-10-15 is in a period closed through 2026-10-31').message === 'El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.', 'PERIOD_CLOSED still wins for a closed expense date');
ok(norm('CORRECTION_NO_CHANGE: the payment already has the method cash').message === 'El cobro ya tiene ese método de pago.', 'the H015 codes are unchanged');
ok(norm('duplicate key value violates unique constraint "x"').code === 'DB_ERROR', 'anything else stays generic');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
