import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

// Exercise the workflow's only run block directly, with no network or real token.
const workflow = readFileSync('.github/workflows/commit-attribution.yml', 'utf8').replaceAll('\r\n', '\n');
const [settings, script, ...extraSteps] = workflow.split('        run: |\n');
const url = 'https://api.github.com/repos/example/project/pulls/71';
const user = { type: 'User', id: 42, login: 'contributor' };
const webFlow = { type: 'User', id: 19864447, login: 'web-flow' };
const dependabot = { type: 'Bot', id: 49699333, login: 'dependabot[bot]' };
const actions = { type: 'Bot', id: 41898282, login: 'github-actions[bot]' };
const sha = n => n.toString(16).padStart(40, '0');
const commit = (hash, ...parents) => ({
  sha: hash, parents: parents.map(sha => ({ sha })), author: user, committer: user
});
const chain = count => Array.from({ length: count }, (_, i) => commit(sha(i + 1), sha(i)));
const page = (data, next = false) => Response.json(data, {
  headers: next ? { Link: '<https://api.github.com/next>; rel="next"' } : {}
});

async function run(commits, { head = commits.at(-1)?.sha, before = {}, after = {}, pages,
  event = {}, merge } = {}) {
  const pr = {
    number: 71, state: 'open', base: { ref: 'main', sha: sha(0) },
    head: { sha: head }, commits: commits.length, ...before
  };
  const replies = [page(pr), ...(pages ?? [page(commits)]), page({ ...pr, ...after })];
  if (merge) replies.unshift(page(merge));
  const requests = [];
  const output = [];
  const process = {
    env: {
      GITHUB_REPOSITORY: 'example/project', GH_TOKEN: 'TOKEN_MARKER', PR_NUMBER: '71', PR_HEAD: head,
      GITHUB_REF: 'refs/pull/71/merge', GITHUB_SHA: sha(500), ...event
    },
    exitCode: 0
  };
  const log = (...args) => output.push(args.join(' '));
  await runInNewContext(script, {
    process, AbortSignal, console: { log, error: log },
    async fetch(endpoint, options) {
      requests.push(endpoint);
      if (endpoint.startsWith(url)) assert.equal(options.headers.Authorization, 'Bearer TOKEN_MARKER');
      else assert.equal(options.headers.Authorization, undefined);
      assert.equal(options.redirect, 'error');
      assert.equal(options.method ?? 'GET', 'GET');
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      return reply;
    }
  });
  const message = output.join('\n');
  assert.doesNotMatch(message, /TOKEN_MARKER|PRIVATE_MARKER|@/);
  return { code: process.exitCode, message, requests };
}

function inconclusive(result) {
  assert.equal(result.code, 2, result.message);
  assert.match(result.message, /Inconclusive/);
  assert.doesNotMatch(result.message, /Attribution failed|Both accounts linked/);
}

test('one unconditional read-only PR job runs the tested script on every update', () => {
  assert.deepEqual(extraSteps, []);
  assert.match(settings, /on:\n  pull_request:\n    branches: \[main\]\n    types: \[opened, reopened, synchronize, edited, ready_for_review\]\n/);
  assert.match(settings, /permissions:\n  pull-requests: read\n\njobs:/);
  assert.match(settings, /name: Commit attribution\n    runs-on:/);
  assert.match(settings, /GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.match(settings, /PR_NUMBER: \$\{\{ github\.event\.number \}\}/);
  assert.match(settings, /PR_HEAD: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(settings, /shell: node \{0\}\n$/);
  assert.doesNotMatch(settings, /uses:|: write|environment:|continue-on-error|pull_request_target|paths|strategy/);
  assert.doesNotMatch(settings, /^\s*['"]?if['"]?\s*:/m);
  assert.ok(script.split('\n').every(line => !line || line.startsWith('          ')));
  assert.doesNotMatch(script, /\$\{\{/);
});

test('reserve the literal check name across workflows', () => {
  const owners = [];
  for (const file of readdirSync('.github/workflows').filter(name => /\.ya?ml$/i.test(name))) {
    const yaml = readFileSync('.github/workflows/' + file, 'utf8');
    // A regression guard for literal collisions. Review computed names and workflow edits by hand.
    for (const line of yaml.split(/\r?\n/)) {
      if (/^\s+['"]?name['"]?\s*:\s*['"]?Commit attribution['"]?\s*(?:#.*)?$/i.test(line)) owners.push(file);
    }
  }
  assert.deepEqual(owners, ['commit-attribution.yml']);
});

test('Node cannot exit green before an outstanding API read settles', () => {
  const child = spawnSync(process.execPath, ['-e', 'global.fetch = () => new Promise(() => {});\n' + script], {
    env: { GITHUB_REPOSITORY: 'example/project', GH_TOKEN: 'fixture', PR_NUMBER: '71',
      PR_HEAD: sha(1), GITHUB_REF: 'refs/pull/71/merge', GITHUB_SHA: sha(500) },
    encoding: 'utf8', timeout: 5000
  });
  assert.equal(child.status, 2, child.stderr);
  assert.match(child.stdout, /Checking PR #71/);
});

test('linked humans and public forks use the base repository PR API', async () => {
  const [row] = chain(1);
  row.committer = { ...user, login: 'maintainer', id: 43 };
  for (const fork of [false, true]) {
    const result = await run([row], { before: { head: { sha: row.sha, repo: { fork, private: false } } } });
    assert.equal(result.code, 0, result.message);
    assert.ok(result.message.includes('Both accounts linked on every commit at ' + row.sha));
    assert.deepEqual(result.requests, [url, url + '/commits?per_page=100&page=1', url]);
  }
});

test('a fork without event fields must match the immutable test merge, never just the latest PR', async () => {
  const rows = chain(2);
  const event = { PR_NUMBER: '', PR_HEAD: '' };
  const before = { head: { sha: sha(2), repo: { fork: true } }, merge_commit_sha: sha(500) };
  const merge = commit(sha(500), sha(0), sha(2));
  const pass = await run(rows, { event, before, merge });
  assert.equal(pass.code, 0, pass.message);
  assert.deepEqual(pass.requests, [
    'https://api.github.com/repos/example/project/git/commits/' + sha(500),
    url, url + '/commits?per_page=100&page=1', url
  ]);
  for (const other of [commit(sha(501), sha(0), sha(2)), commit(sha(500), sha(0)),
    commit(sha(500), sha(0), sha(3)), commit(sha(500), sha(4), sha(2))]) {
    inconclusive(await run(rows, { event, before, merge: other }));
  }
  inconclusive(await run(rows, { event, before, merge, after: { head: { sha: sha(3) } } }));
  inconclusive(await run(rows, { event, before, merge, after: { merge_commit_sha: sha(501) } }));
  inconclusive(await run(rows, { event: { ...event, GITHUB_SHA: '' }, before, merge }));
  inconclusive(await run(rows, { event: { PR_HEAD: 'invalid' }, before, merge }));
  inconclusive(await run(rows, { event: { GITHUB_REF: 'refs/pull/72/merge' } }));
  rows[0].author = null;
  assert.equal((await run(rows, { event, before, merge })).code, 1);
});

test('GitHub web committer and recognized bots still need links on both sides', async () => {
  const [row] = chain(1);
  for (const pair of [{ committer: webFlow }, { author: dependabot, committer: webFlow },
    { author: actions, committer: actions }]) {
    assert.equal((await run([{ ...row, ...pair }])).code, 0);
  }
  inconclusive(await run([{ ...row, author: { ...dependabot, id: 123 } }]));
  inconclusive(await run([{ ...row, committer: { ...actions, login: 'other[bot]' } }]));
  assert.equal((await run([{ ...row, author: null, committer: webFlow }])).code, 1);
  const mixed = await run([{ ...row, author: { ...actions, id: 123 }, committer: null }]);
  inconclusive(mixed);
  assert.ok(mixed.message.includes(row.sha + ' missing committer'));
  assert.match(mixed.message, /author bot needs policy review/);
});

test('a plausible display name and co-author trailer cannot replace either missing link', async () => {
  for (const field of ['author', 'committer']) {
    const [row] = chain(1);
    row[field] = null;
    row.commit = {
      [field]: { name: 'Project Contributor', email: 'PRIVATE_MARKER' },
      message: 'Change\n\nCo-authored-by: PRIVATE_MARKER'
    };
    const result = await run([row]);
    assert.equal(result.code, 1);
    assert.match(result.message, /Attribution failed/);
    assert.deepEqual(result.message.split('\n').filter(line => line.includes('missing')),
      [`${row.sha} missing ${field} account link`]);
  }
});

test('sanitized #71 snapshot catches all three earlier commits including the merge', async () => {
  const first = '7dc3db6636d5eae8a797665ee8805976e0e9bca6';
  const other = '0dde4e9c2fe628fb00975dc4609f29286cbc8ecc';
  const second = '3dd8ee76f0d9c8cffbaec0ec6c5997dd86357ffb';
  const merge = '7f25df8976e47ec57b96cb52deb498a11818a9e4';
  const head = '7f196ee4b967102034c49aaaf46460ed7cde095f';
  const unlinked = row => ({ ...row, author: null, committer: null });
  const rows = [
    unlinked(commit(first, sha(0))), commit(other, sha(0)), unlinked(commit(second, other)),
    unlinked(commit(merge, second, first)), commit(head, merge)
  ];
  assert.equal((await run([rows.at(-1)])).code, 0); // A head-only check misses the gap.
  const result = await run(rows, { head });
  assert.equal(result.code, 1);
  assert.deepEqual(result.message.split('\n').filter(line => line.includes('missing')),
    [first, second, merge].flatMap(hash => [
      `${hash} missing author account link`, `${hash} missing committer account link`
    ]));
});

test('reads up to 250 distinct commits, catches a late failure and refuses overflow', async () => {
  const rows = chain(250);
  const pages = () => [page(rows.slice(0, 100), true), page(rows.slice(100, 200), true), page(rows.slice(200))];
  const pass = await run(rows, { pages: pages() });
  assert.equal(pass.code, 0, pass.message);
  assert.deepEqual(pass.requests, [url, ...[1, 2, 3].map(n => url + '/commits?per_page=100&page=' + n), url]);
  rows[200].committer = null;
  const fail = await run(rows, { pages: pages() });
  assert.equal(fail.code, 1);
  assert.ok(fail.message.includes(sha(201) + ' missing committer'));
  const over = await run(chain(251));
  inconclusive(over);
  assert.match(over.message, /250-commit/);
});

test('stale events, moving heads, changed base and changing counts are inconclusive', async () => {
  const rows = chain(2);
  rows[0].author = null;
  const changed = { head: { sha: sha(3) } };
  inconclusive(await run(rows, { head: '' }));
  inconclusive(await run(rows, { before: changed }));
  for (const after of [changed, { state: 'closed' }, { commits: 3 }, { base: { ref: 'main', sha: sha(4) } }]) {
    inconclusive(await run(rows, { after }));
  }
});

test('never succeeds on incomplete, duplicate, disconnected or malformed data', async () => {
  const [a, b] = chain(2);
  for (const data of [
    [], [b], [b, b], [a, b, b], [a, commit(sha(3))], [a, commit(b.sha, sha(0))],
    [null, b], [{ ...a, sha: 'bad' }, b], [a, { ...b, parents: null }],
    [{ ...a, author: undefined }, b], [{ ...a, committer: { login: 'PRIVATE_MARKER' } }, b],
    [{ ...a, author: { ...user, login: 'invalid login' } }, b],
    { message: 'PRIVATE_MARKER' }
  ]) {
    inconclusive(await run([a, b], { pages: [page(data)] }));
  }
  inconclusive(await run([a, b], { pages: [page([a, b], true)] }));
  inconclusive(await run(chain(101), { pages: [page(chain(100))] }));
  for (const commits of [0, '2', null]) inconclusive(await run([a, b], { before: { commits } }));
});

test('rejects circular ancestry, base commits and inconsistent pagination metadata', async () => {
  const [a, b] = chain(2);
  inconclusive(await run([commit(a.sha, b.sha), b]));
  inconclusive(await run([commit(sha(0)), a, b]));
  const linked = (data, link) => Response.json(data, { headers: { Link: link } });
  for (const link of ['<https://api.github.com/next>; rel=next', 'invalid']) {
    inconclusive(await run([a, b], { pages: [linked([a, b], link)] }));
  }
  const rows = chain(101);
  const result = await run(rows, { pages: [
    linked(rows.slice(0, 100), '<https://api.github.com/next>; rel=next'),
    linked(rows.slice(100), '<https://api.github.com/first>; rel="prev"')
  ] });
  assert.equal(result.code, 0, result.message);
});

test('failed later pages, partial HTTP, invalid JSON and network errors stay private', async () => {
  for (const [failure, reason] of [
    [new Response('PRIVATE_MARKER', { status: 403 }), /HTTP 403/],
    [new Response('PRIVATE_MARKER', { status: 502 }), /HTTP 502/],
    [Response.json([commit(sha(101), sha(100))], { status: 206 }), /HTTP 206/],
    [new Response('PRIVATE_MARKER'), /JSON/],
    [new Error('PRIVATE_MARKER'), /request failed/]
  ]) {
    const result = await run(chain(101), { pages: [page(chain(100), true), failure] });
    inconclusive(result);
    assert.match(result.message, reason);
  }
});
