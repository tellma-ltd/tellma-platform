# Spec: Documents

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

A company works with numbered papers: an invoice, a voucher, a price list, a visit report. In Tellma each of them
is a *document*. All documents need the same things:

- a number, in a series without gaps;
- a draft that can wait half filled;
- a final state, and a way to correct a mistake;
- files, printed papers, checks, rights and a history.

This spec puts these things in core, so that a new document type is one entity, its lines and a few declarations.

Other specs that carry parts of this design:

- spec 0036 — the engine that makes PDFs.
- spec 0037 — the changes to the platform that documents need.
- spec 0039 and spec 0040 — the history of a document, and the panel with its comments, assignments and changes.
- spec 0042 — the pages.
- spec 0049 — the ledger: documents that post entries.

## Goals / Non-goals

**Goals**

- Numbers have no gaps, also when many people save at once.
- Save asks only for the document date, and says what else is missing.
- A closed document is corrected in place, and its last closed version counts until it is closed again.
- Nobody overwrites or closes another person's changes unknowingly.
- A document left open for changes is not forgotten.
- A kept printed file can be shown again exactly as it was made. No Save and no closing waits for printing.
- An assistant can prepare a document and cannot make it final.

**Non-goals**

- Entries and posting dates (spec 0049), and pages (spec 0042).
- Approval steps, deleting a document, and document types or print templates that users make themselves.
- A virus scan. §8.1 admits files by their content.

## 1. Placement and vocabulary

Documents belong to core, which every module and distribution builds on. Contract blocks are C# sketches with
normative names and shapes.

| Piece | Location |
|---|---|
| Entities, base classes, attributes, the calls of §2.3, contracts of §3.2 and §6 | `Tellma.Core.Abstractions.Documents` |
| `DocumentService<T>`, `DocumentServices`, the records of §5.3 | `Tellma.Core.Abstractions.Documents` |
| `DocumentPrint<T>`, `IDocumentPrints` and the records of §8.3 | `Tellma.Core.Abstractions.Documents` |
| `DocumentDirectory`, numbering, printing, built-in checks, the reminder (§5.7), texts, the startup check | `Tellma.Core.Documents` |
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
- *Template* — a class that makes one kind of printed paper from a document, such as its delivery note (§8.3).
- *Kept* — a template is kept when every file made from it is stored for good (§8.3).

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
    .Print<SiteVisit, VisitReportPrint>("visit-report", p => p.Languages("en", "ar").Kept()) // §8.3
    // a module's type: its series continues an older one, and one more field is needed
    .DocumentType<PaymentVoucher>(prefix: "PAY", firstNumber: 501) // also digits, retiredFrom, expectsPaper
    .DocumentFields<PaymentVoucher, AcmePaymentVoucherFields>();
```

What remains to write is the print template (§8.3), texts, a migration, a page layout (spec 0042) and a test class
(§12.4).

- **When declarations are not enough,** a service derived from `DocumentService<SiteVisit>` overrides a hook of
  §5.3 or adds an `[EntityAction]`.
- **When a class replaces another** by `UseEntity` (spec 0015 §2.1), the fields and checks registered for it hold, and
  so do those of each class that it replaced. Each of them sees the rows of the new class as its own type.

## 3. The model

Each document type has a table of its own. Core adds six tables that all types share. In the picture, a solid arrow is
a foreign key. A dotted one is a link without a key: the series and the prints know their type by name, and a snapshot
and its references have the id of their document.

```mermaid
flowchart LR
    N["core.DocumentSeries<br/>gives the number"] -.-> V["acme.SiteVisits<br/>one table per type"]
    S["core.DocumentSnapshots<br/>last closed version"] -.-> V
    R["core.DocumentSnapshotReferences<br/>records that it names"] -.-> V
    P["core.Prints<br/>kept printed files"] -.-> V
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
[SaveDescription("Attach the paper: …")] // for assistants; the whole text stands in §10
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

- **Comments and assignment.** `IAssignable` includes `ICommentable` (spec 0037 Part R). So every document takes
  comments, and can be handed to a colleague (§5.2).
- **The date of a draft** may lie ahead. A document that posts entries cannot be closed with a date after tomorrow
  (`LatestDay`, spec 0043 §8.1).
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

### 3.3 Files, snapshots, series and prints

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

**`core.DocumentSnapshotReference` → `core.DocumentSnapshotReferences`** lists the records that the last closed version
of an open document names, so that nobody deletes one of them (§5.4). It has no stack either, and the writer of the
snapshots writes it too. Its key is all three columns, and an index on (`Entity`, `RecordId`) serves the deletions:

| Column | Type | Null | Rules |
|---|---|---|---|
| `DocumentId` | `int` | no | The open document. |
| `Entity` | `varchar(128)` | no | Entity name of the record, such as `acme.Customer`. |
| `RecordId` | `bigint` | no | Its id. |

**`core.DocumentSeries` → `core.DocumentSeries`** holds the numbering of each document type (§4). It is
`[TableType]`, a stack with `Read | Save` and `McpExposure.ReadOnly`:

| Column | Type | Null | Rules |
|---|---|---|---|
| `Type` | `varchar(128)` | no | `[NaturalKey, WriteOnce]`. Entity name of the document type. |
| `Prefix` | `varchar(10)` | no | `[Unique]` across types. Same pattern as in `[DocumentType]`. |
| `Digits` | `tinyint` | no | 3 to 9. |
| `NextNumber` | `int` | no | `[ServerOwned]`. |
| `IsUsed` | `bit` | no | `[ServerOwned]`. True once a number was given. |

**`core.Print` → `core.Prints`** holds one row for each kept printed file. §8.3 says when one is made. The table is
`[InsertOnly]` and has no stack (spec 0037 Part A), so nobody can change or delete a row:

| Column | Type | Null | Rules |
|---|---|---|---|
| `Id` | `int` | no | |
| `EventId` | `bigint` | no | → `core.RecordEvents`, unique. The event `print` of the history says who made the file, when, and whether an assistant did. |
| `Resource` | `varchar(128)` | no | Entity name of the document type: `acme.SiteVisit`. |
| `RecordId` | `bigint` | no | The document. |
| `Template` | `varchar(64)` | no | Key of the template: `visit-report`. |
| `Language` | `varchar(10)` | no | `en`, `ar`. |
| `Version` | `varchar(40)` | no | Which version of the document the file shows (§8.3). |
| `FileId` | `int` | yes | `[BlobReference("print", ReadAccess = BlobReadAccess.ByRecord)]` (§8.3). Always filled, and nullable only because every blob reference is. |

- **Index:** (`Resource`, `RecordId`, `Template`, `Language`, `Id`). It finds the newest file of a template.
- **Two users who make the first file** at the same moment may leave two rows. Both files are right.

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
  declared (§2.3), or typed on the page. When the older documents themselves are loaded (spec 0047 §9), the load sets it
  by the same rule.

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
| `open` | closed → open | `Post` | Stores the snapshot and the list of the records that it names (§5.4). Nothing else changes. | `NotClosed`, `AlreadyOpen`, `Canceled` |
| `discard` | open → closed | `Post` | Brings back the last closed version (§5.4), and drops the snapshot. | `NotOpen` |
| `cancel` | draft, closed or open → canceled | `Post` | Takes a reason. Fills `CanceledAt` and `CanceledById`, drops the snapshot. | `Canceled`, no reason |
| `cancel-draft` | own draft → canceled | `Save` | The same, for a draft that the caller created. | `NotOwnDraft`, `Canceled` |
| `missing` | no change | `Read` | Answers what is missing in one document (§6.2). | |
| `print` | no change | `Read` | Makes a printed file, or gives the one that is kept (§8.3). | `NoSuchPrint`, `PrintDoesNotApply`, `PrintTooLarge` |
| `prints` | no change | `Read` | Lists the templates and the kept files of one document (§8.3). | |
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

**`assign`** takes a user and an optional note, for up to 100 documents (spec 0028 §3).

- **Only a draft or an open document** can be assigned. The state is tested under the row lock, so a document that
  somebody closes at the same moment is refused. To point a colleague to a closed document, a user mentions them in a
  comment (spec 0040 §6).
- **The assignee must be able to read each document.** The server tests this with the rights of that person, filters
  included, on those very documents (spec 0037 §R.3). When one fails, nothing is assigned: "Omar Haddad can't open 2 of
  these documents." For a single document it is: "Omar Haddad can't open this document." The answer also points to each
  document that failed.
- **The note is a comment,** and the assignment refers to it (`core.Assignments.CommentId`, spec 0040 §7). When one
  document is assigned, the note may mention other people. With several, a mention is refused
  (`Comments.MentionsInBulk`).
- **It changes no version** and writes no history event.
- **Closing, discarding and canceling clear it:** they complete the open assignment of the document (spec 0028 §2.3).

**In the history** each transition is one sentence with the person in it. Core has these texts as `History_<action>`
(spec 0039 §8.3, which also has the sentence of a kept print). The English ones are "{actor} closed it", "{actor} opened
it for changes", "{actor} discarded the changes" and "{actor} canceled it". The Arabic verb follows the person, and its
ending the noun of the type (spec 0037 Part W):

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
    // missing and prints: Action = "Read", LoadChildren = true, Idempotent = true
    [EntityAction("missing", SingleTarget = true, WithSave = true, Mutation = false, …)] // §6.2, "Check again"
    public Task<DocumentMissing> MissingAsync(ActionContext<T, int> context);
    [EntityAction("prints", SingleTarget = true, Mutation = false, …)]
    public Task<DocumentPrints> PrintsAsync(ActionContext<T, int> context);
    [EntityAction("print", Action = "Read", LoadChildren = true, MaxIds = 100, AllowWhenReadOnly = true, Long = true)]
    public Task<PrintAnswer> PrintAsync(ActionContext<T, int> context, PrintArguments arguments); // §8.3
    [EntityAction("assign", Action = "Read", MaxIds = 100, Destructive = true)] // Destructive: §10
    public Task AssignAsync(ActionContext<T, int> context, AssignDocumentArguments arguments);

    // the hooks of a type, empty here; likewise OnOpenAsync and OnDiscardAsync
    protected virtual Task OnCloseAsync(ActionContext<T, int> context);
    protected virtual Task OnCancelAsync(ActionContext<T, int> context, CancelArguments arguments);
    protected virtual Task OnPaperAsync(ActionContext<T, int> context, IReadOnlyList<DocumentPaper<T>> papers);
    protected virtual string? PrintVersion(T document); // §8.3; null: the time of the last closing
    protected virtual DocumentLimit? LimitOnRecord(T document); // for the extra `document`; null: no limit
    protected T? LastClosed(T document); // the last closed version (§5.4)
}

public sealed record CancelArguments { [Required, MaxLength(500)] public string? Reason { get; init; } }
public sealed record AssignDocumentArguments(
    [property: EntityRef("core.User")] int AssigneeId, [property: MaxLength(4000)] string? Note);
public sealed record DocumentLimit(DocumentEditLimit Limit, string Code); // §8.1
public sealed record DocumentFacts(int Id, DocumentEditLimit Limit, string? LimitCode, string? FinalCode,
    IReadOnlyList<string> Prints, RecordPerson? OpenedBy, // RecordPerson: spec 0039 §8.1
    DateTimeOffset? OpenedAt); // the extra `document`
```

**A service of a module's own** may derive from `DocumentService<T>`, as that of the ledger does (spec 0049 §3.4). The
module references `Tellma.Core.Abstractions` and never `Tellma.Core`. So its service reaches what stands in
`Tellma.Core.Documents` through interfaces only:

- `DocumentServices` carries these interfaces. It is scoped, and the platform registers it.
- A derived service passes it on to the constructor of its base.

**The settings of a transition**

| Setting | What it means |
|---|---|
| `WithSave` | On `close`: it can run together with a Save, in one step (spec 0037 Part J). On `missing`: §6.2. |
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
- **`OnPaperAsync`** fills values into the documents that `print` is about to hand to a template, such as the customer's
  address of today on a draft. It stores nothing. It runs when the content of each document is known, and before the
  related rows are read. So the row behind a reference that it fills reaches the template too.
- **No override can lose a rule of this spec.** `Document<T>()` registers the rules as platform components (spec
  0015 §3.2), outside the service.
- **`RefuseOnRecord`** (spec 0015 §3.1) **and `LimitOnRecord`** only inform the page. An override of one of them
  calls the base for every case that it does not answer itself.

**The details extra `document`** (spec 0015 §5.3) holds one `DocumentFacts` for each document. It tells the page what
the row does not say, and adds no round trip:

- **`limit` and `limitCode`** are the answer of `LimitOnRecord` for a closed or an open document. A check enforces the
  limit (§8.1). A type with such a check overrides `LimitOnRecord` to answer the same, from the row or from what
  `ContributeDetails` read.
- **`finalCode`** says that a closed document is *final*, and why. Two things must hold: a rule of the type bars
  canceling it (`RefuseOnRecord`), and opening it is barred too or serves only to add files (`FilesOnly`). The value is
  the code of the rule that bars canceling. Otherwise it is null. The server works it out from the document alone, never
  from the rights of the caller. So an auditor who may only read sees the same as everybody else.
- **`prints`** holds the keys of the templates that apply to the document, in their order (§8.3).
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
  which the invoice was sent to a tax platform.
- **After a later release,** a field that it added takes its default, and one that it dropped is skipped.

**The records that it names cannot be deleted.** Farah opens `SV-0820` and takes the customer out of it. No row of the
visit refers to that customer any more, but Discard changes must be able to bring the customer back.

- **`open` writes the list.** It stores each record that the header, the lines or the rows inside them refer to
  (`[References]`), once for each record (§3.3). References to the document's own lines are left out, because those come
  back with it. The list goes together with the snapshot.
- **A delete guard** (spec 0037 §F.3) looks there at every deletion. It also covers a line that a Save deletes, when
  another document may refer to such a line. It runs right after the rows are deleted, in the same transaction. Before
  that moment the document's own foreign key protects the record (`Fk.InUse`), so there is no gap between the two.
- **The refusal** is `Document.NamedByClosedVersion`: "SV-0820 is open for changes, and its last closed version names
  this customer. Close it or discard its changes first." For a user who may not read that document it is: "A document
  that is open for changes names this customer in its last closed version. It has to be closed, or its changes
  discarded, first."
- **Only entities that a document type refers to** are looked up. Deleting any other record costs nothing more.

**When such a record is missing all the same,** for instance because somebody deleted it by hand in the database,
Discard and Cancel answer 500 and change nothing. So no reference and no line is ever dropped silently. The log names
the document and the record (§12.2). The document stays open, and it can still be corrected and closed.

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

- **Only a plain Save can overwrite.** On the page of a document, a transition and "Save and close document" offer
  nothing but Reload, because whoever closes a document stands by what they saw. From a list see §5.6.
- **Every transition, and every Save that is not an Overwrite,** goes through steps 1 to 3. Each Save and each change
  of state gives the document a new version, and so does the lock of a sales paper (spec 0055 §7.2). So step 3 finds
  whatever happened to the document since step 1.
- **An Overwrite** skips steps 1 and 3, and goes through steps 2 and 4. Step 4 finds what happened to the document since
  the server read it. The second attempt then works from the newer document, or answers `Document.NotEditable`.
- **The version is judged before the state.** So a Save meets the conflict also when somebody has closed or
  canceled the document since. Its Overwrite then answers `Document.NotEditable`.
- **Versions are compared, never users.** A second browser window of the same user is refused too.
- **What gives no new version:** a comment, an assignment, a printed file, and draft entries that are worked out again
  by the night job or on a draft. "Work out again" on an open document gives it a new version, because it changes what
  closing will do (spec 0049 §5.3).

**The conflict** follows spec 0015 §8 and spec 0037 §H.1. Whoever may read the document is told who saved it, and when.
The history shows them the same.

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
- **A conflict is a warning here.** It names every document that somebody saved since, with who and when (spec 0037
  §H.2). The user goes on anyway, leaves them out, or goes back. Going on sends the versions just named, and acts on
  each document as it is stored. A further change is a new conflict.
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
| Target | `AnyTarget` (spec 0037 §R.6): the document, which the inbox row and the email link open |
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

- **How checks run.** A check is resolved from the container. It never writes to the database, never calls another
  system, and never throws to refuse.
- **The same in advance.** The list of §6.2 runs the checks of the stage `Close`, as closing itself does. So a check
  reports the same in both.
- **In which order.** Checks that state `Writes` run first (§6.2). After them all others run at the same time. Together
  they use at most three rounds of the loader (spec 0015 §7.2).
- **One question for each document.** In one operation a code asks at most once about a document. When it concerns
  several lines, they stand together in the figures (spec 0037 §I.1).
- **Arguments and figures** are an anonymous object or a dictionary. They hold values of this document and of
  records that the caller may read. Of all other records, an answer gives no more than their count and their sum.
- **`DocumentFields<T>`** has `InForceFrom`, `Define`, `Needed`, `Hidden`, `Shown` and `Lines` (§2.2, §7).
  - `Needed`, `Hidden` and `Shown` take one property or several in a call.
  - `Lines` answers a `DocumentLineFields<TLine>`. It has `Needed`, `Hidden`, `Shown` and `Lines` again, so it reaches
    rows inside rows.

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
the answers, each under a key that names its document. So two documents may get two dates.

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

**"Check again"** («إعادة الفحص») is a button beside the list (spec 0042 §5.1). It brings the list up to date while the
user is still typing, without a Save. When the form has changes, the page sends the document as it stands there to
`save-and/missing` (spec 0037 Part J). Without changes it calls `missing`.

- **The server judges and writes nothing.** It runs the reading half of a Save and of a closing, and stops before the
  transaction. So it draws no number, takes no lock, and gives the document no new version. A document that was never
  saved can be checked too. Its `id` in the answer is null.
- **What a Save would refuse** stands in the list as well, as a `Refusal`. The action finds it in `context.SaveErrors`.
- **It compares no versions.** When somebody saved a newer version meanwhile, the next Save says so.
- **It needs the right to `Save`,** as the Save would.
- **Some things show only in the transaction,** such as the filter of the right `Post`, or a value that another
  document takes at the same moment. Save and Close judge those.

**A refused closing** answers every `Missing` and `Refusal` of that list with the same `code`, `arguments` and
`message`. The `path` stands below `ids[0]`, or below `entity` when it came with a Save. The page fills its list from
this answer (spec 0042 §5.1).

### 6.3 Built-in checks, both at Close

- **Needed fields.** Every field that is needed at the document's date (§7) must be filled.
- **No paper.** On a type with `ExpectsPaper`, such as a purchase invoice, the check warns with `Document.NoPaper`
  while the document has no file. Whoever closes it may do so all the same.

## 7. Fields that depend on the date

What a paper must hold may change from a day on, as when a permit number is needed from 2027. A document is judged
by the rules of its own date. So a visit of December 2026 can be corrected in 2027 without a permit number.

**Which fields**

- `DocumentFields<T>` names the **needed** and the **hidden** fields of the header and of each kind of line. Any
  other field is shown and may stay empty.
- **`Shown`** makes a field ordinary again. It takes back a `Hidden` or a `Needed` that came before it, in the same
  class or in that of an earlier feature. `Needed` likewise takes back a `Hidden`.
- The class in force is the one with the latest `InForceFrom` on or before `DocumentDate`.
- **Each class is read once,** at startup, from an instance made by its constructor without parameters.
- **A column that a distribution adds** (spec 0037 Part K) is named by a cast to the registered class:
  `Lines(x => x.Lines).Needed(l => ((AcmePurchaseInvoiceLine)l).DistroProjectNumber)`.
- **Features stack.** When several features (§1) register classes for one type, each feature has its own class in
  force. These apply in feature order, and the last word on a field wins. So a distribution adds one needed field,
  and the module's classes stay in force. Within a class the last word wins too.

**What it means for a document**

- **A hidden field that holds a value** is shown on that document, may be cleared, and never stops closing. The same
  holds for a hidden collection that has rows.
- **A new value in a hidden field** is refused at Save (`Document.FieldNotInForce`). A value that was there before the
  date changed is accepted.
- **A line without any value** is not judged, and the page does not send it.

**What the server and the page do with it**

- **Startup refuses:**
  - two classes of one feature that start on the same day;
  - classes of the type's own feature, when none of them holds from the first date on;
  - a cast to a class that `UseEntity` did not register.
- **A type without any class** needs only its date.
- **The client metadata** of every document type has the member `document` (spec 0042 §6.1). It holds `retiredFrom`,
  `expectsPaper` and, for each start date, the needed and the hidden paths, such as `works.hours`. The features are
  already stacked. Its list `prints` names the templates of §8.3, each with `key`, `languages` and `isKept`.
  `tellma_describe` answers the same.
- **When the user changes the date,** the page follows at once. It keeps the values of the fields that it then hides,
  because a date is often corrected (spec 0042 §6.1).

**What depends on anything other than the date** is ordinary code, and no fields class states it. It may depend on a
choice in the header, on an amount, or on the country of the customer. Such a rule stands in up to three places:

| Place | What it does | How |
|---|---|---|
| A check (§6.1) | It is the rule. It reports what is missing or wrong, on the page and for every other caller. | `Missing`, `Refuse` |
| The layout of the page | It helps the user: it shows or hides the field, and marks it as needed. | `@if`, and the star by `TmFieldRules` (spec 0037 §P.6) |
| The description of the property | It tells an assistant when the value is needed. | `[Description]` (spec 0037 Part V) |

**Example —** A purchase above AED 10,000.00 needs a project:

```csharp
// on the entity
[Description("The project that pays for it. Needed when the total is above AED 10,000.")]
[References(typeof(Project))] public int? ProjectId { get; set; }

// in a check of the stage Close
if (purchase.Document is { Total: > 10_000m, ProjectId: null })
    purchase.Missing(x => x.ProjectId);
```

- **Hiding a field refuses nothing.** A value may still arrive from an import or an assistant. Where it must not stand
  on the document, the check refuses it.
- **The contracts of spec 0053 §4.1** show the whole pattern. One type starts a contract, changes it and ends it, and
  each of the three has its own fields and tabs.

## 8. Files, lines and printing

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
  prints them in their order. A module uses it for an invoice that was sent to a tax platform.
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

### 8.3 Printing

A printed paper is a file, and the server makes it, with the PDF engine of spec 0036. The browser lays out no paper.
A document type has any number of *templates*. A sales invoice, for instance, may have a tax invoice, a delivery note
and a packing list.

**A template** is a class that turns documents into one file:

```csharp
public sealed class VisitReportPrint(IPdfGenerator pdf) : DocumentPrint<SiteVisit>
{
    public override bool AppliesTo(SiteVisit visit) => visit.Works is { Count: > 0 };
    public override async Task<PrintedFile> BuildAsync(IReadOnlyList<DocumentPaper<SiteVisit>> papers,
        PrintContext context) => PrintedFile.Pdf(await pdf.GenerateAsync(new PdfRequest
        {
            Template = AcmePdfLibraries.VisitReport, // the layout, spec 0036 §3
            Models = [.. papers.Select(paper => VisitReportModel.From(paper, context))], // texts and figures, formatted
            CreatedAt = context.CreatedAt,
        }));
}
```

Its base class and the records that it works with:

```csharp
public abstract class DocumentPrint<T> where T : DocumentEntity // resolved from the container
{
    public virtual bool AppliesTo(T document) => true; // false: this document is not offered the template
    public abstract Task<PrintedFile> BuildAsync( // of a kept template `papers` holds one document
        IReadOnlyList<DocumentPaper<T>> papers, PrintContext context);
}
public sealed record DocumentPaper<T>(int Id, T Document, // the content to print
    string? Watermark); // "Draft" or "Canceled" in the language of the print, or null
public sealed record PrintContext(string Template, string Language,
    string Title, // the label, as a heading: "Visit report"
    RelatedEntities Related, // the records that the documents refer to
    DateTimeOffset CreatedAt); // stored file: when the document was last closed; any other print: the present time
public sealed record PrintedFile(ReadOnlyMemory<byte> Content, string ContentType); // Pdf(result) makes one
```

**Registering it** takes a key and a few settings (§2.3):

| Part | Meaning |
|---|---|
| Key | Kebab-case, at most 64 characters, unique in the type: `visit-report`. |
| Label | The text `Print_<key>`, written as in the middle of a sentence: "visit report", «تقرير الزيارة». Where it stands first, the page makes the first letter a capital. |
| `Languages("en", "ar")` | The languages in which it can be made. At least one. |
| `Kept()` | Every file made from it is stored for good, as explained below. So a tax invoice is kept, and a packing list is not. |

- **The order** is that of registration. The first template that applies to a document is its main one, and is the
  button on its page. The menu of this button lists every template in each of its languages, the main one included (spec
  0042 §4.6). `AppliesTo` judges the content that would be printed.
- **The language,** when a call names none, is the company's primary one, or the template's first where it lacks that
  one. The page proposes what this user chose last for the template. It remembers this among the preferences of the
  user (spec 0014 §3.4).
- **A distribution changes the templates of a module** in the same chain:

  ```csharp
  .Print<SalesInvoice, AcmeTaxInvoicePrint>("tax-invoice", p => p.Languages("en", "ar").Kept()) // takes the place of it
  .RemovePrint<SalesInvoice>("packing-list")
  .PrintOrder<SalesInvoice>("tax-invoice", "delivery-note") // the others follow
  ```

- **A call that registers a whole family of types** may include a template for each of them. So every journal type has
  the template `journal` (spec 0050 §6.1).
- **The source is a document type.** The contract leaves room for a coded report (spec 0033 §11) as the source, such as
  the statement of a customer or a bank reconciliation.

**What is printed** depends on the state of the document:

| The document is | The content | Across each page | Of a kept template |
|---|---|---|---|
| Draft | as saved, with the texts of today (`OnPaperAsync`, §5.3) | "Draft" «مسودة» | the file is not stored |
| Closed | as stored | nothing | the file is stored |
| Open for changes | the last closed version (§5.4) | nothing | the file is stored, under that version |
| Canceled | as stored | "Canceled" «ملغى» | the file is not stored. Files made earlier stay. |

**Which version a file shows.** A customer may have the first version of an invoice, and Tellma a second one. So each
stored file carries the version of its document:

- **A type supplies it** by overriding `PrintVersion`. A sales invoice gives the number that grows when its paper
  changes (spec 0055 §3). So closing it again after adding a file leaves the printed paper in force.
- **Otherwise** it is the time of the last closing, as in `2026-12-21T09:14:05.120Z`. Then each closing is a new
  version.

**The action `print`** takes up to 100 documents, a template, a language and `again`. It answers the address of one
file:

| Template | One document | Several documents |
|---|---|---|
| Kept | the newest stored file of this template, language and present version. When there is none, it makes one. | a ZIP with one such file for each document |
| Not kept | a new file | one file with all of them, each document starting on a new page |

```csharp
public sealed record PrintArguments([property: Required] string? Template, string? Language, bool Again = false);
public sealed record PrintAnswer(string Url, string FileName, DateTimeOffset? ExpiresAt, // null: a stored file
    IReadOnlyList<KeptPrint> Kept); // the stored files that it gave, one for each document at most
public sealed record DocumentPrints(IReadOnlyList<PrintTemplate> Templates, // those that apply, in their order
    string? Version, // the present one; null on a draft and on a canceled document
    IReadOnlyList<KeptPrint> Kept); // the answer of `prints`: every stored file, newest first
public sealed record PrintTemplate(string Key, string Label, IReadOnlyList<string> Languages, bool IsKept);
public sealed record KeptPrint(int Id, int DocumentId, string Template, string Language, string Version,
    string FileName, string Url, DateTimeOffset At, RecordPerson By, string Source);
```

- **`again`** makes a new file of a kept template, although there is one. The older file stays.
- **The same bytes are stored once.** When the new file equals the newest one of its version, `print` gives that one
  and writes nothing. So a kept template prints neither who made the file nor when.
- **A file that is not stored,** and a ZIP, can be opened by the user who made it for one hour. Then it is deleted.
- **A template that does not apply** to one of the documents is refused, and the refusal names each of them.
- **The name of a file** is made of code, template, version and language: `SV-0819-visit-report-en.pdf`. The version is
  in it when the type supplies one: `INV-0107-tax-invoice-2-en.pdf`. A ZIP is named `tax-invoice-en.zip`.
- **Formats and sizes.** A file is a PDF, or an XLSX, CSV or TXT. It has at most 20 MiB, and a ZIP at most 100 MiB.
- **When the engine is busy,** the answer is 503 and nothing was stored. The user tries again.

**What storing a file does**

- **It writes two rows** in one transaction: one in `core.Prints` (§3.3), and the event `print` in the history of the
  document. The history then says "Farah Nasser made the visit report, English", with a link to the file. The sentence
  says "made", because Tellma does not know whether anybody sent the file.
- **Giving a stored file again** writes nothing.
- **The document gets no new version,** and it can be printed in every state and by everybody who may read it.
- **No other operation waits for a print.** A Save, a closing and an opening make no file. So they succeed also when
  the engine does not run.
- **Nobody deletes a stored file.** It stays also when a later release drops the template.
- **A module may ask** who made the newest file, for example to warn before a paper changes that somebody has already
  printed (spec 0055 §9). `IDocumentPrints` answers it for many documents, in a round that the caller sends anyway. It
  applies no right:

  ```csharp
  public interface IDocumentPrints // scoped
  {
      Task<IReadOnlyDictionary<int, KeptPrint>> NewestAsync( // by document id; in any language and version
          IContextLoader loader, string type, string template, IReadOnlyCollection<int> documentIds);
  }
  ```

**Example —** On 21 December Farah closes `SV-0819` and downloads its visit report in English. Tellma makes the file and
stores it. Omar downloads the same file an hour later, and nothing is written. On 23 December Sara opens the visit,
corrects the hours and closes it. The next download makes a second file. The first one can still be opened from the
history of the visit, and shows the hours that the customer saw.

**What blob storage gains.** The files are blobs of the kind `print`, and need three things that spec 0017 does not
have:

- **`[BlobReference]` on an insert-only table of Core** that has no stack. The class that writes the table also confirms
  the blob, in the same transaction and under the conditions of 0017 §4.4. If it cannot, the write fails with
  `Blob.NotAttachable`.
- **`BlobReadAccess.ByRecord`.** The row names its record in the columns `Resource` and `RecordId`. Whoever may read
  that record may open the file. Anybody else gets 404.
- **The kind's policy.** It admits PDF, XLSX, CSV, TXT and, for several files, ZIP. A file without a row expires after
  one hour (`StagingTtl`).

## 9. Rights

The rights of a document type are `Read`, `Save` and `Post`, as §5.2 names them. `Post` covers closing, opening,
discarding and canceling. Whoever has `Save` may edit a draft of somebody else, and a document that somebody else
opened.

- **`Read`** covers the files, the history, the export, and making and opening printed files. `Save` and `Post` include
  it (spec 0014 §5.2).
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

- **What it can do.** Over MCP an assistant can query, read, save drafts, edit an open document, and call `missing`,
  `print` and `prints`, with the general tools of spec 0016 §11.5.
- **What it cannot do.** The transitions of §5.2 are hidden from it, and no distribution can show them. A yes given in
  a chat would reach Tellma through the assistant, so Tellma could not know that a person gave it.
- **It answers with links.** To an assistant, a Save and `missing` also give `url`, the address of each document. So it
  can say "5 invoices are ready", with a link to each. The user opens one, compares it with the paper and closes it, or
  closes all of them from the list. `print` and `prints` give addresses of files in the same way. All these links open
  only for a user who is signed in and has the right.
- **It can attach the paper.** The tool `tellma_upload` gives it an address, to which it sends the file (spec 0037 Part
  X). The Save then names the file in `files`. A list `files` takes the place of the stored one, like every list in a
  Save. So to add a file to a draft that has one, the assistant sends the old row too.
- **After a confirmation** (spec 0016 §11.6) it can also write a comment, marked as written by an assistant (spec 0040
  §5.3), and call `assign`. A colleague reads these words as the user's own.
- **What it is told.** `tellma_describe` answers the type, its states, the fields of §7 and the templates of §8.3.
- **Its text for Save** ends, on every type, with that of `[SaveDescription]` on `DocumentEntity` (spec 0037 Part V):
  "Attach the paper: get an address from `tellma_upload`, send the file there, and name its id in `files`. Then call the
  action `missing`. Fill in what the paper or the user states, and ask the user about the rest. Give the user the link
  to each document. Only a person can close it."

## 11. Errors

Texts are in the resources of core. No message names a record that the caller may not read (§6.1).

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `Document.NotEditable` | 422 | Save, `assign`, or `work-out` of the ledger (spec 0049 §4.1), on a closed or canceled document | `document`, `state` |
| `Document.TypeRetired` | 422 | A new or changed document date on or after `RetiredFrom` | `from` |
| `Document.FieldNotInForce` | 422 | A new value in a hidden field (§7) | `property`, `date` |
| `Document.FieldMissing` | 422 | Closing with a needed field empty | `property`, `line` |
| `Document.AlreadyClosed`, `.NotClosed`, `.AlreadyOpen`, `.NotOpen`, `.Canceled` | 422 | A transition from another state than its own (§5.2) | `document` |
| `Document.NotOwnDraft` | 422 | `cancel-draft` on a closed or an open document, or on another user's draft | `document` |
| `Document.AssigneeCannotRead` | 422 | `assign` to a user who cannot read one of the documents | `assigneeId`, `count`, `total` |
| `Document.FilesKept` | 422 | Removing a file that a limit keeps or changing its caption, or closing with such a change | `reason` |
| `Document.LimitedToFiles` | 422 | Changing anything but files under `FilesOnly`, or closing with such a change | `reason` |
| `Document.NoPaper` | 409 | A warning at Close: the paper behind the document is not attached (§6.3) | `document` |
| `Document.NamedByClosedVersion` | 422 | Deleting a record that the last closed version of an open document names (§5.4) | `document`, or null when the caller may not read it; `entity` |
| `Document.NoSuchPrint` | 422 | `print` with a template that the type does not have, or a language that the template does not have | `template`, `language` |
| `Document.PrintDoesNotApply` | 422 | `print` of a document to which the template does not apply, at `ids[i]` | `document`, `template` |
| `Document.PrintTooLarge` | 422 | A printed file above 20 MiB, or a ZIP above 100 MiB | `max` |
| `DocumentSeries.InUse` | 422 | Changing a series that has given a number | `type`, `next` |
| `DocumentSeries.InvalidPrefix`, `.PrefixTaken` | 422 | A prefix outside the pattern, or of another type | `prefix` |
| `DocumentSeries.NotCreatable` | 422 | Save of a new series row | `type` |
| `DocumentSeries.Missing` | 422 | The type has no series row, because the migrator has not run for it | `type` |
| `Required` | 422 | An empty document date, a new file row without `FileId`, a blank reason of a Cancel | the platform's |
| `MaxLength` | 422 | A reason above 500 characters | the platform's |
| `Range` | 422 | A first number below 1 in `start-at`, digits outside 3 to 9, or a reminder outside 1 to 365 days | the platform's |
| `limit-exceeded` | 413 | More than 100 documents in one call, or more than 100 files on a document | the platform's |
| `dependency-unavailable` | 503 | `print` while the PDF engine is busy (spec 0036 §4.4) | the platform's |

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
- a check without a stage, with reversed dates, or whose `Writes` names something that is no member of the type;
- a unique index over a column that users fill, on a document type or its lines. While a document is open, another one
  could take the value, and Discard changes could not bring it back. Such a value is written to a table of its own at
  closing;
- a print template without a language, with a key outside its pattern, without the text `Print_<key>`, or whose class
  the container cannot build, for instance because the PDF engine is not registered (spec 0036 §7);
- `RemovePrint` or `PrintOrder` with a key that the type does not have.

### 12.2 Telemetry

- `tellma.documents.actions`: a counter by `document.type`, `document.action` and `crud.outcome`.
- `tellma.documents.check.duration`: the time in ms, by `document.check` and `document.stage`. A check slower than
  500 ms logs `DocumentCheckSlow`.
- `tellma.documents.prints`: a counter by `document.type`, `print.template` and `print.outcome`, which is `stored`,
  `found` or `not-stored`.
- `DocumentRestoreBroken` (Error): a record that the last closed version names is missing (§5.4). It has the type and id
  of the document, and the entity and id of the record.

### 12.3 Performance

| Operation | Round trips | Target, 95th percentile |
|---|---|---|
| First Save, 50 lines | 1, or 2 when something must be loaded first | 150 ms |
| Save of an existing document, 50 lines | 2, at most 3 | 200 ms |
| `close`, 1 document of 50 lines | 2, at most 3 | 200 ms |
| `close`, 100 documents of 10 lines | 2, at most 3 | 2 s |
| `print`, 1 document, the file is stored already | 1 | 100 ms |
| `print`, 1 document of 50 lines, a new file | 3, at most 4 | 600 ms |
| First page across types, 1 million documents | 1 | 100 ms |
| The same, for a reader with a filter on every type | 1 | 2 s |
| Unfinished documents of one year, 1,000 of 1 million | 1 | 50 ms |

A first Save locks the series row for 3 ms. One type takes 200 first saves a second from 32 callers.

### 12.4 Testing

**Unit**

- Every operation against every state, a draft and an open document apart.
- The code of the numbers 7, 9999 and 10000.
- The class in force on 31 December 2026 and 1 January 2027, alone and under a second feature.
- A field that a module hides and a second feature shows again, or needs. A field that is hidden and then needed in one
  class.
- A needed column of a registered line class.
- Each problem of §12.1.
- The templates of a type after a second feature replaced one, removed one, added one and changed the order.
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
- Three visits are closed in one call, and two of them were saved since. The conflict names both, with who and when.
  Sent again with the versions that it named, the call closes all three. Sent without the two, it closes one.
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
- A visit is opened and saved without its customer. Deleting the customer answers `Document.NamedByClosedVersion` with
  the number of the visit, and without it for a user who may not read the visit. After Close the customer can be
  deleted, and after Discard its deletion answers `Fk.InUse`.
- The same for the technician of a line that a Save deleted, for a deletion of many records at once, and for a line of
  one document that another document names.
- A customer that the closed version names is deleted by SQL, past the check. Discard and Cancel answer 500, the visit
  is stored as before, and the log has `DocumentRestoreBroken`. Close still works.
- Discard works after a release that added one field and dropped another. A server-owned column that an action filled on
  the open document keeps its value.
- Three lines are saved, then sent again with the second left out and a new one on top: they have the ordinals 1 to 3,
  and those that stayed have their ids. Discard brings back the deleted line with its id, and the old order.
- A draft of 30 June is moved to 5 July, on a type retired from 1 July: `Document.TypeRetired`.

**Integration: checks, files, other actions**

- On a visit of 2026 a new permit number answers `Document.FieldNotInForce` with the date. A visit of 2027 with a permit
  number is moved to 2026: the old value is accepted.
- `save-and/missing` of a changed document, and of one that was never saved, lists what Save and Close would refuse and
  ask. It stores nothing, draws no number and leaves the version. It does so also when a newer version is stored.
- A purchase invoice without a file warns with `Document.NoPaper`, whether a person or an assistant wrote it. With a
  yes it is closed.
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
  `cancel-draft` each complete the assignment.
- Omar may read only the visits that he created. Sara assigns him three, one of them his own: nothing is assigned, and
  the answer counts 2 of 3. The filter `CreatedById = me()` is judged as Omar, not as Sara.
- A note that mentions somebody is stored when one document is assigned, and refused for two.
- `assign` on a closed and on a canceled document answers `Document.NotEditable`, also when the document is closed while
  the call runs.
- `finalCode` is the same for a user with `Read` alone and for one with every right. It is null while canceling is
  allowed, while opening is allowed for more than files, and on a document that is not closed.
- The unfinished documents of June are drafts and open ones only, counted by day, with the number of those that the
  caller may not read.
- The first page of each list, on the tab All (spec 0042 §10.1), reads its index without a sort.
- Beside 1 million closed documents of a type, each of the tabs Drafts and Open for changes takes at most 500 logical
  reads for its first page, with 20 such documents and with none.

**Integration: printing**

- A draft, a closed, an open and a canceled document are printed in one call. The template gets the watermark of each,
  and of the open one the hours that it was closed with. A value that `OnPaperAsync` fills reaches the template and not
  the table.
- The example of §8.3 comes out as written: two files, two rows in `core.Prints`, two events `print`, and nothing for
  the second download. Both files open.
- `again` with another layout stores a second file of the same version, and `print` then gives that one. With the same
  bytes it writes nothing. `NewestAsync` gives the second file too.
- A type with `PrintVersion`: it is closed again with the same version, and `print` gives the old file.
- Three documents of a kept template give a ZIP with three files. The file of the draft among them is in the ZIP and not
  stored. A template that is not kept gives one file, writes nothing, and its address ends after one hour.
- The PDF engine fails: Save, Close, Open, Discard and Cancel all succeed. While it is busy, `print` answers 503 and
  writes nothing.
- The address of a stored file answers 404 to a user whose `Read` leaves the document out.
- A template that does not apply to one of two documents is refused, and names that one. The extra `document` does not
  list the template for it.
- An assistant prints a visit: the event has the source `Agent`, and the answer has an address.
- A template is removed: its stored files still open.

**Integration: the reminder**

- The example of §5.7 comes out as written: both people on day 7, both on day 15, and nothing after the closing.
- The person who opened the document is also the assignee: one notification. Without an assignment, only the person
  who opened it gets one.
- A person who is not active, or whose `Read` leaves the document out, gets no reminder.
- A document that was closed and opened again counts from the second opening. Nobody is reminded of a draft.
- With an empty setting nobody is reminded. The values 0 and 366 answer `Range`.
- The connection is lost while the job commits, once before and once after the database has saved it: each person has
  the notification once.
- The Arabic text for a man, for a woman and for a person without a gender, and for 1, 2, 7, 14 and 100 days.

**Conformance** (`DocumentConformanceTests<T>` over spec 0015 §18.3). Each document type of an application has one test
class, which supplies:

- its harness (spec 0038 §8);
- `NewCompleteDocument(ordinal)`, a document that can be closed without a question.

If these documents stand on something else, such as the invoice that a credit memo names, the class overrides
`protected virtual Task PrepareAsync(IServiceProvider scope)`, and saves and closes it there. The suite calls this
method before each case, in the scope of a caller with every right on the type and the `AdditionalGrants` of the base
class.

The cases are in the two layers of spec 0038 §8:

| Layer | What it proves | When it runs |
|---|---|---|
| *One short life* (trait `documents`) | the declarations of this type fit together | in every pull request, 1 to 2 seconds for each type |
| *Deep* (trait `documents-deep`) | every rule of this spec holds for this type too | once a week for all types, every night on the level `strict` (spec 0038 §7.4) |

- **The short life** is one case. It saves a document with only the date, and compares its list with the errors of a
  Close. It completes and closes the document, opens it, changes it, discards the changes and cancels it. All types do
  this in one company that they share. So each type uses records of its own, and no case closes a month.
- **No type is forgotten.** One test walks the registered types and fails for a type without a test class. The pages
  have the same two layers (spec 0042 §14).
- **The platform runs all cases itself,** in Acme, on one type for each base class. A distribution relies on that.
- **What a type adds itself,** a service, a hook or a check, has ordinary tests in its distribution. They run in every
  pull request.
- **Whoever changes a type** runs its deep cases alone before the pull request, with a filter on its test class.

The deep cases assert:

- A Save with only the date succeeds. Every `Missing` and `Refusal` of its list equals an error of the Close that
  follows, in path, code, arguments and message, and no error is left over. `save-and/missing` gives the same list.
- Every operation of §5.2 is tried under `Read`, `Save` and `Post` in turn. Under `Save` alone the caller can
  cancel a draft of their own. A plain reader gets an empty `missing` list.
- An open document has the same limit in the extra `document` and in `missing`.
- Save and every transition refuse a stale version. One refusal among three documents changes none.
- Both cancels refuse a blank reason and one of 501 characters.
- Discard brings back every typed field, line, line id, ordinal, file and caption. The files table of §8.1 holds.
- Each record that the closed version names stands in `core.DocumentSnapshotReferences` while the document is open, and
  none afterwards.
- A directory row equals its typed row after every operation, and is visible to the same users.
- The same rules hold under a service that overrides `ValidateAsync` and calls nothing.
- Each template can be made in each of its languages, of a draft, a closed and a canceled document.
- The transitions are hidden from MCP. Each writes a history event, and `assign` writes none.
- The text for Save in `tellma_describe` ends with the words of §10.

**Browser,** in English and Arabic: a visit from first Save to Cancel, with its visit report; the page "Document
numbers".

## 13. Definition of done

- The pieces of §1 with their README files, and `acme.SiteVisit` with its visit report in the reference distribution.
- Spec 0036 is built before the printing of §8.3, and §8.3 before a company prints its first real invoice.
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
| 6 | The last closed version protects the records that it names. | Discard changes can always bring it back whole. |
| 7 | A file of a kept template is stored when somebody makes it. | It is exactly what the customer may have, and no Save or closing depends on the PDF engine. |
| 8 | Fields classes know dates and nothing else. | A condition on a choice or an amount is shorter and clearer as ordinary C# and Angular. |
| 9 | Assistants have no transitions. | Tellma cannot know that a person said yes in a chat. |

## Review flags

1. A draft may be nearly empty, because Save refuses only wrong data (§6.2).
2. Cancel of an open document drops the changes made since it was opened, but not its new files (§5.2, §5.4).
3. A new type whose prefix is taken starts under another prefix unless somebody changes it (§4.3).
4. Whoever closes a month sees the number of its unfinished documents. It includes those that this user may not read
   (§3.2).
5. Closing, discarding and canceling clear the assignment of the document without asking (§5.2).
