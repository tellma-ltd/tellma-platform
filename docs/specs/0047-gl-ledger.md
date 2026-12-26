# Spec: GL: Ledger

- **Author:** Ahmad Akra
- **Date:** 24 December 2026

**Status:** Proposed. Not implemented yet.

## Context

Every amount a company reports comes from its ledger, so the ledger must be exact, complete and
impossible to alter. Three things meet when a document is posted:

- **The document** (spec 0041) holds what happened, such as a sale to a customer.
- **Its posting rule** (spec 0049) works out the transactions that the books need for it.
- **The ledger,** this spec, checks these transactions, compares them with what already stands for the
  document, and writes the difference.

A posted row is never changed or deleted. A correction adds one transaction that takes the old one back, and
another that takes its place. So the books show the right figures, and keep what they showed before.

## Goals / Non-goals

**Goals**

- One set of tables (§3) with one view on them (§4), one writer (§6), one reader for server code (§11) and one right to
  entries (§12).
- Checks that hold for every document type, whatever its posting rule (§7).
- Posted rows that are never changed or deleted: the database protects them (§10), and a reversal takes back a
  transaction (§8).
- Room for the transactions of an earlier system (§9).
- Postings and reads that keep to the time budget of §13.

**Non-goals (explicitly out of scope)**

- **Which document posts what, Open, Cancel, bulk Post, the entries panel** — spec 0049.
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

**Two dates**

- *Posting date* — the day the transaction enters the books.
- *Event date* — the day it happened. This is the document's date, unless the part has a cause of another day, such as
  the sale that a credit memo reduces.

**Two documents**

- *Generating document* — the document that caused a transaction.
- *Adjusted document* — the document to whose entries the transaction belongs. The two are usually the same. They
  differ when a supplier's late invoice, the generating one, corrects the entries of an earlier voucher, the adjusted
  one.

**While posting**

- *Poster* — `LedgerPoster`, the one way into the ledger (§6).
- *Session* — the poster's work for one Save, Post or Cancel.
- *Target* — the transactions that must stand for a document after the posting. The caller of the poster gives them
  (§6.1). They are what the posting rule worked out. At Cancel there are none, unless an extension adds one (spec 0049
  §5.5).
- *Standing* — posted, not a reversal, and not reversed.
- *Round* — one round trip to the database that answers what several callers asked for (spec 0015 §7.2).

**Terms of other specs:** period, auditor's period and functional currency (spec 0043); card (spec 0044); center, top
center, item and unit (spec 0045); GL account, movement type, function and tax code (spec 0046); shape and role (spec
0048); Open, Post again and Discard changes (spec 0049 §5).

In the examples, Dr is a debit and Cr a credit, and a figure in parentheses is negative: (500) is −500.

## 2. What a distribution writes

A distribution never writes to the tables of §3 itself. It uses the ledger in four ways:

| Need | What the distribution writes |
|---|---|
| Post entries from a document | A posting rule that returns `TransactionDraft`s, with entries such as `EntryDraft.Credit(sales, aed, 1000m, "revenue") with { CenterId = salesCenter }` (§6.1, spec 0049) |
| Read a balance in a rule or a check | `new BalanceQuery { Scopes = [new(CardId: customer)], By = BalanceDetails.InvoiceCard, OnlyNonZero = true }` (§6.5, §11) |
| Let a role see some entries | A `Read` grant on `gl.Entry` with a filter (§12); no code |
| Keep an extra fact about an entry | Its own table keyed by the entry's id, filled in the same batch (§6.5) |

## 3. Tables

Four tables hold the ledger. Three of them hold what is posted: `gl.Transactions`, `gl.Entries` and `gl.TaxFacts`.
They are `[InsertOnly]` (spec 0037 Part A), so rows are added and never changed. The fourth, `gl.DraftEntries`, is an
ordinary table. It holds what posting an unfinished document would add.

All four have the base `Entity<long>` and no stack: users read them through the view of §4. This is how they relate:

```mermaid
flowchart TD
    D["Document"] -->|"Post, Cancel"| T["Transactions"]
    D -->|"Save"| R["Draft entries"]
    T -->|"reverses, or<br/>replaces"| T
    T -->|"1 to many"| E["Entries"]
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
| `GeneratingDocumentId` | `int` | yes | `core.Document`; empty only when `SourceKind = Load` |
| `AdjustedDocumentId` | `int` | no | `core.Document`, in any state, a canceled one included |
| `PartKey` | `varchar(100)` | no | one standing transaction per generating document, adjusted document and part key |
| `EmployeeId` | `int` | yes | `gl.Card` of kind employee, when the part belongs to one employee |
| `ReversesId` | `bigint` | yes | the transaction this one takes back |
| `ReplacesId` | `bigint` | yes | the reversed transaction this one takes the place of |
| `Sequence` | `bigint` | no | order of posting; gaps allowed; not a document number |
| `PostedAt` | `datetimeoffset(3)` | no | `[StampedAtInsert]`: database clock, read after the wait for the lock |
| `PostedById` | `int` | no | `core.User`: who acted, or the system user (spec 0014) when Tellma posts by itself |
| `Release` | `varchar(32)` | no | the part of `DeploymentVersions.DistributionVersion` before its `+`, cut to 32 characters |

**Example —** an invoice of 28 March is posted on 1 April, because March is closed. The event date is 28 March and the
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
| `LineNumber` | `int` | yes | number of the document line it came from; a value, not a key |

- **No text of the user.** An entry holds none of the user's words: they stay on the document line.
- **An empty detail** shows as "(None)".

**Examples** in a company that keeps its books in AED:

| Entry | `Side` | `Amount` | `RateApplied` | `BookValue` | `SignedValue` |
|---|---|---:|---:|---:|---:|
| Sales of AED 1,000 | `Credit` | 1,000 | 1 | 1,000 | −1,000 |
| The same, taken back (§8) | `Credit` | −1,000 | 1 | −1,000 | 1,000 |
| A purchase of USD 1,000 | `Debit` | 1,000 | 3.6725 | 3,672.50 | 3,672.50 |

### 3.3 `gl.Entry`, `gl.TaxFact`, `gl.DraftEntry`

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

**The company's own paper,** such as a sales invoice, has the number of its document. A document posted by its first
Save has no number yet in memory, because the database gives it (spec 0041 §4.2). So a mark stands for the number:

- The posting rule sets `IsOwnPaper` in its `TaxFactDraft` (§6.1) and leaves `PaperNumber` empty.
- The poster fills `PaperNumber` in SQL, from `core.Documents.Code` of the generating document.
- When §6.2 compares contents, the mark counts as equal to that number.

**`gl.DraftEntry` → `gl.DraftEntries`** holds the entries that posting a document would add. It has the columns of
§3.2, with `GLAccountId`, `CenterId`, `BookValue` and `SignedValue` nullable because a draft may be unfinished, plus:

| Column | Type | Null | Rules |
|---|---|---|---|
| `DocumentId`, `AdjustedDocumentId` | `int` | no | the document that would generate the entry; the one it adjusts |
| `PartKey` | `varchar(100)` | no | as §3.1 |
| `PostingDate`, `EventDate` | `date` | no | |
| `PeriodId` | `int` | yes | empty when no period covers the date |
| `WorkedOutAt` | `datetimeoffset(3)` | no | database clock of the Save |
| `IsOwnInvoice`, `IsOwnPurchase`, `IsOwnSale` | `bit` | no | Post opens the invoice, purchase or sales card that the entry will name |

- **Replaced whole** by each Save of the document, without the posting lock. The table is `[NoLockEscalation]`
  (spec 0037 §B.2), so a large Save never stops the others.
- **Deleted** by Post and Cancel. Discard changes and the Cancel of a draft post nothing: they call
  `WriteDrafts` (§6.1) with a plan whose lists are empty.
- **Of a posted document that is open for changes,** the draft entries are the reversals and replacements to come
  (§8.2).
- **When an unused exchange rate is deleted,** `ClearRates` (§6.1) empties `ExchangeRateId` here (spec 0043 §5.3).

**While a rate is missing,** an entry that needs it has its `Amount` but no value (spec 0048 §10). `BookValue`,
`SignedValue` and `RateApplied` stay empty, because a stored 0 would look like a real value. Every sum counts an empty
value as 0.

**Example —** an invoice of JPY 500,000 is saved, and JPY has no rate yet. Its payable has the `Amount` 500,000 and no
`BookValue`. Once a rate is entered, the entries are worked out again (spec 0049 §4.1) and get their values.

**A card that Post opens,** such as the invoice card of a new invoice, has no id yet while the document is a draft
(specs 0052 §7.2, 0053 §3). The draft entry has a mark instead, such as `IsOwnInvoice`:

- The mark counts as the filled detail in every check.
- An entry with a mark equals no standing one (§6.2).
- At Post the card is open, and the entry has its id.

**Ids.** The view shows the id of a draft entry negated, so an id names one row. Ids are taken inside the
insert statement (spec 0012 §7.3) and never reused, so other modules may keep an entry's id.

## 4. `gl.LedgerLine`, the one read shape

Reports show posted entries, and draft entries beside them when asked. One view gives both, so users and assistants
read the ledger here and nowhere else.

`gl.LedgerLine` → view `gl.LedgerLines` is a `[UnionView]` (spec 0037 Part D) with a read-only stack.

| Column | Posted | Draft |
|---|---|---|
| `Id`, `PostingDate`, `PeriodId`, `EventDate`, the columns of §3.2 | the entry's | the draft entry's, `Id` negated, some empty (§3.3) |
| `TaxFactId`, with `[References(typeof(TaxFact))]` | the entry's `Id`; leads to its tax fact, if any | empty |
| `IsDraft`, `WorkedOutAt` | 0, empty | 1, filled |
| `IsOwnInvoice`, `IsOwnPurchase`, `IsOwnSale` | 0 | the draft entry's |
| `DocumentId` | the adjusted document | the adjusted document |
| `GeneratingDocumentId`, `PartKey` | the transaction's | `DraftEntry.DocumentId`, `PartKey` |
| `TransactionId`, `Type`, `SourceKind`, `ReversesId`, `ReplacesId`, `Sequence`, `PostedAt`, `PostedById` | the transaction's | empty |
| `IsCorrected` | 1 on a transaction that was reversed and on its reversal, when both lie in one period | 0 |

- **Drafts never mix in silently.** A query whose `select` and `filter` do not name `IsDraft` reads
  posted entries only (spec 0037 Part D).
- **Tax facts and transactions come along.** Their `[RelatedSelect]` (spec 0012 §2.5) has all their columns. So
  whoever may read an entry may read these with it, such as `TaxFact.PaperNumber` or `Transaction.Release`.
- **Label.** The view has none of its own and takes that of `gl.Entry`, "entries" (spec 0037 §M.1).
- **Default order:** `PostingDate desc, Id desc`.
- **Assistants** use `tellma_query` and `tellma_aggregate` (spec 0016 §11.5): the stack is
  `McpExposure.ReadOnly`.

## 5. Indexes and sizes

No balance is stored: each read adds up entries. A posting does not slow down as the ledger grows, because each read of
a posting rule finds its rows through one of the indexes below. The rows themselves are stored by `Id`, so inserts go to
the end.

The columns Include and Filter of the table are `Include` and `Where` of spec 0037 Part B.

| Index | Include | Filter | Serves |
|---|---|---|---|
| `UX_Transactions (Sequence)` | posting date, event date | – | last sequence; what was posted since; late entries |
| `UX_Transactions (ReversesId)` | `PeriodId` | not null | a transaction is reversed once |
| `IX_Transactions (GeneratingDocumentId)` | – | not null | what stands for a document |
| `IX_Transactions (AdjustedDocumentId)` | – | – | entries under a document |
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
| `IX_DraftEntries (DocumentId)`, `(AdjustedDocumentId)`, `(GLAccountId, PostingDate)` | – | – | the drafts of a document, of a statement |
| `IX_DraftEntries (CardId)`, `(InvoiceCardId)` | – | not null | the drafts of a card or an invoice, for its page and its statement |
| `IX_DraftEntries (ExchangeRateId)` | – | not null | `ClearRates` |

- **The list is complete.** Every reference of the four entities has `Index = false` (spec 0037 Part B), so the
  platform adds no index of its own.
- **No lookups.** A lookup reads the row itself after the index has found it. A posting rule needs none: it asks only
  for what one index holds, and a session refuses any other query (§11). `StandingOf` (§6.5) also reads the two
  documents of an entry, one seek per transaction.
- **What an entry costs.** Each entry is written to the five indexes that have no filter. Beyond them it is written
  only to those of the details and the exchange kind that it names.
- **Two indexes start with the card:** its statement is read in the order of its days (spec 0051 §6.5), and a wallet
  on its GL account alone, without the card's other entries.
- **Draft entries** are written again at each Save, so their indexes include no column. A page of a card reads the rest
  from the few rows that it finds.

**Sizes** at 10 million entries (about 200 bytes each) in 2.5 million transactions:

| Table | Size |
|---|---:|
| Entries | 2.0 GB |
| Indexes of the entries | 3.4 GB |
| Transactions with their indexes | 0.7 GB |
| Tax facts | 0.6 GB |
| **In all** | **about 6.7 GB** |

## 6. Posting

### 6.1 The contract

One call covers Post, Post again and Cancel. The caller says which transactions must stand for a document, the
*target*, and the poster makes the ledger agree. So no caller has to work out what to take back.

**Example —** an invoice of 1,050 stands, and the target says 840. The poster takes back 1,050 and adds 840 (§8.2).
When the target of a posted document is empty, as at a plain Cancel, it only takes back.

```csharp
public abstract class LedgerPoster   // scoped; the implementation is internal
{
    public abstract ILedgerSession Begin(   // joins round 1; the ids of existing documents
        SourceKind source, IReadOnlyList<int> documentIds, bool together, IContextLoader loader);
        // together: each document counts those before it (§6.5)
    public abstract void WriteDrafts(LedgerPlan plan, IDataBatch batch);   // Save, Discard; no lock
    public abstract SqlIdentifier WritePosting(LedgerPlan plan, IDataBatch batch);   // Post, Cancel; §6.5
    public abstract void ClearRates(IReadOnlyList<int> exchangeRateIds, IDataBatch batch);   // §3.3
}

public interface ILedgerSession   // one Save, Post or Cancel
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

public sealed record StandingRow(int AdjustedDocumentId, int? GeneratingDocumentId, DateOnly EventDate,
    BalanceRow Balance);   // by every detail (§11)

public sealed record DocumentTarget(int DocumentId, string DocumentType, bool IsJournal,
    IReadOnlyList<TransactionDraft> Transactions,   // what must stand; empty = nothing (Cancel)
    DateOnly? ReversalFrom = null);   // no moved reversal stands before it (§8.1)

public sealed record TransactionDraft
{
    public required string Type { get; init; }
    public string PartKey { get; init; } = "main";   // unique per adjusted document in one target
    public required DateOnly EventDate { get; init; }
    public required DateOnly PostingDate { get; init; }   // chosen by spec 0049's closed-month rule
    public bool InAuditorPeriod { get; init; }   // with the last day of a fiscal year only
    public int? AdjustedDocumentId { get; init; }   // null = the generating document
    public int? EmployeeId { get; init; }
    public required IReadOnlyList<EntryDraft> Entries { get; init; }
}

public sealed record EntryDraft   // the columns of §3.2 except Ordinal and the signed ones, each with set;
{                                 // GLAccountId, CenterId and BookValue are nullable, as in §3.3
    public TaxFactDraft? TaxFact { get; set; }   // the columns of gl.TaxFact, and bool IsOwnPaper (§3.3);
        // Rate and BaseValue are nullable: the builder fills empty ones (spec 0048 §9.3), and one that is
        // still empty at the second check is Ledger.TaxFactIncomplete (spec 0048 §4.2)
    // bool IsOwnInvoice, IsOwnPurchase, IsOwnSale (§3.3)
    public static EntryDraft Debit(int? glAccountId, int currencyId, decimal amount, string role);
    public static EntryDraft Credit(int? glAccountId, int currencyId, decimal amount, string role);
    // both set BookValue = amount, RateApplied = 1; spec 0048 values foreign amounts
}

public sealed record LedgerPlan(IReadOnlyList<LedgerProblem> Problems,   // empty = the ledger refuses nothing
    IReadOnlyList<DocumentPlan> Documents);
public sealed record DocumentPlan(int DocumentId,   // both lists empty = nothing changes
    IReadOnlyList<PlannedReversal> Reverse, IReadOnlyList<TransactionDraft> Add);
public sealed record PlannedReversal(long TransactionId, DateOnly PostingDate);   // for spec 0043 §8.4
public sealed record LedgerProblem(string Code, IReadOnlyDictionary<string, object?> Arguments,
    int DocumentIndex, string? PartKey, int? LineNumber, string? Field);
```

- **Wrong data never throws.** `CheckAsync` lists it in `Problems`. A Save shows the problems as what is missing. A Post
  refuses with them, on the document line, or at the top when `LineNumber` is empty.
- **A problem of an entry that Tellma adds by itself,** in a role of spec 0048 §3.3, has the part key alone. It has
  neither `LineNumber` nor `Field`, because no line of the document can mend it.
- **A defect of the program throws.** These are defects:
  - posting a plan that has problems, or that adds an entry without a value;
  - giving a part key or a document twice, or a target for a loaded document (§9).
- **A defect found in SQL** ends the batch with `THROW 50426, N'<defect>', 1`, which answers 500 and is logged as an
  error (spec 0037 §F.1). There are two:
  - `Ledger.LockMissing`: the batch does not hold the lock (`APPLOCK_MODE`);
  - `Ledger.MirrorBroken`: a reversal does not mirror its original (§8.1).

### 6.2 What the poster decides

The poster compares the target with every standing transaction that the document generated, and writes only where they
differ. It matches the two by (`AdjustedDocumentId`, `PartKey`). What another document generated is not touched.

| Stands | In the target | Result |
|---|---|---|
| no | yes | add |
| yes | no | reverse |
| yes | yes, same content | nothing |
| yes | yes, other content | reverse, and add one whose `ReplacesId` names the reversed one |

- **Same content** means equal `Type`, `EventDate` and `EmployeeId`, and the same entries in the same order. All
  columns of §3.2 except `ExchangeRateId` are compared, and so are the tax facts.
- **Posting date, period and service dates set by §7** are compared only while the standing transaction's period is
  open. So an entry that was posted late, because its month was closed, stays where it is.

**Example —** an invoice of 10 March was posted in March, and then March was closed. The invoice is posted again with
the same content. The target has the posting date 1 April, but that date is not compared, so nothing is written.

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
3. **Check.** `CheckAsync` completes the drafts, runs the checks of §7 and makes the comparison of §6.2. The second
   check (spec 0048 §4) and the judgement of the rules (spec 0049 §4.2) follow, on the completed entries.

**In one batch, one round trip**

4. **Lock.** The batch takes the lock `gl.posting` at the head of its transaction (spec 0037 §E.2).
5. **Compare.** It compares what the posting relied on (§6.4). A difference ends the batch as *moved*, with
   `THROW 50425, N'<cause>', 1` (spec 0037 §F.1).
6. **Number and write.** Reversals are inserted from the stored rows (§8), new rows from table-valued parameters.
   - `Sequence` is the last one plus the row's place: reversals first, then additions, both in the order in which the
     documents were planned.
   - Entry ids follow `Sequence`, then `Ordinal`, so that reports can page by them (spec 0051 §6.5).
7. **Finish.** It deletes the draft entries of the documents, and commits.

**What the caller sees**

- **Moved never means wrong input.** Something that the posting relied on has changed in the meantime, or may have
  changed (§6.4). The action runs again from step 1, at most 3 attempts in all, then answers `Core.FiguresMoved`
  (spec 0037 §E.4).
- **All or nothing.** The document's state, history and entries are one transaction. A refused posting
  leaves no entry, and its draft entries stay.
- **A lost answer** tells the caller to reload (spec 0012 §6.5). A second Post meets a changed version, so nothing is
  posted twice.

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

**Example —** Farah posts a purchase of paper while Omar moves this item from the family Goods to Stationery. Her entry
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

A rule that checks a limit must not count the document's own entries against it, and must count the documents posted
together with it. So a balance read in a session differs from a plain one (§11) in two ways.

**A document's own entries are left out,** because the posting confirms or replaces what this document generated.

**Example —** the receipt voucher `RV-0007` of 1,050 has cleared `INV-0023`, so 0 of the invoice is open. Farah opens
the voucher, changes only the bank and posts. The rule of the voucher reads 1,050 open: 1,050 is accepted, 1,051 would
be refused.

**Each document sees those before it** when several are posted or canceled together (`together` of `Begin`, §6.1). What
the earlier ones add and take back counts for the later ones.

- **Their order** is that of spec 0049 §4.2.
- **All or none.** One batch posts or cancels all of them, or none.
- **How many.** Bulk Post passes up to 100 documents, and §7 limits the entries that they write together.
- **Documents that are only worked out,** as by the night job or for the list of a correction (spec 0049 §4.1, §9), do
  not see each other.

**Example —** a wallet holds 100. Two vouchers that take 60 each are posted together. The second one reads 40 and is
refused, so neither is posted.

**What stands under any document.** A rule that corrects entries under other documents compares them with what should
stand (spec 0053 §7.4). `StandingOf` answers what does stand:

- It takes the entries that name the cards of the scopes, and adds them up for each adjusted and generating document,
  event date and set of details, line number and role included.
- Rows that come to zero are left out.
- The two rules above hold here too.
- The posting relies on these scopes as on those of a balance, so the batch compares them too (§6.4).

**Side rows.** A module or a distribution may keep a table of its own beside the entries (§2), and needs their ids for
it. `WritePosting` returns the name of a batch-local table of the new entries (`DocumentId`, `PartKey`, `Ordinal`,
`LineNumber`, `TransactionId`, `EntryId`). A posting rule gets it from the posting service (spec 0049), and may fill its
own table later in the same batch.

## 7. The checks of every posting

These checks hold for every document type, whatever its posting rule. `CheckAsync` returns every problem, not the
first, so the user can mend all of them at once. On a Post each one is an error of a 422 `validation` answer (spec
0016 §7.2).

**A reversal** is checked by its posting date and its period only: the first two rows below. Its entries also count for
`Ledger.TooManyEntriesTogether`, the limit on what several documents write in one step.

**Filling in comes first.** The checks from `Ledger.GLAccountNotPostable` to `Ledger.UnitNotAllowed` are done by
`IEntryRules.CompleteAsync` (spec 0046 §9.3), called with one `EntryGroup` per transaction.

- It first fills in the top center, the function, the locked values, the units and the empty service dates, in the
  drafts themselves.
- Each problem it finds gets the part key and the line number of its entry, and the detail's column as `Field`, except
  on an entry that Tellma adds by itself (§6.1).

**On every transaction,** loaded ones (§9) included:

| Code | When | Arguments |
|---|---|---|
| `Gl.PostingDate.NoYear`, `.AuditorDate`, `.BeforeBooks` | the posting date fails the rule of spec 0043 §8.1 | spec 0043 §10 |
| `Ledger.PeriodClosed` | the period is closed | `period` |
| `Ledger.TooFewEntries` | there is no entry, or only one and it has an amount or a value | `minimum` |
| `Ledger.NotBalanced` | the signed values do not add up to exactly zero | `debits`, `credits`, `difference` |
| `Ledger.TooManyEntries` | the document would add more than `MaxEntries` (§14); reversals do not count | `limit` |
| `Ledger.TooManyEntriesTogether` | with this document, those posted or canceled together would write more than `MaxEntriesTogether` (§14); see below | `entries` of the document, `limit` |
| `Ledger.GLAccountMissing` | no GL account was found | `role` |
| `Ledger.TooManyDecimals` | `Amount` or `Base` has more decimals than the entry's currency allows, or `BookValue` or `BaseValue` more than the functional one | `currency`, `decimals` |
| `Ledger.FunctionalAmountDiffers` | in the functional currency, `Amount` is not `BookValue` | `amount`, `bookValue` |

**On every transaction but loaded ones:**

| Code | When | Arguments |
|---|---|---|
| `Gl.PostingDate.Future`, `.BeforeDocument` | the same rule, with the event date as the document date | spec 0043 §10 |
| `Ledger.GLAccountNotPostable` | `IsPostable` is off; `IsActive` does not matter | `glAccount` |
| `Ledger.GLAccountReserved` | `OnlyFromType` names another document type, or `ClosedToJournals` on a journal | `glAccount` |
| `Ledger.CurrencyNotAllowed` | `Amount` is not zero, and the GL account holds only another currency; on the balance sheet, also when the card does | `holder`, `currency` |
| `Ledger.MoneyNotAllowed` | an `Amount` or a `BookValue` other than zero on a GL account of the section Statistical | `glAccount` |
| `Ledger.DetailRequired`, `Ledger.DetailForbidden` | a detail that the GL account requires is empty; one that it forbids is filled | `glAccount`, `detail` |
| `Ledger.DetailNotAdmitted` | any other value that the GL account does not admit, or a card of the wrong kind or owner | `glAccount`, `detail` |
| `Ledger.UnspecifiedNotAllowed` | the record "0" on a detail that does not allow it (spec 0046 §5.4) | `glAccount`, `detail` |
| `Ledger.CenterNotAllowed` | on income or expense, the top center or one with children; elsewhere, any but the top center | `glAccount`, `center` |
| `Ledger.MovementTypeNotAllowed` | not admitted by the GL account; not the function locked by the center (spec 0046 §5.4, §3.2); a heading; program-only, on a journal | `glAccount`, `movementType` |
| `Ledger.UnitNotAllowed` | a quantity without a unit, or in another unit than the item's, or the GL account's when no item is named | `detail`, `unit` |
| `Ledger.ServicePeriodOutside` | income or expense with service dates outside the month of its posting date | `from`, `to`, `postingDate` |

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

**Many documents at once.** Documents that are posted or canceled in one step hold the lock for as long as all their
entries need. So together they may write fewer entries than one document that is posted alone:

- **What counts** is every entry that the step writes, at Post and at Cancel, reversals included.
- **Which document is refused.** The documents are counted in the order in which they were planned (§6.3). One that
  would take the count above the limit is refused, and the count goes on without it.
- **The others** fit into one step, and the list offers to go on with them (spec 0042 §10.3).
- **The user reads** under the number of a refused document: "Together these documents make too many entries. Post or
  cancel this one in another step."
- **A document alone** never meets this limit. So each one can be posted and canceled in a step of its own.

**Example —** an invoice of 400 lines has 801 entries. Farah selects 100 such invoices and presses Post. The first 24
make 19,224 entries, and one more would pass 20,000. None is posted, and the window names the other 76. She presses
"Post without these 76", and posts the rest in further steps.

## 8. Reversal

A reversal is a transaction that takes back another one. No caller asks for it: the poster makes one when the target
differs from what stands (§6.2).

### 8.1 Rules

- **Whole and once.** A reversal takes back one whole transaction, once. It is never reversed itself.
- **Same side, negative figures.** Amounts, values, quantities and tax bases are the stored figures times −1.
  Debit and credit are never swapped, so the totals of a month do not swell (§8.2).
- **All else is copied,** ordinal, rate, role, line number, details and event date included. A reversal has its own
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
   an open month (spec 0043 §8.1). `ReversalFrom` is the day that spec 0049 §4.3 finds for the document and its user.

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

Had the reversal of (500) stood on 1 April, the wallet would have held 0 on that day and −300 from 3 April.

### 8.2 Example: an invoice of 1,050 corrected to 840

`INV-0023` to Noor Stores is dated 10 March 2026: 1,000 plus 5% VAT. Farah opens it, lowers it to 800
and posts it again under the same number.

| Sequence | Transaction | Trade receivables | Sales | VAT payable |
|---|---|---|---|---|
| 5001 | the invoice | Dr 1,050 | Cr 1,000 | Cr 50 |
| 5117 | reverses 5001 | Dr (1,050) | Cr (1,000) | Cr (50) |
| 5118 | replaces 5001 | Dr 840 | Cr 800 | Cr 40 |

- **Between her Save and her Post** the books show 1,050. The balance with drafts is 1,050 − 1,050 + 840 = 840.
- **The month's totals do not swell.** These three transactions give Noor Stores debits of 840 and credits of 0 for
  March. With swapped sides it would have debits of 1,890 and credits of 1,050.
- **When March is closed and April is open,** 5117 and 5118 keep the event date 10 March and take the posting date
  1 April. Both service dates of their sales entries are 1 April too. March shows 1,050, April shows
  (1,050) + 840 = (210), and the balance after it is 840.

## 9. Transactions of source `Load`

The ledger accepts transactions that already stood in an earlier system. They followed the rules of that system, so
only the checks that hold at any time apply to them: the first table of §7 and the foreign keys.

- **How they look.** `GeneratingDocumentId` is empty, `AdjustedDocumentId` is the loaded document, `Type` is `load` and
  every `Role` is `loaded`. Each transaction of a document has its own `PartKey`.
- **Like any other posting,** they take the lock and a `Sequence`.
- **One call for each document.** After it the poster accepts no other target for that document. So a loaded document
  offers neither Open nor Cancel (spec 0049), but another document may adjust it.
- **Who may load.** `Load` is accepted in a system scope only, such as that of a provisioning step (spec 0015 §13.3).

## 10. Protection and retention

Posted rows are evidence. These rules protect them from a mistake in code and from a later release.

- **The database refuses the change.** The application is denied `UPDATE` and `DELETE` on the three insert-only
  tables, and a company whose database lacks the denial stays closed (spec 0037 §A.2, §A.3). Every foreign key
  of the four tables is `NO ACTION`.
- **One writer.** `[TableWriter]` names the internal class `LedgerWriter` for the four tables, and the analyzer
  `TELLMA0006` refuses any other.
- **Kept for good.** Posted rows are never purged.
- **Names and columns stay.** Once a release holds them, a type, a part key, a role and the enum members of these
  tables are never renamed, and no column of the three tables is dropped or renamed (spec 0038 §7.1, §7.2).

## 11. `ILedgerReader`

Server code reads balances here, or in a session (§6.5). Neither looks at the caller's right to entries
(§12), so a rule sees true figures. Code that shows a figure to a user checks that right itself.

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
    public bool WithDrafts { get; init; }   // never relied on
    public bool OnlyNonZero { get; init; }
    public bool Relied { get; init; } = true;   // false = only informs; not compared (§6.4)
}

public sealed record LedgerScope(   // filled values are joined by "and"
    int? GLAccountId = null, int? CardId = null, int? InvoiceCardId = null, int? PurchaseCardId = null,
    int? SalesCardId = null, int? EmployeeId = null,   // up to here the main details: at least one
    int? ItemId = null, int? CurrencyId = null);

[Flags] public enum BalanceDetails { GLAccount = 1, Card = 2, InvoiceCard = 4, PurchaseCard = 8,
    SalesCard = 16, Employee = 32, Item = 64, Currency = 128, Center = 256, MovementType = 512,
    DueDate = 1024, PaymentChannel = 2048, ValueUnit = 4096, ControlUnit = 8192, ServicePeriod = 16384,
    Role = 32768, LineNumber = 65536, All = 131071 }

public sealed record BalanceRow(BalanceKey Key, DateOnly? Day, decimal? Amount, decimal BookValue,
    decimal? ValueQuantity, decimal? ControlQuantity, DateOnly LastPostingDate);
public sealed record BalanceKey(BalanceDetails By);   // and the value of each detail: an id, a date, a role, a number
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
  §6.4 does, all that the request read here and relies on, `LastSequenceAsync` included.

## 12. The right to entries

Who may see which entries is a right of its own, apart from the right to a document: neither gives the other. There is
one securable: resource `gl.Entry`, action `Read`. It guards `gl.LedgerLine` (spec 0037 Part D), draft entries included.

- **Registered** by the stack of `gl.LedgerLine`, with the filter root `gl.Entry`, which has no stack.
- **A grant's filter** may use every column of `gl.Entry` and paths from them, and the filter editor of the role
  page offers these.
- **Drafts under a filter.** A posted entry always has a transaction, a period, a GL account, a center and a value; a
  draft entry may lack them. One that lacks what the filter reads is left out, whatever the operator (spec 0037 Part
  D). So a filter through `Transaction` covers posted entries only.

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
- **A notice** always stands there. A report and its export say "This report covers only the entries you may see."
  (spec 0037 §M.1), the list Entries says "This list holds only the entries you may see." (spec 0051 §4).
- **A document's own page** shows every entry that the document generated to whoever may open it, and the others by his
  right to entries, with the notice "This section covers only the entries you may see." (spec 0049 §7).
- **Without any grant** the answer is 403 `forbidden`.

## 13. Performance budget

The users of a company post one after the other, so the time under the lock is what limits them. The targets are
measured on a ledger of 10 million entries with warm caches.

| Operation | Round trips | Target |
|---|---|---|
| Post or Post again, up to 10 entries | 2, or 3 when a rule reads balances | 150 ms p95 in the service; lock held 15 ms p95 |
| Bulk Post of 100 documents, 1,000 entries | 2 or 3 | 3 s p95 in the service; lock held 300 ms p95; one document of 1,000 entries: 100 ms |
| Several documents at their limit (§7): 20,000 entries, 10,000 tax facts, 10,000 document lines | 2 or 3 | lock held 2.5 s p95 |
| Payroll of 5,000 employees, 70,000 entries | 3 | lock held 4 s p95, less than the 5 s others wait |
| The same posted again, 140,000 rows | 3 | lock held 8 s p95; others may be answered `Core.Busy` |
| `WriteDrafts` of 10 or 70,000 entries | none of its own | adds 10 ms or 3 s p95 to the Save |
| 40 users post 40 documents at one instant to one process | – | 9 posted within 1 s, the others answered `Core.Busy` within 50 ms; trying again every 2 s, all within 10 s |
| Balances of 100 cards or invoice cards | 1, or none when it joins a round | 20 ms p95 |
| Sum by GL account over the whole ledger | 1 | 3 s p95 |

- **"Lock held"** runs from taking the lock to the commit (`held`, spec 0037 §E.5). So it covers all that the batch
  writes: beside the ledger's rows, the documents with their lines and history, and the rows of other modules.
- **A late question costs one more round trip:** a fact or a balance that a rule asks for only while it runs (spec 0049
  §4.2).
- **`Core.Busy`** is the answer to whoever waited 5 s, or found 8 postings waiting in the process (spec 0037 §E.3,
  §E.4). So of 40 postings at one instant, one is at work, 8 wait, and 31 are told to try again.

## 14. Options and telemetry

`LedgerOptions` is bound from `Tellma:Gl:Ledger`; a value outside its range fails startup.

| Option | Default | Range | Meaning |
|---|---|---|---|
| `MaxEntries` | 100,000 | 1,000 to 200,000 | entries that one document may add |
| `MaxEntriesTogether` | 20,000 | 1,000 to 50,000 | entries that several documents may write in one step, reversals included (§7) |

- **Counter** `tellma.gl.postings` of the meter `Tellma.Module.Gl`, with the tags `source` (the `SourceKind`)
  and `outcome` = `posted`, `nothing`, `refused`. Spec 0037 §E.5 and §F.2 measure the lock and work done again.
- **Log** `LedgerPosted` (Information), without amounts or names.

## 15. Testing

**Unit**

- **Checks.** Each row of §7 has one case that is refused with its code and arguments, and one that passes.
  `TooManyDecimals` has them for each of its four figures.
- **Comparison.** The rows of §6.2, and each column that makes content differ.
- **Currency of a card.** An expense of AED 50.00 may name a USD bank account; on that bank's own GL account AED 50.00
  is refused.
- **Service dates.** The four rows of the table in §7. A bill of 10 March posted on 1 April keeps 1 to 31 March on its
  prepaid entry only.
- **Auditor's period.** 31 December 2026 with `InAuditorPeriod` lands in `2026-A`; 30 December with it is refused.

**Integration** (SQL Server): posting

- Every figure of §8.2: with March open, with March closed, and with drafts before Post. The wallet of §8.1, day by
  day.
- The receipt of §6.5 posted again: another bank is accepted, 1,051 is refused.
- An unchanged document of a closed month, posted again, writes nothing.
- One document posts a part of 31 March, with an event of 20 March, and a part of 10 April.
- A zero-rated sale of 1,000 leaves one fact with `Base` 1,000 and `Rate` 0.
- A document with `MaxEntries` entries is posted, posted again and canceled. One entry more is refused.
- With `MaxEntriesTogether` = 1,000, documents A, B and C follow each other by date and have 400, 1,200 and 600 entries:
  - All three are posted together: only B is refused, with `entries` 1,200, and nothing is written.
  - A and C, exactly 1,000 entries, are posted together, and B alone.
  - A and C are opened and changed: posted again together, they write 2,000 entries, so C is refused.
  - All three are canceled together: only B is refused. Without B, the other two are canceled.
- A first invoice for a new purchase, saved as a draft on GL accounts that require both cards, has no
  `Ledger.DetailRequired`. Posted, its entries name the two new cards.
- A new sales invoice, saved and posted in one step, has its own number in `PaperNumber`. Posted again
  unchanged, it writes nothing.
- An invoice in JPY is saved while JPY has no rate. Its draft entries have their `Amount`, and `BookValue` and
  `SignedValue` are empty. A balance `WithDrafts` counts them as 0 in `BookValue`. To post such a plan throws. After a
  rate is entered, the next Save fills the values.
- Discard changes and the Cancel of a draft leave no draft entry and take no lock.

**Integration:** reversals, loaded transactions and protection

- A reversal of Dr 100, Dr 100, Cr 200 on two cards, and of an unbalanced transaction: each detail lands on
  its own mirror entry, with its `Ordinal`. In a bulk of 20, entry ids rise with `Sequence` and `Ordinal`.
- March is closed, April and May are open: a reversal without a replacement stands on 1 April, and with
  `ReversalFrom` 1 May on 1 May.
- `Load`: a transaction dated after today passes, an unbalanced one does not. A second call for the document throws,
  and so does one outside a system scope. Another document may adjust a loaded or a canceled one.
- `UPDATE` and `DELETE` on the three tables fail for the application's user (spec 0037 §A.5).
- A batch without the lock, and a mirror altered by the test, answer 500, are logged as errors and leave nothing.

**Integration:** reads and rights

- Each read of a posting rule seeks one index of §5 without a lookup in `gl.Entries`. The comparison of §6.4 never scans
  `gl.Entries`. A posting leaves the tag `gl.settings` as it was.
- Among 100,000 draft entries, a query of the view for one card, and one for one invoice card, seeks in
  `gl.DraftEntries`.
- A scope of card and GL account seeks `(CardId, GLAccountId, PostingDate)`: with 2 million entries of the card
  elsewhere and 10 on that GL account, it reads these 10. The same scope `By` invoice card takes
  `(CardId, PostingDate)`.
- In a session, a scope of GL account and item throws `ArgumentException`, and so does a card `WithQuantities`. A
  purchase card `WithQuantities` is answered, also with an invoice card beside it. Outside a session, GL account and
  item give 4,800.00 and 160 labels for the Prepaid postage of spec 0045 §6.
- `DaysFrom`, `AssertUnmoved`, `LastSequenceAsync` and `ClearRates` are each tested with and without an entry that
  matters to them.
- What `StandingOf` answers on a card adds up to its balance by GL account and currency.
- Omar's list, total, export and assistant query on `INV-0023` each show 1,050 only (§12).
- A reader of the VAT entry reads its `TaxFact.Base`, `PaperNumber`, `ItemId` and `Quantity`.
- With `Transaction.Type` and `=`, `!=`, `is null` or `not (...)` in the filter, no draft entry is returned.

**Concurrency**

| Scenario | Exact result |
|---|---|
| 40 callers each draw 10 from a balance of 100 that may not fall below 0, and try again when told to | 10 posted, 30 refused by the rule, balance 0 |
| An entry dated 30 March is posted while March is being closed, 200 runs | posted before the closing, or refused with `Ledger.PeriodClosed` |
| While a caller waits for the lock, `Card` becomes required on its GL account | it works out again and is refused with `Ledger.DetailRequired` |
| While a caller waits for the lock, the family of its item changes | one attempt; the entry stays on the GL account of the old family |
| A caller relies on card A; another posts to card B, then in a second run to card A | one attempt; then two |
| A payroll of 70,000 entries is posted between a caller's reading and its lock | two attempts; the comparison takes at most 15 ms |
| While a payroll of 70,000 entries is saved, another user saves and posts | both within the targets of §13 |
| A bulk of 100 documents, each drawing 10, from 1,000, then from 990 | first: all posted; second: none, and the error names the 100th |
| The connection is cut right after the commit, or two users post one document again | the second Post is refused; one transaction stands |

## 16. Definition of done

- §3 to §14 are built, registered by `GlFeature`, and pinned by §15 on Windows and Linux; §13 runs nightly.
- Each code has its English and Arabic text.
- The module's README describes the poster and the reader.

## Decisions record

1. **The caller says what must stand; the ledger works out the difference** — nobody can reverse the wrong
   transaction (§6.1).
2. **Balances compared by scope and sequence** — to add them up again under the lock would take longer as the ledger
   grows (§6.4).

## Review flags

1. **3 attempts, then "please try again"** (§6.3). Flips if many users draw from one balance at once.
2. **No stored balances** (§5). Flips if a company passes 10 million entries.
3. **A payroll of 70,000 entries that is posted again** may hold the lock for 8 s (§13), so others may be told to try
   again. Flips if payrolls of this size are corrected while others post.
