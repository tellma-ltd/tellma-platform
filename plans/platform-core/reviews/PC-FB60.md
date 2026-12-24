# PC-FB60: PC-F366 to PC-F370 and PC-F379, a lost panel, report exports, sharing, and one email per bulk assignment

PC-F367 to PC-F370 are from GitHub issues #128 and #127. PC-F366 has no issue. PC-F379 came from the review of PC-FB58
(R1-9) and was added while the batch was being built, with an error view for the studio's checks.

## Item 1, PC-F366: a panel whose code was lost never opened again

### What was wrong

A module that fails to load stays failed for the life of its document in Chromium. The route hosts already recovered: the
document loads again once, or the page says why it does not. A panel that a press opens did not. The press reported the
failure to telemetry and nothing else happened, on that press and on every later one, while online.

### The fix

One helper, `tmPressFailure` (`src/app/tm-chunk-recovery.ts`, exported as `ɵtmPressFailure`), is what a press calls when
the code it needed did not load. It goes through the shell's chunk recovery, so the document loads again once when that
loses nothing and the user presses again. Otherwise a sticky toast says why, because a panel that is not there has no
place to show a view in. A preload's failure stays quiet. An error that is not a module's does nothing here, since the
next press can load again in place.

| Situation | What the user sees |
|---|---|
| Online, nothing to lose, no recovery reload in the window | The document loads again, once |
| Offline | A toast, "You're offline", with Try again. While still offline, Try again keeps it |
| An update is ready, or could not be fetched | A toast that the app was updated. Its Reload downloads the version, says when that failed, and offers Reload anyway from the second failure |
| A reload could lose unsaved work | A toast that says so, under the update's title when there is one. Its action checks again, and reloads once the work is saved |

Every shell surface that loads code on a press:

| Surface | Before | Now |
|---|---|---|
| Route pages, administration, support pages, the notification settings, dashboards, search, details | Recovered | Unchanged |
| The bell's and the tray's panels, and the verbs of their rows | Nothing | The helper |
| The session menu, the marker's popover, the slot overlays | Nothing | The helper |
| A slot's popover | Its skeleton stayed | It closes, then the helper |
| The pins' overlays | Nothing | The helper |
| The launcher, and its Menu sheet | It closed | It closes, then the helper |
| The support tools (open, copy, download) | Nothing | The helper |
| The shell's dialogs and drawers | A line of text, for good | The recovery, then the error view with Try again or Reload in the dialog |
| About's Diagnostics tab, the support dialog | A line of text | The recovery first. The line stays, as spec 0026 §8.4 has it |
| The studio's Definition, Preview and checks | An empty panel, or nothing | One error view, `tm-studio-chunk-error`, with Try again |

The checks have no place of their own, so their view shows over the panels under the title "The checks, the parameters and
the preview didn't load". The change to that `@defer` is its `@error` block alone, so PC-FB58's trigger merges.

A modal the shell opens says it holds no input until its content is in, or its own placeholder would refuse the reload.

Left as they were, on purpose: arrival and outcome toasts, the installed mode's history buttons, the launcher's provider
runs and icons, none of which a press waits for.

Presses inside a page, not a shell panel, that still do not recover. They are outside this item, and each could call the
same helper:

- the confirmation an action asks first (`TmConfirm`, in `src/context/tm-page-registry.ts`): reported, and nothing opens;
- a report's Export, its parameter drawer and a table's drill-through: nothing opens;
- the dashboard editor's gallery, widget dialog and settings: announced to screen readers alone.

The quarantined test in `attention-warm.spec.ts` is still quarantined.

### Tests

`tm-shell-recovery.spec.ts` (new), and additions to `tm-chunk-recovery.spec.ts`, `tm-attention-panels.spec.ts`,
`tm-attention.spec.ts` (the rows' verbs), `tm-launcher.spec.ts`, `tm-support.spec.ts`, `tm-about-dialog.spec.ts` and
`tm-report-studio.spec.ts`. In the browser: the bell and the Definition panel in `chunk-retry.spec.ts`, and the bell behind
the service worker in `recovery-reload.spec.ts`. With the fixes taken out, all of the new unit tests of items 1, 3 and 6
failed (28 in ten files).

## Item 2, PC-F367 (72.50): exporting a coded report asked for a right its readers need not hold

### What was wrong

`reports/export` and `export/start` required `core.Report` Read at the route. A role that may open a coded report under
that report's own securable could not export it.

### The fix

Both routes are `MemberOnly`. `ReportExporter` authorizes by the source, before anything is loaded:

| Source | Requires |
|---|---|
| A coded key, platform export | The report action's own securable, then its data |
| A coded key, custom export | Its export action's securable |
| A stored report, one through a dashboard, an inline one | `core.Report` Read, then the data |
| A key no report has | Nothing is decided. A bad request for every caller |

The job checks again when it runs. The grant is checked before the arguments bind, so a caller without it learns nothing
from what they sent. The client already offered Export without `core.Report`; a test now holds it to that.

### Tests

`ReportExportTests` (coded, custom, stored and inline, with and without each right, and an unknown key for a caller with no
grant), `ExcelBackgroundTests` (the start and the run), `DashboardTests` (a report exported through a dashboard). With the
fix taken out, three of them failed: the coded export, its background run, and the unknown key. The dashboard's test and the
client's pass either way. They guard what must not change. The goldens and the web API snapshot were regenerated by
their own switch and read: only the two export routes moved.

## Item 3, PC-F368 (72.44): a grant that depends on the viewer was counted as if it reached no one

### What was wrong

The server marks a stored permission whose filter reads the current user, and counts no one for it. The dialog ignored the
mark, so its total read as established. A row seen through another row lost the mark altogether.

### The fix

- A `Through` entry is marked when one of the grants of the row seen through is.
- With any mark, the total reads "12 confirmed viewers. Additional users may have access depending on their individual
  permissions." in English and Arabic, on reports and dashboards. The count of those who can't read the data stays in it.
- The mark appears in neither tab as a zero: the Sharing tab warns only about share grants, which never carry it.

### Tests

`AudienceComposerTests`, `ReportAudienceTests` and three in `tm-share-dialog.spec.ts`. All failed without the fix.

## Item 4, PC-F369 (72.45): every share notice sat under "Reports"

`Shareable<TEntity, TShare>` takes an optional `notificationCategory`, `reports` by default. A blank one is refused where
it is declared, and a malformed one by the notification types' check at startup. Two new tests in `ShareablesCheckTests`
failed without it.

## Item 5, PC-F370 (75.1): assigning 600 invoices sent 600 emails

### The fix

`SalesInvoiceService.AssignAsync` raises one notification. One invoice keeps `acme.invoice.assigned` with its number and
link. Several raise `acme.invoices.assigned`, a summary with the count, who assigned them, the comment when there is one,
and a link to the assignments page. Every invoice still gets its own assignment, in the same batch.

- The summary's text has the assigner's name in each language of the tenant, so each recipient reads it in their own.
- The platform's own work names no assigner ("3 sales invoices were assigned to you").
- The link is a page path on the notification type, `TargetPage: "assignments"`, which `ITellmaLinks.Page` turns into an
  address. The startup check refuses a malformed path, and a page beside a target resource.
- My settings tells the two switches apart: "A sales invoice is assigned to you on its own" and "Several sales invoices are
  assigned to you at once: one summary for them all".

### Tests

`SampleDataTests` on a real database: one invoice, then two, then 600 for one person (600 assignments, one delivery job) and
600 for one who switched the email off (none), and the summary's text in English and Arabic. `EmailNotificationDeliveryTests`,
`TellmaLinksTests` and `NotificationTypesCheckTests` hold the page link and its check. With the fixes taken out, the three
in `SampleDataTests`, the link's and the check's failed.

## Item 6, PC-F379: a dashboard tile whose body chunk was lost

### What was wrong

The tile caught the failure, said nothing to telemetry, and its Try again imported the same failed module again. Every
report tile shares one chunk, so one loss took every report off the dashboard.

### The fix

The load and its retry go through `ɵTmDashboardChunks`, as the page and the report body do. Tiles of one type share one
load, so several that fail at once make one report and ask for one recovery. Each shows the platform's error view, and Try
again after a refused reload does what the other views do.

### Tests

Two in `tm-dashboard-grid.spec.ts`, which failed without the fix, and one browser flow in `recovery-reload.spec.ts`.

## Deviations, for the owner

1. **The summary is a second notification type** (`acme.invoices.assigned`), as SPEC-AMENDMENTS has it, so My settings shows
   two switches where it showed one. Email is off by default for both. **Whoever had turned the first email on gets nothing for
   a bulk assignment until they turn the second on too**: before, they had one email for each invoice of it. Nothing is
   copied from the first switch to the second, since no tenant outside development has preferences yet.
2. **The page is on the notification type, not on the request.** `NotificationTypeDescriptor` gains a last, optional
   `TargetPage`. Nothing passes an address as text, and the startup check can refuse a bad one.
3. **The summary's arguments** are `count`, `byUser`, `actorName`, `hasComment` and `comment`, where the example in spec 0028
   shows `count` and `comment` alone. The message format needs the two flags to leave a part out.
4. **A sensitive `core.Report` Read refuses an inline or a stored background export at its start**, as the export of
   entities does, because the job could not step up.
5. **A custom export's action must be of the report's own securable.** The startup check already said so. The export route
   now relies on it.
6. **The lines about Diagnostics and the support dialog stay as spec 0026 §8.4 words them** when the recovery is refused,
   where the other surfaces show the error view.

## Spec sentences to complete

| Spec | Sentence |
|---|---|
| 0021 §2.3 | The record sketch gains `string? TargetPage = null`: a tenant-relative path of lower-case segments, exclusive with `TargetResource`, checked at startup. The checks table of the same spec gains both rules |
| 0022 §4 | `link`: "the page the type names" is `ITellmaLinks.Page(tenantId, TargetPage)` |
| 0011 §5.10 | `ITellmaLinks` gains `Page(tenantId, page)` |
| 0024 §4.4, Failure | A press that finds no code, where nothing on the page can show a view, follows the same rule and says why in a sticky toast. A preload's failure stays quiet |
| 0024 §4.4, Failure | Once the document loads again for a lost script, a later loss in it says nothing. Nothing reloads for a dialog or a tile that is gone |
| 0024 §4.4, Failure | Work a reload would lose includes a picked file that still uploads, or whose upload failed and waits for a retry |
| 0024 §11, `client-outdated` | In a press's toast, Reload runs the same update as the views, in the toast, which stays under the update's title |
| 0028 §3.6 | The example's summary arguments, as in deviation 3 |
| 0028 §10.2, and the arrival toast | A notice with no target opens the page its type names; the toast's View shows for such a type too |
| 0031 §3.4, §11.3 | The questions before an edit's changes are lost load again under another address after a failed load. While they stay lost online, a press's toast says that a reload is needed |
| 0033 §6 | No grant is marked as depending on the viewer when another grant reaches the whole audience |
| 0034 (the studio) | The Definition, Preview and checks show the error view in their own place |
| 0035 (a tile's states) | A tile whose body did not load shows the platform's error view |

ARCHITECTURE.md says nothing that disagrees, so it is unchanged.

## Sizes

KB gzip, before and after, against the limit. No limit was raised.

| Chunk | Before | After | Limit |
|---|---|---|---|
| `@tellma/core` | 57.90 | 57.94 | 58 |
| support host | 2.47 | 2.50 | 2.5 |
| attention panels | 10.06 | 10.06 | 10.5 |
| shell | 19.81 | 19.78 | 20.5 |
| session panels | 6.12 | 6.24 | 6.25 |
| support | 14.97 | 14.97 | 15 |
| report studio | 12.46 | 12.45 | 12.5 |
| studio definition, preview, checks | 11.12, 1.69, 7.92 | the same | 11.15, 1.7, 8 |
| dashboards | 12.89 | 13.00 | 13 |
| dashboard editor | 12.18 | 12.19 | 12.2 |
| sharing | 2.11 | 2.17 | 5 |
| share dialog body | 8.26 | 8.28 | 8.3 |
| Arabic: reports, studio, dashboards | 2.70, 3.01, 0.99 | 2.82, 3.02, 0.98 | 3, 3.05, 1 |
| Acme `initialJs` | 243.90 | 243.92 | 260, warns at 244 |
| Acme `corePrimaryFirstFrame` | 56.38 | 56.35 | 56.5 |
| Acme `searchRoute` | 121.82 | 121.81 | 122 |
| Acme `detailsRoute` | 86.10 | 86.09 | 94.5 |
| Acme `echartsEngine` | 199.83 | 199.83 | 200 |
| Acme `workerShell` | 1454.20 | 1454.30 | warns at 1536 |

The support host and the dashboards are at their limits, and the session panels have 0.01 KB left. Acme's first load is 0.08 KB
under its warning. The bytes came from older code in the same chunks, with no change of behaviour meant. Read these for that: `src/api/tm-api-wire.ts`,
`src/l10n/tm-argument-formatter.ts`, `src/urls/tm-search-query.ts`, `src/urls/tm-urls.ts`, `src/nav/tm-navigation.ts`,
`src/requests/tm-request-log.ts`, `src/context/tm-page-registry.ts`, `src/app/tm-app-init.ts`,
`src/state/launch/tm-launch-cache.ts`, `shell/src/pins/tm-pins.ts` and `tm-pin-rules.ts`, `shell/src/launcher/tm-launcher.ts`,
`shell/src/app-bar/tm-app-bar.ts`, `dashboards/src/tm-home-greeting.ts` and `tm-dashboard-tile.ts`.

## Checks

The machine was shared and often fully loaded. After the full client runs below, two test files changed and no source:
`tm-attention.spec.ts` and `chunk-retry.spec.ts`. Each was run again.

| Check | Result |
|---|---|
| Solution build; format on the changed files | 0 warnings, 0 errors; clean |
| `Tellma.Core.Tests`, `Tellma.Core.Abstractions.Tests`, `Tellma.Core.AspNetCore.Tests` in full | 7,995 passed and 2 skipped; 1,093 passed; 1,214 passed |
| `Tellma.Core.IntegrationTests` (`ReportExport`, `ExcelBackground`, `Dashboard`, `ReportAudience`), on a container | 100 passed |
| `Tellma.Core.AspNetCore.IntegrationTests` (`ProjectedRoute`, `ReportOperation`, `WebApiProjection`) | 5 passed |
| Acme `SampleDataTests`; Acme `Web.Tests` | 21 passed; 81 passed |
| Client lint, typecheck, typecheck:emitted, api:check, build, size:check | Passed |
| `lint:test` | 624 passed |
| Core unit project in full | 5,318 passed, 2 failed, below |
| Acme client unit tests | 42 passed |
| Acme Release build with its budgets | 0 errors, 0 warnings |
| Browser flows in English and Arabic, on that build (13 spec files, 140 runs) | 132 passed, 1 skipped, 7 failed, below |

**The two unit failures.** One was a mistake in the new test of the attention verbs, which counted every error report where
another chunk can report one too. It now counts the model's own. The other, "preselects the query's root" in
`tm-report-studio.spec.ts`, waited 4 seconds for the definition under load. Both files then passed alone (84 tests). The
whole project was not run again after that.

**The seven browser failures.**

- Four were the two new flows of `chunk-retry.spec.ts`, in each language. They wrote to the session storage before the tab
  had a page of the app. Corrected, all four passed.
- One was the light theme's flow of `attention-panels.spec.ts`, in English, which ran out of its 60 seconds as the run began.
  It passed alone.
- Two are **a failure this batch did not cause and does not fix**: "the launcher finds the Assignments page by search" in
  `attention-assignments.spec.ts`, in each language. It failed again alone. With the client of the base commit it failed 6
  times in 6. On a tab's first visit the service worker answered none of the chunks asked for from about 5 s to 11 s
  after the start, then all of them at once, so the page came after the flow's 5 seconds. A person who clicks that soon
  sees the same empty page. The likely cause is the worker's install, which was not looked into further. GitHub's faster
  machines may not show it.

**The new browser flows fail without the fixes.** All four, in each language, were run with the client of the base commit,
and each failed where it should: no toast, no error view, no reload.

**Not run:** the full gate, other browsers than Chromium, the other flows, the integration classes this does not touch, and
anything on Linux.

## What to examine hardest

1. `tmPressFailure` and its callers: that no preload, hover or idle load can reach it, and that a press can never reload over
   unsaved work. The modals that say they hold no input stop saying so once their content is in.
2. `ReportExporter`: every source is authorized before anything is loaded, on both routes and in the job. A mistake here
   shows data.
3. `tm-dashboard-tile.ts`: one shared load per type, and its state after a refused reload.
4. The sizes above, and the simplified files.

## Review 1

### Findings

Read, not run: no build and no test was started. 0 blocking, 1 major, 10 minor. Client paths are under
`client/projects/core/tellma-core/` unless they start with another top folder.

#### Major

- **R1-1 (PC-F370). Who had turned the assignment email on gets no email for a bulk assignment, and deviation 1 says the
  opposite.** `distributions/acme/src/Tellma.Distro.Acme/AcmeNotifications.cs:43`,
  `src/core/Tellma.Core/Composition/CoreFeature.cs:267`. The email channel is off by default, and preferences are stored per
  type. The one switch used to cover single and bulk assignments. A member who turned it on has a row for
  `acme.invoice.assigned` alone, so the new `acme.invoices.assigned` falls back to off. Assign two invoices to that member:
  before, two emails; now, none, with nothing to say so. Deviation 1 warns only of a person who switched the first off, who
  "gets summaries until they switch the second off too". That cannot happen while the default is off. The owner's open
  question in issue 127 (is a separate switch acceptable?) would be answered on the wrong facts. The tests hide it:
  `EmailAssignmentsToAsync` (`distributions/acme/test/Tellma.Distro.Acme.IntegrationTests/SampleDataTests.cs:1502`) turns
  both types on. *Fix:* correct the deviation and put the question to the owner with this effect. If two switches stay, copy
  existing preferences to the new type. Add a test with the first type alone on, which pins whichever answer is given.

#### Minor

- **R1-2 (PC-F370, issue 151). The in-app side ignores `TargetPage`.** `attention-pages/src/tm-notification-open-body.ts:252`,
  `attention/src/tm-arrival-toasts.ts:152`, `src/attention/tm-notification-metadata.ts:14`. A type with `Inbox: true` and a
  `TargetPage` passes the startup check, and the descriptor's XML documentation says the page is what "a channel's link
  opens". Its email opens the page. Its inbox row opens the notifications list, and its toast has no View. The server's
  metadata already carries `targetPage`, but the client's type does not declare it. No type shipped today has both, so
  nothing shows yet. *Fix:* read `targetPage` in the open route and the toast, or refuse the pair at startup and say so in
  the documentation until it is built. See "Issue 151" below.
- **R1-3 (PC-F368). The total reads as doubtful when it is exact.** `sharing/src/tm-share-dialog-body.ts:625`. Any marked
  grant switches the wording. With an Everyone grant beside it, the server already counts every member, so nobody else can
  gain access through the marked one. The dialog still says "Additional users may have access". A `Through` entry whose row
  is shared with everyone, and that also has a marked grant, does the same (`src/core/Tellma.Core/Sharing/AudienceComposer.cs:50`).
  *Fix:* do not mark, or do not word it so, when an unmarked grant reaches the whole audience. Add a test for each side.
- **R1-4 (PC-F366). Reload in the press toast does not finish the update.** `src/app/tm-chunk-recovery.ts:182`. Spec 0024
  §11 has Reload on `client-outdated` run `TmUpdates.update()`, which finishes the download, says when it failed, and offers
  Reload anyway from the second failure. The error dialog, the error state and About do that. The toast's action goes
  through `tmRetryInPlace`, a plain `location.reload()`, as the inline route error views already did. After a check that
  answered `failed`, the user gets no word of the failed download. Also, with unsaved work the title becomes "This needs a
  reload…", so the toast no longer says that the app was updated. The new test holds only that a reload happens. *Fix:* for
  `client-outdated`, run the same update, best in one place for the toast and the inline views, and keep the update's title
  with the unsaved-work text as its detail. If the plain reload is meant, the spec should say so.
- **R1-5 (PC-F366). A second failure during the recovery reload says "You're offline".** `src/app/tm-chunk-recovery.ts:79`.
  The first failure writes the 30-second mark and calls `location.reload()`, which does not stop the page at once. Another
  one that arrives before the page goes finds the mark, gets `offline`, and shows a sticky, announced toast (or an error
  view) while online and reloading. Two of the new callers can do it alone: opening a panel calls `#call` twice, for the
  seen and then the read (`attention/src/tm-attention.ts:473` and `:485`), and two `run` presses that wait on one load each
  report it (`shell/src/tm-deferred-host.ts:89`). *Fix:* have `TmChunkRecovery` remember that it started a reload, and
  answer true from then on. How long the toast shows needs a browser to tell.
- **R1-6 (PC-F366, PC-F379). A dialog or a tile that is gone still reloads the document.**
  `shell/src/session/tm-shell-lazy-content.ts:103`, `src/support/tm-support-host.ts:174`,
  `shell/src/dialogs/tm-about-dialog.ts:406`, `dashboards/src/tm-dashboard-tile.ts:728`. Each asks for the recovery without
  checking that it is still there; the support host checks only after the ask. Open Keyboard shortcuts on a slow network,
  close it, go on reading: when its chunk fails, the page reloads for something nobody waits for. A dashboard left while its
  tiles load does the same to the next page. The slot popover and the launcher already ask only while someone waits, and
  the tile's old code ignored a destroyed tile. *Fix:* ask only while the dialog is open, or while a tile of the type is
  left. Add a test that closes first.
- **R1-7 (PC-F366). A running upload does not stop the reload.** `src/app/tm-chunk-error.ts:57`,
  `entity-editing/src/tm-value-editor.ts:689`. `writesInFlight` counts writes, not uploads, and an image or file field is
  marked dirty only once its blob is staged. Edit a record, pick a large file as the first change, press the bell while it
  uploads: if the panel's chunk is lost, the reload is judged safe, and the pick, the upload and the edit go, with no draft.
  The gap is older, but until now it needed a failure on the page itself. This batch lets any press in the shell reach it.
  *Fix:* count uploads in flight as unsafe, and complete spec 0024 §4.4's sentence. Rows of a child file list are not
  affected, since a row is added at once.
- **R1-8 (PC-F366). The studio's view for the lost checks shows a raw string key as a tooltip.**
  `report-studio/src/tm-report-studio.ts:165`, `report-studio/src/tm-studio-chunk-error.ts:52`. The input is named `title`
  and is set as a static attribute. Angular also writes a static attribute to the element, so hovering anywhere on the view
  shows "tm.studio.checksFailed", and assistive technology may read it. *Fix:* rename the input (`titleKey`), which leaves no
  native attribute of that name. Assert that the element has no `title`.
- **R1-9 (tests). The two new flows of `chunk-retry.spec.ts` depend on the machine's speed.**
  `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/chunk-retry.spec.ts:241` and `:284`. The recovery is spent before a
  navigation that passes every chunk through the test process, with a wait of up to 20 seconds, and the mark lasts 30
  seconds. When more than 30 pass between the mark and the failure, the app reloads instead of showing the toast or the
  view, and the flow fails. *Fix:* for the bell, write the mark just before the press. For the studio, write it from an init
  script, so it is as old as the document.
- **R1-10 (project rule). A specification is cited in a TSDoc comment.** `report-studio/src/tm-studio-model.ts:640`.
  `foldedValue`'s comment ends with "(spec 0033 §3.2)". AGENTS.md allows such a reference only in an inline comment, which
  is where the old code had it. *Fix:* move it to a line comment, and give the function its `@param` and `@returns`, as its
  neighbours have.
- **R1-11 (orchestrator, `c1ef516cf`). When the dialogs' chunk is lost, a changed edit can be neither cancelled nor left.**
  `details/src/tm-details-draft.ts:217`, `details/src/tm-details-controller.ts:1779`. Cancel's question needed no chunk of the
  details page's own before. It now shares the leave question's, loaded once as the edit starts. The comment says that one
  that asks after a failed load "loads again". In Chromium a module that failed stays failed for the life of its document,
  as `tm-chunk-error.ts` explains. So after one lost load, each Cancel answers "You're offline" while the user is online,
  Try again included, and the leave guard answers the same. Only a reload by hand helps, which nothing on the page
  suggests. The test passes because its fake loader recovers. *Fix:* after a module's failure, say what the other surfaces say
  (this needs a reload; the changes come back from the draft), or ask Cancel's question from code already loaded. Correct the
  comment.

#### Issue 151

Not fully met.

| Point of the issue | State |
|---|---|
| A member on the type that names the page | Met: `TargetPage`, with its startup checks |
| The links service builds the address | Met: `ITellmaLinks.Page` |
| The email channel uses it without a target | Met, and a type the registry no longer has falls back to the home link |
| The in-app channel uses it without a target | Missing (R1-2) |
| Tests: a type with a page, and one without | Met, for the email |
| Test: a page the recipient may not open | Missing. The assignments page needs no permission, so nothing shows it today |

#### Deviations

2 to 6 are justified. 1 is allowed by the specs, but its stated effect is wrong (R1-1), so the owner should decide it again.

#### Examined, with nothing to report

- **PC-F367.** Every source is authorized before anything loads, on both routes and in the job.
- **PC-F369.**
- **The simplified files.** All those listed under "Sizes", `tm-api-wire.ts` first, and the studio's model, state and handoff,
  were read before and after. No change of behaviour, error path or order of effects was found. The strings that were removed
  have no reader left, in English or Arabic.
- **The orchestrator's `0c04bc75b`**, and in `c1ef516cf` the grid's clamp, the search diagnostics and the controller's signals.

#### Not settled by reading

- How long the wrong toast of R1-5 stays before the page goes.
- Whether the sizes hold.
- The launcher's search failure in `attention-assignments.spec.ts`, which the "Checks" above call older than this batch.

### Responses

All eleven findings were checked against the code. R1-4 holds for the toast and not for the inline views; the other ten hold.
R1-7 and R1-11 build on what PC-FB56 and PC-FB57 landed, so their answers follow the merge of `pc/PC-FB61`, in a commit of
their own. Every new or changed test was seen failing with its fix taken out: fifteen in the client, two in
`AudienceComposerTests`. The test of R1-1 pins a behaviour that did not change.

- **R1-1. Corrected and pinned.** Two types stay, both off by default, and nothing is copied. Deviation 1 now says what
  happens, for the owner to decide again. The two switches read "A sales invoice is assigned to you on its own" and "Several
  sales invoices are assigned to you at once: one summary for them all", in Arabic too. `SampleDataTests` has a member with
  the first type alone on: nothing for two invoices, an email for one, and the summary once the second is on.
- **R1-2. Built.** The client's metadata type declares `targetPage`. A row with no target opens its type's page, through the
  same open route as every row, and the arrival toast shows View for it. No address is passed as text: the page becomes one
  through `TmUrls.page`. A page the recipient may not open shows the app's own refusal. A test holds that the browser is sent
  there once and nowhere after. The descriptor's documentation names all three places.
- **R1-3. Fixed on the server, which has the facts.** It marks no grant while one reaches the whole audience: an Everyone
  grant, a public role, or a row seen through that has one. The dialog's rule is unchanged, with a test that an unmarked
  Everyone total reads as exact. `AudienceComposerTests` has both forms on the row itself and on a row seen through.
- **R1-4. Fixed for the toast.** The inline views already ran the update: `TmRouteError.ngOnInit` loads the error views and
  shows their client-outdated state, whose Reload is `TmErrorUpdates.update()`, and falls back to the plain reload only when
  that code cannot load. `tm-route-error.spec.ts` has held this since before the batch. The toast now runs the same flow, over
  the same update service, in `updates/src/tm-update-toast.ts` (it did not fit in the errors entry point): busy while the
  version downloads, the failure said, Reload anyway from the second. It keeps "… was updated" as its title, with the
  unsaved-work text as its detail. A toast blocks nothing, so it asks about unsaved work at the press and again once the
  download ends. The update service gave the verdict, so its code has always loaded by then.
- **R1-5. Fixed.** `TmChunkRecovery` remembers that it started a reload, and answers true from then on. The older test
  "reports nothing for a reload this document starts" expected `offline` for the second failure, which is the fault found
  here, so that one expectation changed.
- **R1-6. Fixed in all four places.** The failure is still reported. The tiles that share a load are counted, and one that
  goes leaves the count, so the page reloads only while a tile is left. Each has a test that closes first.
- **R1-7. Met by the merge, and pinned.** PC-FB56 made the record count an upload that runs, or that failed and waits, among
  its unsaved changes (`uploads.ɵheld()` in `tm-details-record.ts`), and the page context publishes that. So the reload is
  unsafe from the pick on, and no source changed here. A test in `tm-details-host.spec.ts` asks `tmReloadSafety` itself:
  unsafe while the file uploads, safe once it is cancelled. An action dialog's upload was already covered by its open modal.
- **R1-8. Fixed.** The input is `titleKey`, and the test holds that the element has no `title`.
- **R1-9. Fixed.** The bell's flow writes the mark just before the press. The studio's writes it from an init script.
- **R1-10. Fixed.** The reference is a line comment, and the function has its `@param` and `@returns`.
- **R1-11. Fixed.** The questions load through PC-FB61's `tmReimport`, so the next Cancel, or the next navigation, loads the
  lost chunk under another address, and the edit is never stuck once the network is back. While the chunk stays lost and the
  browser is online, the press's toast says that a reload is needed and to save first, and never that the user is offline.
  Offline, the error dialog says so as before. The changes stay in the page either way. A browser flow in
  `chunk-retry.spec.ts` holds both halves in one document. The entity picker's Create and Edit page said nothing at all when
  the question could not load; it now says why too, with a test. The comment in `tm-details-draft.ts` is corrected.

### The merge of `pc/PC-FB61`

The merge of `b0644f446` is a commit of its own, `af9e48e38`. Five files conflicted:

| File | How it was settled |
|---|---|
| `attention/src/tm-attention-panels.spec.ts`, `src/app/tm-chunk-recovery.spec.ts` | The imports of both sides |
| `report-studio/src/tm-report-studio.ts` | Their trigger for the checks (also at once for a reader, and once a detail changed), with this batch's error view |
| `report-studio/src/tm-studio-item-editor.ts` | This batch's shared label keys, with their read-only binding |
| Acme's `README.md`, the Services row | Both texts |

`entities-chunk.json` merged by itself, and holds every entry of both sides. A report-page test of this batch gained the
`hasDirectGrant` their type now requires. `client/api` and Acme's `web.json` were written again with their switches. The latter
changed by one sentence, the documentation of R1-3's flag.

### Sizes on the merged tree

KB gzip. No limit was raised.

| Chunk | Size | Limit |
|---|---|---|
| `@tellma/core` | 57.82 | 58 |
| support host; session panels | 2.50; 6.24 | 2.5; 6.25 |
| details; its save, questions and picker page | 30.47; 6.98, 1.29, 1.78 | 30.5; 7, 1.5, 2 |
| dashboards; its editor | 12.91; 12.14 | 13; 12.2 |
| report studio; its checks, definition, preview | 12.40; 7.92, 11.14, 1.69 | 12.5; 8, 11.15, 1.7 |
| errors; updates | 6.48; 2.49 | 6.5; 2.5 |
| sharing; its dialog body | 2.17; 8.28 | 2.2; 8.3 |
| Acme `initialJs` | 243.81 | 260, warns at 244 |
| Acme `corePrimaryFirstFrame` | 56.45 | 56.5 |
| Acme `searchRoute`, `detailsRoute` | 121.82, 86.21 | 122, 94.5 |
| Acme `editableGrid`, `firstChart` | 164.85, 208.88 | 165.5, 209 |
| Acme `reportStudio`, `dashboardEditor` | 105.60, 18.74 | 106, 19 |
| Acme `echartsEngine`, `workerShell` | 199.83, 1460.80 | 200, warns at 1536 |

The bytes came from older code, with no change of behaviour meant. Read these for that:

- `updates/src/tm-updates.ts`, `errors/src/tm-error-presenter.ts` and `shell/src/session/tm-session-panels.ts`.
- `dashboards/src/tm-dashboard-tile.ts`, whose "View all" is now a router link instead of its own press handling, and
  `tm-pack-dashboard.ts` and `tm-list-tiles.ts`.
- `details/src/tm-details-controller.ts`, and `tm-details-model.ts`, which now holds three helpers that
  `tm-details-schema.ts`, `tm-field.ts` and `tm-details-extra.ts` each had.
- For Acme's `corePrimaryFirstFrame`, which the merge put 54 bytes over: `src/json/tm-decimals.ts` (two checks that could not
  fail are gone), `src/support/tm-support.ts` (`canSend`), `src/app/tm-app-init.ts` and `src/app/tm-chunk-recovery.ts`.

### Checks on the merged tree

Two other agents used the machine at the same time. The last source change is the one for `corePrimaryFirstFrame`. The client
gates, the core unit project, the Acme build and the browser flows ran on the tree that holds it. The rest does not depend on it.

| Check | Result |
|---|---|
| Solution build | 0 warnings, 0 errors |
| `Tellma.Core.Tests`; `Tellma.Core.Abstractions.Tests`; `Tellma.Core.AspNetCore.Tests` | 8,044 passed and 2 skipped; 1,093 passed; 1,221 passed |
| Acme `Web.Tests` | 81 passed, once `web.json` was written again |
| Acme `SampleDataTests`, on a container | 23 passed |
| `Tellma.Core.AspNetCore.IntegrationTests` (`ProjectedRoute`, `ReportOperation`, `WebApiProjection`, `RoleOperation`, `RoundTripBudget`) | 9 passed |
| `Tellma.Core.IntegrationTests` (`ReportExport`, `ExcelBackground`, `Dashboard`, `ReportAudience`, `UserWrite`, `SupportRequest`, `UserSelfService`) | 163 passed |
| Client typecheck, typecheck:emitted, lint, build, size:check, api:check | Passed |
| `lint:test`, before the last source change | 636 passed |
| Core unit project in full | 5,513 passed |
| `core-ui` specs the merge touched; Acme client unit tests; both before the last source change | 124 passed; 55 passed |
| Acme Release build with its budgets | 0 errors, 0 warnings |
| `chunk-retry`, `recovery-reload`, `attention-assignments`, in English and Arabic | 34 passed |
| 13 more spec files (attention panels and settings, dashboards, reports, home, details, My settings, support, studio, credit review), in both languages | 94 passed, 1 skipped, 1 failed, below |

**The browser failure.** "A summary over invoice lines is built and saved in the studio…" in `report-journeys.spec.ts` failed once, in
Arabic. It waits for `?child=` in the address, which the details page removes once it has gone to the line. The trace shows the
address with `child` when the click ended, and without it at the test's first look. So it is a race in the test, older than
this batch. Run alone, it
passed 6 times in 6. The test was left as it is.

"The launcher finds the Assignments page by search", which the first "Checks" above list as failing, passed in both languages.
Why was not looked into.

**The new flow without its fix.** With a client of this tree that lacks only the fix of R1-11, the flow of the lost question
fails in both languages, where it waits for the toast.

**Not run:** the full gate, other browsers than Chromium, the other flows and integration classes, and anything on Linux.
