# PC-FB05: Identity pruned session, support list order, set-based notify, job log plural, volatile exports and emails

## Implementer notes

PC-FB05 is a fix batch of five items (D-517): PC-F150, PC-F162, PC-F131, PC-F145 and PC-F205. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. All five are in commit 1
on `pc/PC-FB05`, and none was dropped. Each item has a test that fails without its fix; the run
against the reverted code is noted under each.

### What was built

**PC-F150: a grant under a pruned session asks the client to sign in again** (identity,
`src/apps/Tellma.Identity/Services/Sessions/SqlSessionRegistry.cs`)

- `RegisterInTransactionAsync` is the only path that inserts `SessionClients` and
  `SessionClientAuthorizations`. Both the authorize flow and the device flow reach it through
  `TellmaPrincipalFactory.CreateAsync`, which already maps `false` to `login_required` ("The session
  has ended; sign in again."). No other path inserts those rows; the logout, sign-out-everywhere and
  prune paths only read and delete them.
- The method now checks, before staging anything, that the session's row exists and has not ended
  (`IsActiveAsync`, a plain read with no lock). If it fails, the method rolls back and returns
  `false`. The row is missing when the sweep has pruned an ended session past retention, or when a
  user's deletion has deleted their sessions. The browser's cookie still names the session in both
  cases.
- The race is still covered: a session deleted between that check and the save. A save that fails
  on a foreign key (547) or a concurrency exception (an update of a client row that is gone)
  re-reads the session. If the session is gone or ended, the grant is refused the same way. If it
  is still active, the failure is rethrown, so any other cause still fails the grant. The final
  locking `UPDATE`, which checks that the session is still active, is unchanged.
- I rejected locking the session row before staging: the SaveBarrier test of two tabs making a
  session's first grant at once would deadlock on it.
- Tests (`ConcurrentGrantTests`):
  - New: `A_grant_under_a_session_whose_row_was_pruned_asks_the_client_to_sign_in_again`. It signs
    in, ends and prunes the session through the registry, then authorizes. It expects a redirect
    with `error=login_required`, no code, and no registration.
  - `A_grant_whose_session_ends_while_it_registers_the_client_gets_no_code` (the row is deleted
    mid-registration) now asserts `login_required` too. It answered 500 before.
  - Against the reverted registry, both failed on the `error=login_required` assertion; restored,
    `ConcurrentGrantTests` and `SessionPruneTests` passed 18 of 18.
- The README's paragraph on session registration says the new behaviour. It used to say that a row
  deleted meanwhile fails the grant.

**PC-F162: the support requests admin list is newest first by time** (core)

- `AdminSupportRequests.ListAsync` (`Tellma.Core.AspNetCore/Surfaces`) orders by
  `CreatedAt DESC, Id DESC`.
  - `before` now names the last request of the previous page. The page holds the requests after it
    in that order, found by a self-join on the cursor's row in the same read statement.
  - A second result set counts the cursor. A `before` the tenant does not hold answers
    `NotFoundException` (404 `not-found`), because it has no place in the order: it was deleted
    since the previous page, or never existed.
- New index `IX_SupportRequests_CreatedAt` on `(CreatedAt DESC, Id DESC)` (`SupportRequestConfiguration`).
- The stack's `DefaultOrderBy` changes from `Id desc` to `CreatedAt desc, Id desc`, so the member's
  Support requests page also lists by time. `CreatedAt` is `SYSUTCDATETIME()` of the save statement.
- I regenerated the three serialized migrations with dotnet-ef (`migrations remove`, then `add`):
  Acme `InitialTenant`, the migrator TestDistribution `Initial` and `Tellma.Testing.Entities`
  `Initial`. I stripped the BOM and CRLF, as each README says, and the F131 table type is in the same
  migrations. `has-pending-model-changes` reports none on all three.
- Goldens rewritten with `TELLMA_UPDATE_GOLDENS=1`: `fixture-stacks.txt`, `gadget-stacks.txt` and
  the client `entities-chunk.json`. The Acme `web.json` snapshot was unaffected.
- Every other newest-first list was checked; none pages by an allocator-issued id:
  - The Export, Import and OutgoingEmail stacks order by `CreatedAt desc`.
  - Assignments order by `AssignedAt desc, Id desc`.
  - The client's job list orders by `CreatedAt:desc`, and the inbox by `CreatedAt`.
- `SupportRequestTests`:
  - The listing test is back in the PR tier: its Nightly trait and the quarantine comment are gone.
  - It asserts the (CreatedAt, Id) order of the page rather than descending ids. Its
    `before: second` step still holds, since the two requests it sends are the newest by time.
  - New: `The_lists_order_by_when_requests_were_sent_so_a_later_request_with_a_lower_number_comes_first`.
    It dates the lower-numbered of two requests after the higher one, then checks four things: the
    admin list's order, paging past each request, the 404 for an unknown cursor, and the stack's
    own default order.
  - Against the reverted list and stack order it failed on the first assertion.

**PC-F131: the notifier writes one statement per run of requests** (core,
`Tellma.Core/Notifications`)

- `Notifier.Notify` shapes every request as before, then cuts them into runs.
  - A request joins the run before it when it has the same type, duplicate policy and delivery
    (slices or none).
  - It also must not name a recipient that the run already names under the same duplicate key.
    Keys are compared as the platform collation compares them (`ContextLoader.CollationKeyComparer`).
    A request that breaks either rule starts the next run.
  - Only consecutive requests are joined. Keys can collide across types, so reordering could change
    what a duplicate predicate sees.
  - Within a run the statements' writes cannot meet: no row one request writes or refreshes is read
    by another's predicate. One statement therefore does exactly what one statement per request,
    in call order, would.
- The statement binds:
  - the type and the muting flag as scalars;
  - each request's own values (severity, arguments, target, actor and duplicate key) as a row of the
    new table type `NotificationRequestList`;
  - each recipient as a `NotificationRowList` row, which gains `RequestOrdinal`;
  - the slices, unchanged.
- Ordinals and slices are numbered across the run, so one id range covers every recipient. The
  replace and the insert read the per-request values through a join on `RequestOrdinal`.
- Parameters per statement: 4 for an inbox run, 6 with an enqueue, and 4 for a channel-only run.
  Before, it was 9, 11 or 4 per request.
- One outcome per run feeds the counters, which add up to the same totals, and one
  `NotificationsInserted` log line per run with summed counts.
- `ActionContext` and `PersistContext` gain `Notify(IReadOnlyList<NotificationRequest>)`, because
  separate `Notify(request)` calls append separate statements. The public API goldens for Crud and
  Validation are updated, and the ambiguous `cref`s are pinned to the single-request overload.
- Acme:
  - `SalesInvoiceService.AssignAsync` collects the emails and raises them in one call.
  - The 100-invoice cap is dropped, with `MaxAssignTargets`, `MaxArgument`, the
    `ValidateActionAsync` override, `AcmeValidationCodes.TooManyInvoicesToAssign` and its two resx
    strings. The stack's `MaxIds` (10,000) is now the only bound.
- Tests:
  - Unit (`NotifierTests`):
    - Goldens are updated for the new text and bindings.
    - New tests cover a run's numbering and slices, the start of a new run on a key collision
      (case and trailing space), and the start of a new run on another type, policy or delivery.
    - `Five_hundred_requests_of_one_type_bind_one_statements_parameters` would have thrown on the
      parameter cap before the fix (500 x 11).
    - The parameter-cap test now alternates types to force one statement per request.
  - Integration (`NotifierStatementTests`, run under both the snapshot and the locking fixture):
    - Requests of one type write each row with its own request's values.
    - A request that names a recipient again under its key meets the earlier request's row.
    - `Five_hundred_requests_in_one_batch_commit_their_rows_and_delivery_jobs_within_the_command_timeout`
      checks 3,000 rows and 1,500 jobs in one batch. It is refused on the parameter cap without the
      fix.
  - Acme: `Assign_hands_on_hundreds_of_invoices_in_one_action` assigns 600 invoices in one action.
    Both the old cap and the old parameter count refused that.
  - `StandaloneShapesTests` and `ModelCompositionTests` list the new table type.
- READMEs: the core README's notifier paragraph and the Abstractions README's table-type list.

**PC-F145: job log plurals** (core, `Tellma.Core/Jobs/JobLogText.cs`)

- The English log text is formatted in `en`, not the invariant culture. The ICU plural rules come
  from the culture's language, and the invariant culture has none, so `one` fell to `other`
  ("Deleted 1 exports").
- New `JobLogTextTests`:
  - one/other for `Jobs.FileRetentionProgress`;
  - the singular for each platform retention progress key;
  - a key with no resource.
- Against the reverted file, the two plural tests failed.

**PC-F205: exports and outgoing emails are volatile** (client, `tm-admin-entities.ts`)

- `tmExports` and `tmOutgoingEmails` declare `volatile: true`, as `tmImports`, `tmNotifications`
  and `tmJobs` already do.
- Tests:
  - `tm-admin-entities.spec.ts` asserts that the three admin entities are volatile.
  - `tm-attention-page-declarations.spec.ts` asserts the inbox and the jobs.
  - Against the reverted declarations, the admin spec failed.

### Deviations

1. **JobLogText renders in `en`.** Spec 0020 §9 says "in English, in the invariant culture", but
   the invariant culture has no plural rules.
2. **The admin support list orders by time, and `before` is a cursor.** Spec 0026 §12.7 pages by
   key, `Id < before`, and gives the example `?before=1043&take=1` to reach request 1042. That
   example no longer works: `before` must name a request the tenant holds, or the answer is 404.
   The support team reads one request's document and screenshot directly by id. **Needs Ahmad:**
   the spec's example and paging text.
3. **The SupportRequest stack's default order is `CreatedAt desc, Id desc`.** Spec 0026's sketch
   says `Id desc`.
4. **One notify statement per run of requests,** where spec 0021 §3.1 and §3.3 say one per request
   ("nine parameters per request"). The new table type `NotificationRequestList`, the
   `RequestOrdinal` column and the `Notify(IReadOnlyList<…>)` overloads on both contexts are not in
   the spec.
5. **The Acme assign cap is dropped,** with its validation code and strings.
6. **A grant whose session's row is gone, or deleted mid-registration, answers `login_required`.**
   Before, it answered 500.
7. **PC-F205's tests are client tests** (Vitest), where the brief asks for .NET tests: the change is
   client-only.

### Open risks

- The run-joining relies on `CollationKeyComparer` matching the database's comparison of
  `DedupKey`, which uses the default collation, in the TVP column and the table column alike.
  - A comparer that says "equal" where the database says "different" only splits a run, which is
    safe.
  - The reverse would put two requests that meet in one statement. The insert would then miss a
    duplicate, and the replace's `UPDATE … FROM` would meet one row twice. The comparer is the one
    the validation loader already trusts for the same collation.
- The admin list's `before` semantics change on a versioned admin surface (deviation 2). A control
  plane client that pages by `Id < before`, or uses `before=id+1` to read one request, gets a
  different answer or a 404.
- `CreatedAt` is per save statement, so requests of one save tie and fall back to `Id DESC`. That is
  an arbitrary but stable order between them.

### What reviewers should examine hardest

- `Notifier.Runs` and `NotificationStatements.InboxText`: whether any interleaving inside a run
  makes one statement differ from per-request statements. Consider in particular a `Replace` run
  in which two requests name disjoint recipients under one key, and a `Suppress` run that mixes
  null and non-null keys.
- `NotificationRun.Of`: the slice ordinals, offset by the request's first recipient.
- `AdminSupportRequests.ListAsync`: the cursor predicate
  `R.CreatedAt <= C.CreatedAt AND (R.CreatedAt < C.CreatedAt OR R.Id < C.Id)`, and whether
  `IX_SupportRequests_CreatedAt` serves it.
- `SqlSessionRegistry.RegisterInTransactionAsync`: the new catch. Check that a DbUpdateConcurrencyException
  here can only mean an orphaned client row, and that the rethrow when the session is still active
  keeps every other failure visible.

## Review 1

Reviewed commit 2c76a9bb by reading the diff, the five LEDGER rows, D-517, D-521 and D-525, spec
0021 §3.1-§3.4 and §10, spec 0026 §12.3 and §12.7, spec 0020 §9, PC-171's notes on the ended-session
cookie (PC-F149), and the product code the changes touch (`SqlSessionRegistry`,
`TellmaPrincipalFactory`, the authorize, device and token controllers, `Notifier`,
`NotificationStatements`, `NotificationShapes`, `RecordingBatch`, `ContextLoader.CollationKeyComparer`,
`AdminSupportRequests`, `AdminEndpoints`, the three regenerated migrations). Nothing was built or run
(D-424); where a claim needs a run, the finding says so. No CI run of pc/PC-FB05 was consulted.

Confirmed and not raised:
- **PC-F150, the insert paths.** `RegisterInTransactionAsync` is the only writer of `SessionClients`
  and `SessionClientAuthorizations`. It is reached only through `TellmaPrincipalFactory.CreateAsync`,
  from the authorize endpoint (GET and the consent Accept) and the device approval. The token
  endpoint (code, device code and refresh redemption) clones the stored principal and never
  registers, so refresh is not an insert path.
- **PC-F150, the races.** The early check is a plain read and writes nothing. The new catch returns
  `false` only after it re-reads the session as not active, and it rolls the transaction back
  first, so no path commits a row under an ended or missing session. A failure while the session
  is still active is rethrown. The final locking `UPDATE … WHERE TerminatedUtc IS NULL` is
  unchanged, so a logout that ends the session after the early check still wins. Nothing here
  writes `TerminatedUtc` or creates a session row, so the check cannot keep or revive a session.
- **PC-F150, the answer.** A missing row, an ended row and a row deleted mid-registration all
  answer the same `login_required` with the same description, to the client's validated redirect
  address (or on the device page). A caller cannot tell the three apart.
- **PC-F131, equivalence.** A later request's statement can read or refresh an earlier request's
  row only when both name one recipient under one key, since the duplicate predicate and the
  replace both match on `(UserId, DedupKey)`. `Runs` cuts exactly there, and on type, policy and
  delivery. Null keys never meet. Only consecutive requests join, so keys that collide across
  types keep call order. The slices' ordinals are offset by the request's first recipient and the
  recipients' primary key is `Ordinal`, so the enqueue's `BETWEEN` seeks. Each delivery job still
  carries its own request's arguments. The parameter counts (4, 6, 4) match the draft calls.
  Statements run in the tenant's own database as before.
- **PC-F131, the table types.** `NotificationRequestList`'s columns match `core.Notifications`'
  types and lengths. Both sides of `[n].[DedupKey] = [q].[DedupKey]` take the database collation
  (`Latin1_General_100_CI_AS`), so there is no collation conflict. No other code builds
  `NotificationRowList` rows. No reference to the old migration ids or the old type hash is left.
- **PC-F162, the query.** The cursor predicate is the strict "after" of `(CreatedAt DESC, Id DESC)`
  and is sargable on the new index. The migrations' diffs hold only the index, the new table type,
  the changed `NotificationRowList` and the cleanup keep-list, as a generator would write them. No
  other stack or SQL orders newest-first by an allocator id alone.
- **PC-F145 and PC-F205.** No host sets invariant globalization, so `GetCultureInfo("en")` resolves
  on both platforms. The generic `volatile` behaviour is already covered by the search-return,
  details-restore and page-state specs; the new tests pin the declarations.
- **Tests run.** The commit's list covers each item's own tests. The job-completion,
  schedule-tick, sharing, user and file-retention paths also call the notifier with several
  requests, and their integration suites are not in the local list. The integrate CI run is their
  first run with the new statement.

The seven deviations, judged:
1. **`en` for job log text:** justified. The LEDGER row allows it, and the neutral resources are
   the same. Numbers and dates in log lines now format as English rather than invariant.
2. **The admin list's order and cursor:** the order is right, since "newest first" and `Id < before`
   cannot both hold with allocator ids. The cursor costs two things the spec had; see R1-3.
3. **The stack's default order:** justified, and consistent with deviation 2.
4. **One statement per run:** justified and equivalent, with the caveats in R1-1, R1-2 and R1-6.
5. **The Acme cap dropped:** safe for correctness and for the batch: the stack's `MaxIds` bounds
   it, and the statement stays at four parameters. One assign of 10,000 invoices now enqueues
   10,000 delivery jobs and sends the assignee 10,000 emails, where the cap held that to 100.
   **For Ahmad:** keep a product cap, or send one digest email, if that volume is unwanted.
6. **`login_required` for a missing session:** justified; it is what an ended session already
   answers.
7. **Client tests for PC-F205:** justified; the change is client-only.

### Findings

**Minor**

- **R1-1. The list overloads keep the caller's list, and an action's batch reads it only after the
  method returns** (`src/core/Tellma.Core.Abstractions/Validation/ActionContext.cs:358`,
  `src/core/Tellma.Core.Abstractions/Crud/PersistContext.cs:129`,
  `src/core/Tellma.Core/Notifications/Notifier.cs:140-144`).
  - **Cause.** On a recording batch the notifier records `inner => Notify(inner, requests)` with
    the caller's list by reference. An action method's batch is a deferred recording
    (`ActionRun.Rounds.cs:118`), so the list is first read when the persist batch composes, and
    again on every recomposed persist. The single-request overload passes a fresh `[request]`.
  - **Scenario.** A service raises in chunks: `context.Notify(emails); emails.Clear();` and fills
    the list again. Every recorded call then reads the list's last contents: the earlier chunks
    are lost, or the last chunk is raised once per call. Nothing throws.
  - **Suggested fix.** Copy on the way in: `Notify(Batch, [.. requests])` in both overloads, or one
    copy in the notifier's recording branch (which also covers `INotifier.Notify` callers). Add a
    unit test that mutates the list after the call on a deferred view.
- **R1-2. The run cut trusts a .NET comparer to agree with the database collation, and nothing
  bounds what happens when it does not** (`Notifier.cs:337`, `:765-781`,
  `src/core/Tellma.Core/Crud/Validation/ContextLoader.Groups.cs:765-800`).
  - **Cause.** `CollationKeyComparer` is an ICU comparison with three ignore flags and two folds.
    SQL Server's Windows collation is a different implementation. Where SQL Server says two keys
    are equal and the comparer says they differ, both requests stay in one statement.
  - **Scenario.** Two requests of one call name one user under keys that differ only in a
    character the two disagree on (a likely case, not verified without a run: a superscript digit
    against its plain digit, which `CI_AS` without width sensitivity treats as equal). Under
    `Suppress` both rows are inserted. Under `Replace` the `UPDATE … FROM` matches one stored row
    to two request rows and keeps either one's values.
  - **Reach.** Keys are code-built ASCII (`resource:id`), so this needs unusual keys. The notes
    list it as an open risk.
  - **Suggested fix.** Make the unsure case safe: when either key holds a non-ASCII character,
    treat a repeated recipient as meeting and start the next run. For ASCII keys, case and trailing
    spaces are all the collation ignores, and the comparer covers both.
- **R1-3. The cursor drops the by-number read of one request's list row, and a deleted cursor ends
  a paging run** (`src/core/Tellma.Core.AspNetCore/Surfaces/AdminSupportRequests.cs:75-109`).
  - **By number.** Spec 0026 §12.7's workflow starts from "request 1042, tenant 17", the number the
    administrators' notice shows. The dump and screenshot routes still take the number. The list
    row (the message, the sender's name and email, the page address, the trace ids) now has no
    read by number: support pages the whole list to find it.
  - **Deleted cursor.** Retention deletes the oldest rows, and the cursor is the oldest row of the
    page just read. A cursor deleted between two pages answers 404 where `Id < before` answered
    the next page, and the client must start again from the newest.
  - **Suggested fix (for Ahmad, with D-525's question 2).** Add an exact read, for example
    `?id={requestId}` on the list route or `GET …/support-requests/{requestId}`, and say in the
    route's description that a 404 on `before` means "start again".
- **R1-4. A list call refused for an unknown cursor writes no audit line**
  (`AdminSupportRequests.cs:101-112`). Spec 0026 §12.7 says every call logs `SupportRequestRead`.
  The 404 is thrown inside the read's callback, before `Audit` at `:112`. The dump and screenshot
  routes audit before they read, so their 404s are logged. The call does disclose whether a number
  exists. **Suggested fix:** catch the `NotFoundException`, audit with the cursor's id (or an empty
  list), and rethrow.
- **R1-5. The concurrency branch of the new catch has no test**
  (`src/apps/Tellma.Identity/Services/Sessions/SqlSessionRegistry.cs:221-237`, `:359-364`;
  `test/apps/Tellma.Identity.IntegrationTests/Flows/ConcurrentGrantTests.cs:150-170`).
  - **Cause.** The deleting `SessionEnder` test runs a session's first grant, so the save holds
    inserts only and fails on error 547. A client already registered under the session takes the
    other branch: its row's `AuthorizationId` is updated, the update finds no row, and EF throws
    `DbUpdateConcurrencyException`, most likely before it reads the insert's 547.
  - **Effect.** Dropping `exception is DbUpdateConcurrencyException` would return that case to a
    500 and no test would fail. It fails safe, so this is coverage only.
  - **Suggested fix.** A second case: authorize once, arm the deleting ender, authorize again with
    a scope or resource that makes a second authorization, and assert `login_required`.
  - Also, the comment at `ConcurrentGrantTests.cs:153-156` still says "the grant fails".
- **R1-6. Within one `Replace` run a refreshed row is now dated before an inserted one, whatever
  the call order** (`src/core/Tellma.Core/Notifications/NotificationStatements.cs:240-265`).
  - **Cause.** The run's one `UPDATE` runs before its one `INSERT`, each with its own
    `SYSUTCDATETIME()`. One statement per request dated each request's rows after the previous
    request's.
  - **Scenario.** One call raises, for one user, request A (a new key, inserted) and then request B
    (a key with an unread row, refreshed). B is the later event, and §3.1 says a replaced row
    "resurfaces … on top", but the inbox (`CreatedAt DESC, Id DESC`) now lists A above B. Rows
    refreshed by several requests of a run also tie on `CreatedAt` and fall to their old ids.
  - **Reach.** One user, one call, `Replace`, mixed fresh and refreshed keys: cosmetic. It is the
    one place where "does exactly what one statement per request would" does not hold.
  - **Suggested fix.** Either say so in the notifier's remarks and the README, or stamp both
    writes from one `DECLARE`d instant plus the request's ordinal in 100 ns ticks, so call order
    survives.
- **R1-7. A refused grant has already written the permanent authorization**
  (`src/apps/Tellma.Identity/Services/AuthenticationPolicy/TellmaPrincipalFactory.cs:214-230`).
  - **Cause.** `AttachAuthorizationAsync` creates the authorization, or adds the grant's resources
    to it, before `RegisterClientAsync` reads the session. The new early check sits inside the
    registry, so a grant under an ended or pruned session still leaves consent memory behind.
  - **Scenario.** A browser that kept the cookie of an ended session (PC-F149: cookie validation
    does not read the registry) opens a third-party client's consent page and accepts. The answer
    is `login_required`, but the authorization now covers the resource, so the user's next real
    sign-in to that client is not asked. No token is issued and no session holds the authorization.
  - **Not a regression:** an ended session behaved this way before, and the pruned case wrote the
    authorization and then answered 500. The test asserts only that no registration is stored.
  - **Suggested fix.** Read the session before `AttachAuthorizationAsync` (an `IsActiveAsync` on
    the registry) and refuse there, keeping the registry's own checks for the race; or fold it into
    PC-F149's cookie validation. The README's "so the client signs the user in again" also holds
    only once PC-F149 lands: until then the kept cookie is refused again on every attempt.

### Responses

R1-1: fixed in fix1. Both `Notify(IReadOnlyList<NotificationRequest>)` overloads (`ActionContext`, `PersistContext`) pass `[.. requests]` to the notifier. A deferred batch now records the call's own copy.
- New tests: `PersistContextTests` "A list of notifications is copied so the caller may reuse it" and `ValidationContextTests` "An action context copies a list of notifications so the caller may reuse it". Each raises a list, clears and refills it, raises it again, and asserts that each recorded call holds what the list held when it was made.
- With the copy reverted, both fail.
- `INotifier.Notify` callers that pass a list they reuse are not covered. The two in core (`JobRunner`, `ScheduleTick`) build a fresh list per call.

R1-2: fixed in fix1. `Notifier.Runs` gives a request a run of its own when its duplicate key holds a character outside printable ASCII (`' '`..`'~'`). It also ends the run before it, and no later request joins it.
- Controls are cut too: the Windows collations ignore some of them.
- Inside printable ASCII, the collation ignores only case and trailing spaces, and the comparer folds both.
- I chose isolation over the narrower "a repeated recipient meets" rule. It needs no second set to reason about, and the keys are code-built ASCII, so it costs nothing in practice.
- The notifier's remarks and the Tellma.Core README say so.
- New test: `NotifierTests` "A request whose key leaves printable ascii gets a statement of its own". It sends four requests: ASCII, superscript two, ASCII, no key. They take 3 statements. With the check reverted, it fails (1 statement).

R1-3: no code change; for Ahmad, as the coordinator directed.

R1-4: fixed in fix1. `AdminSupportRequests.ListAsync` catches the unknown cursor's `NotFoundException`, logs `SupportRequestRead` with the cursor's id, and rethrows.
- The cursor's id rather than an empty list, because the refusal tells the caller whether that number exists. The dump and screenshot routes log the asked id the same way.
- The Tellma.Core.AspNetCore README says so.
- New test: `SupportRequestTests` "A list refused for a request the tenant does not hold is audited with that request". It uses a client id of its own, so the shared log holds exactly one line for it. With the audit removed, it fails.

R1-5: fixed in fix1. New test: `ConcurrentGrantTests` "A grant whose session is deleted while it updates the clients registration gets no code".
- Two grants (tenant 17, then tenant 18 with `profile`) register two authorizations, and the client's row names the second.
- A third grant for tenant 17 is covered by the first authorization. Its save only points the client's row back at it and inserts nothing, so it takes the `DbUpdateConcurrencyException` branch.
- `SessionEnder` now fires on a modified client registration as well as an added one.
- With `exception is DbUpdateConcurrencyException` removed, the test fails: the answer is not `login_required`.
- A first draft that asked for a new scope also inserted an authorization row. That save failed on the 547 first and passed without the term, which is why the test uses the reused authorization.
- The stale "the grant fails" comment is reworded.

R1-6: not changed. Call order cannot be kept cheaply, and per-request statements did not keep it either. Said in the code instead.
- `core.Notifications.CreatedAt` is `datetimeoffset(3)`. Rows of one run, and statements run back to back in one batch, mostly share a millisecond, and the inbox breaks the tie by id. A refreshed row keeps its older id, so under one statement per request it already listed below a row inserted in the same millisecond.
- Keeping call order would mean stamping each request a whole millisecond apart, which dates a long run's rows seconds into the future: 10,000 requests, 10 s.
- The difference is stated in the notifier's remarks, the Tellma.Core README and the statement's inline comment.

R1-7: no code change; for Ahmad. The Identity README no longer promises re-sign-in. It now says that cookie validation does not read the session store yet, so a kept cookie is refused the same way on each grant and is issued no code. The pruned-session test's comment now says the grant tells the client to sign the user in again, which is what `login_required` means.

Not verified, run locally as the coordinator asked (class filters, integration traits):

| Class | Result |
| --- | --- |
| `JobRunSnapshotTests` + `JobRunLockingTests` (job completion) | 118 passed |
| `ScheduleTests` (schedule tick) | 22 passed |
| `DashboardSharingTests` | 8 passed |
| `ReportSharingTests` | 16 passed |
| `UserIdentityActionTests` | 27 passed |
| `UserSelfServiceTests` | 20 passed |
| `FileRetentionTests` | 3 passed |

Fix1 checks, on the final code:

| Check | Result |
| --- | --- |
| `dotnet build Tellma.slnx` | 0 warnings, 0 errors |
| `dotnet format --verify-no-changes` (the 10 touched C# files) | clean |
| Unit, PR filter: Tellma.Core.Tests | 7546 passed, 2 skipped |
| Unit, PR filter: Tellma.Core.AspNetCore.Tests | 1145 passed |
| Unit, PR filter: Tellma.Core.Abstractions.Tests | 1068 passed |
| Unit, PR filter: Tellma.Identity.Tests | 1367 passed |
| Identity integration, Flows + Session | 143 passed |
| Core integration: NotifierSnapshot, NotifierLocking, NotifierStatement, SupportRequest, NotificationJobs | 67 passed |
| Each new test, with its fix reverted | fails (5 of 5) |
