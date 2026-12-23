# PC-FB50: Jobs and notification senders

## Implementer notes

PC-FB50 is a fix batch of five items, done in this order, one local commit each: **PC-F314** (#144),
**PC-F316** (#123, item 23), **PC-F315** (#123, item 24), **PC-F317** (#126, both rulings) and
**PC-F318** (#123, item 25). Base a5b0e1b01. No item was dropped. No `docs/` file changed.
ARCHITECTURE.md says nothing on these points and needed no change.

### PC-F314: an action that committed in part never runs again

**The defect.** A handler's action that committed and then raised `PartialFailureException` was recorded
like any other failure. The job retried, and the action ran again on rows it had already changed.

**The rule now.** `JobEnding.HasCommitted` tells such an ending from the others, and `JobOutcomeRules.Committed`
settles it as `Failed` at once, whatever attempts are left, with the partial failure's own code, its results
and its failed ids (`JobPartialFailures`). A handler that catches the exception itself says the same through
`JobItem.FailPartially`. Each such end logs `JobActionPartiallyFailed`.

**Tests.** `JobRunTests` runs a real entity action through the worker. It sees one dispatch, `Failed`, the code
and the results. Without the rule, 4 of 4 integration cases and 4 of 34 `JobOutcomeRulesTests` failed.

### PC-F316: an interrupted attempt does not count as a failed one

**The defect.** A guard that failed at the completion (a moved tag, a tenant state) and a host stop both spent
an attempt. A few deployments could fail a job whose handler never went wrong.

**The rule now.** `core.Jobs.Interruptions` counts them apart. The completion gives the attempt back and adds one
interruption. The twentieth (`JobLimits.MaxInterruptions`) ends the job as `Failed` with
`Jobs.InterruptionsExhausted`. Retry and resume reset both counts, and a completion never lowers this one. A run
that a crash ended still spends its attempt, since nobody was left to say what happened.

- **An untouched row that a host stop releases does not count.** The brief said it should unless the spec says
  otherwise, and it does: 0020 §5.4's table sets `Interrupted` = 0 for `Released`, and §5.5 counts only
  `Interrupted` completions.
- The three migration sets were regenerated with dotnet-ef. The diff holds the column, the `JobOutcomeList`
  column and changed hashes, and `has-pending-model-changes` reports none for each set.

**Tests.** Integration: the guard failure, the moved tag, the nineteenth and twentieth interruption (guard and host
stop), the crash, the stop on a last attempt, retry and resume, and an import that is interrupted every time and
keeps what it committed. With interruptions recorded as retries 6 of 7 failed (the crash test rightly passes);
with no limit 3 of 7 failed.

### PC-F315: a held lease outlasts a longer catalog outage

**The defect.** Beyond `MaxStaleness` no scope opens, so the renewals stopped too. The lease of a running job
lapsed, and another instance could start the job a second time once the catalog answered.

**The rule now.**

- `TenantRegistry` answers one more question, through the internal `ILeaseRenewalTenants`, implemented
  explicitly: the last-known entry for a lease claimed at a given location. The answer is null once the snapshot
  was last confirmed longer ago than `MaxStaleness` + `Tellma:Catalog:LeaseRenewalGrace`, when the entry is
  neither `Active` nor `ReadOnly`, or when its location is not the lease's.
- `JobRenewal` tries the normal scope first. Only `catalog-unavailable` sends it to `StaleLeaseRenewal`, which
  opens its own connection to the entry and sends the renewal statement alone, in no tenant scope.
- A lease remembers the location of its claim (`JobClaim.Location`). One claimed elsewhere, or at an unknown
  place, is left out and lapses, and the renewal then fails for the tenant, so it backs off.
- Every other lookup, connection, scope, claim, poll and completion keeps the refusal.

**Tests.** `LeaseRenewalTenantsTests` pins the bound to the millisecond, the states, the move, the removal, the
never-loaded snapshot, the zero grace, every other door still shut within the grace, the option's bounds, and by
reflection that `StaleLeaseRenewal` alone takes the door and `JobRenewal` alone takes `StaleLeaseRenewal`.
`JobRunTests` runs a job through an outage: the lease is extended with its progress, another instance finds
nothing to claim once the old end has passed, and the final renewal works. A known suspension or relocation leaves
the lease as it was.

Seen failing: with no stale path (2 of 2), any known state (6 failures), any known place (4), no bound (4 of 16),
no grace (5), every door open within the grace (3), no option bounds (2).

### PC-F317: channel senders that write rows, and a refused test message

**Senders.** A sender that enlisted rows was refused everywhere, the delivery job's frame included, because a frame
admits only the class it was opened for and the email outbox. `NotificationDeliveryHandler` now names its senders
to its frame (`INotificationDeliveryFrame.AdmitSenders`). The frame accepts them only if it was opened for that
handler. The pair, target and phase checks are unchanged, and `IOpenWriteHost` is too.

**`Rejected`.** A message the provider refused was answered as `503`, as an outage is. `TestNotificationResult` has
`Rejected`, the email channel answers it, and the `rejected` count follows the answer; `TestMessageRejectedException`
is gone. The Notifications section shows it inline and announces it. For email it says the address was refused and
links to the profile. For another channel it names the channel.

**Tests.** `EnlistmentTests` (admitted; not admitted yet; no declared pair; after the persist; another job's frame;
an API action's frame) and `OutboxTests` on SQL Server (rows commit with the completion beside the emails, are lost
with a failed attempt and written once by the next, refused in another job). `EmailTestNotificationTests`,
`UserNotificationTests`, the section's client spec and a browser spec in English and Arabic.

Seen failing: senders never admitted (3 failures), admitted by any frame (1), participants everywhere (3), and the
refusal answered as an outage (1). In the client: the refusal read as "not configured" (2), a refusal that links nowhere (1), every refusal linking to the profile (1).
The `rejected` metric cannot be forgotten silently: without its arm the switch does not compile.

### PC-F318: job labels are the client's

`JobLabels`, its registration and its tests are gone: nothing on the server read it. The client's
`tm-attention-text.spec.ts` now pins the whole order in English and Arabic. The `jobHandlers` section golden
stays on the server, in `JobHandlersSectionTests`. That golden also shows that Core declares every platform
handler's label, and `CoreResourcesTests` that the Arabic resources are complete.

Seen failing: the own label skipped (3), the entity argument left as its name (2), an undeclared own label shown as its
key (2), no handler label (2).

### Deviations

1. **PC-F314 names.** `JobItem.FailPartially`, the code `Jobs.PartialFailure` (when the exception's own code
   cannot be stored), the arguments `count`, `failed` and `results` and the order they are dropped in when too long,
   and the event `JobActionPartiallyFailed`.
2. **PC-F316 names.** `JobLimits.MaxInterruptions` = 20 and `Jobs.InterruptionsExhausted`. The specs give no number.
3. **PC-F316, released rows** do not count, as said above.
4. **PC-F315 option.** `Tellma:Catalog:LeaseRenewalGrace`, 15 minutes, 0 to 1 hour, counted past `MaxStaleness`.
   Zero turns it off.
5. **PC-F315, no `job.changed`** follows a renewal made this way, since nobody reaches the tenant then. Each one
   logs `JobLeasesRenewedOnStaleCatalog` at Warning.
6. **PC-F317 seam.** The handler names its senders to the frame, instead of the frame looking them up. A sender's
   pair exists only if a feature contributes it by its class, not by a factory; `INotificationChannel` says so.

### Spec sentences to change

- **0020 §2.1, §3.3, §3.4 rule 3, §3.6, §5.6**: name `Jobs.PartialFailure`, `JobItem.FailPartially`, the arguments and
  the log event.
- **0020 §3.4, §5.5**: the interruption limit is 20 for every handler, and the code is `Jobs.InterruptionsExhausted`.
- **0011 §3.4**: "a further bounded period" is `Tellma:Catalog:LeaseRenewalGrace`, 15 minutes past `MaxStaleness`, at
  most an hour. The sentence counts it from the last confirmation, so say that it starts after `MaxStaleness`.
- **0020 §5.2**: a renewal made this way raises no `job.changed`.
- **0021 §4.4**: a sender that writes rows is contributed by its class, so that the composition holds its pair.
- **0028 §10.3**: the two texts of `Rejected`.

### Open risks

1. **A job that finishes during the outage records nothing.** Completions are outside the exception, so the job runs
   again once its lease lapses and the catalog answers. This follows from the ruling, which lets the renewal alone through.
2. **A suspension written during the outage** goes unseen for at most the grace, by the renewal alone.
3. **A location's credential profile** is part of the comparison, so changing only the profile also stops the
   renewals of leases claimed before.

### Sizes

Gzip KB. "Before" is the brief's baseline, which counts a batch that lands before this one and is not in this base,
so small drops are not savings of this batch.

| Budget | Before | After | Limit |
|---|---|---|---|
| searchRoute | 121.79 | 121.76 | 122 |
| initialJs | 243.82 | 243.70 | 244 (warns) |
| detailsRoute | 93.97 | 93.96 | 94.5 |
| first frame | 56.26 | 56.17 | 56.5 |
| @tellma/core | 57.82 | 57.72 | 58 |
| details | 30.24 | 30.24 | 30.5 |
| reports | 20.46 | 20.46 | 20.5 |
| search | not given | 32.18 | 32.5 |
| admin | not given | 32.10 | 32.5 |
| entity-editing | not given | 13.33 | 13.5 |
| tm-action-dialog | not given | 4.24 | 4.25 |
| session flows chunk | not given | 3.98 | 4 |
| attention-pages (tm-notification-settings-body, the one chunk that grew) | not measured | 8.43 | 8.5 |
| locale-ar/attention-strings | not measured | 1.92 | 2.5 |

No limit was raised.

### Checks run

The machine ran at full load for most of the run, which explains the timings and the reruns below.

| Check | Result |
|---|---|
| Solution build | Build succeeded, no warnings |
| `dotnet format --verify-no-changes` on every changed C# file | Clean |
| Tellma.Core.Tests, whole, no filter | 7,934 passed, 2 skipped, 2 failed: the two `RouteContractsTests` goldens, which hold the fingerprint of the test message's answer. Regenerated; that class then passed, 10 of 10. The project was not run whole again |
| Tellma.Core.Abstractions.Tests, whole | 1,092 passed |
| Tellma.Core.AspNetCore.Tests, Testing.Tests, Email.Tests, Mcp.Tests, whole | 1,204; 175 (1 skipped); 63 (5 skipped); 176 passed |
| Tellma.Distro.Acme.Web.Tests, whole, after the wire snapshot was recorded | 81 passed |
| Tellma.Core.IntegrationTests on a SQL Server container: Jobs, Outbox, Notifications, Tenancy, Users, ExcelBackground, ModelComposition, BlobSweep | 469 passed |
| Client lint, typecheck, typecheck:emitted, build, size:check | Passed |
| Client `lint:test` | 624 passed |
| Client unit tests: `core`, whole | 5,094 passed, 5 failed, all in four files this batch does not touch (`tm-report-parameter-field`, `tm-report-studio`, `tm-search-host`, `tm-tenant-shell`). Run together again, still under load, 3 failed. Each file alone passed: 11, 55, 151 and 46. The project was not run whole again |
| Client unit tests: `locale-ar`, whole | 13 passed |
| `api:check` | Passed, 125 of 125 reports |
| Acme client unit tests and lint | 42 passed; clean |
| Acme Release publish with its budgets | Passed, 0 warnings |
| E2E sources: typecheck, lint | Clean |
| Browser: `my-settings.spec.ts`, chromium and chromium-ar, on the published app | 16 passed, the new flow in both languages |

The browser spec took three runs. In the first, six flows ran out of their minute under load, and the new flow failed
for a fault of its own: it held the request on the page, where the service worker's requests are not seen. It now does so
on the context. In the second the host never started within its 20 minutes.

**Not run:** the other browser specs; the Acme, AspNetCore and Mcp integration tests; the other classes of
Tellma.Core.IntegrationTests; Firefox and WebKit; anything on Linux. The full gate covers these.

### What reviewers should examine hardest

1. `TenantRegistry.FindForLeaseRenewal`, `StaleLeaseRenewal` and the `catch` in `JobRenewal.RenewOnceAsync`: that
   nothing but a renewal gets through, and that a known suspension or relocation always wins.
2. An instance that wrote a suspension itself, but whose refresh after it failed, still holds the old entry.
3. `JobOutcomeRules` for the ends that meet: a partial failure with a lost completion, or with a host stop.
4. `OpenWriteFrame.AdmitSenders`: whether any other frame can be opened for the delivery handler's class.

## Review 1

### Findings

### Responses
