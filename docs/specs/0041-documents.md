# Spec: Documents

- **Author:** Ahmad Akra
- **Date:** 29 December 2026

**Status:** Proposed. Not implemented yet.

## Context

A company works with numbered papers: an invoice, a voucher, a price list, a visit report. In Tellma each of them
is a *document*. All documents need the same things:

- a number, in a series without gaps;
- a draft that can wait half filled;
- a final state, and a way to correct a mistake;
- files, checks, rights and a history.

This spec puts these things in core, so that a new document type is one entity, its lines and a few declarations.

Other specs that carry parts of this design:

- spec 0037 — the changes to the platform that documents need.
- spec 0039 and spec 0040 — the history and the discussion of a document.
- spec 0042 — the pages.
- spec 0049 — the ledger: documents that post entries.

## Goals / Non-goals

**Goals**

- Numbers have no gaps, also when many people save at once.
- Save asks only for the document date, and says what else is missing.
- A closed document is corrected in place, and its last closed version counts until it is closed again.
- Nobody overwrites or closes another person's changes unknowingly.
- A document left open for changes is not forgotten.
- An assistant can prepare a document and cannot make it final.

**Non-goals**

- Entries and posting dates (spec 0049), and pages (spec 0042).
- Approval steps, deleting a document, and document types that users make themselves.
- A virus scan. §8.1 admits files by their content.

## 1. Placement and vocabulary

Documents belong to core, which every module and distribution builds on. Contract blocks are C# sketches with
normative names and shapes.

| Piece | Location |
|---|---|
| Entities, base classes, attributes, the calls of §2.3, contracts of §3.2 and §6 | `Tellma.Core.Abstractions.Documents` |
| `DocumentService<T>`, `DocumentServices`, the records of §5.3 | `Tellma.Core.Abstractions.Documents` |
| `DocumentDirectory`, numbering, built-in checks, the reminder (§5.7), texts, the startup check | `Tellma.Core.Documents` |
| `DocumentConformanceTests<T>` | `Tellma.Core.Testing.Documents` |
| Page "Document numbers" (§4.4) | `@tellma/core/admin` |

**The document**

- *Document type* — one entity class: one table, one page, one set of rights, one series of numbers.
- *Series* — the prefix and the next number of one document type (§3.3).
- *Code* — the number as people read it: prefix, dash and padded number, such as `SV-0007`.
- *Directory* — `core.Documents`: one row per document of any type, with the `Id` of the typed row.
- *Typed row* — the row of the document in the table of its own type.

**Its states** (§5.1)

| Word | Condition | Meaning |
|---|---|---|
| *Draft* | `State = 'Draft' and PostedAt is null` | saved, and never closed |
| *Open*, or *open for changes* | `State = 'Draft' and PostedAt is not null` | closed before, and unlocked for changes |
| *Closed* | `State = 'Closed'` | final: a Save cannot change it |
| *Canceled* | `State = 'Canceled'` | ended for good; the document and its number stay |
| *Editable*, or *unfinished* | `State = 'Draft'` | a draft or an open document |
| *In force* | `PostedAt is not null and State != 'Canceled'` | it counts: closed, or open for changes |

- **"A draft"** in this spec never means an open document.
- *Closing* — the action that makes a document final. It needs the right `Post` and fills `PostedAt`. In texts, only
  entries are *posted* (spec 0049).
- *Transition* — an action that changes the state: `close`, `open`, `discard`, `cancel` and `cancel-draft`.
- *Limit* — what may still change on an open document: everything (`None`), everything but the files of the last
  closing (`KeepFiles`), or nothing but files added since (`FilesOnly`). A check sets it (§8.1).
- *Version* — `ModifiedAt`, the stamp that spec 0015 §8 compares.

**Terms of other specs**

- *Feature* — one `ITellmaFeature` (spec 0011 §2.1), the unit in which a module or a distribution adds its parts to
  the application. A module or a distribution may have several.
- *Stack* — one entity with its service, operations and rights (spec 0015 §1.3).
- *Extra* — a part of an answer that the caller asks for by name (spec 0015 §5.3).
- *Round* — one round trip to the database that answers what several checks asked for (spec 0015 §7.2).
- *Enlisted write* — a write into another stack, inside the same transaction (spec 0015 §13.3).
- *Post-check* — the test, after the write, that the row lies inside the caller's right (spec 0015 §9.3).
- *Server-owned* (`[ServerOwned]`) — a column that only the server fills. What a client sends for it is ignored (spec
  0012 §2.4).
- *Listed* (`[Listed]`) — a column that the directory repeats (spec 0037 §C.1).
- *Tracked* (`[Tracked]`) — a column whose old and new values the history shows (spec 0039 §6).
- *Moved* — a figure that the server worked from has changed. The server then runs the whole operation again (spec
  0037 §F.2).

## 2. What a distribution writes

A distribution writes the entity with its lines, says which fields are needed, adds checks of its own, and
registers all of it. Numbers, states, files, rights and history come from core.

The reference distribution gets `acme.SiteVisit`: a technician's visit to a customer, with the hours worked and the
materials used.

### 2.1 The entity and its lines

The class holds only what is special to a visit. Number, state, date, remark and files come from its base classes.

```csharp
[Table("SiteVisits", Schema = "acme"), DocumentType("SV")]
[ApiResource(Description = "Visits to a customer's site: hours worked and materials used. Posts no entries.")]
public class SiteVisit : DocumentEntity
{
    [References(typeof(Customer))] public int? CustomerId { get; set; }
    [References(typeof(User))] public int? TechnicianId { get; set; } // who leads the visit
    [Tracked, MaxLength(50)] public string? PermitNumber { get; set; } // [Tracked]: spec 0039 §6
    [NotMapped] public List<SiteVisitWork>? Works { get; set; }
    [NotMapped] public List<SiteVisitMaterial>? Materials { get; set; }
}
[Table("SiteVisitWorks", Schema = "acme")]
public class SiteVisitWork : DocumentLineEntity
{
    [ParentKey] public int SiteVisitId { get; set; }
    [References(typeof(User))] public int? TechnicianId { get; set; } // who did this work
    [MaxLength(255)] public string? Task { get; set; }
    [Column(TypeName = "decimal(9,2)")] public decimal? Hours { get; set; }
}
// SiteVisitMaterial: likewise, with nvarchar(255) Description and decimal(19,6) Quantity
```

- **Each tab has a line class of its own** (spec 0037 Part B). Here the tabs are the work and the materials.
- **Rows that are not lines of the paper,** such as payment dates, derive from `ChildEntity`.
- **A column that must be filled before closing** is nullable, and is declared as needed (§2.2). With `[Required]`,
  Save would refuse a draft that is not finished.

### 2.2 The fields and a check

A fields class says what must be filled before the document can be closed, and what the page hides. A check holds the
rules that such a list cannot express.

```csharp
public class SiteVisitFields : DocumentFields<SiteVisit>
{
    protected override void Define()
    {
        Needed(x => x.CustomerId);
        Lines(x => x.Works).Needed(l => l.Hours);
        Lines(x => x.Materials).Needed(l => l.Quantity);
        Hidden(x => x.PermitNumber);
    }
}
public class SiteVisitFields2027 : SiteVisitFields // documents dated 2027 and later
{
    public override DateOnly InForceFrom => new(2027, 1, 1);
    protected override void Define() { base.Define(); Needed(x => x.PermitNumber); }
}
public sealed class SiteVisitHoursCheck : IDocumentCheck<SiteVisit>
{
    public DocumentStage Stages => DocumentStage.Close;
    public Task CheckAsync(DocumentCheckContext<SiteVisit> context)
    {
        foreach (DocumentUnderCheck<SiteVisit> visit in context.Documents)
        {
            foreach (SiteVisitWork line in visit.Document.Works?.Where(l => l.Hours > 24) ?? [])
                visit.Refuse(line, l => l.Hours, "Acme.SiteVisits.HoursAboveDay");
            if (visit.Document.Works?.Sum(l => l.Hours) is decimal hours and > 16m)
                visit.Warn("Acme.SiteVisits.LongVisit", new { hours });
        }
        return Task.CompletedTask;
    }
}
```

What this code asks of a visit:

- Closing needs the customer, the hours of each line of work and the quantity of each material.
- The permit number is hidden on a visit dated before 2027. From 2027 on, closing needs it. The class of 2027 first
  repeats the older one, which hides the field, and then asks for it. The last word on a field wins (§7).
- Closing is refused while a line has more than 24 hours. A Save keeps such a line, and lists it as something to
  correct (§6.2).
- A visit of more than 16 hours in all is closed only after a yes from whoever closes it.

### 2.3 Registration, page and tests

One chain of calls registers the type. The last two change a type that a module brings.

```csharp
contribution
    .Document<SiteVisit>() // or .Document<SiteVisit, SiteVisitService>()
    .DocumentFields<SiteVisit, SiteVisitFields>()
    .DocumentFields<SiteVisit, SiteVisitFields2027>()
    .DocumentCheck<SiteVisit, SiteVisitHoursCheck>() // or (typeof(SomeCheck<>)): every type that it fits
    .Confirmation("Acme.SiteVisits.LongVisit") // spec 0015 §7.5
    // a module's type: its series continues an older one, and one more field is needed
    .DocumentType<PaymentVoucher>(prefix: "PAY", firstNumber: 501) // also digits, retiredFrom, expectsPaper
    .DocumentFields<PaymentVoucher, AcmePaymentVoucherFields>();
```

What remains to write is texts, a migration, a page layout (spec 0042) and a test class (§12.4).

- **When declarations are not enough,** a service derived from `DocumentService<SiteVisit>` overrides a hook of
  §5.3 or adds an `[EntityAction]`.
- **When a class replaces another** by `UseEntity` (spec 0015 §2.1), the fields and checks registered for it hold, and
  so do those of each class that it replaced. Each of them sees the rows of the new class as its own type.

## 3. The model

Each document type has a table of its own. Core adds four tables that all types share. In the picture, a solid arrow is
a foreign key. A dotted one is a link without a key: the series knows its type by name, and a snapshot has the id of its
document.

```mermaid
flowchart LR
    N["core.DocumentSeries<br/>gives the number"] -.-> V["acme.SiteVisits<br/>one table per type"]
    S["core.DocumentSnapshots<br/>last closed version"] -.-> V
    L["acme.SiteVisitWorks,<br/>acme.SiteVisitMaterials<br/>lines"] --> V
    F["core.DocumentFiles<br/>files"] --> D["core.Documents<br/>directory of all types"]
    V -->|"same Id"| D
    O["any record that<br/>points to a document"] --> D
```

### 3.1 `DocumentEntity`

Every document type derives from this class. It brings the common columns, operations and indexes.

```csharp
[ListedIn(typeof(Document))] // spec 0037 §C.1
[TableType, DisplayNameSource(nameof(Code))]
[Stack(Operations = StackOperations.Read | StackOperations.Save, SaveAttempts = 3,
    DefaultOrderBy = "DocumentDate desc, Number desc, Id desc")]
[SaveDescription("Then call the action `missing`. …")] // for assistants; the whole text stands in §10
[TableIndex(nameof(State), nameof(DocumentDate), Include = [nameof(PostedAt)])] // each tab of spec 0042 §10.1
[TableIndex(nameof(DocumentDate), nameof(Number)), TableIndex(nameof(CreatedById), nameof(DocumentDate))]
public abstract class DocumentEntity : TopLevelEntity, IAssignable; // the columns below; never mapped itself
public enum DocumentState { Draft, Closed, Canceled }
```

| Column | Type | Null | Rules |
|---|---|---|---|
| `Code` | `varchar(24)` | no | `[NaturalKey, ServerOwned, Listed]`. Prefix, dash, padded number: `SV-0007`. |
| `Number` | `int` | no | `[ServerOwned]`. Number inside the series. Lists sort by it. |
| `State` | `varchar(8)` | no | `[ServerOwned, Listed]`. |
| `PostedAt`, `PostedById` | `datetimeoffset(3)`, `int` | yes | `[ServerOwned]`, and `PostedAt` is `[Listed]`. When and by whom it was last closed. Empty until the first closing, and never emptied after it. |
| `CanceledAt`, `CanceledById` | as above | yes | `[ServerOwned]`. When and by whom it was canceled. |
| `OnlyAssistant` | `bit` | no | `[ServerOwned]`. True while no person has saved the document: every Save so far came from an assistant (source `Agent`, spec 0039 §7.2). Any other Save clears it, whatever it changed, and so does closing. |
| `DocumentDate` | `date` | no | `[Listed, Tracked]`. The only value a user must give. It decides which fields and checks apply (§6.1, §7). |
| `Remark` | `nvarchar(1000)` | yes | `[Tracked]`. |

- **Discussion and assignment.** `IAssignable` includes `ICommentable` (spec 0037 Part R). So every document has a
  discussion, and can be handed to a colleague (§5.2).
- **Who opened a document, and when,** stands in its history, and not on the document (§5.3).
- **Files.** The collection `Files` belongs to the directory row (§3.3). It is read and saved with the typed
  document. It holds at most 100 files (`[MaxChildren(100)]`), and those marked as removed (§8.1) count too.
- **There is no Delete.**
- **Import.** A type that is loaded from Excel adds the operation, and every row becomes a draft:
  `.Document<SiteVisit>(also: StackOperations.Import)`.

The lines have a base class too. An attribute on the document class holds what belongs to the type:

```csharp
[TableType]
public abstract class DocumentLineEntity : ChildEntity
{
    [ReadOrder] public int Ordinal { get; set; } // its place among the lines; §8.2
}
public sealed class DocumentTypeAttribute(string prefix) : Attribute // inherited
{
    public string Prefix { get; } // 2 to 10: a capital letter, then capitals or digits
    public int Digits { get; set; } = 4; // 3 to 9
    public string? RetiredFrom { get; set; } // "2027-07-01": no document date from here on
    public bool ExpectsPaper { get; set; } // a paper from outside stands behind each one (§6.3)
}
```

- **`contribution.DocumentType<T>(…)`** (§2.3) replaces those values of the attribute that it names. It also sets
  the first number of the series.
- **A retired type** refuses a new or changed document date on or after `RetiredFrom`. The documents that it has stay
  readable, and are edited, opened, closed and canceled as before, whatever their date.

### 3.2 The directory: `core.Document` → `core.Documents`

A file, an entry of the ledger or a list may concern a document of any type. The directory gives them one table to
point to, with one narrow row per document.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Id` | `int` | no | From `core.sq_Documents`. The typed row has the same `Id`, and a foreign key to it. |
| `Type` | `varchar(128)` | no | Entity name: `acme.SiteVisit`. |
| `Code` | `varchar(24)` | no | `UX_Documents_Type_Code` on (`Type`, `Code`). |
| `State`, `DocumentDate` | `varchar(8)`, `date` | no | As in the typed row. |
| `PostedAt` | `datetimeoffset(3)` | yes | As in the typed row. It tells a draft from an open document. |

- **Indexes:** (`State`, `DocumentDate`), (`DocumentDate`), and (`DocumentDate`) where `State = 'Draft'`. The first and
  the last include `PostedAt`.
  - The last serves the two statements that Core writes in SQL: the unfinished documents, below, and the reminder of
    §5.7.
  - The lists use the first. Queryex sends each value as a parameter (spec 0008 §13.1), and SQL Server uses a filtered
    index only for a value that stands in the text.
- **Operations.** The stack has `StackOperations.Read` and no more. Default order: `DocumentDate desc, Id desc`.
- **Always equal.** The platform keeps the row equal to the typed row, in the same transaction (spec 0037 §C.3).
- **A record that points to a document** of any type uses `[References(typeof(Document))]`. Whoever may read that
  record sees these columns of the document: `[RelatedSelect("Id,Type,Code,DocumentDate,State,PostedAt")]`.

**Unfinished documents.** Whoever closes a month needs to know which of its documents are drafts or open. A service
answers that for a range of document dates:

```csharp
public interface IDocumentDirectory // scoped; one round trip
{
    // from and to included; types: entity names, or null for all
    Task<UnfinishedDocuments> UnfinishedAsync(DateOnly from, DateOnly to, IReadOnlyCollection<string>? types = null);
}
public sealed record UnfinishedDocuments(
    IReadOnlyList<Document> Rows, // the first 200 that the caller may read, by document date and id
    IReadOnlyList<UnfinishedDay> Days); // the document dates that have any
public sealed record UnfinishedDay(DateOnly Date, int Drafts, int Open, // never closed; open for changes
    int Hidden); // how many of these the caller may not read
```

**Example —** On 14 June there are three drafts, and the caller may read two of them. The day has `Drafts` 3,
`Open` 0 and `Hidden` 1, and `Rows` holds the two.

### 3.3 Files, snapshots and series

**`core.DocumentFile` → `core.DocumentFiles`** holds one row per file of a document. It is a child of
`core.Document`, and `[TableType]`:

| Column | Type | Null | Rules |
|---|---|---|---|
| `DocumentId` | `int` | no | `[ParentKey]`. |
| `FileId` | `int` | yes | `[WriteOnce, BlobReference("document-file")]` (spec 0017 §2.3). Never empty, never changed: another file is another row. |
| `Caption` | `nvarchar(255)` | yes | |
| `IsRemoved` | `bit` | no | True for a file of the last closing that was removed on an open document. It goes at the next closing (§8.1). |
| `AddedAt`, `AddedById` | `datetimeoffset(3)`, `int` | no | `[ServerOwned]`. |

- **`FileId`** is nullable in the table because every blob reference is, so it carries no `[Required]`. A Save refuses
  a new row without it, with the code `Required` at its path, such as `files[0].fileId`.
- **`AddedAt`** tells which files belong to the last closed version: those added no later than `PostedAt` (§5.4). A
  transaction has one time (spec 0037 §E.2). So a file that comes with "Save and close document" has the time of that
  closing, and belongs to it. Times are compared to the millisecond.

**`core.DocumentSnapshot` → `core.DocumentSnapshots`** keeps the last closed version of each open document (§5.4).
It is a table without a stack, which one `[TableWriter]` writes (spec 0037 §A.1). None of its columns is null:

- `Id int` — the document's id, so there is one row per open document;
- `Body nvarchar(max)` — the closed document with the captions of its files, in the JSON of spec 0016 §3.1;
- `TakenAt datetimeoffset(3)`.

**`core.DocumentSeries` → `core.DocumentSeries`** holds the numbering of each document type (§4). It is
`[TableType]`, a stack with `Read | Save` and `McpExposure.ReadOnly`:

| Column | Type | Null | Rules |
|---|---|---|---|
| `Type` | `varchar(128)` | no | `[NaturalKey, WriteOnce]`. Entity name of the document type. |
| `Prefix` | `varchar(10)` | no | `[Unique]` across types. Same pattern as in `[DocumentType]`. |
| `Digits` | `tinyint` | no | 3 to 9. |
| `NextNumber` | `int` | no | `[ServerOwned]`. |
| `IsUsed` | `bit` | no | `[ServerOwned]`. True once a number was given. |

## 4. Numbers

A missing number raises the question of what became of the paper. So the numbers of a type have no gaps, also when
a save fails.

### 4.1 Rules

- A document gets its number at its first Save, closed or not.
- The number never changes and is never used again. A canceled document keeps it.
- Each type has one series, which does not restart by year.
- The code is the prefix, a dash and the number padded to `Digits`. After `SV-9999` comes `SV-10000`.
- A Save that fails uses no number.

**Example —** The next number is 501. Omar Haddad's save names an unknown customer and is refused. Farah saves
`SV-0501` and cancels it. Then she and Omar save at the same moment, and get `SV-0502` and `SV-0503`.

### 4.2 Giving the number under load

All new documents of a type take their number from the same series row. The save that draws a number holds this row
until it commits, and the next one waits. So a Save draws the number as late as it can. The picture shows the last
two saves of the example:

```mermaid
sequenceDiagram
    participant F as Farah's save
    participant S as Series row
    participant O as Omar's save
    F->>F: rows, hooks, enlisted writes
    O->>O: rows, hooks, enlisted writes
    F->>S: draw 502, lock the row
    O->>S: draw, and wait
    F->>F: history, directory copy, post-check, read-back
    F->>S: commit, free the row
    S-->>O: 503
    O->>O: the same last steps, then commit
```

- **A Save draws the number last:** after its hooks, its enlisted writes and `OnPersist` (`AppendLast`, spec
  0037 §C.3). Only the history, the directory copy, the post-check and the read-back (spec 0015 §6.9) follow. A
  second Save of the type waits only for that part of one round trip.
- **Until the number is drawn,** the new row holds number 0 and a placeholder code made from its id. For the id
  5012 it is `~5012`.
- **Save and close of a new document in one step** draws it earlier: right after the rows of the save, before any
  statement of a hook or of an enlisted write. It is copied into the directory at once, so that these statements
  find it.
- **Another row that stores the number,** such as an invoice's tax record, is written when the document is closed. Its
  statement reads `Code` from `core.Documents` by id, because C# learns the number only after the commit. In the hook of
  a plain first Save it would find the placeholder.
- **Many new documents in one save.** One `UPDATE` of the series row takes the numbers of all new documents of the
  type, in payload order.
- **Several types in one save** are drawn in ordinal order of `Type`, so two such saves cannot deadlock.

### 4.3 Series rows, and continuing an older series

Nobody creates a series by hand. The migrator adds it, and an administrator may adapt it until the first document
is saved.

- **When.** On every `migrate` and `provision`, before the provisioning steps, the migrator adds a series row for
  each registered type that has none. It takes the values that the type declares. From then on the page of §4.4
  decides them.
- **A prefix that another series already holds** gets the first free digit behind it: `PV` becomes `PV2`. The
  migrator's report warns.
- **To continue the numbers of an older system,** the first number is the highest one used there, plus one. It is
  declared (§2.3), or typed on the page.

### 4.4 The page "Document numbers"

One page shows all series. It stands in the Administration section at order 45, made from the stock list and
details pages.

- **List.** Document type, Prefix, Digits, Next number and Used, sorted by type. It has neither New nor Delete.
- **Details.** Two fields: Prefix, with the hint "2 to 10 capital letters or digits, the first a letter", and
  Digits. Two texts: Next number and Next document (المستند التالي), such as 501 and `SV-0501`.
- **"Set first number…"** asks for a whole number, 1 or more, and runs the action `start-at { number }`.
- **Rights.** `Read` on `core.DocumentSeries` shows the page. `Save` allows Edit and
  "Set first number…", until a number was given.
- **Once a number was given,** Edit and the button are disabled. A line above the fields gives the reason: "This
  numbering is in use, so its prefix, digits and next number can't be changed any more."
- **A prefix that belongs to another type,** in its series row or in its declaration in code, is refused.

**When the first document and a change of its series meet,** the first to lock the series row wins. `IsUsed` is
tested again under that lock:

- The change came first: the document waits, and takes the new values.
- The document came first: the change is refused. "A document of this type was saved in the meantime. The next one
  is `SV-0502`, so prefix, digits and first number can't be changed any more."

## 5. States and actions

This section says what each action does, and what happens when two people work on one document.

### 5.1 The states

A document is a draft until somebody closes it. A mistake found later is corrected by opening the closed document,
changing it and closing it again. Cancel ends its life, from every other state.

```mermaid
stateDiagram-v2
    direction LR
    state "Open for changes" as Open
    [*] --> Draft: first Save
    Draft --> Closed: Close
    Closed --> Open: Open
    Open --> Closed: Close, or Discard changes
    Draft --> Canceled: Cancel
    Closed --> Canceled: Cancel
    Open --> Canceled: Cancel
```

- **"Open" is not a value of `State`.** Opening turns a closed document back into a `Draft`. Its `PostedAt` stays
  filled, and this tells it from a draft (§1). Nothing looks into the ledger for that, because some types post no
  entries.
- **It has one label,** "Open for changes" («مفتوح للتعديل»), on its page, in lists and in the column State of an
  export. "Draft" is only for a document that was never closed.
- **It still counts,** as it was last closed (§5.4). So a rule that asks whether a document counts asks whether it is in
  force (§1), and never for `State = 'Closed'`.

### 5.2 Operations

The column Refusals leaves out the prefix `Document.` of the codes in §11.

| Operation | From → To | Right | What it does | Refusals |
|---|---|---|---|---|
| Save | new → draft; editable → same | `Save` | Stores the content. Gives the number the first time. | `NotEditable`, `TypeRetired`, wrong data |
| `close` | draft or open → closed | `Post` | Runs the checks. Fills `PostedAt` and `PostedById`, drops removed files and the snapshot. | `AlreadyClosed`, `Canceled`, what is missing |
| `open` | closed → open | `Post` | Stores the snapshot. Nothing else changes. | `NotClosed`, `AlreadyOpen`, `Canceled` |
| `discard` | open → closed | `Post` | Brings back the last closed version (§5.4), and drops the snapshot. | `NotOpen` |
| `cancel` | draft, closed or open → canceled | `Post` | Takes a reason. Fills `CanceledAt` and `CanceledById`, drops the snapshot. | `Canceled`, no reason |
| `cancel-draft` | own draft → canceled | `Save` | The same, for a draft that the caller created. | `NotOwnDraft`, `Canceled` |
| `missing` | no change | `Read` | Answers what is missing in one document (§6.2). | |
| `paper` | no change | `Read` | Answers what to print. Of an open document it is the last closed version. | |
| `assign` | editable, no change | `Read` | Hands the document to a colleague, with a note. | `NotEditable`, `AssigneeCannotRead` |

**Close and Cancel**

- **Close with unsaved changes** saves and closes in one transaction, for a new document too (spec 0037 Part J). When
  closing is refused, nothing is saved.
- **Cancel always asks a reason,** also for a draft. The reason has 1 to 500 characters. It is kept in the history
  (spec 0039 §6.4), not on the document.
- **Cancel is final.** Whoever needs the document again makes a new draft with Copy (spec 0042 §4.5).
- **Cancel of an open document** first brings back the last closed version (§5.4). Files added since stay, because
  they may be the reason.
- **A draft of one's own** can be canceled with the right to `Save` alone. `cancel-draft` takes only a document that
  the caller created and that was never closed. The page sends it when both hold and the user has `Save`. In every
  other case it sends `cancel`.

**`paper`** takes up to 100 documents. The type's own print function draws what it answers (spec 0042 §4.6):

- the content of each document, with a mark: `draft`, `canceled`, or `none` for a document in force;
- the related rows of all of them.

**`assign`** takes a user and an optional note, for up to 100 documents (spec 0028 §3).

- **Only a draft or an open document** can be assigned. The state is tested under the row lock, so a document that
  somebody closes at the same moment is refused. To point a colleague to a closed document, a user mentions them in a
  comment (spec 0040 §6).
- **The caption** of the assignment is the code. The note is a comment, and the assignment refers to it
  (`core.Assignments.CommentId`, spec 0040 §7).
- **It changes no version** and writes no history event.
- **The assignee** needs `Read` on the type. Whether a filter on that right covers the document is not tested.
- **Closing, discarding and canceling clear it:** they complete the open assignment of the document (spec 0028 §2.3).

**In the history** each transition is one sentence with the person in it. Core has these texts as `History_<action>`
(spec 0039 §8.3). The English ones are "{actor} closed it", "{actor} opened it for changes", "{actor} discarded the
changes" and "{actor} canceled it". The Arabic verb follows the person, and its ending the noun of the type (spec 0037
Part W):

| Action | Noun of the type | A woman | A man | Gender not known |
|---|---|---|---|---|
| `close` | masculine (سند) | سارة أحمد أقفلته | عمر حداد أقفله | أُقفل بواسطة عمر حداد |
| `close` | feminine (فاتورة) | سارة أحمد أقفلتها | عمر حداد أقفلها | أُقفلت بواسطة عمر حداد |
| `open` | masculine | سارة أحمد فتحته للتعديل | عمر حداد فتحه للتعديل | فُتح للتعديل بواسطة عمر حداد |
| `open` | feminine | سارة أحمد فتحتها للتعديل | عمر حداد فتحها للتعديل | فُتحت للتعديل بواسطة عمر حداد |
| `discard` | either | سارة أحمد تجاهلت التعديلات | عمر حداد تجاهل التعديلات | جرى تجاهل التعديلات بواسطة عمر حداد |
| `cancel`, `cancel-draft` | masculine | سارة أحمد ألغته | عمر حداد ألغاه | أُلغي بواسطة عمر حداد |
| `cancel`, `cancel-draft` | feminine | سارة أحمد ألغتها | عمر حداد ألغاها | أُلغيت بواسطة عمر حداد |

### 5.3 The service

One class carries the operations of §5.2. A type uses `DocumentService<T>` as it is, or derives from it and
overrides a hook.

```csharp
public class DocumentService<T>(IEntityPipelineFactory factory, DocumentServices services)
    : EntityService<T>(factory) where T : DocumentEntity, new()
{
    // every transition: RequiresVersions = true, Attempts = 3, LoadChildren = true, Mcp = McpExposure.Hidden
    [EntityAction("close", Action = "Post", WithSave = true, PreCheck = false, PostCheck = true, MaxIds = 100, …)]
    public virtual Task CloseAsync(ActionContext<T, int> context);
    // open, discard: as close, with MaxIds = 1 and without WithSave
    // cancel: as close, without WithSave, with CancelArguments
    // cancel-draft: Action = "Save", MaxIds = 100, with CancelArguments; its right is judged on the draft as it stands
    // missing and paper: "Read", LoadChildren = true, Mutation = false, Idempotent = true
    [EntityAction("missing", SingleTarget = true, …)]
    public Task<DocumentMissing> MissingAsync(ActionContext<T, int> context);
    [EntityAction("paper", MaxIds = 100, …)]
    public Task<DocumentPapers<T>> PaperAsync(ActionContext<T, int> context);
    [EntityAction("assign", Action = "Read", MaxIds = 100, Destructive = true)] // Destructive: §10
    public Task AssignAsync(ActionContext<T, int> context, AssignDocumentArguments arguments);

    // the hooks of a type, empty here; likewise OnOpenAsync and OnDiscardAsync
    protected virtual Task OnCloseAsync(ActionContext<T, int> context);
    protected virtual Task OnCancelAsync(ActionContext<T, int> context, CancelArguments arguments);
    protected virtual Task OnPaperAsync(ActionContext<T, int> context, IReadOnlyList<DocumentPaper<T>> papers);
    protected virtual DocumentLimit? LimitOnRecord(T document); // for the extra `document`; null: no limit
    protected T? LastClosed(T document); // the last closed version (§5.4)
}

public sealed record CancelArguments { [Required, MaxLength(500)] public string? Reason { get; init; } }
public sealed record AssignDocumentArguments(
    [property: EntityRef("core.User")] int AssigneeId, [property: MaxLength(4000)] string? Note);
public sealed record DocumentPapers<T>(IReadOnlyList<DocumentPaper<T>> Papers, RelatedEntities Related);
public sealed record DocumentPaper<T>(int Id, string Mark, T Document);
public sealed record DocumentLimit(DocumentEditLimit Limit, string Code); // §8.1
public sealed record DocumentFacts(int Id, DocumentEditLimit Limit, string? LimitCode,
    RecordPerson? OpenedBy, DateTimeOffset? OpenedAt); // the extra `document`; RecordPerson: spec 0039 §8.1
```

**A service of a module's own** may derive from `DocumentService<T>`, as that of the ledger does (spec 0049 §3.4). The
module references `Tellma.Core.Abstractions` and never `Tellma.Core`. So its service reaches what stands in
`Tellma.Core.Documents` through interfaces only:

- `DocumentServices` carries these interfaces. It is scoped, and the platform registers it.
- A derived service passes it on to the constructor of its base.

**The settings of a transition**

| Setting | What it means |
|---|---|
| `WithSave` | On `close`: it can run together with a Save, in one step (spec 0037 Part J). |
| `RequiresVersions` | Every call names the version that the user saw (§5.5). |
| `Attempts = 3` | When a figure has moved (§1), the server runs the operation again, up to three attempts in all. |
| `LoadChildren` | The document arrives with its lines and files (spec 0015 §2.3). |
| `PreCheck`, `PostCheck` | On `close`, `open`, `discard` and `cancel`: the filter of the right `Post` is judged on the document as the action leaves it, not before (§9). |
| `Mcp = McpExposure.Hidden` | An assistant cannot call it (§10). |

**The reason, and the answers**

- **The reason of a Cancel** is the only argument of a transition. It holds for every document of the call.
- **A choice at a transition** is always the answer to a question (§6.2). It belongs to one document, such as the
  posting date of spec 0049, and the code that asks applies it. When a copy must not take over the property that it
  fills, the property is marked `[NotCopied]` (spec 0042 §4.5).

**Overrides and hooks**

- **An override of a transition** repeats its `[EntityAction]` unchanged, but for the text, and calls the base. It may
  add an attribute of another kind, such as `[TakesLock]` (spec 0037 §E.1).
- **The hook of a transition** shares the rounds of the checks. It writes into other stacks through `context.Host`
  (spec 0015 §13.3), and commits with the transition or not at all.
- **A hook that calls another system** calls `BeginExternalOperation` first (spec 0015 §11.2). It is then not run a
  second time (spec 0037 §F.2).
- **`OnPaperAsync`** fills values into the answer of `paper`, such as the customer's address of today on a draft. It
  stores nothing. It runs when the content and the mark of each document are known, and before the related rows are
  read. So the row behind a reference that it fills is in the answer too.
- **No override can lose a rule of this spec.** `Document<T>()` registers the rules as platform components (spec
  0015 §3.2), outside the service.
- **`RefuseOnRecord`** (spec 0015 §3.1) **and `LimitOnRecord`** only inform the page. An override of one of them
  calls the base for every case that it does not answer itself.

**The details extra `document`** (spec 0015 §5.3) holds one `DocumentFacts` for each document. It tells the page what
the row does not say, and adds no round trip:

- **`limit` and `limitCode`** are the answer of `LimitOnRecord` for a closed or an open document. A check enforces the
  limit (§8.1). A type with such a check overrides `LimitOnRecord` to answer the same, from the row or from what
  `ContributeDetails` read.
- **`openedBy` and `openedAt`** say who opened the document and when. They come from its last event `open` in the
  history (`IRecordHistory.LastAsync`, spec 0039 §8.1), and are null unless the document is open.

### 5.4 The last closed version

While a document is open, two versions of it exist: the one that was closed last, and the one that somebody is
changing. Other records rely on the first until the second is closed. So `open` keeps the first in the snapshot.

What becomes of the changes depends on how the document leaves this state:

| Part of the document | Close | Discard changes | Cancel |
|---|---|---|---|
| Fields and lines, and the captions of files of the last closing | stay as changed | back to the last closing | back to the last closing |
| Files of the last closing, marked as removed | gone | mark taken back | mark taken back |
| Files added since | stay | deleted | stay |
| State after it | `Closed` | `Closed` | `Canceled` |

**Reading it**

- **What is kept.** The snapshot holds the fields and lines, with their ids and their order, and the caption of each
  file. The files of that version are those with `AddedAt` up to `PostedAt`, marked as removed or not.
- **Code reads it as `LastClosed`** (§5.3, §6.1). For an open document this is the snapshot, for a closed one the stored
  row, and for a draft null.
- **Others see this version only.** Save changes the typed row of an open document, so no other record or rule
  takes figures from that row.
- **What closing wrote stays** while the document is open: its entries, or its rows in another table. So a list of what
  counts, such as the unpaid invoices, reads those and never `State`.
- **A type without entries** writes what others need, such as agreed prices, to a table of its own in
  `OnCloseAsync`, and removes it in `OnCancelAsync`.

**Going back to it**

- **`discard`** writes the version back and deletes lines added since. A line deleted since comes back with its old
  id (spec 0037 Part G), and the lines stand in the order of that version.
- **No check runs at `discard`.** The history keeps the changes, and shows them changed back.
- **The `[ServerOwned]` columns of the header are not brought back,** by Discard or by Cancel. They take no value that a
  client sends. The server may set one at a Save, such as `OnlyAssistant` (§3.1), or in an action, such as the time at
  which a tax platform accepted the invoice.
- **A record deleted since `open`** leaves its reference empty. A line that cannot do without that reference does not
  come back. Neither Discard nor Cancel stops on it.
- **After a later release,** a field that it added takes its default, and one that it dropped is skipped.

### 5.5 Two people, one document

Farah and Sara may have the same visit on their screens, and neither may overwrite or close the other's changes
unknowingly. So a Save and every transition carry the version that the user saw.

When a newer version is stored, the answer is a conflict. A Save that comes without a transition may then be sent again
as an *Overwrite*, which puts its content over the newer version. Before the server writes anything, it compares in
this order:

| Step | What it compares | When it differs |
|---|---|---|
| 1 | The version that the user saw with the stored one | 409 `concurrency-conflict`. Only a Save may then overwrite. |
| 2 | The state with the one that the operation needs | 422, such as `Document.NotEditable`. |
| 3 | In the transaction, under the row lock: the version again | 409, as in step 1. |
| 4 | Under the same lock, for an Overwrite: the stored version with the one that the server read before | The refusal is `moved` (§1): the server runs the Save again. |

- **Every transition, and every Save that is not an Overwrite,** goes through steps 1 to 3. Each Save and each change
  of state gives the document a new version, and so does the lock of a sales paper (spec 0055 §7.2). So step 3 finds
  whatever happened to the document since step 1.
- **An Overwrite** skips steps 1 and 3, and goes through steps 2 and 4. Step 4 finds what happened to the document since
  the server read it. The second attempt then works from the newer document, or answers `Document.NotEditable`.
- **The version is judged before the state.** So a Save meets the conflict also when somebody has closed or
  canceled the document since. Its Overwrite then answers `Document.NotEditable`.
- **Versions are compared, never users.** A second browser window of the same user is refused too.
- **What gives no new version:** a comment, an assignment, and draft entries that are worked out again by the night job
  or on a draft. "Work out again" on an open document gives it a new version, because it changes what closing will do
  (spec 0049 §5.3).

**The conflict** follows spec 0015 §8 and spec 0037 §H.1.

- Whoever may read the document is told who saved it, and when. The history shows them the same.
- A transition has no Overwrite, also when it comes with a Save (spec 0037 Part J). It is sent again with the newer
  version, once the user knows of it (§5.6).

**What an Overwrite does with lines and files.** The document becomes what the user sent. Only a file that this user
never saw stays:

| Since the version that the user saw, somebody | The Overwrite |
|---|---|
| deleted a line that the user sends | saves it as a new line, with a new id (spec 0037 Part G) |
| added a line | deletes it |
| deleted a file that the user sends | leaves it out, because its content was released |
| marked a file of the last closing as removed | takes the mark back, unless the user removed it too |
| added a file | keeps it (§8.1) |

Rows inside a line are treated like lines. So are rows that are not lines of the paper, such as payment dates.

**Example —** Farah has a draft with four lines of work on her screen, and changes line 2. Meanwhile Sara deletes line 3
and attaches a scan. Farah saves, learns of it and overwrites. The visit has the four lines of Farah's screen, in her
order and with her change in line 2. Line 3 has a new id. The scan is still there.

### 5.6 Many documents at once

From a list, many documents can be closed or canceled in one step.

- **How many.** `close`, `cancel` and `cancel-draft` take up to 100 documents of one type; `open` and `discard` take
  one. A longer list is refused before anything is read (`limit-exceeded`, 413; spec 0037 Part H).
- **Documents that post entries** have a second limit, on the entries that they write together (spec 0047 §7).
- **All or none.** The documents are one transaction. One refusal stops them all.
- **Errors name their document** by the path, such as `ids[2].works[0].hours`, and by the argument `document`, such
  as `SV-0815`.
- **A conflict names every document** that somebody else saved, with who and when (spec 0037 §H.2). To go on, the
  caller sends the versions just named, or leaves these documents out. A further change is a new conflict.
- **One reason** serves all documents canceled together.

**Example —** Farah selects 40 visits and closes them. `SV-0815` has no customer. None of the 40 is closed, and
the only error names that one.

### 5.7 The reminder of open documents

While a document is open, what others see of it may be out of date. Tellma never closes a document by itself. It reminds
the people who work on it.

**The setting** has the key `core.documents.remindAfterDays`. It is a `SettingKey<int?>` of the category `general` (spec
0013 §5.3), and takes 1 to 365 days. Any other number is refused with `Range`. Null, the default, means no reminder. The
field stands on the General tab of the settings page (spec 0032 §7.5), in the card "Documents" («المستندات»):

- "Remind about documents open for changes after … days"
- «التذكير بالمستندات المفتوحة للتعديل بعد … يوم»

The unit after the number is a message of its own, which follows the number: "1 day", "7 days", and in Arabic «7 أيام»,
«14 يومًا».

**The job** `core.open-documents` runs every morning (built-in schedule 8, `0 6 * * *`, in the company's time; spec 0020
§7.9). When the setting is filled, it does this:

1. It reads the open documents from the directory. The last event `open` in the history of each says since when it is
   open, and who opened it (`IRecordHistory.LastAsync`, spec 0039 §8.1).
2. It picks those that are due. A reminder is due on each multiple of the days. With 7, that is on days 7, 14, 21 and so
   on after the day of opening.
3. It looks at every day since its own last successful run, or at today alone when there is none. So a day on which it
   did not run is made up for, with one reminder for each document.
4. It tells two people: whoever opened the document, and whoever it is assigned to. When they are the same person, that
   person gets one notification.
5. It leaves out a person who is not active, and one who may not read the document. To know this, it reads the documents
   from the directory once more, in a scope of that person (spec 0011 §4.4).

**A repeat does no harm.** The notifications are written in the transaction that completes the job (spec 0020 §5.6), and
the job writes nothing before it. So when the connection is lost during the commit, either the job is done and the
notifications are there, or neither is and it runs again.

| Notification type `core.document-open` | Value |
|---|---|
| Category | `documents`, a category of this spec, labelled "Documents" («المستندات») |
| `Mutable` | true |
| `Severity`, `Toast` | `Info`, false |
| Target | `AnyTarget` (spec 0037 Part R): the document, which the inbox row and the email link open |
| `DedupKey` | `core.document-open:<document id>`, with `Replace`: a new reminder takes the place of an unread one |
| Arguments | `code`, `days` since the opening, `openedBy`, `openedAt`. The platform adds `openedByGender` (spec 0037 Part W). |

The title and the detail line (spec 0021 §2.4) have these texts. In Arabic the first sentence of the detail follows the
person who opened the document (spec 0037 Part W):

| | English | Arabic |
|---|---|---|
| Title | SV-0817 has been open for changes for 14 days. | المستند SV-0817 مفتوح للتعديل منذ 14 يومًا. |
| Detail, first sentence: a woman | Sara Ahmed opened it on 23 December 2026. | سارة أحمد فتحته في 23 ديسمبر 2026. |
| The same: a man | Omar Haddad opened it on 23 December 2026. | عمر حداد فتحه في 23 ديسمبر 2026. |
| The same: gender not known | Omar Haddad opened it on 23 December 2026. | فُتح بواسطة عمر حداد في 23 ديسمبر 2026. |
| Detail, second sentence | It stays open until somebody closes it or discards the changes. | يبقى مفتوحًا إلى أن يقفله أحد أو يتجاهل تعديلاته. |

- **The Arabic says «المستند»** for every type, so its words never depend on the noun of the type. The number of days
  takes its form from the count: «منذ يومين», «منذ 7 أيام», «منذ 14 يومًا».
- **Closing, discarding and canceling withdraw it** (spec 0021 §3.1), so nobody is reminded of what is done.

**Example —** The setting is 7. Sara opens `SV-0817` on 23 December and assigns it to Omar. Both are reminded on 30
December. On 6 January the server is down, so the run of 7 January reminds them, and says 15 days. On 9 January Sara
closes the document. The reminders go, and no other follows.

## 6. Checks, and what is missing

A draft may wait half filled, but a closed document must be complete. So Save refuses only wrong data, and lists
what else closing would refuse or ask.

### 6.1 The contracts

A check is a class that looks at a group of documents and reports what it finds. It is registered as in §2.3.

```csharp
[Flags] public enum DocumentStage { None = 0, Save = 1, Close = 2, Open = 4, Cancel = 8 }

public interface IDocumentCheck<T> where T : DocumentEntity
{
    DocumentStage Stages { get; }
    DateOnly InForceFrom => DateOnly.MinValue; // first and last document date that it judges
    DateOnly InForceTo => DateOnly.MaxValue;
    IReadOnlyList<string> Writes => []; // the members of T that its answers fill (§6.2)
    Task CheckAsync(DocumentCheckContext<T> context);
}
public sealed class DocumentCheckContext<T> where T : DocumentEntity
{
    public DocumentStage Stage { get; } // one stage per call
    public IReadOnlyList<DocumentUnderCheck<T>> Documents { get; } // those inside the check's dates
    public IContextLoader Loader { get; } // spec 0015 §7.2
    public RequestContext Context { get; }
}
public sealed class DocumentUnderCheck<T> where T : DocumentEntity
{
    public T Document { get; }
    public T? Before { get; } // as the previous Save left it; null when new
    public T? LastClosed { get; } // §5.4; loaded in round 1
    public void Refuse<TLine, TValue>(TLine line, Expression<Func<TLine, TValue>> at, string code,
        object? arguments = null);
    // also Refuse(at, …) for the header and Refuse(code, …) for the whole document
    // Missing(line, at, …), Missing(at, …): code defaults to "Document.FieldMissing"
    public void Warn(string code, object figures); // the yes covers these figures only (spec 0037 §I.1)
    public TAnswer? Require<TAnswer>(string code, object figures, TAnswer? proposed) // a value (spec 0037 §I.2)
        where TAnswer : class;
    public void Limit(DocumentEditLimit limit, string code); // §8.1; judged at Save and at Close
}
```

What a check may report about a document:

| Call | Meaning |
|---|---|
| `Refuse` | Something is wrong, on a line, on a field of the header or in the whole document. |
| `Missing` | A field that must be filled is empty. |
| `Warn` | Something is unusual. Whoever acts must say yes, and the yes covers these figures only. |
| `Require` | A value is needed for this document, such as another date. The check applies the answer (§6.2). |
| `Limit` | Only a part of an open document may change (§8.1). |

- **How checks run.** A check is resolved from the container. It never writes to the database, and never throws to
  refuse.
- **The same in advance.** The list of §6.2 runs the checks of the stage `Close`, as closing itself does. So a check
  reports the same in both.
- **In which order.** Checks that state `Writes` run first (§6.2). After them all others run at the same time. Together
  they use at most three rounds of the loader (spec 0015 §7.2).
- **Arguments and figures** are an anonymous object or a dictionary. They hold values of this document and of
  records that the caller may read. Of all other records, an answer gives no more than their count and their sum.
- **`DocumentFields<T>`** has `InForceFrom`, `Define`, `Needed`, `Hidden`, `Shown`, `Lines` and `When` (§2.2, §7).
  - `Needed`, `Hidden` and `Shown` take one property or several in a call.
  - `Lines` answers a `DocumentLineFields<TLine>`. It has `Needed`, `Hidden`, `Shown` and `Lines` again, so it reaches
    rows inside rows.
  - `When` answers a `DocumentChoiceFields<T>`, which has `Needed`, `Hidden` and `Shown`.

### 6.2 Which answer goes where

Wrong data stops a Save as it stops closing. Anything else lets the Save pass, and holds up only the closing:

| Found by | At Save | At Close |
|---|---|---|
| Wrong data: an unknown customer, a text too long, a refusal of a Save check | refused, 422 | refused, 422 |
| An empty needed field; `Missing` or `Refuse` of a Close check | saved, and listed | refused, 422 |
| `Warn` or `Require` | saved, and listed as a warning | asked, 409 `confirmation-required` |

- **Save needs only the document date,** and answers `Required` without it. It asks nothing. The page sends
  `include: ["missing"]`, and the Close checks then run as a preview.
- **All checks run,** and the same code at the same place is reported once. Warnings are asked only when nothing is
  refused, all in one answer.
- **At Open and Cancel** a check may refuse, warn or ask, exactly as at Close.

**A question that needs a value** (spec 0037 §I.2) is a warning whose yes may carry one. The request is sent again with
the answers, each under the id of its document. So two documents may get two dates.

- **`Require` returns** null while nobody has answered. After that it returns the value that the user gave, or the
  proposal when the user only said yes.
- **The check that asked applies the answer:** it sets the value on its document, and the action saves it.
- **`Writes` names the members that it sets.** The platform runs such checks before the others. So every other check
  judges the document with the answer in it.

**Example —** Farah saves a visit with 17 hours and a second line without hours. The answer holds one
`DocumentMissing` with two `DocumentFinding`s, whose `kind` is `Missing`, `Refusal` or `Warning`:

```json
"extras": { "missing": [ { "id": 5012, "limit": "None", "limitCode": null, "findings": [
  { "kind": "Missing", "path": "works[1].hours", "code": "Document.FieldMissing",
    "arguments": { "property": "Hours", "line": 2 }, "message": "Hours is missing in work line 2." },
  { "kind": "Warning", "path": null, "code": "Acme.SiteVisits.LongVisit",
    "arguments": { "hours": "17.00" }, "message": "This visit took 17 hours." } ] } ] }
```

She closes the visit all the same and is refused. Then she fills in 1 hour for the second line, and closes again:

```mermaid
sequenceDiagram
    participant P as Farah's page
    participant S as Server
    P->>S: Save, include missing
    S-->>P: saved, with the two findings
    P->>S: Close
    S-->>P: 422, hours is missing in work line 2
    P->>S: Save and close, with 1 hour in work line 2
    S-->>P: 409, this visit took 18 hours
    P->>S: the same request, with her yes
    S-->>P: closed
```

**Who gets the list, and when**

- **The extra `missing`** comes only with a Save that asks for it, and adds no round trip. An import and an
  assistant's save do not ask for it.
- **Its declaration** in the service is `[DetailsExtras("missing", On = ExtraOperations.Save)]` (spec 0037 §P.6).
  So a read or an action that asks for it is refused with 400.
- **The action `missing`** works the same list out for one editable document. It is never stored.
- **The list is for whoever can act on it.** It is empty for a caller who has no right `Post` on the type, and no
  `Save` that covers the document.

**A refused closing** answers every `Missing` and `Refusal` of that list with the same `code`, `arguments` and
`message`. The `path` stands below `ids[0]`, or below `entity` when it came with a Save. The page fills its list from
this answer (spec 0042 §5.1).

### 6.3 Built-in checks, both at Close

- **Needed fields.** Every field that is needed at the document's date and under its choices (§7) must be filled.
- **No paper.** On a type with `ExpectsPaper`, such as a purchase invoice, the check warns with `Document.NoPaper`
  when the document has no file and an assistant created it (source `Agent`, spec 0039 §7.2).

## 7. Fields that depend on the date or on a choice

What a paper must hold may change from a day on, as when a permit number is needed from 2027. A document is judged
by the rules of its own date. So a visit of December 2026 can be corrected in 2027 without a permit number.

It may also depend on a choice in the header. One type of document serves the start of a purchase contract, a change of
its terms and its end, and each of the three needs other fields (spec 0053 §4.1).

**Which fields**

- `DocumentFields<T>` names the **needed** and the **hidden** fields of the header and of each kind of line. Any
  other field is shown and may stay empty.
- **`Shown`** makes a field ordinary again. It takes back a `Hidden` or a `Needed` that came before it, in the same
  class or in that of an earlier feature. `Needed` likewise takes back a `Hidden`.
- The class in force is the one with the latest `InForceFrom` on or before `DocumentDate`.
- **Each class is read once,** at startup, from an instance made by its constructor without parameters.
- **A column that a distribution adds** (spec 0037 Part K) is named by a cast to the registered class:
  `Lines(x => x.Lines).Needed(l => ((AcmePurchaseInvoiceLine)l).ProjectNumber)`.
- **Features stack.** When several features (§1) register classes for one type, each feature has its own class in
  force. These apply in feature order, and the last word on a field wins. So a distribution adds one needed field,
  and the module's classes stay in force.

**Under a choice.** What follows a `When` holds only while a column of the header has the value named. This is a part of
the fields class of a purchase contract:

```csharp
Needed(x => x.SupplierId);
When(x => x.Step, ContractStep.Start).Needed(x => x.CurrencyId).Hidden(x => x.Reason, x => x.Changes, x => x.Ends);
When(x => x.Step, ContractStep.End).Needed(x => x.Reason).Hidden(x => x.CurrencyId, x => x.Lines, x => x.Changes);
// likewise for ContractStep.Change
```

- **What it asks.** Every voucher needs its supplier. One that starts a contract also needs a currency, and has no
  reason and no tabs for changes and ends. One that ends a contract needs a reason, and has no currency and no tabs for
  lines and changes.
- **The column** is an enum column of the header. While it is empty, no `When` on it holds.
- **It names fields of the header,** and in `Hidden` and `Shown` also whole collections.
- **It combines with a date.** A class that starts later may have a `When` too.
- **The last word wins** within a class as well: its calls apply in the order in which they are written, each `When`
  only while its value holds.

**What it means for a document**

- **A hidden field that holds a value** is shown on that document, may be cleared, and never stops closing. The same
  holds for a hidden collection that has rows.
- **A type that must not have such rows** adds a check of its own, because hiding a collection refuses nothing.
  Contracts do so with `Trade.WrongStep` (spec 0053 §4.1).
- **A new value in a hidden field** is refused at Save (`Document.FieldNotInForce`). A value that was there before the
  date or the choice changed is accepted.
- **A line without any value** is not judged, and the page does not send it.

**What the server and the page do with it**

- **Startup refuses:**
  - two classes of one feature that start on the same day;
  - classes of the type's own feature, when none of them holds from the first date on;
  - a cast to a class that `UseEntity` did not register;
  - a `When` on anything but an enum column of the header.
- **A type without any class** needs only its date.
- **The client metadata** of every document type has the member `document` (spec 0042 §6.1). It holds `retiredFrom`,
  `expectsPaper` and, per start date, the needed and the hidden paths, such as `works.hours`. Beside them stands what
  each value of a choice changes. The features are already stacked. `tellma_describe` answers the same.
- **When the user changes the date or the choice,** the page follows at once. After another choice it also empties the
  header fields that it hides. After another date it keeps them, because a date is often corrected (spec 0042 §6.1).

## 8. Files and lines

### 8.1 Files

A file is the evidence behind a document, such as the signed visit report. In a draft it comes and goes freely.
After the first closing, the state and the limits decide.

- **A file belongs to the document,** never to a line. The page uploads it, and the Save attaches it (spec
  0017 §4.1).
- **What is accepted.** The kind `document-file` has the `Attachment` preset: office files, PDF, images, text and
  ZIP, up to 100 MiB each, recognised by content (spec 0017 §2.4). `contribution.BlobKind` changes it.

This table says when a file may be added or removed. The limits in it are explained below.

| The document is | Add a file | Remove a file |
|---|---|---|
| Draft | yes | yes, at once and without a trace |
| Open | yes | yes: a file of the last closing is gone at the next closing, one added since at once |
| Open, limit `KeepFiles` | yes | only a file added since the last closing |
| Open, limit `FilesOnly` | yes, and nothing else may change | only a file added since the last closing |
| Closed or canceled | no | no |

- **Removing** means that the payload leaves the file out, or sends it with `isRemoved: true`.
- **On an open document** a file of the last closing is only marked `IsRemoved`, and `false` takes the mark back.
- **What closing, discarding and canceling do** with the files stands in the table of §5.4.
- **In an Overwrite** (§5.5) a file whose `AddedAt` is later than the `modifiedAt` of the payload stays, although the
  payload leaves it out. Without a `modifiedAt`, every file that is left out stays.

**History.** From the first closing on, the history shows each file added or removed, with who and when. Before it,
a removed file leaves no trace.

- Each is a change `Files[id]` with the file's name, passed to `IRecordHistory.Note` (spec 0039 §6.4).
- A mark taken back is reported as the file added again.

**Limits.** A check may set a `DocumentEditLimit { None, KeepFiles, FilesOnly }`, which says what may still change.

- **`KeepFiles`** keeps the files of the last closing. A module uses it for a closed month.
- **`FilesOnly`** also stops every change but to files. Another order of the lines is such a change, because the paper
  prints them in their order. A module uses it for an invoice that a tax platform has accepted.
- **Under both,** the caption of a file of the last closing cannot change either. The refusal is
  `Document.FilesKept`, as for removing the file.
- **When checks set several,** the strictest holds, and its code is the `reason` of the refusal.
- **Limits are judged at Save and again at Close,** against the last closed version, because a month may have been
  closed in between.
- **The page** reads the limit in the extra `document` (§5.3).

### 8.2 Lines and their order

People name a line by its place on the paper, and other records name it by its `Id`.

- **The place** is the `Ordinal` of `DocumentLineEntity` (§3.1). The server writes it at each Save: 1, 2, 3… in the
  order in which the lines were sent (`[ReadOrder]`, spec 0037 §B.2). So a user may insert, paste and delete lines at
  any place.
- **The `Id` never changes.** Entries, links and the history find a line by its `Id`, and never by its place.
- **People read** "Line 3". In a document with several kinds of line the kind stands before the number, as the label of
  the line's entity gives it: "Work line 3" («بند الأعمال 3»).
- **A link to a line** names the collection and the `Id`: `/42/site-visits/5012?child=Works:8812` (spec 0031 §14).

**Example —** A visit has the work lines 1, 2 and 3. Farah deletes the second and puts a new one on top. The new line is
now 1, the one that was first is 2, and the last is still 3. Both have kept their `Id`.

## 9. Rights

The rights of a document type are `Read`, `Save` and `Post`, as §5.2 names them. `Post` covers closing, opening,
discarding and canceling. Whoever has `Save` may edit a draft of somebody else, and a document that somebody else
opened.

- **`Read`** covers the files, the history, printing and the export. `Save` and `Post` include it (spec 0014 §5.2).
- **Each right takes a filter** over the type's own fields: `CreatedById = me()`, or
  `DocumentDate >= addDays(today(), -30)`.
- **The filter of `Post` is judged on the document as the action leaves it,** in the transaction and not before (spec
  0037 §H.1). This holds for `close`, `open`, `discard` and `cancel` on every type, also on one that posts no entries.
  - The filter `State = 'Closed'` lets a user close and discard, but not open or cancel.
  - A filter on a day that closing itself sets is judged on that day.
- **The filter of `Save`** is judged for `cancel-draft` on the draft as it stands.
- **The directory has no rights of its own** (spec 0037 §C.5). Its list shows the rows whose typed document the user
  may read. Through a record that points to it, a document shows the columns that §3.2 names.

**Whoever opens need not edit.** Sara has `Post`, and not `Save`. She opens an invoice and assigns it to Omar, who has
only `Save`. He edits it and assigns it back, and she closes it.

**When the right to close or cancel is missing,** the answer is 403 `forbidden`: the caller has no such right, or its
filter does not admit the result. On a draft or an open document the page then offers to forward it to a colleague. It
suggests whoever opened the document, from the extra `document` (§5.3). Spec 0042 §4.2 has the window and its texts.

## 10. Assistants

An assistant prepares a document. Only a person makes it final.

- **What it can do.** Over MCP an assistant can query, read, save drafts, edit an open document, and call `missing`
  and `paper`, with the general tools of spec 0016 §11.5.
- **What it cannot do.** The transitions of §5.2 are hidden from it, and it has no tool to upload a file (spec 0016
  §11.8).
- **After a yes of the user** it can also write a comment, marked as written by an assistant (spec 0040 §5.3), and
  call `assign`. The user confirms each of these first, because a colleague reads the words as the user's own.
- **What it is told.** `tellma_describe` answers the type, its states and the fields of §7.
- **Its text for Save** ends, on every type, with that of `[SaveDescription]` on `DocumentEntity` (spec 0037 Part V):
  "Then call the action `missing`. Fill in what the paper or the user states, and ask the user about the rest. Only a
  person can attach a file."

## 11. Errors

Texts are in the resources of core. No message names a record that the caller may not read (§6.1).

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `Document.NotEditable` | 422 | Save, `assign`, or `work-out` of the ledger (spec 0049 §4.1), on a closed or canceled document | `document`, `state` |
| `Document.TypeRetired` | 422 | A new or changed document date on or after `RetiredFrom` | `from` |
| `Document.FieldNotInForce` | 422 | A new value in a hidden field (§7) | `property`, `date`; where a choice hides it `property`, `choice`, `value` |
| `Document.FieldMissing` | 422 | Closing with a needed field empty | `property`, `line` |
| `Document.AlreadyClosed`, `.NotClosed`, `.AlreadyOpen`, `.NotOpen`, `.Canceled` | 422 | A transition from another state than its own (§5.2) | `document` |
| `Document.NotOwnDraft` | 422 | `cancel-draft` on a closed or an open document, or on another user's draft | `document` |
| `Document.AssigneeCannotRead` | 422 | `assign` to a user without any `Read` on the type | `assigneeId` |
| `Document.FilesKept` | 422 | Removing a file that a limit keeps or changing its caption, or closing with such a change | `reason` |
| `Document.LimitedToFiles` | 422 | Changing anything but files under `FilesOnly`, or closing with such a change | `reason` |
| `Document.NoPaper` | 409 | A warning at Close: the paper behind the document is not attached (§6.3) | `document` |
| `DocumentSeries.InUse` | 422 | Changing a series that has given a number | `type`, `next` |
| `DocumentSeries.InvalidPrefix`, `.PrefixTaken` | 422 | A prefix outside the pattern, or of another type | `prefix` |
| `DocumentSeries.NotCreatable` | 422 | Save of a new series row | `type` |
| `DocumentSeries.Missing` | 422 | The type has no series row, because the migrator has not run for it | `type` |
| `Required` | 422 | An empty document date, a new file row without `FileId`, a blank reason of a Cancel | the platform's |
| `MaxLength` | 422 | A reason above 500 characters | the platform's |
| `Range` | 422 | A first number below 1 in `start-at`, digits outside 3 to 9, or a reminder outside 1 to 365 days | the platform's |
| `limit-exceeded` | 413 | More than 100 documents in one call, or more than 100 files on a document | the platform's |

## 12. Startup, telemetry, performance, testing

The one thing to configure is the reminder (§5.7). The limits of 100 documents and 100 files are constants.

### 12.1 Startup check `core.documents`

It finds mistakes in the declarations before anybody saves a document. It refuses:

- a mapped `DocumentEntity` without `[DocumentType]` or `Document<T>()`, and two types with one prefix;
- a service that does not derive from the one of §5.3, or another action that takes a name of §5.2;
- an override of a transition whose `[EntityAction]` differs in more than its text;
- a prefix, digits, first number or date outside its limits;
- a document stack with `Delete` or `DeleteByQuery`, or with `SaveAttempts` below 3;
- the problems with fields classes that §7 lists;
- a check without a stage, with reversed dates, or whose `Writes` names something that is no member of the type.

### 12.2 Telemetry

- `tellma.documents.actions`: a counter by `document.type`, `document.action` and `crud.outcome`.
- `tellma.documents.check.duration`: the time in ms, by `document.check` and `document.stage`. A check slower than
  500 ms logs `DocumentCheckSlow`.

### 12.3 Performance

| Operation | Round trips | Target, 95th percentile |
|---|---|---|
| First Save, 50 lines | 1, or 2 when something must be loaded first | 150 ms |
| Save of an existing document, 50 lines | 2, at most 3 | 200 ms |
| `close`, 1 document of 50 lines | 2, at most 3 | 200 ms |
| `close`, 100 documents of 10 lines | 2, at most 3 | 2 s |
| First page across types, 1 million documents | 1 | 100 ms |
| The same, for a reader with a filter on every type | 1 | 2 s |
| Unfinished documents of one year, 1,000 of 1 million | 1 | 50 ms |

A first Save locks the series row for 3 ms. One type takes 200 first saves a second from 32 callers.

### 12.4 Testing

**Unit**

- Every operation against every state, a draft and an open document apart.
- The code of the numbers 7, 9999 and 10000.
- The class in force on 31 December 2026 and 1 January 2027, alone and under a second feature.
- A field and a collection under a `When`: for each value of the enum and for none, in a class that starts in 2027, and
  under a second feature that names the same field without a `When`.
- A field that a module hides and a second feature shows again, or needs. A field that is hidden and then needed in one
  class.
- A needed column of a registered line class.
- Each problem of §12.1.
- A service derived from `DocumentService<T>` compiles in a project that does not reference `Tellma.Core`.

**Integration: numbers**

- 32 callers try 1,000 first saves, and every fifth is made to fail. The 800 documents have the numbers 1 to 800.
- A new document saved and closed in one step, and an insert-only row that its hook writes, hold one code. When the
  step is refused, it uses no number.
- A first document that races an edit of its series gets the old prefix or the new one, never a mix.
- The prefix `PV` is taken when a second type declares it: its series gets `PV2`, and the migrator's report warns.

**Integration: states and versions**

- An Overwrite that races a Close, Cancel or Discard commits first, or answers `Document.NotEditable`.
- An Overwrite that races an Open answers `Document.NotEditable`, or commits after it. Either way the snapshot holds the
  closed version.
- The example of §5.5 comes out as written, also when Sara's save commits after the server has read the visit for
  Farah's Overwrite. A deleted line returns with the rows inside it, and a deleted file does not return.
- A Save with the current version and the id of a deleted line answers `Entity.NotFound`.
- A user adds a file, saves, removes it and overwrites Sara's newer version: the file is gone.
- A stale Save of a document closed since answers `concurrency-conflict`, its Overwrite `Document.NotEditable`.
- A user without any right on `core.User` reads in a conflict who saved.
- An export of a draft, an open, a closed and a canceled document has their four labels in the column State.
- `PostedAt` keeps its value through Open, Save, Discard and Cancel, and gets a new one at the next closing. After
  Close, Discard and Cancel of an open document the snapshot is gone.
- A visit is closed with 10 hours, then opened and saved twice with 8: a check at Close sees 10 in `LastClosed`.
- A filter on a value that closing sets is judged on that value, with and without a Save in the same step.
- A user may read all documents, and has `Post` with the filter `State = 'Closed'`. The user closes a draft and an open
  document, and discards. Open and Cancel answer 403, and nothing is written. Without that `Read`, a draft answers 404.
- A user with `Save` alone cancels their own draft. `cancel-draft` answers `Document.NotOwnDraft` for the draft of a
  colleague, and for their own document once it was closed and opened again.
- Cancel of an open document brings back a deleted line, a removed file and a changed caption, and keeps an added file.
- A file that was added with "Save and close document" is still there after Open and Discard.
- Discard works after a record that the closed version names was deleted, and after a release that added one field
  and dropped another. A server-owned column that an action filled on the open document keeps its value.
- Three lines are saved, then sent again with the second left out and a new one on top: they have the ordinals 1 to 3,
  and those that stayed have their ids. Discard brings back the deleted line with its id, and the old order.
- A draft of 30 June is moved to 5 July, on a type retired from 1 July: `Document.TypeRetired`.

**Integration: checks, files, other actions**

- The step of a saved contract changes. The old value of a field that this hides is accepted. A new one answers
  `Document.FieldNotInForce` with the choice, and on a visit of 2026 a new permit number answers it with the date.
- A check asks two of three documents for a value. Each answer reaches its own document and is stored, another check
  sees it there, and the third document stays as it is.
- A scan of an open document is marked as removed, and then a check sets `KeepFiles`. Close answers
  `Document.FilesKept`, and succeeds once the mark is taken back. The history shows both steps.
- Under `KeepFiles` and under `FilesOnly`, another caption of a file of the last closing answers `Document.FilesKept`:
  at Save, and at Close when the limit came later. The caption of a file added since can change.
- A file is added to an open document and removed again by the next Save. Its row is gone, and the history shows both.
- A new file row without `FileId` answers `Required`. An open document was closed with 100 files: a Save that leaves
  one out and adds another answers 413.
- Under `FilesOnly`, the same lines in another order answer `Document.LimitedToFiles`.
- The extra `document` shows a limit on a closed and on an open document.
- A draft that an assistant created and saved again has `OnlyAssistant`. A person saves it and changes no tracked field:
  the mark is gone, and a later Save of the assistant does not bring it back. A person's own draft never has it.
- A document is opened by Sara, closed, and opened by Omar: the extra `document` names Omar and the time of his opening.
  On the closed document both values are null.
- `assign` on a draft and on an open document: the version stays, and the note is a comment. Close, Discard, Cancel and
  `cancel-draft` each complete the assignment. A colleague without `Read` is refused.
- `assign` on a closed and on a canceled document answers `Document.NotEditable`, also when the document is closed while
  the call runs.
- `paper` of a draft, a closed, an open and a canceled document in one call answers the mark of each, and of the
  open one the hours that it was closed with. A value that `OnPaperAsync` fills is in the answer and not in the table.
- The unfinished documents of June are drafts and open ones only, counted by day, with the number of those that the
  caller may not read.
- The first page of each list, on the tab All (spec 0042 §10.1), reads its index without a sort.
- Beside 1 million closed documents of a type, each of the tabs Drafts and Open for changes takes at most 500 logical
  reads for its first page, with 20 such documents and with none.

**Integration: the reminder**

- The example of §5.7 comes out as written: both people on day 7, both on day 15, and nothing after the closing.
- The person who opened the document is also the assignee: one notification. Without an assignment, only the opener gets
  one.
- Nobody is told who is not active, or whose `Read` leaves the document out.
- A document that was closed and opened again counts from the second opening. Nobody is reminded of a draft.
- With an empty setting nobody is told. The values 0 and 366 answer `Range`.
- The connection is lost while the job commits, once before and once after the database has saved it: each person has
  the notification once.
- The Arabic text for a man, for a woman and for a person without a gender, and for 1, 2, 7, 14 and 100 days.

**Conformance** (`DocumentConformanceTests<T>` over spec 0015 §18.3). The test class of a type supplies:

- its harness (spec 0038 §8);
- `NewCompleteDocument(ordinal)`, a document that can be closed without a question.

If these documents stand on something else, such as the invoice that a credit memo names, the class overrides
`protected virtual Task PrepareAsync(IServiceProvider scope)`, and saves and closes it there. The suite calls this
method before each case, in the scope of a caller with every right on the type and the `AdditionalGrants` of the base
class.

The suite asserts:

- A Save with only the date succeeds. Every `Missing` and `Refusal` of its list equals an error of the Close that
  follows, in path, code, arguments and message, and no error is left over.
- Every operation of §5.2 is tried under `Read`, `Save` and `Post` in turn. Under `Save` alone the caller can
  cancel a draft of their own. A plain reader gets an empty `missing` list.
- An open document has the same limit in the extra `document` and in `missing`.
- Save and every transition refuse a stale version. One refusal among three documents changes none.
- Both cancels refuse a blank reason and one of 501 characters.
- Discard brings back every typed field, line, line id, ordinal, file and caption. The files table of §8.1 holds.
- A directory row equals its typed row after every operation, and is visible to the same users.
- The same rules hold under a service that overrides `ValidateAsync` and calls nothing.
- The transitions are hidden from MCP. Each writes a history event, and `assign` writes none.
- The text for Save in `tellma_describe` ends with the words of §10.

**Browser,** in English and Arabic: a visit from first Save to Cancel; the page "Document numbers".

## 13. Definition of done

- The pieces of §1 with their README files, and `acme.SiteVisit` in the reference distribution.
- Every rule of §4 to §11 has a test, on Windows and Linux. A suite checks the targets of §12.3.
- ARCHITECTURE.md is updated.

## Decisions record

| # | Decision | Reason |
|---|---|---|
| 1 | One table per type, plus a directory. | Fields, rights and pages differ by type. Files and other records have one table to point to. |
| 2 | A Save draws the number after its hooks and enlisted writes. | All savers of a type share the series row, so it is locked for the shortest time. |
| 3 | Many documents are one transaction. | Nobody has to find out which half of a list went through. |
| 4 | An open document is a `Draft` with `PostedAt` filled. | Three states are enough, and no rule has to ask the ledger, which some types never write. |
| 5 | The filter of `Post` is judged on the result. | A role can be allowed to close, and not to open or cancel. |

## Review flags

1. A draft may be nearly empty, because Save refuses only wrong data (§6.2).
2. An administrator can type the first number of a series until the first document (§4.4).
3. Cancel of an open document drops the changes made since it was opened, but not its new files (§5.2, §5.4).
4. A new type whose prefix is taken starts under another prefix unless somebody changes it (§4.3).
5. Whoever closes a month learns how many documents that they may not read are unfinished (§3.2).
6. Closing, discarding and canceling clear the assignment of the document without asking (§5.2).
