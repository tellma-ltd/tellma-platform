# PC-FB09: dangling style tokens, region sample date, Arabic line announcement, restricted centers tree, non-queryable columns

## Implementer notes

PC-FB09 is a fix batch (D-517) of five items: PC-F206, PC-F211, PC-F148, PC-F123 and PC-F119. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. All five are fixed in
commit 1 on `pc/PC-FB09`, with two limits. PC-F123's root cause is in the test environment, not in
the search host (see below). **PC-F119 is partly held**: the column member, its plan and search
handling, tests and docs land, but the Notifications page's `Type` column does not set it yet.
Declaring it there adds about 6 bytes (gzip) to the `@tellma/core` primary, which sits 2 bytes
under its 58.1 KB budget (59,492 of 59,494 bytes) without it. The brief forbids raising a budget, so that
one line waits for an orchestrator decision.

### What was built

**PC-F206: `var(--text-primary)` and other tokens no theme emits** (product and the token gate)

- Root cause: `tokens:check`'s dangling-var gate (`client/tools/tokens/check.mts`,
  `client/tools/tokens/css-refs.mts`) scanned only `.css` files. Components that keep their styles
  inline in the `.ts` source (`styles: [...]`) were never checked, so a read of a token that no
  theme emits went unnoticed. An unresolvable `var()` with no fallback makes the whole declaration
  invalid at computed-value time, so the colour or size silently fell back to the inherited value.
- Gate: step 3 now scans every `projects/**/*.{css,ts}` source (not `*.spec.ts`, not the tokens
  package itself, not `node_modules`/`dist`). `css-refs.mts` gains:
  - a read whose name is built from a template (`var(--tm-x-${kind})`) is a **prefix** read: it
    passes when some known name starts with it;
  - `tmBoundVars(source)` collects the names a component **binds** itself (`[style.--name]` in a
    template, `style.setProperty('--name', …)` in code, both possibly with a template suffix), and
    a read of a bound name or prefix passes in any scanned file;
  - messages name what was searched: "no token emits", or for `--tm-*` "no scanned stylesheet
    declares and no component binds".
  - Tests: `client/tools/tests/css-refs.spec.mts` (15 tests: prefix reads, bound names, a bound
    name read elsewhere, a bound prefix, borrowed names in inline styles, the new messages).
- The extended gate found 15 dangling reads; all are fixed to the emitted token of the same role:
  - `--text-primary` → `--text-body`: `report-studio/src/tm-studio-preview.ts` (the item),
    `dashboards/src/tm-dashboard-gallery.ts`, and the showcase's
    `internal/showcase/src/app/grid/grid-custom-editor-story.ts` (was `var(--text-primary, currentColor)`).
  - `--text-default` → `--text-body`: `details/src/tm-details-frame.ts`, `details/src/tm-field.ts`,
    `admin/src/settings/tm-setting-field.ts`, `admin/src/settings/tm-settings-layout.ts`,
    `admin/src/access/tm-user-access-body.ts`.
  - `--text-danger` → `--error`: `dashboards/src/tm-widget-dialog.ts`.
  - `--color-text-muted` → `--text-muted` and `--font-size-sm` → `--text-sm`:
    `search/src/tm-search-drill-row.ts`; `--font-size-sm` → `--text-sm` and `--surface` →
    `--surface-card`: `reports/src/tm-report-host.ts`.
  - `--control-height-md` → `--field-height`: `sharing/src/tm-share-dialog-body.ts`.
  - `--surface-default` → `--surface-card`: `admin/src/emails/tm-email-body.ts` (the view; the
    frame keeps `--surface-paper`, white in both themes).
  - `var(--surface-sunken, var(--surface-raised))` → `var(--surface-sunken)`:
    `support/src/tm-support-dialog.ts` (`--surface-raised` is never emitted; the outer name is).
  (Paths under `client/projects/core/tellma-core/` unless noted.)
- `pnpm run tokens:check` is green (1364 files scanned). The tokens README
  (`client/projects/core/tellma-core-ui-tokens/README.md`) and `check.mts`'s header say what the
  gate now scans.

**PC-F211: the region sample could not tell day-first from month-first** (product,
`client/projects/core/tellma-core/admin/src/locale/tm-locale-options.ts`, `tm-locale-fields.ts`)

- Root cause: `tmRegionSample` formatted today's date, so on any day whose day equals its month
  (12/12, 3/3, …) every region's sample read the same and the option could not show its order.
- Fix: a fixed `SAMPLE_DATE`, 21 August 2025 at noon UTC, formatted in UTC. Its day (21) is above
  12, so it cannot be read as a month, and it differs from the month and from the year's last two
  digits in the Gregorian, Persian, Hijri, Buddhist and Ethiopic calendars, so day, month and year
  are told apart in every calendar a region can default to. `tmRegionSample(locale)` lost its
  `today` and `timeZone` parameters; `tm-locale-fields.ts` stopped computing them.
- Test (`tm-locale-fields.spec.ts`): "write the samples' date on a day that tells month-first
  regions from day-first ones, whatever today is" fakes today to 12 December 2026 and expects
  US `1,234.5 · 08/21/2025` and GB `1,234.5 · 21/08/2025`. The Arabic tests pin
  `٢١/٠٨/٢٠٢٥` (SA) and `21/08/2025` (AE).
- Acme e2e (`my-settings.spec.ts`): the region pick no longer needs the 12/12 workaround constant;
  it picks the first offered region whose sample date differs from the default region's.

**PC-F148: Arabic announced a nameless line by its bare id** (product,
`client/projects/core/tellma-core/details/src/tm-details-restore.ts`)

- Root cause: the restore decided whether a row had a name of its own by comparing its display
  name with `String(id)`. A nameless row's display name is its id formatted in the locale's digits,
  so in Arabic `١٠٥` never equalled `105`, and the page announced "عرض ١٠٥" (Showing {name}) where
  spec 0031 §14 wants "Showing line 105".
- Fix: the line's id is written in the locale's digits first (each Latin digit through
  `Number(digit).toLocaleString(locale)`, the active `TmLocalization.locale`, which is the locale
  the display names format with), and the name is compared with that. A nameless row's display
  name is exactly that text, so the comparison holds in any digits, and "Showing line {id}" reads
  `عرض السطر ١٠٥` in Arabic, matching the rest of the page. (A first version compared with a
  second display name built from the key alone and formatted through `tmFormatNumber`; it put the
  restore chunk 0.02 KB over its 2 KB budget, so it was cut to this.)
- Tests (`tm-details-restore.spec.ts`): an Arabic nameless line announces `عرض السطر ١٠٥`; a
  named row (a declared `displayName`) announces `Showing Huda`.
- Acme e2e (`details-paging.spec.ts`): the Arabic known-gap branch is removed; both projects
  assert `text.showingLine(...)`, the id in Arabic-Indic digits for Arabic.
  `support/details.ts`'s `showingLine` takes `number | string`.

**PC-F123: the centers tree stayed busy for a restricted reader** (Acme e2e,
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/entity-access.spec.ts`)

- Repro with a trace (`--trace on`, chromium-ar). The tree's read (`get-by-parent-ids`) answered
  200 with no rows in about 320 ms. The region stayed `aria-busy="true"` because `#load` also
  awaits the tree model's and tree grid's chunks and the page return's chunk, imported beside the
  read. None of those three chunks was fetched by the page. The trace shows the service worker
  activating and claiming the page just before the read went out. It then fetched the app's 300-odd
  chunks one at a time in alphabetical order (the tree model's `chunk-7TD4…` about 2 s later, the
  return's `chunk-H9S8…` about 4 s later), and the page's own requests waited behind that.
- Root cause: on a localhost scope, the Angular service worker (`ngsw-worker.js`,
  `scheduleInitialization`) runs its full prefetch **before** it answers any fetch. A production
  scope runs that prefetch at idle instead. So on a cold e2e boot, any lazy chunk requested after
  the worker claims the page waits for the whole prefetch: about 5 s on Windows, often less on
  Linux, and more under load. That very likely also explains the >15 s list case the ledger row
  records for both roles under four workers; I did not reproduce that one. The
  restricted reader was not the cause. Its tree is simply the case that asserted a 3 s settle.
  `home.spec.ts`, `keyboard-errors.spec.ts` and others already document this and block the worker.
- Fix: `entity-access.spec.ts` blocks the worker for the whole describe
  (`test.use({ serviceWorkers: 'block' })`, with the suite's standard comment). The pin's `fixme`
  is gone; it asserts the region settles within 3 s, that the tree grid shows, and that the tree's
  no-data state shows the Arabic "لا يوجد شيء هنا بعد" (the reader reads no root, so the browse
  tree is empty: spec 0030 §16.2 prunes rows whose parent is not kept).
- No search host change: the host's busy state is right (it covers the read and the code the
  rows need). No unit test, since the product has no fault to pin.
- `?list=1`: kept in `entity-access.spec.ts`. The restricted reader's tree is empty by design, so
  the readable centers and their columns show only in the list. `path-picker-rtl.spec.ts`'s
  `?list=1` belongs to a different user and is not a PC-168 workaround, so it is left alone.

**PC-F119: a column could not turn sorting and filtering off** (product,
`client/projects/core/tellma-core/src/entity/tm-entity-declaration.ts`, `entity/src/tm-select-plan.ts`,
`search/src/tm-search-canonical.ts`)

- `TmColumnInput`'s `{ path, … }` form gains `queryable?: false`. A column declared with it is still
  read and shown, but its plan column has `filter: null` and `orderBy()` returns `null`. So the grid
  header takes no sort and no filter button, and a URL order or `f.` filter naming it drops as an
  invalid value. `TmPlanColumn` reads the flag from its input (`TmQueryableInput`, a local view of
  the member) in its constructor for the filter and in `orderBy` for the order.
- `tmSearchColumnPlan` (the URL's order and filters, the request's column filters, the filters
  popup) now plans a key through the declared column input (`tmSearchColumnInput`) instead of the
  bare key, so it honours the declaration as the shown columns already did.
- **Held: the Notifications page's `Type` column** (`src/attention/tm-attention-page-declarations.ts`)
  does not set `queryable: false` yet. The `@tellma/core` primary measures 59,492 bytes at this
  commit (none of its JavaScript changes in this batch) against a 59,494-byte ceiling; with the property it measured 59,500.
  Moving the property within the object, and other rewrites of the declaration (a shared loader for
  the five `import()`s, a template literal without `String()`), measured the same or larger. Once
  the budget allows, the change is that one line plus a declaration test.
- That file is left byte for byte as it was, including its comment that "a column's inputs cannot
  say yet". Rewording the comment alone moved the measure from 59,492 to 59,496 bytes: the FESM
  keeps comments, so a comment edit very likely changes the hashed names of the lazy chunks the
  primary imports. With 2 bytes of headroom, that noise is enough to fail the gate. The cell's own
  header comment (`attention-pages/src/tm-notification-text-cell.ts`, another entry point) now
  says the column does not declare it yet.
- Tests: `tm-select-plan.spec.ts` (a scalar and a navigation declared not queryable: still
  selected, no filter, no order); `tm-search-resolve.spec.ts` (a URL order and filter on such a
  column drop as invalid values); `tm-search-host.spec.ts` (its header has no sort and no filter
  button, the other column's has both).
- Docs: the core README's select-plan section; `TmColumnPlan.filter`/`orderBy` TSDoc. API golden
  updated (`api:approve`).

### Deviations

1. **PC-F211, spec 0032 §4.2:** the region sample formats a fixed date (21 August 2025), not
   "today's date". On a day whose day equals its month, today cannot show the region's order.
2. **PC-F119, specs 0029 §2 / 0030 §2.1:** `TmColumnInput` gains `queryable?: false`, which the
   specs' column input shape does not list; spec 0028 §10.2 asks for a non-sortable,
   non-filterable column and there was no way to declare one.
3. **PC-F123:** fixed in the e2e spec, not in the tree/search host as the row expected; the root
   cause is the Angular worker's localhost prefetch, which a production scope does not run.
4. **PC-F148, spec 0031 §14:** "Showing line {id}" writes the id in the locale's digits
   (Arabic-Indic in Arabic); the spec's example is English only.
5. **PC-F206 scope:** the dangling-var gate now covers component sources, and the 14 other
   dangling reads it found are fixed in this batch.
6. **PC-F119, spec 0028 §10.2 (held, not a design deviation):** the Notifications page's `Type`
   column still sorts and filters by the raw type key, because declaring `queryable: false` on it
   would put the `@tellma/core` primary about 6 bytes over its budget (see above).

### Open risks and follow-ups (not fixed here)

- **Budgets at zero headroom.** `@tellma/core` primary is at 59,492 of 59,494 bytes (unchanged by
  this batch, and moved by a few bytes by comment edits alone), and `@tellma/core/entity` is at 15,360 of 15,360 bytes after the `queryable` handling
  (it was about 15,392 with a first version that kept a private flag; the shipped version reads the input
  instead). The details restore chunk is at 1.966 of 2 KB. Any later growth in the primary or
  `/entity` fails the gate.

- **Reads of unemitted names behind a fallback.** The gate accepts any read that carries a
  fallback, so these still name tokens no theme emits and always render their fallback:
  `var(--text-danger, var(--text-body))` (`support/src/tm-diagnostics-panel.ts`,
  `support/src/tm-support-dialog.ts`: error text in the body colour, likely meant `--error`),
  `var(--text-md-font-size, 14px)` (the same two files), `var(--control-height-sm, 28px)`
  (`admin/src/settings/tm-setting-field.ts`, likely `--field-height-sm`),
  `var(--font-heading-sm, inherit)` (`search/src/tm-search-columns-form.ts`,
  `tm-search-filters-form.ts`) and `var(--surface-raised, transparent)` in five showcase grid
  stories. Left alone: each changes what renders (and may move screenshot baselines), so it wants
  its own row; the gate could also be taught to flag them.
- **RTL bug, `reports/src/tm-report-host.ts`:** `.tm-report-host__slow` centres with
  `inset-inline-start: 50%` and `translateX(-50%)`, which is off-centre in RTL (the inline start is
  the right edge there). Not touched.
- **The worker's localhost prefetch elsewhere.** Every Acme spec that does not block the worker
  can wait up to seconds (more under load) for any lazy chunk after a cold boot. Specs with tight
  timing waits should block it (as entity-access now does), or the e2e host could serve the app on
  a scope the worker does not treat as localhost. That is a suite-wide decision.
- **Restricted readers and browse trees.** A reader who reads no root sees an empty tree with
  "Nothing here yet" even though readable rows exist below unreadable parents. That is spec 0030
  §16.2 as written; showing those rows as roots would need a spec decision (and the server's
  `includeRoots` to change).

### Local checks

- Client: `pnpm run lint`, `typecheck`, `typecheck:emitted`, `lint:test`, `tokens:check` (1364
  files), `api:check` (core.api.md approved after reading the diff: the one new member),
  `size:check` (after `pnpm run build` and a final `ng build core`).
- Unit: `ng test core` for `tm-select-plan`, `tm-search-resolve`, `tm-search-host`,
  `tm-details-restore`, `tm-locale-fields` and `tm-attention-page-declarations` (242 passed); the
  tools' `css-refs.spec.mts` (15 passed); Acme unit tests (41 passed, run with a local runner
  config that moves Vitest's browser port, D-490).
- Acme: E2E package lint and typecheck; Release build within every budget (initialJs 245.29,
  searchRoute 120.75, detailsRoute 92.54, corePrimaryFirstFrame 56.53).
- E2E (`TELLMA_E2E_SQL=container`): `entity-access`, `details-paging` and `my-settings` on chromium
  and chromium-ar, `--repeat-each 3`; the PC-F123 repro with `--trace on` before the fix.

### What reviewers should examine hardest

- `css-refs.mts`'s prefix and bound-name rules: that they cannot hide a real dangling read (a
  prefix passes only when a known name starts with it or it extends a bound prefix).
- `tm-details-restore.ts`'s comparison: that `Number(digit).toLocaleString(locale)` writes the
  same digits as the display names' `tmFormatNumber(value, locale, { grouping: false })` for every
  locale the app can hold (a digits override travels in the locale's `-u-nu-` extension), and
  string keys (digits in them are localized too; such an id is never a bare display name).
- `tmSearchColumnPlan` routed through the declared input: any caller that relied on the bare key's
  plan (a declared `select` now planned with a URL key, under `source: 'url'`).
- The F123 diagnosis: the trace evidence above, and whether blocking the worker for the whole
  `entity access` describe is the right scope.

## Review 1

Scope: commit 1 (27d1e48a) only, read against the five LEDGER rows, D-517, D-527, spec 0023 (tokens),
0024 (service worker), 0028 §10.2, 0029 §2, 0030 §2.1/§9/§10, 0031 §14, 0032 §4.2, PLAN.md §6-§7 and the
WATCHLIST sections for 0023-0032. Nothing was built or run (D-424); claims that only a run can settle
are marked as such.

Verdicts on the five fixes and the six deviations:

- **PC-F206** (deviation 5): sound. The `.ts` scan, the prefix rule and the bound-name rule cannot
  pass a whole-name read that no token emits, no file declares and no component binds; a prefix read
  passes only when some known name or bound prefix starts with it, and the one template-built
  `setProperty` binding in the tree (`--tm-brand-`) is narrow, so no bound prefix whitelists a family
  such as `--tm-`. Every one of the 15 repointed names was checked against
  `tellma-core-ui-tokens/css/tellma-default.css` (`--text-body`, `--error`, `--text-muted`, `--text-sm`,
  `--surface-card`, `--surface-sunken`, `--field-height` are all emitted) and each keeps the original
  role (`--error` is already the text colour for errors in 41 places). No pixel baseline covers the
  touched components (the only `toHaveScreenshot` suite is report-visual's chart and pivot).
- **PC-F211** (deviation 1): sound, and the LEDGER row itself proposes a fixed date. 21 August 2025
  reads 21/08/2025 (Gregorian), 30/05/1404 (Persian), 27/02/1447 (Umm al-Qura), 21/08/2568 (Buddhist)
  and 15/12/2017 (Ethiopic): the day exceeds 12 (and 13) in each, so the order always shows. The unit
  test fakes 12 December and would fail on the old "today" code.
- **PC-F148** (deviation 4): sound. `Number(digit).toLocaleString(locale)` goes through the same
  `Intl.NumberFormat(locale)` as `tmFormatNumber`/`localDigits` with the same `TmLocalization.locale`,
  so a nameless row's name and `line` agree for every numbering system, `-u-nu-` overrides and the
  `-x-` fallback tags included; ids are integers or decimal text (`idKey`), so no letter-bearing key
  reaches the comparison. Writing the id in the page's digits follows 0024 §7.9's numbers rule.
- **PC-F123** (deviation 3): the diagnosis holds. In the installed `ngsw-worker.js`,
  `ensureInitialized` awaits `initialize()`, which awaits `scheduleInitialization`, which runs
  `initializeFully()` inline when `isLocalhost(scope)` (lines 1917-1919, 2011-2021) and at idle
  otherwise; the Acme origin is `https://localhost:{port}`. So every fetch after a cold activation
  waits for the full prefetch on localhost only, and blocking the worker in this describe is the
  established suite pattern (14 other specs). D-011 is respected for this test. See R1-4 for the part
  of the row that is closed on inference.
- **PC-F119** (deviation 2): the member is well shaped (`queryable?: false`, path form only), honoured
  in the plan, the URL's order and filters, the request, the filters popup and the grid header, and
  each path has a test that fails without it. The 0029 §2 / 0030 §2.1 shape gap is a genuine spec
  omission (0028 §10.2 asks for a column neither sortable nor filterable and gave no way to say so);
  it should go to Ahmad as a spec update. Deviation 6 (the held Notifications line): see R1-1.
- **Budgets:** none was raised in this commit (`./entity` 15, `tm-details-restore` 2, primary 58.1 in
  `tellma-core/package.json`). The gate fails only on `gzipped > kb`, so a measure exactly at a ceiling
  passes. Whether `/entity` is truly at 15,360 bytes (a figure that may be a 15.00 KB display times
  1024, i.e. anywhere in 15,355-15,360) and the restore chunk at 1.966 KB can only be settled by
  `size:check`; the pc/PC-FB09 CI run is the arbiter.

### Findings

**Blocking:** none.

**Major**

- **R1-1 (PC-F119 held part; the hold's premise is gone).** `client/projects/core/tellma-core/src/attention/tm-attention-page-declarations.ts`
  (the Notifications `Type` column) still sorts and filters by the raw type key, so the user-facing
  rule of spec 0028 §10.2 that the row exists for is unmet. The hold rests on the core primary's
  58.1 KB ceiling, but D-527 (ruled 2026-12-15, after this branch was cut from 4442e2d0) raises that
  ceiling to 58.2 KB, landing with PC-F218. Failure scenario: PC-FB09 integrates, PC-F119 is marked
  done, and the Notifications page keeps offering a sort and a filter on its Type column, whose
  order and matches follow keys the user never sees. Fix: once PC-F218's 58.2 ceiling is on
  platform-core, merge it into pc/PC-FB09 in fix1 (or, if the orchestrator sequences it the other
  way, as a follow-up row), add `queryable: false` to the Type column, reword the declaration's and
  `attention-pages/src/tm-notification-text-cell.ts`'s header comments, and add the declaration test.
  Note that PC-F218 also needs about 0.01 KB of the same 0.1 KB. Until then PC-F119 must stay open in
  the LEDGER (not `done`).

**Minor**

- **R1-2 (spurious column-drop telemetry from a declared `select`).** `client/projects/core/tellma-core/search/src/tm-search-canonical.ts:125`
  now plans a URL key through the declared input, `select` included. `tmSelectPlan` reads each
  `select` path with `read()` (`entity/src/tm-select-plan.ts:400-401`), which pushes an `unknown` or
  `unreachable` drop for any path the user cannot read and reports it as `tm.entity.column-dropped`.
  `tmSearchCanonical` calls `columnFilters`/`keptOrder` with the non-quiet setting on every state
  change (`tm-search-change.ts:116,130,177,234`, `tm-search-host.ts:2056`, `tm-search-resolve.ts:231`).
  Failure scenario: a reader who can read a custom-cell column but not one of its `select` paths sorts
  or filters by it; each canonicalization emits an extra drop under `source: 'url'` for a column the
  URL named correctly, duplicating the drop the shown-columns plan already reported under its own
  source and skewing the drop telemetry. Fix: plan with only what the order and filter need, e.g.
  `{ ...input, select: undefined }` when the declared input is an object (or carry just `queryable`),
  and add a resolve test with a declared `select` naming an unreachable path that expects no extra
  drop.
- **R1-3 (touched tests not run, PLAN.md §7.1 item 4).** The `tmSearchColumnPlan` change reaches
  `search/src/tm-search-request.ts:185,246` (the request's column filters and `orderOf`, including
  the declaration's own `orderBy`, which is now planned through the declared input too), but
  `tm-search-request.spec.ts` is not in the run list; `docs:build` is not listed either, though public
  TSDoc changed (`TmColumnInput.queryable`, `TmColumnPlan.filter`/`orderBy`). Failure scenario: a
  request-shape regression or a docs build break surfaces only at the integrate gate. Fix: run
  `ng test core` on `tm-search-request.spec.ts` (and `tm-search-columns.spec.ts`, which reads plan
  columns) plus `docs:build`, and list them in the fix1 commit.
- **R1-4 (PC-F123's list case closed on inference; suite-wide exposure untracked).** The LEDGER row
  also records the centers list region (`/1/centers?list=1`) staying busy past 15 s, three times,
  for both the restricted reader and the administrator under four workers, and asks that the results
  region's busy state be covered generally. The notes say that case is "very likely" the same worker
  prefetch but was not reproduced, and the commit's only e2e change is one describe in
  `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/entity-access.spec.ts:63`. Failure scenario:
  any Acme spec that does not block the worker and asserts a few-second settle after a cold boot
  flakes under load in CI (the same mechanism), which D-011 forbids tolerating, and no row tracks it.
  Fix: either reproduce the list case with a trace and confirm it, or keep it as an explicit residual;
  and have the orchestrator open a LEDGER row for the suite-wide decision the notes raise (block the
  worker by default in the Acme fixture and opt in where a spec tests it, or serve e2e on a scope that
  `isLocalhost` does not match).

### Responses

- **R1-1 — fixed.** `client/projects/core/tellma-core/package.json` raises the primary's ceiling
  from 58.1 to exactly 58.2 KB, with a `budgetNotes` entry citing D-527 (measured 59,501 bytes
  with the line and its comment against 59,492 without, +9 bytes; PC-FB10 makes the same raise, so
  whichever lands second keeps one). The Notifications `Type` column now declares
  `queryable: false`, and both header comments (the declaration's and
  `attention-pages/src/tm-notification-text-cell.ts`'s) say it neither sorts nor filters. Tests:
  `tm-attention-page-declarations.spec.ts` asserts the declaration, and a new
  `tm-search-resolve.spec.ts` case resolves `/17/notifications?f.Type=eq:Job&order=Type:desc`
  against the core feature's merged declaration (read through `TM_APP_DECLARATIONS`) and expects
  both to drop as invalid values, so the column no longer sorts or filters. The grid header's
  missing sort and filter button for such a column is covered by the existing
  `tm-search-host.spec.ts` case. This closes deviation 6, and PC-F119 is complete.
- **R1-2 — fixed.** `tmSearchColumnPlan` (`search/src/tm-search-canonical.ts`) no longer plans the
  declared input whole. It plans the bare key, or `{ path, queryable: false }` when the declaration
  says so, so a cell's own `select` paths never reach the order or filter plan. New resolve test:
  a reader of customers without currencies, a declared `{ path: 'Name', select: ['Currency.Name'] }`,
  and `?f.Name=contains:noor&order=Name:desc`. Both are kept, and no `source: 'url'` drop is
  reported. Against the commit-1 planning, the test fails with two such drops.
- **R1-3 — run, nothing found.** `ng test core` over `tm-search-request.spec.ts` and
  `tm-search-columns.spec.ts`, beside the other touched suites (8 files, 283 tests, all passed),
  and `pnpm run docs:build` passes.
- **R1-4 — response only.** Agreed: the list case was closed by inference. I did not reproduce it
  with a trace, so it stays a residual. Its symptom (a cold boot's lazy chunks waiting behind the
  worker's localhost prefetch, longer under four workers) fits the mechanism the PC-F123 trace
  showed, and nothing in the search host's busy state was found at fault. The suite-wide exposure
  (any Acme spec that does not block the worker and asserts a short settle) is now tracked by the
  LEDGER row the orchestrator opened. This batch changes only `entity-access.spec.ts`.
- **fix1 checks:** client lint, typecheck, typecheck:emitted, docs:build, build, size:check (primary
  59,501 bytes, `/entity` 15,360, restore chunk 1.97 KB), api:check; `ng test core` over the eight
  touched suites (283 passed; `tm-search-resolve` again after its last edit, 31 passed); Acme Release
  build within its budgets (initialJs 245.28, searchRoute 120.78, detailsRoute 92.53,
  corePrimaryFirstFrame 56.54); e2e entity-access, details-paging, my-settings and attention-jobs on
  chromium and chromium-ar, `--repeat-each 3`: 84 passed, 30 skipped. The skips are
  attention-jobs' existing fixmes, its Notifications page selection test among them, so no e2e opens
  the Notifications page.
