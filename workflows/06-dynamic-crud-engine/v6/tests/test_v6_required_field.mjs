// Offline test of v6-crud.json (#1054): a missing NOT NULL column is answered with a clear message, and the gateway does not
// refuse by itself the fields that crud_models marks as required. Runs the REAL jsCode with the upstream nodes stubbed.
// The part on a real Postgres uses PGlite from v5/tests (`npm ci` there); it prints SKIP when missing.
// Usage: node workflows/06-dynamic-crud-engine/v6/tests/test_v6_required_field.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const here = import.meta.dirname;
const wf = JSON.parse(fs.readFileSync(process.env.V6_CRUD_JSON ?? path.resolve(here, '../v6-crud.json'), 'utf8'));
const codeOf = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
let pass = 0; let fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };

const normalize = (items, operation = 'insert') => new Function('$', '$input', codeOf('Normalize Data'))(
  (n) => ({ first: () => ({ json: n === 'Build Query' ? { require_row: false } : { operation, model_name: 'm', hooks: {} } }) }),
  { all: () => items.map((json) => ({ json })) },
)[0].json;
const NOT_NULL = 'null value in column "amount" of relation "cattle_expenses" violates not-null constraint';

console.log('== a missing required column');
for (const [name, item] of [
  ['message', { message: NOT_NULL, error: { description: 'Failed query: INSERT INTO cattle_expenses' } }],
  ['error as text', { error: NOT_NULL }],
  ['error as object', { error: { message: NOT_NULL } }],
]) {
  const r = normalize([item]);
  ok(r.error === true && r.code === 'REQUIRED_FIELD' && r.field === 'amount' && r.message === 'Falta un dato obligatorio: amount.' && r.data === null, name, JSON.stringify(r));
  ok(!/null value|cattle_expenses|INSERT/.test(JSON.stringify(r)), `${name}: no database text`, JSON.stringify(r));
}
ok(normalize([{ error: NOT_NULL }], 'update').code === 'REQUIRED_FIELD', 'also on update');

console.log('== everything else is answered as before');
const DUPLICATE = 'duplicate key value violates unique constraint "uq_agri_lots_code_active"';
ok(JSON.stringify(normalize([{ message: DUPLICATE, error: {} }])) === JSON.stringify({ error: true, operation: 'insert', message: DUPLICATE, data: null }), 'another database error keeps its text (the screens read it)');
ok(normalize([{ message: NOT_NULL, error: {} }], 'call_sp').message === NOT_NULL, 'a procedure keeps its text');
const saved = normalize([{ id: 1 }]);
ok(saved.error === false && saved.data.id === 1 && saved.code === undefined, 'a saved row');

console.log('== a field marked as required but empty is not refused by the gateway');
const config = { model_name: 'hotel_assets', schema_json: { current_room_id: { required: true } } };
const nodes = { 'Get Model Config': { json: config }, WebhookCRUD: { json: { body: { operation: 'insert', fields: { current_room_id: null } } } } };
const validated = new Function('$node', codeOf('Schema Validate'))(nodes).json;
ok(JSON.stringify(validated) === JSON.stringify({ ...config, validated: true }), 'the configuration goes forward unchanged');

console.log('== the text of a real Postgres (PGlite)');
const lib = path.resolve(here, '../../v5/tests/node_modules/@electric-sql/pglite/dist/index.js');
if (!fs.existsSync(lib)) {
  console.log('  SKIP PGlite is not installed (run `npm ci` in workflows/06-dynamic-crud-engine/v5/tests to enable this part)');
} else {
  const { PGlite } = await import(pathToFileURL(lib).href);
  const db = new PGlite();
  await db.exec('CREATE TABLE t (id int PRIMARY KEY, amount numeric NOT NULL)');
  const message = await db.query('INSERT INTO t (id) VALUES (1)').then(() => '', (e) => e.message);
  ok(normalize([{ message, error: {} }]).field === 'amount', 'the column is recognized', message);
  await db.close();
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
