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
  rows, by the `asOf` and `savedAt` of the new copy and of the previous one, so a device clock that stays off by the same amount neither
  hides an arrival nor replays old rows, within about one read's duration of the entry."

## GitHub comment

> Reproduced: with the device's clock ten minutes ahead, the first notification and the first assignment in a second tab showed no toast. A clock that ran behind had the opposite fault: rows made shortly before the tab opened the tenant could show as new.
>
> The tab compared its own clock with the server's. The two summaries that the bell and the tray read now say when the server read them, and the tab uses that to place the moment it opened the tenant on the server's clock. Tests cover a clock ten minutes ahead and ten minutes behind, for notifications and for assignments, and that nothing made before the tab opened the tenant is shown.
>
> Two small limits remain when the clock is wrong. Something made within about the time of one request of opening the tenant can still be judged the wrong way. And a clock that is corrected just after the tab opens the tenant, before its first read, can still hide or replay what falls in the difference. The badges count everything either way.

## Review 1

By reading only; nothing was run. No blocking, no major, 3 minor. `#since` is in `tm-arrivals.ts`, not `tm-arrival-toasts.ts`.

### Findings

**R1-1 (minor): with a clock ahead, a retried read hides more than "about the time of one request".**
`tm-arrivals.ts:187`. With the clock ahead the offset used is `asOf - savedAt`, so the entry lands late by the whole time from `savedAt`
to the server's read. `savedAt` is taken before `TmApi.read` (`tm-leadership.ts:569`, `tm-attention-calls.ts:200`), which first loads the
contracts, then retries: 1 s and 3 s on a network failure, up to 30 s twice on a `503`, 30 s on `server-outdated` (`tm-http-api.ts:81-96`,
`:124`). Failure: the clock is ten minutes ahead and a second tab opens during a slot swap. A notification arrives 5 s after the entry, the
leader's read gets a `503` with `Retry-After: 30`, and the retry brings the row. The entry is placed about 30 s late, so the row never
toasts: #159 again. The notes state the limit, but the GitHub comment and the proposed 0028 sentence do not.
Fix: the previous copy is a read of the same document with its own `asOf` and `savedAt`, so it gives a second upper bound. Use
`Math.min(0, asOf - copy.savedAt, previousAsOf - previous.savedAt)`; the lower bound still wins when the clock was changed between the two
reads. Add a test: clock ahead, a prompt previous read, a new read that took 30 s. Otherwise correct the comment's "about the time of one
request".

**R1-2 (minor): no test holds the choice of the offset nearest zero against the lower bound alone.**
`tm-arrivals.spec.ts:217-227`. With `return start + asOf - this.#now()`, all six new tests should still pass: ahead and behind the read takes
no time, and in the slow read with clocks that agree the entry only moves a second earlier, which the one row, made after the entry,
survives. That rule replays, on a correct clock, whatever was made within the answer's travel time before the entry, against the
issue's "Opening a tenant still replays nothing". The notes' mutations leave this one out. The older test of a row made before the entry uses
a row an hour old, so it does not catch it either.
Fix: in the slow-read test add a second row made half a second before the entry, `[2, now() - 5_500]`, listed after the newer one, and
keep the expectation of one toast. Run it once against the lower bound alone to confirm that it fails.

**R1-3 (minor): a clock corrected while the tab is open still replays old rows, and the proposed 0028 sentence says it cannot.**
`tm-arrivals.ts:154`, `:187`. `start` is read on the old clock and the offset is measured on the new one. Failure: a laptop wakes with its
clock ten minutes behind and the app opens on a stored copy from this morning, so `start` is ten minutes early. The clock is
corrected before the leader's first read is sent. The offset then measures about 0, and every row made in the ten minutes before the
entry toasts. The other direction, ahead and then set back, hides arrivals until the clock passes `start`; there `TmClientStore.put` can also
refuse the new copies, as saved earlier than the stored one (`tm-client-store.ts:386`, `:394`), which is older than this change. The notes
state the limit; it is no regression.
Fix: at least narrow the 0028 §8.2 sentence and the GitHub comment to a clock that stays off by the same amount. A real fix keeps
`performance.now()` beside `start` and dates the entry again as `now` less the time elapsed. The slow-read test moves `TM_NOW`
alone, so it would need that clock too; a follow-up is reasonable this late.

**Checked, nothing found**
- The two bounds and their signs. With `d` the server's clock less the device's, the read happened between `savedAt` and now, so
  `asOf - now <= d <= asOf - savedAt`. The expression is 0 clamped to that range. `asOf` is taken before the rows are read, which only
  lowers it, the safe side for the upper bound.
- `savedAt` is never later than the send. The leader and the panels' read are the only writers of the two documents, both stamp before
  the call, no `patch` touches them, and `TmApi` neither shares nor caches a read. It can be much earlier (R1-1).
- The moment is known before any row is judged: it travels in the copy itself. A first copy only becomes the previous one, format 2 copies
  are not read, and an older server refuses the new contract with `412`, so a copy without `asOf` is not stored.
- Offline launch, reconnect and restored tab: nothing is judged until a new copy lands. A tenant switch starts over with its own `start`.
- Two tabs: both judge the same copy by the same `asOf` and `savedAt`, each from its own entry. Only `now` differs.
- `createdAt`, `assignedAt` and `AsOf` all come from `SYSUTCDATETIME()` at the same precision.
- The ahead and behind tests drive the app's clock and fail on the old rule for the right reason. The two .NET tests bracket `AsOf` with the
  database's own clock.
- Both new members and every changed declaration are documented; no id of ours, plan path or spec number in public text or test names.

### Responses

Written by the coordinator.

- **R1-1:** fixed as proposed. The previous copy's `asOf - savedAt` is a second upper bound, and a test covers a read retried for 37 s with the clock ahead.
- **R1-2:** fixed. The slow-read test also brings a row made half a second before the entry. It fails against the lower bound alone.
- **R1-3:** the sentence for the spec and the comment now say that the clock must stay off by the same amount. The code is left: the case needs a second clock, and it is no regression.
