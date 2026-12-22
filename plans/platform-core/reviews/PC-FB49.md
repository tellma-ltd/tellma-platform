# PC-FB49: Unguarded entities, omitted parameters, sensitive reads

## Implementer notes

PC-FB49 is a fix batch of five items, done in this order, one commit each: **PC-F310** (#118, #71 item 9,
the server part), **PC-F311** (#119, #72 item 51), **PC-F312** (#143), **PC-F313** (#125, #71 item 12 and
#72 item 53) and **PC-F325** (PC-FB48's R1-7 and its reviewer's note). Base e6bb86b86. No item was
dropped. No client file, migration or `docs/` file changed. ARCHITECTURE.md says nothing on these points and
needed no change. #118 stays open for its client part (`HasDirectGrant`, item 15).

### PC-F310: an entity nobody guards is denied

**The defect.** A reference, an Excel lookup and a validator's visible load of an entity with no securable
and no owner were unrestricted (D-113, D-176). Any writer could test which of its ids or codes exist.

**The rule now** is one function, `TargetReads.Of(user, target, open)`: the entity's own `Read`, else its
owner's, else denied. The exception is a use declared open with the new `[OpenLookup]` on the referring
property. A guard always wins over a declaration.

- **References** (`SaveRun.Rounds.cs`) are grouped by target and by whether the property is open
  (`ReferenceUse`), so one property's declaration never serves another's value.
- **Excel lookups** carry the declaration in `ExcelQuery.OpenLookup`, set from the referring property by the
  import session, whose lookup cache keeps the two kinds apart.
- **Visible loads** name their use (Review 1, R1-1). `IContextLoader.Visible<T, TReferring>(reference, …)` is
  open only if that property declares it, and the property must be on an entity the validator's own stack
  writes (`StackLoader`, a view of the shared loader for each stack). The plain `Visible` of an unguarded
  target returns no row, and warns once per entity type (`UnreadableTargets`).
- **Startup.** The check `core.reference-targets` refuses a client-written reference, at any depth of a stack
  that saves, whose target nobody can read. It names the property and the two ways to fix it. No platform or
  Acme entity needed a declaration.

### PC-F311: a Via or an Exists keeps its other restrictions

**The defect.** Omitting a parameter dropped a whole rebase or semi-join, its other conditions included.
`FilterBinder.ReducedVia` and `ReducedExists` now drop only the conditions that use the parameter. A node
left with none folds as before. The reference interpreter says the same, so the differential suite compares
the two. One existing golden changed, `omit-via.sql`, which now keeps `AgentName = 'Acme'`. Ten are new.

### PC-F312: one rule for a sensitive read

1. **Deletes and entity actions** ask for the step-up of the stack's sensitive `Read` beside their own
   grant's check, before any round trip (`WriteRun.EnsureReadAssurance`, which the save now uses too). An
   operation that names no row asks nothing. An enlisted write asks nothing: its host asked.
2. **MCP** has one rule, `WriteGates.IsSensitiveWrite`: a write is sensitive when its own pair or the
   entity's `Read` is. The save, delete and action tools, `tellma_describe` and `tellma_whoami` share it. An
   API action follows it when its securable is the stack's own save, delete or entity action, as an import's
   is (`WriteGates.IsSensitiveAction`). Any other API action keeps its own securable alone.
3. **`ModifiedByName`** needs an unrestricted read of users, and its assurance, unless the modifier is the
   caller (`TargetReads.ModifiersToName`, used by saves, deletes, actions, settings and `me/save`). The
   platform's own work always sees it. The id stays, so the client still says "you".

**A trap here.** Every member reads their own user row through a bespoke criterion with no permission, so
"is the read denied" is never true. My first version tested that and withheld nothing. "Unrestricted" has no
such trap: that criterion, and any other filter, leaves the read filtered.

### PC-F313: activity on warm requests, and the variant tag

- **The stamp works; product code is unchanged.** The new integration test drives a cached connection past the
  interval on both clocks and sees `LastActiveAt` move in the one round trip of the request's own batch. In
  the background and on a frozen tenant it does not move. So D-163 (9) is not a product defect: Acme's read
  probe sent a raw batch without the prologue, and PC-FB48 already moved it to `IGuardedBatchRunner`.
- **`tellma.access.connect.results`** carries `variant` on every result, `guard_thrash` and the refusals of a
  subject that is never sent included.

### PC-F325: two answers around a deactivation

- **MCP.** `McpToolCallFilter.ConfirmedAsync` returns a failure unchanged when its write may have committed
  (`DataAccessTranslation.MayHaveCommitted`, moved from `UserService`).
- **Invites.** `UsersInviteNotRecorded` (Warning) gives the number of users the identity server answered when
  the write-back is refused because the caller was deactivated meanwhile. It names nobody. A `catch`
  around the persist does not see this refusal: enqueuing the welcome emails reserves ids in one more
  validation round, that round refuses the caller, and the method stays parked at its load for good. So
  `ActionContext.OnUncommitted` (internal) registers what hears that the action ended without committing,
  and `FaultPersisted` calls it, except when nothing could tell whether the commit happened.
  `UserIdentityActionTests` proves it on the real pipeline.

### What a caller could try

| Attempt | Before | Now | Test |
|---|---|---|---|
| Learn which ids of an unguarded entity exist, by saving a reference to them | Yes | One `Fk.NotFound` for both, with no row read | SaveOperationTests, the open-lookup cases |
| The same through an Excel cell, or a validator that echoes what it loads | Yes | `ReferenceNotFound`, or no row | ExcelRowSourceCompletionTests, ImportSessionTests, SaveOperationTests |
| Send a value through a property that is not open, when another one is | n/a | Denied | SaveOperationTests |
| Pass an action or a delete an id its rule loads, when another property of the stack, or an enlisted stack's, is open | n/a | No row: a load opens only through the property it names | SaveOperationTests, WriteOperationTests, EnlistmentTests |
| Declare a guarded entity open | n/a | The guard still decides | `An_open_lookup_of_a_guarded_target_opens_nothing_the_guard_closes` |
| Omit a parameter to lose the other conditions beside it | The whole node went, and more rows came back | Only that condition goes | The goldens, `ANode_KeepsWhatIsLeftOfItsCriterion`, DifferentialTests |
| Read sensitive rows through what a delete or an action refuses, without stepping up | Yes | 401 before any round trip; `individual-required` for a service account | WriteOperationTests.Assurance |
| The same through an agent, an import included | The tool ran up to the service | `sensitive-operation`, and nothing is sent | WriteGateTests, CatalogueTests |
| Provoke a conflict to learn a colleague's name, with no right to read users, or a filtered one | Yes | The id alone | WriteOperationTests, SaveOperationTests, UserSelfServiceTests (unit and SQL), SettingsServiceTests |
| Use the MCP exemption to learn that a tenant exists | n/a | It needs a write already sent for an admitted caller; other failures still answer 404 | WriteFlowTests, the four verdicts |

### Deviations

1. **`[OpenLookup]`, `core.reference-targets` and `ExcelQuery.OpenLookup`** are my names. The specs leave them open.
2. **Withdrawn (R1-1).** A visible load is open only through the property it names. The overload
   `Visible<T, TReferring>` is new to the contract of 0015 §7.2.
3. **The startup check also fails** when the target's guard has no `Read` among its securables.
4. **An unguarded entity is denied to the platform's own work too**, not to callers alone.
5. **Deletes, entity actions, the MCP gates and an import over MCP** follow the stack's sensitive `Read`. The
   specs say so of saves only.
6. **`ModifiedByName` needs an unrestricted read of users**, not the assurance alone, unless the modifier is
   the caller.
7. **The answer over MCP is still coded `dependency-unavailable`**, not `commit-unknown`. No code produces
   that code yet, on any surface: #132 builds it with the client's half. MCP uses the shared mapper, so it
   follows by itself. What this item changes is 503 in place of 404.

### Spec sentences to change

- **0015 §7.4:** "Unrestricted lookup needs an explicit declaration scoped to the use: it names the referring
  property, and it opens the target to nothing else." Add the attribute's name, `[OpenLookup]`, and that a
  validator's load is such a use when it names the property: `Visible<T, TReferring>(reference, …)`.
- **0015 §7.2, the `Visible` row:** add the overload. Its property is on an entity the validator's own stack
  writes and refers to the loaded type; anything else throws. The plain load of a target nobody guards returns
  no row and logs a warning once per entity type.
- **0014 §4.5** and **0019 §10.1:** name the check and `ExcelQuery.OpenLookup`. 0014 §4.5 also: startup fails
  when the guard of a target has no `Read`, and `[OpenLookup]` is no way out of that.
- **0014 §4.3:** "The assurance of a sensitive `Read` applies wherever a save discloses or relies on the
  protected rows". Change "a save" to "a save, a delete or an entity action".
- **0015 §9.1:** after "A create that returns no entities requires `Save`'s alone.", add that a delete and an
  entity action that names a row require `Read`'s assurance too, before the first round trip.
- **0015 §8:** "`ModifiedByName` is null when `core.User` × `Read` is sensitive and the caller's assurance is
  below its bar". Add: or when the caller's read of that pair is not unrestricted; but a caller is always
  named to themselves, and the platform's own work sees every name.
- **0016 §11.6:** "`tellma_save` on `(E, Save)`, `tellma_delete` on `(E, Delete)`, `tellma_action` on the
  action's securable". Add: and each of them on `(E, Read)`. An API action is held to `(E, Read)` too when its
  securable is E's own `Save`, `Delete` or an entity action's, so an import is; any other one is not.
- **0018 §3.2 and its log list** (`UsersInvitePartial(processed, remaining)`): add `UsersInviteNotRecorded(answered)`.

### Open risks

- **A filtered `Read` on users hides every modifier's name but the caller's own**, even of a user the filter
  admits. Testing the filter would cost a query for each conflict. The id stays.
- **A details page still shows who modified a row** to a caller with no permission to read users, through the
  related user the page loads. #143 names the conflict alone. For Ahmad, if the two should agree.
- **A distribution with a reference to an unguarded entity no longer starts** until it declares or guards it.
  That is the ruling's intent, and the message says what to do.
- **The memo of the stamp** is set even when the column's own 60 s guard refused the write. With several
  instances a stamp can lag by about two intervals, as #125 notes. Unchanged.

### Checks run

Integration suites ran on a SQL Server container each, one at a time. "Final code" is 252644fd3. The merge of
platform-core 08a0158be after it brought client and `plans/` files only, so the tests were not run again.

| Check | Code | Result |
|---|---|---|
| `Tellma.slnx` build, after the merge | Final | Build succeeded, 0 warnings |
| `dotnet format --verify-no-changes`, the 79 changed C# files; no BOM and no CR in any changed file | Final | Clean |
| `dotnet format --verify-no-changes`, whole solution | Item 5, before one missing `using` was added | Only that `using` |
| `Tellma.Core.Tests`, full unit filter | Final | 7,796 passed, 2 skipped |
| `Tellma.Core.Abstractions.Tests`, full | Final | 1,082 passed |
| `Tellma.Core.Queryex.Tests`, full | Item 2 | 1,749 passed |
| `Tellma.Core.Mcp.Tests`, full | Item 5, before `OnUncommitted` | 169 passed |
| `Tellma.Core.AspNetCore.Tests`, full | Item 5, before `OnUncommitted` | 1,201 passed |
| `Tellma.Module.Gl.Tests`, `Tellma.Distro.Acme.Web.Tests`, `Tellma.Core.Testing.Tests`, `Tellma.Defaults.Azure.Tests`, full | Item 5, before `OnUncommitted` | 46, 81, 171 (1 skipped) and 23 passed |
| `Tellma.Core.Queryex.IntegrationTests`, DifferentialTests | Item 2 | 344 passed |
| `Tellma.Core.IntegrationTests`: connection, guarded persist, access, save, delete and action pipelines, settings, self-service, conformance | Item 4 | 258 passed, 39 skipped by the conformance suite's own conditions |
| `Tellma.Core.IntegrationTests`: Users, Excel, Gl, Access | Item 5, before `OnUncommitted` | 307 passed, 1 failed: the invite warning, which led to `OnUncommitted` |
| `Tellma.Core.IntegrationTests`, UserIdentityActionTests | Final | 49 passed |
| `Tellma.Core.Mcp.IntegrationTests`: endpoint, safety, tools | Final | 33 passed |
| `Tellma.Core.AspNetCore.IntegrationTests`: round-trip budgets, activity, security, users, roles, import | Final | 24 passed |
| `Tellma.Distro.Acme.IntegrationTests`: tenant state, user identity, self-service. The Acme host starts, so it passes `core.reference-targets` | Final | 13 passed |

Review 1's fixes, before the merge of PC-ML01:

| Check | Result |
|---|---|
| `Tellma.Core.Abstractions.Tests`, full, after the `Validation` golden gained the overload | 1,083 passed |
| `Tellma.Core.Tests`, full unit filter | 7,809 passed, 2 skipped, 1 failed: a new test whose scripted read answered one fixed user. Script corrected, then all of `Crud.Save`: 109 passed |
| `Tellma.Core.Mcp.Tests`, full | 173 passed |
| `Tellma.Core.IntegrationTests`: self-service, settings, save persist and pipeline, UserIdentityActionTests, on a container | 129 passed |

Not run: client checks (no client file changed here), browser tests, and nightly tests (none added).

### What reviewers should examine hardest

1. `TargetReads.Of` and `StackLoader`: is any read of an unguarded entity on a caller's behalf still outside them?
2. `EnsureReadAssurance`: its place in each run, and that no enlisted or post-commit path asks.
3. `ModifiersToName`: a filtered read, and a scope that is not connected (every name is then withheld).
4. `ConfirmedAsync`: that `MayHaveCommitted` cannot be true of a read or of the front door's own refusal.
5. `FilterBinder.ReducedVia` and `ReducedExists` under negation, where dropping a condition widens a result.

## Review 1

Commits 08a0158be..867ae8f3a, by reading only: no build and no test was run. 0 blocking, 1 major, 4 minor. No
platform or Acme entity declares `[OpenLookup]` or has a sensitive `Read`, so nothing below is a live leak today.
Each one needs a distribution that uses the feature.

### Findings

**R1-1 (major): one `[OpenLookup]` opens its target to every `Visible` load of the operation, other stacks' included.**
`src/core/Tellma.Core/Crud/Save/WriteRun.cs:147-153`, `src/core/Tellma.Core/Crud/TargetReads.cs:108`

- **What happens.** `ReadDecision` treats a load as open when any reference of the host stack's rows, at any
  depth, or of any enlisted group's stack, declares the target open. It does not know who asked or for which
  value. The load then returns whole rows under any filter, where a reference learns only that an id exists.
- **Scenario 1.** `Order.TagId` is `[OpenLookup]`. An action on `Order` takes a tag id as an argument, loads it with
  `Visible<Tag>` and echoes its name in an error. The declaration on `TagId` now serves an argument it never named.
  A delete is covered too, although it writes no reference at all.
- **Scenario 2.** Stack A declares nothing and enlists rows of stack B, whose `TagId` is open. A validator of A that
  loads `Visible<Tag>` gets no rows in a round before the enlistment and every row in a round after it. The
  same rule gives two answers by timing, and B's declaration opened A.
- **Against.** 0015 §7.4: the declaration "names the referring property, and it opens the target to nothing else".
  #118 asks for a test of "declaration scope not leaking to another use". The remarks of `OpenLookupAttribute` limit
  the cover to "the validators of the stack whose rows carry the property", which scenario 2 breaks.
- **No test sees it.** The `Visible` test in `SaveOperationTests` uses one stack and a root property. Neither the
  enlisted branch (line 151) nor the walk into child collections has a test.
- **Fix.** Let the load name its use: a `Visible` overload that takes the referring property, and is open only if that
  property declares it. The plain `Visible` of an unguarded target then returns no row. If the owner accepts
  deviation 2 instead, at least hold a load to the stack whose validator asked for it, and test both stacks.
- **Either way**, `IContextLoader.Visible` (`IContextLoader.cs:86-93`) says nothing of unguarded targets or
  `[OpenLookup]`. An author sees an empty list with no reason given. Say it there.

**R1-2 (minor): over MCP, `import` still writes an entity whose `Read` is sensitive, and `whoami` still offers `Save`.**
`src/core/Tellma.Core.Mcp/Tools/ActionTool.cs:78-87`, `src/core/Tellma.Core.Mcp/Tools/WhoamiTool.cs:195-201`

- **What happens.** An API action is held to its own securable alone. `import`, `import/start` and `inspect-import`
  are API actions on `(E, Save)`, exposed `Full` (`Excel/ExcelOperations.cs:184, 207, 226`). An import is a save of
  E that matches and overlays its stored rows.
- **Scenario.** A distribution marks `(E, Read)` sensitive and leaves `(E, Save)` as it is. `tellma_save` on E answers
  `sensitive-operation`. `tellma_action` with `import` passes the gate and reaches the service. There the row source
  and the save ask for the step-up, so an agent below the bar gets no rows. One above the bar imports, which
  the rule keeps for the web app.
- **And** `IsRefused` finds those same actions, so `tellma_whoami` lists `Save` for E, while `tellma_describe` leaves
  `save` out and `tellma_save` refuses it. The new test uses dashboards, which have no import, so it cannot see this.
- **Fix.** Apply `IsSensitiveWrite` to an API action whose securable is the stack's own `(E, Save)`, `(E, Delete)` or
  an entity action's pair, and drop the exception from `IsRefused` for them. Add a stack with an import to both
  tests. If the exception stays, the proposed 0016 §11.6 sentence must say that an import is outside the rule.

**R1-3 (minor): `OnUncommitted` also fires when nobody knows whether the action committed.**
`src/core/Tellma.Core/Crud/Actions/ActionRun.Persist.cs:109-112`, `ActionRun.Rounds.cs:173`,
`src/core/Tellma.Core.Abstractions/Validation/ActionContext.cs:474-481`

- **What happens.** A persist with the verdict `Unknown` throws `Unavailable(ambiguous)`. The catch in
  `ActionRun.Rounds.cs` passes it to `FaultPersisted`, which calls the registration. The contract says it hears "that
  the action ended without committing" and is "never called for a committed action". The action may have committed.
- **Today it is harmless.** The invite, its one user, acts only on `TenantNotFoundException`. The next user of the hook
  will trust the contract, and a compensation such as deleting what it created would then undo a committed write.
  `SettleNewClientAsync` in `UserService.Credentials.cs` shows that this case is real.
- **Fix.** Skip the call when `DataAccessTranslation.MayHaveCommitted(failure)`. `ActionContext` cannot see that class,
  so `ActionRun` has to pass the answer. Or change the contract to say the outcome may be unknown. Test the
  `Unknown` verdict: the two new tests cover a refusal and a commit only.

**R1-4 (minor): a grant that reaches only the caller's own row still shows every modifier's name.**
`src/core/Tellma.Core/Crud/TargetReads.cs:184-193`

- **What happens.** `MayNameModifiers` ignores one criterion, by its reason `self`. Any other grant that admits a read
  of users counts, whatever its filter. Every action implies `Read` under its own filter (0014 §5.2).
- **Scenario.** A role grants `core.User` × `Preferences`, or `Read`, with the filter `Id = me()`. Its holder reads
  exactly what a member with no permission reads, yet a conflict tells them a colleague's name. A
  distribution's own criterion on `core.User` under another reason does the same.
- **The implementer lists the filtered case** as an open risk, for the cost of a query on each conflict. That is a
  fair reason, but the rule then is "holds any grant", not "may read users", and #143 leaves it to the owner.
- **Fix.** Name the modifier only when the read is unrestricted, or when the modifier is the caller. That needs no
  query. It hides some names a filtered reader could see, and the id stays. Otherwise put the rule to the owner in
  those words. Either way, add a test with a filtered grant: none exists.
- **Also** the summary says "Always so for the platform's own work", but the first condition returns false for it when
  `core.User` × `Read` is not registered.

**R1-5 (minor): the visible load of a target nobody can read fails silently for the platform's own work.**
`src/core/Tellma.Core/Crud/TargetReads.cs:95-98`, `src/core/Tellma.Core/Crud/Validation/ContextLoader.Groups.cs:335-338`

- **What happens.** This is the cost of deviation 4. A validator that loads `Visible<T>` of an undeclared, unguarded
  entity used to see every row. It now sees none, for every caller, in seeding and in jobs too. Startup cannot report
  it: `core.reference-targets` judges references, and a load is code. Nothing is logged.
- **Scenario.** A distribution's validator checks a rate table this way. After the upgrade, provisioning refuses its
  own seed rows as naming no rate, and nothing points to the missing declaration.
- **Fix.** Log a warning, once per entity type, that names the entity and the two ways out, as the startup finding does.
  No grant could ever admit such a load, so it is always an authoring mistake. The answer stays "no row".

### The three deviations the owner has not seen

- **2, a visible load is covered by any open reference: does not follow from the spec.** See R1-1. It costs the
  author precision: to use `Visible` on one value, they open the target to every rule of the operation. An
  author who wants unfiltered rows already has `Loader.Query`, so the narrow rule takes nothing away.
- **3, startup also fails when the guard has no `Read`: follows.** 0014 §4.5 asks only for "a securable, an owner or a
  lookup declaration", but 0015 §7.4 asks for an "owner whose `Read` reaches it", and no grant could ever admit such a
  reference. The cost: `[OpenLookup]` is no way out here, so the author must serve queries or details of the target,
  or register its `Read` by hand. The message says so. 0014 §4.5 should say it too.
- **4, denied to the platform's own work too: follows for references.** §7.4 denies the target itself and names one way
  out. Startup already forces a guard or a declaration on every client-written reference of a stack that saves, so
  seeds and jobs lose nothing there. The cost falls on `Visible` loads alone (R1-5).

### The eight points, where nothing was found

1. **Reads outside `TargetReads`.** Queries, details, expand, export, reports and dashboards decide by the securable
   and deny an unknown pair. Blobs deny an owner with no `Read`, unless the kind is open to any member. Related rows
   are shown by 0015 §9.4 and, for settings, 0013's rule on `Related`. An enlisted save checks no reference, which
   is older than this change and is server-side work.
2. **Existing against missing id.** Neither is read, so path, code, status and round trips are the same. Only the id
   the caller sent differs. A test holds it.
3. **`ReducedVia` and `ReducedExists`.** The compiler and the interpreter are separate code, and both follow 0010 §F.8
   under negation and inside OR. Both cases have goldens and corpus entries.
4. **`MayNameModifiers`.** An administrator and System are named. A service account under a sensitive read, and a scope
   with no connection, are not. R1-4 is the exception.
5. **The step-up.** Asked after the grant, before any round trip, on all seven paths. System is exempt, an enlisted
   delete never asks, and no handler in this repository deletes or acts as a user.
6. **`OnUncommitted`.** At most once, and never after a proven commit. R1-3 is the exception.
7. **`ConfirmedAsync`.** Only a batch that declares writes can be ambiguous, and the prologue's own stamp does not
   count as one. So no read and no door refusal reaches the 503, and a stranger never gets as far as a write.
8. **`core.reference-targets`.** No right distribution found that it refuses. Stacks that only enlist are not judged,
   which matches point 1. The metadata builder guarantees the parent navigation that `Of` needs.

**For reading CI:** the run on 867ae8f3a was skipped, so no CI has run on this commit. After `OnUncommitted` changed
`ActionContext`, the full Mcp, AspNetCore, Gl and Acme.Web unit suites and the Users, Excel, Gl and Access integration
classes were not run again, `UserIdentityActionTests` apart. The integration run has to cover them.

### Responses

All five are fixed, on the coordinator's rulings.

- **R1-1: fixed, narrowed.** A load names its use: `Visible<T, TReferring>(reference, …)`. The property must be on an
  entity the validator's own stack writes, at any depth, and refer to the loaded type, else the call throws. It
  opens an unguarded target only if that property declares it, and a guard still wins. The plain `Visible` of an
  unguarded target returns no row, whatever any stack of the operation declares. Each stack sees the shared loader
  through a `StackLoader`, so enlisting changes nothing. `IContextLoader.Visible` and `OpenLookupAttribute` say it.
  Tests: an action and a delete (scenario 1), a host before and after the enlistment and the enlisted stack
  alone (scenario 2), a child collection's property, a guarded target, and four wrong properties.
- **R1-2: fixed.** `WriteGates.IsSensitiveAction` is the one rule of the gate, of describe and of whoami. The MCP test
  host now marks the schedules' `Read` sensitive and lifts the platform's own mark on their `Save`, so their three
  import actions are refused for the read alone. An API action on any other securable is not affected, also tested.
- **R1-3: fixed.** `FaultPersisted` is told whether the write may have committed, and then does not call the
  registration. The contract stays as written. Tests: the context alone, and a real action with the verdicts
  `Unknown` and `NotCommitted`.
- **R1-4: fixed.** `TargetReads.ModifiersToName` answers everyone for an unrestricted read at its assurance and for the
  platform's own work, also when the pair is not registered, and else the caller alone. No query was added. Tests:
  no grant, `Id = me()`, another filter, the caller's own change, and System, on saves, deletes, actions and `me/save`.
- **R1-5: fixed.** A warning once per entity type, `VisibleLoadUnguarded`, with both ways out. A target whose guard has
  no `Read` gets its own, `VisibleLoadUnreadable`, since `[OpenLookup]` is no way out there. Tested for a user and
  for System, with no warning for a guarded target.

## Merge of PC-ML01 (numbered slots), f0d792685

- **`FilterBinder` is the merge that needed thought.** PC-ML01 added a language-neutral node, and PC-F311 made a `Via`
  or an `Exists` keep what an omitted parameter leaves. Both now hold together: a localized field that is left is
  refused, with the neutral node inside or outside the other one. New test in `LocalizedFieldTests`.
- **`ModifiedByName`** follows the numbered shape: the names come from the three slots, in the reader's language, and
  who may be told them does not depend on the language. `SettingsService.Save.cs` was the one conflict there.
- **Criteria that decide access** read no localized name in my code or tests. The grants my tests add use `Id` and
  `IsActive`, or the `Name` of a test entity that has only one. A visible load's grant filter arrives already language
  neutral; the validator's own filter decides no access.
- **The sweep** found 18 unreviewed lines in my files. None names a slot, and the ledger records them.
- **Two failures come from f0d792685 itself**, not from this batch, and are left for its own fix. `web.json` still
  has the old description of `ReportResult.Localized`; the rest of the document is the same. And
  `A_display_export_of_an_arabic_reader_…` shares widget 8 with a test that renames it, so it fails by order and passes alone.

| Check, on the merged tree | Result |
|---|---|
| `Tellma.slnx` build | Build succeeded, 0 warnings |
| `dotnet format --verify-no-changes`, this batch's C# files | Clean |
| Unit, in full: Core, Core.Abstractions, Core.Queryex | 7,901 (2 skipped), 1,090 and 1,806 passed |
| Unit, in full: Core.Mcp, Core.AspNetCore, Core.Testing, Module.Gl | 176, 1,204, 171 (1 skipped) and 46 passed |
| Unit, in full: Acme.Web | 80 passed, 1 failed: PC-ML01's snapshot |
| `Tellma.Core.IntegrationTests`: Users, Excel, Gl, Access, settings, save persist and pipeline, `LocalizedNameTests` | 369 passed, 2 failed: PC-ML01's order-dependent test |
| `Tellma.Core.Queryex.IntegrationTests`, DifferentialTests | 368 passed |
| `Tellma.Core.Mcp.IntegrationTests`, in full | 34 passed |

**Integration on 4fc1f09cd**, PC-ML01's CI fixes. No conflict, and nothing of this batch had to change. Both failures above are gone.
The solution builds with 0 warnings, the format of this batch's C# files is clean, and the sweep leaves nothing unreviewed.
`Tellma.Distro.Acme.Web.Tests` in full: 81 passed, so the OpenAPI snapshot needs nothing from this batch. The Excel integration
classes, on a container: 77 passed.
