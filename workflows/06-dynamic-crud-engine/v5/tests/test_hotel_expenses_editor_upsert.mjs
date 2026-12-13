// Offline test (pglite, no network): an EDITOR (Recepcionista) must not be able to change an EXISTING hotel_expenses row, neither by the
// direct `update` operation nor through the upsert hidden in `insert` (INSERT ... ON CONFLICT (id) DO UPDATE). ADMIN keeps both.
// Runs the REAL code of Security Validation and Build Query from the workflow file, with the upstream nodes stubbed.
// Live crud_models row of hotel_expenses (owner report 2026-12-13, not versioned): insert ADMIN,EDITOR; update ADMIN.
// V5_WORKFLOW=/path/to/workflow.json runs the same test against another export (e.g. a patched candidate).
// Run: node test_hotel_expenses_editor_upsert.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';

const wfPath = process.env.V5_WORKFLOW || path.resolve(import.meta.dirname, '../v5-crud.json');
const wf = JSON.parse(fs.readFileSync(wfPath, 'utf8'));
const code = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const require_ = createRequire(import.meta.url);
let pass = 0; let fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };
const node = (json) => ({ first: () => ({ json }), item: { json } });
const run = (src, nodes, json) => new Function('$', '$json', 'require', src)((n) => nodes[n], json, require_)[0].json;

const FIELDS = ['id', 'id_company', 'description', 'amount', 'payment_method', 'status', 'category', 'expense_date'];
const CONFIG = {
  table_name: 'hotel_expenses', model_name: 'hotel_expenses', primary_key: 'id', allowed_fields: FIELDS, default_filter: null, joins: [],
  allowed_ops: ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'GETONE', 'GETALL'],
  allowed_roles_select: 'ADMIN,EDITOR', allowed_roles_insert: 'ADMIN,EDITOR', allowed_roles_update: 'ADMIN', allowed_roles_delete: 'ADMIN'
};

const db = new PGlite();
await db.exec(`
CREATE FUNCTION hotel_set_actor(p_email text, p_role text, p_company integer) RETURNS integer LANGUAGE plpgsql AS $f$ BEGIN PERFORM set_config('hotel.actor_role', p_role, true); RETURN p_company; END $f$;
CREATE TABLE hotel_expenses (id serial PRIMARY KEY, id_company int NOT NULL, description text, amount numeric NOT NULL DEFAULT 0, payment_method text, status text NOT NULL DEFAULT 'APPROVED', category text, expense_date date);
INSERT INTO hotel_expenses (id, id_company, description, amount, payment_method, status, category, expense_date) VALUES
  (1, 1, 'original one', 100, 'Efectivo', 'APPROVED', 'Limpieza', '2026-12-01'),
  (2, 2, 'original two', 200, 'Efectivo', 'APPROVED', 'Limpieza', '2026-12-01');
SELECT setval(pg_get_serial_sequence('hotel_expenses', 'id'), 100);
`);

// Security Validation as the gateway runs it, then Build Query. A refusal at either step means nothing reaches the database.
const gateway = (op, body, tenant, role) => {
  const sec = run(code('Security Validation'), { WebhookCRUD: node({ body: { operation: op, ...body }, headers: {} }), 'Schema Validate': node(CONFIG) }, { user: { role } });
  if (sec.error) return { refused: sec.code || String(sec.status) };
  try {
    return { q: run(code('Build Query'), {
      'Security Validation': node(sec), WebhookCRUD: node({ body: { operation: op, ...body }, headers: {} }),
      'Extract Auth Context': node({ user: { role }, actor: 'tester@example.test', id_company: tenant })
    }) };
  } catch (e) { return { refused: e.message }; }
};
const exec = async (q) => (await db.query(q.query, q.values)).rows;
const row = async (id) => (await db.query('SELECT * FROM hotel_expenses WHERE id = $1', [id])).rows[0];
const reset = () => db.exec(`UPDATE hotel_expenses SET description = 'original one', amount = 100, status = 'APPROVED', category = 'Limpieza' WHERE id = 1; UPDATE hotel_expenses SET description = 'original two', amount = 200, status = 'APPROVED' WHERE id = 2; DELETE FROM hotel_expenses WHERE id > 2;`);
const untouched = async (id, d, a) => { const r = await row(id); return r.description === d && Number(r.amount) === a && r.status === 'APPROVED'; };

console.log('== EDITOR cannot change an existing expense (own company)');
for (const [label, fields] of [
  ['amount', { id: 1, amount: 1 }],
  ['description', { id: 1, description: 'tampered' }],
  ['status', { id: 1, status: 'REJECTED' }],
  ['all three at once', { id: 1, amount: 1, description: 'tampered', status: 'DELETED' }],
]) {
  await reset();
  const g = gateway('insert', { fields: { payment_method: 'Efectivo', ...fields } }, 1, 'EDITOR');
  let changed = false;
  if (g.q) { try { await exec(g.q); } catch { /* a database refusal is fine */ } changed = !(await untouched(1, 'original one', 100)); }
  ok(!changed, `EDITOR upsert (insert with id=1) does not change ${label}`, JSON.stringify(await row(1)));
}
await reset();
let g = gateway('update', { id: 1, fields: { amount: 1 } }, 1, 'EDITOR');
ok(g.refused === 'SECURITY_VALIDATION' && !g.q, 'EDITOR: the direct update operation is refused by Security Validation', JSON.stringify(g.refused));

console.log('== EDITOR cannot touch another company');
await reset();
g = gateway('insert', { fields: { id: 2, description: 'cross tenant', amount: 1, status: 'REJECTED', payment_method: 'Efectivo' } }, 1, 'EDITOR');
if (g.q) { try { await exec(g.q); } catch { /* fine */ } }
ok(await untouched(2, 'original two', 200), 'EDITOR of company 1: an upsert on id=2 (company 2) does not touch it');
g = gateway('update', { id: 2, fields: { amount: 1 } }, 1, 'EDITOR');
ok(g.refused === 'SECURITY_VALIDATION', 'EDITOR of company 1: update of id=2 is refused');
await reset();
g = gateway('insert', { fields: { id: 2, description: 'cross tenant admin', amount: 1, payment_method: 'Efectivo' } }, 1, 'ADMIN');
if (g.q) { try { await exec(g.q); } catch { /* fine */ } }
ok(await untouched(2, 'original two', 200), 'ADMIN of company 1 cannot touch company 2 either (tenant stays fail-closed)');
g = gateway('insert', { fields: { id_company: 2, description: 'spoofed tenant', amount: 5, payment_method: 'Efectivo' } }, 1, 'EDITOR');
const spoof = g.q ? await exec(g.q) : [];
ok(spoof.length === 1 && spoof[0].id_company === 1, 'a client-supplied id_company is ignored: the new row belongs to the token company');

console.log('== EDITOR can still register NEW expenses');
await reset();
g = gateway('insert', { fields: { description: 'brand new', amount: 50, payment_method: 'Efectivo', category: 'Limpieza' } }, 1, 'EDITOR');
const created = g.q ? await exec(g.q) : [];
ok(created.length === 1 && created[0].description === 'brand new' && created[0].id_company === 1 && created[0].id > 100, 'EDITOR: insert without id creates a new row', JSON.stringify(g.refused ?? created));

console.log('== ADMIN keeps both ways of editing');
await reset();
g = gateway('update', { id: 1, fields: { amount: 175, description: 'admin edit', status: 'APPROVED' } }, 1, 'ADMIN');
let r = g.q ? await exec(g.q) : [];
ok(r.length === 1 && Number(r[0].amount) === 175 && r[0].description === 'admin edit', 'ADMIN: update changes amount and description', JSON.stringify(g.refused));
await reset();
g = gateway('insert', { fields: { id: 1, description: 'admin upsert', amount: 150, payment_method: 'Efectivo', status: 'APPROVED' } }, 1, 'ADMIN');
r = g.q ? await exec(g.q) : [];
ok(r.length === 1 && Number(r[0].amount) === 150 && r[0].description === 'admin upsert', 'ADMIN: upsert on an existing id still edits it', JSON.stringify(g.refused));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
