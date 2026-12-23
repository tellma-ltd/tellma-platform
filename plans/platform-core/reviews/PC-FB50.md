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
- **0020 §5.6**, the guard failure: "every item `Interrupted`" becomes every item but these: one whose action committed
  stays `Failed` with its code (a lost result, and a partial failure too); one whose cancel was requested is `Cancelled`
  (§3.4); and one the handler neither marked nor touched before the host stopped or its token was cancelled is
  `Released` (§3.4 rule 4). The code departs from the sentence as written until then.
- **0020 §3.6**: "an item whose action committed with its result lost" becomes "whose action committed with its result
  lost **or in part**", and the cases gain a completion refused for good, such as one that falls in a catalog outage
  longer than `MaxStaleness`. The re-run then repeats the action.
- **0011 §3.4**, the renewal's exception: a tenant whose state or location this instance wrote is withheld from the
  renewal, within `MaxStaleness` too, until a reload that began after the write is published. The bounds are measured
  on the monotonic clock.
- **0011 §3.4**: "a further bounded period" is `Tellma:Catalog:LeaseRenewalGrace`, 15 minutes past `MaxStaleness`, at
  most an hour. The sentence counts it from the last confirmation, so say that it starts after `MaxStaleness`.
- **0020 §5.2**: a renewal made this way raises no `job.changed`.
- **0021 §4.4**: a sender that writes rows is contributed by its class, so that the composition holds its pair.
- **0028 §10.3**: the two texts of `Rejected`.

### Open risks

1. **A job that finishes during the outage records nothing.** Completions are outside the exception, so the job runs
   again once its lease lapses and the catalog answers. This follows from the ruling, which lets the renewal alone
   through. **It can repeat an action that committed**: `Failed` with `Jobs.PartialFailure`, the action's own code or
   `Jobs.CommittedResultLost` is only a decision until a completion records it. The same holds whenever every
   completion of the item is refused. The gap is open and goes to the owner.
2. **A suspension another instance wrote during the outage** goes unseen for at most the grace, by the renewal alone.
   One this instance wrote itself stops the renewals at once.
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
2. An instance that wrote a suspension itself, but whose refresh after it failed, still holds the old entry
   (answered by R1-1 below).
3. `JobOutcomeRules` for the ends that meet: a partial failure with a lost completion, or with a host stop.
4. `OpenWriteFrame.AdmitSenders`: whether any other frame can be opened for the delivery handler's class.

## Review 1

### Findings

Reviewed `a5b0e1b01...f22c3c905` by reading only; no build or test was run (D-424). The branch's CI run was skipped,
so no gate result backs this review. **0 blocking, 1 major, 4 minor.**

**R1-1 (major, PC-F315). A suspension this instance wrote itself does not stop the renewals when the refresh after it fails.**
`src/core/Tellma.Core/Tenancy/TenantCatalog.cs:501-512`, `src/core/Tellma.Core/Tenancy/TenantRegistry.cs:146-156`.
An operator posts `tenants/{id}/state` (`AdminEndpoints.cs:90`) and the write commits. The catalog then goes out of reach
before the forced refresh, whose failure is only logged. The published entry stays `Active`, so `FindForLeaseRenewal`
goes on answering it, and this instance extends the suspended tenant's leases for up to `MaxStaleness` plus the grace
(20 minutes). It knows of the suspension: it answered 200 with it. The ruling (#123, item 24) says a newer known
suspension or relocation is honoured, and 0011 §3.4 says a suspension takes effect immediately on the instance that
received it. The harm is limited to the lease columns and the progress a renewal carries. Every other door closes at
`MaxStaleness`, as before this batch. The implementer lists the case as a point to examine; no test covers it.
*Fix:* have the catalog tell the registry of the committed write before it refreshes, and let `FindForLeaseRenewal`
answer null for that tenant until a reload that started after the write is published. Test in `LeaseRenewalTenantsTests`:
suspend, fail the refresh, expect null both within `MaxStaleness` and within the grace, then an answer after a good reload
finds the tenant active again.

**R1-2 (minor, PC-F316). A failed guard counts an interruption for an item nobody ran, and hides a requested cancel at the limit.**
`src/core/Tellma.Core/Jobs/JobOutcomeRules.cs:138-143`. `AfterGuardFailure` looks only at a committed action.
(a) The host stops before the handler touched an item, and the completion's guard then fails on a moved tag. The item is
`Interrupted` instead of `Released`. At 19 interruptions it ends `Failed`, although no handler ever touched it.
(b) A user cancels a job at 19 interruptions and the guard fails. It ends `Failed` with `Jobs.InterruptionsExhausted` and
a failure notice instead of `Cancelled`. Below the limit the next claim cancels it, so only the limit is wrong.
`AfterFailedCompletion` (line 123) already honours the cancel. The code follows the letter of 0020 §5.6 ("every item
`Interrupted`"), which conflicts here with §3.4 rule 4 and the `Released` row. Part (b) existed before with
`Jobs.AttemptsExhausted`.
*Fix:* after `Committed`, return `Cancelled` for `CancelRequested`, and `Released` for a `HostStopped` or `Cancelled` ending
whose item is unmarked and not observed. Add both cases to `JobOutcomeRulesTests`, and name them in §5.6.

**R1-3 (minor, PC-F315). The bound follows the wall clock, so a clock set back lengthens it.**
`src/core/Tellma.Core/Tenancy/TenantRegistry.cs:151`, `:378`, `:392`. The age is `GetUtcNow() - ConfirmedAt`. If the clock is
set back an hour during an outage, the exception lasts an hour longer than its limit. A step forward only closes it early,
which is safe. The edges themselves are right. `IsFresh` (line 292) has had the same weakness since before this batch.
*Fix:* keep `_time.GetTimestamp()` in `Published` and measure the renewal's bound with `_time.GetElapsedTime`; doing the same
in `IsFresh` closes both. Test with a fake clock whose UTC time is set back.

**R1-4 (minor, PC-F315, test). Nothing tests a renewal that may extend only some of a tenant's leases.**
`src/core/Tellma.Core/Jobs/JobRenewal.cs` (`RenewOnceAsync`, the `catch`). `JobLeasesTests` tests which leases
`StaleLeaseRenewal.Renewable` picks, and `JobRunTests.A_suspension_or_a_relocation_…` has one lease, which takes the first
`throw`. Removing the second one (`renewable.Count < leases.Count`) would fail no test I found. A tenant with a lease
from before a move and one from after it would then have the renewal reported as whole, with no failure logged and no
back-off for the lease left out.
*Fix:* one test with a lease at the entry's location and one elsewhere: the first is extended, the second is not, and
the renewal throws `catalog-unavailable`.

**R1-5 (minor, PC-F314). The code says a committed action never runs again; after an outage it can.**
`src/core/Tellma.Core.Abstractions/Jobs/JobItemMark.cs:38-39`, `src/core/Tellma.Core/Jobs/JobOutcomeRules.cs:103-105`,
`src/core/Tellma.Core/Jobs/JobsLog.cs:98`. The outcome is only a decision until a completion records it. When that
completion is refused, `JobRunner.Unsettled` leaves the lease to lapse and the next claim runs the action again. The
answer below gives the detail. 0020 §3.6 admits this for a lost result alone, and the implementer's open risk 1 says the
job runs again without saying that this can repeat a partial failure.
*Fix:* say in the two comments that this holds once a completion records it (the log text can stay if its remarks say so),
and add "or in part" to the §3.6 sentence. The owner should confirm the limit against #144. Closing it fully would need
a record of the commit in the action's own transaction, which is beyond this batch.

**The question on the outage, answered.** Yes: a job that finishes during a catalog outage can run a committed action
a second time once the catalog answers. Its completion opens an ordinary scope or connection, which is refused beyond
`MaxStaleness`. So `Failed` is never written, the lease lapses and the next claim runs the item. This holds for a partial
failure and for a lost result, and also whenever the fresh completion fails for another reason.
It was so before this batch, and worse: a partial failure was always retried, and the lease could lapse while the handler
was still running. The ruling on #144 does not cover it: its "Done when" says a job *never* repeats such an action, and
names no exception. The ruling on #123, item 24, keeps completions out of the exception, which causes the gap, but does
not mention committed actions. The owner has to accept it or ask for more.

**Checked and found sound.**
- PC-F315: claims, polls, completions, scopes and connections all still go through the refusing lookups. The renewal goes
  to the entry's own database, only for leases claimed at that location, under the held token. A suspension, removal or
  relocation in the published snapshot wins.
- PC-F314 and PC-F316: apart from R1-2 and R1-5, the ends that meet settle as the spec says. A committed action wins over a cancel,
  a stop, a moved tag and a failed completion. The twentieth interruption fails the job, also on its last attempt.
  Retry and resume reset both counts; confirm resets the attempts alone, as specified. The SQL equals the spec's.
- Migrations: in all three sets the migration, Designer, snapshot and table types agree, with the same type hashes, and
  nothing looks written by hand. Only the gate's pending-model check proves it.
- PC-F317: only a frame opened for `NotificationDeliveryHandler` admits senders. `Rejected` reaches the route goldens,
  `contracts.json`, the metric, both languages and the announcement. `web.json` lists no values for the enum, so it
  rightly does not change.
- PC-F318: nothing on the server read `JobLabels`, and the client specs hold the order.

### Responses

All five findings are fixed. No migration, no client file, no message text and no golden changed.

**R1-1, fixed.** `TenantCatalog` tells the registry of every write to a tenant's state or location, through the new
internal `ILeaseRenewalHold`, right after the write and before the refresh. The registry then withholds the tenant
from the lease renewals until a reload that began after that call is published.

- **Which writes.** Every state change, whatever its target, and every relocation. Those two methods are the only ones
  that can suspend, relocate or remove a tenant; nothing deletes one. A write whose outcome was never learned (the
  connection lost, the caller gave up) counts as written. Only a refusal by the catalog does not.
- **Both paths of the renewal.** `FindForLeaseRenewal` answers null for a withheld tenant. Within `MaxStaleness` the
  renewal goes through an ordinary scope and never asked that question, so `JobRenewal` now checks first and fails with
  `catalog-unavailable`.
- **Release.** Writes are numbered, and a reload releases only those counted before it began to read. While a tenant is
  withheld, every refresh reloads instead of only probing the version, since a write that did not commit moved no version.
- **The cost.** After a healthy write the tenant is withheld for the moments its reload takes. A renewal that falls there
  fails and is sent again. A handler's own `FlushAsync` there throws, as it does in any catalog outage.
- **Tests, each seen failing.** In `LeaseRenewalTenantsTests`: the refresh after the write fails, within `MaxStaleness` and
  within the grace; the reload that began before the write; the reload with an unmoved version. In `TenantCatalogTests`, on
  SQL Server: four target states, a relocation, a write whose caller gave up, and one the statement refused (not withheld). In `JobRunTests`: the
  renewal of a withheld tenant with a fresh and with a stale registry. Without the check in `JobRenewal` only the fresh
  case fails, as it should: the stale one is held by the registry (its own mutation fails the unit test).

**R1-2, fixed.** After a failed guard, a requested cancel gives `Cancelled`. An item the handler neither marked nor
touched, whose invocation ended because the host stopped or its token was cancelled, is `Released`. An action that
committed still wins over both. Two tests in `JobOutcomeRulesTests`, each at 0 and at 19 interruptions; without either
rule its two cases fail. This departs from 0020 §5.6 as written, so the sentence is in "Spec sentences to change".

**R1-3, fixed.** The published snapshot keeps `TimeProvider.GetTimestamp()`, and `GetElapsedTime` measures the
renewal's bound, `IsFresh` and the snapshot-age gauge. `SnapshotLoadedAt` stays a wall-clock time. A clock set forward
no longer makes a fresh snapshot stale either. The test steps the wall clock forward an hour and back two, and holds
both bounds to the millisecond; on the wall clock it fails. `FakeTimeProvider` moves its timestamp with its wall clock, so
the test uses a small subclass, `SteppingTimeProvider`.

**R1-4, fixed.** `JobRunTests` claims one lease, moves the tenant, claims another there and takes the catalog out of
reach. One renewal extends the second lease, leaves the first and throws `catalog-unavailable`. With the second `throw`
removed it fails on the missing exception. For this, `FixtureTenant`'s connections now name the location its registry
holds, as the platform's own do; before, every claim named the location of the start.

**R1-5, fixed.** `JobItemMark.HasCommitted`, `AfterFailedCompletion`, the remarks of `JobActionPartiallyFailed` and the
Core README now say that it holds once a completion has recorded it, and what follows when none can. 0020 §3.6 is in
"Spec sentences to change", and open risk 1 says that an action can repeat. The gap itself is left for the owner.

**Checks of this round.**

| Check | Result |
|---|---|
| Solution build | Build succeeded, no warnings |
| `dotnet format --verify-no-changes` on every C# file the batch changed | Clean |
| Tellma.Core.Tests, whole | 7,943 passed, 2 skipped, 1 failed. Both route goldens pass. The failure is a nightly timing case of `BoundedPartStreamTests` (Excel, untouched here), 0.312 s against a limit of 0.303 s on the loaded machine; the class then passed alone, 185 of 185 |
| Tellma.Core.Abstractions.Tests, whole | 1,092 passed |
| Tellma.Core.IntegrationTests on a SQL Server container: Jobs, Tenancy, Catalog and `MigratorTests`, the last two since they write through `TenantCatalog` | 314 passed |

**Not run in this round:** the other test projects and integration classes, the client, and anything on Linux. The
fixture's change of location reaches every class built on `FixtureTenant`; only the Jobs classes move the location.
