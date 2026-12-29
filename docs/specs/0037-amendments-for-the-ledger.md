# Spec: Amendments for the ledger

- **Author:** Ahmad Akra
- **Date:** 29 December 2026

**Status:** Proposed. Not implemented yet.

## Context

Specs 0038 to 0055 add a general ledger, documents and trade to the platform. The merged specs, 0001 to 0036,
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
| B | 0008, 0010, 0012, 0015, 0016, 0029 | several-column keys, conditions, computed columns, the order of lines; filters over the lines of a record | — | 0039 to 0041, 0043 to 0047, 0050, 0052 to 0055 |
| C | 0012, 0014, 0015, 0024, 0029, 0030 | directories: one row per document or card of any type; names that never change | B | 0038 to 0042, 0044, 0046, 0052 |
| D | 0011, 0012, 0015 | a read-only record over a view; ids shared by two tables | — | 0038, 0047, 0051 |
| E | 0012, 0015, 0016, 0020, 0024 | one writer at a time per company | — | 0039, 0041 to 0043, 0045 to 0047, 0049, 0052, 0053 |
| F | 0012, 0015, 0020 | refusals inside the transaction; working out again | E | 0039, 0041 to 0043, 0045 to 0047, 0049, 0052, 0053, 0055 |
| G | 0012, 0015, 0016 | server-owned values in actions; lines that the server adds; a deleted line that comes back | — | 0040, 0041, 0049 |
| H | 0015, 0016, 0029, 0030, 0031 | actions carry versions, report errors on lines, and judge a right on their result | — | 0041, 0042, 0049 |
| I | 0015, 0016, 0019, 0020, 0024, 0029, 0030, 0031 | questions before a write: a yes covers the figures seen, and an answer may carry a value; question windows | G, H | 0041 to 0046, 0048, 0049, 0052 to 0055 |
| J | 0015, 0016, 0020, 0031 | save and act in one step | C, F, G, H, I, T | 0041, 0042, 0049 |
| K | 0012, 0015, 0016, 0019, 0029, 0031 | a distribution's columns on a module's lines; values that only a request carries | P | 0041, 0044, 0050, 0054, 0055 |
| L | 0012, 0014, 0032 | the period of a role, and ending it at this moment | K | — |
| M | 0012, 0016, 0029, 0033, 0034, 0035 | notices, row kinds, links, pages and thousands in reports | — | 0043, 0044, 0047, 0051 to 0053 |
| N | 0024 | exact arithmetic and page budgets in the browser | — | 0042, 0045, 0048, 0050, 0052, 0055 |
| O | 0006, 0024, 0029, 0031, 0033, 0034 | inactive rows in pickers; filters of a picker | — | 0044 to 0046, 0050, 0054 |
| P | 0004, 0015, 0019, 0024, 0026, 0028, 0029, 0030, 0031 | places, new records, line grids, grouped errors, pages of documents | — | 0039 to 0042, 0044, 0045, 0049, 0050, 0052 to 0055 |
| Q | 0011, 0018, 0032 | centers form one plain tree | B, spec 0038 | 0045 |
| R | 0021, 0028 | the note of an assignment is a comment; notices about any record | spec 0040 | 0040, 0041 |
| S | 0015, 0018 | examples that fit a ledger | — | 0041, 0043, 0044, 0049 |
| T | 0012, 0013, 0015, 0017, 0018, 0019, 0024, 0029, 0031, 0033, 0034 | a record's history and dated rows inside a save | A, C, F | 0039, 0055 |
| U | 0011, 0012, 0013, 0014, 0018, 0024 | distributions in their own repository; steps that run again; first settings | — | 0038, 0043, 0044, 0045, 0046 |
| V | 0012, 0013, 0015, 0016, 0017, 0020, 0021, 0027 | registers that modules add to: caches, value sets, texts, events, the menu; descriptions for assistants | — | 0040, 0041, 0043 to 0046, 0048 to 0055 |
| W | 0012, 0013, 0021, 0024, 0028, 0031 | people in Arabic sentences | — | 0039 to 0042, 0049 |

A Part may also name a Part or a later spec that its row does not list. Such a sentence, and its test, are built with
the later of the two.

In the diagram, an arrow leads from a Part to one that needs it. The Parts that it leaves out can be built at any
time, but Part R needs spec 0040 first. Part Q also needs spec 0038.

```mermaid
flowchart LR
    A["A: insert-only tables"] --> T["T: history"]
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
    H["H: versions"] --> I
    H --> J
    P["P: details pages"] --> K["K: added columns,<br/>request-only values"]
    K --> L["L: period of a role"]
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

- **Shape.** The module's class derives directly from `Entity<int>` or `Entity<long>`: no audit columns, no
  version, no child collections. A parent is a plain `[References]`.
- **A distribution may add columns.** Its class derives from the module's, inherits `[InsertOnly]`, and takes its place
  with `UseEntity` (0012 §2.8). Each added column may be empty, because older rows have no value in it and never get
  one:

  ```csharp
  public sealed class AcmeEntry : Entry { [MaxLength(20)] public string? ProjectNumber { get; set; } }
  ```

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

- an `[InsertOnly]` class that breaks the shape of §A.1, or is `[Temporal]`, activatable or an `IJobEntity`. The check
  looks at the shape of the module's class;
- a distribution's class that adds anything but columns that may be empty;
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
- Acme adds a column to an insert-only class: the host starts, the column is stored, and `UPDATE` of it fails. With a
  column that needs a value, or with a child collection, the host does not start.
- The denial is revoked by hand. Once the `settings` tag moves, or the clock is 10 minutes ahead,
  tenant 42 answers 503 and tenant 43 answers 200. After a migrator run tenant 42 answers again.

## Part B — Keys, conditions and lines

**Target:** 0008 §1.2, §2.3, §2.4, §3, §11, §13.6, Appendix A; 0010 §F.12; 0012 §2.2, §2.3, §3.2, §4.1, §8.1, §8.2,
§11.4; 0015 §5.2, §6.4, §6.6, §7.4, §11.2, §14.2; 0016 §5.6; 0029 §3, §13.

**Why:** Many rules of a ledger are "one row per pair" or "this column only when that one". They belong in
the database, with an error a user can read. And people look for a document by what stands on its lines.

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
public sealed class ReadOrderAttribute : Attribute;  // on the int property Ordinal of a child class
public sealed class NoLockEscalationAttribute : Attribute;  // on type
// [TableIndex] gains string? Where and string[]? Include; [References] gains bool Index = true
```

**Example —** one valid rate per currency, source and day; and a rental that does not end before it starts:

```csharp
[UniqueIndex(nameof(CurrencyId), nameof(Source), nameof(RateDate), Where = "IsReplaced = false")]
public class ExchangeRate : …
{
    [Range(typeof(decimal), "0", "999999999999", MinimumIsExclusive = true)] public decimal Rate { get; set; }
}

[Check("Period", "EndsOn is null or EndsOn >= StartsOn",
    Code = "Acme.Rentals.EndBeforeStart", ErrorOn = nameof(EndsOn))]
public class Rental : … { … }
```

### B.2 Rules

**Where a rule is written**

| The rule concerns | It is written as |
|---|---|
| one value, such as a rate above zero | an attribute such as `[Range]`, checked in C# |
| several columns of one row | `[Check]` in the database, and the same rule in C# |
| two rows with the same values | `[UniqueIndex]` in the database; the pipeline looks for them first |
| anything else about other rows, old values, today's date or rights, and every warning | C# alone |

- **`[Check]` is the last line of defence.** It stops a wrong row that some other code writes. By itself it would tell
  the user about one row only, and late.
- **So the validator holds the same rule,** written by hand, with the code that the attribute names. The user gets all
  errors at once, each on its own row:

  ```csharp
  if (rental.EndsOn < rental.StartsOn) ctx.Errors.Add(i, x => x.EndsOn, "Acme.Rentals.EndBeforeStart");
  ```

- **When the database refuses** (SQL 547 on `CK_…`), the user gets the same code. On an insert-only table it is a
  defect of the program: 500.

**Names and expressions**

- **Names** in the database: `UX_<Table>_<Column1>_<Column2>`, `CK_<Table>_<Name>`.
- **Expressions** are Queryex over the same row, turned into SQL when the model is built. `Where` holds only
  what a filtered index accepts: comparisons with literals, `in`, null tests, joined by `and`.
- **Computed columns** are owned by the database (0012 §2.4). `SignedValue` of an entry is
  `[Computed("if(Side = 'Debit', BookValue, -BookValue)")]`.
- **A computed column that is never empty.** When the type of the property is not nullable, the migration writes
  `PERSISTED NOT NULL`. EF Core alone leaves `NOT NULL` out. SQL Server then takes the column for nullable, and a view
  that selects it for a required property is refused (§D.2).
- **SQL Server stores only a deterministic column,** and `CONVERT(date, '00010101')` counts as not deterministic. So
  the functions of Queryex that count from a fixed date, such as `weekday`, `startOfWeek` and those of the Ethiopian
  calendar, write it with a style: `CONVERT(date, '00010101', 112)` (0008 §13.6). A computed column may then use them.

**Unique keys**

- **Empty values are equal** in a unique index. A key that allows many empty rows says so:
  `Where = "NumberKey is not null"`.
- **Checked twice.** In round trip 1 the pipeline looks for a duplicate in the payload and in the table,
  among the rows that the operation will leave inside the `Where`. Two saves at the same moment may both pass. The
  index then refuses the later one (SQL 2601), and the user gets the same code on the same path.
- **Which rows lie inside the `Where`** is decided in SQL, and not in C#. For this, round trip 1 sends the columns that
  the `Where` reads together with the key values. It costs no further round trip.
- **A dated class** holds values that apply from a day on (spec 0039 §3.1). Its own validator finds two rows with the
  same first day, so the pipeline does not look for them. When two saves meet and only the index finds them, the user
  gets the validator's code, `Dated.SameFrom`.
- **Updates before inserts.** A key with `Where` may pass from one row to another in one save. So the existing roots
  of such an entity are updated before new ones are inserted, and in an action its `Update` runs before its inserts.
  Example: the correction of a used exchange rate marks the old row as replaced and adds a new one for the same day.
- **An entity with an editable reference to itself,** such as a tree's parent, does not get this order: an existing
  row may point to a new one, which must be there first.

**The order of lines**

`Ordinal` is the place of a line in its list. The server writes it, and nobody types it.

- **Written at each save.** An `int Ordinal` marked `[ReadOrder]` gets 1, 2, 3… in the order in which the rows stand in
  the payload, separately for each parent. The value that a client sends is ignored. So a user inserts, moves and
  deletes lines freely.
- **Read in that order.** Details, `Before`, the read-back and exports return the rows of the collection by `Ordinal`.
  A collection without the mark comes by `Id`.
- **One count per collection.** A page may spread one collection over several tabs. It sends the tabs in their order,
  and the numbers run on from tab to tab.
- **It names no line.** The number changes when a line moves, so links, entries and the history use the line's `Id`.
  It has no unique key, and the history does not track it.

**Indexes and locks**

- **Fewer indexes.** `[References]` creates no index with `Index = false`, nor when a declared index without `Where`
  begins with the same column.
- **Lock escalation.** For a write of many rows SQL Server may lock the whole table. `[NoLockEscalation]` creates the
  table with `LOCK_ESCALATION = DISABLE`, so one such write never locks the others out.

**The errors**

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `Unique`, or the attribute's `Code` | 422 | another row holds the same values | `properties` |
| `Check.<Table>.<Name>`, or its `Code` | 422 | a condition is false | `property` when `ErrorOn` is set |

The error never says which record holds the values: the user may not be allowed to see it.

### B.3 Filters over the lines of a record

A filter of Queryex reads the record itself. `any` and `all` let it look at the record's lines:

| Text | A record is found when | Without lines |
|---|---|---|
| `any(Lines)` | it has a line | not found |
| `any(Lines, p)` | some line meets `p` | not found |
| `all(Lines, p)` | no line fails `p` | found |

**Example —** The receipts of tenant 42 that bring something of the purchase card 102:

```text
any(Lines, PurchaseCardId = 102)
```

**What the text means**

- **`p` is read at the line.** Its paths start there: `PurchaseCardId`, `Item.Code`. The record is reached through the
  line's own navigation, such as `Receipt.DocumentDate`.
- **One line or two.** `any(Lines, PurchaseCardId = 102 and Quantity > 5)` asks for one line that has both.
  `any(Lines, PurchaseCardId = 102) and any(Lines, Quantity > 5)` is also met by two lines, each with one of them.
- **An empty value** makes a comparison such as `Quantity > 5` false (0008 §9.2). So a line without a quantity fails
  it, and `all(Lines, Quantity > 5)` is false.
- **An empty list** meets every `all`. Who does not want that adds `and any(Lines)`.
- **Lines of lines** are reached by nesting: `any(Lines, any(Splits, CenterId = 7))`.

**Where it may stand**

- **In every row filter:** column filters, the advanced filter, saved and named filters, the filter of a right, reports,
  exports and `tellma_query`.
- **Nowhere else.** In a select, an order, a grouping, an aggregation or a filter over groups it is refused with
  `QX4009`. There is no `count(Lines)`: that is a query on the lines.
- **The first argument** is a child collection of the entity (0012 §2.2). Any other name is `QX3008`. So a filter
  cannot reach a table beside the record, such as its shares, and guess at rows that the user may not see.

**Rights.** A path inside `any` or `all` passes the same test as any other path (`QueryTraversalRule`, 0015 §5.2).
Discovery (0008 §2.4) reports it with its collection: `Lines.PurchaseCard.Name1`. Whoever may read the record may read
its lines. But of the cards on them, a user without a right to cards may filter only by what a line shows of a card, its
`[RelatedSelect]` columns such as code and name (0014 §5.3), and not by its supplier.

**How it is built**

- **The grammar stays:** 0008 §5.2 already reads the text as a call. But the binder needs a form of its own for these
  two names, because their second argument is read at another row.
- **Two merged rules gain this exception.** Principle 6 of 0008 §1.2 says that a new function never changes the binder.
  Decision 10 of Part F in 0010 says that the language has no syntax for collections.
- **The SQL** is the semi-join of `FilterTree.Exists` (0010 §F.12), so a record is found once, however many of its lines
  match. `all(Lines, p)` is `not any(Lines, not p)`. Each one counts toward the limit on joins (0014's `AccessLimits`).
- **The files of a document** and other shared children (§C.2) join on their foreign key and the record's id.
- **The language version** stays 1 (0008 §17), because no text changes its meaning.

**On a list page.** A header column may show one line only, such as the purchase of a receipt's first line. Its filter
should still find a receipt by any line. The column says so with `filterIn`:

```ts
// a choice in the filter of this column writes any(Lines, PurchaseCardId in (102))
columns: ['Code', { path: 'PurchaseCard', filterIn: 'Lines' }, 'DocumentDate']
```

- **Several collections.** `filterIn: ['Lines', 'Changes', 'Ends']` writes one `any` for each and joins them with `or`.
- **For references alone,** whose filter is a list (`in`). The lines of each collection have a reference of that name.
- **The rest stays:** the funnel, the picker, the chip and the address (0029 §13).

### B.4 Three startup refusals

- **Two lists of one line class** on one parent: their rows would mix. Each list has its own class.
- **A decimal with no column type:** Entity Framework would choose `decimal(18,2)` and lose digits.
  Each states its type: `[Column(TypeName = "decimal(19,4)")]`.
- **`[ReadOrder]`** on a property that is not `int`, or on a class that is no child.

### B.5 Tests

- A duplicate in one payload, in the table and in a race gives one code on one path; an update that
  keeps its own values passes.
- One call marks a rate as replaced and inserts its successor. One save moves a filtered key from one row to another.
- A migration creates a `[Computed]` column with `weekday` and `addDays`, and the column holds the right day.
- A `[Computed]` property of the type `decimal` gets a column that is `NOT NULL`, and one of the type `decimal?` a
  column that may be empty.
- Rows 3 and 7 of an import end before they start: the answer has both errors. A statement that writes such a row past
  the validator gets the same code.
- Lines are sent with the ordinals 9, 9 and 1: they are stored as 1, 2, 3 in the order sent. One is inserted, one moved
  and one deleted: the rest are 1 to n again, each with its `Id`. Details, `Before` and an export return this order.
- A receipt of the purchases A and B is found by `any` on B, on its page, in an export, in a report and by an assistant,
  alone and joined to a condition on its date.
- A column with two collections in `filterIn` finds a record by a line of either.
- `all` finds a receipt without lines, and `all(…) and any(Lines)` does not. A line with an empty value fails `p`.
- One line with both values and two lines with one each: the two texts above tell them apart.
- `any` in a select, an order, a grouping and an aggregation is `QX4009`; `any(Shares)` is `QX3008`.
- For a user without a right to cards, `any(Lines, PurchaseCard.SupplierId = 5)` is refused with the reason
  `restricted-path`, like the same path on the record. `any(Lines, PurchaseCard.Name1 = 'x')` works.
- The filter of a right with `any` is judged after a save on the lines just written.

## Part C — Directory tables

**Target:** 0012 §2.1, §2.2, §2.3, §2.5, §3.1, §3.2, §7.2, §8.1, §9; 0014 §4.2, §5.5; 0015 §2.2, §5.2, §6.7,
§9.1, §9.4, §13.1, §14.2; 0024 §9.2; 0029 §2.2, §14; 0030 §9.2.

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
public sealed class ListedInAttribute(Type directory) : Attribute;  // on the typed class; inherited
public sealed class EntityNameAttribute(string name) : Attribute;  // on an entity class; not inherited; §C.4
public sealed class ListedAttribute : Attribute  // on a property, or on the class with an expression
{
    public string? As { get; init; }  // the directory's column; default: the same name
    public string? Expression { get; init; }  // Queryex over the typed row
}

// parts of two classes (spec 0041 §3 lists the columns)
[Table("Documents", Schema = "core"), RelatedSelect("Id,Type,Code,DocumentDate,State,PostedAt")]
[Stack(Operations = StackOperations.Read)]
public sealed class Document : DirectoryEntity
{
    [ListedType, MaxLength(128)] public string Type { get; set; }  // "gl.JournalVoucher"
    [MaxLength(24)] public string Code { get; set; }
    public DateTimeOffset? PostedAt { get; set; }  // when the document was last closed
}

[ListedIn(typeof(Document))]
public abstract class DocumentEntity : TopLevelEntity
{
    [Listed, ServerOwned, MaxLength(24)] public string Code { get; set; }
    [Listed, ServerOwned] public DateTimeOffset? PostedAt { get; set; }
}
```

- **On a property.** `[Listed]` stands on a stored column. On an abstract property it holds for each override. On
  slot 1 of a multilingual group it copies the whole group.
- **On the class.** A column that no property fills by itself uses the class form. In the directory of cards every card
  has a name. The card of an invoice has a number only, so it lists the number as its name:
  `[Listed(As = "Name1", Expression = "Code")]`.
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

### C.4 Delete, names, new columns

**Delete** removes the typed row, then the directory row. When another record references it, the
answer is `Fk.InUse` at `ids[i]`.

**The name of an entity never changes.** It is the schema and the class: `gl.JournalVoucher`. Many tables hold it as
text, and some of them can never be rewritten, such as the history. It also stands in addresses, rights, stored filters
and seed files. So:

- **Once a release holds a name,** it stays, and no other entity ever gets it. This is true of every entity, listed in a
  directory or not.
- **A class that must be renamed in C#** keeps its name by an attribute. All rows, addresses and rights go on as they
  are:

  ```csharp
  [Table("JournalVouchers", Schema = "gl"), EntityName("gl.JournalVoucher")]
  public class ManualJournal : … { … }
  ```

- **The module's own class** has the attribute. A distribution's class that extends it has the same name (0012 §3.1)
  and cannot state another.
- **A test** compares the names with those of all releases. It fails when one is gone, or when a new class takes a
  retired one (spec 0038 §7.1).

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

- **For a document** they are type, number, date, state and the time of the last closing.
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
- **An address without the type,** `/42/documents/1051`, redirects to that page, and keeps `child` and `tab` (§P.6).
- **A picker** over a directory filters by type: `filter="Kind in ('gl.Customer', 'gl.Supplier')"`.
  Create appears only when the filter leaves one type.
- **Inactive rows** are hidden in a directory with a listed `IsActive`, as an activatable stack hides them.

### C.7 Startup check `core.directories` and tests

The check refuses:

- a directory with an operation beyond `Read`;
- a typed class that leaves a required column unfilled, or fills one of another type or with a longer text;
- a typed class in two directories;
- an `[EntityName]` that is not `<schema>.<Name>`, or that another class has, or that a distribution's class states.

**Tests**

- A save, an import of 1,000 rows and an enlisted save each leave typed and directory rows equal, in as
  many round trips as an unlisted entity.
- A failure at any step leaves neither row. Of two saves that draw numbers at once, the second waits for the
  last statements of the first, and not for its hooks.
- A class is renamed in C# and states its name with `[EntityName]`. Its documents, a comment, a right, a stored filter
  and an address from before all find it.
- Two saves race on one code; a party is deleted between the two round trips of a card's save. Each
  refusal stands on the typed property.
- Two filtered types and one unfiltered: the query returns exactly the union.
- A reader of entries without a right to cards gets no `PartyId`, by details, query or export.
- Plan test: a page of 50 by `DocumentDate desc`, over 25 filtered types and 1,000,000 rows, within the
  budget of a search page.

## Part D — A record over a view

**Target:** 0011 §2.1; 0012 §3.2, §4.1, §4.3, §7.2, §7.4, §8.1, §11.1; 0015 §2.2, §2.6.

**Why:** Some lists need rows from several tables, or columns that no table has. The ledger's list of entries is one: it
shows the entries in the books, and beside them those that a draft would add. With one record over both, every list,
report and export of the platform works on it.

An SQL **view** is a stored query that is read like a table. A module writes the query, and a class of its own gives
each column a name and a type. From then on the class is a read-only record: whoever has the right to it can read it,
and nobody can write it.

### D.1 Declaring

```csharp
// one class, one property for each column of the view; here three of them
[Table("LedgerLines", Schema = "gl"), Stack(Operations = StackOperations.Read)]
public class LedgerLine : Entity<long>
{
    public bool IsDraft { get; set; }
    [References(typeof(GLAccount))] public int GLAccountId { get; set; }
    public decimal? BookValue { get; set; }  // a draft has none while its rate is missing
}

// composition: in the place of Entity<LedgerLine>()
contribution.View<LedgerLine>(LedgerLinesView.Sql);

// Tellma.Core.Abstractions
public FeatureContribution View<TEntity>(Func<ViewContext, string> sql);  // on FeatureContribution; returns the SELECT
public sealed record ViewContext(IReadOnlyList<PropertyMetadata> Added);  // what a distribution's class adds
public sealed class IdsOfAttribute(Type entity) : Attribute;  // on type; §D.4
```

The module writes the `SELECT`, and the platform puts `CREATE OR ALTER VIEW` before it:

```sql
SELECT e.[Id], ISNULL(CAST(0 AS bit), 0) AS [IsDraft], e.[GLAccountId], e.[BookValue]
FROM [gl].[Entries] AS e
UNION ALL
SELECT d.[Id], ISNULL(CAST(1 AS bit), 1), ISNULL(d.[GLAccountId], 0), d.[BookValue]
FROM [gl].[DraftEntries] AS d
WHERE d.[GLAccountId] IS NOT NULL
```

- **`Id`** must be unique over all rows of the view (§D.4). Details, links and `tellma_get` find a row by it.
- **Reading** is that of any other stack: lists, details, filters, reports, exports, pickers and assistants.
- **`[References]`** gives the navigation, and creates no foreign key.
- **Rights.** The class has a right of its own, `Read` on `gl.LedgerLine`. A filter on that right reads the columns of
  the view. SQL that someone writes over the view sees all rows, so a report adds the reader's right itself (§M.4).
- **Empty or not.** SQL Server takes two kinds of column for nullable that never are empty: a literal such as
  `CAST(0 AS bit)`, and a nullable column behind `WHERE … IS NOT NULL`. Where the class requires a value, the `SELECT`
  wraps the column in `ISNULL(…)`, as above. A column that may be empty, such as `BookValue`, stands as it is. So does
  a computed column whose property is not nullable, because it is `NOT NULL` in its table (§B.2).

### D.2 What the migrator does

- **On every run,** after the tables, the migrator writes the view and compares its columns with the class: the names,
  the types, and whether a column may be empty.
- **A difference stops the run.** The message names the view, the column and both sides:
  "gl.LedgerLines.IsDraft: the class requires a value, the view may return none. Wrap it in ISNULL." Writing and
  comparing are one transaction, so the view stays as it was.
- **The text of the `SELECT`** is part of the schema fingerprint (0012 §4.3). So a server never runs on a view of an
  older release.
- **No writes.** The application's database user is denied `INSERT`, `UPDATE` and `DELETE` on every view (§A.2). In
  C#, `Save`, `Update`, `Delete` and an enlisted save of such a class throw `InvalidOperationException`.

**Startup refuses**

- an entity mapped to a view without `View<T>()`;
- such a class with an operation beyond `Read`, a child collection, audit columns, or one of `[InsertOnly]`,
  `[Temporal]`, `[TableType]`, `[ListedIn]` and `[IdsOf]`.

### D.3 Columns that a distribution adds

A distribution adds a property to the view's class with `UseEntity`, as to any class (0011 §2.4). The `SELECT` must then
return one more column. `ViewContext.Added` names it, and the module's code writes it into the text:

```csharp
internal static string Sql(ViewContext context)
{
    string added = string.Concat(context.Added.Select(p => $", e.[{p.Column}]"));  // the same with d. for the drafts
    …
}
```

So the module decides from where an added column comes. When its tables lack the column, the migrator's run stops.

**During a deployment** the old servers read the new view for some minutes, and again when a release is put back
(spec 0038 §7.2). So a column comes in one release and goes in a later one:

- **Adding** takes one release: an old server ignores a column that it does not know.
- **Removing** takes two. The first release marks the property `[Obsolete]`. The view keeps its column, and the platform
  neither reads nor shows it. The next release removes the property and the column.
- **Another type** is a new column under a new name.

### D.4 Ids shared by two tables

A view over two tables would show an `Id` twice when each table counts for itself. `[IdsOf]` lets one table take its ids
from the sequence of another:

```csharp
[Table("DraftEntries", Schema = "gl"), IdsOf(typeof(Entry))]
public class DraftEntry : Entity<long> { … }  // draws from gl.sq_Entries
```

- **One count for both.** Entry 8811 and draft entry 8812 come from the same sequence, so 8812 never names an entry too.
- **The table has no sequence of its own.** Blocks of ids, and ids taken inside an `INSERT`, come from the shared one
  (0012 §7.2, §7.3).
- **A sequence that fell behind** (0012 §7.4) is compared with the greatest id of all its tables.
- **Startup refuses** another key type than that of the named class, and a named class that has no sequence itself.

### D.5 Tests

- Two runs of the migrator leave the same view. A change of the `SELECT` alone changes the fingerprint.
- `CAST(0 AS bit)` for a required property stops the run with the message above. So do a missing column and one of
  another type. The view of the run before is still there.
- A view selects a `[Computed]` column of the type `decimal` as it stands, for a required property: the run goes
  through.
- As the application's user, `INSERT`, `UPDATE` and `DELETE` on the view fail. `batch.Save` of the class throws.
- A distribution's column on both tables and the view's class shows in the list, in a filter, in an export and to an
  assistant. With one table forgotten, the run stops.
- A server of the release before reads a view with a new column.
- A property marked `[Obsolete]` is in no list, details or filter. A server of that release also reads a view that lacks
  the column.
- A filter on the right to the view is applied to a list, an export, details by id and a report.
- 10,000 rows saved into each of two tables with one sequence, by two servers at once: no id appears twice.

## Part E — One writer at a time per company

**Target:** 0012 §5.5, §6.1, §6.3, §6.4, §8.1, §8.2; 0015 §2.3, §13.3, §14.1, §14.2; 0016 §7.1, §11.7;
0020 §3.4; 0024 §10.6.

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
contribution.CompanyLock("gl.posting", messageKey: "Gl_Lock_Posting");
// "Somebody else is closing a document."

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
- **SQL error 13535.** SQL Server refuses to change a row of a table with history when another transaction changed that
  row after this one began. A transaction that waited for the lock can meet this. The error joins the transient ones of
  0012 §6.4, so the batch is sent again.

### E.3 The queue in each process

A batch that waits in the database holds a connection. When many people close documents at once, the waiting batches
could take all connections of the company. So they wait in the process first. The lock in the database then decides
between the processes.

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

- **The page** shows a dialog with Try again and Back. `TmApiError.kind` is `busy`.
  - `Core.Busy`: "Somebody else is closing a document. Nothing was saved. Try again in a moment."
  - `Core.FiguresMoved`, for a posting and for any other save: "Something that this depends on has just changed.
    Nothing was saved. Try again in a moment."
- **No client repeats the call by itself.**
- **An assistant's** tool call answers `isError` with the code and "Nothing was saved; the call may be repeated."
- **A job** is tried again by the queue, with the code of the `BusyException`, because nothing was committed (0020
  §3.4).

### E.5 Measures and tests

- **Measures.** The histograms `tellma.data.company_lock.wait` and `.held` carry the tags `lock` and `outcome`.
- **Log.** `DataEvents.CompanyLockBusy` is a Warning. It names the tenant, the lock, the reason and how many were
  waiting.
- **Targets** for `held`, at the 95th percentile: 15 ms for a document of up to 10 entries, 100 ms for one of
  1,000 (spec 0047 §13).

**Tests**

- Two servers, 50 parallel payments of one invoice of 100.00: exactly one is closed.
- A lock held for 6 seconds: the waiting request answers 503 after 5 ± 0.5 s; the tenth concurrent request in
  the process answers in under 50 ms, because one is being sent and 8 wait.
- Of two batches that want one lock, the one that waited never has the earlier stamp.
- Batches that name two locks in opposite orders never deadlock in 1,000 rounds, in one process or two.
- A job behind a lock held for 45 seconds succeeds. One whose wait runs out is tried again, and its last attempt fails
  with `Core.Busy`.

## Part F — Refusals from inside the transaction, and working out again

**Target:** 0012 §5.2, §6.3, §12.3; 0015 §2.3, §5.1, §11.2, §13.3, §14.2, §16.2; 0020 §5.2.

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
           JSON_OBJECT('center': c.[Code])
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
  - `Arguments` is one JSON object, written with `JSON_OBJECT`; its numbers are read as decimals. A refusal without
    arguments selects `NULL`.
- **Empty values.** `JSON_OBJECT` needs SQL Server 2022, the platform's minimum. It writes an empty value as `null`, so
  a message always finds its argument.
- **A list** from several rows stands inside it as
  `JSON_OBJECT('invoices': JSON_QUERY(ISNULL((SELECT i.[Code] AS [code] FROM … FOR JSON PATH), '[]')))`. Without a row
  `FOR JSON` returns NULL, and the `ISNULL` makes an empty list of it. This happens often, because a list holds only
  the records that the user may read.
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
[EntityAction("close", Attempts = 3)]  // also on [ApiAction]; [Stack(SaveAttempts = 3)] for saves; 1 to 5, default 1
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
- **In a job.** An attempt that commits is noted in the scope of the caller too, so the job knows that its action
  committed (0020 §5.2).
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
2. The second attempt works with 6,000.00. The invoice owes less than Farah pays, so the server asks her where to keep
   the other 4,000.00 (`Trade.OverPayment`, spec 0052 §4.3). Nothing was written.

### F.3 Tests

- Two `Refuse` calls in a row report both rows. With another statement between them, only the first is reported.
- 150 refused rows return 100. A refusal two enlisted groups deep lands on the outer document's line.
- An action of 2 round trips has three attempts. When a figure moves once, it succeeds after 4 round trips. When one
  moves three times, it answers 503 after 6. A method that called another system is never run twice.
- The arguments of a refusal hold a null, a decimal with trailing zeros, a date and a list of two rows, and arrive as
  written. A list without a row arrives empty, and not as null.
- A job runs an action that commits at its second attempt. The registry of tenants is out of reach when the job
  completes: the job does not run again.
- With one attempt, a figure that moves answers `Core.FiguresMoved` with `attempts` 1, and a `StaleContextException`
  answers `stale-context`.
- A new record that is worked out again is inserted once, with the server-owned values of its last
  attempt.

## Part G — Values the server writes

**Target:** 0012 §2.4, §8.1, §8.2, §8.3; 0015 §6.4, §6.5, §7.1, §8, §11.2, §13.3; 0016 §3.7.

**Why:** The state of a document and the figures on a line are written by an action such as Close, never by
a client.

Such a member is **server-owned** (0012 §2.4): what a client sends for it is ignored. An action, or a writer of an
enlisted save, writes it by naming it:

```csharp
context.Save(rows, nameof(Payment.PostedAt), "Lines.BookValue");  // ActionContext: the members this action writes
new EnlistSaveOptions { ServerOwned = new HashSet<string> { "OpenAmount", "Lines.BookValue" } };
```

- **Named members** are written from the rows as the action left them, on insert and on update, by that
  statement only. `Lines.X` names a member of a child collection. It adds no row and deletes none.
- **An ordinary member** may be named too, such as the posting date that an answer fills in (§I.2).
- **A whole collection** may be named: `"Lines"` stands for all its rows with all their members, server-owned ones
  too, and for the rows inside them. They are inserted, updated and deleted as in a save.
- **Members not named** keep the stored value. A row that holds another value for one of them fails with
  `InvalidOperationException`.
- **Never accepted:** `Id`, audit columns, `IsActive`, tree counts and `[WriteOnce]` members.

**A line that the server adds.** A check, a hook or a posting step may add a child row to a record of its context, such
as the wallet line that follows from an answer. Such a row has the `Id` 0. A save reserves its ids before the checks run
(0015 §6.4), and an action reserves none. So the platform gives such a row its id later:

- **By itself,** before it puts the persist batch together. The row gets an id from `IIdAllocator` (0012 §7.2) and the
  id of its parent, and `Ordinal` is counted anew (§B.2). The same holds for rows inside it.
- **Sooner,** when code needs the id in the same round. It calls `await context.AssignIdsAsync()`, a new method of
  `SaveContext` and `ActionContext`. The posting service does so before the ledger checks the entries, because an entry
  names its line by the id (spec 0049 §4.2).
- **Round trips.** None as long as the buffer of the allocator holds enough ids, else one.

**A deleted line comes back.** Discard returns a document to its last closed version (spec 0041 §5.4). For this, an
action may give `context.Save` a child row with an id that its parent does not hold. The row is inserted with that
id, so everything that names the line finds it again. The id must have been given out before and be free, else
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
- An action names an ordinary member, and it is stored. One that names `"Lines"` inserts a line, changes one and deletes
  one, with their server-owned members. One that names `"Lines.BookValue"` and adds a line throws.
- A step of `close` adds a wallet line while it works out: the line is stored with an id, its parent and its `Ordinal`,
  and an entry of the same batch names it. The same in a save, in an enlisted save, and with an empty buffer of ids.
- A deleted line returns with its id. An id that was never given out throws.
- An `Override` with a line that was deleted since saves it under a new id, with the rows inside it, and leaves out a
  file that was deleted since. In a plain save the same id is `Entity.NotFound`.
- An `Override` with the id of another record's line makes a new line and leaves the other record alone.
- An `Override` that races another save of the record is worked out again.

## Part H — Actions carry versions and report errors on lines

**Target:** 0015 §2.3, §2.5, §5.3, §8, §9.2, §9.3, §10.1, §11.2; 0016 §3.3, §3.4, §3.6, §3.8, §11.5; 0029 §2.2;
0030 §12.1, §12.3, §15.1; 0031 §6.8, §8.5, §9.1, §10.4.

**Why:** Who closes a document stands by what they saw. If it changed since, the action stops and says so. Its errors
name the line at fault.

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
  read the record, also without a right to users. This is the general rule for references: whoever may read a record
  reads the names of the people it refers to (issue #182 of the platform).
- **The next action** needs no second read, because `EntitiesResult` gains `versions`. MCP tools take and return
  them too.
- **A limit on the list.** `[EntityAction(MaxIds = 100)]` refuses a longer list with 413 `limit-exceeded`, before
  anything is read. Client metadata and `tellma_describe` show the number.

**A right judged on the result.** Usually the filter of the action's right is judged on the record before the action.
With `PreCheck = false`, which needs `PostCheck = true`, it is judged on the record as the action leaves it.

**Example —** The four actions on documents need the right `Post` (spec 0041 §9). Sara may read all visits, and has
`Post` with the filter `State = 'Closed'`:

| Sara's action | The document is then | Answer |
|---|---|---|
| Close, or Discard changes | closed | it goes through |
| Open for changes | a draft | 403 `forbidden` |
| Cancel document | canceled | 403 `forbidden` |

**The user must be able to read the record before the action,** else the answer is 404 (0014 §5.3). `Post` brings `Read`
only with its own filter (0014 §5.2). So a role that has `Post` with this filter also needs a `Read` that covers drafts.

For such an action:

- round trip 1 does not count the records under the filter of the action's right;
- `context.Update` does not apply it;
- the extra `permissions`, which tells a page what the user may do with a record (0015 §5.3), does not refuse the
  action for it. The server judges when the action runs.

### H.2 On the page

A page has the version of each record it shows. What it offers after a conflict depends on where the action was
started:

- **Details page.** The conflict dialog offers Reload only: "Sara Ahmed saved a newer version 2 minutes
  ago. Reload to see it, then try again."
- **From a list,** which always selects `ModifiedAt`, one window names each changed row with who and when. It offers
  three buttons:
  - Continue anyway, which sends the versions just learned;
  - Leave these out;
  - Back.
- **The selection keeps the version** that a row had when it was selected, for a stack whose actions need versions.
  It holds `{ id, version }`, across pages, in the snapshot of the page and in `search.select`. For an id that is added
  without its row, the version is read at that moment.

### H.3 Errors on lines

- **The path.** An action's error may point into the record: `ids[0].lines[2].amount`. The page reads `ids[0]` and
  `id` as its record and places the error on the field, by 0031 §8.5. The text names the line by its
  place, "line 3" (§P.4).
- **In view mode** the summary opens. Choosing an item enters edit mode, when allowed, and goes to the field.
- **In a list,** `TmErrorDialog` groups errors under the display name of each record.

### H.4 Tests

- A stale version is refused in round trip 1, or in the transaction when the change lands later. Two
  users close one document: one succeeds, one gets 409 with the name of the first and the time.
- An action on 100 rows, of which 2 have changed: each choice of the window works, and a third row that changes
  meanwhile opens it again. With `MaxIds = 100`, a list of 101 ids answers 413.
- An error on line 3 of the second of two selected documents names that document and that line.
- A role with `Read` on all documents and the filter `State = 'Closed'` on `Post` closes a draft and discards changes.
  It gets 403 when it opens or cancels, and nothing is stored. Without that `Read`, a draft answers 404.
- A role that may read all vouchers, and whose `Post` admits only its own, gets 403 for another's.
- A row selected on page 1 and saved by somebody else since is named, also from page 3.

## Part I — Questions before a write

**Target:** 0015 §2.3, §7.5, §9.2, §11.2, §14.1; 0016 §3.3, §3.7, §6.1, §7.3, §7.4, §11.6; 0019 §2.1, §11.3;
0020 §2.1, §2.5, §3.8, §5.4, §11.1; 0024 §2.2; 0029 §2.2; 0030 §12.3, §13.3; 0031 §9.3, §10.4.

**Why:** A yes to "The rate differs by 1.4% from the last one. Continue?" is not a yes to whatever the
figure is a minute later. And some questions need more than a yes: a document dated in a closed month needs another
posting date.

A **warning** (0015 §7.5) asks for a yes. A **question** is a warning whose yes may carry a value, such as a day. The
server proposes one. An operation gathers all that it asks and stops once, with nothing written.

**The example of this Part.** January and March 2026 are closed, February and April are open. Farah closes the
voucher 5012, whose posting date is 20 January. While she reads the window, Omar closes February:

```mermaid
sequenceDiagram
    participant U as Farah
    participant P as Page
    participant S as Server
    U->>P: Close document
    P->>S: close
    S-->>P: 409: January is closed, proposes 1 February
    P->>U: window with 1 February
    Note over S: Omar closes February
    U->>P: Close document
    P->>S: close, with the answer 1 February
    S-->>P: 409: January is closed, proposes 1 April
    P->>U: the same window with 1 April
    U->>P: Close document
    P->>S: close, with the answer 1 April
    S-->>P: 200: closed, its entries count on 1 April
```

### I.1 Fingerprints

Two words must be kept apart:

- The **code** is the plain name of a warning or a question, such as `Ledger.PeriodClosed`. 0015 §7.5 calls it the key.
- The **key** is the code with a short digest of the figures, the **fingerprint**:
  `Ledger.PeriodClosed#9f2c41d07be3a815`.

When a figure changes, the key changes too. The old yes then counts for nothing, and the server asks again with the new
figures.

- **One key everywhere.** It is the same in the 409 answer, in the request that says yes (§I.2), in jobs and in the
  tokens of MCP. A code has at most 83 characters, so a key fits the 100 of `Tellma-Confirm`.
- **In `IConfirmations`** (0015 §7.5) `Require` takes the code. `Confirmed` holds keys, and `IsConfirmed` takes one.
  Code outside a validator, such as an `[ApiAction]` that persists nothing of its own, does not know the key. It calls
  `Require`, and throws `ConfirmationRequiredException` when `Recorded` (§I.2) is not empty.
- **How it is made.** The fingerprint is the first 16 hexadecimal digits of SHA-256 over canonical JSON. The author of a
  rule does nothing for it.
- **For a warning** it covers the rows and the arguments of all calls of `Require` with this code. So in one operation
  each code has one key, however many records it warns of.
- **For a question** it covers the figures and the proposal. Records with the same figures and proposal share a key.
  So in the example the second key differs from the first, because the proposal does.
- **One entry per call.** The 409 and `Recorded` keep the rows and the arguments of each call of `Require` apart. Two
  vouchers that lack money get two entries, "PV-0014 needs 200.00 AED more" and "PV-0015 needs 50.00 AED more". Both
  have the same key, so one yes covers both.
- **A row** enters by its id. One that is new in the request enters by its place, such as `entities[0].lines[2]`,
  because each request gives it another id. In Development, such an id among the arguments or figures fails with
  `InvalidOperationException`.

**Asking in advance.** A read may show what an action would ask, such as the preview of closing a month (spec 0043
§7.3). It calls `Require` as the action does. It raises no 409: it answers `IConfirmations.Recorded` with the keys, and
the page gives these keys to `TmConfirmations.run` as confirmed (0031 §9.3).

### I.2 Answers with a value

```csharp
// IConfirmations; Require(code, rows, arguments) of 0015 §7.5 stays for a warning
TAnswer? Require<TAnswer>(string code, long row, object figures, TAnswer? proposed) where TAnswer : class;
TAnswer? Answered<TAnswer>(string code, long row, object figures, TAnswer? proposed) where TAnswer : class;
    // what Require would return; it records no question
IReadOnlyList<ConfirmationRequest> Recorded { get; }  // what was asked so far and not answered, one per call
// ConfirmationRequest gains bool IsQuestion, true when Require<TAnswer> asked, and object? Proposed

// the module: the type of the answer, and the code that asks
public sealed record PostOnDay([property: Required] DateOnly? PostingDate);

PostOnDay? day = confirmations.Require("Ledger.PeriodClosed", voucher.Id,
    figures: new { period = period.Code }, proposed: new PostOnDay(firstOpenDay));  // more figures: spec 0049 §11
if (day is not null) voucher.PostingDate = day.PostingDate;  // the code that asks applies the answer
```

**What `Require` returns**

| The user | It returns |
|---|---|
| gave a value | that value |
| only said yes, or gave the proposed value | `proposed` itself, the same object |
| has not answered, or answered an older key | null; the question is recorded |

After a null the code goes on, so that the user sees all errors and questions at once. The operation then stops as for
any warning: errors first, and without errors one 409 with all warnings and questions.

**`Answered` returns the same,** but it records no question. It is for code that has to apply the answer before it knows
whether it must ask (below).

**What the author does**

- **Declares the code** with `contribution.Confirmation(code)`, like that of a warning. Its message can use the figures
  and the members of the proposal: "January 2026 is closed. Post on 1 February 2026?"
- **Applies the answer before anything judges the record.** One method asks and applies. The validate hooks of the save
  and of the action both call it first, so it also works in a save-and-act (Part J).
- **Applies it first also where the question comes late.** Some code learns only from its checks whether it must ask. A
  document of a closed month, for example, needs another day only when entries are added (spec 0049 §4.3). Such code
  works in this order:
  1. It applies what `Answered` returns, and runs the checks.
  2. When it must ask, it calls `Require` with the same figures and the same proposal, whether it has an answer or not.
  3. When it need not ask, it undoes what it applied. The yes may have been for another record with the same key.
- **Names the member** when the action saves: `context.Save(rows, nameof(PostingDate), nameof(PostedAt))` (Part G).
- **Sets `PreCheck = false`** on an action whose right may have a filter on that member. The filter is then judged on
  the record with the answer (§H.1).
- **Keeps the answer small.** "Into the wallet of the sale" is an answer. The lines that follow from it are worked out
  by the server.
- **Lets no answer widen a right.** An answer that replaces lines, or points the record to another one, changes the
  record like a save. So where `Require` returned another value than `proposed`, the module checks the right to `Save`.
  Without that right the user can accept the proposal, and another value is refused with 403 `forbidden`, which names
  `Save`. Another day in the books is no such change (spec 0049 §10).
- **Asks when the user can solve it.** A problem that an answer solves by a change of the lines is a question only for a
  user who may save. Everybody else gets a refusal (spec 0052 §4.3).

The posting steps of a document have a list of the members that they fill, `Writes` (spec 0049 §3.2).

**On the wire.** The first answer to Farah, and her second request:

```json
{ "code": "confirmation-required", "errorDetails": { "confirmations": [
    { "key": "Ledger.PeriodClosed#9f2c41d07be3a815", "isQuestion": true, "ids": [5012],
      "arguments": { "period": "2026-01" }, "proposed": { "postingDate": "2026-02-01" } } ] } }
```

```json
{ "ids": [5012], "versions": ["2026-04-10T08:15:02.1230000+00:00"],
  "answers": { "Ledger.PeriodClosed#9f2c41d07be3a815": true } }
```

With another day, 5 February, `{ "5012": { "postingDate": "2026-02-05" } }` stands in place of `true`.

- **`answers`** is a member of the body of a save, of an action, of a save-and-act and of an import. Under the key of a
  question stands one of two things:
  - `true` accepts the proposal for every record of the key;
  - an object gives each record its own answer, a value or `true`. A record that it leaves out is asked about again.
- **The yes to a warning** goes into the header `Tellma-Confirm`, as in 0016 §6.1. The header takes 16 keys, which is
  enough for warnings, because each code has one. Questions may have many: 20 vouchers with 20 different proposals have
  20 keys. So their yes stands in the body.
- **`Confirmed`** holds the keys of the header, and those that have `true` in `answers`. A value equal to the proposal
  counts as `true`.
- **A new record** has no id yet. In `ids` and in `answers` its path stands in place of the id: `entities[0]`, or
  `entity` in Part J.
- **The value is checked** by the attributes on its type, as an action's arguments are (0015 §11.2). An error stands at
  `answers.postingDate`. Its arguments name the question and the record: `question` is `Ledger.PeriodClosed`, `row` is
  5012. Then the validators judge the record as if the user had typed the value.
- **A question without a proposal** (`proposed` is null) needs a value, and `true` does not answer it. So the module
  registers a component for it (§I.3).

**Callers without a window**

- **A job** waits for its user, as for any warning (0020 §3.8). The user's yes accepts the proposals. When a figure
  changes first, it waits again.
  - **Many keys.** `confirm` has the keys in its body, and takes up to 1,000 of them, for warnings and questions alike.
    This is also the key cap of 0020 §3.8. `ConfirmedKeys` is `varchar(max)`, in the table, in `JobRequestList` and
    where `confirm` joins the keys.
  - **A question without a proposal** ends the job with the text of the question, because nobody can answer it there.
- **An import** reports what is asked at each row, as an error that can be confirmed (0019 §11.3). Its `Code` is the
  plain code, and its arguments gain `key` and `isQuestion`. "Import anyway" accepts every proposal: it sends the import
  again with the keys of the warnings, and with `true` for each question in `answers`, a new member of `ImportRequest`.
- **An assistant** gets each question with its key, its text and its proposal, and one confirmation token for all of
  them (0016 §11.6). It repeats the call with the token. Where the user wants another value, it adds `answers`. The
  token is bound to the rest of the input, not to `answers`. Without a token `answers` is ignored, so an assistant
  cannot say yes before it was asked.

### I.3 Windows

The platform keeps **one window** for everything that one operation asks, titled "Please confirm". It shows the
questions first, then the warnings, and entries with the same code together. Each entry (§I.1) has its message and its
records. The window's button sends the keys and the values, for a save, an action and a list alike. When the server asks
again, the window stays and shows the new figures, marked "Changed since you confirmed". This goes on until the
operation succeeds or the user goes back. At the fifth time that the server asks, the operation ends with an error (0031
§9.3).

A module may show a question in its own way. It registers a component for one or more codes:

```ts
// @tellma/core — a member of tmFeature
questions: tmQuestions([
  { load: () => import('./wallet-money'), codes: ['Trade.OverPayment', 'Trade.PaidBeforeInvoice',
    'Trade.WalletLines', 'Trade.FreedMoney', 'Trade.DepositOrInvoice'] },
  { codes: ['Ledger.PeriodClosed'], load: () => import('./another-day') },
])  // `refusal: true` in a registration: it also shows the refusals with these codes

// @tellma/core/entity — inside the component
declare function injectTmQuestion(): {
  readonly items: Signal<readonly TmQuestionItem[]>;
  answer(item: TmQuestionItem, value: TmJson): void;  // without it: the proposal
  readonly ready: WritableSignal<boolean>;  // false holds the button back
  readonly buttons: WritableSignal<readonly TmQuestionButton[]>;  // more buttons, before the window's own
  readonly ownButton: WritableSignal<boolean>;  // false: `buttons` take the place of the window's own
  close(): void;  // as Back
  readonly done: Promise<TmQuestionResult | null>;  // after success; null after Back or a failure
  readonly page: TmDetailsContext | null;  // the page of the record; null in a list
};
interface TmQuestionItem {  // one record of one entry (§I.1)
  readonly code: string;
  readonly isQuestion: boolean;  // false: a warning
  readonly row: TmId | string | null;  // the id, or the path of a new record; null: the entry names no record
  readonly arguments: TmJsonObject;
  readonly proposed: TmJsonObject | null;
  readonly errors: readonly { readonly path: string; readonly text: string }[];  // in the answer; path: 'postingDate'
}
interface TmQuestionButton {
  readonly labelKey: string;
  readonly labelArguments?: TmJsonObject;  // "Use S0007"
  readonly press: () => void;
  readonly sends?: boolean;  // true: after press the window sends, as with its own button
  readonly disabled?: boolean;  // such as while nothing is chosen
  readonly primary?: true;  // it looks like the main button, and the window's own like the others
}
interface TmQuestionResult { addLink(text: string, url: string): void }  // shown in the one result notice

// @tellma/core/entity — `attempt` of TmConfirmations.run gains `answers`, which `send` puts into the body (0031 §9.3)
type TmAnswers = Readonly<Record<string, true | Readonly<Record<string, true | TmJsonObject>>>>;
// new in the context of TmConfirmations.run: `answers?: TmAnswers`, given before the first request, and
// `labels`, also in TmEntityActionOptions (0031 §10.4)
readonly labels?: { readonly proceed: Signal<string>; readonly anyway: Signal<string>; readonly back: Signal<string> };
```

- **One component for questions that belong together.** What one answer does to another question is ordinary code of the
  module. In the first registration the question "Deposit or prepayment invoice?" is hidden with `@if` while the own
  wallet of the customer is chosen (spec 0052 §9.2).
- **One instance for the whole operation,** also when the server asks again: `items` changes, and what the user chose
  stays. So `done` settles once.
- **What comes next.** After `done` a component may navigate, or add links to the result: "Prepayment invoice
  for SAL-0042". On a page the links stand in its status strip, after a list in a window titled with the result. `done`
  settles after the window has closed, so the component injects what it needs beforehand.
- **Back to the form.** The component closes the window and changes the form through the page: `close()`, then
  `page.edit()` and `page.update(…)` (0031 §4.1). In a list `page` is null, and such a button is left out.
- **The window's own buttons** are Continue and Back. A page may name them with `labels`: `proceed`, or `anyway` while
  the window holds an item with `isQuestion` false, and `back`. A document has Close document or Close anyway (spec 0042
  §5.3).
- **Continue is disabled** while a question without a proposal has no answer, and while a component sets `ready` to
  false.
- **An error in an answer** keeps the window open. The component finds it in `errors` of the item, and shows it at its
  field. When the 422 has other errors too, the window closes and the summary lists them all.
- **Buttons of a component** stand beside them. With `ownButton` false they take the place of Continue, such as "Use
  this one" and "This is someone else" for a party that is on file already (spec 0044 §4).
- **In a list** a further button, Leave these out, sends the other records alone. It takes the place of "Continue
  without these" (0031 §9.3).
- **A refusal** may have a component too, which shows it with links. Its registration says `refusal: true`. When every
  error of a 422 has such a component, the window opens in place of the summary, with Back as its only own button. Its
  `items` have no proposal, and nothing is answered. A button of the component may fill something in on the form,
  through `page`.
- **A code may be a question for one user and a refusal for another,** who may not save. When its registration does not
  say `refusal`, the refusal stands in the summary.

**Example —** Farah closes three vouchers from the list, two of 20 January and one of 15 March. The window lists
them all: two with 1 February, and one with 1 April. One press closes all three.

### I.4 Tests

**Keys**

- A yes to 1.4% does not cover 2.1%; the same stored rows in another order give the same key.
- Two vouchers of one request lack 200.00 and 50.00: the 409 has two entries with one key, the window shows both texts,
  and one yes covers both. When one amount changes, the key changes. `Recorded` has two entries too.
- A new exchange rate with one warning is saved at the second request, on another server. So is a new
  record that is imported, closed by Part J, or worked out again by §F.2.
- A key that a read took from `Recorded` confirms the action while no figure has changed, and not once one has.

**Answers**

- The example above, step by step. The voucher is closed, its entries count on 1 April, and the answer 1 February
  changed nothing.
- January is opened while the window is open: the voucher is closed on 20 January, and the answer is ignored.
- An answer of 5 February for one of two vouchers with the same key, and `true` for the other: the entries of each count
  on its own day. A voucher that `answers` leaves out is asked about again.
- 20 vouchers with 20 different figures are closed at once from a list: one 409 with 20 keys, one press, and the second
  request closes all. As a job they need one `confirm`.
- An answer without a day gets `Required` at `answers.postingDate`, with the code of the question and 5012 as arguments.
  The window stays open and shows it at the field. With an error of a line beside it, the window closes and the summary
  has both.
- The same question in a save of a new record, in an action and in a save-and-act.
- `Answered` without an answer returns null, leaves `Recorded` empty and causes no 409. With an answer it returns what
  `Require` returns.
- A role with `Post` and without `Save` accepts the proposed wallet lines. Lines of its own get 403, and the record
  stays as it was.
- A user may read all vouchers, and has the right to the action with the filter `PostingDate >= '2026-02-01'`. A voucher
  of 20 January is closed with the answer 1 February.
- A job waits, goes on with the proposal after a yes, and waits again when a figure changed. One that meets a question
  without a proposal fails with its text.
- An import of 30 rows with a warning and 20 keys of questions is saved after one "Import anyway".
- An assistant repeats the call with the token, once with `answers` and once without. With `answers` and without a token
  it is asked as before.

**Windows**

- The server asks twice: one instance of the component lives through both, and `done` settles once.
- Back settles `done` with null and sends nothing. The form keeps what was typed.
- Two components add a link each. Both stand in the strip of a page, and in the window after a list.
- With `labels`, a window with a question alone shows `proceed`, and one with a warning too shows `anyway`.
- A component with `ready` false disables the window's own button. So does a question without a proposal, until its
  component calls `answer`.
- A component's button with `sends` answers and sends in one press. With `ownButton` false, Continue is not there. One
  with `disabled` cannot be pressed, and one with `primary` is the main button.
- A 422 whose errors all have a component with `refusal: true` opens the window. With one other error the summary
  opens, and so it does for a code whose component is registered for the question alone.

## Part J — Save and act in one step

**Target:** 0015 §2.3, §2.4, §7.1, §9.3, §11.2; 0016 §2.1, §3.3, §4.4; 0031 §8, §10.1.

**Why:** Farah corrects a line and closes the document. One call does both or neither.

An action offers this with `WithSave`:

```csharp
[EntityAction("close", WithSave = true, RequiresVersions = true, Attempts = 3)]
```

**The request**

- **Route:** `POST {segment}/save-and/{action}`, such as `save-and/close`, takes one record. Its body is
  `{ entity, arguments, answers, returnEntities, include }`. The segment `save-and` is reserved.
- **Version:** the record's `modifiedAt`; a new record has none. There is no `Override`.
- **State:** the action's own rules hold. A closed document that was not opened is refused.
- **Rights:** the user needs the right to `Save` and the right of the action.

**On the server**

- **Method.** The stages of the save run, then `ValidateActionAsync` and the method. `Entities` holds
  the payload after preprocessing, ids included. No target is loaded, so a new record is not a 404.
- **The stored row.** `ActionContext` gains `Before(index)`, the stored row or null.
- **Writes.** Rows given to `context.Save` join those of the save and are written once, with the
  members of Part G. An `Update` keeps the save's stamp and has no version guard. One read-back ends the
  batch.
- **For a job** it counts as an action (0020 §5.2).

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

- A refused `save-and/close` leaves the stored record untouched; a new record is closed in 2 round trips.
- An action has `PreCheck = false`. A role with `Save` under the filter `State = 'Draft'`, and `Post` under the filter
  `State = 'Closed'`, closes a new and a stored record in one step with its changes. A role without `Post` can close
  neither.
- The answer's `modifiedAt` is the stored one; the history holds one event.

## Part K — Added columns on lines, and values that only a request carries

**Target:** 0012 §2.2, §2.8, §3.1, §3.2, §8.2, §11.5; 0015 §3.3, §5.1; 0016 §3.1, §3.10, §11.5; 0019 §7; 0029 §2.2,
§4.3, §15; 0031 §3.6, §4.2, §6.2, §8.5, §11.1.

**Why:** Acme wants a project number on the lines of a module's purchase invoice. `UseEntity` must work
for lines as it does for records. And some values belong to one save alone and are never stored.

**A distribution's columns on lines.** The distribution derives its own line class and registers it:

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

**A value that only a request carries.** One form creates a card and its party, although the party belongs to another
stack. The card gets the new party in a property that has no column:

```csharp
// Tellma.Core.Abstractions.Entities
public sealed class RequestOnlyAttribute : NotMappedAttribute;  // on a property; needs no [NotMapped] beside it

[RequestOnly] public Party? NewParty { get; set; }  // on a card
```

- **Its type** is a plain value, a class, an entity, or a list of these. An entity is of the registered class: with
  `UseEntity<Party, AcmeParty>()` the form of a card has Acme's fields too, and the server gets an `AcmeParty`.
- **Where it is:** in JSON, OpenAPI, tool descriptions, the client metadata, the form with dotted paths
  (`NewParty.TaxNumber`), drafts, and error paths (`entities[0].newParty.taxNumber`).
- **Where it is not:** in answers, queries, the read-back, Excel, clones, table types and the history.
- **The service acts on it.** The card's service saves the new party with an enlisted save that runs before the card's
  own rows (`Order = BeforeHost`, 0015 §13.3). Then it sets `PartyId`. `MapPath` leads the errors of the party to
  `newParty`.
- **A row whose only change is such a value** counts as changed (0012 §8.2), so the save does not skip it.
- **A repeated attempt** (§F.2) has the value again.
- **Startup refuses** it beside `[NotMapped]`, on a column that `[Listed]` names, and in an expression of Queryex.

**On the page,** `<tm-field path="NewParty.TaxNumber" />` edits the tax number of the new party. The client metadata
(0029 §2.2) says which objects allow this:

```ts
// TmEntityMetadata gains, for an object or a list that only a request carries
readonly requestOnly?: readonly TmRequestOnlyMetadata[];
interface TmRequestOnlyMetadata {
  readonly name: string; readonly json: string;  // 'NewParty', 'newParty'
  readonly labelKey: string; readonly labelFallback?: string;
  readonly entity?: string;  // the entity whose members it has: 'gl.Party'
  readonly properties?: readonly TmPropertyMetadata[];  // the members of a class that is no entity
  readonly list?: true;
}
// TmPropertyMetadata gains `requestOnly?: true`, for a plain value such as `EndNow`; its `queryable` is false
```

- **A path through such an object** can be edited in `tm-field`. Every other path with a dot stays read-only (0031
  §6.2). A member that the server owns stays read-only here too.
- **The path is known** to `resolve` (0029 §4.3), which steps through the object as through a navigation, and to the
  generated types (0029 §15).
- **An object that is incomplete,** such as `{ kind: 'Person' }` from `defaults`, gets its other members from the blank
  record of its entity (0031 §3.6). While there is no object, a field in it shows nothing.

**Tests**

- Acme's column passes through save, read, import, export, OpenAPI and clone.
- An error on the new party of a card stands on its field.
- A field on `NewParty.TaxNumber` is edited, and one on `Party.TaxNumber`, a navigation, is read-only. Without a new
  party the first shows nothing.
- Acme's own field of a party is typed in a card, and restored from a draft.
- A stored card is saved with a new party and no other change: its version moves, and it has the party.
- `NewParty` is in no answer, export, clone or event of the history.

## Part L — The period of a role

**Target:** 0012 §2.2, §2.4; 0014 §3.6, §8.4; 0032 §4.1.

**Why:** When Omar leaves, his role ends at this moment. A time typed by hand is already past when the
save arrives.

A user holds a role from a start to an end. The administrator can end a running role with `EndNow`. The server then
sets the time.

**`EndNow`**

- **The property.** `RoleMembership` gains `[RequestOnly] public bool EndNow { get; set; }` (Part K).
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

**Target:** 0012 §5.2, §12.3; 0016 §11.5, §11.7; 0029 §3; 0033 §3.1, §3.2, §4.4, §8.2, §8.3, §9.1, §9.2, §9.4, §11.1,
§11.3, §12.1, §12.2, §12.4; 0034 §2.2, §2.3, §3.3, §3.5, §4.2, §4.4, §5.1, §5.2, §8, §10.2, §12.1, §12.3; 0035 §10.3,
§13.4, §13.5.

**Why:** A statement has a running balance and a hundred thousand lines. A reader who sees only part of
the entries must be told so.

Most of this Part serves **coded reports**, which a C# method works out (0033 §11). Notices and units of thousands
serve every report.

### M.1 Notices

A **notice** is a sentence that belongs to the result, such as a warning that part of it is hidden.

```csharp
public sealed record ReportNotice(string Code, IReadOnlyDictionary<string, object?> Arguments,
    ReportNoticeTone Tone,  // Info, Warning
    ReportLink? Link = null,  // §M.2
    ReportResult? Details = null)  // a small table that a click on the sentence opens in a window
{
    public static ReportNotice Filtered(string entity);  // "This report covers only the entries you may see."
}
// ReportResult gains IReadOnlyList<ReportNotice> Notices
```

- **Partial view.** When the reader's right to the root is filtered, the engine adds
  `Report.FilteredRows`: "This report covers only the entries you may see." A coded report adds it with
  `ReportNotice.Filtered("gl.LedgerLine")`.
- **The noun** of the sentence is the plural label of the root: "entries" for `gl.LedgerLine`.
- **Where it shows.** A notice stands above the result on a page, a card and a tile, and is never folded away. An export
  has it under its title, and an assistant gets it too.
- **With `Details`** the sentence is a button that opens a small table in a window, such as the documents that are open
  for changes (spec 0051 §3.7). So the report keeps its place, and on a phone the table has the full width.
  - The window has the sentence as its title, and the button Done «تم».
  - The table comes with the result, so the click asks the server for nothing.
  - An export and an assistant get the table under the sentence.

**Notices of an entity.** A module may add notices to every stored or inline report on one of its entities. A report on
ledger lines, for example, says which documents are open for changes and whether it counts draft entries, also when a
user designed it (spec 0051 §3.7). The module registers a service for the entity, and the engine asks it at each such
report:

```csharp
contribution.ReportNotices<LedgerLine, LedgerLineNotices>();  // the second is an IReportNotices<LedgerLine>

public interface IReportNotices<TEntity>  // scoped; called for page 1 of each run
{
    // joins the batch of the report; right: the reader's right to the entity
    BatchResult<IReadOnlyList<ReportNotice>> Notices(IDataBatch batch, AccessDecision right, ReportFilter filter);
}
public sealed class ReportFilter  // the filter of the report, with its arguments
{
    public SqlFilter Sql(string alias, params (string Column, object Value)[] read);  // read: a column as this value
}
```

- **What the report counts.** `filter.Sql("l")` is the filter of the report as a condition for the SQL of the service.
  `filter.Sql("l", ("IsDraft", false))` is the same filter with `false` in place of the column `IsDraft`.
- **The draft entries that it counts** are those that fit `filter.Sql("l")` and have `l.[IsDraft] = 1`.
- **Order.** These notices follow those of the engine.
- **A coded report** adds its own notices, also when it runs `IReportResults.RunAsync` (0033 §11.3). The engine does not
  ask the service for it, so no notice stands twice.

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
    // EntityOrdinal: the column that names the entity; the last two: those with the entity and the id of a line
    public sealed record ToRecord(int IdOrdinal, string? Entity = null, int? EntityOrdinal = null,
        int? LineEntityOrdinal = null, int? LineIdOrdinal = null) : ReportLink;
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
- **At a line.** With the last two ordinals the address leads to a line of the record: `?child=Works:8812` (0031 §14).
  The collection `Works` follows from the entity of the line. An empty value opens the record without a line.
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
- **Pending changes,** which come from documents that are not closed (spec 0051 §3.4), may change at any time. A page
  shows them as they stand when it is read.
- **Protection.** A cursor is protected like the tokens of 0016 §11.6 and holds for 24 hours. It is bound to the tenant,
  the user and their permissions tag, the report and a hash of the arguments. Any other cursor is refused with 400.
- **Another size.** The next page may have one, because the hash leaves out `Cursor` and `PageSize`.
- **Repeated headers.** A page that starts inside a group begins with the group's header rows and says how many they
  are (`Repeated`). The screen joins them with those it holds. Header rows do not count in the page size.
- **An export** runs all pages and leaves out what is repeated. Beyond the limit of 0019 it runs as a job. A report may
  instead write its export in one statement, by its `ExportAction` (0033 §12.1).

### M.4 Reading rights in SQL, and thousands

**Rights in hand-written SQL.** `SqlFilter batch.Where<T>(AccessDecision decision, string alias)` gives the reader's
filter on an entity as a condition for the SQL. The entity may be a record over a view (Part D):

```csharp
SqlFilter readable = batch.Where<LedgerLine>(decision, "l");
// … FROM [gl].[LedgerLines] AS l WHERE {readable} AND l.[PostingDate] <= {to}
```

`TELLMA0003` admits it. A denied decision throws before the batch is sent.

**How figures are shown.** `ReportFormat` gains two members:

- **`DisplayUnit`:** 1, 1,000 or 1,000,000. Screens divide and round, and say "in thousands of AED" in the header,
  or "in thousands" when the amounts are in several currencies. Sums, links and exports keep full figures. Each
  figure is rounded alone, so rounded rows need not add up to their total.
- **`Negative`:** `Minus`, the default, or `Parentheses`, which Excel gets as `#,##0.00;(#,##0.00)`. Amounts of money
  use the second: `(210.00)`.

**The reader's choice.** A page of any report with amounts, coded ones included, offers Full, Thousands
and Millions. It starts with the definition's unit, and the URL keeps the choice.

**The first filter of a new report.** A user designs a report in the studio (0034 §12). An entity may state the filter
that each new report on it starts with: `tmEntity('gl.LedgerLine', { reportFilter: 'IsDraft = false' })`. The studio
writes it into the definition, where the author may change it. The client build checks its paths.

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
- A statement opens at 1,000.00 and has a debit of 200.00, a credit of 50.00 and a debit of 25.00, at two rows per page.
  Page 1 shows the totals: debits 225.00, credits 50.00, closing 1,175.00. It carries the balance 1,150.00 into page 2.
- A debit of 10.00 is posted between the two pages. Page 2 still closes at 1,175.00, and after Refresh the statement
  closes at 1,185.00.
- 100,000 lines: page 1 and page 500 each in under 150 ms; the export equals the pages.
- A notice with `Details` opens its table in a window, on a page, a card and a tile. An export and an assistant have it
  under the sentence.
- A stored report on an entity with a registered service has its notice on the page, on a card, on a tile and in the
  export, without one more round trip. A coded report on the same entity has it once.
- A new report on `gl.LedgerLine` has the filter `IsDraft = false`. Its author removes it, and it stays away. The report
  then has the notice `Gl.Reports.DraftsIncluded` while it counts a draft entry, and not before.
- A cursor is refused when changed by hand, used with another GL account, or sent by another user.
- A page that starts inside a transaction repeats its header; screen and export show it once. A row that names the line
  8812 of the site visit 5012 opens `/42/site-visits/5012?child=Works:8812`.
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
// @tellma/core/decimal-math — its own entry point, 1.5 KB
declare const TmDecimalMath: {
  multiply(a: TmDecimal, b: TmDecimal, scale: number): TmDecimal;
  divide(a: TmDecimal, b: TmDecimal, scale: number): TmDecimal;
  round(a: TmDecimal, scale: number): TmDecimal;
  allocate(total: TmDecimal, weights: readonly TmDecimal[], scale: number,
    method?: 'running-share' | 'largest-remainder'): readonly TmDecimal[];  // default running-share
};
```

- **The same on the server.** `Tellma.Core.Abstractions` has the four functions in `DecimalMath`, with the methods of
  `Allocate` as `AllocationMethod.RunningShare` and `.LargestRemainder`. One file of vectors tests both sides.
- **Rounding** is half away from zero: at 2 decimals 2.345 gives 2.35, and (2.345) gives (2.35).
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

**Target:** 0006 §4.1, §7.1; 0024 §2.3; 0029 §3, §14.1, §14.2, §14.5; 0031 §6.2; 0033 §11.1, §11.4; 0034 §4.1.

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

**A filter that the entity itself states.** The declaration of an entity may leave rows out of every picker, with
`picker.filter` (0029 §3). The ledger module does so for the record "0" of customers, suppliers and employees, which
stands for no one in particular (spec 0044 §9). Some fields should offer these rows all the same:

```ts
<tm-field path="Supplier" [pickerFilter]="false" />  // a field
{ path: 'Supplier', pickerFilter: false }  // a grid column
```

- **`pickerFilter: false`** searches without the filter of the declaration. A `filter` of the field or column itself
  still holds.
- **Column filters of lists** keep the filter of the declaration.
- **A distribution** that states another member of `picker`, such as `description`, keeps this filter. For this,
  `picker` joins member by member, where 0029 §3 has it replaced whole.
- **It is a convenience, not a guard.** Which record a document takes is checked on the server.

**A filter with values.** The `filter` of a field or a column is a text, or a text with its arguments. Values travel as
arguments, never inside the text:

```ts
// @tellma/core
interface TmPickerFilter { readonly queryex: string; readonly arguments: TmJsonObject }  // null in its place: no filter
```

The `filter` of `tm-field`, `tm-entity-field`, `tm-entity-multi-field`, `TmEntityPickers.binding` and a grid column
takes `string | TmPickerFilter | null`. So one function of a module can serve fields and columns alike (example: spec
0046 §9.4).

**Filters by row.** A grid column's `filter` may also be a function of the row. Here the GL account of the line decides
which kind of card may be picked:

```ts
{ path: 'Card', inactive: 'mark',
  filter: (row) => row.glAccount?.cardKind
    ? { queryex: 'Kind = @kind', arguments: { kind: row.glAccount.cardKind } } : null }
```

- **When.** The filter is read when the editor opens. Pasted names are resolved per distinct filter, 4 calls at once.
- **The server** checks the value again.
- **A report parameter** has a fixed filter: `[ReportParameter(…, Entity = "gl.Card", Filter = "…")]`. The Queryex is
  checked at startup and travels in the metadata.

**Tests**

- Farah turns the switch on in a line's cell and picks an inactive supplier, by keyboard too. A screen reader
  announces "Inactive".
- The picker of suppliers leaves out the record "0". A field and a column with `pickerFilter: false` offer it, also for
  pasted names.
- Acme states `picker.description` for suppliers: the picker has the new description, and still leaves out the record
  "0".
- One `TmPickerFilter` filters a field and a column alike.
- A change in the row changes the filter of the next search.
- A paste over 50 rows with 3 distinct filters makes 3 calls.

## Part P — Details pages

**Target:** 0004 §5.4, §5.5, §6.1, §8.5, §9.3, §11; 0015 §2.2, §2.3, §5.3; 0019 §4.1; 0024 §2.1, §2.2, §2.3, §3.2, §3.6,
§9.2, §9.4; 0026 §9.3, §9.4, §12.1; 0028 §11.3; 0029 §2.2, §3, §13.2; 0030 §2.2, §3.1, §12.2, §12.3; 0031 §3.3, §3.6,
§5.2, §5.3, §6.2, §6.4, §6.5, §6.6, §6.8, §8.1, §8.2, §8.4, §9.1, §10.1, §10.2, §10.4, §11.1, §14.

**Why:** A distribution adds to the pages of a module without copying them.

This Part also gives details pages what documents need: cells with a small form, errors that are grouped, and notices
above the form.

### P.1 Places

A **place** is a named spot on a page. A module or a distribution fills it with something of its own: fields, a card, a
tab, columns of a grid, or a sentence.

```ts
tmFeature({ key: 'gl', places: [  // a member of tmFeature: for one type, for several, or for all that fit
  { place: 'tabs', on: (type) => type.extras.includes('draft-entries'), id: 'entries', order: 10,
    labelKey: 'Gl_Document_Entries', load: () => import('./entries-tab') },
  { place: 'header.end', on: ['trade.PaymentVoucher', 'trade.ReceiptVoucher'], id: 'money-fields',
    load: () => import('./money-fields') },
] })

tmEntity('trade.PurchaseInvoice', { places: {  // the short form, for one type
  'header.end': () => import('./project-fields'),
  'lines': [{ path: 'ProjectNumber', after: 'Item' }],
} })
```

**Naming the spot.** The layout of the page says where a place is:

| In the layout | Takes |
|---|---|
| `<tm-place name="header.end" />` | fields, a card or a sentence |
| `<tm-details-tabs place="tabs">` | tabs, after those of the layout |
| `<tm-child-grid collection="Lines" …>` | columns; the place is called `lines` |

- **`tm-place`** is part of `TmDetailsKit` (0031 §6) and has the one input `name`. It draws the fills one after the
  other and has no box of its own, so fields in a fill join the grid of the card around it.
- **`tm-details-tabs` with a single tab** and no fill shows the content of that tab without a row of tabs.
- **A line grid** takes the name of its place from its input `place`, by default the JSON name of its collection. On the
  page of a document it is the `key` of the tab (spec 0042 §7.3).

**The contracts**

```ts
// @tellma/core
interface TmPlaceFill {
  readonly place: string;
  readonly on: string | readonly string[] | ((type: TmEntityMetadata) => boolean);
  readonly id?: string; readonly order?: number;  // order: default 100
  readonly hide?: true;  // removes the earlier fill with this id
  // what it holds, one of three:
  readonly load?: TmPlaceLoader;  // fields, a card or a tab
  readonly columns?: readonly TmPlaceColumn[];
  readonly textKey?: string;  // a sentence, such as that of `cancel.note` in the window of Cancel (spec 0042 §4.4)
  // a tab alone:
  readonly labelKey?: string; readonly create?: true;  // create: also on a new record
  readonly collection?: string;  // the lines that it shows, as on tm-details-tab (0031 §6.6)
  readonly count?: (details: TmDetailsContext) => number | null;  // the number beside the label
}
type TmPlaceLoader = () => Promise<{ readonly default: Type<unknown> }>;
// a column in its object form; after: the column that it follows, by default the last
type TmPlaceColumn = (Exclude<TmColumnInput<string>, string> | TmWorkedOutColumn) & { readonly after?: string };
// the short form, by the name of the place; the name and the type are known, so `place` and `on` are left out
type TmPlaces = Readonly<Record<string,
  TmPlaceLoader | readonly TmPlaceColumn[] | readonly Omit<TmPlaceFill, 'place' | 'on'>[]>>;
```

`TmFeatureDefinition` gains `places?: readonly TmPlaceFill[]`, and the declaration of an entity `places?: TmPlaces`.

**How fills behave**

- **`on`** names the types, or tests what the client metadata says about a type.
- **Several fills of one place** stand by their `order`. A fill with the `id` of an earlier one replaces it, and with
  `hide: true` it removes it.
- **Fills of several features join,** in the order of the features. This holds for both forms. So an override that
  states `places` adds to those of the module, and takes nothing away. Three members of a declaration join in such a
  way: `lazy` (0024 §2.3), `picker` (Part O) and `places`.
- **Fields in a fill** belong to the form of the page. They are saved, checked and reached from the error summary like
  any other.
- **A tab** is built when it is first shown. Its label and number stand there from the start. One with lines that the
  user may edit states `create`.
- **A tab that shows a child collection** names it in `collection`. The page needs the name before the tab is built, for
  the label, the number of lines, the dot of an error and the address of a line (`?child=WalletLines:88`). `labelKey`
  and `count` replace the label and the number.
- **Any other fill** loads with the layout, so nothing jumps. A place without a fill shows nothing.
- **A column** may state what §P.3 lists, such as `repeat: true`.
- **The tabs of a layout** may show a number too: `tm-details-tab` gains the input `count`, for a tab that shows no
  child collection.

**What is checked**

- **Paths.** To TypeScript the paths of a column are plain texts. The config check of the build (0024 §3.6) resolves
  `path` where the place has the name of a child collection, and refuses a wrong one with `unknown-path`.
- **Names.** The page reports in Development a place that it does not have, a column that the build could not check, and
  an `after` that names no column of the grid.
- **Loaders.** The lint rule `tm/lazy-layouts` (0024 §2.1) also covers `load` of a place and of a question (§I.3), and
  `editor` of a column (§P.3). So none of them gets into the first load by mistake.

### P.2 Values for a new record

A link may open a new record with some values filled in, such as an invoice for the customer on the page.

- **The link** is `TmUrls.create(entity, { values })`. The values travel in the URL's fragment, so no server
  log holds them. They take 64 KB at most, enough for a document of 500 lines.
- **Which values.** The declaration's `createValues` names the properties a link may set. Others are dropped.

**The new record** starts blank (0031 §3.6). Then it gets the values of the link, or those of the picker that opened it.
Last comes what the declaration returns from `defaults({ values, userId, today })`, which may be a promise. One rule
holds for every property, a list of lines too:

| `defaults` returns the property | The page shows |
|---|---|
| with a value | that value |
| as `null` | nothing |
| not at all | the value of the link, if it has one |

- **A default that a link may replace** says so: `documentDate: values.documentDate ?? today`.
- **A default from the server.** `defaults` runs in the injection context of the page. So it may ask the server with
  `inject(TmApi)`, for example for the next free code, and so may a function that it calls. Angular allows `inject` only
  before the first `await`.
- **When the promise fails,** the page opens with the values of the link, and the strip says "Some values could not be
  filled in."

**Example —** "Receive" on an invoice opens a new receipt. Its link gives one line, which holds only the purchase.
`defaults` looks up what is still to come and returns three lines, each with item, quantity and price. The receipt
opens with these three.

**A copy** is the platform's Clone (0031 §3.6). It leaves out what the type marks with `[NotCopied]`, such as the
posting date (spec 0042 §4.5).

### P.3 Line grids

A line grid shows the lines of a record, such as those of an invoice, and edits them in place. Its component is
`tm-child-grid` (0031 §6.4). It gains the inputs below; `defaults` and `totals` exist and take more than before. A `row`
is a line as the form holds it:

```ts
// @tellma/core/details — the first two go on to tm-grid as they are
readonly dependentEdits: InputSignal<((edit: TmCellEdit, row: TmJsonObject) =>
  readonly TmCellEdit[] | Promise<readonly TmCellEdit[]>) | undefined>;
readonly rowDeletable: InputSignal<((row: TmJsonObject) => boolean) | undefined>;
readonly extraMenuItems: InputSignal<((row: TmJsonObject) => readonly TmMenuItem[]) | undefined>;
readonly defaults: InputSignal<((rows: readonly TmJsonObject[]) => TmJsonObject) | undefined>;
readonly totals: InputSignal<TmChildTotals>;
readonly add: InputSignal<boolean>;
readonly emptyKey: InputSignal<string | undefined>;
readonly place: InputSignal<string | undefined>;  // §P.1
```

- **`extraMenuItems`** adds actions to the menu of a row. `tm-grid` takes a plain list, so the component calls the
  function for the row on which the menu opened (`menuRowId`, 0004 §8.5).
- **`defaults(rows)`** returns the values that a new line starts with. It gets the lines that are there. It is not the
  `defaults` of the declaration (§P.2).

A column, of the layout or of a fill, may also state:

- `repeat`, a boolean: with `true` a new line starts with the value of the line above;
- `editor: () => import(…)`: a component that edits several properties or a list of the line in one step. It opens in
  a small window over the cell, with Done and Cancel, and below 576 px in a drawer. A paste and a fill down skip such
  a column;
- `covers`, the properties that it edits: an error on one of them stands on the cell, and going to it opens the
  component there;
- `parse: (text) => value`, for text typed or pasted (0004 §6.1);
- `display`, a component for a cell that shows several values. It extends `TmSearchCell<V, TmJsonObject>` (0030 §2.2):
  its `value` is that of the column, and its `row` the line as the form holds it. For this, `TmSearchCell` gains a
  second type argument, the type of `row`, by default `TmPlanRow`;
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

**A worked-out column** shows what the page works out from the line, such as what is left to pay. It has a function in
place of a `path`:

```ts
// @tellma/core
interface TmWorkedOutColumn {
  readonly key: string;  // no property of the line has this name
  readonly labelKey: string;
  readonly type?: TmDataType;  // default 'string'
  readonly value: (row: TmJsonObject) => TmDecimal | string | null;
}

{ key: 'left', labelKey: 'Acme_Left', type: 'decimal', after: 'Amount', value: leftToPay }  // a function of the module
```

- **Where.** The input `columns` of `tm-child-grid` takes this form, and so does the place of a line grid (§P.1).
- **It is read-only,** and nothing of it is sent.
- **It follows the line.** The function runs again when the line changes, or a signal that it reads.
- **Its `key`** stands wherever a column is named: in `after` and `totals`, and in `narrow` of a document (spec 0042
  §3.4).

**Edits that come later.** `dependentEdits` fills other cells after an edit, such as the rate after the currency. It
may answer with a promise:

- Until the answer arrives the line counts as pending, so Save waits. A cell that waits cannot be filled down from
  (0004 §9.3).
- The edits join the undo step of the edit, paste or fill down that caused them.
- An answer that a newer edit has overtaken is dropped.

**Adding a line** needs no button:

- **From 768 px on** the last row of the grid is empty, and typing in it adds the line.
- **Below 768 px** the last row is a button, "New line" «بند جديد». In a document it opens the form of a new line
  (spec 0042 §3.4).
- **`add`,** an input of `tm-child-grid`, is a boolean, by default `true`. With `false` there is no last row for a new
  line, and the grid binds no `newRow` (0004 §5.5). So neither a paste nor an insert command makes a line.
- **`emptyKey`** names a text that shows in edit mode while the grid has no line. It stands below the empty row, or in
  its place under `add: false`. Without it, such a grid shows the message of view mode there.

**Totals.** `totals` takes a list of columns to sum, or a function that works out the rows under the grid:

```ts
type TmChildTotals = readonly (string | { readonly path: string; readonly by: string })[]
  | ((rows: readonly TmJsonObject[]) => readonly TmChildTotal[]);
interface TmChildTotal {  // one row; its texts are in the language of the user
  readonly label?: string;
  readonly values?: readonly { readonly label?: string; readonly value: TmDecimal; readonly unit?: string }[];
  readonly note?: string;  // after the values, such as "Balanced"
  readonly tone?: 'warning';
}
```

- **`{ path, by }`** gives one total per value of `by`: "1,000.00 USD · 3,672.50 AED".
- **The function** gets the lines of the grid, new ones included, and works with `TmDecimalMath` (Part N). One row of it
  reads "USD: Debit 1,000.00 · Credit 900.00 · Difference 100.00".
- **It runs again** when a line changes, or a signal that it reads.
- **A value** shows the decimals that it carries. `unit` is the code after it, of a currency or a unit.

**An amount and its currency.** In every text that users read, in every language, the amount stands before the code of
its currency, as in "1,500.00 AED", also in the caption of an assignment (0028 §11.3).

### P.4 Grouped errors

A paste of many lines may bring the same error many times. The summary then shows it once:

- **One item.** Equal messages on one column become one item: "Lines · Center: a value is required
  (lines 3, 5–9)". Choosing it goes to the first line; choosing it again goes to the next.
- **Equal** are messages that differ in the argument `line` alone. The item is worded without that argument.
- **The number of a line** is its place in the grid: "line 4" is the fourth row. Where a record has several kinds of
  line, the kind stands before the number: "Work line 3" (spec 0042 §6.3).
- **The limit** of 10 items (0031 §8.4) counts groups.
- **An error in lines that the user cannot edit** stands first, as text.
- **"Report a problem"** may stand at the end of the summary (spec 0042 §5.2). So the summary is one more place from
  which `TmSupport` opens (0026 §12.1).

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
- **The column State** of such a type, and of `core.Document`, has four choices in its filter: Draft, Open for changes,
  Closed and Canceled. Each writes the condition of spec 0042 §10.1. In the address Open for changes is `Open` (0029
  §13.2). An export writes the same four words, and reads `PostedAt` beside `State` for this (0019 §4.1).
- **The places of such a page** are those of spec 0042 §7.3. The frame brings them, so no layout names them.
- **Extras.** `[DetailsExtras("missing", On = ExtraOperations.Save)]`, repeatable, says which of `Get`, `Save` and
  `Action` answer an extra; by default all do. Any other request for it is refused with 400.
  - **In the client metadata** `extras` stays the list of all names. An extra that only some of the three answer also
    stands in `extraOperations?: Readonly<Record<string, readonly ('get' | 'save' | 'action')[]>>` of
    `TmEntityMetadata`: `{ missing: ['save'] }`.
  - **The page** reads it when it builds a request (0031 §3.3, §8.2, §10.4), and asks for the extra only there.

**Actions and addresses**

- **The frame's names.** The id prefix `document` and the member `state.document` of the page context belong to the
  frame.
- **Who started an action.** `run` of a list's page action gets `origin` as its last argument, so it may refuse an
  assistant.
- **What it answers.** `run` returns `Promise<void | TmActionResult>`. A result other than `done` goes as it is to
  whoever started the action, and the selection stays.
- **`keepLabel: true`** keeps the text of a button at every width.
- **The groups of the Actions menu** of a document are those of spec 0042 §4.1, in place of those of 0031 §10.1.
- **The address of a line** is the platform's own, `?child=Works:8812`: the collection and the `Id` of the line (0031
  §14). It holds when another line is inserted above.
  - **Several tabs** may show one collection (spec 0042 §6.7). The page then opens the tab that holds this line.
  - **`tmDocumentUrl(urls, type, id, { line: { type, id } })`** builds the address (spec 0042 §2.3). It takes the entity
    name of the line, and finds the collection.
  - **For a line that is gone,** the strip says the words of 0031 §14: "That line no longer exists."
- **The address of a tab** is `?tab=files`: the `id` of the tab, or the `key` of a tab of lines.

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
  - Of two with the same order, the one registered first shows. The links that a question leaves behind (§I.3) are
    registered with order 4 before the layout is built. So they stand before a notice of the layout.
  - Its `actions` are buttons at the end of the strip; below `sm`, two or more take a row of their own.
- **`keep`** stores a value in the draft (`TmDetailsDraft.kept`), such as the marks of proposed values. It follows
  Undo.
- **`tm-child-files`** takes `rules`, a function of the file: a removed file may stay in sight with a button Keep it,
  and Remove and the caption may be disabled with a reason. Its `count` leaves removed files out.
- **`tm-details-audit`** takes further `rows` of a label, a person and a time, such as "Closed by".

### P.7 Tests

- A field, a tab and a column added by Acme to a module's page: saved, validated and reached from the
  error summary.
- A create link drops a server-owned property. One with 500 lines opens, also after a sign-in. One of 65 KB is refused.
- A link sets a date and one line. `defaults` returns `values.documentDate ?? today` and three lines: the page has the
  date of the link and the three lines. When `defaults` returns no lines, the line of the link stands. When it returns
  `null` for a customer that the link set, the field is empty.
- Two features fill `tabs` of one type: they stand by `order`. A distribution replaces one by its `id`, and removes the
  other with `hide`.
- A module and a distribution both use the short form for one place of one type: the page shows both fills.
- A misspelled path of a column in `lines` fails the client build with `unknown-path`. A misspelled place or `after` is
  reported in Development. A static import in `load` fails the lint.
- `defaults` asks the server for the next code through `inject(TmApi)`, and the new record opens with it.
- A tab without `create` is absent on a new record, and there after the first Save.
- An added tab names its `collection` and was never opened: its number and the dot of an error show, and
  `?child=WalletLines:88` opens it at the line.
- `tm-details-tabs` with one tab and no fill has no row of tabs. With a fill it has two.
- An action of `extraMenuItems` gets the row on which the menu opened, also when another is selected. `defaults(rows)`
  gets the lines that are there.
- In a list of documents `f.State=in:Draft,Open` finds the drafts and the open ones, and no other. The export of an open
  document says "Open for changes".
- An extra with `On = ExtraOperations.Save` is asked for by a Save alone. A read that asks for it answers 400.
- 40 lines without a center make one item; another message makes a second. Of three lines the second is deleted, and an
  error on the last reads "line 2".
- A journal in two currencies shows debit, credit and difference of each.
- A worked-out column follows an edit of its line and has a total. Another column stands after it by its `key`. The
  request of a Save does not have it, and its cell cannot be edited.
- A `display` component of a line grid gets the line with the edits that are not saved yet.
- A cell window: Escape restores the line and returns to the cell. An error on a property that it covers opens it.
  The form of a line shows the same component in place.
- 50 pasted lines whose rates arrive later: Save waits, and one Undo takes back lines and rates. So does one Undo after
  a fill down of the currency.
- At 1280 px a line is added by typing in the last row, and the page has no button for it. At 390 px the last row is the
  button "New line".
- `?child=Works:8812` opens the tab of the line, scrolls to it and flashes it, also after a line was inserted above it,
  and when two tabs show the collection `Works`. For a deleted line the strip says "That line no longer exists."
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

**Target:** 0021 §2.3, §3.1; 0028 §2.1, §2.2, §3.1, §3.2, §3.4, §3.6, §4.3, §4.4, §4.5, §7.3, §8.1, §10.4.

**Why:** "Please check the center on line 3" belongs to the discussion of the document, where the next
reader looks for it. And a mention there must lead to the record, whatever its type.

**The note of an assignment is a comment.** Its text stands in one place, `core.Comments` (spec 0040 §7). The assignment
names that comment:

```mermaid
flowchart LR
    A["core.Assignments<br/>CommentId"] --> C["core.Comments<br/>Body"]
```

- **The column.** `core.Assignments.CommentId bigint NULL` has a foreign key to `core.Comments`, and is unique where it
  is filled. It takes the place of the column `Comment` and of the option `MaxCommentChars`. A note may be as long as
  any comment.
- **What can be assigned can be commented.** The interface `IAssignable : ICommentable` on the root entity takes the
  place of `[Assignable]`.
- **Writing.** `Assign` still takes the note as text. Its statement (0028 §3.2) first inserts one comment for each
  record, then the assignments that name them. Without a note it writes no comment, and `CommentId` is empty.
- **Reading.** The summary, the trail and the Assignments page read the text through `Comment.Body`. The summary of the
  tray holds its first 200 characters.
- **An edit or a deletion** changes the comment alone. The batch publishes `comments.changed`, and `assignments.changed`
  to the two users of the assignment (0028 §4.5), so their lists read the text again.
- **When the record is deleted,** its assignments go before its comments, because they refer to them.
- **A note takes no mentions,** unlike other comments. The assignee learns of it from the notice of the assignment, and
  gets no second one.
- **An email** about an assignment carries `hasComment`, and not the note. So does the example of 0028 §3.6.

**Notices about any record.** A notification type usually names one `TargetResource`. It may declare
`AnyTarget = true` in its place. Each request then names a stack's resource and an id, and the inbox, the toast and
the email link open that record. Two types use it: the mention in a comment (spec 0040 §6) and the reminder of open
documents (spec 0041 §5.7).

**Tests**

- When 3 records are assigned with one note, each gets a comment, and the assignee gets one toast. An empty note
  writes no comment.
- An edit of the comment, and then its deletion, show in the tray, the trail and the Assignments page of both users.
- A record with an assignment and its note is deleted: all three rows are gone.
- A second assignment that names the same comment is refused by the database.
- Two notices of one type open a voucher and a customer.

## Part S — Examples that fit a ledger

**Target:** 0015 §11.2, §13.3; 0018 §1.4.

**Why:** Examples are copied, and these would delete entries. And some samples of Acme have the address of a stock
page.

**Examples.** A posted transaction is reversed, never deleted. So these examples of spec 0015 change:

| Place | The example becomes |
|---|---|
| §11.2, the `post` sketch | the action `close` without arguments, with `RequiresVersions = true, Attempts = 3`; validate, enlist the transaction, `context.Update` of the state; no `context.Save` |
| §13.3, *Nesting* | the invoice's `cancel` enlists a reversing transaction: the same entries, on the same sides, with negative amounts |
| §13.3, the consumers' table | `close`, and `cancel` with its reversal: 2 round trips each; no `unpost`, no `void` |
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

**Target:** 0012 §4.2, §5.2, §8.4, §8.5, §9, §12.3; 0013 §2.1, §2.6, §3.2; 0015 §5.1, §6.7, §7.1, §11.2;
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
- **A captured row** holds its id, the id of its parent, its label before and after (spec 0039 §6.3), and the old and
  the new value of each tracked column. A statement that also captures a blob column feeds both by 0012 §8.4.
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

A save or an action may keep a file with an event of the history, such as the PDF of an invoice that a new one replaces
(spec 0055 §7.3).

- **When the file is made.** Only once nothing is refused and nothing is asked. An action waits for this with
  `ValidatedAsync()` (0015 §11.2). `SaveContext<T>` gains the same method for the validate hook of a save: it completes
  once every validator has judged, and answers `false` when the save is refused or asks something. The hook then stages
  the file, and `ContributeAsync` notes it in the history (spec 0039 §6.4).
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
- A save that is refused, and one that asks something, make no file. After the yes, one file is made and stands with the
  event.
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

**Another name in stored rows,** such as the action of a right or the key of a setting, may change. The release ships
its `Alias` (0014 §4.1, §9) for one version, while a provisioning step rewrites the rows. The version before the change
already has the alias from the coming name to the present one (spec 0038 §7.1). The names of entities never change
(§C.4).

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
- **Before the steps,** every run does its fixed tasks: the rights (§A.2), the directories (§C.4, `core.directories`),
  and the series of document numbers (spec 0041 §4.3).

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
- `gl.CardKind` lists the kinds of cards, and `gl.PostingDocument` the types of documents that post (spec 0046 §4.1).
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

- **On a member of an entity:** a property, a list of lines or a value that only a request carries, also one that a
  distribution adds (Part K). The text stands in the row of that member. `PropertyMetadata` and
  `ChildCollectionMetadata` gain `string? Description`.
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
| | `documents`, with the type `core.document-open` | spec 0041 §5.7 |
| Cache kinds (0013 §3.2) | `dated` | §T.4 |
| | `gl.books`, `gl.rates` | spec 0043 §9.1 |
| | `gl.chart` | spec 0046 §10 |
| Blob kinds (0017 §1.3) | `record-version` | §T.3 |
| | `document-file` | spec 0041 §3.3 |
| Built-in schedules (0020 §7.9) | 8, `core.open-documents`, `0 6 * * *` | spec 0041 §5.7 |
| | 100, `gl.fiscal-years`, `30 1 * * *` | spec 0043 §13 |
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
| | Purchase contracts 20; Open purchases 40 | 0053 |
| | Purchase invoices 30, Prepayment invoices 31, Credit memos 32, Receipts 33, Spot purchases 34 | 0054 |
| `selling` | Sales cards 10 | 0052 |
| | Sales contracts 20; Price lists 23; Open sales 40 | 0053 |
| | Sales invoices 30, Prepayment invoices 31, Credit memos 32, Deliveries 33 | 0055 |
| `administration` | Company 26, Currencies 28 | 0043 |
| | Centers 30, Units 31, Payment channels 32, Item families 33 | 0045 |
| | Statement lines 34, Movement types 35, Purposes 36, Tax codes 37 | 0046 |
| | Other party types 38 | 0044 |
| | Document numbers 45 | 0041 |

**Tests**

- A cache kind of a test module without a reference to `Tellma.Core` is metered, and evicted by its own limit. A kind
  declared twice fails startup.
- A purpose of Acme is in the emitted value set, in both languages.
- No two pages of one section have the same order.
- Acme rewords one text of a module in both languages: the page, an export and an error message show it. A text
  reworded in Arabic alone keeps the module's English.
- A rewording with an unknown key fails startup.
- `tellma_describe` shows the description of a property, of a list of lines, of a `[RequestOnly]` value and of a column
  that Acme adds to a line, each in its row, and that of an argument in the JSON schema. A type's text for Save stands
  before that of its base class.

## Part W — People in Arabic sentences

**Target:** 0012 §2.5; 0013 §10.1, §10.4; 0021 §2.3, §2.4; 0024 §7.1, §7.5; 0028 §7.3, §8.1; 0031 §9.1.

**Why:** "Farah created it" is one sentence in English. In Arabic the verb changes with the person, and its ending with
the record. A text that does not know both genders reads wrong.

**The six forms.** The sentence is "… created it". In Arabic an invoice (فاتورة) is feminine, and a voucher (سند)
masculine:

| Who | An invoice | A voucher |
|---|---|---|
| Omar, a man | عمر أنشأها | عمر أنشأه |
| Farah, a woman | فرح أنشأتها | فرح أنشأته |
| somebody whose gender is not filled in, or the system | أُنشئت بواسطة عمر | أُنشئ بواسطة عمر |

A translator writes one text with the six forms in it. This is `History_create` (spec 0039 §8.3):

```text
en   {actor} created it
ar   {actorGender, select,
       male   {{actor} {recordGender, select, feminine {أنشأها} other {أنشأه}}}
       female {{actor} {recordGender, select, feminine {أنشأتها} other {أنشأته}}}
       other  {{recordGender, select, feminine {أُنشئت} other {أُنشئ}} بواسطة {actor}}}
```

**The arguments**

| Argument | Values | Meaning |
|---|---|---|
| `actor`, or another person such as `openedBy` | text | the name, in the language of the reader |
| `actorGender`, `openedByGender` | `male`, `female`, `other` | the gender of that person |
| `recordGender` | `feminine`, `masculine` | the gender of the Arabic noun for the record |
| `gender` | `male`, `female`, `other` | the gender of the reader (0013 §10.1) |

- **The platform fills them.** The code passes the person, either as a `RecordPerson` (spec 0039 §8.1) or as the user
  that a read brings along. The text gets the name and the gender, on the server and in the browser alike.
- **In a notification** the name is the argument `actorName`. Its companion `actorGender` comes from the user who caused
  the notice (`ActorUserId`, 0021 §3.1), and is stored with the arguments.
- **`other`** stands for an empty gender, the system user and a service user.
- **An assistant, an import or a job** works for a person, so the text follows that person.

**Where the genders come from**

- **A person.** The column `Gender` of `core.Users` may be empty (0014 §3.1). It travels with the name, in the related
  projection of `core.User` (0012 §2.5) and in `RecordPerson`. So whoever reads the name of a colleague can read the
  gender too.
- **A record.** The platform looks at the first word of the type's Arabic label. A word that ends in ة is feminine. So
  «فاتورة مبيعات» is feminine and «سند صرف» masculine. For an exception the module adds a text beside the label:
  `Acme_Land_Gender` = `feminine` for «أرض».
- **The reader.** `provideTellma` puts the gender from the launch document into `TM_UI_MESSAGE_CONTEXT`. So a text that
  speaks to the user, such as "Choose a customer", has the right form in the browser too.

**Rules for texts**

- **An event is a whole sentence** with the person in it: "Farah closed it", «فرح أقفلته».
- **Labels stay neutral.** Column headers and the audit card say "Created by" «أُنشئ بواسطة», with the name beside it.
- **A text that speaks to the reader** follows the reader's gender: `{gender, select, female {اختاري عميلًا} other {اختر
  عميلًا}}`. A spec that gives one Arabic text for such a case gives the form for a man. The string pack holds the form
  for a woman beside it.
- **The form `other`** is always there, and reads right for everybody.
- **The tests of the string packs** compare the arguments of the languages. They accept a `…Gender` that English does
  not use.

**Tests**

- A man, a woman, a user without a gender and the system user each create an invoice and a voucher. The history shows
  the forms of the table.
- A distribution changes the label «سند» to «فاتورة»: the sentences follow. A label with a text `…_Gender` follows that.
- One notification has the same form in the inbox, in a toast and in an email.
- A woman reads "Choose a customer" in the form for a woman, on the first page after sign-in.
- An Arabic text without `other` fails the test of the string packs.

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
| The name of an entity never changes; a renamed class states it | the history, links and stored filters hold it, and some of these rows can never be rewritten |
| A rule on one row stands in C# and in a `[Check]` | C# reports all errors of an import at once; the database stops what other code writes |
| `any()` and `all()` in the language, not a list of special filters | people, reports, rights and assistants find a record by its lines in one way |
| One mechanism for warnings and questions | the user confirms once, in one window, and jobs and assistants need no second way |
| The migrator compares a view with its class | a wrong column stops the deployment, and not the first user |

## Review flags

- **§A.3** closes a company when protection is missing. The operator's alert must exist before the first
  production company.
- **§C.5** shows whoever may read an entry a few columns of its document and of its card (spec 0044 §6), also when
  they may not open them.
- **§F.2** runs methods more than once. One with an outside effect must call `BeginExternalOperation`.
- **Part W** shows the gender of a colleague to whoever reads the name.
- **§U.2** stops the migration of all companies when one of them, such as a frozen one, is too far behind.
