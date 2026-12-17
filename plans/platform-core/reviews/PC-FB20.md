# PC-FB20: Details New feedback; search chunk-error view; General settings step-up e2e; expression-editor filter probe; Windows tab-visibility probe

## Implementer notes

PC-FB20 is a fix batch of five items (D-517): PC-F146, PC-F225, PC-F227, PC-F158 (probe only)
and PC-F224 (probe only). None has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and
the brief. All five are in commit 1 on `pc/PC-FB20`. None was dropped.

### What was built

**PC-F146: the toolbar's New shows in its click's frame**

- `details/src/tm-details-frame.ts`: the page's progress bar is active over a held record, as
  before, and now also while the `create` action runs (`running().has(ids().create)`), that is
  from New's click until the create page replaces the record. This is PC-FB14's binding (64cfea22),
  dropped at that batch's integrate for 13 B, restored under D-541.
- `details/src/tm-details-host.spec.ts`: PC-FB14's test restored: in the click's own change
  detection, with the router still on `/17/customers/5`, the bar shows and the title is still the
  record's; then the create page renders.
- `specs/details-feedback.spec.ts` (`@perf`): the known-gap pin is flipped back to a pass, exactly
  PC-FB14's version (`git checkout 64cfea22`): New's frame is watched on the bar, the create
  page's route skeleton or Save, and asserted within the feedback bound like every other step.
- Budget: `@tellma/core/details` 29.25 to 29.3 (measured 29.26), with a budget note saying the
  product owner allowed up to 29.5 on 2026-12-16 for working room and that it rose only as far as
  this change needs.

**PC-F225: the search page's chunk-error view**

- `search/src/tm-search-host.ts`:
  - A chunk of the page's own that fails to load is reported (telemetry `tm.search`), the worker
    is asked once whether an update explains it (`ɵTM_API_UPDATES.check()`: `ready` or `failed` is
    client-outdated, anything else offline), and the results region shows the shared
    `tm-route-error` view (`ɵTM_ROUTE_ERROR_VIEWS`) in the rows' place; the region's progress bar
    stops while it shows.
  - Its Try again (the offline view's) follows the shared rule through `ɵtmRetryInPlace`: after a
    module's failure, online, it loads the document again (the drafts come back after the
    reload); offline it keeps the view and announces "You're offline"; after any other failure it
    clears the view and loads again in place. Reload (the client-outdated view's) is the view's
    own.
  - Sites: the declared results component (the `search` hatch; again in place re-imports it), the
    tree's model and grid chunks in `#treeReady` (again re-reads, which loads them), the filter
    panels and the column editor in `#attach` (no again: the next press loads the part), and every
    deferred block with nowhere else to say so: the tabs' segmented control and menu button, the
    drill row, More, the view toggle and the tiles. Their `@error` branches render
    `tm-search-chunk-failed`, an internal component with an empty template that reports the
    failure and hands it to the host. Angular gives `@error` no error object, so the component
    words a synthetic one as a module failure reads (`Loading chunk failed: …`), as PC-FB17's admin
    chunk error does; so Try again after a deferred block's failure always loads the document.
  - Only the first failure is kept: later ones are reported but neither ask the worker again nor
    replace the view.
  - Left as they were, deliberately: the selection bar's and Export and Import's blocks (their
    quiet fallbacks keep the page usable: the leading group stays, the stand-in hides), the
    return's chunk, the owner's chunk and a cell's chunk (the page works without them), and the
    query-arguments chunk (a failed invocation fails that invocation).
  - `ɵchunkFailed(error, again?)` is public on `TmSearchHost` (the `@error` component calls it);
    `ɵ`-prefixed, so internal, and the API report leaves it out. The golden `core.search.api.md`
    gains the host's protected `chunk`, `chunkViews` and `retryChunk`.
- `search/src/tm-search-state.ts`: the line the results region shows while the error views
  themselves cannot load (`/errors` is lazy) now follows the same rule: its Try again after a
  module failure loads the document again (or keeps the line and announces offline); after any
  other failure it re-reads, as before.
- Tests:
  - `tm-search-list.spec.ts`: a hatch whose component's import rejects with Chromium's module
    message shows the offline view in the region, the bar stops, offline Try again keeps the view,
    announces and reloads nothing, online Try again reloads once and imports nothing again; a
    hatch whose loader fails for another reason loads again in place on Try again and renders.
  - `tm-search-host.spec.ts`: with `DeferBlockBehavior.Manual`, the tabs' block failing shows the
    client-outdated view (the faked worker has an update) in the rows' place, the stand-in stays;
    every other block with an `@error` failing too is reported but asks the worker only once and
    leaves one view. And the error-views line after a module failure: offline keeps the line and
    announces; online reloads once with no re-read. The existing line test (a non-module error,
    re-read) still passes unchanged.
- E2E `specs/chunk-retry.spec.ts`: a second step, like the first: on `/1/customers` with the
  worker blocked, every chunk is aborted and Filters is pressed; the view shows in the search
  host's region; offline Try again keeps the view and the document; online, unrouted, Try again
  loads the document and the rows read again with no view.
- `client/projects/core/tellma-core/README.md`: the search entry's row names the view.
- Budgets: `@tellma/core/search` 31.5 to 32 (measured 31.94), with a budget note. Acme's
  `searchRoute` was not raised: it measured 120.93 of 121.

**PC-F227: the General settings' step-up save**

- `specs/multi-tab.spec.ts`, the serial `tenant state` group (chromium, one worker), third and
  last: the state tests' tenant's administrator (`state@localhost`, tenant 9) gets a passkey,
  opens `/9/settings/general`, renames the organization, and the first Save is refused (401),
  the step-up dialog's Continue and the passkey answer, the second Save lands (200) and the view
  shows the new name; then the name is restored on the session's recent stronger sign-in
  (`saveStepped`). A run that failed before its restore left the other name, which the next run
  saves back to the tenant's own name.
- `support/details.ts` `openTenant(page, user, tenant = 1)` and `support/admin.ts`
  `withPasskey`, which takes the tenant from its path's first segment, so a steward of another
  tenant warms up that tenant.

**PC-F158 (probe): the Filters editor that leaves before its click**

- `specs/expression-editor.spec.ts`: the quarantined problems flow (still `@quarantine`) installs
  an init script before the page opens (`recordFiltersEditor`) that records, per document, with a
  frame count and a time: the editor, the Filters form, the popover's panel and the search host
  entering and leaving the page; the Filters button's and Advanced's `aria-expanded`; `<html>`'s
  `lang` and `dir`; `pushState`, `replaceState` and `popstate`; every `/api/` answer with its end
  time (the query, `client/sync`, the held preferences write); and, before the page's handlers,
  Escape, presses inside or outside the panel, and focus leaving the panel with its destination.
- On any failure the flow's body throws an error whose first line is a verdict: the editor never
  entered; it did not leave (with its size and whether something covers its centre); or it left
  at frame N, so many ms after the query answered, with the events of the three frames before
  (for example a press outside, `html lang=ar-SA`, a `replaceState`, the search host leaving).
  The record and the original error follow; the record is attached as `filters-editor`. The
  nightly quarantine job's summary keeps the first 300 characters, so the verdict reaches it.

**PC-F224 (probe): Windows tab visibility**

- `support/tabs.ts`: `launchRealTabs` installs an init script in its context that records each
  document's visibility at start and at each `visibilitychange`, `focus` and `blur`, with
  `document.hasFocus()`. `tabsShape(tabs, named)` reports a verdict line (the tabs in N windows;
  one window with more than one tab visible; one window with one visible tab), then one line a
  tab: its window id and state from the DevTools protocol (`Target.getTargetInfo`, then
  `Browser.getWindowForTarget` on a browser session), its visibility and focus now, and its
  record. `expectVisibility(tabs, page, state, named)` is the old `expect.poll` on visibility
  that throws the shape first on failure.
- `specs/multi-tab-polling.spec.ts` and `specs/hidden-leader-soak.spec.ts`: the win32 skips are
  lifted; every visibility wait goes through `expectVisibility`; each run notes the tabs' shape
  as a `tabs` annotation as it ends, pass or fail.
- Tag choice: both stay `@nightly` only. The suite's PR tier already excludes `@nightly`, so
  neither runs in blocking CI. The nightly Windows job (`acme-e2e-windows`) runs
  `--grep-invert "@quarantine"`, so it now runs both, and its report is uploaded on failure.
  `@quarantine` was not chosen: the quarantine job runs on Linux only, so the Windows shape would
  never be reported. A Windows failure turns the nightly red, which does not stop the line
  (PROCESS §5.3). The Linux nightly runs them as before.

### Deviations

1. PC-F227's flow is in `multi-tab.spec.ts`'s serial `tenant state` group rather than in
   `settings.spec.ts`. The General save moves tenant 9's settings tag, which every page of the
   tenant syncs on, and the ReadOnly flows in that group count exactly one `client/sync` per
   browser; a concurrent save from another file (fullyParallel) could add one. In the serial
   group it runs after them, in the same worker, and in the English project alone, as the group
   does.
2. PC-F225's deferred blocks hand a synthetic module-worded error to the host, since Angular gives
   `@error` none: Try again after a deferred block's failure always loads the document, even if
   the real cause was not a module's (PC-FB17 made the same choice for the admin pages).
3. PC-F225 leaves the selection bar's and Export and Import's blocks with their quiet fallbacks
   instead of the view (the page stays usable without them; the view would replace the rows for
   a toolbar control).
4. `@tellma/core/details` rose to 29.3, not the 29.5 allowed: only as far as needed.

### Open risks, and what reviewers should examine hardest

- **searchRoute headroom:** Acme's `searchRoute` measured 120.93 of 121 (70 B). It was not raised
  (the brief: only if needed), but the next search change will likely need the 121.5 D-541 allows.
- **The F225 view replaces the rows for a toolbar control's failure.** A tabs or view-toggle chunk
  that fails takes the whole results region; the rows the read held are hidden. That matches the
  route host's rule (the page cannot work as it should), but a reviewer may prefer it only for
  chunks the rows need.
- **`#attach`'s failure has no in-place again.** After a non-module failure of the filter panels or
  the column editor, Try again clears the view and the next press loads the part again; nothing
  reloads automatically.
- **F146 e2e is `@perf`:** the flipped pin runs in the nightly tier, not the PR tier.
- **F158's probe** is one init script per document; its verdict looks back three frames from the
  editor's last removal. A cause earlier than that is in the record, not the verdict.
- **F224's window id** comes from `Browser.getWindowForTarget` on a `newBrowserCDPSession()` of a
  browser attached with `connectOverCDP`; if that call fails the line says `window unknown (…)`
  and the verdict counts it as one window. Not run locally on the nightly specs (12 and 25 min).
- **I ran `git stash` once by mistake**, against the brief's hard rule: a stray command left at
  the end of a prettier check of the client files. It stashed this branch's uncommitted work as
  `409497259216af30d45a49b8f452f1722d951bf7` ("WIP on pc/PC-FB20: 214e850b …"). I restored the
  tree from that commit with `git restore --source=40949725… --worktree -- .` (no further stash
  command) and checked that all 16 files came back. The entry is still in the shared stash list:
  I did not drop it, since that is a stash command too. It holds only this batch's work, now in
  the commit; the orchestrator may drop it.

### Local checks

Logs are in the session scratch folder as `PC-FB20-*.log`. No .NET was touched.

| Check | Result |
|---|---|
| `pnpm run lint` (client) | pass |
| `pnpm run typecheck`, `pnpm run typecheck:emitted`, `pnpm run tokens:check` | pass |
| `ng test core` on `tm-details-host.spec.ts`, `tm-search-host.spec.ts`, `tm-search-list.spec.ts` | 199 / 199 (the two new search tests were fixed once: a block with no `@error` cannot be rendered in that state, and the bar's minimum hold) |
| `pnpm run build` (client packages), `api:check` | drift in `core.search.api.md` only (the host's protected `chunk`, `chunkViews`, `retryChunk` and the imports they pull); read, then `api:approve` |
| `size:check` | pass: `@tellma/core/details` 29.26 of 29.3, `@tellma/core/search` 31.94 of 32, `@tellma/core` 58.16 of 58.2, `/image` 9.34, `/entity-editing` 12.99, `/leader` 4.10 |
| `docs:build` | pass, no generated changes |
| Acme unit tests | 41 / 41 |
| Acme Release build | 0 errors, 0 warnings: initialJs 245.35 (warn 245.5), corePrimaryFirstFrame 56.59 (56.6), detailsRoute 92.22 (93), searchRoute 120.93 (121, not raised), leader 4.04 |
| Acme E2E typecheck and prettier check | pass |
| E2E `chunk-retry.spec.ts` + `details-feedback.spec.ts`, chromium + chromium-ar, `--repeat-each 3 --retries 0 --workers 1`, container SQL | 18 / 18 (the flipped New pin and the new search step included) |
| E2E the General settings' step-up flow (`multi-tab.spec.ts`, chromium only, as its group), same flags | 3 / 3; and once in its group after the ReadOnly flow: 2 / 2 |
| E2E the quarantined expression-editor flow, chromium + chromium-ar, same flags | 6 / 6 (and 6 / 6 before the probe fix below) |
| Probe self-checks (temporary, not committed) | the tabs' shape on two real tabs: "The tabs share one window, and other alone is visible", with each tab's window id and record, and `expectVisibility` failing with the shape first; the Filters probe with an in-app navigation forced under the open editor: "The editor left at f114, 1139 ms after the query answered; just before: popstate /1 \| replaceState /1 \| focus left the panel … \| search host left" |

LocalDB did not start on this machine (`SQL Server process failed to start`), so the E2E runs use
the Docker SQL container, as D-515 allows. The nightly specs (`multi-tab-polling`, 12 min, and
`hidden-leader-soak`, 25 min) were not run locally; the probe check above ran their helpers.
The first self-check found a bug in the Filters probe (its init script read
`document.documentElement.lang` before the document had a root element, so it threw and recorded
nothing); fixed, and the verdict now says so when the probe did not run.

## Review 1

Reviewed commit 1 (1caf9646) by reading the diff, the touched files, the tests, spec 0024 §4.4/§11,
0014 §4.3, 0003 §9, 0030 §1, D-517, D-534, D-538, D-539, D-541 and the CI workflows. Nothing was
built or run (D-424). Severity counts: 0 blocking, 2 major, 7 minor.

Confirmed, with no finding:

- **PC-F146.** `running()` is set synchronously in the click's handler. `TmPageRegistry.#dispatch`
  sets it before its first `await` for a non-destructive action, so the bar shows in the click's
  own change detection. The `finally` clears it on every outcome: `navigateByUrl` resolves `true`
  on arrival and `false` when a guard cancels or a newer navigation supersedes it, and it rejects
  on an error, which becomes `failed`. The /details raise to 29.3 is within D-541's 29.5, and its
  budgetNotes entry is accurate (29.26 measured, the product owner's allowance named, raised only
  as far as needed).
- **PC-F225, deviation 2.** It is correct. Angular keeps a deferred block's failed loading state
  on the template's static details for the life of the document, and the import behind it stays
  failed in Chromium. So an `@error` branch always means a load that only a new document can
  recover, and a Try again that always reloads (online) is right.
- **PC-F225, the rule.** At the host and state sites (outside picker mode, see R1-1), the rule
  matches the shared one: `ready` or `failed` gives client-outdated and anything else offline, as
  in the route host and `tm-admin-chunk-error`; offline keeps the view and announces; otherwise
  the view clears and the load runs again in place.
- **PC-F225, the budgets and the API report.** The /search raise to 32 is under D-541, and its
  note is accurate. The searchRoute budget was left at 121, as D-541 asks ("only if needed"). The
  `core.search.api.md` drift (`chunk`, `chunkViews`, `retryChunk` and the imports their inferred
  types pull) has the same shape as the existing `views` members in core.admin, core and
  core.attention-pages.
- **PC-F227.** The round trip is real against 0003/0014 §4.3. `core.Settings.General × Save` is
  sensitive. The first Save is asserted to be a 401, the step-up dialog's Continue and the
  virtual passkey (user-verified, so at least aal2) answer it, and the second Save is asserted
  200. The flow runs serially, last in the English-only group. The tenant's name is not restored
  inside a failing run, but the next run saves it back, and no other flow's principal sees
  tenant 9, so a leftover name disturbs no other spec. Deviation 1 is justified.
- **PC-F224, the tags.** The PR tier excludes `@nightly` (ci.yml:299, :444). The Windows nightly
  runs `--grep-invert "@quarantine"` (nightly-tier.yml:545), so both specs now run there and stay
  out of blocking CI. Both ran on Windows before PC-FB12's skip, so the 75-minute job held them
  before.

### Findings

**R1-1 (major): in picker mode the new Try again reloads the whole document under the picker modal.**
- **Where:**
  - client/projects/core/tellma-core/search/src/tm-search-host.ts:2637-2643 (`retryChunk`);
  - client/projects/core/tellma-core/search/src/tm-search-state.ts:289-292 (`retryMissing`).
- **The rule it breaks:** D-534's ruling that the picker modal never reloads the page, which
  `tm-lazy-picker-page.ts:230` follows by passing `reload = false`.
- **Why it applies to the picker:** `TmSearchHost` is also the picker modal's Advanced search
  page (`mode === 'picker'`). Its view toggle (:786), tiles (:854) and Filters panels
  (`#attach`) all render there, and so does the state line.
- **Scenario:** a user editing a sales invoice opens a customer picker, then Advanced search. The
  view-toggle chunk fails (it was evicted after a deploy, or the network dropped), and the region
  shows "You're offline". The user presses Try again once back online, and the whole app reloads
  under the dialog. D-534 left open, as a question for Ahmad, whether the form beneath may lose
  its state this way.
- **No test** opens either path in picker mode.
- **Fix:**
  - pass `this.mode !== 'picker'` as `tmRetryInPlace`'s `reload` argument in `retryChunk`;
  - in picker mode, keep the view and announce, as `tm-lazy-picker-page` does;
  - do the same in `tm-search-state` (inject the picker token, or take an input from the host);
  - add a picker-mode unit test.

**R1-2 (major): the F158 probe's verdict is lost in the very failure it was built to explain.**
- **Where:**
  - distributions/acme/test/Tellma.Distro.Acme.E2E/specs/expression-editor.spec.ts:52 (the
    unbounded click);
  - expression-editor.spec.ts:349-357 (the `try`/`catch`).
- **The failure shape:** in CI run 47336862720 the textarea click never resolved, and the test hit
  its 60 s timeout. The config sets no `actionTimeout` (playwright.config.ts:49), so
  `parts.textarea.click()` waits out the whole test timeout again.
- **What Playwright does then:** on a test timeout it stops awaiting the test body and runs the
  afterEach hooks and fixture teardown. The body's `catch` runs only once the page is closed, so
  `filtersEditorRecord` returns `unreadable: …`. The `attach` and the rethrown verdict error land
  after the test has ended. The reported error stays "Test timeout of 60000ms exceeded", so
  neither the attachment nor the summary's first 300 characters carry the verdict.
- **Why the local check missed it:** the self-check's forced navigation probably failed on a 5 s
  `expect`, not on a hung click.
- **Fix, either of:**
  - bound the flow's actions below the test timeout, for example `test.use({ actionTimeout:
    20_000 })` in a describe around this one test, or `click({ timeout: 20_000 })` in this
    flow's path;
  - or read and attach the record in an `afterEach`, while the page is still open, when
    `testInfo.status !== testInfo.expectedStatus`, and push the verdict as an annotation.
- **Check:** a temporary self-check that hangs the click (remove the textarea, then click) shows
  which mechanism works. That needs a run.

**R1-3 (minor): a later module failure is dropped after a first non-module failure.**
- **Where:** tm-search-host.ts:2619-2628 (`ɵchunkFailed` keeps the first failure only).
- **Scenario:**
  1. The declared results component's loader fails for a non-module reason, and the offline view
     shows.
  2. Before Try again, a deferred block fails (the view toggle or the tabs), and its synthetic
     module error is ignored.
  3. Try again sees the first, non-module error. It clears the view and loads the component in
     place.
  4. The failed block stays failed for the document, and nothing says so: the toggle's or the
     tabs' stand-in just stays.
- **Fix:** when a later failure is a module failure and the kept one is not, replace the kept
  error. To test for a module failure, export `tmIsChunkError` as `ɵtmIsChunkError`, or have a
  deferred block's hand-off always win. Try again then reloads. The update check need not run
  again.

**R1-4 (minor): `#attach` now shows a fault that is not a load failure as offline or client-outdated.**
- **Where:** tm-search-host.ts:2864-2883.
- **What the catch now covers:** the `.catch` also catches throws from `ref.setInput`,
  `detectChanges` and `attached.pending?.(ref.instance)` (the press's own handler, run after the
  part is attached).
- **Scenario:** a bug in the Filters panel's first render, or in the press handler, now replaces
  the rows with "You're offline. Check your connection, then try again." Try again clears the
  view, and the part is already attached, so nothing loads again. Before this change such a fault
  was only reported.
- **Fix:** call `ɵchunkFailed` only for the `load()` rejection, for example
  `load().then(attach, (error) => { report; ɵchunkFailed(error); })`. Keep the attach and run
  faults as telemetry only.

**R1-5 (minor): deviation 3's quiet fallbacks report nothing.**
- **Where:** tm-search-host.ts:673 (Export and Import) and :727 (the selection bar).
- **What is allowed:** keeping the page usable without the view is a defensible reading for
  controls whose absence leaves the page working. The PC-F225 row asks only for the view where
  the page goes blank.
- **What is missing:** these two `@error` branches report no telemetry.
- **Scenario:** after a deploy, Export and Import silently vanish, or the bulk actions never
  appear for selected rows. Users lose a capability, and triage has nothing to see.
- **Fix:** give both branches a reporting-only element, for example `TmSearchChunkFailed` with an
  input that skips the hand-off, or a second tiny component, so the failure reaches
  `tm.search` telemetry. This costs bytes against /search's 60 B of headroom, so measure it. If it
  does not fit, record the gap under the deviation.

**R1-6 (minor): the TSDoc cites a spec.**
- **Where:** tm-search-host.ts:2612, the TSDoc of `ɵchunkFailed`: "…in the rows' place (spec
  0024 §4.4)."
- **Rule:** AGENTS.md and PLAN.md §7.1 item 5 allow no spec or § references in TSDoc. They may
  appear only in inline comments.
- **Fix:** drop the parenthesis. The inline comment at :2622 already cites the section.

**R1-7 (minor): the F224 verdict claims one window when no window could be read.**
- **Where:** distributions/acme/test/Tellma.Distro.Acme.E2E/support/tabs.ts:771-778.
- **Scenario:** `Browser.getWindowForTarget` is refused on a `connectOverCDP` browser session, so
  every tab's place is `window unknown (…)`. The stripped set has one member, and the verdict
  says "The tabs share one window, but 2 are visible". That is the very shape the probe exists
  to tell apart from "two windows".
- **Fix:** if any place starts with `window unknown`, make the verdict "Windows unknown
  (<reason>); visible: …", and count windows only over the known ids.

**R1-8 (minor): three of the F158 verdict's facts can mislead.**
- **Where:** expression-editor.spec.ts:246-258.
- **(a) The wrong answer can match:** `event.line.includes('/query')` also matches
  `/queryex/discover`, which the editor calls once typing pauses. A later leave can then be timed
  from a discover answer.
- **(b) The time is the wrong one:** `answer.at` is when the `PerformanceObserver` delivered the
  entry, which can lag. The line itself holds the true end (`startTime + duration`).
- **(c) A re-render reads as "did not leave":** `left < 0 || editor !== null` gives "did not
  leave" when the editor left and a new one entered, which is a re-render. A re-render is one of
  the row's named candidates.
- **Fix:**
  - match `/\/query at /`;
  - keep the answer's end time in the event and subtract that;
  - when the last `editor left` precedes a later `editor entered`, say "left at fN and re-entered
    at fM".

**R1-9 (minor): tests are missing for parts of PC-F225 and PC-F146.**
- **PC-F225:**
  - the tree's chunk failure (`#treeReady`, tm-search-host.ts:3326-3330) is untested, at the
    module and the non-module branch alike (again → `#refresh()`);
  - so is `#attach`'s non-module path;
  - there is no picker-mode test (R1-1).
- **PC-F146:** the unit test at tm-details-host.spec.ts:592-609 asserts that the bar shows in the
  click's frame. It never asserts that the bar clears once the create page renders, or after a
  cancelled navigation. So a regression that left the bar running (for example a `running` id
  that is never released) would pass.
- **Fix:** add these cases, at least `isProgressShown()` false after the create page renders and
  after a guard cancels the navigation, plus one tree-chunk failure test.

For the orchestrator (no finding):

- Lifting the win32 skips means the Windows nightly may now go red on these two specs by design,
  until PC-F224 is root-caused. The LEDGER Flaky row ("skipped on Windows (PC-FB12)") needs
  updating.
- Acme searchRoute is at 120.93 of 121 (70 B). The next search change will likely need D-541's
  121.5.

### Responses

**R1-1: fixed, with one change of shape in the state line.**
- **The host.** `retryChunk` passes `reload = this.mode !== 'picker'`. In picker mode a module's
  failure keeps the view and says "You're offline" through the page's live region. That is the
  view's own title, so it reads like `tm-lazy-picker-page`'s polite repeat.
- **Client-outdated in the picker.** `ɵchunkFailed` now gives a picker's page the offline view
  alone. The client-outdated view's Reload is handled inside `tm-route-error` and would reload
  the document under the modal, so the fix had to close that path too.
- **The state line.** It injects `ɵTM_SEARCH_PICKER`. In picker mode its Try again always asks the
  page to read again and never reloads. This differs from "keep and announce":
  - the line stands for a failed read, and the missing error views are secondary;
  - reading again keeps the line while the read still fails and shows the rows once it passes;
  - so it is D-534's no-reload rule with a recovery path, and the progress bar gives the feedback.
  - It is also what fits /search's 32 KB cap (see the bytes note below).
- **Tests.** Two picker-mode tests are in `tm-search-picker-page.spec.ts`. In the first, the
  picker's results component fails with a module error while the worker has an update: the
  picker shows offline and no "was updated", and Try again keeps the view, says it is offline
  and reloads nothing. In the second, the error views' module fails: Try again reads again and
  reloads nothing, the line stays while the read fails, and the rows show once it passes.

**R1-2: fixed with an action timeout, proved by a forced hang.**
- **The fix.** The quarantined test sits in a `describe` with `test.use({ actionTimeout: 20_000 })`.
  A hung click now fails inside `problemsFlow` at 20 s. The `catch` then reads the record while the
  page is still open, attaches it, and rethrows with the verdict first, all within the 60 s test
  timeout.
- **The proof.** The uncommitted self-check removed the editor's textarea before the click; its
  output is in the local checks below. The temporary edit was reverted before the commit.

**R1-3: fixed.**
- **The rule.** A later failure that is a module's becomes the failure Try again acts on (with no
  `again`), and the update check does not run again. Telling a module's failure apart uses
  `ɵtmRetryInPlace(injector, error, false)`, which has no side effects with `reload` false and
  answers whether a load may run again in place. That avoids a new core export.
- **The test.** "loads the document again from the view's Try again once a module failed after a
  failure that was no module's":
  1. Filters fails as no module does.
  2. Then a deferred block's module fails.
  3. Try again reloads the document.
- **A note on the rule.** A module's failure also replaces an earlier module failure. That is
  harmless, since both reload, and it costs fewer bytes than also testing the kept one.

**R1-4: fixed.**
- **The change.** `#attach` now calls `ɵchunkFailed` only from the `load()` rejection, which it
  rethrows. A fault in `setInput`, the first `detectChanges` or the pending press goes to the
  telemetry `.catch` alone. The doc comment and the inline comments say so.
- **The test.** "reports a fault of its first render, past its code's load, with no error view"
  uses panels whose constructor throws: the fault is reported, no view shows, and the rows stay.

**R1-5: fixed.**
- **The change.** Both branches now render `<tm-search-chunk-failed hidden />`. A hidden instance
  reports to `tm.search` telemetry and skips the hand-off. Export and Import's branch is still a
  `[hidden]` element, so the CSS that hides the stand-in is unchanged.
- **The bytes.** This, with everything else in fix1, is inside the cap (see below).

**R1-6: fixed.** The TSDoc no longer cites the spec; the inline comment keeps the citation.

**R1-7: fixed.**
- An unreadable window now reads `window id unknown (…)`.
- The verdict leads with "Window id unknown for <tabs> (<reason>); N window(s) among the others;
  visible: …". Windows are counted only over the ids that were read.

**R1-8: fixed.**
- **(a) The answer it matches.** The answer is matched by `/\/query at /u`, so `queryex/discover`
  no longer matches.
- **(b) The time.** Each answer's event keeps its own end (`startTime + duration`), and the gap is
  measured from that end.
- **(c) Re-renders.** The verdict uses the last `editor left` whenever there is one. If an
  `editor entered` follows it, the verdict says "left at fN and entered again at fM", so a
  re-render reads as such and no longer as "did not leave".

**R1-9: fixed.**
- **The tree's code, in `tm-search-host-tree.spec.ts`.** A module failure shows the view and is
  reported. A non-module failure shows the view, and its Try again reads again in place and shows
  the tree.
- **Filters' code.** Its non-module path shows the view, Try again clears it, and the next press
  opens the popup. Its attach fault is covered under R1-4, and the mixed order under R1-3.
- **The seam for these tests.** They need a seam: `ɵtmSearchChunks` now holds the tree's loaded
  modules and loader beside the filter panels' loader. It follows `ɵtmSearchOwnerLoader`, since
  the unit runner does not isolate modules and the tree's cache has to be reset.
- **PC-F146.** The New test now waits for the bar to clear after the create page renders. A new
  test puts a refusing `canDeactivate` on the record's route: the bar shows in New's click, then
  clears, and the record and URL stay.

**Bytes.** Fix1 first measured /search at 32.03, over the cap. Four changes brought it to 31.99
(32,760 B):
- the state line's picker path reads again (above) and does not announce;
- the picker token is held as the object, not a boolean;
- the synthetic error is `Error('Loading chunk')`, which the shared rule's pattern still matches;
- the tree's cache moved into the seam with short names.

/details is unchanged at 29.26. The budget note records the new /search figure.

**Fix1 local checks** (logs are `PC-FB20-fix1-*.log` in the session scratch folder):

| Check | Result |
|---|---|
| `pnpm run lint`, `typecheck`, `typecheck:emitted`, `tokens:check` | pass |
| `ng test core`: search host, host tree, picker page and list, and details host | 239 / 239 |
| `api:check`, run alone | pass; no drift: `ɵtmSearchChunks` is internal and not in a report |
| `ng build core`, then `size:check` | pass: /search 31.99 of 32; /details 29.26 of 29.3; core 58.16; /entity-editing 12.99; /leader 4.10 |
| Acme Release build | 0 errors and 0 warnings; budgets below |
| Acme E2E lint and typecheck | pass |
| E2E chunk-retry, details-feedback and the quarantined expression-editor flow (chromium and chromium-ar, `--repeat-each 3 --retries 0 --workers 1`, container SQL) | 24 / 24 |
| R1-2 forced hang (temporary, reverted), on chromium | see below |

Acme Release budgets: initialJs 245.36 (warn 245.5), searchRoute 120.99 (121, not raised),
detailsRoute 92.20 (93), corePrimaryFirstFrame 56.59 (56.6).

The forced hang removed the editor's textarea before the flow's click. The result:
- the test failed at 24.1 s on `locator.click: Timeout 20000ms exceeded`, not on the 60 s test
  timeout;
- the reported error opened with the verdict ("The editor left at f104, 971 ms after the query
  answered; just before: press on button.tm-search-filters__disclosure, inside the panel | …"),
  then the record and its "now:" line;
- the `filters-editor` attachment held the same text.
