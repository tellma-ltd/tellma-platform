# PC-FB26: fix PC-F133, PC-F197, PC-F217, PC-F164, PC-F108

## Implementer notes

PC-FB26 is a fix batch of five items (D-517). They have no CHECKPOINTS.md entry. Each is scoped by
its LEDGER row, the brief, Ahmad's rulings (D-549: D-530 (2), D-518/D-524, D-482, D-353) and the
SPEC-AMENDMENTS.md rows they name. Everything is in commit 1. No item was dropped.

### PC-F133: the search toolbar below `sm` (D-530 (2))

**What was built**

- **The fold.** In `search/src/tm-search-host.ts`, below `sm` and outside a picker (`folding()`):
  - Refresh, the separator, the view toggle and the Tree/List toggle are not rendered.
  - Once the first answer is in and no rows are selected (`folded()`), they are items of the
    leading group's More menu.
  - The trailing group is the pager alone.
  - While rows are selected, the pager leaves too (`!(compact() && selecting())`). The selection
    bar, already in its full form (count, labelled Actions, Clear), takes the whole row. The pager
    returns on Clear.
  - `sm` and up, and the picker, are unchanged.
- **The saving that pays for it** (`/search` was 31.99 of 32, Ahmad's). More's button and menu
  moved out of the host into a new deferred component `ɵTmSearchMore`
  (`search/src/tm-search-more.ts`, lazy chunk `tm-search-more`). A deferred block's template
  stays in the host chunk, so only a component moves its markup out.
  - The host hands it a small page object (`morePage`: its own items, the fold, the view, the
    tree's model, `setView`). On a hatch's page, which has neither toggle, the view and the tree
    are `null`.
  - The component builds the folded items: Refresh invokes `search.refresh`; the views are a radio
    group labelled as the toggle; the tree's choice is a radio group from the tree model's new
    `choice()`, in the tree's chunk.
  - The block loads `when menuActions().length > 0 || folded()`. A page whose menu stays empty
    still never downloads it.
- **Labels** are literal strings from `TmLocalization.ɵtext`, as `menuActions` builds them. The
  menu's `labelKey` goes through the component library's translate seam, which does not know
  `tm.*` keys.
- **The `search` skeleton** (spec 0024 §4.4) is unchanged, and this is deliberate. It draws row 2
  as one leading bar with no trailing group at every width. That is already the new row 2 of a
  first load: the pager and every trailing item are gated on `!firstLoad()` at every width.
- **Harness** (`tm-search-page-harness.ts`): `getView`/`setView`/`getList`/`setList`/`refresh`
  fall back to More's menu when the toggles are folded. New `hasRefreshButton()`. The folded
  group is found by its place: the views first, a tree's Tree/List last. The harness tells a tree
  page by its `tm-search-tree-part`.

**Tests**

- Unit:
  - `tm-search-host.spec.ts` "the toolbar below sm": the fold, the trailing group is the pager
    alone, More's items, Refresh from More reads again, a view from More, and nothing folded from
    `sm` up.
  - `tm-search-host-tree.spec.ts`: Tree/List in More, and a choice from it.
  - `tm-search-bulk-bar.spec.ts`: below `sm` the pager leaves while selecting and returns on
    Clear.
- e2e, `search-geometry.spec.ts`:
  - The Clear pin (`test.fail`) is replaced by assertions of the new geometry at 360, 390 and 575,
    for a paged list (customers) and a browse tree (centers), idle and selected. en and ar come
    from the two projects.
  - Idle: the trailing group is `[tm-pager]`, nothing is clipped, the groups do not overlap,
    Refresh and the view have no box, and More holds the toggles' radios.
  - Selected: no pager, nothing clipped, a labelled Actions. Clear is drawn at its centre and a
    tap clears the selection, then row 2 is exactly as before.
  - The 1440 Clear tap test is kept.
  - The "rows 1 and 2" test now expects Refresh folded and the pager gone while selected below
    `sm`. `openAt` waits for More below `sm`.
- `view-toggle.spec.ts` (390) toggles through More below `sm`.

### PC-F217 and PC-F197: the title row (D-518, D-524 points 2-4)

**What was built**

- **Row 1's end slot** (`core-ui/page-header/tm-page-header.css`). The base `__end` was already
  `flex: none` with `margin-inline-start: auto`, but the title row's end slot grew unconditionally.
  It now grows only `:has(> [tmPageHeaderEnd='grow'])`. The search field is marked
  `tmPageHeaderEnd="grow"`. Covered by unit tests: a title change moves nothing in the slot, and a
  grow item fills the row.
- **The title placeholder** (`details/src/tm-details-frame.ts`). It is `inline-flex` at a
  specificity that beats the skeleton's own `:host([data-shape='line'])`, so the h1 keeps one full
  line's height until the title lands. This is what moved the stored report's and the dashboard's
  title rows.
- **Preview and Share** (`report-studio/src/tm-report-studio.ts`). They are registered by
  TmReportStudio in the `/report-studio` entry, the studio's own lazy chunk, so both show with the
  record rather than when the checks land at idle.
  - Preview runs `checks.run()` once the checks have landed, and otherwise reads the report again.
  - Share registers while the record is ready and the grant holds. Its dialog loads on first press.
  - The checks keep only their fields and the `run()` that Preview invokes
    (`ɵTmStudioChecks.run`).
- **The problems badge.** It leads the title row's end slot at every width, through a new details
  internal directive `ɵTmDetailsHeaderEnd` (`ng-template[tmDetailsHeaderEnd]`; out of the kit since
  fix 1). The frame projects it
  with `ngProjectAs="[tmPageHeaderEnd]"`, ahead of the action bar, so the badge itself is the
  slot's item: no wrapper box, and no gap while it draws nothing.
  - The badge lost its `margin-inline-start: auto`.
  - The top row now holds the Definition/Preview toggle below `md`. It is absent from `md` up,
    except for the read-only notice (see Deviations).

**Budgets**

- `@tellma/core/report-studio` is raised from 11.55 to 12.5 under D-031: measured 12.38 against
  11.51 (+0.87 KB), with a budgetNotes entry.
- `tm-studio-checks` is lowered from 8.65 to 8 (measured 7.91, -0.73 KB). The studio as a whole
  grows 0.14 KB.

**Tests**

- Unit (`tm-report-studio.spec.ts`):
  - The badge comes first in the title row's end slot, before Save, and there is no top row at
    `md`+.
  - Preview and Share show before the checks load (`requestIdleCallback` mocked to never fire),
    and Preview runs the report.
- e2e, `warm-launch.spec.ts`:
  - The stored report's no-shift test no longer excludes its title row. Only the band's
    appearance is excused. The pinned stored-pivot title test is gone.
  - `withoutProblemsRow` and the problems-row plumbing are removed from the studio body test.
  - The studio title-row test is unpinned and runs for both studios, edit and create. The create
    studio is the one whose badge arrives.
- e2e, `dashboard-geometry.spec.ts`: the title-row pin is lifted. The band's appearance stays the
  one excused shift.
- e2e, `report-geometry.spec.ts` (new): at 360 the create studio's badge leaves row 1 one line,
  with every item level with the title and inside the row.

### PC-F164: the inactive ancestors of an Active-only browse tree (D-482 (b))

**What was built**

- **Server.**
  - `QueryShape.AdmitParentIds` takes `activeSubtrees`. `QueryOperation.ParentIdsAsync` passes it
    when the tree has an `ActiveSubtreeCount` column.
  - With `KeepsActiveAncestors`, the planner's activatable conjunct is
    `or(IsActive = true | ActiveSubtreeCount > 0)` instead of `IsActive = true`.
  - Only the get-by-parent-ids path changes. `query` keeps `IsActive = true`.
  - No EF change, so no migration.
- **Is the row itself counted?** `ActiveSubtreeCount` counts the row itself only while it is
  active. Evidence:
  - TreeText's recount uses `IsDescendantOf`, which includes self.
  - The `ActivatableTreeEntity` XML doc says "the row itself included when it is active".
  - So an inactive row with `ActiveSubtreeCount > 0` holds an active descendant, and the read keeps
    exactly the ancestors of active rows.
- **Every activatable tree entity.**
  - The read keys on the surface being activatable and the tree having the count.
  - Center (GL) is the only production `ActivatableTreeEntity`.
  - The new conformance recipe `An_activatable_tree_stack_reads_the_inactive_ancestors_of_its_active_rows_by_parent`
    runs for every activatable tree stack: Center and the fixture's Node.
- **Client.** An active-only browse tree's inactive rows are its context rows:
  - They are muted, in the tree grid and the tree of tiles.
  - They carry the words "(inactive)" in the display-name cell. Like a search tree's context
    rows, the words are visually hidden in the grid, so assistive technology announces them.
  - The legend is "Grey rows are inactive, shown for the active rows under them."
  - They are expandable: `tmSearchHasChildren` does not count the inactive row itself.
  - `IsActive` joins the tree's keys for activatable trees.
  - Pickers already refuse `shown.context` ids, so a context row is never picked.
  - A context row stays a real row: it opens, is selectable, can be reactivated and moved.
  - `?inactive=1` marks nothing.
  - Arabic strings added.

**Tests**

- `QueryOperationTests`: the filters of a read by parent with and without inactive rows, and of a
  query.
- Conformance (integration): the recipe above.
- Unit, `tm-search-tree.spec.ts` and `tm-search-host-tree.spec.ts`: muted, named, expandable; the
  tiles variant; `?inactive=1`.
- e2e, `centers.spec.ts`: a deactivated grouping center still shows, muted and named, with its
  active child under it.
- HUMAN-TESTING.md had no entry for this gap, so there was nothing to remove.

### PC-F108: the lucide import rule (D-353)

- The ESLint preset (`core-tools/src/eslint/index.ts`) refuses `lucide` and `@lucide/*` with the
  workspace message, exported as `TM_LUCIDE_INDEX_MESSAGE`. The workspace's own config imports it.
- lucide is pinned exactly to `1.66.0` in the core, core-ui and module-gl manifests.
  `tools/tests/lucide-icon-paths.spec.mts` holds every published manifest to the catalog's version.
- The core-tools README and ARCHITECTURE.md's Icons sentence are updated. Nothing in docs/ was
  edited.
- HUMAN-TESTING.md §7.2 rows: PC-F133 removed, and PC-F108 dropped from the hygiene row.

### Deviations

1. **The studio's read-only notice stays in the top row at `md`+** (a standard report opened by a
   user who may not edit it). The amendment row for spec 0034 §12.2 says the top row is absent
   from `md` up. I read that as being about the badge: the notice is not an action and has no
   other place. It is known when the record lands, not later. Kept as built after review 1 (R1-2);
   the orchestrator records the exception in SPEC-AMENDMENTS.md.
2. **The `search` skeleton is unchanged** (see PC-F133). Its row 2 already matches the new first
   load below `sm`.
3. **`/details` savings outside the header code.** The header end and the placeholder measured
   29.52 against 29.38, over Ahmad's 29.5.
   - The saving: the record's and `tmDetailsExtra`'s five development guards now read
     `ngDevMode` itself instead of `tmDevMode()`. The production build cannot see through the
     function, so their messages shipped.
   - The result: `/details` measures 29.34, with a budgetNotes sentence.
   - The other `tmDevMode()` call sites, in tm-child-grid, tm-child-files-body, tm-details-card,
     tm-details-tabs and tm-field, would save more. I left them, as they are outside this batch.
   - Fix 1: R1-3's teardown check and the working placeholder rule measured 29.35. The card's id
     guard moved to `ngDevMode` the same way, so `/details` now measures 29.25.
4. **`@tellma/core-ui/page-header` budget raised from 1.34 to 1.39** (fix 1, R1-1). The end
   slot's direction rules measured 1.37 against 1.32, with a budgetNotes sentence.

### Open risks

- **Layout Instability and the badge.** Confirmed by the e2e run in fix 1: Chromium reported the
  slot's own box. Fix 1 runs the slot against the page's direction (see Responses, R1-1); two
  sources outside the slot remain for Ahmad.
- **Harness heuristics.** The folded harness methods find the view and Tree/List groups by their
  place in More, and Refresh as More's last ungrouped item. A future item after Refresh would
  break `refresh()` below `sm`.
- **`tmSearchHasChildren`** for an inactive row trusts `ActiveSubtreeCount` as the server keeps
  it. A stale count would show a twisty that expands to nothing.

### What reviewers should examine hardest

- The planner's `or(...)` conjunct. Plans are composed per request, and the conjunct is part of
  the statement's text, so a query and a read by parent never share a plan. Check that the
  conjunct reaches only the get-by-parent-ids path (`AdmitParentIds`).
- The fold's conditions in `tm-search-host.ts`:
  - `folding()` against `folded()`;
  - the pager's `!(compact() && selecting())`;
  - More's deferred trigger and the bulk bar's Export/Import items under More below `sm`.
- `TmReportStudio#registerActions`: Share's scoped `EnvironmentInjector` lifetime and the
  `import('@tellma/core/entity')` on press.
- The e2e geometry helpers (`rowTwo`, `tapClear`) in RTL.

### Local checks

- .NET:
  - Touched projects built, with `dotnet format --verify-no-changes` clean on all four.
  - `QueryOperationTests` (unit filter): 51 passed.
  - `StackConformanceTests` (integration filter): 103 passed, 39 skipped.
  - Whole solution (`Tellma.slnx`): built, 0 warnings, 0 errors.
- Client:
  - lint, typecheck and typecheck:emitted: pass.
  - api:check showed drift in core.details, core.search, core-testing and core-tools.eslint; api:approve was run and the four golden diffs read. They are the intended surface: `TmDetailsHeaderEnd`, the host's `folded`, `folding` and `morePage`, the harness's `hasRefreshButton()`, and `TM_LUCIDE_INDEX_MESSAGE`.
  - lint:test (tools and core-tools preset specs): 613 passed.
- ng test:
  - core: 4897 passed and 9 failed in the full run. All 9 were 4 s settle waits or 15 s timeouts, and the run overlapped api:approve. A rerun of the 6 failing files plus `tm-search-host.spec.ts` alone passed 357/357.
  - core-ui: 2857 passed. core-testing: 82. locale-ar: 13. module-gl: 8.
  - Acme client unit tests: 41 passed.
- Bundles:
  - size:check passes. Measured /details 29.34/29.5, /report-studio 12.38/12.5, /search 31.93/32, tm-search-more 1.06/1.5 and tm-search-tree-model 3.95/4.
  - The Acme Release build passes with 0 errors and 0 warnings. initialJs 244.92 (warns at 245.5), searchRoute 120.94/121, detailsRoute 92.38/93, corePrimaryFirstFrame 56.19/56.6.
- E2E:
  - lint passes on the touched files. The only failures are the untracked scratch specs, which are not in the commit. typecheck passes.
  - **Not run.** The e2e host's migrate step cannot reach LocalDB. `MSSQLLocalDB` reports Stopped and `sqllocaldb start` fails with "SQL Server process failed to start". An orphaned LocalDB `sqlservr.exe`, started 08:34, still holds the instance. It is shared by every slot, so I left it alone.
  - The touched specs still need runs on chromium and chromium-ar: search-geometry, view-toggle, centers, warm-launch, dashboard-geometry and report-geometry.
- Fix 1 (LocalDB still stuck; every e2e ran with `TELLMA_E2E_SQL=container`):
  - E2E, before any change: the six specs on chromium and chromium-ar, `--repeat-each 3 --retries 0`. 53 failed, 9 skipped, 238 passed.
    - Title-row shifts from the end slot's box: dashboard-geometry:334 ×6, warm-launch studio title rows ×12, stored report output ×3+, report-geometry:228 ×6.
    - Environmental: centers:34 ×6, and report-geometry ar 131/175/200 ×9. Cold-start chunk requests stayed pending while the service worker installed, so the page never drew.
    - Timing under load: warm-launch "within a second" medians of 1.0–1.4 s.
  - E2E, after the changes, same command: 48 failed, 9 skipped, 243 passed (29.5 m).
    - The R1-1 remainder: warm-launch studio title rows ×12, from the two sources in Responses.
    - Environmental, as before: centers:34 ×6; report-geometry ×9 (`tm-report-host` never drew); warm-launch ar report and studio tests ×4 (the service worker's shell cache timed out at 60 s); dashboard-geometry:238 ×1 (attention-row end spans 0.00001, also in the pre-change run).
    - Timing under load: warm-launch:268/314/331/360/507/943, 16 runs at 1.0–1.7 s.
    - Passing now in en and ar: the dashboard header, the stored pivot's output, the coded report's More inset, and the 360 badge test (rewritten: in create mode at 360 the end slot already takes its own line without the badge, so the test asserts the badge adds no line).
  - lint (eslint and stylelint), typecheck and typecheck:emitted: pass.
  - api:approve: only core.details changed, as R1-3 intends.
  - Unit tests:
    - core-ui page-header: 11/11. core-testing: 82/82.
    - core details/**, search host and report-studio/**: 582/583. The one failure was the studio's first test waiting 4 s for the definition on a cold start. Rerun alone, report-studio/** passed 86/86.
  - Bundles:
    - size:check: /details 29.35/29.5 before the card guard (29.25 after it), /report-studio 12.38/12.5, /search 31.93/32, tm-search-more 1.08/1.5. page-header measured 1.37 against its 1.34, so it was raised to 1.39.
    - Acme Release build: passes. initialJs 244.96 (warns at 245.5), searchRoute 120.93/121, detailsRoute 92.41/93, corePrimaryFirstFrame 56.19/56.6. It ran before the final CSS consolidation and the card guard, which only shrink.
  - tokens:check and docs:build: pass.

## Review 1

### Findings

Scope: commit f340822d, read against the five LEDGER rows, D-549/D-551, the addenda of D-530, D-518, D-524,
D-482 and D-353, the SPEC-AMENDMENTS rows, D-031, PLAN §6–§7 and the spec sections named in the brief. No build,
test or e2e was run (D-424); the pc/PC-FB26 CI run 50220415731 was skipped, so no gate result exists yet. Judged
sound, with no finding: the server half of PC-F164 (the `or(IsActive = true | ActiveSubtreeCount > 0)` conjunct
reaches only `QueryShape.AdmitParentIds` → `QueryOperation.ParentIdsAsync`; `query` keeps `IsActive = true`;
TreeText's recount sums `IsActive = 1` over `IsDescendantOf`, which includes self, and saves recount new rows, so
an inactive row with a count above 0 holds an active descendant; the access filter is still conjoined, the plan
text differs so nothing is shared with `query`, and the recipe runs for Center and Node); the client's context
rows (muted, "(inactive)"/"(غير نشط)", expandable, `IsActive` in the tree keys, picker refusal through
`shown.context`, nothing marked under `?inactive=1`, browse context rows stay in `matches` so they remain
selectable and openable); the fold's conditions (`folding()` vs `folded()`, the pager's
`!(compact() && selecting())`, More's `when menuActions().length > 0 || folded()`; a picker is unchanged since
`selecting()` needs the bulk bar, which a picker never has); deviation 2 (the `search` skeleton's row 2 is one
leading bar with no trailing group, which is the new first-load row 2); deviation 3 (`typeof ngDevMode !==
'undefined' && ngDevMode` is the codebase's prevailing guard, about 60 sites, and behaves as `tmDevMode()` did in
tests and dev builds); PC-F108 (preset rule, exported message, exact pins, catalog test, README, ARCHITECTURE.md);
the budgets against D-031 and Ahmad's grants (report-studio 11.51 → 12.38 under 12.5, tm-studio-checks 8,
/details 29.34 under 29.5, /search 31.93 under 32); and `rowTwo`/`tapClear` in RTL (both use only
direction-symmetric box arithmetic and the element's own centre).

**R1-1 (major). The unpinned title-row no-shift tests depend on row 1's end slot never changing width after it
first paints, and the slot's own box still moves when it does.**
- Where: `client/projects/core/tellma-core-ui/page-header/tm-page-header.css:140-156` (the slot is `flex: none`
  with `margin-inline-start: auto`, so its inline-start edge is the row's end minus its content width);
  `client/projects/core/tellma-core/report-studio/src/tm-report-studio.ts:147-153` (the badge as the slot's first
  item); `tm-report-studio.ts:588-600` (Share registered only once `details.status() === 'ready'`, order 40,
  after Preview's 30); tests `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/warm-launch.spec.ts:809-821`
  (both studio title-row tests, unpinned), `warm-launch.spec.ts:542` (stored report, title row no longer
  excluded) and `dashboard-geometry.spec.ts:361` (pin lifted).
- Failure scenario: `inHeader` counts any `.tm-page-header__end` source. When the create studio's checks land at
  idle, the badge is inserted first in a slot that already holds the action bar; the items keep their places,
  but the slot's box grows toward the inline start, so its starting point moves. That is exactly the case Ahmad's
  own analysis in D-524 point 2 describes as reported ("its box's start edge follows ... while its items stay
  packed at the end, and the Layout Instability API reports the box"), and D-352 recorded the same source (the end
  slot widened by the pager status) failing a no-shift test. So the open risk in the implementer notes is not
  remote: the create-studio test is likely to fail on chromium and chromium-ar whenever the checks land after the
  first frame (the old test said they sometimes do). The same mechanism applies to any change of the slot's
  content width after first paint: on the edit studio, the mode switch at record landing (view-mode items
  replaced by Save/Cancel, `tm-report-studio.ts:492`) and Share arriving on `ready` (if Preview is already drawn,
  Share's insertion after it also moves Preview itself, a visible shift); on the stored report and the
  dashboard, any action registered from the record. Whether these happen after the first painted frame can only
  be settled by running the six touched specs, which nobody has done.
- Suggested fix: run warm-launch (both studio title-row tests and the stored-report test), dashboard-geometry and
  report-geometry on chromium and chromium-ar before integrating. If the slot is reported, either (a) give row 1's
  end slot no box of its own (`display: contents`, with `margin-inline-start: auto` on its first item and the grow
  rule on the grow item), checking the narrow-width wrap still moves the actions as a group, or (b) take it to
  Ahmad as a correction of D-524 point 4's premise, with the measured source, before excusing anything in the
  test. If Share's late insertion is what moves Preview, registering Share before Preview's order (or both only
  once the record is ready) avoids it.

**R1-2 (minor). Deviation 1 contradicts the recorded amendment; the reading is sound, but the register must say
so.**
- Where: `client/projects/core/tellma-core/report-studio/src/tm-report-studio.ts:120-142`; SPEC-AMENDMENTS.md row
  "0034 §12.2 (and §12.7 if it places the badge)".
- Failure scenario: the row says the top row "is absent from `md` up". The code keeps it at `md`+ for a standard
  report's read-only notice. Spec 0034 §12.2's table never placed the notice in the top row (§12.1 only says the
  notice shows), and the ruling's stated purpose (checks finding a problem must not push the split down) holds,
  since the notice is known when the body first renders with the record. So it does not defeat the ruling, but
  the edit round would write a spec that the code contradicts.
- Suggested fix: no code change; the orchestrator records the exception in the SPEC-AMENDMENTS row ("absent from
  `md` up, except for a standard report's read-only notice") or asks Ahmad. The alternative placement, if Ahmad
  wants the row gone, is the compact header's band under row 1 (the hatch band the details frame already
  renders), not the panel, which is inert and would disable Save a copy.

**R1-3 (minor). `TmDetailsHeaderEnd` is new public kit surface with no spec row, and its teardown can clear a
successor.**
- Where: `client/projects/core/tellma-core/details/src/tm-details-extra.ts:161-168`;
  `details/src/tm-details-kit.ts:50`; `details/public-api.ts:56`; `client/api/core.details.api.md`.
- Failure scenario: (1) a distribution layout can now use `tmDetailsHeaderEnd` from `TmDetailsKit`, but spec 0031's
  kit does not list it and no SPEC-AMENDMENTS row adds it, so the edit round would leave a public API the spec
  does not describe; only the studio uses it. (2) The TSDoc says "a second takes the first's place", but when the
  first directive is destroyed after a second registered (an `@if` swapping two templates), `end.set(null)`
  removes the second's template too.
- Suggested fix: either ɵ-prefix it as internal (as `ɵTmDetailsAsideContent` is) and drop it from the kit, or add
  a 0031 kit row to SPEC-AMENDMENTS.md. In the destroy hook, clear only its own template
  (`if (untracked(end) === template) end.set(null)`), or refuse a second in development as
  `registerHeaderBand` does.

**R1-4 (minor). The harness's folded `refresh()` clicks whatever item is last when the toolbar is not folded.**
- Where: `client/projects/core/tellma-core-testing/src/tm-search-page-harness.ts:420-433`.
- Failure scenario: the fallback runs whenever `[data-tm-refresh]` is absent and More exists. Below `sm` before the
  first answer, More already holds the page's declared actions (`menuActions` lists every declared action in the
  narrowest form) and nothing is folded, so `grouped` is 0 and the harness clicks the last page action, running
  it, instead of reporting that no Refresh shows. The folded path is also untested: the unit tests click
  `'Refresh'` by label on the menu harness, never `page.refresh()` below `sm`.
- Suggested fix: take the folded path only when the toolbar is folded, which the DOM shows as a pager present and
  no Refresh button (folded = below `sm`, first answer in, nothing selected); otherwise throw. Add one unit test
  that calls `page.refresh()` at `xs` and sees a read.

**R1-5 (minor). Two of PLAN §7.1 item 4's client checks are not reported.**
- Where: "Local checks" in this file and the commit message's Tests list.
- Failure scenario: the change touches core-ui CSS (`tm-page-header.css`), new TSDoc with `{@link}`
  (`TM_LUCIDE_INDEX_MESSAGE`, `TmDetailsHeaderEnd`, `ɵTmSearchMorePage`) and a new component, but neither
  `tokens:check` nor `docs:build` is listed, so a TSDoc or token failure would first show in the CI gate.
- Suggested fix: run both for the touched packages and list them, or state why they do not apply.

### Responses

- R1-1: partly fixed; two sources remain for Ahmad. The e2e run confirmed the slot's own box was reported. Row 1's end slot now runs against the page's direction (`direction` flipped, `row-reverse`, children take the page's direction back), so its start edge stays at the row's end and items arriving after the first frame grow it from an edge the API does not track. This keeps the slot one box, so it still wraps as a group. Also fixed: the details title's placeholder drew the h1 8 px tall, because its selector lost to the skeleton's encapsulated line display. The dashboard header and stored-pivot tests now pass in en and ar. Two sources remain outside the slot's box, with no test loosened:
  - (a) The edit studio. The crumb's label is the report's title, which lands with the record. The back link widens from 22 to about 178 px, and the h1 moves from 44 to about 200 px (1012 to 887 in ar). Shift 0.0014.
  - (b) The create studio. Preview (order 30) registers when the hatch layout mounts, after the bar has drawn Save and Cancel (10, 20), so Save and Cancel move 102 px toward the start (94 in ar). Shift 0.0006 (0.0005 in ar). Putting Preview and Share ahead of Save would push Save into More below `sm`, where only two primaries show.
  - Each needs a ruling: a crumb known before the record (or a constant label), and where or when Preview registers.
- R1-2: kept as built: the read-only notice stays in the top row at `md`+. It is still listed under Deviations (1).
- R1-3: done. The directive is now `ɵTmDetailsHeaderEnd`: out of `TmDetailsKit`, exported for the report studio, golden updated by api:approve (diff read: the class removed and `TmDetailsKit` shorter by one). Its destroy hook clears the slot only while the slot still holds its own template. A new kit test swaps two templates and checks both orders.
- R1-4: done. More's trigger marks itself `data-tm-folded` while the page's actions are folded. The harness's `refresh()` presses the visible Refresh, or More's folded item when the trigger carries the mark, and otherwise throws "The search page shows no Refresh.". A new host test holds the first read, so More holds only the page's own actions, and expects the rejection with no new request. A second test refreshes through the folded item.
- R1-5: `tokens:check` OK (1369 stylesheets). `docs:build` exit 0, with the generated files unchanged.

### Fix 2 (D-555: the R1-1 residual sources pinned)

- Pins: warm-launch's two studio title-row tests now declare `test.fail()` in both projects, because both failed in both projects in every run. Before the pin applies, each test checks that every title-row source is a known one: the crumb and the title for the edit studio, and drawn actions in the end slot for either studio. The edit studio also allows the late action, because it was seen there once (in ar). Any other source fails the test as before. No bound changed. The panel-and-preview tests and the other title-row tests stay unpinned.
- The "after" run's 48 failures were rerun by cause: `--workers 1 --retries 0`, container SQL. The machine was loaded throughout: CPU sampled at 23–100%, mostly 30–100%, with pc3 and pc4 running e2e.

| Test | Project | Failures in the after run | Failure line | Cause | Alone |
|---|---|---|---|---|---|
| warm-launch: the studio of a stored pivot draws its title row… | chromium ×3, chromium-ar ×2 | 5 | the page shifted: `h1…tm-details__title` and `span.tm-page-header__back` | Pinned source (a): the crumb's label is the report's title and lands with the record | fails as pinned (expected failure), en and ar |
| warm-launch: the studio of a new report draws its title row… | chromium ×3, chromium-ar ×3 | 6 | the page shifted: two `button.tm-page-action-bar__button` in `.tm-page-header__end` | Pinned source (b): Preview registers after Save and Cancel are drawn | fails as pinned (expected failure), en and ar |
| centers: opens as a tree of the sample centers… | chromium ×3, chromium-ar ×3 | 6 | `getByRole('treegrid')` not visible within 5 s | The tree's chunks reach the page through the service worker's first install at about 5 s after the cold navigation. Not one of the pinned sources | **reproduces**: 4 of 4 alone, and 4 of 4 in the final run. See below |
| report-geometry: 131 (ar ×2), 175 (en ×1, ar ×3), 200 (ar ×3) | both | 9 | `main tm-report-host` not found within 15 s | Cold-start chunks wait behind the worker's install under load | passed |
| dashboard-geometry: the tiles keep their boxes… (238) | chromium | 1 | a 0.000013 shift of three `span.tm-attention-row__end` | Load. Also in the pre-change run | passed |
| warm-launch "within a second": 268 (en ×1, ar ×2), 314 (en ×2, ar ×1), 331 (ar ×2), 360 (ar ×1), 507 stored and credit "shows" (ar ×4), 943 (ar ×3) | both | 16 | medians of 1.0–2.2 s against 1 s | Load | passed |
| warm-launch: 507 stored "draws" (ar), 507 credit "draws" (ar), 507 credit "shows" (ar), 799 new report panel (ar), 816 stored pivot title row (ar) | chromium-ar | 5 | the service worker cached its shell group (60 s) | Load | passed (the credit "draws" test also passes its More inset check now) |

The 48: 5 + 6 + 6 + 9 + 1 + 16 + 5.

- centers: the test body, the specs' support and the client bundle are the same as platform-core's. The only difference that changes its result is this batch's server change to the Active-only read by parent.
  - With platform-core's four query files swapped in, the same test from this worktree passed 1 of 1. Run from the platform-core checkout against this worktree's client bundle, it passed 2 of 2.
  - With this batch's files, it failed 4 of 4 alone.
  - A timing probe measured the treegrid appearing 4.97 s after the navigation with platform-core's server and 5.6 s with this batch's. In both, the tree chunks came from the worker at 4.8–5.4 s, and the root read itself took 98 ms against 244 ms on the server.
  - I have not found why the batch's server delays the page by about 0.6 s. Nothing in the read's answer differs for the sample centers. The test's 5 s bound is unchanged.
- Final run of the six specs: chromium and chromium-ar, `--repeat-each 2 --retries 0 --workers 3`, CPU at 60–100%. 189 expected, 6 skipped, 5 unexpected (19.8 m).
  - The 189 expected include the 8 pinned studio title-row runs, which failed as pinned.
  - Unexpected: centers ×4 (above), and warm-launch:331 in ar ×1 (a 60 s timeout waiting for the search page's chrome; load).

## Integrate

- Follower behind PC-FB27 (D-552).
  - First merge: origin/platform-core at ae2c5d03, then the leader origin/pc/PC-FB27 at fff47c50.
  - The leader's head then moved, so I merged again: origin/platform-core at 270ca207, then the leader at **cc1f1520** ('PC-FB27: integrate (CI fixes 2)').
  - The re-merge brings only `details-files.spec.ts` and plans/ files.
- Conflicts: none. All four merges were clean.
- Checks on the tree with the leader at fff47c50, each rerun where the re-merge touched it:
  - .NET: Tellma.Core.Abstractions, Tellma.Core, Tellma.Core.Testing, Tellma.Core.AspNetCore, Tellma.Core.Tests and Tellma.Core.AspNetCore.Tests each "Build succeeded", 0 warnings, 0 errors.
  - Client: lint, typecheck and typecheck:emitted pass. lint:test: 613 passed.
  - api:check passes on the rebuilt dist (124 goldens).
    - Its first run, before the build, reported drift in core-testing.e2e: the dist was stale and lacked the merged `tmPolledBootFacts`. No golden changed.
  - ng test: core-ui 2859, core-ui:test-csp 4 (isolated), core-testing 86, core 4909. All passed.
  - size:check passes. Ahmad's budgets did not rise: /details 29.25/29.5, /search 31.93/32. Also /report-studio 12.38/12.5, tm-search-tree-model 3.95/4, tm-search-more 1.08/1.5 and page-header 1.37/1.39.
  - Acme Release build: 0 errors, 0 warnings.
  - Acme E2E typecheck passes, rerun after the re-merge. Prettier passes on every tracked file, including the re-merged `details-files.spec.ts`. The package's lint script also flags two untracked scratch specs, which are not part of the branch.
  - E2E on chromium (search-geometry, view-toggle, centers, warm-launch; `--repeat-each 1 --retries 0 --workers 3`, container SQL, CPU 19–100%): 36 passed and 1 failed.
    - The failure is centers' "opens as a tree" (the treegrid is not visible within 5 s), the finding on record as D-557.
    - The two pinned studio title-row tests failed as pinned.

## CI fixes 1

- Integrate CI run 50260283967 on 0bfa67f2 failed one test in build-test, on both ubuntu and windows: `WireSnapshotTests.The_development_openapi_document_matches_its_snapshot`.
  - Cause: the `IncludeInactive` XML doc on `ParentIdsRequest` was reworded for the Active-only read by parent, and that doc text feeds the OpenAPI description.
  - The new wording is intended and accurate. Without the flag, the read by parent keeps an inactive row only when it holds an active row, the `IsActive = true or ActiveSubtreeCount > 0` conjunct.
  - In the Acme document, the schema is referenced only by `/{tenantId}/api/web/centers/get-by-parent-ids`.
- Fix: the snapshot was regenerated with `TELLMA_UPDATE_GOLDENS=1`, as the test class documents. No hand edits.
  - The diff is one line in `Snapshots/web.json`: the `ParentIdsRequest.includeInactive` description.
  - `contracts.json` was rewritten unchanged.
- No other snapshot carries the old text. The repo-wide grep finds the tree wording only there; the other "whether inactive rows are included" hits are the query and export requests, which are unchanged.
- Checks:
  - `WireSnapshotTests` without the variable: 3/3 passed.
  - The Acme web tests project: "Build succeeded", 0 warnings, 0 errors.
  - `dotnet format --verify-no-changes` exits 0 on that project and on Tellma.Core.Abstractions.
- origin/platform-core had not moved (270ca207), so there was nothing to merge.
