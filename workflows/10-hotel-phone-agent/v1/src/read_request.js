// Keeps the exact bytes Retell signed: verifying a re-serialized body would fail.
const item = $input.first();
const raw = item.binary?.data ? (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8') : '';
const match = /^v=(\d{1,15}),d=([0-9a-f]{64})$/i.exec(String(item.json.headers?.['x-retell-signature'] ?? ''));

return [{ json: {
  raw,
  signature: match ? match[2].toLowerCase() : null,
  signed_at: match ? Number(match[1]) : null,
  // Never empty: the Crypto node needs a value, and `signature` null is refused in the next Code node.
  signed_value: match ? raw + match[1] : 'unsigned',
} }];
