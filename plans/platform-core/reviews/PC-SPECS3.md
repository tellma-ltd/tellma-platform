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
- **ARCHITECTURE.md:** nothing in it disagrees.

## For the owner

- **Two loads do not ask whether anyone still waits.** Row 21 names the surfaces that check before they ask for the recovery
  reload. `app/admin/src/users/tm-user-preferences-dialog.ts` and `app/attention-pages/src/tm-chunk-load.ts` ask for it even
  after they were closed or left. The reload's other guards hold, so no unsaved work is lost.
