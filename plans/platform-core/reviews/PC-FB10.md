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
