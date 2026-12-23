# PC-FB54: PC-F327, PC-F323 and PC-F324

## Item 1, PC-F327: a sign-in over a live session signed the user out of it

### What was wrong

R1-1 of PC-F326. A sign-in over a live session ends the old one and tells its hub connections `session-terminated`
before the answer brings the new cookie. The leader tab took that for a sign-out elsewhere: it cleaned up, deleted the
profile cookie, which was the new session's by then, and sent every tab to `/signed-out`.

**Seen in the browser, on the unfixed server and client**, chromium, each case three times:

| Two tabs of one user | Unfixed |
|---|---|
| One tab steps up while saving a role | 3 of 3 wrong. The other tab, which held an unsaved change, went to `/signed-out`. The tab that had stepped up came back to "Acme couldn't start. We couldn't sign you in", because the cookie it returned with had just been deleted. |
| A second sign-in whose cookie arrives 1.5 s after the old session's end | Wrong every time: every tab went to `/signed-out`. The test's idle tab first clicked a link its page does not have, so I corrected the test and ran it again on the unfixed code: 2 of 2 wrong. |
| Another user signs in over the session | 2 of 3 wrong: the other tab lost the new user's cookie. The third time the cookie came first. |

So the plain step-up loses this race on its own, with no order held.

### The fix

**The server says what happened.** `session.ended` has a fourth reason, `session-replaced`, sent when a sign-in in the
same browser ended the session. For the two session reasons the payload also names the session, `sessionHandle` (the
handle, never the key).

- `ISessionTerminationListener.SessionsReplacedAsync(subject, handles)` is new. Its default calls
  `SessionsTerminatedAsync`, so a listener that does not know it still sees an ended session.
- `CatalogSessionStore.StoreAsync` keeps its order: the old row is deleted and evicted, the listeners are told, and only
  then the cookies are appended. A copy of the old cookie stops working exactly when it did.
- `HubConnectionTracker` tells and closes the connections as before. It remembers replaced sessions apart, so a late
  handshake hears the right reason, and a real termination of the same session wins.

**The client goes on.**

- On `session-replaced` the leader stops its hub, waits up to 5 s for the new cookie and connects again. Nothing is
  cleaned up. The hub's own user check sends another user's tab to the changed-user path. Without a cookie in time the
  negotiate decides, as at any restart.
- After a 401 while the cookie still names the refused session, the session-ended dialog shows at once, but the
  clean-up, the cookie's deletion and the message to the other tabs wait up to 5 s for a newer cookie. If one comes, the
  tab reloads with its drafts, or changes user. Sign in ends the wait.
- Each path knows the handle of the session it ends, and touches nothing once the cookie names another one. That also
  covers a server that still sends the old reason.

### R1-2 to R1-8 of PC-F326

- **R1-2.** `TmSessionPaths.expired` passes the handle it read, so a cookie set while the chunk loads is the new one.
- **R1-3.** After the early return the tab acts on the cookie itself: the same user reloads, another changes user.
- **R1-4.** `tmReportSessionEnd` keeps the record unless the session is `active`.
- **R1-5, R1-6.** The missing tests are there: a draft save still waiting at a sign-out, a cookie that goes during the
  clean-up, the tab's recovery, and `tm.session.end` in the real storage sweep.
- **R1-7.** `expired()` does nothing in a tab that is leaving.
- **R1-8.** A sign-out checks the state after its wait and before it leaves. When the session expired meanwhile, the
  expiry's path goes on and no logout is sent.
- The sign-out left open in PC-F326 (`#signedOut` deleting the cookie of a sign-in that lands in its clean-up) is fixed
  the same way. A logout answered 401 because the session was replaced is now a failed sign-out, not a finished one.

**Where the bytes came from.** The first form put the flows' chunk at 4.23 KB of 4 and the leader entry at 4.16 of 4.1.
The wait and the test for a newer session moved to `TmSessionPaths`, which both use, and both files were simplified: one
`#follow` for every path, one `#active()`, one `#close()` in the leader, a generation that also ends with the
leadership (so `#stopped` needs no second test), a plain timer for the lifted overlay, and `delay` for the sweep's time
box. No behaviour was meant to change there; please read those lines as part of this review.

## Item 2, PC-F323: the active cell left the selection's row

`followCells` clamped both axes in the column step, while the row index still counted the old rows. Each step now moves
and clamps its own axis alone (`TmGridNav.follow`). The rows' step had the same fault towards the columns, and has the
same fix, since `syncRows` can run before the columns' effect.

## Item 3, PC-F324: an overlay could leave the scrolling band a tab stop

`tmScrollReach` counted no control under any inert ancestor, so content that changed under the busy overlay made the
region a tab stop, and nothing read it again. Only an inert ancestor inside the region counts now.

## The tests

I saw each of these fail without its fix. For the client the rules of item 1 were all taken out of the final code
together, and 28 specs failed: the new ones, and the older ones whose rule they share. For .NET the store said
`terminated` and the tracker sent no handle, and all five cases failed.

| Rule | Test |
|---|---|
| A step-up beside another tab, a late cookie, another user | `session-sign-out.spec.ts`, three browser tests, en and ar |
| A replaced session is told as replaced, and its copied cookie is refused | `BffEndpointTests.A_session_a_sign_in_replaced_is_told_as_replaced_and_its_copied_cookie_stops_working_before_the_new_one_arrives`, same and other user |
| The reason, the handle, the metric; a late handshake; a termination wins | `HubConnectionTrackerTests`, two new tests, and the handle asserted in the signed-out one |
| The hub passes the handle on and stops | `tm-hub.spec.ts` |
| The leader waits for the cookie, and does not restart once realtime is off or it leads no more | `tm-leadership.spec.ts`, three cases |
| The wait after a 401: same user, another user, none comes, a sign-out meanwhile; R1-2, R1-3, R1-6, R1-7, R1-8, R1-5 | `tm-session-flows.spec.ts` |
| R1-4 | `tm-session.spec.ts` |
| Item 2, both orders of the two steps | `tm-grid-engine.spec.ts`: the cell landed on row 1 instead of 2, and on column 1 instead of 0 |
| Item 3 | `tm-scroll-reach.spec.ts`: the region had a tab index under the overlay |

`does not make the user who presses Sign in wait` passes without the wait, as it must; it pins the wait's way out.

**Changed expectations.** `leaves the cookie of a new session … of another user` expected the tab to say nothing. It now
expects the changed-user path, which is R1-3. The same case for the same user also expects the reload. Nothing else in an
existing test changed; the flows' rig sets the wait to 0
unless a test asks for one.

## Deviations

1. **A new reason and field on the wire**, `session-replaced` and `sessionHandle`. The specs know three reasons and
   `{ reason }` alone.
2. **A new member on a public interface**, `SessionsReplacedAsync`, with a default body.
3. **The expiry waits.** Spec 0024 §8.6 cleans up at once. After a 401 under a cookie that is still there, the dialog
   shows at once and the rest waits up to 5 s. An expiry with no cookie does not wait.
4. **A tab that finds a newer session follows it** instead of waiting for `session.started`.
5. `tm.session.expired` is still reported for a 401 that turns out to be a replaced session, since the state changes
   before the wait. The other tabs hear nothing of it.

## Spec sentences to change

- 0011 §4.5: the interface gains `SessionsReplacedAsync`, called by the session store for a sign-in over a session. §5.5
  says the old session is told as replaced, before the new cookie.
- 0021 §6.3, the event table and the reasons (lines 1138 to 1140): `{ reason, sessionHandle? }` and `session-replaced`.
  §6.5 (line 1191): a row for `SessionsReplacedAsync`. §10.1 (line 1415): the closes counter's `reason`.
- 0024 §8.5: goes by the session the event names. §8.6 step 2: the wait, what a page closed during it does, and
  following a newer session. §8.4: a 401 on the logout ends the sign-out only when no newer session comes within the
  same wait.
- 0025 §8.1 (line 814): `ended(reason, sh?)`. §8.5 (line 905): a row for `session-replaced`: stop, wait for the cookie,
  connect again. §2.6 step 2: the clean-up of an expiry also keeps `tm.session.end`.

## Sizes

No limit was raised. Acme Release build, gzip KB:

| Budget | Before | After | Limit |
|---|---|---|---|
| initialJs | 243.72 | 243.82 | warns at 244 |
| searchRoute | 121.77 | 121.79 | 122 |
| detailsRoute | 93.97 | 93.96 | 94.5 |
| corePrimaryFirstFrame | 56.17 | 56.26 | 56.5 |
| `@tellma/core` | not measured | 57.82 | 58 |
| `tm-session-flows` chunk | not measured | 3.99 | 4 |
| `@tellma/core/leader` | not measured | 4.10 | 4.1 |
| `@tellma/core/realtime` | not measured | 15.81 | 16 |
| `@tellma/core/details` | not measured | 30.24 | 30.5 |
| `@tellma/core/reports` | not measured | 20.46 | 20.5 |
| `@tellma/core-ui/grid-engine` | not measured | 15.04 | 15.04 |

The flows' chunk, the leader and the grid engine have no room left.

## Checks

The branch has `platform-core` at a5b0e1b01 merged in. It changed no .NET code, so the .NET results are from before it.

| Check | Result |
|---|---|
| `Tellma.slnx`, Release build | succeeded, 0 warnings |
| `Tellma.Core.AspNetCore.Tests`, `Tellma.Core.Tests`, `Tellma.Core.Abstractions.Tests`, in full | 1,208, 7,901 (2 skipped) and 1,090 passed |
| Integration on a SQL Server container: session store, tenant scope, access, tenant state, drain, cancellation | 15 and 13 passed |
| Format of the changed C# files | clean |
| Merged: client build, lint, typecheck, `typecheck:emitted`, `size:check`, `api:check` | clean. Three goldens changed: `ended`, `TmFakeHub.end`, `TmGridNav.follow` |
| Merged: `ng test core`, in full | 5,122 passed. A run before the merge, beside a build, timed out in two files this item does not touch; they passed alone |
| `ng test core-ui`, the grid entries; `ng test core-testing` | 890 and 95 passed |
| Merged: Acme Release publish, with its budgets | 0 errors, 0 warnings |
| Merged: Acme E2E, en and ar, SQL container: session-sign-out, session, multi-tab | 50 passed |
| Acme E2E before the merge, en and ar: those three, hub-hang and hung-leader | 55 passed |
| Acme E2E before the merge, en and ar, grids: roles, search page and geometry, column filter, keyboard-only, tree in Arabic | 68 passed |
| Merged: showcase grid and tree-grid specs, chromium | 375 passed, 2 failed: the two that allow no task over 50 ms, which ran beside a build. Alone they passed, 3 of 3 each |

**Not run:** the Azure live tests, the showcase's Firefox, WebKit and touch projects, the full Acme E2E suite, and
anything on Linux.

## What to examine hardest

- **The 5 s wait after a 401** (`TmSessionFlows.#expire`, `TmSessionPaths.ɵrenewed`). The dialog
  stands over a tab whose session may come back, and the other tabs hear of a real expiry up to 5 s later than before.
- **`TmLeadership`'s `session-replaced` branch**: the stop, the wait and the restart, against realtime off or leadership
  lost. A closed connection sends no later signal, so only its generation cancels the restart.
- **What a termination means**: every caller of `SessionTerminationNotifier` but `StoreAsync` still says terminated.
- **`TmGridNav.follow`** leaves the other axis unclamped until its own reconcile, which must follow in the same render.

## Review 1

### Findings

Range `a5b0e1b01...574355026`, reviewed by reading only (D-424). Nothing was built or run. CI skipped all three pushes
of this branch, so the check table above is the only evidence that the tests ran.

**Verdict: land once the minors are answered. 0 blocking, 0 major, 6 minor.** R1-6 is PC-F332, which predates the diff.

#### R1-1 (minor): a sign-out pressed in the gap still says "signed out" while the new session starts

`client/projects/core/tellma-core/src/session/tm-session-flows.ts:643-652`.

- **Scenario.** Tab A's step-up callback is at the server, and the old row is gone. In tab C the user presses Sign out.
  `/bff/logout` answers 401. `ɵnewer(sh)` is still null, because the new cookie has not arrived. C takes the session for
  ended: it deletes the old cookie, cleans up, posts `session.signed-out` and shows the signed-out page. Then the
  callback's answer lands and the browser holds a live session the user believes they left.
- **Why it matters.** The notes say a logout answered 401 because the session was replaced "is now a failed sign-out".
  That holds only when the cookie came before the 401. The test at `fails a sign-out whose session a sign-in …` sets the
  cookie inside the logout's answer, so it covers that order alone. The window is short, and the order is older than the
  diff.
- **Fix.** For an `unauthenticated` error, `await this.#paths.ɵrenewed(sh)` before the `ɵnewer(sh)` test. The overlay is
  up, and only a sign-out of an already ended session waits. Add the test with the cookie set after the 401.

#### R1-2 (minor): the fallback for a chunk that cannot load deletes the cookie without looking at it

`client/projects/core/tellma-core/src/session/tm-session-paths.ts:105`, `:129`, `:200`.

- **Scenario.** A tab is refused in the gap, or the leader hears `session-terminated` with a handle. The flows' chunk
  is not loaded yet, and its load fails (a deployment removed the file, or the network dropped). By then the new cookie
  is here. `#reboot` deletes it and reloads. Every other tab's next check finds no cookie and expires: a replaced
  session has ended the new one, which the second lock was meant to rule out.
- **Fix.** Give the fallback the handle, and write the delete only when `ɵnewer(sh) === null`; reload either way. For
  the expiry path pass `current ?? ''`, as the flows do. No test covers `#reboot` with a newer cookie; add one. This is
  first-frame code, so measure `initialJs`.

#### R1-3 (minor): a reload the browser asks about, and the user declines, leaves the tab stuck

`tm-session-flows.ts:741-743`, with `:384`, `:392`, `:454` and `:700`.

- **Scenario.** A tab has a save in flight, so `tm-details-save.ts` holds a `beforeunload` listener. A background call
  of the same tab gets a 401 in the gap. The new cookie comes, and `#follow` sets `#leaving = true` and reloads. The
  browser asks, and the user stays. The state is `expired` and the dialog stands, but its Sign in now does nothing
  (`this.#leaving || signIn()`), and a later real sign-out or change of user is ignored, so the page stays up. Before the
  diff a reload into the user's own session never set `#leaving`.
- **How far it goes.** A `session.started` from the sign-in's tab asks for the reload again. A sign-in with no mark
  sends none.
- **Fix.** Do not mark a reload as leaving. `#follow` can leave `#leaving` false for the same user, with `#expire`
  resolving to whether it followed, so that Sign in after a declined reload reloads or signs in. That `beforeunload`
  covers `location.reload()` here is read from the listener, not run.

#### R1-4 (minor): closing the tab during the wait leaves the ended session's data and cookie behind

`tm-session-flows.ts:418-425`.

- **Scenario.** The server really ended the session. The user reads "Your session ended" and closes the tab or the
  browser within 5 s. The sweep has not begun and the profile cookie is still there. The next person to open the app
  gets a warm launch as the previous user, from the stored documents, until the first answer is a 401, or for as long as
  the device is offline. Before the diff the clean-up began as soon as the path ran. In a tab hidden for some minutes
  the browser may stretch the 100 ms steps, and so the wait, towards a minute.
- **What bounds it.** A browser closed with no call after the session ended leaves the same data, so this widens a known
  exposure and adds no new kind. See (d) below.
- **Fix.** While the wait runs, delete the profile cookie on `pagehide` when `ɵnewer(sh)` is null. The next boot then
  finds no cookie and takes its expiry branch, which deletes the user's stored data. It is synchronous, and a new cookie
  that arrives later is not touched.

#### R1-5 (minor): the 5 s are sized for one 2 s stall, but the server can stall once per tenant

`tm-session-paths.ts:43-50`, `tm-session-flows.spec.ts:1133`, and
`src/core/Tellma.Core.AspNetCore/Realtime/HubConnectionTracker.cs:235-242`.

- **Scenario.** `CloseSessionsAsync` tells the tenants one after another, each within `SendBound` (2 s). In a mode that
  reaches every instance it goes through every tenant the subject belongs to. With the realtime service failing, a user
  of three tenants or more holds the sign-in's answer for 6 s or more. A refused tab gives up at 5 s, deletes the old
  cookie and posts `session.expired`, and every tab of the user shows the dialog. A step-up recovers them, since its mark
  makes `session.started` reload them. A sign-in from the address bar has no mark, so they stay there until the user
  presses Sign in.
- **Fix.** Tell the tenants side by side, so the whole close is bounded by one `SendBound`. The comment and the test's
  reason are then true. Otherwise correct both, and say what happens beyond the bound.

#### R1-6 (minor, predates the diff, PC-F332): the three-tab sign-out test can miss an overlay

`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/session-sign-out.spec.ts:630-670`. It is the test, not the product.

**The product skips nothing.**

- The bus delivers `session.signing-out` before `session.signed-out`, and both go through the same loaded promise, so
  they are handled in that order. Tab B's flows were loaded: it had been answering the sign-out's drafts queries.
- `#otherSigningOut` calls `TmBusyOverlay.run` in the message's own task. That sets the state, makes the page inert and
  holds the keyboard at once.
- Only the drawing is scheduled. The host's class, scrim and label appear at the next change detection, which Angular
  starts from a timer or an animation frame.

**Why B and not A.** `recordOverlay` counts a tab only once the overlay is active *and* holds the label.

- The label also waits for `ready`, which a timer sets after the service is created
  (`client/projects/core/tellma-core-ui/busy-overlay/tm-busy-overlay.ts:176`).
- Tab A made the service when it opened the customer's page (`tm-details-save.ts:190`). Tab B sat on the home page, so
  its overlay is created by the signing-out message itself, and it still needs the timer and a render.
- The failed run's page watch gives B about 50 ms: C's sign-out telemetry shows at 5.367 s and B asks for `/signed-out`
  at 5.418 s. A asked at 5.525 s. The logout took the server 9 ms. In the retry B had about 63 ms, and passed.

**What the log cannot tell** is whether B drew nothing, or drew the scrim without its label. The user loses nothing in
either case: B is blocked from the message on, and is at the signed-out page some 50 ms later. A lost binding call is
unlikely. It is sent before the document goes, on the same ordered connection, and the assertion runs much later. The
fix covers it too.

**Smallest correct fix**, in this test alone: hold `/bff/logout` until both tabs are recorded, as `signOutTabs` in
`session.spec.ts:76-85` does.

1. Before the sign-out, route `/bff/logout` to wait for a `release`, then fall back.
2. After `save.continue()`, `await expect.poll(() => overlays.has(a) && overlays.has(b)).toBe(true)`.
3. Call `release()`, then `allSignedOut(tabs, text)`. The two `overlays.has` assertions at the end go, since the poll
   makes them. The order of the telemetry and the logout is still read from the requests.

The poll must end well inside the 15 s after which the other tabs lift their overlay. Do not drop the label from the
recorder instead: the render would still race the navigation. Do not delay the product's navigation either.

### What was asked to be weighed

**(a) A session that really ended, taken for a replaced one: no.** On the server only `StoreAsync` says replaced, only
when its own delete removed the row, and only for the session the callback's request carried. Logout, back-channel
logout, revocation and a refused refresh still say terminated, and a termination wins in the late-handshake memo. In a
tab, `session-replaced` only restarts the hub, whose negotiate the server decides, and every follow needs a cookie that
names another session. If the new cookie never comes, the leader's negotiate is refused, the sync that follows gets a
401, and the expiry runs. Access revoked and tenant unavailable are unchanged. The exceptions are R1-3's stuck tab and
R1-4's data left behind.

**(b) A replaced session that signs the new one out:** not through the flows. Each cookie delete there follows a check
of the cookie in the same task, on the expiry, signed-out and logout paths. Late pushes, late bus messages and a cookie
that arrives while the chunk loads are all followed. What is left is R1-2 when the chunk fails to load, and a server of
the older build, which names no session: `signedOutElsewhere` then takes the cookie's handle once the chunk has loaded,
as before the diff.

**(c) `sessionHandle` tells a client nothing new.** It is half of a SHA-256 of the key, and never a credential. The
script-readable profile cookie already carries it. It goes only to connections of that session: the local ones are
filtered by handle, the group is the session's, and a refused connection hears its own.

**(d) The wait after a 401.** The dialog blocks the refused tab at once, its state stops its calls and its store writes,
and the server refuses everything. Another person at the browser sees what was already on the screen, there and in the
other tabs, for up to 5 s longer, and can reach the stored documents through a new tab, as in R1-4. Signing in from the
dialog ends the wait.

**(e) The simplified lines** keep their behaviour, apart from `#follow` marking a reload as leaving (R1-3). Checked: the
`NaN` time test, the toast's undefined action, `sh: undefined` on the bus, the merged `session.changed` case, the lift
timer, the sweep's box, `#clearDrafts(null)`, `#recheck`, and in the leader the generation in place of `#stopped`, the
dropped `disabled` test and `#close()`.

**Items 2 and 3** are right as written. Both callers of `followCells` reconcile their own axis, and the index left
unclamped is the one the other step resolves against the old order. The nearest inert ancestor lies inside the region
exactly when the content itself is inert.

### Responses

All six are fixed, in one commit. I saw each named test fail without its fix, with the one
exception R1-5 names. R1-6 changes a test alone, and I did not reproduce its red run.

- **R1-1, fixed.** A logout answered 401 now waits for a newer cookie, as the expiry does, before it counts as signed
  out. A user who signs out of a session that had really ended sees the overlay for up to 5 s longer. Test: `fails a
  sign-out the server refuses while a sign-in in another tab is under way, whose cookie comes after the refusal`.
- **R1-2, fixed.** The fallback gets the ended session's handle. It goes through a new `TmSessionPaths.ɵdropCookie`,
  which leaves a newer session's cookie alone, and the flows' four deletes go through it too. Test: `keeps a new
  session's cookie in the fallback of an ended one, and reloads under it`, for the expiry and the sign-out elsewhere.
- **R1-3, fixed.** A reload into the user's own session no longer marks the tab as leaving. Rather than have `#expire`
  say whether it followed, Sign in looks at the cookie again when it is pressed: it reloads when a newer session is
  there, and signs in when not. The overlay's lift timer is also kept through such a reload. Test: `stays usable when the
  user declines the reload into the new session …`. Not changed: a departure for **another** user's session that the user
  declines still leaves the tab marked as leaving, as it did before this batch.
- **R1-4, fixed.** While either wait runs, the expiry's or R1-1's, a page that closes deletes the ended session's
  cookie, unless a newer session's is there. A page that goes into the back-forward cache deletes nothing, since its
  wait goes on when it comes back. If it never comes back, the data stays until the next 401, as the finding's bound
  says. Tests: `leaves the clean-up to the next launch, by the cookie, …`, `leaves a new session's cookie alone when the
  page closes, during the wait and after it`, and the same for a sign-out.
- **R1-5, fixed.** The tenants are told side by side, 32 session groups at a time (`HubConnectionTracker.GroupsAtOnce`).
  Up to 32 the whole close waits one 2 s bound, and up to 64 two, still inside the client's 5 s. Beyond 64, with every
  send stalling, a refused tab can still give up first. No tell faults, so one tenant's failure stops no other. Tests:
  `An_ended_session_s_tenants_are_told_side_by_side`, `An_ended_session_tells_no_more_tenants_at_once_than_its_limit_and_misses_none`,
  and `A_send_that_fails_in_one_tenant_leaves_the_session_s_other_tenants_told`. The last guards what the old
  loop had right already, so I saw it fail only with a failed send let through.
- **R1-6, fixed** (PC-F332), in the test alone, as proposed: the logout is held until both other tabs have shown the
  overlay, for 10 s at most. Repeated 12 times in each language on one worker, it passed every time. A first
  try with 10 repeats on two workers failed 10 of 20. Seven had passed the identity engine's limit of 5 sign-in codes
  per user and hour. In the other three, two repeats could run at once as the same user on the same customer; one had a
  save answered 409. I did not trace those three further, since none failed on one worker.

**Sizes after the fixes.** No limit was raised. To make room, the flows share one cookie reader with the profile cookie
(`tmReadCookie` in `tm-profile.ts`), and one cookie delete.

| Budget (gzip KB) | Before | After | Limit |
|---|---|---|---|
| `tm-session-flows` chunk | 3.99 | 3.99 | 4 |
| `@tellma/core/leader` | 4.10 | 4.10 | 4.1 |
| `@tellma/core` | 57.82 | 57.84 | 58 |
| initialJs | 243.82 | 243.85 | warns at 244 |
| corePrimaryFirstFrame | 56.26 | 56.32 | 56.5 |
| searchRoute | 121.79 | 121.79 | 122 |
| detailsRoute | 93.96 | 93.95 | 94.5 |

**Checks after the fixes.** `TELLMA_TEST_SQL` unset, the browser tests on a SQL Server container.

| Check | Result |
|---|---|
| `Tellma.Core.AspNetCore.Tests`, in full, the 28 tracker tests among them | 1,211 passed |
| Format of the changed C# files; the E2E suite's format and typecheck | clean |
| Client build, lint, typecheck, `typecheck:emitted`, `size:check`, `api:check` | clean; no golden changed |
| `ng test core`, in full | 5,125 of 5,128. The three others, in the dashboards and the report studio, ran out of their 4 s waits beside the browser suite; alone their files pass (128 of 128) |
| Acme Release publish, with its budgets | 0 errors, 0 warnings |
| Acme E2E, en and ar: session-sign-out, session, multi-tab, hub-hang, hung-leader | 55 passed |
| Acme E2E: the three-tab sign-out, repeated on one worker | 12 in en and 12 in ar passed, in three runs |

**Not run again:** the integration classes, since only the tracker's loop changed on the server, and what the first list
names.

**The boot script's size, after CI.** The shared cookie reader also grew the boot script, which bundles `tm-profile.ts`:
3,238 bytes against its limit of 3,225.6. `pnpm run lint:test` holds that limit, and it had not been run after the
fixes. The reader now gives `undefined` when there is no such cookie, `tmDecodeProfile` takes that, and the base64url
pattern stands where it is used. What is read stays the same. The boot script is 3,219 bytes and the flows' chunk is
still 3.99 KB.
