# Translation Review and Attribution

This guide explains how translation drafts, reviews, credits, and locale releases work in **OneMealForward** (`onemealforward/omf`), following `CONTRIBUTING.md`, `PRIVACY.md`, and the Apache-2.0 license. It is written for new volunteers and reviewers.

## 1. Translator and Fluent-Reviewer Roles

- **Translator:** Drafts localized strings starting from `site/locales/en.json` while keeping key names and placeholders unchanged. Focuses on accurate meaning, approachable tone, accessibility, and clarity for the target locale.
- **Fluent-Reviewer:** A fluent speaker of the target language (ideally someone other than the initial translator) who checks the draft against `site/locales/en.json` for natural phrasing, consistent terminology, context fit, and safety/clarity before release.
- **Handoff & Maintainer Review:** Translators mark drafts ready for fluent review, and fluent reviewers leave feedback or approval on the linked issue or pull request. Maintainer review is still required before merging or publishing.

## 2. Glossary and Terminology Conflicts

- **Shared Terms:** Keep core project terms (such as mission, volunteer, review, and safety/privacy notices) consistent across locale entries so users are not confused by conflicting wording.
- **Resolving Conflicts:** When translators or fluent reviewers disagree on a term or hit an ambiguous English phrase, discuss options in the issue or pull request thread with context from `site/locales/en.json` and the surrounding UI.
- **Recording Decisions:** Note the chosen term and brief reason in the issue or PR thread so future contributors follow the same convention.

## 3. Consent for Public Credit and Privacy

- **Optional Credit:** Public credit is optional. Contributors should state whether they want public attribution (such as a GitHub handle or display name), and never publish another person's name, quote, or story without explicit consent.
- **No Personal Information:** Do not include personal data, private contact details, sensitive records, or identifiable people in notes, examples, issues, PRs, screenshots, or test fixtures (use synthetic examples when needed).
- **License & Attribution:** Contributions follow Apache-2.0; retain source attribution and compatible license notices for reused material.

## 4. Handling Stale Strings

- **What Is a Stale String:** A string becomes stale when the source text in `site/locales/en.json` changes or is removed, or when a key is no longer used in the interface.
- **Review & Cleanup:** Flag outdated or orphaned keys during review or checks, update translations to match revised source strings, and remove unused keys only after confirming they are no longer referenced.

## 5. Locale Release Requirements

- **Full Coverage & Key Parity:** English is the only released interface initially, and static HTML copy must also be extracted into translation keys before releasing another language. A locale release should cover the interface, pass key parity checks in tests and builds, and include fluent human review.
- **Registry, Direction & Formatting:** Register the locale in `site/locales/registry.json`, verify language and text direction handling (with explicit review for RTL layouts and date formatting), and make sure related safety text is reviewed.
- **No Early Advertising:** Do not advertise a language as released until the full interface, required checks, and related safety text have been reviewed.
