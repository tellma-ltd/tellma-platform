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
- 0024 §8.5: goes by the session the event names. §8.6 step 2: the wait, and following a newer session. §8.4: a 401 on
  the logout ends the sign-out only when no newer session is there.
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

### Responses
