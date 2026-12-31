// Offline test of the "Build Query" node of v6-crud.json for the palm-sale call_sp entries (migration 107):
//   sp_agri_void_sale and sp_agri_sales_balance.
// No dependencies, no database, no n8n: it runs the REAL jsCode of the node from the export with the two upstream nodes stubbed.
// The parameter order is pinned against the real signatures, parsed from migration 104 (not retyped here).
// Usage: node workflows/06-dynamic-crud-engine/v6/tests/test_agri_sale_sp.mjs
// Optional overrides (used by the mutation checks): V6_CRUD_JSON=<export>, SQL_104=<migration 104>, SQL_107=<migration 107>.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const here = import.meta.dirname;
const repoRoot = path.resolve(here, '../../../..');
const exportPath = process.env.V6_CRUD_JSON ?? path.resolve(here, '../v6-crud.json');
const migrations = path.join(repoRoot, 'hosting3m-workspace/projects/agro-erp/database/migrations');
const sql104 = fs.readFileSync(process.env.SQL_104 ?? path.join(migrations, '104_agri_sale_invoices.sql'), 'utf8');
const sql107 = fs.readFileSync(process.env.SQL_107 ?? path.join(migrations, '107_agri_sale_gateway_sp.sql'), 'utf8');

const wf = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
const code = wf.nodes.find((n) => n.name === 'Build Query').parameters.jsCode;

let pass = 0; let fail = 0;
const ok = (c, name, extra = '') => { if (c) { pass++; console.log('  PASS', name); } else { fail++; console.log('  FAIL', name, extra); } };

// The real node code with the two upstream nodes stubbed. Returns { out } or { threw }.
function run(table, body, headers, security = {}) {
  const nodes = {
    'Security Validation': { model_name: table, table_name: table, operation: 'call_sp', sp_requires_tenant: true, user_email: 'jwt-admin@example.invalid', user_role: 'ADMIN', allowed_fields: [], ...security },
    WebhookCRUD: { body, headers },
  };
  const $ = (name) => ({ first: () => ({ json: nodes[name] }) });
  const req = (m) => (m === 'crypto' ? crypto : (() => { throw new Error(`unexpected require ${m}`); })());
  try { return { out: new Function('$', 'require', code)($, req)[0].json }; } catch (e) { return { threw: e.message }; }
}

// Real signatures from migration 104 -------------------------------------------------------------------------------------------------
function signature(name) {
  const m = new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(([^)]*)\\)`).exec(sql104);
  if (!m) throw new Error(`signature of ${name} not found in migration 104`);
  return m[1].split(',').map((a) => a.trim().split(/\s+/)[0]).map((a) => a.replace(/^p_/, ''));
}
const PROCS = ['sp_agri_void_sale', 'sp_agri_sales_balance'];
const SIG = Object.fromEntries(PROCS.map((p) => [p, signature(p)]));

console.log('signatures parsed from migration 104');
ok(SIG.sp_agri_void_sale.join() === 'tenant_id,actor_email,sale_id,reason', 'void signature is (tenant_id, actor_email, sale_id, reason)', SIG.sp_agri_void_sale.join());
ok(SIG.sp_agri_sales_balance.join() === 'tenant_id,date_from,date_to,grain,plantation_id,lot_id,actor_email', 'balance signature is (tenant_id, date_from, date_to, grain, plantation_id, lot_id, actor_email)', SIG.sp_agri_sales_balance.join());

const HOSTILE = "11111111-1111-4111-8111-111111111111'); DROP TABLE agri_sale_invoices;--";
for (const proc of PROCS) {
  const sig = SIG[proc];
  const args = sig.slice(1); // everything after the tenant
  console.log(proc);
  // every client argument carries its own marker, so the position of each value identifies the argument
  const fields = Object.fromEntries(args.map((a) => [a, `MARK_${a}`]));
  const body = { operation: 'call_sp', tenant_id: 99, id_company: 99, p_tenant_id: 99, actor_email: 'attacker@example.invalid',
    fields: { ...fields, actor_email: 'attacker@example.invalid', tenant_id: 99, id_company: 99, p_tenant_id: 99, company: 7, extra: 'zzz-extra', status: 'OK' } };
  const r = run(proc, body, { 'x-tenant-id': '5' });
  ok(!r.threw && r.out, `${proc}: the node builds a statement`, r.threw);
  if (r.threw) continue;
  const { query, values } = r.out;
  const placeholders = Array.from({ length: sig.length }, (_, i) => `$${i + 1}`).join(', ');
  ok(query === `SELECT ${proc}(${placeholders}) AS resultado;`, `${proc}: SQL is SELECT ${proc}($1..$${sig.length}) AS resultado;`, query);
  ok(values.length === sig.length, `${proc}: ${sig.length} values (the tenant plus ${args.length} arguments)`, JSON.stringify(values));
  ok(values[0] === 5 && typeof values[0] === 'number', `${proc}: the tenant goes first, as a number, from the header`, JSON.stringify(values[0]));
  sig.forEach((arg, i) => {
    if (i === 0) return;
    if (arg === 'actor_email') ok(values[i] === 'jwt-admin@example.invalid', `${proc}: position ${i + 1} (${arg}) is the e-mail of the verified token`, JSON.stringify(values[i]));
    else ok(values[i] === `MARK_${arg}`, `${proc}: position ${i + 1} is ${arg} (signature order from migration 104)`, JSON.stringify(values[i]));
  });
  const all = JSON.stringify(values);
  ok(!all.includes('99') && !all.includes('attacker@example.invalid') && !all.includes('zzz-extra') && !all.includes('"OK"'),
    `${proc}: a client tenant, actor or extra keys never reach the statement`, all);

  // the tenant comes only from the header
  const other = run(proc, body, { 'x-tenant-id': '7' });
  ok(other.out?.values[0] === 7, `${proc}: a different header gives a different company`, JSON.stringify(other));
  const noHeader = run(proc, body, {});
  ok(noHeader.threw && /tenant_id requerido/.test(noHeader.threw), `${proc}: a missing tenant header makes the node fail`, JSON.stringify(noHeader));
  const emptyHeader = run(proc, body, { 'x-tenant-id': '' });
  ok(emptyHeader.threw && /tenant_id requerido/.test(emptyHeader.threw), `${proc}: an empty tenant header makes the node fail`, JSON.stringify(emptyHeader));

  // the actor comes only from the verified token
  const noEmail = run(proc, body, { 'x-tenant-id': '5' }, { user_email: null });
  ok(noEmail.threw && /email is required/.test(noEmail.threw), `${proc}: a missing token e-mail makes the node fail (the body e-mail is not used)`, JSON.stringify(noEmail));
  const emptyEmail = run(proc, body, { 'x-tenant-id': '5' }, { user_email: '' });
  ok(emptyEmail.threw && /email is required/.test(emptyEmail.threw), `${proc}: an empty token e-mail makes the node fail`, JSON.stringify(emptyEmail));
  const otherEmail = run(proc, body, { 'x-tenant-id': '5' }, { user_email: 'other-admin@example.invalid' });
  ok(otherEmail.out?.values[sig.indexOf('actor_email')] === 'other-admin@example.invalid', `${proc}: the actor follows the token`, JSON.stringify(otherEmail));

  // a hostile value stays a bound parameter: the statement text never contains it
  const hostile = Object.fromEntries(args.filter((a) => a !== 'actor_email').map((a) => [a, `${HOSTILE}-${a}`]));
  const h = run(proc, { operation: 'call_sp', fields: hostile }, { 'x-tenant-id': '5' });
  ok(h.out && h.out.query === `SELECT ${proc}(${placeholders}) AS resultado;`, `${proc}: a hostile value leaves the statement text unchanged`, JSON.stringify(h));
  ok(h.out && args.filter((a) => a !== 'actor_email').every((a) => h.out.values[sig.indexOf(a)] === `${HOSTILE}-${a}`), `${proc}: the hostile value is a bound parameter`, JSON.stringify(h.out?.values));
  ok(h.out && !/DROP|agri_sale_invoices/i.test(h.out.query), `${proc}: no part of the hostile text is in the query string`, h.out?.query);
  // an object value is sent as JSON text, never as SQL
  const obj = run(proc, { operation: 'call_sp', fields: { [args[0] === 'actor_email' ? args[1] : args[0]]: { a: "'); DROP TABLE x;--" } } }, { 'x-tenant-id': '5' });
  ok(obj.out && !/DROP/i.test(obj.out.query), `${proc}: an object value does not reach the query string`, JSON.stringify(obj));
}

console.log('models without an entry fail as before');
for (const t of ['sp_agri_void_sale_x', 'sp_does_not_exist', 'agri_sale_void', 'agri_sale_balance', 'sp_agri_sales_balances']) {
  const r = run(t, { operation: 'call_sp', fields: {} }, { 'x-tenant-id': '5' });
  ok(r.threw && r.threw.startsWith('No hay configuración de parámetros para el procedimiento'), `no entry for "${t}" fails`, JSON.stringify(r));
}

console.log('existing entries keep their behavior');
{
  const r = run('sp_agri_void_expense', { operation: 'call_sp', fields: { expense_id: 'E1', reason: 'R1', actor_email: 'attacker@example.invalid' } }, { 'x-tenant-id': '5' });
  ok(r.out && JSON.stringify(r.out.values) === JSON.stringify([5, 'E1', 'R1', 'jwt-admin@example.invalid']), 'sp_agri_void_expense still builds (tenant, expense_id, reason, token e-mail)', JSON.stringify(r));
  const b = run('sp_agri_expense_balance', { operation: 'call_sp', fields: { date_from: 'D1' } }, { 'x-tenant-id': '5' });
  ok(b.out && b.out.values.length === 8 && b.out.values[0] === 5 && b.out.values[1] === 'D1' && b.out.values[7] === 'jwt-admin@example.invalid', 'sp_agri_expense_balance still builds', JSON.stringify(b));
}

console.log('migration 107 model rows agree with the gateway entries');
{
  const rows = [...sql107.matchAll(/\('([a-z_]+)', '(sp_[a-z_]+)', '([a-z_]+)',\s*'(\[[^']*\])'/g)].map((m) => ({ model: m[1], table: m[2], pk: m[3], fields: JSON.parse(m[4]) }));
  ok(rows.length === 2, 'migration 107 registers two models', JSON.stringify(rows));
  for (const proc of PROCS) {
    const row = rows.find((r) => r.table === proc);
    const args = SIG[proc].slice(1);
    ok(!!row, `a model row serves ${proc}`);
    if (!row) continue;
    ok([...row.fields].sort().join() === [...args].sort().join(), `${row.model}: allowed_fields are the procedure arguments after the tenant`, `${row.fields} vs ${args}`);
    ok(row.fields.includes(row.pk), `${row.model}: the primary key is one of the arguments`);
  }
  ok(/allowed_roles_insert[\s\S]*'NONE', 'ADMIN', 'NONE', 'NONE'/.test(sql107) && !/'ADMIN,OWNER'/.test(sql107), 'migration 107 grants the call to ADMIN only');
}

console.log('change control: only the two new entries, the parent-scope block and the public-exception operation of the If node differ from the base');
{
  const entries = (src) => [...src.matchAll(/^ {12}'(sp_[a-z0-9_]+)': \{/gm)].map((m) => m[1]);
  let baseText = null; let baseRef = null;
  for (const ref of ['origin/develop', 'origin/main']) {
    try {
      const rel = path.relative(repoRoot, path.resolve(here, '../v6-crud.json'));
      const base = execFileSync('git', ['-C', repoRoot, 'merge-base', 'HEAD', ref], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      baseText = execFileSync('git', ['-C', repoRoot, 'show', `${base}:${rel}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
      baseRef = `${ref} @ ${base.slice(0, 7)}`; break;
    } catch { /* try the next reference */ }
  }
  if (!baseText) {
    console.log('  SKIP no git base reference available (origin/develop); the pinned checks above still ran');
  } else {
    const base = JSON.parse(baseText);
    // The only other change accepted: the operation condition of the `If` node (public `companys` exception) uses the
    // same effective operation as Security Validation. The condition is found by its id; its leftValue must be exactly
    // the old or the new expression in the base and exactly the new one here, and everything else must be identical.
    const OLD_IF_OPERATION = '={{ $json.operation }}';
    const NEW_IF_OPERATION = "={{ ['getall', 'list', 'select'].includes(String($('WebhookCRUD').first().json.body?.action || $('WebhookCRUD').first().json.body?.operation || '').toLowerCase()) ? 'getall' : '' }}";
    const IF_OPERATION_CONDITION_ID = '09616ea5-1d1c-4e89-a59b-5e711a3b20b8';
    const ifCondition = (w) => w.nodes.find((n) => n.name === 'If').parameters.conditions.conditions.filter((c) => c.id === IF_OPERATION_CONDITION_ID);
    ok(ifCondition(wf).length === 1 && ifCondition(wf)[0].leftValue === NEW_IF_OPERATION, 'If: the operation condition uses the same effective operation as Security Validation (action first, then operation; getall, list and select count as getall)');
    ok(ifCondition(base).length === 1 && [OLD_IF_OPERATION, NEW_IF_OPERATION].includes(ifCondition(base)[0].leftValue), `If: the base operation condition is the previous expression or the current one (${baseRef})`);
    ok(ifCondition(wf)[0].rightValue === 'getall', 'If: the operation condition still compares with getall');
    // The herd-status guard (Security Validation and Build Query) is pinned in herd_status_edits.json: each insertion must be
    // present exactly once here, and removing it must give back the base code.
    const herdEdits = JSON.parse(fs.readFileSync(path.join(here, 'herd_status_edits.json'), 'utf8'));
    const hasHerd = (node, src) => herdEdits[node].every((e) => src.split(e.after).length === 2);
    const undoHerd = (node, src) => (hasHerd(node, src) ? herdEdits[node].reduce((c, e) => c.split(e.after).join(e.before), src) : src);
    for (const node of Object.keys(herdEdits)) {
      ok(hasHerd(node, wf.nodes.find((n) => n.name === node).parameters.jsCode), `${node}: the herd-status guard is present exactly as pinned in herd_status_edits.json`);
    }
    // Same rule for the missing-column answer of #1054 (Schema Validate and Normalize Data), pinned in required_field_edits.json.
    const requiredEdits = JSON.parse(fs.readFileSync(path.join(here, 'required_field_edits.json'), 'utf8'));
    const hasRequired = (node, src) => requiredEdits[node].every((e) => src.split(e.after).length === 2);
    const undoRequired = (node, src) => (hasRequired(node, src) ? requiredEdits[node].reduce((c, e) => c.split(e.after).join(e.before), src) : src);
    for (const node of Object.keys(requiredEdits)) {
      ok(hasRequired(node, wf.nodes.find((n) => n.name === node).parameters.jsCode), `${node}: the change of #1054 is present exactly as pinned in required_field_edits.json`);
    }
    // The hotel models (Build Query, Security Validation and Normalize Data) are the newest change, so they are removed first.
    const hotelEdits = JSON.parse(fs.readFileSync(path.join(here, 'hotel_models_edits.json'), 'utf8'));
    const hasHotel = (node, src) => hotelEdits[node].every((e) => src.split(e.after).length === 2);
    const undoHotel = (node, src) => (hasHotel(node, src) ? [...hotelEdits[node]].reverse().reduce((c, e) => c.split(e.after).join(e.before), src) : src);
    for (const node of Object.keys(hotelEdits)) {
      ok(hasHotel(node, wf.nodes.find((n) => n.name === node).parameters.jsCode), `${node}: the hotel change is present exactly as pinned in hotel_models_edits.json`);
    }
    const strip = (w) => {
      const copy = JSON.parse(JSON.stringify({ ...w, nodes: w.nodes.filter((n) => n.name !== 'Build Query') }));
      const cond = copy.nodes.find((n) => n.name === 'If').parameters.conditions.conditions.find((c) => c.id === IF_OPERATION_CONDITION_ID);
      if (cond) cond.leftValue = '<IF_OPERATION>';
      const security = copy.nodes.find((n) => n.name === 'Security Validation');
      security.parameters.jsCode = undoHerd('Security Validation', undoHotel('Security Validation', security.parameters.jsCode));
      for (const name of Object.keys(requiredEdits)) {
        const node = copy.nodes.find((n) => n.name === name);
        node.parameters.jsCode = undoRequired(name, hotelEdits[name] ? undoHotel(name, node.parameters.jsCode) : node.parameters.jsCode);
      }
      return copy;
    };
    ok(JSON.stringify(strip(base)) === JSON.stringify(strip(wf)), `every other node, the connections and the workflow settings are identical to ${baseRef}`);
    const bn = base.nodes.find((n) => n.name === 'Build Query'); const cn = wf.nodes.find((n) => n.name === 'Build Query');
    const { jsCode: bj, ...bRest } = bn.parameters; const { jsCode: cj, ...cRest } = cn.parameters;
    ok(JSON.stringify({ ...bn, parameters: bRest }) === JSON.stringify({ ...cn, parameters: cRest }), 'Build Query: only jsCode differs (id, name, type, version, position, other parameters)');
    const added = entries(cj).filter((e) => !entries(bj).includes(e)).sort();
    const removed = entries(bj).filter((e) => !entries(cj).includes(e));
    ok(removed.length === 0, 'no existing spConfigByModel entry was removed', removed.join());
    const addedOther = added.filter((e) => !['sp_register_birth_panel', 'sp_offline_capture'].includes(e)); // migrations 128 and 130, pinned below
    ok(addedOther.length === 0 || addedOther.join() === 'sp_agri_sales_balance,sp_agri_void_sale', 'the only entries added are sp_agri_void_sale, sp_agri_sales_balance, sp_register_birth_panel and sp_offline_capture', added.join());
    // The parent-scope block (child models scoped through their parent tenant) is the only other accepted change of
    // Build Query. parent_scope_edits.json pins its exact insertions: every one must be present exactly once in this
    // export (the base may or may not contain them already), and removing them must give back the base code.
    const scopeEdits = JSON.parse(fs.readFileSync(path.join(here, 'parent_scope_edits.json'), 'utf8'));
    const hasScope = (s) => scopeEdits.every((e) => s.split(e.after).length === 2);
    const undoScope = (s) => (hasScope(s) ? scopeEdits.reduce((c, e) => c.split(e.after).join(e.before), s) : s);
    ok(hasScope(cj), 'Build Query: the parent-scope block is present exactly as pinned in parent_scope_edits.json');
    // Migration 128 adds one entry at the end of the map. Its exact text is pinned: removing it must give back the previous map ending.
    const BIRTH_ENTRY = `,
            // Panel birth (migration 128): role, dam, date and duplicate rules are enforced inside the SP. Parameters after the tenant, in signature order.
            'sp_register_birth_panel': {
                paramOrder: ['dam_id', 'calf_sex', 'birth_date', 'birth_weight_kg', 'notes', 'force', 'actor_email'],
                tenantPosition: 0,  // p_tenant_id(0), integer
                actorEmailField: 'actor_email'
            }`;
    ok(cj.split(BIRTH_ENTRY).length === 2, 'Build Query: the sp_register_birth_panel entry is present exactly as pinned');
    // Migration 130 adds the next one, pinned the same way.
    const CAPTURE_ENTRY = `,
            // Records captured without a connection (migration 130): one record per id, rules enforced inside the SP. Parameters after the tenant, in signature order.
            'sp_offline_capture': {
                paramOrder: ['capture_id', 'kind', 'payload', 'accept', 'actor_email'],
                tenantPosition: 0,  // p_tenant_id(0), integer
                actorEmailField: 'actor_email'
            }`;
    ok(cj.split(CAPTURE_ENTRY).length === 2, 'Build Query: the sp_offline_capture entry is present exactly as pinned');
    const undoBirth = (src) => src.split(CAPTURE_ENTRY).join('').split(BIRTH_ENTRY).join('');
    const cjBase = undoBirth(undoScope(undoHerd('Build Query', undoHotel('Build Query', cj)))); const bjBase = undoBirth(undoScope(undoHerd('Build Query', undoHotel('Build Query', bj))));
    const stripped = cjBase.replace(/ {12}\/\/ Palm sales \(migration 107\)[\s\S]*?(?= {12}\/\/ Panel livestock intake)/, '');
    ok(cjBase === bjBase || stripped === bjBase, 'Build Query: removing the accepted entries and the parent-scope block gives back the base code byte for byte');
  }
}

console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
