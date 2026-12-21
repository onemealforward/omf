# Accessibility audit: 200% and 400% browser zoom (Issue #5)

Checked 2026-12-17. Scope: navigation, mission cards, search/filter controls,
buttons, and text reflow of the home page.

## How it was tested

Genuine browser zoom was tested separately from viewport resizing. In headed
Microsoft Edge the zoom accelerator (Ctrl+=) does not respond to synthetic
keyboard events from automation, so zoom was driven with OS-level keystrokes
and verified by `devicePixelRatio` and `innerWidth` after every step.

| Level | devicePixelRatio | CSS viewport width |
| --- | --- | --- |
| 100% (baseline) | 1.25 (125% Windows scaling) | 1528px |
| 200% | 2.5 | 764px |
| 400% | 5.0 | 382px |

Browser: Microsoft Edge 159 (`Edg/159.0.4402.55`) on Windows.
Narrow-viewport probes (280–1280 CSS px) in Chromium were used additionally to
find exact breakpoints; they do not replace the zoom checks above.

## Defects reproduced

No horizontal scrolling, clipping, or overlap was found at any zoom level or
probe width. Navigation wraps, mission cards reflow 3 → 2 → 1 columns, and the
contribution paths, organizations, records, and footer stack correctly.

One defect class was reproduced: selected filter values were truncated.

1. **200% zoom (764 CSS px):** the filter grid kept its desktop six-column
   layout until 650px, so at 200% zoom on a 1600px-wide window four selects
   showed cut-off values: Location "Anywher…", Mission language "Any lang…",
   Availability "Online o…", Time to give "Any amc…". The same truncation
   occurred at every CSS width up to about 1100px (verified at 1024px and
   1100px); at 1150px the longest default value ("Online or in person")
   fits again.
2. **400% zoom:** at 382 CSS px the default values fit, but selecting
   Verification "Reviewed / project tasks" truncated. At 320 CSS px (400% on
   a 1280px-wide window) the Availability default also truncated
   ("Online or in p…"), as did the Verification value below about 430px.

## Fix

CSS only (`site/styles.css`), following the existing breakpoint pattern:

- At or below 1150px the filter grid uses three columns (search spans two,
  Verification keeps its wider span, Clear filters moves to the third
  column), so every option fits at 200% zoom widths.
- At or below 480px the filter grid uses one column, so every option fits at
  400% zoom widths (320px included). The margin above the measured 430px
  threshold covers other platforms' font metrics.

Desktop layout above 1150px is unchanged. No HTML, JavaScript, copy, or
keyboard behaviour changed.

## Verification after the fix

- Genuine Edge zoom retested: at 200% all six selects show their full values
  (221px wide; Verification 457px); at 400% all six fit full width (342px),
  including "Reviewed / project tasks".
- `npm test`: 29 passed. `npm run build`: passed.
  `npm run test:browser`: 70 passed, including the existing axe WCAG scan.
- Regression tests: the existing 320px reflow test was extended with
  navigation-in-viewport and select-text-fit assertions, and a new 800px
  (200% zoom on a 1600px window) plus 640px (200% on 1280px) test was added.
  All four new/extended cases fail on the pre-fix CSS and pass after it.
  Viewport tests are regression coverage only and do not replace the genuine
  zoom verification above.

## Screen-reader audit (Issue #4)

Checked 2026-12-21. Scope: filter controls, dynamic result announcements,
mission cards, and keyboard/focus behaviour of the mission board, using
NVDA with Microsoft Edge.

### Environment and method

- Browser: Microsoft Edge 159.0.4402.72 on Windows.
- Screen reader: NVDA 2026.3.3 (installed during this audit via the
  official NV Access distribution through winget, `NVAccess.NVDA`;
  it self-updated from 2026.3 to 2026.3.3 on first run), desktop
  keyboard layout (Insert as NVDA modifier), OneCore en-US voice.
- NVDA's Speech Viewer window could not be driven reliably with
  synthetic input (NVDA ignores injected events inside its own menus),
  so speech was captured with a temporary NVDA global plugin that
  records every speech sequence passed to NVDA's speech manager — the
  same layer the Speech Viewer displays — to a log file. The plugin
  was removed after the audit; no plugin code is part of this change.
  Keyboard input was sent as real key events to a foreground Edge
  window (separate audit profile served from the local build).
  Announcements quoted below are NVDA's own output text; synthesized
  pronunciation quirks (for example "Git Hub" for GitHub) are NVDA's,
  not the page's.

### Journey A: filter controls

Tabbing through the board announced every control understandably, for
example: "Filter missions, search landmark"; "Search missions, edit,
blank"; "Your skill, combo box, Any skill, collapsed"; "Location,
combo box, Anywhere, collapsed"; "Mission language, combo box, Any
language, collapsed"; "Availability, combo box, Online or in person,
collapsed"; "Time to give, combo box, Any amount, collapsed";
"Verification, combo box, All statuses, collapsed"; "Clear filters,
button". Changing Your skill by keyboard announced the new value
("Translation") plus the updated result count, and focus stayed on
the select. One browser behaviour noted, not a page defect: Edge
announces its own search-box suggestions ("Suggestion available")
while typing in the search field. No defect found in this journey.

### Journey B: dynamic result announcements

Defects reproduced with NVDA before the fix:

1. **Excessive announcements while typing.** Typing "Spanish" in
   Search announced the count mid-word ("4 missions match · showing
   4" after "sp", then "1 missions match · showing 1" after "spa"),
   interleaved with character echo. The live region updates on every
   keystroke whose result count changes.
2. **Wrong grammar for a single result.** NVDA spoke "1 missions
   match · showing 1".

Zero-results and clearing behaved well: typing to zero announced
"0 missions match · showing 0" once (further characters with the same
count produced no duplicate announcement), and activating Clear filters
announced "24 missions match · showing 6" once while focus stayed on
the Clear filters button.

Fixes (`site/app.js`, `site/locales/en.json`): the result-count text
now uses a singular form for one result ("1 mission matches · showing
1", new `resultSingular` locale key). Renders triggered by typing in
the search field still update the grid immediately, but the live
region text is deferred 400 ms after the last keystroke, so a typing
burst produces a single final announcement; select changes, clearing,
pagination, expiry refreshes, and load errors announce immediately as
before. Post-fix NVDA output for typing "Spanish" was character echo
only, then one "1 mission matches · showing 1".

### Journey C: mission cards

Heading navigation (NVDA+H) announced the page structure correctly
(h1, section h2 regions, then each mission title as an h3). Link
navigation (NVDA+K) showed task links are distinguishable:
"View task on Git Hub: Translate the interface into Spanish, link".

Defect reproduced: every card's evidence link announced identically —
"Evidence · reviewed 2026-11-18, link" for all six visible cards — so
evidence links could not be told apart by link navigation. Fix
(`site/app.js`): the evidence link's accessible name now starts with
its visible text and appends the mission title ("Evidence · reviewed
2026-11-18 for Research official food-relief volunteer channels in
Detroit, link", verified in NVDA after the fix; starting with the
visible text keeps WCAG 2.5.3 Label in Name, which the axe scan
checks). Visible card text is unchanged.

The board currently lists only reviewed project tasks, so pending and
expired card states have no live data to navigate to; they are covered
by the existing fixture-based browser tests (badges, no task action,
evidence link only), which still pass.

### Journey D: keyboard and focus

- Skip link works in Edge+NVDA: activating it moved the browse cursor
  to the main landmark ("main landmark, region, OPEN-SOURCE…"), and
  the next Tab continued at the first control inside main ("I don't
  code, link"). No change needed; `main` was not given a tabindex
  because the target combination demonstrably works without one.
- Filtering from form controls does not lose focus (verified in NVDA
  for search, selects, and Clear filters, and by the existing
  keyboard tests).
- Defect reproduced: when filtering/expiry moved focus
  programmatically to a mission heading or to the result-count status
  element, those elements had no visible focus indicator (the
  `:focus-visible` rule listed only links, buttons, inputs, selects,
  and summaries). Fix (`site/styles.css`): `#result-count` and
  `.mission-card h3` joined that outline rule. Regression tests assert
  the 3px outline in both focus paths.

### Regression tests and results

Existing suites were extended, not duplicated (`tests/browser/
site.spec.js`, `tests/browser/expiry.spec.js`):

- New: singular grammar + debounced announcement (grid updates
  immediately, count text follows after 400 ms on the test clock) +
  evidence link accessible name per mission.
- New: heading receives a visible focus outline after expiry removes
  its task link.
- Extended: result-count focus test now also asserts the outline.
- Updated: one pre-existing assertion that encoded the old grammar
  ("1 missions match") now expects the singular form, with the clock
  advanced past the debounce.

All four new/extended cases were verified to fail against the
pre-fix site code (by stashing `site/` only) and pass after the fixes.
Full results after the fixes: `npm test` 29 passed; `npm run build`
passed; `npm run test:browser` 74 passed (desktop + mobile projects,
including the axe WCAG scan). The first version of the evidence-label
fix failed axe tag `wcag253` (Label in Name); the final wording starts
with the visible text and passes.

### Limitations

- Speech was captured through NVDA's speech manager (the Speech
  Viewer layer), not by reading the Speech Viewer window or listening
  to audio; wording, roles, and values are NVDA's own output.
- Browse-mode Down-arrow line reading could not be exercised with
  synthetic scan-code-less key events (NVDA announced a single
  character repeatedly everywhere, including plain paragraphs, so
  this is a harness limitation, not a page finding). Heading, link,
  landmark, and Tab navigation — the journeys above — were captured.
- Only the Edge + NVDA desktop combination was tested; VoiceOver,
  mobile screen readers, and other browsers were not.
- Pending/expired cards have no current live data (see Journey C).
- This audit reports reproduced findings and fixes; it is not a WCAG
  certification.
