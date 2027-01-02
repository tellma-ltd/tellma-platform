# Spec: Activity: comments, assignments and changes

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

Three things are worth knowing about a record besides its data: what people said about it, who had it on their desk, and
who changed what. They belong together. "The price is wrong", "assigned to Omar" and "Net: 1,000.00 to 1,200.00" are
three lines of one story, and a reader wants them in the order in which they happened.

So the page of a record has one panel, **Activity**, with one list. It holds the comments, the assignments and the
changes of the record, the newest first, and a box to write a comment in. A comment can mention a colleague, who gets a
notice. The note of an assignment is a comment too.

Other specs that carry parts of this design:

- spec 0028 — the assignments: their table, the acts that write them, the tray and the Assignments page.
- spec 0037 Part B — filtered indexes and checks declared on an entity.
- spec 0037 §C.4 — the names of entities, which never change.
- spec 0037 Part G — server-owned values on enlisted writes (§1 explains both terms).
- spec 0037 Part R — who sees an assignment and its note outside this panel; the test of the rights of another person;
  the list of colleagues; notices about any record, and about an entry that is on the screen.
- spec 0037 Part V — the registers that list the live event of §8, the notification category of §6 and the history event
  of §5.2.
- spec 0037 Part W — how an Arabic sentence follows the gender of a person.
- spec 0039 §6 to §8 — the changes: what is kept, how an event is described and worded.
- spec 0041 — documents, which have all three kinds of entries, and prints.
- spec 0042 — the page of a document, where the panel is the last card of the aside.

## Goals / Non-goals

**Goals**

- One panel, one request and one live event for everything that happened to a record (§4, §8, §9).
- Comments on any record whose type opts in, with no table or code per type (§2, §3).
- Mentions that notify a colleague who may open the record (§6), also in the note of an assignment (§7).
- Edit and delete of one's own comments, with every earlier text kept (§3, §5).
- The same operations for assistants (§5.3).

**Non-goals.** Threads, reactions, formatted text, links, read receipts, and a page that lists activity across records.
A comment holds text alone, without files: a paper belongs to the files of its document (spec 0041 §8.1).

## 1. Placement and vocabulary

Everything is in core, because a record of any module can have activity.

| Place | Content |
|---|---|
| `Tellma.Core.Abstractions.Activities` | `ICommentable`, the entities, the request and result records, `CommentCodes` |
| `Tellma.Core.Activities` | `CommentService`, `ActivityReader`, `CommentsWriter`, `MentionText`, the realizer and its components, the startup check; `CoreFeature` registers them |
| `@tellma/core/activity` (lazy, 14 KB) | `tm-activity-panel`, `tm-comment-box`, `injectTmActivity()`, `encodeMentions()`, `decodeMentions()`, harness, strings |

- **Record** — the row that the activity belongs to, named by its entity name and id, such as `acme.SalesInvoice` 23.
- **Entry** — one item of the list. Its kind is comment, assignment or change.
- **Name of an entry** — kind and id: `comment/1001`, `assignment/5012`, `change/88120`. Requests and addresses use it.
- **Assignment** — sending a record to a colleague. Each one is a row of `core.Assignments` (spec 0028 §2).
- **Note** — the text that a user writes in an assignment (spec 0028 §3). It is a comment (§7).
- **Change** — an event of the history: a save, a closing, a print, or an event that a module names (spec 0039 §6).
- **Tray** — a user's list of the records that wait for them (spec 0028 §7).
- **Token** — `@[43]` in the text of a comment. It stands for the user with id 43 (§6).
- **Extra** — a part of a `get` that the caller asks for by name. It comes in the same answer as the record,
  so it needs no request of its own (spec 0015 §5.3).
- **Securable** — a right that a role can grant (spec 0014 §4.1).
- **Server-owned** — written by the server alone; a value that a client sends is ignored (spec 0012 §2.4).
- **Enlisted write** — a write that runs through the pipeline of its own stack, inside the transaction of other
  work (spec 0015 §13.3).

Contract blocks are TypeScript and C# sketches: names and shapes are normative; imports, documentation
comments, bodies and cancellation tokens are omitted.

## 2. What a distribution writes

A type gets each kind of entry from a declaration that it has anyway. The page needs one line.

| Kind of entry | The type has it when |
|---|---|
| comments | its entity implements `ICommentable`, an empty interface |
| assignments | its entity implements `IAssignable`, which includes `ICommentable` (§7) |
| changes | it has a tracked field, or a named event (spec 0039 §6.1, §6.4) |

**A document type** writes nothing: its base class brings all three, and its page shows the panel.

**Any other entity** declares what it needs, and its layout gets the panel in the aside (spec 0031 §6.7):

```csharp
public class Contract : TopLevelEntity, ICommentable
{
    [Tracked] public DateOnly? EndsOn { get; set; }
}
```

```html
<!-- last in the template of acme-contract-details, which imports TmDetailsKit and TmActivityPanel -->
<tm-details-aside adjustable><tm-activity-panel /></tm-details-aside>
```

- **`adjustable`** lets the user change the width of the aside and hide it (spec 0037 §P.6). Every page with this panel
  states it.
- **With one or two kinds** the panel works the same. A type without comments has no box to write in, and a type with
  one kind has no filter (§9.1).
- **The client metadata** of an entity lists its kinds: `activity: ['Comment', 'Change']`.
- **Outside a details layout** the page names the record through the inputs of §9.

**What the platform adds.** The realizer is platform code that runs when the server starts. It adds to each stack with a
kind of entry:

- the extra `activity`, which brings the newest entries with the record (§4);
- on an `ICommentable` stack, a delete effect, which deletes the comments with their record (§5.2);
- `ActivityTarget<T>`, which answers whether the caller may read the record (§5.1).

**The startup check `activity`** requires:

- `Query`, `Details` and an `int` or `long` key on every stack with a kind of entry;
- on `core.Comment` exactly the six actions of §5.1, and the one securable of §5.2;
- options within bounds (§10).

## 3. Data

Each kind has a table of its own, and this design adds only those of the comments. An entry names its record by entity
name and id, so a new type needs no table and no foreign key. In the picture a solid line is a foreign key, and a
dotted line is a link without one.

```mermaid
flowchart LR
    M["core.CommentMentions<br/>one mention"] -->|CommentId| C["core.Comments<br/>one comment"]
    A["core.Assignments<br/>one assignment"] -->|"CommentId:<br/>its note"| C
    C -.->|"Resource,<br/>RecordId"| R["the record"]
    A -.->|"Resource,<br/>TargetId"| R
    E["core.RecordEvents<br/>one change"] -.->|"Resource,<br/>RecordId"| R
    C -.->|"earlier texts"| H["core.CommentsHistory"]
```

| Table | Owner | Index that the list reads |
|---|---|---|
| `core.Comments`, `core.CommentMentions` | this spec | `IX_Comments_Resource_RecordId_CreatedAt_Id` |
| `core.Assignments` | spec 0028 §2.1 | `IX_Assignments_Target` |
| `core.RecordEvents`, `core.RecordChanges` | spec 0039 §7.1 | `IX_RecordEvents_Resource_RecordId_At_Id` |

**The comment** is the root entity `core.Comment` in the table `core.Comments`: a `TopLevelEntity<long>`,
`[Temporal]` and `[Stack(Operations = Enlist)]`, with the route segment `activity`.

- **No standard operations.** The stack has only `Enlist`. So no page, report or query lists comments.
- **No path leads to a text.** An assignment names its note, but no query can read the text through it. Whoever shows
  the note of an assignment tests first whether the reader may read the record (spec 0037 §R.2).
- **No earlier version on a page.** The class does not declare `[ShowAsOf]` (spec 0039 §9). An earlier text is opened
  only as §5.2 says.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Resource` | `varchar(128)` | no | write-once; the entity name, which never changes (spec 0037 §C.4) |
| `RecordId` | `bigint` | no | write-once; no foreign key |
| `Body` | `nvarchar(4000)` | yes | plain text with the tokens of §6.1; null exactly when `DeletedAt` is filled (`CK_Comments_Body`) |
| `Source` | `varchar(16)` | no | server-owned; how the present text was written: a value of spec 0039 §7.2 |
| `EditedAt` | `datetimeoffset(3)` | yes | server-owned; the last edit |
| `DeletedAt` | `datetimeoffset(3)` | yes | server-owned; the deletion |

`CreatedById` is the author. `IX_Comments_Resource_RecordId_CreatedAt_Id`, including `DeletedAt`, serves pages
and counts.

**The mention** is the child entity `core.CommentMention` in the table `core.CommentMentions`: a
`ChildEntity<long>`.

| Column | Type | Null | Rules |
|---|---|---|---|
| `CommentId` | `bigint` | no | → `core.Comments` |
| `UserId` | `int` | no | → `core.Users`; unique with `CommentId` |
| `CanOpen` | `bit` | no | server-owned; whether the person could open the record when the mention was written (§6.2) |

**Earlier texts.** The history table `core.CommentsHistory` keeps every text that an edit or a deletion replaced, for as
long as the company exists, also after the record is deleted. §5.2 says who may open them.

## 4. Reading

The server pages all kinds as one list. The newest entries come with the record itself, so the panel needs no request of
its own when a page opens.

```csharp
public enum ActivityKind { Change = 1, Comment = 2, Assignment = 3 }

public sealed record ActivityPage(long RecordId, IReadOnlyList<ActivityEntry> Entries,   // newest first
    int Comments, bool HasMore, RelatedEntities Related);                                // the users that they name
public sealed record ActivityEntry(ActivityKind Kind, long Id, DateTimeOffset At,
    CommentRow? Comment,                          // of a comment, and of an assignment with a note
    AssignmentRow? Assignment, RecordHistoryEvent? Change);                              // the last: spec 0039 §8.1
public sealed record CommentRow(long Id, int AuthorId, string? Body, string Source, DateTimeOffset CreatedAt,
    DateTimeOffset ModifiedAt, DateTimeOffset? EditedAt, DateTimeOffset? DeletedAt,
    IReadOnlyList<int> NotNotified);              // §6.2; filled for the author alone
public sealed record AssignmentRow(int? AssignedById, int AssigneeId, bool IsReturn, AssignmentState State,
    DateTimeOffset? ClosedAt, int? ClosedById);   // spec 0028 §2.1
```

**One list, nothing twice**

- **An assignment with a note is one entry,** of the kind assignment. The comment that holds the note is no entry of its
  own.
- **An assignment that ends** gives no entry of its own. Its entry shows the state and when it ended.
- **Order.** By time, then by the number of the kind, then by id. The time is `CreatedAt` of a comment, `AssignedAt` of
  an assignment and `At` of an event.
- **Deleted comments** stay in the list, without text. `Comments` leaves them out: it counts the comments of the record
  that have a text, notes included, whatever the filter.

**The filter** has four choices. The client sends the kinds that it wants, and none means all:

| Filter | `kinds` | Entries |
|---|---|---|
| All | none | every entry |
| Comments | `["Comment"]` | the comments, and the assignments with a note |
| Assignments | `["Assignment"]` | all assignments, with or without a note |
| Changes | `["Change"]` | the changes |

So an assignment with a note is found under Comments and under Assignments. It is still one entry.

**Paging.** `HasMore` is true when entries older than the last one of the answer exist. Two arguments name an entry,
such as `comment/1001`. The server reads the time of that entry itself:

| Argument | Entries | Used by |
|---|---|---|
| none | the newest `PageSize` | a panel that starts without the extra; a change of the filter |
| `before` | the `PageSize` entries before that one | "Show earlier" |
| `from` | that entry and all newer ones, at most the newest 200 | the live refresh (§8); an address that names an entry (§9.1) |

**Example —** A sales invoice has 33 comments. Four of them are notes of assignments, and two others are deleted. It has
12 assignments and 25 changes. So it has (33 − 4) + 12 + 25 = 66 entries, and `Comments` is 33 − 2 = 31.

| Request | Entries, counted from the newest | `HasMore` |
|---|---|---|
| the record with its extra | 1 to 20 | true, 46 are older |
| `list`, `before` the 20th | 21 to 66 | false |
| `list`, `kinds: ["Comment"]` | the 29 comments and the 4 assignments with a note | false |
| `list`, `from` the 20th, after somebody added a comment | 1 to 21 | true, 46 are older |

**The extra `activity`** is an `IReadOnlyList<ActivityPage>`: one page per visible record of a `get` or a save, in
request order. Each has the newest `FirstPageSize` entries of all kinds.

**How it is read.** Each kind gives at most one entry more than the page holds, from its own index. So the cost does not
grow with the length of the history:

```sql
-- @take: the size of the page + 1; @at, @kind, @id: the entry of `before`, null without it
-- @comments, @assignments, @changes: 1 for each kind that the filter admits
INSERT INTO @page ([At], [Kind], [Id])
SELECT TOP (@take) [At], [Kind], [Id] FROM (
    SELECT * FROM (SELECT TOP (@take) [CreatedAt] AS [At], 2 AS [Kind], [Id] FROM [core].[Comments] AS [c]
        WHERE [Resource] = @resource AND [RecordId] = @recordId AND @comments = 1
          AND (@at IS NULL OR [CreatedAt] < @at OR ([CreatedAt] = @at AND (@kind > 2 OR (@kind = 2 AND [Id] < @id))))
          AND NOT EXISTS (SELECT 1 FROM [core].[Assignments] AS [a] WHERE [a].[CommentId] = [c].[Id])
        ORDER BY [CreatedAt] DESC, [Id] DESC) AS [comments]
    UNION ALL
    SELECT * FROM (SELECT TOP (@take) [AssignedAt] AS [At], 3 AS [Kind], [Id] FROM [core].[Assignments]
        WHERE [Resource] = @resource AND [TargetId] = @recordId
          AND (@assignments = 1 OR (@comments = 1 AND [CommentId] IS NOT NULL)) AND …   -- as above, for kind 3
        ORDER BY [AssignedAt] DESC, [Id] DESC) AS [assignments]
    UNION ALL
    SELECT * FROM (SELECT TOP (@take) [At], 1 AS [Kind], [Id] FROM [core].[RecordEvents]
        WHERE [Resource] = @resource AND [RecordId] = @recordId AND @changes = 1 AND …  -- as above, for kind 1
        ORDER BY [At] DESC, [Id] DESC) AS [changes]
) AS [all] ORDER BY [At] DESC, [Kind] DESC, [Id] DESC;
```

Keyed reads then bring the texts, mentions, assignments, events, changes and users of this page alone.

- **Changes of an event.** An entry brings the first 4 rows of `core.RecordChanges` of its event, and their number
  (`Total`). When there are more, `After` is set (spec 0039 §8.1), and `changes` reads the rest (§5.1).
- **No round trip for the extra:** all of it is in the batch that reads the record.
- **Time at p95.** The extra takes at most 5 ms with 60 entries and 10 ms with 5,000. `list` answers within 30 ms, and
  200 entries within 50 ms.

## 5. Writing

### 5.1 Operations

Six actions serve the panel, and five of them also assistants. `CommentService : EntityService<Comment, long>,
IEnlists<Comment>` holds them as `[ApiAction]` methods, all `MemberOnly`. Their addresses begin with `activity/`.

| Operation | Body | Who | What it does | Round trips |
|---|---|---|---|---|
| `list` | `{ resource, recordId, kinds?, before?, from? }` | reader of the record | returns an `ActivityPage` (§4) | 1 |
| `changes` | `{ resource, recordId, id, after? }` | reader of the record | returns the event with its next 500 changes (spec 0039 §8.1) | 1 |
| `add` | `{ resource, recordId, body }` | reader of the record | inserts the comment | 2 |
| `edit` | `{ id, body, modifiedAt }` | its author, who must be able to read the record | replaces the text, fills `EditedAt` | 3 |
| `remove` | `{ id }` | its author, who must be able to read the record | clears `Body` and the mentions, fills `DeletedAt` | 3 |
| `original` | `{ id, reason }` | reader of the record with the right `OpenOriginal` | returns the earlier texts, and records that it did | 3 |

The picture shows the life of a comment. A deleted one stays listed, with its author and time but no text.

```mermaid
stateDiagram-v2
    direction LR
    state "Written" as W
    state "Edited" as E
    state "Deleted" as D
    [*] --> W: add, or a note
    W --> E: edit, once or more
    W --> D: remove
    E --> D: remove
```

- **Access of the reads.** The guarded batch that reads the rows (spec 0012 §5.3) also reads the
  record's id, under the caller's `Read` decision.
- **Access of the writes.** They ask `Loader.Visible<T>` in the round of their checks. `edit`, `remove` and `original`
  first read the comment, which names its record, with the assignment that names the comment, if any (§7).
- **In all six** a hidden record is a 404, and a caller without the right loads nothing.
- **Body.** Line ends become `\n`, then the text is trimmed. HTML in it is shown as typed.
- **Answer of `add` and `edit`:** the `ActivityEntry` as it now stands.
- **No effect.** An edit to the text that the comment already has succeeds and writes nothing, also with an old
  `modifiedAt`. So does a second `remove`.
- **Retries.** `list` and `changes` declare `Mutation = false` and `Idempotent = true`. `remove` is `Idempotent`
  too. `add`, `edit` and `original` are never retried.
- **Time at p95.** `add` answers within 60 ms, `edit` and `remove` within 80 ms. 20 new mentions add 30 ms to `add` and
  `edit`.

### 5.2 Who may do what

A question may come up at any time, from anybody who sees the record. So the rules follow the right to read
the record, and never its state.

- **Whoever may read the record** reads all its activity, and writes comments on it.
- **Whoever may not read the record** reads no comment, no note and no change of it. There is no exception, neither for
  the person to whom the record is assigned nor for one who may read all assignments. The two parties of an assignment
  always see that it exists. Spec 0037 §R.2 lists what they see of it.
- **Only the author** edits or removes a comment; an administrator cannot do it for another user. Nobody
  edits or removes a note that the system wrote.
- **An author without the right to read the record** cannot edit or remove their comments on it.
- **At any time and in every state.** A closed or canceled document, one dated in a closed month and an
  inactive record all take comments, edits and deletions.
- **The record is untouched** by a comment, an edit or a deletion. It gets no new version or stamp and no history event,
  and nobody is asked for a reason.
- **A read-only or frozen tenant** still answers `list` and `changes`, and refuses the rest (spec 0011 §3.3).

**The original text** of an edited or deleted comment is not lost, but not everybody may open it:

- **The right** is `OpenOriginal` on `core.Comment`. No other right includes it, so a role has it only when it names it.
  The Administrator role has it, as it has every right (spec 0014 §3.5). The user must also be able to read the record.
- **A reason is required,** of 1 to 500 characters.
- **The answer** holds every earlier text of this comment, the first one first, with the time at which each was written.
- **It is recorded.** The same batch writes the event `open-original` into the history of the record, with the reason.
  Its one row change, `Comments[1002]`, names the comment by its author and time. So every reader of the record sees who
  opened which text, and why. The event is listed also on a type that has no other changes.

**A record that is deleted** takes its comments with it, in the same batch:

- The assignments of the record are deleted first (spec 0028 §3.4), because they point to comments. The realizer
  registers the two effects in this order.
- `CommentsDeleteEffect<T>` calls `CommentsWriter`, an internal composer like `IAssignments` (spec 0015 §13.3).
- `CommentsWriter` deletes the comments and mentions, and withdraws their notices.
- The texts stay in the history table, and no operation reads them.
- Its changes remain. `list` still gives them, to the readers that spec 0039 §8.2 names.

### 5.3 Assistants

An assistant uses the same operations, under the same rules, limits and errors. It reads with
`tellma_get { entity, ids: [23], include: ["activity"] }`, and reads on or writes with
`tellma_action { entity: "core.Comment", action, input }`.

- **The user confirms every write**, because colleagues read a comment as the user's own words. The
  confirmation shows the call's input, which holds the text of `add` and `edit`. So the three writes are `Destructive`.
- **The text is marked.** `Source` is `Agent`, and the entry says "by assistant" (§9.2).
- **The descriptions of `add` and `edit`** tell the assistant how to write a mention and a literal `@[43]` (§6.1), that
  a mention sends a notice, and to name the mentioned people to the user. It finds the id of a person with
  `users/lookup`.
- **The description of `remove`** tells it to quote the comment first, because the confirmation shows only the id.
- **`original` is not offered** to assistants, because opening an earlier text is a decision of a person.

### 5.4 Errors

A refused write changes nothing, and the panel keeps the text that the user typed (§9.3).

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `bad-request` | 400 | `list` with an unknown kind, or with both `before` and `from` | the platform's |
| `forbidden` | 403 | `original` without the right | the platform's |
| `not-found` | 404 | the record, entry or comment is missing or hidden, or the resource has no activity; the answer does not say which | the platform's |
| `concurrency-conflict` | 409 | `edit` to another text, with a `modifiedAt` that is not the row's | the platform's |
| `Required` at `body` or `reason` | 422 | the text is empty after trimming | the platform's |
| `MaxLength` at `body` or `reason` | 422 | above 4,000 characters in the stored form of §6.1; a reason above 500 | the platform's |
| `Comments.NotAuthor` | 422 | `edit` or `remove` of another user's comment, which the panel never offers | none |
| `Comments.Removed` | 422 | `edit` of a deleted comment | none |
| `Comments.MentionInvalid` at `body` | 422 | a new mention names no active individual | `userId` |
| `Comments.TooManyMentions` at `body` | 422 | more people than `MaxMentions` | `max`, `actual` |
| `Comments.MentionsInBulk` at `note` | 422 | a mention in a note for several records (§7) | none |
| `Comments.Full` | 422 | `add` on a record that holds `MaxCommentsPerRecord` rows | `max` |

The texts of the codes of this spec:

| Code | English text |
|---|---|
| `Comments.NotAuthor` | "You can change only your own comments." |
| `Comments.Removed` | "This comment was deleted." |
| `Comments.MentionInvalid` | "A person mentioned here is not an active user." |
| `Comments.TooManyMentions` | "Mention at most {max} people in one comment." |
| `Comments.MentionsInBulk` | "To mention somebody, assign one record at a time." |
| `Comments.Full` | "This record has {max} comments and takes no more." |

## 6. Mentions

A mention names a colleague in a comment and sends them a notice. It is also the way to point a colleague to a closed
document, because only an editable one can be assigned (spec 0041 §5.2).

### 6.1 How a mention is stored

A mention is the token `@[<user id>]` in the body. "@[43] please check" reads "@Omar Haddad please check", under the
person's current name.

**Somebody may also type `@[43]` as plain text.** So that this text tells nobody, it is stored with a backslash before
it: `\@[43]`. And because a user may also type backslashes, one rule covers all cases:

**Backslashes count only when they stand directly before `@[digits]`.** Take their number, *n*:

| *n* | Shown as |
|---|---|
| even | *n* / 2 backslashes, then a mention |
| odd | (*n* − 1) / 2 backslashes, then the plain text `@[digits]` |

Writing is the reverse. For *k* backslashes in the box, the client stores 2*k* before a chosen person, and 2*k* + 1
before plain text of this form. All other text is stored as it is:

| In the box | Stored | Notifies |
|---|---|---|
| Omar Haddad, chosen from the list | `@[43]` | Omar |
| `@[43]`, typed or pasted | `\@[43]` | nobody |
| `\` and then Omar, chosen | `\\@[43]` | Omar |
| `\@[43]`, typed | `\\\@[43]` | nobody |
| `\\` and then Omar, chosen | `\\\\@[43]` | Omar |
| `\`, a space, and then Omar, chosen | `\ @[43]` | Omar |
| `C:\temp`, `\\server\share`, `@[Omar]`, `@43` | the same | nobody |

- **Two functions** on each side do all of it: `MentionText` on the server, `encodeMentions` and `decodeMentions` in the
  client. Both are tested with the same file of cases.
- **Digits** are the ASCII digits 0 to 9, without a sign.
- **Users never see** a token or an added backslash. A program that calls the API, and an assistant, send the stored
  form.
- **Copying.** A mention copied out of a comment is pasted as the plain text "@Omar Haddad", and tells nobody.
- **Texts that are loaded** from another system are encoded as plain text. So an old text can tell nobody.

### 6.2 Who is notified

- **Who can be mentioned:** active individuals, so no service user. A mention already in the comment stays
  valid after the person is deactivated.
- **Whom the box offers:** first the people who already stand in the list of this record, then those that
  `users/lookup` finds (spec 0037 §R.5). It knows every active colleague.
- **Who gets a notice:** the people whom the write newly mentions, except the author. When Farah adds Sara to a
  comment that names Omar, only Sara gets one.
- **Somebody who cannot open the record gets none.** The server tests this very record with the rights of that person,
  filters included (spec 0037 §R.4). The comment is written all the same. `CanOpen` of the mention keeps the answer, and
  the author reads it under the comment.
- **Withdrawal.** Deleting the comment, or editing the mention out, withdraws the notice.
- **Cost.** The rights of the newly mentioned people are read in the round of the other checks. A filter in them is
  tested on the record in the batch that writes. So mentions add no round trip.

**Example —** Farah mentions two colleagues on a sales invoice of Noor Stores. Omar may read every sales invoice, and
his notice names this one. A salesperson may read only the invoices of her own customers, and Noor Stores is not one of
them. She gets no notice, and Farah reads that under her comment.

| Notification type `core.comment.mentioned` | Value |
|---|---|
| Category | `comments`, a category of this spec, labelled "Comments" («التعليقات») |
| `Mutable`, `Toast` | true |
| `Severity` | `Info` |
| Target | `AnyTarget`: the record, with the argument `entry`, such as `comment/1001` (spec 0037 §R.6). The inbox row, the toast and the email link open the record with this entry in view (§9.1) |
| `DedupKey` | `core.Comment:<comment id>` |
| Text (arguments `actorName`, `actorGender`, `title`) | "{actorName} mentioned you in a comment on {title}." |

- **`title`** is the record's display name.
- **The comment's text** is never in the notice, because an email leaves the company.

**In Arabic** the verb of the notice follows the author of the comment. The platform fills `actorGender` (spec 0037
Part W):

| Author | Notice |
|---|---|
| a man | «{actorName} ذكرك في تعليق على {title}.» |
| a woman | «{actorName} ذكرتك في تعليق على {title}.» |
| gender not filled in | «ورد ذكرك في تعليق من {actorName} على {title}.» |

## 7. Notes written when assigning a record

"Please check the center on line 3" is a comment on the invoice, also when Farah writes it while assigning the invoice
to Sara. So its text stands in `core.Comments` alone, and the assignment names the comment.

**What can be assigned can be commented.** One interface says so, on the root entity of the stack:

```csharp
public interface IAssignable : ICommentable;                  // Tellma.Core.Abstractions.Assignments
```

**Writing it.** An action that assigns a record takes the note (spec 0028 §3.5); for a document it is `assign` (spec
0041 §5.2). When the note is not empty, the assign statement first writes one comment per record, then the
assignments that name them, in one batch (spec 0037 §R.1):

| Column | Value |
|---|---|
| `core.Comments.CreatedById` | the assigner; the system user for an automatic assignment |
| `core.Comments.Body` | the note |
| `core.Comments.Source` | that of the action (spec 0039 §7.2); `System` for an automatic assignment |
| `core.Assignments.CommentId` | the id of that comment; empty without a note |

`CommentId` is a `bigint` with a foreign key to `core.Comments`. `UX_Assignments_CommentId` makes it unique where it is
filled, so a comment is the note of one assignment at most. The same index finds the assignment of a comment.

**Mentions in a note** work as in every comment, with three differences:

- **The assignee is not told twice.** The assignment already stands in their tray. So no notice goes to them, also when
  the note mentions them.
- **With several records** the box offers no people, and the server refuses a mention with `Comments.MentionsInBulk`.
  One note on 100 invoices would otherwise send Sara 100 notices.
- **An automatic assignment** writes its note as plain text (§6.1), so it holds no mentions.

A mentioned person who cannot open the record gets no notice, and does not stop the assignment. An assignee who cannot
open it does stop it (spec 0037 §R.3).

**Rules of a note**

- **Edit and delete** follow §5, and change the comment alone. The batch also publishes `assignments.changed` to the
  assigner and the assignee (spec 0037 §R.1), so their lists read the text again.
- **Other places** that show the note, such as the tray and the Assignments page, show its present text to those who may
  read the record, and nothing of it to anybody else (spec 0037 §R.2).
- **Its length** is that of every comment, up to 4,000 characters.
- **An email** that a module sends about the assignment says at most that there is a note.
- **`MaxCommentsPerRecord`** never stops a note.

## 8. Live refresh, and notices on screen

Two people who have the same invoice open see each other's entries without a reload. The server only says which
records have a change. Each page then reads the entries itself, under the rights of its own user.

In the picture Omar has the invoice open while Farah mentions him.

```mermaid
sequenceDiagram
    participant F as Farah's page
    participant S as Server
    participant O as Omar's page
    F->>S: add, "@[43] please check"
    S->>S: round trip 1: check record, mention, his rights
    S->>S: round trip 2: save comment, mention, notice
    S-->>F: the entry
    S-->>O: the notice, which the page<br/>neither shows nor counts yet
    S-->>O: activity.changed for the invoice
    O->>O: random wait, up to 1 s
    O->>S: list, from the oldest entry shown
    S-->>O: that entry and all newer ones
    O->>O: the comment is in view:<br/>no toast, and nothing to count
    O->>S: inbox/read
```

**The event.** After its commit a batch that wrote comments, assignments or history events publishes the client event
`activity.changed` (spec 0021 §6.3) to every connected user of the tenant.

- **One event per resource**, with the payload `{ resource, recordIds }`. It names up to 50 ids. Above that
  `recordIds` is null, which stands for any record of the resource.
- **It stays small.** The payload is below the limit of 4,096 bytes, and an assignment of 100 records is one event.
- **Deleting a record** publishes no event. An open page learns of it for the whole record, at its next read or
  write (spec 0031 §3.5, §9.2), and the panel does not tell it sooner.

**The page:**

- **A page open on a record of the event** calls `list` with the present filter and `from` = the oldest entry it shows,
  if any. It first waits a random time of up to 1 s, which spreads the load. The record itself is not read again.
- **More than 200 entries.** The page then keeps the newest 200, and "Show earlier" stands below them again. A
  reader who has scrolled away keeps the entries they see until they return to the newest one.
- **After a save or an action of its own** the page takes the newest entries from the answer, which carries the extra.
- **After a lost connection** the page reads once when the hub is connected again.
- **Without realtime** (spec 0025 §8.7) the panel reads when it is opened, after a write of its own and when
  the page becomes visible.
- **A read that the user did not cause** is a background read (`background: true`, spec 0024 §10.1). So an
  unattended page keeps no session alive.

**A notice about an entry that the user already sees** is not news. So it makes no noise (spec 0037 §R.7):

| The user | Toast | Notice | Counter of the bell |
|---|---|---|---|
| sees the entry: the browser tab is visible and has the focus, and the entry is in view | none | marked read at once, with `inbox/read` | does not count it |
| has the record open, but the entry is out of view, filtered out, or the panel is collapsed | as usual | stays unread | counts it |
| is somewhere else | as usual | stays unread | counts it |

- **The toast and the counter wait together.** When the tab with the focus has the panel of this record open, it holds
  both back for up to 2 s. If the entry comes into view in that time, no toast shows, and the counter never counted the
  notice. Otherwise the toast shows and the counter goes up.
- **The toast of an assignment** follows the same rule: it does not appear while the entry of the assignment is in view.
  The tray counts the assignment all the same, because the tray counts open work and not news.
- **Emails** are not held back.

## 9. The panel

`tm-activity-panel` is a card. On the page of a record it stands in the aside, as the last of the aside's cards.

```ts
declare class TmActivityPanel {                          // tm-activity-panel
  readonly resource: InputSignal<string | undefined>;    // both default to the page's record
  readonly recordId: InputSignal<TmId | undefined>;
}
declare function injectTmActivity(): { readonly count: Signal<number | null> }; // the comments; null in create mode
```

- **On a details page** one store per record, kept with `injectTmDetails()` (spec 0031 §4.1), feeds the panel. It starts
  from the extra and follows the event of §8.
- **`injectTmActivity()`** returns that store. Elsewhere it throws a development error.
- **A panel whose inputs name another record** has a store of its own. It starts with one `activity/list` and leaves the
  page's count alone.
- **The person who has the record at present** is not shown here. That is the card "Assigned to" (spec 0042 §3.1). The
  panel shows each assignment as something that happened.

### 9.1 Layout

**Example —** Omar opens sales invoice 23, for Noor Stores. The panel has six entries. The header counts 3 comments:
four were written, one of them as a note, and one is deleted.

```text
+------------------------------------------+
| v Activity        3 comments     [All v] |
+------------------------------------------+
| [ Write a comment. Type @ to mention   ] |
| [ someone.                             ] |
|                                   [Send] |
+------------------------------------------+
| Farah Nasser assigned it to Sara Ahmed   |   assignment/5012, its note
| 5 min ago   Open                         |   is comment 1004
|   Ready to close.                        |
|                                          |
| Farah Nasser changed it                  |   change/88124
| 20 min ago                               |
|   Line 3 · Net                           |
|     1,000.00                             |
|     1,050.00                             |
|                                          |
| Omar Haddad                              |   comment/1003: Body null,
| 1 h ago   Deleted 45 min ago             |   DeletedAt filled
|                                          |
| Omar Haddad                          [⋯] |   comment/1002: EditedAt filled,
| 1 h ago   Edited 50 min ago              |   the first text in the history
|   1,050.00 is right.                     |
|                                          |
| Farah Nasser   by assistant              |   comment/1001: Source Agent,
| 2 h ago                                  |   one mention, user 43
|   Paper says 1,050.00. @Omar Haddad      |
|   please check.                          |
|                                          |
| Farah Nasser created it                  |   change/88120
| 3 h ago                                  |
+------------------------------------------+
```

**Where there is room,** sentence and time share a line, and old and new values stand side by side:

```text
| Farah Nasser changed it                                                      20 min ago |
|   Line 3 · Net          1,000.00  →  1,050.00                                           |
```

| Place | Width | Form |
|---|---|---|
| the aside, from 992 px on | 272 to 480 px (spec 0042 §3.6) | the narrow one |
| the page below 992 px: a card under the main card | the width of the page | the narrow one below 576 px, else the wide one |
| anywhere else, through the inputs | that of its place | by its own width, in the same way |

**The header**

- **The title** is "Activity" («النشاط»), with the number of comments beside it.
- **Collapsing.** The arrow closes the panel to its header, where the number of comments stays visible. Tellma
  remembers this for the user, for all records.
- **The filter** is a menu: All, Comments, Assignments, Changes («الكل», «التعليقات», «الإسنادات», «التغييرات»). It
  offers only the kinds that the type has, and it is absent when there is only one. The panel opens with All.
- **A new filter** is one request. The entries that stay are shown at once.

**Order.** The newest entry stands on top, and the box to write in stands above it. So both are in view when a long
invoice opens. A distribution can turn the order round (§10). Then the newest entry and the box stand at the bottom, and
"Show earlier" at the top.

**Scrolling**

- **The panel has no scrollbar of its own.** It grows, and the aside scrolls.
- **"Show earlier"** stands after the last entry while there are more.
- **A new entry** slides in at the top. When the top of the list is out of view, nothing moves. A button "1 new entry"
  or "{n} new entries" appears at the upper edge instead, and brings the reader to it.

**An address that names an entry,** such as `/17/sales-invoices/23?activity=comment/1001`, opens the record with this
entry in view:

- It opens a collapsed panel and sets the filter to All.
- When the entry is not among the first, the panel calls `list` with `from` = that entry.
- The entry is marked with a background color for 2 s. The address then loses the parameter.
- The id of a comment that is a note leads to the entry of its assignment.
- When more than 200 entries are newer, the panel shows the newest 200 and says "This entry is further back."

### 9.2 What an entry shows

**In all entries**

- **Who and how.** The sentence or the name of the author comes first, then a mark for every `Source` but `Web`, in the
  words of spec 0039 §8.3: "by assistant", "from another program". The system user is named "Tellma", without a mark.
- **Times of the last 24 hours** are relative (`tm-relative-time`, spec 0023 §4.5), with the full date and time
  in the tooltip. Older ones show date and time: "2 Jul 2026, 09:15". The times of an edit, of a deletion and of the end
  of an assignment follow the same rule, each by its own age.
- **Between the parts of a line** stands space alone, because a dot or a dash before a figure reads as part
  of the number in Arabic.

**A comment** shows its text, and "Edited" or "Deleted" with the time.

- **Direction.** Each body has `dir="auto"` with `unicode-bidi: plaintext`, so an Arabic comment reads from
  the right on an English page.
- **The menu** holds Edit and Delete on the user's own comments, and "Show the original…" on edited and deleted ones for
  those who have the right (§5.2). Without an item there is no menu.
- **For its author alone** a line under the text names each mentioned person who cannot open the record: "Omar Haddad
  can't open this record. No notice was sent." «ليس بإمكان {name} فتح هذا السجل. لم يُرسل إشعار.»

**An assignment** shows a sentence, its state and its note. The states have the labels of spec 0028: Open, Handed on,
Completed, Withdrawn. All but Open also show when it ended.

| | Assigned | Returned (`IsReturn`) |
|---|---|---|
| English | "{actor} assigned it to {assignee}" | "{actor} returned it to {assignee}" |
| a man, of a voucher (سند, masculine) | «{actor} أسنده إلى {assignee}» | «{actor} أعاده إلى {assignee}» |
| a woman, of a voucher | «{actor} أسندته إلى {assignee}» | «{actor} أعادته إلى {assignee}» |
| gender not filled in, of a voucher | «أُسند إلى {assignee} بواسطة {actor}» | «أُعيد إلى {assignee} بواسطة {actor}» |
| a man, of an invoice (فاتورة, feminine) | «{actor} أسندها إلى {assignee}» | «{actor} أعادها إلى {assignee}» |
| a woman, of an invoice | «{actor} أسندتها إلى {assignee}» | «{actor} أعادتها إلى {assignee}» |
| gender not filled in, of an invoice | «أُسندت إلى {assignee} بواسطة {actor}» | «أُعيدت إلى {assignee} بواسطة {actor}» |

An automatic assignment reads "Tellma assigned it to Sara Ahmed". The note has the menu and the line of a comment.

**A change** shows the sentence of its event (spec 0039 §8.3), the reason if there is one, and then what changed:

- **A field** shows its label, then before and after, formatted as on the page. An empty side reads
  "(empty)". A field that the class does not have any more shows its name, split into words.
- **A row** shows its label: "Line 3", "Rate from 1 Jul 2026", or the collection's label and the
  row's name. An added or removed row shows one line, such as "Line 4 removed" with its values.
- **Several kinds of line.** Where a document has more than one, the label of the line's entity stands before the
  ordinal: "Work line 3", «بند الأعمال 3». A row below a line has its own too, such as "Split 2".
- **Many changes.** Up to 4 changes stand there at once. Of more the entry shows the first 3, and "Show all 24" reads
  the rest, 500 at a time.
- **Fields that are not tracked** are never mentioned, not even as "hidden". A save that changes only such
  fields has no entry (spec 0039 §6.2).
- **A print** has a link with the name of its file, which opens it in a new browser tab.
- **The opening of an original text** reads "{actor} opened the original text of a comment", with the reason and the
  comment's author and time. In Arabic: «{actor} فتح النص الأصلي لتعليق», for a woman «{actor} فتحت النص الأصلي لتعليق»,
  and without a gender «فُتح النص الأصلي لتعليق بواسطة {actor}».

### 9.3 Writing a comment

**The box** is a `textarea[tmInput]`, two lines high, which grows with its text up to ten. Enter breaks the line.
Mod+Enter or Send sends. The entry shows at once as "Sending".

- **Direction.** The box takes the page's direction, as every field does (spec 0024 §7.9).
- **`@` opens a list of people** (§6.2), each with name and picture. It ends with "Searching for more…" until
  `users/lookup` answers. When nobody matches it says "No colleague of that name".
- **A chosen person** stands in the box as "@Omar Haddad". When the user then changes the name, it is ordinary text.
- **View and edit mode.** The panel works in both, apart from the form: sending a comment saves nothing else.
- **Create mode.** In place of the box stands "Save the record first to write a comment."
- **Pictures and other files.** One that is pasted into the box or dropped on it is not taken. Under the box stands
  "A comment takes text only.", and on a document also "Pictures and papers go under Files."
- **Text beside a picture.** When the clipboard holds text as well, the text is pasted, without a message.

**Editing** opens a box in the entry, with Save and Cancel. It keeps its text and the `modifiedAt` it started from when
an event changes the entry. So Save finds out that the comment was changed or deleted elsewhere.

**"Show the original…"** opens a window that asks: "Why do you want to open the original text? Everybody who can open
this record sees your reason." Its button is "Open". The window then shows each earlier text with its time.

**Questions.** The panel asks through `TmConfirm` (spec 0023 §5.5) before a text is lost:

| Before | Question | Buttons |
|---|---|---|
| Delete | "Delete this comment?" "The others will see that a comment was deleted." | Cancel, Delete (danger) |
| the page is left with unsent text in the box | "Leave without sending?" "Your comment was not sent. It will be lost if you leave now." | Discard the comment, Stay (primary) |
| the page is left with changed text in an open editor | "Leave without saving?" "Your change to a comment was not saved. It will be lost if you leave now." | Discard the change, Stay (primary) |

The panel adds its check to the leave checks of the page (spec 0024 §9.2). It asks once, about the box when both
hold text. When the record has unsaved changes too, the record's question (spec 0031 §11.3) comes first.

**States.** The typed text stays in its box when Send or Save is refused or gets no answer. No answer also means
one that leaves open whether the comment was written (spec 0031 §8.6).

| State | The panel shows |
|---|---|
| Nothing to list | "Nothing here yet."; with a filter "No comments yet.", "No assignments yet." or "No changes yet." |
| Loading | three skeleton entries of final height |
| Read failed | the platform's error with Try again; entries already shown stay. The rest of the page works |
| Send or Save with an empty box | "Enter a value." under the box, and no request; an empty box disables neither button |
| Send or Save refused | the message under the box; the text stays |
| Delete refused | the message under the entry |
| Refused with 404: the record was deleted or hidden in the meantime | "This record doesn't exist or you can't see it", the platform's text, in the same place |
| Save refused, `concurrency-conflict` | "This comment was changed in another window." and "Show the saved text", a button that reads the entry again and closes the editor |
| Save refused, `Comments.Removed` | its message and the button Back, which closes the editor |
| Send with no answer | "We couldn't confirm this", then "Check the list, then send again."; the list is read again; the text stays |
| Save with no answer | "We couldn't confirm this", then "Save again."; the list is read again; the editor stays open |
| Delete with no answer | under the entry "We couldn't confirm this", then "Delete it again."; the list is read again; the message goes when the entry shows as deleted |
| Offline, or a tenant that takes no writes | above the entries one message with the platform's reason; Send, Save, Edit, Delete and "Show the original…" are disabled for that reason; the box keeps text and focus |

**Accessibility**

- **The list** is an `ol`. Each entry is an `article` named by its sentence or author, and its time.
- **Old and new values** are read as "from … to …". Names, codes and texts sit in `<bdi>`, also a name inside a
  sentence.
- **The box** keeps the role textbox. While the list of people is open it has `aria-autocomplete="list"`,
  `aria-haspopup="listbox"`, `aria-controls` and `aria-activedescendant`. The number of matches and an arriving entry
  are announced politely.

## 10. Options and telemetry

The limits keep the activity of one record quick to read, and one comment from notifying a whole company.

| Option, section `Tellma:Activity` | Default | Bounds |
|---|---|---|
| `FirstPageSize`, the entries that come with the record | 20 | 5 to 50 |
| `PageSize` | 50 | 10 to 200 |
| `MaxMentions` | 20 | 1 to 50 |
| `MaxCommentsPerRecord` | 5,000 | 100 to 50,000 |

**What a distribution can change:**

- **The order,** for all its pages, in the configuration of its app (spec 0024 §2.2). It changes only how the panel
  draws the entries. The server always pages from the newest back:

  ```ts
  provideTellma({ …, activity: { order: 'oldestFirst' } })   // default: 'newestFirst'
  ```

- **The list of colleagues.** `users/lookup` gives every member the names of all colleagues (spec 0037 §R.5). A feature
  of the distribution can narrow it with a filter over `core.User`, written as in a right, or switch it off:

  ```csharp
  contribution.UsersLookup("endsWith(Email, '@acme.example')");   // only these people are found
  contribution.UsersLookup(off: true);                            // nobody is found
  ```

  The box then offers the people who already stand in the list of the record, and those that the lookup still finds.
  This limits who is found, and not who may be mentioned: a program that knows an id may still send it.

**Telemetry**

- **Metric** on meter `Tellma.Core`: the counter `tellma.comments.written`, tagged `op` (`add`, `edit`,
  `remove`, `note`, `original`) and `resource`.
- **Client event** `tm.comment.sent` with `mentions` (`0`, `1`, `2+`) and `outcome`.
- **Logs and traces** carry ids only.

## 11. Testing

- **Unit (C# and client).**
  - one file of cases for §6.1, read by both suites: each row of its table, ten backslashes, two tokens side by side, a
    token at the length limit, an id above the range; encoding and then decoding gives the same text;
  - the startup check, with a seventh action and with a second securable on `core.Comment`.
- **Fixture (SQL).**
  - the example of §4, request by request; paging across equal times of all three kinds; `from` with 201 newer entries;
  - one `get` of three records, one of them hidden: two pages, each with its own `Comments`;
  - a type with one kind, and one with two;
  - 5,000 comments, 5,000 events and 500 assignments on one record: the plan, by seeks of three indexes, and the time of
    the extra;
  - an event of 1,200 changes: 4 in the list with the `Total` 1,200, the rest in parts through `changes`;
  - the round trips of §5.1, `add` with 20 mentions included;
  - the columns of §7 for a note of a user, of an assistant and of an automatic assignment, and a note of 4,000
    characters; an empty note writes no comment and leaves `CommentId` empty;
  - the delete of a record that has a note, a mention and an open assignment: a reader without a filter still lists its
    changes, and nothing else.
- **Integration.**
  - each code of §5.4 once; a person deactivated after the mention stays valid;
  - an edit sent twice with the same text and `modifiedAt`: both succeed, and the history has one earlier text;
  - every operation answers 404 for a hidden and a missing record;
  - `original` after two edits and a deletion gives three texts and writes one event; it answers 403 without the right
    and 404 for a user who has the right but cannot read the record;
  - `activity/as-of` answers 404 to an administrator, and `tellma_describe` lists the five actions of §5.3 only;
  - a comment with a mention on a closed document: the colleague gets the notice, and the document's stamp is
    unchanged;
  - in a read-only tenant `list` is served, and `add` and `original` are refused;
  - a mentioned person with `CreatedById = me()` as the filter of `Read`: a notice on a record of their own, none on
    another; the author alone gets the name in `NotNotified`;
  - one mention edited out while another stays; no deleted text in any answer but that of `original`;
  - a note edited, then deleted: both parties get `assignments.changed`;
  - a note that mentions its assignee and a third person: one notice, to the third. The same note for two records is
    refused, and nothing is assigned;
  - the Arabic notice of a man, of a woman and of an author without a gender;
  - an assignment of 100 records with one note publishes one event;
  - the calls of §5.3; an assistant's write without a confirmation gets the preview and writes nothing.
- **Harness.**
  - every state of §9.3; the box after edits around a chosen person, with pasted tokens, and with the lookup narrowed
    and switched off; a box for a note of two records offers nobody;
  - the questions on leaving: for the box, for an open editor, for both, and after the question of an unsaved
    record;
  - a picture pasted alone, pasted with text, and dropped, each on a document and on another record;
  - the filter with four, three and no choices; an entry with a note under Comments and under Assignments;
  - an address that names an entry of the second page, a note, and an entry behind 200 newer ones;
  - 201 new entries while the reader has scrolled away: the entries in view stay until the button is pressed;
  - an entry changed, then deleted, by an event while its editor is open; the connection lost while typing;
  - both orders; the marks of an assistant, another program and an automatic note;
  - the times of a comment 23 hours old, and of one 25 hours old that was edited an hour ago;
  - a notice whose entry is in view, filtered out, in a collapsed panel, and in a tab without the focus: toast, counter
    and `inbox/read` as the table of §8 says. With the entry in view the counter never changes. With the entry out of
    view the toast shows and the counter goes up after 2 s at most;
  - each sentence of §9.2 in `ar`, for both genders of the record;
  - a read after an event sends `background: true`; realtime off.
- **Playwright on Acme** at 390, 768, 992 and 1440 px, and with the aside at 272 and at 480 px, in `en` and `ar`: Farah
  mentions Omar, who works on another page. His toast opens the invoice with the comment in view. She mentions him again
  while he looks at it: the entry appears, no toast shows, and the counter of his bell does not move.

## 12. Definition of done

- **Projects.** §1's types ship. Acme's `SalesInvoice` shows all three kinds, and a second type of Acme only comments
  and changes.
- **Behavior.** §11 is green, and tests pin the UI rules:
  - warm launch: the panel shows its first entries while every `activity/*` request is held;
  - instant feedback: a sent entry shows in the same frame;
  - non-blocking: a hung send blocks nothing else;
  - stable layout: zero layout shift while entries arrive;
  - RTL and WCAG AA: every e2e runs in `ar`; axe passes in light and dark.
- **Observability and CI.** §10's events and logs hold no comment text; the entry point stays within 14 KB.
- **Docs.** The README of `Tellma.Core` shows §2's example.
- **Not in scope of done.** The panel on the document page (spec 0042).

## Decisions record

1. **One list for comments, assignments and changes** — they are one story of the record, and one request, one event and
   one panel serve them (§4).
2. **Reading the record is the only right** — whoever sees the record can ask about it, and nobody else reads what was
   said (§5.2).
3. **An earlier text has a right of its own** — a dispute is rare, and then it must be clear who looked and why (§5.2).
4. **A note is a comment, and its assignment names it** — its text stands in one place, so an edit or a deletion
   reaches every reader (§7).
5. **A mention is a token in the text, and a backslash takes its meaning away** — the name is always the present one,
   and no typed text can tell somebody by accident (§6.1).
6. **The newest entry stands first, under the box** — both are in view when a page opens, without scrolling (§9.1).
7. **One event per batch for the whole tenant** — a small message per user, no hub group per record (§8).
8. **An assistant asks before it writes, and its text is marked** — it speaks to colleagues in the user's name
   (§5.3).

## Review flags

1. **`activity.changed` tells every connected user of a company which record ids have a new entry,** also of records
   that the user may not read (§8). It names no person and no text. Without the ids, each open page of the type would
   read again after every event.
