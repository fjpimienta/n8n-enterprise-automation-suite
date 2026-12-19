// Runs the Code nodes of the campaign workflow in a sandbox (no n8n, no network, nothing is posted).
// Usage (from the repository root): node workflows/04-omnichannel-social/campaigns/jornada-2026/tests/test_campaign.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const HERE = dirname(fileURLToPath(import.meta.url));
const CAMPAIGN_DIR = join(HERE, '..');
const BUILD = join(CAMPAIGN_DIR, 'build_import.py');
const SOURCE = join(HERE, 'fixtures', 'omnichannel-source.json');
const posts = JSON.parse(readFileSync(join(CAMPAIGN_DIR, 'posts.json'), 'utf8'));
let failures = 0;

function test(name, fn) {
  try { fn(); console.log(`PASS ${name}`); } catch (e) { failures++; console.log(`FAIL ${name}\n  ${e.message}`); }
}

function build(mode) {
  const out = mkdtempSync(join(tmpdir(), 'jornada-'));
  execFileSync('python3', ['-I', BUILD, '--mode', mode, '--source', SOURCE, '--out-dir', out], { stdio: 'pipe' });
  return JSON.parse(readFileSync(join(out, `jornada-campaign.${mode}.json`), 'utf8'));
}

const code = (wf, name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;

// Runs a Code node body with fake n8n globals. `nodes` maps node name -> array of json outputs.
function run(body, { nodes = {}, input = [], executionMode = 'production', now = '2026-12-18T14:30:00Z' } = {}) {
  const RealDate = Date;
  class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return new RealDate(now).getTime(); } }
  const ref = (name) => {
    if (!(name in nodes)) throw new Error(`Referenced node is unexecuted: ${name}`);
    const items = nodes[name].map((json) => ({ json }));
    return { first: () => items[0], all: () => items };
  };
  const ctx = { $: ref, $execution: { mode: executionMode }, $input: { all: () => input }, Date: FakeDate, Intl, JSON, String, Array, Boolean, Error, console: { log() {} } };
  return vm.runInNewContext(`(function(){${body}\n})()`, ctx);
}

const fixtureCfg = (wf) => run(code(wf, 'Config'))[0].json;

test('posts.json and template pass build_import --check', () => {
  execFileSync('python3', ['-I', BUILD, '--check'], { stdio: 'pipe' });
});

test('repository template carries no ids or credentials', () => {
  const raw = readFileSync(join(CAMPAIGN_DIR, 'jornada-campaign.json'), 'utf8');
  const source = readFileSync(SOURCE, 'utf8');
  for (const id of ['FIXTUREPAGE', 'FIXTUREORG', 'FIXTUREPERSON', 'FIXTURECRED']) assert.ok(source.includes(id) && !raw.includes(id));
  const wf = JSON.parse(raw);
  for (const n of wf.nodes) for (const c of Object.values(n.credentials || {})) assert.equal(c.id, 'REPLACE_ME');
  assert.equal(wf.settings.errorWorkflow, 'REPLACE_ME');
  assert.equal(wf.active, false);
});

test('template refuses to run before build_import fills it', () => {
  const wf = JSON.parse(readFileSync(join(CAMPAIGN_DIR, 'jornada-campaign.json'), 'utf8'));
  assert.throws(() => run(code(wf, 'Pick Post'), { nodes: { Config: [fixtureCfg(wf)] } }), /Campaign data missing/);
});

const dry = build('dry-run');
const live = build('live');

test('build copies ids, credentials and errorWorkflow from the source', () => {
  const cfg = fixtureCfg(live);
  assert.deepEqual([cfg.mode, cfg.facebook_page_id, cfg.linkedin_org_id, cfg.linkedin_person_id], ['live', 'FIXTUREPAGE', 'FIXTUREORG', 'FIXTUREPERSON']);
  assert.equal(fixtureCfg(dry).mode, 'dry-run');
  assert.equal(live.settings.errorWorkflow, 'FIXTUREERRORWF');
  assert.ok(!code(live, 'Config').includes("'REPLACE_ME'"));
  for (const n of live.nodes) for (const c of Object.values(n.credentials || {})) assert.match(c.id, /^FIXTURECRED/);
});

test('dry run returns all 8 posts, even from a manual run', () => {
  const out = run(code(dry, 'Pick Post'), { nodes: { Config: [fixtureCfg(dry)] }, executionMode: 'manual' });
  assert.equal(out.length, 8);
  assert.ok(out.every((i) => i.json.mode === 'dry-run'));
});

test('live run publishes only on a planned date (Mérida time)', () => {
  const cfg = fixtureCfg(live);
  for (const p of posts.posts) {
    const out = run(code(live, 'Pick Post'), { nodes: { Config: [cfg] }, now: `${p.date}T14:30:00Z` });
    assert.equal(out.length, 1, p.date);
    assert.equal(out[0].json.slot, p.slot);
  }
  assert.equal(run(code(live, 'Pick Post'), { nodes: { Config: [cfg] }, now: '2026-12-19T14:30:00Z' }).length, 0);
  // 2026-12-18 at 00:30 in Mérida is 06:30 UTC; 2026-12-18 at 23:30 Mérida is 05:30 UTC on the 19th.
  assert.equal(run(code(live, 'Pick Post'), { nodes: { Config: [cfg] }, now: '2026-12-18T05:30:00Z' }).length, 0);
  assert.equal(run(code(live, 'Pick Post'), { nodes: { Config: [cfg] }, now: '2026-12-19T05:30:00Z' }).length, 1);
});

test('live mode blocks manual runs', () => {
  assert.throws(() => run(code(live, 'Pick Post'), { nodes: { Config: [fixtureCfg(live)] }, executionMode: 'manual' }), /blocked in live mode/);
});

test('texts carry the UTM link per network, Facebook without hashtags', () => {
  const out = run(code(dry, 'Pick Post'), { nodes: { Config: [fixtureCfg(dry)] } });
  for (const { json: p } of out) {
    const src = posts.posts.find((x) => x.slot === p.slot);
    const page = `https://hosting3m.com${src.path || '/jornada'}`;
    const tag = `utm_content=post-${String(p.slot).padStart(2, '0')}${src.fragment ? `#${src.fragment}` : ''}`;
    assert.ok(p.fb_text.includes(`${page}?utm_source=facebook&utm_medium=social&utm_campaign=jornada&${tag}`));
    assert.ok(p.li_text.includes(`${page}?utm_source=linkedin&utm_medium=social&utm_campaign=jornada&${tag}`));
    // A #fragment inside the link is fine; hashtags are words after a space or line break.
    assert.ok(!/(^|\s)#\p{L}/u.test(p.fb_text) && p.li_text.endsWith(src.hashtags));
    assert.ok(!p.fb_text.includes('{LINK}') && !p.li_text.includes('{LINK}'));
    assert.match(p.image_url, /^https:\/\/hosting3m\.com\/images\/social\/jornada\/0\d-[a-z0-9-]+\.png$/);
  }
  const last = out[7].json;
  assert.deepEqual(JSON.parse(JSON.stringify([last.post_facebook, last.post_linkedin_org, last.post_linkedin_person])), [false, false, true]);
});

test('posts link to their own pages and sections, query before #fragment', () => {
  const out = run(code(dry, 'Pick Post'), { nodes: { Config: [fixtureCfg(dry)] } });
  const url = (slot) => out[slot - 1].json.fb_text.match(/https:\/\/hosting3m\.com\S*/)[0];
  assert.equal(url(1), 'https://hosting3m.com/jornada?utm_source=facebook&utm_medium=social&utm_campaign=jornada&utm_content=post-01');
  assert.match(url(2), /^https:\/\/hosting3m\.com\/registro-electronico-de-jornada-laboral-2027\?utm_source=facebook&/);
  assert.match(url(6), /^https:\/\/hosting3m\.com\/jornada\?utm_source=facebook&.*&utm_content=post-06#jornada-panel$/);
  assert.match(out[7].json.li_text, /https:\/\/hosting3m\.com\/\?utm_source=linkedin&utm_medium=social&utm_campaign=jornada&utm_content=post-08#diagnostico/);
});

test('build_import rejects a path or fragment the site does not have', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jornada-bad-'));
  for (const [key, value, msg] of [['path', '/no-existe', /not a page in the site sitemap/], ['fragment', 'no-existe', /not an element id/]]) {
    const copy = JSON.parse(JSON.stringify(posts));
    copy.posts[0][key] = value;
    const tmp = join(dir, `${key}.py`);
    // Run a copy of build_import.py that reads the broken posts file.
    const src = readFileSync(BUILD, 'utf8')
      .replace('HERE = Path(__file__).resolve().parent', `HERE = Path(${JSON.stringify(CAMPAIGN_DIR)})`)
      .replace('POSTS = HERE / "posts.json"', `POSTS = Path(${JSON.stringify(join(dir, `${key}.json`))})`);
    writeFileSync(tmp, src);
    writeFileSync(join(dir, `${key}.json`), JSON.stringify(copy));
    assert.throws(() => execFileSync('python3', ['-I', tmp, '--check'], { stdio: 'pipe' }), (e) => msg.test(String(e.stderr)));
  }
});

test('Check Results: all ok, skipped channels, and a failure that fails the run', () => {
  const body = code(live, 'Check Results');
  const pick = { slot: 1, date: '2026-12-18', topic: 't', post_facebook: true, post_linkedin_org: true, post_linkedin_person: false };
  const ok = run(body, { nodes: { 'Pick Post': [pick], 'Post Facebook Photo': [{ id: '1', post_id: '2' }], 'Post LinkedIn Company': [{ urn: 'x' }] } });
  assert.deepEqual(JSON.parse(JSON.stringify(ok[0].json.results)), { facebook_page: 'ok', linkedin_org: 'ok', linkedin_person: 'skipped' });
  assert.throws(() => run(body, { nodes: { 'Pick Post': [pick], 'Post Facebook Photo': [{ error: { message: 'Invalid OAuth access token' } }], 'Post LinkedIn Company': [{ urn: 'x' }] } }),
    /facebook_page: Invalid OAuth access token/);
  assert.throws(() => run(body, { nodes: { 'Pick Post': [pick], 'Post Facebook Photo': [{ id: '1' }] } }), /linkedin_org: node did not run/);
});

test('every branch reaches Merge, so Check Results always runs', () => {
  const c = live.connections;
  for (const [ifNode, postNode, idx] of [['Facebook?', 'Post Facebook Photo', 0], ['LinkedIn Company?', 'Post LinkedIn Company', 1], ['LinkedIn Personal?', 'Post LinkedIn Personal', 2]]) {
    assert.deepEqual(c[ifNode].main[1], [{ node: 'Merge', type: 'main', index: idx }]);
    assert.deepEqual(c[postNode].main[0], [{ node: 'Merge', type: 'main', index: idx }]);
  }
  assert.equal(live.settings.timezone, 'America/Mexico_City');
});

if (failures) { console.log(`${failures} test(s) failed`); process.exit(1); }
console.log('ALL TESTS PASSED');
