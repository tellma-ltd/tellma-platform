# PC-FB76: the first arrival's toast on a device whose clock is off

## Implementer notes

Base platform-core b95e54cac.

### PC-F410 (#159)

**It reproduces.** A unit test runs the app with a clock ten minutes ahead of the server's, in a tab whose first stored copy was
saved before it entered the tenant, as another tab leaves it. On the old code neither the first notification nor the first
assignment toasted; the 18 other tests of the file passed.

**Cause.** `TmArrivals` compared the entry, stamped by the device (`TM_NOW`), with `createdAt` and `assignedAt`, stamped by SQL Server
(`SYSUTCDATETIME()`). A clock ahead hid arrivals for as long as it was ahead. A clock behind did the reverse and was not in the
issue: rows made up to that long before the entry toasted as new.

**What the server already sent.** I found nothing usable: the summaries, the sync result, the tenant's facts and the hub's events hold
no server time, and the app keeps no offset. `seenAt` is a server time, but only of the last visit to the bell or the tray. The HTTP
`Date` header is the web server's clock, not the one that stamps the rows, in whole seconds, and the store does not keep it.

**The fix.**
- `InboxSummary` and `AssignmentsSummary` gain `AsOf`: the database's clock, read by the summary's first statement. It is the clock that
  stamps the rows. No round trip is added.
- `TmArrivals.#since` places the entry on that clock. The read reached the server between `savedAt` (the device sent it) and now, so the
  server's clock is ahead of the device's by at least `asOf - now` and at most `asOf - savedAt`. The offset of that range nearest zero is
  used. There is no tolerance in minutes.
- Both stored documents go from format 2 to 3, since their shape changed; the recorded shapes and the wire snapshots are renewed.
- `tmFakeInboxSummary` and `tmFakeAssignmentsSummary` say `asOf` now, and the browser suite's `serveSummaries` stamps each answer.

**Why the offset nearest zero.** Simply using `asOf - savedAt` would add the read's way to the server to the entry, so on a slow
connection with a correct clock a row made in the first moments would have lost the toast it had before. With clocks that agree, the
entry is now left exactly as it was. A unit test holds this.

**Limits that remain.**
- On a clock that is off, the entry is placed within one read's own time. Ahead: a row made less than that after the entry can still miss
  its toast. Behind: one made less than that before the entry can toast. A read that is retried counts from its first attempt.
- A device clock that is changed between the entry and the first arrival is not covered; it was not before either.
- The tenant's state toast compares two device times and was never affected.

**Risks.** The wire contract of two routes changed, additively. A stored copy of format 2 is not read, so the first launch after the
deployment shows the badges once its first read answers.

**Examine hardest.** `#since` in `tm-arrivals.ts`, its two bounds and the sign of each; that `savedAt` of an attention document is always
the time its read was sent (`tm-leadership.ts`, `tm-attention-calls.ts`).

**Checks run.**
- Each part of the rule taken out once, in one run beside the real rule: the entry by the device's clock alone (the old rule) fails the
  tests ahead and behind; without the upper bound, ahead; without the lower, behind; `asOf - savedAt` alone, the slow read with
  clocks that agree. Each fails for both documents, and the real rule passes all six tests.
- Unit: the attention, attention documents, leadership, `provideTellma` and launch cache specs, 213 tests; the stored shapes' spec.
- `build` of the packages, `typecheck`, eslint on the touched client folders, `size:check` ("bundle-size gate OK."): attention 6.21 of 6.5 KB,
  its arrival-toasts chunk 1.84 of 2, attention-panels 9.99 of 10.5, core 57.90 of 58. `api:approve` over all 125 reports: the two new members only.
- .NET: the solution's build with no warning; `dotnet format` on the touched folders; the inbox and assignments integration tests, 52, with
  a new one each for `AsOf`; the route contracts, 10, and the wire snapshots, 3, after re-recording. A first run over the core unit tests of
  assignments, notifications, inbox and API failed two of 369, both the route goldens this change moves.
- One integration run found no test: the test process answered its runner too late under the machine's load ("Catastrophic failure", before any
  test started). The same command later ran all 52.
- The browser suite's own `typecheck` and `lint`.

**Not run, left to CI.** Every browser flow. I tried attention-axe, whose toasts use the changed `serveSummaries`, but the Acme host did not
start within its 20 minutes under the load, so no flow ran. Also the Acme Release build's first-frame gate, the full unit suites, the full
`lint` and Linux, and `typecheck:emitted`, which had not finished when I committed. No browser flow has two real tabs with a shifted clock; the unit tests stand for it.

## Spec sentences to change

- Spec 0021 §5.2, `InboxSummary`: add `DateTimeOffset AsOf` last ("the database's clock when the summary was read").
- Spec 0021 §5.3, the summary's SQL: the first `DECLARE` also takes `@tb{b}_asOf datetimeoffset(3) = SYSUTCDATETIME()`, and the counts' row
  returns it `AS [AsOf]`.
- Spec 0028 §4.3, `AssignmentsSummary`: add `DateTimeOffset AsOf` last; its SQL first declares `@tb{b}_asOf` the same way and returns it; the
  wire example gains `"asOf"`.
- Spec 0028 §5.1: `TmInboxSummary` and `TmAssignmentsSummary` gain `readonly asOf: string`; both documents' `formatVersion` is 3.
- Spec 0028 §8.2, rule 1: after "created or assigned at or after the entry", add: "The entry is first placed on the clock that stamps the
  rows, by the new copy's `asOf` and `savedAt`, so a device clock that is off neither hides an arrival nor replays old rows."

## GitHub comment

> Reproduced: with the device's clock ten minutes ahead, the first notification and the first assignment in a second tab showed no toast. A clock that ran behind had the opposite fault: rows made shortly before the tab opened the tenant could show as new.
>
> The tab compared its own clock with the server's. The two summaries that the bell and the tray read now say when the server read them, and the tab uses that to place the moment it opened the tenant on the server's clock. Tests cover a clock ten minutes ahead and ten minutes behind, for notifications and for assignments, and that nothing made before the tab opened the tenant is shown.
>
> A small limit remains when the clock is wrong: something made within about the time of one request of opening the tenant can still be judged the wrong way. The badges count it either way.
