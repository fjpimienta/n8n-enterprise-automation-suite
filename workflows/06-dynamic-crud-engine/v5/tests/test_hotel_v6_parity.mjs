// Offline test (pglite, no network): the hotel models answer the same through v6/CRUD as through v5/CRUD. It runs the REAL code of Extract Auth Context,
// Security Validation, Build Query and Normalize Data of both workflows, each against its own copy of the same database (real migrations H010 to H018), and
// compares the answers, the stored rows and the audit log. Then it checks what v6 must refuse. Values are written into the SQL text the way the
// Postgres node of n8n does it (a number goes without quotes). Run: node test_hotel_v6_parity.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';

const here = import.meta.dirname;
const load = (file) => JSON.parse(fs.readFileSync(path.resolve(here, file), 'utf8'));
const V5 = load('../v5-crud.json');
const V6 = load(process.env.V6_CRUD_JSON ?? '../../v6/v6-crud.json');
const code = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const proposals = path.resolve(here, '../../../../hosting3m-workspace/projects/hotel-erp/database/proposals');
const require_ = createRequire(import.meta.url);
let pass = 0; let fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };
const node = (json) => ({ first: () => ({ json }), item: { json } });
const run = (src, nodes, { items = [], json } = {}) => new Function('$', '$input', 'require', '$json', src)(
  (n) => { if (!nodes[n]) throw new Error(`node ${n} did not run`); return nodes[n]; }, { first: () => ({ json: items[0] }), all: () => items.map((j) => ({ json: j })) }, require_, json)[0].json;

const OPS = "ARRAY['SELECT','INSERT','UPDATE','DELETE','GETALL','GETONE']";
const model = (name, table, fields, { join = '[]', filter = 'NULL', update = 'ADMIN,EDITOR' } = {}) =>
  `INSERT INTO crud_models (model_name, table_name, primary_key, allowed_fields, allowed_ops, hooks, joins, default_filter, allowed_roles_select, allowed_roles_insert, allowed_roles_update, allowed_roles_delete)
   VALUES ('${name}', '${table}', 'id', '${JSON.stringify(fields)}', ${OPS}, '{"pre":[],"post":[]}', '${join}', ${filter}, 'ADMIN,EDITOR', 'ADMIN,EDITOR', '${update}', 'ADMIN');`;

async function database() {
  const db = new PGlite();
  await db.exec(/CREATE TABLE companys[\s\S]*?sp_requires_tenant boolean\);/.exec(fs.readFileSync(path.join(proposals, 'H017_tests.sql'), 'utf8'))[0]);
  await db.exec(`
  ALTER TABLE hotel_expenses ADD COLUMN created_at timestamp DEFAULT now();
  ALTER TABLE hotel_bookings ADD COLUMN room_id int, ADD COLUMN guest_id int, ADD COLUMN check_out timestamptz, ADD COLUMN notes text, ADD COLUMN is_invoiced boolean DEFAULT false;
  CREATE TABLE hotel_rooms (id serial PRIMARY KEY, room_number text, status text, cleaning_status text, price_night numeric, is_active boolean DEFAULT true, id_company int NOT NULL, created_at timestamp DEFAULT now());
  CREATE TABLE hotel_guests (id serial PRIMARY KEY, full_name text NOT NULL, phone text, email text, vip_status boolean, notes text, is_active boolean DEFAULT true, id_company int NOT NULL, created_at timestamp DEFAULT now());
  CREATE TABLE hotel_maintenance_tickets (id serial PRIMARY KEY, room_id int, description text, status text DEFAULT 'PENDING', is_active boolean DEFAULT true, id_company int NOT NULL, created_at timestamp DEFAULT now());
  CREATE TABLE hotel_assets (id serial PRIMARY KEY, name text, current_room_id int, id_company int NOT NULL, created_at timestamp DEFAULT now());
  CREATE TABLE hotel_room_inspections (id serial PRIMARY KEY, room_id int, checklist jsonb, id_company int NOT NULL, created_at timestamp DEFAULT now());
  CREATE TABLE hotel_capital_injections (id serial PRIMARY KEY, amount numeric, id_company int NOT NULL, created_at timestamp DEFAULT now());
  CREATE TABLE hotel_reviews (id serial PRIMARY KEY, guest_name text, created_at timestamp DEFAULT now());
  INSERT INTO hotel_rooms (room_number, status, id_company) VALUES ('1', 'available', 1), ('2', 'occupied', 1), ('1', 'available', 2);
  INSERT INTO hotel_guests (full_name, phone, id_company) VALUES ('ANA TEST', '555', 1), ('BEN TEST', NULL, 1), ('OTHER HOTEL', '777', 2);
  INSERT INTO hotel_maintenance_tickets (room_id, description, status, id_company) VALUES (1, 'a', 'PENDING', 1), (2, 'b', 'DELETED', 1), (3, 'c', 'PENDING', 2);
  INSERT INTO hotel_assets (name, current_room_id, id_company) VALUES ('TV', 1, 1), ('AC', 3, 2);
  INSERT INTO hotel_capital_injections (amount, id_company) VALUES (100, 1), (900, 2);
  INSERT INTO hotel_bookings (id_company, room_id, guest_id, status, payment_status, total_amount, check_in, check_out) VALUES
    (1, 1, 1, 'confirmed', 'pending', 1000, '2026-12-20 00:00Z', '2026-12-22 00:00Z'), (2, 3, 3, 'confirmed', 'pending', 500, '2026-12-20 00:00Z', '2026-12-22 00:00Z'),
    (1, 2, 2, 'checked_in', 'paid', 800, '2026-12-30 23:30Z', '2027-01-02 00:00Z');
  INSERT INTO hotel_expenses (id_company, description, amount, category, payment_method, expense_date) VALUES (1, 'own', 100, 'Limpieza', 'Efectivo', '2026-12-10'), (2, 'other', 200, 'Limpieza', 'Efectivo', '2026-12-10');
  ${model('hotel_rooms', 'hotel_rooms', ['id', 'room_number', 'status', 'cleaning_status', 'price_night', 'is_active'])}
  ${model('hotel_guests', 'hotel_guests', ['id', 'full_name', 'phone', 'email', 'vip_status', 'notes', 'is_active', 'id_company'])}
  ${model('hotel_bookings', 'hotel_bookings', ['id', 'room_id', 'guest_id', 'status', 'payment_status', 'total_amount', 'amount_paid', 'payment_method', 'check_in', 'check_out', 'notes', 'is_invoiced', 'id_company'],
    { join: '[{"table":"hotel_rooms","own_col":"room_id","foreign_col":"id"},{"table":"hotel_guests","own_col":"guest_id","foreign_col":"id"}]' })}
  ${model('hotel_maintenance_tickets', 'hotel_maintenance_tickets', ['id', 'room_id', 'description', 'status'], { join: '[{"table":"hotel_rooms","own_col":"room_id","foreign_col":"id"}]', filter: "'hotel_maintenance_tickets.status != ''DELETED'''" })}
  ${model('hotel_assets', 'hotel_assets', ['id', 'name', 'current_room_id'])}
  ${model('hotel_room_inspections', 'hotel_room_inspections', ['id', 'room_id', 'checklist'])}
  ${model('hotel_capital', 'hotel_capital_injections', ['id', 'amount', 'created_at', 'id_company'])}
  ${model('hotel_expenses', 'hotel_expenses', ['id', 'description', 'amount', 'category', 'payment_method', 'expense_date', 'status', 'expense_type', 'id_company'], { update: 'ADMIN' })}
  ${model('hotel_reviews', 'hotel_reviews', ['id', 'guest_name'])}
  `);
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
  await migrate('H018_payment_corrections.sql');
  return db;
}

const literal = (v) => v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v)
  : `'${(v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v)).replaceAll("'", "''")}'`;
const inline = (q) => q.query.replace(/\$(\d+)/g, (_, i) => literal(q.values[Number(i) - 1]));

/** One request through the nodes of a workflow, from the verified token to the answer. */
async function request(version, db, modelName, body, { role = 'ADMIN', company = 1, headers } = {}) {
  const wf = version === 'v5' ? V5 : V6;
  const user = 'Tester@Example.test';
  const config = (await db.query('SELECT * FROM crud_models WHERE model_name = $1', [modelName])).rows[0];
  const nodes = {
    WebhookCRUD: node({ params: { model: modelName }, body, headers: headers ?? (version === 'v5' ? {} : { 'x-tenant-id': String(company) }) }),
    'Get Model Name': node({ model_name: modelName }),
    'Verify Token': node({ status: 'success', data: { id_company: company, user: { user, role: 'STALE' } } }),
    'Get Model Config': node({ ...config, caller_role: role }), 'Get Membresia': node({ role }), 'Schema Validate': node({ ...config, validated: true }),
  };
  const auth = run(code(wf, 'Extract Auth Context'), nodes);
  nodes['Extract Auth Context'] = node(auth);
  const gate = run(code(wf, 'Security Validation'), nodes, { json: auth });
  if (gate.error) return { refused: gate.code ?? gate.status, status: gate.status, message: gate.message };
  nodes['Security Validation'] = node(gate);
  let q; try { q = run(code(wf, 'Build Query'), nodes); } catch (e) { return { threw: e.message }; }
  nodes['Build Query'] = node(q);
  let items;
  try { items = (await db.query(inline(q))).rows; if (!items.length) items = [{}]; } catch (e) { items = [{ message: e.message, error: { message: e.message } }]; }
  // `alwaysOutputData` of Execute SQL gives one empty item when there are no rows.
  const rows = items.length === 1 && Object.keys(items[0]).length === 0 ? [] : items;
  const answer = run(code(wf, 'Normalize Data'), nodes, { items: rows });
  return { answer, sql: q.query };
}

const VOLATILE = new Set(['created_at', 'occurred_at', 'txid', 'timestamp', 'opened_at', 'closed_at', 'paid_at', 'expense_date']);
const clean = (v) => Array.isArray(v) ? v.map(clean) : v instanceof Date ? v.toISOString() : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).filter(([k]) => !VOLATILE.has(k)).map(([k, x]) => [k, clean(x)])) : v;
const TABLES = ['hotel_rooms', 'hotel_guests', 'hotel_bookings', 'hotel_maintenance_tickets', 'hotel_assets', 'hotel_room_inspections', 'hotel_capital_injections', 'hotel_expenses',
  'hotel_booking_payments', 'hotel_cash_movements', 'hotel_period_closes', 'hotel_payment_method_corrections', 'hotel_expense_method_corrections', 'hotel_shift_cuts', 'hotel_audit_log'];
const snapshot = async (db) => { const out = {}; for (const t of TABLES) out[t] = clean((await db.query(`SELECT * FROM ${t} ORDER BY id`)).rows); return JSON.stringify(out); };

const db5 = await database();
const db6 = await database();
ok(await snapshot(db5) === await snapshot(db6), 'both databases start equal');

const E = { role: 'EDITOR' };
const CASES = [
  // reads
  ['hotel_rooms', { action: 'list', operation: 'getall', table_name: 'hotel_rooms', filters: {} }],
  ['hotel_rooms', { operation: 'getall', filters: { id_company: 2 } }],
  ['hotel_guests', { operation: 'getall', filters: { id_company: 1 }, limit: 1, offset: 1, sort_by: 'id' }],
  ['hotel_guests', { operation: 'getone', id: 1 }], ['hotel_guests', { operation: 'getone', id: 3 }], ['hotel_guests', { operation: 'getone', filters: { phone: '555' } }],
  ['hotel_bookings', { operation: 'getall', fields: { room_id: 1 } }, E],
  ['hotel_bookings', { operation: 'getall', filters: { check_out: { _gte: '2026-12-31' } } }],
  ['hotel_bookings', { operation: 'getall', filters: { check_in: { _lte: '2026-12-30' }, check_out: { _gte: '2026-12-19' }, id_company: 1 }, limit: 2000, offset: 0, sort_by: 'id' }],
  ['hotel_bookings', { operation: 'getall', filters: { check_in: { _gte: '2026-12-30T00:00:00.000Z' } } }],
  ['hotel_bookings', { operation: 'getone', id: 2 }],
  ['hotel_maintenance_tickets', { operation: 'getall', filters: { room_id: 1, status: 'PENDING' } }, E],
  ['hotel_assets', { operation: 'getall' }], ['hotel_capital', { operation: 'getall', filters: {}, sort_by: 'id' }],
  ['hotel_expenses', { operation: 'getall', filters: { expense_date: { _gte: '2026-12-01', _lte: '2026-12-31' } } }],
  ['hotel_cash_tracking', { operation: 'getall' }], ['hotel_shift_open', { operation: 'getall', limit: 1 }, E], ['hotel_period_closes', { operation: 'getall', sort_by: 'id' }],
  // writes of the app
  ['hotel_guests', { operation: 'insert', fields: { full_name: "O'HARA TEST", phone: '', email: null, vip_status: false, id_company: 1 } }, E],
  ['hotel_guests', { operation: 'insert', fields: { full_name: 'FORGED', id_company: 2 } }, E],
  ['hotel_guests', { operation: 'update', id: 1, fields: { phone: '556', id_company: 2 } }, E],
  ['hotel_guests', { operation: 'update', id: 3, fields: { phone: 'stolen' } }],
  ['hotel_guests', { operation: 'insert', fields: { id: 1, full_name: 'ANA UPSERT' } }],
  ['hotel_guests', { operation: 'delete', id: 2 }], ['hotel_guests', { operation: 'delete', id: 3 }], ['hotel_guests', { operation: 'delete', id: 1 }, E],
  ['hotel_rooms', { operation: 'update', id: 1, fields: { status: 'occupied', cleaning_status: 'clean' } }, E],
  ['hotel_rooms', { operation: 'insert', fields: { room_number: '9', price_night: 700 } }],
  ['hotel_room_inspections', { operation: 'insert', fields: { room_id: 1, checklist: { tv: true, note: "it's ok, $1 fine" } } }, E],
  ['hotel_maintenance_tickets', { operation: 'insert', fields: { room_id: 1, description: 'leak' } }, E],
  ['hotel_assets', { operation: 'update', id: 1, fields: { current_room_id: null } }],
  ['hotel_bookings', { operation: 'insert', fields: { room_id: 1, guest_id: 1, check_in: '2027-01-10', check_out: '2027-01-12', total_amount: 1, status: 'confirmed', payment_status: 'pending', id_company: 1 } }, E],
  ['hotel_bookings', { operation: 'update', id: 1, fields: { status: 'checked_in', amount_paid: 300, payment_status: 'partial', payment_method: null } }, E],
  ['hotel_booking_payments', { operation: 'insert', fields: { booking_id: 1, paid_at: '2026-12-30', amount: 300, method: 'cash' } }, E],
  ['hotel_booking_payments', { operation: 'insert', fields: { booking_id: 2, paid_at: '2026-12-30', amount: 300, method: 'cash' } }, E],
  ['hotel_booking_payments', { operation: 'insert', fields: { booking_id: 1, paid_at: '2026-12-30', method: 'cash', reason: 'capture error', corrected_total: 200 } }],
  ['hotel_booking_payments', { operation: 'insert', fields: { booking_id: 1, paid_at: '2026-12-30', method: 'cash', reason: 'capture error', corrected_total: 100 } }, E],
  ['hotel_cash_movements', { operation: 'insert', fields: { type: 'OPENING', account: 'CASH', amount: 1000, movement_date: '2027-01-01', note: 'example' } }],
  ['hotel_cash_movements', { operation: 'insert', fields: { type: 'OPENING', account: 'CASH', amount: 1000, movement_date: '2027-01-01', note: 'twice' } }],
  ['hotel_payment_method_corrections', { operation: 'insert', fields: { payment_id: 1, new_method: 'transfer', reason: 'it was a transfer' } }],
  ['hotel_payment_method_corrections', { operation: 'insert', fields: { payment_id: 1, new_method: 'transfer', reason: 'same method' } }],
  ['hotel_expenses', { operation: 'insert', fields: { description: 'soap', amount: 50, category: 'Limpieza', payment_method: 'Efectivo', expense_date: '2026-12-30', status: 'APPROVED' } }, E],
  ['hotel_expenses', { operation: 'update', id: 1, fields: { description: 'edited' } }], ['hotel_expenses', { operation: 'update', id: 1, fields: { amount: 1 } }, E],
  ['hotel_expenses', { operation: 'insert', fields: { id: 1, description: 'upsert by admin', amount: 100, payment_method: 'Efectivo' } }],
  ['hotel_expenses', { operation: 'update', id: 1, fields: { payment_method: 'Transferencia' } }],
  ['hotel_expense_method_corrections', { operation: 'insert', fields: { expense_id: 1, new_method: 'Transferencia', reason: 'paid by transfer' } }],
  ['hotel_shift_cuts', { operation: 'insert', fields: { previous_id: null, expected_cash: null, counted_cash: 1500, withdrawn_cash: 1000, note: null } }, E],
  ['hotel_shift_cuts', { operation: 'insert', fields: { previous_id: null, expected_cash: null, counted_cash: 1500 } }, E],
  ['hotel_period_closes', { operation: 'insert', fields: { closed_through: '2026-10-31', action: 'CLOSE', reason: 'month end' } }],
  ['hotel_expenses', { operation: 'insert', fields: { description: 'late', amount: 5, payment_method: 'Efectivo', expense_date: '2026-10-15' } }],
  ['hotel_audit_log', { operation: 'getall', sort_by: 'occurred_at', limit: 3 }, E],
  ['hotel_rooms', { operation: 'getall' }, { company: 2 }], ['hotel_guests', { operation: 'getall', sort_by: 'id' }, { company: 2 }],
  // refusals
  ['hotel_guests', { fields: {} }], ['hotel_guests', { operation: 'getone' }], ['hotel_guests', { operation: 'insert', fields: { id_company: 1 } }], ['hotel_guests', { operation: 'update', fields: { phone: '1' } }],
];
console.log('== same answer through v5 and v6');
let written = 0;
for (const [name, body, who = {}] of CASES) {
  const a = await request('v5', db5, name, structuredClone(body), who);
  const b = await request('v6', db6, name, structuredClone(body), who);
  const label = `${name} ${JSON.stringify(body).slice(0, 110)} ${who.role ?? 'ADMIN'} company ${who.company ?? 1}`;
  const pick = (r) => JSON.stringify(r.answer ? clean({ ...r.answer, execution_info: undefined }) : { refused: r.refused, status: r.status, threw: !!r.threw });
  if (['insert', 'update', 'delete'].includes(body.operation) && a.answer?.error === false) written++;
  ok(pick(a) === pick(b), `${label} -> ${a.refused ?? (a.threw ? 'throws' : a.answer.error ? a.answer.code ?? 'error' : 'ok')}`, `\n    v5 ${pick(a).slice(0, 500)} ${a.threw ?? ''}\n    v6 ${pick(b).slice(0, 500)} ${b.threw ?? ''}`);
}
ok(written >= 20, `the cases really write (${written} accepted writes)`);
const [s5, s6] = [await snapshot(db5), await snapshot(db6)];
ok(s5 === s6, 'every hotel table ends equal, the audit log included');
const audit = (await db6.query("SELECT DISTINCT actor_source, actor_email FROM hotel_audit_log")).rows;
ok(audit.length === 1 && audit[0].actor_source === 'GATEWAY' && audit[0].actor_email === 'Tester@Example.test', 'v6: every audited write carries the person of the token', JSON.stringify(audit));

console.log('== v6 is stricter or clearer than v5');
let r = await request('v6', db6, 'hotel_guests', { operation: 'insert', fields: { id: 3, full_name: 'TAKEOVER' } });
ok(r.answer.error === true && (await db6.query('SELECT full_name FROM hotel_guests WHERE id = 3')).rows[0].full_name === 'OTHER HOTEL', 'the id of a guest of another company changes nothing and is answered as an error');
r = await request('v6', db6, 'hotel_guests', { operation: 'insert', fields: { phone: '1' } });
ok(r.answer.code === 'REQUIRED_FIELD' && r.answer.field === 'full_name', 'a missing required column names the field');
r = await request('v6', db6, 'hotel_expenses', { operation: 'insert', fields: { id: 1, amount: 1 } }, E);
ok(r.refused === 'UPSERT_ADMIN_ONLY' && r.status === 403, 'EDITOR cannot change an existing expense through insert');
r = await request('v6', db6, 'hotel_expenses', { operation: 'insert', fields: { description: 'x', amount: 1 } }, E);
ok(/DO NOTHING/.test(r.sql) && r.answer.error === false, 'and a new expense of an EDITOR never reaches DO UPDATE');
await db6.exec("SELECT setval(pg_get_serial_sequence('hotel_expenses', 'id'), 1, false)");
r = await request('v6', db6, 'hotel_expenses', { operation: 'insert', fields: { description: 'collision', amount: 1 } }, E);
ok(r.answer.error === true, 'an EDITOR insert that stores nothing is answered as an error, never as success', JSON.stringify(r.answer));

console.log('== v6 fails closed');
for (const h of [{}, { 'x-tenant-id': '' }, { 'x-tenant-id': '0' }, { 'x-tenant-id': '-1' }, { 'x-tenant-id': '1 OR 1=1' }, { 'x-tenant-id': '1.5' }]) {
  r = await request('v6', db6, 'hotel_guests', { operation: 'getall' }, { headers: h });
  ok(/x-tenant-id requerido/.test(r.threw ?? ''), `tenant header ${JSON.stringify(h)} -> refused`);
}
r = await request('v6', db6, 'hotel_reviews', { operation: 'getall' });
ok(r.refused === 'MODEL_NOT_ALLOWED' && r.status === 404, 'hotel_reviews (no company column) is not served by v6');

console.log('== lists and codes stay in step');
const tables = (src, from) => { const at = src.indexOf(from); return [...src.slice(at, src.indexOf(';', at)).matchAll(/'?((?:vw_)?hotel_[a-z_]+)'?(?=[,:\s])/g)].map((m) => m[1]); };
const uniq = (l) => [...new Set(l)].sort().join();
const v5Tables = [...code(V5, 'Build Query').matchAll(/^ {4}((?:vw_)?hotel_[a-z_]+): 'id_company'/gm)].map((m) => m[1]);
ok(v5Tables.length === 17 && uniq(v5Tables) === uniq(tables(code(V6, 'Build Query'), 'const HOTEL_TABLES')), 'v6 Build Query serves the tables v5 scopes by company', uniq(tables(code(V6, 'Build Query'), 'const HOTEL_TABLES')));
ok(uniq(v5Tables) === uniq(tables(code(V6, 'Security Validation'), 'const HOTEL_TABLES')), 'v6 Security Validation has the same list');
const normalize = (wf, message) => run(code(wf, 'Normalize Data'), { 'Security Validation': node({ operation: 'insert', table_name: 'hotel_x', model_name: 'hotel_x', hooks: {} }) }, { items: [{ message, error: { description: 'Failed query: INSERT INTO x' } }] });
const codes = [...new Set(code(V5, 'Normalize Data').match(/\b(?:PERIOD|OPENING|CORRECTION|EXPENSE_METHOD|SHIFT)_[A-Z_]+\b|hotel_emc_[a-z_]+chk/g))].filter((c) => !c.endsWith('_'));
ok(codes.length >= 25, `${codes.length} database codes found in v5`);
for (const m of [...codes.map((c) => `${c}: detail closed through 2026-10-31`), 'hotel_set_actor: invalid role', 'duplicate key value violates unique constraint "x"']) {
  ok(JSON.stringify(normalize(V5, m)) === JSON.stringify(normalize(V6, m)), `same answer for ${m.slice(0, 50)}`);
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
