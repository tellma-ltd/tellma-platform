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
