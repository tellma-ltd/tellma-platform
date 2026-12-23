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
| An update is ready, or could not be fetched | A toast that the app was updated, with Reload |
| A reload could lose unsaved work | A toast that says so. Its action checks again, and reloads once the work is saved |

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
- My settings now tells the two switches apart: "One sales invoice is assigned to you" and "Several sales invoices are
  assigned to you at once".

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
   two switches where it showed one. A person who switched the first off gets summaries until they switch the second off too.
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
| 0028 §3.6 | The example's summary arguments, as in deviation 3 |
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

### Responses
