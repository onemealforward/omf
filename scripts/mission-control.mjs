// Read public REST data only. Never log response text, titles, profile data or arbitrary errors.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';

const repo = 'onemealforward/omf';
const api = 'https://api.github.com';
const project = api + '/orgs/onemealforward/projectsV2/1';
const issues = api + '/repos/' + repo + '/issues';
const fields = {Status: 461245501, Focus: 461246256};
const statuses = ['Backlog', 'Ready', 'In Progress', 'In Review', 'Blocked', 'Done'];
const reference = JSON.parse(readFileSync(new URL('./mission-control.json', import.meta.url)));

class Incomplete extends Error {}
function requireData(condition, reason) {
  if (!condition) throw new Incomplete(reason);
}
const validNumber = n => Number.isSafeInteger(n) && n > 0;

function expected(ref) {
  const pinned = new Map();
  for (const [status, numbers] of Object.entries(ref.statuses)) {
    requireData(statuses.includes(status) && Array.isArray(numbers), 'Invalid status reference');
    for (const n of numbers) {
      requireData(validNumber(n) && !pinned.has(n), 'Invalid or repeated reference number');
      pinned.set(n, status);
    }
  }
  requireData(ref.focus.length === 10 && new Set(ref.focus).size === 10 &&
    ref.focus.every(n => pinned.has(n)), 'Invalid Focus 10 reference');
  return pinned;
}

async function request(url, fetcher) {
  const response = await fetcher(url, {
    method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15000),
    headers: {Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10',
      'User-Agent': 'omf-public-mission-control'}
  });
  if (response.status === 429 || response.status === 403) {
    throw new Incomplete('Public API rate limit or access denied', {cause: 'limited'});
  }
  requireData(response.status === 200, 'Public API request failed (HTTP ' + response.status + ')');
  return {data: await response.json(), link: response.headers.get('link') || ''};
}

async function list(endpoint, params, fetcher) {
  const url = new URL(endpoint);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set('per_page', '100');
  const rows = [];
  // Rebuild from the fixed endpoint. Never follow an arbitrary Link header.
  const key = endpoint === issues ? 'page' : 'after';
  const seen = new Set();
  for (let page = 1; page <= 10; page++) {
    const {data, link} = await request(url.href, fetcher);
    requireData(Array.isArray(data), 'Invalid list response');
    rows.push(...data);
    if (!/rel\s*=\s*"?next\b/i.test(link)) return rows;
    const next = link.match(/<([^>]+)>;\s*rel="next"/);
    requireData(next && data.length, 'Invalid pagination');
    const target = new URL(next[1]);
    const cursor = target.searchParams.get(key);
    requireData(target.origin + target.pathname === endpoint && cursor && !seen.has(cursor) &&
      (key !== 'page' || cursor === String(page + 1)), 'Unexpected pagination');
    seen.add(cursor);
    url.searchParams.set(key, cursor);
  }
  throw new Incomplete('Pagination limit reached');
}

function selection(card, name) {
  const matches = card.fields.filter(field => field.id === fields[name]);
  const field = matches[0];
  requireData(matches.length === 1 && field.name === name && field.data_type === 'single_select',
    'Missing or changed project field');
  if (field.value === null) return null;
  const value = field.value?.name?.raw;
  requireData(name === 'Focus' ? value === 'Now' : statuses.includes(value), 'Unexpected field value');
  return value;
}

function numbers(items, key) {
  const ids = items.map(key);
  requireData(ids.every(validNumber) && new Set(ids).size === ids.length, 'Duplicate or malformed result');
  return ids.sort((a, b) => a - b);
}

export function compare({open, cards, focus, intake}, ref = reference, now = Date.now()) {
  const pinned = expected(ref);
  const source = new Map();
  for (const issue of open) {
    requireData(validNumber(issue.number) && issue.state === 'open' && issue.node_id &&
      issue.repository_url === api + '/repos/' + repo && !source.has(issue.number),
      'Unexpected repository item or duplicate');
    source.set(issue.number, issue.node_id);
  }
  numbers(cards, c => c.id);
  const active = new Map();
  const problems = [];
  const unchecked = [];
  const seen = new Set();
  for (const card of cards) {
    const c = card.content;
    const path = card.content_type === 'Issue' ? 'issues' : 'pull';
    requireData(['Issue', 'PullRequest'].includes(card.content_type) && card.project_url === project &&
      validNumber(card.id) && validNumber(c?.number) && c.node_id &&
      c.html_url === 'https://github.com/' + repo + '/' + path + '/' + c.number &&
      ['open', 'closed'].includes(c.state), 'Unrecognized item or project scope');
    const n = c.number;
    if (seen.has(n)) problems.push('Duplicate card #' + n);
    seen.add(n);
    if (card.archived_at !== null) {
      requireData(Number.isFinite(Date.parse(card.archived_at)), 'Invalid archive data');
      if (c.state === 'open') problems.push('Archived open card #' + n);
      continue;
    }
    const status = selection(card, 'Status');
    const focused = selection(card, 'Focus') === 'Now';
    active.set(n, {id: card.id, status, focused, open: c.state === 'open'});
    if (c.state === 'open' ? source.get(n) !== c.node_id : source.has(n)) {
      problems.push('Repository state or identity differs #' + n);
    }
    if (c.state !== 'open') continue;
    if (status === 'Done') problems.push('Open work marked Done #' + n);
    if (!pinned.has(n)) {
      // Public item creator identifies the adding account even when timeline metadata is ambiguous.
      const bot = card.creator;
      if (bot?.type !== 'Bot' || bot.id !== 113052574 || bot.login !== 'github-project-automation[bot]') {
        problems.push('Could not confirm GitHub project automation creator #' + n);
      }
    }
    if (!pinned.has(n) && status) {
      // Fast manual triage and an incorrect default can look identical between polls.
      const created = Date.parse(card.created_at);
      requireData(Number.isFinite(created), 'Missing project arrival time');
      if (now - created < 60 * 60 * 1000) problems.push('Recent arrival already has Status. Check #' + n);
      unchecked.push(n);
    }
  }
  for (const n of source.keys()) {
    if (!active.has(n)) problems.push('Missing open card #' + n);
  }
  for (const [n, status] of pinned) {
    if (active.get(n)?.status !== status) problems.push('Check protected Status #' + n);
  }
  const rows = [...active.values()];
  const actualFocus = numbers(rows.filter(c => c.focused), c => c.id);
  const intended = ref.focus.map(n => active.get(n)?.id).sort((a, b) => a - b);
  const filteredFocus = numbers(focus, c => c.id);
  if (actualFocus.join() !== intended.join() || actualFocus.join() !== filteredFocus.join()) {
    problems.push('Focus 10 membership differs');
  }
  const blank = numbers(rows.filter(c => c.open && !c.status), c => c.id);
  if (blank.join() !== numbers(intake, c => c.id).join()) problems.push('Intake membership differs');
  if (rows.some(c => c.focused && (!c.status || !c.open))) problems.push('Untriaged or closed item in Focus');
  return {open: source.size, protected: pinned.size, focus: actualFocus.length, intake: blank.length,
    unchecked: unchecked.length, problems};
}

async function inspect(fetcher) {
  const {data} = await request(project, fetcher);
  requireData(data.node_id === 'PVT_kwDOFdvGi84BwAAa' && data.owner.login === 'onemealforward' &&
    data.public === true && data.number === 1 && data.state === 'open', 'Check project identity or visibility');
  const items = q => list(project + '/items', {fields: Object.values(fields).join(','), ...q}, fetcher);
  const open = await list(issues, {state: 'open'}, fetcher);
  const cards = await items();
  const focus = await items({q: 'repo:' + repo + ' focus:Now'});
  const intake = await items({q: 'repo:' + repo + ' is:open no:status'});
  return compare({open, cards, focus, intake});
}

export async function monitor(fetcher = fetch, pause = sleep, log = console.log) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await inspect(fetcher);
      if (!attempt && result.problems.length) {
        log('Rechecking after a possible project update.');
      } else {
        log('Open: ' + result.open + ' | Protected statuses: ' + result.protected +
          ' | Focus: ' + result.focus + ' | Intake: ' + result.intake);
        if (result.unchecked) log('Triaged outside status reference: ' + result.unchecked + '. Prior Intake unverified.');
        for (const problem of result.problems) log(problem);
        return result.problems.length ? 1 : 0;
      }
    } catch (error) {
      if (attempt || error?.cause === 'limited') {
        log('Check incomplete. ' + (error instanceof Incomplete ? error.message : 'Check network and API response.'));
        return 2;
      }
      log('Retrying incomplete public read.');
    }
    await pause(30000);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await monitor();
}
