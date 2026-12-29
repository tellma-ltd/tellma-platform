# Spec: Discussions

- **Author:** Ahmad Akra
- **Date:** 29 December 2026

**Status:** Proposed. Not implemented yet.

## Context

People ask and answer questions about a record: a wrong price, a missing paper, a reason to wait.
In email or chat the answers are lost to whoever opens the record next year. A discussion keeps them
beside the record, and never changes it.

Any entity can have one. Its page then shows a panel with the comments, the oldest first, and a box to
write in. A comment can mention a colleague, who gets a notice. A note written when a record is sent to a
colleague stands in the same list.

Other specs that carry parts of this design:

- spec 0037 Part B — filtered indexes and checks declared on an entity.
- spec 0037 §C.4 — the names of entities, which never change.
- spec 0037 Part G — server-owned values on enlisted writes (§1 explains both terms).
- spec 0037 §P.1 — the `count` input of `tm-details-tab`.
- spec 0037 Part R — the link from an assignment to its note, and notices about any record.
- spec 0037 Part V — the registers that list the event of §8 and the category of §6.
- spec 0037 Part W — how an Arabic sentence follows the gender of a person.
- spec 0039 §7.2, §8.3 — the names of a write's source, and the words for them.
- spec 0039 §9 — `[ShowAsOf]`, which a comment never carries.
- spec 0041 — `DocumentEntity` can be assigned, and so commented.
- spec 0042 — the panel's place on a document.

## Goals / Non-goals

**Goals**

- One discussion per record of any stack that opts in, with no table or code per type (§2, §3).
- Mentions that notify a colleague (§6), and hand-off notes in the same list (§7).
- Edit and delete of one's own comments, with every earlier text kept (§3, §5).
- A live panel for pages (§8, §9), and the same operations for assistants (§5.3).

**Non-goals.** Threads, reactions, formatted text, links, read receipts, and a page that lists comments across
records or shows earlier texts. A comment holds text alone, without files: a paper belongs to the files of its
document (spec 0041 §8.1).

## 1. Placement and vocabulary

Everything is in core, because a record of any module can have a discussion.

| Place | Content |
|---|---|
| `Tellma.Core.Abstractions.Discussions` | `ICommentable`, the entities, the request and result records, `CommentCodes` |
| `Tellma.Core.Discussions` | `CommentService`, `CommentsWriter`, the realizer and its components, the startup check; `CoreFeature` registers them |
| `@tellma/core/discussion` (lazy, 9 KB) | `tm-discussion`, `injectTmDiscussion()`, harness, strings |

- **Record** — the row under discussion, named by its entity name and id, such as `acme.SalesInvoice` 23.
- **Hand-off** — sending a record to a colleague. Each one is a row of `core.Assignments` (spec 0028 §2).
- **Note** — the text a user writes in a hand-off (spec 0028 §3). It is a comment (§7).
- **Tray** — a user's list of the records that wait for them (spec 0028 §7).
- **Trail** — the list of all hand-offs of one record (spec 0028 §4.4).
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

An entity opts in with one interface, and its page with one tab. The platform brings the table, the
operations, the panel and the rules.

**A document type** writes nothing: its base class opts in and its page shows the panel.

**Any other entity** implements `ICommentable`, an empty interface, on the root entity of its stack. Its layout
adds one tab:

```csharp
public class Contract : TopLevelEntity, ICommentable { … }
```

```ts
@Component({ selector: 'acme-contract-details', imports: [TmDetailsKit, TmDiscussion], template: `
  <tm-details-tabs>
    <tm-details-tab id="discussion" labelKey="tm.discussion.title" [count]="discussion.count()">
      <ng-template tmDetailsTabContent><tm-discussion /></ng-template>
    </tm-details-tab>
  </tm-details-tabs>` })
export default class ContractDetails { readonly discussion = injectTmDiscussion(); }
```

The tab reads "Discussion". The panel may stand in `tm-details-aside` instead (spec 0031 §6.7), which takes the
same key as its `titleKey`. Outside a details layout the page names the record through the inputs of §9.

**An entity that can be assigned** implements `IAssignable`, which includes `ICommentable` (§7). It needs no second
interface.

**What the interface adds.** The realizer is platform code that runs when the server starts. It adds three parts
to the stack:

- the extra `comments`, which brings the discussion with the record (§4);
- a delete effect, which deletes the comments with their record (§5.2);
- `CommentTarget<T>`, which answers whether the caller may read the record (§5.1).

**The startup check `discussions`** requires:

- `Query`, `Details` and an `int` or `long` key on every `ICommentable` stack;
- on `core.Comment` exactly the five actions of §5.1, and no securable;
- options within bounds (§10).

## 3. Data

All comments of a company stand in one table. A comment names its record by entity name and id, so a new
entity needs no table and no foreign key of its own. In the picture a solid line is a foreign key, and a
dotted line is a link without a foreign key.

```mermaid
flowchart LR
    M["core.CommentMentions<br/>one mention"] -->|CommentId| C["core.Comments<br/>one comment"]
    C -.->|"Resource,<br/>RecordId"| R["the record"]
    A["core.Assignments<br/>one hand-off"] -->|"CommentId"| C
    C -.->|"earlier texts"| H["the history table"]
    C -->|CreatedById| U["core.Users"]
    M -->|UserId| U
```

**The comment** is the root entity `core.Comment` in the table `core.Comments`: a `TopLevelEntity<long>`,
`[Temporal]` and `[Stack(Operations = Enlist)]`, with the route segment `comments`.

- **No standard operations.** The stack has only `Enlist`. So it has no securable, and no page, report or query
  lists comments.
- **One way in from outside.** An assignment leads to its note, through the path `Comment.Body` (§7).
  `[RelatedSelect("Id,Body")]` gives such a reader these two columns and no more.
- **No earlier version on a page.** The class does not declare `[ShowAsOf]` (spec 0039 §9), so no operation shows
  what a comment said before.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Resource` | `varchar(128)` | no | write-once; the entity name, which never changes (spec 0037 §C.4) |
| `RecordId` | `bigint` | no | write-once; no foreign key |
| `Body` | `nvarchar(4000)` | yes | plain text; null exactly when `DeletedAt` is filled (`CK_Comments_Body`) |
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

**Earlier texts.** The history table `core.CommentsHistory` keeps every text that an edit or a deletion
replaced, without limit.

- **No route, page, report or tool returns one.** Support reads them in the database, on an administrator's
  written request, also for a deleted record.
- **The support case** keeps the request, its reason, who read the texts and when.

```sql
SELECT [Id], [CreatedById], [CreatedAt], [Source], [Body], [EditedAt], [DeletedAt], [ValidFrom], [ValidTo]
FROM [core].[Comments] FOR SYSTEM_TIME ALL
WHERE [Resource] = @resource AND [RecordId] = @recordId ORDER BY [Id], [ValidFrom];
```

## 4. Reading

A discussion is read in pages, from the newest comments back. The first page comes with the record itself, so
the tab's count and the panel need no request of their own.

```csharp
public sealed record Discussion(long RecordId, IReadOnlyList<CommentRow> Rows, int Count, bool HasMore,
    RelatedEntities Related);                     // the users that the rows name
public sealed record CommentRow(long Id, int AuthorId, string? Body, string Source, DateTimeOffset CreatedAt,
    DateTimeOffset ModifiedAt, DateTimeOffset? EditedAt, DateTimeOffset? DeletedAt,
    int? SentToId, bool IsReturn);                // of the assignment that names the comment; SentToId: its assignee
```

- **A page** is the newest `PageSize` rows, or those just before a given comment.
- **Order.** The oldest comes first, by `CreatedAt`, then `Id`. Ids alone do not give the order, because
  each server takes ids in blocks (spec 0012 §7.2).
- **Deleted comments** are in `Rows`, without text. `Count` leaves them out.
- **`HasMore`** is true when comments older than the first of `Rows` exist, for every request alike.

**Example.** An invoice has 120 comments, and 3 of them are deleted. `PageSize` is 50.

| Request | Rows, counted from the oldest | `Count` | `HasMore` |
|---|---|---|---|
| the record with its extra | 71 to 120 | 117 | true, 70 rows are older |
| `list` with `before` = the id of the 71st | 21 to 70 | 117 | true, 20 rows are older |
| `list` with `before` = the id of the 21st | 1 to 20 | 117 | false |
| `list` with `from` = the id of the 71st | 71 to 120 | 117 | true, 70 rows are older |

**The extra `comments`** is an `IReadOnlyList<Discussion>`: one entry per visible record of a `get` or a save, in
request order. Each entry has its own newest page, `Count` and `HasMore`.

**Cost of the extra, per record:**

- one range read of the record's index entries, and at most `PageSize + 1` row lookups;
- keyed reads of the mentions, the assignments and the users;
- no round trip, because all of it is in the batch that reads the record;
- at p95 at most 5 ms with 50 comments and 10 ms with 5,000.

## 5. Writing

### 5.1 Operations

Five actions serve pages and assistants alike.

`CommentService : EntityService<Comment, long>, IEnlists<Comment>` holds five `[ApiAction]` methods, all
`MemberOnly`. A write enlists its row in the action's frame and persists once (spec 0015 §13.3).

| Operation | Body | Who | What it does | Round trips |
|---|---|---|---|---|
| `list` | `{ resource, recordId, before?, from? }` | reader of the record | returns a `Discussion` | 1 |
| `people` | `{ resource, recordId, search }` | reader of the record | the first 10 active individuals whose name matches, with photo | 1 |
| `add` | `{ resource, recordId, body }` | reader of the record | inserts the comment | 2 |
| `edit` | `{ id, body, modifiedAt }` | its author, who must be able to read the record | replaces the text, fills `EditedAt` | 3 |
| `remove` | `{ id }` | its author, who must be able to read the record | clears `Body` and the mentions, fills `DeletedAt` | 3 |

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

**Which rows `list` returns** depends on two optional arguments, each a comment id:

| Argument | Rows | Used by |
|---|---|---|
| none | the newest page | a panel that starts without the extra (§9) |
| `before` | the page before that comment | "Show earlier comments" (§9) |
| `from` | that comment and all later ones, at most the newest 200 | the live refresh (§8) |

- **Access of `list` and `people`.** The guarded batch that reads their rows (spec 0012 §5.3) also reads the
  record's id, under the caller's `Read` decision.
- **Access of the writes.** They ask `Loader.Visible<T>` in the round of their checks. For `edit` and `remove` the same
  round reads the assignment that names the comment, if any (§7).
- **In all five** a hidden record is a 404, and a caller without the right loads nothing.
- **Body.** Line ends become `\n`, then the text is trimmed. HTML in it is shown as typed.
- **Answer of `add` and `edit`.** Both return `{ row, notNotified, uncertain }`: the `CommentRow`, and two lists
  of user ids (§6).
- **No effect.** An edit to the text that the comment already has succeeds and writes nothing, also with an old
  `modifiedAt`. So does a second `remove`.
- **Retries.** `list` and `people` declare `Mutation = false` and `Idempotent = true`. `remove` is `Idempotent`
  too. `add` and `edit` are never retried.
- **Assistants.** All five are open to them, `people` because a mention needs an id. The three writes are
  `Destructive`, which makes an assistant ask first (§5.3).
- **Time at p95.** `list` and `people` answer within 30 ms, and a `list` of 200 rows within 50 ms. `add` answers
  within 60 ms, `edit` and `remove` within 80 ms. 20 new mentions add 30 ms to `add` and `edit`.

### 5.2 Who may do what

A question may come up at any time, from anybody who sees the record. So the rules follow the right to read
the record, and never its state.

- **Whoever may read the record** reads its whole discussion and writes in it. Comments have no right of
  their own.
- **Only the author** edits or removes a comment; an administrator cannot do it for another user. Nobody
  edits or removes a note that the system wrote.
- **An author without the right to read the record** cannot edit or remove their comments on it.
- **At any time and in every state.** A closed or canceled document, one dated in a closed month and an
  inactive record all take comments, edits and deletions.
- **The record is untouched.** It gets no new version or stamp and no history event, and nobody is asked for a
  reason.
- **A read-only or frozen tenant** still answers `list` and `people`, and refuses the three writes
  (spec 0011 §3.3).

**A record that is deleted** takes its comments with it, in the same batch:

- The assignments of the record are deleted first (spec 0028 §3.4), because they point to comments. The realizer
  registers the two effects in this order.
- `CommentsDeleteEffect<T>` calls `CommentsWriter`, an internal composer like `IAssignments` (spec 0015 §13.3).
- `CommentsWriter` deletes the comments and mentions, and withdraws their notices.
- The texts stay in the history table.

### 5.3 Assistants

An assistant uses the same operations, under the same rules, limits and errors. It reads with
`tellma_get { entity, ids: [23], include: ["comments"] }` and writes with
`tellma_action { entity: "core.Comment", action, input }`.

- **The user confirms every write**, because colleagues read a comment as the user's own words. The
  confirmation shows the call's input, which holds the text of `add` and `edit`.
- **The text is marked.** `Source` is `Agent`, and the author line says "by assistant" (§9).
- **The descriptions of `add` and `edit`** tell the assistant three things: how to write a mention (§6), that a
  mention sends a notice, and to name the mentioned people to the user.
- **The description of `remove`** tells it to quote the comment first, because the confirmation shows only the id.

### 5.4 Errors

A refused write changes nothing, and the panel keeps the text that the user typed (§9).

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `not-found` | 404 | the record or comment is missing or hidden, or the resource takes no comments; the answer does not say which | the platform's |
| `concurrency-conflict` | 409 | `edit` to another text, with a `modifiedAt` that is not the row's | the platform's |
| `Required` at `body` | 422 | the text is empty after trimming | the platform's |
| `MaxLength` at `body` | 422 | above 4,000 characters, tokens of §6 included | the platform's |
| `Comments.NotAuthor` | 422 | `edit` or `remove` of another user's comment, which the panel never offers | none |
| `Comments.Removed` | 422 | `edit` of a deleted comment | none |
| `Comments.MentionInvalid` at `body` | 422 | a new mention names no active individual | `userId` |
| `Comments.TooManyMentions` at `body` | 422 | more people than `MaxMentions` | `max`, `actual` |
| `Comments.Full` | 422 | `add` on a record that holds `MaxCommentsPerRecord` rows | `max` |

The texts of the codes of this spec:

| Code | English text |
|---|---|
| `Comments.NotAuthor` | "You can change only your own comments." |
| `Comments.Removed` | "This comment was deleted." |
| `Comments.MentionInvalid` | "A person mentioned here is not an active user." |
| `Comments.TooManyMentions` | "Mention at most {max} people in one comment." |
| `Comments.Full` | "This record has {max} comments and takes no more." |

## 6. Mentions

A mention names a colleague in a comment and sends them a notice. The colleague may have no right to open the
record. So the server looks at their rights first, and tells the author when a notice was not sent or may lead
nowhere.

A mention is also the way to point a colleague to a closed document, because only an editable one can be assigned
(spec 0041 §5.2).

**The token.** A mention is the token `@[<user id>]` in the body. "@[43] please check" reads "@Omar Haddad please
check", under the person's current name. The server writes one `CommentMention` per distinct person.

- **Who can be mentioned**: active individuals, so no service account. A mention already in the comment stays
  valid after the person is deactivated.
- **Who is notified**: the people whom the write newly mentions, except the author. When Farah adds Sara to a
  comment that names Omar, only Sara gets a notice.
- **Withdrawal.** Deleting the comment, or editing the mention out, withdraws the notice.

**What the person gets** depends on their `Read` on the record's type:

| `Read` of the person on the type | Notice | Listed in |
|---|---|---|
| none | none | `notNotified` |
| some records only | without the record's name, which may be hidden from them | `uncertain` |
| all records | with the record's name | neither |

- **The write succeeds** in all three cases.
- **The author learns about a right to the type, and never about a record**, because this record is not tested
  against the person's filter.
- **Cost.** One set-based read decides it for all newly mentioned people, by the rules of
  `IAccessEvaluator.EvaluateForAsync`. It is part of the round of the other checks, so mentions add no round trip.

**Example.** Farah mentions three colleagues on a sales invoice. Omar may read every sales invoice, and his
notice names it. A salesperson who may read only the invoices of their own customers gets a notice without the
name, and Farah reads that they may not be able to open it. A driver without the right gets no notice, and
Farah reads that too.

| Notification type `core.comment.mentioned` | Value |
|---|---|
| Category | `discussions`, a category of this spec, labelled "Discussions" |
| `Mutable`, `Toast` | true |
| `Severity` | `Info` |
| Target | `AnyTarget`: the record, which the inbox row, the toast and the email link open |
| `DedupKey` | `core.Comment:<comment id>` |
| Text (arguments `actorName`, `actorGender`, `title`, `hasTitle`) | "{actorName} mentioned you in a comment on {title}."; without the name, "{actorName} mentioned you in a comment." |

- **`title`** is the record's display name.
- **The comment's text** is never in the notice, because an email leaves the company.

**In Arabic** the verb of the notice follows the author of the comment. The platform fills `actorGender` (spec 0037
Part W):

| Author | Notice with the record's name | Without it |
|---|---|---|
| a man | «{actorName} ذكرك في تعليق على {title}.» | «{actorName} ذكرك في تعليق.» |
| a woman | «{actorName} ذكرتك في تعليق على {title}.» | «{actorName} ذكرتك في تعليق.» |
| gender not filled in | «ورد ذكرك في تعليق من {actorName} على {title}.» | «ورد ذكرك في تعليق من {actorName}.» |

The other Arabic texts of the panel (§9) are the same for everybody:

| Text | Arabic |
|---|---|
| Under the sent row, for `notNotified` | «ليس بإمكان {name} فتح هذا السجل. لم يُرسل إشعار.» |
| Under the sent row, for `uncertain` | «قد لا يكون بإمكان {name} فتح هذا السجل.» |
| Author line of a note, sent | «{author}، إلى {assignee}» |
| Author line of a note, returned | «{author}، إعادة إلى {assignee}» |

## 7. Notes written when sending a record

"Please check the center on line 3" is part of the discussion, also when it is written while sending the record
to Sara. So a note is a comment. Its text stands in `core.Comments` alone, and the assignment names the comment.

**What can be assigned can be commented.** One interface says so, on the root entity of the stack:

```csharp
public interface IAssignable : ICommentable;                  // Tellma.Core.Abstractions.Assignments
```

**Writing it.** An action that hands a record on takes the note (spec 0028 §3.5); for a document it is `assign` (spec
0041 §5.2). When the note is not empty, the assign statement first writes one comment per record, then the
assignments that name them, in one batch (spec 0037 Part R):

| Column | Value |
|---|---|
| `core.Comments.CreatedById` | the assigner; the system user for an automatic assignment |
| `core.Comments.Body` | the note |
| `core.Comments.Source` | that of the action (spec 0039 §7.2); `System` for an automatic assignment |
| `core.Assignments.CommentId` | the id of that comment; empty without a note |

`CommentId` is a `bigint` with a foreign key to `core.Comments`. `UX_Assignments_CommentId` makes it unique where it is
filled, so a comment is the note of one assignment at most. The same index finds the assignment of a comment.

**Reading it.** Whoever shows an assignment follows its link to the text:

```mermaid
flowchart LR
    T["Tray, trail,<br/>Assignments page,<br/>assistants"] --> A["core.Assignments<br/>one hand-off"]
    A -->|"CommentId"| C["core.Comments<br/>the text"]
    D["Discussion"] --> C
```

- **The lists of assignments** show the present text through the path `Comment.Body`, or none, without a mark. The marks
  "Edited" and "Deleted", with their times, stand in the discussion.
- **The tray** shows the first 200 characters of a note (spec 0037 Part R). The trail and the Assignments page have all
  of it.
- **The author line** in the discussion is read from the assignment that names the comment: "Farah Nasser, to Sara
  Ahmed" or "Farah Nasser, returned to Sara Ahmed". For an automatic assignment it reads "Tellma, to Sara Ahmed".
- **A hand-off without a note** shows only in the assignments trail (spec 0028 §4.4).
- **Who else reads it.** The assignee reads the note, in the tray and on the Assignments page, even without a right to
  the record. Whoever may read all assignments reads it on that page too.

**Rules of a note**

- **Edit and delete** follow §5, and change the comment alone. The batch also publishes `assignments.changed` to the
  assigner and the assignee (spec 0037 Part R), so their lists read the text again.
- **Its length** is that of every comment, up to 4,000 characters.
- **It holds no mentions**, because the assignee is told already. `@[43]` in it is ordinary text.
- **An email** that a module sends about the assignment says at most that there is a note.
- **`MaxCommentsPerRecord`** never stops a note.

## 8. Live refresh

Two people who have the same invoice open see each other's comments without a reload. The server only says which
records have a change. Each page then reads the comments itself, under the rights of its own user.

In the picture Omar has the invoice open while Farah mentions him.

```mermaid
sequenceDiagram
    participant F as Farah's page
    participant S as Server
    participant O as Omar's page
    F->>S: add, "@[43] please check"
    S->>S: round trip 1: check record, mention, his Read
    S->>S: round trip 2: save comment, mention, notice
    S-->>F: row, notNotified, uncertain
    S-->>O: the notice, as a toast
    S-->>O: comments.changed for the invoice
    O->>O: random wait, up to 1 s
    O->>S: list, from the oldest row shown
    S-->>O: that row and all later ones
```

**The event.** After its commit a batch that wrote comments, notes included, publishes the client event
`comments.changed` (spec 0021 §6.3) to every connected user of the tenant.

- **One event per resource**, with the payload `{ resource, recordIds }`. It names up to 50 ids. Above that
  `recordIds` is null, which stands for any record of the resource.
- **It stays small.** The payload is below the limit of 4,096 bytes, and a hand-off of 1,000 records is one event.
- **Deleting a record** publishes no event. An open page learns of it for the whole record, at its next read or
  write (spec 0031 §3.5, §9.2), and the panel does not tell it sooner.

**The page:**

- **A page open on a record of the event** calls `list` with `from` = the oldest comment it shows, if any. It
  first waits a random time of up to 1 s, which spreads the load. The record itself is not read again.
- **More than 200 rows.** The page then keeps the newest 200, and "Show earlier comments" stands on top again.
  A reader who has scrolled up keeps the rows they see until they return to the newest row, by the button
  "New comments" (§9) or by scrolling.
- **After a lost connection** the page reads once when the hub is connected again.
- **Without realtime** (spec 0025 §8.7) the panel reads when it is opened, after a write of its own and when
  the page becomes visible.
- **A read that the user did not cause** is a background read (`background: true`, spec 0024 §10.1). So an
  unattended page keeps no session alive.

## 9. The panel

`tm-discussion` shows the comments and the box to write in. On a details page it finds the record by itself.

```ts
declare class TmDiscussion {                             // tm-discussion
  readonly resource: InputSignal<string | undefined>;    // both default to the page's record
  readonly recordId: InputSignal<TmId | undefined>;
}
declare function injectTmDiscussion(): { readonly count: Signal<number | null> }; // null in create mode
```

- **On a details page** one store per record, kept with `injectTmDetails()` (spec 0031 §4.1), feeds the tab and
  the panel. It starts from the extra and follows the event of §8.
- **`injectTmDiscussion()`** returns that store. Elsewhere it throws a development error.
- **A `tm-discussion` whose inputs name another record** has a store of its own. It starts with one
  `comments/list` and leaves the page's count alone.

**Example.** Omar opens sales invoice 23, for Noor Stores. The right side names what each row stores. The
tab counts 3: four rows, one of them deleted.

```text
 Farah Nasser   by assistant   2 h ago               | 1001: Source Agent;
   Paper says 1,050.00. @Omar Haddad please check.   |       one mention, user 43
 Omar Haddad   1 h ago   Edited 50 min ago           | 1002: EditedAt; first text in history
   1,050.00 is right.                         [⋯]    |
 Omar Haddad   1 h ago   Deleted 45 min ago          | 1003: Body null, DeletedAt
 Farah Nasser, to Sara Ahmed   5 min ago             | 1004: named by assignment 5012
   Ready to close.                                   |
 -------------------------------------------------
 [ Write a comment. Type @ to mention someone. ] [Send]
```

**The parts**

| Part | Behavior |
|---|---|
| List | an `ol` with its own scroll, at most 480 px high; it opens at the newest row; "Show earlier comments" stands on top |
| New rows | join at the end; a reader who has scrolled up keeps the place and sees the button "New comments" |
| Edit, Delete | in a menu, on the user's own rows only; Edit opens a box in the row, with Save and Cancel; Delete asks first |
| Composer | `textarea[tmInput]`, three lines high; Enter breaks the line, Mod+Enter or Send sends; the row shows at once as "Sending" |
| `@` | opens a listbox: the people already in this discussion at once, then those of `comments/people`; never on a note |

**Place and mode**

- **Widths.** The parts are the same at every width, also in an aside of 272 px. Below 992 px the aside is a
  card after the others (spec 0031 §5.3).
- **View and edit mode.** The panel works in both, apart from the form: sending a comment saves nothing else.
- **Create mode.** The panel shows "Save the record first to write a comment."

**What a row shows**

- **The author line** marks every `Source` but `Web`, in the words of the history panel (spec 0039 §8.3), such
  as "by assistant" or "from another program". The system user is named "Tellma", without a mark.
- **Between the parts of the line** stands space alone, because a dot or a dash before a figure reads as part
  of the number in Arabic.
- **Times of the last 24 hours** are relative (`tm-relative-time`, spec 0023 §4.5), with the full date and time
  in the tooltip.
- **Older times** show date and time, as the history panel writes them: "2 Jul 2026, 09:15".
- **The times of an edit and of a deletion** follow the same rule, each by its own age.
- **Direction.** Each body has `dir="auto"` with `unicode-bidi: plaintext`, so an Arabic comment reads from
  the right on an English page.

**Writing a comment**

- **Direction.** The composer takes the page's direction, as every field does (spec 0024 §7.9).
- **Mentions.** The composer shows "@Omar Haddad" and sends the token. A picked name that the user then changes
  is sent as ordinary text.
- **The list of people** ends with "Searching for more…" until `comments/people` answers. When nobody matches it
  says "No colleague of that name".
- **Pictures and other files.** One that is pasted into a box or dropped on it is not taken. Under the box stands
  "A comment takes text only.", and on a document also "Pictures and papers go under Files."
- **Text beside a picture.** When the clipboard holds text as well, the text is pasted, without a message.
- **Under the sent row** stands, for `notNotified`, "Omar Haddad can't open this record. No notice was sent."
  For `uncertain` it is "Omar Haddad may not be able to open this record."

**Editing**

- **An open editor** keeps its text and the `modifiedAt` it started from when an event changes the row. So Save
  finds out that the comment was changed or deleted elsewhere.
- **The editor of a note** makes no tokens and shows `@[43]` as typed.

**Accessibility.** The textarea keeps the role textbox. While the list is open it has `aria-autocomplete="list"`,
`aria-haspopup="listbox"`, `aria-controls` and `aria-activedescendant`. The number of matches and an arriving row
are announced politely.

**Questions.** The panel asks through `TmConfirm` (spec 0023 §5.5) before a text is lost:

| Before | Question | Buttons |
|---|---|---|
| Delete | "Delete this comment?" "The others will see that a comment was deleted. This can't be undone." | Cancel, Delete (danger) |
| the page is left with unsent text in the box | "Leave without sending?" "Your comment was not sent. It will be lost if you leave now." | Discard the comment, Stay (primary) |
| the page is left with changed text in an open editor | "Leave without saving?" "Your change to a comment was not saved. It will be lost if you leave now." | Discard the change, Stay (primary) |

The panel adds its check to the leave checks of the page (spec 0024 §9.2). It asks once, about the box when both
hold text. When the record has unsaved changes too, the record's question (spec 0031 §11.3) comes first.

**States.** The typed text stays in its box when Send or Save is refused or gets no answer. No answer also means
one that leaves open whether the comment was written (spec 0031 §8.6).

| State | The panel shows |
|---|---|
| Empty | "No comments yet." |
| Loading | three skeleton rows of final height |
| Read failed | the platform's error with Try again; rows already shown stay |
| Send or Save with an empty box | "Enter a value." under the box, and no request; an empty box disables neither button |
| Send or Save refused | the message under the box; the text stays |
| Delete refused | the message under the row |
| Refused with 404: the record was deleted or hidden in the meantime | "This record doesn't exist or you can't see it", the platform's text, in the same place |
| Save refused, `concurrency-conflict` | "This comment was changed in another window." and "Show the saved text", a button that reads the row again and closes the editor |
| Save refused, `Comments.Removed` | its message and the button Back, which closes the editor |
| Send with no answer | "We couldn't confirm this", then "Check the list, then send again."; the list is read again; the text stays |
| Save with no answer | "We couldn't confirm this", then "Save again."; the list is read again; the editor stays open |
| Delete with no answer | under the row "We couldn't confirm this", then "Delete it again."; the list is read again; the message goes when the row shows as deleted |
| Offline, or a tenant that takes no writes | above the rows one message with the platform's reason; Send, Save, Edit and Delete are disabled for that reason; the box keeps text and focus |

## 10. Options and telemetry

The limits keep one record's discussion quick to read and one comment from notifying a whole company.

| Option, section `Tellma:Discussions` | Default | Bounds |
|---|---|---|
| `PageSize` | 50 | 10 to 200 |
| `MaxMentions` | 20 | 1 to 50 |
| `MaxCommentsPerRecord` | 5,000 | 100 to 50,000 |

- **Metric** on meter `Tellma.Core`: the counter `tellma.comments.written`, tagged `op` (`add`, `edit`,
  `remove`, `note`) and `resource`.
- **Client event** `tm.discussion.sent` with `mentions` (`0`, `1`, `2+`) and `outcome`.
- **Logs and traces** carry ids only.

## 11. Testing

- **Unit (C#).**
  - the parsing of tokens; a repeated person; a token at the length limit;
  - the startup check, with a sixth action and with a securable on `core.Comment`.
- **Fixture (SQL).**
  - order across two id blocks; paging across equal times; `from` with 201 later rows; `HasMore` of each request;
  - one `get` of three records, one of them hidden: two discussions, each with its own `Count`;
  - 5,000 comments on one record: the plan and the time of the extra;
  - the round trips of §5.1, `add` with 20 mentions included;
  - history after an edit and a deletion, read by the statement of §3;
  - the columns of §7 for a note of a user, of an assistant and of an automatic assignment, and a note of 4,000
    characters; an empty note writes no comment and leaves `CommentId` empty;
  - the delete of a record that has a note, a mention and an open assignment.
- **Integration.**
  - each code of §5.4 once; a person deactivated after the mention stays valid;
  - an edit sent twice with the same text and `modifiedAt`: both succeed, and the history has one earlier text;
  - `list` and `people` answer 404 for a hidden and a missing record;
  - `comments/as-of` answers 404 to an administrator, and `tellma_describe` lists the five actions only;
  - a comment with a mention on a closed document: the colleague gets the notice, and the document's stamp is
    unchanged;
  - in a read-only tenant `list` is served and `add` is refused;
  - each row of §6's table of rights; one mention edited out while another stays; no deleted text in any response;
  - a note edited, then deleted, read each time in the tray, the trail and the Assignments page; both parties get
    `assignments.changed`; of a note of 4,000 characters the tray has 200, and the other two have all;
  - `tellma_query` over assignments gives `Comment.Body` and refuses the path `Comment.Source`;
  - the Arabic notice of a man, of a woman and of an author without a gender;
  - `@[43]` in a note tells nobody; a hand-off of 1,000 records with one note publishes one event;
  - the calls of §5.3; an assistant's write without a confirmation gets the preview and writes nothing.
- **Harness.**
  - every state of §9; tokens after edits around them; a note with "@" in the editor;
  - the questions on leaving: for the box, for an open editor, for both, and after the question of an unsaved
    record;
  - a picture pasted alone, pasted with text, and dropped, each on a document and on another record;
  - a row on the second page edited and deleted by another user;
  - 201 new rows while the reader has scrolled up: the rows in view stay until "New comments" is pressed;
  - a row changed, then deleted, by an event while its editor is open; the connection lost while typing;
  - the marks of an assistant, another program and an automatic note;
  - the times of a comment 23 hours old, and of one 25 hours old that was edited an hour ago;
  - a read after an event sends `background: true`; realtime off.
- **Playwright on Acme** at 390, 768, 992 and 1440 px, in `en` and `ar`: Farah mentions Omar, whose page
  shows the row and whose toast opens it.

## 12. Definition of done

- **Projects.** §1's types ship; Acme's `SalesInvoice` implements `IAssignable` and shows the tab.
- **Behavior.** §11 is green, and tests pin the UI rules:
  - warm launch: the tab opens while every `comments/*` request is held;
  - instant feedback: a sent row shows in the same frame;
  - non-blocking: a hung send blocks nothing else;
  - stable layout: zero layout shift while rows arrive;
  - RTL and WCAG AA: every e2e runs in `ar`; axe passes in light and dark.
- **Observability and CI.** §10's events and logs hold no comment text; the entry point stays within 9 KB.
- **Docs.** The README of `Tellma.Core` shows §2's example and §3's statement.
- **Not in scope of done.** The panel on the document page (spec 0042).

## Decisions record

1. **Reading the record is the only right** — whoever sees the record can ask about it (§5.2).
2. **A deleted text stays only in history, and earlier texts have no page** — no later query or tool can
   return one by mistake, and a dispute is rare (§3).
3. **A note is a comment, and its assignment names it** — its text stands in one place, so an edit or a deletion
   reaches every reader. The link stands on the assignment, because the tray, the trail and the queries start there
   (§7).
4. **One event per batch for the whole tenant** — a small message per user, no hub group per record (§8).
5. **An assistant asks before it writes, and its text is marked** — it speaks to colleagues in the user's name
   (§5.3).

## Review flags

1. **`people` shows every active colleague's name and photo** to anyone who can read one record, also
   where the user list is closed to them (§5.1).
2. **The answer to a mention tells whether a colleague may read all, some or no records of the type.** Elsewhere
   only a reader of roles learns that (spec 0014 §10). It goes to the author of the mention alone (§6).
3. **`comments.changed` tells every connected user which record ids have a new comment** (§8).
