# PC-FB10: Dashboards report embed, Arabic launcher ranking, e2e language guard, dark-mode axe specs

## Implementer notes

PC-FB10 is a fix batch of five items (D-517): PC-F218, PC-F133, PC-F184, PC-F189 and PC-F161. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. Four are fixed in commit
1 on `pc/PC-FB10`. **PC-F133 is dropped from the batch** (much larger than it looks, and it needs a
layout ruling from Ahmad); it goes back to `todo` with the measurements below.

### What was built

**PC-F218: `tmDashboards` embeds `core.Report`** (core primary, `src/dashboards/tm-dashboards-declaration.ts`)

- The declaration gains `embeds: ['core.Report']`. The details host's snapshot of a dashboard
  (`ɵtmRememberDetailsSnapshot`) adds the declared embeds to its `shows`, so a report's write marks
  a remembered dashboard stale and a return reads it again: the `view` extra, with each stored
  report's title and parameters, comes back fresh. The tiles' own entry already showed
  `core.Report` (PC-B11), so this closes the other half of L1-PC-B11-E2E-3.
- Budget: the core primary ceiling rises from 58.1 to 58.2 KB (Ahmad's ruling, D-527), with a
  budgetNotes entry. Measured with `size:check` on this tree: 58.11 KB (58.10 on platform-core
  before, so +0.01 KB), and 58.01 KB at gzip 9 against its 58.5 cap.
- Test, in `tm-dashboard-page.spec.ts`: "reads the dashboard again on a return after a report's
  write, so a tile takes its report's new title, and not after another entity's". The server renames
  report 10 while the page is away; a `core.Report` mark reads `dashboards/get` again and the tile
  shows the new title; an `acme.Invoice` mark reads nothing.

**PC-F184: a label's or title's match ranks above a synonym's** (core `/shell`, launcher chunk, `shell/src/launcher/tm-launcher-index.ts`)

- Root cause: the index kept an entry's label and synonyms as one undifferentiated list of terms,
  and within a match class the order was the registry's (section order). Arabic's credit review
  page lists "التعرض الائتماني", the credit exposure report's own title, among its synonyms, and
  its section (Financials) comes before Sales, so typing the report's title put the page first and
  Enter opened the wrong page. The same happens in English for "exposure" (the page's synonym
  "Exposure" against the report's title "Credit exposure").
- Fix (the ranking, not the synonyms; the synonym is a translator's choice and stays):
  `TmLauncherCandidate` splits `terms` (labels and titles, shown) from a new `synonyms` (matched,
  never shown). The index marks each folded term `synonym`, keeps labels before synonyms, and
  drops a synonym that folds to one of the candidate's labels. `tmLauncherMatch` sorts into four
  tiers: prefix on a label or title, prefix on a synonym alone, then the same two for contains. The
  class still comes first; within a class the index order holds inside each tier. One fold of every
  term together is kept (the work test still counts one `normalize` per build).
- Tests, in `tm-launcher-index.spec.ts`: "lists a label's or title's match before a match on a
  synonym alone, within each class" (the Arabic title in full and in part, its article variant, the
  English word, the contains class, a pin's title before a synonym hit, and a synonym alone still
  finding its page) and "counts a synonym that folds to one of the candidate's labels as that
  label". The worked example's fixtures now put synonyms in `synonyms`.
- Acme e2e: `report-keyboard.spec` no longer arrows past the credit review page: the report is the
  active first row as the list opens, in both languages. `launcher.spec`'s synonym flow typed
  "exposure" / "التعرض", which now (rightly) ranks the report first; it types "limits" / "حدود",
  words only the page's synonyms hold, so it still proves a synonym finds the page and Enter opens
  it.

**PC-F189: the entity language switch restores the stored language** (Acme e2e, `specs/entity-language-switch.spec.ts`)

- `beforeEach` reads the shared user's stored language (`storedLanguage`) after signing in;
  `afterEach` releases the held writes (closing the page) and then calls `restoreLanguage`, which
  puts the language back as found through the context's own requests and reads it back. A write that
  got past the hold can no longer turn later specs Arabic.
- The spec's private copy of `switchLanguage` (identical to `support/reports.ts`') is replaced by
  the shared one.

**PC-F161: unit a11y specs scan the real theme, at rest** (core unit specs; new `src/routes/tm-axe.testing.util.ts`)

- The sweep found five client unit specs that run axe (no Acme unit spec sets a theme or runs axe):
  - `tm-zone-prompt.spec` set `data-theme` **before** starting the app, so its dark runs ran in
    light, and it loaded **no design tokens**, so both themes scanned unstyled colours.
  - `tm-notification-settings.spec` and `tm-attention-panels.spec` loaded no design tokens either:
    every scan, light and dark, read the browser's default black on white.
  - `tm-support-request-details.spec` set the theme after `start` but before `render`, and never
    checked it when axe ran.
  - `tm-support-dialog.spec` was already fixed by PC-210 (its local helpers become the shared ones).
  - `tm-chart.spec` sets `data-theme` without an app and runs no axe; unchanged.
- The shared helper: `tmUseTokens()` installs the default tokens (and returns their removal),
  `tmUseTheme(theme)` sets the theme once the app has started, and `tmAxeViolations(root, theme)`
  settles, waits for every finite animation (a cancelled one is skipped), asserts the tokens are
  present (`--surface-page` resolves) and that `data-theme` is still the test's, then runs the WCAG
  2.1 A/AA rules and returns one line per violation with each node's failure summary.
- Each of the five specs now installs the tokens, sets the theme after the app starts, and scans
  through the helper: zone prompt (16 runs: en/ar × light/dark × 390/1440), notification settings
  (4), support request details (4), support dialog (12), and the tray (1, light). No contrast
  failure showed in the real dark runs, so no product colour changed.

### PC-F133: dropped from the batch (needs Ahmad)

Measured with a temporary probe on the Acme e2e host (Release build of this tree, chromium and
chromium-ar, viewports 360/390/575/576/768; the probe was not committed). Below sm, row 2's controls
are 46 px (spec 0030 §3.2) and the trailing group is `flex: none`:

| viewport | row 2 | trailing group (Refresh 60, pager 176, separator, view toggle 100) | leading slot left |
|---|---|---|---|
| 360 | 340 | 361 (overflows the row by 21 px plus the gap) | 8 (its padding only) |
| 390 | 370 | 361 | 8 |
| 575 | 555 | 361 | 186 |
| 576 (sm, 30 px controls) | 556 | 279 | 269 |

- So below sm the problem is not a stacking order: the leading slot has no room. At 390 it is 8 px
  wide, and **Create (+) and More (…) are clipped away even with nothing selected**; the selection
  bar ("1 selected" 58, Actions 121, Cancel 60) needs about 255 px. What PC-170 pinned as "Next
  lies over Clear" is one symptom. At 575 the idle group fits (the slot is 186 px) but the bar
  still loses Cancel. At 360 px the trailing group alone does not fit.
- No change confined to the bar fixes this, and every fix changes a spec 0030 §3.2 rule: smaller
  controls below sm (the spec sets 46 px; with the 30 px controls of sm, the trailing group's 279 px
  plus two 40 px icon buttons come to about 380 px, more than the 370 px row at 390),
  a two-line row 2 below sm (the spec fixes row 2 as one `nowrap` line, and 360 px still overflows),
  moving Refresh or the view toggle into More below sm, or a selection bar that covers the whole row
  while rows are selected (hides the pager the selection is meant to survive). That is a layout
  ruling for Ahmad, so the item goes back to `todo` for a later batch with this evidence.
- The PC-170 pin in `search-geometry.spec` stays as it is: it still holds (Next is what is drawn
  at Clear's centre at 390).

### Deviations

1. Spec 0027 §9.4 "Order": within each match class, candidates matched by a label or title (in
   either language, or a pin's or recent page's title) now come before those matched only by a
   synonym; each group keeps the spec's order (entries by section, then pins, then recent pages).
   The spec ranks a synonym hit and a label hit alike, which let a page whose synonym is another
   page's title outrank that page.
2. PC-F133 is dropped from the batch (see above).

### Open risks

- The launcher's tiering moves a synonym-only entry below a pin or a recent page whose title
  matched. That follows from "a shown name's match beats a hidden synonym's", but no spec says so.
- The tokens check in `tmAxeViolations` reads `--surface-page`; a token rename would fail every
  a11y unit spec at once (loudly, with "the design tokens when the rules run").
- One run of `entity-language-switch.spec` (chromium, the details-title test, repeat 1 of the
  3-repeat run) failed before its switch: the first `settleSearch` on `/1/customers` timed out with
  the rows drawn but the results region still `aria-busy`, and no entity read unanswered. The
  failure is in the page's first load, which this batch does not touch, and the stored language
  read back as found. A rerun of the spec alone, 5 repeats on both projects, passed 20 of 20. It
  looks like a first-load flake of the search page under load; it may recur in CI.

### What reviewers should examine hardest

- `tmLauncherMatch`'s tier loop: the `else if` only tries the contains tier when the term does not
  reach a better prefix tier, and `best` only ever improves; check the class each tier maps to and
  that a candidate appears once.
- The index's dedupe now spans labels then synonyms: a synonym equal (after folding) to a label is
  dropped, so the candidate keeps the label's tier.
- Whether the PC-F133 drop is justified by the measurements, and whether the newly found clipped
  Create/More below sm should become its own fix row.

### Tests run locally

- `pnpm run tokens:build-css`: ok.
- `pnpm run lint`, `pnpm run typecheck`, `pnpm run typecheck:emitted` (client): all exit 0.
- `ng test core` (D-490 port wrapper), by suite:
  - `tm-launcher-index.spec`, `tm-nav-terms.spec`: 28 passed.
  - `tm-dashboard-page.spec`, `tm-support-dialog.spec`, `tm-support-request-details.spec`,
    `tm-zone-prompt.spec`, `tm-notification-settings.spec`, `tm-attention-panels.spec`: 179 passed
    (before the tokens helper); the five a11y suites again after it: 146 passed.
  - Every launcher suite, the dashboards suites, `tm-launcher-providers`, `tm-pinned-bar`,
    `tm-shell-strings-ar`, `tm-tenant-shell` and `tm-reports-page`: 415 of 416 passed. The one
    failure was `tm-reports-page.spec`'s first test timing out on the page's first read (4 s) in
    the 21-file run; that file alone passed 7 of 7.
- `pnpm run build` (client): exit 0. `pnpm run size:check`: all ok; `@tellma/core` 58.11 of 58.2,
  gzip-9 cap 58.01 of 58.5.
- `pnpm run api:check`: exit 0, no report changed.
- Acme Release build: exit 0; initialJs 245.27 (warn 245.5), searchRoute 120.80 of 121,
  detailsRoute 92.51 of 93, corePrimaryFirstFrame 56.54 of 56.6.
- Acme unit tests (`ng test`, port wrapper): 9 files, 41 passed.
- Acme E2E `lint` (prettier check) and `typecheck`: ok.
- Acme E2E (container SQL, the Release build above), `--repeat-each 3 --retries 0`, chromium and
  chromium-ar: `launcher.spec`, `report-keyboard.spec`, `entity-language-switch.spec`: 95 passed, 1
  failed (the first-load flake under Open risks); `entity-language-switch.spec` alone,
  `--repeat-each 5`: 20 passed.
- `search-geometry.spec` is unchanged (PC-F133 dropped), so it was not run.

## Review 1

Reviewed commit a70988b0 by reading the diff, the five LEDGER rows (PC-F218, PC-F133, PC-F184,
PC-F189, PC-F161), D-517 and D-527, spec 0035 §6.2 and §11.4, spec 0027 §3.3, §9.4 and its
decisions record, spec 0030 §3.1-§3.2, PLAN.md §6-§7, PC-B11's E2E-3 finding and verdict, and the
code the changes touch (`ɵtmRememberDetailsSnapshot` in `tm-details-restore.ts`, the `embeds`
member of `TmEntityDeclaration`, `tm-launcher-panel.ts`'s use of the matches, `tmEmitCss`'s
`[data-theme=dark]` block, the Acme e2e `restoreLanguage`, `storedLanguage`, `holdUserWrites`,
`releaseUserWrites` and `switchLanguage` helpers, and the Acme credit-review synonyms in
`Strings.resx` and `Strings.ar.resx`). Nothing was built or run (D-424). The only CI run of
pc/PC-FB10 (49717432755) was skipped, so there is no CI evidence for this commit yet.

Confirmed and not raised:
- **PC-F218 does what E2E-3 asked.** The dashboard declaration has no related lists, so before
  this commit the details snapshot's `shows` held nothing and a `core.Report` write never marked
  it. With `embeds: ['core.Report']` the snapshot's `shows` is `['core.Report']` at both the leave
  and the re-remember at open, so a return after a report write reads `dashboards/get` again, as
  spec 0035 §11.4 says ("The details host's own snapshot is stale too, so the dashboard
  re-reads"), and §6.2's re-read applies the new `view`. The new page test would fail without the
  member: the second `dashboards/get` never comes. The `acme.Invoice` half checks that only a
  report write triggers it.
- **D-527 is recorded correctly.** `budgetsInKb['.']` goes from 58.1 to 58.2, and the budgetNotes
  entry cites the ruling, the measurement (58.11 against 58.10, +0.01 KB), the gzip-9 figure
  against the 58.5 `capsInKb` error cap, and the savings search. That matches the D-519 entry
  before it. Acme budgets are unchanged and within their lines.
- **PC-F184's tier loop is correct.** Labels and titles come before synonyms in `raw`, so the
  `synonym` flag (`i >= candidate.terms.length`) and the dedupe line up. `best` only improves. A
  term is tried for contains only when it can still improve on `best`. A synonym prefix match
  (tier 1) beats a label contains match (tier 2), so the class still comes first. Each candidate
  is pushed once. `match` stays `'prefix'` for tiers 0-1, so create rows and `<mark>` segments are
  unchanged. The work test still counts one fold per build. The perf spec builds through
  `tmLauncherCandidates`, so it needs no change.
- **The deviation from 0027 §9.4 is sound in both languages.** §9.4's worked example still holds:
  `inv` gives Sales invoices, its create row, then the pin (all tier 0); `زبائن` still finds
  Customers. §3.3's examples hold too. In Arabic, the English label is a label (tier 0) and the
  English synonyms are synonyms (tier 1). The real departure is the one the implementer names: a
  pin or recent page matched by its title now comes before an entry found only through a
  synonym. Spec 0027's decisions record rejects "a ranked engine", but this is a two-tier split
  inside each class, not a scoring engine. The orchestrator needs to record it as a proposed
  0027 §9.4 update.
- **The e2e expectation changes are legitimate.** In `report-keyboard.spec` the Down-arrow loop
  could only hide the defect. The new assertion, that the report is active when the list opens,
  is stricter, and in Arabic it fails if the fix regresses. In English the credit review page
  never matched "Credit exposure" (no single term holds both tokens), so English loses nothing.
  `launcher.spec`'s synonym flow had to change: "exposure" now correctly ranks the report (label
  "Credit exposure") first. "limits" and "حدود" are only in the credit-review synonyms
  (`Acme_CreditReview_Synonyms`), and no Acme or core launcher string starts with either word.
  The flow still proves a synonym finds the page and Enter opens it. The unit test covers a
  synonym that is ranked second.
- **PC-F189.** The stored language is read before `holdUserWrites`, so no held write can skew
  it. The restore goes through `context.request` after `releaseUserWrites` has closed the page
  and unrouted, then reads the value back. Each language has its own cast user (`CASTS[lang]`),
  so the two projects never restore each other's user. The shared `switchLanguage` in
  `support/reports.ts` is identical to the removed copy.
- **PC-F161: the helper waits for the right things, and the dark runs hit dark tokens.**
  `tmEmitCss` puts the dark scheme in `[data-theme=dark]` after `:root`, at equal specificity, in
  `@layer tm.base`. A scan that asserts both `data-theme="dark"` on `<html>` and a resolved
  `--surface-page` therefore runs on the dark values. Each of the five specs sets the theme after
  its app starts: zone prompt after `setUp`, support request details after `render`,
  notification settings after `setUp` (and Arabic's `setLanguage` comes later, where the scan's
  attribute check would catch any rewrite). The helper settles, then waits for every finite
  animation document-wide, which covers the backdrop and the modal fade, and skips cancelled
  ones (`.catch`). Infinite shimmers are excluded. The sweep is complete: after this commit
  `axe.run` occurs only in the helper and in the e2e `tm-axe.ts`, and the only other unit spec
  that sets `data-theme` (`tm-chart`, `tm-theme`, `tokens`) runs no axe.
- **AGENTS.md / PLAN.md §7.1 item 5.** The new util and the new members have TSDoc, and the
  sections have inline comments. No spec, PC or decision ids appear in code comments, TSDoc or
  test names. budgetNotes cites D-527, as the ledger row and the D-519 precedent require.
- **Tests run (item 4).** The list covers every touched suite: the launcher index and nav terms,
  the dashboard page, the five a11y suites (run again after the helper), the launcher, shell,
  dashboards and reports suites, size:check, api:check, the Acme Release budgets, and the three
  touched Acme e2e specs at `--repeat-each 3` in both projects. Two flakes were reported, both
  unrelated to the change:
  - `tm-reports-page.spec` hit a first-read timeout in the 21-file run and passed 7/7 alone.
  - `entity-language-switch` hit a first-load `settleSearch` timeout once before the switch, and
    passed 20/20 at `--repeat-each 5`.
  If either shows in CI, D-517's root-cause-or-quarantine rule applies.
- **The PC-F133 drop is justified by its measurements.** They agree with spec 0030 §3.2: below
  `sm` the controls are 46 px and row 2 is a fixed `nowrap` line. A trailing group of 361 px
  (Refresh, pager, separator, view toggle) on a 370 px row leaves the leading slot only its
  padding at 390 px, and at 360 px the trailing group alone overflows. Each remedy the
  implementer lists changes a §3.2 rule (control size, a second line, moving controls into More,
  or a selection bar that covers the trailing group), so this is a layout ruling for Ahmad, as
  D-517 allows. The finding that Create and More are clipped below `sm` even with nothing
  selected is the same root cause, and it is the larger defect. PC-F133's row should be widened
  to say so when it returns to `todo`, rather than filing a separate row. I could not confirm the
  pixel figures without running the probe.

### Findings

R1-1 (minor). `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/entity-language-switch.spec.ts:40,44,55`.
`language` is a describe-scoped `let`, initialised once to `null` and only overwritten by a
successful `storedLanguage` read. Playwright runs `afterEach` even when `beforeEach` fails. If the
first test in a worker signs in but its `storedLanguage` read fails (for example a timeout under
load, the same load the open risk describes), `afterEach` calls `restoreLanguage(context, null)`.
That POSTs `{ reset: ['Language'] }` and resets a user's language that the flow never read, which
is the kind of cross-spec language leak PC-F189 exists to stop. In a later test, the stale value
from the previous test is harmless, because it is the same user. Fix: in `beforeEach`, set
`language = undefined` before signing in (type `string | null | undefined`), and in `afterEach`
call `restoreLanguage` only when `language !== undefined`. `report-geometry.spec.ts` and
`dashboard-geometry.spec.ts` follow the same pattern and could take the same guard, but they are
outside this batch.

### Responses

R1-1: fixed in `PC-FB10: fix1`, as suggested. `language` is now `string | null | undefined`, with no
initial value. Each `beforeEach` sets it to `undefined` before signing in, so a value from an
earlier test cannot stand in for this one. `afterEach` still releases the held writes and closes
the page, but calls `restoreLanguage` only when `language !== undefined`. A flow whose
`storedLanguage` read never completed therefore writes nothing back. The comment above `afterEach`
says so. `report-geometry.spec.ts` and `dashboard-geometry.spec.ts` are left as they are, as the
finding says they are outside this batch. Checks: Acme E2E `lint` (prettier check) and
`typecheck` pass. `entity-language-switch.spec` on chromium and chromium-ar with
`--repeat-each 3 --retries 0`, run twice:
- First run: 5 of 12 passed. Six of the seven failures were `switchLanguage` waiting 15 s for
  `<html lang>` to change after the language item was clicked (all six grid tests). The seventh was
  the first-load `settleSearch` timeout under Open risks. Every test took 26 to 37 s, against 15 to
  23 s in every other run of this spec, so the machine was under heavy load. The guard cannot reach
  a test's body: it only decides whether `afterEach` writes the language back.
- The same command again, with nothing changed: 12 of 12 passed, each test in 15 to 20 s.

The switch's 15 s wait failing under load is a second load-sensitive point in this spec, next to
the first-load one. CI should show whether either recurs.

