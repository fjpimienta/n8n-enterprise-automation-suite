#!/usr/bin/env node
/**
 * register_ranch_expense (v6/MCP Server Cattle): parameter normalization and, optionally, its real SQL.
 *
 * Without arguments (CI) it evaluates the node's queryReplacement with a stubbed $fromAI.
 * With THROWAWAY_DB=<name> it also runs the node's query through psql against that database. The name must start with
 * "throwaway": the script creates minimal stand-in tables inside one transaction per case and always rolls back.
 *   createdb throwaway_expenses && THROWAWAY_DB=throwaway_expenses node test_ranch_expense_tool.mjs
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const file = fileURLToPath(new URL('../v6_MCP_Server_Cattle.json', import.meta.url));
const node = JSON.parse(readFileSync(file, 'utf8')).nodes.find((n) => n.name === 'register_ranch_expense');
const { query, options, toolDescription } = node.parameters;
const expression = options.queryReplacement.replace(/^=\{\{/, '').replace(/\}\}\s*$/, '');
assert.ok(!expression.includes('}}'), 'a "}}" inside the expression would end it early in n8n');

const toParams = (args) => {
  const fromAI = (key, _description, _type, fallback) => {
    if (key in args) return args[key];
    if (fallback === undefined) throw new Error(`missing required parameter ${key}`);
    return fallback;
  };
  return new Function('$fromAI', `return (${expression});`)(fromAI);
};
const base = { tenant_id: 3, user_email: 'editor@example.com', category: 'alimentacion', amount: '500', description: 'Alimento' };
let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log(`OK    ${label}`); };

const KEYS = ['tenant_id', 'user_email', 'category', 'amount', 'description', 'quantity', 'unit_measure', 'expense_date', 'confirmed'];
const param = (args, key) => toParams({ ...base, ...args })[KEYS.indexOf(key)];

check('nine parameters, one per placeholder', () => {
  assert.equal(toParams(base).length, 9);
  assert.deepEqual([...new Set(query.match(/\$\d+/g))].sort(), KEYS.map((_, i) => `$${i + 1}`));
});
check('omitted optional values are empty and the call is a preview', () =>
  assert.deepEqual(toParams(base).slice(5), ['', '', '', 'false']));
check('amounts: thousands separators and "$" are accepted, words are passed on to be rejected', () => {
  assert.equal(param({ amount: '$1,300.50' }, 'amount'), '1300.50');
  assert.equal(param({ amount: '12,345,678' }, 'amount'), '12345678');
  assert.equal(param({ amount: 1300 }, 'amount'), '1300');
  assert.equal(param({ amount: '1,3' }, 'amount'), '1,3');
  assert.equal(param({ amount: 'null' }, 'amount'), '');
});
check('dates: impossible or malformed days become INVALID, never today', () => {
  assert.equal(param({ expense_date: '2026-12-23' }, 'expense_date'), '2026-12-23');
  for (const bad of ['2026-02-30', '2026-13-01', 'ayer', '23/12/2026']) assert.equal(param({ expense_date: bad }, 'expense_date'), 'INVALID');
  assert.equal(param({ expense_date: null }, 'expense_date'), '');
});
check('the description tells the model that a preview is not saved', () => {
  assert.ok(toolDescription.includes('TODAVÍA NO está guardado') && toolDescription.includes('confirmed="true"'));
});

const db = process.env.THROWAWAY_DB;
if (!db) {
  console.log('SKIP  SQL cases (set THROWAWAY_DB to run them)');
} else {
  assert.match(db, /^throwaway/, 'THROWAWAY_DB must start with "throwaway"');
  // Same client-side rendering as the n8n Postgres node (pg-promise): numbers bare, text quoted.
  const literal = (v) => (typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
  const render = (values) => query.replace(/\$(\d+)/g, (_, i) => literal(values[i - 1])).replace(/;\s*$/, '');
  const run = (args, { now = '2026-12-25 02:30:00+00' } = {}) => {
    // "fake" goes before pg_catalog so that now() is the instant under test (20:30 of the 24th in Mexico City by default).
    const sql = `BEGIN;
SET LOCAL TimeZone = 'UTC';
CREATE SCHEMA fake;
CREATE FUNCTION fake.now() RETURNS timestamptz LANGUAGE sql STABLE AS $f$ SELECT timestamptz '${now}' $f$;
CREATE TABLE fake.companys (id_company int, company_name text);
CREATE TABLE fake.users (email text);
CREATE TABLE fake.user_companies (email text, id_company int, role text, is_active boolean);
CREATE TABLE fake.cattle_expenses (id uuid DEFAULT gen_random_uuid(), tenant_id int, expense_date date, category varchar, amount numeric(12,2),
  quantity numeric(10,2), unit_measure varchar, description text);
CREATE FUNCTION fake.fn_reject_palm_company(p int) RETURNS boolean LANGUAGE plpgsql STABLE AS $f$ BEGIN
  IF p = 10 THEN RAISE EXCEPTION 'Esta empresa es de palma' USING ERRCODE = 'P0094'; END IF; RETURN true; END $f$;
INSERT INTO fake.companys VALUES (3, 'Empresa de pruebas'), (5, 'Otra'), (10, 'Palma');
INSERT INTO fake.users SELECT unnest(ARRAY['admin@example.com','editor@example.com','customer@example.com','off@example.com','norole@example.com']);
INSERT INTO fake.user_companies VALUES ('admin@example.com',3,'ADMIN',true), ('admin@example.com',10,'ADMIN',true), ('editor@example.com',3,'EDITOR',true),
  ('customer@example.com',3,'CUSTOMER',true), ('customer@example.com',5,'ADMIN',true), ('off@example.com',3,'ADMIN',false), ('norole@example.com',3,NULL,true);
SET LOCAL search_path = fake, pg_catalog;
${render(toParams({ ...base, ...args }))};
SELECT coalesce(json_agg(e), '[]') FROM cattle_expenses e;
ROLLBACK;`;
    const out = execFileSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', db], { input: sql, stdio: ['pipe', 'pipe', 'pipe'] });
    const [result, rows] = out.toString().trim().split('\n').map((line) => JSON.parse(line));
    return { result, rows };
  };
  const yes = { confirmed: 'true' };

  check('SQL: the preview writes nothing', () => {
    const { result, rows } = run({});
    assert.equal(result.status, 'preview');
    assert.equal(result.company_name, 'Empresa de pruebas');
    assert.equal(rows.length, 0);
  });
  check('SQL: the message shows every field, the category included, and only asks for what is missing', () => {
    const args = { amount: '1300.5', quantity: '20', unit_measure: 'bultos' };
    const lines = ['Empresa: Empresa de pruebas', 'Categoría: ALIMENTACION', 'Monto: $1,300.50', 'Descripción: Alimento', 'Cantidad: 20 BULTOS', 'Fecha: 2026-12-24'];
    assert.equal(run(args).result.message, ['Vista previa del gasto (todavía no se guarda):', ...lines, '¿Confirmas? (Sí/No)'].join('\n'));
    assert.equal(run({ ...args, ...yes }).result.message, ['Gasto registrado.', ...lines].join('\n'));
    assert.ok(!run({}).result.message.includes('Cantidad'));
    assert.equal(run({ amount: '' }).result.message, '¿Cuál fue el monto total del gasto?');
  });
  check('SQL: at 20:30 in Mexico City the expense keeps that day, not the next one', () => {
    const { result, rows } = run(yes);
    assert.equal(result.status, 'recorded');
    assert.equal(result.expense_date, '2026-12-24');
    assert.equal(rows[0].expense_date, '2026-12-24');
    assert.equal(rows[0].tenant_id, 3);
  });
  check('SQL: in the morning the day is the same as before the change', () =>
    assert.equal(run(yes, { now: '2026-12-24 15:00:00+00' }).rows[0].expense_date, '2026-12-24'));
  check('SQL: a day the user said is kept; tomorrow and an invalid day are rejected', () => {
    assert.equal(run({ ...yes, expense_date: '2026-12-23' }).rows[0].expense_date, '2026-12-23');
    for (const expense_date of ['2026-12-25', '2026-02-30']) {
      const { result, rows } = run({ ...yes, expense_date });
      assert.equal(result.status, 'need_info');
      assert.equal(rows.length, 0);
    }
  });
  check('SQL: quantity and unit are stored; without them both stay NULL', () => {
    const [row] = run({ ...yes, quantity: '20', unit_measure: 'bultos' }).rows;
    assert.deepEqual([row.quantity, row.unit_measure], [20, 'BULTOS']);
    const [bare] = run({ ...yes, unit_measure: 'KG' }).rows;
    assert.deepEqual([bare.quantity, bare.unit_measure], [null, null]);
  });
  check('SQL: category is normalized and quotes, commas and placeholders in the text are safe', () => {
    const description = "Diésel, 20 l; 'taller' $1 -- x";
    const [row] = run({ ...yes, category: ' mano  de obra ', description }).rows;
    assert.deepEqual([row.category, row.description], ['MANO DE OBRA', description]);
  });
  check('SQL: everything missing is reported at once and nothing is written', () => {
    const { result, rows } = run({ ...yes, category: '', amount: '', description: '' });
    assert.deepEqual(result.issues, ['¿Cuál fue el monto total del gasto?', '¿De qué fue el gasto?']);
    assert.equal(rows.length, 0);
  });
  check('SQL: a missing category is never asked to the user: the agent is told to choose it, and nothing is written', () => {
    const { result, rows } = run({ ...yes, category: '' });
    assert.equal(result.status, 'choose_category');
    assert.equal(result.message, undefined);
    assert.equal(rows.length, 0);
    assert.equal(run({ category: '', amount: '', description: 'flete' }).result.message, '¿Cuál fue el monto total del gasto?');
  });
  check('SQL: without a description the category names the expense', () =>
    assert.equal(run({ ...yes, category: 'COMBUSTIBLE', description: '' }).rows[0].description, 'combustible'));
  check('SQL: zero, negative and non-numeric amounts are rejected', () => {
    for (const amount of ['0', '-5', 'mil', '1,3']) assert.equal(run({ ...yes, amount }).result.status, 'need_info');
  });
  check('SQL: CUSTOMER, inactive, role-less, unknown and other-company users are forbidden', () => {
    const cases = [['customer@example.com', 3], ['off@example.com', 3], ['norole@example.com', 3], ['nobody@example.com', 3], ['editor@example.com', 5]];
    for (const [user_email, tenant_id] of cases) {
      const { result, rows } = run({ ...yes, user_email, tenant_id });
      assert.equal(result.status, 'forbidden', user_email);
      assert.equal(rows.length, 0);
    }
    assert.equal(run({ ...yes, user_email: 'Admin@Example.com' }).result.status, 'recorded');
  });
  check('SQL: a palm company is still rejected, in the preview too', () => {
    for (const confirmed of ['true', 'false']) assert.throws(() => run({ user_email: 'admin@example.com', tenant_id: 10, confirmed }), /palma/);
  });
}
console.log(`\n${passed} passed`);
