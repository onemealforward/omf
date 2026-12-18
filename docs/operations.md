# Operating OneMealForward

## Hosting

GitHub Pages serves the `dist` artifact. The `Quality and Pages` workflow tests and builds on pushes to main and pull requests. Only the main-branch push/manual run can upload and deploy; PR code has read-only permissions, no secrets, no persisted checkout credentials, and no deployment job. Do not use `pull_request_target` to execute contributor code. Workflow pins are full upstream commit SHAs. No custom domain, account signup, backend, paid runners, or cloud services are needed.

Use the repository's Actions page to inspect the `test` job and deployment. A successful main run publishes to https://gsel001.github.io/one-meal-forward/. Recover a failed deployment by fixing the cause through a reviewed PR and rerunning the workflow; never skip tests to publish. To roll back, propose a new revert commit through review; do not rewrite published history.

## Public Mission Control monitor

The **Mission Control health** workflow compares the public [work board](https://github.com/orgs/onemealforward/projects/1) with open issues and PRs. Run `node scripts/mission-control.mjs` from the repository root with Node 22. It needs no installation beyond Node and no login. Run the offline cases with `node --test tests/mission-control.test.js`.

- Every open issue and PR, including drafts, should have one active project card. Closed items can stay for history.
- The [Intake](https://github.com/orgs/onemealforward/projects/1/views/15) query should match open cards without Status. An empty Intake can be healthy. The [Focus 10](https://github.com/orgs/onemealforward/projects/1/views/2) query and individual flags should match the same ten numbers.
- [The reviewed reference](../scripts/mission-control.json) protects selected Status values and Focus membership. Intentional edits can trigger alerts. Check the live change with maintainers and update the reference through review when the new values are agreed. Add newly curated numbers to protect them. Never blindly regenerate the reference from a failing check.
- Archiving a protected card leaves its Status check in force. To retire it, confirm with maintainers that the issue or PR is closed and the archive intentional. In a reviewed PR, explain the retirement and remove its number from the appropriate `statuses` list in `scripts/mission-control.json`. If it was in `focus`, replace it with an agreed active, protected number so ten distinct entries remain. Run the offline tests and review the reference diff. Open work still needs an active card.
- A card outside the reference that already has Status within an hour of being added needs a human check. Someone may have triaged it between polls. Older untracked statuses are counted separately. For open cards outside the reference, the check requires GitHub’s project automation bot as the card creator (account type, numeric ID and login). A manual recovery needs review. The creator identifies the adding account. It cannot prove which rule fired, the original field values or every intervening change. The monitor repeats the public filter expressions independently. Check saved view settings and the auto-add rule separately.

### Running and troubleshooting

After merge, open Actions, select **Mission Control health**, and run it on protected main. Check that the job ran and compare the counts with GitHub. Verify the next scheduled run and the scheduled actor’s [failure notifications](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs). No notifications are sent by the script itself. A skipped or missing run gives no assurance.

The schedule targets minutes 08, 23, 38 and 53 of each hour UTC. [GitHub may delay or drop runs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) and disables public schedules after 60 days of repository inactivity. Only standard [public runners](https://docs.github.com/en/actions/how-tos/write-workflows/choose-where-workflows-run/choose-the-runner-for-a-job) are used. Disable this workflow before changing repository visibility.

A mismatch or an incomplete public read gets one retry after 30 seconds, except for HTTP 403 or 429. There is no third read.

- **Exit 0** means a complete read was clean, including a clean retry.
- **Exit 1** means at least one finding was confirmed on both complete reads. Match the same rule and item, including which sets differ and whether the item is missing or unexpected. Check confirmed numbers against recent edits and filter results. Retry-only findings are labeled unconfirmed even alongside confirmed ones. Recovered findings drop out.
- **Exit 2** means the check was incomplete or only unconfirmed findings remain. A failed first read cannot confirm a retry mismatch. Check visibility, field IDs, API availability and pagination for incomplete reads. For configuration errors, check the reviewed JSON file and its structure. For unconfirmed findings, check the next run before treating them as persistent.

The normal run uses five anonymous GETs. [Anonymous limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) are shared per IP. For HTTP 403 or 429, wait for the limit or access problem to clear. Lists over ten pages fail explicitly.

To pause monitoring, disable **Mission Control health** in Actions. To remove it, revert the change through review. Neither operation affects native project auto-add. Never include personal information or private coordination in public logs.

## Repository protections

The launch configuration targets a main-branch ruleset requiring a pull request, one approving review, code owner review, resolved review conversations, and the `test` status check. It blocks deletion and force pushes and has no bypass actors. The bootstrap commit necessarily precedes this ruleset. Confirm the live settings at Settings → Rules → Rulesets; the launch handoff reports whether GitHub accepted them.

**Independent review:** authors cannot approve their own PRs. Either partner may merge a routine contribution only after eligible independent non-author human approval, passing required checks and resolution of required review threads, subject to the [founding partnership](governance/FOUNDING_PARTNERSHIP.md). Jointly authored code, security or branch-rule changes need a qualified independent human reviewer; defer if none is available. See the [governance roster](governance/ROSTER.md) for current roles and verified access. Additional access requires mutual agreement, consent and least privilege. GitHub Actions may require an authorized repository maintainer to approve a first-time external contributor's workflow run; review the code first.

Secret scanning and push protection were already active at repository creation and are preserved. Dependabot vulnerability alerts, security updates, and private vulnerability reporting are enabled. GitHub-hosted static Pages cannot set arbitrary security headers; a restrictive meta CSP protects resource loading, but HTTP-only defenses such as CSP frame-ancestors are unavailable here. Do not claim a full security audit or certified WCAG compliance.

## Weekly upkeep (about 15 minutes, plus review work)

1. Triage issues and Discussions; remove sensitive information and scams promptly. There is no guaranteed moderation response time.
2. Check mission evidence links and source issue states. Close/remove stale tasks and suspend disputed organization requests. Renew only after a real review, within 90 days. The site evaluates expiry on load and does not fetch issue status live.
3. Review Dependabot PRs. Check release notes, new scripts, licenses, lockfile diffs, audit results, and immutable Actions pins. Never auto-merge without review. No deployed runtime dependencies exist; development packages include Playwright and axe-core, currently Apache-2.0/MPL-2.0 licensed respectively. Transitive license changes need review too.
4. Update the impact ledger only for accepted, unique, evidence-linked community work. Initial setup is excluded.
5. Check the latest deployment and respond to newcomer questions when available.

Quarterly, recheck funding links, moderation capacity, accessibility feedback, and license policy. If moderation cannot be sustained, stop accepting new organization listings until it can.

## Local verification

Run `npm ci --ignore-scripts`, `npm audit --audit-level=high`, `npm test`, `npm run build`, and `npm run test:browser` after installing Chromium with Playwright. CI performs those checks using Node 22. Functional and axe tests run in Chromium at desktop and mobile dimensions; this is not testing on physical iOS/Android devices or every browser. A human should perform screen-reader, zoom, translation, and safeguarding reviews before expanding the service.

The dependency-review workflow reviews new dependency vulnerabilities and allowed licenses on PRs. Mozilla Public License 2.0 is accepted for the development-only axe-core package; do not relicense upstream code. No upstream library is shipped in the website. License allowances are not a legal opinion. The dated inventory, audit results, Actions pin verification, and update checklist live in [the dependency review](dependency-review.md); refresh that document when the dependency tree changes materially.

## First partner checklist

Follow verification.md; do not invite or message organizations on another person's or the project's behalf without appropriate authorization. Material external commitments require both Co-Owners' written agreement; routine outreach may be delegated by mutual agreement. A listing needs official public evidence, consent, reviewer, scope, safe contact route, and expiry. No field outcomes are assumed. Funding accounts, applications, purchases, and claims of charitable status remain unapproved.


## One-time setup safety and recovery

The launch helper (scripts/configure-github.py) is **not a maintenance
or synchronization tool**. Running it without arguments performs a local
no-op and makes no network calls. It requires an explicit --apply switch
and verifies the authenticated GitHub owner for first-time initialization.
It creates only issue scaffolding and an empty mission catalogue; genuine tasks
require a reviewed PR and must not inherit invented verification dates.
If any issue or pull request already exists (open or closed), it stops before
making changes. It never matches or adopts public issues by title, even when
the reported author is the owner. Existing issue content is not review evidence.
An interrupted setup must be inspected manually rather than rerun as maintenance.
If site/data/missions.json already exists, it refuses to alter GitHub or
rewrite the data file. It also uses an exclusive-create operation to
prevent accidental overwrite. Never delete live mission records to rerun it.

For disaster recovery, restore code and records from reviewed Git history
or a verified independent export; do not rerun bootstrap to regenerate
the active catalogue. Rebuild locally with npm ci --ignore-scripts,
npm test, and npm run build, and publish only through the protected main
branch after review. Reconfirm partner permissions and expiry dates before
republishing any recovered organization listing. A backup of repository code
is not a backup of deleted external GitHub discussions or issues.

The bootstrap safety behavior is checked in CI using Python's standard
library (tests/test_bootstrap.py); no pip packages are installed.
