# PC-FB77: a details read names its footer's users in one round trip (PC-F411; #160)

## Implementer notes

### What the server does

`TargetReads.ModifiersToName` stays the one rule for a details read and for a conflict. It now also hands back the caller's
filter on users (`NamedModifiers.Filter`).

- **Every user readable:** the names come in the row's own select, as before. No statement is added.
- **Filtered:** the two grouped reads that already named the caller where they are the creator or the last modifier widen to
  `CreatedById = me() or CreatedBy.(filter)`, and the same for `ModifiedBy`. No statement and no round trip is added.
- **No permission on users:** the reads stay as they were. The own-row criterion every member holds counts as no filter.
- `EntitiesResult.UnnamedUsers` (`"unnamedUsers": [7]`, absent when none) lists the audit users the answer leaves out.
- **Below the bar of a sensitive read of users:** the caller is named alone and `unnamedUsers` is absent, since a read after a
  step-up may still name the others. Core does not mark that read sensitive; a registry may.

### The conflict

It names the same users now. `ModifierNames` holds the read the early stamp check already made, with the filter added. A
conflict the persist finds (save, action, delete) makes that read only when the caller has a filter and a name is missing. This
is one more round trip after a failure, never on a success. If the read fails, the conflict is answered with the ids.

### The client

`TmDisplayNames.rememberRelated(related, unnamedUsers)` marks those ids as ones the server did not return, the mark an empty
answer of `users/query` leaves. So "#7" shows without a link and nothing asks for it. A name already held stays, and a later
answer that names the user replaces the mark. The details page (reads, saves, restored records), an action's read-back and the
role's filter review pass the list on.

### The contract

The member is additive: a client that ignores it asks as before. The two also ship together: the route fingerprints changed,
and a stale tab is refused with `client-outdated` before its request runs. The goldens moved for the routes that answer
entities alone, and the canonical descriptions differ by this member only. `web.json` did not change.

### Deviations and risks

1. A settings conflict and `me`'s own conflict still name the caller alone under a filter. They ask `Include`, with no query.
2. A record restored from the tab's memory carries no list. The ids stay marked in the same tab, so it asks nothing.
3. Once marked, an id is not asked for again by another field in that tab until a read names it, as after an empty answer today.

### Examine hardest

- `ModifierNames.CompleteAsync` runs a batch after a failed persist, in the same scope.
- The own-row test in `ModifiersToName` compares the criterion's text.
- `Unnamed` in `DetailsComposition`: a user named through another navigation must not be listed.

### Checks run

- Server units: `DetailsOperationTests`, `SaveOperationTests`, `WriteOperationTests`, `RouteContractsTests` and the settings
  merger, 297 green. Envelope and public API tests, 23 green. Acme's `WireSnapshotTests`, 3 green against the new goldens.
- SQL Server in a container: `DetailsPipelineTests`, `SavePersistTests`, `SavePipelineTests`, 31 green. A warm details read is one
  round trip for a caller who may read all, some, their own or no users.
- Client: the details, role details, value and display-name specs, 524 green. `typecheck`, eslint on the touched folders and the
  API reports are clean. Size gate OK: core 57.81 of 58, details 30.49 of 30.5, entity 15.10 of 15.5.
  `typecheck:emitted` passes. The details route's own figure was not read; the gate that holds it passed.

Each rule taken out once, with a test that failed:

| Taken out | Failed |
| --- | --- |
| The filter in the details read | details theory, filtered caller |
| The list of unnamed users | details theory, filtered and denied callers |
| No list below the bar of a sensitive read | the theory below the bar |
| A denied or own-row caller reads nothing more | save and delete/action conflict theories, no permission |
| The filter in the conflict's read | both conflict theories, a filter that admits nobody |
| The caller's own name in the conflict's read | save conflict theory, on the read's filter |
| The read after a persist's conflict | both conflict theories |
| A failed read of names leaves the conflict | the save test of that case |
| The page passes the list on | details host, "are asked for in no read of their own" |
| An action's read-back passes it on | details actions, the promoted action |
| The filter review passes it on | role details, the outdated filter |
| A held name stays | display names spec |

### Not run

- `entities-load.spec.ts`: tried in English and Arabic; the host was still migrating its databases when the 20 minutes Playwright
  gives it ended, so no test started. **Left to CI**, and it is the end-to-end proof that the page sends no `users/query`.
- `dotnet format --verify-no-changes` had not finished when this was pushed. The builds, which enforce the style rules, are clean.
- The other browser specs, the full solution's tests, Acme's Release budget build.

## Spec sentences to change

- 0015 §5.3 step 2: `RelatedEntities` names the two audit users to a caller whose read of `core.User` admits them, and to the
  user themself; the result's `UnnamedUsers` lists the others.
- 0015 §8: `ModifiedByName` is null when the caller's read of `core.User` does not admit the modifier, or is sensitive and the
  caller is below its bar.
- 0016, the entities result's envelope: add `unnamedUsers`, absent when none.
- 0031 §6.8: when the caller's filter admits the user, the record's own read names them; the page sends no read for the footer.

## GitHub comment

A record's details read now answers the names of its creator and last editor under the caller's own permission on users, in the
same round trip, and lists the ids it left out. The page no longer sends a second request for them. A user the caller may not
read still shows by id, without a link.

## Review 1

Read only: nothing was built or run. No blocking finding, 1 major, 5 minor.

### Findings

**R1-1 (major, security): a conflict's read of names keeps the old filter when the guard recomposes it.**
`src/core/Tellma.Core/Crud/ModifierNames.cs:74` builds `admitted` (and `told`, line 54) before `RunAsync`, and the compose
callback (line 78) ignores the connected user it is given. `GuardedBatchRunner.RunAsync` calls compose a second time with the
fresh user when the permissions tag moved (`GuardedBatchRunner.cs:74-84`, `:162`).
Scenario: a caller holds `core.User` Read under a filter. Their persist finds a conflict. Before the read of names, an
administrator removes or narrows that grant. The first batch's guard fails, the runner fetches the fresh set, and the second
batch runs with the removed filter. The caller is answered a name their present permission does not admit. The same happens to a
caller who could read every user on the early check, whose read then has no filter at all; that half is older than this batch, but
the read after a persist is new. The details read is right: it asks `ModifiersToName(user)` inside its compose.
The window is one round trip, so this is a race, but it is the case the guard exists for.
Fix: pass `TargetReads` instead of `NamedModifiers`, call `ModifiersToName(user)` in the callback, and compute `told`, the filter
and the row's inclusion there. When the fresh set names nobody, bind an empty key set. Test: `GrantOnRecompose` on the read of
names, for both paths, asserting the second batch's filter.

**R1-2 (minor): only a `DataAccessException` leaves the conflict as the answer.** `ModifierNames.cs:150`.
The notes say that when the read fails, the conflict is answered with the ids. `RunAsync` also throws `StaleContextException` (the
context moved twice), `TenantUnavailableException`, `ForbiddenException` (`EnsureRequiredHold`), and an `ArgumentException` for a
filter that does not compile (`DataBatch.Queries.cs:422`). Each replaces the 409, which the client handles, with another
error. The early check (`SaveRun.Checks.cs:231`) catches nothing, and a filtered caller now makes that read where they made none
before, so one lost connection answers 5xx there and 409 on the persist's path.
Fix: one shared method for both paths that answers the ids on any failure but the caller's own cancellation and
`TenantNotFoundException` (a deactivated caller should be told nothing more). Test the early path too.

**R1-3 (minor): a conflict in a frame's own batch still names the caller alone.**
`src/core/Tellma.Core/Crud/Enlistment/OpenWriteFrame.Persist.cs:171` (and `:112`, a job's completion batch) throws the group's
translated conflict without `CompleteAsync`. So an `[ApiAction]` that enlists a save and persists it through its open frame does
not agree with the details read for a filtered caller. Nothing leaks; a name is missing. In the platform only `me/save` updates
rows this way, which deviation 1 covers, but a distribution's action is not covered there.
Fix: complete the conflict in `SendAsync`, or widen deviation 1 and the spec sentence for 0015 §8 to say so.

**R1-4 (minor): the project's README and one doc comment state the old rule.** `src/core/Tellma.Core/README.md:1669-1671` (named
only to a caller who may read every user), `:1866-1868`, `:1930-1932` ("filtered or denied ... is told no name but their own") and
`PersistFailures.cs` on `PersistFailureContext.Modifiers` ("the caller alone when they may not read every user"). `UnnamedUsers`
is in no README. `:2908` (`me/save`) stays right.
Fix: state the new rule in the first three, name `unnamedUsers`, and correct the comment.

**R1-5 (minor, tests): no test holds `Unnamed` to the related entities as a whole.** `DetailsComposition.cs:246`.
The notes ask for this to be examined; the code is right, since it reads the merged set. But every test's record names users
through `CreatedBy` and `ModifiedBy` alone. If `Unnamed` looked at the two audit reads only, no test would fail, and a user named
through another navigation would be listed as unnamed. Nor does a test read several records with different creators.
Fix: one unit case where another navigation names the user who also created the row, with two rows, one of whose creators stays
unnamed.

**R1-6 (minor): a users filter that cannot run now stops the caller opening any record with audit columns.**
`DetailsProjections.cs:374`. The rebased filter costs one join more than the same filter on users, so a set of grants at the
64-join ceiling of `PipelineLimits` compiles on `users/query` and not here. The compile error is an `ArgumentException`, so a 500,
and a save that returns entities fails the same way while it is composed, before it is sent. A filter that fails arithmetic on some
row does the same at run time. Before this batch such a caller read every record, with ids. It takes a very large set of grants,
and 0014 §12.2 accepts a 500 for the read that is too complex, but here the names are only display data.
Fix: fall back to the caller's own name, or record the risk under "Deviations and risks". Whether the arithmetic case also rolls
back a save can only be settled by running it.

**Checked, no finding**
- Whom the filter admits: the whole disjunction is rebased as one tree, `me()` stays the caller, and the projection cache holds no
  caller's filter. `UnnamedUsers` holds only ids already in the rows.
- The own-row comparison of text: only a bespoke criterion with exactly that text is skipped, and skipping it names nobody but the
  caller. A role's grant with the same text, or any other spelling, costs a query and names nobody more. It fails safe.
- Round trips: one for a details read for every kind of caller; the added reads are restricted to the visible ids.
- The client: a held name stays, a later read that names the user replaces the mark, and a change of user or tenant drops both.
  The mark lasts as long as an empty answer's did. An old client ignores the member, and a new one without it asks as before.

### Responses

Written by the coordinator, on the joint branch.

- **R1-1:** fixed. `ModifierNames` takes `TargetReads` and decides whom to name inside the batch, from the set it is composed under. A test takes the grant away before the names are read, on both paths.
- **R1-2:** fixed. One method serves both paths and answers the ids on any failure but a cancellation and `TenantNotFoundException`.
- **R1-3:** left. Spec 0015 §8 and the README say that a conflict in an open frame's own batch names the caller alone.
- **R1-4:** fixed, also in `DetailsExpandAttribute`.
- **R1-5:** left: the code is right, and there was no time for the test tonight. It goes to the batch's issue comment as open.
- **R1-6:** left as a stated risk: a caller whose filters on users are at the engine's join limit, or fail on a row, gets a 500 on a record with audit columns, as on the list of users itself.
- Two lines of the notes above are out of date: the details route's size gate was not run locally (CI runs it), and `dotnet format` passed.
