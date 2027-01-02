# Spec: GL: Ledger

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

Every amount a company reports comes from its ledger, so the ledger must be exact, complete and impossible to alter.
Three things meet when a document is closed:

- **The document** (spec 0041) holds what happened, such as a sale to a customer.
- **Its posting rule** (spec 0049) works out the transactions that the books need for it.
- **The ledger,** this spec, checks these transactions, compares them with what already stands for the
  document, and writes the difference.

A posted row is never changed or deleted. A correction adds one transaction that takes the old one back, and
another that takes its place. So the books show the right figures, and keep what they showed before.

## Goals / Non-goals

**Goals**

- One set of tables (§3), one view on them for people (§4), one writer (§6), one reader for server code (§11) and one
  right to entries (§12).
- Checks that hold for every document type, whatever its posting rule (§7).
- Posted rows that are never changed or deleted: the database protects them (§10), and a reversal takes back a
  transaction (§8).
- Room for the transactions of an earlier system, which users may correct (§9).
- Postings and reads that keep to the time budget of §13.

**Non-goals (explicitly out of scope)**

- **Which document posts what; closing, opening and canceling, also of many documents; the tab Entries** — spec 0049.
- **Shapes, zero entries, rounding, exchange, the balance of each currency, when a tax fact is needed and what fills
  it** — spec 0048.
- **Report pages** — spec 0051.
- **Limits on wallets and invoices** — spec 0052.

## 1. Placement and vocabulary

Entities and contracts are in `src/module/gl/Tellma.Module.Gl.Abstractions`; implementations are
internal to `src/module/gl/Tellma.Module.Gl`. Both use the namespace `Tellma.Module.Gl.Ledger`.

In the C# blocks, names and shapes are normative. Documentation comments and cancellation tokens are left out.

**What the ledger holds**

- *Transaction* — a set of entries that balances, with one posting date.
- *Part* — one transaction of a document that may need several. Its *part key* is a stable name inside the
  document, such as `main` or `wallet`.
- *Detail* — what an entry names beside its GL account, such as a customer, a center or an item (spec 0046 §5).
- *Signed value* — `+BookValue` on a debit, `−BookValue` on a credit. A balance is a sum of them.
- *Draft entry* — an entry that closing a document would add. All of them together are the *pending changes*. For a
  document that is open for changes they are the reversals and the new entries.

**Two dates**

- *Posting date* — the day the transaction enters the books.
- *Event date* — the day it happened. This is the document's date, unless the part has a cause of another day, such as
  the sale that a credit memo reduces.

**Two documents**

- *Booked for* — the document that a transaction belongs to. It is never empty.
- *Booked by* — another document that booked the transaction. It is empty when a document books its own entries, as
  nearly always. It is filled when one document corrects the entries of another (§8.3).
- *Source document* — the document that booked the transaction in either case: "Booked by", or "Booked for" where that
  is empty. Only code on the server uses this term.

**While posting**

- *Poster* — `LedgerPoster`, the one way into the ledger (§6).
- *Session* — the poster's work for one Save, Close or Cancel.
- *Target* — the transactions that must stand for a document after the posting. The caller of the poster gives them
  (§6.1). They are what the posting rule worked out, or what a user typed on a loaded document (§9). At Cancel there
  are none, unless an extension adds one (spec 0049 §5.5).
- *Standing* — posted, not a reversal, and not reversed.
- *Round* — one round trip to the database that answers what several callers asked for (spec 0015 §7.2).

**Terms of other specs:** period, auditor's period and functional currency (spec 0043); card (spec 0044); center, top
center, item and unit (spec 0045); GL account, movement type, function and tax code (spec 0046); shape and role (spec
0048); closed document, document open for changes (spec 0041 §5.1); closing again, Discard changes (spec 0049 §5).

In the examples the books are kept in AED, and a figure without a currency is in AED. Dr is a debit and Cr a credit, and
a figure in parentheses is negative: (500) is −500.

## 2. What a distribution writes

A distribution never writes to the tables of §3 itself. It uses the ledger in five ways:

| Need | What the distribution writes |
|---|---|
| Post entries from a document | A posting rule that returns `TransactionDraft`s, with entries such as `EntryDraft.Credit(sales, aed, 1000m, "revenue") with { CenterId = salesCenter, Line = line }` (§6.1, spec 0049) |
| Read a balance in a rule or a check | `new BalanceQuery { Scopes = [new(CardId: customer)], By = BalanceDetails.InvoiceCard, OnlyNonZero = true }` (§6.5, §11) |
| Read entries with SQL of its own, in a report or a check | A `SELECT` over the view `gl.LedgerLines` with `IsDraft = 0` (§4) |
| Let a role see some entries | A `Read` grant on `gl.LedgerLine` with a filter (§12); no code |
| Keep an extra fact about an entry | A column of its own on entries (§4.3) |

## 3. Tables

Five tables hold the ledger. What is posted stands in `gl.Transactions`, `gl.Entries` and `gl.TaxFacts`. They are
`[InsertOnly]` (spec 0037 Part A), so rows are added and never changed. What closing an unfinished document would add
stands in two ordinary tables, `gl.DraftTransactions` and `gl.DraftEntries`.

All five have the base `Entity<long>` and are internal to the GL module: no stack, no right of their own, no public
query. Posting, and the checks whether a record is used, read them and see everything. People, and the SQL of others,
read the view of §4. This is how they relate:

```mermaid
flowchart TD
    D["Document"] -->|"Close, Cancel"| T["Transactions"]
    D -->|"Save"| S["Draft transactions"]
    T -->|"reverses, or<br/>replaces"| T
    T -->|"1 to many"| E["Entries"]
    S -->|"1 to many"| R["Draft entries"]
    E -->|"0 or 1 each"| F["Tax facts"]
    E --> V["View gl.LedgerLines (§4)"]
    R --> V
```

### 3.1 `gl.Transaction` → `gl.Transactions`

One row says where a transaction comes from, when it counts, and which other one it takes back or replaces.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Book`, `Plane` | `tinyint` | no | always 1, which stands for the company's one book and for actual figures; never shown |
| `Type` | `varchar(64)` | no | value set `gl.TransactionType`: name of the declared shape (spec 0048 §3.2) |
| `EventDate`, `PostingDate` | `date` | no | |
| `PeriodId` | `int` | no | `gl.Period`; stored, since the last day of a year lies in two periods: its month and the auditor's |
| `SourceKind` | `varchar(10)` | no | `Document`, `Correction` (spec 0049 §9), `Load` (§9) |
| `BookedForId` | `int` | no | `core.Document` that it belongs to, in any state, a canceled one included |
| `BookedById` | `int` | yes | `core.Document` that booked it, when that is another one. A `[Check]` refuses the document of `BookedForId` here |
| `SourceDocumentId` | `int` | no | `[Computed("coalesce(BookedById, BookedForId)"), Internal]`, stored (spec 0037 Part B): the source document (§1) |
| `PartKey` | `varchar(100)` | no | one standing transaction for each `SourceDocumentId`, `BookedForId` and part key |
| `EmployeeId` | `int` | yes | `gl.Card` of kind employee, when the part belongs to one employee |
| `ReversesId` | `bigint` | yes | the transaction this one takes back |
| `ReplacesId` | `bigint` | yes | the reversed transaction this one takes the place of |
| `Sequence` | `bigint` | no | order of posting; gaps allowed; not a document number |
| `PostedAt` | `datetimeoffset(3)` | no | `[StampedAtInsert]`: database clock, read after the wait for the lock |
| `PostedById` | `int` | no | `core.User`: who acted, or the system user (spec 0014) when Tellma posts by itself |
| `Release` | `varchar(32)` | no | the part of `DeploymentVersions.DistributionVersion` before its `+`, cut to 32 characters |

**Example —** an invoice of 28 March is closed on 1 April, because March is closed. The event date is 28 March and the
posting date 1 April.

### 3.2 The columns of an entry

An entry is one debit or one credit. `gl.Entries`, `gl.DraftEntries` and the view of §4 share these columns under the
same names.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Ordinal` | `int` | no | place in the transaction, from 1; a reversal keeps it |
| `GLAccountId` | `int` | no | `gl.GLAccount` |
| `Side` | `varchar(8)` | no | enum `EntrySide`: `Debit`, `Credit` |
| `CurrencyId` | `int` | no | `gl.Currency` |
| `Amount` | `decimal(19,4)` | no | in the currency; zero or negative is lawful on either side |
| `BookValue` | `decimal(19,4)` | no | in the functional currency; zero or negative is lawful |
| `SignedAmount`, `SignedValue` | `decimal(19,4)` | no | `Amount` and `BookValue` with the sign of §1; `[Computed]`, stored (spec 0037 Part B) |
| `RateApplied` | `decimal(24,12)` | yes | 1 in the functional currency; empty when no rate values the entry |
| `ExchangeRateId` | `int` | yes | `gl.ExchangeRate` used |
| `ValueQuantity`, `ValueUnitId` | `decimal(19,6)`, `int` | yes | the quantity that prices and costs read; both or neither |
| `ControlQuantity`, `ControlUnitId` | `decimal(19,6)`, `int` | yes | a second quantity, for checking only; both or neither |
| `CenterId` | `int` | no | `gl.Center` |
| `MovementTypeId` | `int` | yes | `gl.MovementType` |
| `CardId` | `int` | yes | customer, supplier, bank account, till or other party |
| `InvoiceCardId`, `PurchaseCardId`, `SalesCardId`, `EmployeeId` | `int` | yes | `gl.Card` of that kind |
| `ItemId` | `int` | yes | `gl.Item` |
| `ServiceFrom`, `ServiceTo` | `date` | yes | first and last day of the service; both or neither, in order |
| `DueDate` | `date` | yes | |
| `PaymentChannelId` | `int` | yes | `gl.PaymentChannel` |
| `ExchangeKind` | `varchar(16)` | yes | enum with `[MaxLength(16)]`: `Revaluation`, `DealersPart`, `RateMove`, `Realized` (spec 0048 §7.1) |
| `Role` | `varchar(32)` | no | value set `gl.EntryRole`: which line of the shape it is, such as `rounding` |
| `ExchangeGroup` | `tinyint` | yes | joins the entries of one currency exchange |
| `BookedForLineType`, `BookedForLineId` | `varchar(128)`, `int` | yes | the line of the document in `BookedForId`; both or neither |
| `BookedByLineType`, `BookedByLineId` | `varchar(128)`, `int` | yes | the line of the document in `BookedById`; both or neither |

- **No text of the user.** An entry holds none of the user's words: they stay on the document line.
- **An empty detail** shows as "(None)".

**The lines that an entry names.** A transaction names the document that it is booked for, and the one that booked it
when that is another one. Each of its entries also names the line in each of the two:

- **Type and number.** The type is the entity name of the line, such as `trade.PurchaseInvoiceLine`. The number is the
  `Id` of the line. It stays the same however the lines are edited or moved (spec 0041 §8.2). A page reads "Line 3" from
  the line itself.
- **Empty** where no single line applies, as on the payable of a whole invoice. The pair of `BookedBy` is also empty
  while `BookedById` is.
- **Both or neither.** A `[Check]` on each pair refuses one half alone (spec 0037 Part B).
- **No foreign key.** When a line is deleted, the entry keeps what it says.

**Example —** the receipt `PR-0008` comes late and corrects the invoice `PI-0031` (§8.3):

| Entry | Booked for | Its line | Booked by | Its line |
|---|---|---|---|---|
| Trade payables of the invoice | `PI-0031` | – | – | – |
| Cost of the goods | `PR-0008` | `trade.PurchaseReceiptLine` 5120 | – | – |
| Supplier advance, taken back | `PI-0031` | `trade.PurchaseInvoiceLine` 7044 | `PR-0008` | `trade.PurchaseReceiptLine` 5120 |

**Amounts and signs** in a company that keeps its books in AED:

| Entry | `Side` | `Amount` | `RateApplied` | `BookValue` | `SignedValue` |
|---|---|---:|---:|---:|---:|
| Sales of AED 1,000 | `Credit` | 1,000 | 1 | 1,000 | (1,000) |
| The same, taken back (§8) | `Credit` | (1,000) | 1 | (1,000) | 1,000 |
| A purchase of USD 1,000 | `Debit` | 1,000 | 3.6725 | 3,672.50 | 3,672.50 |

### 3.3 `gl.Entry`, `gl.TaxFact`, `gl.DraftTransaction`, `gl.DraftEntry`

**`gl.Entry` → `gl.Entries`** has the columns of §3.2. It adds `TransactionId` (`bigint`), and copies of the
transaction's `PostingDate`, `PeriodId` and `EventDate` for the indexes. All four are required.

**`gl.TaxFact` → `gl.TaxFacts`** holds what a tax return needs to know of a tax entry: the code, the rate, the amount
taxed, the party and the paper. An entry has at most one such row. An entry that settles a return with the tax
authority, for example, has none.

- **Same id.** The row is the `[Sibling]` of its entry and has the entry's `Id` (spec 0037 §A.1).
- **No tax to pay.** A zero-rated or exempt supply has a tax entry with zero `Amount` and `BookValue`, which carries
  the fact.
- **What was taxed.** Item, quantity, unit and service dates of the document line stand here too. So a report on tax
  reads one table, whichever document made the entry.
- **When a row is needed,** and what fills it, is decided in spec 0048 §9.

| Column | Type | Null | Rules |
|---|---|---|---|
| `TaxCodeId` | `int` | no | `gl.TaxCode` |
| `Rate` | `decimal(9,6)` | no | 0.05 = 5% |
| `Base`, `BaseValue` | `decimal(19,4)` | no | amount taxed, in the entry's and the functional currency; read with the entry's `Side`, as `Amount` is |
| `PartyId` | `int` | yes | `gl.Party` |
| `PartyName` | `nvarchar(255)` | yes | as printed on the paper |
| `PartyTaxNumber`, `PaperNumber` | `nvarchar(50)` | yes | as printed on the paper |
| `PaperDate`, `ReceivedOn` | `date` | yes | date on the paper; day the paper was in hand |
| `SupplyDate` | `date` | no | |
| `ItemId` | `int` | yes | `gl.Item`; from the line |
| `Quantity`, `UnitId` | `decimal(19,6)`, `int` | yes | as on the line, not converted; both or neither; read with the entry's `Side`, as `Base` is |
| `ServiceFrom`, `ServiceTo` | `date` | yes | as on the line; both or neither, in order; the rule on service dates of §7 does not change them |

**The company's own paper,** such as a sales invoice, has the number of its document. A document that is closed with its
first Save has no number yet in memory, because the database gives it (spec 0041 §4.2). So a mark stands for the number:

- The posting rule sets `IsOwnPaper` in its `TaxFactDraft` (§6.1) and leaves `PaperNumber` empty.
- The poster fills `PaperNumber` in SQL, from `core.Documents.Code` of the source document.
- When §6.2 compares contents, the mark counts as equal to that number.

**`gl.DraftTransaction` → `gl.DraftTransactions`** holds the transactions that closing a document would add. The columns
have the meaning of §3.1:

| Column | Type | Null | Rules |
|---|---|---|---|
| `Type` | `varchar(64)` | no | |
| `BookedForId` | `int` | no | the document that it would be booked for |
| `BookedById` | `int` | yes | the document that would book it, when that is another one |
| `SourceDocumentId` | `int` | no | computed as in §3.1 |
| `PartKey` | `varchar(100)` | no | |
| `EventDate`, `PostingDate` | `date` | no | |
| `PeriodId` | `int` | yes | empty when no period covers the posting date |
| `EmployeeId` | `int` | yes | |
| `ReversesId`, `ReplacesId` | `bigint` | yes | `gl.Transaction`: the posted one that this one would take back, or take the place of |
| `WorkedOutAt` | `datetimeoffset(3)` | no | database clock of the Save |

On a document that is open for changes, a reversal and its replacement have the same documents and part key. So each has
a row of its own, and no unique key joins these columns.

**`gl.DraftEntry` → `gl.DraftEntries`** holds the entries of these transactions. It has the columns of §3.2, with
`GLAccountId`, `CenterId`, `BookValue` and `SignedValue` nullable because a draft may be unfinished, plus:

| Column | Type | Null | Rules |
|---|---|---|---|
| `TransactionId` | `bigint` | no | `gl.DraftTransaction`; it alone holds documents, dates and period |
| `IsOwnInvoice`, `IsOwnPurchase`, `IsOwnSale` | `bit` | no | closing opens the invoice, purchase or sales card that the entry will name |

**How drafts live**

- **Replaced whole** by each Save of the document, a transaction together with its entries, without the posting lock.
  Both tables are `[NoLockEscalation]` (spec 0037 §B.2), so a large Save never stops the others.
- **Deleted** when the document is closed or canceled. Discard changes, and Cancel of a document that was never closed,
  post nothing: they call `WriteDrafts` (§6.1) with a plan whose lists are empty.
- **Of a document that is open for changes,** the drafts are the reversals and replacements to come (§8.2).
- **No tax fact is stored.** The facts of a draft are worked out and checked at each Save. Their rows are written
  together with the posted entries.
- **When an unused exchange rate is deleted,** `ClearRates` (§6.1) empties `ExchangeRateId` here (spec 0043 §5.3).

**While a rate is missing,** an entry that needs it has its `Amount` but no value (spec 0048 §10). `BookValue`,
`SignedValue` and `RateApplied` stay empty, because a stored 0 would look like a real value. Every sum counts an empty
value as 0.

**Example —** an invoice of JPY 500,000 is saved, and JPY has no rate yet. Its payable has the `Amount` 500,000 and no
`BookValue`. Once a rate is entered, the entries are worked out again (spec 0049 §4.1) and get their values.

**A card that closing opens,** such as the invoice card of a new invoice, has no id yet while the document is a draft
(specs 0052 §7.2, 0053 §3). The draft entry has a mark instead, such as `IsOwnInvoice`:

- The mark counts as the filled detail in every check.
- An entry with a mark equals no standing one (§6.2).
- When the document is closed the card is open, and the entry has its id.

**Ids.** Draft entries take their ids from the sequence of `gl.Entries`, by `[IdsOf(typeof(Entry))]` on their class, and
draft transactions theirs from that of `gl.Transactions` (spec 0037 Part D).

- **An id names one row,** posted or draft.
- **A posted entry has an id of its own,** not that of the draft before it. Ids are taken inside the insert statement
  (spec 0012 §7.3) and never reused, so other modules may keep the id of a posted entry.

## 4. `gl.LedgerLine`, the one read shape

Reports, lists, exports and assistants read the ledger here and nowhere else. One row is one entry, posted or draft, and
the columns of its transaction stand beside its own.

`gl.LedgerLine` is a read-only record over the view `gl.LedgerLines`, whose SQL the GL module writes (spec 0037 Part D):

```csharp
[Table("LedgerLines", Schema = "gl")]
[Stack(Operations = StackOperations.Read, DefaultOrderBy = "PostingDate desc, Id desc")]
[ApiResource(Mcp = McpExposure.ReadOnly, Description = "Entries of the ledger. IsDraft = false: the books. "
    + "IsDraft = true: pending changes, which closing a document would add.")]
public class LedgerLine : Entity<long>;   // the columns of §4.1

contribution.View<LedgerLine>(LedgerLinesView.Sql);   // §4.2
```

- **`IsDraft` tells the two halves apart.** It is an ordinary column, and nothing hides drafts by itself. Whoever wants
  the books alone says `IsDraft = false`. Every coded report says which half it wants, and a report that a user designs
  starts with this filter (spec 0051 §3.4).
- **Unfinished drafts,** which lack their GL account or center, are not in the view. A coded report that shows pending
  changes says how many documents have such entries (spec 0051 §3.7). The tab Entries of the document shows them (spec
  0049 §7).
- **SQL of others reads this view,** as the module's surface for it. A distribution or another module that writes SQL of
  its own never names the tables of §3. The one exception is `gl.TaxFacts`: it holds the tax columns, and such SQL may
  join it on `TaxFactId`.
  - It says `IsDraft = 0` when it wants the books.
  - The view applies no right by itself. So a report adds the right of its reader (§12).
- **Label.** "Entries" in every notice, such as "This report covers only the entries you may see." (spec 0037 §M.1).
- **Assistants** use `tellma_query` and `tellma_aggregate` (spec 0016 §11.5). The description above tells them what a
  draft is.

### 4.1 Columns

"Its transaction" is the row of `gl.Transactions`, and for a draft that of `gl.DraftTransactions`.

| Column | Null | On a posted entry | On a draft entry |
|---|---|---|---|
| `Id`, `TransactionId` | no | its own | its own |
| `IsDraft` | no | 0 | 1 |
| `PostingDate`, `EventDate` | no | its own | of its transaction |
| `PeriodId` | yes | its own | of its transaction; empty when no period covers the date |
| `GLAccountId` | no | its own | its own |
| `CenterId` | no | its own, or that for older entries (see below) | the same |
| `MovementTypeId` | yes | its own, or that for older entries (see below) | the same |
| `BookValue`, `SignedValue` | yes | its own | its own; empty while a rate is missing (§3.3) |
| every other column of §3.2 | as in §3.2 | its own | its own |
| `IsOwnInvoice`, `IsOwnPurchase`, `IsOwnSale` | no | 0 | its own |
| `TaxFactId` | yes | the id of its tax fact, if it has one | empty |
| `Type`, `PartKey`, `BookedForId` | no | of its transaction | of its transaction |
| `BookedById`, `ReversesId`, `ReplacesId` | yes | of its transaction | of its transaction |
| `SourceDocumentId`, `[Internal]` | no | of its transaction | of its transaction |
| `TransactionEmployeeId` | yes | `EmployeeId` of its transaction | `EmployeeId` of its transaction |
| `SourceKind` | no | of its transaction | `Document` |
| `Sequence`, `PostedAt`, `PostedById`, `Release` | yes | of its transaction | empty |
| `IsCorrected` | no | 1 on a transaction that was reversed and on its reversal, when both lie in one period | 0 |
| `WorkedOutAt` | yes | empty | of its transaction |

- **No step to the transaction.** `TransactionId` is a plain value that keeps the entries of one transaction together. A
  filter reads `BookedFor.Type` or `PostedAt` on the line itself.
- **What a document booked** is found by `SourceDocumentId`, as in `l.[SourceDocumentId] = d.[Id]`. Only SQL and C# on
  the server see this column. People see `BookedForId` and `BookedById`.
- **Two employees.** `EmployeeId` is a detail of the entry, `TransactionEmployeeId` the employee to whom the whole
  transaction belongs.
- **`IsCorrected`** marks a transaction and its reversal, so that reports can fold the two into one line (spec 0051
  §3.5). When they lie in two periods, each period shows its own figures, so neither is marked.
- **The tax fact comes along.** `TaxFactId` is `[References(typeof(TaxFact))]`, and the `[RelatedSelect]` of `TaxFact`
  has all its columns (spec 0012 §2.5). So whoever may read an entry may read these with it, in a list, a statement or
  an export: `TaxFact.Base`, `TaxFact.PaperNumber`, `TaxFact.ItemId`, `TaxFact.Quantity`.

**Older entries of a moved GL account.** A GL account on the wrong statement line may be moved to the right one, also
after use (spec 0046 §4.3). Its older entries may then lack what the new place asks for. No entry is changed for this.
The GL account keeps one center and one movement type for them, in `CenterForOlderEntriesId` and
`MovementTypeForOlderEntriesId`. Where these are filled, the view gives them in place of

- **the center** of an entry that names the top center, because that one stands for no part of the company;
- **the movement type** of an entry that names none, or one under another top row than the kept one.

An entry that names what the new place asks for keeps it. Reversals and draft entries are read in the same way, so an
older entry and its reversal stand in one place. Posting and the tab Entries of a document read the tables of §3, and
show what was posted.

**Example —** 1480 "Licenses" stood among the assets, and AED 3,000.00 was posted on it in March. Farah moves it to the
operating expenses, with the center Head office and the movement type Administration for the older entries. The view
gives the AED 3,000.00 with both. The row in `gl.Entries` still names the top center and no movement type.

### 4.2 The SQL

The view joins each entry to its transaction, and puts the two halves under each other. A part of it:

```sql
SELECT e.[Id], ISNULL(CAST(0 AS bit), 0) AS [IsDraft], e.[PostingDate], e.[GLAccountId], e.[SignedValue],
       ISNULL(CASE WHEN c.[ParentId] IS NULL THEN a.[CenterForOlderEntriesId] END, e.[CenterId]) AS [CenterId],
       t.[BookedForId], t.[PostedAt], CAST(NULL AS datetimeoffset(3)) AS [WorkedOutAt], f.[Id] AS [TaxFactId]
FROM [gl].[Entries] AS e
JOIN [gl].[Transactions] AS t ON t.[Id] = e.[TransactionId]
LEFT JOIN [gl].[TaxFacts] AS f ON f.[Id] = e.[Id]
LEFT JOIN [gl].[GLAccounts] AS a ON a.[Id] = e.[GLAccountId]
LEFT JOIN [gl].[Centers] AS c ON c.[Id] = e.[CenterId]   -- only the top center has no parent
UNION ALL
SELECT d.[Id], ISNULL(CAST(1 AS bit), 1), s.[PostingDate], ISNULL(d.[GLAccountId], 0), d.[SignedValue],
       ISNULL(CASE WHEN c.[ParentId] IS NULL THEN a.[CenterForOlderEntriesId] END, ISNULL(d.[CenterId], 0)),
       s.[BookedForId], CAST(NULL AS datetimeoffset(3)), s.[WorkedOutAt], CAST(NULL AS bigint)
FROM [gl].[DraftEntries] AS d
JOIN [gl].[DraftTransactions] AS s ON s.[Id] = d.[TransactionId]
LEFT JOIN [gl].[GLAccounts] AS a ON a.[Id] = d.[GLAccountId]
LEFT JOIN [gl].[Centers] AS c ON c.[Id] = d.[CenterId]
WHERE d.[GLAccountId] IS NOT NULL AND d.[CenterId] IS NOT NULL
```

The movement type comes in the same way, in both halves. `m` is the movement type of the entry and `k` the kept one,
each from a `LEFT JOIN` of `gl.MovementTypes` on its `Id`:

```sql
CASE WHEN k.[Id] IS NULL OR m.[Node].IsDescendantOf(k.[Node].GetAncestor(k.[Node].GetLevel() - 1)) = 1
     THEN e.[MovementTypeId] ELSE k.[Id] END AS [MovementTypeId]   -- GetAncestor: the top row above k
```

- **Why `ISNULL`.** In a view SQL Server counts a cast literal as nullable, and also a nullable column behind
  `IS NOT NULL`. The migrator would then refuse the view, because the class requires these columns. `ISNULL(…)` makes
  them required.
- **What `ISNULL` costs.** No index can find a value behind it:
  - Among the drafts a filter on one GL account reads all entries, which are few. A filter on a card or an invoice card
    uses its index.
  - A filter on a center or a movement type is judged on the entries that the other conditions leave. So a report on
    one center also names its GL accounts and its days, and reads the index of these.
- **One half alone.** With the literal `IsDraft = 0`, SQL Server leaves the drafts out of the plan. From Queryex the
  value comes as a parameter. The plan then has both halves, and only one of them runs.
- **Tables that nobody asks for.** SQL Server reads the posted transaction, the tax fact, and the GL account, center and
  movement types of the entry only when a query asks for a column that needs them. So a trial balance of the books reads
  one index of `gl.Entries`. Three things make this possible, and a plan test guards them (§15):
  - SQL Server trusts the foreign key of `Entries.TransactionId`. So it is never created `WITH NOCHECK`.
  - Every `LEFT JOIN` finds at most one row, by a primary key.
  - `IsCorrected` is worked out with `EXISTS`, as below, and never with a join. SQL Server cannot leave out a join on
    `ReversesId`, because the unique index on that column has a filter.

```sql
ISNULL(CAST(CASE
    WHEN EXISTS (SELECT 1 FROM [gl].[Transactions] AS r WHERE r.[ReversesId] = t.[Id] AND r.[PeriodId] = t.[PeriodId])
      OR EXISTS (SELECT 1 FROM [gl].[Transactions] AS o WHERE o.[Id] = t.[ReversesId] AND o.[PeriodId] = t.[PeriodId])
    THEN 1 ELSE 0 END AS bit), 0) AS [IsCorrected]
```

### 4.3 Columns that a distribution adds

Acme wants a project number on each entry. It adds the column to three classes, and registers all three:

```csharp
public class AcmeEntry : Entry { [MaxLength(20)] public string? DistroProjectNumber { get; set; } }
// AcmeDraftEntry : DraftEntry and AcmeLedgerLine : LedgerLine have the same property
tellma.UseEntity<Entry, AcmeEntry>().UseEntity<DraftEntry, AcmeDraftEntry>().UseEntity<LedgerLine, AcmeLedgerLine>();
```

- **Its name** starts with `Distro`, like that of every member that a distribution adds to a class of the platform (spec
  0037 Part K).
- **The view** gets the column by its name, in both halves: `LedgerLinesView.Sql` reads the added columns from its
  `ViewContext` (spec 0037 Part D).
- **Startup refuses** a column that one of the three classes lacks, or that has another type there. It also refuses a
  required one, because the entries posted before have no value.
- **A posting rule fills it** with `e.Added["DistroProjectNumber"] = line.DistroProjectNumber` (§6.1). A reversal copies
  the value, and §6.2 compares it.
- **People see it** among the details on the tab Entries of a document (spec 0049 §7), and in the reports to which the
  distribution adds it (spec 0051 §3.1).
- **Adding and removing.** A new column may come with any release. It leaves the view only when no version that still
  has to run on these tables reads it, because the servers of the version before read the new view during a deployment
  (spec 0038 §7.2).

## 5. Indexes and sizes

No balance is stored: each read adds up entries. A posting does not slow down as the ledger grows, because each read of
a posting rule finds its rows through one of the indexes below. The rows themselves are stored by `Id`, so inserts go to
the end.

The columns Include and Filter of the table are `Include` and `Where` of spec 0037 Part B.

| Index | Include | Filter | Serves |
|---|---|---|---|
| `UX_Transactions (Sequence)` | posting date, event date | – | last sequence; what was posted since; late entries |
| `UX_Transactions (ReversesId)` | `PeriodId` | not null | a transaction is reversed once |
| `IX_Transactions (SourceDocumentId)` | – | – | what a document booked |
| `IX_Transactions (BookedForId)` | – | – | what is booked for a document |
| `IX_Transactions (PostedAt)` | – | – | what was posted since a moment, such as when a tax return was read |
| `IX_Entries (TransactionId, Ordinal)` | – | – | the entries of a transaction |
| `IX_Entries (GLAccountId, PostingDate)` | period, currency, side, book value, signed columns, center, movement type, card | – | trial balance, statements |
| `IX_Entries (CardId, PostingDate)` | GL account, currency, side, invoice, purchase and sales card, signed columns | not null | balance, debits and credits of a card |
| `IX_Entries (CardId, GLAccountId, PostingDate)` | currency, purchase and sales card, signed columns | not null | the balance of a card on one GL account, such as a wallet |
| `IX_Entries (InvoiceCardId, PostingDate)` | GL account, card, currency, role, signed columns | not null | open balance of an invoice; ageing |
| `IX_Entries (PurchaseCardId, PostingDate)`, the same on `SalesCardId` | transaction, event date, side, signed columns, both quantities, every other detail in `BalanceDetails` (§11) | not null | delivered against invoiced |
| `IX_Entries (EmployeeId, PostingDate)` | GL account, currency, side, due date, payment channel, signed columns | not null | balance, debits and credits of an employee |
| `IX_Entries (PostingDate)` | – | – | the journal |
| `IX_Entries (ExchangeKind, PostingDate)` | GL account, card, side, signed columns | not null | exchange differences |
| `IX_Entries (CenterId)`, `(CurrencyId)` | – | – | whether a row is used; deletes |
| `IX_Entries (ItemId, ControlUnitId)`, `(ValueUnitId)`, `(ControlUnitId)`, `(PaymentChannelId)`, `(MovementTypeId)`, `(ExchangeRateId)` | – | first column not null | whether a row is used; deletes |
| `IX_Transactions (EmployeeId)`, `IX_TaxFacts (PartyId)` | – | not null | whether a row is used; deletes |
| `IX_TaxFacts (TaxCodeId)` | – | – | whether a row is used; deletes |
| `IX_TaxFacts (ItemId)`, `(UnitId)` | – | not null | whether a row is used; deletes |
| `IX_TaxFacts (PartyTaxNumber)` | paper number, paper date | not null, and no party | a paper seen before (spec 0054 §8.3) |
| `IX_TaxFacts (SupplyDate)` | tax code, rate, base value, `ReceivedOn` | – | the tax of a period, for a tax return |
| `IX_TaxFacts (ReceivedOn)` | tax code, rate, base value, `SupplyDate` | not null | the same, for papers received later |
| `IX_DraftTransactions (SourceDocumentId)`, `(BookedForId)` | – | – | the drafts of a document |
| `IX_DraftEntries (TransactionId, Ordinal)` | – | – | the entries of a draft transaction |
| `IX_DraftEntries (CardId)`, `(InvoiceCardId)` | – | not null | the drafts of a card or an invoice, for its page and its statement |
| `IX_DraftEntries (ExchangeRateId)` | – | not null | `ClearRates` |

- **The list is complete.** Every reference of the five entities has `Index = false` (spec 0037 Part B), so the platform
  adds no index of its own.
- **No lookups.** A lookup reads the row itself after the index has found it. A posting rule needs none: it asks only
  for what one index holds, and a session refuses any other query (§11). `StandingOf` (§6.5) also reads the two
  documents of an entry, one seek per transaction.
- **What an entry costs.** Each entry is written to the five indexes that have no filter. Beyond them it is written
  only to those of the details and the exchange kind that it names.
- **Two indexes start with the card:** its statement is read in the order of its days (spec 0051 §6.5), and a wallet
  on its GL account alone, without the card's other entries.
- **Drafts** are written again at each Save, so their indexes include no column. A page of a card reads the rest from
  the few rows that it finds.

**Sizes** at 10 million entries in 2.5 million transactions. An entry has about 225 bytes, and the name of its line's
type takes about 25 of them:

| Table | Size |
|---|---:|
| Entries | 2.3 GB |
| Indexes of the entries | 3.5 GB |
| Transactions with their indexes | 0.7 GB |
| Tax facts | 0.6 GB |
| **In all** | **about 7.1 GB** |

## 6. Posting

### 6.1 The contract

One call covers closing, closing again and canceling. The caller says which transactions must stand for a document, the
*target*, and the poster makes the ledger agree. So no caller has to work out what to take back.

**Example —** an invoice of 1,050 stands, and the target says 840. The poster takes back 1,050 and adds 840 (§8.2). When
the target is empty, as at a plain Cancel, it only takes back.

```csharp
public abstract class LedgerPoster   // scoped; the implementation is internal
{
    public abstract ILedgerSession Begin(   // joins round 1; the ids of existing documents
        SourceKind source, IReadOnlyList<int> documentIds, bool together, IContextLoader loader);
        // together: each document counts those before it (§6.5)
    public abstract void WriteDrafts(LedgerPlan plan, IDataBatch batch);   // Save, Discard; no lock
    public abstract void WritePosting(LedgerPlan plan, IDataBatch batch);   // Close, Cancel
    public abstract void ClearRates(IReadOnlyList<int> exchangeRateIds, IDataBatch batch);   // §3.3
}

public interface ILedgerSession   // one Save, Close or Cancel
{
    IReadOnlyList<StandingTransaction> Standing(int documentId);   // after round 1; spec 0049 §3.2
    void Ask(int documentId, BalanceQuery query, IContextLoader loader);   // for all documents, in one round
    IReadOnlyList<BalanceRow> Balances(int documentId, BalanceQuery query);   // then in memory (§6.5)
    void AskStanding(int documentId, IReadOnlyList<LedgerScope> scopes, IContextLoader loader);   // likewise
    IReadOnlyList<StandingRow> StandingOf(int documentId, IReadOnlyList<LedgerScope> scopes);   // §6.5
    void Plan(DocumentTarget target);   // after the document's rule, in the order of spec 0049 §4.2
    void Restart();   // forgets the targets, not what was read: the rules run once more (§6.3)
    Task<LedgerPlan> CheckAsync();   // after the last one; completes the drafts in place, writes nothing
}

public sealed record StandingRow(int BookedForId, int? BookedById, DateOnly EventDate,
    BalanceRow Balance);   // by every detail (§11)

public sealed record DocumentTarget(int DocumentId, string DocumentType, bool IsJournal,
    IReadOnlyList<TransactionDraft> Transactions,   // what must stand; empty = nothing (Cancel)
    DateOnly? ReversalFrom = null);   // no moved reversal stands before it (§8.1)

public sealed record TransactionDraft
{
    public required string Type { get; init; }
    public string PartKey { get; init; } = "main";   // unique per BookedForId in one target
    public required DateOnly EventDate { get; init; }
    public required DateOnly PostingDate { get; init; }   // chosen by spec 0049's closed-month rule
    public bool InAuditorPeriod { get; init; }   // with the last day of a fiscal year only
    public int? BookedForId { get; init; }   // null = the document that is being closed
    public int? EmployeeId { get; init; }
    public long? ReplacesId { get; }   // filled by CheckAsync: the transaction whose place it takes (§6.2)
    public required IReadOnlyList<EntryDraft> Entries { get; init; }
}

public sealed record EntryDraft   // the columns of §3.2 except Ordinal and the signed ones, each with set;
{                                 // GLAccountId, CenterId and BookValue are nullable, as in §3.3
    public DocumentLineEntity? Line { get; set; }   // the line of the document that is being closed
    public LineRef? BookedForLine { get; set; }   // the line of the document that it is booked for, if another one
        // the four line columns of §3.2 are get-only: CheckAsync fills them from these two;
        // a standing entry has them as they are stored
    public bool IsKept { get; }   // filled by CheckAsync on a loaded document: the user left the entry as it was (§9)
    public TaxFactDraft? TaxFact { get; set; }   // the columns of gl.TaxFact, and bool IsOwnPaper (§3.3);
        // Rate and BaseValue are nullable: the builder fills empty ones (spec 0048 §9.3), and one that is
        // still empty afterwards is refused with Ledger.TaxFactIncomplete (spec 0048 §4.2)
    // bool IsOwnInvoice, IsOwnPurchase, IsOwnSale (§3.3)
    public IDictionary<string, object?> Added { get; }   // the columns of a distribution, by name (§4.3);
        // an entry copied with `with` gets a dictionary of its own
    public static EntryDraft Debit(int? glAccountId, int currencyId, decimal amount, string role);
    public static EntryDraft Credit(int? glAccountId, int currencyId, decimal amount, string role);
    // both set BookValue = amount, RateApplied = 1; spec 0048 values foreign amounts
}

public readonly record struct LineRef(string Type, int Id);   // entity name and Id of a line (§3.2)

public sealed record LedgerPlan(IReadOnlyList<LedgerProblem> Problems,   // empty = the ledger refuses nothing
    IReadOnlyList<DocumentPlan> Documents);
public sealed record DocumentPlan(int DocumentId,   // both lists empty = nothing changes
    IReadOnlyList<PlannedReversal> Reverse, IReadOnlyList<TransactionDraft> Add);
public sealed record PlannedReversal(long TransactionId,
    DateOnly PostingDate, bool InAuditorPeriod);   // the date and period of §8.1
public sealed record LedgerProblem(string Code, IReadOnlyDictionary<string, object?> Arguments,
    int DocumentIndex, string? PartKey, LineRef? Line, string? Field);   // Line: as in EntryDraft
```

- **The line of an entry.** A rule writes `Line = line`, and the poster finds its type and `Id`. They go into
  `BookedForLineType` and `BookedForLineId`. In a transaction that is booked for another document they go into
  `BookedByLineType` and `BookedByLineId`, and the rule fills `BookedForLine` for the other one. Every row that an entry
  names this way, such as a wallet line of an invoice, derives from `DocumentLineEntity`.
- **Wrong data never throws.** `CheckAsync` lists it in `Problems`. A Save shows the problems as what is missing.
  Closing is refused with them, on the line of the document, or at the top when `Line` is empty.
- **A problem of an entry that Tellma adds by itself,** in a role of spec 0048 §3.3, has the part key alone. It has
  neither `Line` nor `Field`, because no line of the document can mend it.
- **A defect of the program throws.** These are defects:
  - posting a plan that has problems, or that adds an entry without a value;
  - giving a part key or a document twice, or loading a document twice (§9);
  - giving a `BookedForLine` in a transaction that is booked for the document itself.
- **A defect found in SQL** ends the batch with `THROW 50426, N'<defect>', 1`, which answers 500 and is logged as an
  error (spec 0037 §F.1). There are two:
  - `Ledger.LockMissing`: the batch does not hold the lock (`APPLOCK_MODE`);
  - `Ledger.MirrorBroken`: a reversal does not mirror its original (§8.1).

### 6.2 What the poster decides

The poster compares the target with every standing transaction that the document booked, and writes only where they
differ. It matches the two by (`BookedForId`, `PartKey`). What another document booked is not touched.

| Stands | In the target | Result |
|---|---|---|
| no | yes | add |
| yes | no | reverse |
| yes | yes, same content | nothing |
| yes | yes, other content | reverse, and add one whose `ReplacesId` names the reversed one |

- **Same content** means equal `Type`, `EventDate` and `EmployeeId`, and the same entries. All columns of §3.2 are
  compared, but for `Ordinal` and `ExchangeRateId`, and so are the tax facts.
- **The order of the entries does not matter.** They are compared as a set, in which two equal entries count twice. Of
  an `ExchangeGroup` counts which entries it joins, not its number. So a user who only moves lines posts nothing.
- **Another line is another content.** A line that is deleted and typed again has a new `Id`, so the transaction is
  replaced.
- **Posting date, period and service dates set by §7** are compared only while the standing transaction's period is
  open. So an entry that was posted late, because its month was closed, stays where it is.

**Example —** an invoice of 10 March was closed in March, and then March was closed too. The invoice is closed again
with the same content. The target has the posting date 1 April, but that date is not compared, so nothing is written.

### 6.3 Steps

While one posting holds the lock, every other posting of the company waits. So all the work is done before the lock is
taken. Under the lock the batch only compares, numbers and writes. The order of the calls:

```mermaid
sequenceDiagram
    participant S as Posting service
    participant L as Ledger session
    participant D as Database
    S->>L: Begin
    L->>D: what stands, facts of cards and items
    S->>L: Ask, for the rules
    L->>D: balances, only when a rule asks
    S->>L: Plan, one target per document
    S->>L: CheckAsync
    L-->>S: the plan, or problems
    S->>D: one batch: lock, compare, number, write, commit
    opt the batch ends as moved
        D-->>S: nothing written, again from Begin
    end
```

**Before the lock**

1. **Read what stands.** `Begin` joins round 1 and loads the standing transactions of the documents. The same round
   brings the facts of the cards and items that the documents and their standing entries name (specs 0046 §10, 0049
   §4.2).
2. **Work out.** The rules first ask for their balances, for all documents in one round. Then each rule works out its
   transactions in memory, document by document in the order of spec 0049 §4.2, and `Plan` records them.
   - When a rule needed something that nobody had asked for, one further round brings it, and the rules run once more
     after `Restart`.
3. **Check.** `CheckAsync` completes the drafts, runs the checks of §7 and makes the comparison of §6.2. Two more checks
   follow, on the completed entries:
   - each transaction is compared with its declared shape. This is the *second check* (spec 0048 §4);
   - each posting rule and extension may refuse, warn or ask (`JudgeAsync`, spec 0049 §3.2).

**In one batch, one round trip**

4. **Lock.** The batch takes the lock `gl.posting` at the head of its transaction (spec 0037 §E.2).
5. **Compare.** It compares what the posting relied on (§6.4). A difference ends the batch as *moved*, with
   `THROW 50425, N'<cause>', 1` (spec 0037 §F.1).
6. **Number and write.** Reversals are inserted from the stored rows (§8), new rows from table-valued parameters.
   - `Sequence` is the last one plus the row's place: reversals first, then additions, both in the order in which the
     documents were planned.
   - Entry ids follow `Sequence`, then `Ordinal`, so that reports can page by them (spec 0051 §6.5).
7. **Finish.** It deletes the drafts of the documents, and commits.

**What the caller sees**

- **Moved never means wrong input.** Something that the posting relied on has changed in the meantime, or may have
  changed (§6.4). The action runs again from step 1, at most 3 attempts in all, then answers `Core.FiguresMoved`
  (spec 0037 §E.4).
- **All or nothing.** The document's state, history and entries are one transaction. A refused posting leaves no entry,
  and its drafts stay.
- **A lost answer** tells the caller to reload (spec 0012 §6.5). A second attempt to close meets a changed version, so
  nothing is posted twice.

### 6.4 What a posting relies on

Between step 1 and the lock, somebody else may post, close a month or change the chart. So the batch compares, under
the lock, what the entries were worked out from:

| Relied on | Compared under the lock by |
|---|---|
| Company, currencies, chart, detail rules, purposes, movement types, tax codes, centers, the unit and kind of an item | the version tag `gl.settings` (specs 0043 §9.1, 0045 §7, 0046 §10), declared with `DependsOn` (spec 0013 §2.6) |
| The family of an item, the type of an other party | nothing, as explained below |
| Periods used | `Status = 'Open'`, one seek each |
| Exchange rates chosen for a date (`RatesUsed`, spec 0048 §10) | `IRateReader.Guard`, added by the posting service (specs 0043 §6.3, 0049): not replaced, and the same `Rate` and `RateDate`, one seek each |
| What stands for the documents | the list of standing ids, one seek each |
| Every balance read | no entry in its *scope* was posted after it was read |

**The version tag** of the first row is one value for all the records named there, so one comparison covers them all.
The platform replaces it whenever one of them is saved (spec 0013 §2). Items are the exception: only a save that changes
the kind of a stored item, or a unit that it already has, replaces the tag. A new item or a new name leaves it as it is
(spec 0045 §7).

**Family and type are not compared,** although a detail rule or a purpose may name them (spec 0046 §5.3, §7). Both may
change at any time (specs 0045 §7, 0044 §8.5), and posted entries stay as they are. So a posting that meets such a
change stands as if it had come a moment earlier.

**Example —** Farah closes a purchase of paper while Omar moves this item from the family Goods to Stationery. Her entry
stays on the GL account for goods, like every earlier purchase of paper.

**Balances.** To add up a balance again under the lock would take longer as the ledger grows. The batch looks for new
entries instead:

- **What is remembered.** With each balance the session keeps its *scope*: the set of details it was read by, such as
  "GL account 1201 and card 88". Beside it stands the last sequence `n`, read just before the balance.
- **Nothing new.** Under the lock, when the last sequence is still `n`, no balance can have moved.
- **Something new.** Otherwise the entries of transactions with `Sequence > n` are matched with the scopes. A match
  ends the batch as *moved*. Scopes that fill the same details form one group, matched by one equality join.
- **Too much new.** More than 2,000 entries since `n` count as a match without looking, even when none of them touches
  the balances. So the comparison stays short.

The same decision as a picture:

```mermaid
flowchart LR
    A{"Last sequence<br/>still n?"} -->|"yes"| OK["Not moved"]
    A -->|"no"| B{"Over 2,000<br/>new entries?"}
    B -->|"yes"| M["Moved"]
    B -->|"no"| C{"Does one<br/>fit a scope?"}
    C -->|"yes"| M
    C -->|"no"| OK
```

**Example —** Farah's receipt relies on the balance of Noor Stores, read at sequence 5216. While she waits, a
payment to Gulf Paper LLC becomes 5217. It does not name Noor Stores, so her receipt becomes 5218. Had 5217 been
another receipt from Noor Stores, hers would have been worked out again.

### 6.5 Balances inside a session

A rule that checks a limit must not count the document's own entries against it, and must count the documents closed
together with it. So a balance read in a session differs from a plain one (§11) in two ways.

**A document's own entries are left out,** because the posting confirms or replaces what this document booked.

**Example —** the receipt voucher `RV-0007` of 1,050 has cleared `INV-0023`, so 0 of the invoice is open. Farah opens
the voucher, changes only the bank and closes it again. The rule of the voucher reads 1,050 open: 1,050 is accepted,
1,051 would be refused.

**Each document sees those before it** when several are closed or canceled together (`together` of `Begin`, §6.1). What
the earlier ones add and take back counts for the later ones.

- **Their order** is that of spec 0049 §4.2.
- **All or none.** One batch closes or cancels all of them, or none.
- **How many.** Up to 100 documents are closed together, and §7 limits the entries that they write.
- **Documents that are only worked out,** as by the night job or for the list of a correction (spec 0049 §4.1, §9), do
  not see each other.

**Example —** a wallet holds 100. Two vouchers that take 60 each are closed together. The second one reads 40 and is
refused, so neither is closed.

**What stands under any document.** A rule that corrects entries under other documents compares them with what should
stand (spec 0053 §7.4). `StandingOf` answers what does stand:

- It takes the entries that name the cards of the scopes, and adds them up for each `BookedForId`, `BookedById`, event
  date and set of details, role and line included.
- Rows that come to zero are left out.
- The two rules above hold here too.
- The posting relies on these scopes as on those of a balance, so the batch compares them too (§6.4).

**Example —** the receipt `PR-0008` of §8.3 asks for all entries on its purchase card. One row of the answer is: booked
for `PI-0031` and by no other document, 20 March, Supplier advance, invoice line 7044, 1,000.00. The goods were there on
that day, so the rule wants 0 in this place. It books the difference, a debit of (1,000.00).

## 7. The checks of every posting

These checks hold for every document type, whatever its posting rule. `CheckAsync` returns every problem, not the first,
so the user can mend all of them at once. When a document is closed, each one is an error of a 422 `validation` answer
(spec 0016 §7.2).

**A reversal** is checked by its posting date and its period only: the first two rows below. Its entries also count for
`Ledger.TooManyEntriesTogether`, the limit on what several documents write in one step.

**Filling in comes first.** The checks from `Ledger.GLAccountNotPostable` to `Ledger.UnitNotAllowed` are done by
`IEntryRules.CompleteAsync` (spec 0046 §9.3), called with one `EntryGroup` per transaction.

- It first fills in the top center, the function, the locked values, the units and the empty service dates, in the
  drafts themselves.
- Each problem it finds gets the part key and the line of its entry, and the detail's column as `Field`, except on an
  entry that Tellma adds by itself (§6.1).

**On every transaction,** loaded ones (§9) included:

| Code | When | Arguments |
|---|---|---|
| `Gl.PostingDate.NoYear`, `.AuditorDate`, `.BeforeBooks` | the posting date fails the rule of spec 0043 §8.1 | spec 0043 §10 |
| `Ledger.PeriodClosed` | the period is closed; see below | `period` |
| `Ledger.TooFewEntries` | there is no entry, or only one and it has an amount or a value | `minimum` |
| `Ledger.NotBalanced` | the signed values do not add up to exactly zero | `debits`, `credits`, `difference` |
| `Ledger.TooManyEntries` | the document would add more than `MaxEntries` (§14); reversals do not count | `limit` |
| `Ledger.TooManyEntriesTogether` | with this document, those closed or canceled together would write more than `MaxEntriesTogether` (§14); see below | `entries` of the document, `limit` |
| `Ledger.GLAccountMissing` | no GL account was found | `role` |
| `Ledger.TooManyDecimals` | `Amount` or `Base` has more decimals than the entry's currency allows, or `BookValue` or `BaseValue` more than the functional one | `currency`, `decimals` |
| `Ledger.FunctionalAmountDiffers` | in the functional currency, `Amount` is not `BookValue` | `amount`, `bookValue` |

**On every transaction but loaded ones,** and on what a user changes in a loaded one (§9):

| Code | When | Arguments |
|---|---|---|
| `Gl.PostingDate.Future` | the posting date or the event date lies after `LatestDay`, which is the day after today (spec 0043 §8.1) | spec 0043 §10 |
| `Gl.PostingDate.BeforeDocument` | the posting date lies before the event date | spec 0043 §10 |
| `Ledger.GLAccountNotPostable` | `IsPostable` is off; `IsActive` does not matter | `glAccount` |
| `Ledger.GLAccountReserved` | `OnlyFromType` names another document type, or `ClosedToJournals` on a journal | `glAccount` |
| `Ledger.CurrencyNotAllowed` | `Amount` is not zero, and the GL account allows only another currency; on the balance sheet, also when the card has another one; see below | `holder`, `currency` |
| `Ledger.MoneyNotAllowed` | an `Amount` or a `BookValue` other than zero on a GL account of the section Statistical | `glAccount` |
| `Ledger.DetailRequired`, `Ledger.DetailForbidden` | a detail that the GL account requires is empty; one that it forbids is filled | `glAccount`, `detail` |
| `Ledger.DetailNotAdmitted` | any other value that the GL account does not admit, or a card of the wrong kind or owner | `glAccount`, `detail` |
| `Ledger.UnspecifiedNotAllowed` | the record "0" on a detail that does not allow it (spec 0046 §5.4) | `glAccount`, `detail` |
| `Ledger.CenterNotAllowed` | on income or expense, the top center or one with children; elsewhere, any but the top center | `glAccount`, `center` |
| `Ledger.MovementTypeNotAllowed` | not admitted by the GL account; not the function locked by the center (spec 0046 §5.4, §3.2); a heading; program-only, on a journal | `glAccount`, `movementType` |
| `Ledger.UnitNotAllowed` | a quantity without a unit, or in another unit than the item's, or the GL account's when no item is named | `detail`, `unit` |
| `Ledger.ServicePeriodOutside` | income or expense with service dates outside the month of its posting date | `from`, `to`, `postingDate` |

- **Amounts** among the arguments are money with their currency (spec 0037 §P.7), so a text says "AED 1,500.00".
- **`Ledger.PeriodClosed` is a question first.** Whoever closes a document of a closed period is asked what to do, with
  the same code (409, spec 0049 §4.3). Here it is a refusal (422): for an answer that names a day of a closed period,
  and for a load (§9).
- **The currency of a card** counts on the balance sheet only. On the GL account of a bank account in USD, AED 50.00 is
  refused. An expense of AED 50.00 that names this bank account is not.
- **The balance is debits less credits,** by their signed values. So a transaction may have entries on one side only,
  such as a debit of 1,000 and a debit of (1,000) (§8.3).
- **The rules in force** are those of the day of posting, whatever the dates of the transaction.
- **Quantity only.** An entry without money, such as a day of leave taken, has zero `Amount` and `BookValue`,
  the functional currency and no rate. It may be the only entry of its transaction.

**Service dates.** An amount of income or expense counts in one month only. So its service dates lie in the month of the
posting date:

- Empty dates become the posting date.
- When the last service day lies in an earlier month that is closed, both dates become the posting date.
- Any other dates outside the month are refused: that cost belongs to a transaction of its own month.
- Balance-sheet entries keep their dates.

| Expense | Posting date | Service dates given | Result |
|---|---|---|---|
| Rent invoice of 28 February | 2 March | 1 to 31 March | kept |
| Bank fee of 12 March | 12 March | none | 12 to 12 March |
| Telephone bill of 5 April; March is closed | 5 April | 1 to 31 March | 5 to 5 April |
| The same bill; March is open | 5 April | 1 to 31 March | refused, `Ledger.ServicePeriodOutside` |

**Many documents at once.** Documents that are closed or canceled in one step hold the lock for as long as all their
entries need. So together they may write fewer entries than one document alone:

- **What counts** is every entry that the step writes, reversals included.
- **Which document is refused.** The documents are counted in the order in which they were planned (§6.3). One that
  would take the count above the limit is refused, and the count goes on without it.
- **The others** fit into one step, and the list offers to go on with them (spec 0042 §10.3).
- **The user reads** under the number of a refused document: "Together these documents make too many entries. Close or
  cancel this one in another step."
- **A document alone** never meets this limit. So each one can be closed and canceled in a step of its own.

**Example —** an invoice of 400 lines has 801 entries. Farah selects 100 such invoices and closes them. The first 24
make 19,224 entries, and one more would pass 20,000. None is closed, and the window names the other 76. She goes on
without these 76, and closes them in further steps.

## 8. Reversal

A reversal is a transaction that takes back another one. No caller asks for it: the poster makes one when the target
differs from what stands (§6.2). A document takes back only what it has booked itself. What it finds wrong under another
document, it corrects as §8.3 says.

### 8.1 Rules

- **Whole and once.** A reversal takes back one whole transaction, once. It is never reversed itself.
- **Same side, negative figures.** Amounts, values, quantities and tax bases are the stored figures times −1.
  Debit and credit are never swapped, so the totals of a month do not swell (§8.2).
- **All else is copied,** ordinal, rate, role, lines, details and event date included. A reversal has its own
  `Sequence`, `PostedAt`, `PostedById`, `Release` and `SourceKind`, and its `ReplacesId` is empty.
- **Made by the database** with `INSERT … SELECT` from the stored rows; no figure comes from the caller. Each
  original and its reversal must add up to zero, entry by entry, or the batch ends as `Ledger.MirrorBroken`.
- **Only its date is checked** (§7), so even an unbalanced transaction, posted by a defect, can be taken back.

**The posting date.** Nothing is posted in a closed period, so a reversal cannot always have the date of its original.
The first line that applies decides:

1. If the original's period is open, the reversal takes the date and period of the original.
2. If the original is replaced by a transaction that does not lie before the end of the original's period, the reversal
   takes the date and period of that transaction.
3. Otherwise the reversal takes the first day after the original's period, and not before `ReversalFrom`, that lies in
   an open month (spec 0043 §8.1). `ReversalFrom` is the day that the user chose for what is taken back, else the
   posting date of the document (spec 0049 §4.3).

The choice of the posting date as a picture:

```mermaid
flowchart TD
    A{"Is the original's<br/>period open?"} -->|"yes"| X["Date and period<br/>of the original"]
    A -->|"no"| B{"Is it replaced, on<br/>a day not before the end<br/>of that period?"}
    B -->|"yes"| Y["Date and period<br/>of the replacement"]
    B -->|"no"| Z["First later day in an<br/>open month, not before<br/>ReversalFrom"]
```

The service dates of a reversal follow the rule of §7, as the example of §8.2 shows.

**Example —** a receipt of 28 March put 500 in a wallet, and 300 of it was used on 3 April. March is closed. The
receipt is corrected to 550 and dated 10 April. By line 2, the reversal has that day too:

| Day | Change of the wallet | The wallet holds |
|---|---:|---:|
| 28 March | 500 | 500 |
| 3 April | (300) | 200 |
| 10 April | (500) and 550 | 250 |

Had the reversal of (500) stood on 1 April, the wallet would have held 0 on that day and (300) from 3 April.

### 8.2 Example: an invoice of 1,050 corrected to 840

`INV-0023` to Noor Stores is dated 10 March 2026: 1,000 plus 5% VAT. Farah opens it, lowers it to 800 and closes it
again under the same number.

| Sequence | Transaction | Trade receivables | Sales | VAT payable |
|---|---|---|---|---|
| 5001 | the invoice | Dr 1,050 | Cr 1,000 | Cr 50 |
| 5117 | reverses 5001 | Dr (1,050) | Cr (1,000) | Cr (50) |
| 5118 | replaces 5001 | Dr 840 | Cr 800 | Cr 40 |

- **After her Save, before she closes it,** the books show 1,050. The pending changes are (1,050) + 840 = (210), and
  with them the balance is 840.
- **The month's totals do not swell.** These three transactions give Noor Stores debits of 840 and credits of 0 for
  March. With swapped sides it would have debits of 1,890 and credits of 1,050.
- **When March is closed and April is open,** 5117 and 5118 keep the event date 10 March and take the posting date
  1 April. Both service dates of their sales entries are 1 April too. March shows 1,050, April shows
  (1,050) + 840 = (210), and the balance after it is 840.

### 8.3 One document corrects another

A document may show that another one was booked wrongly. Its posting rule then adds a transaction that is booked for the
other document (`BookedForId`, §6.1). The other document is neither opened nor reversed. This is how a paper that is
entered late corrects what stands under an earlier document.

- **What the correction takes back** stays on its side, as a negative amount. A debit that was too high is lowered by a
  negative debit, not by a credit. So the totals of a month do not swell. In a transaction that is booked for another
  document every slot admits this (spec 0048 §3.2).
- **What it adds** is an ordinary entry.
- **How the rule finds both.** For each line and set of details it compares what should stand with what stands
  (`StandingOf`, §6.5). The difference keeps the side of these entries: positive where more should stand, negative where
  less should.
- **Where it shows.** The correction stands on the pages of both documents, in the tab Entries. On that of the corrected
  one it is under "By other documents", with the name of the document that booked it (spec 0049 §7).

**Example —** goods of 1,000 arrive on 10 March. Their invoice `PI-0031` comes first: it is closed on 20 March, and
books a supplier advance. The receipt `PR-0008` is closed on 5 April. March is still open, and the receipt posts two
transactions:

| Posting date | Booked for | Booked by | Entries |
|---|---|---|---|
| 10 March | `PR-0008` | – | Dr Cost 1,000, Cr Accrued expense 1,000 |
| 20 March | `PI-0031` | `PR-0008` | Dr Accrued expense 1,000, Dr Supplier advance (1,000) |

The second one takes back the advance, and clears the accrued expense instead. It has debits only, which add up to 0.
The accrued expense and the advance both end at 0.

**Example —** the cost of a month was spread over two customers, 50 each. A late paper shows that it should have been 45
and 55. The correction is a debit of (5) for customer A and a debit of 5 for customer B.

**These are no corrections,** and their entries are ordinary:

- **Goods that really arrive after their invoice** credit the supplier advance. Nothing was booked wrongly.
- **A receipt or a delivery below zero,** for days of a service that did not come, is an event of its own and is booked
  for itself. It credits the cost, or debits the revenue (spec 0053 §9.1).
- **The month-end spread itself** credits the general expense, and debits the share of each customer. Only when it is
  redone does a share that falls stand as a negative amount on its side, as in the example above.
- **A credit memo** is a document of its own. All its entries are ordinary, also those that it books for its invoice
  (spec 0053 §9.1) and those that move money to a wallet (spec 0052 §7.4).

## 9. Loaded transactions

The ledger accepts transactions that already stood in an earlier system. They followed the rules of that system, and no
posting rule of Tellma made them. So they are loaded with few checks, and users correct their entries directly.

**The load**

- **Which checks.** Only those that hold at any time: the first table of §7 and the foreign keys.
- **How they look.** `SourceKind` and `Type` say `Load` and `load`. The `Role` is `loaded`, but for the two cases below
  in which the load states it. `BookedForId` is the loaded document, and `BookedById` is empty. Each transaction of a
  document has its own `PartKey`. An entry may name its line, as everywhere.
- **A journal that closed a year** keeps the role `closing` on its entries, and the load states it. So the income
  statement leaves them out (spec 0051 §3.3), and the move of a GL account can name this journal (spec 0046 §4.3).
- **A paper of the trade module** may come with its *moves*, which say what each of its lines delivered or invoiced (spec
  0053 §7.1). The load then also states the role, the line and the details of the entries behind them. So goods can
  still arrive against a loaded invoice, and a credit memo can lower it. Without stated moves, the comparison of spec
  0053 §7.4 leaves the document out.
- **Like any other posting,** they take the lock and a `Sequence`.
- **Once for each document.** To load a document again is a defect of the program.
- **Who may load.** `Load` is accepted in a system scope only, such as that of a provisioning step (spec 0015 §13.3).

**The correction.** Once the company works in Tellma, a user may open a loaded document, change its entries and close it
again. The entries stand in a grid on the tab Entries, and those of a journal on its lines (specs 0049 §5.6, 0050 §7).
No posting rule works out the entries that stay as they were loaded. A line of a journal that the user changes follows
spec 0050 §7.

- **Who may correct.** Whoever may save and close documents of this type (spec 0049 §10). It needs no right of its own.
- **The target** holds the transactions as the user leaves them. An extension that serves loaded documents may add parts
  of its own (spec 0049 §5.6), which pass every check of a new transaction. In the loaded transactions, part keys, type
  and roles stay as they were loaded. The poster compares the transactions as in §6.2. One without a change stays. One
  with a change is reversed whole and replaced. What is written has the `SourceKind` `Document`.
- **The transaction** must balance, and what is posted must lie in an open period. The first table of §7 holds for it in
  full.
- **An entry that the user changed or added** passes every check: the second table of §7, and the checks of spec 0048
  §4 that need no shape.
- **An entry that the user left as it was** passes the first table alone. So it may lack a detail that its GL account
  requires today. `CheckAsync` finds these entries by the comparison of §6.2, marks them with `IsKept` and fills nothing
  in. Only their service dates follow the posting date, like those of a reversal (§8.1).
- **The dates.** `Gl.PostingDate.Future` and `.BeforeDocument` judge only a transaction whose posting date or event date
  is not the loaded one.
- **Canceling** takes the transactions back like those of any other document. Another document may correct a loaded one
  too (§8.3).

**Example —** the loaded voucher `JV-0412` of 14 May 2026 has Dr Telephone 300.00 and Cr Bank 300.00. Its bank entry has
no movement type, although the GL account requires one today. May is open. Farah changes the GL account of the debit to
Internet, and closes the voucher. Both entries are taken back and posted again. The debit needs a center below the top,
because she changed it. Nobody asks for the movement type of the credit.

## 10. Protection and retention

Posted rows are evidence. These rules protect them from a mistake in code and from a later release.

- **The database refuses the change.** The application is denied `UPDATE` and `DELETE` on the three insert-only tables,
  and a company whose database lacks the denial stays closed (spec 0037 §A.2, §A.3). Every foreign key of the five
  tables is `NO ACTION`. Nobody can write through the view (spec 0037 Part D).
- **One writer.** `[TableWriter]` names the internal class `LedgerWriter` for the five tables, and the analyzer
  `TELLMA0006` refuses any other.
- **Kept for good.** Posted rows are never purged.
- **Names and columns stay.** Once a release holds them, a type, a part key, a role, the entity name of a line and the
  enum members of these tables are never renamed. No column of the three insert-only tables is dropped or renamed (spec
  0038 §7.1, §7.2).

## 11. `ILedgerReader`

Posting rules, checks and other server code read balances here, or in a session (§6.5). Both read the tables of §3 and
ignore the caller's right to entries (§12), so a rule sees true figures.

Figures for people come from the view instead, under their right: those of reports, of statements and of the box
"Balances" on the page of a card. Code that shows a figure of this reader to a user checks the right itself.

```csharp
public interface ILedgerReader   // scoped
{
    LedgerBalances Balances(BalanceQuery query, IContextLoader loader);   // joins the loader's round
    Task<IReadOnlyList<BalanceRow>> BalancesAsync(BalanceQuery query);   // its own round trip, for pages
    Task<long> LastSequenceAsync(long since, LedgerScope? scope, DateOnly? from, DateOnly? to);   // 0 = none
    void AssertUnmoved(IDataBatch batch);   // under the lock
}
public sealed class LedgerBalances { public IReadOnlyList<BalanceRow> Rows { get; } }   // after the round

public sealed record BalanceQuery
{
    public required IReadOnlyList<LedgerScope> Scopes { get; init; }   // 1 to 10,000
    public required BalanceDetails By { get; init; }   // one row per combination
    public DateOnly? At { get; init; }   // posting date, included, the auditor's period of that day too
    public DateOnly? DaysFrom { get; init; }   // the balance of each day
    public bool WithQuantities { get; init; }
    public bool OnlyNonZero { get; init; }
}

public sealed record LedgerScope(   // filled values are joined by "and"
    int? GLAccountId = null, int? CardId = null, int? InvoiceCardId = null, int? PurchaseCardId = null,
    int? SalesCardId = null, int? EmployeeId = null,   // up to here the main details: at least one
    int? ItemId = null, int? CurrencyId = null);

[Flags] public enum BalanceDetails { GLAccount = 1, Card = 2, InvoiceCard = 4, PurchaseCard = 8,
    SalesCard = 16, Employee = 32, Item = 64, Currency = 128, Center = 256, MovementType = 512,
    DueDate = 1024, PaymentChannel = 2048, ValueUnit = 4096, ControlUnit = 8192, ServicePeriod = 16384,
    Role = 32768, Line = 65536, All = 131071 }   // Line: of the document that it is booked for

public sealed record BalanceRow(BalanceKey Key, DateOnly? Day, decimal? Amount, decimal BookValue,
    decimal? ValueQuantity, decimal? ControlQuantity, DateOnly LastPostingDate);
public sealed record BalanceKey(BalanceDetails By);   // and the value of each detail: an id, a date, a role, a LineRef
```

**What to ask**

- **A scope without a main detail** throws `ArgumentException`.
- **`DaysFrom`** gives a row for the day before it and one for each later day with entries, for a rule such as
  "never below zero from that day on".
- **More than 100,000 rows** are answered with 413 `limit-exceeded`.

**Example —** a bank account holds 1,000. On 3 April it pays 400, and on 10 April it receives 250. Asked with
`DaysFrom` 3 April, the reader gives 1,000 for 2 April, 600 for 3 April and 850 for 10 April. The lowest is 600, so
such a rule would refuse to pay another 700 on 3 April.

**Which index answers.** Scopes that fill the same details share one statement. It seeks on the first index that applies
and holds all they ask for: invoice card, sales card, purchase card, employee, card with GL account, card, GL account.

- **When no index holds it all,** a session (§6.5) throws `ArgumentException`, so no posting rule waits for lookups.
  Outside a session, the first index that applies serves, and the rest is read from the entries. The check of a changed
  detail rule reads quantities in this way (spec 0046 §6).
- **Quantities** are held only by the indexes of the sales card and the purchase card. So a posting rule can work out
  what a unit costs only where the entries name such a card. Elsewhere the document states the cost beside the quantity.

**Example —** the GL account Prepaid postage asks for an item and a quantity, and for no purchase card (spec 0046 §5.5).
When Acme uses 40 labels, no rule can ask what the labels there have cost. The user types 40 labels and 1,200.00
(spec 0050 §8).

**What a row says**

- **`Key.By`** says by which details the row was read, GL account and currency included when they were asked for. An
  empty value of one of them means that the entries name none.
- **Signs.** The figures are signed sums: positive is a debit balance.
- **Mixed groups.** `Amount` is null in a group with more than one currency, and a quantity is null in a group with
  more than one unit.
- **Zero balances** have a row too, so the rows by currency, item and unit say which of them a GL account has seen.

**Was anything posted since?**

- **`LastSequenceAsync`** answers this for a scope, a range of posting dates, or both. It gives the last sequence after
  `since`, or 0 when there is none.
- **`AssertUnmoved`** serves saves outside the poster, such as a change of a GL account (spec 0046 §6). It compares, as
  §6.4 does, all that the request read here, `LastSequenceAsync` included.

## 12. The right to entries

The right to see entries stands apart from the right to see a document: neither gives the other. There is one securable:
resource `gl.LedgerLine`, action `Read`. It covers posted and draft entries alike, and its filter reads the columns of
§4.1.

**Who reads what**

| Reader | Reads | Right |
|---|---|---|
| Posting, and the checks whether a record is used | the tables of §3 | none: they must see everything, under the lock |
| A check of a distribution, with SQL of its own (§4) | `gl.LedgerLines` | none: the check must see everything too |
| The tab Entries of a document (spec 0049 §7) | the tables of §3, unfinished drafts included | the right to the document; the section "By other documents" follows the right to entries |
| Coded reports, statements, balances on the page of a card | `gl.LedgerLines` | the right to entries |
| Lists, exports, assistants, reports that users design | `gl.LedgerLines` | the right to entries |

**The filter of a role** may use every column of the view and paths from them. Examples:

| A role that may see | Has the filter |
|---|---|
| what customers owe, and nothing else | `Card.Kind = 'gl.Customer'` |
| all entries but those of van hires | `BookedFor.Type != 'acme.VanHire'` |
| the books without pending changes, such as an auditor | `IsDraft = false` |

**Drafts have no rule of their own.** A filter reads a draft entry like any other. Where a column is empty on a draft
(§4.1), the filter meets an empty value, as anywhere in Queryex (spec 0008 §9). A draft without its GL account or center
is not in the view, so no filter can let it through.

**In a coded report** the right becomes a condition on the view (spec 0037 §M.4):

```csharp
SqlFilter readable = batch.Where<LedgerLine>(decision, "l");
// SELECT l.[GLAccountId], SUM(l.[SignedValue]) FROM [gl].[LedgerLines] AS l
// WHERE {readable} AND l.[IsDraft] = 0 AND l.[PostingDate] <= {to} GROUP BY l.[GLAccountId]
```

**Example —** Omar Haddad may read entries where `Card.Kind = 'gl.Customer'`. He lists the entries of `INV-0023`, before
the correction of §8.2:

| Entry of `INV-0023` | Its card | Omar sees it |
|---|---|---|
| Trade receivables Dr 1,050 | Noor Stores, a customer | yes |
| Sales Cr 1,000 | no customer card | no |
| VAT payable Cr 50 | no customer card | no |

**What such a reader sees elsewhere**

- **Lists, reports and exports** hold the entries that his filter admits, and totals cover those only. So debits and
  credits may differ. The trial balance shows the difference in a line of its own (spec 0051 §7.1).
- **A notice** stands there whenever the right has a filter, also when nothing was left out. A report and its export say
  "This report covers only the entries you may see." (spec 0037 §M.1), the list Entries says "This list holds only the
  entries you may see." (spec 0051 §4). Balances on the page of a card say "These balances cover only the entries you
  may see." (spec 0044 §12).
- **A document's own page** shows every entry that the document booked to whoever may open it. In lists and reports the
  same entries count only as far as the right to entries admits them.
- **Entries that other documents booked for it** follow the right to entries on that page too, with the notice "This
  section covers only the entries you may see." (spec 0049 §7).
- **Without any grant** the answer is 403 `forbidden`.

**A filter that needs no notice.** Some filters leave out only what their reader does not expect to see. A distribution
may mark such a filter, and so decides for which role the notice falls away:

```csharp
contribution.FilterWithoutNotice<LedgerLine>("IsDraft = false");   // the filter, as the role has it
```

- **Only the notice falls away,** in reports, in the list, on cards and on the tab Entries. So does the line about
  hidden changes in the window of the documents open for changes (spec 0051 §3.7). The filter itself admits the same
  entries with the mark and without it.
- **All filters must be marked.** A reader who has an unmarked filter too, from a second role, sees the notice.
- **The text decides.** When the company changes the filter on the page of roles, its text differs from the marked one.
  The notice then comes back.
- **Startup refuses** a marked text that is no valid filter on the entity.

**Example —** the auditor of Acme reads the books without pending changes, and Acme has marked this filter. The
auditor's trial balance has no notice. Omar's filter is not marked, so his has one.

## 13. Performance budget

The users of a company post one after the other, so the time under the lock is what limits them. The targets are
measured on a ledger of 10 million entries with warm caches.

| Operation | Round trips | Target |
|---|---|---|
| Close or close again, up to 10 entries | 2, or 3 when a rule reads balances | 150 ms p95 in the service; lock held 15 ms p95 |
| Close 100 documents together, 1,000 entries | 2 or 3 | 3 s p95 in the service; lock held 300 ms p95; one document of 1,000 entries: 100 ms |
| Several documents at their limit (§7): 20,000 entries, 10,000 tax facts, 10,000 document lines | 2 or 3 | lock held 2.5 s p95 |
| Payroll of 5,000 employees, 5,000 transactions, 70,000 entries | 3 | lock held 4 s p95, less than the 5 s others wait |
| The same closed again on another posting date, 140,000 rows | 3 | lock held 8 s p95; others may be answered `Core.Busy` |
| `WriteDrafts` of 10 or 70,000 entries | none of its own | adds 10 ms or 3 s p95 to the Save |
| 40 users close 40 documents at one instant in one process | – | 9 closed within 1 s, the others answered `Core.Busy` within 50 ms; trying again every 2 s, all within 10 s |
| Balances of 100 cards or invoice cards | 1, or none when it joins a round | 20 ms p95 |
| Sum by GL account over the whole ledger | 1 | 3 s p95 |

- **"Lock held"** runs from taking the lock to the commit (`held`, spec 0037 §E.5). So it covers all that the batch
  writes: beside the ledger's rows, the documents with their lines and history, and the rows of other modules.
- **A late question costs one more round trip:** a fact or a balance that a rule asks for only while it runs (spec 0049
  §4.2).
- **`Core.Busy`** is the answer to whoever waited 5 s, or found 8 postings waiting in the process (spec 0037 §E.3,
  §E.4). So of 40 postings at one instant, one is at work, 8 wait, and 31 are told to try again.

**Reports over the view** keep the targets of spec 0051 §12, with pending changes and without. Its plan tests (spec 0051
§13) prove it for the trial balance and the statement of a customer, on the ledger above with 20,000 draft entries:

- **Without pending changes** the plans of the figures name no table of the drafts. Only the notice on documents open
  for changes reads these tables (spec 0051 §3.7). The trial balance reads one index of `gl.Entries` (§4.2).
- **With them** the drafts add at most 100 ms.
- **Fallback,** only if the view is measured too slow: for a reader whose right has no filter, the report reads the
  tables of §3 directly. All others keep reading the view.

## 14. Options and telemetry

`LedgerOptions` is bound from `Tellma:Gl:Ledger`; a value outside its range fails startup.

| Option | Default | Range | Meaning |
|---|---|---|---|
| `MaxEntries` | 100,000 | 1,000 to 200,000 | entries that one document may add |
| `MaxEntriesTogether` | 20,000 | 1,000 to 50,000 | entries that several documents may write in one step, reversals included (§7) |

- **A document of many people** may need a higher `MaxEntries`: 7,000 employees with 20 entries each make 140,000. Each
  of them has a transaction of their own (spec 0049 §5.2).
- **Counter** `tellma.gl.postings` of the meter `Tellma.Module.Gl`, with the tags `source` (the `SourceKind`)
  and `outcome` = `posted`, `nothing`, `refused`. Spec 0037 §E.5 and §F.2 measure the lock and work done again.
- **Log** `LedgerPosted` (Information), without amounts or names.

## 15. Testing

**Unit**

- **Checks.** Each row of §7 has one case that is refused with its code and arguments, and one that passes.
  `TooManyDecimals` has them for each of its four figures.
- **Comparison.** The rows of §6.2, and each column that makes content differ. The same entries in another order, and
  exchange groups with other numbers, are the same content. One entry less of two equal ones is not.
- **Lines.** An entry of the document itself has the line of `BookedFor` alone, and its `BookedById` is empty. One that
  is booked for another document has both lines, or that of `BookedBy` alone without `BookedForLine`. A `BookedForLine`
  in a transaction of the document itself throws.
- **Copies.** An entry is copied with `with`, and then gets another value in `Added`. The original keeps its own.
- **Currency of a card.** An expense of AED 50.00 may name a USD bank account; on that bank's own GL account AED 50.00
  is refused.
- **Latest day.** A transaction dated tomorrow passes, and one dated the day after tomorrow is refused.
- **Service dates.** The four rows of the table in §7. A bill of 10 March posted on 1 April keeps 1 to 31 March on its
  prepaid entry only.
- **Auditor's period.** 31 December 2026 with `InAuditorPeriod` lands in `2026-A`; 30 December with it is refused.

**Integration** (SQL Server): posting

- Every figure of §8.2: with March open, with March closed, and with the pending changes before it is closed again. The
  wallet of §8.1, day by day.
- Every entry of §8.3, with its two lines. The second transaction has debits only, and `PI-0031` keeps its state and
  version.
- The receipt of §6.5 closed again: another bank is accepted, 1,051 is refused.
- An unchanged document of a closed month, closed again, writes nothing. Neither does one whose lines were only moved.
- A line is deleted, and the document closed again: the reversed entries still name the line. A row with half a pair is
  refused by the database.
- An open document has a draft reversal and its replacement, with the same documents and part key. The replacement names
  the posted transaction in `ReplacesId`, as it does once it is posted. No id of a draft is that of a posted row.
- A journal of `2026-A` is lowered while that period is open: the reversal, draft and posted, stands in `2026-A` too.
- One document posts a part of 31 March, with an event of 20 March, and a part of 10 April.
- A zero-rated sale of 1,000 leaves one fact with `Base` 1,000 and `Rate` 0.
- A document with `MaxEntries` entries is closed, closed again and canceled. One entry more is refused.
- With `MaxEntriesTogether` = 1,000, documents A, B and C follow each other by date and have 400, 1,200 and 600 entries:
  - All three are closed together: only B is refused, with `entries` 1,200, and nothing is written.
  - A and C, exactly 1,000 entries, are closed together, and B alone.
  - A and C are opened and changed: closed again together, they write 2,000 entries, so C is refused.
  - All three are canceled together: only B is refused. Without B, the other two are canceled.
- A first invoice for a new purchase, saved as a draft on GL accounts that require both cards, has no
  `Ledger.DetailRequired`. Once it is closed, its entries name the two new cards.
- A new sales invoice, saved and closed in one step, has its own number in `PaperNumber`. Closed again unchanged, it
  writes nothing.
- An invoice in JPY is saved while JPY has no rate. Its draft entries have their `Amount`, and `BookValue` and
  `SignedValue` are empty. To post such a plan throws. After a rate is entered, the next Save fills the values.
- Discard changes, and Cancel of a document that was never closed, leave no draft row and take no lock.

**Integration:** reversals, loaded transactions and protection

- A reversal of Dr 100, Dr 100, Cr 200 on two cards, and of an unbalanced transaction: each detail lands on its own
  mirror entry, with its `Ordinal`. When 20 documents are closed together, entry ids rise with `Sequence` and `Ordinal`.
- March is closed, April and May are open: a reversal without a replacement stands on 1 April, and with
  `ReversalFrom` 1 May on 1 May.
- `Load`: a transaction dated after `LatestDay` passes, an unbalanced one does not. A second load of the document
  throws, and so does one outside a system scope. Another document may correct a loaded or a canceled one.
- An entry that is loaded with a stated role, line and details keeps all three. One without a stated role has `loaded`.
- A loaded document is corrected, as in the example of §9. The reversal and the replacement have the `SourceKind`
  `Document`. The credit has no movement type and passes. The changed debit without a center is refused, and so is an
  unbalanced transaction. Closed again without a change, the document writes nothing.
- `UPDATE` and `DELETE` on the three tables fail for the application's user (spec 0037 §A.5).
- A batch without the lock, and a mirror altered by the test, answer 500, are logged as errors and leave nothing.

**Integration:** reads and rights

- Each read of a posting rule seeks one index of §5 without a lookup in `gl.Entries`. The comparison of §6.4 never scans
  `gl.Entries`. A posting leaves the tag `gl.settings` as it was.
- **Plans of the view.** With the literal `IsDraft = 0`, a sum by GL account reads one index of `gl.Entries`. Its plan
  names neither `gl.Transactions` nor `gl.TaxFacts`, nor a table of the drafts. Among 100,000 draft entries, a query of
  the view for one card, and one for one invoice card, seeks in `gl.DraftEntries`. A query that
  asks for no center and no movement type reads neither `gl.GLAccounts`, nor `gl.Centers`, nor `gl.MovementTypes`.
- **Older entries.** A GL account with two entries moves from the assets to the expenses, with the center Head office
  and the movement type Administration. In the view both entries have these two, and so have the reversal and the draft
  reversal of one of them. So has an older entry with a movement type under another top row, such as Additions. An
  entry posted after the move has its own. `gl.Entries` and the tab Entries are as before.
- **SQL of others.** The tax entries of a quarter, read from the view with a join of `gl.TaxFacts`, seek
  `IX_TaxFacts (SupplyDate)`. Those posted since a moment seek `IX_Transactions (PostedAt)`. Neither plan names a table
  of the drafts.
- **Rows of the view.** Each column of §4.1 is tested on a posted entry, on a draft reversal and on its replacement. A
  draft without a GL account, or without a center, is in `gl.DraftEntries` and not in the view.
- **A column of a distribution** (§4.3) is filled on both halves of the view, copied by a reversal, and compared.
  Startup refuses it when one of the three classes lacks it.
- A scope of card and GL account seeks `(CardId, GLAccountId, PostingDate)`: with 2 million entries of the card
  elsewhere and 10 on that GL account, it reads these 10. The same scope `By` invoice card takes
  `(CardId, PostingDate)`.
- In a session, a scope of GL account and item throws `ArgumentException`, and so does a card `WithQuantities`. A
  purchase card `WithQuantities` is answered, also with an invoice card beside it. Outside a session, GL account and
  item give 4,800.00 and 160 labels for the Prepaid postage of spec 0045 §6.
- `DaysFrom`, `AssertUnmoved`, `LastSequenceAsync` and `ClearRates` are each tested with and without an entry that
  matters to them.
- What `StandingOf` answers on a card adds up to its balance by GL account and currency.
- Omar's list, total, export and assistant query on `INV-0023` each show 1,050 only (§12). While the invoice is open and
  lowered to 840, he also sees the drafts (1,050) and 840.
- Each filter of the second table in §12 gives exactly its rows, posted and draft.
- **Notice.** A reader with a filter has it, also when the filter hides nothing. One whose only filter is marked has
  none, in the report, its export, the list and the balances of a card. It is there when a second role brings another
  filter, and when the text of the marked one was changed.
- A reader of the VAT entry reads its `TaxFact.Base`, `PaperNumber`, `ItemId` and `Quantity`. On an entry without a tax
  fact, and on every draft, `TaxFactId` is empty.

**Concurrency**

| Scenario | Exact result |
|---|---|
| 40 callers each draw 10 from a balance of 100 that may not fall below 0, and try again when told to | 10 posted, 30 refused by the rule, balance 0 |
| An entry dated 30 March is posted while March is being closed, 200 runs | posted before the closing, or answered with `Ledger.PeriodClosed` |
| While a caller waits for the lock, `Card` becomes required on its GL account | it works out again and is refused with `Ledger.DetailRequired` |
| While a caller waits for the lock, the family of its item changes | one attempt; the entry stays on the GL account of the old family |
| A caller relies on card A; another posts to card B, then in a second run to card A | one attempt; then two |
| A payroll of 70,000 entries is posted between a caller's reading and its lock | two attempts; the comparison takes at most 15 ms |
| While a payroll of 70,000 entries is saved, another user saves and closes | both within the targets of §13 |
| 100 documents closed together, each drawing 10, from 1,000, then from 990 | first: all closed; second: none, and the error names the 100th |
| The connection is cut right after the commit, or two users close one document again | the second attempt is refused; one transaction stands |

## 16. Definition of done

- §3 to §14 are built, registered by `GlFeature`, and pinned by §15 on Windows and Linux; §13 runs nightly.
- Each code has its English and Arabic text.
- The module's README describes the poster, the reader and the view.

## Decisions record

1. **The caller says what must stand; the ledger works out the difference** — nobody can reverse the wrong
   transaction (§6.1).
2. **Balances compared by scope and sequence** — to add them up again under the lock would take longer as the ledger
   grows (§6.4).
3. **Posting reads the tables, people read one view** — a posting must see every row, and a person only what the right
   admits. With the documents, dates and drafts on one flat row, a role needs one filter (§4, §12).
4. **An entry names its lines by type and `Id`, without a foreign key** — a line may be moved or deleted later, and the
   posted row must not change (§3.2).

## Review flags

1. **3 attempts, then "please try again"** (§6.3). Flips if many users draw from one balance at once.
2. **No stored balances** (§5). Flips if a company passes 10 million entries.
3. **A payroll of 70,000 entries that moves to another posting date** may hold the lock for 8 s (§13), so others may be
   told to try again. Flips if this happens while others post.
4. **The name of a line's type on every entry** (§3.2) takes about 0.3 GB at 10 million entries. Flips to a small number
   for each type if the ledger outgrows its server.
5. **Reports read the view** (§13). Flips to the tables, for readers without a filter, if a plan test misses its target.
