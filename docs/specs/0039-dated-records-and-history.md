# Spec: Dated Records and History

- **Author:** Ahmad Akra
- **Date:** 29 December 2026

**Status:** Proposed. Not implemented yet.

## Context

Business records depend on time in three ways, and each needs its own tool:

| Question | Example | Tool |
|---|---|---|
| What holds on this business date? | The rate of a tax code on 1 July | **Dated rows** (§3 to §5) |
| Who changed this field, when, from what to what? | The due date of an invoice | **Tracked fields** (§6 to §8) |
| What did this setting say at this moment? | The purposes that a posting of 3 July at 12:14 read | **Temporal tables**, read back (§9) |

Users type the dated rows, and the rules of the modules read them. The platform keeps the other two by itself.

This design builds on:

- spec 0012 — saves and temporal tables;
- spec 0013 — version tags and caches;
- spec 0015 — the pipeline of saves, deletes and actions;
- spec 0016 — routes, and MCP, through which assistants work;
- spec 0017 — blobs;
- spec 0031 — the details page;
- spec 0037 — insert-only tables (Part A), the order of rows (Part B), what this design adds to the other specs
  (Part T), and people in Arabic sentences (Part W).

## Goals / Non-goals

**Goals**

- A module declares a dated list with one base class. Checks, look-up and page need no further code.
- History adds no round trip to a save. It cannot disagree with the data, because one transaction writes both.
- People and assistants read the same history through the same route.

**Non-goals**

- Exchange rates by day, which are points and not ranges (spec 0043).
- Restoring a record from its history.
- A list of all changes in the company.
- Logging who looked at a record.

## 1. Placement and vocabulary

The design has two parts, dated rows and history, each with a namespace of its own. Both are part of Core, so every
module and every distribution can use them.

| Piece | Location |
|---|---|
| `DatedChildEntity`, `IEndDated`, `[Dated]`, `[ExclusiveEnd]`, `[Tracked]`, `[ShowAsOf]` | `Tellma.Core.Abstractions.Entities` |
| `IDatedReader<TRow>`, `DatedRows<TRow>`, `DatedMatch<TRow>`, `DatedRange` | `Tellma.Core.Abstractions.Dated` |
| `IRecordHistory`, `ITemporalReader<TEntity>`, `RecordEvent`, `RecordChange`, the records of §6.4, §8.1 and §9 | `Tellma.Core.Abstractions.History` |
| `DatedConvention`, `DatedRowsValidator<TRoot>`, the reader and its cache | `Tellma.Core.Dated` |
| `HistoryWriter`, `RecordHistory`, `TemporalReader`, `HistoryCompanion<TEntity>`, `AsOfCompanion<TEntity>` | `Tellma.Core.History` |
| `tm-dated-list` | `@tellma/core/dated`, 6 KB |
| `tm-history-panel`, `tmAsOfSource`, the window of §9 | `@tellma/core/history`, 8 KB |

The two sizes are the budgets of the client's entry points.

**Words of this spec**

- **Dated row.** A child row that holds from a day on. Its **key** is the parent, plus the properties
  that the class names. Two rows with one key never hold on the same day.
- **In force.** A row is in force on a day when it holds on that day (§3.2).
- **Tracked field.** A property whose changes are kept.
- **Event.** One operation on one record: a save, an action, a delete, or raw SQL under a name (§7.3).
- **Change.** One tracked field that an event changed.

**Words of other specs**

- **Stack.** An entity with its service, its operations and its rights (spec 0015 §1.3). The entity is the
  **root** of the stack, and its lists hold child rows.
- **Persist batch.** The statements of a save, a delete or an action, sent to the database together in one
  transaction (spec 0015 §6.7).
- **Write frame.** What the platform opens around one operation, so that all its writes commit or fail together.
  A write into the table of another stack joins the frame as an **enlisted** write (spec 0015 §13.3).
- **Companion.** A generic class that adds operations to every stack it applies to (spec 0015 §11.3).
- **Version tag.** A value that changes with every write of the data it stands for. A cached copy is valid while
  its tag stands (spec 0013 §2.1).
- **Stamp.** The time that a batch writes into `ModifiedAt` (spec 0015 §1.3).
- **Ordinal.** The place of a row in its list: 1, 2, 3. The server writes it into `Ordinal` at each save (spec 0037
  Part B).
- **Purpose.** A name under which a posting rule finds its GL account (spec 0046 §7).

Contract blocks are sketches: names and shapes are normative.

## 2. What a distribution writes

A distribution declares its dated classes and its tracked fields, and the platform does the rest. The example is a
discount plan of Acme Trading, with percentages per item family that change over time.

**The classes:**

```csharp
[Table("DiscountPlans", Schema = "acme"), TableType]
public class DiscountPlan : TopLevelEntity
{
    [Tracked, MaxLength(255)] public string? Name { get; set; }
    [NotMapped] public List<DiscountRate>? Rates { get; set; }
}

[Table("DiscountRates", Schema = "acme"), TableType]
[Dated(Key = [nameof(ItemFamilyId)])]
public class DiscountRate : DatedChildEntity, IEndDated          // brings From; the key is (plan, item family)
{
    [ParentKey] public int DiscountPlanId { get; set; }
    [References(typeof(ItemFamily))] public int? ItemFamilyId { get; set; }
    [Tracked, Column(TypeName = "decimal(9,6)")] public decimal? Percent { get; set; }
    public DateOnly? To { get; set; }                            // the first day after; empty = no end
}
```

**The registration.** It can also change which fields are tracked on a class that the distribution does not own. The
sales invoice of the trade module tracks most of its fields (spec 0055 §3). Acme adds one and takes one out:

```csharp
contribution.Entity<DiscountPlan>();
contribution.Tracked<SalesInvoice>("Lines.ExpectedOn");
contribution.Untracked<SalesInvoice>("Lines.Text");
```

**A check of the sales invoice** finds the rate that is in force on the document's date (spec 0041 §6.1). At Save
the invoice is saved and the finding is listed. When the invoice is closed, the same finding is a refusal:

```csharp
// in an IDocumentCheck<SalesInvoice> at stage Close; discounts: IDatedReader<DiscountRate>;
// plan (one the user may read) and families (the family of each item) come from context.Loader
DatedRows<DiscountRate> rates = await discounts.InForceOn(invoice.Document.DocumentDate);
foreach (SalesInvoiceLine line in invoice.Document.Lines?.Where(l => l.ItemId is not null) ?? [])
{
    DatedMatch<DiscountRate> match = rates.Match(plan.Id, families[line.ItemId!.Value]);
    if (match.Row is null)
        invoice.Refuse(line, l => l.DiscountPercent, match.Code, match.Arguments(plan.Name));
    else if (line.DiscountPercent > match.Row.Percent)
        invoice.Refuse(line, l => l.DiscountPercent, "Acme.Discounts.AbovePlan", new { match.Row.Percent });
}
```

**The page of the plan** shows the list of rates (§5) and the history of the plan (§8.3):

```html
<tm-dated-list collection="Rates" [columns]="['ItemFamily', 'Percent']" />
<tm-history-panel />
```

Nothing else is needed: no validator, route, permission or hand-written migration.

## 3. Dated rows

A dated row says what holds from one day on: a tax rate, a discount, a peg. This section says how a class declares
such rows, on which days a row holds, how its end is stored, and what a save refuses.

### 3.1 Contract

`DatedChildEntity` makes a child class dated. `IEndDated` gives its rows an end of their own. `[Dated]` is needed
only for a key beyond the parent, or to change one of the defaults below.

```csharp
public abstract class DatedChildEntity : DatedChildEntity<int>;
public abstract class DatedChildEntity<TKey> : ChildEntity<TKey>
{
    public virtual DateOnly? From { get; set; }                  // the first day the row holds
}
public interface IEndDated { DateOnly? To { get; set; } }        // the first day it does not hold; null = no end

public sealed class DatedAttribute : Attribute                   // optional; on the class; inherited
{
    public string[] Key { get; set; } = [];                      // properties beside the parent key
    public bool OpenStart { get; set; }                          // From may be empty: held since always
    public DatedOverlap Overlap { get; set; } = DatedOverlap.Refused;
}
public enum DatedOverlap { Refused, OwnRule }
public sealed class ExclusiveEndAttribute : Attribute;          // on a DateOnly property: stored as the first day after
```

`DatedConvention` gives each dated table these columns and indexes:

| Object | Shape | For which class |
|---|---|---|
| Column `From` | `date NOT NULL`. A save with an empty `From` is refused with `Required` | every class without `OpenStart` |
| Column `From` | `date NULL` | a class with `OpenStart` |
| Column `To` | `date NULL`, and `CK_<Table>_To CHECK ([To] > [From])` | a class with `IEndDated` |
| Unique index | `UX_<Table>_<Parent>Id_<Key…>_From`, unfiltered, includes `Id`. Two empty key values are equal | every class without `OwnRule` |
| Index | `IX_<Table>_<Parent>Id_From`, unfiltered, includes `Id`, not unique | a class with `OwnRule` (§3.4) |

It also registers the version tag `dated.<name>`, with the entity's name in lower case: `dated.acme.discountrate`.
Every write of the table or of its child tables bumps this tag, and not the general tag `entities` (spec 0013 §2.1).

### 3.2 When a row holds

A rule asks which row is in force on one day, such as the date of a document. The answer depends on whether the
class has an end:

| Class | The row holds on day `d` when |
|---|---|
| Only `From` | `From ≤ d`, and no other row of the key has a later `From ≤ d` |
| With `IEndDated` | `From ≤ d`, and `To` is empty or `d < To` |

**Example —** Paper goods have two rows. This is the discount in force on three days:

| Rows | 31 Dec 2025 | 15 Jun 2026 | 1 Jul 2026 |
|---|---|---|---|
| Only `From`: 5% from 1 Jan 2026, 10% from 1 Jul 2026 | none | 5% | 10% |
| With an end: 5% from 1 Jan to 31 May 2026, 10% from 1 Jul 2026 | none | none, a gap | 10% |

- **An empty `From`** (`OpenStart`) counts as earlier than every date.
- **A class with only `From`** has no gaps after its first row. To say that something ends, the class lets its value
  be empty: a currency peg with an empty rate says that the peg ends that day.
- **With `IEndDated`,** gaps are allowed, and ranges that touch do not overlap.
- **Past and future.** Rows may start in the past or the future. A change touches no record that already used
  the row.
- **Correct or add.** To correct a mistake, edit the row. When the business changes, add a row.
- **Locked rows.** A module may lock a row that something has used. Its validator then refuses the
  change with the module's own code, and the page shows the row read-only with the reason (§5).

### 3.3 The end date: one rule

**`To` is stored as the first day after. People see and type the last day covered.**

When two ranges touch, the stored end of the first is the stored start of the second. So no rule has to add or
subtract a day to see that nothing lies between them.

| Where | A range from 1 January to 30 June 2026 |
|---|---|
| Column, C#, web API, MCP, Queryex | `From` 2026-01-01, `To` 2026-07-01 |
| Pages, Excel sheets in both directions, reports, dashboards and their exports, column filters, error messages | From 1 Jan 2026, To 30 Jun 2026 |

- **Which dates.** `IEndDated.To` carries `[ExclusiveEnd]` by itself. Any other end of a range declares it, for
  example the end of a price list.
- **Which dates not.** A last day that is a fact of its own is stored as typed, without the attribute. Examples are
  the last day of a service (`ServiceTo`) and of a month (`EndDate`).
- **Who converts.** The client gets the metadata flag `exclusiveEnd`. The shared displays, editors, filters,
  report cells and Excel codec convert by one day. No page or module converts by itself.
- **A filter** moves each typed day. "Between 1 and 30 June 2026" becomes
  `To >= '2026-06-02' and To <= '2026-07-01'`, and finds a row shown as "To 30 Jun 2026". The chip of the filter and
  the URL keep the typed days.
- **An expression** written by hand uses the stored day. The member's description says "the first day
  after the range", to people and assistants.

### 3.4 What a save refuses

Two rows of one key may not hold on the same day, because a rule could not choose between them.
`DatedRowsValidator<TRoot>` checks every dated collection in the payload (spec 0015 §6.6). It works in memory and
sends no query. A collection that the payload omits stays as it is.

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `Dated.SameFrom` | 422 | Two rows of one key have the same `From`, or both have none | `from` |
| `Dated.Overlap` | 422 | Two rows of one key share a day | `otherFrom`, `otherThrough` (last day covered; empty = no end) |
| `Dated.EndBeforeStart` | 422 | `To` is on or before `From` | `from` |

The texts are the same in the browser and from the server:

| Code | Text |
|---|---|
| `Dated.SameFrom` | "Another row starts on {from} too." Both without a first day: "Another row has no first day either." |
| `Dated.Overlap` | "Overlaps the row from {otherFrom} to {otherThrough}." |
| `Dated.Overlap`, the other row has no end | "Overlaps the row that starts on {otherFrom}." |
| `Dated.Overlap`, the other row has no first day | "Overlaps the row that ends on {otherThrough}." With neither: "Overlaps the row that always holds." |
| `Dated.EndBeforeStart` | "The last day comes before the first day, {from}." |

- **Where the error stands.** It stands on the row that starts later, or on the lower of two that start together,
  at `Rates[i].From` or `Rates[i].To`. A row with an error of its own is not compared with the others.
- **Two people at once.** A save replaces the whole list under the parent's row lock (spec 0012 §8.3).
  So the second of two savers gets the usual conflict.
- **The unique index** is the last defence. The key check of spec 0037 Part B leaves this index to
  the validator, so one mistake gives one error. When the database itself refuses a row, the error is
  `Dated.SameFrom` too.
- **Own rule.** A class whose key is not a set of columns declares `Overlap = DatedOverlap.OwnRule`, as
  the purposes of spec 0046 do. Its module compares the rows itself, with `DatedRange.Overlaps(a, b)` for the
  dates. So `Dated.EndBeforeStart` is the only code of the table that the validator raises for such a class.

**Example —** A plan gives paper goods 5% from 1 Jan 2026. With "Change from…" (§5) Farah gives them
10% from 1 Jul 2026. The first row then ends on 30 Jun, so the two rows touch and the save accepts them.

- An amount of 1,000.00 is lowered by 50.00 on 30 Jun, and by 100.00 on 1 Jul.
- A third row for paper goods, from 1 Jun to 15 Jun, is refused: "Overlaps the row from 1 Jan 2026 to
  30 Jun 2026."

## 4. Finding the row in force

A rule asks `IDatedReader<TRow>` for the rows in force on a date, and then for the one row of a key. The rows come
from a cache, so the question usually costs no round trip.

```csharp
public interface IDatedReader<TRow> where TRow : class           // scoped
{
    ValueTask<DatedRows<TRow>> InForceOn(DateOnly date);
    ValueTask<DatedRows<TRow>> InForceOn(DateOnly date, IReadOnlyCollection<long> parentIds);
}
public sealed class DatedRows<TRow>                              // immutable; bound to one date
{
    public DateOnly Date { get; }
    public IReadOnlyList<TRow> All { get; }                      // every row in force on the date
    public DatedMatch<TRow> Match(long parentId, params object?[] key);   // key values in the declared order
}
public sealed record DatedMatch<TRow>(DatedOutcome Outcome, TRow? Row)    // Row only when Outcome is One
{
    public string Code { get; }                                  // of the table below, for None and Several
    public IReadOnlyDictionary<string, object?> Arguments(string? record);   // record: the parent's code or name
}
public enum DatedOutcome { One, None, Several }
public static class DatedRange { public static bool Overlaps(IEndDated a, IEndDated b); }
```

The outcomes `None` and `Several` each have a code that the caller reports:

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `Dated.NoneInForce` | 422 | No row holds on the date | `entity` (the entity name of the parent, `acme.DiscountPlan`), `record`, `date` |
| `Dated.SeveralInForce` | 422 | Two or more rows hold on the date | the same |

- **No row is ever guessed.** A date before the first row, or in a gap, is `None`. Two rows are not
  ranked: `Several` arises only from rows written outside the platform.
- **A missing row is not an exception.** The caller passes `Code` and `Arguments` to its own list of
  errors, so a draft can be saved while a rate is missing.
- **A class with `OwnRule`** may have several rows in force, so `Match` throws an
  `InvalidOperationException`. The module reads `All`, chooses, and reports with its own codes.
- **Rights.** The reader has no route and applies no right of the caller. So a tax is worked out for a user
  who may not open tax codes.
- **The texts** are "Retail has nothing in force on 31 Dec 2025." and "Retail has several rows in force on
  31 Dec 2025."
- **What an error may tell.** `record` is filled when the user may read the parent, or when the record being
  saved names it. Otherwise it is null, and the text says "A discount plan" in place of the name.

**Cache.** The rows of a dated class, with their child collections, form one `VersionedCache` entry
(spec 0013 §3) of the kind `dated`, keyed by `(TenantId, EntityName, MultilingualShape)`.

- The rows are grouped by key and sorted by `From`. A look-up is a dictionary read and a binary search.
- The entry is valid while the tag of §3.1 stands. A cold entry costs one round trip, a warm one none.
- The kind's own store counts rows, up to `EntityRows` of `Tellma:Cache`.

**Large classes.** A class with more rows than `EntityMaxRowsCeiling` of `Tellma:Cache` (10,000 by default) is not
cached.

- Its rows are read with `parentIds`: one query, one seek per parent, at most 10 ms for 10 parents of 500 rows each.
- Without `parentIds` the whole table is read, and the log warns once per class and process.

**A change meanwhile.** Somebody may change a rate after a rule has read it and before the operation commits. The
operation must not write a figure that came from the old rate:

- **The guard.** The reader notes its tag on the operation's write frame (spec 0015 §13.3), and every persist batch
  of the frame depends on it (spec 0013 §2.6, as spec 0037 §T.4 amends it). A caller needs no code for this.
- **Nothing is written** if the rows changed between the reading and the commit. The recorded statements are not
  replayed, because their figures came from the old rows.
- **Another attempt.** The operation is worked out again within its `Attempts` or `SaveAttempts` (spec 0037 §F.2).
  An operation that declares nothing has one attempt.
- **After the last attempt** the answer is `Core.FiguresMoved` (spec 0037 §E.4), and the user may try again.
- **The tag covers the whole class:** a change under any parent counts.

The picture shows an operation with two attempts:

```mermaid
sequenceDiagram
    participant O as Operation
    participant R as Dated reader
    participant D as Database
    O->>R: InForceOn(1 Jul 2026)
    R-->>O: 5%, read under tag A
    Note over R,D: Another user saves 10%,<br/>and the tag becomes B
    O->>D: persist batch, depends on tag A
    D-->>O: tag has moved, nothing is written
    O->>R: attempt 2: InForceOn(1 Jul 2026)
    R-->>O: 10%, read under tag B
    O->>D: persist batch, depends on tag B
    D-->>O: committed
```

## 5. The dated list on a page

`tm-dated-list` is `tm-child-grid` (spec 0031 §6.4) with knowledge of dates. It shows which row is in force today,
and records a change of the business in one step.

```ts
@Component({ selector: 'tm-dated-list' })
declare class TmDatedList {
  readonly collection: InputSignal<string>;                         // 'Rates'
  readonly columns: InputSignal<readonly TmColumnInput<string>[]>;  // without From and To, which it places first
  readonly readonly: InputSignal<boolean>;
  readonly locked: InputSignal<((row: TmJsonObject) => string | null) | undefined>;  // the reason's string key, or null
  readonly maxRows: InputSignal<number>;                            // default 12
  // a module's actions on a row, as on tm-child-grid (spec 0037 §P.3); with a locked row, the way to correct it
  readonly extraMenuItems: InputSignal<((row: TmJsonObject) => readonly TmMenuItem[]) | undefined>;
}
```

The plan of §2 on 15 June 2026:

```text
Rates                                                              [ Change from… ]
From          To             Item family   Percent
1 Jul 2026    No end         Paper         10 %       Starts 1 Jul 2026
1 Jan 2026    30 Jun 2026    Paper          5 %       In force today
```

**What the rows show**

- **Order.** Newest `From` first when the record loads. Rows do not move while the user types.
- **To.** For a class with only `From`, it is computed and read-only: the day before the key's next row.
- **Marks.** A last column says "In force today", "Starts {date}" or "Ended", in the company's time zone.
- **A row whose first day is missing,** or is also that of another row of its key, has no computed To and no
  mark until it is corrected.
- **Locked rows** are read-only and cannot be deleted. The reason follows the mark.
- **An empty From** (`OpenStart`) reads "Always".

**Change from…** starts a new row where the business changes. It works in edit mode.

- **On which row.** It works on the selected row or, in a list with one key, on the row in force. Without either it
  is off: "Select a row first." The menu of each row has it too, for that row.
- **The window** asks for the "First day of the change", with "Add the row" and Cancel. It proposes the first day
  of next month, or no day when that one is not allowed.
- **A day that does not fit** is refused at the field, and the window stays open:
  - "Choose a day after {from}, the first day of this row."
  - "Choose a day up to {to}, the last day of this row."
- **The new row** is a copy of the old one. It starts on that day and keeps the end of the old row, with the cursor
  in the first value.
- **The old row,** in a class with a `To`, then ends the day before. So "Change from…" is off on a locked row of such
  a class: "This row is locked, so its last day can't change."

**Checks and special cases**

- **Checks.** The rules of §3.4 also run in the browser and mark both rows. The server decides.
- **Empty.** The list says "Nothing yet". In edit mode it also has the row for a new entry, without the button
  "Change from…".
- **On the page of a version** (§9) there are no marks, no reasons and no actions on a row.

**Below 768 px** the list has a card per row in place of the grid. A card has the days on one line with the mark, the
values, the reason of a locked row, and a menu.

- **In edit mode** From and the values are fields, and so is To where the last day is typed. The menu has "Change
  from…" and "Remove this row". The button "New line" stands under the last card (spec 0037 §P.3).
- **No row can be selected,** so the button "Change from…" stands only over a list with one key.

## 6. Tracked fields

A tracked field keeps its past: who changed it, when, from what to what. A class names the fields that matter. When
an operation changes them, the platform writes one event per record.

### 6.1 Declaration

- **In the class.** `[Tracked]` goes on a property of a stack's root, or of a child class at any depth.
- **From outside.** `contribution.Tracked<TEntity>(paths)` and `contribution.Untracked<TEntity>(paths)` add and
  remove fields, in feature order. A path is the property, or the collections and the property
  (`Lines.Splits.Amount`).
- **A tracked class** has a tracked property itself, or has a child class with one. On a dated class, `From` and
  `To` are then tracked too.
- **Several languages.** `[Tracked]` on slot 1 of a multilingual group (spec 0012 §2.6) covers the group, each
  language as its own change.
- **What cannot be tracked.** Startup refuses `Id`, a parent key, an `Ordinal`, an audit column, a `[JsonColumn]` and
  anything outside the Queryex schema.
- **A document type is always tracked,** because its history says who opened a document (spec 0041 §5.3). Startup
  refuses an `Untracked` that leaves it without a tracked field.
- **From when.** The history of a field starts with the release that tracks it, and stays when the tracking ends.

### 6.2 What is written

One operation on one record gives at most one event. The event is named after the operation, and holds what the
operation changed in tracked fields and rows:

| What happens | Event | Changes |
|---|---|---|
| A record is created | `create` | none: the first change of a field shows the value it was created with |
| A save changes a tracked field, or adds or removes a row of a tracked child class | `save` | one per field, plus one per touched row |
| A save changes only fields that are not tracked | none | |
| An action updates the record | the action's name: `close`, `open`, `discard`, `cancel`, `activate`, … | every tracked field and row that the action changed, with those of a save in the same step |
| Raw SQL outside a save, an action or a delete changes a tracked field | the name given to `Track` (§7.3), such as `lock` | every tracked field that it changed |
| The record is deleted | `delete` | one: path `Id`, with the display name as `OldText` |
| The code attaches a note (§6.4) | the event is written even without a change | those of the note |

- **"Save and close" in one step** is one event, `close`. For a new record that event keeps no values, as with
  `create`.
- **An action updates** the records that its batch saves or whose columns it sets. An action that does neither, and
  attaches no note, writes no event.
- **An enlisted write** (spec 0015 §13.3) writes the event of its own record: `create`, `save` or `delete`, never the
  name of the operation around it. This holds in every write frame: that of a save, a delete, an action, an
  `[ApiAction]` method, a job or a provisioning step.
- **An overwrite** shows the values that it really replaced, not the ones its user had seen.

### 6.3 How rows are described

A change says where it happened. A path names a child row by its `Id`: `Lines[1004].Net`,
`Lines[1004].Splits[2210].Percent`. So a line that moves to another place is still the same line.

Each touched row also has one **row change**, which says what happened to the row as a whole. Its path ends at the
bracket: `Lines[1004]`. Both of its values are the row's label, and which of them is filled tells what happened:

| `OldValue` | `NewValue` | Meaning |
|---|---|---|
| empty | the label | the row was added |
| the label | empty | the row was removed |
| the label | the label | fields of the row changed |

- **The label** is the first that the class has of `[DisplayNameSource]`, `Ordinal`, `From` on a dated class,
  `Id`.
- **An ordinal moves** when a line above is added or deleted. The event keeps the ordinals that the line had before
  and after. A reader sees the present one, as on the page: once a line is inserted above line 3, the event reads
  "Line 4". A line that is deleted shows the ordinal that the event kept.
- **The fields.** Under the row change stands one change per tracked field that changed. An added or removed row
  lists its filled fields.
- **A mere change of order** is no change and writes no event, because an ordinal is not tracked.

**Example —** On 3 July 2026 Farah opens the closed sales invoice INV-0107 of Noor Stores. To keep the example short,
only the due date, and the item and the net of a line, are tracked here.

- She moves its due date from 31 July to 15 August.
- On line 3 she changes 1,000.00 to 1,200.00.
- She deletes line 4, paper for 300.00, and closes the invoice.

The event `close` has six changes: one for the header, two for line 3 and three for line 4.

| Path | OldValue | NewValue | OldText | NewText |
|---|---|---|---|---|
| `DueDate` | `"2026-07-31"` | `"2026-08-15"` | | |
| `Lines[1004]` | `3` | `3` | | |
| `Lines[1004].Net` | `"1000.0000"` | `"1200.0000"` | | |
| `Lines[1005]` | `4` | | | |
| `Lines[1005].ItemId` | `1014` | | `IT-0014 · A4 paper` | |
| `Lines[1005].Net` | `"300.0000"` | | | |

**How values are kept**

- **Values** are JSON in the form of the web API (spec 0016 §3.2), made in SQL by one conversion per
  column type. A text longer than 2,000 characters keeps its first 2,000 and "…".
- **References** also keep what a person saw: code and display name of the target, joined by " · ", in
  the company's primary language, cut to 400 characters. A later renaming does not change them.
- **Enums and value sets** keep their value. The panel shows its label in the reader's language.
- **A blob reference** keeps the file's name. The replaced file is released as usual.

### 6.4 Notes: a reason, a kept PDF, files

Some events need more than field values: why an invoice was canceled, how it was printed before a change, which files
were added. The code that runs in a save, a delete or an action attaches this to the event as a **note**.

```csharp
public interface IRecordHistory                                  // scoped
{
    void Note<TEntity>(ActionContext<TEntity> context, long recordId, RecordNote note);
    void Note<TEntity>(PersistContext<TEntity> context, long recordId, RecordNote note);
    Task<RecordHistoryPage?> ReadAsync(string resource, RecordHistoryRequest request);    // §8.1
    Task<IReadOnlyDictionary<long, RecordLastEvent>> LastAsync(                           // §8.1; by record id
        string resource, string action, IReadOnlyCollection<long> recordIds);
}
public sealed record RecordNote
{
    public string? Reason { get; init; }                         // at most 500 characters
    public int? KeepFileId { get; init; }                        // a staged blob of the kind record-version
    public IReadOnlyList<RecordNoteChange> Changes { get; init; } = [];
}
// for example Files[3012], Added, contract.pdf
public sealed record RecordNoteChange(string Path, RecordRowChange Kind, string Label);

history.Note(context, id, new RecordNote { Reason = arguments.Reason });   // in the method of an action
```

- **Joining.** A note joins the record's event of the same write. A second note adds to the first. What an action
  notes is replayed with what it records (spec 0015 §5.1).
- **Reason.** Only an action that asks for one passes it, as Cancel does (spec 0041 §5.2).
- **Changes** are rows that the save does not see, such as a document's files. Each is a row change of
  §6.3, with the label as its value. Spec 0041 §8.1 says when a file is reported.
- **Any number of changes** may stand in a note. They are read in pages, like all others (§8.1).
- **Kept file.** `KeepFileId` is a PDF of the last closed version of a document. It is not among the document's files,
  and nobody can delete it.
  - **On which event.** On the first one that changes what this version prints. That is usually a Save of the open
    document, else the closing (spec 0055 §7.3).
  - **Its name.** Whoever stages it names it `{code}-{n}.pdf`, where `n` is the number of the version it shows:
    `INV-0107-1.pdf`.
  - **Its blob.** The statement that inserts the event also confirms the blob (spec 0017 §4.4). If it cannot, the
    write fails with `Blob.NotAttachable`.

## 7. Storage and the write path

The history of every record stands in two tables of Core. The batch that writes the data also writes the history,
in the same transaction: both are kept, or neither.

### 7.1 Tables

An event is a row of `core.RecordEvents`, and its changes are rows of `core.RecordChanges`. In the picture a solid
line is a foreign key. The dotted line is a link without one, so a deleted record keeps its history.

```mermaid
flowchart LR
    C["core.RecordChanges<br/>one field or row"] -->|EventId| E["core.RecordEvents<br/>one operation"]
    E -.->|"Resource,<br/>RecordId"| R["the record"]
    E -->|ById| U["core.Users"]
    E -->|FileId| B["core.Blobs<br/>the kept PDF"]
```

- **Nobody changes a row.** Both tables are `[InsertOnly]` (spec 0037 Part A): the application's database user
  cannot change or delete a row.
- **One writer.** `HistoryWriter` alone writes them (`[TableWriter]`). They bump no version tag, and no
  trigger is involved.

**`core.RecordEvents`** (`RecordEvent : Entity<long>`)

| Column | Type | Null | Rules |
|---|---|---|---|
| `Resource` | `varchar(128)` | no | The entity name of the stack, such as `trade.SalesInvoice`. It never changes (spec 0037 §C.4) |
| `RecordId` | `bigint` | no | The record. No foreign key, so a deleted record keeps its history |
| `Action` | `varchar(64)` | no | §6.2 |
| `At` | `datetimeoffset(3)` | no | `[StampedAtInsert]`: the stamp of the batch, as in `ModifiedAt` |
| `ById` | `int` | no | → `core.Users`, `Index = false`. The user that the audit stamps name |
| `Source` | `varchar(16)` | no | §7.2 |
| `Reason` | `nvarchar(500)` | yes | §6.4 |
| `FileId` | `int` | yes | `[BlobReference("record-version", ReadAccess = BlobReadAccess.ByRecord)]`. The kept PDF |

Indexes: `IX_RecordEvents_Resource_RecordId_Id (Resource, RecordId, Id)`, including `Action`, and
`UX_RecordEvents_FileId` where `FileId` is filled.

**`core.RecordChanges`** (`RecordChange : Entity<long>`)

| Column | Type | Null | Rules |
|---|---|---|---|
| `EventId` | `bigint` | no | → `core.RecordEvents`. Index `IX_RecordChanges_EventId` |
| `Path` | `varchar(200)` | no | §6.3 |
| `OldValue`, `NewValue` | `nvarchar(max)` | yes | JSON. SQL `NULL` = no value. A row label that is empty is the text `null` |
| `OldText`, `NewText` | `nvarchar(400)` | yes | References, and the name of a deleted record |

- **A renamed action** keeps the string of its old name (§8.3), because stored events keep that name.
- **History is kept for as long as the company exists.** No job deletes it.

**Size.** A company with 60,000 documents a year, each with 3 events and 6 changes, adds 90.0 MB a year, indexes
included:

| Table | Rows a year | Bytes per row | MB |
|---|---|---|---|
| `core.RecordEvents` | 180,000 | 150 | 27.0 |
| `core.RecordChanges` | 360,000 | 175 | 63.0 |

### 7.2 Source

`Source` says how a change came in. The panel turns it into a mark such as "by assistant" (§8.3).

A save keeps the name of its `SaveOptions.Source`: `Web`, `PublicApi`, `Agent`, `Import` or `System`. For
any other event, the first line that fits holds:

| `Source` | Any other event |
|---|---|
| `System` | by the system user or in a background job. `ById` names the job's user |
| `PublicApi` | by a service user (`IsServiceAccount`) |
| `Agent` | that came through MCP (`RequestContext.Client = "mcp"`) |
| `Web` | any other |

### 7.3 One transaction, no extra round trip

The statements that write the data also give out the old and the new values. At the end of the same batch
`HistoryWriter` turns these into events and changes:

```mermaid
flowchart TD
    W["1. Writes of the batch:<br/>saves, effects, last statements"] -->|"old and new values"| K["capture tables"]
    W --> H["2. History statement"]
    K --> H
    H -->|"inserts"| T["core.RecordEvents,<br/>core.RecordChanges"]
    H --> G["3. Last directory copy,<br/>access guards"]
    G --> M["4. Commit"]
```

**Capture.** For each tracked table, the `Save`, `Update` and `Delete` of the batch (spec 0012 §8, §9) fill a
capture table from their own `OUTPUT` clause. It holds the row's id, its parent's id, and the old and new value of its
label and of each tracked column. A table without a tracked property has no capture.

**Raw SQL.** The platform adds no such clause to raw SQL, so the code names the records to capture:

- `batch.Track<T>(ids, action)` reads the tracked columns of these records before and after the batch's raw
  statements (spec 0037 §T.1).
- A batch whose raw SQL writes a tracked table without `Track` throws.
- The optional `action` names the event of a batch that runs no save, action or delete, such as `lock`. Such a
  batch throws without it.

**The history statement.** `HistoryWriter` adds one contribution per batch. It stands after `SaveOptions.OnPersist`
and the last statements (spec 0037 §C.3), and before the last directory copy and the access guards (spec 0015 §6.7).
So it sees every group, effect, last statement and note.

1. It turns the captures into changes. Values are compared as a save compares them (spec 0012 §8.2), so an unchanged
   value is not a change.
2. It reads the texts of the references: one join per referenced table.
3. It inserts the events in one statement and the changes in another. Each takes its ids from the table's sequence
   itself, never from a server's block (spec 0012 §7.3).

**Order**

- **Events** are ordered by `Id`. The ids are taken while the batch holds the record's row. So they follow the order
  of the commits, also with two servers or two equal stamps.
- **Changes** begin with the root's fields as declared, and go on with the collections as declared. The rows of a
  collection come by ordinal where they have one, else by id. Each row change stands before its fields. The
  changes of notes come last, in the order noted.

**Targets.** The history adds no round trip, and at most this much time on the server:

| Work | Added time |
|---|---|
| a document of 50 lines with 5 changed fields | ≤ 2 ms |
| a bulk action on 100 documents | ≤ 5 ms |
| a list with 10,000 changes | ≤ 200 ms |

## 8. Reading the history

Pages, programs and assistants read the history of a record through one route. Whoever may read the record may read
its history.

### 8.1 The route

`HistoryCompanion<TEntity>` joins every tracked stack (spec 0015 §11.3) and brings the operation `history`. A module
does nothing.

```csharp
[ApiAction("history", Action = "Read", Mutation = false, Idempotent = true,
    Description = "Who changed this record, when, and each tracked field before and after.")]
public Task<RecordHistoryPage> HistoryAsync(RecordHistoryRequest request);

public sealed record RecordHistoryRequest(long Id)
{
    public long? Before { get; init; }                           // events older than this event
    public int Take { get; init; } = 20;                         // 1 to 100
    public long? Event { get; init; }                            // the further changes of one event…
    public long? After { get; init; }                            // …after this change, 500 at a time
}
public sealed record RecordHistoryPage(IReadOnlyList<RecordHistoryEvent> Events,
    long? Before);                                               // null on the last page
public sealed record RecordHistoryEvent(long Id, string Action, DateTimeOffset At, RecordPerson By, string Source,
    string? Reason, RecordFile? File, IReadOnlyList<RecordHistoryChange> Changes,
    IReadOnlyList<RecordHistoryRow> Rows, int MoreChanges, long? After);          // After: set when MoreChanges > 0
public sealed record RecordHistoryRow(string Collection, long Id, RecordRowChange Kind, JsonElement? Label,
    IReadOnlyList<RecordHistoryChange> Changes, IReadOnlyList<RecordHistoryRow> Rows);
public sealed record RecordHistoryChange(string Property, JsonElement? Old, JsonElement? New,
    string? OldText, string? NewText);
public sealed record RecordPerson(int Id, string Name, Gender? Gender);           // null: not known, or no person
public sealed record RecordFile(int Id, string Name);
public enum RecordRowChange { Added, Changed, Removed }
public sealed record RecordLastEvent(long EventId, DateTimeOffset At, RecordPerson By);   // the answer of LastAsync
```

- **Events** come newest first, by `Id` (§7.3), each with its first 100 changes.
- **Further changes.** `Event` with `After` returns that one event with its next changes. A row that continues
  repeats its collection, id, kind and label.
- **The label of a row** is its present ordinal while the row stands in the record. For a row that is gone, and for
  every other label, it is what the event kept (§6.3).
- **The system user** (id 1, spec 0014 §3.8) is named "Tellma": in `By`, in the panel and in the strip of §9. It has no
  gender, and neither has a service user.
- **The client** has the same shapes: `TmRecordHistoryPage`, and so on.
- **An assistant** calls it through `tellma_action` (spec 0016 §11.5).
- **Code** calls `IRecordHistory.ReadAsync` (§6.4), which applies the same rights (§8.2). It returns null where the
  route answers 404.
- **Cost.** One round trip reads the record's right, the events, their changes, the present ordinals and the users.
  Target: 50 ms on the server at 10 million events.

**The last event of an action.** Some code needs to know only who did one thing last, and when. The page of an open
document says who opened it (spec 0041 §5.3), and a job reminds that person (spec 0041 §5.7). `LastAsync` answers this
for many records at once:

- **Example —** Farah opened SV-0817 on 3 July and closed it. Omar opened it on 9 July. For the action `open`, the
  answer names Omar and 9 July.
- **A record without such an event** is not in the answer.
- **It applies no right,** like the reader of §4. Code that answers a user tests the right to the record itself.
- **Cost.** One statement. The index of §7.1 holds the action, so the search goes back from the newest event of each
  record and stops at the first that fits.
- **No round trip more on a page.** Code of Core puts this statement into a batch that it sends anyway, as for the page
  of a document.

### 8.2 Rights

The history has no rights of its own. It follows the record that it belongs to:

- **Who may read a record may read its history.**
- **The right is tested on the present record.** Whoever may read it today also sees its values
  from before. When an invoice moves from customer A to customer B, a reader limited to B sees that it
  was A's.
- **Fields and references.** All of them show, with the code and name of a referenced record, as on the
  record itself (spec 0015 §9.4).
- **No field is hidden.** The platform hides rows, not single fields, and pay and bank details are no
  exception. A value that fewer people may read belongs in a record with a right of its own.
- **People.** The name of who did it shows to every reader of the history, also without a right to users.
- **Hidden and missing records** give the same 404.
- **A deleted record** has its history for readers whose `Read` right carries no filter. Others get 404.
  - No stock page shows it, because the record has no page.
  - Programs, assistants and a panel with `resource` and `recordId` read it through the route.
- **The kept PDF** is served at `GET /{tenantId}/blobs/record-version/{id}` (spec 0017 §5.3).
  `ByRecord` allows it to whoever may read the history of the event's record.

### 8.3 The panel

`<tm-history-panel />` shows the history on the page of a record. It takes the record from the details page around
it, or from `resource` and `recordId`. It renders nothing in create mode, and for an entity that is not tracked.

The panel shows the invoice of §6.3, here with a file added in the same step. Two days later Sara cancels it:

```text
Sara Ahmed canceled it                                       5 Jul 2026, 09:02
   Reason: Sent to the wrong customer

Farah closed it                                              3 Jul 2026, 12:20
   Due date         31 Jul 2026      →  15 Aug 2026
   Line 3 · Net     1,000.00         →  1,200.00
   Line 4 removed   Item: IT-0014 · A4 paper · Net: 300.00
   File added: contract.pdf
   Previous version (PDF)

Farah opened it for changes                                  3 Jul 2026, 12:10
Farah closed it                                              2 Jul 2026, 09:15
Farah created it · by assistant                              1 Jul 2026, 16:40
```

**An entry** has one sentence that says who did what, a mark, and the date and time in full, in the display zone. The
mark says how the change came in:

| `Source` | Mark | Arabic |
|---|---|---|
| `Web` | none | |
| `Agent` | "by assistant" | «عبر مساعد» |
| `Import` | "by import" | «بالاستيراد من ملف» |
| `PublicApi` | "from another program" | «من برنامج آخر» |
| `System` | "in the background" | «في الخلفية» |

An event of the system user has no mark: "Tellma created it".

**The sentence** is the string `History_<action>`, with the person inside it. In Arabic the verb follows the person, and
the pronoun follows the noun of the record. So the string gets three arguments: `actor`, `actorGender` and
`recordGender` (spec 0037 Part W). This is `History_create`:

```text
en   {actor} created it
ar   {actorGender, select,
       male   {{actor} {recordGender, select, feminine {أنشأها} other {أنشأه}}}
       female {{actor} {recordGender, select, feminine {أنشأتها} other {أنشأته}}}
       other  {{recordGender, select, feminine {أُنشئت} other {أُنشئ}} بواسطة {actor}}}
```

| Who created it | An invoice (فاتورة, feminine) | A voucher (سند, masculine) |
|---|---|---|
| Omar, a man | عمر أنشأها | عمر أنشأه |
| Farah, a woman | فرح أنشأتها | فرح أنشأته |
| Omar, whose gender is not filled in | أُنشئت بواسطة عمر | أُنشئ بواسطة عمر |
| Tellma, the system user | أُنشئت بواسطة Tellma | أُنشئ بواسطة Tellma |

- **An assistant, an import or a job** works for a person. The sentence names that person and follows their gender, and
  the mark comes after it: «فرح أنشأتها · عبر مساعد».
- **Without the string** the entry shows the name and the action's label: "Farah: Approve". A name given to `Track`
  (§7.3) has no label, so its module brings the string.
- **A later closing** reads as the first does: "Farah opened it for changes" stands between the two.

**Who brings the sentences.** Spec 0041 §5.2 brings those of documents, such as "Farah closed it", and each module those
of its own actions. This design brings five. The Arabic words stand here for a masculine record:

| String | English | Man | Woman | No gender |
|---|---|---|---|---|
| `History_create` | {actor} created it | أنشأه | أنشأته | أُنشئ بواسطة |
| `History_save` | {actor} changed it | عدّله | عدّلته | عُدّل بواسطة |
| `History_delete` | {actor} deleted it | حذفه | حذفته | حُذف بواسطة |
| `History_activate` | {actor} activated it | فعّله | فعّلته | فُعّل بواسطة |
| `History_deactivate` | {actor} deactivated it | ألغى تفعيله | ألغت تفعيله | أُلغي تفعيله بواسطة |

**The changes of an entry**

- **A field** shows its label, then before and after, formatted as on the page. An empty side reads
  "(empty)". A field that the class does not have any more shows its name, split into words.
- **A row** shows its label: "Line 3", "Rate from 1 Jul 2026", or the collection's label and the
  row's name.
- **Several kinds of line.** Where a document has more than one, the label of the line's entity stands before the
  ordinal: "Work line 3", «بند الأعمال 3». A row below a line has its own too, such as "Split 2".
- **Many changes.** An event with more than 10 changes shows the first 10 and "Show all {n}".
- **Fields that are not tracked** are never mentioned, not even as "hidden". A save that changes only such
  fields has no entry (§6.2).
- **"Previous version (PDF)"** opens the kept file in a new browser tab.

**Loading, states and layout**

- **Loading.** The panel reads when it first comes into view, behind three skeleton entries, and again
  after a save, an action or a refresh. "Show earlier events" stands under the last entry while there are more.
- **Empty.** A record older than its tracking reads "No changes since history began".
- **Error.** "The history could not be loaded" with Try again. The rest of the page works.
- **In a panel narrower than 576 px,** such as an aside, before and after stand under the label, on two lines.
- **Accessibility.** The panel is an ordered list. Each entry is an `article` named by its sentence and its time.
  Screen readers hear "from … to …". Names, codes and texts sit in `<bdi>`, also a name inside a sentence.

## 9. What a setting was at a moment

Settings that a posting reads are temporal tables: the database keeps each earlier version of a row (spec 0012 §4.2).
A posting keeps its own time, so the settings it read can be shown again. This answers why a posting of February went
to another GL account than one of March.

**Example —** The purpose `trade.payable` pointed to GL account 2110 from 5 January 2026 at 11:30, and to
2115 from 1 March at 10:05. A posting of 20 February at 15:00 went to 2110. `purposes/as-of` with that
moment returns 2110, `since` 5 January at 11:30 and `until` 1 March at 10:05.

**Which classes.** `[ShowAsOf]` on a `[Temporal]` root, whose stack serves `Details`, opts the class in.

- Any other class has no `as-of`, no reader and no menu item.
- No class of Core has the attribute. So no route, report or assistant reaches earlier comments, users, roles,
  reports or dashboards.

```csharp
public interface ITemporalReader<TEntity> where TEntity : class  // scoped; refuses a class without [ShowAsOf]
{
    Task<TemporalRecord<TEntity>?> AsOfAsync(long id, DateTimeOffset at);
}
public sealed record TemporalRecord<TEntity>(
    TEntity Record, DateTimeOffset Since, DateTimeOffset? Until, bool IsFirst, RelatedEntities Related);
```

| Member | Value |
|---|---|
| `Since` | the version's `ModifiedAt` |
| `Until` | the `ModifiedAt` of the next version, or the moment of the deletion; empty for the present version |
| `IsFirst` | true when no version came before |

**Which version.** The one with the latest `ModifiedAt` at or before `at`. A change of a child stamps the root too, so
a version of the root is a version of the whole record.

**What the reader answers.** `ITemporalReader` has no route and applies no right of the caller, like the reader of §4.
It refuses a moment without a version itself, with `History.NoVersion` (below). Null means that no record ever had
this id.

**Why `ModifiedAt`.** It is stamped after the locks are taken, like the time of a posting (spec 0047). The period
columns of the temporal table hold the start of the transaction, which may lie before a posting it waited for. In the
picture they would say 12:14:00.0, before a posting that read the old rule:

```mermaid
sequenceDiagram
    participant C as Change of a setting
    participant D as Database
    participant P as Posting
    P->>D: takes the lock
    C->>D: begins 12:14:00.0, then waits
    P->>D: reads the old rule,<br/>is stamped 12:14:03.0
    P->>D: commits, frees the lock
    C->>D: writes the new rule,<br/>ModifiedAt 12:14:03.2
    C->>D: commits
    Note over C,P: As of 12:14:03.0 the old rule shows
    Note over C,P: As of 12:14:03.2 the new rule shows
```

**The operation.** `AsOfCompanion<TEntity>` joins the stacks of these classes only. It adds the operation
`as-of { id, at }`, declared as `history` is (§8.1), with the rights of §8.2.

- **The right is tested before the moment.** An unknown id and a record that the user may not read give the same 404,
  whatever the moment.
- **A deleted record** is shown as of each moment at which it existed, to readers whose `Read` right carries no filter.
  Others get 404.
- **One round trip** finds the version, reads root and children with `FOR SYSTEM_TIME AS OF` its start,
  and reads `Related` as a details read does.
- **Speed.** `[ShowAsOf]` gives each history table an index that leads with the record's id. Target: 100 ms with
  100,000 history rows.
- **Related records are those of today**, with their present names. One deleted since is absent, and the
  page writes "Deleted record".
- **A moment in the future** gives the present version. One at which the record did not exist is refused:

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `History.NoVersion` | 422 | Before the first version, or after the record was deleted | `first`, `deleted` (empty = not deleted) |

The text is "This record was first saved on {first}. Choose a later moment." or "This record was deleted on
{deleted}. Choose an earlier moment."

**The window.** "Show as of…" in the Actions menu asks for the moment with a `tm-date-time-field` (spec 0023
§6.4), which names the display zone beside the time.

- It offers the days from the record's creation to today. A typed minute counts to its end, so 15:00 includes a
  change of 15:00:30.
- "Show" reads the version, then opens `/{t}/{segment}/{id}/as-of?at=…`. A refusal stands at the field, and the
  window stays open.

**The page** is the record's own layout over `tmAsOfSource` (spec 0031 §3.1), read-only. What speaks of today is
left out: extras, the aside, the pager, and every action but those of this table:

| Where | What | Leads to |
|---|---|---|
| Badge beside the title | "Earlier version", or "Present version" when `Until` is empty | |
| Strip on top | the moment, and who made this version (text below) | |
| In the strip | "Back to today" | the record's ordinary page |
| Toolbar | "Previous version" | 1 ms before `Since`; off with "This is the first version." |
| Toolbar | "Next version" | `Until`; off with "This is the present version." |
| Toolbar | "Another day…" | the window, with the moment shown |

The strip reads: "As it was on 20 Feb 2026, 15:00. Sara Ahmed changed it last, on 5 Jan 2026, 11:30. Names of other
records are those of today." In Arabic its second sentence follows the person and the record, as in §8.3.

An address whose moment has no version shows the text of the refusal in place of the record, with "Another day…"
and, unless the record was deleted, "Back to today".

## 10. Options, telemetry, composition

This design adds no options. The two limits of the cache (§4) are options of spec 0013 §3.1. The limits of §6.3 and
§8.1 are constants.

**Telemetry**, on the meter `Tellma.Core`:

| Name | Kind | Tags |
|---|---|---|
| `tellma.history.events` | counter | `source` |
| `tellma.history.changes` | histogram, per event | |
| `tellma.dated.unresolved` | counter | `outcome` (`none` or `several`), `entity` |

- The cache kind `dated` is metered as every kind is.
- `several` raises an alert, since no save can write such rows.
- Values, names and reasons never appear in a log.

**Composition.** `CoreFeature` registers the readers, `IRecordHistory`, the two companions,
`DatedRowsValidator<>` and the blob kind `record-version` (PDF only, at most 20 MiB, no thumbnail).
It adds the strings of the codes in §3.4, §4 and §9, and the sentences and marks of §8.3.

| Startup check | Fails when |
|---|---|
| `core.dated` | a name in `Key` is no column of the class |
| `core.dated` | a dated class is in no child collection |
| `core.dated` | `IEndDated` is on a class that is not dated |
| `core.history` | a tracked path does not exist, or §6.1 excludes it |
| `core.history` | a tracked class has no stack |
| `core.history` | a document type has no tracked field (§6.1) |
| `core.history` | `[ShowAsOf]` is on a class without `[Temporal]` or `Details` |

## 11. Testing

**Unit** (`test/core/Tellma.Core.Tests/Dated/`, `History/`)

- When a row holds: the day before, the first, the last and the day after, for both kinds of class, with
  an empty `From` and an empty `To`.
- Overlap: touching ranges pass, and so do equal dates under two keys. One shared day is refused. Each text of
  §3.4, also for a row without a first day or an end.
- The example of §3.4: 50.00, 100.00, and `None` on 31 Dec 2025.
- With `OwnRule`, two rows with one `From` pass, an end before the start is refused, and `Match` throws.
- Every startup failure of §10.

**Integration** (`test/core/Tellma.Core.IntegrationTests/Dated/`, `History/`)

Dated rows:

- Two sessions add overlapping rows to one parent: the second gets the conflict. Two rows with one `From`
  give exactly one error.
- A rate changes between `InForceOn` and the commit: with one attempt nothing is written and the answer
  is `Core.FiguresMoved`; with two, the second uses the new rate.
- A class of 10,001 rows: `InForceOn(date)` warns, and with `parentIds` it seeks.
- `Dated.NoneInForce` for a parent that the user may not read does not name that parent.

Writing the history:

- The example of §6.3 gives those six changes, in that order. The same save again writes no event.
- Two lines change places: no event. A line is inserted above line 3, and line 3 gets another amount: the event has the
  id of that line, keeps the ordinals 3 and 4, and lists the inserted line as added.
- Discard of an open invoice lists each field changed back. An action that only reads writes no event.
- Raw SQL on a tracked table gives the changes with `Track`, and throws without it. Outside a save, an action
  and a delete, its event has the name given to `Track`, and without a name it throws.
- With `Track`, a field that a last statement writes is among the changes of its event.
- An enlisted save writes the event `save` of its own record under a save, an action, an `[ApiAction]` method, a job
  and a provisioning step.
- An overwrite over another user's change shows that user's value as the old one.
- Two servers save one record in turn, 100 times: the events come back in the order of the commits.
- A kept PDF is confirmed with the event of a save and with that of an action, refused when it cannot be, and gone when
  a later effect fails.
- Two notes join one event. A replayed action keeps its note once.
- An `OUTPUT` of every column type equals the JSON of the web API: texts after parsing, the others byte
  for byte. The texts have `/`, `<`, a quote, a control character, and a surrogate pair at the cut.
- Every operation takes the same round trips with and without tracking.
- `Source` for each line of §7.2, and for a service user over MCP. `By` names the system user "Tellma", without a
  gender.

Reading it:

- A renamed supplier keeps the earlier name in the earlier event. An event of a renamed action shows the old string.
- An earlier event of a line that has moved gives its present ordinal. For a line that was deleted it gives the one that
  the event kept.
- `LastAsync` for `open`: a document opened, closed and opened again gives the second event, and one that was never
  opened is absent. 100 documents take one statement, by index seeks.
- An event of 1,200 changes in three levels and 100 noted files, read page by page. The files come last.
- A filtered reader gets 404 for history, kept PDF and `as-of` outside the filter, and for a deleted
  record. A reader without a filter reads the history of the deleted one, and its `as-of` at a moment at which it
  existed.

Earlier versions:

- `as-of`: a change begins at 12:14:00.0 and waits. A posting is stamped 12:14:03.0, then the change
  12:14:03.2. As of 12:14:03.0 the old rule shows, and as of 12:14:03.2 the new one.
- A child-only change gives a version. `IsFirst` holds for the first version only. A related record deleted
  since is absent.
- A moment before the first version is refused with `first`, and one after the deletion with `deleted`, by the
  operation and by `AsOfAsync`. For an id that never existed the operation answers 404, and `AsOfAsync` null.
- `core.Comment`, `core.User`, `core.Report` and `core.Dashboard` have no `as-of`. MCP answers `history`
  and `as-of`.

**Performance** (nightly): each target of §4, §7.3, §8.1 and §9 holds at its volume, by index seeks.

**Client** (unit, and Playwright in `en` and `ar`)

- A `To` of 2026-07-01 shows 30 Jun 2026 in grid, editor, error, report cell and Excel sheet. Typing 30
  Jun sends 2026-07-01. The filter of §3.3 finds the row.
- "Change from…" gives two touching rows, and refuses the row's first day and a day after its end, each with its
  text. In a list with several keys and no row selected it is off.
- On 24 Dec 2026 "Change from…" proposes 1 Jan 2027, and no day for a row that starts then or ends before.
- The marks change at midnight in the company's zone. Two rows with one first day have no To and no mark. A
  locked row cannot be edited, and shows why.
- At 375 px a row of a dated list is added, edited, its last day included, changed from a day and removed on its card.
- "Show as of…": a day before the creation is not offered. An earlier hour of that day is refused at the field.
- "Previous version" is off on the first version and "Next version" on the present one, which has its own badge.
  "Back to today" opens the record. On the page of a version a dated list has no marks.
- An address with a moment too early shows the text, "Another day…" and "Back to today".
- A job that ran for Farah names her and reads "in the background". An event of the system user reads "Tellma changed
  it" and has no mark.
- The sentences in `ar`: a man, a woman and a person without a gender, each on a feminine and on a masculine record. An
  assistant's event follows the gender of its user.
- The panel: every state of §8.3, paging with stable positions, axe, and layouts in 800 px and in 272 px.

## 12. Definition of done

- §3 to §10 are implemented and pinned by §11, on Windows and Linux.
- READMEs name the two namespaces. The two entry points stay within §1's budgets, with API goldens.
- The reference distribution has the discount plan of §2, and tracks fields of `acme.SalesInvoice` and of its
  lines (spec 0037 §T.7).
  - The key by item family joins the plan with spec 0045.
  - The sales invoice of §2, its tracked fields and its check join with spec 0055.
- ARCHITECTURE.md names `DatedChildEntity` among the bases, and dated rows and history among the facilities of Core.

## Decisions record

1. **`To` is stored as the first day after, and shown as the last day covered.** Ranges that touch
   need no arithmetic, and people read "to 30 June" as they write it (§3.3).
2. **None and several are both refusals.** Taking the nearest row, or the newest of two, would post
   a wrong figure in silence (§4).
3. **History values come from the write statements.** What the browser or a hook saw can be stale (§7.3).
4. **Earlier versions are shown only where a class asks for it.** Many temporal tables hold texts that a
   user has withdrawn (§9).
5. **An event is one sentence with the person inside it.** In Arabic the verb follows the person and the pronoun follows
   the record, which a name beside a fixed word cannot do (§8.3).

## Review flags

1. **History has no expiry.** It keeps names and reasons that people typed, also for deleted
   records. Erasing personal data needs an operator's tool.
2. **A save that changes only untracked fields leaves no trace in the history.** Each distribution's list
   of tracked fields deserves a careful look.
3. **A reader limited to some records sees their whole past** (§8.2), also from when they belonged to
   someone else. A company that must hide it needs a right of its own for history.
