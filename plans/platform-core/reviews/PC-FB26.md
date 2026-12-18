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
  kit directive `TmDetailsHeaderEnd` (`ng-template[tmDetailsHeaderEnd]`). The frame projects it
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
   other place. It is known when the record lands, not later. Flagged for the orchestrator.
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

### Open risks

- **Layout Instability and the badge.** The badge's arrival at the start of the end slot grows
  the slot's box toward inline-start. Nothing drawn moves, but Chromium may still report the
  slot's span as a shifted source. The unpinned create-studio title-row test in warm-launch is
  the check.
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
