# Spec: Trade: Cards and Contracts

- **Author:** Ahmad Akra
- **Date:** 29 December 2026

**Status:** Proposed. Not implemented yet.

## Context

A purchase seldom happens in one step. Goods arrive in parts, before or after the invoice, and at another price than
agreed. Some papers are entered late. A sale is the same, seen from the other side.

A purchase has two days in the books. The cost belongs to the day of the delivery, and the debt to the day of the
invoice. What lies between the two has to stand in the books: goods that came and are not invoiced yet, and goods that
are invoiced and have not come yet.

So each purchase and each sale has a *trade card*, which collects its vouchers. One engine compares what these vouchers
delivered with what they invoiced, and works out the entries (§7). Nobody matches a receipt with an invoice by hand.

Around the card stand contracts and price lists, which propose terms to the vouchers (§4), and split rows, which say who
bears a cost (§5). The numbers of supplier papers (§6), prepayments that are taken off (§8) and credit memos (§9) have
their rules here too.

## Goals / Non-goals

**Goals**

- One page shows what was agreed, delivered, invoiced and paid (§10.1). Two reports show what is open on all cards
  (§10.3).
- Papers may be entered in any order (§7).
- Vouchers get the agreed price, quantity and due date proposed (§4.4). Closing a voucher warns about another price or
  quantity (§4.5).
- A distribution adds a voucher that delivers or invoices, and writes no code for its entries (§2).

**Non-goals**

- Purchase orders, stock, projects and rebate agreements.
- Later months of a service that no voucher reports. Tellma enters nothing for them by itself.
- Payments and wallets (spec 0052), and the vouchers that deliver, invoice and credit (specs 0054 and 0055).

## 1. Placement and vocabulary

- **The projects,** and how to read the C# blocks, are in spec 0052 §1.
- **The pages** are in the entries `/cards` and `/contracts` of `@tellma/module-trade`, and the split window (§10.4) in
  `/splits`.
- **Terms of spec 0052 §1** hold here too. A *trade card* is one purchase (purchase card) or one sale (sales card). A
  *counterparty* is a supplier or a customer, and gives the *side*, `Purchase` or `Sale`. An *invoice card* is what is
  owed on one invoice. A *wallet* is money paid that closes no invoice yet.
- **In force** is a document that is closed, or open for changes (spec 0041 §5.1). What its last closing wrote counts
  until it is closed again or canceled.

| Term | Meaning |
|---|---|
| Paper | A document in force that delivers, invoices, credits or bills ahead. |
| Supplier's paper | The invoice or credit note as the supplier sent it. It may be entered as two documents (§6). |
| Delivery | Goods brought, or a service done, by the supplier or for the customer. |
| Accrued | Delivered beyond invoiced: accrued expense on a purchase, accrued income on a sale. |
| Advance | Invoiced beyond delivered: supplier advance, customer advance. It names its invoice card. |
| Prepayment | Billed by a prepayment invoice, which names no item. The comparison leaves it out (§8). |

Four more words belong to the engine of §7:

- *Move* — what one line of a paper delivered or invoiced (§7.1).
- *Division* — the result of comparing deliveries with invoices, for one trade card and item (§7.3).
- *Part* — one transaction of a document. A key, such as `main`, tells it from the other parts (spec 0047 §1).
- *Booked for* — said of a part that corrects another paper: this paper books it, for that one (spec 0049 §6).

The picture shows how the pieces work together:

```mermaid
flowchart TD
    C["Contract, its changes<br/>and its end"] -->|"terms"| V["Receipt, delivery,<br/>invoice"]
    P["Price list"] -->|"prices,<br/>only for a sale"| V
    V -->|"values of<br/>the invoice"| M["Credit memo"]
    V -->|"moves"| D["Division, for each<br/>trade card and item"]
    M -->|"moves"| D
    D -->|"entries"| L["Ledger"]
    D -->|"accrued, advance"| G["Page of the<br/>trade card"]
```

## 2. What a distribution writes

A distribution may have a voucher of its own that delivers or invoices. In code it says only what each line did, as a
list of moves. The engine works out the entries.

**A voucher that delivers.** Acme's technicians report the work that they did for customers, whether it was invoiced or
not:

```csharp
[Table("WorkReports", Schema = "acme"), DocumentType("WR")] // and [ApiResource(Description = "…")]
public class WorkReport : PostingDocumentEntity, IDeliveryDocument
{
    [References(typeof(Customer)), Tracked] public int? CustomerId { get; set; }
    [NotMapped] public List<WorkReportLine>? Lines { get; set; } // SalesCardId, ItemId, Quantity, Net, CenterId, …

    TradeSide IDeliveryDocument.Side => TradeSide.Sale;
    int? IDeliveryDocument.CounterpartyId => CustomerId;
    static string? IDeliveryDocument.OpensInto => nameof(Lines);
    IEnumerable<TradeMove> IDeliveryDocument.ToMoves() => Lines!.Select(l =>
        TradeMove.Delivered(l, l.SalesCardId, l.ItemId, l.CurrencyId, l.Net) with
        {
            Quantity = l.Quantity, UnitId = l.UnitId, Set = e => e.CenterId = l.CenterId,
            Opened = card => l.SalesCardId = card, // when closing opens one
        });
}
contribution.DeliveryDocument<WorkReport>().DocumentFields<WorkReport, WorkReportFields>();
```

The voucher also needs a fields class (here `WorkReportFields`), texts, a migration and a layout.

**Example —** `WR-0004` reports 3 hours at 200 for Noor Stores. Its entries depend on what was invoiced before:

| Invoiced before | Debit | Credit |
|---|---|---|
| nothing | Accrued income 600.00 | Sales 600.00 |
| 2 of the 3 hours | Customer advance 400.00, Accrued income 200.00 | Sales 600.00 |

**A voucher that invoices.** It has a move for each line, and one for each prepayment that it takes off (§8). A line
with `Delivers` reports the delivery too, and the engine finds the days of that delivery (§7.2).

```csharp
IEnumerable<TradeMove> IDeliveryDocument.ToMoves() =>
[
    .. Lines!.Select(l => TradeMove.Invoiced(l, PurchaseCardId, l.ItemId, CurrencyId, l.ToTax(this)) with
    { // ToTax as in spec 0049 §2; Base is the amount before tax
        Quantity = l.Quantity, UnitId = l.UnitId, SupplyDate = l.SupplyDate, Delivers = l.CameWithIt,
        ServiceFrom = l.ServiceFrom, ServiceTo = l.ServiceTo, ExpectedOn = l.ExpectedOn,
        Splits = l.Splits.ToRows(),
    }),
    .. Advances!.Select(a => TradeMove.TakenOff(a, a.PrepaymentCardId, a.TaxCodeId, a.Net, a.Tax)),
];
```

**When this is not enough:**

- **One more entry** is added by a posting extension (spec 0049 §8.2). The entry has a role of its own (§7.4).
- **Another way to propose prices** is a class that derives from `TradeProposals`, registered as `ITradeProposals`
  (§4.4).

## 3. Trade cards

A trade card is one purchase from one supplier, or one sale to one customer, and its vouchers name it. A rent is one
card for as long as it runs. The columns of both cards are in spec 0052 §3.3.

A person types the code, the name and the currency, and on a new card the counterparty. Everything else comes from
vouchers and actions.

**The party has a name.** A purchase or a sale belongs to a named supplier or customer. So a trade card, a contract and
a customer's own price list refuse the record "0" (`GlCardIds.IsNoOne`, spec 0044 §9) with `Gl.Cards.NamedOneNeeded`:
"Choose a named supplier."

**Opening.** A person opens a card by hand, or the first voucher that needs one opens it, in the transaction of that
voucher. Vouchers use this service:

```csharp
public interface ITradeCards // scoped; answers the ids, in order
{
    Task<IReadOnlyList<int>> OpenAsync<TWriter>(TWriter writer, IWriteHost host, IReadOnlyList<CardOpening> cards)
        where TWriter : IEnlists<PurchaseCard>, IEnlists<SalesCard>;
}
public sealed record CardOpening(TradeSide Side, int CounterpartyId, string Name, int? CurrencyId, bool IsSpot = false);
```

- **Name.** The card takes the new name typed on the line, else the text of the first line, else the item of that line.
- **Currency.** A card that a contract opens takes the currency of the contract. A card that another voucher opens has
  none.
- **Code.** It is `PUR-` or `SAL-` and the next number, from `PUR-0001`. For a card opened by hand, New proposes it
  (`next-code`, spec 0044 §7.3). A card that a voucher opens draws it at closing, under the lock `gl.posting`.
- **A paper paid on the spot** takes the next `PUR-` too. `SpotPurchaseCards<T>` (spec 0054 §8.3) opens its card with
  `IsSpot`.
- **The card is written before the voucher,** because the voucher or its lines refer to it. So `OpenAsync` enlists it
  with `EnlistOrder.BeforeHost` (spec 0015 §13.3). The card itself refers to no voucher.
- **Until closing opens the card,** the draft entries cannot name it. They have the mark `IsOwnPurchase` or `IsOwnSale`
  instead (spec 0047 §3.3).

**Closing a card.** Somebody closes a card when its purchase or sale is finished. It then refuses new contracts,
deliveries and invoices, but still takes returns, credits and payments:

| On a closed card | Vouchers |
|---|---|
| refused with `Trade.CardClosed` (spec 0052 §11.2) | a contract or a change of one, a delivery, an invoice, a prepayment invoice, each when it is closed for the first time |
| accepted | the end of a contract, returns, credit memos, payments, wallet money; an older paper that is closed again |

A change may bring something new to deliver, so a closed card refuses it. An end only sets the last day, which the
window below may have shown as missing.

`close` and `reopen` are entity actions of both cards. They need the right `Save` and take up to 100 cards at a time.
They set `IsClosed` under the lock `gl.posting`, and every posting compares it under the same lock (§7.4).

- **A card with nothing open** closes without a question.
- **When something is open,** `close` warns with `Trade.CardStillOpen`. Its argument `cards` has `card`, `accrued`,
  `advance`, `prepaid`, `held`, `owed` and `contract` for each card.
- **One window** lists it all, card by card: "Accrued 400.00, received and not invoiced", "Its contract PC-0005 has no
  end".

What no other paper will ever clear needs a paper of its own:

- **Goods that came and are never invoiced** need a return. For 20.00 it posts Dr Accrued expense, Cr Cost 20.00.
- **Goods that were invoiced and never come** need a credit memo.

**Cards on which something is left.** Often nobody closes a finished card. So each card has the mark `ExpectsMore` (spec
0052 §3.3). It is on while one of these holds:

- an item is accrued or an advance;
- the contract leaves something to invoice, also under terms that begin later;
- a prepayment can still be taken off;
- the wallet of the card holds money;
- the card was opened by hand, and no voucher on it was closed yet. It then has the mark from its first Save.

Money owed does not count, because no paper is missing for it.

An *open purchase* or *open sale* of a counterparty is a card that is not closed and has the mark. Only these are read
by the hint of an empty card field, by `Trade.PurchaseNotNamed` and `Trade.SaleNotNamed` (specs 0054 §3.3, 0055 §4.1),
and by a proposal without lines (§4.4).

**How the mark is written**

- **Closing or canceling a voucher works it out** for each trade card that the voucher touches. One statement, the last
  of the batch, reads the moves, terms and wallet entries as the batch leaves them.
- **`SettlementLimits<T>`** (spec 0052 §7.5) adds this statement, also for a journal on a wallet. The two contract types
  add it to `close` and `cancel`.
- **Only the cards whose mark differs are changed,** and their `ModifiedAt` stays. So nobody who edits a card meets a
  conflict because of it.
- **It may stay on too long,** as when the last day of a contract passes, but it never goes off too early. What is
  really left is worked out from moves, terms and wallets.

## 4. Contracts and prices

A contract keeps what was agreed with one supplier or customer, for one or several purchases or sales. A price list
keeps the sales prices of a period. Neither posts entries. Later vouchers take prices from both, and from a contract
also quantities, tax codes and payment days.

### 4.1 One document type for each side

A contract, each change of its terms and its end are vouchers of one document type. It is `trade.PurchaseContract`
(prefix `PC`) on a purchase, and `trade.SalesContract` (prefix `SC`) on a sale.

- **Contracts are optional, and post no entries.** They fill in later vouchers, and warn when one differs (§4.5).
- **What is agreed anew is a new voucher.** A closed one is opened only to correct a mistake in it.
- **The purchase side is shown.** The tables and texts of this spec are those of a purchase. A sale has `CustomerId` and
  `SalesCardId`, and says "sale", "customer" and "delivered".
- **Every column but `Step` is nullable,** so that a draft can be saved unfinished. "Needed" is judged at closing. All
  columns are `[Tracked]` except `Text`.
- **Rows** name their voucher in `ContractId`, and split rows name their line in `LineId` (`[ParentKey]`). They keep the
  order in which the user puts them (`Ordinal`, spec 0041 §8.2).

**The step.** The header says what the voucher does, in `Step`, a `ContractStep { Start, Change, End }`. The step holds
for the whole voucher, and decides which fields and rows it has:

| `Step` | The voucher says | Header | Rows |
|---|---|---|---|
| `Start` | what was agreed. It opens cards | `SupplierId`, `CurrencyId`, `PaymentTermDays`, `Reference` | `Lines`, `Payments` |
| `Change` | new terms from a day on | `SupplierId` | `Changes` |
| `End` | the last day of cards | `SupplierId`, `Reason` | `Ends` |

- **Words.** *A contract* is a voucher with the step `Start`, *a change* and *an end* are those with the other two.
- **The step can change only while the voucher has no rows.** Save refuses rows of another step with `Trade.WrongStep`
  (`step`): "This voucher still has lines of another step. Delete them first."
- **One series of numbers** serves the three steps. So `PC-0001` may be a contract, and `PC-0002` a change of it.
- **What belongs to another step is hidden.** The fields class of the type (spec 0041 §7) says so with `When`. Its rules
  hold while a column of the header has the value named:

```csharp
public class PurchaseContractFields : DocumentFields<PurchaseContract>
{
    protected override void Define()
    {
        Needed(x => x.SupplierId);
        When(x => x.Step, ContractStep.Start).Needed(x => x.CurrencyId).Hidden(x => x.Changes, x => x.Ends);
        When(x => x.Step, ContractStep.End).Needed(x => x.Reason).Hidden(x => x.Lines, x => x.Changes);
        // likewise for the other fields and for ContractStep.Change
    }
}
```

The page follows the step at once, as it follows the date (spec 0042 §6.1). When the step changes, it also empties the
header fields that the new step does not have.

**A contract** has these columns in its header:

- `SupplierId`, needed.
- `CurrencyId`, needed: the currency of all prices. The one of the card is proposed, else the functional one.
- `PaymentTermDays`, smallint, from 0 (due on the day of the invoice) to 365. That of the supplier is proposed.
- `Reference`, nvarchar(100): the number that the other side gave to the contract.

Its `Lines` say what was agreed:

| `PurchaseContractLine` | Type | Rules |
|---|---|---|
| `PurchaseCardId`; `NewCardName` | int → `trade.PurchaseCard`; nvarchar(255) | One of them: a card of this supplier, or the name of one that closing opens. Lines with one name share it. |
| `ItemId`; `Text` | int → `gl.Item`; nvarchar(500) | The item is needed. |
| `Quantity`, `UnitId` | decimal(19,6); int → `gl.Unit` | Needed for goods. A service may have neither. |
| `UnitPrice`; `TaxCodeId` | decimal(19,6); int → `gl.TaxCode` | The price is needed, before tax; without a quantity, that of the whole. The tax code is proposed (spec 0044 §3.2). |
| `ExpectedOn` | date | When it should arrive. A second delivery is a second line. |
| `ServiceFrom`, `ServiceTo` | date | First and last day of a service. |
| `Splits` | `trade.PurchaseContractSplit` | Who bears the cost (§5). Purchases only. |

Its `Payments`, rows of `PurchaseContractPayment`, say when money is expected. Each has `Amount` decimal(19,4) and
`DueDate`, both needed. They need not add up to the total of the contract.

**A change** has rows in `Changes`. Each names a contract line, and only the terms that change:

| `PurchaseContractChangeLine` | Type | Rules |
|---|---|---|
| `ContractLineId`; `From` | int, no foreign key (§4.2); date | Needed. The Id of a line of a contract in force, of this supplier; first day of the new terms, also in the past. |
| `PurchaseCardId` | int → `trade.PurchaseCard` | `[Derived]`: that of the contract line. It stays when that line is deleted. |
| `Quantity`, `UnitPrice`, `TaxCodeId`, `ExpectedOn`, `ServiceTo`, `PaymentTermDays`; `Splits` | as above; `trade.PurchaseContractChangeSplit` | Empty = as before. At least one is needed. `Quantity` is the new total. |

**A new quantity on a line with split rows** (§5). On every day from `From` on, rows that state quantities add up to the
quantity in force. So what a new quantity needs depends on the rows that hold then:

| Rows in force | On the change |
|---|---|
| a single row | Nothing. The row takes the new quantity by itself. |
| several, by amount | Nothing. They keep their proportion. |
| several, by quantity | New `Splits` are needed, else closing refuses with `Trade.SplitNotWhole`. |

**Example —** 2,000 boxes are split 1,000 and 1,000 over two centers. A change to 2,400 has to say how many each of them
gets.

**An end** has `Reason`, nvarchar(500), in its header. It is needed. The rows in `Ends`, of `PurchaseContractEndLine`,
have `PurchaseCardId` and `LastDay`, both needed. `LastDay` is a date, the last day that counts.

**For the list** the header has `[Derived]` columns. All but `Total` are empty when the rows differ:

| Column | Step | What it holds |
|---|---|---|
| `PurchaseCardId` | all | the purchase of the rows. When closing opens the card, it fills in this column too |
| `Total` decimal(19,4) | `Start` | the total with tax |
| `From` | `Change` | first day of the new terms |
| `LastDay` | `End` | the last day |

### 4.2 What closing writes

Closing writes the terms of contracts, changes and ends to one table, `trade.ContractTerm` → `trade.ContractTerms`, with
one row for each line. It has no stack. Vouchers read terms only here. So a contract that is open for changes keeps its
last closed terms until it is closed again, and nobody sees what is still being typed.

| Column | What it holds |
|---|---|
| `TradeCardId` | the purchase or sales card |
| `DocumentId`, `Step` | the voucher that wrote the row, and its step |
| `LineType`, `LineId` | the line that wrote the row: its entity name, varchar(128), such as `trade.PurchaseContractChangeLine`, and its Id |
| `ContractLineId` | the contract line that the terms belong to: on a start the same line, on an end empty |
| `Ordinal` | the place of the line in its voucher |
| `From` | first day of the terms; for a start, the date of the contract |
| `LastDay` | the last day, of an end |
| `CurrencyId`, `PaymentTermDays`, and the columns of a line from `ItemId` on | as on the vouchers |
| `Shares` | JSON of the split rows of the line |

- **Unique:** (`LineType`, `LineId`); (`TradeCardId`, `ContractLineId`, `From`) where `Step = 'Change'`; (`TradeCardId`)
  where `Step = 'End'`.
- **Indexes:** (`TradeCardId`) with all columns but `Shares`; (`DocumentId`).
- **Ids of lines have no foreign key,** neither here nor in a change (§4.1), because a line may be deleted while its
  contract is open for changes. Closing the contract judges whether a change still needs the line.
- **Closing** opens the new cards and puts each into its lines, in place of the name. Then it writes the rows. This
  happens in `OnCloseAsync` (spec 0041 §5.4).
- **Closing again** replaces the rows. **Canceling** removes them, but no card.
- **The lock.** Closing and canceling take `gl.posting`, and judge the refusals below again under it.

**The terms on a day** are the start, then each change with `From` on or before that day, in order of `From`. For each
field the last filled value holds. The start holds also for days before the contract, because work often begins before
the contract is written.

**Example —** `PC-0001` of 1 January 2026 agrees on 2,000 boxes at 4.00. The change `PC-0002` raises the quantity to
2,400 from 5 October, and the end `PC-0004` sets the last day to 31 December.

| Day | Terms |
|---|---|
| 4 October 2026 | 2,000 at 4.00 |
| 5 October 2026 | 2,400 at 4.00. The change names no price, so the price of the contract holds |
| 1 January 2027 | none: the last day has passed |

**`POST trade-terms/get`** (`Mutation = false`) answers the terms of contract lines on a day. The page of a change shows
them (§10.2). The request has `documentType`, and needs `Read` on that type. It asks in one of two ways:

- **By supplier or customer** (`counterpartyId`, `search`, `at`, `skip`): the lines that a new change may name. They
  belong to contracts in force, on cards that are not closed and have no end in force. They come by contract and line,
  50 at a time.
- **By line** (`lines`, each with `contractLineId` and `at`): these lines, each on its own day.

Each row has the contract line with its contract, `ordinal`, trade card, currency, item and text, and all terms that a
change may change. The terms of the document that `exceptDocumentId` names are left out. So are contracts that the
caller may not read.

**Refusals.** Closing checks that the terms of a card stay clear:

| Refused at closing | Code, arguments | Text |
|---|---|---|
| the card is of another supplier or customer | `Trade.WrongCard`: `card` | that of spec 0052 §4.3 |
| one contract line and day twice in a change; one card twice in an end | `Trade.LineTwice`: `what`, `line` | "This purchase is on line 1 already." |
| a line of a change without a new term | `Trade.NothingChanges` | "Nothing changes here. Fill in at least one term." |
| another change in force has the same contract line and `From` | `Trade.ChangedTwice`: `document`, `from` | "PC-0002 already changes this line from 5 Oct 2026." |
| a line of a change that names no line of a contract in force; the end of a card without a contract in force | `Trade.NoContract`: `card`, `step` | "No contract in force has this line."; on an end "PUR-0047 has no contract." |
| on a card with an end in force: another end, a contract or change that is closed for the first time, or one closed again with a new line | `Trade.EndedAlready`: `document`, `lastDay` | "The contract ends on 31 Dec 2026, with PC-0004." After that day: "ended". |
| a contract line is deleted, or gets another card or item, while a change in force names it | `Trade.TermsInUse`: `documents`, `more` | "PC-0002 changes this line. Its purchase and item must stay." |
| the last contract line of a card with an end in force is deleted, or gets another card | `Trade.TermsInUse`, as above | "PC-0004 ends the contract of this purchase. Keep a line for it, or cancel PC-0004 first." |
| the contract has another currency than one of its cards | `Trade.CurrencyDiffers`: `currency`, `expected` | "This purchase is in AED." |
| the unit of a line does not convert to that of its item (spec 0045 §6) | `Gl.Units.MeasureDiffers`: `from`, `to` | "KM cannot be converted to WORKDAY." |
| after a change, split rows by quantity do not make the quantity on some day (§4.1) | `Trade.SplitNotWhole`: `from`, `rows`, `line` | "The rows make 2,000 of 2,400." |

- **Quantities, amounts and service dates** are checked as in spec 0055 §4.4.
- **Canceling a contract** is refused while a change in force names one of its lines, or an end in force one of its
  cards. The code is `Trade.TermsInUse` too: "PC-0002 stands on this contract. Cancel it first."
- **Canceling a change or an end** is never refused. Papers that used the terms keep their prices.
- **An end** stops proposals after `LastDay`. It closes no card and moves no money. A mistake in an older contract or
  change can still be corrected: it is opened and closed again.

### 4.3 Price lists

A price list states sales prices for a time, for one customer or for everybody. `trade.PriceList` (prefix `PL`) is a
document that posts no entries. Its columns are nullable, and `[Tracked]` except `Text`.

| Column | Type | Rules |
|---|---|---|
| `CustomerId`; `CurrencyId` | int → `gl.Customer`; `gl.Currency` | Empty = every customer. The currency is needed. |
| `From`, `To` | date | `From` is needed. `To` is `[ExclusiveEnd]`, empty without an end, and after `From`, else `Dated.EndBeforeStart` (spec 0039 §3.4). |
| Lines: `ItemId`, `UnitId`, `UnitPrice`; `Text` | int, int, decimal(19,6); nvarchar(500) | All are needed but `Text`. The price is before tax, for one unit. An item and unit may stand on one line only, else `Trade.LineTwice`. |

**The price on a day.** A list counts on a day when it has begun by then, and its last day, if it has one, has not
passed. Of the lists that count, the one with the latest `From` gives the price. A customer's own lists come first
(§4.4).

- **Two lists must not compete.** This rule holds for two lists of the same customer, and for two lists for everybody.
  They may not price one item, unit and currency from the same day. The later one may not begin before the stated end of
  the earlier one.
- **So a promotion fits into a list without an end.** While it lasts, its `From` is the latest. After its last day the
  price of the list without an end holds again.
- **Closing refuses** with `Trade.PriceTaken` (`priceList`, `items`, `from`, `to`), once for each earlier list: "PL-0001
  already has a price for 12 of these items, from 1 Jan 2026 to 31 Dec 2026." It compares under the company lock
  `trade.prices`.
- **A unit that does not convert** to that of the item is refused at closing too, as on a contract (§4.2).

**Closing writes** one row per line to `trade.Price` → `trade.Prices`, a table without a stack. Vouchers read prices
only here, so a list that is open for changes keeps its last closed prices.

- **Columns:** `PriceListId`, `CustomerId`, `CurrencyId`, `ItemId`, `UnitId`, `From`, `To`, `UnitPrice`.
- **Keys:** unique (`CustomerId`, `CurrencyId`, `ItemId`, `UnitId`, `From`); index (`PriceListId`).
- **Closing again** replaces the rows, and canceling removes them.

### 4.4 What is proposed on a voucher

While somebody enters a voucher, Tellma proposes what the contract, the price lists and the earlier papers already say:
price, quantity, unit, tax code and due date. "Take over" on a voucher proposes whole lines, for whatever is open. One
service answers both:

```csharp
public interface ITradeProposals // scoped; one query for a whole voucher
{
    Task<TradeProposal> ProposeAsync(TradeProposalRequest request);
}
public sealed record TradeProposalRequest(TradeSide Side, bool ForInvoice, // else for a delivery
    DateOnly Date, int CounterpartyId, int? TradeCardId, int? CurrencyId,
    int? DocumentId, // the voucher itself: what its last closing wrote is left out
    IReadOnlyList<LineAsk>? Lines); // null: whatever is open
public sealed record LineAsk(int? TradeCardId, int? ItemId, decimal? Quantity, int? UnitId, DateOnly? ServiceFrom,
    DateOnly? SupplyDate);
public sealed record TradeProposal(int? CurrencyId, DateOnly? DueDate, IReadOnlyList<LineProposal> Lines);
public sealed record LineProposal(int? Index, // which LineAsk it answers, from 0; null: a line for what is open
    int? TradeCardId, int? ItemId, int? CurrencyId, decimal? UnitPrice, PriceSource? Source, int? SourceDocumentId,
    int? UnitId, int? TaxCodeId, decimal? ToDeliver, decimal? ToInvoice, decimal? Accrued, DateOnly? AccruedFrom,
    DateOnly? AccruedTo, IReadOnlyList<SplitRow> Splits);
public enum PriceSource { Contract, CustomerPrice, GeneralPrice }
```

A line is named by its place in the request, because a line that was just typed has no Id yet.

**Unit price.** The first source that has a price for the item, unit, currency and day of the line gives it (the day is
explained below):

1. the contract of the trade card;
2. on a sale, a price list of this customer;
3. on a sale, a price list for every customer.

When none has a price, the user types it. The picture names each source by its `PriceSource`:

```mermaid
flowchart TD
    A{{"Has the contract<br/>of the card a price?"}} -->|"yes"| C["Contract"]
    A -->|"no, a sale"| N{{"Has a list of<br/>this customer one?"}}
    A -->|"no, a purchase"| U["The user types it"]
    N -->|"yes"| P["CustomerPrice"]
    N -->|"no"| G{{"Has a list for every<br/>customer one?"}}
    G -->|"yes"| Q["GeneralPrice"]
    G -->|"no"| U
```

**Example —** a box of paper costs 25.00, and 23.00 for Noor Stores from 1 March to 30 June. One sales card of Noor
Stores has a contract at 22.50.

| Sale to Noor Stores | Price | Source |
|---|---:|---|
| on 10 February | 25.00 | the list for every customer |
| on 10 March | 23.00 | the list of Noor Stores |
| on 1 July | 25.00 | the list for every customer |
| on the card with the contract | 22.50 | the contract |

- **A typed price always stands.** A proposed one names its source in its hint (spec 0042 §6.5): "Proposed: contract
  PC-0005", "Proposed: price list PL-0001".
- **Units** are never converted for a price. For a line without a unit, or with one that does not convert to the item's,
  each source is asked for a price in the item's own unit first, then in any other that converts to it. The line takes
  the unit of the price found, and without a price the item's own.
  - So a contract for 200.00 per `HOUR` counts before a price list per `MIN`, also when the item's own unit is `MIN`.
  - A contract line or a price in a unit that does not convert to the item's is passed over. This happens when the item
    got another unit after the contract or the price list was closed (spec 0045 §7).

**The day of a line.** The contract and the price lists answer with what holds on this day. It is the first of these
that exists:

1. the first day of its service;
2. on an invoice, for units that are accrued: the day on which they came;
3. its supply date;
4. the document date.

- **Example, a service —** it costs 1,000 a month until 30 April, and 1,100 from 1 May. An invoice of 28 April for May
  proposes 1,100. A delivery of 31 May that also reports April proposes 1,000 on its line for April.
- **Example, goods —** they come on 20 March at an agreed 100.00, and a change sets 90.00 from 1 April. An invoice of 10
  April proposes 100.00, whether its line is typed or taken over.

**An item on several contract lines.** Each delivery may have its own contract line, with a price of its own. The
contract lines of an item then form a queue, by the date of the contract, its number and the order of its lines.
Deliveries use up the queue from the front, in the order of their days. Invoices use up the same queue, counted apart.
So the next delivery goes on where the deliveries have stopped, and the next invoice where the invoices have stopped.

**Example, three deliveries —** `PC-0003` has three lines of 10 `PALLET` at 100.00, and a change sets line 2 to 14 at
90.00 from 1 April. 10 come on 3 March and 14 on 12 April. On an invoice of 20 April "Take over" shows three rows:

| Units | Quantity | Price |
|---|---:|---:|
| came on 3 March | 10 | 100.00 |
| came on 12 April | 14 | 90.00 |
| still to come | 10 | 100.00 |

An invoice for what came takes the first two, and bills 2,260.00.

- **When the queue is used up,** its last line holds.
- **The quantity of a contract line** is that in force on the document date, or on the last day of the contract when
  that is earlier. A line without one counts as 1 here.
- **Several voucher lines** with the same item use up the queue one after the other, each by its `Quantity`.
- **One voucher line has one price,** that of its first units. So `ToDeliver`, `ToInvoice` and `Accrued` stop where the
  price changes. The user enters another line for the rest, and also when the price changes during a service.
  - **Example —** 10 units are left at 100.00, and 14 at 90.00. One line gets the price 100.00, with 10 as its
    `ToInvoice`. The 14 need a line of their own.

**The other values**

- **Due date.** It is the invoice date plus the payment days: those of the contract, else those of the supplier or
  customer. Without any it stays empty.
  - The payment days of a contract are those in force on the invoice date, or on its last day when that is earlier. When
    several lines of a card differ, the newest `From` counts.
- **Quantity on an invoice** (`ToInvoice`): what was ordered, or delivered when that is more, less what was invoiced.
- **Quantity on a delivery** (`ToDeliver`): what was ordered, or invoiced when that is more, less what came.
- **What was ordered** counts only while the day of the line is not after the last day of the contract.
- **Accrued days.** `AccruedFrom` and `AccruedTo` are the first and last day of what is `Accrued`: of its service, else
  the days on which it came.

**"Take over"** sends a request without `Lines`. The answer has every item with something to invoice, or on a delivery
with something to deliver.

- **It looks** at the trade card given, else at the open purchases or open sales of the counterparty (§3).
- **Units of an item** that follow each other with the same price, unit and tax code are one `LineProposal`. The next
  one begins where one of these changes.

**`POST trade-terms/propose`** (`Mutation = false`) gives the same answers to pages and assistants. In place of `side`
and `forInvoice` its request has `documentType`, and needs `Save` on that type.

### 4.5 When a voucher differs from the contract

Another price than agreed may be a mistake, or it may be right. So closing a delivery or an invoice warns and does not
refuse. It compares by the rules of §4.4: the units of a voucher line use up the queue of contract lines, at the terms
of their day.

The code is `Trade.NotAsAgreed`. Its argument `lines` has `line`, `reason`, `agreed`, `actual`, `contract`, `units`,
`quantity` and `unit` for each line that differs. `unit` is the code of the unit of the quantities, such as `BOX`, and
null when there is none.

| `reason` | Text |
|---|---|
| `price` | "The price is 52.00. The contract PC-0005 says 50.00." |
| `quantity`; `agreed` is what the contract leaves | "14 BOX were received. Only 12 were still to come." On an invoice: "14 BOX are invoiced. Only 12 were still to invoice." |
| `lastDay`; `actual` is the last day of a service, else that of the delivery | "15 Jan 2027 is after the last day of the contract PC-0001, 31 Dec 2026." |

- **The price** is compared only when the line has the currency and the unit of the contract line.
- **When it differs for some units only,** the text counts them, as `units` of the `quantity`: "The price is 100.00. The
  contract PC-0003 says 90.00 for 14 of these 24."
- **The quantity** is compared only when every contract line of the item has one.

## 5. Split rows

One purchase line may be for several centers, employees or sales. Its *split rows* say who bears which part of the cost.

```csharp
public abstract class SplitEntity : ChildEntity; // the leaf adds [ParentKey] LineId
[NotMapped, MaxChildren(200)] public List<TSplit>? Splits { get; set; } // on the line
public sealed record SplitRow(int? CenterId, int? EmployeeId, int? SalesCardId, decimal? Quantity, decimal? Amount,
    DateOnly? From); // the same without a table; Splits.ToRows() gives them
```

| Column | Type | Null | Rules |
|---|---|---|---|
| `Ordinal` | int | no | `[ReadOrder]`: the order of the rows |
| `CenterId` | int → `gl.Center` | yes | a lowest center (spec 0045); needed as below |
| `EmployeeId` | int → `gl.Employee` | yes | for whom: a named one, else `Gl.Cards.NamedOneNeeded` (spec 0044 §9) |
| `SalesCardId` | int → `trade.SalesCard` | yes | the sale that it is a cost of |
| `Quantity`; `Amount` | decimal(19,6); decimal(19,4) | yes | in the unit of the line; before tax |
| `From` | date | yes | first day on which the row counts; empty = from the start, on a change of a contract from its `From` |

**What the rows must say**

- **Quantity or amount.** The rows of a line all have quantities, or all amounts. The split window (§10.4) starts with
  quantities for goods and amounts for services, and the user may switch. The server accepts either.
- **They add up.** Rows with one `From` add up to the line exactly, else Save refuses with `Trade.SplitNotWhole`
  (`from`, `rows`, `line`): "The rows make 56 of 60."
- **A single row** needs no figure. Save gives it that of the line: the quantity of goods, the amount of a service.
- **Shares** are rounded with `largest-remainder` (spec 0048 §5.1).

**What they do to the entries.** A delivery posts one cost entry for each row in force on its day. The entries for
payable, tax, accrued and advance stay whole.

**When they are needed**

- **On the first paper** of a card and item, whether it is a delivery or an invoice. An invoice needs them also when it
  makes an advance, although the advance itself stands on the top center (spec 0045 §3.2).
- **Not for a cost on the balance sheet,** as when the purpose of the item leads to "Equipment". That entry takes the
  top center and leaves out every detail that its GL account forbids. Rows that then look alike become one entry.

**The rows of a delivery** come from the contract as it is on that day, else from the paper entered first. The user may
change them.

- **By quantity** they are filled in when all that is to come arrives, or when only one row is in force.
  - With any other part delivery Tellma cannot know whose goods came. These rows then stay empty beside the column "To
    come", and closing needs them.
  - The same holds while they do not make the quantity in force, as after a change was canceled.
- **By amount** they take the proportion of the rows in force on the day of the delivery.
- **A change of mind reaches only what has not arrived.** The user adds rows with a later `From` on the contract or the
  first paper, or changes the delivery.
- **Goods that go back** leave the rows that they came to, last ones first.

**Example 1, a part delivery —** 10 books are bought, 5 for `SHOP-DXB` and 5 for `WH`. 6 arrive. The user types 5 for
`SHOP-DXB` and 1 for `WH`, so 4 are to come for `WH`.

**Example 2, another center from a day on —** 30 toners at 100 are for `WH`, and from 1 May for `SHOP-DXB`. 10 come in
March and 20 in May. `WH` bears 1,000.00, and `SHOP-DXB` 2,000.00.

## 6. Numbers of supplier papers

A supplier's paper that is entered twice is paid twice. So its number is compared with the numbers of that supplier's
earlier papers. The comparison uses the key of spec 0052 §3.2, which leaves out signs, leading zeros and the case of
letters.

| Entered before | Entered now, for the same supplier | Result |
|---|---|---|
| invoice `0123` | invoice `123` | the same number |
| invoice `XR-0078` | invoice `xr78` | the same number |
| invoice `1-15` | invoice `11-5` | the same key, although the numbers differ: a mark tells them apart |
| invoice `123`, canceled | invoice `123` | accepted: a canceled invoice blocks no number |
| invoice `CN-77` | credit note `CN-77` | accepted: credit notes are compared apart |

**A supplier's paper that bills two purchases** is entered as two invoices, one for each purchase, with the marks `A`
and `B`. The first shows as `123-A`.

The number is compared three times:

1. **When it is typed.** The page calls `POST invoice-cards/same-number` (`documentType`, `supplierId`, `number`,
   `documentId`; right `Save` on that type) and shows the invoices found: "Invoice 123 was entered on 5 March as
   PI-0012, 10,500.00. Is this another part of it? [Use mark B]". It fills in nothing by itself.
2. **At closing.** A check refuses with `Trade.InvoiceNumberTaken`: "PI-0012 has this number. For another part of the
   paper, use mark B." The mark offered is always the first free one.
3. **In the database.** When two users close at once, the unique index refuses the second one, without naming the first.

Credit notes have a check of their own (spec 0054 §6).

## 7. Delivered against invoiced

This is the engine. For each trade card and item it makes one comparison: how much was delivered, and how much invoiced.
Every paper first states its lines as moves (§7.1, §7.2). The division compares them (§7.3), and its result becomes
entries (§7.4).

### 7.1 Moves

**`trade.CardMove` → `trade.CardMoves`** has a row for each line of a paper that delivered or invoiced something. The
table has no stack, and only one writer:

- **Closing** replaces the rows of the document, in the posting batch. **Canceling** removes them. While a paper is open
  for changes, its rows stay as the last closing wrote them.
- **When a document is closed again and no entry is worked out** (spec 0049 §5.2), `Ordinal`, `Text` and `ExpectedOn`
  are still written anew.

| Column | Type | Null | Rules |
|---|---|---|---|
| `TradeCardId`, `DocumentId` | int → `gl.Card`; `core.Document` | no | |
| `LineType`, `LineId` | varchar(128); int | no | the line that delivered or invoiced, or the row of a prepayment taken off (§8): its entity name, such as `trade.PurchaseReceiptLine`, and its Id. No foreign key |
| `Ordinal` | int | no | the place of that line in the document |
| `Kind` | varchar(9) | no | `Delivered`, `Invoiced`, `Prepaid` (§8) |
| `On` | date | no | the day it happened, whatever month it is posted in |
| `ItemId` | int → `gl.Item` | yes | empty for `Prepaid` |
| `CurrencyId` | int → `gl.Currency` | no | |
| `Quantity`; `Amount` | decimal(19,6); decimal(19,4) | yes; no | in the item's unit; before tax. Negative = returned or credited |
| `TaxCodeId`; `Tax` | int; decimal(19,4) | yes | as billed |
| `TaxInCost` | decimal(19,4) | no | tax that is not recovered; joins the cost |
| `InvoiceCardId` | int → `trade.InvoiceCard` | yes | the invoice billed or credited, or the prepayment invoice |
| `OfLineType`, `OfLineId` | varchar(128); int | yes | on a memo: the invoice line that it credits |
| `LowersPrice` | bit | no | on a memo: whether it only lowers the price |
| `LineQuantity`, `LineUnitId` | decimal(19,6); int → `gl.Unit` | yes | billed or credited, in the unit of the line |
| `Text`; `UnitCode` | nvarchar(500); nvarchar(20) | yes | of an invoice line, as printed, for its credit memos |
| `ServiceFrom`, `ServiceTo` | date | yes | of a service; when an invoice reports a month of it, the days in that month |
| `ExpectedOn` | date | yes | of an invoice line: when its units should come (§7.2) |
| `Shares` | nvarchar(max) | yes | `[JsonColumn]`: the split rows |

**Indexes**

- (`TradeCardId`, `ItemId`, `On`) with all columns but `Text`, `UnitCode` and `Shares`. `Shares` is read only for a
  paper with something still to come.
- (`DocumentId`), and (`InvoiceCardId`, `Kind`) where filled.
- Other references have `Index = false`.

**Quantities and prices**

- **Unit.** `IUnitConverter` turns every quantity into the item's unit, in one call per document (spec 0045 §4.3).
- **Goods** need a quantity.
- **A service** may have none, except one that is done `OverTime` (over a period, such as a rent, spec 0045 §5.1) and
  has another unit than `MONTH`. An empty quantity counts as 1, or as −1 with an amount below zero. On a credit it
  follows from the amount (§9.1).
- **Part of a service.** When a paper covers only half of a service, the user types the quantity 0.5. Tellma does not
  work it out from the amount, because a smaller amount may also be a lower price.
- **One line for several deliveries** of a service has their number as its quantity: 2 for cleaning that was received
  in March and again in April. Without a quantity the line bills 1 of the 2, and the other one stays accrued. Closing
  asks when the amount of the line is above the amount of that one delivery (specs 0054 §4.2, 0055 §4.3).
- **A service by the month.** An item delivered `OverTime` in the unit `MONTH` counts the months of its period, a part
  month by its days.
- **A delivery** needs a price: the proposed one (§4.4), or an estimate that the user types.

### 7.2 The code contract

A document type takes part in the comparison by implementing `IDeliveryDocument`. Its method `ToMoves()` answers what
each line did, in moves that the factories of `TradeMove` make:

```csharp
public interface IDeliveryDocument // on a PostingDocumentEntity
{
    TradeSide Side { get; } int? CounterpartyId { get; } IEnumerable<TradeMove> ToMoves();
    static virtual string? OpensInto => null; // the member of T that Opened writes
}
public interface ICreditDocument : IDeliveryDocument // a credit memo
{
    int? CreditedCardId { get; } decimal Total { get; }
    WalletKind? Wallet { get; set; } CostDay? CostOn { get; set; } // closing writes the answers of the user here
    string? PaperNumber => null; DateOnly? ReceivedOn => null; // for the tax facts; a purchase only
}
public enum CostDay { Delivery, Memo } // §9.1
public sealed record CostOfEarlierYearAnswer([property: Required] CostDay? CostOn);
public sealed record TradeMove // made by one of these; what they take, and Kind, is get-only
{
    // line: the line of the document itself, also when it has no Id yet
    public static TradeMove Delivered(DocumentLineEntity line, int? tradeCardId, int? itemId, int? currencyId,
        decimal? net);
    public static TradeMove Invoiced(DocumentLineEntity line, int? tradeCardId, int? itemId, int? currencyId,
        TaxLine tax);
    public static TradeMove Credited(DocumentLineEntity line, string? invoiceLineType, int? invoiceLineId,
        decimal? net, decimal? tax); // the opposite of Invoiced
    public static TradeMove Prepaid(DocumentLineEntity line, int? tradeCardId, int? currencyId, TaxLine tax);
    public static TradeMove TakenOff(DocumentLineEntity line, int? prepaymentCardId, int? taxCodeId, decimal? net,
        decimal? tax); // the opposite of Prepaid; line: the row of §8
    // each { get; init; }: DateOnly? On (null = the document date; with TakesBack, the days of the delivery);
    // DateOnly? SupplyDate, ServiceFrom, ServiceTo, ExpectedOn; decimal? Quantity; int? UnitId;
    // string? Text, UnitCode; bool Delivers (an invoice line); bool LowersPrice, TakesBack (a credit, §9.1);
    // int? CounterpartyId (null = that of the document); IReadOnlyList<SplitRow>? Splits;
    // string? CardKey: lines without a card and with one key share a new one; Action<int>? Opened: takes its id;
    // Action<EntryDraft>? Set: of the cost or revenue entry
}
public class DeliveryPosting<T> : PostingRule<T>, IEnlists<PurchaseCard>, IEnlists<SalesCard> // may open a card, §3
    where T : PostingDocumentEntity, IDeliveryDocument;
public class BilledPosting<T> : InvoicePostingRule<T>, IEnlists<PurchaseCard>, IEnlists<SalesCard>
    where T : PostingDocumentEntity, IDeliveryDocument, IInvoiceDocument;
public class CreditPosting<T> : PostingRule<T> where T : PostingDocumentEntity, ICreditDocument;
public interface IDeliveryBalance // scoped; T is an IDeliveryDocument
{
    void Ask<T>(PostingLoad load, IReadOnlyList<T> documents);
    TransactionBuilder New<T>(PostingContext context, T document, TransactionShape shape); // §7.4
    Task<IReadOnlyList<CardPosition>> PositionAsync(IReadOnlyList<int> tradeCardIds, DateOnly? at = null);
    Task<IReadOnlyList<PrepaymentLeft>> PrepaymentsAsync(IReadOnlyList<int> tradeCardIds, int? exceptDocumentId = null);
    Task<IReadOnlyList<CreditableLine>> CreditableAsync(int invoiceCardId, int? exceptDocumentId = null);
}
public sealed record CardPosition(int TradeCardId, int ItemId, int CurrencyId, int? UnitId, decimal? Ordered,
    decimal Delivered, decimal Invoiced, decimal Accrued, decimal Advance, DateOnly? ExpectedOn,
    IReadOnlyList<RowPosition> Rows);
public sealed record RowPosition(SplitRow Row, decimal? Bought, decimal? Received, decimal? ToCome);
public sealed record PrepaymentLeft(int PrepaymentCardId, int? TaxCodeId, decimal TaxRate, decimal Net, decimal Tax);
public sealed record CreditableLine(string LineType, int LineId, int Ordinal, int? ItemId, string? Text, int? UnitId,
    string? UnitCode, decimal? BilledQuantity, decimal BilledNet, // before anything was credited or taken off
    decimal? Quantity, decimal Net, decimal Tax, // what is left. Both quantities are in the unit of the line
    int? TaxCodeId, decimal TaxRate, int? PartyId, string? PartyName, string? PartyTaxNumber, // as billed
    DateOnly? DeliveredOn); // the last day on which the invoice itself reported the delivery
```

**Registration.** `DeliveryDocument<T>()` replaces `PostingDocument` and picks the rule by the interfaces of the type. A
second argument names another rule, a third the service.

| The type is also | Rule | What the registration adds | What the rule calls |
|---|---|---|---|
| nothing more | `DeliveryPosting<T>` | – | `New` |
| an `IInvoiceDocument` | `BilledPosting<T>`, an `InvoicePostingRule<T>` | `InvoiceDocument`, with its argument `prepayment` (spec 0052 §7.1, §7.6) | `New` and `Owe` |
| an `ICreditDocument` | `CreditPosting<T>` | the extra `settlement` (spec 0052 §9.1) | `ISettlement.Ask`, `New`, `FreeExcess` with −`Total` and `Wallet`; it adds the entry `trade-credited`, and calls `ClearRest` (§9.1) |

- **Each rule declares the shapes** of both sides (§7.6).
- **`New`** adds the parts that correct other papers and opens `main`. It fills `main` with the entries of this paper,
  tax included. It also names the lines on each entry (§7.4).
- **What closing stores.** The three rules have `OpensInto` among their `Writes` (spec 0049 §3.2), so closing stores the
  Id of a card that it opens. `CreditPosting<T>` also has `CostOn` and `Wallet` there, for the answers to
  `Trade.CostOfEarlierYear` (§9.1) and `Trade.FreedMoney` (`KeepIn`, spec 0052 §11.2).
- **A voucher with several suppliers** opens its invoice cards and adds its payables itself, in a rule derived from
  `DeliveryPosting<T>` (spec 0054 §8).
- **A credit** takes card, item, unit and currency from its invoice line.
- **A negative delivery** needs no amount: the units leave at the value at which they came.

**Tax lines.** The rules state the tax of each line in a `TaxLine` (spec 0048 §9.3):

- **On every line** an empty party is that of the counterparty. The tax fact takes item, quantity, unit and service
  dates from the move, in the unit of the line.
- **For a credit** tax rate and party come from the tax fact of the invoice line. Supply date and paper date are the
  date of the memo. On a purchase, `PaperNumber` and `ReceivedOn` are those of the memo.
- **For a prepayment taken off** base, tax and rate are those of its row. Supply date, paper and party come from the
  invoice line with the same tax code: from the `TaxLine` of its `Invoiced` move. Of several such lines, the one with
  the latest supply date counts.
  - **Example —** an invoice has two lines at 5%, supplied on 15 and on 31 March. A row that takes off a prepayment at
    5% gets 31 March.
  - Without such a line they come from any other one, with the document date as supply date.
- **For a prepayment given back** by a memo, dates, number and party are like those of a credit (specs 0054 §3.4, 0055
  §5.2).

**The days of a delivery on an invoice.** An invoice line with `Delivers` reports its delivery itself.
`DeliveryDay.Of(item, invoiceDate, supplyDate, from, to)` answers the days of this delivery, each with its share:

| Item (`Delivery`, spec 0045 §5) | Delivered |
|---|---|
| `AtPoint` | on the supply date, else the invoice date |
| `OverTime`, each month up to that of the invoice | on the last day of the period in that month, or the invoice date when that is earlier |
| `OverTime`, later months | not with the invoice: an advance, and a delivery reports each |

Months weigh as in spec 0048 §5.1. The quantity is split over them with `running-share`, at six decimals: each share is
the rounded running total, less the shares before it. So 100.00 over three equal shares is 33.33, 33.34 and 33.33.
Example 2 of spec 0054 §4.3 shows a telephone bill from 15 March to 14 April.

**The day on which the next units should come** is `ExpectedOn` of a `CardPosition`, for each card and item:

- With a contract it is the earliest day of its lines with something still to come (§4.4), by the terms in force on
  `at`.
- Without such a day it is the earliest one of the invoice lines whose units are still an advance.
- When nothing is to come, or no line has a day, it is empty.

**Example —** three deliveries are agreed for 1 March, 1 April and 1 May, and only the first one came. On 10 April
`ExpectedOn` is 1 April, "9 days late" (§10.3).

### 7.3 The division

The division decides what is accrued and what is an advance. It follows from the moves alone, so papers may be entered
in any order. The picture shows how one unit on a trade card moves between four states:

```mermaid
flowchart TD
    B["Neither delivered<br/>nor invoiced"] -->|"delivery"| Accrued["Accrued:<br/>delivered only"]
    B -->|"invoice"| Advance["Advance:<br/>invoiced only"]
    Accrued -->|"return"| B
    Advance -->|"credit"| B
    Accrued -->|"invoice"| Both["Delivered<br/>and invoiced"]
    Advance -->|"delivery"| Both
    Both -->|"credit"| Accrued
    Both -->|"return"| Advance
```

**In which order moves are taken**

1. What one line delivers and invoices on the same day is matched with itself first.
2. The rest is taken day by day.
3. Within a day come deliveries, then invoices, returns, and credits. Among equals the document with the lower Id comes
   first, then the line with the lower Id. So lines that change places change nothing. What has no Id yet comes last, in
   the order of the lines.

**What a move meets.** A delivery and an invoice meet their own line first, then the oldest units. A return and a credit
take the units that came last:

| Move | First | Then |
|---|---|---|
| Delivery | takes units invoiced before, at the price of that invoice: out of its **advance** | the rest is **accrued**, at the delivery's own price |
| Invoice | takes accrued units. These deliveries take the price of the invoice | the rest is an **advance**, naming the invoice card |
| Return, a negative delivery | takes accrued units, last ones first | then invoiced units, last ones first: an **advance** again |
| Credit | takes units of its invoice line that have not come: out of the **advance** | then units that came, last ones first: **accrued** again, at the same price |
| Credit that lowers the price | falls equally on the units of the line not credited yet: out of the **advance** for those that have not come | for those that came, the cost falls on the day of the delivery |

**Example —** 8 units are accrued, and an invoice for 10 comes. It takes the 8, and the other 2 are an advance. A
delivery of 2 takes them out of the advance again. §7.5 has the entries.

**Which units go back**

- **Last ones first** means the units that came last, and of units that came together those that were invoiced last.
  - **Example —** 5 units came on 3 March and 5 on 20 March, and one invoice billed all 10. 3 that go back are of those
    of 20 March, whether their memo comes before or after them.
- **A return on a memo** (`TakesBack`, §9.1) takes only units of its invoice line.
- **More returned than delivered** is refused with `Trade.NothingToReturn` (`item`, `left`): "Only 4 can go back", on a
  sale "come back". With nothing left it says "None of this was received on this purchase."
- **Never both.** What becomes accrued or an advance again meets the other at once, oldest first. The entries of this
  belong to the return or credit. So an item on a card never has accrued units and an advance side by side.

**The price of a unit**

- **It is its share of the line,** after discounts and with `TaxInCost`, by `running-share` (§7.2). A price that differs
  changes the cost of the delivery, on the delivery's own day.
- **Units that a memo credited** keep the price of that memo, also when the invoice is closed again with another price.
  What the line then bills, less all that was credited on it, is spread in the same way over its other units.
  - **Example —** 10 units at 100 are invoiced, and a memo credits 3 of them, 300. The invoice is closed again at 50 a
    unit, so it bills 500. The 3 units stay at 100, and the other 7 cost 200 together.

### 7.4 Entries, and papers that come late

A paper that arrives late, is changed or is canceled may change the division of other papers. It opens and reverses none
of them. Instead it books correcting transactions for them (spec 0049 §6).

1. **What is wanted.** The division runs with the new moves of this paper in place of its old ones. It gives the entries
   wanted for each paper, line and day.
2. **For every other paper,** the wanted entries are compared with what stands for it without this paper's entries
   (`StandingOf`, spec 0047 §6.5). A difference is one part, on the day of the move that it corrects. It has the key
   `division:<day>` and is booked for that paper (`AdjustedDocumentId`).
3. **For this paper** there are up to three kinds of part:
   - `main`, on its posting date, holds what is wanted for its own day.
   - `delivered:<day>` holds what it delivered on another day.
   - `division:<day>` takes back what other papers have corrected on this paper. Its new `main` has the right figures
     already, so these corrections would count twice ("The receipt is closed again" in §7.5).

The picture shows which part each wanted entry goes to. It leaves out what step 3 takes back:

```mermaid
flowchart TD
    M["Moves of the card, with the<br/>new ones of this paper"] --> D["Division: entries wanted<br/>per paper and day"]
    D -->|"of another paper"| S{"Equal to what<br/>stands without<br/>this paper?"}
    S -->|"yes"| N["Nothing"]
    S -->|"no"| X["Part division:day,<br/>booked for that paper"]
    D -->|"of this paper,<br/>on its own day"| A["Part main"]
    D -->|"of this paper,<br/>another day"| B["Part delivered:day"]
```

**How a correction is made**

- **What it takes back stays on its side,** the one on which the corrected paper booked it, as a negative amount. What
  it adds is an ordinary entry (spec 0049 §6).
  - **Example —** an invoice debited 10,000.00 to the advance. Now a receipt of 4,000.00 from before the invoice is
    entered. It takes that much out of the advance again: a debit of (4,000.00), not a credit (example 3 of §7.5).
  - **What is no correction** has ordinary entries only: goods that really arrive after the invoice, and credit memos
    (spec 0047 §8.3).
- **Each entry names its lines** (spec 0047 §3.2). `Line` is the line of this paper that causes it, and stays empty when
  several cause it together. In a part booked for another paper, `AdjustedLine` is the line there that it corrects.
- **A deleted line counts as no line.** It has no move, so nothing is wanted for it. What stands on it is compared in
  one sum with what stands without a line, and the entry that takes it back names no line.
  - **Example —** `PI-0057` corrected line 1 of a receipt by 400.00. The receipt is opened, line 1 is deleted and typed
    again, and the receipt is closed. It takes the 400.00 back without a line. The next paper of the card finds 400.00
    on the deleted line and (400.00) without a line, together zero, and corrects nothing.
- **The day in the name** of a part `delivered:<day>` or `division:<day>` is its event date (spec 0047 §1), and its
  posting date while that month is open.
- **What is compared** are amounts in the currency, debits less credits, and quantities. A difference in book value
  alone makes no part (§7.5).
- **The order of the parts** is that of their days. Each is built from the balance that the one before it left.
- **A cost that changes** keeps the GL account and every detail of its entries, also those that `FillCost` of spec 0054
  §3.1 set. The entries of the line share the difference by amount.
  - Only with `CostOn` = `Memo` are the service dates left out (§9.1).
- **When the paper is canceled,** the extension `DeliveryCorrections<T>` does the same without moves of this paper.
- **A closed month** moves the posting date of a part to the first open day, never before that of the paper. Its event
  date stays. The user has to agree (spec 0049 §4.3).
- **The declaration.** `Adjusts` names `IDeliveryDocument` (spec 0049 §6).

**What is left out or refused**

- **Only entries of the engine are compared:** those that an `IDeliveryDocument` booked, with a role of the delivery
  shape (§7.6), which is cost or revenue, accrued, or advance. So an entry that a posting extension adds (spec 0049
  §8.2) needs a role of its own.
- **What any other document put under a paper,** such as a cost that it moved to another center, is neither compared nor
  taken back. It also takes no share of a difference.
- **A loaded transaction** (spec 0047 §9) has no moves, and the comparison leaves it out.
- **A trade card** belongs to the counterparty of its move, else the line is refused with `Trade.WrongCard`.

**Two users at once.** What was read before the lock may have changed by the time the lock is taken. So the batch
compares again under it:

- `IsClosed` of each card;
- the count and the highest id of the moves, per card and item, per card without an item, and per prepayment invoice.
  Ids are drawn inside the insert (spec 0012 §7.3).

A difference is `moved`, and the posting is worked out again (spec 0037 §F.2).

### 7.5 Examples

Tax is 5%. The books are in AED.

**1. Received before invoiced, in parts, at another price.** 8 come at the agreed 1,000. The invoice is for 10 at 1,050.

| Day | Paper, part | Debit | Credit |
|---|---|---|---|
| 20 March | Receipt `PR-0021`: 8 at 1,000 | Cost 8,000.00 | Accrued expense 8,000.00 |
| 20 March | `PI-0057`, `division:20260320`, booked for `PR-0021` | Cost 400.00 | Accrued expense 400.00 |
| 10 April | `PI-0057`, `main` | Accrued expense 8,400.00, Supplier advance 2,100.00, VAT 525.00 | Trade payables 11,025.00 |
| 25 April | Receipt of 2 | Cost 2,100.00 | Supplier advance 2,100.00 |

The second row brings the 8 received to the price of the invoice, 8 × 50.00. When March is closed, it stands on 10
April. Had the invoice said 950, the row would take 400.00 back: a debit of (400.00) and a credit of (400.00).

**The receipt is closed again.** Later `PR-0021` is opened, gets another center and is closed. Its new `main` has the
price of the invoice. The 400.00 of `PI-0057` stays at the old center, because only `PI-0057` can reverse its own
entries. So `PR-0021` takes it back in a part of its own:

| Booked by, part | Cost, old center | Cost, new center |
|---|---:|---:|
| `PR-0021`, `main`, first closing | 8,000.00 | |
| `PI-0057`, `division:20260320` | 400.00 | |
| `PR-0021`, `main`, reversed | (8,000.00) | |
| `PR-0021`, `main`, second closing | | 8,400.00 |
| `PR-0021`, `division:20260320` | (400.00) | |
| **Balance** | **0.00** | **8,400.00** |

Each of these debits has a credit of Accrued expense with the same amount.

**2. A service without a quantity.** Its cost is estimated at the end of March, and the invoice says 100.00 more.

| Day | Paper, part | Debit | Credit |
|---|---|---|---|
| 31 March | Receipt: 1,000.00, estimated | Cost 1,000.00 | Accrued expense 1,000.00 |
| 31 March | Invoice, `division:20260331`, booked for the receipt | Cost 100.00 | Accrued expense 100.00 |
| 10 April | Invoice of 1,100.00 plus tax, `main` | Accrued expense 1,100.00, VAT 55.00 | Trade payables 1,155.00 |

**3. A late receipt.** `PI-0012` bills 10 at 1,000, which is an advance. A receipt of 4 is entered later, but it is
dated before the invoice.

| Day | Paper, part | Debit | Credit |
|---|---|---|---|
| 5 March | `PI-0012`, `main` | Supplier advance 10,000.00, VAT 500.00 | Trade payables 10,500.00 |
| 3 March | Receipt of 4, `main` | Cost 4,000.00 | Accrued expense 4,000.00 |
| 5 March | Receipt of 4, `division:20260305`, booked for `PI-0012` | Accrued expense 4,000.00, Supplier advance (4,000.00) | – |

The last row lets the invoice clear what the 4 had accrued. The advance is then 6,000.00, for the 6 that are to come.

**4. Foreign currency,** without tax. "1,000.00 EUR / 4,000.00" is an amount and its book value. 5 come at 200.00 EUR,
and the invoice says 220.00 EUR.

| Day | Paper, part | Debit | Credit |
|---|---|---|---|
| 20 March, rate 4.00 | Receipt of 5 at 200.00 EUR | Cost 1,000.00 EUR / 4,000.00 | Accrued expense 1,000.00 EUR / 4,000.00 |
| 20 March, rate 4.00 | Invoice, `division:20260320`, booked for the receipt | Cost 100.00 EUR / 400.00 | Accrued expense 100.00 EUR / 400.00 |
| 10 April, rate 4.10 | Invoice of 5 at 220.00 EUR, `main` | Accrued expense 1,100.00 EUR / 4,400.00, Exchange loss 110.00 | Trade payables 1,100.00 EUR / 4,510.00 |

Had the invoice come first and the goods on 20 April, at 4.15, the cost would be 4,510.00: an advance keeps the value of
its invoice.

**The rules behind the book values**

- **What leaves** accrued, advance or prepayment takes its share of the balance (`FromBalance`, spec 0048 §6.4). That
  balance is one row per GL account, trade card, invoice card, item and currency, added up over the roles.
- **An accrual cleared at another rate** leaves a realized gain or loss (spec 0048 §6.5), such as the 110.00 of
  example 4.
- **Cost and revenue** take `Rest`, what the other entries leave (spec 0048 §6.5), in a transaction that takes from an
  advance or a prepayment. Else they take the day's rate. A changed price has the rate of the delivery's day.
- **An estimate in another currency** than the invoice is replaced by the invoice's price on the delivery's day.
- **The order of entry** shows in the book value only. 1,000.00 EUR is accrued at 4.00, then as much at 4.20. An invoice
  of 1,000.00 EUR clears 4,100.00 when it is entered after both, and 4,000.00 between them.

**When something goes back**

- **What goes back** takes its share of the book value at which it came, less what went back before: `FromBalance` over
  the entries that `StandingOf` answers for it. This holds for the cost or revenue of units that go back, and for a
  prepayment that a memo gives back.
- **What becomes accrued or an advance again** through a return or a memo takes `Rest`.

**Example, a prepayment given back —** a prepayment of 5,000.00 EUR, booked at 4.00, is taken off an invoice of
10,000.00 EUR at 4.10. A memo with `TakesBack` credits all of it. Its parts together post the opposite of the invoice,
so no gain or loss arises:

| Paper | Debit | Credit |
|---|---|---|
| Invoice | Cost 10,000.00 EUR / 40,500.00 | Supplier prepayment 5,000.00 EUR / 20,000.00, Trade payables 5,000.00 EUR / 20,500.00 |
| Memo | Supplier prepayment 5,000.00 EUR / 20,000.00, Trade payables 5,000.00 EUR / 20,500.00 | Cost 10,000.00 EUR / 40,500.00 |

### 7.6 Purposes and shapes

An entry finds its GL account through a *purpose* (spec 0046 §7). A *shape* says which entries a transaction may have
(spec 0048 §3). The chart of a company has rows for these purposes:

| Purpose (`TradePurposes`) | Label | Conditions | Section | The GL account asks for |
|---|---|---|---|---|
| `trade.cost`; `trade.revenue` | Purchases, expense or asset «المشتريات، مصروف أو أصل»; Revenue «الإيرادات» | center, item | Expense, Asset; Income | on the income side `Item`, and the trade card not forbidden; on the balance sheet nothing (§5) |
| `trade.accrued-expense`; `trade.accrued-income` | Accrued expenses «المصروفات المستحقة»; Accrued income «الإيرادات المستحقة» | card, currency, item | Liability; Asset | counterparty, trade card, `Item`, `ValueQuantity` |
| `trade.supplier-advance`; `trade.customer-advance` | Invoiced in advance by suppliers «المفوتر مقدمًا من الموردين»; Invoiced in advance to customers «المفوتر مقدمًا للعملاء» | the same | Asset; Liability | the same, and `InvoiceCard`. Optional: `ServicePeriod`, `Employee` |
| `trade.supplier-prepayment`; `trade.customer-prepayment` | Prepayment invoices of suppliers «فواتير الدفعات المقدمة من الموردين»; Prepayment invoices to customers «فواتير الدفعات المقدمة للعملاء» | card, currency | Asset; Liability | counterparty, trade card, `InvoiceCard` |

- **The key of a label** is as in spec 0046 §2, such as `Purpose_trade_supplier-advance`.
- **A prepayment and an advance** may share a GL account. Its `Item` and `ValueQuantity` are then optional.
- **An advance** has the service dates of its line, and the employee whom all its rows name. Neither splits the balance.

There are six shapes, three for each side. The second column is the entry for what is owed. The third lists the slots
that take any number of entries, on either side:

| Shape | One, or none when nothing is owed | Any, on either side |
|---|---|---|
| `trade.purchase-delivery`; `trade.sales-delivery` | – | `cost`; `revenue`; accrued; advance |
| `trade.purchase`; `trade.sale` | Cr `payable`; Dr `receivable` | the same, prepayment, `tax`, `trade-tax-taken-off` |
| `trade.purchase-credit`; `trade.sale-credit` | Dr; Cr `trade-credited` | the same |

- **Roles.** The last six purposes give the names of their roles, with a dash in place of the dot, such as
  `trade-accrued-expense`. `tax` stands on the side of the paper, and `trade-tax-taken-off` opposite (§8).
- **The parts** `delivered` and `division` use the delivery shape of their side.
- **Amounts below zero.** A part that is booked for another paper admits them in every slot (spec 0048 §3.2). The slots
  of the delivery shape have `MayBeNegative` as well, because a part `division` may also take back on this paper what
  another one corrected on it.
- **Exchange.** All six have `ExchangeUse.ValueOnly` (spec 0048 §6.3).
- **`TradeShapes.WithDivision(shape, side)`** adds these slots to another shape.

## 8. Prepayment invoices, taken off

A prepayment invoice bills part of a sale or purchase before delivery. The final invoice then states the full price,
takes off in rows what was billed ahead, and owes the rest.

**Example —** a purchase of 10,000.00 plus 5% is billed half ahead: 5,000.00 plus 250.00. The final invoice states
10,000.00 plus 500.00, takes off the 5,000.00 and the 250.00, and owes 5,250.00. Its entries are in spec 0054 §5;
spec 0055 §5.3 has a sale.

- **The tax** of a prepayment invoice counts at once.
- **Its amount before tax** is a prepayment. The entry names the trade card and the invoice card of the prepayment
  invoice itself, and no item.

What is taken off stands in rows of the final invoice:

| `AdvanceEntity : DocumentLineEntity` | Type | Null | Rules |
|---|---|---|---|
| `PrepaymentCardId` | int → `trade.InvoiceCard` | yes | needed: a prepayment invoice of the same trade card and currency |
| `TaxCodeId`; `Net`, `Tax` | int → `gl.TaxCode`; decimal(19,4) | yes | what is taken off; both amounts needed, `Net` above zero, `Tax` not below zero |
| `TaxRate` | decimal(9,6) | yes | `[Derived]`: that of the prepayment invoice |
| `IsProposed` | bit | no | until somebody changes the row (spec 0042 §6.5) |

- **Proposed** is all that is left on the prepayment invoices of the card, oldest first. At each tax code it goes up to
  what the invoice bills there. Tax goes with its share of the amount, and the last share takes the rest.
- **On a draft** the rows are proposed at each Save, until a user changes one.
- **On an open invoice** they are proposed anew on "Propose again", or when one of these has changed since the last
  closing: trade card, currency, or the amount or tax code of a line.
- **A copy** starts without rows (`[NotCopied]`, spec 0042 §4.5).
- **The entries of a row** name it as their line (§7.4).

**Limits**

- **What is left never falls below zero** at a tax code, whichever paper is closed or canceled. A row above it is
  refused with `Trade.AdvanceTooLarge` (`invoice`, `left`): "Only 2,000.00 is left on PPI-0004."
- **Whatever leaves too little** for those that took it off, such as canceling a memo that gave a prepayment back, is
  refused with `Trade.AdvanceTakenOff` (`documents`, `more`): "PI-0032 took off this prepayment. Lower it there, or
  credit PI-0032."
- **A memo that gave a prepayment back** cannot be canceled or made smaller when the prepayment invoice was lowered or
  canceled after it. The invoice of the memo would then take off more than is left. The code is `Trade.AdvanceTooLarge`.
- **Paid or not,** a prepayment invoice is taken off. What it owes stays owed.
- **What is left and not wanted** is taken back by a credit memo on the prepayment invoice, with its tax.

## 9. Credit memos, and what stands on an invoice

A credit memo lowers what an invoice billed. The vouchers themselves are in specs 0054 §6 and 0055 §6.

### 9.1 Rules for both sides

**Which invoice**

- **One invoice in force.** A memo names one invoice card. It takes counterparty, trade card, currency, tax rates and
  exchange rate from it.
- **Not before the invoice.** A memo with an earlier date is refused with `Trade.CreditBeforeInvoice` (`invoice`,
  `date`): "The invoice is of 21 Dec 2026. A credit memo can't be earlier."
- **The invoice may be of any type** registered with `DeliveryDocument<T>()`. One without moves has no lines to credit,
  and is changed or canceled instead.

**How much**

- **Lines name invoice lines,** by entity name and Id (`InvoiceLineType`, `InvoiceLineId`), in positive figures.
- **A quantity** is credited at its share of what is left on the line, net and tax alike. The last units take the rest.
- **On a line without a quantity** the amount decides: 2,000.00 of the 10,000.00 left is 0.2 of the service.
- **A price reduction** has no quantity.
- **The tax** counts in the period of the memo.
- **Never more than was billed less credited** on a line, by quantity and amount. More is refused with
  `Trade.CreditTooLarge` (`line`, `left`): "Only 40 are left to credit."
- **What was billed and what is left** comes from `CreditableAsync` (§7.2), for every line of the invoice. The memo that
  `exceptDocumentId` names is not counted. A line with nothing left is in the answer too, because a stored memo may name
  it. A new memo leaves it out.
- **A figure for the whole invoice** is spread over its lines by what is left on them. Each share has the tax code of
  its line.

**Example —** an invoice has 10,000.00 of paper at 5%, and 500.00 of freight at zero. 525.00 before tax is taken off the
whole: 500.00 plus 25.00 tax on the paper, and 25.00 on the freight.

**Example 1, a lower price.** Cleaning in March, 10,000 plus 5%, is invoiced on 31 March. A credit note of 12 April
gives 1,000 back:

| Day | Part of the memo | Debit | Credit |
|---|---|---|---|
| 31 March | `division:20260331`, booked for the invoice | Supplier advance 1,000.00 | Cost 1,000.00 |
| 12 April | `main` | Trade payables 1,050.00 | Supplier advance 1,000.00, VAT 50.00 |

The cost falls on the day of the delivery, 31 March. From then until the memo of 12 April, the invoice bills 1,000.00
more than the delivery cost. That is an advance to the supplier, and `main` clears it.

A memo is a document of its own, so all its entries are ordinary ones. The first row credits the cost, although it is
booked for the invoice.

**A delivery of an earlier year.** The results of that year may be reported already. So closing asks
`Trade.CostOfEarlierYear` (`side`, `year`, `amount`, `currency`, `memoOn`): "This was received in 2026, and that year is
over. When does the lower cost of 1,000.00 AED count?" On a sale it says "delivered" and "the lower price". `memoOn` is
the posting date of the memo, for the second choice. The answer is a `CostOfEarlierYearAnswer` (§7.2; spec 0037 §I.2),
and the rule stores it in `CostOn` of the memo:

| `CostOn` | The user reads | Entries, when the credit note of example 1 comes in April 2027 |
|---|---|---|
| `Delivery` | "With the delivery, in 2026" | as in example 1: the lower cost counts on 31 March 2026 |
| `Memo` | "With this memo, in April 2027" | `main` alone: Dr Trade payables 1,050.00, Cr Cost 1,000.00, Cr VAT 50.00 |

- **`Delivery` is proposed.** When a memo is closed again, what `CostOn` says is proposed instead.
- **`CostOn` stays on the memo** as a lasting fact. It is `[NotCopied]`, because a copy is another paper.
- **With `Delivery`,** when the month of the delivery is closed, the same window says where the part goes (spec 0049
  §4.3).
- **With `Memo`** the entry of the cost or revenue leaves out the service dates of the delivery, and the ledger fills in
  its posting date (spec 0047 §7). With these dates the ledger would refuse the entry while the month of the delivery is
  open (`Ledger.ServicePeriodOutside`). Without them the memo can be closed then too.

**What was delivered.** `TakesBack` says that the delivery goes back with the credit (specs 0054 §6, 0055 §6.2). It
matters for units that came and that no invoice bills after the memo:

- **Without `TakesBack`** they are accrued again.
- **With it** they get a negative `Delivered` move of the memo. It counts on the day that the credit states in `On`, as
  for goods. Without such a day it counts on the days of their delivery, as for work that was never done.
- **The credit itself** always counts on the date of the memo.
- **Goods may also go back on a receipt or delivery,** before or after the memo. They count on that day. No unit goes
  back twice.

**Example 2, work that was not done.** 10 days at 1,000 are invoiced on 31 March, but only 8 were worked. On 10 April a
memo with `TakesBack` credits the whole invoice. A new one of 11 April bills 8 days, with the supply date 31 March:

| Day | Paper, part | Debit | Credit |
|---|---|---|---|
| 31 March | Memo, `delivered:20260331` | Sales 10,000.00 | Customer advance 10,000.00 |
| 10 April | Memo, `main` | Customer advance 10,000.00, VAT 500.00 | Trade receivables 10,500.00 |
| 31 March | New invoice, `delivered:20260331` | Accrued income 8,000.00 | Sales 8,000.00 |
| 31 March | New invoice, `division:20260331`, booked for the memo | – | Accrued income 8,000.00, Customer advance (8,000.00) |
| 10 April | New invoice, `division:20260410`, booked for the memo | Accrued income 8,000.00, Customer advance (8,000.00) | – |
| 11 April | New invoice, `main` | Trade receivables 8,400.00 | Accrued income 8,000.00, VAT 400.00 |

**Why the new invoice corrects the memo.** Its 8 days also lie on 31 March. So the days that the memo takes back should
have met them: 8 are accrued days, and only 2 were an advance.

- On 31 March the memo booked an advance of 10,000.00, where 2,000.00 is right.
- On 10 April it cleared 10,000.00, where 2,000.00 is right.

Each of the two rows booked for the memo moves 8,000.00 between the advance and accrued income. What it takes back stays
on the side of the memo, below zero (§7.4). Together with the first invoice, the books then say:

- **At the end of March** sales are 8,000.00. An advance of 2,000.00 stands for the 2 days that were billed and not
  worked.
- **On 10 April** the memo has taken back the first invoice, and the 8 days are accrued.
- **On 11 April** the new invoice clears them. The customer owes 8,400.00, 8 days plus tax.

**Prepayments and money**

- **A prepayment that the invoice took off** is given back by a `TakenOff` move below zero, at the book value at which
  the invoice took it off (§7.5).
- **Money** that the invoice does not need goes to a wallet, under the memo. This too is an ordinary entry, in the role
  `trade-released`: on a sale Dr Trade receivables, Cr Customer wallets; on a purchase Dr Supplier wallets, Cr Trade
  payables (spec 0052 §6.1, §7.4).
- **A foreign invoice that owes nothing after the memo** may still have a book value, as when a journal has revalued it.
  `ClearRest` (spec 0048 §6.5) clears it in `main`, as a gain or loss of kind `Realized`. While an amount is owed, the
  value stays with it.

**Example, a revalued invoice —** an invoice of 1,000.00 EUR was booked at 4.00, and a journal revalued it to 4,030.00.
A memo for all of it posts Dr Trade payables 1,000.00 EUR / 4,000.00, at the rate of the invoice. The other 30.00 are
cleared with Dr Trade payables and Cr Exchange gain, both 0.00 EUR / 30.00.

### 9.2 What stands on an invoice

Later papers may rely on an invoice. The table says what may be done with the invoice then. The check
`InvoiceStanding<T>` comes with `DeliveryDocument<T>()`, and judges again under the lock.

| Stands on the invoice | Open | Close again | Cancel |
|---|---|---|---|
| a credit memo (`Trade.CreditStands`) | allowed | refused when it would not fit | refused |
| a final invoice that still takes it off (`Trade.AdvanceTakenOff`) | refused | refused for another counterparty, trade card or currency, or less at a tax code than is still taken off | refused |
| a delivery | allowed | allowed; the division follows | allowed; its units are accrued again |
| a payment | allowed | allowed (spec 0052 §7.4) | allowed (the same section) |

**A credit memo** would not fit when the invoice gets one of these:

- another counterparty, trade card or currency;
- an invoice date after the memo;
- a line that is deleted, gets another item, or falls below what was credited on it;
- a line with every unit credited and an amount left, as when 10 units at 100 are credited in whole, and the invoice is
  closed again at 110;
- less taken off from a prepayment invoice, at a tax code, than its memos gave back.

`Trade.CreditStands` (`documents`, `more`, `credited`) says "PCM-0008 credits 500 of this line. Keep at least 500, or
cancel the memo first." Without a figure it says "PCM-0008 stands on this invoice. Cancel it first."

A memo that lowered a price is not canceled or made smaller when later memos have credited every unit of the line, and
an amount would be left on it. The code is `Trade.CreditStands` too, and names the later memos.

- **Example —** a line bills 10 units for 1,000.00. One memo lowers the price by 200.00, and a later one credits all 10
  units for 800.00. Without the first memo, 200.00 would stand on the line without a unit.

**A final invoice.** *Still taken off* is what final invoices took off at a tax code, less what their credit memos gave
back (§9.1). When nothing is still taken off at any tax code, the prepayment invoice may be opened, lowered and
canceled.

- **Example —** `PI-0032` took off the 5,000.00 and the 250.00 of `PPI-0004`, and a memo on `PI-0032` gave both back.
  `PPI-0004` can then be canceled.
- **Counterparty, trade card and currency** stay as long as an invoice in force names the prepayment, also when all of
  it was given back. `Trade.AdvanceTakenOff` then has the argument `property` too, and says "PI-0032 names this
  prepayment. The supplier must stay."

## 10. Pages

The table gives the section of the menu and the place in it. The trade cards have theirs in spec 0052 §9.

| Page | Section, order |
|---|---|
| Purchase contracts | `purchasing` 20 |
| Sales contracts; Price lists | `selling` 20; `selling` 23 |
| Open purchases; Open sales (§10.3) | `purchasing` 40; `selling` 40 |

### 10.1 Trade cards

The page of a trade card shows one purchase or sale as a whole. A purchase card at 1200 px:

```text
Purchase cards / PUR-0046  Paper for the print shop  (Active)
[Edit] [New] [Actions v]
  Supplier  S0007 Gulf Paper LLC      Owed and held
  Name      Paper for the print shop  AED  Owed 10,500.00, 1 invoice
  Currency  Any currency              [Pay]
| Items 1 | Contract | Receipts 1 | Invoices 2 | Payments | Discussion | History
|   Item             Ordered  Received  Invoiced  To come  Expected on  Accrued   Advance
| v Paper, PALLET         12         8        10        4  15 Apr 2026     0.00  2,000.00
|     SHOP-DXB             6         6                  0
|     WH                   6         2                  4
| Prepaid  PPI-0004  5,000.00, still to take off 5,000.00
```

- **Badges** are "Closed", else "Active" or "Inactive", and "Spot purchase" (`Trade_PurchaseCard_IsSpot`).
- **The box** "Owed and held" is that of spec 0052 §9.3.
- **The menu Actions** opens a new receipt, invoice or prepayment invoice, also after the end of the contract, but not
  on a closed card. It also holds Close or Reopen, and Activate or Deactivate.

**The tabs** are read-only, and a number opens its document:

| Tab | Rows | Columns |
|---|---|---|
| Items | items; each opens to its split rows | item with unit, ordered (with a contract), received, invoiced, to come, expected on, accrued, advance |
| Contract | terms, the newest first | from, to, item, quantity with unit, price, tax code, expected on, document, mark (spec 0039 §5) |
| Receipts; Deliveries | papers that brought something, also an invoice: "With the invoice" | document, type, date, what came: "240 × A4 paper", three items at most, then "2 more" |
| Invoices | papers that billed or credited | document, type, their number (purchases), date, due date, total, left, state (spec 0052 §9.3) |
| Payments | vouchers whose lines name the card or an invoice card of it | document, type, date, for (the invoice, "Put into its wallet", "Paid at once"), amount |

- **To come** is what was ordered, or invoiced when that is more, less what came. After the last day of the contract
  only what was invoiced counts.
- **Prepaid** stands below the total of the items and is in no sum. Invoices and Payments have a total too.
- **A term** lasts until the next one of its line, or the last day of the contract.
- **One route answers the tabs:** `POST trade-position/get` (`tradeCardIds`, `at`, `tab`, `skip`). For one card it
  answers the five tabs above, papers 50 at a time. With the tab `open` it answers the five sums of
  `Trade.CardStillOpen` for up to 100 cards.

**What can still go back.** With `documentId` in place of `tradeCardIds`, `trade-position/get` answers for one document
in force. "Return goods" fills its lines from this answer (specs 0054 §10, 0055 §10).

- **It has the goods** that the document billed or credited, and that were delivered and have not gone back, as the
  division sees them (§7.3). Units that a memo credited since still count for the invoice.
- **Each line of goods** with something left is a row: `lineType`, `lineId`, `tradeCardId`, `itemId`, `unitId`,
  `currencyId` and `quantity`, in the unit of the line. The rows have the order of the lines.
- **A document that the caller may not read** answers 404, like an unknown one.

**Above the terms** of the tab Contract stand the payment days, the end, what is still a draft or open for changes, and
three buttons. Each opens a new voucher of the one contract type, with its step and the known values filled in:

- **"New contract"** opens a contract for this card.
- **"Change the terms"** opens a change with a line for each contract line. While the contract is a draft or open for
  changes, the button is "Edit the contract".
- **"End the contract"** opens an end.

While the card has no contract, or only canceled ones, the tab shows "New contract" alone, under "No contract. It is
optional."

| When | Off, with this reason |
|---|---|
| the card is closed | "New contract" and "Change the terms": "This purchase is closed. Reopen it first." |
| the contract is a draft | "End the contract": "The contract is still a draft." |
| an end is in force | all three: "The contract ends on 31 Dec 2026.", later "ended on" |

These buttons and those of the menu Actions pass values to the new voucher, such as `values: { step: 'Change' }`
(`createValues`, spec 0037 §P.2). Each is hidden without `Save` on its type.

**The list** has code, name, supplier or customer, currency and opened on (`CreatedAt`), the newest first.

- **Tabs** are Open, Closed and All; the last two show the badges.
- **Filters** are the counterparty and, for purchases, "Without spot purchases" (`Trade_PurchaseCard_WithoutSpot`). A
  distribution may reword both texts under these keys (spec 0037 Part V).
- **The selection** has Close and Reopen.
- **A tile** has code and name, then counterparty and currency, and the day opened at its top end.
- **"Create…" in a picker** is a small window with name, the counterparty of the voucher, locked, and currency.

### 10.2 Contracts and price lists

These pages follow spec 0042. The first table has their fields and columns in order, the second their lists. Text and
service dates have a column once a line has them, and always stand in the form of the line.

| Page | Header after the date | Lines |
|---|---|---|
| Contract, step `Start` | step, supplier, currency, payment terms, their ref., remark | purchase, item, text, quantity, unit, price, tax code, expected on, service from, service to, for whom |
| – Expected payments | | amount, due date; no line numbers (`[numbers]="false"`, spec 0042 §6.3) |
| Contract, step `Change` | step, supplier, remark | contract line, from, quantity, price, tax code, expected on, service to, payment terms, for whom |
| Contract, step `End` | step, supplier, reason, remark | purchase, last day; read-only, "Still open today": accrued, advance, prepaid, held, owed |
| Price list | customer, from, to, currency, remark | item, unit, price, text |

| List | Columns after number, state and date | Filters |
|---|---|---|
| Contracts | step, supplier, purchase, their ref., from, last day, total, currency | step, supplier, purchase of any line |
| Price lists | customer or "Every customer", currency, from, to, remark | customer |

**The step**

- **Its label is "Step",** and its three values read "Starts a contract", "Changes the terms" and "Ends a contract", in
  the header, in the list and in the filter.
- **In the header** it is locked while the voucher has a line, with the hint "Delete the lines to choose another."
- **The three kinds of lines** have a tab each. The page shows only that of the step, because the other two collections
  are hidden (spec 0042 §6.1).
- **The button New of the list** opens a voucher with the step `Start`. The user may choose another step there, because
  the voucher has no line yet.
- **A link may bring the step,** as the buttons on a trade card do (§10.1):
  `TmUrls.create('trade.PurchaseContract', { values: { step: 'Change' } })`. So `defaults` returns
  `step: values.step ?? 'Start'` (spec 0037 §P.2).
- **The filter by purchase** looks at the lines of every step. The column states
  `{ path: 'PurchaseCard', filterIn: ['Lines', 'Changes', 'Ends'] }` (spec 0037 §B.3). So the list shows the contract
  of `PUR-0047`, its changes and its end together.
- **The column itself,** Purchase or Sale, shows the name of the card without its code.

**A contract**

- **The cell Purchase** takes a card, or "+ New purchase", which asks for the name in a small window: "Lines with the
  same name share one purchase." The cell then reads "Paper 2027 (new)".
- **Below the lines** stand Before tax, Tax and Total.
- **Below the expected payments** stand "Total of the lines", "Expected" and, while that is less, "Without a day yet".
- **Once it is in force,** it has the box "Changes and end" beside it, with links, also to drafts: "PC-0002 Quantity
  2,400 from 5 Oct 2026". The bar has "Change the terms", and the menu Actions "End the contract".
- **While an end is in force** both are off as in §10.1. A badge says "Ends 31 Dec 2026", later "Ended".

**A change, an end, a price list**

- **The cell Contract line** of a change reads "PC-0001, line 2: A4 paper, 2,000 BOX at 4.00 AED". It opens a list with
  a search field: the contract lines of the supplier in the header, from `trade-terms/get` (§4.2). Without a supplier
  the list says "Choose the supplier first."
  - A contract line has neither code nor name, so the column brings its own components (spec 0037 §P.3):

    ```ts
    { path: 'ContractLineId', editor: () => import('./contract-line-list'),
      display: () => import('./contract-line-text') }
    ```

  - While `trade-terms/get` answers nothing for the line, as when its contract was canceled, the cell shows the
    purchase alone.

- **A change** shows the terms in force on `From` in grey in each empty cell, also in the form of a line. In view mode
  quantity and price have a column, the others once a line changes them. A changed value says "was 2,000".
  - The page reads these terms with `trade-terms/get`, and again when `From` or the contract line changes. It leaves out
    the change itself, so "was 2,000" is right on a closed change too. The columns show both through a `display`.
- **An end** says: "What is still open stays open. Close the purchase when nothing is left on it." Once it is closed, an
  end of one card has "Close the purchase" in the menu Actions.
- **A price list** has the mark of spec 0039 §5 as a badge. Its hints are "Empty: for every customer.", "For one unit,
  before tax." and, for To, "Leave this empty unless the prices really end on a day."

**On all of them**

- **Copy** keeps the step. It leaves out the expected payments, the lines of an end, and From and To of a price list
  (`[NotCopied]`, spec 0042 §4.5).
- **A link** may set the counterparty and `Lines`, and on a contract also `Step`, `Changes` and `Ends`
  (`createValues`).
- **The subtitle of a tile** is the counterparty.
- **The unit cell** uses `tmGlUnitsFor` (spec 0045 §9). On a price list the page reads the unit of a picked item as that
  section says, because `trade-terms/propose` needs a counterparty, and a price list may have none.
- **Print.** None of the three types declares `print`; a distribution may (spec 0042 §4.6).

### 10.3 Open purchases and open sales

Two coded reports show what is open on trade cards: what came and was not billed, and what was billed or paid and did
not come. They are declared like the ageing (spec 0052 §10), as actions of the route `trade-reports`. Each opens the
other (`related`).

| Report | Action | Title |
|---|---|---|
| `trade-purchase-position` | `purchase-position` | `Trade_Report_PurchasePosition` |
| `trade-sales-position` | `sales-position` | `Trade_Report_SalesPosition` |

- **Parameters:** `AsOf`, `Counterparty`, `Currency`, `ServicesDue`.
- **Columns:** expected on, accrued, advance, prepaid, held.
- **Rows** fold under one another: each currency with its sums, its counterparties with theirs, their cards, and the
  items of a card. Prepaid and held belong to no item and stand on the row of the card.
- **Late.** Under an expected day (§7.2) before `AsOf` stands "9 days late".
- **Papers that are open for changes** count as last closed. The report then says "Includes 1 document open for
  changes" (`IPendingChanges.Notices`, spec 0051 §3.7). It shows no pending changes.

**`ServicesDue`,** "Only services still due" (Yes/No, at first No), finds the services that were billed for the month of
`AsOf` and not reported in it. A row stays when all of this holds:

- the item is delivered `OverTime`;
- its advance on `AsOf` has service dates that touch the month;
- no delivery has a day in the month.

Prepaid and held are left out then.

**Example —** a year of insurance is billed on 1 April, 12 `MONTH`. On 30 April the report has one row for it. Once the
delivery of April is entered, the row goes, although eleven months are left.

**When a month is closed** the window shows two points (`IClosingPoints`, spec 0043 §7.3): "Services of this month not
yet received" and "Services of this month not yet delivered". Each counts the rows of its report with `ServicesDue` on
the last day of the month, and opens it so.

**Below 768 px** (`Narrow`, spec 0037 §M.2) the counterparty is a heading. A purchase, and under it each item, has name
and accrued on the first line, expected on and how late on the second. A row without accrued is open at first, so that
its other figures show.

**The descriptions** tell an assistant when to use a report:

- **`purchase-position`:** "What is open on purchases on a day: accrued (came, not invoiced), advance (invoiced, did not
  come), prepaid (billed by a prepayment invoice) and held (money in wallets). Set servicesDue to true for the services
  that were invoiced for the month of asOf and not received in it. For what the company owes on invoices use
  supplier-ageing."
- **`sales-position`:** "What is open on sales on a day: accrued (delivered, not invoiced), advance (invoiced, not
  delivered), prepaid (billed by a prepayment invoice) and held (money in wallets). Set servicesDue to true for the
  services that were invoiced for the month of asOf and not delivered in it. For what customers owe on invoices use
  customer-ageing."

### 10.4 The split window

Split rows (§5) are edited in a small window over the line. The column `Splits` is labelled "For whom". It has
`tm-split-editor` as its `editor`, and `tm-split-cell` as its `display` (spec 0037 §P.3). A distribution states the same
column for lines of its own:

```ts
{ path: 'Splits', editor: () => import('@tellma/module-trade/splits'),
  display: () => import('@tellma/module-trade/splits').then((m) => m.TmSplitCell) }
```

```text
+- Who is it for? --- by (o) quantity ( ) amount -+
| Center *   For employee   For sale   Quantity   |
| SHOP-DXB   -              -                 5 x |
| WH         -              -                 5 x |
|                                                 |
| [Equal shares] [Change from a day…]             |
| 10 of 10                        [Cancel] [Done] |
```

- **The empty last row** adds a row as soon as something is typed in it. Below 768 px it reads "New line".
- **With one row** the cell is a plain center picker, and its menu has "Split…".
- **By amount,** a new row gives equal shares to all, until an amount is typed. The button "Equal shares" restores them.
- **The center** lists lowest centers (`tmGlLowestCenters`, spec 0045 §9).
- **What a row still needs,** such as its center, is listed under the label of the column: "For whom is missing (line
  2)". A click opens the cell at the empty field (spec 0042 §5.1).
- **Change from a day…** adds a second group of rows.
- **On a receipt** "To come" stands beside the quantity.
- **Done** is disabled until the rows add up. Alt+Down opens, Ctrl+Enter is Done, Escape is Cancel.

### 10.5 Widths and states

**A trade card.** Below 992 px the box Owed and held stands under the fields. Below 768 px each row of a tab is a small
card. Loading and errors are as in spec 0052 §9.3.

**A line of a document,** below 768 px, is one row with two lines of text, named by `narrow`. `tm-split-editor` stands
in the form of the line (spec 0042 §3.4).

| Row of | First line | Second line |
|---|---|---|
| Contract | text, else item; card | quantity × price, expected on, service dates, the shares of a split line |
| Change of a contract | item of the contract line; from | what changes: "Quantity 2,400, was 2,000", of several terms only the new values; contract and line |
| End of a contract | purchase; last day | what is still open, else "Nothing is left on it" |
| Price list | item; price | unit, text |

**When there is nothing to show**

- **List of cards,** below "Nothing here yet" (spec 0030 §5.3): "The first contract, receipt or invoice opens a
  purchase."
- **Tabs of a card:** "Nothing was agreed, received or invoiced yet.", "No contract. It is optional.", "Nothing was
  received yet.", "Nothing was invoiced yet.", "Nothing was paid yet."
- **Report:** "Nothing is open on this day."; with `ServicesDue` "Every service that was invoiced for December 2026 was
  received."

## 11. Rights and assistants

Each type and each report has rights of its own.

| Resource | Rights |
|---|---|
| `trade.PurchaseContract`, `trade.SalesContract`, `trade.PriceList` | `Read`, `Save`, `Post` |
| `trade.PurchasePosition`, `trade.SalesPosition` | `Read` |
| the two trade cards | spec 0052 §11.1 |

The rights of a contract type hold for its three steps. A role that may only start contracts has the filter
`Step = 'Start'` on `Save` and `Post`.

`Read` on a card covers its tabs. Only owed, held, left and the state of an invoice follow the right to entries (spec
0052 §11.1), also in `Trade.CardStillOpen` and on an end.

**What the caller may not read is not named**

- **Lists of papers.** `documents` holds up to 5 numbers that they may read, and `more` counts the others.
- **One paper.** A `document`, `contract` or `priceList` that they may not read is null, and the text says "another
  document", "the contract" or "another price list". On a tab such a paper is a row "Another document".
- **Proposals.** `trade-terms/propose` answers nothing for a hidden card or counterparty, and names no hidden source.
- **Reports** leave out hidden cards, with the notice "Some purchases are hidden from you."
- **Numbers of supplier papers (§6).** When the caller may read none of the invoices found, the page says "This number
  was already entered", with the next free mark.

**Assistants** read cards and positions, and save drafts of contracts and price lists. Closing, opening and canceling a
document are hidden from them, and so are `close` and `reopen` of a card. The description of `trade-terms/propose` tells
them to call it before they fill in lines.

**Codes.** The question `Trade.CostOfEarlierYear` and the warnings `Trade.NotAsAgreed` and `Trade.CardStillOpen` answer
409 (spec 0037 Part I). All other codes answer 422.

These three show a choice or a list, so each has a component for the window (spec 0037 §I.3). All others need only their
text:

```ts
// in the questions of tmTradeFeature(), spec 0052 §9.2
{ load: () => import('./cost-of-earlier-year'), codes: ['Trade.CostOfEarlierYear'] },   // the two days of §9.1
{ load: () => import('./not-as-agreed'), codes: ['Trade.NotAsAgreed'] },   // a text of §4.5 for each line
{ load: () => import('./card-still-open'), codes: ['Trade.CardStillOpen'] },   // what is open, card by card (§3)
```

## 12. Performance, startup, telemetry

The figures hold for 10 million entries and 3 million moves on 500,000 cards, with warm caches.

| Operation | Round trips | 95th percentile |
|---|---|---|
| Close a paper of 10 lines, on a card with 200 moves; with 5,000 of one item | 3 | 150 ms; 300 ms. Lock held 15 ms |
| Save a receipt of 50 lines; `gl.draft-entries` over 100 of them | 0 more; 3 | 40 ms more; 8 s |
| An invoice that changes the price of 1,000 deliveries | 3 | 2 s. Lock held 150 ms |
| `trade-terms/propose`, 50 lines; `trade-position/get`; `same-number` | 1 | 40 ms; 60 ms; 20 ms |
| A report of §10.3: first page; later page | 1 | 2 s; 300 ms |

**Finished cards cost nothing.** The times of a posting and of `trade-terms/propose` also hold for a counterparty with
50,000 finished cards that nobody closed, because only its open purchases or open sales are read (§3).

**The startup check `trade.delivery`** refuses:

- an `IDeliveryDocument` without `DeliveryDocument<…>()`;
- a shape of it without the slots of §7.6;
- an `ICreditDocument` that is an `IInvoiceDocument` too.

**Telemetry:** the histogram `tellma.trade.division.moves`.

## 13. Testing

**Unit: the division**

- The examples of §5, §7 and §9.1, on both sides. A subscription canceled halfway.
- **Order does not matter.** 1,000 random sets of 2 to 12 papers on one item, with returns and credits, in 20 random
  orders each. Compared are debits less credits, per paper, GL account and month. In AED they are equal; in EUR at three
  rates the amounts and quantities are.
- A line in `HOUR` for an item in `MIN`; three units of a line of 100.00; a line with `TaxInCost`.
- A service without a quantity: half of it billed, and a fifth of it credited.
- A memo on 10 units, 4 of which came back, with and without `TakesBack`.
- The invoice of §7.3 that is closed again at 50 after a memo on 3 of its 10 units: the other 7 cost 200.00, and no
  advance or accrual is left without units.
- **Sides.** The examples of §7.5 and §9.1 with their debits and credits. Example 1 of §7.5 at 950 has a debit and a
  credit of (400.00). The memos of §9.1 have no amount below zero, also in the part that is booked for the invoice.
- **Lines that change places,** on a paper that is closed again: nothing is posted, and `Ordinal` of the moves is new.
- `ExpectedOn` (§7.2): its example; the second day moved by a change; two invoice lines ahead without a contract.

**Unit: contracts and proposals**

- The examples of §4.4, on both sides. Terms around a change.
- A change to 2,400 on a line with one row, with two rows by quantity, and with two by amount.
- An invoice of 2 October for July to September, after an end on 30 September, has the price and the payment days of the
  contract.
- Three deliveries (§4.4): the two rows for what came close without a warning, and leave March at 1,000.00 and April at
  1,260.00.
- Two typed lines without an Id get their proposals by `Index`, in any order. A line for what is open has none.
- `Trade.NotAsAgreed` warns about one line of 24 at 100.00, as in §4.5, and about the invoice of 10 April with 90.00. A
  contract in another currency than the invoice compares no price.
- A contract line and a price list line in `KM`, for an item in `WORKDAY`, are refused at closing, at their unit. When
  an item gets `WORKDAY` in place of `KM` after both were closed, neither price is proposed.

The integration tests of both groups below use `acme.WorkReport` and `acme.DemoItemInvoice`, an `IInvoiceDocument` and
`IDeliveryDocument` with lines, for both sides.

**Integration: posting**

- **Late papers.** A late, a changed and a canceled paper; then the corrected paper is itself closed again and canceled.
  After each step the ledger equals the division. The same with closed months. The event date of each part `delivered`
  or `division` is always the day in its name.
- **A deleted line.** The example of §7.4, with a receipt that an invoice corrected, and with an invoice that a late
  receipt corrected: the next paper of the card books nothing for the deleted line.
- **A new card.** A receipt whose line opens a trade card, and an invoice whose header does, are closed. The line and
  the header name the new card.
- **Lines of an entry.** A late receipt names its own line on each entry. In the part booked for the invoice it also
  names the line of the invoice. Two lines that cause one correction together leave `Line` empty. The entries of a
  prepayment taken off name its row.
- **A paper that is open for changes** counts with its last closed moves when another paper of the card is closed.
- **Entries of another type.** A test type moves a cost of 1,000.00 to another center. A later invoice for 1,100.00 adds
  100.00 at the first center only, and canceling it takes back only that.
- **Bulk.** Closing 100 papers of one card together equals closing them one by one.
- **Races:**
  - forty papers closed on one card and item;
  - two final invoices, for two items, on one prepayment;
  - a second server with an older range of ids;
  - a card that is closed and invoiced, and a contract that is canceled and changed;
  - two price lists that overlap.
- **Single cases.** A year's insurance for an employee; "Equipment" without a center; 20.00 accrued on a closed card and
  then returned; the end of a contract on a closed card.
- **Tax facts.** An invoice line with item, quantity, unit and service dates leaves them in its tax fact. A credit memo
  leaves item, unit and its own quantity.
- **A return in EUR.** 5 units come at 4.00 and 5 at 4.20, and one invoice bills all 10 at 220.00 EUR. 3 go back,
  before the memo or after it: the cost falls by 2,772.00 both times.
- **Memos in EUR.** One for all of a revalued invoice leaves it at 0.00 in both currencies (§9.1), and one for a part
  adds no gain or loss. One that gives a prepayment back posts the values of §7.5.
- **A prepayment given back** in whole: the prepayment invoice can be canceled, and after that the memo cannot. Given
  back in part, the prepayment invoice is not even opened.
- **A lower price with `Memo`,** for a service of December, closed on 12 January while December is open and when it is
  closed: the service dates of the cost are 12 January.
- **`Trade.CostOfEarlierYear`** is answered with `Memo`, and `CostOn` holds it. When the memo is closed again, `Memo` is
  proposed. A copy of the memo has an empty `CostOn`, so `Delivery` is proposed there.

**Integration: cards, contracts and pages**

- **The mark `ExpectsMore`** equals what §3 says after each step of the late papers, after a contract, its change and
  its end are closed and canceled, and after a voucher and a journal that fill or empty a wallet.
- **Steps.** Per step, the fields and rows of §4.1 can be filled. At Save a new value in a field of another step is
  refused with `Document.FieldNotInForce` (spec 0041 §7), and a row of another step with `Trade.WrongStep`. One save
  that deletes the lines and changes the step passes.
- **An open contract** keeps its terms: while a price is being changed on it, a new receipt gets the last closed price.
  The same holds for a price list that is open for changes.
- **Finished cards.** A counterparty with one open card and many finished ones that nobody closed gets a proposal
  without lines for the open one alone.
- **A contract with an end.** It is opened and closed again with another price. Then its only line gets another card,
  and a new line names a card with an end: both are refused. A contract in USD is refused on a card in AED.
- **A change without its contract.** A contract is canceled while a change of it is a draft. Closing the change is
  refused with `Trade.NoContract`.
- **A contract line that a change names** is deleted on the open contract, and Save accepts that. When only a draft and
  a canceled change name the line, the contract is closed, and closing the draft is refused with `Trade.NoContract`.
  When a change in force names it, closing the contract is refused with `Trade.TermsInUse`.
- **Terms on the page of a change.** By supplier, `trade-terms/get` leaves out the lines of a canceled contract, of a
  closed card and of a card with an end. By line, a closed change that raised 2,000 to 2,400 is told 2,000.
- **Another expected day** on an invoice that is closed again, and nothing else: the report has the new day, and no
  entry is written.
- **No named party.** A contract and a purchase card for supplier "0", and a split row for employee "0", are refused
  with `Gl.Cards.NamedOneNeeded`.
- **What can still go back.** Invoices of 8 and 2 on one card, all delivered, answer 8 and 2.
  - After a return of 2 the later one answers nothing, and the other one 8.
  - A memo of 1 answers 1 before that unit goes back, and nothing after it or with `TakesBack`.
  - A service is in no answer, and a document that the caller may not read answers 404.
- **What is left to credit.** After a memo on 4 of 10 units at 100.00, `CreditableAsync` answers 10 units and 1,000.00
  billed, 6 units and 600.00 left. Without that memo (`exceptDocumentId`) all 10 are left. After a second memo on the
  other 6 the line is still in the answer, with nothing left.
- **Services due.** A year billed on 1 April at 12 `MONTH`, on both sides: one row and a point of 1 on 30 April, and
  none after the delivery of April, though eleven months are left. April and May closed at once show a point each.
- **Services not due.** No row for goods, for a service `AtPoint`, or for a year that starts on 1 May.
- **Lists.** A contract of two purchases is found by the second one, also when closing opened that. The filter by one
  purchase finds its contract, its change and its end. The filter by step finds one of the three.
- **Reports** equal a plain sum of the entries. An assistant finds `purchase-position` and `sales-position` with their
  descriptions under `trade-reports`, and reads the services still due with `servicesDue`.
- **Codes.** Every code, from the page and through MCP, also for a reader who may not see the other paper. Each row of
  §9.2, and each case in which a memo would not fit.

**Conformance.** The three types pass `DocumentConformanceTests<T>` (spec 0041 §12.4). The test kit has
`DeliveryDocumentConformanceTests<T>` for every `DeliveryDocument` but a prepayment invoice, whose moves name no item.
It covers late, changed and canceled papers, and a card of another counterparty.

**Browser,** in both languages, at 390, 768, 992 and 1440 px, with axe: a contract; its change and its end from the
card, and with New and another step in the header; Close on a card with something open; the split window, at
390 px in the form of a line.

**Nightly:** the figures of §12.

## 14. Definition of done

- §3 to §12 are built and pinned by §13.
- The reference distribution has the code of §2, `acme.DemoItemInvoice` (§13) and the purposes of §7.6.
- READMEs and ARCHITECTURE.md are updated.

## Decisions record

| # | Decision | Reason |
|---|---|---|
| 1 | Totals per card and item are compared, never lines | Totals already say what users would match by hand |
| 2 | Quantities lead, amounts follow | A difference in price changes the cost, and leaves no false accrual |

## Review flags

1. **One card and item with thousands of deliveries** is read whole each time a paper on it is closed. Beyond 5,000 a
   new card for each year keeps it fast.
