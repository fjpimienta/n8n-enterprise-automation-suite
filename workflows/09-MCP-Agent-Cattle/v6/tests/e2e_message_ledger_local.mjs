#!/usr/bin/env node
/**
 * Message ledger of the web chat (migration 129) inside a real, THROWAWAY n8n and PostgreSQL. Never point it at the local or production instance.
 *
 *   node e2e_message_ledger_local.mjs build <out.json> <postgresCredentialId>   the repository workflow with both agents and "Validar Token" replaced by stubs
 *   node e2e_message_ledger_local.mjs run <webhookUrl>                          the cases (company 3; a@example.test is an active member of it)
 *
 * The stub agent evaluates the real "text" expression of the agent and answers "<run id>|<text>", so two equal answers mean one single run.
 * Not covered: the language model, its tools and the token service.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const [, , mode, target, credentialId] = process.argv;

if (mode === 'build') {
  const wf = JSON.parse(readFileSync(fileURLToPath(new URL('../v6_ai_chat_cattle.json', import.meta.url)), 'utf8'));
  const isAi = (n) => /langchain/.test(n.type) || /Tool$/.test(n.type);
  const agents = wf.nodes.filter((n) => n.type.endsWith('.agent')).map((n) => ({
    ...n, type: 'n8n-nodes-base.code', typeVersion: 2,
    parameters: { jsCode: `const text = ${n.parameters.text.replace(/^=\{\{/, '').replace(/\}\}$/, '').trim()};
if (text.includes('SLOW')) await new Promise((r) => setTimeout(r, 3000));
if (text.includes('FAIL')) throw new Error('stub failure');
return [{ json: { output: Math.random().toString(36).slice(2) + '|' + text } }];` },
  }));
  const token = wf.nodes.find((n) => n.name === 'Validar Token');
  Object.assign(token, { type: 'n8n-nodes-base.code', typeVersion: 2, parameters: { jsCode: "return [{ json: { data: { user: { user: $('Webhook').first().json.headers['x-test-user'] } } } }];" } });
  wf.nodes = [...wf.nodes.filter((n) => !isAi(n)), ...agents];
  const names = new Set(wf.nodes.map((n) => n.name));
  wf.connections = Object.fromEntries(Object.entries(wf.connections).filter(([k, v]) => names.has(k) && v.main));
  for (const n of wf.nodes) {
    if (n.credentials?.postgres) n.credentials = { postgres: { id: credentialId, name: 'throwaway' } };
    else delete n.credentials;
  }
  delete wf.settings.errorWorkflow; delete wf.tags; delete wf.versionId; delete wf.meta;
  writeFileSync(target, JSON.stringify(wf));
  console.log(`Wrote ${target}`);
} else if (mode === 'run') {
  const user = 'a@example.test';
  const send = async (body, { tenant = '3', as = user } = {}) => {
    const res = await fetch(target, { method: 'POST', headers: { 'content-type': 'application/json', 'x-tenant-id': tenant, 'x-test-user': as }, body: JSON.stringify({ sessionId: 's', ...body }) });
    return JSON.parse(await res.text());
  };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  let passed = 0;
  const check = async (label, fn) => { await fn(); passed++; console.log(`OK    ${label}`); };
  const text = (r) => r.output.split('|').slice(1).join('|');

  await check('without an id the chat works as before, and nothing is recognized', async () => {
    const [a, b] = [await send({ chatInput: 'hola' }), await send({ chatInput: 'hola' })];
    assert.deepEqual(Object.keys(a), ['output']);
    assert.equal(text(a), 'hola');
    assert.notEqual(a.output, b.output);
  });
  await check('text with commas, quotes, $1 and line breaks arrives whole; the repeat gets the same reply', async () => {
    const m = { chatInput: `La 12, la "15" y la '18'\n$1 pesan 300, 310`, messageId: randomUUID() };
    const first = await send(m); await pause(400);
    assert.equal(text(first), m.chatInput);
    assert.deepEqual(await send(m), { output: first.output, replayed: true });
  });
  await check('five copies at once run it one time', async () => {
    const m = { chatInput: 'SLOW 12', messageId: randomUUID() };
    const all = await Promise.all(Array.from({ length: 5 }, () => send(m)));
    assert.equal(all.filter((r) => !r.code).length, 1);
    assert.equal(all.filter((r) => r.code === 'MESSAGE_IN_PROGRESS').length, 4);
    await pause(400);
    assert.equal((await send(m)).output, all.find((r) => !r.code).output);
  });
  await check('a connection closed by the client: the repeat gets the reply of the first run', async () => {
    const m = { chatInput: 'SLOW cut', messageId: randomUUID() };
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 500);
    await assert.rejects(fetch(target, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-tenant-id': '3', 'x-test-user': user }, body: JSON.stringify(m) }));
    assert.equal((await send(m)).code, 'MESSAGE_IN_PROGRESS');
    await pause(3500);
    const r = await send(m);
    assert.equal(r.replayed, true); assert.equal(text(r), 'SLOW cut');
  });
  await check('a failed run answers the usual error and is never repeated', async () => {
    const m = { chatInput: 'FAIL', messageId: randomUUID() };
    assert.equal((await send(m)).code, 'CHAT_ERROR'); await pause(400);
    assert.equal((await send(m)).code, 'MESSAGE_UNCONFIRMED');
    assert.equal((await send({ chatInput: 'FAIL' })).code, 'CHAT_ERROR');
  });
  await check('a message of two days ago carries its day; one of now does not; a number and a text are both accepted', async () => {
    const age = 2 * 86400;
    const day = new Date(Date.now() - age * 1000).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    for (const capturedAgeSeconds of [age, String(age)]) {
      const r = text(await send({ chatInput: 'nació', messageId: randomUUID(), capturedAgeSeconds }));
      assert.ok(r.startsWith(`nació\n\n[ESCRITO SIN CONEXIÓN el ${day} `), r);
    }
    assert.equal(text(await send({ chatInput: 'nació', messageId: randomUUID(), capturedAgeSeconds: 0 })), 'nació');
  });
  await check('another company: same id is another message; a company without membership is refused as today', async () => {
    const m = { chatInput: 'x', messageId: randomUUID() };
    const a = await send(m); await pause(400);
    const b = await send(m, { tenant: '5' });
    assert.ok(!b.replayed && a.output !== b.output);
    assert.equal((await send(m, { tenant: '9' })).code, 'TENANT_FORBIDDEN');
    assert.equal((await send(m, { as: 'x@example.test' })).code, 'TENANT_FORBIDDEN');
  });
  await check('palm company: same rules', async () => {
    const m = { chatInput: 'riego', messageId: randomUUID(), capturedAgeSeconds: 2 * 86400 };
    const a = await send(m, { tenant: '7' }); await pause(400);
    assert.ok(text(a).includes('[ESCRITO SIN CONEXIÓN'));
    assert.equal((await send(m, { tenant: '7' })).output, a.output);
  });
  await check('a malformed id is refused and nothing runs', async () => {
    assert.equal((await send({ chatInput: 'x', messageId: 'abc' })).code, 'MESSAGE_INVALID');
    assert.equal((await send({ chatInput: 'x', messageId: { a: 1 } })).code, 'MESSAGE_INVALID');
  });
  console.log(`\n${passed} checks passed.`);
} else {
  console.error('Usage: build <out.json> <credentialId> | run <webhookUrl>');
  process.exit(1);
}
