# PC-SPECS3: the last fix batches' rules

The spec sentences that PC-FB58 to PC-FB62 owe, each checked against the code of this branch. Only `docs/specs` changed.
Paths are shortened: `core/` is `src/core/`, `ui/` is `client/projects/core/tellma-core-ui/`, `app/` is
`client/projects/core/tellma-core/`, `tools/` is `client/projects/core/tellma-core-tools/`.

## Edits

| # | Spec and section | What it says | Source | Checked in |
|---|---|---|---|---|
| 1 | 0014 §3.7 rule 4 | A stamp above the running version is unsupported too | PC-FB58 | `core/Tellma.Core/Access/RoleAccessRules.cs`, `core/Tellma.Core.Queryex/QueryexLanguage.cs` |
| 2 | 0014 §3.7 rule 4, bullets | The confirmation is `confirm-filters`; what is confirmed is what was read, else `FilterChanged`; a stamp above the version can't be confirmed | PC-FB58 | `RoleAccessRules.cs` (`CheckConfirmationAsync`), `core/Tellma.Core.Abstractions/Access/ConfirmFiltersArguments.cs` |
| 3 | 0014 §3.7, `FilterQueryexVersion` | A confirmation moves the stamp too | PC-FB58 | `core/Tellma.Core/Users/RoleService.cs` (`ComposeConfirmation`) |
| 4 | 0014 §8.4 | A confirmation tests every permission it names for escalation | PC-FB58 | `RoleAccessRules.cs` (`CheckEscalation`) |
| 5 | 0014 Appendix A | `FilterVersionUnsupported` reworded, `Permissions.FilterChanged` added | PC-FB58 | `RoleAccessRules.cs`, `RoleService.cs`, `AccessCodes.cs` |
| 6 | 0018 Goals and §4 | `RoleService` adds one action | PC-FB58 | `RoleService.cs` |
| 7 | 0018 §4.1 | The filter rules run for a confirmation too | PC-FB58 | `RoleAccessRules.cs` |
| 8 | 0018 §4.2 and §8.1 | `confirm-filters` takes 2 round trips | PC-FB58 | `test/core/Tellma.Core.AspNetCore.IntegrationTests/Serial/RoundTripBudgetTests.cs` |
| 9 | 0018 §4.4, new | The action's arguments, access, rules and persist | PC-FB58 | `RoleService.cs` (`ConfirmFiltersAsync`), `ConfirmFiltersArguments.cs` |
| 10 | 0032 §5.3 | Who sees Review and confirm, in which modes, when Confirm is disabled, its messages, and that unsaved edits stay | PC-FB58 | `app/admin/src/roles/tm-filter-review.ts`, `tm-role-permissions.ts`, `tm-permission-editors.ts` |
| 11 | 0032 §5.5 | A problem matches its row by the permission's id, and drops once the row differs from the stored one (the spec said by resource, action and filter) | found while checking 10 | `tm-role-permissions.ts` (`#drifted`) |
| 12 | 0010 §C.15 | The template's `commit` also closes a read-only pane, and writes nothing | PC-FB58 | `ui/grid-editing/editing.ts`, `editor-session.ts` |
| 13 | 0010 §B.4, Readonly | The text of a readonly select's trigger can be selected and copied | PC-FB58 | `ui/select/tm-select.css`, `ui/multi-select/tm-multi-select.ts` |
| 14 | 0010 §B.4, `tm-option` | An option without content shows its `label` | PC-FB58 | `ui/select/tm-option.ts` |
| 15 | 0023 §8.4 | `readonly` on the reorder list, in the sketch and as a bullet | PC-FB58 | `ui/reorder-list/tm-reorder-list.ts` |
| 16 | 0034 §12.1 | A read-only studio shows the drill-through columns as text | PC-FB58 | `app/report-studio/src/tm-studio-definition.ts` |
| 17 | 0034 §12.4 | When the hint that says how to add a parameter shows, and to whom | PC-FB58 | `tm-studio-definition.ts`, `tm-report-studio-strings.ts` |
| 18 | 0034 §12.7 | The checks load at once on a read-only report | PC-FB58 | `app/report-studio/src/tm-report-studio.ts` |
| 19 | 0034 §12.2 | The definition, the preview and the checks show the error view when their code did not load | PC-FB60 | `tm-report-studio.ts`, `tm-studio-chunk-error.ts` |
| 20 | 0024 §3.3 | The Entities chunk loads on the report studio's route too | PC-FB58 | `app/src/routes/tm-route-host.ts` |
| 21 | 0024 §4.4, Failure | What a press shows when its code did not load; a preload, and a dialog or tile that is gone, ask for nothing | PC-FB60 | `app/src/app/tm-chunk-recovery.ts` (`tmPressFailure`), `app/dashboards/src/tm-dashboard-tile.ts`, `app/shell/src/` |
| 22 | 0024 §4.4, "Would a reload lose work?" | A file still uploading, or waiting for Try again, counts | PC-FB60 | `app/src/app/tm-chunk-error.ts` (`tmReloadSafety`), `app/details/src/tm-details-controller.ts` |
| 23 | 0024 §4.4, Guards | Once a document asked to be loaded again, a further loss shows nothing | PC-FB60 | `tm-chunk-recovery.ts` (`reload`) |
| 24 | 0024 §11, Reload | The same steps run in a press's toast, and the unsaved work is asked about twice | PC-FB60 | `app/updates/src/tm-update-toast.ts` |
| 25 | 0024 §12, Deferred chunks | `size:check` refuses a ceiling on a chunk loaded at once | PC-FB61 | `client/tools/lazy-chunks.mjs` |
| 26 | 0024 §12, Interactions | The four names and levels, what is left out, what a failure names, and the chunks each definition lists | PC-FB61 | `tools/src/checks/budgets.ts`, `tools/README.md` |
| 27 | 0021 §2.3 | `TargetPage`, in the sketch and the member table; the `TargetResource` row refers to it | PC-FB60 | `core/Tellma.Core.Abstractions/Notifications/NotificationTypeDescriptor.cs`, `core/Tellma.Core/Notifications/NotificationNames.cs` |
| 28 | 0021 §2.5 | The client reads `TargetPage` too | PC-FB60 | `app/src/attention/tm-notification-metadata.ts` |
| 29 | 0021 §11 | The startup check's two rules for it | PC-FB60 | `core/Tellma.Core/Composition/Checks/NotificationTypesCheck.cs` |
| 30 | 0022 §4 | The email's link is `ITellmaLinks.Page` when the type names a page | PC-FB60 | `core/Tellma.Core/Notifications/EmailNotificationChannel.cs` |
| 31 | 0011 §5.10 | `ITellmaLinks.Page`, its caller and an example | PC-FB60 | `core/Tellma.Core/Composition/TellmaLinks.cs` |
| 32 | 0028 §3.6 | The summary's arguments, why it has two flags, and its page | PC-FB60 | `distributions/acme/src/Tellma.Distro.Acme/Services/SalesInvoiceService.cs`, `AcmeNotifications.cs` |
| 33 | 0028 §5.1 | `targetPage` on `TmNotificationTypeMetadata` | PC-FB60 | `tm-notification-metadata.ts` |
| 34 | 0028 §8.1 | The toast's View also shows for a type that names a page | PC-FB60 | `app/attention/src/tm-arrival-toasts.ts` |
| 35 | 0028 §10.2 | The open route opens the page the type names | PC-FB60 | `app/attention-pages/src/tm-notification-open-body.ts` |
| 36 | 0031 §9, with §3.4 and §11.3 referring to it | The questions load again under another address, and what the page says while they stay lost | PC-FB60 | `app/details/src/tm-details-dialogs.ts`, `tm-leave-guard.ts`, `app/src/app/tm-reimport.ts` |
| 37 | 0033 §6.2 | No grant depends on the viewer beside one that reaches everyone | PC-FB60 | `core/Tellma.Core/Sharing/AudienceComposer.cs` |
| 38 | 0035 §8.6 | A tile whose body did not load | PC-FB60 | `tm-dashboard-tile.ts` |
| 39 | 0015 §6.3 | A row a hook adds never carries a sent row's error path | PC-FB61 | `core/Tellma.Core/Crud/Save/SaveRun.cs` (`Descend`) |
| 40 | 0016 §12.1 | Bytes serialized beforehand are described as the type they hold | PC-FB61 | `core/Tellma.Core.AspNetCore/OpenApi/SchemaJson.cs` |
| 41 | 0018 §6.3 | What the sample role `Sales` may do, the credit-exposure report included | PC-FB61 | `distributions/acme/src/Tellma.Distro.Acme/Development/AcmeSampleDataStep.cs` |
| 42 | 0025 §5.3 step 4 | A sync that a header or an event started waits up to 2 s for the tab's own writes | found while checking 43 | `app/src/state/sync/tm-cache-refresher.ts` (`#run`) |
| 43 | 0025 §5.3, after "Out of order" | Overlapping writes of one tab, and the three known gaps | PC-FB62 | `tm-cache-refresher.ts` (`observe`, `ɵwriting`, `#run`) |

## Not edited

- **PC-FB59:** 0030 §5.3, 0031 §4.2, §7.2 and §12, and 0034 §8.3 already say what the code does.
- **0033, exports and the notification category (PC-FB60):** §2.2 and §7 already say it.
- **The message of `FilterChanged`** is in 0032 §5.3, where the popup shows it, and not in §5.5, whose table lists the reasons
  of drift.
- **0023 has no section on the select.** Its two rules are in 0010 §B.4, which owns what both selects share.
- **ARCHITECTURE.md:** a search for the topics of these edits found nothing that disagrees.

## The second part: PC-FB63

Checked against PC-FB63's final code, `f9edda17a`, which this branch does not hold yet.

| # | Spec and section | What it says | Checked in |
|---|---|---|---|
| 44 | 0024 §2.1 | `tm/lazy-layouts` accepts the import inside `tmWithStrings` | `tools/src/eslint/rules/lazy-layouts.ts` |
| 45 | 0024 §2.2 | `TmFeatureStrings`, `TmStringsFeature` and `tmWithStrings` in the sketch | `app/src/app/tm-app-config.ts`, `app/src/l10n/tm-with-strings.ts` |
| 46 | 0024 §2.6 step 3 | The build preloads Latin's text face alone | `tools/src/output/preloads.ts` (`tmFirstPaintFonts`) |
| 47 | 0024 §3.3 | Only the shared tables load before the first render; the initial page's come with its code | `app/src/app/tm-app-init.ts`, `app/src/routes/tm-route-hosts.ts` |
| 48 | 0024 §4.3 step 2 | The same | as 47 |
| 49 | 0024 §4.4, Failure (row 21 again) | No reload for any dialog that is gone, since the two loads that did not ask now do | `app/admin/src/users/tm-user-preferences-dialog.ts`, `app/attention-pages/src/tm-chunk-load.ts` |
| 50 | 0024 §7.2 step 1 | What a switch loads, and what can fail it | `app/src/l10n/tm-localization.ts` (`#apply`, `#loadLanguage`) |
| 51 | 0024 §7.3 | The tables' two parts, `tmWithStrings`, the switch, a lost table, the ellipsis and which text wins. The bullet on the pins went: their table is a shared one | `app/src/l10n/tm-feature-tables.ts`, `tm-localization.ts`, `client/projects/locale/tellma-locale-ar/tm-arabic.ts`, `app/src/support/tm-support.ts` |
| 52 | 0024 §7.6, Fonts | Which face is preloaded, how another script's comes, and when the monospaced ones do | `preloads.ts`, `client/projects/locale/tellma-locale-ar/styles.css` |
| 53 | 0024 §13, tests | The localization row's new cases, and a row for the check over the sources | `app/src/l10n/tm-feature-strings.spec.ts`, `client/tools/tests/feature-strings.spec.mts` |
| 54 | 0024 §13, the Acme e2e host | A published app runs on its published web host, which serves it precompressed | `distributions/acme/test/Tellma.Distro.Acme.E2E/host/web-host.mjs` |
| 55 | 0034 §2.1 | The customer's declaration names the report's strings | `distributions/acme/src/Tellma.Distro.Acme.Client/src/app/acme.feature.ts` |
| 56 | 0035 §4.3 | The lint rule's accepted forms | as 44 |

Not edited:

- **0024 §12, Cold launch:** it already says that the published host is measured, with its precompressed files.
- **0002 §7, 0010 Part A and §B.3, 0013, 0023, 0025 and 0029:** what they say of the string packs, the loader seam and the
  switch holds. 0002's preloading step is the one a page showing every script runs.

For the owner: 0027 §1 says a tenant launch never downloads the tenantless pages' chunk. The build adds a `prefetch` link for
it to the document (`preloads.ts`, `tmShellModulePreloads`), so every cold launch does. The owner decides it with issue 58, so
the sentence stands until then.

## The third part: PC-FB64

Rows 57, 59, 60 and 61 were checked against PC-FB64's final code, `1fc6506ca`, and row 58 against PC-FB63's, `f9edda17a`. This
branch holds neither yet.

| # | Spec and section | What it says | Checked in |
|---|---|---|---|
| 57 | 0004 §16 | What each rendering probe times, and that one which measured nothing fails | `client/e2e/specs/throttled-rendering.spec.ts`, `client/e2e/support/scroll-probe.ts`, `client/e2e/support/paint-probe.ts` |
| 58 | 0024 §12, Deferred chunks | 1 KB for the chunk that loads the features' tables | `client/projects/core/tellma-core/package.json` (`tm-feature-tables`) |
| 59 | 0024 §12, Landing pages | The dashboard's two figures, with the server held and no limit | `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/nightly.spec.ts`, `support/dashboards.ts` there |
| 60 | 0033 §15, Time | The cold run's line of 2.4 s, and what a cold run covers | `test/core/Tellma.Core.IntegrationTests/Reports/ReportPerformanceTests.cs` |
| 61 | 0033 §15, the override | It has no effect on CI, and the results name it | `test/shared/Tellma.Testing.Support/Performance/TimeBudget.cs`, `.github/workflows/nightly-tier.yml` |

Not edited: 0024 §12 names no override of a time budget, so it does not say that one is without effect on CI. For the browser
suites it would be untrue: `TM_PERF_MULTIPLIER` replaces the CI multiplier wherever it is set, CI included
(`distributions/acme/test/Tellma.Distro.Acme.E2E/support/acme.ts`). No workflow sets it.

## The last part: PC-FB65

Checked against PC-FB65's final code, `34d282ad3`, which this branch does not hold yet.

| # | Spec and section | What it says | Checked in |
|---|---|---|---|
| 62 | 0025 §9.4, the table | The hidden flush does not follow a `pagehide` that sent every key | `client/projects/core/tellma-core/src/state/prefs/tm-preferences.ts` (the constructor's listeners) |
| 63 | 0025 §9.4, On `pagehide` | What the hidden flush after it does, and what a page that lives on does. A key over the cap is left out of the call, not dropped: it stays dirty | the same file (`#pagehide`, `#due`, `#fire`) |
| 64 | 0025's test table, Preferences | The new cases | `tm-preferences.spec.ts` beside it |

Not edited: no spec lists the browser suite's own tenants (9 to 15) or their testers. 0011 §5.7 and 0018 §6.3 name tenants 1 and
2, which are all that the seed provisions, and the list of principals in 0018 §6.3 says that the seed owns the full one.
