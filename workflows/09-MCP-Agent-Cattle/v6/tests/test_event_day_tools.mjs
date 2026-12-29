#!/usr/bin/env node
/**
 * v6/MCP Server Cattle: the day the event tools give back to the agent is the Mexico City day (runbook 126).
 *
 * Without arguments (CI) it checks the text of the queries. With THROWAWAY_DB=<name> it also runs the four INSERT tools through psql.
 * The name must start with "throwaway": stand-in tables are created inside one transaction per case, always rolled back.
 *   createdb throwaway_day && THROWAWAY_DB=throwaway_day node test_event_day_tools.mjs
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const { nodes } = JSON.parse(read('../v6_MCP_Server_Cattle.json'));
const query = (name) => nodes.find((n) => n.name === name).parameters.query;
const RETURNED = { log_cattle_weight: 'log_date', log_vaccination_event: 'event_date', log_supplement_event: 'event_date', log_health_event: 'event_date' };

let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log(`OK    ${label}`); };

for (const [name, column] of Object.entries(RETURNED)) {
  check(`${name}: stores the instant and returns the Mexico City day as text`, () => {
    assert.ok(query(name).includes('CURRENT_TIMESTAMP'));
    assert.ok(query(name).split('RETURNING')[1].includes(`to_char(public.fn_event_ts_cdmx(${column}, created_at), 'YYYY-MM-DD') AS ${column}`));
  });
}
check('no tool query uses the UTC day', () => {
  for (const node of nodes) assert.ok(!/current_date/i.test(node.parameters?.query ?? ''), node.name);
});

const db = process.env.THROWAWAY_DB;
if (!db) {
  console.log('SKIP  SQL cases (set THROWAWAY_DB to run them)');
} else {
  assert.match(db, /^throwaway/, 'THROWAWAY_DB must start with "throwaway"');
  const ANIMAL = '00000000-0000-0000-0000-000000000001';
  const literal = (v) => (v === null ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
  const migration = read('../../../../hosting3m-workspace/projects/agro-erp/database/migrations/067_event_log_cdmx_timezone.sql');
  const dateFunctions = migration.match(/CREATE OR REPLACE FUNCTION public\.fn_(?:utc_to_cdmx|event_ts_cdmx)[\s\S]*?\$function\$[\s\S]*?\$function\$/g).join(';\n');
  /** Runs a tool with the clock at a UTC instant: every "now" of the query is replaced by it. */
  const run = (name, values, utcNow) => {
    const at = (sql) => sql.replace(/CURRENT_TIMESTAMP/g, `TIMESTAMPTZ '${utcNow}+00'`).replace(/now\(\)/g, `TIMESTAMPTZ '${utcNow}+00'`);
    const sql = `BEGIN;
SET LOCAL TIME ZONE 'UTC';
${dateFunctions};
CREATE TABLE users (email text);
CREATE TABLE user_companies (email text, id_company int, is_active boolean);
CREATE TABLE cattle_livestock (id uuid, tenant_id int, rfid_siniiga text, electronic_rfid text, numero_fuego text);
CREATE TABLE cattle_weight_logs (id uuid DEFAULT gen_random_uuid(), livestock_id uuid, weight_kg numeric, log_date timestamp, source_device text, created_at timestamp DEFAULT '${utcNow}');
CREATE TABLE cattle_health_logs (id uuid DEFAULT gen_random_uuid(), livestock_id uuid, event_type text, description text, medicines_json jsonb, event_date timestamp, created_at timestamp DEFAULT '${utcNow}');
CREATE FUNCTION fn_reject_palm_company(p int) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT true';
INSERT INTO users VALUES ('member@example.com');
INSERT INTO user_companies VALUES ('member@example.com', 3, true);
INSERT INTO cattle_livestock VALUES ('${ANIMAL}', 3, 'T1', NULL, NULL);
${at(query(name)).replace(/\$(\d+)/g, (_, i) => literal(values[i - 1]))}
SELECT ${name === 'log_cattle_weight' ? 'log_date FROM cattle_weight_logs' : 'event_date FROM cattle_health_logs'};
ROLLBACK;`;
    const out = execFileSync('psql', ['-X', '-q', '-A', '-t', '-F', '|', '-v', 'ON_ERROR_STOP=1', '-d', db], { input: sql, stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim().split('\n');
    return out[0] === '' || out.length < 2 ? { rows: 0 } : { day: out[0].split('|')[2], stored: out[1] };
  };
  const weight = (email = 'member@example.com', date = '') => [ANIMAL, 200, email, date];
  const health = (date = '', email = 'member@example.com') => [ANIMAL, 'ENFERMEDAD', 'x', email, date];
  const vaccine = (date, email = 'member@example.com') => [3, email, 'T1', 'V', '2', 'ml', date, null, null];
  const supplement = (date, email = 'member@example.com') => [3, email, 'T1', 'S', '2', 'ml', date, null];
  const NIGHT = '2026-12-02 01:30:00'; // 19:30 of December 1 in Mexico City

  check('SQL: at 19:30 without a date, the day returned is today and the stored instant stays in UTC', () => {
    for (const [name, values] of [['log_cattle_weight', weight()], ['log_health_event', health()], ['log_vaccination_event', vaccine(null)], ['log_supplement_event', supplement(null)]]) {
      assert.deepEqual(run(name, values, NIGHT), { day: '2026-12-01', stored: NIGHT }, name);
    }
  });
  check('SQL: today stated at 19:30', () => {
    assert.equal(run('log_vaccination_event', vaccine('2026-12-01'), NIGHT).day, '2026-12-01');
    assert.equal(run('log_supplement_event', supplement('2026-12-01'), NIGHT).day, '2026-12-01');
  });
  check('SQL: a past date is returned as stated', () => {
    assert.deepEqual(run('log_vaccination_event', vaccine('2026-11-20'), NIGHT), { day: '2026-11-20', stored: '2026-11-20 00:00:00' });
    assert.deepEqual(run('log_supplement_event', supplement('2026-11-20'), NIGHT), { day: '2026-11-20', stored: '2026-11-20 00:00:00' });
    assert.deepEqual(run('log_cattle_weight', weight(undefined, '2026-11-20'), NIGHT), { day: '2026-11-20', stored: '2026-11-20 00:00:00' });
    assert.deepEqual(run('log_health_event', health('2026-11-20'), NIGHT), { day: '2026-11-20', stored: '2026-11-20 00:00:00' });
  });
  check('SQL: weight and health, today stated is stored as the instant and a future day writes nothing', () => {
    assert.deepEqual(run('log_cattle_weight', weight(undefined, '2026-12-01'), NIGHT), { day: '2026-12-01', stored: NIGHT });
    assert.deepEqual(run('log_health_event', health('2026-12-01'), NIGHT), { day: '2026-12-01', stored: NIGHT });
    assert.deepEqual(run('log_cattle_weight', weight(undefined, '2026-12-02'), NIGHT), { rows: 0 });
    assert.deepEqual(run('log_health_event', health('2026-12-02'), NIGHT), { rows: 0 });
  });
  check('SQL: at noon and at midnight in Mexico City', () => {
    assert.equal(run('log_cattle_weight', weight(), '2026-12-01 18:00:00').day, '2026-12-01');
    assert.equal(run('log_supplement_event', supplement(null), '2026-12-02 06:00:00').day, '2026-12-02');
  });
  check('SQL: a user outside the company writes nothing', () => {
    assert.deepEqual(run('log_cattle_weight', weight('x@example.com'), NIGHT), { rows: 0 });
    assert.deepEqual(run('log_vaccination_event', vaccine(null, 'x@example.com'), NIGHT), { rows: 0 });
    assert.deepEqual(run('log_health_event', health('', 'x@example.com'), NIGHT), { rows: 0 });
  });
}
console.log(`\n${passed} checks passed.`);
