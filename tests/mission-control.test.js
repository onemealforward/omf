import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compare, monitor} from '../scripts/mission-control.mjs';

const api = 'https://api.github.com';
const root = api + '/orgs/onemealforward/projectsV2/1';
const repo = api + '/repos/onemealforward/omf';
const ref = JSON.parse(readFileSync('scripts/mission-control.json'));
const now = Date.parse('2026-01-01T01:00:00Z');

function add(data, n, status = null, focus = null, type = 'Issue') {
  const value = raw => raw === null ? null : {name: {raw}};
  const issue = {number: n, node_id: 'node' + n, state: 'open', repository_url: repo};
  data.open.push(issue);
  const kind = type === 'Issue' ? 'issues' : 'pull';
  const card = {
    creator: {type: 'Bot', id: 113052574, login: 'github-project-automation[bot]'},
    id: n + 100, project_url: root, content_type: type, archived_at: null,
    created_at: '2026-01-01T00:59:00Z',
    content: {...issue, html_url: 'https://github.com/onemealforward/omf/' + kind + '/' + n},
    fields: [
      {id: 461245501, name: 'Status', data_type: 'single_select', value: value(status)},
      {id: 461246256, name: 'Focus', data_type: 'single_select', value: value(focus)}
    ]
  };
  data.cards.push(card);
  if (focus) data.focus.push(card);
  if (!status) data.intake.push(card);
  return card;
}
function fixture(reference = ref) {
  const data = {open: [], cards: [], focus: [], intake: [],
    project: {node_id: 'PVT_kwDOFdvGi84BwAAa', owner: {login: 'onemealforward'},
      public: true, number: 1, state: 'open'}};
  for (const [status, numbers] of Object.entries(reference.statuses)) {
    for (const n of numbers) add(data, n, status, reference.focus.includes(n) ? 'Now' : null);
  }
  return data;
}

function server(data, intercept = () => undefined) {
  return async (href, init) => {
    const url = new URL(href);
    const path = url.origin + url.pathname;
    const q = url.searchParams.get('q');
    const part = path === root ? 'project' : path === repo + '/issues' ? 'open' :
      q === 'repo:onemealforward/omf focus:Now' ? 'focus' :
      q === 'repo:onemealforward/omf is:open no:status' ? 'intake' : 'cards';
    return intercept(part, url, init) ?? Response.json(data[part]);
  };
}
async function run(fetcher, onPause = () => {}, readReference) {
  const log = [], waits = [];
  const code = await monitor(fetcher, async ms => { waits.push(ms); onPause(); }, line => log.push(line), readReference);
  return {code, waits, log: log.join('\n')};
}

test('only five anonymous public GETs, fixed owner and filters, no input mutations', async () => {
  const data = fixture(), original = structuredClone(data), calls = [];
  const result = await run(server(data, (part, url, init) => {calls.push({part, url, init});}));
  assert.equal(result.code, 0);
  assert.deepEqual(result.waits, []);
  assert.deepEqual(data, original);
  assert.deepEqual(calls.map(c => c.part), ['project', 'open', 'cards', 'focus', 'intake']);
  for (const {url, init, part} of calls) {
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(new Headers(init.headers).has('authorization'), false);
    assert.equal(url.origin + url.pathname, part === 'open' ? repo + '/issues' :
      part === 'project' ? root : root + '/items');
    if (part === 'open') assert.equal(url.searchParams.get('state'), 'open');
    if (['focus', 'intake', 'cards'].includes(part)) assert.equal(url.searchParams.get('fields'), '461245501,461246256');
  }
});

test('issue and draft PR arriving together stay outside Focus until triaged', () => {
  const data = fixture();
  add(data, 900);
  add(data, 901, null, null, 'PullRequest').content.draft = true;
  const report = compare(data);
  assert.equal(report.intake, 2);
  assert.equal(report.focus, 10);
  assert.deepEqual(report.problems, []);
});

test('recent pre-triage is inconclusive, older triage stays visible without repeated alarms', () => {
  const data = fixture();
  add(data, 900, 'Ready');
  assert.match(compare(data, ref, now).problems.join(), /Recent arrival/);
  const later = compare(data, ref, now + 3600000);
  assert.deepEqual(later.problems, []);
  assert.equal(later.unchecked, 1);
});

test('a manual addition, lookalike bot or missing creator never verifies automatic intake', () => {
  for (const creator of [
    null, {type: 'User', id: 113052574, login: 'github-project-automation[bot]'},
    {type: 'Bot', id: 1, login: 'github-project-automation[bot]'},
    {type: 'Bot', id: 113052574, login: 'someone-else[bot]'}
  ]) {
    const data = fixture();
    add(data, 900).creator = creator;
    assert.match(compare(data).problems.join(), /automation creator/);
  }
  const data = fixture();
  data.cards[0].creator = null; // Existing curated cards can have manual origins.
  assert.deepEqual(compare(data).problems, []);
});

test('detect a same-count swap in both API results and cards', () => {
  const data = fixture();
  const other = data.cards.find(c => !c.fields[1].value);
  const before = data.focus[0];
  [before.fields[1], other.fields[1]] = [other.fields[1], before.fields[1]];
  data.focus[0] = other;
  assert.deepEqual(compare(data).problems, [
    'Focus 10 configured vs active Focus missing #' + before.content.number,
    'Focus 10 configured vs active Focus unexpected #' + other.content.number
  ]);
});

test('reject invalid references, wrong identities and unreadable fields', () => {
  const data = fixture();
  assert.throws(() => compare(data, {...ref, focus: Array(10).fill(1)}));
  assert.throws(() => compare(data, {...ref, statuses: {...ref.statuses, Ready: [ref.statuses.Backlog[0]]}}));
  for (const change of [
    a => {a.cards[0].project_url = 'https://example.org';},
    a => {a.cards[0].content.html_url = 'https://example.org';},
    a => {a.cards[0].content_type = 'DraftIssue';},
    a => {a.cards[0].content = null;},
    a => {a.cards[0].fields.pop();},
    a => {a.cards[0].fields[0].value.name.raw = 'unexpected';},
    a => {a.open[0].repository_url = 'https://example.org';},
    a => a.open.push(a.open[0]),
    a => a.cards.push(a.cards[0]),
    a => a.intake.push({id: 1}, {id: 1})
  ]) {
    const copy = structuredClone(data);
    change(copy);
    assert.throws(() => compare(copy));
  }
});

test('missing, duplicate, archived, changed, wrong filter and wrong issue fail after retry', async () => {
  for (const [change, message] of [
    [d => d.cards.pop(), /Missing open card/],
    [d => d.cards.push({...d.cards[0], id: 9999}), /Duplicate card/],
    [d => {d.cards[0].archived_at = '2026-01-01T00:00:00Z';}, /Archived open/],
    [d => {d.cards[0].fields[0].value.name.raw = 'Done';}, /protected Status/],
    [d => {d.cards[0].content.node_id = 'other';}, /identity differs/],
    [d => d.focus.pop(), /Focus 10/],
    [d => {add(d, 900); d.intake.pop();}, /Intake membership/],
    [d => add(d, 900, null, 'Now'), /Untriaged/]
  ]) {
    const data = fixture();
    change(data);
    const result = await run(server(data));
    assert.equal(result.code, 1);
    assert.deepEqual(result.waits, [30000]);
    assert.match(result.log, message);
  }
});

// Keep these scenarios independent of future changes to the protected cards.
const focusNumbers = [1, 2, 3, 4, 5, 6, 7, 8, 12, 34];
const reference = {focus: focusNumbers, statuses: {Ready: focusNumbers}};
const readSynthetic = () => JSON.stringify(reference);

test('a 503 cannot confirm a Focus mismatch on retry', async () => {
  const data = fixture(reference);
  data.focus = data.focus.filter(c => c.content.number !== 34);
  let retry = false;
  const result = await run(server(data, () => retry ? undefined : new Response('', {status: 503})),
    () => { retry = true; }, readSynthetic);
  assert.equal(result.code, 2);
  assert.deepEqual(result.waits, [30000]);
  assert.match(result.log, /Unconfirmed: .*filtered Focus missing #34/);
  assert.doesNotMatch(result.log, /Confirmed:/);
});

test('recovered Focus cannot confirm a new Intake mismatch', async () => {
  const data = fixture(reference);
  add(data, 900);
  const focus = data.focus;
  data.focus = focus.filter(c => c.content.number !== 34);
  const result = await run(server(data), () => { data.focus = focus; data.intake = []; }, readSynthetic);
  assert.equal(result.code, 2);
  assert.deepEqual(result.waits, [30000]);
  assert.match(result.log, /Unconfirmed: .*filtered Intake missing #900/);
  assert.doesNotMatch(result.log, /Confirmed:|#34/);
});

test('only the same missing Focus number persists across complete reads', async () => {
  for (const persists of [false, true]) {
    const data = fixture(reference);
    const focus = data.focus;
    data.focus = focus.filter(c => c.content.number !== 12);
    const result = await run(server(data), () => {
      data.focus = focus.filter(c => c.content.number !== 34 && (!persists || c.content.number !== 12));
    }, readSynthetic);
    assert.equal(result.code, persists ? 1 : 2);
    assert.deepEqual(result.waits, [30000]);
    assert.match(result.log, /Unconfirmed: .*filtered Focus missing #34/);
    if (persists) assert.match(result.log, /Confirmed: .*filtered Focus missing #12/);
    else assert.doesNotMatch(result.log, /Confirmed:|#12/);
  }
});

test('a missing number moving from configured to filtered Focus is unconfirmed', async () => {
  const data = fixture(reference);
  const card = data.focus.find(c => c.content.number === 34);
  data.focus = data.focus.filter(c => c !== card);
  const field = card.fields[1];
  const value = field.value;
  field.value = null;
  const result = await run(server(data), () => { field.value = value; }, readSynthetic);
  assert.equal(result.code, 2);
  assert.match(result.log, /Unconfirmed: .*filtered Focus missing #34/);
});

test('unexpected results use stable numbers or explicitly identified card IDs', () => {
  const data = fixture(reference);
  data.intake.push({id: 9999}, ...data.focus);
  const {problems} = compare(data, reference);
  assert.ok(problems.includes('Intake membership expected vs filtered Intake unexpected #34'));
  assert.ok(problems.includes('Intake membership expected vs filtered Intake unexpected card ID 9999'));
  data.intake.reverse();
  assert.deepEqual(compare(data, reference).problems, problems);
});

test('an incomplete retry cannot confirm a missing Focus item', async () => {
  const data = fixture();
  data.focus.pop();
  let retry = false;
  const result = await run(server(data, part => retry && part === 'intake' ?
    new Response('', {status: 503}) : undefined), () => { retry = true; });
  assert.equal(result.code, 2);
  assert.deepEqual(result.waits, [30000]);
  assert.match(result.log, /Check incomplete.*503/);
  assert.doesNotMatch(result.log, /Confirmed:/);
});

test('missing, malformed or invalid reference stops before any public read', async () => {
  for (const read of [() => { throw new Error('PRIVATE'); }, () => '{PRIVATE', () => 'null',
    () => '{}', () => JSON.stringify({...ref, focus: '1234567890'})]) {
    let calls = 0;
    const result = await run(() => { calls++; }, undefined, read);
    assert.equal(result.code, 2);
    assert.match(result.log, /Configuration error.*mission-control.json/);
    assert.doesNotMatch(result.log, /PRIVATE/);
    assert.equal(calls, 0);
    assert.deepEqual(result.waits, []);
  }
});

test('delayed intake and transient API errors get a fresh comparison', async () => {
  const data = fixture();
  add(data, 900);
  const card = data.cards.pop();
  const result = await run(server(data), () => data.cards.push(card));
  assert.equal(result.code, 0);
  assert.equal(result.waits.length, 1);
  let first = true;
  const retry = await run(server(data, () => {
    if (first) { first = false; return new Response('', {status: 503}); }
  }));
  assert.equal(retry.code, 0);
  assert.equal(retry.waits.length, 1);
});

test('private or replaced project, malformed JSON, timeout, redirects and rate limits fail safely', async () => {
  const data = fixture();
  for (const fault of [
    () => Response.json({...data.project, public: false}),
    () => Response.json({...data.project, node_id: 'wrong'}),
    () => new Response('PRIVATE'),
    () => { throw new Error('PRIVATE'); },
    () => Response.redirect('https://example.org'),
    () => new Response('PRIVATE', {status: 404})
  ]) {
    const result = await run(fault);
    assert.equal(result.code, 2);
    assert.doesNotMatch(result.log, /PRIVATE/);
    assert.equal(result.waits.length, 1);
  }
  for (const status of [403, 429]) {
    const result = await run(() => new Response('', {status}));
    assert.equal(result.code, 2);
    assert.deepEqual(result.waits, []);
  }
});

test('follow both pagination conventions without losing scope or query filters', async () => {
  const data = fixture();
  const result = await run(server(data, (part, url) => {
    if (part === 'project' || part === 'intake') return;
    const key = part === 'open' ? 'page' : 'after';
    if (url.searchParams.has(key)) return Response.json(data[part].slice(1));
    url.searchParams.set(key, key === 'page' ? '2' : 'example');
    return Response.json(data[part].slice(0, 1), {headers: {link: '<' + url.href + '>; rel="next"'}});
  }));
  assert.equal(result.code, 0);
});

test('pagination cycles and off-site next links never produce a pass or external request', async () => {
  const data = fixture();
  for (const next of ['https://example.org/', root + '/items?after=again']) {
    const origins = new Set();
    const result = await run(server(data, (part, url) => {
      origins.add(url.origin);
      if (part === 'cards') return Response.json(data.cards, {headers: {link: '<' + next + '>; rel="next"'}});
    }));
    assert.equal(result.code, 2);
    assert.deepEqual([...origins], [api]);
  }
});

test('only scheduled and manual runs on the protected public main branch, with read access', () => {
  const yaml = readFileSync('.github/workflows/mission-control.yml', 'utf8');
  assert.match(yaml, /on:\n  schedule:\n    - cron: '8,23,38,53 \* \* \* \*'\n  workflow_dispatch:\n\npermissions:\n  contents: read\n\n/);
  for (const term of ['github.ref_protected', 'refs/heads/main', "visibility == 'public'",
    "github.repository == 'onemealforward/omf'", 'ubuntu-latest', 'persist-credentials: false',
    'package-manager-cache: false', 'node scripts/mission-control.mjs']) assert.ok(yaml.includes(term));
  assert.doesNotMatch(yaml, /pull_request|write|secrets|artifact|environment:|token:|push:/i);
});
