#!/usr/bin/env node
/**
 * count_livestock and list_lots (v6/MCP Server Cattle): the herd they count and, optionally, their real SQL.
 *
 * Without arguments (CI) it checks that both tools and the web app (herd-status.util.ts) exclude the same statuses.
 * With THROWAWAY_DB=<name> it also runs both queries through psql against that database. The name must start with
 * "throwaway": the script creates minimal stand-in tables inside one transaction per case and always rolls back.
 *   createdb throwaway_herd && THROWAWAY_DB=throwaway_herd node test_herd_count_tools.mjs
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const { nodes } = JSON.parse(read('../v6_MCP_Server_Cattle.json'));
const tool = (name) => {
  const { query, options, toolDescription } = nodes.find((n) => n.name === name).parameters;
  const expression = options.queryReplacement.replace(/^=\{\{/, '').replace(/\}\}\s*$/, '');
  const toParams = (args) => new Function('$fromAI', `return (${expression});`)((key, _description, _type, fallback) => {
    if (key in args) return args[key];
    if (fallback === undefined) throw new Error(`missing required parameter ${key}`);
    return fallback;
  });
  return { query, toolDescription, toParams };
};
const count = tool('count_livestock');
const lots = tool('list_lots');
const OUT_OF_HERD = ['BAJA_DEPURACION_DATOS', 'BAJA_MORTANDAD', 'FINALIZADO', 'VENDIDO'];

let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log(`OK    ${label}`); };
const quoted = (text) => [...text.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]).sort();

check('both tools and the web app leave the same statuses out of the herd', () => {
  for (const { query } of [count, lots]) {
    const lists = [...query.matchAll(/current_status NOT IN \(([^)]*)\)/g)];
    assert.equal(lists.length, 1);
    assert.deepEqual(quoted(lists[0][1]), OUT_OF_HERD);
  }
  const util = read('../../../../hosting3m-workspace/projects/agro-erp/src/app/shared/utils/herd-status.util.ts');
  assert.deepEqual(quoted(util.match(/INACTIVE_HERD_STATUSES[^=]*= \[([^\]]*)\]/)[1]), OUT_OF_HERD);
});
check('count_livestock: one parameter per placeholder, species included', () => {
  const values = count.toParams({ tenant_id: 3, user_email: 'a@example.com', species: 'BORREGO' });
  assert.equal(values.length, 7);
  assert.equal(values[6], 'BORREGO');
  assert.deepEqual([...new Set(count.query.match(/\$\d+/g))].sort(), ['$1', '$2', '$3', '$4', '$5', '$6', '$7']);
});
check('the description no longer promises ACTIVO as the default', () => {
  assert.ok(!count.toolDescription.includes('default ACTIVO'));
  assert.ok(count.toolDescription.includes('grand_total'));
});

const db = process.env.THROWAWAY_DB;
if (!db) {
  console.log('SKIP  SQL cases (set THROWAWAY_DB to run them)');
} else {
  assert.match(db, /^throwaway/, 'THROWAWAY_DB must start with "throwaway"');
  // Same client-side rendering as the n8n Postgres node (pg-promise): numbers and null bare, text quoted.
  const literal = (v) => (v === null ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
  const base = { tenant_id: 3, user_email: 'member@example.com' };
  const run = ({ query, toParams }, args = {}) => {
    const values = toParams({ ...base, ...args });
    const sql = `BEGIN;
CREATE SCHEMA fake;
CREATE TABLE fake.companys (id_company int, company_name text);
CREATE TABLE fake.users (email text);
CREATE TABLE fake.user_companies (email text, id_company int, is_active boolean);
CREATE TABLE fake.production_units (id int, id_company int, ranch_name text);
CREATE TABLE fake.production_unit_lots (id int, id_company int, production_unit_id int, lot_name text);
CREATE TABLE fake.cattle_livestock (tenant_id int, category text, current_status text, production_unit_id int, lot_id int, species text DEFAULT 'BOVINO');
CREATE FUNCTION fake.fn_reject_palm_company(p int) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true';
INSERT INTO fake.companys VALUES (3, 'Empresa de pruebas'), (5, 'Otra');
INSERT INTO fake.users VALUES ('member@example.com'), ('off@example.com');
INSERT INTO fake.user_companies VALUES ('member@example.com', 3, true), ('off@example.com', 3, false);
INSERT INTO fake.production_units VALUES (1, 3, 'UPP Uno');
INSERT INTO fake.production_unit_lots VALUES (1, 3, 1, 'Norte'), (2, 3, 1, 'Sur');
INSERT INTO fake.cattle_livestock
  SELECT 3, 'VACA', s, 1, 1 FROM unnest(ARRAY['ACTIVO','ACTIVO','PREÑADA','VACÍA','DESARROLLO','RIESGO','CUARENTENA','EN_TRANSITO',
    'VENDIDO','BAJA_MORTANDAD','FINALIZADO','BAJA_DEPURACION_DATOS']) s
  UNION ALL SELECT 3, 'BECERRO', s, 1, NULL FROM unnest(ARRAY['ACTIVO','BAJA_MORTANDAD','BAJA_MORTANDAD']) s
  UNION ALL SELECT 3, 'TORO', 'BAJA_MORTANDAD', 1, 2
  UNION ALL SELECT 5, 'VACA', 'ACTIVO', NULL, NULL;
INSERT INTO fake.cattle_livestock (tenant_id, category, current_status, species) VALUES (3, 'BORREGO', 'ACTIVO', 'BORREGO'), (3, 'BORREGA', 'PREÑADA', 'BORREGO'),
  (3, 'BORREGA', 'BAJA_MORTANDAD', 'BORREGO'), (3, 'YEGUA', 'ACTIVO', 'EQUIDO'), (5, 'BORREGO', 'ACTIVO', 'BORREGO');
SET LOCAL search_path = fake, pg_catalog;
SELECT coalesce(json_agg(r), '[]') FROM (${query.replace(/\$(\d+)/g, (_, i) => literal(values[i - 1])).replace(/;\s*$/, '')}) r;
ROLLBACK;`;
    return JSON.parse(execFileSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', db], { input: sql, stdio: ['pipe', 'pipe', 'pipe'] }).toString());
  };
  const total = (args) => { const rows = run(count, args); return rows.length ? Number(rows[0].grand_total) : 0; };

  check('SQL: the total counts only the living herd of the company', () => {
    const rows = run(count);
    assert.equal(Number(rows[0].grand_total), 12);
    assert.ok(rows.every((r) => !OUT_OF_HERD.includes(r.current_status)));
  });
  check('SQL: category, lot and UPP filters leave the dead out too', () => {
    assert.equal(total({ category: 'VACA' }), 8);
    assert.equal(total({ category: 'BECERRO' }), 1);
    assert.equal(total({ category: 'TORO' }), 0);
    assert.equal(total({ lot_name: 'norte' }), 8);
    assert.equal(total({ production_unit_name: 'Uno' }), 9);
    assert.equal(total({ production_unit_name: 'Empresa de pruebas' }), 12);
  });
  check('SQL: an explicit status is still answered, deaths and sales included', () => {
    assert.equal(total({ current_status: 'BAJA_MORTANDAD' }), 5);
    assert.equal(total({ category: 'VACA', current_status: 'VENDIDO' }), 1);
    assert.equal(total({ current_status: 'PREÑADA' }), 2);
  });
  check('SQL: "activas" is the whole herd, as in the dashboard, and the breakdown says so', () => {
    for (const current_status of ['ACTIVO', ' activo ', 'null', '']) assert.equal(total({ category: 'VACA', current_status }), 8);
    const rows = run(count, { category: 'VACA', current_status: 'ACTIVO' });
    assert.equal(Number(rows.find((r) => r.current_status === 'ACTIVO (sin estado reproductivo)').total), 2);
    assert.ok(rows.every((r) => r.current_status !== 'ACTIVO'));
  });
  check('SQL: species counts both sexes of that species only, with common synonyms', () => {
    for (const species of ['BORREGO', 'borregos', 'Ovejas']) assert.equal(total({ species }), 2);
    for (const species of ['EQUIDO', 'équidos', 'caballos']) assert.equal(total({ species }), 1);
    assert.equal(total({ species: 'BOVINO' }), 9);
    assert.equal(total({ species: 'búfalo' }), 0);
    assert.equal(total({ species: 'BORREGO', category: 'BORREGO' }), 1);
    assert.equal(total({ species: 'BORREGO', current_status: 'BAJA_MORTANDAD' }), 1);
    for (const species of ['null', '', 'undefined']) assert.equal(total({ species }), 12);
  });
  check('SQL: list_lots counts the same herd and keeps a lot with only dead animals, at 0', () =>
    assert.deepEqual(run(lots).map((r) => [r.lote, Number(r.animales)]), [['Norte', 8], ['Sur', 0]]));
  check('SQL: other companies and inactive members get nothing', () => {
    for (const args of [{ tenant_id: 5 }, { user_email: 'off@example.com' }, { user_email: 'nobody@example.com' }]) {
      assert.equal(total(args), 0);
      assert.equal(run(lots, args).length, 0);
    }
  });
}
console.log(`\n${passed} passed`);
