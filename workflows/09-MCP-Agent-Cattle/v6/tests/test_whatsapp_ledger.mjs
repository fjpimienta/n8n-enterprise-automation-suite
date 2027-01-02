#!/usr/bin/env node
/**
 * v6/WhatsApp Agent Catlte: each message is processed once and keeps the day WhatsApp gives it (migration 132).
 * Runs the real expressions and code of the workflow file with stand-in data. It does not call WhatsApp, n8n or a database.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const { nodes, connections } = JSON.parse(readFileSync(fileURLToPath(new URL('../v6_WhatsApp_Agent_Cattle.json', import.meta.url)), 'utf8'));
const node = (name) => nodes.find((n) => n.name === name);
const next = (name) => (connections[name].main ?? []).map((out) => (out ?? []).map((c) => c.node));
const refs = (data) => (name) => ({ first: () => data[name][0], item: data[name][0], all: () => data[name] });
/** Evaluates "={{ ... }}" and keeps the text around it, as n8n does. */
const run = (value, $json, data) => {
  const [, body] = value.match(/^=\{\{([\s\S]*)\}\}\s*$/);
  return new Function('$json', '$', `return (${body});`)($json, refs(data));
};
let passed = 0;
const check = (label, fn) => { fn(); passed++; console.log(`OK    ${label}`); };

const trigger = (message) => ({ json: { messages: [{ from: '0000000000', ...message }] } });

check('the ledger is the first step and nothing else leaves the trigger', () => {
  assert.deepEqual(next('WhatsApp Trigger'), [['Registrar Mensaje']]);
  assert.deepEqual(next('Registrar Mensaje'), [['Mensaje Nuevo']]);
  assert.deepEqual(next('Mensaje Nuevo'), [['Switch Type']]);
  assert.deepEqual(Object.keys(connections).filter((k) => next(k).flat().includes('Switch Type')), ['Mensaje Nuevo']);
  assert.deepEqual(node('Registrar Mensaje').credentials, node('Get User Role').credentials);
});

check('the ledger receives the id and the time as text, also when they are missing', () => {
  const params = node('Registrar Mensaje').parameters.options.queryReplacement;
  assert.deepEqual(run(params, trigger({ id: 'wamid.x,y', timestamp: '1798700000' }).json, {}), ['wamid.x,y', '1798700000']);
  assert.deepEqual(run(params, {}, {}), ['', '']);
});

check('a new message continues untouched and a repeated one ends', () => {
  const originals = [trigger({ id: 'a' }), trigger({ id: 'b' })];
  const answers = ['repeat', 'process'].map((action) => ({ json: { result: { action, note: '' } } }));
  const code = new Function('$', '$input', node('Mensaje Nuevo').parameters.jsCode);
  assert.deepEqual(code(refs({ 'WhatsApp Trigger': originals }), { all: () => answers }), [{ json: originals[1].json, pairedItem: { item: 1 } }]);
  assert.deepEqual(code(refs({ 'WhatsApp Trigger': originals }), { all: () => [{ json: {} }] }), []);
});

const [final, raw] = ['prompt_final', 'prompt_raw'].map((name) => node('Set Prompt Final').parameters.assignments.assignments.find((a) => a.name === name).value);
const prompt = (value, $json, note) => run(value, $json, {
  'Set Message': [{ json: { text: 'arete 1 2 3 4' } }], 'Registrar Mensaje': [{ json: { result: { action: 'process', note } } }],
});

check('both agents read the message with its date note, and without a note nothing changes', () => {
  assert.equal(prompt(final, {}, ''), 'arete 1234');
  assert.equal(prompt(raw, {}, ''), 'arete 1 2 3 4');
  assert.equal(prompt(final, {}, '[ESCRITO SIN CONEXIÓN el 2026-12-30]'), 'arete 1234\n\n[ESCRITO SIN CONEXIÓN el 2026-12-30]');
  assert.equal(prompt(raw, {}, '[ESCRITO SIN CONEXIÓN el 2026-12-30]'), 'arete 1 2 3 4\n\n[ESCRITO SIN CONEXIÓN el 2026-12-30]');
  assert.ok(node('AI Agent').parameters.text.includes('prompt_final') && node('AI Agent Palma').parameters.text.includes('prompt_raw'));
});

check('a question that waited for the company keeps its own date, not the one of the answer', () => {
  assert.equal(prompt(raw, { query_text: 'pesó 200', note: '[ESCRITO SIN CONEXIÓN el 2026-12-29]' }, '[ESCRITO SIN CONEXIÓN el 2026-12-30]'), 'pesó 200\n\n[ESCRITO SIN CONEXIÓN el 2026-12-29]');
  assert.equal(prompt(raw, { query_text: 'pesó 200', note: '' }, '[ESCRITO SIN CONEXIÓN el 2026-12-30]'), 'pesó 200');
  const save = node('Guardar Pregunta Pendiente').parameters;
  const values = run(save.options.queryReplacement, {}, {
    'Set Message': [{ json: { number: '5210000000000', text: 'pesó, 200' } }], 'WhatsApp Trigger': [trigger({ timestamp: '1798700000' })] });
  assert.deepEqual(values, ['0000000000', 'pesó, 200', '1798700000']);
  assert.match(save.query, /sent_at = EXCLUDED\.sent_at/);
  assert.match(node('Recuperar Pregunta Pendiente').parameters.query, /fn_whatsapp_date_note\(sent_at\) AS note/);
});

check('the note of the database opens with the words the MCP tools look for', () => {
  const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
  const marker = '[ESCRITO SIN CONEXIÓN';
  assert.equal(read('../v6_MCP_Server_Cattle.json').split(marker).length - 1, 2);
  assert.ok(read('../../../../hosting3m-workspace/projects/agro-erp/database/migrations/132_whatsapp_message_ledger.sql').includes(`format('${marker} el %s`));
});

console.log(`\n${passed} checks passed`);
