// Generates the psql script of the expenses/EDITOR-upsert dry-run. It runs the REAL `Security Validation` and `Build Query` code of two workflow exports
// (current = what production runs today; patched = the candidate) and prints SQL. Nothing is executed here; the SQL only ever runs inside the disposable
// container (see run_dryrun.sh), in BEGIN ... ROLLBACK.
// usage: node gen_cases.mjs <current-workflow.json> <patched-workflow.json> <crud_models-row.json> <expense-row.json> <company-id>
import fs from 'node:fs';
import { createRequire } from 'node:module';

const [, , currentPath, patchedPath, configPath, rowPath, companyArg] = process.argv;
if (!companyArg) { console.error('usage: node gen_cases.mjs <current.json> <patched.json> <crud_models-row.json> <expense-row.json> <company-id>'); process.exit(2); }
const require_ = createRequire(import.meta.url);
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const codeOf = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const current = read(currentPath), patched = read(patchedPath);
const config = read(configPath), row = read(rowPath), tenant = Number(companyArg);
const node = (json) => ({ first: () => ({ json }), item: { json } });
const run = (src, nodes, json) => new Function('$', '$json', 'require', src)((n) => nodes[n], json, require_)[0].json;

const lit = (v) => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'true' : 'false')
  : `'${(typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/'/g, "''")}'`;

const allowed = new Set(config.allowed_fields || []);
const base = Object.fromEntries(Object.entries(row).filter(([k]) => allowed.has(k) && k !== 'id_company'));
const existingId = row.id;
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Gateway steps for one request: Security Validation (role vs crud_models), then Build Query. Returns { sql } or { refused }.
function gateway(wf, role, op, fields) {
  const body = { operation: op, fields };
  let sec;
  try { sec = run(codeOf(wf, 'Security Validation'), { WebhookCRUD: node({ body, headers: {} }), 'Schema Validate': node(config) }, { user: { role } }); }
  catch (e) { return { refused: `Security Validation threw: ${e.message}` }; }
  if (sec.error) return { refused: `Security Validation: ${sec.code || sec.status} ${sec.message || ''}`.trim() };
  try {
    const q = run(codeOf(wf, 'Build Query'), {
      'Security Validation': node(sec), WebhookCRUD: node({ body, headers: {} }),
      'Extract Auth Context': node({ user: { role }, actor: 'dryrun@example.test', id_company: tenant })
    });
    return { q };
  } catch (e) { return { refused: `Build Query: ${e.message}` }; }
}

const FP = (label) => `SELECT '${label}' AS point,
  (SELECT count(*) FROM hotel_expenses) AS expenses_rows, (SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM hotel_expenses x) AS expenses_md5,
  (SELECT count(*) FROM hotel_audit_log) AS audit_rows, (SELECT md5(coalesce(string_agg(x::text, '#' ORDER BY x::text), '')) FROM hotel_audit_log x) AS audit_md5;`;
const NEWEST_AUDIT = (n) => `SELECT id, table_name, record_id, action, actor_role, changed_fields FROM hotel_audit_log ORDER BY id DESC LIMIT ${n};`;

const out = [];
const emit = (s) => out.push(s);
let n = 0;
function runCase(label, expectation, wf, role, op, fields) {
  n++;
  emit(`\\echo`);
  emit(`\\echo ===== ${label}`);
  emit(`\\echo expected: ${expectation}`);
  const g = gateway(wf, role, op, fields);
  if (g.refused) {
    emit(`\\echo GATEWAY RESULT: REFUSED before any SQL (${g.refused.replace(/'/g, '')})`);
    emit(FP('after (nothing was sent to the database)'));
    return;
  }
  emit(`SAVEPOINT c${n};`);
  emit(`PREPARE dry${n} AS ${g.q.query}`);
  emit(`\\echo GATEWAY RESULT: SQL generated and executed (role ${role}, op ${op})`);
  emit(`EXECUTE dry${n}(${g.q.values.map(lit).join(', ')});`);
  emit(FP('inside the transaction'));
  emit(NEWEST_AUDIT(2));
  emit(`ROLLBACK TO SAVEPOINT c${n};`);
}

emit('\\set ON_ERROR_STOP off');
emit('\\pset pager off');
emit('\\echo ##### BEFORE');
emit(FP('before'));
emit('BEGIN;');
emit(`SET LOCAL statement_timeout = '30s';`);

runCase('CASE 0 (CONTROL, current production code): EDITOR upsert with an existing id',
  'the OLD code lets it through: expenses_md5 changes and the audit shows UPDATE by EDITOR (this is the gap)',
  current, 'EDITOR', 'insert', { ...base, id: existingId, description: 'DRYRUN editor overwrite', amount: 1 });
runCase('CASE 1 (patched): EDITOR upsert with an existing id',
  'REFUSED by Build Query ("Solo un administrador puede modificar un registro existente."); md5 equal to before',
  patched, 'EDITOR', 'insert', { ...base, id: existingId, description: 'DRYRUN editor overwrite', amount: 1 });
const { id: _id, ...noId } = base;
runCase('CASE 2 (patched): EDITOR insert WITHOUT id',
  'creates ONE new row: expenses_rows = before + 1, audit shows INSERT by EDITOR',
  patched, 'EDITOR', 'insert', { ...noId, description: 'DRYRUN editor new', amount: 1 });
runCase('CASE 3 (patched): ADMIN upsert with an existing id',
  'edits the row: expenses_md5 changes, audit shows UPDATE by ADMIN with changed_fields incl. amount/description',
  patched, 'ADMIN', 'insert', { ...base, id: existingId, description: 'DRYRUN admin edit', amount: money(Number(row.amount) + 1) });

emit('ROLLBACK;');
emit('\\echo');
emit('\\echo ##### AFTER ROLLBACK (must be identical to BEFORE)');
emit(FP('after rollback'));
console.log(out.join('\n'));
