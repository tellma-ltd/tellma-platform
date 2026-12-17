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
