import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { effectiveStatus, expiryTime } from '../site/filters.js';
const issueUrlPattern = /^https:\/\/github\.com\/onemealforward\/omf\/issues\/([1-9]\d*)$/;
const apiBase = 'https://api.github.com/repos/onemealforward/omf/issues/';
export function actionableProjectIssues(missions, now = new Date()) {
  return missions.filter(m => m.kind === 'project' && effectiveStatus(m, now) === 'verified');
}

// These are recruitment links in the homepage and beginner guide, not issue
// references in general documentation. Only board URLs reach the GitHub API.
export function checkRecruitmentLinks(sources, active) {
  const current = new Set(active.map(m => m.url));
  const failures = [];
  const link = /(?:\bhref\s*=\s*["']|\]\()https:\/\/github\.com\/onemealforward\/omf\/issues\/([1-9]\d*)(?=["')?#\s/]|$)/gi;
  for (const [path, text] of Object.entries(sources)) {
    const numbers = new Set(Array.from(text.matchAll(link), match => match[1]));
    for (const number of numbers) {
      if (!current.has(`https://github.com/onemealforward/omf/issues/${number}`)) {
        failures.push({ id: path, reason: `Direct link to #${number} has no current verified project listing` });
      }
    }
  }
  return failures;
}

export function expiryWarnings(active, now) {
  if (!active.length) return ['No current verified project tasks. Review the mission board.'];
  const cutoff = now.getTime() + 14 * 86400000;
  const groups = new Map();
  for (const task of active) {
    if (expiryTime(task) > cutoff) continue;
    const ids = groups.get(task.expiresAt) ?? [];
    ids.push(task.id);
    groups.set(task.expiresAt, ids);
  }
  return Array.from(groups, ([date, ids]) =>
    `Review before the end of ${date} UTC. Expiring tasks: ${ids.join(', ')}`);
}

export async function auditProjectIssues(missions, {
  fetchImpl = fetch, now = new Date(), token = process.env.GITHUB_TOKEN
} = {}) {
  const failures = [];
  for (const mission of actionableProjectIssues(missions, now)) {
    const match = typeof mission.url === 'string' && issueUrlPattern.exec(mission.url);
    if (!match || !Number.isSafeInteger(Number(match[1]))) {
      failures.push({ id: mission.id, reason: 'Not a canonical project issue URL' });
      continue;
    }
    const number = Number(match[1]);
    try {
      const headers = { Accept: 'application/vnd.github+json',
        'User-Agent': 'one-meal-forward-health-audit',
        'X-GitHub-Api-Version': '2022-11-28' };
      if (token) headers.Authorization = 'Bearer ' + token;
      const response = await fetchImpl(apiBase + number, {
        headers, redirect: 'manual', signal: AbortSignal.timeout(12000)
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        failures.push({ id: mission.id, reason: 'Issue #' + number + ' redirected from its canonical URL' });
        continue;
      }
      if (!response.ok) {
        failures.push({ id: mission.id, reason: 'GitHub API HTTP ' + response.status });
        continue;
      }
      const issue = await response.json();
      if (issue.number !== number || issue.pull_request || issue.state !== 'open') {
        failures.push({ id: mission.id, reason: 'Issue #' + number + ' is not an open issue' });
      } else if (issue.html_url !== mission.url) {
        failures.push({ id: mission.id, reason: 'Issue #' + number + ' does not match the canonical project issue URL' });
      } else if (typeof issue.locked !== 'boolean') {
        failures.push({ id: mission.id, reason: 'Issue #' + number + ' lock status could not be verified' });
      } else if (issue.locked) {
        failures.push({ id: mission.id, reason: 'Issue #' + number + ' is locked for comments' });
      }
    } catch (error) {
      failures.push({ id: mission.id, reason: 'Issue availability could not be checked (' + (error?.name || 'network error') + ')' });
    }
  }
  return failures;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const missions = JSON.parse(await readFile(new URL('../site/data/missions.json', import.meta.url), 'utf8'));
  const now = new Date();
  const checked = actionableProjectIssues(missions, now);
  const sources = {};
  for (const path of ['site/index.html', 'docs/first-contribution.md']) {
    sources[path] = await readFile(new URL('../' + path, import.meta.url), 'utf8');
  }
  for (const warning of expiryWarnings(checked, now)) {
    console.warn((process.env.GITHUB_ACTIONS ? '::warning::' : 'Warning: ') + warning);
  }
  const failures = checkRecruitmentLinks(sources, checked);
  failures.push(...await auditProjectIssues(missions, { now }));
  console.log('Checked ' + checked.length + ' currently advertised project tasks.');
  for (const failure of failures) console.error(failure.id + ': ' + failure.reason);
  if (failures.length) {
    console.error('Verify the issue and API status. Correct stale listings and direct links via a reviewed pull request. No files were changed.');
    process.exitCode = 1;
  }
}
