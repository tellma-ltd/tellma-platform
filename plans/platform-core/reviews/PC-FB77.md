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
