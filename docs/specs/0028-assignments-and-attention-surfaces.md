# Spec: Assignments and Attention Surfaces

- **Author:** Ahmad Akra
- **Date:** 20 October 2026

**Status:** Implemented. This spec is kept in line with what ships and with what has been decided.

## Context

Work handed from one person to another needs a place to wait and a way to be noticed. Think of an
invoice sent for approval, or a voucher returned for correction. This spec ships:

- **`core.Assignments`**, a hand-off log. A module writes it with one line, in the batch that causes it.
- **The tray**, which shows each user what is waiting on them.
- **The client's attention surfaces**: the bell over spec 0021's inbox, the toast policy, the
  banner service, three pages (Notifications, Assignments, Jobs) and the Notifications section of
  My settings.

The bell, the tray and the home lists render from two documents that spec 0025's leader tab keeps
fresh, so a warm launch needs no request.

Other specs that carry parts of this design:

- spec 0011 §3.3 — the `ReadOnly` and `Frozen` tenant states, and the writes each admits.
- spec 0012 §5.2, §6.3 — the internal channel carries the assignment statements; `50422` lists `Assignments.AssigneeInvalid`.
- spec 0014 §2, §3.3, §5.3 — `CoreResources.Assignment`, `UserStamps.AssignmentsSeenAt` and `InboxVersion`, the self-scope list.
- spec 0015 §2.2, §7.1, §12, §13.1, §13.3 — the `assignable` capability, `Assignments` on the contexts, the recipe row, the composer list.
- spec 0016 §2.2, §2.4, §4.3 — retry class, the route list, `NoActivityStampMetadata` on `assignments/summary`.
- spec 0018 §1.4, §3.5 — Acme's assignable sales invoice with its `assign` and `post` actions; the administrative `users/notification-preferences/get` and `/save` routes.
- spec 0019 §12.2, §12.4, §12.6 — job labels set at enqueue; `fileId` on `core.export.ready`; the stopped import's outcome.
- spec 0020 §2.1, §2.3, §3.1, §3.7, §5.2, §5.3 — job labels in the metadata, live progress.
- spec 0021 §2.3–§2.5, §5.1–§5.4, §6.3 — types and categories, `LocalizedText`, the inbox summary with actors, job labels and its version, the client protocol, `assignments.changed`.
- spec 0024 §2.2, §5.5, §7.5, §7.8, §9.2, §10.5 — the toast host's configuration, the update source, the localized-text argument, the time-zone prompt and toast, the `me/notifications` and open routes, `TmApi.online`.
- spec 0025 §2.3, §8.6, Appendix A — the two leader documents and the `notifications.toasts` key.
- spec 0026 §9.3, §10.1 — the `settings` page kind; the attention dump section.
- spec 0027 §3.2, §5.1, §7.2, Appendix A — launcher entries, the banner row, the slot order, the two shortcuts.
- spec 0030 §3.1, §12.2 — `selection` page actions in the selection bar.
- spec 0031 §4.1 — the quiet refresh a job's page follows its job with.
- spec 0032 §4, §8 — the user Preferences dialog and the My settings hub, which host the
  notification settings.

## Goals / Non-goals

**Goals**

- A module hands a document to a person with one line; the rest needs no module code.
- A hand-off reaches every party's tray within a second of the commit, in every tab and device.
- Badges, panels and the home lists render from the store on a warm launch, with no request.
- One toast policy, and banners that never move the page under a keystroke or a click.
- The pages are declarations on the search and details frameworks, plus a few cells.

**Non-goals (explicitly out of scope)**

- Operator and tenant-admin announcements — a later spec; `TmBanners` reserves level 2 and the key
  `announcements.dismissed` (spec 0025 Appendix A) for them.
- Assignment workflows (who may assign, approval chains, pooled or role-routed work), due dates and
  overdue reminders — the module that owns the document. This spec keeps one assignee per target.
- The toast host, banner bar, counter and progress ring — spec 0023.
- Leader election, the hub client and polling — spec 0025.
- Tenant markers — spec 0027 §7.4. The home page layout — spec 0035 §15.
- The Schedules, Exports, Imports and Outgoing emails pages — spec 0032.

## 1. Placement and vocabulary

The server half lives in `Tellma.Core`, beside notifications. The client half has an eager entry
point for buttons, badges and toasts, and a lazy one for the pages. `TmBanners` sits in the primary
entry point, because the primary's own code raises banners.

Contract blocks are TypeScript and C# sketches: names and shapes are normative; imports,
documentation comments, bodies and cancellation tokens are omitted.

- **Contracts** live in `Tellma.Core.Abstractions`, namespace `Tellma.Core.Abstractions.Assignments`:
  `Assignment`, `AssignmentState`, `AssignableAttribute`, `AssignmentRequest`, `AssignmentTarget`,
  `AssignmentCaption`, `IAssignments`, `BatchAssignments`, `AssignmentsSummary`,
  `AssignmentsSeenResult`, `AssignmentTrail` and `AssignmentsOptions`. The table type
  `AssignmentRequestList` is in `.TableTypes`.
- **Runtime** lives in `Tellma.Core`, namespace `Tellma.Core.Assignments`: `AssignmentsWriter`,
  `AssignmentService`, `AssignmentAccessCriteria`, `AssignableDeleteEffect<T>`,
  `AssignmentTrailContributor<T>` and the `[Assignable]` realizer. It has no SignalR reference;
  `CoreFeature` composes it (§4.7).
- **Tests** live in `test/core/Tellma.Core.Tests/Assignments/` and
  `test/core/Tellma.Core.IntegrationTests/Assignments/`.

| Client entry point | Members | Budget (gzip, own weight) |
|---|---|---|
| `@tellma/core` (primary) | `TmBanners` and its types (§9.1); the attention mirrors `TmInboxSummary`, `TmInboxRunningJob`, `TmInboxVerbResult`, `TmAssignmentsSummary`, `TmNotificationTypeMetadata` and `TmNotificationSeverity` (§5.1); `TmInputIdle` (§9.3); the offline banner's source (§9.5); `TM_ATTENTION_DOCUMENTS`, the two `TM_LEADER_DOCUMENTS` entries (§5.1); `TM_TOAST_FEEDBACK_MS`, `TM_TOAST_ARRIVAL_MS` (§8.1); the eager parts of the core feature's page declarations (§10) | 1.35 KB |
| `@tellma/core/attention` (eager, modulepreloaded) | `TmAttentionButton`, which draws `tm-bell-button` and `tm-tray-button`; `TmBannerHost`, `TmAttention`, `TmArrivals`; the panels `TmBellPanel` and `TmTrayPanel`, one chunk loaded by `import()` | 6.5 KB; the two panels 10.5 KB |
| `@tellma/core/attention-rows` (lazy, shared by the panels, the toasts, the home lists and the pages) | `TmAttentionText` and `tmIcuArguments` (§11.1), `TmAssignmentList` (§7.3), and the internal `ɵtmJobOwner` and `ɵtmFollowJob` (§10.5) | 7.5 KB |
| `@tellma/core/attention-pages` (lazy) | `TmNotificationSettingsPage`, `TmNotificationSettings`; platform-internal, `ɵTmNotificationOpenPage`, `ɵTmNotificationTextCell`, `ɵTmAssignmentTargetCell`, `ɵTmJobLabelCell`, `ɵTmJobProgressCell`, `ɵTmJobDetails` | 6 KB for the shared entry alone, `/search` and `/details` excluded; the bodies below |
| `@tellma/core-testing` | `TmBellPanelHarness`, `TmTrayPanelHarness`, `TmBannerHostHarness`, `TmNotificationSettingsHarness`, `tmFakeInboxSummary()`, `tmFakeAssignmentsSummary()` | — |

- **Page bodies.** Each page body in `/attention-pages` is a lazy chunk with its own ceiling: the
  notification settings 8.5 KB, the notification open route 2 KB, the job details 5.5 KB. Visiting
  one page fetches none of the others.
- **Folders** under `client/projects/core/tellma-core/`: `src/attention/` (primary members),
  `attention/`, `attention-rows/` and `attention-pages/`. Telemetry uses `tm.attention`; strings use
  `tm.attention` and `tm.attentionRows`.
- **Imports.** `/attention` imports the primary, and reaches `/attention-rows` only from its lazy
  chunks. `/shell` and `/dashboards` import `/attention`. The primary's page declarations reach
  `/attention-pages` through `import()` (spec 0024 §1). The panels' chunk loads at idle, and on
  hover or focus of their buttons, so a panel opens in the click's frame.

**Vocabulary**

- *Target* — the record an assignment is about, for example `acme.SalesInvoice` 23.
- *Assignment* — one row of `core.Assignments`: one hand-off of one target to one assignee.
- *Open assignment* — the target's current assignment. A target has at most one.
- *Hand-off* — an assign on a target that has an open assignment, which becomes `Handed`.
- *Return* — a hand-off back to whoever assigned the replaced row (§3.2).
- *Caption* — the language-neutral data a row is displayed by (§11.3).
- *Attention documents* — the leader documents `inbox` (spec 0021 §5.2) and `assignments` (§4.3).
- *Copy* — one stored version of an attention document, stamped with its `savedAt`.
- *Arrival* — a row that appears in an attention document while the app is open (§8.2).
- *Seen overlay* — a tab's local state that hides or neutralizes a badge, from the moment its panel
  opens until a copy that contains the `seen` arrives (§5.3).
- *Banner* — one entry of `TmBanners`.
- *The row* — the shell's 32 px banner row (spec 0027 §5.1).
- *Idle gate* — the 2 s without input that a change of the row's height waits for (§9.3). Spec
  0024 §7.8's time-zone prompt waits for it too.

## 2. `core.Assignments` and the `Assignment` entity

The table is a hand-off log. Each assign closes the target's open row and inserts a new one, so
"assigned by me", "returned to me" and a target's trail are plain reads.

### 2.1 The table

- **Shape.** Non-temporal, no version tag, `[TableType]` (fixture tier only). Ids come from the
  sequence `core.sq_Assignments START WITH 1000`.
- **Writers.** Only §3's statements write it.
- **Kept for the target's life.** Nothing deletes a row except the delete effect (§3.4), which
  removes a deleted target's rows in every state. There is no foreign key to the target.
- **No `ON DELETE CASCADE`.** A user is never deleted after `New` (spec 0014 §3.9).

| Column | Type | Null | Constraints | Notes |
|---|---|---|---|---|
| `Id` | `int` | no | PK clustered; `CK_Assignments_Id CHECK ([Id] > 0)` | reserved inside the assign statement (§3.2) |
| `Resource` | `varchar(128)` | no | | the target's entity name, an `[Assignable]` stack resource |
| `TargetId` | `bigint` | no | | the target row's id |
| `State` | `varchar(9)` | no | | `AssignmentState` as text |
| `AssigneeId` | `int` | no | `FK_Assignments_AssigneeId → core.Users(Id)` | an active individual at assign time |
| `AssignedById` | `int` | yes | `FK_Assignments_AssignedById → core.Users(Id)` | null: the system |
| `AssignedAt` | `datetimeoffset(3)` | no | | the hand-off time |
| `IsReturn` | `bit` | no | `DF_Assignments_IsReturn 0` | §3.2 |
| `Comment` | `nvarchar(1024)` | yes | | the assigner's note |
| `CaptionJson` | `nvarchar(4000)` | yes | | §11.3 |
| `ClosedAt` | `datetimeoffset(3)` | yes | `CK_Assignments_Closed` (below) | |
| `ClosedById` | `int` | yes | `FK_Assignments_ClosedById → core.Users(Id)` | who handed on, completed or withdrew; null: the system |

`CK_Assignments_Closed` ties `ClosedAt` to the state:
`((State = 'Open' AND ClosedAt IS NULL) OR (State <> 'Open' AND ClosedAt IS NOT NULL))`.

| Index | Key | Include | Filter | Serves |
|---|---|---|---|---|
| `UX_Assignments_OpenTarget` (unique) | `(Resource, TargetId)` | | `State = 'Open'` | one open row per target; the close statements' seek |
| `IX_Assignments_AssigneeOpen` | `(AssigneeId, AssignedAt DESC, Id DESC)` | `(AssignedById)` | `State = 'Open'` | `Open`, `New` and `Latest` (§4.3) |
| `IX_Assignments_AssignerOpen` | `(AssignedById, AssignedAt DESC, Id DESC)` | `(AssigneeId)` | `State = 'Open' AND AssignedById IS NOT NULL` | `OpenByMe` and `LatestByMe` |
| `IX_Assignments_Assignee` | `(AssigneeId, AssignedAt DESC, Id DESC)` | `(State, AssignedById)` | | the "to me" and "All" tabs |
| `IX_Assignments_Assigner` | `(AssignedById, AssignedAt DESC, Id DESC)` | `(State, AssigneeId)` | `AssignedById IS NOT NULL` | the "by me" tab |
| `IX_Assignments_Target` | `(Resource, TargetId, AssignedAt DESC, Id DESC)` | | | the trail extra (§4.4); the delete effect |

### 2.2 The entity and its stack

```csharp
// Tellma.Core.Abstractions.Assignments
public enum AssignmentState { Open, Handed, Completed, Withdrawn }

[Table("Assignments", Schema = "core"), TableType]
[Stack(Operations = Query | Details, DefaultOrderBy = "AssignedAt desc, Id desc")]
public sealed class Assignment : Entity<int>        // every member is server-owned, never written through Save
{
    public string Resource { get; set; }            // the target's entity name
    public long TargetId { get; set; }
    public AssignmentState State { get; set; }
    public int AssigneeId { get; set; }             // navigation Assignee
    public int? AssignedById { get; set; }          // navigation AssignedBy
    public DateTimeOffset AssignedAt { get; set; }  // datetimeoffset(3)
    public bool IsReturn { get; set; }
    public string? Comment { get; set; }
    public string? CaptionJson { get; set; }        // not [JsonColumn] (nvarchar(4000)); the client parses it
    public DateTimeOffset? ClosedAt { get; set; }   // datetimeoffset(3)
    public int? ClosedById { get; set; }            // navigation ClosedBy
}
```

- **System-written** (spec 0012 §2.1): no audit set and no concurrency token. `[DefaultSelect]` is
  every column; the navigations use spec 0012 §2.5's default related projection.
- **A read-only stack.** Segment `assignments`, resource `core.Assignment` (spec 0014 §2). It has
  `query`, `get` and `get-by-ids` only, so MCP sees it read-only.
- **Self-scope.** Every member reads the rows assigned to them and by them, with no role.
  `AssignmentAccessCriteria : IAccessCriteriaProvider` (`Resource = "core.Assignment"`) returns
  this criterion for every user:
  `AccessCriterion("Read", FilterTree.Leaf("AssigneeId = me() or AssignedById = me()"), "self")`.
- **Wider reads.** A stored grant on `core.Assignment × Read` widens the scope (a supervisor seeing
  who is sitting on what). None is seeded.

### 2.3 States and transitions

| From | To | By |
|---|---|---|
| (none) | `Open` | an assign |
| `Open` | `Handed` | the next assign of the same target; `ClosedById` is the new row's assigner |
| `Open` | `Completed` | a complete: the work is done (posted, approved, closed) |
| `Open` | `Withdrawn` | a withdraw (recalled, cancelled) |

- **Closed states are terminal.** Nothing reopens a row. Assigning a target whose assignment
  completed starts a new `Open` row.
- **Deleting the target** deletes its rows in every state (§3.4).
- **Deactivating a user changes nothing.** Their open rows stay, so the work is not lost, and the
  module reassigns it. The Assignments page's All tab, filtered on `Assignee.IsActive`, finds them.

## 3. Writing assignments

The module that owns a target writes its assignments in the same batch as the change that causes
them. It calls `IAssignments`, or the one-line shortcut on its persist or action context. The
platform turns each call into a fixed-text statement on the internal channel, as `INotifier` does
for notifications.

### 3.1 Contracts

```csharp
// Tellma.Core.Abstractions.Assignments
[AttributeUsage(AttributeTargets.Class)]
public sealed class AssignableAttribute : Attribute;          // on the entity: the capability "assignable" (§3.4)

public sealed record AssignmentCaption(
    string? Code = null,                                      // the target's short reference ("INV-0023"); null: "#{TargetId}"
    decimal? Amount = null, string? Currency = null,          // rendered "SAR 12,400.00"; Currency an ISO 4217 code
    object? Detail = null);                                   // ICU arguments of Assignment_<Resource>_Detail; text as LocalizedText (§11.3)

public sealed record AssignmentTarget(long TargetId, AssignmentCaption? Caption = null);  // one target of a set-based assign

public sealed record AssignmentRequest(
    string Resource, long TargetId, int AssigneeId, string? Comment = null, AssignmentCaption? Caption = null,
    int? AssignedById = null);                                // null: RequestContext.UserId in a user scope, the system in a system scope

public interface IAssignments                                 // scoped
{
    void Assign(IDataBatch batch, IReadOnlyList<AssignmentRequest> requests);        // appends to the caller's batch
    void Complete(IDataBatch batch, string resource, IReadOnlyList<long> targetIds);
    void Withdraw(IDataBatch batch, string resource, IReadOnlyList<long> targetIds);
    Task AssignAsync(IReadOnlyList<AssignmentRequest> requests);              // own Persist batch, current scope
    Task CompleteAsync(string resource, IReadOnlyList<long> targetIds);
    Task WithdrawAsync(string resource, IReadOnlyList<long> targetIds);
}

// PersistContext<T>.Assignments and ActionContext<T>.Assignments (spec 0015 §7.1, §13.1)
public sealed class BatchAssignments                          // each method binds the context's Batch and its stack's Resource
{
    public void Assign(long targetId, int assigneeId, string? comment = null, AssignmentCaption? caption = null);
    public void Assign(IReadOnlyList<AssignmentTarget> targets, int assigneeId, string? comment = null);   // one statement for all
    public void Complete(IReadOnlyList<long> targetIds);
    public void Withdraw(IReadOnlyList<long> targetIds);
}

public sealed class AssignmentsOptions                         // Tellma:Assignments; validated at startup
{
    public int MaxRequestsPerCall { get; set; } = 10000;      // requests or target ids per call
    public int MaxCommentChars { get; set; } = 1024;          // ≤ 1024 (the column)
    public int MaxCaptionChars { get; set; } = 4000;          // serialized caption; ≤ 4000 (the column)
    public int SummaryCountCap { get; set; } = 100;           // where the summary's counts stop; 100–1,000
    public int SummaryLatestCount { get; set; } = 10;         // rows in each summary list; ≤ 50
    public int TrailRowCount { get; set; } = 200;             // rows in the trail extra (§4.4); ≤ 1000
}
```

- **Synchronous and append-only.** Each call appends one statement (§3.2, §3.3), registers the
  batch's one post-commit callback (§4.5) and returns. An empty list appends nothing.
- **Programmer errors** fail the call with `InvalidOperationException` (a 500 with a trace id),
  before anything is appended:
  - a `Resource` that is not an `[Assignable]` stack's;
  - a `TargetId` or `AssigneeId` that is not positive;
  - the same target twice in one call;
  - a comment or serialized caption over its cap;
  - more than `MaxRequestsPerCall` requests or ids;
  - a batch in `TransactionMode.None`, which could keep half of a hand-off.
- **Where it runs.** Hooks and `[EntityAction]` methods use the context's `Assignments`. A job
  handler or an `[ApiAction]` passes its own batch to `IAssignments`. Code with no batch uses the
  `*Async` forms. The internal channel is outside `CallerAuthority` (spec 0012 §5.2), so a job may
  write any stack's assignments.

### 3.2 The assign statement

One statement serves each `Assign` call. It checks the assignees, closes the targets' open rows as
`Handed`, inserts the new rows and returns the users to notify and the counts per resource, which
the metrics and the log read (§4.7).

Its input `@tb{b}_t0 : AssignmentRequestList` holds one row per request: `Ordinal int PK` from 0,
then `Resource`, `TargetId`, `AssigneeId`, `AssignedById`, `Comment` and `CaptionJson`, typed as
the table's columns. The options are `SqlOptions(Writes = [core.Assignments], ResultSets = 2)`.

```sql
-- ASSIGN (IAssignments.Assign; ids reserved here, never from the allocator's buffer)
DECLARE @tb{b}_now datetimeoffset(3) = SYSUTCDATETIME();
IF EXISTS (SELECT 1 FROM @tb{b}_t0 AS [r] LEFT JOIN [core].[Users] AS [u] ON [u].[Id] = [r].[AssigneeId]
           WHERE [u].[Id] IS NULL OR [u].[IsActive] = 0 OR [u].[Kind] <> 'Individual')
    THROW 50422, N'Assignments.AssigneeInvalid', 1;
DECLARE @tb{b}_closed TABLE ([Resource] varchar(128) NOT NULL, [TargetId] bigint NOT NULL, [AssigneeId] int NOT NULL,
                             [AssignedById] int NULL, PRIMARY KEY ([Resource], [TargetId]));
UPDATE [a] SET [State] = 'Handed', [ClosedAt] = @tb{b}_now, [ClosedById] = [r].[AssignedById]
OUTPUT [deleted].[Resource], [deleted].[TargetId], [deleted].[AssigneeId], [deleted].[AssignedById] INTO @tb{b}_closed
FROM [core].[Assignments] AS [a]
INNER JOIN @tb{b}_t0 AS [r] ON [r].[Resource] = [a].[Resource] AND [r].[TargetId] = [a].[TargetId]
WHERE [a].[State] = 'Open';
DECLARE @tb{b}_first sql_variant, @tb{b}_n int = (SELECT COUNT(*) FROM @tb{b}_t0);
EXEC sys.sp_sequence_get_range @sequence_name = N'core.sq_Assignments', @range_size = @tb{b}_n, @range_first_value = @tb{b}_first OUTPUT;
INSERT INTO [core].[Assignments] ([Id], [Resource], [TargetId], [State], [AssigneeId], [AssignedById], [AssignedAt], [IsReturn], [Comment], [CaptionJson])
SELECT CAST(@tb{b}_first AS int) + [r].[Ordinal], [r].[Resource], [r].[TargetId], 'Open', [r].[AssigneeId], [r].[AssignedById], @tb{b}_now,
       CASE WHEN [c].[AssignedById] = [r].[AssigneeId] THEN 1 ELSE 0 END, [r].[Comment], [r].[CaptionJson]
FROM @tb{b}_t0 AS [r]
LEFT JOIN @tb{b}_closed AS [c] ON [c].[Resource] = [r].[Resource] AND [c].[TargetId] = [r].[TargetId];
SELECT [AssigneeId] AS [UserId] FROM @tb{b}_t0
UNION SELECT [AssignedById] FROM @tb{b}_t0 WHERE [AssignedById] IS NOT NULL
UNION SELECT [AssigneeId] FROM @tb{b}_closed
UNION SELECT [AssignedById] FROM @tb{b}_closed WHERE [AssignedById] IS NOT NULL;   -- the event's recipients (§4.5)
SELECT [r].[Resource], COUNT(*) AS [Written], COUNT([c].[TargetId]) AS [Handed]
FROM @tb{b}_t0 AS [r] LEFT JOIN @tb{b}_closed AS [c] ON [c].[Resource] = [r].[Resource] AND [c].[TargetId] = [r].[TargetId]
GROUP BY [r].[Resource];
```

- **The assignee check** runs first. A missing, inactive or non-individual assignee aborts the
  batch with `50422`, which spec 0015 §14.2 reports as `Assignments.AssigneeInvalid` at the root.
  This check is the fence; a module that wants a field-level message validates earlier.
- **`IsReturn`** is 1 when the new assignee is the one who assigned the row being replaced.
  **Example —** Farah assigns invoice 23 to Omar, and Omar assigns it back. Farah's new row reads
  "Returned by Omar Haddad".
- **The same assignee.** Assigning a target to its current assignee is still a hand-off, so the row
  is new again in the tray.
- **Races.** The `UPDATE` locks the open row, so two hand-offs of one target serialize. When two
  batches both find no open row, the second insert raises 2601 on `UX_Assignments_OpenTarget`.
  Spec 0015 §14.2 maps it to `Assignments.Concurrent` at the root, and the user retries.

### 3.3 The close and delete statements

One statement serves each `Complete` or `Withdraw` call. It closes the targets' open rows and
returns the users to notify and the count. It is idempotent: a target with no open row is left
alone.

Its input `@tb{b}_t0 : BigIdList` holds the target ids. `@tb{b}_p0 varchar(128)` is the resource,
`@tb{b}_p1 varchar(9)` is `Completed` or `Withdrawn`, and `@tb{b}_p2 int` is the actor
(`RequestContext.UserId`, null in a system scope). The options are as in §3.2.

```sql
-- CLOSE (IAssignments.Complete / Withdraw)
DECLARE @tb{b}_users TABLE ([AssigneeId] int NOT NULL, [AssignedById] int NULL);
UPDATE [a] SET [State] = @tb{b}_p1, [ClosedAt] = SYSUTCDATETIME(), [ClosedById] = @tb{b}_p2
OUTPUT [deleted].[AssigneeId], [deleted].[AssignedById] INTO @tb{b}_users
FROM [core].[Assignments] AS [a] INNER JOIN @tb{b}_t0 AS [t] ON [t].[Id] = [a].[TargetId]
WHERE [a].[Resource] = @tb{b}_p0 AND [a].[State] = 'Open';
SELECT [AssigneeId] AS [UserId] FROM @tb{b}_users UNION SELECT [AssignedById] FROM @tb{b}_users WHERE [AssignedById] IS NOT NULL;
SELECT @tb{b}_p0 AS [Resource], COUNT(*) AS [Written], 0 AS [Handed] FROM @tb{b}_users;
```

The delete effect (§3.4) appends the delete statement instead. It binds the deleted-key table as
`@tb{b}_t0` and the resource as `@tb{b}_p0`, seeks `IX_Assignments_Target`, and returns only the
parties of rows that were open, whose trays and home lists change.

```sql
-- DELETE (AssignableDeleteEffect<T>; every state)
DECLARE @tb{b}_users TABLE ([State] varchar(9) NOT NULL, [AssigneeId] int NOT NULL, [AssignedById] int NULL);
DELETE [a] OUTPUT [deleted].[State], [deleted].[AssigneeId], [deleted].[AssignedById] INTO @tb{b}_users
FROM [core].[Assignments] AS [a] INNER JOIN @tb{b}_t0 AS [t] ON [t].[Id] = [a].[TargetId]
WHERE [a].[Resource] = @tb{b}_p0;
SELECT [AssigneeId] AS [UserId] FROM @tb{b}_users WHERE [State] = 'Open'
UNION SELECT [AssignedById] FROM @tb{b}_users WHERE [State] = 'Open' AND [AssignedById] IS NOT NULL;
SELECT @tb{b}_p0 AS [Resource], COUNT(*) AS [Written], 0 AS [Handed] FROM @tb{b}_users;
```

### 3.4 `[Assignable]`: the capability, the delete effect, the trail extra

`[Assignable]` on an entity is the whole opt-in. Its realizer adds three things: the capability
`assignable` (spec 0015 §2.2, §12), a delete effect and a trail extra. The capability reaches the
client's entity summary (spec 0029 §2.2).

- **The delete effect.** `AssignableDeleteEffect<T> : IPersistEffect<T>` acts on every
  `DeletePersistContext<T>`: by ids, by query, with descendants, or enlisted. It appends §3.3's
  delete statement, bound to `context.AffectedIds`. Neither the tray nor the Assignments page shows
  a deleted target.
- **The trail extra.** `AssignmentTrailContributor<T> : IDetailsContributor<T>` answers the extra
  `assignments` (§4.4), so a details page can show "With Omar Haddad since 2 h" with no module code.
- **Startup check `assignments`.** It verifies that every `[Assignable]` entity has `Query` and
  `Details`, which `TmUrls.target` opens, and an `int` or `long` key, which `TargetId bigint`
  holds, and that the options are within bounds.
- **Ordering.** Statements run where they are appended, so an assign follows the module's own
  write. Two assigns of one target in one batch are two hand-offs.

### 3.5 What a distribution writes

A distribution puts `[Assignable]` on the class. Then it writes one line where the document is
handed on, and one where the work ends. **Example —** Acme's sales invoice (spec 0018 §1.4):

```csharp
public sealed record AssignInvoiceArguments(
    [property: EntityRef("core.User")] int AssigneeId, string? Comment);   // the generated dialog shows a user picker

[EntityAction("assign")]                                    // POST /{t}/api/web/sales-invoices/assign { ids, arguments }
public Task AssignAsync(ActionContext<SalesInvoice, int> context, AssignInvoiceArguments args)
{
    context.Assignments.Assign(context.Entities.Select(i => new AssignmentTarget(i.Id,
        new AssignmentCaption(Code: i.SerialNumber.ToString(CultureInfo.InvariantCulture)))).ToList(),
        args.AssigneeId, args.Comment);                     // one statement, one row per invoice
    return Task.CompletedTask;
}

// in the post action, after its own statements:
context.Assignments.Complete(context.Entities.Select(i => (long)i.Id).ToList());
```

Optional: a resource `Assignment_<Resource>_Detail` per language (§11.3), and a channel-only
notification type for email (§3.6). The platform supplies the rest: delete cleanup, the tray,
badges, toasts, home lists, pages, events and the assign dialog.

### 3.6 Assignment email (the hatch)

The platform raises no notification for an assignment. A module that wants email registers a
channel-only type (`Inbox = false`, spec 0021 §2.3) and raises it in the same batch. The type's
switches show in the Notifications section of My settings (§10.3), and its text is the module's own
resource.

A module groups before it notifies, so one action never raises a notice per target. One target
raises the detailed type, with the invoice as its target. Several raise one summary per recipient,
with the count, the assigner, the optional comment and a link to the assignments page. Every target
still gets its own assignment row: assigning 10,000 invoices to one user writes 10,000 rows and at
most one delivery job.

**Example —** after §3.5's assign, with one assignee per call:

```csharp
context.Notify(context.Entities is [var invoice]
    ? new NotificationRequest("acme.invoice.assigned", [args.AssigneeId],
        new { number = invoice.SerialNumber, comment = args.Comment },
        "acme.SalesInvoice", invoice.Id, context.Context.UserId, DedupKey: null)
    : new NotificationRequest("acme.invoices.assigned", [args.AssigneeId],     // the summary: no record of its own
        // assigner: the calling User, null for the platform's own work
        new { count = context.Entities.Count, byUser = assigner is not null,
              actorName = assigner is null ? null : LocalizedText.Names(assigner),
              hasComment = !string.IsNullOrWhiteSpace(args.Comment), comment = args.Comment },
        null, null, context.Context.UserId, DedupKey: null));
```

- **The flags.** `byUser` and `hasComment` let the message leave out the assigner or the comment when
  there is none.
- **The link.** The summary's type declares `TargetPage: "assignments"` (spec 0021 §2.3), so its link
  opens `/{t}/assignments` rather than the tenant's home.

## 4. Reading assignments: the stack, the summary, seen, events

The standard stack serves the Assignments page. Two member-only actions, `summary` and `seen`,
serve the tray and the home lists, the way spec 0021's inbox serves the bell.

### 4.1 `AssignmentService` and its routes

```csharp
// Tellma.Core.Assignments (runtime)
// POST /{t}/api/web/assignments/{query,get,get-by-ids,summary,seen}, all retried (spec 0016 §2.2)
public sealed class AssignmentService : EntityService<Assignment>     // Operations = Query | Details, self-scoped
{
    [ApiAction("summary", MemberOnly = true, Idempotent = true, Mutation = false, Mcp = McpExposure.Hidden)]   // NoActivityStampMetadata (§4.3); no body
    public Task<AssignmentsSummary> SummaryAsync();
    [ApiAction("seen", MemberOnly = true, Idempotent = true, AllowWhenReadOnly = true, Mcp = McpExposure.Hidden)]
    public Task<AssignmentsSeenResult> SeenAsync();                    // no body
}

// Tellma.Core.Abstractions.Assignments
public sealed record AssignmentsSeenResult(DateTimeOffset SeenAt);    // the AssignmentsSeenAt it wrote
```

### 4.2 `AssignmentsSeenAt`

`core.UserStamps.AssignmentsSeenAt` (spec 0014 §3.3) is written only by `assignments/seen`. A row
is *new* when it is open, was assigned to the caller after `AssignmentsSeenAt` (any time, while that
is null), and was not assigned by the caller.

```sql
-- assignments/seen (Persist; Writes = core.UserStamps; ResultSets = 1); publishes assignments.changed to [caller] on the batch
DECLARE @tb{b}_seenAt datetimeoffset(3) = SYSUTCDATETIME();
UPDATE [core].[UserStamps] SET [AssignmentsSeenAt] = @tb{b}_seenAt WHERE [UserId] = @tm_UserId;
SELECT @tb{b}_seenAt AS [SeenAt];
```

The summary reads `AssignmentsSeenAt` in its first statement (§4.3). Under read-committed snapshot
(spec 0011 §6.7), a summary whose `SeenAt` is at or after a `seen` result's was read after that
`seen` committed, which §5.3 relies on.

**A known limit,** accepted for this release. `AssignedAt` is stamped before its save commits. When
the assignee's `seen` commits between that stamp and the save's commit, the row never counts as new.
It is still listed under Open and counted in `open`, which is authoritative. A database-wide
`rowversion` watermark would close the gap, but no platform table carries a `rowversion`. This is
to be revisited if assignments and notifications need stronger unread guarantees.

### 4.3 The summary

`assignments/summary` returns the tray's counts and both home lists in one call.

```csharp
// Tellma.Core.Abstractions.Assignments
public sealed record AssignmentsSummary(
    int Open, int New, int OpenByMe,                 // capped at SummaryCountCap ("99+" in the UI)
    DateTimeOffset? SeenAt,                          // the caller's AssignmentsSeenAt
    IReadOnlyList<Assignment> Latest,                // ≤ SummaryLatestCount open rows assigned to the caller, newest first
    IReadOnlyList<Assignment> LatestByMe,            // ≤ SummaryLatestCount open rows the caller assigned to others, newest first
    RelatedEntities Related,                         // core.User: the assigners of Latest, the assignees of LatestByMe
    DateTimeOffset AsOf);                            // the database's clock when the summary was read, the clock that stamps AssignedAt
```

The summary is one `Read` batch through spec 0014 §7's `IGuardedBatchRunner.Run(Read, …)`. Its
statement has `ResultSets = 2`, `@tb{b}_p0 = SummaryCountCap` and `@tb{b}_p1 = SummaryLatestCount`:

```sql
DECLARE @tb{b}_asOf datetimeoffset(3) = SYSUTCDATETIME();
DECLARE @tb{b}_seenAt datetimeoffset(3) = (SELECT [AssignmentsSeenAt] FROM [core].[UserStamps] WHERE [UserId] = @tm_UserId);
SELECT
  (SELECT COUNT(*) FROM (SELECT TOP (@tb{b}_p0) 1 AS [x] FROM [core].[Assignments]
     WHERE [AssigneeId] = @tm_UserId AND [State] = 'Open') AS [o]) AS [Open],
  (SELECT COUNT(*) FROM (SELECT TOP (@tb{b}_p0) 1 AS [x] FROM [core].[Assignments]
     WHERE [AssigneeId] = @tm_UserId AND [State] = 'Open' AND [AssignedAt] > COALESCE(@tb{b}_seenAt, '0001-01-01')
       AND ([AssignedById] IS NULL OR [AssignedById] <> @tm_UserId)) AS [n]) AS [New],
  (SELECT COUNT(*) FROM (SELECT TOP (@tb{b}_p0) 1 AS [x] FROM [core].[Assignments]
     WHERE [AssignedById] = @tm_UserId AND [AssignedById] IS NOT NULL AND [State] = 'Open' AND [AssigneeId] <> @tm_UserId) AS [b]) AS [OpenByMe],
  @tb{b}_seenAt AS [SeenAt], @tb{b}_asOf AS [AsOf];
DECLARE @tb{b}_rows TABLE ([List] tinyint NOT NULL, [Id] int NOT NULL PRIMARY KEY, [UserId] int NULL);
INSERT INTO @tb{b}_rows SELECT TOP (@tb{b}_p1) 0, [Id], [AssignedById] FROM [core].[Assignments]
  WHERE [AssigneeId] = @tm_UserId AND [State] = 'Open' ORDER BY [AssignedAt] DESC, [Id] DESC;
INSERT INTO @tb{b}_rows SELECT TOP (@tb{b}_p1) 1, [Id], [AssigneeId] FROM [core].[Assignments]
  WHERE [AssignedById] = @tm_UserId AND [AssignedById] IS NOT NULL AND [State] = 'Open' AND [AssigneeId] <> @tm_UserId ORDER BY [AssignedAt] DESC, [Id] DESC;
SELECT [r].[List], [a].[Id], [a].[Resource], [a].[TargetId], [a].[State], [a].[AssigneeId], [a].[AssignedById], [a].[AssignedAt],
       [a].[IsReturn], [a].[Comment], [a].[CaptionJson], [a].[ClosedAt], [a].[ClosedById]
FROM @tb{b}_rows AS [r] INNER JOIN [core].[Assignments] AS [a] ON [a].[Id] = [r].[Id]
ORDER BY [r].[List], [a].[AssignedAt] DESC, [a].[Id] DESC;
DECLARE @tb{b}_users TABLE ([Id] int NOT NULL PRIMARY KEY);
INSERT INTO @tb{b}_users SELECT DISTINCT [UserId] FROM @tb{b}_rows WHERE [UserId] IS NOT NULL;
```

- **The users** collected in `@tb{b}_users` reach `Related` the way spec 0021 §5.3's actors do: an
  appended `Query<User>` with `KeySetRestriction("Id", "@tb{b}_users")` (spec 0010 §F.1), the User
  stack's `RelatedSelect`, and no row filter.
- **Cost.** Every count and list is a capped seek on an open-row index (§2.1), so closed history
  never lengthens it, and a warm call is one round trip. The two by-me reads repeat `[AssignedById]
  IS NOT NULL`, so every compilation matches the filter of `IX_Assignments_AssignerOpen`. A plan
  test pins every seek (§12).
- **No activity stamp.** The route carries `NoActivityStampMetadata` (spec 0016 §4.3), so polling
  keeps no session alive.
- **Self-assigned rows** count in `Open` and `Latest`, never in `New`, `OpenByMe` or `LatestByMe`.

**Example —** Farah's summary on the wire (nulls omitted):

```json
{ "open": 4, "new": 1, "openByMe": 2, "seenAt": "2026-10-20T07:58:01.120+00:00", "asOf": "2026-10-20T08:15:30.412+00:00", "latestByMe": [ … ],
  "latest": [ { "id": 1874, "resource": "acme.SalesInvoice", "targetId": "23", "state": "Open", "assigneeId": 42, "assignedById": 7,
                "assignedAt": "2026-10-20T08:12:44.501+00:00", "isReturn": false, "comment": "For your kind approval", "captionJson": "{\"code\":\"23\"}" } ],
  "related": { "core.User": [ { "id": 7, "name1": "Sara Ahmed", "name2": "سارة أحمد", "imageId": 812 } ] } }
```

### 4.4 The trail extra

A details read can ask for a target's hand-off history. `include: ["assignments"]` on a `get` of
any assignable stack returns `extras.assignments`.

```csharp
public sealed record AssignmentTrail(IReadOnlyList<Assignment> Rows, RelatedEntities Related, bool HasMore);
```

- **Rows.** The target's newest `TrailRowCount` rows in any state, ordered
  `AssignedAt DESC, Id DESC` (two assigns in one batch share `AssignedAt`). `CaptionJson` is not
  projected: it describes the target the reader is on. `HasMore` is true when older rows exist
  (the statement reads `TrailRowCount + 1`), so a renderer can say "Showing the latest 200". On a
  `get-by-ids` of several targets, the cap and `HasMore` apply across the targets together.
  `Related` holds only the users of the rows returned.
- **Access.** Like every extra, the trail is read under the target's `Read` decision (spec 0014
  §5.3). Whoever reads the document reads its trail, comments included.
- **Cost.** One `Rows` statement on `IX_Assignments_Target` and the users' query ride the details
  batch, so the trail adds no round trip.

### 4.5 The `assignments.changed` event

After a commit that changed assignments, every party receives `assignments.changed`, and their
leader tabs refresh the `assignments` document. `CoreFeature` registers the event with no payload
(spec 0021 §6.3).

1. The first assign or close on a batch registers one `OnCommitted` callback.
2. After the commit, the callback unions the user ids in every statement's first result set: new and
   old assignees, and the assigners of new and closed rows.
3. It calls `IClientEventPublisher.PublishAsync(new ClientEvent("assignments.changed", userIds, null))`.
   A failure is logged (`AssignmentsEventFailed`), never thrown.

`seen` publishes to the caller alone.

### 4.6 Securables and MCP

The stack registers one securable pair, `core.Assignment × Read`. Every member holds it through
the self-scope (§2.2). Nothing is sensitive, and `summary` and `seen` are member-only and
hidden from MCP. MCP's
`tellma_query` and `tellma_get` over `core.Assignment` answer under the self-scope.

### 4.7 Composition, telemetry, logs

- **`CoreFeature` contributes** `Entity<Assignment, AssignmentService>()`, `Scoped<IAssignments,
  AssignmentsWriter>()`, the access criteria, the realizer, the client event,
  `Options<AssignmentsOptions>`, the table type and the startup check.
- **Meter `Tellma.Core`.** `tellma.assignments.written`, tagged `op` (`assign`, `hand-off`,
  `complete`, `withdraw`, `delete`) and `resource`; `tellma.assignments.summaries`. None is tagged
  by tenant or user.
- **Logs.** `AssignmentsWritten` (debug) and `AssignmentsEventFailed`.

## 5. The client attention model

Every tab renders the bell, the tray and the home lists from the two stored attention documents.
Only the leader tab refreshes them on events. A tab that opens a panel refreshes that panel's
document once itself (§5.3).

### 5.1 Leader documents

`provideTellma` adds the two documents to spec 0025 §8.6's registry, whose rule says when they
refresh. A warm launch renders the badges from them before any call. On the client they are
`TmInboxSummary` and `TmAssignmentsSummary` (below). An assignment row's `targetId` is a `long`, so
it is a `TmDecimal` string (spec 0024 §10.4).

```ts
// @tellma/core (primary)
const TM_ATTENTION_DOCUMENTS: readonly TmLeaderDocument[] = [
  { name: 'inbox', route: 'inbox/summary', events: ['inbox.changed', 'job.changed'], formatVersion: 3,
    pollWhile: (d) => (d as TmInboxSummary).running.some((j) => j.status === 'Pending' || j.status === 'Running') },   // a lost job event never strands the ring
  { name: 'assignments', route: 'assignments/summary', events: ['assignments.changed'], formatVersion: 3 },
];   // formatVersion bumps when a stored shape changes; it is part of the stored name (spec 0025 §2.4)
```

The client mirrors of the two summaries and the type catalogue live beside them; `TmLaunchDocs`
(spec 0025 §3.1), the client metadata (spec 0024 §3.1) and `TmAttention` use them:

```ts
// @tellma/core (primary): camelCase mirrors of spec 0021 §2.5 and §5.2 and of this spec's §4.3; null members are absent
type TmNotificationSeverity = 'Info' | 'Success' | 'Warning' | 'Error';
interface TmNotificationTypeMetadata {                        // one notificationTypes entry (spec 0021 §2.3)
  readonly key: string; readonly category: string; readonly mutable: boolean; readonly severity: TmNotificationSeverity;
  readonly toast: boolean; readonly inbox: boolean; readonly targetResource?: string;
  readonly targetPage?: string;
}
interface TmInboxRunningJob {                                 // spec 0021's InboxRunningJob
  readonly id: number; readonly handlerKey: string; readonly status: 'Pending' | 'Running' | 'Held' | 'PendingConfirmation';
  readonly progressPercent?: number; readonly progressKey?: string; readonly progressArgumentsJson?: string;
  readonly cancelRequestedAt?: string; readonly startedAt?: string; readonly createdAt: string;
  readonly labelKey?: string; readonly labelArgumentsJson?: string;
}
interface TmInboxSummary {                                    // the inbox document: spec 0021's InboxSummary
  readonly unseen: number; readonly maxUnseenSeverity?: TmNotificationSeverity; readonly unread: number;
  readonly latest: readonly TmEntityType<'core.Notification'>[]; readonly running: readonly TmInboxRunningJob[];
  readonly related: Readonly<Record<string, readonly TmJson[]>>;
  readonly version: TmDecimal;                                // InboxVersion, a long: compare with TmDecimals.compare
  readonly seenAt?: string; readonly asOf: string;
}
interface TmInboxVerbResult { readonly count: number; readonly version: TmDecimal }   // spec 0021's InboxVerbResult
interface TmAssignmentsSummary {                              // the assignments document: §4.3's AssignmentsSummary
  readonly open: number; readonly new: number; readonly openByMe: number; readonly seenAt?: string;
  readonly latest: readonly TmEntityType<'core.Assignment'>[]; readonly latestByMe: readonly TmEntityType<'core.Assignment'>[];
  readonly related: Readonly<Record<string, readonly TmJson[]>>; readonly asOf: string;
}
```

### 5.2 `TmAttention`

`TmAttention` turns the two documents into badges and runs the attention verbs. Each verb applies
in the same frame through a local overlay, then calls the server.

```ts
// @tellma/core/attention
type TmPanel = 'bell' | 'tray';
// the badges follow the table below; label is the button's accessible name
interface TmBellBadge { readonly count: number | null; readonly tone: 'accent' | 'attention'; readonly jobsRunning: number; readonly label: string }
interface TmTrayBadge { readonly count: number | null; readonly tone: 'accent' | 'neutral'; readonly label: string }
declare class TmAttention {                                   // root of the tenant shell's injector
  readonly inbox: Signal<TmInboxSummary | undefined>;         // TmLaunchCache.docs.inbox with this tab's overlays applied
  readonly assignments: Signal<TmAssignmentsSummary | undefined>;
  readonly bell: Signal<TmBellBadge>; readonly tray: Signal<TmTrayBadge>;
  readonly open: Signal<TmPanel | null>;                      // the open panel, if any
  readonly live: Signal<'live' | 'paused'>;                   // paused: hubStatus neither connected nor disabled for 5 s
  readonly writable: Signal<boolean>;                         // the tenant is not Frozen, and TmApi.online() (§5.4)
  toggle(panel: TmPanel, via: 'click' | 'shortcut' | 'toast'): void;
  refresh(document: 'inbox' | 'assignments'): Promise<void>;  // §5.3 step 3 alone
  read(ids: readonly number[]): Promise<void>; readAll(): Promise<void>;          // these four: overlay, then
  clear(ids: readonly number[]): Promise<void>; clearRead(): Promise<void>;       // spec 0021 §5.2's verb
  stopJob(id: number): Promise<void>;                         // jobs/cancel { ids: [id] } (spec 0020 §11.1), after §6.2's confirmation
}
```

- **Overlays, not store writes.** `read`, `readAll`, `clear` and `clearRead` first mark rows read,
  or remove them, in this tab's overlay. Then they call spec 0021 §5.2's verb, which publishes
  `inbox.changed` so the leader refreshes, and returns the inbox `version`. The overlay drops when a
  copy arrives whose `version` is at or above it by `TmDecimals.compare`, which spec 0021 §5.1
  guarantees contains the change, whatever order the copies were read and saved in. A failed verb
  drops it at once and toasts (§8.1).
- **The stop overlay.** `stopJob` shows the row as stopping until a copy shows its
  `cancelRequestedAt`, or no longer lists the job.

| Badge | Count | Tone | Extra |
|---|---|---|---|
| Bell | `unseen`; hidden while the bell's seen overlay holds | `attention` while `maxUnseenSeverity` is `Warning` or `Error`, else `accent` | the job ring while `running` has a `Pending` or `Running` row (not `Held` or `PendingConfirmation`: they wait on a person) |
| Tray | `open`; never hidden by opening | `accent` while `new` is above 0 and the tray's seen overlay does not hold, else `neutral` | — |

- **Counts.** A count of 0 or null renders nothing, and a count of 100 or more reads "99+"; both
  summaries cap at 100 or above (spec 0021 §9.1 for the inbox, this spec's §3.1 for assignments).
  The overlay counter is spec 0023 §4.1's pill: 16 px high and at least 16 px wide, growing sideways
  for localized digits and "99+". It is positioned over the button from its inline end, so no
  control around it moves as the count changes.
- **Accessible names.** The overlay counter is `aria-hidden` (spec 0023 §4.1). The button's name
  joins these parts with the language's list separator, for example "Notifications, 3 new, needs
  attention, 1 job running":
  - bell: "Notifications", "{n} new", "needs attention", "{n} job running" or "{n} jobs running";
  - tray: "My assignments", "{n} open", "{n} new".

### 5.3 Opening a panel

Opening a panel shows its content at once, quiets its badge, then refreshes in the background.

1. **Same frame.** The panel renders from the stored document, with no request, and `open`
   changes. The seen overlay applies: the bell hides its count, or the tray turns its tone
   `neutral`.
2. **When the document shows something new** (`unseen` or `new` above 0) and `writable()` holds,
   the tab calls `TmApi.write('inbox/seen', {})` or `TmApi.write('assignments/seen', {})`.
3. **Then** the tab reads the document:
   `TmApi.read('inbox/summary' | 'assignments/summary', {}, { signal, background: true })`.
   Closing the panel aborts the read. The tab saves the result with `TmClientStore.put`, its
   `savedAt` the time the read was sent (spec 0025 §8.6), so every tab re-renders; spec 0025 §2.5
   lets a follower put a document it read. The seen overlay lifts on a copy that contains the
   `seen`: the bell's when the copy's `version` is at or above, by `TmDecimals.compare`, the one
   `inbox/seen` returned (spec 0021 §5.1), the tray's when its `seenAt` is at or after the one
   `assignments/seen` returned (§4.2). With no `seen` sent, it lifts on this step's own copy. So a
   copy read before the `seen` committed never brings the count back.
4. **Rows in an open panel** update in place, keyed by id.
   - **The bell** inserts new rows at the top only while the list is scrolled to its top. Otherwise a
     pinned "{n} new" button heads the list; activating it scrolls up and inserts them. A polite
     announcement says "{n} new notifications".
   - **The tray** updates at once. An update keeps keyboard focus on the same row, or moves it to the
     row in its place when that row leaves, and never causes a different row to be activated.

- **"New" marks.** The tray marks rows "New" against the `seenAt` the panel opened with.
- **Closing.** Escape, an outside click, choosing a row or the button closes a panel. Focus returns
  to the button (spec 0027 §7.2).

### 5.4 States that limit the verbs

Four states limit what the bell and the tray can do. `writable()` (§5.2) is false in the first two.

| State | Bell and tray |
|---|---|
| Tenant `Frozen` (`TmLaunchCache.docs.tenant`) | panels open and the counts stay; no `seen`, `read`, `clear` or Stop, which spec 0011 §3.3 refuses as mutations; "Mark all as read", Clear and Stop are absent |
| Offline: `TmApi.online()` false | panels open from the store; verbs are disabled with the tooltip "You're offline"; no refresh is attempted |
| No document yet (cold, sync pending) | buttons without a count; panels show three skeleton rows of final geometry |
| `TmAttention.live()` is `paused` | the bell panel's status line (§6.2) |

A `ReadOnly` tenant limits nothing here: the inbox verbs (spec 0021 §5.2), `assignments/seen`
(§4.1) and `jobs/cancel` (spec 0020 §11.1) are `AllowWhenReadOnly`, so the counts keep moving
through a weeks-long soft lock.

## 6. The bell

The bell shows the inbox: notifications, the user's running jobs and the state of live updates.
Its badge counts what arrived since the user last opened it.

### 6.1 The button

`tm-bell-button` is a 30 × 30 icon button, placed in the shell's slot order (spec 0027 §7.2).

- **Anatomy.** The `bell` icon, and a `tm-counter placement="overlay"` in the badge's tone. While
  jobs run, a `tm-progress-ring value=null` is added, static under `prefers-reduced-motion` (spec
  0023 §2.2).
- **ARIA and shortcut.** `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls` and
  `aria-keyshortcuts="Alt+Shift+U"`. The shortcut `tm.attention.notifications` (spec 0027
  Appendix A) calls `toggle('bell', 'shortcut')`.

### 6.2 The panel

From top to bottom: the header, In progress, the status line, the notification rows, and the
footer link "See all notifications" (`TmUrls.search('core.Notification')`).

- **Header.** `h2` "Notifications", then "Mark all as read" while `unread` is above 0, then a
  `tm-menu` "More options" with "Notification settings" (`TmUrls.page('me/notifications')`) and
  "Clear read notifications". The latter asks first through `TmConfirm.confirm` (spec 0023 §5.5):
  "Clear read notifications?", "They are deleted for you.", Clear (destructive) and Cancel.
- **In progress** lists the inbox's `running` jobs, newest first, at most three, then "+{n} more in
  My jobs". "My jobs" links to `TmUrls.search('core.Job', { tab: 'mine' })`, which is
  `/{t}/jobs?tab=mine`. **Example —** "Exporting Sales invoices · 62%" over a bar and "5,580 of
  9,000 rows", with Stop.

| Job row | Title | Bar | Line 2 | Control |
|---|---|---|---|---|
| `Pending` | the job's label (§11.2) | indeterminate | "Waiting to start" | Stop |
| `Running`, percent known | the label, the percent at the end | determinate | the progress message (`progressKey`) | Stop |
| `Running`, no percent | the label | indeterminate | the progress message, else "Working…" | Stop |
| `Pending` or `Running`, with `cancelRequestedAt` | the label | as before | "Stopping…" | none |
| `Held` | the label and a `warning` badge "Held" | none | the `Jobs.HeldAfterGap` message ("Paused after a service interruption") | Stop |
| `PendingConfirmation` (spec 0020 §3.8) | the label and a `warning` badge "Awaiting confirmation" | none | "Waiting for you to confirm" | Review, Stop |

- **Review** opens the job's owning record (§10.5), where the user reads the warnings and
  confirms; the row carries no warnings, so line 2 is fixed text.
- **Stop** always confirms, through the dispatcher of spec 0026 §9.5, for every kind of job, exports
  included, and for every origin. Focus then returns to the row. Once confirmed, it calls
  `stopJob(id)`, self-scoped by spec 0020 §11.2, and the row shows "Stopping…" in that click's
  frame. The confirmation's title, message and buttons:
  - `core.import`: "Stop this import?", "Rows already saved stay saved. The rest of the file won't
    be imported.", "Stop import" (destructive) and "Keep running";
  - any other handler: "Stop this job?", "Work already saved stays saved.", "Stop" (destructive)
    and "Keep running".
- **Notification rows** are the inbox's `latest`, newest first. Each row has:
  - a severity icon in its tone: `Success` `circle-check`, `Warning` `triangle-alert`, `Error`
    `circle-x`, `Info` `info`;
  - the title over the detail (§11.1), else over the actor's display name in `tm-display-name`
    (spec 0029 §5.3);
  - a type action, which only `core.export.ready` has: "Download", a real link to
    `TmUrls.blob('export-file', fileId, { download: true })` (spec 0019 §12.2);
  - the time (`tm-relative-time textStyle="narrow"`), and Clear.

  Unread rows are bold, with a dot.
- **Activation.** A row is a real link to `/{t}/notifications/{id}/open` (§10.2). A click or Enter
  closes the panel and follows it. Mod+click and a middle click open a new tab, where the route
  marks the row read the same way. A target the user can no longer open shows that page's
  not-found or forbidden state.
- **Withdrawn rows.** A withdrawn row (spec 0021 §3.3) disappears with the next copy. Focus on it
  moves to the next row, else the previous, else the heading.
- **Replaced rows.** A replaced row (same id, fresh `createdAt`) moves to the top, unread.
- **Status line.** While `live()` is `paused`, it reads "Live updates paused · Updated {time}"
  (the copy's `savedAt`), with Refresh calling `refresh('inbox')`. While the hub is connected or
  disabled, nothing shows; degraded polling keeps the document fresh (spec 0025 §8.7).
- **Empty.** `tm-empty-state size="panel"`, icon `check-check`, "You're all caught up".

### 6.3 Keyboard and ARIA (bell and tray panels)

- **The panel** is a `role="dialog"` labelled by its heading. It is non-modal in the popover and
  modal in the drawer. Opening focuses the first row, else the first header control.
- **Tab order.** The header, the jobs list, the notifications list, the footer. Each list is one
  tab stop: a `ul` with a roving tabindex.
- **Keys.** Up and Down move between rows; Home and End jump to the first or last. Left and Right,
  direction-mapped, move among a row's controls. Enter activates. Delete on a notification row
  clears it and announces "Notification cleared".
- **Updates under the user.** When an update moves the focused row, focus stays on it. A click opens a
  row only when its press began on that row, so a click whose press began on another row, or outside the
  list, does nothing. Both rules hold for every list of rows with a roving `tabindex`: the bell's, the
  tray's and the home page's.
- **Names.** A row link reads the title, detail, time and state, for example "Export is ready,
  Customers · 1,284 rows, 2 minutes ago, unread". A job's progress bar is named by its label.
- **Row controls.** Stop and Clear show on row hover and focus. While hidden, they stay in the
  accessibility tree and keep their box.

### 6.4 Responsive and RTL

- **At `lg` and above:** a `tm-popover size="md"` (440 px, spec 0010 §D.3) below the button,
  aligned to its inline-end edge. It is at most `min(560px, 100dvh - var(--tm-shell-top) - 16px)`
  tall. The lists scroll; the header and footer stay.
- **Below `lg`:** a `TmModal` with `placement: 'end'` and `size: 'sm'` (360 px; full width below
  `sm`), titled "Notifications" (spec 0010 §D.2). Below `sm`, rows are 44 px tall, as spec 0010
  §C.10's menu rows are.
- **RTL.** The panel aligns to the button's inline-end edge, which is the left edge in Arabic.
  Pointing icons mirror. Codes, numbers, display names and comments inside text sit in `<bdi>` (spec
  0024 §7.9), by §11.3's placeholder split. Badge digits follow the locale (spec 0024 §7.7):
  Arabic-Indic in `ar-SA`, Latin in `ar-SA-u-nu-latn`.

## 7. The tray

The tray shows the work waiting on the user: their open assignments, newest first. Its badge counts
open assignments and turns accent while some are new.

### 7.1 The button

`tm-tray-button` has the bell's box and anatomy (§6.1) with the `inbox` icon, the tray badge (§5.2)
and no ring. The shortcut `tm.attention.assignments` (`Alt+Shift+Q`, spec 0027 Appendix A) calls
`toggle('tray', 'shortcut')`.

### 7.2 The panel

- **Header.** `h2` "My assignments" with an inline `tm-counter` of `open` ("{n} open").
- **Rows.** `latest` (at most 10) through `tm-assignment-list variant="tray" party="to-me"`.
  **Example —** a row reads "Sales invoice 23 · New · 1 h" over "Sara Ahmed: For your kind
  approval".
- **Footer.** "See all assignments" (`TmUrls.search('core.Assignment')`). Empty: icon `inbox`,
  "Nothing is waiting on you".
- **Activation** closes the panel and navigates to `TmUrls.target(resource, targetId)`. Nothing is
  marked: the count drops when the module completes or hands the work on (§2.3).
- **Everything else** follows §6.3 and §6.4. The drawer's title is "My assignments".

### 7.3 `tm-assignment-list`

```ts
// @tellma/core/attention-rows — one row anatomy for the tray and the home lists
declare class TmAssignmentList {
  readonly items: InputSignal<readonly TmEntityType<'core.Assignment'>[]>;
  readonly related: InputSignal<Readonly<Record<string, readonly TmJson[]>>>; // the summary's related users
  readonly party: InputSignal<'to-me' | 'by-me'>;        // rows assigned to the user, or by the user
  readonly variant: InputSignal<'tray' | 'home'>;        // the row anatomy (table below)
  readonly seenAt: InputSignal<string | null>;           // to-me rows after it, not self-assigned, show "New"
  readonly loading: InputSignal<boolean>;                // skeleton rows of final geometry
}
```

| Part | `tray` | `home` |
|---|---|---|
| Icon | the target entity's icon (spec 0029 §2.2), else `file-text` | to-me: the entity's icon; by-me: `send` |
| Title | "{entity} {code}" (§11.3), the row's link | "{code}" as the link, then the detail |
| Line 2 | see below | the detail, else the comment |
| End | the time of `assignedAt` and the "New" dot | the amount and the time |

- **Line 2 of a `tray` row:**
  - with a comment: "{assigner}: {comment}" or "Returned by {assigner}: {comment}";
  - else the detail and amount;
  - else "Assigned by {assigner}";
  - by the system: "Assigned automatically";
  - by-me rows: "With {assignee}".
- **Names** come from `TmDisplayNames` after `rememberRelated(related)` (spec 0029 §5.3). A row
  renders each name argument from `parts` in `tm-display-name`, and the comment in a `dir="auto"`
  `<bdi>`, through §11.3's placeholder split.
- **Layout.** It fills its container's block size and scrolls inside: a `ul` with §6.3's roving rows.

### 7.4 The home lists

Spec 0035 §9.2's widgets `core.assignments-to-me` and `core.assignments-by-me` render `latest` and
`latestByMe` through `tm-assignment-list variant="home"` from the stored document, up to
`SummaryLatestCount` rows each.

## 8. The toast policy

A toast interrupts the user. So it is reserved for arrivals that deserve one, and for the few
outcomes that nothing else shows. Everything else waits in a badge, a panel or an inline state.
`TmToasts` (spec 0023) obeys this policy.

### 8.1 What toasts

| Trigger | Toast | Shown in | Tone | Duration | Action |
|---|---|---|---|---|---|
| A notification arrives whose type has `Toast = true` | its title and detail (§11.1) | the visible, focused tab (§8.2) | by severity: `Success` success, `Warning` warning, `Error` error, `Info` neutral | 6 s; `Error` sticky | "Download" for `core.export.ready`; else "View" when it has a target or its type names a page (spec 0021 §2.3) |
| One assignment arrives, not self-assigned | "{title} assigned to you" or "{title} returned to you"; detail "{assigner}: {comment}" | same | accent, icon `inbox` | 6 s | "Open" |
| Several assignments arrive in one copy | "{n} documents assigned to you" | same | accent | 6 s | "View" (opens the tray) |
| The tenant turns `ReadOnly` | "{tenant} is now read-only. You can view data but not change it." | same | warning | 6 s | — |
| The tenant turns `Frozen` | "{tenant} is now under maintenance. You can view data but not change it until it ends." | same | warning | 6 s | — |
| A toasted outcome (below) | the outcome | the acting tab | neutral, accent, success; error for a failure | 4 s; a failure sticky | as listed |

**Never toasted:**

- notification types with `Toast = false`: shares, "added to tenant", every activity type;
- saves, activations, validation errors and request errors, which pages show inline (specs 0030,
  0031);
- connection lost and update available, which are banners (§9).

**Outcomes that toast.** An outcome toasts only when it is a failure, the progress of work running
in the tab, a change the system made on its own, or a result that nothing shows at once. Each
toasts once. This list is closed:

| Outcome | Copy | Action | Raised by |
|---|---|---|---|
| A `202 JobAccepted` start | "Started in the background." | Track | specs 0030 §13.2–§13.3, 0031 §10.4, 0034 §9 |
| A synchronous export in progress | "Exporting…", sticky, with a progress line | Cancel | specs 0030 §13.2, 0034 §9 |
| A pin added while the pinned bar is hidden | "Pinned {label}." | — | spec 0027 §8.5 |
| Diagnostics copied, or not | "Diagnostics copied." / "Couldn't copy. Open About, then Diagnostics, to see the details." | — | spec 0026 §8.3 |
| Caches refreshed | "Caches refreshed." | — | spec 0032 §7.7 |
| Sign-out failed | "Couldn't sign out. Check your connection and try again." | — | spec 0024 §8.4 |
| The time zone changed automatically with the device's | "Times now show in {zone} ({offset})." | Change: opens Language & region (`me/region`) | spec 0024 §7.8 |
| An attention verb failed (sticky) | "Couldn't update your notifications. Try again." | Try again | §5.2 |

**Announced, not toasted.** A success that the resulting page shows by itself (the list without
the deleted row, the re-read grid, the opened report) raises no toast. The acting feature announces
it politely through the CDK `LiveAnnouncer`:

| Outcome | Announcement | Raised by |
|---|---|---|
| A delete that leaves the details page | "{Entity} deleted." | specs 0031 §10.2, 0035 §12.2 |
| A bulk action's result | "{n} items deactivated." (the action's own past tense) | spec 0030 §12.3 |
| A save that navigates away | "Report saved." | spec 0034 §12.9 |
| A report deleted from its page | "Report deleted." | spec 0034 §10.3 |
| The share dialog closed after a change | "Sharing updated." | spec 0034 §10.4 |

A test message shows its result inline, next to its button (§10.3).

- **Raising an outcome.** The acting feature calls `inject(TmToasts).show({ tone, title, detail?,
  action?, key?, duration: TM_TOAST_FEEDBACK_MS })`. The primary exports
  `TM_TOAST_FEEDBACK_MS = 4000` and `TM_TOAST_ARRIVAL_MS = 6000`.
- **Track** always opens `TmUrls.target('core.Job', jobId)`.
- **The overflow pill.** Spec 0024 §2.2 provides the host with `maxVisible: 3`. `TmArrivals` installs
  the pill's action while it runs, through the library's seam `TmToasts.ɵsetOverflow`. The pill reads
  "{n} more · Open notifications" and navigates to `TmUrls.search('core.Notification')`. Outside a
  tenant, where `TmUrls.tenantId()` is null (spec 0024 §9.4), it reads "{n} more" and has no action.
- **The per-user switch** `notifications.toasts` (spec 0025 Appendix A; fallback `true`) turns the
  toasts of notifications and assignments off. Outcomes and failures still toast, and so does a
  tenant that turns `ReadOnly` or `Frozen`, because a state that blocks saves must reach the user.

### 8.2 The arrival engine (`TmArrivals`)

`TmArrivals` is a root service of the tenant shell. It watches the stored `inbox`, `assignments`
and `tenant` documents through the store mirror, and applies one rule in three parts:

1. **Baseline.** Each entry into a tenant starts its own clock and baseline. The first copy the tab
   observes silently becomes the previous copy, whatever its `savedAt`. When that copy was saved
   before the entry, the next copy's arrivals are only its newer rows that were created or assigned
   at or after the entry. So old rows stay quiet, while a follower tab's first refresh still
   announces real arrivals. The device stamps the entry and the database stamps the rows, so the entry
   is first placed on the database's clock, by the `asOf` and `savedAt` of the new copy and of the
   previous one. A device clock that stays off by the same amount then neither hides an arrival nor
   replays old rows, except within about one read's duration of the entry.
2. **Arrival.** In each later copy, the arrivals are the `latest` rows newer than the previous
   copy's newest:
   - a notification, compared by `createdAt`, that is unread and of a `Toast = true` type;
   - an assignment, compared by `assignedAt`, that the user did not assign;
   - a `tenant` state that turned `ReadOnly` or `Frozen`. It is compared whatever the previous copy's
     age, and toasts when the new copy was saved at or after the entry.

   Every tab moves its "previous copy" on with every copy, so a tab that gains focus later replays
   nothing.
3. **Which tab.** Only a tab that is visible (`document.visibilityState` is `visible`) and focused
   (`document.hasFocus()`) when the copy lands shows the toasts. Other tabs update badges only.
   Toasts come from document contents, never from hub events (spec 0025 §8.4).

**Replaced rows toast again.** Spec 0021's `Replace` gives the row a fresh `createdAt`, so it is an
arrival. Its key (§8.3) replaces any open toast for it in place.

**Example —** Farah has three tabs open, and the second has focus. Sara assigns invoice 23 to her.

1. The leader tab refreshes `assignments` and stores a new copy.
2. All three tabs see the copy. Row 1874 is newer than the previous copy's newest, so it arrives.
3. Every tab's tray badge turns accent. Only the second tab toasts "Sales invoice 23 assigned to you".
4. Farah switches to the third tab. Nothing replays there.

### 8.3 Keys, withdrawals and limits

- **Keys** (spec 0023 §5.1): `'n:<id>'` for a notification, `'a:<id>'` for an assignment, and
  `'a:many'` for the grouped toast.
- **Grouping and limit.** Two or more assignment arrivals in one copy show the grouped toast. Of
  more than three notification arrivals, the newest three show and the overflow pill counts the rest.
- **Actions.** "View", "Open" and "Download" run the panel row's activation (§6.2, §7.2), then close
  the toast. A toast whose row was withdrawn or read meanwhile stays until its timer ends.

## 9. Banners: `TmBanners`

The banner row shows one condition at a time, by a fixed precedence, with a pager for the rest.
Its height changes wait for an idle moment, so the page never moves under a keystroke or a click.

### 9.1 Contract

```ts
// @tellma/core (primary)
type TmBannerLevel = 1 | 2 | 3 | 4 | 5;   // 1 connection lost; 2 critical announcement (reserved); 3 update; 4 warning; 5 info
interface TmBannerOptions {
  readonly id: string;                    // 'tm.offline', 'tm.update', 'acme.period-closing'; show() with a live id updates it
  readonly level: TmBannerLevel;          // 1–3 are the platform's: a distribution banner there throws in development
  readonly tone: 'info' | 'warning' | 'error';
  readonly message: Signal<string>;       // localized; at most 45 characters, so one 32 px line fits 390 px
  readonly icon?: string;                 // a registry name; default per tone
  readonly action?: { readonly label: Signal<string>; readonly run: () => void }; // "Reload", "Learn more"
  readonly dismissible: boolean;          // never for levels 1 and 2
}
interface TmBannerRef { update(patch: Partial<Omit<TmBannerOptions, 'id' | 'level'>>): void; close(): void }
interface TmBannerView { readonly options: TmBannerOptions; readonly index: number; readonly count: number }   // index and count feed the pager
declare class TmBanners {
  show(options: TmBannerOptions): TmBannerRef;
  readonly current: Signal<TmBannerView | null>;  // what the row renders now, after the idle gate
  readonly visible: Signal<boolean>;              // the row is open; spec 0027 §5.1 sets --tm-banner-height from it
}
```

### 9.2 Precedence and the pager

- **Order.** Entries sort by level ascending, then by the time `show` first ran.
- **Head.** The *head* is the first entry that is neither dismissed nor closed. The row shows the
  head, or the entry the user paged to. A banner of a higher level (a lower number) takes the row
  at once; one of a lower or equal level only adds to the count.
- **Pager.** With two or more entries, `tm-banner-bar`'s position shows "1 of 3" with Previous and
  Next. Paging is the user's choice, and it sticks until that entry closes or is dismissed.
- **Dismiss** hides the entry for the rest of this tab's life. The update banner stays dismissed
  for that version, which is the value of `TmUpdates.available()` (spec 0024 §5.5).
- **Update and close.** `update` of a live id changes the entry in place; `close()` removes it.

### 9.3 The input-idle gate

- **What waits.** Only changes of the row's height: opening (0 → 32 px) and closing. A message swap
  in an open row is immediate.
- **When the gate opens.** After 2 s without `keydown`, `pointerdown`, `pointermove`, `wheel` or
  `touchstart` on the window, observed by passive capture listeners.
- **One clock, exported.** `TmInputIdle` runs those listeners once per tab. `TmBanners` and spec
  0024 §7.8's time-zone prompt both wait on it, so nothing new opens under the user's hands.
  `whenIdle()` resolves at once while idle, which suits banners, whose changes also apply at once
  while the page is hidden. A caller that opens a dialog when the user returns to the tab adds its
  own fresh wait of 2 s, from the moment the tab became visible (spec 0024 §7.8).

  ```ts
  // @tellma/core (primary)
  declare class TmInputIdle {               // root service
    readonly idle: Signal<boolean>;         // true while 2 s have passed without input
    whenIdle(): Promise<void>;              // resolves at once while idle, else when the gate next opens
  }
  ```
- **Applied at once:** the user's own dismiss, and any change while the page is hidden, so the user
  returns to a settled layout.
- **An emptied row.** When the last entry closes while the row waits for the gate, the row stays
  open and empty, with no message and no actions, so nothing stale shows.

**Example —** Farah is typing in a grid editor when the connection drops. After 5 s, the live
region announces "Connection lost" at once (§9.4), but the row opens only after 2 s without typing.

### 9.4 `tm-banner-host`

Spec 0027 §5.2 places the host in both shells, between the app bar and the pinned bar.

- **Rendering.** It renders `tm-banner-bar` (spec 0023 §5.2) from `TmBanners.current` and wires its
  outputs back. Focus never moves to a banner (spec 0027 §5.3).
- **Announcement.** It owns one visually hidden live region: `assertive` for level 1, `polite`
  otherwise. It writes the message whenever the row's banner changes to another id: when an entry
  becomes the head, before the gate opens, so keyboard and screen-reader users hear it at once; and
  when the user pages. The bar itself is not a live region.

### 9.5 The platform's banners

| Id | Level | Tone, icon | Message | Action | Dismissible | Shows while |
|---|---|---|---|---|---|---|
| `tm.offline` | 1 | error, `wifi-off` | "Connection lost. Reconnecting…" | — | no | `TmApi.online()` has been false for 5 s (spec 0024 §10.5); closes when it turns true |
| `tm.update` | 3 | info, `refresh-cw` | "A new version is available." | "Reload": `TmUpdates.reload()` | yes, for that version | `TmUpdates.available()` is not null (spec 0024 §5.5) |

- **Where they run.** `provideTellma` starts the offline source in the primary. `TmUpdates`, in the
  lazy `@tellma/core/updates` (spec 0024 §5.5), raises the update banner, with its message
  `tm.updates.banner` and its icon. Both run in every shell, the tenantless one included.
- **Hub loss** shows no banner, only the bell's status line (§6.2).
- **Other levels.** Level 2 waits for critical announcements. Levels 4 and 5 serve distribution
  banners (§9.6) and, later, announcements.

### 9.6 A distribution's banner (the hatch)

A distribution shows its own banner at level 4 or 5, for a condition it watches itself, and closes
it when the condition ends. **Example —** Acme warns that the period is closing:

```ts
const ref = inject(TmBanners).show({ id: 'acme.period-closing', level: 4, tone: 'warning', dismissible: true,
  message: computed(() => t('Acme_Banner_PeriodClosing')) });   // "The period closes on Friday."; later: ref.close()
```

## 10. The pages

The pages are the core feature's declarations on the search and details frameworks (specs 0030,
0031). Their only custom code is four cells, the job details layout, the Notifications section of
My settings and the notification open route.

Each entity declaration has two parts (spec 0029 §3): an eager part with the launcher place and the
details layout, and a lazy part that loads with the entity metadata, from the one module of stock
parts that spec 0032 §3 calls `parts()`. The sketches below write `cells()` for
`import('@tellma/core/attention-pages')`. Labels of tabs, actions and confirmations are Core's
server resources, which the string packs carry.

### 10.1 Shared rules

- **Rows open their target.** `rowLink` (spec 0030 §7.2) returns `TmUrls.target(…)`, or a
  notification's open route (§10.2). It runs in the search host's injection context, like
  `pageActions.run`. The result is a real link, and Enter opens it.
- **No push refreshes a page, except a job's page and an import's page,** which follow their job
  (§10.5, spec 0032 §11). Any other page re-reads through its Refresh button (spec 0030 §13.4, spec
  0031 §5.2). A page action refreshes what it changed through `search.refresh()`. The bell is the
  live view.
- **Bulk actions** are the stack's entity actions and the `selection` page actions (spec 0030
  §12.2).

| Page | Route | Launcher (spec 0027 §3.2) | Declaration |
|---|---|---|---|
| Notifications | `/{t}/notifications`, `?tab=unread`; `/{t}/notifications/{id}/open` | search-only; none for the open route | `tmEntity('core.Notification', …)`; `tmPage('notifications/:id/open', …)` |
| My settings: Notifications | `/{t}/me/notifications` | search-only, `core.me.notifications` | a section of the My settings hub (spec 0032 §8) |
| Assignments | `/{t}/assignments`, `?tab=by-me` or `?tab=all` | search-only | `tmEntity('core.Assignment', …)` |
| Jobs; job details | `/{t}/jobs`, `?tab=mine`; `/{t}/jobs/{id}` | Administration, order 60 | `tmEntity('core.Job', …)` |

### 10.2 Notifications (`/{t}/notifications`)

```ts
export const tmNotifications = tmEntity('core.Notification', { lazy: () => parts().then((p) => p.tmNotificationsPart) });   // eager
export const tmNotificationOpen = tmPage('notifications/:id/open', { titleKey: 'Core_Notification_Plural',
  component: () => cells().then((m) => m.ɵTmNotificationOpenPage) });

export const tmNotificationsPart = tmEntity('core.Notification', {                                                          // lazy
  columns: [{ path: 'Type', select: ['Severity', 'ArgumentsJson', 'ReadAt', 'TargetResource', 'TargetId'], queryable: false,
              display: () => cells().then((m) => m.ɵTmNotificationTextCell) },
            'ActorUser', 'CreatedAt', 'ReadAt'],
  orderBy: 'CreatedAt:desc',
  tabs: [{ key: 'all', labelKey: 'Core_Notification_Tab_All' },
         { key: 'unread', labelKey: 'Core_Notification_Tab_Unread', queryex: 'ReadAt is null' }],
  rowLink: (row) => inject(TmUrls).page(`notifications/${row.id}/open`),   // the open route marks the row read
  volatile: true,                                                          // arrivals and other tabs move the inbox
  pageActions: [
    { id: 'attention.notifications.read-all', labelKey: 'Core_Notification_ReadAll', icon: 'check-check',
      run: async (search) => { await inject(TmApi).write('inbox/read-all', {}); search.refresh(); } },
    { id: 'attention.notifications.clear-read', labelKey: 'Core_Notification_ClearRead', group: 'menu', destructive: true,
      confirm: { titleKey: 'Core_Notification_ClearRead_Title', messageKey: 'Core_Notification_ClearRead_Message' },
      run: async (search) => { await inject(TmApi).write('inbox/clear-read', {}); search.refresh(); } },
    { id: 'attention.notifications.read', labelKey: 'Core_Notification_MarkRead', icon: 'check', selection: true,
      run: async (search, ids) => { await inject(TmApi).write('inbox/read', { ids }); search.refresh(); } },
    { id: 'attention.notifications.clear', labelKey: 'Core_Notification_Clear', selection: true, destructive: true,
      confirm: { titleKey: 'Core_Notification_Clear_Title', messageKey: 'Core_Notification_Clear_Message' },
      run: async (search, ids) => { await inject(TmApi).write('inbox/clear', { ids }); search.refresh(); } },
  ],
});
```

- **The text cell** shows the severity icon, title and detail (§11.1), bold with a dot while
  unread. Being client-rendered, it is neither sortable nor filterable (spec 0021 §2.4).
- **Actions.** The stack has no save, delete, actions or Excel (spec 0021 §2.2), so the page has no
  Create, Export or Import. "Mark as read" and "Clear" act on the selection (spec 0030 §12.2).
- **A return** to the page always reads the rows again under the remembered ones, since the entity is
  `volatile` (spec 0025 §10, spec 0030 §15.2).
- **The open route.** `ɵTmNotificationOpenPage` shows the `blank` skeleton while it:
  1. finds the row in the stored `inbox` document's `latest`, else reads it through
     `notifications/get`;
  2. calls `TmAttention.read([id])` (§5.2) when the row is unread and `writable()` holds (§5.4);
  3. without waiting for that write, replaces the URL with the row's target
     (`TmUrls.target(targetResource, targetId)`), else with the page its type names (`targetPage`),
     else with `/{t}/notifications`. A `core.job.pending-confirmation` or `core.job.failed` row's
     target is its job's owning record when one exists (§10.5). A `core.job.held` row opens
     `TmUrls.search('core.Job', { tab: 'mine' })`.

  A row gone or hidden (`404`) shows spec 0024 §11's not-found view in place.

### 10.3 The Notifications section of My settings (`/{t}/me/notifications`)

The section turns arrival pop-ups and each notification type's channels on or off, and sends test
messages. Every change saves itself.

- **Frame and data.** Spec 0032 §8's hub renders the section's body, `TmNotificationSettingsPage`,
  which holds `<tm-notification-settings />`, both imported from `/attention-pages`. The component
  reads `notification-preferences/get` (spec 0021 §4.3) and the metadata's `notificationTypes` and
  `notificationChannels`.
- **Another user's settings.** `TmNotificationSettings` takes `user: 'me' | number`, `'me'` by
  default. With a user id it reads that user's set through `users/notification-preferences/get`
  and their `notifications.toasts` through `users/preferences/get` (spec 0018 §3.5), and it has no
  test delivery. It saves each change as below, through that user's routes: the pop-up switch
  through `users/preferences/set` at once, or `users/preferences/delete` when it returns to the
  fallback (spec 0025 §9.1), and the grid through
  `users/notification-preferences/save` (`{ id, arguments: { preferences } }`) with a plain
  `TmApi.write`, outside the action dialog's busy overlay. Spec 0032 §4.8's Preferences dialog
  hosts it, behind `core.User × Preferences`.
- **Frozen and offline.** While `TmAttention.writable()` is false (§5.4), every switch and "Send a
  test" is disabled and the values stay visible. In a frozen tenant the hub's notice says why (spec
  0032 §8.1); offline, the controls carry §5.4's "You're offline" tooltip. A `ReadOnly` tenant saves
  the switches (`AllowWhenReadOnly`, spec 0021 §4.3) but refuses a test, so "Send a test" is
  disabled with the tenant-state reason of spec 0029 §7.
- **Pop-up messages.** A card with one `tm-switch`, "Show a pop-up when a notification or an
  assignment arrives". It is bound to `notifications.toasts` through `TmPreferences`, and applies at
  once (spec 0025 §9).
- **The grid.** One card per category, in the metadata's order, titled
  `NotificationCategory_<Category>`. Each card has one row per type (`NotificationType_<Key>`) and
  one column per channel, in registration order (`NotificationChannel_<Key>`; `inbox` reads "In the
  app"). Below `md`, each type's switches stack under its label.
- **A cell** is a `tm-switch` named "{type}, {channel}". It shows the stored deviation, else the
  channel's `defaultEnabled`. A `Mutable = false` type's `inbox` switch is on, disabled and
  described "Always on". A channel-only type shows "–" in the `inbox` column.
- **Saving.** A change applies in its frame. 600 ms after the last change, the page sends the whole
  set to `notification-preferences/save`, omitting rows equal to the defaults. One save is in
  flight at a time; the latest state follows it.
- **Status.** It reads "Saving…", "All changes saved", or "Couldn't save your changes" with Try
  again. On the settings page it stands in the page header, at the end of the title's row.
  `TmNotificationSettings` has a `statusLine` input, true by default, that draws the status on a line
  over the cards instead: the page turns it off, and the user's Preferences dialog keeps it. Switches
  keep the user's values. A `422` (a type gone after a deployment) reloads the set and shows spec
  0024 §11's 400 dialog.
- **Layout.** The cards take the details cards' body padding, 24 × 32 px, once the band is 576 px
  wide. The table's text is 13 px, as field labels are.
- **Test delivery.** One row per channel other than `inbox`. It shows the address the channel
  would use: `me`'s contact email, else its email, as spec 0021 §4.4 resolves it, or "No address"
  when neither exists. Its "Send a test" calls `users/me/test-notification { channel }` (spec 0018
  §3.5). The result shows inline beside the button and is announced politely, and the button is
  busy meanwhile:
  - `Sent` shows "Sent";
  - `NoContactAddress` shows "Add an email address in your profile first." with a link to
    `TmUrls.page('me/profile')`; for a channel other than email, "a contact address";
  - `NotConfigured` shows "{channel} isn't set up for this server.";
  - `Rejected` shows, for email, "Your email address was refused. Check it in your profile, or ask
    your administrator for help." with a link to `TmUrls.page('me/profile')`; for another channel,
    "The {channel} message was refused. Ask your administrator for help."
- **Page context.** Kind `settings`, state `{ category: 'notifications', mode: 'edit', dirty }`
  (spec 0026 §9.3). Its actions are `notifications.settings.set { type, channel, enabled }`, which
  saves like a click, and `notifications.settings.test { channel }`.

### 10.4 Assignments (`/{t}/assignments?tab=to-me|by-me|all`)

```ts
export const tmAssignments = tmEntity('core.Assignment', { lazy: () => parts().then((p) => p.tmAssignmentsPart) });   // eager
export const tmAssignmentsPart = tmEntity('core.Assignment', {                                                        // lazy
  columns: [{ path: 'Resource', select: ['TargetId', 'CaptionJson'], display: () => cells().then((m) => m.ɵTmAssignmentTargetCell) },
            'Comment', 'Assignee', 'AssignedBy', 'AssignedAt', 'State', 'ClosedAt'],
  tabs: [{ key: 'to-me', labelKey: 'Core_Assignment_Tab_ToMe', queryex: "AssigneeId = me() and State = 'Open'" },
         { key: 'by-me', labelKey: 'Core_Assignment_Tab_ByMe', queryex: "AssignedById = me() and AssigneeId != me() and State = 'Open'" },
         { key: 'all', labelKey: 'Core_Assignment_Tab_All' }],
  rowLink: (row) => inject(TmUrls).target(row.get('Resource') as string, row.get('TargetId') as TmDecimal),
  actions: [{ name: 'summary' }, { name: 'seen' }],                       // the tray's calls, which no page offers
});
```

- **Tabs.** "Assigned to me" and "Assigned by me" are the open work behind the tray and the home
  lists. "All" is every row the user may read, in any state: their whole history, or a
  supervisor's team under a grant (§2.2).
- **The target cell** shows the entity's icon, "{entity} {code}" and the detail (§11.3).
- **No writes.** There is no Create, Export, Import or action: writes belong to the module's
  document (§3).

### 10.5 Jobs (`/{t}/jobs?tab=mine`) and the job details page (`/{t}/jobs/{id}`)

```ts
export const tmJobs = tmEntity('core.Job', {                                                                          // eager
  section: 'administration', order: 60, icon: 'loader',
  details: () => cells().then((m) => m.ɵTmJobDetails), lazy: () => parts().then((p) => p.tmJobsPart),
});
export const tmJobsPart = tmEntity('core.Job', {                                                                      // lazy
  columns: [{ path: 'HandlerKey', select: ['LabelKey', 'LabelArgumentsJson'], display: () => cells().then((m) => m.ɵTmJobLabelCell) },
            'Status',
            { path: 'ProgressPercent', select: ['Status', 'ProgressKey', 'ProgressArgumentsJson', 'ErrorCode', 'ErrorArgumentsJson', 'HandlerKey'],
              display: () => cells().then((m) => m.ɵTmJobProgressCell) },
            'RequestedBy', 'CreatedAt', 'CompletedAt'],
  tabs: [{ key: 'all', labelKey: 'Core_Job_Tab_All' },
         { key: 'mine', labelKey: 'Core_Job_Tab_Mine', queryex: 'RequestedById = me()' }],
  volatile: true,                                                         // workers and other users move jobs on
  actions: [{ name: 'cancel', confirm: { titleKey: 'Core_Job_Stop_Title', messageKey: 'Core_Job_Stop_Message' } },
            { name: 'resume', visible: (j) => j.status === 'Held' },
            { name: 'confirm', visible: () => false }],                   // the layout's Confirm (below)
});
```

- **Who sees what.** A member sees their own jobs (spec 0020 §11.2's self-scope). An unrestricted
  `core.Job × Read` sees everyone's.
- **The progress cell** shows the bar and percent while running, the `errorCode` message when
  `Failed` or `Held`, and a Review link to the job's owning record (below) while
  `PendingConfirmation` (spec 0020 §3.8).
- **Bulk actions** are Stop, Retry and Resume (spec 0020 §11.1).
- **Stop.** The UI calls spec 0020's `cancel` action "Stop", its `Cancelled` status "Stopped" and
  its `PendingConfirmation` status "Awaiting confirmation", through Core's `Action_Cancel`,
  `Core_JobStatus_Cancelled` and `Core_JobStatus_PendingConfirmation` resources (spec 0013's label
  keys); the server names stay. `cancel` is destructive (spec 0020 §11.1), so on this page
  and on the job details page Stop always confirms through the dispatcher (spec 0026 §9.5), with
  the declaration's `confirm`: "Stop {n, plural, one {this job} other {# jobs}}?" and "Work
  already saved stays saved.", with Stop as the danger choice.
- **`ɵTmJobDetails`** is view mode only (no `save`). Its main card opens with a progress block of
  fixed geometry, so a status change moves nothing, except that a relative time that gains or loses a
  digit ("9m ago" to "10m ago") may shift its end-aligned row:
  - the status badge;
  - a `tm-progress-bar`: `ProgressPercent` while `Running`, indeterminate while that is null, tone
    `success` for `Succeeded`, `error` for `Failed` and `warning` for `Held` and
    `PendingConfirmation`, and absent while `Pending`, which reads "Waiting to start";
  - the progress message (`TmAttentionText.jobMessage`, §11.1) and "Started {relative}".

  Below it come the label, handler key, attempts, the times, requested by, run as, the schedule as
  a link, the error with `errorTraceId` in a `tm-reference`, and the arguments as collapsed JSON.
  A stopped import's outcome shows on its Import row's page (spec 0019 §12.6, spec 0032 §11).
  `core.job.failed` notifications open here when the job has no owning record (below).
- **A `PendingConfirmation` job** on the details page also reads `PendingConfirmationsJson`'s
  `{ count, items }` (spec 0020 §2.3, §3.8). For the initiator (`RequestedById` is the user) it
  lists the items, each key's message with its `arguments` (§11.1), then "and {n} more" for `count`
  minus the items, and offers Confirm (primary). Confirm writes
  `jobs/confirm { ids: [id], arguments: { keys } }` with the items' distinct keys, then re-reads.
  `Jobs.NotPendingConfirmation` means the list moved, so the page re-reads and shows the message.
  Confirm is disabled with spec 0029 §7's reason on a `ReadOnly` tenant (`confirm` is not
  `AllowWhenReadOnly`). Anyone else sees the badge and the message only.
- **The job page follows its job** through `ɵtmFollowJob`, so Track (§8.1) keeps its promise. Its
  polls and its `job.changed` refreshes are background reads, which never keep a session alive:
  - `job.changed` naming this id (`TmLeader.events`, spec 0025 §7.1) runs a quiet refresh
    (`refresh({ quiet: true })`, spec 0031 §4.1), with at most one read in flight and one queued;
  - while the status is `Pending` or `Running`, a quiet refresh also polls while the document is
    visible. When the event cannot reach this viewer (the job's `RequestedById` is someone else, or
    `hubStatus` is not `connected`), it runs every 5 s and once when the document becomes visible.
    Otherwise it runs every 30 s, so a lost event never strands the page;
  - a terminal, `Held` or `PendingConfirmation` status stops the event refresh and the poll; the
    last two wait for a person, and `resume` or `confirm` re-reads;
  - a status change is announced politely ("Job finished.", "Job failed: {message}", "Job
    stopped.", "Job waiting for confirmation."); a percent change is not, since the progress bar
    exposes it.
- **The owning record.** A handler that declares a result (`TmJobHandlerMetadata.result`,
  `{ entity, via }`, spec 0020 §3.7) owns each job through one row, which one `{segment}/query`
  with the filter `{via} = {id}` and `top: 1` finds. On success, on failure and while
  `PendingConfirmation`, the page links "Open {entity}" to that row's page, such as "Open export",
  which downloads the file. Review links (§6.2, the progress cell), the confirmation notice and the
  failure notice (§10.2) open it the same way; without a result or a row, they open the job's page.

## 11. Rendering server text on the client

Notification texts, job labels and assignment captions travel as keys and arguments. The client
renders them in the reader's language through spec 0024 §7.5's `TmServerText` and re-renders them
on a language or calendar switch, with no request.

### 11.1 `TmAttentionText`

```ts
// @tellma/core/attention-rows
declare function tmIcuArguments(json: string | null | undefined): Record<string, TmJson> | undefined;   // stored arguments as ICU arguments
declare class TmAttentionText {
  notification(type: string, argumentsJson: string | null): Signal<{ title: string; detail: string | null }>;   // below
  job(job: { handlerKey: string; labelKey?: string | null; labelArgumentsJson?: string | null }): Signal<string>;   // §11.2
  jobMessage(key: string | null, argumentsJson: string | null): Signal<string | null>;   // a progressKey or errorCode
  caption(row: TmEntityType<'core.Assignment'>): Signal<{ title: string; detail: string | null; amount: string | null }>;   // §11.3
}
```

- **Keys.** The title is `Notification_<Key>`; a missing title renders the type key. The detail is
  `Notification_<Key>_Detail`, when `TmServerText.has` finds it (spec 0021 §2.4).
- **Formatting.** Both go through `TmServerText.message(key, args)`, with spec 0021 §2.4's
  argument rules.

### 11.2 Job labels

The server stores and sends a job's label key, its arguments and the handler's label key (spec 0020
§2.3), and renders no label. The client renders them.

- **Order,** first match wins:
  1. the job's `labelKey` with its arguments;
  2. the handler's `labelKey` from the metadata's `jobHandlers` (spec 0020 §3.7);
  3. the handler's `labelFallback`;
  4. the handler key.
- **A bare handler key** renders too, as the Schedules page needs (spec 0032 §9).
- **The `entity` argument** becomes `TmEntities.label(name, true)()`, the plural label in the active
  language, before formatting: `Excel.Export.Label` with `{ entity: 'acme.SalesInvoice' }` reads
  "Exporting Sales invoices".

### 11.3 Assignment captions

- **Stored form.** `AssignmentCaption` serialized with `TellmaJson.Options` (spec 0016 §3.1),
  every member optional. The amount is a `decimal`, so it is stored as a string (spec 0016 §3.2).
  A text argument in `detail` that names a record is a `LocalizedText` (spec 0021 §2.4), whose
  `Names` helper copies the record's names: `{ "code": "INV-0023", "amount": "12400.00",
  "currency": "SAR", "detail": { "customer": ["Al Faris Group", "مجموعة الفارس", null] } }`.
- **Title.** `tm.attentionRows.assignment.title`, "{entity} {code}". `{entity}` is the singular label
  (spec 0029 §4.1). `{code}` is the code, else `#{targetId}`. `title` is plain text, which toasts
  and accessible names use. A row renders the code in a `<bdi>` (spec 0024 §7.9): it formats the
  message with a placeholder for `{code}`, splits on it, and renders the plain segments around the
  isolate.
- **Detail.** `Assignment_<Resource>_Detail`, with `.` replaced by `_`, formatted with `detail` as
  its ICU arguments through `TmServerText.message`, which resolves a `LocalizedText` to the active
  `contentSlot`, else slot 1 (spec 0024 §7.5). Without the key, or in a caption without `detail`,
  there is no detail line. So a resource whose text is fixed needs an empty `detail` object.
- **Amount.** `Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'code' })`
  formats the string exactly, for example "SAR 12,400.00".

**Example —** Acme's assign action passes the customer's names as
`Detail: new { customer = LocalizedText.Names(customer) }`. With
`Assignment_acme_SalesInvoice_Detail` reading "{customer}", an English reader sees the stored form
above as the title "Sales invoice INV-0023", the detail "Al Faris Group" and the amount
"SAR 12,400.00". An Arabic reader, whose content slot is 2, sees the detail "مجموعة الفارس".

## 12. Testing

Every suite runs on PR, except the frame probes' timings, which are `@perf` and run nightly beside a
functional half on PR. Each bullet names the suite, its tier and what it pins.

- **Assignments unit (C#)** — unit. §3.1's programmer errors, a batch in `TransactionMode.None`
  included; the set-based `Assign` as one statement; the `assignments` check refusing a
  `Guid`-keyed `[Assignable]` entity; one callback per batch across calls; the recipients' union;
  the caption bound.
- **Assignments fixture (C#)** — the shared SQL fixture of spec 0012 §13.1 (LocalDB on Windows,
  Testcontainers on Linux).
  - Writes: contiguous ids; a hand-off closes `Handed` with `ClosedById`; `IsReturn`; an inactive or
    service-account assignee fails `Assignments.AssigneeInvalid`; closes are idempotent; two
    concurrent first assigns raise 2601 → `Assignments.Concurrent`; deletes by ids, by query and
    with descendants remove the target's rows in every state and return only the parties of open
    rows; the counts per resource of each statement.
  - Reads: the summary's caps, `New` and self-assignment rules, orders and `Related`; `seen`
    returning the `SeenAt` it wrote, and a summary started while a `seen` is uncommitted returning
    the earlier `SeenAt` (RCSI on); the trail extra's cap and `HasMore`, for one target and across
    several, its order across a tied `AssignedAt`, no `CaptionJson`, and `Related` with only its
    rows' users; the self-scope (another user's row is not found); a plan test that every summary
    statement seeks an open-row index.
- **Assignments web (C#)** — integration. Routes and retry classes; `summary` stamps no activity;
  `assignments.changed` reaches exactly the parties (a fake publisher); MCP is read-only and lists
  neither `summary` nor `seen`; Acme's assign of one invoice and of several, with one summary notice
  per recipient and one row per invoice.
- **`TmBanners`, `TmInputIdle`** — unit. Precedence, the pager, dismiss per tab and per version.
  The gate with a fake clock: entry and exit wait; swaps, a hidden page and the user's dismiss
  apply at once; the empty row; `whenIdle` at once while idle, and else after 2 s without input. The
  announcement at queue time and on the user's own paging.
- **`TmAttention`, `TmArrivals`, `TmAttentionText`** — unit. The badge table; overlays and their
  release by `version` and `seenAt`, a copy read before the verb committed but saved after its
  response keeping the overlay. The baseline per tenant entry, from a copy saved before it and one
  saved after it; both arrival rules, the replaced row, the focused-tab
  rule, `notifications.toasts` off with a tenant-state toast still showing, grouping and keys. Title
  and detail keys. Job labels in English and Arabic: the job's own label with its `entity` argument
  as the plural label, an `entity` that names no entity, the fall to the handler's label, then to its
  fallback, then to the handler key. Captions with and without each member, a `LocalizedText` detail
  in each content slot and its fallback to slot 1, the title's isolated code, a language switch.
- **Harnesses.** The bell panel's states (§6.2's job rows; the stop confirmation for an import and
  for any other job, an export included, with "Keep running" stopping nothing; empty, offline,
  `ReadOnly` with every verb, `Frozen` without them, the status line); the tray, an update while it is
  scrolled keeping focus on its row and moving it when that row leaves; the Notifications section
  (its status in the page's header, `Rejected` for email and for another channel, locked,
  channel-only, `ReadOnly` saving with the test disabled, `Frozen`, save statuses, inline test
  results) and the component with another user's id (its routes, each change saved, no test
  delivery); the job details page (a `job.changed` quiet refresh, the poll for a non-requester
  and for a hub that is down, coalesced reads, the announcements, the result link); a
  `PendingConfirmation` job (the bell row's Review, the progress cell's link, the notice's open
  route resolving the Import row, Resume hidden, the warnings with "and {n} more", Confirm for the
  initiator only and disabled on a `ReadOnly` tenant, a stale list re-reading). Also: a
  `core.job.failed` notice of an import opening its Import row and of an export opening the job
  page; a `core.job.held` notice opening the Jobs page's `mine` tab; the job page's 30 s poll while
  the hub is connected.
- **Playwright on Acme** — e2e, at 390, 768, 992 and 1440 px, in `en` and `ar`:
  - Sara assigns invoice 23 to Farah, whose tray turns accent in three tabs while one toast shows
    in her focused tab. Farah returns it ("Returned by Farah Nasser"). Posting completes it, and
    both home lists update.
  - An export shows live progress and stops from the bell; its job page, opened by Track, moves to
    "Succeeded" with no click and links the export. An import stopped from the bell asks first, and
    its Import page shows the stopped outcome. `core.export.ready` downloads from its toast. A bell
    row opened in a new tab is marked read. Mark as read and Clear act on a selection.
  - 5 s offline while typing in a grid editor shows the banner only after typing stops. The update
    banner reloads and keeps a draft.
  - Settings save themselves, and a test email reaches the fake sender.
- **axe.** Both panels, a toast stack, a banner and the Notifications section; light and dark, LTR
  and RTL.

## 13. Definition of done

This spec is done when both halves ship as below and each UI rule has a pinning test.

- **Server.** §2–§4 ship with §12's server suites green and the startup check `assignments`
  registered. The members that the Context list names in other specs exist.
- **Client.** The four entry points stay within §1's budgets, with API goldens.
- **UI rules:**

| Rule | How this design meets it | Pinning test |
|---|---|---|
| Instant warm launch | badges, the job ring, panels' first content and the home lists render from the stored documents; banners need no request | spec 0024's `warm-launch.spec` asserts both badges with every request held; `attention-warm.spec` opens both panels offline |
| Instant feedback | panels open in the click's frame from prefetched chunks; badges clear in the same frame; read, clear and stop apply through overlays; switches apply before saving | `attention-feedback.spec` (the content after click and shortcut on PR, a frame probe nightly); unit: overlays apply synchronously |
| Non-blocking | panel reads abort on close; summaries are background reads; no verb blocks navigation | unit: closing aborts the read; `attention-hang.spec`: a hung `inbox/summary` delays neither opening nor navigating |
| Stable layout | counters placed over their button, growing sideways; hidden controls keep their boxes; the idle gate; the pinned "{n} new"; no push reloads a page, and a job page's quiet refresh keeps its fixed progress block | `attention-layout.spec`: boxes unchanged across 9 → 10, a job ring, and a banner queued while typing in a grid editor; zero layout shift |
| RTL | logical properties, inline-end alignment, mirrored arrows, `<bdi>` codes, the locale's digits | every attention e2e runs in `ar`; harness snapshots in both directions |
| WCAG AA | dialog panels with roving lists, named badges, an assertive level-1 announcement at queue time, toasts that never take focus, switches named "{type}, {channel}" | §12's axe battery; `attention-keyboard.spec`: shortcuts, roving rows, Delete, Escape |

- **Page-context registry.**
  - The list pages and job details publish through their hosts. The Notifications section
    publishes `settings` (§10.3).
  - An open panel registers an overlay context: kind `custom`, route template `panel:bell` or
    `panel:tray`. Its `visible` rows carry id, type or resource, title and state. Its actions are
    `attention.open-item { id }`, `attention.read-all` and `attention.stop-job { id }`
    (destructive, confirmed).
  - The dump section `attention` (spec 0026 §10.1) holds
    `{ open, bell: { count, tone, jobs }, tray: { count, tone }, banners: [{ id, level }] }`.
- **Telemetry** (area `tm.attention`):

| Event | Kind | Properties |
|---|---|---|
| `tm.attention.panel-opened` | event | `panel`; `via`; `badge`: `0`, `1-9`, `10+` |
| `tm.attention.item-opened` | event | `panel`; `kind`: `notification`, `assignment`, `job`; `position`: `1`, `2-3`, `4-10` |
| `tm.attention.verb` | event | `verb`: `seen`, `read`, `read-all`, `clear`, `clear-read`, `stop-job`; `outcome`: `ok`, `failed` |
| `tm.attention.toast` | event | `kind`: `notification`, `assignment`, `grouped`, `tenant-state`; `outcome`: `timeout`, `dismiss`, `action`, `replaced` |
| `tm.attention.banner` | timing, queued to shown | `id`; `level` |
| `tm.attention.settings-saved` | event | `changes`: `1`, `2-5`, `6+`; `outcome` |

- **Acme.** Spec 0018 §1.4 lists Acme's assignment additions. Its client adds nothing.

## Decisions record

1. **A hand-off log, at most one open row per target** — "by me", "returned" and the trail are plain
   reads — (§2.1). Alternatives: a mutable row with temporal history; a second history table.
2. **`IAssignments` composes fixed text on the internal channel, like `INotifier`** — no extra round
   trip — (§3.1). Alternative: an `Enlist` stack that every document service writes.
3. **`[Assignable]` is a capability whose delete effect deletes the target's rows; nothing else
   deletes them** — no module forgets the cleanup, and the trail and "by me" history span fiscal
   years — (§2.1, §3.4). Alternatives: each module withdraws on delete; a retention window.
4. **Four states; "returned" is derived at insert** — a module passes only who and why — (§2.3,
   §3.2). Alternatives: a flag and a reason column; a return flag every module computes.
5. **Captions are language-neutral data rendered at read time** — each reader's language — (§11.3).
   Alternative: a title stored in the assigner's language.
6. **The summary carries both home lists and their users** — tray and home render warm — (§4.3).
   Alternative: two `assignments/query` calls on the home page.
7. **`assignments.changed` reaches assignees and assigners** — "Assigned by me" moves when others
   act — (§4.5). Alternative: assignees only.
8. **A panel overlays its badge, marks seen and refreshes the document itself** — the badge clears
   in the click's frame — (§5.3). Alternative: wait for the leader's refresh.
9. **Arrival toasts come from document changes, in the visible, focused tab** — once, where the
   user looks — (§8.2). Alternatives: the leader decides; hub events, which repeat on a steal.
10. **An outcome toasts only as a failure, in-tab progress, a system-made change or a result
    nothing shows at once; other successes are announced** — a quiet UI that screen-reader users
    still hear — (§8.1). Alternative: toast every outcome without an inline home.
11. **Only height changes wait for the idle gate; the host announces at queue time** — nothing moves
    under input, nobody waits to hear a banner — (§9.3, §9.4). Alternative: gate swaps too.
12. **The pages are declarations, and no push refreshes them, except a job's page, which follows its
    job quietly** — stable layout, no page code, and Track shows the outcome — (§10.1, §10.5).
    Alternatives: `search` hatch bodies; refreshing named rows in place.
13. **A notification opens through `/{t}/notifications/{id}/open`, which marks it read** — rows and
    bell items are real links, and a new tab marks read too — (§6.2, §10.2). Alternatives: mark
    read in the click, which a new tab skips; read on visiting the target.
14. **Overlays lift on a server position read from the committed data** — the inbox version and
    `SeenAt` come from the summary's first statement, so no interleaving of reads and saves brings
    a stale badge back — (§4.2, §5.2, §5.3). Alternative: the copy's `savedAt`, which a summary
    started before the verb committed can pass.
15. **One "Stop" for every job, always confirmed** — a stop cannot be undone, and the confirmation
    says what stays saved; one rule holds for every kind of job and every origin — (§6.2, §10.5).
    Alternatives: "Cancel"; asking only where work commits in steps; no stop in the bell for imports.
16. **Text arguments carry the three content slots** — a bilingual tenant reads names in its own
    language, as the numbered name slots do — (§11.3). Alternative: three argument objects, which
    repeat every amount and date.
17. **A job pending confirmation opens its owning record; its job page confirms too** — the user
    reads the warnings in the record's terms, an import's by sheet and row, and a handler with no
    result still has a page to confirm on — (§6.2, §10.5). Alternative: confirm in the bell.

## Review flags

1. **A deactivated assignee keeps their open rows** (§2.3). Alternative: withdraw them on
   deactivation. Flips if orphaned work goes unnoticed.
2. **The trail shows comments to whoever reads the document** (§4.4). Alternative: only the
   parties. Flips on a privacy concern about hand-off notes.
3. **No platform assignment email** (§3.6). Alternative: a platform channel-only type with flat
   text. Flips if most distributions need email on assignment.
4. **Toasts show only in the visible, focused tab** (§8.2), so a second-monitor watcher typing
   elsewhere gets none. Alternative: the last focused visible tab. Flips on user feedback.
5. **Toast text is plain** (§8.1, §11.3): a code inside a toast title is not isolated, so in an
   Arabic toast a code that begins or ends with punctuation ("(23)", "INV-23/") can show it on the
   wrong side. Alternative: toast titles rendered in segments, through spec 0023's toast host.
   Flips on a report of a misordered code.
6. **The idle gate has no maximum hold** (§9.3); screen readers hear the banner at once.
   Alternative: a 10 s cap. Flips if sighted users miss "Connection lost" during long typing.
7. **Notification settings save themselves** (§10.3). Alternative: an explicit Save. Flips on a
   preference for one confirmation.
8. **List pages refresh only by their Refresh button** (§10.1), so a finished job leaves the Jobs
   page stale. Alternative: refresh named rows on `job.changed`. Flips if administrators watch for
   it.
9. **Arrivals compare `createdAt` and `assignedAt`, which follow statement order, not commit
   order** (§8.2): a row stamped before, but committed after, the previous copy's newest never
   toasts, though it shows in the badge and the panel. Alternative: arrivals as rows absent from
   the previous copy whose time follows its `savedAt` minus a skew. Flips on a report of a missed
   toast.
