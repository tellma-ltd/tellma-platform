# Spec: Amendments for the ledger

- **Author:** Ahmad Akra
- **Date:** 24 December 2026

**Status:** Proposed. Not implemented yet.

## Context

Specs 0038 to 0055 add a general ledger, documents and trade to the platform. The merged specs, 0001 to 0035,
serve master data such as users, units and centers. A ledger asks for more:

- rows that nobody can change (Part A);
- one table that points to records of many types (Part C);
- one posting at a time (Part E);
- questions that are answered before a write (Part I);
- reports of ten million entries (Part M).

This spec adds those mechanisms to the merged specs, and the smaller ones around them, such as those for pages, pickers
and reports. A module or a distribution then states each in a line or two.

## Index of Parts

Each Part amends some of the merged specs and can be read by itself. **Needs** names the Parts that are built before
it, and **First used by** the specs that rely on it.

| Part | Amends | Purpose | Needs | First used by |
|---|---|---|---|---|
| A | 0011, 0012, 0013, 0015 | tables that nobody can update or delete | — | 0038, 0039, 0041, 0043, 0044, 0047 |
| B | 0012, 0015 | several-column keys, conditions, computed columns, the order of lines, filters on lines | — | 0039, 0040, 0041, 0043, 0044, 0046, 0047, 0052 to 0055 |
| C | 0012, 0014, 0015, 0021, 0024, 0028, 0029, 0030, 0033 | directories: one row per document or card of any type; renamed classes | B | 0038, 0039, 0040, 0041, 0044 |
| D | 0008, 0012, 0014, 0015, 0016, 0033 | a read-only view over two tables | A | 0047, 0051 |
| E | 0012, 0015, 0016, 0024 | one writer at a time per company | — | 0039, 0043, 0045, 0046, 0047, 0049 |
| F | 0012, 0015 | refusals inside the transaction; working out again | E | 0039, 0041, 0043, 0045, 0046, 0047, 0049 |
| G | 0012, 0015, 0016 | server-owned values in actions; a deleted line that comes back | — | 0040, 0041, 0049 |
| H | 0015, 0016, 0029, 0030, 0031 | actions carry versions, report errors on lines, and judge a right on their result | — | 0041, 0049 |
| I | 0015, 0016, 0020, 0024, 0029, 0030, 0031 | a yes covers the figures seen; question windows | G | 0041 to 0044, 0049, 0052, 0054, 0055 |
| J | 0015, 0016, 0031 | save and act in one step | C, F, G, H, I, T | 0041, 0049 |
| K | 0012, 0015, 0016, 0019, 0029, 0031 | a distribution's columns on a module's lines; a record inside another | P | 0044, 0050, 0054, 0055 |
| L | 0012, 0014, 0032 | the period of a role, and ending it at this moment | — | — |
| M | 0012, 0016, 0033, 0034, 0035 | notices, row kinds, links, pages and thousands in reports | D | 0047, 0051, 0052 |
| N | 0024 | exact arithmetic and page budgets in the browser | — | 0042, 0045, 0048, 0050, 0052, 0055 |
| O | 0006, 0012, 0029, 0033, 0034 | inactive rows in pickers; filters that depend on the row | — | 0044, 0045, 0046, 0050, 0051 |
| P | 0004, 0015, 0024, 0026, 0028, 0029, 0030, 0031 | places, new records, line grids, grouped errors, pages of documents | — | 0039, 0040, 0042, 0044, 0050, 0052 to 0055 |
| Q | 0011, 0018, 0032 | centers form one plain tree | B, spec 0038 | 0045 |
| R | 0021, 0028 | assignment notes as comments; notices about any record | spec 0040 | 0040, 0041 |
| S | 0015, 0018 | examples that fit a ledger | — | 0041, 0043, 0044, 0049 |
| T | 0012, 0013, 0015, 0017, 0018, 0019, 0024, 0029, 0031, 0033, 0034 | a record's history and dated rows inside a save | A, C, F | 0039, 0055 |
| U | 0011, 0012, 0013, 0014, 0018, 0024 | distributions in their own repository; steps that run again; first settings | — | 0038, 0043, 0044, 0045, 0046 |
| V | 0012, 0013, 0015, 0016, 0017, 0020, 0021, 0027 | registers that modules add to: caches, value sets, texts, events, the menu; descriptions for assistants | — | 0039 to 0041, 0043 to 0046, 0048 to 0055 |

A Part may also name a Part or a later spec that its row does not list. Such a sentence, and its test, are built with
the later of the two.

In the diagram, an arrow leads from a Part to one that needs it. The Parts that it leaves out can be built at any
time, but Part R needs spec 0040 first. Part Q also needs spec 0038.

```mermaid
flowchart LR
    A["A: insert-only tables"] --> D["D: union view"]
    D --> M["M: reports"]
    A --> T["T: history"]
    B["B: keys, conditions"] --> C["C: directories"]
    B --> Q["Q: centers"]
    C --> T
    E["E: one writer"] --> F["F: work out again"]
    F --> T
    F --> J["J: save and act"]
    C --> J
    T --> J
    G["G: server's values"] --> I["I: questions"] --> J
    G --> J
    H["H: versions"] --> J
    P["P: details pages"] --> K["K: added columns"]
```

## Goals / Non-goals

- **Goals.** No Part adds a round trip to a save or an action that runs once; §F.2 says what a further attempt costs.
  Each refusal has a code and arguments.
- **Non-goals.** Posting, documents, cards and inquiries: they are specs 0039 to 0055.

## How to read a Part

- **Target** lists the sections that the Part amends, **Why** gives the reason, and **Tests** name the proof.
  Everything between them is the change.
- Contract blocks are sketches: names and shapes are normative; `using` directives, XML
  documentation, cancellation tokens and bodies are left out.
- Examples use tenant 42, "Acme Trading", whose books are in AED.

These words of the merged specs return in many Parts:

| Word | Meaning | Spec |
|---|---|---|
| company | a tenant, which has a database of its own | 0011 §7.1 |
| distribution | an ERP built on the platform for one customer or a few; the reference distribution is Acme | 0011 §1.2 |
| stack | everything that serves one top-level entity: its table, service, rights and routes | 0015 §1.3 |
| pipeline | the fixed steps that every save, delete and action goes through | 0015 §6.1 |
| round trip 1 | the reads and checks of an operation, before anything is written | 0015 §6.1 |
| persist batch | the one command that opens the transaction, writes and commits | 0015 §6.7 |
| emitter | the platform code that writes the `INSERT`, `UPDATE` and `DELETE` statements of a save | 0012 §8 |
| hook, effect | code of the service (hook), or of a component for many stacks (effect), that adds statements to the persist batch | 0015 §6.7 |
| enlisted save, group | a write into another stack's table inside the same transaction; its statements form a group | 0015 §13.3 |
| access guards, post-check | the last tests of the rights, made on the written rows before the commit | 0014 §8.3, 0015 §9.3 |
| read-back | the saved rows, read again at the end of the persist batch for the answer | 0015 §6.9 |
| `Before` | a stored row as round trip 1 loaded it | 0015 §7.1 |
| version tag | a value that changes with each write of what it stands for, so that caches know when to read again | 0013 §2 |
| Queryex | the language of filters and queries | 0008 |

## Part A — Insert-only tables

**Target:** 0011 §2.3, §3.3, §6.4; 0012 §2.1, §2.2, §3.2, §6.4, §8.1, §12.3, §13.2; 0013 §2.8;
0015 §2.6, §13.3.

**Why:** Posted entries and history are evidence. No mistake in code may change them, so the database
itself refuses.

An insert-only table takes new rows and nothing else. It is protected at four moments:

- **At build time,** analyzers refuse code that changes its rows, or writes them from the wrong class (§A.1).
- **At migration,** the application's database user loses the right to update and delete them (§A.2).
- **At startup,** a check refuses a class that is declared wrongly (§A.4).
- **When a server opens a company's database,** it asks whether that right is really missing (§A.3).

### A.1 Declaring

One attribute makes a class insert-only. Another names the only class that writes its table.

```csharp
// Tellma.Core.Abstractions.Entities
public sealed class InsertOnlyAttribute : Attribute;  // on type; inherited
public sealed class StampedAtInsertAttribute : Attribute;  // database clock, read under the locks (§E.2)
public sealed class TableWriterAttribute(params Type[] entities) : Attribute;  // on the class that writes them

[Table("Transactions", Schema = "gl"), TableType, InsertOnly]
public class Transaction : Entity<long> { [StampedAtInsert] public DateTimeOffset PostedAt { get; set; } }

[TableWriter(typeof(Transaction), typeof(Entry))]
internal sealed class LedgerWriter { … }
```

**The rows**

- **Shape.** The class derives directly from `Entity<int>` or `Entity<long>`: no audit columns, no
  version, no child collections. A parent is a plain `[References]`.
- **Every row is new.** Its id comes from the allocator, or from the table's sequence inside the `INSERT`
  itself (0012 §7.3).
- **A `[Sibling]` row,** which extends one other row, carries the id of that owner. The owner is insert-only too,
  and the key to it is `NO ACTION`.

**The writing**

- **Three ways in.** Rows arrive by `EnlistSaveAsync`, by `batch.Save<T>`, or by an `INSERT` in `batch.Sql`.
- **The statements.** The emitter sends one `INSERT` and the query of the receipt, which reports what was written
  (0012 §8.1). It sends no version guard, `UPDATE` or `DELETE`, because SQL Server refuses those even when they would
  touch no row.
- **One writer.** A table that a `[TableWriter]` names is written by that class alone. Analyzer `TELLMA0006` and a
  startup check see to it. An insert-only table without a stack must be named.
- **An ordinary table without a stack** may be named too, such as the draft entries of spec 0047 §3.3. Its
  writer also updates and deletes rows.
- **Refused:** a row whose id comes from anywhere else, `EnlistDelete`, `batch.Update<T>` and `batch.Delete<T>`
  (`InvalidOperationException`). Analyzer `TELLMA0007` refuses these calls, and a raw `UPDATE` or
  `DELETE` of the table, at build time.

### A.2 What the migrator withholds

The role `tellma_app` holds its rights per schema (0011 §6.4). That grant stays. The migrator reads from the model
which tables need protection, and adds a denial for each. In SQL Server a denial beats a grant:

```sql
DENY UPDATE, DELETE ON OBJECT::[gl].[Entries] TO [tellma_app];  -- every [InsertOnly] table
DENY INSERT, UPDATE, DELETE ON OBJECT::[gl].[LedgerLines] TO [tellma_app];  -- every view (Part D)
```

- **When.** On every run, after the migrations and before the schema fingerprint (0012 §4.3).
- **A denial that the model does not ask for** is revoked, with a Warning.
- **A right on a single column** of an insert-only table is revoked as well, because it would beat the denial.
- **Side doors.** A view, procedure or trigger of the same owner writes to a table without being asked for the right
  to it. The migrator looks for them in `sys.sql_expression_dependencies`. When it finds one over an insert-only
  table, and the model does not declare it, the run stops before anything is changed.
- **History tables** of other entities need no denial: SQL Server refuses direct writes to them, and the
  role lacks `ALTER`.

### A.3 The check when a server opens a company database

A denial protects only when it is there, and when the server connects as the right user. So each server process asks
the database itself.

- **What.** For each insert-only table, `HAS_PERMS_BY_NAME` must answer 0 for `UPDATE`, `DELETE` and
  `ALTER`, and for `UPDATE` on each column. It asks as the connected user, so it also catches a server
  that connects as the owner.
- **When.** Each process, web or worker, asks at the moments below. The question travels in a batch that is sent
  anyway, so it costs no round trip:
  - with the first load of the tenant's settings;
  - with the first batch 10 minutes after the last check;
  - when the version tag `settings` moves, or the registry of tenants shows another state or location.
- **The migrator** moves that tag in each company where it granted, denied or revoked a right.
- **Development** skips the check, because the host connects as the owner there. No setting turns it off.

**When the check fails,** that company alone stays closed:

- **The answer** is 503 `tenant-tables-unprotected`, with `Retry-After: 30`. The user reads "Acme Trading is closed
  for the moment. The people who run the service have been alerted."
- **Opening again.** The process asks again on the first call after 30 seconds. So the company opens by itself once
  the migrator has run.
- **The alert.** The process logs `DataEvents.InsertOnlyUnprotected` (Critical, tenant id and tables) and counts on
  `tellma.data.insert_only.unprotected`. The query `infra/monitoring/host/insert-only-unprotected.kql` raises
  the alert.

SQL errors 229 and 230 say that a right is missing. On such a table they mean a defect in the program: 500, with the
Error log `DataEvents.InsertOnlyWriteRefused`.

### A.4 Startup check `core.insert-only`

It refuses:

- an `[InsertOnly]` class that breaks the shape of §A.1, or is `[Temporal]`, activatable or an `IJobEntity`;
- one whose stack has an operation other than `Read` and `Enlist`;
- a foreign key into or out of it with `CASCADE` or `SET NULL`;
- a sibling whose owner is not insert-only.

### A.5 Tests

- **The application's user.** The fixture gains `AsApplication()`: a database user without login, member
  of `tellma_app`, taken by `EXECUTE AS USER` with pooling off, because LocalDB has no SQL logins. Every
  suite that writes an insert-only table uses it.
- As that user, `INSERT` succeeds; `UPDATE`, `DELETE`, `TRUNCATE` and `ALTER` fail, on the table,
  through a view and on a history table.
- Two migrator runs leave the same rights; a hand-made procedure over the table stops the run.
- The denial is revoked by hand. Once the `settings` tag moves, or the clock is 10 minutes ahead,
  tenant 42 answers 503 and tenant 43 answers 200. After a migrator run tenant 42 answers again.

## Part B — Keys, conditions and line lists

**Target:** 0012 §2.2, §2.3, §3.2, §4.1, §8.1, §11.4; 0015 §5.2, §6.6, §7.4, §11.2, §14.2.

**Why:** Many rules of a ledger are "one row per pair" or "this column only when that one". They belong in
the database, with an error a user can read.

### B.1 Contracts

The attributes stand on the entity. From them the platform makes the index or the check in the database, and the
error that the user sees.

```csharp
// Tellma.Core.Abstractions.Entities; the first two on type, repeatable, inherited
public sealed class UniqueIndexAttribute(params string[] properties) : Attribute
{
    public string? Where { get; init; }  // Queryex over the same row
    public string? Code { get; init; }  // default "Unique"
    public string? ErrorOn { get; init; }  // the property that shows the error; default: the last one named
    public string[]? Include { get; init; }
}
public sealed class CheckAttribute(string name, string expression) : Attribute
{
    public string? Code { get; init; }  // default "Check.<Table>.<Name>"
    public string? ErrorOn { get; init; }  // default: the row
}
public sealed class ComputedAttribute(string expression) : Attribute;  // on a property; persisted
public sealed class ReadOrderAttribute : Attribute;  // on a property of a child class
public sealed class FilterOnLinesAttribute(string collection) : Attribute;  // on a property of a root
public sealed class NoLockEscalationAttribute : Attribute;  // on type
// [TableIndex] gains string? Where and string[]? Include; [References] gains bool Index = true
```

**Example —** one valid rate per currency, source and day:

```csharp
[UniqueIndex(nameof(CurrencyId), nameof(Source), nameof(RateDate), Where = "IsReplaced = false")]
[Check("PositiveRate", "Rate > 0", ErrorOn = nameof(Rate))]
```

### B.2 Rules

**Names and expressions**

- **Names** in the database: `UX_<Table>_<Column1>_<Column2>`, `CK_<Table>_<Name>`.
- **Expressions** are Queryex over the same row, compiled when the model is built. `Where` holds only
  what a filtered index accepts: comparisons with literals, `in`, null tests, joined by `and`.

**Unique keys**

- **Empty values are equal** in a unique index. A key that allows many empty rows says so:
  `Where = "NumberKey is not null"`.
- **Checked twice.** In round trip 1 the pipeline looks for a duplicate in the payload and in the table,
  among the rows that the operation will leave inside the `Where`. Two saves at the same moment may both pass. The
  index then refuses the later one (SQL 2601), and the user gets the same code on the same path.
- **The index of a dated class** (spec 0039 §3.1) leaves the first check to its validator. A race that the
  database refuses becomes `Dated.SameFrom`.
- **A key with `Where` may pass to another row in one save,** as when the old rate is marked replaced and its
  successor inserted. So such an entity's existing roots are updated before new ones are inserted, and in an action
  its `Update` runs before its inserts.
- **An entity with an editable reference to itself,** such as a tree's parent, does not get this order: an existing
  row may point to a new one, which must be there first.

**Conditions and computed columns**

- **A failed check** (SQL 547 on `CK_…`) becomes its code. On an insert-only table it is a defect: 500.
- **Computed columns** are owned by the database (0012 §2.4). `SignedValue` of an entry is
  `[Computed("if(Side = 'Debit', BookValue, -BookValue)")]`.

**Indexes, order and locks**

- **Fewer indexes.** `[References]` creates no index with `Index = false`, nor when a declared index without `Where`
  begins with the same column.
- **Order of lines.** Details, `Before`, the read-back and exports return the rows of a collection by the
  property marked `[ReadOrder]`, such as `LineNumber`, then by `Id`. Without the mark they come by `Id`.
- **Lock escalation.** For a write of many rows SQL Server may lock the whole table. `[NoLockEscalation]` creates the
  table with `LOCK_ESCALATION = DISABLE`, so one such write never locks the others out.

**A filter that looks at every line**

- **`[FilterOnLines("Lines")]`** stands on a header column that can show one line only, such as the purchase of a
  receipt. An entry of `Filters` (0015 §5.2) that reads this column alone finds the records with a line for which it
  is true. It is bound to the column of the same name in that collection, inside `FilterTree.Exists` (0010 §F.12).
- **Everything else** reads the header's own value: the order, other filters, reports, and the filter of a right.

**The errors**

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `Unique`, or the attribute's `Code` | 422 | another row holds the same values | `properties` |
| `Check.<Table>.<Name>`, or its `Code` | 422 | a condition is false | `property` when `ErrorOn` is set |

The error never says which record holds the values: the user may not be allowed to see it.

### B.3 Three startup refusals

- **Two lists of one line class** on one parent: their rows would mix. Each list has its own class.
- **A decimal with no column type:** Entity Framework would choose `decimal(18,2)` and lose digits.
  Each states its type: `[Column(TypeName = "decimal(19,4)")]`.
- **`[FilterOnLines]` naming a collection** that has no column of the same name and type.

### B.4 Tests

- A duplicate in one payload, in the table and in a race gives one code on one path; an update that
  keeps its own values passes.
- One call marks a rate as replaced and inserts its successor. One save moves a filtered key from one row to another.
- Lines with the numbers 1, 3 and 2 come back as 1, 2, 3 from details, `Before` and an export.
- A receipt of the purchases A and B is found by a filter on B, beside one on its date, on the page and in an export.

## Part C — Directory tables

**Target:** 0012 §2.1, §2.2, §2.3, §2.5, §3.2, §7.2, §8.1, §9; 0014 §3.7, §4.1, §4.2, §5.5; 0015 §2.2, §5.2,
§6.7, §9.1, §9.4, §13.1, §14.2; 0021 §2.1; 0024 §9.2; 0028 §2.1; 0029 §2.2, §14; 0030 §9.2; 0033 §2.1.

**Why:** An entry, a file and a list of this week's work point to "a document", of any type. A directory has one
narrow row per typed record, so one foreign key and one list serve all.

Each type of document has its own table, the **typed table**, with its own columns. The directory repeats the few
values that all types share, such as the number, the date and the state. A solid arrow is a reference, a dotted one
leads to the typed row with the same id:

```mermaid
flowchart LR
    E["Entries"] --> D["core.Documents<br/>the directory"]
    F["Files"] --> D
    L["Lists of all types"] --> D
    D -.->|"same Id"| J["Journal vouchers"]
    D -.->|"same Id"| P["Purchase invoices"]
    D -.->|"same Id"| S["Sales invoices"]
```

### C.1 Declaring

The typed class names its directory with `[ListedIn]`, and marks with `[Listed]` what the directory repeats. The
platform keeps both rows equal (§C.3).

```csharp
// Tellma.Core.Abstractions.Entities
public abstract class DirectoryEntity : Entity<int>;  // base of a directory
public sealed class ListedTypeAttribute : Attribute;  // on the column for the typed entity's name
public sealed class ResourceNameAttribute : Attribute;  // on any other column that holds an entity's name
public sealed class ListedInAttribute(Type directory) : Attribute;  // on the typed class; inherited
public sealed class FormerNamesAttribute(params string[] names) : Attribute;  // other names of an entity class; §C.4
public sealed class ListedAttribute : Attribute  // on a property, or on the class with an expression
{
    public string? As { get; init; }  // the directory's column; default: the same name
    public string? Expression { get; init; }  // Queryex over the typed row
}

// parts of two classes (spec 0041 §3 lists the columns)
[Table("Documents", Schema = "core"), RelatedSelect("Id,Type,Code,DocumentDate,State")]
[Stack(Operations = StackOperations.Read)]
public sealed class Document : DirectoryEntity
{
    [ListedType, MaxLength(128)] public string Type { get; set; }  // "gl.JournalVoucher"
    [MaxLength(24)] public string Code { get; set; }
    public bool IsOpen { get; set; }
}

[ListedIn(typeof(Document)), Listed(As = nameof(Document.IsOpen), Expression = "OpenedAt is not null")]
public abstract class DocumentEntity : TopLevelEntity
{
    [Listed, ServerOwned, MaxLength(24)] public string Code { get; set; }
}
```

- **On a property.** `[Listed]` stands on a stored column. On an abstract property it holds for each override. On
  slot 1 of a multilingual group it copies the whole group.
- **On the class.** A value worked out from the row uses the class form, such as
  `[Listed(As = "IsUnspecified", Expression = "Code = '0'")]`.
- **Once only.** A directory column marked `[WriteOnce]` keeps the value of the first save.
- **Length.** A shorter text may fill a longer column.

### C.2 Tables and ids

One id names both rows. So whoever points to the directory row also has the id of the typed row.

- **One sequence.** The typed row and its directory row have the same `Id`, from the directory's sequence,
  `[core].[sq_Documents]`. The typed table has no sequence.
- **One key.** The key `FK_<Table>_Id` of the typed table references the directory, `NO ACTION`.
- **Shared children.** A child class whose `[ParentKey]` references the directory, such as the files of documents,
  may be a collection of every typed parent. It is synchronised as the parent's own (0012 §8.3).
- **An old table cannot join.** The migrator refuses a directory for a typed table that already holds rows.

### C.3 The save

The typed emitter carries the directory in the same batch. No service writes it. The order of the statements is:

| Order | Statement |
|---|---|
| 1 | the version guard on existing typed rows |
| 2 | `INSERT` of directory rows for new typed rows |
| 3 | the typed `INSERT` and `UPDATE`, and the lines |
| 4 | the hook, the effects, the enlisted groups and `SaveOptions.OnPersist` (0015 §6.7) |
| 5 | the last statements of the stack, such as drawing a number |
| 6 | the history (§T.2) |
| 7 | one `UPDATE` of the directory, joined to the typed rows written, for rows whose copy differs |
| 8 | the access guards, the post-check and the read-back |

**Notes on the steps**

- **Step 5, the last statements.** A hook or an effect adds them with `PersistContext.AppendLast(sql, options)`. So
  the lock on a series of numbers is held for a moment only. When several stacks have last statements, they run in
  the order of the resource names.
- **Step 7 reads the typed table,** so it copies what the steps before left there.
- **In a save-and-act** (Part J), steps 5 and 7 run right after step 3, so every later statement finds the
  number. Step 7 runs once more at its own place.
- **A required text still empty at step 2,** such as a number that step 5 draws, holds the placeholder `~<Id>` until
  step 7. A copy that still begins with `~` at step 7 fails the batch with a 500.

**Which writes do this**

- **Every write through the pipeline does:** save, import, enlisted save, an action's `Update`, `activate` and
  `deactivate`.
- **Raw SQL** that changes a listed column of other rows calls `batch.Relist<T>(ids)`.

**Refusals.** The user knows the typed record, not the directory. So a violated key, check or reference of the
directory is reported on the typed property that fills the column, with the code that the typed table's own
constraint would give (0015 §14.2). The type column is left out of the error.

### C.4 Delete, rename, new columns

**Delete** removes the typed row, then the directory row. When another record references it, the
answer is `Fk.InUse` at `ids[i]`.

**Rename of a class.** Rows of many tables hold the name of an entity as text, such as `gl.JournalVoucher`. So a
class that gets another name states the ones that it had:

- **The attribute.** `[FormerNames("gl.Journal")]` stands on the class of a stack or of a child, listed in a
  directory or not.
- **The rewrite.** Each migrator run writes the present name over the former ones, in the type column of a directory
  and in every `[ResourceName]` column.
- **In the merged specs** `[ResourceName]` goes on `core.Assignments.Resource`,
  `core.Notifications.TargetResource`, `core.Permissions.Resource` and `core.Reports.Root`.
- **The version before the rename** already lists the coming name in `[FormerNames]`. So it understands the
  rewritten rows during the deployment, and when it is put back afterwards (spec 0038 §7.1).
- **The old name stays** in insert-only and history tables, and an older server may write it during a
  deployment. So the stack registry, the securables (as an `Alias`, 0014 §4.1) and every filter on such a
  column take it as the present entity.

**A new listed column** is nullable or has a default. The migrator's task `core.directories`
fills it for old rows, 10,000 rows at a time.

### C.5 Rights

A directory has no securable, so no role is given a right to it. Its rows become visible in two ways, and the second
shows less:

| Way | Who | Sees |
|---|---|---|
| Through the typed entity | whoever may read the typed row | the whole directory row |
| Through a record that references it | whoever may read that record, such as an entry | the `[RelatedSelect]` columns alone |

**Through the typed entity.** `Read` on the directory is the union over its typed entities: the
row's type is one the user may read, and the typed row passes the filter of that right.

The filter always has one shape: `(Type in (…)) or (Type = 'a' and exists …) or …`. The first term holds the types
read without a filter, so a row probes its own type only. Types that the query itself excludes are left out.

**Through a record that references it.** As for any reference (0015 §9.4), an entry shows the `[RelatedSelect]` columns
of its document and card, and nothing of the typed row.

- **For a document** they are type, number, date and state.
- **Without a declaration** they are the type column, the display name and `Code`. A `[References]`
  column, such as the party of a card, shows only when the attribute names it.

**A child of the directory,** such as a file, takes the directory's `Read` as its owner's (0014 §5.5).

### C.6 Links and pickers

A list over a directory mixes types, but each row opens the page of its own type.

- **A link** to a row is `TmUrls.target(row.type, row.id)`, the page of the typed entity. To a user who may not open
  that entity, the number is plain text. The client metadata of a directory carries
  `directory: { typeProperty: 'Type' }`.
- **The type column** shows the label of the entity, such as "Journal voucher", in lists, exports and chips. Its
  column filter is a list (`in:`) of the types that the user may read.
- **An address without the type,** `/42/documents/1051`, redirects to that page, and keeps `line` and `tab` (§P.6).
- **A picker** over a directory filters by type: `filter="Kind in ('gl.Customer', 'gl.Supplier')"`.
  Create appears only when the filter leaves one type.
- **Inactive rows** are hidden in a directory with a listed `IsActive`, as an activatable stack hides them.

### C.7 Startup check `core.directories` and tests

The check refuses:

- a directory with an operation beyond `Read`;
- a typed class that leaves a required column unfilled, or fills one of another type or with a longer text;
- a typed class in two directories;
- a former name that another class has or had.

**Tests**

- A save, an import of 1,000 rows and an enlisted save each leave typed and directory rows equal, in as
  many round trips as an unlisted entity.
- A failure at any step leaves neither row. Of two saves that draw numbers at once, the second waits for the
  last statements of the first, and not for its hooks.
- A renamed type is found under its old name and its new one. So are a comment and a right that were written under
  the old name.
- Two saves race on one code; a party is deleted between the two round trips of a card's save. Each
  refusal stands on the typed property.
- Two filtered types and one unfiltered: the query returns exactly the union.
- A reader of entries without a right to cards gets no `PartyId`, by details, query or export.
- Plan test: a page of 50 by `DocumentDate desc`, over 25 filtered types and 1,000,000 rows, within the
  budget of a search page.

## Part D — A view over two tables

**Target:** 0008 §3; 0012 §3.2, §4.3, §11.1; 0014 §5.5; 0015 §2.7, §5.3; 0016 §11.5; 0033 §3.4.

**Why:** Reports show posted entries, and draft entries beside them when asked. With one root over both
tables, reports and searches work unchanged.

A **union view** shows the rows of two tables, its **arms**, as one list. For the ledger the first arm holds the
posted entries, and the second the draft entries. The property that tells them apart is the **switch**, here
`IsDraft`:

```csharp
// Tellma.Core.Abstractions.Entities; a part of the class (spec 0047 §4 lists the columns)
[Table("LedgerLines", Schema = "gl"), UnionView(typeof(Entry), typeof(DraftEntry), Switch = nameof(IsDraft))]
[Stack(Operations = StackOperations.Read)]
public class LedgerLine : Entity<long>
{
    [Arm(typeof(Entry), "false"), Arm(typeof(DraftEntry), "true")] public bool IsDraft { get; set; }
    [Arm(typeof(Entry), "Transaction.AdjustedDocumentId"), Arm(typeof(DraftEntry), "AdjustedDocumentId")]
    public int DocumentId { get; set; }
    public int? GLAccountId { get; set; }  // same name in both arms; empty on an unfinished draft
}
```

**Reading**

- **Drafts never mix in silently.** A read that names the `Switch` neither in its filter nor in its
  columns returns the first arm only.
- **Ids** of the second arm are negated, so an id names one row and its table: 812 is a posted entry, and −812 a
  draft entry. A filter by id is one seek in one arm. Details, links and `tellma_get` accept a negative id for such
  a stack only.

**Columns**

- **Two arms, always.** Columns match by name. `[Arm(type, expression)]` states another source: Queryex
  with columns, paths of one step and literals, or SQL with `Sql = true`.
- **Empty values.** A column that may be empty in one arm is nullable in the view's class.
- **An added column.** When a distribution extends an arm's class, it extends the view's class with the same
  property and registers both with `UseEntity`.
- **Built by the migrator** with `CREATE OR ALTER VIEW` on every run, after the tables: a plain
  `UNION ALL`, in the schema fingerprint (0012 §4.3). A `[References]` on it creates no foreign key.

**Rights**

- **One right.** The view's stack registers the resource of its first arm, `gl.Entry` × `Read`, and none
  of its own. The role page, `access/check` and MCP show that one, with the view's feature and labels.
- **A filter on drafts.** A draft that lacks a value which the first arm requires and the right's filter
  reads is left out, whatever the operator. So a right with a filter on the GL account never shows a draft entry
  that has no GL account yet.

**Startup refuses** a first arm whose own stack registers `Read`, and a view that lacks a column of
its first arm: every filter on entries must compile on the view. It keeps refusing any other entity
mapped to a view.

**Tests**

- Plan tests on 1,000,000 entries and 10,000 draft entries: a read that does not name `IsDraft`
  touches one table; `IsDraft in (true, false) and GLAccountId = 1010` seeks in both; an id of each
  sign is one seek.
- A filter on `gl.Entry × Read` gives the same rows on the table and on the first arm of the view.

## Part E — One writer at a time per company

**Target:** 0012 §5.5, §6.1, §6.3, §6.4, §8.1, §8.2; 0015 §2.3, §13.3, §14.1, §14.2; 0016 §7.1, §11.7;
0024 §10.6.

**Why:** Two users may pay the last 100 of one invoice in the same second. Some decisions are right only
when nobody else decides at the same time.

A **company lock** makes such writes take turns. Only the last step waits for it: the batch that compares the
figures and writes. In the diagram Farah's batch reaches the database a moment after Omar's:

```mermaid
sequenceDiagram
    participant O as Omar's batch
    participant D as Company database
    participant F as Farah's batch
    O->>D: takes gl.posting
    F->>D: asks for gl.posting, waits 5 s at most
    O->>D: compares, writes, commits
    D-->>F: the lock is free, takes it
    F->>D: compares her figures under the lock
    alt none moved
        D-->>F: written and committed
    else one moved
        D-->>F: refused, nothing written (Part F)
    end
```

### E.1 Declaring

A module names a lock when it is composed. An attribute, or a call, takes it.

```csharp
// composition
contribution.CompanyLock("gl.posting", messageKey: "Gl_Lock_Posting");  // "Someone else is posting."

// Tellma.Core.Abstractions.Crud
public sealed class TakesLockAttribute(string name) : Attribute  // on an [EntityAction] or [ApiAction] method
{
    public StackOperations Operations { get; init; }  // on a service class: these standard operations
}
public interface ICompanyLock  // scoped
{
    void Take(IWriteHost host, string name);  // for some calls only; before the persist is sent
}
```

- **Always or sometimes.** `[TakesLock]` always takes the lock. `Take` takes it under a condition, such as when a save
  changes a used rate. Both work in every write frame of 0015 §13.3.
- **An undeclared name** fails at startup, or in `Take`.
- **How long.** A lock is exclusive and lasts until the transaction ends.

### E.2 In the transaction

The lock is taken right after the transaction begins, before the batch reads or writes anything of its own:

```sql
BEGIN TRAN;
-- 1. spec 0014's access lock, when due   2. company locks, by name   3. the version-tag guard
EXEC @tm_lock = sys.sp_getapplock @Resource = N'gl.posting', @LockMode = 'Exclusive',
     @LockOwner = 'Transaction', @LockTimeout = 5000;
IF @tm_lock = -3 THROW 50503, N'CompanyLock.Deadlock', 1;  -- a deadlock victim: retried as transient
IF @tm_lock < 0 THROW 50423, N'gl.posting', 1;  -- the wait ran out: never retried by the server
```

- **Compare again.** The batch compares under the lock each figure read before it, and refuses with Part F when one
  moved. Nothing else is worked out there, and no network trip happens, so the lock is held for a short time.
- **One order for all,** the binary order of the names, excludes a deadlock between lock takers.
- **Isolation** stays `READ COMMITTED` with row versions (0012 §5.5), never `SNAPSHOT`, so each statement
  after the wait sees everything the previous holder committed.
- **The clock.** The batch reads the database's clock once, after step 3 and before it writes anything. This time
  serves `[StampedAtInsert]`, `CreatedAt` and `ModifiedAt` alike. So these times follow the order in which the lock
  was held, and a batch that waited never has an earlier time than the one it waited for.
- **SQL error 13535,** which a transaction that waited can meet on a versioned row, joins the transient
  errors of 0012 §6.4.

### E.3 The queue in each process

A batch that waits in the database holds a connection. When many people post at once, the waiting batches could take
all connections of the company. So they wait in the process first. The lock in the database then decides between the
processes.

- **One at a time.** Per company and lock, each process sends one batch at a time and lets 8 wait in turn. The next
  is refused at once, before a connection opens. So a rush of postings holds one of the company's 20 connections,
  and reads keep flowing.
- **Several locks.** Their queues are entered in the order of the lock names and left together. The place is kept
  while a transient error is retried.
- **One budget of time.** The 5 seconds cover the queue, the database and those retries: the batch is sent with
  what is left. An attempt of §F.2 gets a new budget.
- **The command timeout** of the batch is `CommandTimeout` plus the wait it carries (0012 §6.1).

| Option (`Tellma:Data:CompanyLock`) | Default | Range |
|---|---|---|
| `WaitTimeout` | 5 s | 1–20 s |
| `MaxWaiting` | 8 | 1–15 |
| `JobWaitTimeout`: a job waits longer and is not counted among the 8 | 60 s | 5–300 s |

### E.4 The answer

When the wait ran out, or a figure moved in the last attempt, nothing was committed, and the same call may be sent
again. `BusyException(Code, Arguments)` says so. It joins the closed set of 0015 §14.1.

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `Core.Busy` | 503 `busy`, `Retry-After: 2` | the wait ran out, or 8 were waiting | `lock`, `reason` (`timeout`, `queue`) |
| `Core.FiguresMoved` | 503 `busy`, `Retry-After: 2` | something moved in the last attempt (§F.2) | `attempts` |

- **The page** shows a dialog with Try again and Close. `TmApiError.kind` is `busy`.
  - `Core.Busy`: "Someone else is posting. Nothing was saved. Try again in a moment."
  - `Core.FiguresMoved`, for a posting and for any other save: "Something that this depends on has just changed.
    Nothing was saved. Try again in a moment."
- **No client repeats the call by itself.**
- **An assistant's** tool call answers `isError` with the code and "Nothing was saved; the call may be repeated."

### E.5 Measures and tests

- **Measures.** The histograms `tellma.data.company_lock.wait` and `.held` carry the tags `lock` and `outcome`.
- **Log.** `DataEvents.CompanyLockBusy` is a Warning. It names the tenant, the lock, the reason and how many were
  waiting.
- **Targets** for `held`, at the 95th percentile: 15 ms for a transaction of 4 entries, 100 ms for one of 1,000.

**Tests**

- Two servers, 50 parallel payments of one invoice of 100.00: exactly one is posted.
- A lock held for 6 seconds: the waiting post answers 503 after 5 ± 0.5 s; the tenth concurrent post in
  the process answers in under 50 ms, because one is being sent and 8 wait.
- Of two batches that want one lock, the one that waited never has the earlier stamp.
- Batches that name two locks in opposite orders never deadlock in 1,000 rounds, in one process or two.
- A job behind a lock held for 45 seconds succeeds. One whose wait runs out ends in `Core.Busy`.

## Part F — Refusals from inside the transaction, and working out again

**Target:** 0012 §5.2, §6.3, §12.3; 0015 §2.3, §5.1, §11.2, §13.3, §14.2, §16.2.

**Why:** A check made in SQL, under the lock, deserves the same path, code and figures as one made in C#.
And when a figure moved in the last second, the server works the document out again, not the user.

A batch can refuse for two kinds of reasons. The input may be wrong, and then the user must correct it (§F.1). Or a
figure that the server had read may have **moved**, which is not the user's fault. Then the server starts again
(§F.2).

### F.1 Refusing with details

A check in SQL selects one row for each thing that is wrong. `Refuse` makes an error of each row:

```csharp
// Tellma.Core.Abstractions.Data
// on IDataBatch; the text selects Path, Code, Arguments: each row is one refusal
void Refuse(FormattableString rows, bool moved = false);
```

**Example —** a center without children got its first entry while the user was adding a center below it (spec 0045
§7). The condition on `ParentId` leaves out the top center, which always takes one:

```csharp
context.Batch.Refuse($"""
    SELECT 'entities[0].ParentId', 'Gl.Centers.ParentIsUsed',
           (SELECT c.[Code] AS [center] FOR JSON PATH, WITHOUT_ARRAY_WRAPPER)
    FROM [gl].[Centers] AS c
    WHERE c.[Id] = {parentId} AND c.[ParentId] IS NOT NULL
      AND EXISTS (SELECT 1 FROM [gl].[Entries] AS e WHERE e.[CenterId] = c.[Id])
    """);
```

- **How it runs.** The platform collects the rows of the `Refuse` calls that follow each other. Before the next
  statement that is not a `Refuse`, and before `COMMIT`, it stops if there is any row: it returns up to 100 and
  throws 50424.
- **What the caller gets:** one `ValidationException` (422) with an error per row.
  - `Path` follows 0016 §7.3's grammar with C# property names. An empty or unreadable path is the root.
  - `Arguments` is a JSON object; its numbers are read as decimals.
- **What it may tell:** figures of the record being written, and of records loaded under the caller's
  right. Of all other records, a refusal gives no more than their count and their sum.
- **Enlisted groups.** A path from a group passes through the group's `MapPath` (0015 §13.3), so a
  check of the ledger lands on the line of the payment voucher.
- **The analyzer.** `TELLMA0003` checks the text of `Refuse` like that of `Sql`, and requires a plain `SELECT`.

**The error numbers.** A statement may also end the batch by itself, with `THROW`. `TellmaSqlErrors` gains the four
names below. The last row is the range that exists already:

| Number | Name | Meaning |
|---|---|---|
| 50423 | `CompanyLock` | the wait for the lock ran out (§E.2) |
| 50424 | `Refused` | the rows of `Refuse` |
| 50425 | `Moved` | `THROW 50425, N'<cause>', 1`: the short form of a refusal that is `moved` (§F.2) |
| 50426 | `Defect` | `THROW 50426, N'<defect>', 1`: a defect of the program: 500, with an Error log |
| 50600–50699 | — | `THROW 50600–50699` keeps working: one code, no arguments, at the root |

### F.2 Working out again

`Refuse(…, moved: true)` means that a figure which the batch worked from has changed. An action or a save says how many
attempts it has:

```csharp
[EntityAction("post", Attempts = 3)]  // also on [ApiAction]; [Stack(SaveAttempts = 3)] for saves; 1 to 5, default 1
```

The diagram shows what follows a failed attempt:

```mermaid
flowchart TD
    A["The attempt fails"] --> B{"Is the only reason<br/>that something moved?"}
    B -->|"no"| U["The user gets the<br/>refusal, alone"]
    B -->|"yes"| C{"An attempt left, within<br/>15 s, and no other<br/>system called?"}
    C -->|"yes"| R["Everything runs again<br/>in a new scope"]
    C -->|"no"| M["Core.FiguresMoved<br/>or stale-context"]
```

- **When.** One of these must be the reason:
  - the batch was refused and every refusal is `moved`;
  - a dated table that the operation read has changed (§T.4);
  - 0015 §5.1 gave up with `StaleContextException`.
- **Never otherwise.** A refusal that is not `moved` always reaches the user, alone.
- **How.** The pipeline runs the whole save, delete or action again in a new service scope, with the same
  `RequestContext`. Nothing of the attempt before is reused.
- **Round trips.** Each further attempt takes those of the whole operation again. So an action of 2 round trips that
  succeeds at its second attempt has taken 4. The table of 0015 §16.2 gains a row for this. All its other rows, and the
  tables of the later specs, count one attempt.
- **The input.** With more than one attempt, the pipeline copies the entities and arguments before
  preprocessing, and each further attempt starts from the copy. The caller's own objects get the final
  ids and stamps.
- **Only the outermost operation** repeats: an enlisted one does not own the transaction.
- **Limits.** No attempt starts later than 15 seconds after the request arrived. None starts after
  `BeginExternalOperation`, with which a method announces a call to another system (0015 §11.2).
- **After the last attempt,** which may be the only one, the answer is `Core.FiguresMoved` (§E.4). When that attempt
  ended with `StaleContextException`, the answer is the one of 0016 §7.1, 503 `stale-context`.
- **Measure.** The counter `tellma.crud.reworks` carries the tags `resource`, `operation` and `outcome`.

**Example —** An invoice has 10,000.00 open. Farah pays 10,000.00, and just before her Omar pays 4,000.00.

1. Farah's batch finds 6,000.00 open instead of 10,000.00, and stops as `moved`.
2. The second attempt works with 6,000.00. It answers 422 `Trade.OverPayment` on her line, with `open` 6,000.00 and
   `amount` 10,000.00.

### F.3 Tests

- Two `Refuse` calls in a row report both rows. With another statement between them, only the first is reported.
- 150 refused rows return 100. A refusal two enlisted groups deep lands on the outer document's line.
- An action of 2 round trips has three attempts. When a figure moves once, it succeeds after 4 round trips. When one
  moves three times, it answers 503 after 6. A method that called another system is never run twice.
- With one attempt, a figure that moves answers `Core.FiguresMoved` with `attempts` 1, and a `StaleContextException`
  answers `stale-context`.
- A new record that is worked out again is inserted once, with the server-owned values of its last
  attempt.

## Part G — Values the server writes

**Target:** 0012 §2.4, §8.1, §8.2, §8.3; 0015 §6.4, §6.5, §7.1, §8, §11.2, §13.3; 0016 §3.7.

**Why:** The status of a document and the figures on a line are written by an action such as Post, never by
a client.

Such a member is **server-owned** (0012 §2.4): what a client sends for it is ignored. An action, or a writer of an
enlisted save, writes it by naming it:

```csharp
context.Save(rows, nameof(Payment.PostedAt), "Lines.BookValue");  // ActionContext: the members this action writes
new EnlistSaveOptions { ServerOwned = new HashSet<string> { "OpenAmount", "Lines.BookValue" } };
```

- **Named members** are written from the rows as the action left them, on insert and on update, by that
  statement only. `Lines.X` names a member of a child collection.
- **Members not named** keep the stored value. A row that holds another value for one of them fails with
  `InvalidOperationException`.
- **Never accepted:** `Id`, audit columns, `IsActive`, tree counts and `[WriteOnce]` members.

**A deleted line comes back.** Discard returns a document to its last posted version (spec 0041 §5.4). For this, an
action may give `context.Save` a child row with an id that its parent no longer holds. The row is inserted with that
id, so the line has its old id and number again. The id must have been given out before and be free now, else
`InvalidOperationException`.

**In a save,** a child row whose id its parent does not hold is refused with `Entity.NotFound` (0015 §6.5). The id may
be that of a deleted line, of another record's line, or of nothing. An enlisted save refuses it whatever its mode.

**With `Override`** a client overwrites a newer version of the record (0015 §8). Somebody may have deleted a line since
the user read it. So a save that a client sends with `Override` is the one exception, and goes on:

- **A child row whose id its parent does not hold** is saved as a new row with a new id, and so are the rows inside
  it. References to the old id in the payload follow, as for a temporary id (0015 §6.4).
- **Such a row is left out** when its class has a `[WriteOnce]` blob reference, as a file of a document has, because its
  blob was released.

**An `Override` that races another save.** On a stack with more than one attempt, its version guard compares the stored
`modifiedAt` with the one that round trip 1 read. A difference is `moved` (§F.2), so the save is worked out again from
the newer record.

**Tests**

- Both calls above write the members that they name, on the record and on its lines.
- A change of a member that is not named throws, and the message names the member.
- A client's value for a server-owned member never arrives.
- A deleted line returns with its id. An id that was never given out throws.
- An `Override` with a line that was deleted since saves it under a new id, with the rows inside it, and leaves out a
  file that was deleted since. In a plain save the same id is `Entity.NotFound`.
- An `Override` with the id of another record's line makes a new line and leaves the other record alone.
- An `Override` that races another save of the record is worked out again.

## Part H — Actions carry versions and report errors on lines

**Target:** 0015 §2.3, §2.5, §5.3, §8, §9.2, §9.3, §10.1, §11.2; 0016 §3.3, §3.4, §3.8, §11.5; 0029 §2.2;
0030 §12.1, §12.3, §15.1; 0031 §8.5, §9.1, §10.4.

**Why:** Posting is a promise about what the user saw. If the document changed since, the action
stops and says so. Its errors name the line at fault.

### H.1 Versions and limits

The **version** of a record is its `modifiedAt`. An action or a delete sends the version that the user saw, and the
server compares.

- **What is sent.** Each body of an action or a delete that has `ids` gains `versions`: the `modifiedAt` texts of the
  same rows, in the same order. One that has `id` gains `version`.
- **Compulsory or not.** `[EntityAction(RequiresVersions = true)]` makes them compulsory: a missing one is
  `Concurrency.StampRequired` at `ids[i]`. Elsewhere they are checked when sent.
- **When they are compared.** In round trip 1, and again in the transaction (0012 §8.1), after the
  company lock and before anything is written.
- **A difference** is 409 `concurrency-conflict` with every changed row. An action has no `Override`.
- **Who saved.** Every conflict, that of a save included, names the last saver and the time to whoever may
  read the record, also without a right to users.
- **The next action** needs no second read, because `EntitiesResult` gains `versions`. MCP tools take and return
  them too.
- **A limit on the list.** `[EntityAction(MaxIds = 100)]` refuses a longer list with 413 `limit-exceeded`, before
  anything is read. Client metadata and `tellma_describe` show the number.

**A right judged on the result.** Usually the filter of the action's right is judged on the record before the action.
With `PreCheck = false`, which needs `PostCheck = true`, it is judged on the record as the action leaves it:

- round trip 1 does not count the records under that filter;
- `context.Update` does not apply it;
- the extra `permissions`, which tells a page what the user may do with a record (0015 §5.3), does not refuse the
  action for it.

### H.2 On the page

A page has the version of each record it shows. What it offers after a conflict depends on where the action was
started:

- **Details page.** The conflict dialog offers Reload only: "Sara Ahmed saved a newer version 2 minutes
  ago. Reload to see it, then try again."
- **From a list,** which always selects `ModifiedAt`, one window names each changed row with who and when. It offers
  three buttons:
  - Continue anyway, which sends the versions just learned;
  - Leave these out;
  - Cancel.
- **The selection keeps the version** that a row had when it was selected, for a stack whose actions need versions.
  It holds `{ id, version }`, across pages, in the snapshot of the page and in `search.select`. For an id that is added
  without its row, the version is read at that moment.

### H.3 Errors on lines

- **The path.** An action's error may point into the record: `ids[0].lines[2].amount`. The page reads `ids[0]` and
  `id` as its record and places the error on the field, by 0031 §8.5. The text names the line by its own
  number (§P.4).
- **In view mode** the summary opens. Choosing an item enters edit mode, when allowed, and goes to the field.
- **In a list,** `TmErrorDialog` groups errors under the display name of each record.

### H.4 A value that the filter reads in place of a column

A right may say how far back a role posts: `PostingDate >= addDays(today(), -30)`. The day that counts is
the earliest among the entries of this action, which no column holds. So the action states it:

```csharp
// ActionContext; for an action with PreCheck = false
void JudgeAs<TValue>(int index, string property, TValue value, TValue best, string code,
    object? arguments = null);
Task<IReadOnlyList<TValue>> AdmittedAsync<TValue>(int index, string property, IReadOnlyList<TValue> candidates);

context.JudgeAs(0, nameof(Voucher.PostingDate), earliestDay, best: today, "Gl.PostingDate.TooFarBack",
    new { date = earliestDay });
```

For that record, the filter reads `value` wherever it names the column. It reads every other column as the action
leaves it. Nothing is stored. The second value, `best`, serves to choose the right refusal. It is the value most
likely to pass, here today. When the filter refuses even that one, the date is not the reason:

| The filter passes with | Answer |
|---|---|
| `value` | the action goes on |
| `best` only | 422 with `code`, at the property |
| neither | 403 `forbidden` |

**Example —** On 10 May the filter above admits 10 April and every later day. A voucher of 1 April fails with its own
day, and would pass with today. So the user gets 422 `Gl.PostingDate.TooFarBack` on the posting date.

- **Asking before proposing.** `AdmittedAsync` answers, in a round of the validation, which candidates the filter
  admits. So a window proposes only a day that will pass. A record that is not stored yet is judged by its payload.
- **Where it works.** For every action, and with a save (Part J). A right without a filter judges nothing.

### H.5 Tests

- A stale version is refused in round trip 1, or in the transaction when the change lands later. Two
  users post one document: one succeeds, one gets 409.
- An action on 100 rows, of which 2 have changed: each choice of the window works, and a third row that changes
  meanwhile opens it again. With `MaxIds = 100`, a list of 101 ids answers 413.
- An error on line 3 of the second of two selected documents names that document and that line.
- On 10 May a role with the filter above posts a voucher on 1 April: 422. When it cancels one of 1 April, the
  reversal falls on 1 May, the first day that `AdmittedAsync` returns.
- A role that posts only its own vouchers gets 403 for another's, whatever the day.
- A row selected on page 1 and saved by somebody else since is named, also from page 3.

## Part I — A yes covers the figures seen

**Target:** 0015 §2.3, §7.5, §9.2, §11.2; 0016 §3.3, §6.1, §7.4, §11.6; 0020 §3.8, §5.4; 0024 §2.2;
0029 §2.2; 0030 §12.3; 0031 §9.3, §10.4.

**Why:** A yes to "The rate differs by 1.4% from the last one. Continue?" is not a yes to whatever the
figure is a minute later. And some questions need an answer, not a yes: a document dated in a closed
month needs another posting date.

A **warning** asks for a yes, and a **question** for a value. An operation gathers all that it asks and stops once,
with nothing written:

```mermaid
sequenceDiagram
    participant U as Farah
    participant P as Page
    participant S as Server
    U->>P: Post
    P->>S: post
    S-->>P: 409: warnings with their keys,<br/>questions with proposed values
    P->>U: one window for all of it
    U->>P: Post anyway
    P->>S: post, with the keys and the answers
    alt the figures are the same
        S-->>P: 200, posted
    else a figure has changed
        S-->>P: 409: the same warning with the new figures
    end
```

### I.1 Fingerprints

The key that confirms a warning carries a short digest of its figures, the **fingerprint**. When a figure changes,
the key changes too. The old one then confirms nothing, and the warning comes back with the new figures.

- **How it is made.** The platform gathers the warnings of one operation per code. The fingerprint is the first
  16 hexadecimal digits of SHA-256 over the canonical JSON of the rows and arguments, in a fixed order.
  The author writes `Require(code, rows, arguments)` and nothing more.
- **The key** is `code#fingerprint`, such as `Gl.ExchangeRates.LargeChange#9f2c41d07be3a815`. It is the same in the
  409 answer, in `Tellma-Confirm`, in jobs and in the tokens of MCP. A code has at most 83 characters, so a key fits
  the header's 100.
- **A stored row** enters the fingerprint by its id.
- **A row new in the request** enters by its place in the payload, such as `entities[0].lines[2]`, because each
  request gives it another id. In Development, such an id among the arguments fails with
  `InvalidOperationException`.
- **When the figures do not matter,** a warning opts out: `contribution.Confirmation(code, anyFigures: true)`.
  Its key is the plain code.

**Asking before the action runs.** A read may show the warnings in advance, such as the preview of closing a month
(spec 0043 §7.3):

- It calls `Require` as the action does. It raises no 409: it answers the warnings with their keys, and the page
  sends these keys with the action (`TmConfirmations.run`, 0031 §9.3).
- For it, `IConfirmations` gains `IReadOnlyList<ConfirmationRequest> Recorded { get; }`: the warnings of
  the scope so far that no key has confirmed, one per code.

### I.2 Questions that need an answer

A question names the property that needs a value, and proposes one. The answer sets that property on the record.

```csharp
// IConfirmations: one call for each record that lacks the answer
void Ask(string key, long row, ConfirmationAnswer answer, IReadOnlyDictionary<string, object?>? arguments = null);
public sealed record ConfirmationAnswer(ValidationPath Path, object? Proposed);  // Path from the record: "PostingDate"

[EntityAction("post", Answers = ["PostingDate"])]  // the properties that an answer may set
```

**From question to answer**

- **The question** is raised with the warnings, in one 409. No key answers it, unless its value is fixed (below).
  An item of `errorDetails.confirmations` gains `answers`, one per record:
  `{ "path": "answers[1051].postingDate", "proposed": "2026-02-01" }`.
- **The answer.** The caller puts a value at each path and sends the request again. The body of an action gains
  `answers`, keyed by record id. In a save the path is `entities[0].postingDate`, in Part J `entity.postingDate`.
- **What the server does.** It sets the answers on their records before the validators run, and stores them first in
  the action's transaction (Part G). Only then is the filter of the action's right judged.
- **When the facts change before the answer.** An answer has no fingerprint. The validators judge its value alone, never
  whether the proposal behind it still holds. A value that passes is taken. For one that does not, the caller gets a
  refusal, or the question again with a new proposal.

**Which properties.** An answer may set the properties that the action's attribute names, and those in the `Answers` of
the type's posting steps (spec 0049 §3.2). The two lists are joined at startup.

- The client metadata of the action states them as `answers`. Any other property is refused with 400.
- A collection of lines may be named too, such as the wallet lines of an invoice, and is answered as a whole.
- **Arguments are something else.** They hold for all records of the call, such as the reason of a Cancel, and
  stay at `arguments.x` whichever route is called. An answer holds for one record.

**Who may answer.** An answer changes the record, so an action must not let its caller rewrite a record that they may
not save:

- **A single value,** such as the posting date, needs only the right of the action.
- **A collection, or a reference to another record,** also needs the right to `Save` on that record. Examples are the
  lines of a payment, and the purchase that an invoice belongs to.
- **Judged twice.** The filter of `Save` is judged in round trip 1, and once more when the answers are stored, as in
  step 3 of Part J. Without that right on the record, the answer is refused with 403 `forbidden`, which names `Save`,
  and nothing is stored.
- **What a posting step fills in by itself** (spec 0049 §3.2) needs no right of the caller.

**A fixed value.** Some callers may not `Save` the record in question: they lack the right, or its filter leaves this
record out. When a collection or a reference is asked of them, the window shows the proposed value as **fixed**, and
nobody can change it there:

- **In the 409** its entry in `answers` has `"fixed": true`.
- **It counts as a warning.** The fingerprint of its key covers the proposed value too. A yes sends the key alone, and
  the operation goes on with that value.
- **Set before asking.** The record holds `Proposed` already when `Ask` is called, because no answer may come to set it.
- **A question without a proposal** is refused with the same 403.

**Example —** Sara may post invoices, and may not save them. The right `Post` is enough to cancel one (spec 0041 §5.2).
She cancels `INV-0023`, on which 1,050.00 was paid. The window says that the money goes to the wallet of `SAL-0042`,
and she says yes. Had her request held wallet lines of its own, the answer would be 403, and the invoice would stay
posted.

**Callers without a window**

- **An assistant** gives the answers first, then the confirmation token of what is still asked.
- **A job** does not wait for an answer. It ends `Failed` with the question, and its user starts it again
  with the values.

### I.3 Windows

A module or a distribution may give a question a window of its own. It registers a component under the code:

```ts
// @tellma/core — a member of tmFeature
questions: tmQuestions({
  'Ledger.PeriodClosed': () => import('./period-closed-question'),
  // its answer is a list of lines; it opens on these two types only
  'Trade.OverPayment': { load: () => import('./over-payment'), needsSave: true,
    entities: ['trade.PaymentVoucher', 'trade.ReceiptVoucher'] },
})

// @tellma/core/entity — inside the component
declare function injectTmQuestion<A = TmJsonObject>(): {
  readonly items: Signal<readonly TmConfirmation[]>;  // the requests of this code: key, ids, arguments, answers
  record(path: string): Promise<TmJsonObject>;  // the record at a path such as answers[1051] or entity, as it was sent
  answer(path: string, value: TmJson): void;  // default: the proposed value; throws for a fixed one (§I.2)
  readonly answers: Signal<Readonly<Record<string, TmJson>>>;  // of the whole window, by path, as Continue sends them
  readonly ready: WritableSignal<boolean>;  // false keeps Continue disabled
  readonly needless: WritableSignal<boolean>;  // true takes the question out of the window
  readonly fill: TmFill | null;  // closes the window and writes to the form; null: there is no form to write to
  readonly next: WritableSignal<TmNextStep | null>;  // what to offer once the operation has succeeded
};
type TmFill = (recipe: (record: TmJsonObject) => TmJsonObject) => void;
interface TmNextStep {  // its texts are localized
  readonly text: string; readonly links: readonly { readonly label: string; readonly url: string }[];
  readonly open?: boolean;  // true: the page goes to the link without a click
}

// @tellma/core/entity — new members of the context of TmConfirmations.run, and of TmEntityActionOptions (0031 §10.4)
readonly labels?: { readonly proceed: Signal<string>; readonly anyway: Signal<string>; readonly back: Signal<string> };
readonly fill?: TmFill;  // from a page with a form that the user may edit
readonly next?: (steps: readonly TmNextStep[]) => void;  // called after a success, when a window left a step
```

- **One window** shows everything that one operation asks: each code's component, or its text when it has none. A
  question lists its records, each with its own proposed value. One Continue answers all.
- **Continue** sends the request again with the keys and the answers, through `TmConfirmations.run` (0031 §9.3), for
  saves, actions and lists alike.
- **Names of the buttons.** They are Continue and Cancel, unless the page gives `labels`. Then `proceed` stands in place
  of Continue, or `anyway` while the window holds a warning, and `back` in place of Cancel. Documents have Post or Post
  anyway, and Back (spec 0042 §5.3).
- **A needless question.** A component may see in `answers` that another answer settles its question, and set
  `needless`. The window then hides the question, does not count it in the title or wait for its `ready`, and sends
  neither its key nor its answers.
- **A needless question can return.** The window hides its component and keeps it alive, so the component goes on
  reading `answers`. Once it sets `needless` to false again, the question shows as it was.

**Example —** January and March are closed, February and April open. Farah posts two vouchers from the
list, of 20 January and 15 March. The window proposes 1 February and 1 April. Its button Post posts both. If February
was closed meanwhile, nothing is posted. The window comes back and proposes 1 April for the first voucher.

**A refusal with a window.** A 422 whose errors all have a registered window, such as a payment above what is owed,
opens it in place of the summary:

- **For whom, and where.** With `needsSave` it opens only for a user with the right to `Save`, and with `entities` only
  on these types. Otherwise the summary opens.
- **What it gets.** A refusal has no key and no proposed value. `items` holds one entry for each error of the code:
  - the arguments of the error;
  - `record`, the path of its record, such as `answers[1051]` or `entity`;
  - `at`, the path of the error inside that record, such as `lines[2].amount`.
- **Where it answers:** at the path of the record and the property, such as `answers[1051].lines` or `entity.lines`.

**A window that changes lines** starts from those that were sent:

- **`record(path)`** gives the whole record, with the answers that the request carried. In Part J it is the record of
  the request, with what the user typed and did not save. Otherwise it is the stored version, which the page reads with
  its lines.
- **Saved by somebody else meanwhile.** The version that the request names no longer fits, so the conflict of §H.1
  comes. After Continue anyway (§H.2) the answers for the changed records are not sent, and their windows come again
  with the new lines.

**Back to the form.** After some answers a Save must work out the record anew, such as once an invoice names its sale.
The component then has a button of its own, here "Use this sale", which calls `fill`:

- **The window closes** as with Cancel. Nothing is sent, and the other answers given in it are dropped.
- **The page** goes from view mode into edit mode. It writes what `recipe` makes of the record into the form, as
  `update` does (0031 §4.1), and puts the focus on Save. A form that is open already keeps what was typed.
- **`fill` is null** in a list, and for a user who may not edit the record. The component then offers no such button.

**What comes next.** An answer may lead on to another record. The component then sets `next`: a text, and a link for
each record. A link may open a new record, filled in (§P.2). The user sees it once the operation has succeeded:

- **The page of a record** shows a notice of order 4 in its status strip (§P.6), with a button for each link. The steps
  of several components make one notice.
- **A list** shows a window with Close, titled with the result, such as "Posted: 12 site visits".
- **With `open`** the page goes to the link at once, also from a list, unless another link is there.
- **Of several links** each opens in a new tab, so that the others stay in sight.
- **Which windows count:** each that the user left with Continue. A needless question leaves nothing. When a code asks
  again, its new window replaces what the earlier one left.

**Example —** Farah posts a receipt of money for `SAL-0042`. The window asks: "Deposit or prepayment invoice?" She
chooses the prepayment invoice. The receipt is posted, and the new invoice opens, filled in. When the receipt has money
for two sales, its page has a button for each invoice.

### I.4 Tests

**Keys and answers**

- A yes to 1.4% does not cover 2.1%; the same stored rows in another order give the same key.
- A new exchange rate with one warning is saved at the second request, on another server. So is a new
  record that is imported, posted by Part J, or worked out again by §F.2.
- A key that a read took from `Recorded` confirms the action while no figure has changed, and not once one has.
- February is closed while the window of the first example of §I.3 is open: the question comes back with 1 April. When
  January is opened instead, the answer 1 February is taken.
- A job continues with the whole key; a changed figure makes it wait again. A job that is asked for a
  date fails with the question.

**Windows**

- An answer to one question makes a second one needless while that one is not ready. The title counts one, Continue is
  enabled, and the key of the second is not sent. With the first answer changed back, the second shows again as it was.
- With `labels`, a window with a question alone shows `proceed`, and one with a warning too shows `anyway`.
- `fill`, called from view mode and from edit mode: nothing is sent, the form holds the value, and Save has the focus.
  It is null in a list, and for a user without the right to `Save`.
- A step with `open` leads to its link after a success, from a page and from a list. It does not after a refusal or a
  Cancel, nor while its question is needless.
- Two links stand in the strip of a page, or in the window of a list, and each opens in a new tab.
- One window leaves a step, and a second window asks about another code: the step stays. When the same code asks again,
  only the step of its last window counts.

**A refused payment**

- After "Save and post" with a line typed and not saved, its window opens. `record` holds that line, and so does the
  record once it is posted. From the list, `record` holds the stored lines.
- When somebody saves the record while the window is open, Continue anyway sends no answer for it, and the window comes
  again with the new lines.
- On a type that `entities` does not name, the summary opens.

**Rights**

- A role has `Post` and not `Save`, or a filter on `Save` that leaves the record out:
  - its answer for `PostingDate` is taken. One for the lines of a payment, or for the purchase of an invoice, gets 403,
    and the stored record stays as it was;
  - it cancels a paid invoice with a yes to the fixed wallet lines. When the amount changes first, the old key confirms
    nothing;
  - a refused payment above what is owed shows the summary, and no window.
- Of two invoices in one Post, the filter on `Save` admits one. The window takes lines for that one, shows those of the
  other as fixed, and one Continue posts both.

## Part J — Save and act in one step

**Target:** 0015 §2.3, §2.4, §7.1, §9.3, §11.2; 0016 §2.1, §3.3, §4.4; 0031 §8, §10.1.

**Why:** Farah corrects a line and posts. One call does both or neither.

An action offers this with `WithSave`:

```csharp
[EntityAction("post", WithSave = true, RequiresVersions = true, Attempts = 3)]
```

**The request**

- **Route:** `POST {segment}/save-and/{action}` takes one record. Its body is
  `{ entity, arguments, returnEntities, include }`. The segment `save-and` is reserved.
- **Version:** the record's `modifiedAt`; a new record has none. There is no `Override`.
- **State:** the action's own rules hold. A posted document that is not open is refused.
- **Rights:** the user needs the right to `Save` and the right of the action.

**On the server**

- **Method.** The stages of the save run, then `ValidateActionAsync` and the method. `Entities` holds
  the payload after preprocessing, ids included. No target is loaded, so a new record is not a 404.
- **The stored row.** `ActionContext` gains `Before(index)`, the stored row or null.
- **Writes.** Rows given to `context.Save` join those of the save and are written once, with the
  members of Part G. An `Update` keeps the save's stamp and has no version guard. One read-back ends the
  batch.

The transaction runs in this order:

1. the company lock and the version guard;
2. the rows of the save, with the number and the directory copy of §C.3, then its hook, effects and groups;
3. one count of the row under the filters of both rights, or of `Save` alone with `PreCheck = false`; 403
   when it is missing;
4. the statements of the action;
5. the history, the last directory copy, and the post-check when the action declares `PostCheck`.

**The answer and the page**

- **Errors** of the save and of the action arrive together. The paths of the record begin with `entity`, and those of
  the arguments with `arguments`. Warnings and questions share one window.
- **When anything is refused,** nothing is stored and the page stays in edit mode.
- **The button** of the action works in edit and create mode too. It calls this route when the form
  is changed, and the action otherwise.
- **MCP** offers the route only when it offers the action.

**Tests**

- A refused post leaves the stored record untouched; a new record is posted in 2 round trips.
- A role posts a new and a stored record when its rights to `Save` and `Post` both have the filter `State = 'Draft'`. A
  role without `Post` can post neither.
- The answer's `modifiedAt` is the stored one; the history holds one event.

## Part K — A distribution's columns on a module's lines

**Target:** 0012 §2.2, §2.8, §3.1, §8.2, §11.5; 0015 §3.3; 0016 §3.1, §3.10, §11.5; 0019 §7; 0029 §2.2;
0031 §4.2, §8.5, §11.1.

**Why:** Acme wants a project number on the lines of a module's purchase invoice. `UseEntity` must work
for lines as it does for records.

The distribution derives its own line class and registers it:

```csharp
public class AcmePurchaseInvoiceLine : PurchaseInvoiceLine
{
    [MaxLength(20)] public string? ProjectNumber { get; set; }
}
tellma.UseEntity<PurchaseInvoiceLine, AcmePurchaseInvoiceLine>();
```

- **The registered class is used everywhere.** The module's property stays `List<PurchaseInvoiceLine>`. The platform
  reads, writes, imports, exports and describes the registered class: JSON, contracts, client metadata, table types.
- **New rows.** Module code creates a record or a line with `IEntityFactory.New<T>()`, never with `new`. This
  singleton of `Tellma.Core.Abstractions.Entities` returns the registered class, or `T` itself. JSON, Excel and the
  reader of query rows use it too.
- **A row of another class** is refused by the emitter (`InvalidOperationException`).
- **On the page** the column shows through a place of the grid (§P.1).
- **The startup check** refuses a second registration for one line class, and an added column that is
  required without a default.

**A new record inside another.** One form creates a card and its party, although the party belongs to another stack.
The card holds the new party in a property that is no column:

```csharp
[NotMapped, Embedded(nameof(PartyId))] public Party? NewParty { get; set; }  // a record of another stack
```

- **Its fields are there** in the server and client metadata, JSON, OpenAPI, tool descriptions, the form with
  dotted paths (`NewParty.TaxNumber`), error paths (`entities[0].newParty.taxNumber`) and drafts.
- **They are not** in queries, answers, the read-back, Excel or a clone.
- **The class** is the registered one: with `UseEntity<Party, AcmeParty>()` the form of a card has Acme's
  fields too, and the platform reads and creates an `AcmeParty`.
- **The service** saves it by an enlisted save, which fills the reference named, here `PartyId`.

**Tests**

- Acme's column passes through save, read, import, export, OpenAPI and clone.
- An error on the new party of a card stands on its field.
- Acme's own field of a party is typed in a card, and restored from a draft.

## Part L — The period of a role

**Target:** 0012 §2.2, §2.4; 0014 §3.6, §8.4; 0032 §4.1.

**Why:** When Omar leaves, his role ends at this moment. A time typed by hand is already past when the
save arrives.

A user holds a role from a start to an end. The administrator can end a running role with `EndNow`. The server then
sets the time.

**`EndNow`**

- **The property.** `RoleMembership` gains `[RequestOnly] bool EndNow`. A `[RequestOnly]` property has no column.
  JSON and MCP accept it; answers, queries, table types, Excel and clones leave it out.
- **The time.** With `EndNow`, the batch sets `EndsAt` from the database's clock, cut to the millisecond and at
  least 1 ms after `StartsAt`. A value sent in `EndsAt` beside it is ignored, and `RoleMemberships.EndsInPast` does
  not judge this end.
- **What stays.** The stored start stays, an empty one included, and the row remains as a record. On a membership
  that has already ended, `EndNow` changes nothing.
- **Not started yet.** On a row that is new or starts later, `EndNow` is refused with 422
  `RoleMemberships.NotStarted`: "This role has not started yet. Delete the row instead."
- **At once.** The user's permissions tag moves in the same transaction, so Omar's next request is judged without
  the role.

**The rules of a period stay:**

- The start may be empty, which means always. The end may be empty, or a moment in the time zone of the
  person who types it.
- An end newly set to a time already past is refused. One that has passed since stays, and stops no
  later save.
- Two periods of one user in one role never overlap. `RoleMemberships.Overlap` gains the arguments `role`,
  `startsAt` and `endsAt` of the other row, and its text names them.
- Someone always holds the Administrator role without an end, and nobody ends their own.

**The window of a period** asks for start and end apart, in place of Permanent and Time-limited:

| | Choices |
|---|---|
| Starts | Always (the default) · Now · Date and time |
| Ends | No end (the default) · After 1 hour, 4 hours, 1 day or 1 week · Date and time |

- A duration counts from the start, or from now when the role holds always.
- Times are in the time zone that the window names. In Arabic no dot stands before a date: it reads as a zero.

**The row of a role on the page**

- **The cell** of a role without start and end reads "Since always". That of an ended one reads "Ended on 3 March
  2026, 14:05", and its window shows the start too.
- **End now** stands on every running row, and below 768 px in the menu of the row. The cell then reads "Ends when
  you save", with Undo until the save.
- **The user's own Administrator role** is locked, with the reason: "You can't end your own Administrator role."

**Tests**

- After `EndNow` is saved, the user's next request is refused with 403, also when the web server's clock is 5 seconds
  ahead.
- An end typed one minute in the past is refused. A user with an ended role can be saved again.
- An empty start stays empty, also when an end is set.
- The role of the last administrator cannot be ended.

## Part M — Reports for a ledger

**Target:** 0012 §5.2, §12.3; 0016 §11.5, §11.7; 0033 §3.1, §3.2, §4.4, §8.2, §9.1, §9.2, §9.4, §11.1, §11.3,
§12.1, §12.2, §12.4; 0034 §2.2, §3.3, §3.5, §4.2, §4.4, §5.1, §5.2, §8, §10.2, §12.3; 0035 §10.3, §13.4, §13.5.

**Why:** A statement has a running balance and a hundred thousand lines. A reader who sees only part of
the entries must be told so.

Most of this Part serves **coded reports**, which a C# method works out (0033 §11). Notices and units of thousands
serve every report.

### M.1 Notices

A **notice** is a sentence that belongs to the result, such as a warning that part of it is hidden.

```csharp
public sealed record ReportNotice(string Code, IReadOnlyDictionary<string, object?> Arguments,
    ReportNoticeTone Tone, ReportLink? Link = null);  // Info, Warning; links: §M.2
// ReportResult gains IReadOnlyList<ReportNotice> Notices
```

- **Partial view.** When the reader's right to the root is filtered, the engine adds
  `Report.FilteredRows`: "This report covers only the entries you may see." A coded report adds it with
  `ReportNotices.Filtered("gl.Entry")`.
- **The noun** of the sentence is the plural label of the root. A view without a label takes that of its first arm,
  so `gl.LedgerLine` reads "entries".
- **Declared notices.** A report document may list
  `{ "code", "when": "count(Id, IsDraft = true) > 0", "arguments": { "at": "min(WorkedOutAt)" } }`,
  evaluated with the totals.
- **Where it shows.** A notice stands above the result on a page, a card and a tile, and is never folded away. An export
  has it under its title, and an assistant gets it too.

### M.2 Tables of coded reports

A coded report may say more about its table: which rows are headers or totals, which fold under another, and where a
row leads. `IReportResults.Table` gains one optional parameter for all of it:

```csharp
public sealed record ReportTableOptions(
    IReadOnlyList<ReportRowKind>? RowKinds = null,  // per row; the enum gains Opening, Closing and Header
    IReadOnlyList<int>? HeaderColumns = null,  // ordinals of the columns that only Header rows show
    IReadOnlyList<int?>? Parents = null,  // per row: the index of the row it folds under
    ReportLink? RowLink = null, IReadOnlyList<ReportLink?>? RowLinks = null,  // one for all rows, or one for each
    ReportNarrow? Narrow = null, QueryRowSet? Totals = null, IReadOnlyList<ReportNotice>? Notices = null,
    string? NextCursor = null, int Repeated = 0);  // §M.3
public sealed record ReportNarrow(IReadOnlyList<int> First, IReadOnlyList<int> Second);  // ordinals of columns
public abstract record ReportLink  // ReportColumnSpec gains ReportLink? Link
{
    // EntityOrdinal: the column that names the entity; LineOrdinal: the one with the line number
    public sealed record ToRecord(int IdOrdinal, string? Entity = null, int? EntityOrdinal = null,
        int? LineOrdinal = null) : ReportLink;
    public sealed record ToReport(string Key, IReadOnlyDictionary<string, ReportLinkValue> Arguments) : ReportLink;
    // a list, with a tab and column filters as its address writes them (0024 §9.5)
    public sealed record ToList(string Entity, string? Tab = null,
        IReadOnlyDictionary<string, string>? Filters = null) : ReportLink;
}
public abstract record ReportLinkValue;  // Column(int Ordinal), Constant(object? Value), Argument(string Key)
```

- **The rows.** `ReportRows.From<T>(rows, columns)` builds the row set from C# records.
- **`Opening` and `Closing`** rows look like a `Total`.
- **A `Header` row** is one line across the table, with its filled values side by side.
- **`HeaderColumns`** are filled on every row. On the screen they are no columns of the table: a header shows their
  values, and the other rows do not repeat them. An export and an assistant get them as ordinary columns.
- **Folded rows** open in place. An export writes every row.
- **Links** follow the reader's rights: a record, list or report they may not open is plain text. So is a link
  whose id or argument is empty.
- **At a line.** With `LineOrdinal` the address ends in `?line=<number>` (spec 0042 §9). An empty value opens the
  record without a line.
- **Where the types are.** `ReportRowKind` moves from `Tellma.Core` to `Tellma.Core.Abstractions.Reports`. The new
  C# types of §M.1 to §M.3 are there too, so a module can use them all.

**Related reports.** `TmCodedReportPatch` gains `readonly related?: readonly string[]`, the keys of other coded
reports. The page lists each by its title under "More actions", for a reader who may open it (action
`report.related.<key>`). An unknown key fails the client build.

- The link passes the supplied arguments of the parameters that both reports have with the same key, type and entity.
- Such a parameter without a value or a default is passed as empty, so no remembered value fills it (0034 §4.5).

**Below 768 px** a row is a block of two lines, with the columns that `Narrow` names. The others show with their
labels when it is opened, above the rows that fold under it. A row that has figures, but none in the columns of
`Narrow`, is open at first. Without `Narrow`, and from 768 px on, a table that is too wide scrolls sideways.

### M.3 Pages

A statement may have more lines than one answer can carry, so a coded report can be read page by page:

```csharp
[CodedReport("gl-statement", "Gl_Report_Statement", ReportKind.List, Paged = true)]
public Task<ReportResult> StatementAsync(StatementArguments arguments);
// StatementArguments derives from PagedReportArguments { string? Cursor; int PageSize }
```

**What the reader sees**

- **Size.** A page has 200 rows by default and 1,000 at most. `Cursor` and `PageSize` show neither in the parameter
  bar nor in the URL.
- **Totals first.** Page 1 returns the totals of the whole report for each currency: opening, debits,
  credits, closing. They stand above the rows, and an assistant gets them too.
- **Rows** load as the user scrolls. The closing row stands after the last one.

**How the pages join**

- **Cursor.** The method packs the sort key of the last row and the running balance with
  `ReportCursor.Pack(values)`. The next page starts from there, so every page costs the same.
- **Posted meanwhile.** Page 1 also reads the highest entry id, and the cursor carries it (spec 0051 §6.5). Later
  pages leave out newer entries, so the rows always add up to the totals of page 1. Refresh brings the new entries.
- **Drafts** can change at any time. A page shows them as they stand when it is read.
- **Protection.** A cursor is protected like the tokens of 0016 §11.6 and holds for 24 hours. It is bound to the tenant,
  the user and their permissions tag, the report and a hash of the arguments. Any other cursor is refused with 400.
- **Another size.** The next page may have one, because the hash leaves out `Cursor` and `PageSize`.
- **Repeated headers.** A page that starts inside a group begins with the group's header rows and says how many they
  are (`Repeated`). The screen joins them with those it holds. Header rows do not count in the page size.
- **An export** runs all pages and leaves out what is repeated. Beyond the limit of 0019 it runs as a job. A report may
  instead write its export in one statement, by its `ExportAction` (0033 §12.1).

### M.4 Reading rights in SQL, and thousands

**Rights in hand-written SQL.** `SqlFilter batch.Where<Entry>(AccessDecision decision, string alias)` gives the
reader's filter as a predicate: `… WHERE {readable} AND e.[PostingDate] <= {to}`.

- `TELLMA0003` admits it. A denied decision throws before the batch is sent.
- `Where<LedgerLine>` works on a view, by the rule of Part D for drafts.

**How figures are shown.** `ReportFormat` gains two members:

- **`DisplayUnit`:** 1, 1,000 or 1,000,000. Screens divide and round, and say "in thousands of AED" in the header,
  or "in thousands" when the amounts are in several currencies. Sums, links and exports keep full figures. Each
  figure is rounded alone, so rounded rows need not add up to their total.
- **`Negative`:** `Minus`, the default, or `Parentheses`, which Excel gets as `#,##0.00;(#,##0.00)`.

**The reader's choice.** A page of any report with amounts, coded ones included, offers Full, Thousands
and Millions. It starts with the definition's unit, and the URL keeps the choice.

### M.5 Refused arguments, the Arabic word for parameters, and assistants

- **Own codes.** A coded report may refuse an argument with a code of its own, 422 at `arguments.<key>`. The page
  shows the text in place of the rows, under the label of the parameter: "Dealer", "Not found." The field
  shows it too, while it has the focus (0034 §4.2).
- **In Arabic** the parameters of a report are «خيارات التقرير», those of a dashboard «خيارات لوحة المعلومات», and
  a single one is «معامل»: in the bar and its button, the states, the studio and the dialogs of a dashboard.
  «المعاملات» is not used for them, because it means transactions.

**What an assistant may call.** `tellma_describe` and `tellma_action` take the route of an `[ApiRoute]` service as
`entity` too, such as `gl-reports`. Such a call has `input`, and neither `id` nor `ids`. The catalogue lists the
service when one of its actions is not hidden from MCP.

**A report for an assistant.** `tellma_action` writes the answer of a coded report as text, with `ReportMarkdownWriter`
(0033 §12.4):

- **First** come the title, the arguments that applied, the notices and the `Totals`.
- **The table** follows. Beside the columns of an export it has the kind of a row that is not `Normal`, such as
  `Subtotal`, and the ids that links need.

**A long report.** The rows go as far as `MaxToolResultChars` (0016 §11.7) allows. So a long answer is cut after a row,
and never left out:

- **A `Paged` report** ends with `nextCursor` while there is more to read, and the assistant reads on with it. When a
  page does not fit, the tool runs the report again with a smaller `PageSize`, until the page fits. So the next answer
  goes on after the last row written.
- **Any other report** that does not fit ends with `truncated: true` and the number of rows read so far, such as
  `skip: 412`. `tellma_action` gains `skip`, by default 0. The same call with `skip` 412 runs the report again and
  leaves out its first 412 rows.
- **Elsewhere,** on a `Paged` report or an action that is no report, a `skip` above 0 is refused with 400.

### M.6 Tests

- A filtered reader gets the sentence of §M.1 on a trial balance, a list of ledger lines, a tile and an
  export; an unfiltered one does not.
- A statement with opening 1,000.00 and lines +200.00, −50.00, +25.00 at two rows per page. Page 1
  shows 1,000.00 + 225.00 − 50.00 = 1,175.00, and carries the balance 1,150.00 into page 2.
- A line of +10.00 is posted between the two pages. Page 2 still closes at 1,175.00, and after Refresh the statement
  closes at 1,185.00.
- 100,000 lines: page 1 and page 500 each in under 150 ms; the export equals the pages.
- A cursor is refused when changed by hand, used with another GL account, or sent by another user.
- A page that starts inside a transaction repeats its header; screen and export show it once. A row with line
  number 3 opens its record at `?line=3`.
- A `HeaderColumns` date stands on the screen once, in the header, and in the export on every row.
- At 390 px a row whose only figure is in a column that `Narrow` leaves out is open at first. One with a figure on its
  two lines is closed, and so is a header without figures.
- An assistant reads 1,000 GL accounts on one page with `skip`, and 1,000 statement lines with `nextCursor`, always with
  `pageSize` 1,000. No answer is longer than 60,000 characters, and together they hold each GL account and each line
  once.
- A coded report of a test module without a reference to `Tellma.Core` has rows of the kinds `Opening`, `Header`
  and `Closing`.
- A refused argument shows its label and text in place of the rows, at 390 px too.
- A report of customers opens its related report of suppliers with the same day, currency and switches, and without
  the customer. "All currencies" stays "all currencies". A reader without the right to it does not see the entry.
- No Arabic string of the platform's report pages, studio and dashboards holds «معاملات».

## Part N — Exact arithmetic and page budgets in the browser

**Target:** 0024 §1, §10.1, §12.

**Why:** A page shows a line's total and a proposed split before the server does, and both must agree.
And a user who opens one of 25 document pages must not pay for 24.

**Arithmetic.** Four functions work on exact decimals in the browser:

```ts
// @tellma/core/decimal-math — its own entry point, 1.5 KB; rounding defaults to half-away-from-zero
type TmRounding = 'half-away-from-zero' | 'half-even' | 'down';
declare const TmDecimalMath: {
  multiply(a: TmDecimal, b: TmDecimal, scale: number, rounding?: TmRounding): TmDecimal;
  divide(a: TmDecimal, b: TmDecimal, scale: number, rounding?: TmRounding): TmDecimal;
  round(a: TmDecimal, scale: number, rounding?: TmRounding): TmDecimal;
  allocate(total: TmDecimal, weights: readonly TmDecimal[], scale: number,
    method?: 'running-share' | 'largest-remainder'): readonly TmDecimal[];  // default running-share
};
```

- **The same on the server.** `Tellma.Core.Abstractions` has the four functions in `DecimalMath`, with the methods of
  `Allocate` as `AllocationMethod.RunningShare` and `.LargestRemainder`. One file of vectors tests both sides.
- **Exact.** Both sides work on whole numbers with a scale beside them, so each result is rounded once, from the
  exact value. A result of more than 28 digits throws.
- **A preview only.** The server works out every stored figure again.

**`allocate`** splits a total by weights, and the parts always add up to the total:

- `running-share` takes the share of all weights so far, rounds it, and gives each part the difference to the one
  before.
- `largest-remainder` rounds down and gives what is left to the largest remainders, in the given order when they are
  equal.
- A weight of 0 gets 0, and a negative total mirrors the positive one. Weights that are all 0 throw, unless the total
  is 0 too.

| Split at 2 decimals | `running-share` | `largest-remainder` |
|---|---|---|
| 3,672.50 over 333.33, 333.33, 333.34 | 1,224.15; 1,224.16; 1,224.19 | 1,224.16; 1,224.15; 1,224.19 |
| 100.00 over 1, 1, 4 | 16.67; 16.66; 66.67 | 16.67; 16.67; 66.66 |

In the second row the running shares are 16.67, 33.33 and 100.00, so the parts are 16.67, 16.66 and 66.67. Rounded
down, the parts are 16.66, 16.66 and 66.66. Their remainders are equal, so the two cents left go to the first two.

**Page budgets.** A budget limits the code that a route may load.

- **`searchRoute` and `detailsRoute`** measure the route's own code plus the largest single layout, not all layouts.
  The levels of 0024 §12 stay.
- **`documentRoute`** is a further budget: the details route with the frame of documents and the largest layout of a
  document. These layouts do not count in `detailsRoute`. Spec 0042 §12 sets the level.

**Tests**

- 10,000 random cases agree with the server; a division by zero throws.
- A product of 27 digits is exact, and one of more than 28 throws.
- A new small layout does not move `detailsRoute`; one above the level fails the build by name.

## Part O — Pickers

**Target:** 0006 §4.1, §7.1; 0012 §2.2; 0029 §2.2, §3, §14.1, §14.2, §14.5; 0033 §11.1, §11.4;
0034 §4.1.

**Why:** A supplier who is inactive may still have to be paid. And what a cell may hold often depends on
the rest of its row.

**Inactive rows**

- **The switch Include inactive.** Every picker of an entity that can be inactive has it, in a field, a
  grid cell and a report parameter. It stands at the foot of the list, beside the rows of 0006 §4.1, and
  is off when the picker opens.
- **Switched on,** the search runs again with inactive rows: active matches come first, then inactive ones
  with the tag "Inactive". Picking one is allowed. A row that the user's own rights hide never shows.
- **`inactive: 'mark'`** on `picker`, `tm-entity-field`, `TmEntityPickers.binding` or a grid column
  starts with the switch on. The default is `'hide'`.
- **A stored inactive value** always shows, with the tag.

**The record "0"** stands for no one in particular (spec 0044 §9). A picker leaves it out, because it adds
`IsUnspecified = false` to its filter. On a typed class the expression of its `[Listed]` stands in place of that column
(§C.1). A reference that carries `[AllowsUnspecified]` offers the record. The client metadata states this as
`allowsUnspecified`, and a grid column may state it too.

**Filters by row.** A grid column's `filter` may be a function of the row. Here the GL account of the line decides
which kind of card may be picked:

```ts
{ path: 'Card', inactive: 'mark',
  filter: (row) => row.glAccount?.cardKind
    ? { queryex: 'Kind = @kind', arguments: { kind: row.glAccount.cardKind } } : null }  // null: no filter
```

- **Values** travel as arguments, never inside the text.
- **When.** The filter is read when the editor opens. Pasted names are resolved per distinct filter, 4 calls at once.
- **The server** checks the value again.
- **A report parameter** has a fixed filter: `[ReportParameter(…, Entity = "gl.Card", Filter = "…")]`. The Queryex is
  checked at startup and travels in the metadata.

**Tests**

- Farah turns the switch on in a line's cell and picks an inactive supplier, by keyboard too. A screen reader
  announces "Inactive".
- A change in the row changes the filter of the next search.
- A paste over 50 rows with 3 distinct filters makes 3 calls.

## Part P — Details pages

**Target:** 0004 §5.4, §5.5, §6.1, §8.2, §8.5, §9.3, §11; 0015 §2.2, §2.3, §5.3; 0024 §2.2, §2.3, §3.2, §9.2, §9.4;
0026 §9.3, §9.4; 0028 §11.3; 0029 §2.2, §3; 0030 §3.1, §12.2, §12.3; 0031 §3.3, §3.6, §5.2, §5.3, §6.2, §6.4, §6.5,
§6.6, §6.8, §8.1, §8.4, §9.1, §10.1, §10.2, §11.1.

**Why:** A distribution adds to the pages of a module without copying them.

This Part also gives details pages what documents need: cells with a small form, errors that are grouped, and notices
above the form.

### P.1 Places

A **place** is a named spot in a module's layout. The distribution fills it:

```ts
// the module's layout: <tm-place name="header.end" />, <tm-child-grid place="lines" …>
// the distribution, merged by key:
tmEntity('trade.PurchaseInvoice', { places: {
  'header.end': () => import('./project-fields'),
  'lines': [{ path: 'ProjectNumber', after: 'Item' }],
} })
```

- **What it holds:** fields, a card, a tab (`<tm-place>` inside `tm-details-tabs`) or grid columns. They are built with
  the same kit of components and belong to the same form.
- **A column** may state what §P.3 lists, and `repeat: true`: a new line starts with the value of the line above.
- **An unknown place or path** fails the client build.
- **An empty place** renders nothing. A filled one loads with the layout, so nothing jumps.
- **A tab's number.** `tm-details-tab` gains `count`, a number for a tab that shows no child collection.

### P.2 Values for a new record

A link may open a new record with some values filled in, such as an invoice for the customer on the page.

- **The link** is `TmUrls.create(entity, { values })`. The values travel in the URL's fragment, so no server
  log holds them. They take 64 KB at most, enough for a document of 500 lines.
- **Which values.** The declaration's `createValues` names the properties a link may set. Others are dropped.
- **With the defaults.** `defaults` may take `{ values, userId, today }` and may return a promise. Where both set the
  same property, the link wins, except for a list of lines:
  - The lines that `defaults` returns take the place of the link's lines, which it has read in `values`.
  - When it returns no such list, the link's lines stand.

**Example —** "Receive" on an invoice opens a new receipt. Its link gives one line, which holds only the purchase.
`defaults` looks up what is still to come and returns three lines, each with item, quantity and price. The receipt
opens with these three.

### P.3 Line grids

A line grid shows the lines of a record, such as those of an invoice, and edits them in place. Its component
`tm-child-grid` passes these inputs to `tm-grid`, with the line's row as argument: `dependentEdits`, `rowDeletable`,
`rowClass`, `extraMenuItems` and `defaults(rows)`. A column may also state:

- `editor: () => import(…)`: a component that edits several properties or a list of the line in one step. It opens in
  a small window over the cell, with Done and Cancel, and below 576 px in a drawer. A paste skips such a column;
- `covers`, the properties that it edits: an error on one of them stands on the cell, and going to it opens the
  component there;
- `parse: (text) => value`, for text typed or pasted (0004 §6.1);
- `display`, a component for a cell that shows several values;
- `decimals: (row) => number`, such as the decimals of the row's currency;
- `readonly: (row) => boolean`.

The component of an `editor` reaches its line through this function:

```ts
// @tellma/core/entity — inside the component of an `editor`, which draws its fields only
declare function injectTmLineEditor<L = TmJsonObject>(): {
  readonly line: Signal<L>;  // with the edits made here
  edit(values: Partial<L>): void;
  readonly at: Signal<string | null>;  // the property to start at
  readonly readonly: Signal<boolean>;
  readonly ready: WritableSignal<boolean>;  // false keeps Done disabled
};
```

**In lines of documents** the form of a line (spec 0042 §3.4) holds this component among its fields, and the form's own
Done and Cancel apply. Below 768 px the form takes the place of the window.

**Edits that come later.** `dependentEdits` fills other cells after an edit, such as the rate after the currency. It
may answer with a promise:

- Until the answer arrives the line counts as pending, so Save waits.
- The edits join the undo step of the edit or paste that caused them.
- An answer that a newer edit has overtaken is dropped.

**Where new lines go.** `insertAt: 'end'` on either grid puts the lines of the insert keys, of Copy line and of a
paste after the last one, and the focus on the first of them. The menu of the grid then leaves out its two Insert
items (0004 §8.5). The default, `'reference'`, inserts at the active row.

**Lines that nobody adds by hand, and grids without a line.** `tm-child-grid` gains two inputs:

- `add`, by default `true`. With `false` the grid has no empty row and binds no `newRow` (0004 §5.5), so neither a
  paste nor an insert command makes a line. On `tm-document-lines` the input may also be the string key for the text
  of the button that adds a line (spec 0042 §2.3);
- `emptyKey`, the string key of a text that shows in edit mode while the grid has no line. It stands below the empty
  row, or in its place under `add: false`. Without it, such a grid shows the message of view mode there.

**Totals.** `totals` accepts two more forms:

- `{ path, by }`, one total per value of `by`: "1,000.00 USD · 3,672.50 AED";
- a function of the rows that returns labelled figures, worked out with `TmDecimalMath`: "USD: Debit
  1,000.00, Credit 900.00, Difference 100.00".

**An amount and its currency.** In every text that users read, in every language, the amount stands before the code of
its currency, as in "1,500.00 AED", also in the caption of an assignment (0028 §11.3).

### P.4 Grouped errors

A paste of many lines may bring the same error many times. The summary then shows it once:

- **One item.** Equal messages on one column become one item: "Lines · Center: a value is required
  (lines 3, 5–9)". Choosing it goes to the first line; choosing it again goes to the next.
- **Equal** are messages that differ in the argument `line` alone. The item is worded without that argument.
- **The lines' own numbers.** The grid names the property that holds them: `numberBy: 'LineNumber'`. A
  line without a number yet is "new line 2". Without `numberBy` the item counts rows.
- **The limit** of 10 items (0031 §8.4) counts groups.
- **An error in lines that the user cannot edit** stands first, as text.

### P.5 Standard actions

- **Hidden, or under a condition.** A page may hide a standard action, or give it a condition with an optional
  `disabledReasonKey`: `standardActions: { clone: false, overwrite: false, edit: (entity) => boolean, delete: … }`.
  Without `overwrite` the conflict dialog offers Reload alone.
- **The button New.** `create: 'menu'` moves New into the Actions menu.
- **A refused delete shows the way on.** When a record that can be inactive is in use (`Fk.InUse`), the window says
  "This record is in use, so it can't be deleted. You can deactivate it instead.", with Deactivate for whoever may
  do so: on the page, and in a list for one record.

### P.6 Pages of documents

All documents share one frame (spec 0042). It uses the members below, and any details page may.

**Declared in metadata**

- **`document`** in the client metadata marks a type of document (its shape: spec 0042 §6.1). After all overrides are
  merged, each such entity gets the common columns, tabs, filters, tile and actions. The platform's own lists of
  actions leave out those that spec 0042 §4.1 names.
- **`documentPanels`** of `tmFeature` (spec 0042 §7.2) are merged by `id`. Two panels with the same `id` are
  refused as `duplicate-key` (0024 §2.3).
- **Extras.** `[DetailsExtras("missing", On = ExtraOperations.Save)]`, repeatable, says which of `Get`, `Save` and
  `Action` answer an extra; by default all do. The metadata states it, so the page asks for the extra only there. Any
  other request for it is refused with 400.

**Actions and addresses**

- **The frame's names.** The id prefix `document` and the member `state.document` of the page context belong to the
  frame.
- **Who started an action.** `run` of a list's page action gets `origin` as its last argument, so it may refuse an
  assistant.
- **What it answers.** `run` returns `Promise<void | TmActionResult>`. A result other than `done` goes as it is to
  whoever started the action, and the selection stays.
- **`keepLabel: true`** keeps the text of a button at every width.
- **The groups of the Actions menu** of a document are those of spec 0042 §4.1, in place of those of 0031 §10.1.
- **Addresses.** `?line=3` and `?tab=files` lead to that line or tab of a record.

**What a layout and a page may add**

```ts
// @tellma/core/entity
interface TmFieldRules {  // provided by a layout; optional
  rule(path: string): 'needed' | 'hidden' | null;
  proposed?(path: string): string | null;  // the localized reason of a proposed value, else null
}
// TmDetailsContext gains
prepareSave(step: () => void): void;
notice(order: number, content: Signal<TmDetailsNotice | null>): void;
keep<V extends TmJson>(key: string, value: WritableSignal<V>): void;
interface TmDetailsNotice {
  readonly text: string; readonly actions?: readonly TmPageAction[]; readonly dismissible?: boolean;
}
```

- **`TmFieldRules`** is asked by `tm-field` and `tm-child-grid`: `rule` for each field and column, `proposed` for
  each field and cell (`works[1].hours`). Spec 0042 §6.1 and §6.5 say how both show the answers.
- **`prepareSave`** may change the form, in one write that Undo takes back. Save runs it after the open editors have
  committed and before the cells are checked. It does not run while an upload runs or a cell is held (0031 §8.1).
- **`notice`** puts a message into the status strip under the header (0031 §5.3), by its order.
  - One with an order below 0 stands right after the error summary. So it takes the place of the platform's
    notices there, such as that of a restored draft. Every other one stands after them.
  - Of two with the same order, the one registered first shows. The page registers what comes next after an answer
    (§I.3) before it builds the layout, so that message stands before a notice of the layout.
  - Its `actions` are buttons at the end of the strip; below `sm`, two or more take a row of their own.
- **`keep`** stores a value in the draft (`TmDetailsDraft.kept`), such as the marks of proposed values. It follows
  Undo.
- **`tm-child-files`** takes `rules`, a function of the file: a removed file may stay in sight with a button Keep it,
  and Remove and the caption may be disabled with a reason. Its `count` leaves removed files out.
- **`tm-details-audit`** takes further `rows` of a label, a person and a time, such as "Posted by".

### P.7 Tests

- A field, a tab and a column added by Acme to a module's page: saved, validated and reached from the
  error summary.
- A create link drops a server-owned property. One with 500 lines opens, also after a sign-in. One of 65 KB is refused.
- A link sets a date and one line, and `defaults` returns another date and three lines: the page has the date of the
  link and the three lines. When `defaults` returns no lines, the line of the link stands.
- 40 lines without a center make one item; another message makes a second. With lines 1, 2 and 4, an error on the
  last reads "line 4".
- A journal in two currencies shows debit, credit and difference of each.
- A cell window: Escape restores the line and returns to the cell. An error on a property that it covers opens it.
  The form of a line shows the same component in place.
- 50 pasted lines whose rates arrive later: Save waits, and one Undo takes back lines and rates.
- With `insertAt: 'end'` the menu has no Insert items, and the insert keys on the first of three lines add a fourth.
- With `add: false` three rows pasted on the last line change that line alone. In a grid without a line, `emptyKey`
  stands in place of the empty row, and with `add` below it.
- Deactivate works from the window of a refused delete.
- A page action of a list answers an assistant with `refused` and a message. The assistant gets both, and the
  selection stays.
- A notice with two actions and an order below 0 hides the one of a restored draft, which shows once the first is
  gone.
- Of two notices of order 4, the one registered first shows, and the other once the first is gone.
- A total by currency reads "1,000.00 USD · 3,672.50 AED", and the caption of an assignment "12,400.00 SAR".
- A proposed field and a proposed cell give their reason as the description.

## Part Q — Centers

**Target:** 0011 §6.2; 0018 §5.2, §5.3, §5.4, §5.6; 0032 §6.

**Why:** The place of a center in the tree and its function say enough (spec 0045).

A center needs no type beside them. So this Part removes the type, and the database makes sure that the tree has one
top.

- **The type.** `CenterType`, its column, its enum, its field on the page and `Gl.Centers.ParentMustBeGrouping` are
  removed. Spec 0045 §3.4 says which centers may have children.
- **The migration** that drops the column carries `[AcceptsDataLoss("A center has no type")]` (spec 0038 §7.2),
  because its values are not kept. One version is enough for the drop: this Part is released before `1.0.0`, the first
  version in production (spec 0038 §4).
- **History and version.** `Center` becomes `[Temporal]` and carries `[BumpsVersionTag("gl.settings")]`. Spec 0045 §3
  adds its function.
- **One top.** `[UniqueIndex(nameof(ParentId), Where = "ParentId is null", Code = "Gl.Centers.OnlyOneTop")]`
  allows one center without a parent; the error stands at `ParentId`.
- **The top is fixed.** To delete, move or deactivate it is refused with 422 `Gl.Centers.TopIsFixed`, at `ids[i]` or
  `ParentId`.
- **What stays.** The refusals `Gl.Centers.HasChildren` and `Tree.Cycle`, and the rules for deleting centers (0018
  §5.4).
- **Samples.** `SampleCenter` loses its type. The step `gl.sample-centers` runs at Order 160, after the
  centers of spec 0045 §8, and hangs a sample without a parent below the top.
- **Tests and examples** of the merged specs that filter by `CenterType` filter by `Code` instead.

**Tests**

- Of two saves that each add a top at the same moment, one gets `Gl.Centers.OnlyOneTop`.
- An import without a parent column is refused, with an error on each row.
- The migration passes the check of spec 0038 §7.2 and keeps every center.
- The samples load.

## Part R — Assignment notes, and notices about any record

**Target:** 0021 §2.3, §3.1; 0028 §2.1, §3.1, §3.2, §3.6, §4.5.

**Why:** "Please check the center on line 3" belongs to the discussion of the document, where the next
reader looks for it. And a mention there must lead to the record, whatever its type.

**The note of an assignment**

- **It becomes a comment.** When the target's entity is `ICommentable` and the note is not empty, the
  assign statement of 0028 §3.2 also inserts, in the same batch, the comment that spec 0040 §7 describes. The batch
  publishes `comments.changed` once per resource.
- **The two stay equal.** An edit of that comment writes its new text into `core.Assignments.Comment`, and its
  deletion writes null. A new statement of the assignments writer does so in the same transaction, and
  publishes `assignments.changed` to its parties (0028 §4.5).
- **No second notification.** The comment sends none of its own: the assignee already has the assignment.
- **An email** about the assignment of a commentable record carries `hasComment`, and not the note. So does the
  example of 0028 §3.6.

**Notices about any record.** A notification type usually names one `TargetResource`. It may declare
`AnyTarget = true` in its place. Each request then names a stack's resource and an id, and the inbox, the toast and
the email link open that record.

**Tests**

- When 3 records are assigned with one note, each gets a comment, and the assignee gets one toast. An empty note
  writes no comment.
- An edit of the comment, and then its deletion, show in the tray, the trail and the Assignments page.
- Two notices of one type open a voucher and a customer.

## Part S — Examples that fit a ledger

**Target:** 0015 §11.2, §13.3; 0018 §1.4.

**Why:** Examples are copied, and these would delete entries. And some samples of Acme have the address of a stock
page.

**Examples.** A posted transaction is reversed, never deleted. So these examples of spec 0015 change:

| Place | The example becomes |
|---|---|
| §11.2, the `post` sketch | `RequiresVersions = true, Attempts = 3`; validate, enlist the transaction, `context.Update` of the state; no `context.Save` |
| §13.3, *Nesting* | the invoice's `cancel` enlists a reversing transaction: the same entries, on the same sides, with negative amounts |
| §13.3, the consumers' table | `post`, and `cancel` with its reversal: 2 round trips each; no `unpost`, no `void` |
| §13.3, *Round trips* | `batch.Refuse` (§F.1) in place of a bare `THROW` |

**Addresses.** A sample stack of the reference distribution whose page address is that of a stock stack keeps its
class and entity name, and gets an address of its own that starts with `demo-`:

| Sample | Address |
|---|---|
| `acme.Currency` | `demo-currencies` |
| `acme.Customer` | `demo-customers` |
| `acme.SalesInvoice` | `demo-sales-invoices`; its lines `demo-sales-invoice-lines` |

It is the `Segment` of `[ApiResource]` (0016 §4.1). It changes together with the stock stack that takes the old address.

## Part T — History and dated rows inside a save

**Target:** 0012 §4.2, §5.2, §8.4, §8.5, §9, §12.3; 0013 §2.1, §2.6, §3.2; 0015 §5.1, §6.7, §11.2;
0017 §2.3, §2.4, §4.4, §5.1, §5.2, §9; 0018 §1.4; 0019 §3.1; 0024 §9.2, §9.4; 0029 §2.2, §11.2, §12.1, §12.2,
§13.2; 0031 §3.1, §10.1; 0033 §9.1, §11.3, §12.2; 0034 §3.5.

**Why:** Spec 0039 keeps who changed which field, and finds the rate that holds on a day. Both must agree with
the data that the same transaction writes.

Three terms come from spec 0039. A **tracked** column is one whose changes are kept. A **dated table** holds rows
with the day from which each holds. An **as-of** page shows a record as it was at an earlier moment.

### T.1 Old and new values

The history needs the value before a change and the one after it. The statement that makes the change reports both,
so they cannot disagree with the data.

- **Captures.** For a table with tracked columns, every `INSERT`, `UPDATE` and `DELETE` of the emitter fills a
  capture table from its `OUTPUT`, as 0012 §8.5 does for blob columns. This holds at any depth, for saves,
  `context.Update`, `activate`, `deactivate`, enlisted writes and deletes.
- **A captured row** holds its id, the id of its parent, its label (spec 0039 §6.3), and the old and the new value
  of each tracked column. A statement that also captures a blob column feeds both by 0012 §8.4.
- **Raw SQL.** `batch.Track<T>(ids, action)` fills the captures of these records around the raw statements of the
  batch (spec 0039 §7.3). A batch whose `Sql` writes a tracked table without `Track` throws
  `InvalidOperationException`.
- **Exempt** are the platform's own statements on columns that nobody can track, such as the counts of a tree.

### T.2 The history statement

- **One per batch.** `HistoryWriter` adds one contribution, which covers the host and every enlisted group. Spec 0039
  §7.3 says what it writes.
- **Its place.** It stands after the groups, `SaveOptions.OnPersist` and the last statements (§C.3), and before the
  last directory copy and the access guards.
- **Notes.** What an action notes through `IRecordHistory` is part of the recording of 0015 §5.1, so a replay
  writes it once.

### T.3 The kept version of a record

An action may keep a file with an event of the history, such as the PDF of an invoice that a new one replaces.

- **Blob kind** `record-version`: PDF only, 20 MiB at most, no thumbnail.
- **Where.** `[BlobReference]` may stand on an `[InsertOnly]` table of Core without a stack. The class that
  writes the table confirms the blob in its own statement, under the conditions of 0017 §4.4. Otherwise the
  write fails with `Blob.NotAttachable`.
- **Who.** `BlobReadAccess.ByRecord`: the row names its record in the columns `Resource` and `RecordId`. The
  stack registry finds the stack. Whoever may read that record's history (spec 0039 §8.2) may download the file, and
  anybody else gets 404.

### T.4 Dated tables

An operation may read a rate that somebody changes a moment later. Each dated table has a version tag, so the
transaction notices it.

- **Tag.** Each dated class registers the plain tag `dated.<name>`, such as `dated.acme.discountrate`. Every
  write of the table or of its child tables bumps it.
- **Cache kind.** The rows are cached under the kind `dated`. Its limit counts rows: `EntityRows` of `Tellma:Cache`.
- **Before the commit.** The persist batch depends on the tag of each dated class that the operation read.
  When one has moved, nothing is written, and the operation is worked out again (§F.2).
- **No replay.** The recorded statements are not replayed (0015 §5.1), because their figures came from the old rows.

### T.5 The last day of a range

A property with `[ExclusiveEnd]` stores the first day after the range, and people see the last day covered
(spec 0039 §3.3). So a range that ends with March 2026 is stored as 1 April, and people read and type 31 March.

- **The mark travels.** `TmPropertyMetadata`, `TmValueDescriptor`, `ReportColumn` and `ReportColumnSpec` gain
  `exclusiveEnd`. A report column has it when its path ends at such a property. An expression does not.
- **One day less is shown,** and the day is added back when a value is read. This holds in `tm-value`,
  `tm-value-editor`, grid columns, column filters, the Excel codec in both directions, report cells and report exports.
- **Chip and URL** keep the day that was typed.
- **An expression** uses the stored day. Its author reads so where the field is chosen: in `fields` mode the path
  picker shows "To (first day after the range)", from `tm.pathPicker.exclusiveEnd`.
- **For assistants** the platform ends the description of the property (Part V) with "This is the first day after the
  range."

### T.6 An earlier version on the page

A stack with `[ShowAsOf]` offers a page that shows a record as it was at a moment:

- **Indexes.** The attribute gives the history table of the root an index that begins with `Id`, and each child's one
  that begins with its parent key.
- **Route** `/{t}/{segment}/{id}/as-of?at=<instant>`, only for these stacks. `TmUrls.asOf(entity, id, at)`
  builds it, and `TmRouteMatch.kind` gains `as-of`. The page is that of spec 0039 §9.
- **Page action** `details.as-of`, "Show as of…", also for these stacks only, in the menu group of the
  record, after Clone.

### T.7 The reference distribution and tests

The reference distribution gains the discount plan of spec 0039 §2, and tracks fields of `acme.SalesInvoice` and
of its lines.

The tests of spec 0039 §11 prove this Part. Besides:

- A save of three levels, an action's `Update`, `activate`, an enlisted save and a delete each fill the
  captures.
- A raw `UPDATE` without `Track` throws; the count of a tree does not.
- A table with a blob column and a tracked column keeps both captures right in one statement.
- `record-version` with `ByRecord` passes the check `blobs`; on a table with a stack of its own it fails.
- The path picker and `tellma_describe` both say that the `To` of a range is the first day after it.

## Part U — Distributions in their own repository

**Target:** 0011 §1.2, §6.1, §6.2, §6.3; 0012 §4.3; 0013 §5.7; 0014 §4.1, §9; 0018 §7; 0024 §1, §2.1, §2.6.

**Why:** Every distribution but Acme lives in its own repository and takes the platform as packages (spec 0038). And the
data of a distribution, such as its chart of GL accounts, changes from release to release without a version typed by
hand.

Acme lies in the platform's repository, in `distributions/acme`, and builds there on the platform's sources (spec 0038
§6.2). The rules of this Part hold for it too.

A developer may work on the platform and another distribution at once. For this the distribution's clone lies inside a
platform checkout, beside Acme. It is then a **linked clone** (spec 0038 §6).

### U.1 Projects

- **References** are packages, never paths to the platform. Of the distributions, only Acme is in the
  platform's pnpm workspace, with its client and its browser suite (spec 0038 §6.3).
- **Web project.** It holds references only. `Tellma.Core.AspNetCore` brings the port look-up in `.dev-ports.local`,
  the SPA proxy and the publish settings. So `SpaRoot`, `SpaProxyServerUrl` and `SpaProxyLaunchCommand` leave the
  project.
- **The port look-up** ends at the root of the repository that holds the project, the first folder with `.git`:
  in the build files, in the host and in `tellma-client` alike. So a linked clone never takes the platform's
  ports (spec 0038 §2).
- **Client project.** The esproj sets only what spec 0038 §2 lists.
- **`UseDevelopmentTools()`** of `Tellma.Core.AspNetCore` (spec 0038 §8) brings the local provisioning trigger
  of 0011 §6.3 to every distribution. Outside Development it does nothing.
- **The taxonomy test** compares `taxonomy.json` with the folders under `distributions/` that git tracks, so not
  with a linked clone.

### U.2 The migrator

One refusal stops `migrate` for all companies, so it asks all its questions before the first change.

**Refusals about a company.** Outside Development, `migrate` first reads the platform version of every company that
it would migrate, from the newest row of `dbo.__TellmaSchema`:

| Command | Exit | Code | Refused when |
|---|---|---|---|
| `migrate` | 2 | `too-far-behind` | a company is more than one step behind (spec 0038 §7.2) |
| `migrate` | 2 | `step-behind` | in a company, the provisioning step that a pending migration names is not at its `StepVersion` |
| `migrate`, `provision` | 2 | `preview-live` | the build is a preview, and a company has the category Live |

The option `--any` lifts the first two refusals for a company of the category Sandbox, never for a Live one.

**Refusals about a migration.** In Development too, `migrate` runs the check of spec 0038 §7.2 on the pending
migrations. It refuses with `data-loss` or `insert-only` (exit 2).

**The version of a company.** Each successful run writes its platform version to the row of its fingerprint, also
when that row is already there. A company that is ahead of the build keeps its row.

**A renamed column takes four versions,** in place of the three releases of 0012 §4.3 and 0018 §7. So the previous
build misses nothing when it is put back (example: spec 0038 §7.2).

| Version | Reads | Writes | Does also |
|---:|---|---|---|
| 1 | old | both | adds the new column and copies the values |
| 2 | new | both | copies again the rows that the previous build wrote during the deployment of version 1 |
| 3 | new | new | makes the old column nullable, and takes it out of every key, index and check |
| 4 | new | new | drops the old column |

**A renamed name in stored rows** (0014 §4.1, §9) ships its `Alias` for one version, while a provisioning step
rewrites the rows. The version before the rename already has the alias from the coming name to the present one (spec
0038 §7.1).

### U.3 Steps that run again

A provisioning step fills a company with data, such as its chart of GL accounts, and normally runs once. It must run
again when a release brings other data. A hash of the data tells it:

```csharp
// ITenantProvisioningStep gains
string? ContentKey => null;  // a hash of the data that the step writes; 64 characters at most
```

- **When a step runs.** One of these is enough:
  - it has no row in `dbo.__TellmaProvisioning`;
  - its `Version` exceeds the recorded one;
  - its `ContentKey` is not null and differs from the recorded one.
- **The record.** `dbo.__TellmaProvisioning` gains the column `ContentKey nvarchar(64) NULL`, written with the
  completion.
- **`Version` counts changes of the step's code, `ContentKey` tells changes of its data.** So one more GL account in
  a release runs `gl.chart` again in every company.
- **The name never changes** and never carries a hash: a step under a new name is a new step.
- **Rows of the earlier run.** A step that runs again meets them. Its own spec says what it does with them.
- **Before the steps,** every run does its fixed tasks: the rights (§A.2), the former names and the directories
  (§C.4, `core.directories`), and the series of document numbers (spec 0041 §4.3).

### U.4 The first settings of a company

A new company starts with the defaults of `core.settings` (0013 §5.7), such as one language and the time zone UTC. A
distribution can state others: the second and third names, the languages, the time zone, the region and the digits.
The first name comes from the registration of the company (0011 §3.7).

```csharp
// Tellma.Core.Abstractions.Settings; a distribution registers at most one
public interface ITenantSettingsDefaults { TenantSettingsDefaults For(TenantDescriptor tenant); }
public sealed record TenantSettingsDefaults(string? Name2 = null, string? Name3 = null,
    IReadOnlyList<string>? Languages = null,  // the first is the primary one
    string? TimeZone = null, string? Region = null, DigitStyle? Digits = null);
```

- **When it is read.** `core.settings` reads it once, for a new company that `Seed:Tenants` does not list. It runs
  before any step that fills a list, so names in the second language arrive with the rows. Later the page Settings
  decides.
- **The values** pass the checks of `settings/save`, and names and languages go to the catalog too. What is empty
  keeps the default of 0013.

### U.5 `tellma-client`

- `upgrade` and `e2e-host` (spec 0038 §7.2, §8) join `emit`, `serve` and `build`.
- `tsconfig.app.json` joins the presets of `@tellma/core-tools`.
- The command finds the platform by walking up to the folder that holds `taxonomy.json`. It runs the platform's
  generated-asset steps for every linked clone, not for Acme alone.

### U.6 Tests

- An untracked clone under `distributions/` leaves the taxonomy test green.
- Of three companies, one is two minor versions behind: `migrate` exits with 2, and none has changed.
- A run without a schema change moves `PlatformVersion`. `migrate` and `provision` both refuse a preview build when a
  company is Live.
- A step with another `ContentKey` runs once. The next run skips it.
- With defaults in English and Arabic, every row that a step writes has both names.

## Part V — Registers that modules add to

**Target:** 0012 §3.1; 0013 §1.1, §1.3, §3.1, §3.2, §7.6, §7.7, §10.1, §10.2, §10.4, §11, §12; 0015 §2.2;
0016 §4.1, §11.5; 0017 §1.3; 0020 §7.9; 0021 §2.3, §6.3; 0027 §3.2.

**Why:** Some lists of the merged specs are closed, or hold only what Core has. Modules need entries of their own,
and a distribution its own words for some of their texts.

**Cache kinds.** A module may keep a cache of its own, such as the books of each company. `VersionedCache` (0013
§3.1) is in `Tellma.Core`, which no module references. So the module declares a kind and gets its store from a
factory:

```csharp
// Tellma.Core.Abstractions.Caching; ITenantCacheKey, TenantCacheKey, TenantUserCacheKey and CacheLoad move there
public interface IVersionedCacheFactory  // a singleton
{
    IVersionedCache<TKey, TValue> Create<TKey, TValue>(string kind, long sizeLimit,
        Func<TKey, ITenantDatabase, Task<CacheLoad<TValue>>> load, Func<TValue, long>? sizeOf = null);
}
public interface IVersionedCache<TKey, TValue> : IDisposable;  // the public members of VersionedCache

contribution.CacheKind("gl.books");  // in the module's feature
```

- **The store** is created once, in the constructor of a singleton of the module. `load` and `sizeOf` do what
  `LoadAsync` and `SizeOf` do in 0013 §3.1. The limit comes from the module's own options.
- **The name** has the form of a plain tag (0013 §2.1). Startup refuses one that is declared twice. `Create` throws
  `InvalidOperationException` for one that is not declared or has a store already.
- **Measures.** The cache is metered as the other kinds are, with its name in the tag `cache.kind`.

**Value sets from services.** Some value sets depend on what the modules register.
`contribution.ValueSet(name, provider)` takes a function that lists the entries from the registered singletons:

```csharp
contribution.ValueSet("gl.Purpose", services => GlPurposes.Entries(services.GetServices<IPurposeCatalog>()));
```

- The function runs once, after composition and before the client metadata is written, without database or
  configuration. All rules of 0013 §7.7 hold.
- So `gl.Purpose` lists the purposes of every `IPurposeCatalog` (spec 0046 §7.2), a distribution's too.
- `gl.TransactionType` and `gl.EntryRole` list the shapes and roles that are declared, and the names that
  `contribution.RetiredShape(name)` and `.RetiredRole(name)` keep (spec 0048 §3.2).

**Text keys.** The resource audit of 0013 §12 lets every `History_<action>` pass, because the history keeps the names
of renamed actions (spec 0039 §8.3).

**Other words for a module's text.** A feature may reword texts that the `Strings` of an earlier feature declare,
such as `Trade_SpotPurchase`. It ships `Resources/Rewordings.resx` with satellites, under the same keys.

- **Everywhere.** `StringPackComposer` lays these entries over the merged packs in feature order, and every localizer
  of a `Strings` reads them first. So pages, labels, exports and messages show the new words.
- **The whole text.** An entry replaces all of it. It gets the arguments that the module gives, and repeats those
  that the reader needs.
- **One language alone** is enough: a language without the entry keeps the module's text.
- **An unknown key.** `core.string-pack` refuses an entry, in any language, whose key no earlier feature declares. So
  the resource audit leaves this file out. One key in two `Strings` stays refused.
- **An empty text.** A module may ship one for a distribution to fill. Until then `TmServerText.has(key)` is false,
  and the page shows nothing there.
- **The client's own texts,** `tm` and `tmUi`, are reworded in `strings()` (0024 §7.3).

**Descriptions for assistants.** An assistant must know what a name does not say, such as when to ask the user. The
text stands in the code beside the member, and `tellma_describe` shows it:

```csharp
[SaveDescription("Write one line for each day.")]  // on an entity class; Tellma.Core.Abstractions.Api
[Description("Why the visit was made. Ask the user.")]  // on a member; System.ComponentModel
[property: Description("Leave it empty for today.")] DateOnly? AsOf  // the same, in an arguments record
```

- **On a member of an entity:** a property, a list of lines or an embedded record, also one that a distribution adds
  (Part K). The text stands in the row of that member. `PropertyMetadata` and `ChildCollectionMetadata` gain
  `string? Description`.
- **On a member of the arguments** of an action or a coded report, the text is the `description` of that member in the
  JSON schema.
- **For Save.** The text of `[SaveDescription]` stands with the operation `save`, unless the stack is read-only for
  assistants. `StackDescriptor` gains `string? SaveDescription`.
- **With base classes.** The texts for Save of a class and of its bases stand together, the class's own first. So
  the text of `DocumentEntity` (spec 0041 §10) ends that of every document.
- **In English only,** as the descriptions of stacks and actions are. The client metadata leaves these texts out.

**New entries.** This spec and the later ones add these entries to the registers of the merged specs. For a schedule
the table gives its id, its key and its cron expression:

| Register | New entry | Owner |
|---|---|---|
| Client events (0021 §6.3) | `comments.changed` | spec 0040 §8 |
| | `gl.books.changed`, no payload, to every connected user | spec 0043 §3 |
| Notification categories (0021 §2.3) | `discussions` | spec 0040 §6 |
| Cache kinds (0013 §3.2) | `dated` | §T.4 |
| | `gl.books`, `gl.rates` | spec 0043 §9.1 |
| | `gl.chart` | spec 0046 §10 |
| Blob kinds (0017 §1.3) | `record-version` | §T.3 |
| | `document-file` | spec 0041 §3.3 |
| Built-in schedules (0020 §7.9) | 100, `gl.fiscal-years`, `30 1 * * *` | spec 0043 §13 |
| | 101, `gl.draft-entries`, `0 2 * * *` | spec 0049 §4.1 |

**Menu.** Each new page has an order number in its section of the menu, beside those of 0027 §3.2. The sections
`purchasing` (order 12) and `selling` (order 14) are new.

| Section | Pages with their order | Spec |
|---|---|---|
| `financials` | Journal vouchers 10; 11 is free for a journal of a distribution | 0050 |
| | Payment vouchers 12, Receipt vouchers 13, Invoice cards 14 | 0052 |
| | cards and parties 20 to 26 | 0044 |
| | Items 45 | 0045 |
| | GL accounts 50 | 0046 |
| | Entries 60, and the seven reports 61 to 67 | 0051 |
| | Customer ageing 70, Supplier ageing 71 | 0052 |
| | Exchange rates 90, Enter rates 91, Months 95 | 0043 |
| | Corrections 96 | 0049 |
| `purchasing` | Purchase cards 10 | 0052 |
| | Purchase contracts 20, their changes 21 and ends 22; Open purchases 40 | 0053 |
| | Purchase invoices 30, Prepayment invoices 31, Credit memos 32, Receipts 33, Spot purchases 34 | 0054 |
| `selling` | Sales cards 10 | 0052 |
| | Sales contracts 20, their changes 21 and ends 22; Price lists 23; Open sales 40 | 0053 |
| | Sales invoices 30, Prepayment invoices 31, Credit memos 32, Deliveries 33 | 0055 |
| `administration` | Company 26, Currencies 28 | 0043 |
| | Centers 30, Units 31, Payment channels 32, Item families 33 | 0045 |
| | Statement lines 34, Movement types 35, Purposes 36, Tax codes 37 | 0046 |
| | Other party types 38 | 0044 |
| | Journal categories 39 | 0050 |
| | Document numbers 45 | 0041 |

**Tests**

- A cache kind of a test module without a reference to `Tellma.Core` is metered, and evicted by its own limit. A kind
  declared twice fails startup.
- A purpose of Acme is in the emitted value set, in both languages.
- No two pages of one section have the same order.
- Acme rewords one text of a module in both languages: the page, an export and an error message show it. A text
  reworded in Arabic alone keeps the module's English.
- A rewording with an unknown key fails startup.
- `tellma_describe` shows the description of a property, of a list of lines, of an embedded record and of a column that
  Acme adds to a line, each in its row, and that of an argument in the JSON schema. A type's text for Save stands
  before that of its base class.

## Definition of done

- Each Part is one pull request, after the Parts it needs, with its startup checks and tests. The reference
  distribution uses it, so its end-to-end tests cover it.
- Client metadata, OpenAPI and MCP show the new members; strings exist in English and Arabic; pages pass
  axe from 390 px; the README of each touched project names the contract.

## Decisions record

| Decision | Reason |
|---|---|
| Rights withheld by the database, not triggers | the code it guards against could disable a trigger |
| The emitter copies the directory row from the typed table | no service can forget it |

## Review flags

- **§A.3** closes a company when protection is missing. The operator's alert must exist before the first
  production company.
- **§C.5** shows whoever may read an entry a few columns of its document and of its card (spec 0044 §6), also when
  they may not open them.
- **§F.2** runs methods more than once. One with an outside effect must call `BeginExternalOperation`.
- **§U.2** stops the migration of all companies when one of them, such as a frozen one, is too far behind.
