import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionableProjectIssues, auditProjectIssues, checkRecruitmentLinks, expiryWarnings } from '../scripts/audit-missions.mjs';
const now = new Date('2026-11-18T10:00:00Z');
const mission = { id: 'project-7', kind: 'project', status: 'verified', example: false,
  verifiedAt: '2026-11-01', expiresAt: '2026-12-01', url: 'https://github.com/onemealforward/omf/issues/7' };
test('only currently advertised project issues are checked', () => {
  const missions = [mission, { ...mission, id: 'expired', expiresAt: '2026-11-17' },
    { ...mission, id: 'pending', status: 'pending' }, { ...mission, id: 'partner', kind: 'organization' },
    { ...mission, id: 'example', example: true }];
  assert.deepEqual(actionableProjectIssues(missions, now), [mission]);
});
test('open GitHub issue passes the audit', async () => {
  let requests = 0;
  const result = await auditProjectIssues([mission], { now, token: '',
    fetchImpl: async (url, options) => {
      requests++;
      assert.equal(url, 'https://api.github.com/repos/onemealforward/omf/issues/7');
      assert.equal(options.headers.Authorization, undefined);
      return { ok: true, json: async () => ({ number: 7, state: 'open', locked: false, html_url: mission.url }) };
    }
  });
  assert.equal(requests, 1); assert.deepEqual(result, []);
});
test('closed issues, missing issues, and pull requests fail with specific reasons', async () => {
  const cases = [
    [{ number: 7, state: 'closed', html_url: mission.url }, 'Issue #7 is not an open issue'],
    [null, 'GitHub API HTTP 404'],
    [{ number: 7, state: 'open', html_url: mission.url, pull_request: {} }, 'Issue #7 is not an open issue'],
  ];
  for (const [issue, expectedReason] of cases) {
    const failures = await auditProjectIssues([mission], { now,
      fetchImpl: async () => issue === null
        ? { ok: false, status: 404 }
        : { ok: true, json: async () => issue }
    });
    assert.deepEqual(failures, [{ id: mission.id, reason: expectedReason }]);
  }
});

test('non-canonical task links fail before making an API request', async () => {
  let requests = 0;
  const item = { ...mission, url: 'https://example.com/issues/7' };
  const failures = await auditProjectIssues([item], { now,
    fetchImpl: async () => { requests++; throw new Error('must not request a non-canonical URL'); }
  });
  assert.deepEqual(failures, [{ id: mission.id, reason: 'Not a canonical project issue URL' }]);
  assert.equal(requests, 0);
});

test('authenticated requests use the GitHub token and an abort signal', async () => {
  const failures = await auditProjectIssues([mission], { now, token: 'test-token',
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://api.github.com/repos/onemealforward/omf/issues/7');
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      assert.ok(options.signal instanceof AbortSignal);
      return { ok: true, json: async () => ({ number: 7, state: 'open', locked: false, html_url: mission.url }) };
    }
  });
  assert.deepEqual(failures, []);
});
test('GitHub outages are visible failures rather than being treated as open issues', async () => {
  const failures = await auditProjectIssues([mission], { now,
    fetchImpl: async () => { throw Object.assign(new Error('offline'), { name: 'TypeError' }); } });
  assert.equal(failures.length, 1); assert.match(failures[0].reason, /could not be checked/);
});

test('advertised status follows the site through invalid windows and UTC expiry', () => {
  const ended = { ...mission, id: 'ends-today', expiresAt: '2026-11-18' };
  const futureReview = { ...mission, id: 'future-review', verifiedAt: '2026-11-19' };
  const notAdvertised = [
    { ...mission, id: 'malformed', expiresAt: 'not-a-date' },
    { ...mission, id: 'impossible', expiresAt: '2026-11-31' },
    { ...mission, id: 'missing-review', verifiedAt: undefined },
    { ...mission, id: 'too-long', expiresAt: '2027-01-31' },
    { ...mission, id: 'reversed', verifiedAt: '2026-11-19', expiresAt: '2026-11-18' },
  ];
  const records = [mission, ended, futureReview, ...notAdvertised];
  assert.deepEqual(actionableProjectIssues(records, new Date('2026-11-18T23:59:59.999Z')), [mission, ended]);
  assert.deepEqual(actionableProjectIssues(records, new Date('2026-11-19T00:00:00.000Z')), [mission, futureReview]);
  assert.deepEqual(actionableProjectIssues(records, new Date(NaN)), []);
});

test('an open issue at a different or missing canonical URL fails the audit', async () => {
  for (const html_url of ['https://github.com/another/repo/issues/7', undefined]) {
    const failures = await auditProjectIssues([mission], { now, token: '',
      fetchImpl: async () => ({ ok: true, json: async () => ({ number: 7, state: 'open', html_url }) })
    });
    assert.deepEqual(failures, [{ id: mission.id, reason: 'Issue #7 does not match the canonical project issue URL' }]);
  }
});

test('homepage and beginner guide cannot keep advertising removed or expired tasks', () => {
  const sources = {
    'site/index.html': `<a href="${mission.url}">Volunteer</a><a href='${mission.url}'>Again</a>`,
    'docs/first-contribution.md': `[Start](${mission.url}#issuecomment-1)`,
    other: 'https://github.com/onemealforward/omf/issues/9 [Browse](https://github.com/onemealforward/omf/issues?q=is:open)',
  };
  const active = actionableProjectIssues([mission], now);
  assert.deepEqual(checkRecruitmentLinks(sources, active), []);
  for (const tasks of [[], [{ ...mission, expiresAt: '2026-11-17' }],
    [{ ...mission, expiresAt: 'bad' }], [{ ...mission, status: 'pending' }]]) {
    const current = actionableProjectIssues(tasks, now);
    assert.deepEqual(checkRecruitmentLinks(sources, current), [
      { id: 'site/index.html', reason: 'Direct link to #7 has no current verified project listing' },
      { id: 'docs/first-contribution.md', reason: 'Direct link to #7 has no current verified project listing' },
    ]);
  }
});

test('warn 14 days before UTC cutoff, group simultaneous expiries and report an empty audit', () => {
  const tasks = [mission, { ...mission, id: 'project-8' }];
  assert.deepEqual(expiryWarnings(tasks, new Date('2026-11-17T23:59:59.999Z')), []);
  assert.deepEqual(expiryWarnings(tasks, new Date('2026-11-18T00:00:00Z')), [
    'Review before the end of 2026-12-01 UTC. Expiring tasks: project-7, project-8'
  ]);
  assert.match(expiryWarnings([], now)[0], /No current verified project tasks/);
});

test('retiring a project task also requires updating direct recruitment links', async () => {
  const missions = JSON.parse(await readFile('site/data/missions.json', 'utf8'));
  // CI checks the proposed file set. The scheduled audit also checks time and GitHub state.
  const listed = missions.filter(m => m.kind === 'project' && m.status === 'verified' && !m.example);
  const sources = {};
  for (const path of ['site/index.html', 'docs/first-contribution.md']) {
    sources[path] = await readFile(path, 'utf8');
  }
  assert.deepEqual(checkRecruitmentLinks(sources, listed), []);
});

test('an open but locked task cannot accept volunteer comments', async () => {
  const failures = await auditProjectIssues([mission], { now, token: '',
    fetchImpl: async () => ({ ok: true, json: async () => ({
      number: 7, state: 'open', locked: true, html_url: mission.url
    }) })
  });
  assert.deepEqual(failures, [{ id: mission.id, reason: 'Issue #7 is locked for comments' }]);
});

test('missing or malformed lock status cannot confirm comment availability', async () => {
  for (const fields of [{}, { locked: null }, { locked: 'false' }, { locked: 0 }]) {
    const failures = await auditProjectIssues([mission], { now, token: '',
      fetchImpl: async () => ({ ok: true, json: async () => ({
        number: 7, state: 'open', html_url: mission.url, ...fields
      }) })
    });
    assert.deepEqual(failures, [{ id: mission.id, reason: 'Issue #7 lock status could not be verified' }]);
  }
});

test('transferred issues are reported without following the redirect', async () => {
  let redirect;
  const failures = await auditProjectIssues([mission], { now, token: '',
    fetchImpl: async (_, options) => {
      redirect = options.redirect;
      return { ok: false, status: 301 };
    }
  });
  assert.equal(redirect, 'manual');
  assert.deepEqual(failures, [{ id: mission.id, reason: 'Issue #7 redirected from its canonical URL' }]);
});

test('unsafe issue numbers cannot round to a different API endpoint', async () => {
  const item = { ...mission, url: mission.url.replace('/7', '/9007199254740993') };
  let requests = 0;
  const failures = await auditProjectIssues([item], { now, token: '',
    fetchImpl: async () => { requests++; throw new Error('unexpected request'); }
  });
  assert.equal(requests, 0);
  assert.deepEqual(failures, [{ id: mission.id, reason: 'Not a canonical project issue URL' }]);
});

test('timeouts and API outages do not report a closed task', async () => {
  for (const [fetchImpl, reason] of [
    [async () => { throw new DOMException('Timed out', 'TimeoutError'); },
      'Issue availability could not be checked (TimeoutError)'],
    [async () => ({ ok: false, status: 503 }), 'GitHub API HTTP 503'],
  ]) {
    assert.deepEqual(await auditProjectIssues([mission], { now, token: '', fetchImpl }),
      [{ id: mission.id, reason }]);
  }
});

test('closed tasks #22 and #24 stay out of the board and beginner links', async () => {
  for (const path of ['site/data/missions.json', 'site/index.html', 'docs/first-contribution.md']) {
    assert.doesNotMatch(await readFile(path, 'utf8'), /\/issues\/(?:22|24)\b/, path);
  }
});
