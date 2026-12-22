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
- **Visible loads** name no property. A declaration covers one when a reference of the rows the operation
  writes, at any depth, declares it (`TargetReads.IsOpenTo`).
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
   API action keeps its own securable alone.
3. **`ModifiedByName`** needs a permission to read users, and its assurance (`TargetReads.MayNameModifiers`,
   used by saves, deletes, actions, settings and `me/save`). The id stays, so the client still says "you".

**A trap here.** Every member reads their own user row through a bespoke criterion with no permission, so
"is the read denied" is never true. My first version tested that and withheld nothing. The rule therefore
ignores that one criterion, and a unit test and two integration tests hold it.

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
  and `FaultPersisted` calls it. `UserIdentityActionTests` proves it on the real pipeline.

### What a caller could try

| Attempt | Before | Now | Test |
|---|---|---|---|
| Learn which ids of an unguarded entity exist, by saving a reference to them | Yes | One `Fk.NotFound` for both, with no row read | SaveOperationTests, the open-lookup cases |
| The same through an Excel cell, or a validator that echoes what it loads | Yes | `ReferenceNotFound`, or no row | ExcelRowSourceCompletionTests, ImportSessionTests, SaveOperationTests |
| Send a value through a property that is not open, when another one is | n/a | Denied | SaveOperationTests |
| Declare a guarded entity open | n/a | The guard still decides | `An_open_lookup_of_a_guarded_target_opens_nothing_the_guard_closes` |
| Omit a parameter to lose the other conditions beside it | The whole node went, and more rows came back | Only that condition goes | The goldens, `ANode_KeepsWhatIsLeftOfItsCriterion`, DifferentialTests |
| Read sensitive rows through what a delete or an action refuses, without stepping up | Yes | 401 before any round trip; `individual-required` for a service account | WriteOperationTests.Assurance |
| The same through an agent | The tool ran up to the service | `sensitive-operation`, and nothing is sent | WriteGateTests, CatalogueTests |
| Provoke a conflict to learn a colleague's name, with no right to read users | Yes | The id alone | WriteOperationTests, SaveOperationTests, UserSelfServiceTests (unit and SQL), SettingsServiceTests |
| Use the MCP exemption to learn that a tenant exists | n/a | It needs a write already sent for an admitted caller; other failures still answer 404 | WriteFlowTests, the four verdicts |

### Deviations

1. **`[OpenLookup]`, `core.reference-targets` and `ExcelQuery.OpenLookup`** are my names. The specs leave them open.
2. **A visible load is covered by any open reference of the operation's rows**, since it names no property.
3. **The startup check also fails** when the target's guard has no `Read` among its securables.
4. **An unguarded entity is denied to the platform's own work too**, not to callers alone.
5. **Deletes, entity actions and the MCP gates** follow the stack's sensitive `Read`. The specs say so of saves only.
6. **`ModifiedByName` needs a permission**, not the assurance alone.
7. **The answer over MCP is still coded `dependency-unavailable`**, not `commit-unknown`. No code produces
   that code yet, on any surface: #132 builds it with the client's half. MCP uses the shared mapper, so it
   follows by itself. What this item changes is 503 in place of 404.

### Spec sentences to change

- **0015 §7.4:** "Unrestricted lookup needs an explicit declaration scoped to the use: it names the referring
  property, and it opens the target to nothing else." Add the attribute's name, and that a validator's
  `Visible` load is covered by the declaration of any reference of the rows its operation writes.
- **0014 §4.5** and **0019 §10.1:** name the check and `ExcelQuery.OpenLookup`.
- **0014 §4.3:** "The assurance of a sensitive `Read` applies wherever a save discloses or relies on the
  protected rows". Change "a save" to "a save, a delete or an entity action".
- **0015 §9.1:** after "A create that returns no entities requires `Save`'s alone.", add that a delete and an
  entity action that names a row require `Read`'s assurance too, before the first round trip.
- **0015 §8:** "`ModifiedByName` is null when `core.User` × `Read` is sensitive and the caller's assurance is
  below its bar". Add: or when the caller holds no permission for that pair; the own-row read does not count.
- **0016 §11.6:** "`tellma_save` on `(E, Save)`, `tellma_delete` on `(E, Delete)`, `tellma_action` on the
  action's securable". Add: and each of them on `(E, Read)`, an API action excepted.
- **0018 §3.2 and its log list** (`UsersInvitePartial(processed, remaining)`): add `UsersInviteNotRecorded(answered)`.

### Open risks

- **A filtered `Read` on users still shows a modifier's name**, even of a user the filter hides. #143 speaks only of
  a caller with no `Read` at all; testing the filter would cost a query for each conflict.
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

Not run: client checks (no client file changed here), browser tests, and nightly tests (none added).

### What reviewers should examine hardest

1. `TargetReads.Of` and `IsOpenTo`: is any read of an unguarded entity on a caller's behalf still outside them?
2. `EnsureReadAssurance`: its place in each run, and that no enlisted or post-commit path asks.
3. `MayNameModifiers`: the criterion it ignores, and a scope that is not connected (the name is then withheld).
4. `ConfirmedAsync`: that `MayHaveCommitted` cannot be true of a read or of the front door's own refusal.
5. `FilterBinder.ReducedVia` and `ReducedExists` under negation, where dropping a condition widens a result.

## Review 1

### Findings

### Responses
