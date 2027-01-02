#!/usr/bin/env node
/**
 * v6/WhatsApp Agent Catlte: text given to the voice generator. Runs the real expression of "GenerateAudio"; it does not call OpenAI or n8n.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const { nodes, connections } = JSON.parse(readFileSync(fileURLToPath(new URL('../v6_WhatsApp_Agent_Cattle.json', import.meta.url)), 'utf8'));
const { input } = nodes.find((n) => n.name === 'GenerateAudio').parameters;
const [, body] = input.match(/^=\{\{([\s\S]*)\}\}$/);
assert.ok(!body.includes('}}'), 'n8n would end the expression early');
const spoken = (output) => new Function('$json', `return (${body});`)({ output });

const cases = [
  ['Actualmente tienes *6* vacas preñadas.', 'Actualmente tienes seis vacas preñadas.'],
  ['Son 16, 30 y 45 kg ⚖️.', 'Son dieciséis, treinta y cuarenta y cinco kg .'],
  ['Hay 0 enfermas, 11 vacías y 99 sanas', 'Hay cero enfermas, once vacías y noventa y nueve sanas'],
  ['*1* toro, 21 vacas y 131 animales', '1 toro, 21 vacas y 131 animales'],
  ['Arete 9900001 y lote 19-116, S/N-3-6C08', 'Arete 9900001 y lote 19-116, S/N-3-6C08'],
  ['El 2026-01-15 a las 10:45, $15 y $1,250.50', 'El 2026-01-15 a las 10:45, $15 y $1,250.50'],
  ['Pesa 12.5 kg, sube 15% del 3/4, folio 007 y 05', 'Pesa 12.5 kg, sube 15% del 3/4, folio 007 y 05'],
  ['Arete A12, 12B y 9 9 0 0', 'Arete A12, 12B y nueve nueve cero cero'],
  [undefined, ''],
];
for (const [text, want] of cases) {
  assert.equal(spoken(text), want);
  console.log(`OK    ${text}`);
}
const textNode = nodes.find((n) => n.name === 'SendText');
assert.equal(textNode.parameters.textBody, '={{ $json.output }}', 'written replies keep their format');
assert.ok(connections.GenerateAudio);
console.log(`\n${cases.length} cases passed`);
