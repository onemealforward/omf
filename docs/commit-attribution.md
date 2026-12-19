# Commit attribution for pull requests to main

**Commit attribution is advisory.** A failed or inconclusive result flags an issue for reviewers
and does not block merging. The required `test` check, Code Owner approval and all other
review requirements still apply.

The [workflow](../.github/workflows/commit-attribution.yml)
checks the top-level `author` and `committer` accounts on every [PR commit](https://docs.github.com/en/rest/pulls/pulls#list-commits-on-a-pull-request),
including merges. Forks follow the same rule. No organization membership or email domain is required.
Linked users include GitHub's web committer (`web-flow`). The proposed bot list matches both account ID
and login for Dependabot and GitHub Actions. Review additions separately.

A link cannot prove who wrote, signed or pushed the change. Review the work independently.
Keep truthful, consented `Co-authored-by` credit through squash. A display name or trailer cannot
establish a link.

## When the job fails

- **Attribution failed** (exit 1) means GitHub returned a null account. Use the reported SHA and field.
  Ask the contributor to [check account settings privately](https://docs.github.com/en/pull-requests/how-tos/commit-changes/troubleshooting-commits)
  and rerun after linking an address they control. They can use their GitHub noreply address for future commits.
  If earlier commits still fail, discuss possible corrections with the contributors and preserve authorship.
  A linked final commit alone cannot repair earlier gaps. Never request addresses in public.
- **Inconclusive** (exit 2) means the check could not establish a complete, stable result. Wait for the latest
  head's run if the PR changed. Check permissions, rate limits or API availability and retry transient failures.
  Investigate malformed data or unknown bots and address any missing links also reported.
  For PRs above the API limit of 250 commits, splitting the work into smaller PRs is an option
  if contributors want a complete automated check.

## If enforcement is proposed

GitHub runs [`pull_request`](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)
from the test merge, so a PR can change this workflow or introduce a job with the same name.
The job reads metadata only. It checks the event head against the open PR before and after pagination.
If the event omits the head, it uses the PR merge ref and reads the exact test merge's parents from
the public Git API without a token. Both parents and the merge SHA must match the PR on both reads.
An unavailable or rate-limited lookup remains inconclusive. GitHub reports the job automatically.
A successful `pull_request_target` run alone does not establish a check on the PR head.

1. Follow [governance](../GOVERNANCE.md) and record [both Co-Owners' agreement](governance/FOUNDING_PARTNERSHIP.md).
   Require independent, qualified non-author human review of the final diff, especially workflow changes,
   skipped steps, computed job names and permissions. The PR can edit the tests too. Verify eligible
   Code Owner coverage. Review fork edits before approving runs.
2. On same-repository and public fork PRs, verify pass and failure cases and push a new revision.
   Compare the current PR head with the run and `GET /repos/{owner}/{repo}/commits/{head}/check-runs`.
   Confirm the job ran in this workflow and its `head_sha`, app, conclusion and PR checks agree.
   A missing or skipped job supplies no attribution evidence. Verify a stale run cannot satisfy the
   [current check](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).
3. Enforcement requires a separate decision after verification. If both Co-Owners approve,
   add **Commit attribution** (source **GitHub Actions**, app ID `15368`) to the existing main
   ruleset under **Require status checks to pass**. Keep strict up-to-date checks,
   `test`, Code Owner and all other review rules. App selection alone cannot identify the workflow file.
   To roll back with approval, remove only this new requirement first, then revert the patch by reviewed PR.
