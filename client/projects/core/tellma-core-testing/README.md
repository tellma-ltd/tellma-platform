# @tellma/core-testing

Test providers and fakes for apps built on `@tellma/core`, and the Playwright helpers their
end-to-end suites share.

| Entry point | Holds | Runs in |
|---|---|---|
| `@tellma/core-testing` | `provideTellmaTesting()`, which replaces each platform seam with a fake a test can inspect and loads the test client metadata into its holder, as the Core chunk's load would; `TmFakeApi`, which answers each route from a script and records every call, image fetches scripted by URL included; `TmFakeTelemetry`, which records every telemetry item and sends nothing; `TmPageContextHarness`, which reads the page-context registry as snapshots (the routed page's, the dialogs' and the top one), lists the top context's actions and invokes them through the dispatcher; `TmBannerHostHarness`, which reads the banner row (open, open and empty, the shown banner through `@tellma/core-ui-testing`'s `TmBannerBarHarness`) and its live region's announcement and politeness; `TmBellPanelHarness` and `TmTrayPanelHarness`, the harnesses of `@tellma/core/attention`'s bell and tray panels (both on `TmAttentionPanelHarness`: the heading, the loading and empty states, the footer link and the focused control), which read the bell's header verbs with their disabled reasons, its In progress rows (title link, badge, percentage, progress bar, line and controls), its notification rows (title, line, accessible name, open link, severity, unread, Download and Clear), its status line and its pinned "new" button, and the tray's open count and assignment rows (title, line, link and New mark), and drive each verb, row and link; `tmTestMetadata()` and `tmTestEntitiesChunk()`, the Core and Entities chunks of a small Acme distribution, each patchable member by member; `provideTellmaStateTesting()`, which adds the client state's fakes: `TmFakeTabBus`, which records posts and delivers the messages a test plays as other tabs', `TmFakeSession`, signed in as `tmTestProfile()`'s user and active until the test changes it, `TmFakeLocks`, the browser's exclusive locks kept in memory, which shows the locks held, `TmFakeClientCache` (in both providers), the `TmClientCache` over stores kept in memory, which sweeps the names a test adds by the real cache's naming rule and `keep`, records what each sweep deleted and settles in microtasks, so a session's clean-up never sweeps the shared test page's own stores, `TmFakeHub`, which holds the leader's realtime connections when a test runs the leader election, each a `TmFakeHubConnection` that counts its starts, stops and nudges and reports what a real one would (connected, dropped, an event, a refusal, the server's end), and a session storage of the test's own behind `@tellma/core/drafts`' `TmDrafts`, so no draft outlives the test; `tmWarmTenant()`, which stores a tenant's launch documents with a recent sync, so its entry is warm, and the inbox and assignments summaries when the test gives them (the inbox when it also registers `TM_ATTENTION_DOCUMENTS`, as `provideTellma` does); `tmFakeInboxSummary()` and `tmFakeAssignmentsSummary()`, an empty inbox and an empty tray with the members a test names; `TmEntityFieldHarness` and `TmEntityMultiFieldHarness`, the harnesses of `@tellma/core/entity-editing`'s entity fields, which drive the picker inside and hand it out (they compose `@tellma/core-ui-testing`'s picker harnesses); `TmColumnFilterHarness`, the harness of `@tellma/core/column-filter`'s `tm-column-filter`, which hands out each kind's controls and drives the operator, Apply, Clear and Enter; `TmFakeDiscover`, which scripts `TmFakeApi`'s `queryex/discover` route for `@tellma/core/expression-editor`'s draft: it records every request, answers from a script (by default, the parameters each clause names, with no problem), holds answers until released, and fails calls with any `TmApiError` kind; `TmExpressionEditorHarness`, the harness of `tm-expression-editor`, which types, reads the status line, the problems list and the parameter chips, and presses Retry, F8 and Mod+Enter; `TmPathPickerHarness`, the harness of `@tellma/core/path-picker`'s `tm-path-picker`, which searches, reads the rows' keys, labels, kinds and pills and the search's count, and hands out the tree (through `@tellma/core-ui-testing`'s `TmTreeHarness`); `TmDetailsPageHarness`, the harness of `@tellma/core/details`'s page (the routed host and the source page), which reads the crumb, the title or its skeleton, the badges, each toolbar button with its disabled reason, the pager of a record opened from a search page (`getPager`, through `@tellma/core-ui-testing`'s `TmPagerHarness`, and `isPagerShown`), the progress bar, the band's busy and error states, the error summary a failed Save opens, the status strip's notice (`getNotice`) and the polite status, and drives the toolbar, a promoted action's button by its page action id (`getActionButton`), the Actions menu (`openActions`, which hands out the open `TmMenuHarness` with each item's disabled reason) and the notice's Dismiss (`dismissNotice`), and reads the compact header: whether the toolbar row shows (`hasToolbar`), the header band's text (`getHeaderBand`) and its action bar (`getActionBar`); `TmPageActionBarHarness`, the harness of `@tellma/core/details`' `tm-page-action-bar`, which reads whether its buttons have loaded, their names and page action ids, hands out a button by its action's id, and tells whether the More actions menu shows and opens it; `TmDetailsSummaryHarness` and `TmDetailsSummaryItemHarness`, the harnesses of that summary, which read its heading (and whether it has focus), whether its list shows, the count of problems beyond the listed ones and each item's text, Fixed mark and link, and drive the toggle, Escape and an item; `tmFakeDetails()`, a `TmDetailsContext` for a layout's unit test, with the real record state (form, dirty rule, refusals, registrations) over commands that act at once and are recorded (each refresh with its options, so a quiet one is told from a full one), and a read state the test sets, whose providers also give the layout kit its record and the record's uploads, and which applies a declaration's own rules a test passes after the platform's; `TmFieldHarness`, the harness of one cell of the layout kit's `tm-field`, which reads its member, mode (loading, view or edit), label, value, lock, hint, errors and the label row's and value box's geometry, hands out its form field and blurs its control; `TmChildGridHarness`, the harness of the layout kit's `tm-child-grid`, which reads its collection, what its frame shows (the placeholder, the grid or the failed load's message), whether it edits, its height and its totals, and hands out the grid (through `@tellma/core-ui-testing`'s `TmGridHarness`); `TmMembershipsHarness`, the harness of `@tellma/core/admin`'s `tm-user-memberships`, which reads its rows' Period texts, the cells that show an error and the hint, opens a row's Period pane, and hands out the grid and the open window editor (`TmMembershipWindowEditorHarness`, which reads and chooses Permanent or Time-limited, Starts and Ends, and hands out the date-time fields); `TmSettingsPageHarness` and `TmSettingFieldHarness`, the harnesses of `@tellma/core/admin`'s settings page and its `tm-setting-field`, which read whether the details page or the route's forbidden view shows, the tabs and the selected one, the unknown category's message and its link to the first tab, the cards' titles and each key's field (its label, value, Default chip, lock, editor and text control, and Reset to default with its accessible name), and drive a tab, a field's text, Reset to default and a secret's Replace, Clear and Keep current; `tmFakeSettingsDetails()`, a settings context for a settings tab's unit test: `tmFakeDetails()` over the real settings source, with every key at its default under the test's values, and the settings page's state on a category, so `injectTmSettings` reads it; `TmTenantPickerHarness` and `TmTenantPickerRowHarness`, the harnesses of `@tellma/core/shell`'s tenant picker at `/tenants`, which read its rows (names with their languages, badges, Connect's link or unavailable reason, nesting and dimming), its search, notice, skeleton, error and empty states, and drive the search, Enter, Connect and the notice's Dismiss; `TmSearchPageHarness`, the harness of `@tellma/core/search`'s `tm-search-host`, which reads the title, the Create control (its link, or its disabled reason), the first load's skeleton, the busy region, the Columns button and the state in the rows' place (its heading, token and actions), presses Refresh and the state's actions, and hands out the grid and the pager (through `@tellma/core-ui-testing`'s harnesses), and reads and drives what the page shows beside them: the tiles in the grid's place (through `TmTilesHarness`), the view toggle, the tabs in their segmented or menu-button form (their labels, the shown one, a switch), the Filters button (its name, count and invalid tone) and each column header's filter button (its name), and opens a column's filter panel (a `TmColumnFilterHarness`) and the Filters popup, waiting for their chunk, and for a tree entity hands out the tree grid (through `TmTreeGridHarness`) and reads its search tree's context rows and their legend, reads and drives the Tree or List toggle, and reads the notice of a tree too large to load at once; `TmSearchFiltersHarness`, the Filters popup's harness, which hands out the tabs and the custom filters' radio groups and switches, Active only, the filter expression's editor, the applied filters' chips and a column's filter in place, reads the chips' labels and the columns Add column filter offers, and drives Add column filter, Back, Clear all and Apply; `TmTenantShellHarness`, the harness of `@tellma/core/shell`'s tenant shell, which reads what its main landmark shows (the page, a failed cold sync's error state with its actions, or what replaces the route host) and its app bar (the wordmark's link, the session button's name, names and avatar tone, the markers, the slots, the reserved help and assistant boxes and the installed-mode Back and Forward), opens a marker's popover and hands out the session menu, waiting for their chunk, and opens the launcher from each of its controls (or by typing in the search field), waiting for its chunk, and reports its skeleton, and hands out the pinned bar (`getPinnedBar()`, `null` while the user has hidden it); `TmPinnedBarHarness` and `TmPinnedBarChipHarness`, the harnesses of the tenant shell's pinned bar, which read its name, whether its launch documents are in and its first fit made, its empty line, its chips (label, accessible name, kind, link, current and `aria-current`, tab stop, expanded, focus, size and position), the current, tab-stop and focused chips, More, the pin control's state (name, pinned, disabled, reason, keys) and Manage pins' name, drive the chips (focus, hover, click, keys) and the pin control, and open a chip's menu, the pin popover and the Manage pins dialog, waiting for their chunks; `TmSessionMenuHarness`, the session menu's harness, a `TmMenuHarness` that also reads the header's name, email and avatar tone and the tenant card; `TmLauncherHarness`, the open launcher's harness on each of its surfaces (the panel with the app bar's field, the panel with its own, the Menu modal), which reads its state, its groups (`TmLauncherGroupHarness`: heading, kind, options, the no-match line) and its options (`TmLauncherOptionHarness`: label, accessible name, marked runs, description, link, active, current and pinned), types in its input and presses its keys; `tmTestShellSlot()`, an app-bar slot for a test feature, with a badge's count and a test panel; `TmDiagnosticsPanelHarness`, the harness of `@tellma/core/support`'s Diagnostics panel, which reads the header's labels and values, hands out the request grid (through `@tellma/core-ui-testing`'s `TmGridHarness`), turns the slow and failed switch and hands out the action buttons by label; `TmSupportOfflineHarness`, which reads the line the support dialog shows when the support tools cannot load, and the keys it names; `TmDashboardGridHarness` and `TmDashboardTileHarness`, the harnesses of `@tellma/core/dashboards`' grid and its tiles, which read the grid's name and its tiles in reading order, and each tile's title, count, status line (its parts, its pending bar and its stale marker), busy flag, the state in its body's place, a built-in list's rows and skeleton rows, its "View all" link, its place in both layouts and its box on the page, and open its menu and refresh it; `TmHomePageHarness`, the tenant home's harness on its host, which reads whether the platform's page, a feature's hatch or the hatch's loading skeleton shows, the greeting and the date line, and hands out the grid; `tmFakeDashboard()`, what a dashboard gives one widget body for its unit test, with writable settings, arguments, mode and size, a refresh the test asks for and the runs the body reports, recorded in order; `TmNotificationSettingsHarness`, the harness of `@tellma/core/attention-pages`' `tm-notification-settings`, which reads the save status and Try again, the reason every control is disabled, the pop-up switch (through `@tellma/core-ui-testing`'s `TmSwitchHarness`), the categories' headings, each grid cell by type and channel key (a switch, a locked inbox or a channel-only dash, with its checked, disabled, name and description) and the test delivery rows (channel, address, disabled reason, pending, inline result and its link), and drives the cells, the test buttons and Try again | the unit-test browser |
| `@tellma/core-testing/e2e` | `expectNoAxeViolations` and `tmAxeViolations`: one axe-core scan of the WCAG 2.1 A and AA rules over a page or part of it; `signInAs(page, email)`, a fresh session through the e2e host's email-code sign-in, reading the code from its mail drop and keeping each principal's identity sign-in so a run spends one code per principal at most, with `tmSignInToIdentityAs` (the identity sign-in alone, so the app's own round trip completes it) and `tmExpireSession` (the app's session cookies gone, as an expiry); `warmUp(page, url)`, which waits until the service worker holds its whole shell group and the store the entered tenant's launch documents; `openTabs`; `holdNetwork`, `goOffline` and `fakeProblem(page, route, problem)`, which act on the whole context so requests the worker sends are reached too; `tmCspWatch`, which collects every content-security-policy violation of a context's pages; and the readers `tmBootFacts`, `tmBootRecord` and `tmStoredDocs`. The suite's configuration publishes the host's facts in `TM_E2E_ENV`'s variables, which `tmE2eHost()` reads | Node, inside Playwright tests; needs the optional peer `@playwright/test` |

```ts
TestBed.configureTestingModule({ providers: [provideTellmaTesting()] });
TestBed.inject(TmFakeApi).respond('acme/credit-exposure', { rows: [] });
// … run the code under test …
expect(TestBed.inject(TmFakeTelemetry).recent().map((item) => item.name)).toContain('acme.report.run');
```

```ts
import { expectNoAxeViolations } from '@tellma/core-testing/e2e';

test('the page is accessible', async ({ page }) => {
  await page.goto('/17/customers');
  await expectNoAxeViolations(page);
});
```

Both providers run `TmClientStore` in memory: no IndexedDB, and a boot record kept in a map, so
each test starts from an empty store and leaves nothing behind. The store runs in memory by
design there, so it reports no `tm.store.unavailable`. Both also put `TmFakeClientCache` behind
`TmClientCache`, so a session's clean-up sweeps only the stores the test adds to it, and settles in
microtasks rather than on the browser's storage. A test of the sweep over the browser's own stores
provides the real cache after them:

```ts
TestBed.configureTestingModule({
  providers: [provideTellmaTesting(), provideTellmaStateTesting(), { provide: TmClientCache, useClass: TmClientCache }],
});
```

Otherwise the test reads what a clean-up kept:

```ts
const cache = TestBed.inject(TmFakeClientCache);
cache.add('indexeddb', 'tm-app', 'tm-old');
// … end the session …
expect(cache.names('indexeddb')).toEqual(['tm-app']);
```

Beside `provideTellmaTesting()`, the state providers let the store's write guard pass:

```ts
TestBed.configureTestingModule({ providers: [provideTellmaTesting(), provideTellmaStateTesting()] });
const store = TestBed.inject(TmClientStore);
const user: TmPartition = { kind: 'user', sub: tmTestProfile().sub };
await store.put(user, 'tenants', { tag: null, savedAt: Date.now(), data: [] });
TestBed.inject(TmFakeSession).setState('expired');
await expect(store.put(user, 'tenants', { tag: null, savedAt: Date.now(), data: [] })).rejects.toThrow(TmStoreRefusedError);
```

A tenant's documents read as absent unless the tenant synced recently, so stored launch documents
alone make a cold entry. `tmWarmTenant()` stores them with a recent `sync` stamp, as after a launch
that synced a moment ago:

```ts
const tenant: TmPartition = { kind: 'tenant', sub: tmTestProfile().sub, tenantId: 17 };
await tmWarmTenant(TestBed.inject(TmClientStore), tenant, { settings, me, tenant: facts });
```

`fixtures/entity-model/` holds the server's own output for its Acme-like test model, recorded by
`test/core/Tellma.Core.Tests` (rerun it with `TELLMA_UPDATE_GOLDENS=1` after a change to the model):
`entities-chunk.json`, the Entities chunk, and `core-entities.json`, the Core chunk's summaries. The
workspace's type tests (`tools/tests/entity-model.spec.mts`) check that each satisfies its client
type, and compile the declarations the same model writes. `tmTestEntities()` returns both, a fresh
copy per call, for tests of the entity registry, display names and permissions over the shapes the
server sends:

```ts
const { summaries, chunk } = tmTestEntities();
const metadata = tmTestMetadata({ entities: summaries });
```

`tmTestMetadata()` and `tmTestEntitiesChunk()` take their `core.*` entities and enums from the same
recording, so the platform's entities are never hand-written. A test that needs a shape the
platform lacks declares a test entity of its own.

```ts
const field = await loader.getHarness(TmEntityFieldHarness);
await field.pick('1101 - Cash');
expect(await field.getText()).toBe('1101 - Cash');
```

The package builds against the built `@tellma/core` (`tsconfig.lib.json`), as a consumer would;
`tsconfig.json` is the editor, lint and typecheck view over the sources.
