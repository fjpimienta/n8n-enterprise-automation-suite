// Offline test of v6-crud.json: a plain insert/update of cattle_livestock cannot sell, kill, remove or revive an animal.
// Part 1 runs the REAL jsCode of "Security Validation" and "Build Query" with the upstream nodes stubbed.
// Part 2 (optional) runs the generated SQL on PGlite, reused from v5/tests (`npm ci` there); it prints SKIP when missing.
// Usage: node workflows/06-dynamic-crud-engine/v6/tests/test_v6_herd_status.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const here = import.meta.dirname;
const require_ = createRequire(import.meta.url);
const wf = JSON.parse(fs.readFileSync(process.env.V6_CRUD_JSON ?? path.resolve(here, '../v6-crud.json'), 'utf8'));
const codeOf = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const edits = JSON.parse(fs.readFileSync(path.join(here, 'herd_status_edits.json'), 'utf8'));
const undo = (node) => edits[node].reduce((c, e) => c.split(e.after).join(e.before), codeOf(node));

let pass = 0; let fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };

const EXIT = ['VENDIDO', 'BAJA_MORTANDAD', 'FINALIZADO', 'BAJA_DEPURACION_DATOS', 'MUERTO', 'BAJA'];
const ALIVE = ['ACTIVO', 'PREÑADA', 'VACÍA', 'DESARROLLO', 'RIESGO', 'CUARENTENA', 'EN_TRANSITO'];
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`; // synthetic uuids
const model = (table) => ({
  model_name: table, table_name: table, primary_key: 'id', joins: [],
  allowed_fields: ['id', 'tenant_id', 'current_status', 'current_weight_kg'],
  allowed_ops: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  allowed_roles_select: 'ADMIN,EDITOR', allowed_roles_insert: 'ADMIN,EDITOR', allowed_roles_update: 'ADMIN,EDITOR', allowed_roles_delete: 'ADMIN',
});
const exec = (src, nodes, $json) => new Function('$', 'require', '$json', src)((n) => ({ first: () => ({ json: nodes[n] }) }), require_, $json)[0].json;

// Security Validation, then Build Query when it did not refuse the request (the If Error node).
function run(body, { table = 'cattle_livestock', role = 'EDITOR', tenant = '101', security = codeOf('Security Validation'), build = codeOf('Build Query') } = {}) {
  const nodes = { WebhookCRUD: { body, headers: { 'x-tenant-id': tenant } }, 'Schema Validate': model(table) };
  const gate = exec(security, nodes, { user: { role, email: 'jwt-user@example.invalid' } });
  if (gate.error) return { refused: gate };
  nodes['Security Validation'] = gate;
  return exec(build, nodes);
}

console.log('== refused as a new value');
for (const role of ['ADMIN', 'EDITOR']) {
  for (const s of EXIT) {
    for (const op of ['insert', 'update']) {
      const r = run({ operation: op, id: U(1), fields: { current_status: s } }, { role });
      ok(r.refused?.code === 'HERD_STATUS_FLOW_ONLY' && r.refused.error === true && !!r.refused.message && r.refused.status === undefined, `${role} ${op} ${s}`, JSON.stringify(r));
    }
  }
}
console.log('== every place Build Query reads the fields from, and disguised values');
for (const [name, body] of Object.entries({
  filter: { operation: 'update', id: U(1), filter: { current_status: 'VENDIDO' }, fields: { current_status: 'ACTIVO' } },
  filters: { operation: 'update', id: U(1), filters: { current_status: 'VENDIDO' }, fields: { current_status: 'ACTIVO' } },
  root: { operation: 'update', id: U(1), current_status: 'VENDIDO' },
  action: { action: 'UPDATE', operation: 'getall', id: U(1), fields: { current_status: 'VENDIDO' } },
  lowercase: { operation: 'update', id: U(1), fields: { current_status: ' vendido ' } },
  array: { operation: 'update', id: U(1), fields: { current_status: ['VENDIDO'] } },
})) ok(run(body).refused?.code === 'HERD_STATUS_FLOW_ONLY', name);

console.log('== allowed');
for (const s of ALIVE) {
  const r = run({ operation: 'update', id: U(1), fields: { current_status: s } });
  ok(!r.refused && / NOT IN \('VENDIDO'/.test(r.query) && r.values.includes(s), `update to ${s}, only while the animal is in the herd`, JSON.stringify(r));
}

console.log('== requests that do not touch the status, and other models, are the same as before the change');
const old = { security: undo('Security Validation'), build: undo('Build Query') };
ok(old.security !== codeOf('Security Validation') && old.build !== codeOf('Build Query'), 'the reference code really is the code without the guard');
for (const [name, body, opts] of [
  ['update of the weight', { operation: 'update', id: U(1), fields: { current_weight_kg: 400 } }, {}],
  ['insert without a status', { operation: 'insert', fields: { current_weight_kg: 400 } }, {}],
  ['getall filtered by VENDIDO', { operation: 'getall', filters: { current_status: 'VENDIDO' } }, {}],
  ['getone', { operation: 'getone', id: U(1) }, {}],
  ['delete', { operation: 'delete', id: U(1) }, { role: 'ADMIN' }],
  ['another table with that status', { operation: 'update', id: U(1), fields: { current_status: 'BAJA' } }, { table: 'other_table' }],
  ['upsert of another table', { operation: 'insert', fields: { id: U(1), current_status: 'BAJA' } }, { table: 'other_table' }],
]) {
  const now = JSON.stringify(run(body, opts));
  ok(now === JSON.stringify(run(body, { ...opts, ...old })) && !/refused/.test(now), name, now);
}

console.log('== semantic: the generated SQL on a real Postgres (PGlite)');
const lib = path.resolve(here, '../../v5/tests/node_modules/@electric-sql/pglite/dist/index.js');
if (!fs.existsSync(lib)) {
  console.log('  SKIP PGlite is not installed (run `npm ci` in workflows/06-dynamic-crud-engine/v5/tests to enable this part)');
} else {
  const { PGlite } = await import(pathToFileURL(lib).href);
  const db = new PGlite();
  await db.exec(`CREATE TABLE cattle_livestock (id uuid PRIMARY KEY, tenant_id int NOT NULL, current_status varchar(50), current_weight_kg numeric);
    INSERT INTO cattle_livestock VALUES ('${U(1)}', 101, 'PREÑADA', 1), ('${U(2)}', 101, 'VENDIDO', 1), ('${U(3)}', 101, NULL, 1), ('${U(4)}', 102, 'PREÑADA', 1);`);
  const send = async (operation, n, fields) => {
    const r = run(operation === 'update' ? { operation, id: U(n), fields } : { operation, fields: { id: U(n), ...fields } });
    const rows = (await db.query(r.query, r.values)).rows;
    return { rows: rows.length, require_row: r.require_row, status: (await db.query('SELECT current_status s FROM cattle_livestock WHERE id = $1', [U(n)])).rows[0]?.s };
  };
  const is = (r, rows, status) => r.rows === rows && r.status === status;
  let r = await send('update', 2, { current_status: 'ACTIVO' });
  ok(is(r, 0, 'VENDIDO'), 'update: a sold animal is not revived', JSON.stringify(r));
  r = await send('insert', 2, { current_status: 'ACTIVO' });
  ok(is(r, 0, 'VENDIDO') && r.require_row === true, 'upsert: a sold animal is not revived, answered as an error', JSON.stringify(r));
  r = await send('update', 2, { current_weight_kg: 2 });
  ok(is(r, 1, 'VENDIDO'), 'update of another field of a sold animal: applied', JSON.stringify(r));
  r = await send('update', 1, { current_status: 'ACTIVO' });
  ok(is(r, 1, 'ACTIVO'), 'update of a living animal: applied', JSON.stringify(r));
  r = await send('update', 3, { current_status: 'ACTIVO' });
  ok(is(r, 1, 'ACTIVO'), 'update of an animal without a status: applied', JSON.stringify(r));
  r = await send('insert', 5, { current_status: 'ACTIVO' });
  ok(is(r, 1, 'ACTIVO'), 'insert of a new animal: applied', JSON.stringify(r));
  r = await send('update', 4, { current_status: 'ACTIVO' });
  ok(is(r, 0, 'PREÑADA'), 'update of an animal of another company: 0 rows', JSON.stringify(r));
  await db.close();
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
