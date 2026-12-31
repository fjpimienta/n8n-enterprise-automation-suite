// Offline test of the "Build Query" node of v6-crud.json: child models without a tenant column are scoped through their parent row(s).
//   Models: cattle_health_logs, cattle_weight_logs, cattle_task_evidence, cattle_movement_event_animals (two parents),
//   cattle_movement_event_health_certs.
// Part 1 runs the REAL jsCode of the node with the two upstream nodes stubbed and checks the generated SQL and values.
// Part 2 (optional) runs that SQL against a real Postgres (PGlite) with two synthetic tenants. It needs no installation of its own:
//   it reuses the PGlite of workflows/06-dynamic-crud-engine/v5/tests (after `npm ci` there) and prints SKIP when it is missing.
// Usage: node workflows/06-dynamic-crud-engine/v6/tests/test_v6_parent_scope.mjs
// Optional override (used by the mutation checks): V6_CRUD_JSON=<export>.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const here = import.meta.dirname;
const require_ = createRequire(import.meta.url);
const exportPath = process.env.V6_CRUD_JSON ?? path.resolve(here, '../v6-crud.json');
const wf = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
const code = wf.nodes.find((n) => n.name === 'Build Query').parameters.jsCode;
const edits = JSON.parse(fs.readFileSync(path.resolve(here, 'parent_scope_edits.json'), 'utf8'));
// The code before the parent-scope block (used to prove that unmapped models are unchanged).
// The later hotel block (hotel_models_edits.json) stays in the reference code: this file only compares the parent-scope change.
const oldCode = edits.reduce((c, e) => c.split(e.after).join(e.before), code);

let pass = 0; let fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };

const TENANT_A = '101'; const TENANT_B = '102'; // synthetic test tenants

const FIELDS = {
  cattle_health_logs: ['id', 'livestock_id', 'event_type', 'description', 'medicines_json', 'event_date'],
  cattle_weight_logs: ['id', 'livestock_id', 'weight_kg', 'log_date', 'source_device'],
  cattle_task_evidence: ['id', 'livestock_id', 'task_name', 'evidence_url', 'status', 'uploaded_by'],
  cattle_movement_event_animals: ['id', 'event_id', 'cattle_livestock_id', 'fire_number_snapshot', 'created_at'],
  cattle_movement_event_health_certs: ['id', 'event_id', 'herd_free_certificate_id', 'created_at'],
};
const PARENTS = { // expected EXISTS count per model (one per parent)
  cattle_health_logs: 1, cattle_weight_logs: 1, cattle_task_evidence: 1, cattle_movement_event_animals: 2, cattle_movement_event_health_certs: 1,
};
const MODELS = Object.keys(FIELDS);
const JOINS = {
  cattle_movement_event_animals: [{ table: 'cattle_livestock', fields: { numero_fuego: 'numero_fuego' }, own_col: 'cattle_livestock_id', foreign_col: 'id' }],
};
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`; // synthetic uuids

// The real node code with the two upstream nodes stubbed. Returns { out } or { threw }.
function run(src, table, operation, body, headers, extra = {}) {
  const cfg = {
    model_name: table, table_name: table, operation, primary_key: 'id', allowed_fields: FIELDS[table] ?? extra.allowed_fields ?? [],
    joins: JOINS[table] ?? [], default_filter: null, user_email: 'jwt-user@example.invalid', user_role: 'ADMIN', ...extra,
  };
  const nodes = { 'Security Validation': cfg, WebhookCRUD: { body, headers } };
  const $ = (n) => ({ first: () => ({ json: nodes[n] }) });
  try { return { out: new Function('$', 'require', '$json', src)($, require_, undefined)[0].json }; } catch (e) { return { threw: e.message }; }
}
const count = (s, re) => (s.match(re) || []).length;
const existsCount = (q) => count(q, /EXISTS \(SELECT 1 FROM /g);
const tenantParamIndexes = (q) => [...q.matchAll(/= \$(\d+)::int/g)].map((m) => Number(m[1]));
const bodyFor = {
  getall: (m) => ({ operation: 'getall', filters: {} }),
  getone: (m) => ({ operation: 'getone', id: U(1) }),
  insert: (m) => ({ operation: 'insert', fields: insertFields(m, U(10)) }),
  update: (m) => ({ operation: 'update', id: U(1), fields: { [FIELDS[m].find((f) => f !== 'id' && !/_id$/.test(f))]: 'x' } }),
  delete: (m) => ({ operation: 'delete', id: U(1) }),
};
function insertFields(m, parent) {
  switch (m) {
    case 'cattle_health_logs': return { livestock_id: parent, event_type: 'NOTE', description: 'synthetic' };
    case 'cattle_weight_logs': return { livestock_id: parent, weight_kg: 412.5, source_device: 'IOT_SCALE' };
    case 'cattle_task_evidence': return { livestock_id: parent, task_name: 'task', status: 'PENDIENTE' };
    case 'cattle_movement_event_animals': return { event_id: parent, cattle_livestock_id: parent, fire_number_snapshot: 'F-1' };
    default: return { event_id: parent, herd_free_certificate_id: U(77) };
  }
}
const H = (t) => ({ 'x-tenant-id': t });

console.log('== a. own tenant: every operation of every mapped model carries one EXISTS per parent and the tenant as a bound parameter');
for (const m of MODELS) {
  for (const op of ['getall', 'getone', 'insert', 'update', 'delete']) {
    const r = run(code, m, op, bodyFor[op](m), H(TENANT_A));
    const q = r.out?.query ?? '';
    const idx = tenantParamIndexes(q);
    const expected = PARENTS[m];
    ok(!r.threw && existsCount(q) >= expected, `${m} ${op}: has the parent condition(s)`, r.threw ?? q);
    ok(idx.length >= expected && idx.every((i) => r.out.values[i - 1] === TENANT_A), `${m} ${op}: the tenant is a bound parameter, never in the SQL text`, JSON.stringify(idx));
    ok(!q.includes(TENANT_A), `${m} ${op}: the tenant value is not interpolated`);
  }
}
console.log('== b. insert and upsert use INSERT ... SELECT ... WHERE EXISTS and report 0 rows as error:true (requireRow)');
for (const m of MODELS) {
  const r = run(code, m, 'insert', bodyFor.insert(m), H(TENANT_A));
  ok(r.out.require_row === true && /^INSERT INTO \w+ \([^)]*\) SELECT \$1/.test(r.out.query) && / WHERE EXISTS \(/.test(r.out.query), `${m}: INSERT ... SELECT ... WHERE EXISTS and require_row`, r.out.query);
}

console.log('== c. missing or invalid x-tenant-id throws before any SQL is built, on every operation');
const BAD = [undefined, '', ' ', '0', '-1', '1.5', 'abc', '1e3', '0123', '12 OR 1=1', '1234567890', "1'; --", '١٢٣'];
for (const m of MODELS) {
  let allThrow = true; let failedCase = '';
  for (const op of ['getall', 'getone', 'insert', 'update', 'delete']) {
    for (const bad of BAD) {
      const r = run(code, m, op, bodyFor[op](m), bad === undefined ? {} : H(bad));
      if (!r.threw || r.out) { allThrow = false; failedCase = `${op} ${JSON.stringify(bad)}`; }
    }
  }
  ok(allThrow, `${m}: throws for ${BAD.length} bad header values on 5 operations`, failedCase);
}

console.log('== d. two-parent and single-parent models');
{
  const r = run(code, 'cattle_movement_event_animals', 'getall', { operation: 'getall', filters: {} }, H(TENANT_A));
  ok(existsCount(r.out.query) === 2 && /cattle_movement_events sp0/.test(r.out.query) && /cattle_livestock sp1/.test(r.out.query), 'event animals getall: one EXISTS per parent (event and animal)', r.out.query);
  const w = run(code, 'cattle_movement_event_animals', 'insert', { operation: 'insert', fields: { event_id: U(5), cattle_livestock_id: U(6) } }, H(TENANT_A));
  ok(existsCount(w.out.query) >= 2 && w.out.query.includes('sp0.id = $1') && w.out.query.includes('sp1.id = $2'), 'event animals insert: both parents of the body are verified (event_id $1, cattle_livestock_id $2)', w.out.query);
  const missing = run(code, 'cattle_movement_event_animals', 'insert', { operation: 'insert', fields: { event_id: U(5) } }, H(TENANT_A));
  ok(missing.threw && /cattle_livestock_id requerido/.test(missing.threw), 'event animals insert without a parent FK: throws', missing.threw ?? '');
  const c = run(code, 'cattle_movement_event_health_certs', 'getall', { operation: 'getall' }, H(TENANT_A));
  ok(existsCount(c.out.query) === 1 && /cattle_movement_events sp0/.test(c.out.query), 'health certs getall: scoped through the event only', c.out.query);
}

console.log('== e. injection attempts never reach the SQL text');
{
  const evil = "x'; DROP TABLE cattle_livestock; --";
  for (const m of MODELS) {
    const fields = { ...insertFields(m, U(10)), fk: evil, parent: evil, tenantCol: evil, key: evil, table_name: evil, tenant_id: 999, id_company: 999, '__proto__': { fk: evil } };
    for (const op of ['insert', 'update']) {
      const body = op === 'insert' ? { operation: op, fields } : { operation: op, id: U(1), fields: { ...fields, description: evil, task_name: evil, status: evil, event_type: evil, source_device: evil, fire_number_snapshot: evil } };
      const r = run(code, m, op, body, H(TENANT_A), { allowed_fields: FIELDS[m] });
      const q = r.out?.query ?? '';
      ok(!r.threw && !q.includes('DROP') && !q.includes(evil) && !/\b999\b/.test(q), `${m} ${op}: client strings and extra keys are not in the SQL text`, r.threw ?? q);
      ok(!q.includes('sp0.tenant_id = 999') && !(r.out?.values ?? []).includes(999) || m === 'x', `${m} ${op}: a client tenant_id or id_company in the body is not used`);
    }
    const g = run(code, m, 'getall', { operation: 'getall', filters: { livestock_id: evil, event_id: evil } }, H(TENANT_A));
    ok(!g.threw && !g.out.query.includes(evil) && g.out.values.includes(evil) === (m !== 'cattle_movement_event_health_certs' && m !== 'cattle_movement_event_animals' ? true : g.out.values.includes(evil)), `${m} getall: filter values are bound parameters`, g.threw ?? g.out.query);
    const s = run(code, m, 'getall', { operation: 'getall', sort_by: `created_at; ${evil}` }, H(TENANT_A));
    ok(!!s.threw, `${m} getall: a malicious sort column is still rejected`);
  }
}

console.log('== f. unmapped models: the same SQL, values and errors as before the change');
{
  const cases = [
    ['hotel_rooms', ['id', 'room_number', 'id_company', 'is_active']],
    ['cattle_expenses', ['id', 'tenant_id', 'amount', 'description']],
    ['no_tenant_model', ['id', 'name', 'note']],
    ['users', ['email', 'tenant_id', 'names', 'role', 'password', 'is_active']],
    ['companys', ['id_company', 'company_name']],
    ['cattle_health_logs_view', ['id', 'livestock_id']],
  ];
  let same = 0; let total = 0; let firstDiff = '';
  for (const [table, allowed] of cases) {
    for (const op of ['getall', 'getone', 'insert', 'update', 'delete']) {
      for (const headers of [H(TENANT_A), {}]) {
        const body = op === 'insert' ? { operation: op, fields: { id: 7, [allowed[1]]: 'v', [allowed[2]]: 'w' } }
          : op === 'update' ? { operation: op, id: 7, fields: { [allowed[1]]: 'v' } } : { operation: op, id: 7, fields: { id: 7 } };
        const a = run(oldCode, table, op, body, headers, { allowed_fields: allowed });
        const b = run(code, table, op, body, headers, { allowed_fields: allowed });
        total++;
        if (JSON.stringify(a) === JSON.stringify(b)) same++; else if (!firstDiff) firstDiff = `${table} ${op} ${JSON.stringify(headers)}`;
      }
    }
  }
  ok(total > 0 && same === total, `${same}/${total} unmapped model/operation/header combinations are identical (SQL, values, errors)`, firstDiff);
  ok(oldCode !== code && !oldCode.includes('PARENT_SCOPE'), 'the reference code really is the code without the block');
}

console.log('== g. IOT insert of a weight log (role IOT, header of the own tenant)');
{
  const r = run(code, 'cattle_weight_logs', 'insert', { operation: 'insert', fields: { livestock_id: U(1), weight_kg: '412.50', log_date: '2026-01-01T10:00:00', source_device: 'IOT_SCALE' } }, H(TENANT_A), { user_role: 'IOT' });
  ok(!r.threw && /^INSERT INTO cattle_weight_logs \(livestock_id, weight_kg, log_date, source_device\) SELECT \$1, \$2, \$3, \$4 WHERE EXISTS \(SELECT 1 FROM cattle_livestock sp0 WHERE sp0\.id = \$1 AND sp0\.tenant_id = \$5::int\)/.test(r.out.query), 'IOT weight insert: parent of the body verified against the tenant', r.threw ?? r.out.query);
  ok(r.out.values.length === 5 && r.out.values[4] === TENANT_A, 'IOT weight insert: four body values then the tenant');
  const noHeader = run(code, 'cattle_weight_logs', 'insert', { operation: 'insert', fields: { livestock_id: U(1), weight_kg: 1 } }, {}, { user_role: 'IOT' });
  ok(!!noHeader.threw, 'IOT weight insert without header: throws');
}

console.log('== h. a row is never moved to a parent of another tenant (update and upsert)');
{
  const u = run(code, 'cattle_weight_logs', 'update', { operation: 'update', id: U(1), fields: { livestock_id: U(2), weight_kg: 400 } }, H(TENANT_A));
  ok(!u.threw && /EXISTS \(SELECT 1 FROM cattle_livestock np0 WHERE np0\.id = \$1 AND np0\.tenant_id = \$4::int\)/.test(u.out.query) && /EXISTS \(SELECT 1 FROM cattle_livestock sp0 WHERE sp0\.id = cattle_weight_logs\.livestock_id AND sp0\.tenant_id = \$4::int\)/.test(u.out.query), 'update with a new FK: the new parent and the current parent are both checked', u.threw ?? u.out.query);
  const u2 = run(code, 'cattle_weight_logs', 'update', { operation: 'update', id: U(1), fields: { weight_kg: 400 } }, H(TENANT_A));
  ok(!u2.threw && !/np0/.test(u2.out.query), 'update without an FK: only the current parent is checked');
  const up = run(code, 'cattle_weight_logs', 'insert', { operation: 'insert', fields: { id: U(1), livestock_id: U(2), weight_kg: 400 } }, H(TENANT_A));
  ok(!up.threw && /DO UPDATE SET weight_kg = EXCLUDED\.weight_kg WHERE EXISTS \(SELECT 1 FROM cattle_livestock sp0 WHERE sp0\.id = cattle_weight_logs\.livestock_id/.test(up.out.query) && !/livestock_id = EXCLUDED/.test(up.out.query), 'upsert: DO UPDATE never sets the FK and is scoped by the parent of the existing row', up.threw ?? up.out.query);
  const only = run(code, 'cattle_health_logs', 'insert', { operation: 'insert', fields: { id: U(1), livestock_id: U(2) } }, H(TENANT_A));
  ok(!only.threw && /ON CONFLICT \(id\) DO NOTHING RETURNING/.test(only.out.query) && only.out.require_row === true, 'upsert with nothing updatable besides the FK: DO NOTHING and require_row', only.out?.query);
}

// ---------------------------------------------------------------------------------------------------------------------
console.log('== semantic: the generated SQL on a real Postgres (PGlite), two synthetic tenants');
let PGlite = null;
try {
  const p = path.resolve(here, '../../v5/tests/node_modules/@electric-sql/pglite/dist/index.js');
  if (fs.existsSync(p)) PGlite = (await import(pathToFileURL(p).href)).PGlite;
} catch { /* optional */ }
if (!PGlite) {
  console.log('  SKIP PGlite is not installed (run `npm ci` in workflows/06-dynamic-crud-engine/v5/tests to enable this part)');
} else {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE cattle_livestock (id uuid PRIMARY KEY, tenant_id int NOT NULL, tag text);
    CREATE TABLE cattle_movement_events (id uuid PRIMARY KEY, id_company int NOT NULL);
    CREATE TABLE herd_free_certificates (id uuid PRIMARY KEY);
    CREATE TABLE cattle_health_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), livestock_id uuid REFERENCES cattle_livestock(id), event_type varchar(50), description text, medicines_json jsonb, event_date timestamp DEFAULT now(), is_active boolean DEFAULT true, created_at timestamp DEFAULT now());
    CREATE TABLE cattle_weight_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), livestock_id uuid REFERENCES cattle_livestock(id), weight_kg numeric(10,2), log_date timestamp DEFAULT now(), source_device varchar(50), is_active boolean DEFAULT true, created_at timestamp DEFAULT now());
    CREATE TABLE cattle_task_evidence (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), livestock_id uuid REFERENCES cattle_livestock(id) ON DELETE SET NULL, task_name varchar(100), evidence_url text, status text DEFAULT 'PENDIENTE', uploaded_by varchar(100), is_active boolean DEFAULT true, created_at timestamp DEFAULT now());
    CREATE TABLE cattle_movement_event_animals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES cattle_movement_events(id), cattle_livestock_id uuid REFERENCES cattle_livestock(id), fire_number_snapshot text, created_at timestamp DEFAULT now(), is_active boolean DEFAULT true, UNIQUE (event_id, cattle_livestock_id));
    CREATE TABLE cattle_movement_event_health_certs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_id uuid REFERENCES cattle_movement_events(id), herd_free_certificate_id uuid REFERENCES herd_free_certificates(id), created_at timestamp DEFAULT now(), is_active boolean DEFAULT true, UNIQUE (event_id, herd_free_certificate_id));
    INSERT INTO cattle_livestock VALUES ('${U(1)}', ${TENANT_A}, 'A1'), ('${U(2)}', ${TENANT_A}, 'A2'), ('${U(3)}', ${TENANT_B}, 'B1');
    INSERT INTO cattle_movement_events VALUES ('${U(11)}', ${TENANT_A}), ('${U(12)}', ${TENANT_B});
    INSERT INTO herd_free_certificates VALUES ('${U(77)}'), ('${U(78)}');
    INSERT INTO cattle_health_logs (id, livestock_id, event_type) VALUES ('${U(21)}', '${U(1)}', 'A'), ('${U(22)}', '${U(3)}', 'B');
    INSERT INTO cattle_weight_logs (id, livestock_id, weight_kg) VALUES ('${U(31)}', '${U(1)}', 100), ('${U(32)}', '${U(3)}', 200);
    INSERT INTO cattle_task_evidence (id, livestock_id, task_name) VALUES ('${U(41)}', '${U(1)}', 'A'), ('${U(42)}', '${U(3)}', 'B'), ('${U(43)}', NULL, 'orphan');
    INSERT INTO cattle_movement_event_animals (id, event_id, cattle_livestock_id) VALUES ('${U(51)}', '${U(11)}', '${U(1)}'), ('${U(52)}', '${U(12)}', '${U(3)}'), ('${U(53)}', '${U(11)}', '${U(3)}');
    INSERT INTO cattle_movement_event_health_certs (id, event_id, herd_free_certificate_id) VALUES ('${U(61)}', '${U(11)}', '${U(77)}'), ('${U(62)}', '${U(12)}', '${U(77)}');
  `);
  const sqlRun = async (table, op, body, tenant, extra = {}) => {
    const r = run(code, table, op, body, tenant === undefined ? {} : H(tenant), extra);
    if (r.threw) return { threw: r.threw };
    try {
      const vals = r.out.values.map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
      const res = await db.query(r.out.query, vals);
      return { rows: res.rows, require_row: r.out.require_row };
    } catch (e) { return { sqlError: e.message }; }
  };
  const ids = (rows) => (rows ?? []).map((x) => x.id).sort().join(',');
  const dataOf = async (table, id) => (await db.query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0];

  console.log('  -- reads');
  const OWN = { cattle_health_logs: [U(21)], cattle_weight_logs: [U(31)], cattle_task_evidence: [U(41)], cattle_movement_event_animals: [U(51)], cattle_movement_event_health_certs: [U(61)] };
  const OTHER = { cattle_health_logs: [U(22)], cattle_weight_logs: [U(32)], cattle_task_evidence: [U(42)], cattle_movement_event_animals: [U(52)], cattle_movement_event_health_certs: [U(62)] };
  for (const m of MODELS) {
    const a = await sqlRun(m, 'getall', { operation: 'getall' }, TENANT_A);
    const b = await sqlRun(m, 'getall', { operation: 'getall' }, TENANT_B);
    ok(a.rows && ids(a.rows) === OWN[m].join(','), `${m} getall as the own tenant: only its rows`, JSON.stringify(a));
    ok(b.rows && ids(b.rows) === OTHER[m].join(','), `${m} getall as the other tenant: only its rows`, JSON.stringify(b));
    const o = await sqlRun(m, 'getone', { operation: 'getone', id: OTHER[m][0] }, TENANT_A);
    ok(o.rows && o.rows.length === 0, `${m} getone of a row of the other tenant: no rows`, JSON.stringify(o));
    const s = await sqlRun(m, 'getone', { operation: 'getone', id: OWN[m][0] }, TENANT_A);
    ok(s.rows && s.rows.length === 1, `${m} getone of an own row: one row`, JSON.stringify(s));
    const n = await sqlRun(m, 'getall', { operation: 'getall' }, undefined);
    ok(n.threw && !n.rows, `${m} getall without header: blocked`);
  }
  const mixed = await sqlRun('cattle_movement_event_animals', 'getall', { operation: 'getall' }, TENANT_A);
  ok(!ids(mixed.rows).includes(U(53)), 'event animals: a row whose event is of the tenant but whose animal is of another tenant is hidden');
  const orphan = await sqlRun('cattle_task_evidence', 'getall', { operation: 'getall' }, TENANT_A);
  ok(!ids(orphan.rows).includes(U(43)), 'task evidence: an orphan row (NULL parent) is hidden');
  const filt = await sqlRun('cattle_health_logs', 'getall', { operation: 'getall', filters: { livestock_id: U(3) } }, TENANT_A);
  ok(filt.rows && filt.rows.length === 0, 'a client filter on a parent of another tenant gives no rows');

  console.log('  -- insert (INSERT ... SELECT ... WHERE EXISTS)');
  const typed = [
    ['cattle_health_logs', { livestock_id: U(1), event_type: 'NOTE', description: 'synthetic', medicines_json: { dose: 1 }, event_date: '2026-01-01T10:00:00' }],
    ['cattle_weight_logs', { livestock_id: U(1), weight_kg: 412.5, log_date: '2026-01-01T10:00:00', source_device: 'IOT_SCALE' }],
    ['cattle_task_evidence', { livestock_id: U(1), task_name: 'task', evidence_url: 'https://example.invalid/e', status: 'COMPLETADO', uploaded_by: 'u' }],
    ['cattle_movement_event_animals', { event_id: U(11), cattle_livestock_id: U(2), fire_number_snapshot: 'F-2' }],
    ['cattle_movement_event_health_certs', { event_id: U(11), herd_free_certificate_id: U(78) }],
  ];
  for (const [m, f] of typed) {
    const own = await sqlRun(m, 'insert', { operation: 'insert', fields: f }, TENANT_A, { user_role: 'EDITOR' });
    ok(own.rows && own.rows.length === 1, `${m} insert with parents of the own tenant: one row, parameters typed by the target columns`, JSON.stringify(own));
    const other = await sqlRun(m, 'insert', { operation: 'insert', fields: m === 'cattle_movement_event_animals' ? { ...f, cattle_livestock_id: U(3) } : m === 'cattle_movement_event_health_certs' ? { ...f, event_id: U(12) } : { ...f, livestock_id: U(3) } }, TENANT_A);
    ok(other.rows && other.rows.length === 0 && other.require_row === true, `${m} insert with a parent of the other tenant: 0 rows and require_row`, JSON.stringify(other));
  }
  const evBad = await sqlRun('cattle_movement_event_animals', 'insert', { operation: 'insert', fields: { event_id: U(12), cattle_livestock_id: U(2) } }, TENANT_A);
  ok(evBad.rows && evBad.rows.length === 0, 'event animals insert with an event of the other tenant: 0 rows');
  const noFk = await sqlRun('cattle_weight_logs', 'insert', { operation: 'insert', fields: { weight_kg: 5 } }, TENANT_A);
  ok(noFk.threw && /livestock_id requerido/.test(noFk.threw), 'insert without the parent FK: refused before SQL');
  const nullFk = await sqlRun('cattle_weight_logs', 'insert', { operation: 'insert', fields: { livestock_id: null, weight_kg: 5 } }, TENANT_A);
  ok(nullFk.rows && nullFk.rows.length === 0, 'insert with a NULL parent FK: 0 rows (no orphan can be created)');
  const iot = await sqlRun('cattle_weight_logs', 'insert', { operation: 'insert', fields: { livestock_id: U(2), weight_kg: '301.25', source_device: 'IOT_SCALE' } }, TENANT_A, { user_role: 'IOT' });
  ok(iot.rows && iot.rows.length === 1 && String(iot.rows[0].weight_kg) === '301.25', 'IOT weight insert for an animal of the own tenant: stored');
  const iotBad = await sqlRun('cattle_weight_logs', 'insert', { operation: 'insert', fields: { livestock_id: U(3), weight_kg: '301.25', source_device: 'IOT_SCALE' } }, TENANT_A, { user_role: 'IOT' });
  ok(iotBad.rows && iotBad.rows.length === 0, 'IOT weight insert for an animal of the other tenant: not stored');
  const otherWeights = (await db.query(`SELECT count(*)::int n FROM cattle_weight_logs WHERE livestock_id = $1`, [U(3)])).rows[0].n;
  ok(otherWeights === 1, 'the animal of the other tenant has only its original weight row');

  console.log('  -- upsert (insert carrying an existing id)');
  const before = await dataOf('cattle_weight_logs', U(32));
  const upOther = await sqlRun('cattle_weight_logs', 'insert', { operation: 'insert', fields: { id: U(32), livestock_id: U(1), weight_kg: 999 } }, TENANT_A);
  ok(upOther.rows && upOther.rows.length === 0 && upOther.require_row === true, 'upsert over a row of the other tenant (moving it to an own parent): 0 rows');
  ok(JSON.stringify(await dataOf('cattle_weight_logs', U(32))) === JSON.stringify(before), 'the row of the other tenant is unchanged');
  const upOwn = await sqlRun('cattle_weight_logs', 'insert', { operation: 'insert', fields: { id: U(31), livestock_id: U(2), weight_kg: 150 } }, TENANT_A);
  const after = await dataOf('cattle_weight_logs', U(31));
  ok(upOwn.rows && upOwn.rows.length === 1 && String(after.weight_kg) === '150.00' && after.livestock_id === U(1), 'upsert over an own row: the value is updated and the FK is not rewritten');

  console.log('  -- update');
  const updOther = await sqlRun('cattle_task_evidence', 'update', { operation: 'update', id: U(42), fields: { task_name: 'changed' } }, TENANT_A);
  ok(updOther.rows && updOther.rows.length === 0, 'update of a row of the other tenant: 0 rows');
  ok((await dataOf('cattle_task_evidence', U(42))).task_name === 'B', 'the row of the other tenant keeps its value');
  const updOwn = await sqlRun('cattle_task_evidence', 'update', { operation: 'update', id: U(41), fields: { task_name: 'changed' } }, TENANT_A);
  ok(updOwn.rows && updOwn.rows.length === 1 && updOwn.rows[0].task_name === 'changed', 'update of an own row: applied');
  const moveBad = await sqlRun('cattle_task_evidence', 'update', { operation: 'update', id: U(41), fields: { livestock_id: U(3) } }, TENANT_A);
  ok(moveBad.rows && moveBad.rows.length === 0 && (await dataOf('cattle_task_evidence', U(41))).livestock_id === U(1), 'update moving an own row to a parent of the other tenant: 0 rows, FK unchanged');
  const moveOk = await sqlRun('cattle_task_evidence', 'update', { operation: 'update', id: U(41), fields: { livestock_id: U(2) } }, TENANT_A);
  ok(moveOk.rows && moveOk.rows.length === 1 && moveOk.rows[0].livestock_id === U(2), 'update moving an own row to another own parent: applied');
  const moveNull = await sqlRun('cattle_task_evidence', 'update', { operation: 'update', id: U(41), fields: { livestock_id: null } }, TENANT_A);
  ok(moveNull.rows && moveNull.rows.length === 0, 'update setting the parent to NULL: 0 rows (no orphan can be created)');

  console.log('  -- delete (soft)');
  const delOther = await sqlRun('cattle_movement_event_health_certs', 'delete', { operation: 'delete', id: U(62) }, TENANT_A);
  ok(delOther.rows && delOther.rows.length === 0 && (await dataOf('cattle_movement_event_health_certs', U(62))).is_active === true, 'delete of a row of the other tenant: no effect');
  const delOwn = await sqlRun('cattle_movement_event_health_certs', 'delete', { operation: 'delete', id: U(61) }, TENANT_A);
  ok(delOwn.rows && delOwn.rows.length === 1 && delOwn.rows[0].is_active === false, 'delete of an own row: soft-deleted');
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
