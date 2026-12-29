# Spec: Trade: Sales

- **Author:** Ahmad Akra
- **Date:** 29 December 2026

**Status:** Proposed. Not implemented yet.

## Context

A sale leaves up to four kinds of documents behind:

- **an invoice,** which bills what was sold;
- **a prepayment invoice,** when part of the price is billed ahead;
- **a credit memo,** when something on an invoice was wrong;
- **a delivery,** which notes what the customer received.

The customer holds the first three, and claims tax with them. So they must say what the books say, also years later.

A mistake may be found after an invoice was sent and paid. How it is corrected depends on the *tax platform*, the system
that accepts invoices for the tax authority of some countries. Until it accepts an invoice, the invoice itself is
changed. After that, only a further paper corrects it.

## Goals / Non-goals

**Goals**

- The user types what was sold and for how much, and Tellma works out the rest (§4).
- Revenue counts once, on the day of the delivery, whichever voucher reports it (§4.3).
- A wrong invoice is corrected in place, paid or not (§9), or with a credit memo (§6).
- The paper that a customer received can be shown years later (§7).
- A distribution switches on the tax rules of its country (§8).

**Non-goals**

- Quotations, orders, stock and cost of sales.
- Monthly shares of a service that count by themselves, without a voucher.
- The connection to a tax platform, which is a module of its own. §7.2 has only the call with which it locks a paper.
- The print engine (spec 0036).

## 1. Placement and vocabulary

The four documents belong to the trade module. Its projects are those of spec 0052 §1, and the pages are in
`@tellma/module-trade/sales`. In the C# blocks, names and shapes are normative. Documentation comments and cancellation
tokens are left out.

| Type | Prefix | Page in `selling` | Implements (specs 0052 §7.1, 0053 §7.2) |
|---|---|---|---|
| `trade.SalesInvoice` | `INV` | 30 Sales invoices | `IInvoiceDocument`, `IDeliveryDocument` |
| `trade.SalesPrepaymentInvoice` | `SPI` | 31 Prepayment invoices | the same, with `IsPrepayment` |
| `trade.SalesCreditMemo` | `SCM` | 32 Credit memos | `ICreditDocument` |
| `trade.SalesDelivery` | `SD` | 33 Deliveries | `IDeliveryDocument` |

One sale may have several of each. This is how they meet:

```mermaid
flowchart TD
    subgraph S["One sale (sales card)"]
        direction TB
        D["Delivery:<br/>what came"] -->|"is compared<br/>with"| I["Invoice: bills<br/>the full price"]
        P["Prepayment invoice:<br/>bills a part ahead"] -->|"is taken off"| I
        I -->|"is corrected<br/>by"| M["Credit memo"]
        P -->|"is corrected by"| M
    end
```

**Vocabulary**

- *Sale* — one sale to one customer, kept as a sales card (spec 0053 §3).
- *Voucher* — a document that posts entries, such as these four.
- *Paper* — what the customer receives: an invoice, a prepayment invoice or a credit memo. A delivery is none here,
  although spec 0053 §1 counts it as one.
- *Accrued* — delivered, and not invoiced yet. *Advance* — invoiced, and not delivered yet (spec 0053 §1).
- *Supply date* — the day on which something was supplied. It decides the rate and the period of the tax, unless the
  invoice has an earlier date (§5.2).
- *Item `OverTime`* — a service done over a period, such as a rent. Every other item is `AtPoint` (spec 0045 §5.1).
- *Invoice card* — what is owed on one invoice (spec 0052 §3.1).
- *Wallet* — money that a customer paid and that closes no invoice yet. Each sale has one, and the customer has one of
  their own (spec 0052 §3.5).
- *To take off a prepayment* — to lower an invoice by what a prepayment invoice billed ahead (spec 0053 §8).
- *Open* — a closed document that somebody opened for changes. Its last closed version stays in the books until somebody
  closes it again, under the same number (spec 0049 §5).
- *In force* — closed, or open for changes (spec 0041 §5.1). Such a document counts. A draft that was never closed and a
  canceled document do not.
- *Booked for* — a voucher that corrects the entries of an earlier one books them for that one (spec 0049 §6).
- *Open sale* — a sale that nobody closed and on which something is left: to deliver, to invoice, to take off, or money
  in its wallet (spec 0053 §3). A new sale on which no voucher was closed yet counts too. A *finished* sale, on which
  nothing is left, does not count, whether somebody closed it or not.
- *Closing asks* — nothing is written, and a window opens. The user says yes, and may change a value that the window
  proposes (spec 0037 Part I).

## 2. What a distribution writes

The four vouchers need no code. They work once the chart has rows for the purposes of specs 0052 §6.1 and 0053 §7.6,
which lead each entry to its GL account.

**A company with wishes of its own** states them in a few lines. Acme Trading goes on with its old numbers, adds a
project number, checks discounts, and follows the tax law of its country (§8):

```csharp
public class AcmeSalesInvoice : SalesInvoice
{
    [Tracked, FeedsNoEntry, MaxLength(20)] public string? ProjectNumber { get; set; }   // spec 0049 §5.2
}
tellma.UseEntity<SalesInvoice, AcmeSalesInvoice>();   // a line class works alike, spec 0037 Part K
contribution
    .DocumentType<SalesInvoice>(prefix: "INV", firstNumber: 2041)
    .DocumentCheck<SalesInvoice, AcmeDiscountCheck>()   // the check of spec 0039 §2
    .SalesRules(r => r.AskAboutDeposits().StopAfterDeclaration<AcmeTaxReturns>());
```

Its page shows the new field, and prints in the layout that the law asks for. The declaration of the print stands in a
file that loads when it is needed (spec 0042 §2.3):

```ts
// in the overrides of the feature
tmEntity('trade.SalesInvoice', { lazy: () => import('./sales-invoice') })

// sales-invoice.ts
export default tmDocument('trade.SalesInvoice', {
  places: { 'header.end': () => import('./project-number') },
  print: () => import('./tax-invoice'),   // §7.1; spec 0042 §4.6
});
```

**A paper type of its own,** such as the sale of a vehicle, takes three classes and one registration:

- The entity derives from `SalesPaperEntity`, and its service from `SalesPaperService<T>`.
- `SalesPaper<T>()` adds all of §7 to §9. These are platform components, so no override of the service can lose them.
- Every such paper has *moves*, which state what each line delivers or bills (spec 0053 §7.2). Without them an accepted
  paper could not be corrected: only a credit memo does that, and it names lines with moves.

```csharp
public class VehicleSale : SalesPaperEntity, IInvoiceDocument<VehicleSaleWalletLine>, IDeliveryDocument
{
    static string? IDeliveryDocument.OpensInto => nameof(SalesCardId);   // takes the sale that closing opens, §4.1
    …
}
public class VehicleSalePosting : BilledPosting<VehicleSale>;   // the entries follow from ToMoves(), §5
public class VehicleSaleService(…) : SalesPaperService<VehicleSale>(…);
contribution.DeliveryDocument<VehicleSale, VehicleSalePosting, VehicleSaleService>().SalesPaper<VehicleSale>();
```

**Other wishes**

| Wanted | What the distribution writes |
|---|---|
| One more entry | a posting extension (spec 0049 §8.2). The entry has a role of its own (spec 0053 §7.4) |
| Other entries | a rule derived from `SalesInvoicePosting`, and `.PostingRule<SalesInvoice, AcmeInvoicePosting>()` |
| Another price or tax code | its own `ITradeProposals` (spec 0053 §4.4) or `ITaxCodeProposal` (spec 0044 §3.2) |
| PDFs of the versions that were replaced | an `ISalesPaperPrinter` (§7.3) |
| A tax platform | a module that calls `ISalesPaperLock` (§7.2) |

## 3. The entities

This section lists the columns that a user types, and those that Tellma fills. All four entities derive from
`PostingDocumentEntity`, the three papers through the abstract `SalesPaperEntity`.

**How to read the tables**

- **Typed columns are nullable,** so that a draft can be saved unfinished.
- **Needed** columns must be filled before a voucher is closed, and so must its `Lines`.
- **Worked out** columns are `[Derived]`: the server fills them from other values, and ignores what a client sends.
- **`[ServerOwned]`** columns are written by an action such as `close`, never by a Save.
- **Lines** derive from `DocumentLineEntity`. They keep the order in which the user puts them (`Ordinal`, spec 0041
  §8.2), and the paper prints them in this order.

**The history** has the figures of every version, because these columns are `[Tracked]` (spec 0039 §6):

- the typed columns, except `IsProposed` and `ExpectedOn`;
- the printed facts, and `LockedAt`;
- the figures `Total`, `Net`, `Tax`, `NetBefore`, `ExchangeRate`, `BookTotal` and `BookTax`;
- the rows of prepayments taken off or given back.

**What all three papers have.** These columns keep what the customer was shown:

| `SalesPaperEntity` | Type | Null | Rules |
|---|---|---|---|
| `CustomerName`; `CustomerAddress`; `CustomerTaxNumber` | nvarchar(255); nvarchar(700); nvarchar(50) | yes | `[ServerOwned]`. The *printed facts* (§7.1) |
| `SellerDetails` | nvarchar(1300) | yes | The same, for the company and its bank account |
| `FactsReadAt` | datetimeoffset(7) | yes | `[ServerOwned]`. When the printed facts were read |
| `ExchangeRate`; `BookTotal`, `BookTax` | decimal(24,12); decimal(19,4) | yes | `[ServerOwned]`. Rate, total and tax in the functional currency, as in the books (§7.1) |
| `PaperVersion` | int | no | `[ServerOwned]`. One more at each closing that changes the paper, as explained below |
| `LockedAt` | datetimeoffset(3) | yes | `[ServerOwned]`. When a tax platform accepted the paper (§7.2) |

**When the paper changes.** The first closing makes `PaperVersion` 1, and a later one raises it when the paper differs.
It stays when nothing has changed but files, `Remark`, `PostingDate`, `CenterId`, `Delivery`, `ExpectedOn`, `TakesBack`,
`Wallet` and `CostOn`. So a new price makes it 2, and a file added after that leaves it at 2. Lines in another order
change the paper too, because it prints them in that order. So does another supply date in a tax fact (§5.2), also when
only `Delivery` was changed.

### 3.1 Sales invoice

The header says who buys and how the invoice is paid. Each line says what was sold, for how much, and whether it was
delivered.

| `trade.SalesInvoice` | Type | Null | Rules |
|---|---|---|---|
| `CustomerId`; `CurrencyId` | int → `gl.Customer`; `gl.Currency` | yes | Needed. The customer is a named one, not "No one in particular" (spec 0044 §9) |
| `SalesCardId` | int → `trade.SalesCard` | yes | One sale for the whole invoice. Empty = closing opens one and fills it in (spec 0053 §3) |
| `InvoiceCardId` | int → `trade.InvoiceCard` | yes | `[ServerOwned]` (spec 0052 §7.2) |
| `DueDate` | date | yes | Empty = due on the invoice date |
| `CustomerReference` | nvarchar(100) | yes | The customer's order number |
| `BankAccountId` | int → `gl.BankAccount` | yes | "Paid into" on the page, "Pay to" on the paper. Moves no money |
| `DiscountPercent`; `DiscountAmount` | decimal(9,6); decimal(19,4) | yes | On the whole invoice. 5 means 5%, from 0 to 100. With a percent, Save writes the amount |
| `Total` | decimal(19,4) | no | Worked out. With tax, less prepayments taken off |

| `trade.SalesInvoiceLine` | Type | Null | Rules |
|---|---|---|---|
| `InvoiceId`; `ItemId` | int; int → `gl.Item` | no; yes | The item is needed |
| `Text` | nvarchar(500) | yes | Printed. Closing fills an empty one with the item's name (§7.1) |
| `Quantity`; `UnitId` | decimal(19,6); int → `gl.Unit` | yes | Needed for goods. A service may have neither |
| `UnitCode` | nvarchar(20) | yes | `[ServerOwned]`. The code of the unit, as printed (§7.1) |
| `UnitPrice` | decimal(19,6) | yes | Needed. Before tax. For one unit, or for the whole line when it has no quantity |
| `DiscountPercent`; `DiscountAmount` | as above | yes | Of this line |
| `TaxCodeId` | int → `gl.TaxCode` | yes | Needed |
| `SupplyDate` | date | yes | When it was supplied. Decides tax rate and tax period, unless the invoice has an earlier date (§5.2). An empty one stays empty, and the page shows in quiet text the day that it means |
| `ServiceFrom`, `ServiceTo` | date | yes | Needed for an item `OverTime`. Proposed: the month of the invoice date |
| `Delivery` | varchar(16) | yes | `LineDelivery`: whether it was delivered (§4.3). Filled by Save |
| `ExpectedOn` | date | yes | When it should be delivered, for `StillToCome`. Its move passes it on to cards and reports (spec 0053 §7.1) |
| `CenterId` | int → `gl.Center` | yes | The center of the revenue. Asked only as in §4.4 |
| `Net`, `Tax`; `TaxRate` | decimal(19,4); decimal(9,6) | no | Worked out (§4.2) |
| `DeliveredOn` | date | yes | Worked out: the last day of the delivery, for `DeliveredNow` and `RecordedEarlier` (§4.3) |

An invoice has two more kinds of rows. They add only `InvoiceId` to their base:

- `SalesInvoiceAdvance : AdvanceEntity` is a prepayment taken off (spec 0053 §8).
- `SalesInvoiceWalletLine : WalletLineEntity` is money taken from a wallet, or released to one (spec 0052 §7.3).

### 3.2 Sales prepayment invoice

It bills part of a sale ahead, so it names no item. It has one line for each tax code, because its tax counts at once.

`trade.SalesPrepaymentInvoice` has `CustomerId`, `SalesCardId`, `InvoiceCardId`, `CurrencyId`, `DueDate`,
`CustomerReference`, `BankAccountId` and `Total` as on the invoice, and:

| Column | Type | Null | Rules |
|---|---|---|---|
| `Subject` | nvarchar(500) | yes | Needed and printed: what the sale is, in a few words |
| `AmountsIncludeTax` | bit | no | Off at first. On: `Amount` on the lines holds the tax. Off: it is the net |

`trade.SalesPrepaymentInvoiceLine` stands once for each tax code:

| Column | Type | Null | Rules |
|---|---|---|---|
| `TaxCodeId`; `Amount` | as on the invoice; decimal(19,4) | yes | Both needed |
| `SupplyDate` | date | yes | An empty one stays empty, and means the document date. The page shows that date there in quiet text |
| `Net`, `Tax`; `TaxRate` | as on the invoice | no | Worked out (§4.2) |

`SalesPrepaymentInvoiceWalletLine` is as on the invoice.

### 3.3 Sales credit memo

It corrects one invoice, and says for each line how much is taken back.

| `trade.SalesCreditMemo` | Type | Null | Rules |
|---|---|---|---|
| `CreditedCardId` | int → `trade.InvoiceCard` | yes | Needed. The one invoice that the memo corrects, of any type with moves (spec 0053 §9.1) |
| `Purpose` | varchar(16) | yes | Needed. A `CreditPurpose` of spec 0054 §6, or `InvoiceCanceled` (§6.1) |
| `Wallet` | varchar(12) | yes | `WalletKind`: the wallet for money that the invoice does not need (§6.4). Filled by Save: that of the sale |
| `CostOn` | varchar(8) | yes | `CostDay` (spec 0053 §9.1): when a lower price counts. Filled by the answer to a question (§6.2) |
| `CustomerId`, `SalesCardId`, `CurrencyId` | as on the invoice | yes | Worked out: those of the invoice |
| `Total` | decimal(19,4) | no | Worked out. With tax, less what goes back to prepayments (§6.3) |
| `NetBefore` | decimal(19,4) | yes | `[ServerOwned]`. Before tax: the invoice, less prepayments taken off, less the other memos that stood on it (§7.1) |

| `trade.SalesCreditMemoLine` | Type | Null | Rules |
|---|---|---|---|
| `MemoId` | int | no | |
| `InvoiceLineType`, `InvoiceLineId` | varchar(128); int | yes | Needed: the line of the invoice, by its entity name and its Id. Each once |
| `Quantity` | decimal(19,6) | yes | Taken back, in the unit of that line. Only for `InvoiceCanceled` and `Returned` |
| `Net` | decimal(19,4) | yes | Needed. Before tax. Save overwrites it when there is a quantity |
| `TakesBack` | bit | yes | The delivery is taken back with this line. Filled by Save, or by closing when the delivery came after the Save (§6.2) |
| `Tax`; `TaxRate` | as on the invoice | no | Worked out, at the rate of the invoice line |
| `ItemId`, `UnitId`, `TaxCodeId`, `Text`, `UnitCode` | as on the invoice | yes | Worked out: copied when the line is new or names another invoice line, else as stored |
| `DeliveredOn` | date | yes | Worked out: the last day on which revenue is taken back |

- **What goes back to prepayments** stands in rows of `SalesCreditMemoAdvance`, a `DocumentLineEntity` with `MemoId`,
  `PrepaymentCardId`, `TaxCodeId`, `TaxRate`, `Net` and `Tax`. They are worked out (§6.3). The entries that give a
  prepayment back name the row.
- **No foreign key** leads to the invoice line. So one memo type serves every type of invoice with moves (§2). The Id of
  a line stays the same through every edit of the invoice (spec 0041 §8.2).
- **The copies stay as they are,** also when the invoice line changes later, because the customer holds the memo.

### 3.4 Sales delivery

It reports what the customer received or gave back, apart from an invoice.

**The header,** `trade.SalesDelivery`, has two typed columns and two worked out for the list:

| Column | Type | Null | Rules |
|---|---|---|---|
| `CustomerId` | as on the invoice | yes | Needed. A named one, as on the invoice |
| `Reference` | nvarchar(100) | yes | Such as the number of a signed note, which several deliveries may share |
| `SalesCardId` | as on the invoice | yes | `[Derived]`, at Save and at closing: the sale of the first line |
| `MoreSales` | int | no | `[Derived]`, at Save and at closing: how many other sales there are |

Both columns are only for show. The list finds the sale of any line (§10).

**The day of the delivery** is the document date. Its label is "Delivered on", or "Returned on" while every line goes
back.

- **A service that ended in an earlier month** counts on its last day, in the part `delivered:<day>` (spec 0053 §7.4).
- **Example —** a delivery of 5 May reports April and May on two lines. The line for all of April counts on 30 April.

**The lines,** `trade.SalesDeliveryLine`, have `DeliveryId`, and as on the invoice `SalesCardId`, `CurrencyId`,
`ItemId`, `Text`, `Quantity`, `UnitId`, `UnitPrice`, `Net`, `ServiceFrom`, `ServiceTo` and `CenterId`.

- **Needed** are the currency, the item, and the price unless units go back. Goods also need the quantity, and an item
  `OverTime` its service dates.
- **A negative quantity** takes back what was delivered. The units go back at the value at which they were delivered
  (spec 0053 §7.2). A service without a quantity is taken back with a price below zero.
- **It has no tax and no discount.** The price is an estimate until the invoice comes (spec 0053 §7.3).
- **Lines without a sale** share one that closing opens.

**Indexes** of the four tables and their lines:

| Table | Indexes |
|---|---|
| All four | (`CustomerId`, `DocumentDate`) |
| The two invoices | (`SalesCardId`); unique (`InvoiceCardId`) where filled |
| Credit memos | (`CreditedCardId`) |
| Delivery lines | (`SalesCardId`) where filled |

## 4. The invoice at work

The user types customer, item, quantity and price. This section says what Tellma adds: proposals (§4.1), figures (§4.2),
and the day on which the revenue counts (§4.3). §4.4 lists what is checked. Most of it holds for prepayment invoices and
deliveries too.

### 4.1 What is proposed

Tellma proposes a value where it knows one. It never replaces a value that somebody typed (spec 0042 §6.5).

- **While the user types,** the page proposes currency, due date, unit, price, quantity and tax code. An assistant asks
  `trade-terms/propose` for them (spec 0053 §4.4).
- **Without a proposal** for the tax code, the user picks it.
- **The bank account** is proposed when only one active one has the currency of the paper.
- **Save fills none of these.** It fills what follows from the rest: `Delivery` and `ExpectedOn` (§4.3),
  `DiscountAmount` from a percent (§3.1), the prepayments left on the sale (spec 0053 §8) and wallet lines (spec 0052
  §7.3). §3.3 says what it fills on a credit memo.

**"Take over from the sale"** spares the user typing the lines. It opens a window of the items that were delivered or
agreed, and not invoiced (spec 0053 §4.4). Each row shows what was delivered, what is still to be invoiced, and the
price. An item whose units have two prices has a row for each price. A row that the user ticks becomes a line.

**When no sale is named,** closing opens a new one. The field says so before:

- Its hint is "Empty: a new sale is opened.", or "Noor Stores has 2 open sales. Empty: a new one is opened."
- In view mode a draft says "A new one, opened at closing".

`OpensInto` of the voucher (spec 0053 §7.2) names the member in which closing stores the Id of the new sale: `Lines` on
a delivery, else `SalesCardId`. A credit memo opens no sale.

**A new sale can be wrong.** Suppose `SD-0009` has reported 40 boxes, and so their revenue. An invoice for the same
boxes without a sale would open a second sale, find no delivery there, and count the revenue twice. So closing asks
`Trade.SaleNotNamed` when both hold:

- an invoice, a prepayment invoice or a delivery line names no sale;
- an open sale of the customer has something for it.

The window asks: "No sale is named, and Noor Stores has open ones. Does this belong to one of them?" It offers "A new
sale", and the sales found, each with its `reason`:

| `reason` | Text | What the sale has |
|---|---|---|
| `delivered` | Delivered and not invoiced yet | an item of the invoice; for a prepayment invoice any item |
| `agreed` | Agreed and not invoiced yet | the same |
| `toCome` | Still to come | an item of the delivery, agreed or invoiced |
| `money` | Money waits for it | a prepayment or wallet money left |

The window always has Back, and beside it the one button that fits the choice (spec 0037 §I.3):

- **While nothing is chosen,** this is "Close anyway", and it is disabled (`ready`).
- **"A new sale"** is a plain yes. While it is chosen, the button is "Close anyway".
- **A sale** has the button "Use this sale" in place of "Close anyway" (`ownButton` is false).
  - It closes the window and sends nothing. Then it turns the page to edit mode, and fills the sale in on the form
    (`page`), on a delivery in each line without one.
  - When the sale has the reason `delivered`, the button also empties `Delivery` on the lines that say `DeliveredNow`.
  - The user saves again, because Save works out delivery and prepayments from the sale.
- **When a single sale** has the reason `delivered` or `toCome`, it is chosen beforehand.
- **In a list, and for a user who may not save the voucher,** there is no form to fill in. The sales are shown, but only
  "A new sale" can be chosen, and nothing is chosen beforehand.
- **Sales that the caller may not read** are not shown, but counted (`more`).

### 4.2 Figures

The class `SalesFigures` works out every figure on the server, at Save and at closing, and in memory for the action
`work-out` (spec 0049 §5.3). The page shows the same figures while the user types, with `TmDecimalMath`. One file of
cases tests both.

Each line goes through four steps, rounded to the decimals of the currency:

1. Quantity × price, or the price alone when there is no quantity.
2. Less the discount of the line.
3. Less a share of the discount on the whole invoice, spread by the amounts of step 2 with `largest-remainder` (spec
   0048 §5.1). This is `Net`.
4. `Tax` = `Net` × the rate of the tax code on the supply date of the tax fact (§5.2), rounded on each line.

**Example —** an invoice has paper for 1,000.00 at 5% and freight for 500.00 at zero, and 10% off the whole. The total
is 1,395.00:

| Line | After step 2 | Share of the discount | `Net` | `Tax` |
|---|---:|---:|---:|---:|
| Paper, 5% | 1,000.00 | 100.00 | 900.00 | 45.00 |
| Freight, zero | 500.00 | 50.00 | 450.00 | 0.00 |
| In all | 1,500.00 | 150.00 | 1,350.00 | 45.00 |

**On a prepayment invoice** a line has only an amount. With `AmountsIncludeTax`, `Net` = amount / (1 + rate), rounded,
and `Tax` = the rest. So 1,050.00 at 5% is 1,000.00 and 50.00.

**The lines of a prepayment invoice are proposed** by `POST sales-prepayment-invoices/propose`. It takes `salesCardId`,
`currencyId`, and either `percent`, or `amount` and `amountsIncludeTax`.

- **How it spreads.** It looks at what is agreed or delivered on the sale and not invoiced. Each tax code gets the same
  share of what is left there, with `largest-remainder`. With nothing left, the user picks a tax code.
- **Example —** 10,000.00 at 5% and 5,000.00 at zero are left. A prepayment of 20%, or of 3,000.00 before tax, gives
  lines of 2,000.00 and 1,000.00.

**On a paper that is open for changes** the figures stay as they were last closed, and so does `DeliveredOn` (§4.3).
Only two things change them:

- a change to a field that feeds them;
- the Save or closing that follows "Work out again", while the mark of that action stands (spec 0049 §5.3).

### 4.3 Is it delivered?

Revenue belongs to the day of the delivery, not to that of the invoice. So `Delivery` on each line says whether the
customer has it, and which voucher tells the books:

| `Delivery` | Meaning | Move (spec 0053 §7.2) |
|---|---|---|
| `DeliveredNow` | This invoice alone reports the delivery | `Invoiced`, with `Delivers` |
| `RecordedEarlier` | A delivery voucher has reported it | `Invoiced` |
| `StillToCome` | It is billed ahead. A delivery follows | `Invoiced` |

**Save fills an empty `Delivery`,** because the books often know the answer. The first question with a yes decides:

```mermaid
flowchart LR
    A{"All of it<br/>accrued?"} -->|"yes"| R["RecordedEarlier"]
    A -->|"no"| B{"Some of it<br/>lies ahead?"}
    B -->|"yes"| S["StillToCome"]
    B -->|"no"| C{"Some of it<br/>accrued?"}
    C -->|"yes"| E["RecordedEarlier"]
    C -->|"no"| N["DeliveredNow"]
```

The rules in full:

1. `RecordedEarlier`, when all of it is accrued on the sale.
2. `StillToCome`, when some of it lies ahead: a service that runs into a month after the invoice, or a supply date after
   today, which `ExpectedOn` then takes.
3. `RecordedEarlier`, when some of it is accrued. The cell shows "8 of 10 recorded, 2 still to come".
4. `DeliveredNow`, on the days that `DeliveryDay.Of` answers (spec 0053 §7.2).

**When Save judges again.** Save fills `Delivery` anew when it is empty: after the user has cleared the cell, or because
another item on the line has emptied it. A value that the same Save sends is kept.

**Another sale in the header** leaves the lines as they are (spec 0042 §6.2). Closing asks `Trade.DeliveryDiffers`,
below, when they do not fit the books of the new sale.

**The day of a line `RecordedEarlier`** is the last day of the deliveries that it clears. It stands in `DeliveredOn`,
and the tax takes it when the user has typed no supply date (§5.2).

- **Tellma works it out** with the figures (§4.2), at Save and at closing. So it follows another sale in the header.
  - **Example —** a line on an invoice of 10 April clears a delivery of 28 March. Then the header gets another sale,
    whose goods came on 3 April. The next Save writes 3 April, and the VAT moves to the second quarter.
- **For an item `OverTime`** it stays empty.
- **When goods came in two months,** closing asks `Trade.SupplyInTwoMonths`: "These were delivered in March and April.
  For the right VAT period, make a line for each month." A day after the invoice date counts as the invoice date here,
  as it does for the tax.

**A service that runs on** gets a delivery for each month. Where the user picks `DeliveredNow`, the invoice reports the
months up to its own, and the later ones stay an advance.

**Example —** 12 months of support at 1,000.00, from January, are invoiced on 1 January. With `StillToCome` all
12,000.00 is an advance, and each monthly delivery turns 1,000.00 of it into revenue. With `DeliveredNow` the invoice
reports January itself, and 11,000.00 stays an advance.

**When `Delivery` does not fit the books.** For each sale and item, closing compares the lines with what the books hold
without this invoice, and asks `Trade.DeliveryDiffers`:

| `reason` | When | Text |
|---|---|---|
| `lessRecorded` | More is `RecordedEarlier` than is accrued | "8 of 10 BOX were recorded as delivered. The other 2 count as still to come." |
| `alreadyRecorded` | More is accrued than is `RecordedEarlier`. Only for an item with a line `DeliveredNow` | "8 BOX were delivered before and not invoiced yet. Were 10 more delivered with this invoice?" |
| `moreRecorded` | A line `RecordedEarlier` without a quantity bills fewer units than are accrued, and its amount is above that of the units it clears | "2 EA were delivered and not invoiced yet. This line bills 1 of them. If it bills both, type the quantity 2." |

In the last row an empty quantity counts as 1 (spec 0053 §7.1). Any other invoice for a part of what was delivered asks
nothing.

**A delivery may repeat an invoice.** Suppose a stage of a project was billed with `DeliveredNow`, and gets a delivery
when the customer accepts it. Its revenue would count twice. So closing a delivery asks `Trade.DeliveryDiffers` with the
reason `reportedByInvoice`: "An invoice has reported 1 EA as delivered. Was 1 more delivered?"

- **For an item `AtPoint`** it asks when an invoice itself has reported units of the item, and more units come than were
  still to come on the sale, agreed or invoiced.
- **For an item `OverTime`** it asks when an invoice itself has reported the same month.
- **What a credit memo or a delivery took back** does not count as reported.

**When it was the same delivery,** the user goes back, and no delivery is needed. Only an invoice that reported it too
early is corrected:

- **Usually** the user opens the invoice, picks "Still to come" and closes it again. Then the delivery is closed.
- **While the invoice is accepted** (§7.2), a delivery below zero takes back what it reported.

### 4.4 Checks

A Save lists what these checks find. Closing refuses the voucher, or asks where the code is marked (?). In the column
On, I is the invoice, P the prepayment invoice and D the delivery.

| On | What must hold | Else | Arguments | Text |
|---|---|---|---|---|
| I P D | The customer is a named one | `Gl.Cards.NamedOneNeeded` (spec 0044 §14) | `kind` | Choose a named customer. |
| I P D | A voucher without a sale fits no open one | `Trade.SaleNotNamed` (?) | `customer`; `sales`: `id`, `code`, `name`, `reason`; `more` | §4.1 |
| I P D | The currency is that of the sale, when it has one | `Trade.CurrencyDiffers` | `currency`, `expected` | This sale is in AED. |
| I P | Quantity, or `Amount` of a prepayment line, is above zero | `Trade.AmountNotPositive` | | It must be above zero. |
| I | Price, discount and `Total` are not below zero | `Trade.AmountNegative` | `property` | It can't be below zero. |
| I | A discount is not above what it is taken from | `Trade.DiscountTooLarge` | `amount` | It can't be more than 480.00. |
| P | Each tax code stands once | `Trade.TaxCodeTwice` | `taxCode` | S5 stands on another line already. |
| I D | `ServiceTo` is not before `ServiceFrom` | `Trade.ServiceDatesReversed` | `from`, `to` | The service ends before it begins. |
| D | Service dates lie inside one month | `Trade.ServiceInTwoMonths` | `line` | Make a line for each month. |
| D | A quantity that goes back has no price | `Trade.PriceOnReturn` | `line` | A quantity that goes back has no price. |
| I | `DeliveredNow` is not after today | `Trade.DeliveredInFuture` | `line`, `date` | This day is after today. Choose "Still to come". |
| I | A service with `DeliveredNow` has begun by the month of the invoice | `Trade.ServiceNotBegun` | `line`, `serviceFrom` | The service begins in January 2027. Choose "Still to come". |
| I | Goods recorded earlier came in one month | `Trade.SupplyInTwoMonths` (?) | `line`, `from`, `to` | §4.3 |
| I D | It fits what was recorded and taken back (§6.2) | `Trade.DeliveryDiffers` (?) | `lines`: `line`, `reason`, `recorded`, `invoiced`, `unit` | §4.3, §6.2 |

- **`recorded` and `invoiced`** are the first and the second figure of each text of `Trade.DeliveryDiffers`. `unit` is
  the code of their unit, such as `BOX`, and null when there is none.
- **A center** is asked only on a line that makes revenue, and only when several are possible: neither the GL account
  nor the company leaves a single one (spec 0045 §3.2).
- **A total of zero** is lawful, as when prepayments cover the invoice.

## 5. Posting

This section shows which entries closing makes of each voucher, what the voucher states for the tax return, and four
examples with figures.

Each voucher has a posting rule, but none adds entries of its own. `ToMoves()` of the voucher decides what is posted
(spec 0053 §7.2).

| Voucher | Rule | Derives from |
|---|---|---|
| Invoice | `SalesInvoicePosting` | `BilledPosting<T>` |
| Prepayment invoice | `SalesPrepaymentPosting` | `BilledPosting<T>` |
| Credit memo | `SalesCreditPosting` | `CreditPosting<T>` |
| Delivery | `SalesDeliveryPosting` | `DeliveryPosting<T>` |

### 5.1 Entries

Dr is a debit and Cr a credit. The first column has the role of the entry, then the purpose that finds its GL account.
Where it has the role alone, the purpose has the same name with a dot, such as `trade.accrued-income`.

| Role, purpose | Invoice | Prepayment invoice | Credit memo | Delivery |
|---|---|---|---|---|
| `receivable`, `trade.receivable` | Dr total | Dr total | | |
| `trade-credited`, `trade.receivable` | | | Cr total | |
| `revenue`, `trade.revenue` | Cr delivered now | | Dr taken back | Cr delivered |
| `trade-accrued-income` | Cr delivered before | | Dr delivered, and stays so | Dr not invoiced yet |
| `trade-customer-advance` | Cr still to come | | Dr what had not come | Dr invoiced before |
| `trade-customer-prepayment` | Dr taken off | Cr net | Cr given back; on a prepayment invoice Dr | |
| `tax`, `gl.output-tax` | Cr each line | Cr each line | Dr each line | |
| `trade-tax-taken-off`, `gl.output-tax` | Dr taken off | | Cr given back | |
| `trade-customer-wallet` | Dr used, Cr released | the same | Cr released | |
| `trade-settled`, `trade.receivable` | Cr used | the same | | |
| `trade-released`, `trade.receivable` | Cr released, below zero | the same | Dr released | |

- **What an entry names.** The customer stands on every entry but revenue and tax. Each entry on `trade.receivable`
  names the invoice card. Revenue names sale, item, center, quantity and service dates. The others are as in spec 0053
  §7.6.
- **Which line it names.** An entry that a line makes names this line (`Line = line`, spec 0049 §3.3). Receivable and
  credited are owed on the whole paper, and name no line.
- **Parts.** One voucher may make several transactions, its *parts* (spec 0047 §1). `main` has the document date.
  Deliveries of other days, wallet lines and corrections of other vouchers are parts of their own (specs 0053 §7.4 and
  0052 §7.3).
- **Revenue of an earlier day** stands in a part of that day, and `main` clears what that part leaves open:
  - on an invoice Dr Accrued income, Cr Sales, as in example 1 of §5.3;
  - on a credit memo Dr Sales, Cr Customer advance (spec 0053 §9.1).
- **Corrections of an earlier voucher** are booked for that voucher, which is neither opened nor reversed (spec 0053
  §7.4). Each entry names the line that corrects and the line that is corrected.
  - What a correction takes back stays on its side as a negative amount. What it adds is an ordinary entry. Examples 3
    and 4 of §5.3 show both.
  - A credit memo is a document of its own. What it credits and releases are ordinary entries, on the sides that the
    table shows. Only what a later voucher has corrected on the memo is taken back below zero, when the memo is closed
    again (spec 0053 §7.4).
- **Fields that change no entry.** The rules name these as `Ignored` (spec 0049 §5.2): `Text`, `CustomerReference`,
  `Subject`, `ExpectedOn`, `BankAccountId`, `Reference`, `IsProposed`.

### 5.2 Tax facts

Each tax entry has a *tax fact*, which holds what a tax return needs to know of it (spec 0047 §3.3). The voucher states
it in a `TaxLine`:

| `TaxLine` | Line of an invoice or prepayment invoice | Line of a credit memo | Prepayment taken off, on an invoice | Prepayment given back, on a memo |
|---|---|---|---|---|
| `TaxCodeId`, `Base`, `Tax` | of the line | of the line | of the row, on the other side | of the row, on the other side |
| `Rate` | of the `SupplyDate` below | of the invoice line | of the prepayment invoice | of the prepayment invoice |
| `SupplyDate` | the day that counts, below | the date of the memo | the latest one in the first column for that tax code, else the document date | the date of the memo |

**The day that counts** for the tax of a line is the first of these that exists, but never one after the document date:

1. the `SupplyDate` of the line;
2. on a line `RecordedEarlier`, its `DeliveredOn` (§4.3);
3. the document date.

An invoice makes its tax due, also when the delivery comes later. The revenue still counts on the day of the delivery.

**Example —** an invoice of 25 May bills a stage that the customer accepts on 5 June, and it is closed on 8 June. The
revenue counts on 5 June, and the tax on 25 May. Closed on 25 May as "Still to come", it would have the same tax day.

The other fields are the same on every paper:

- `PartyId` is the customer's party, and `PartyName` and `PartyTaxNumber` are the printed facts.
- `IsOwnPaper` is true, and `PaperDate` is the document date.
- `ItemId`, `Quantity`, `UnitId`, `ServiceFrom` and `ServiceTo` are those of the line, and empty where it has none (spec
  0053 §7.2).

### 5.3 Examples

All sales are to Noor Stores, in AED, with tax at 5%.

**1. Delivered in March, invoiced in April.** The revenue belongs to March, and April only bills it.

| Day | Voucher | Debit | Credit |
|---|---|---|---|
| 28 March | `SD-0009`: 40 boxes at 25.00 | Accrued income 1,000.00 | Sales 1,000.00 |
| 3 April | `INV-0044`: the same | Trade receivables 1,050.00 | Accrued income 1,000.00, VAT 50.00 |

Without `SD-0009`, the user types the supply date 28 March on the invoice, and the first row is the part
`delivered:20260328` of `INV-0044`. Either way the VAT belongs to 28 March, in the first quarter.

**2. Half is billed ahead,** and paid. The sale is 10,000.00 before tax.

| Day | Voucher | Debit | Credit |
|---|---|---|---|
| 12 January | `SPI-0002`: 5,250.00 with tax | Trade receivables 5,250.00 | Customer prepayment 5,000.00, VAT 250.00 |
| 20 March | `SD-0012`: all of it | Accrued income 10,000.00 | Sales 10,000.00 |
| 3 April | `INV-0050`: 10,500.00 less 5,250.00 | Trade receivables 5,250.00, Customer prepayment 5,000.00, VAT 250.00 | Accrued income 10,000.00, VAT 500.00 |

All tax of `INV-0050` belongs to 20 March. So the first quarter has 250.00 + 500.00 − 250.00 = 500.00, and the second
none.

**3. A delivery reported late.** 40 boxes at 25.00 left on 10 March. `INV-0052` of 20 March bills them as still to come,
because nobody had reported the delivery. `SD-0015`, dated 10 March, reports it and is closed on 5 April:

| Day | Booked by | Booked for | Debit | Credit |
|---|---|---|---|---|
| 20 March | `INV-0052` | the same | Trade receivables 1,050.00 | Customer advance 1,000.00, VAT 50.00 |
| 10 March | `SD-0015` | the same | Accrued income 1,000.00 | Sales 1,000.00 |
| 20 March | `SD-0015` | `INV-0052` | | Customer advance (1,000.00), Accrued income 1,000.00 |

The last row corrects the invoice. It takes the advance back, and adds the credit that clears the accrued income. Both
entries name line 1 of `SD-0015` and line 1 of `INV-0052`. Advance and accrued income are then zero.

Had the boxes left on 25 March, nothing would be corrected. `SD-0015` would debit the customer advance and credit sales
with 1,000.00 each.

**4. An invoice at another price.** `SD-0009` of example 1 took 25.00 a box. `INV-0044` bills 24.00 instead:

| Day | Booked by | Booked for | Debit | Credit |
|---|---|---|---|---|
| 28 March | `SD-0009` | the same | Accrued income 1,000.00 | Sales 1,000.00 |
| 28 March | `INV-0044` | `SD-0009` | Accrued income (40.00) | Sales (40.00) |
| 3 April | `INV-0044` | the same | Trade receivables 1,008.00 | Accrued income 960.00, VAT 48.00 |

The second row takes back 1.00 a box from accrued income and from sales. At 26.00 a box it would add as much: Dr Accrued
income 40.00, Cr Sales 40.00.

## 6. The credit memo

A credit memo tells the customer that less is owed on one invoice. This section says what each purpose fills in (§6.1),
whether the revenue goes back too (§6.2), and what happens to prepayments and payments (§6.3, §6.4). The rules that hold
for sales and purchases alike are in spec 0053 §9.1.

### 6.1 Four purposes

The user first says why the invoice is corrected. The purpose decides which lines Tellma writes, and what is left to
type:

| `Purpose` | Lines of the memo | What the user does |
|---|---|---|
| `InvoiceCanceled` | Tellma writes all that remains, at each Save | sets only `TakesBack` |
| `Returned` | filled with all that remains | lowers quantities, deletes or adds lines |
| `PriceReduced` | name the invoice lines, and have no quantity | gives an amount before tax or a percent, for lines or for the whole invoice |
| `AdvanceReturned` | on a prepayment invoice: what was billed, less credited, less taken off | lowers amounts |

- **On an invoice** the first three can be chosen, and `InvoiceCanceled` is proposed.
- **On a prepayment invoice** only the last is possible. So the page shows "Prepayment returned" as text in place of the
  choice.
- **`POST sales-credit-memos/propose`** takes `creditedCardId`, `documentId`, `purpose`, and for a reduction `percent`
  or `amountBeforeTax`. It answers what the invoice owes, and the memo lines. Each has these facts of its invoice line:
  - `Ordinal`, item, text, unit and tax code;
  - the quantity and the amount before tax that were billed;
  - the quantity, amount and tax that are left when this memo is not counted.
- **The details extra `credited-lines`** brings the same facts for each line of a stored memo, with a read and with a
  Save. So whoever reads the memo sees them, also after it is closed.

**A quantity takes its share of what is left** on the line, `Net` and `Tax` alike, by the units left. The last units
take the rest.

**Example —** a line of 10 units at 100.00 was lowered by 300.00 before, so 700.00 is left. 5 of the units are 350.00,
and 9 are 630.00.

### 6.2 Is the delivery taken back?

A credit lowers what the customer owes. Whether the revenue falls too depends on the delivery: goods may come back, or
stay with the customer. `TakesBack` says it for each line. Tellma proposes an answer:

| `Purpose` | Proposed |
|---|---|
| `Returned` | on for units that were delivered, whichever voucher reported it; off when all of them came back on a delivery |
| `InvoiceCanceled` | on when the invoice reported the delivery itself, else off |
| `PriceReduced`, `AdvanceReturned` | off, not editable |

An answer that differs from the proposal stays when Tellma writes the lines again.

**While nothing of the line was delivered,** `TakesBack` stays empty.

- **When a delivery is closed after the last Save of the memo,** closing the memo fills in the proposal, which the user
  has not seen yet. The entries then differ from those shown, so it warns with `Gl.Posting.EntriesDiffer` (spec 0049
  §4.4).
- **On a line that was closed with an empty `TakesBack`,** Tellma leaves it empty. What came later is not taken back.

**What it does**

- **On:** the revenue of the units that came goes back.
- **Off:** the revenue stands. The units count as delivered and not invoiced, so their income is accrued again.
- **Units that have not come** leave the advance.

**The day on which the revenue goes back**

- **For goods that come back** it is the date of the memo.
- **For an invoice canceled, or a service,** it is the days on which the invoice counted it, because that revenue was
  never earned (spec 0053 §9.1, example 2).

**No unit goes back twice.** When 4 of 10 came back on a delivery, the memo takes back 6. The other way round, a
negative delivery after a memo that took units back asks `Trade.DeliveryDiffers` (`takenBack`): "A credit memo took 10
BOX back. Did 10 more come back?"

**Example —** 10 boxes of `SD-0009` and `INV-0044` (§5.3) come back on 5 April. A memo may do all of it, or follow a
delivery of −10. The customer owes 262.50 less either way:

| Way | Voucher | Debit | Credit |
|---|---|---|---|
| Memo alone | Memo | Sales 250.00, VAT 12.50 | Trade receivables 262.50 |
| Delivery, then memo | Delivery of −10 | Sales 250.00 | Customer advance 250.00 |
| | Memo | Customer advance 250.00, VAT 12.50 | Trade receivables 262.50 |

**A lower price** counts on the day of the delivery.

- **When the month of this day is closed,** the first open day after it counts, but never a day before that of the memo
  (spec 0049 §4.3). The same holds for the days above.
- **For a delivery of an earlier year** closing asks `Trade.CostOfEarlierYear` (spec 0053 §9.1), and stores the answer
  in `CostOn`. Each choice has a hint:
  - `Delivery`, which is proposed: "The reason existed when the year ended, such as a wrong price or a promised
    discount."
  - `Memo`: "The reason came later, such as a favour."

### 6.3 An invoice that took off a prepayment

Such an invoice itself billed only the rest of the price, and a memo on it may be larger than that rest. The memo goes
through two steps at each tax code:

1. It lowers what the invoice itself billed there.
2. What goes beyond that is given back to the prepayment invoices that were taken off at that code, the last one first.
   It stands in rows of `SalesCreditMemoAdvance`.

This does not lower the prepayment invoice: what is given back can be taken off again.

**Example —** `INV-0050` of §5.3 billed 5,250.00 itself, and a memo credits all of it. `SD-0012` had reported the
delivery, so the revenue stands and the income is accrued again:

| Debit | Credit |
|---|---|
| Accrued income 10,000.00, VAT 500.00 | Trade receivables 5,250.00, Customer prepayment 5,000.00, VAT 250.00 |

**Two tax codes.** An invoice has 1,000.00 at 5% and 1,000.00 at zero, less a prepayment of 1,050.00 at 5%. So it billed
nothing itself at 5%. A memo on the first line gives all 1,050.00 back to the prepayment, and the second line stays
owed.

### 6.4 Checks

A Save lists what these checks find, and closing refuses the memo.

| What must hold | Else | Arguments | Text |
|---|---|---|---|
| The credited card is one of a sale. Refused at Save too | `Trade.WrongCard` | `card` | spec 0052 §4.3 |
| Its invoice is not canceled | `Trade.InvoiceCanceled` | `invoice` | INV-0060 is canceled. |
| The purpose fits the invoice | `Trade.WrongPurpose` | `invoice`, `purpose` | The reason "Lower price" does not fit SPI-0001. |
| Each line names a line of the invoice, and no line twice | `Trade.InvoiceLineWrong` | `invoice` | This is no line of INV-0060, or it stands here twice. |
| Quantity and `Net` are above zero | `Trade.AmountNotPositive` | | §4.4 |
| Not above what remains on the line | `Trade.CreditTooLarge` | `line`, `left` | spec 0053 §9.1 |
| Not dated before the invoice | `Trade.CreditBeforeInvoice` | `invoice`, `date` | spec 0053 §9.1 |

The page never offers a purpose that does not fit. So `Trade.WrongPurpose` comes only from a link, an import or a
program, and stands on no field.

**Money that the invoice does not need.** After the memo, the customer may have paid more than is owed. What the invoice
took from a wallet goes back to that wallet first. The rest goes to the wallet that `Wallet` names (spec 0052 §7.4).

**Example —** an invoice of 1,050.00 was paid with 300.00 from the customer's own wallet and 750.00 by bank. A memo of
450.00 gives the 300.00 back to the own wallet, and the rest is 150.00. Beside `main` it books two parts, both Dr Trade
receivables, Cr Customer wallets: `own-wallet` with 300.00 and `wallet` with 150.00. A memo of 300.00 leaves no rest.

- **When a rest is left that differs from that of the last Save,** closing asks where to keep it: `Trade.FreedMoney`,
  with the arguments of spec 0052 §11.2 and in the window of spec 0052 §9.2. Its `amount` is the rest, and `onCancel` is
  false.
- **The answer** is `KeepIn` (spec 0052 §11.2), one of the two wallets. That of the memo is proposed. Closing stores the
  answer in `Wallet`, and works out the entries from it.
- **Whoever may close the memo** may accept the proposal. Another wallet changes the memo, so it needs the right to
  save it. `mayChange` tells the window whether the user has this right (spec 0052 §7.3).
- **With the customer's own wallet** the question of §8, `Trade.DepositOrInvoice`, is not asked for the rest (spec 0052
  §7.6).

## 7. A paper that the customer holds

The books and the customer's copy must say the same. So Tellma stores what a paper shows (§7.1), locks a paper that a
tax platform has accepted (§7.2), and can keep a PDF of each version that is about to change (§7.3).

This is the life of a paper. Neither a Cancel nor an acceptance can be taken back:

```mermaid
stateDiagram-v2
    direction LR
    state "Open for changes" as Open
    state "Accepted: only files" as Accepted
    [*] --> Draft
    Draft --> Closed: Close
    Closed --> Open: Open
    Open --> Closed: Close, or Discard
    Closed --> Accepted: tax platform accepts
    Open --> Accepted: tax platform accepts
    Draft --> Canceled: Cancel
    Closed --> Canceled: Cancel
    Open --> Canceled: Cancel
```

### 7.1 What is printed

A distribution adds the `print` of each paper (§2, spec 0042 §4.6), because the layout follows the tax law of a country.
A paper always prints in today's layout, with the content that is stored for it. While it is open for changes, it prints
as it was last closed (spec 0041 §5.4). All that the layout shows stands on the paper or in its related rows:

- **On every paper:** number, dates, printed facts, `CustomerReference` and the name of the sale.
- **Of each line,** in the order of the lines: text, service dates, supply date as in the tax fact (§5.2), quantity,
  unit, price, discount, tax code and rate, net and tax. A prepayment line is quantity 1 of `Subject`.
- **Below the lines:**
  - the prepayments taken off, as lines below zero;
  - the sums for each tax code, and for a code that charges no tax also its treatment and its `ExemptionReason` (spec
    0046 §8);
  - `Total`, and the wallet money that pays it.
- **In a foreign currency:** `ExchangeRate`, `BookTotal` and `BookTax`.
- **On a memo:** the purpose, and the number and date of its invoice, which its invoice card has (spec 0052 §3.1). Then
  three figures before tax: the value before the memo (`NetBefore`), the correct value and the difference.
  - What goes back to prepayments is a line below zero. Difference, tax and `Total` are lower by it.

**Example —** a first memo takes 1,000.00 off an invoice of 10,000.00. It prints 10,000.00, 9,000.00 and 1,000.00. A
second memo of 500.00 prints 9,000.00, 8,500.00 and 500.00.

**The figures of the books** are stored at closing, so that no later rate or memo changes a paper. When closing works
the entries out, it takes `ExchangeRate`, `BookTotal` and `BookTax` from them, and `NetBefore` from the invoice and its
memos.

**The printed facts** are names, addresses and numbers of the customer and the company, as the paper shows them. The
component `PrintedFacts<T>` reads them in the first round trip of a closing and writes them, also when no entries are
worked out.

- **Read at closing,** from the customer, the company and the bank account, in the company's primary language (spec 0044
  §3.3). From then on the paper keeps its own text.
- **`SellerDetails`** has one fact per line: legal name, address, tax number and registration number. Then come the bank
  of `BankAccountId` and its IBAN or number.
- **On the lines** an empty `Text` takes the item's name, and `UnitCode` the code of the unit. Another item on a line
  empties `Text`, unless the same Save sends a new one.
- **Read anew** at each later closing that raises `PaperVersion`, so never on an accepted paper.

**When a fact has changed** for the same customer or bank account, closing asks `Trade.PrintedFactsDiffer` (`facts`:
`fact`, `party`, `old`, `new`): "The address of Noor Stores is new. The paper will show it. [ ] Keep the old one".

- **The window** has a row for each fact, with the old and the new text. `fact` is the column that holds it, such as
  `CustomerAddress` or `SellerDetails`, and `party` is the name of the customer or the company.
- **The answer** holds for all of them, so there is one box. It says whether to keep the old facts or take the new ones,
  `PrintedFactsAnswer([property: Required] bool? KeepOld)`. The new ones are proposed. No column holds the answer,
  because the printed facts show what became of it.
- **When name or tax number becomes another one,** the entries are worked out too (`WorkOutAgain`, spec 0049 §5.2), so
  that the tax facts agree.

**Today's texts** are those that a closing would store. Beside the window above, two places show them. In all three,
only a user who may read parties sees the new address of the customer:

- The details extra `printed-facts` of a draft or an open paper has them, and marks those that differ.
- `OnPaperAsync` (spec 0041 §5.3) fills them into the answer of the action `paper`, on header and lines, for a paper
  that was never closed.

**A tax platform** gets city and country of the party as they were at `FactsReadAt` (`ITemporalReader`, spec 0039 §9).

### 7.2 Accepted by a tax platform

Once a paper is accepted, the tax authority has it as it was sent, and it may not change. The module that connects the
platform makes one call to lock it:

```csharp
public interface ISalesPaperLock   // scoped; for every type of SalesPaper<T>()
{
    Task<PaperLockResult> LockAsync(int documentId, int paperVersion, DateTimeOffset acceptedAt);
}
public enum PaperLockResult { Locked, AlreadyLocked, ClosedAgainSince, Canceled }
```

Between sending and the answer, somebody may have changed the paper. So the module names in `paperVersion` the version
that it sent:

```mermaid
sequenceDiagram
    participant X as Tax platform
    participant M as Module
    participant T as Tellma
    M->>X: INV-0107 as last closed, PaperVersion 2
    X-->>M: accepted
    M->>T: LockAsync, version 2
    alt PaperVersion is 2, not canceled
        T-->>M: Locked, or AlreadyLocked
    else another version, or canceled
        T-->>M: ClosedAgainSince, or Canceled
    end
```

**The answer** is the first result that fits, and only `Locked` writes something:

| Result | When |
|---|---|
| `Canceled` | The paper is canceled |
| `ClosedAgainSince` | The paper has another `PaperVersion` than the one sent, also when it is locked already |
| `AlreadyLocked` | This version was locked before |
| `Locked` | In every other case |

- **To lock,** the call sets `LockedAt` with an `UPDATE` that compares `PaperVersion` and state. It also writes the
  event `lock`, "Accepted by the tax platform" (`Track<T>`, spec 0037 §T.1), in the name of the scope's user.
- **The document gets a new version:** the same `UPDATE` writes `ModifiedAt` and `ModifiedById`. So a Save, a closing or
  a Cancel that read the paper just before the lock is stopped with 409 (step 3 of spec 0041 §5.5), and an Overwrite is
  worked out again (step 4). The check below judges the next attempt.
- **The call needs no right,** and it has no route.
- **While an answer is awaited** nothing is locked. A module may refuse Open and Cancel meanwhile.

**What the lock does.** The page learns it with every read, and a check enforces it:

- **For the page,** while `LockedAt` is filled on a paper in force, `SalesPaperService<T>` answers `LimitOnRecord` (spec
  0041 §5.3) with `FilesOnly`. It answers `RefuseOnRecord` (spec 0015 §3.1) for `action:cancel` and `action:work-out`.
  Otherwise the base answers.
- **On the page** a closed paper then has the chip "Final" beside "Closed" (spec 0042 §3.2). Its tooltip is the text of
  the code below.
- **The code** of both answers is `Trade.MemoAccepted` on an `ICreditDocument`, else `Trade.InvoiceAccepted`. It has no
  arguments.
- **The check `LockedPaper<T>`** reads `LockedAt` from the stored row. It never reads it from `LastClosed`, the version
  kept when the paper was opened, which may be older than the lock.

| On an accepted paper | Result |
|---|---|
| Open, to add a file | allowed, with `Limit(FilesOnly, …)` |
| Change a field, a line, the order of the lines or a wallet line | refused with `Document.LimitedToFiles`, and the code above as its `reason` |
| Remove a file of the last closed version, or change its caption | refused with `Document.FilesKept`, and the code above as its `reason` |
| Cancel; Work out again, also in a list | refused with the code above |
| Close, when Work out again was pressed before the lock | refused with the code above |
| Changes saved before the acceptance and not closed yet | can only be discarded |
| Payments, wallet vouchers and credit memos | allowed |
| Entries that other vouchers make under it | allowed |

### 7.3 The PDF of a version that was replaced

The customer may hold a version that Tellma has replaced since. A distribution can keep a PDF of it, by registering a
printer:

```csharp
public interface ISalesPaperPrinter   // optional, at most one; the module registers none
{
    bool CanPrint(string resource);
    Task<Stream> PrintAsync(string resource, SalesPaperEntity lastClosed);   // one PDF, at most 20 MiB
}
```

**When.** The PDF shows the last closed version. It is kept before the first change to that version is stored:

- **Usually** by the first Save of an open paper that changes what the paper prints (§3). Later Saves and the closing
  keep no second one, because the stored paper then differs from its last closed version already.
- **When no Save changed it,** as after "Work out again", by the closing that raises `PaperVersion`.
- **After a Discard** the next change keeps the same PDF once more.

`SalesPaperService<T>` then takes these steps:

1. It awaits `ValidatedAsync()`, so nothing is printed while something is refused or asked. A closing has this method by
   spec 0015 §11.2, a Save by spec 0037 §T.3.
2. It prints `LastClosed(document)` (spec 0041 §5.3).
3. It stages the file, and notes its `KeepFileId` in the history (spec 0039 §6.4).

**The file**

- **Its name** is `{code}-{n}.pdf`, where `n` is the `PaperVersion` of the version that it shows. So the first change to
  `INV-0107` leaves `INV-0107-1.pdf` behind.
- **The history** shows "Previous version (PDF)" beside the change. Nobody can delete it.
- **No PDF is kept** of a paper that nobody changed, nor of one that got only a file.

**Limits**

- **When printing fails,** the Save or closing fails.
- **At most 20 PDFs** are made in one Save or closing, else `Trade.TooManyPrints` (`limit`).
- **A Save or closing that is worked out again** (spec 0037 §F.2) prints again, and the first file expires unattached.
- **The printer itself** loads names, such as that of a tax code.

## 8. Rules of one country

Tax laws differ, so two rules are switches. Both are off until `SalesRules` (§2) names them.

**`AskAboutDeposits()`** is for a country where money paid ahead may need a tax invoice. When a customer pays ahead,
Tellma asks whether the money is a deposit or gets a prepayment invoice (spec 0052 §7.6).

- **How.** It sets the option `prepayment` on the registration of `SalesPrepaymentInvoice`, which switches on that
  question.
- **"Prepayment invoice"** as the answer leaves a link. The invoice behind the link has the whole amount, tax included
  (§4.2), and the day of the money as `SupplyDate`.
- **Example —** a deposit of 1,050.00 becomes `SPI-0003` of 1,000.00 plus 50.00, paid from the wallet of the sale.

**`StopAfterDeclaration<T>()`** protects a tax return that was filed. The return has counted certain papers, and a later
change of their tax would make it wrong. So Tellma refuses that change with `Trade.TaxDeclared` (`return`, `taxCode`,
`before`, `after`, `way`), for every type of `SalesPaper<T>()`. The distribution knows the returns:

```csharp
public interface ITaxDeclarations
{
    string Tag { get; }   // a version tag; filing a return bumps it
    // for each filed return that counted a paper: its name, and the tax days that it holds; one row for each range
    Task<IReadOnlyList<DeclaredDays>> DeclaredAsync(IReadOnlyList<int> documentIds, IContextLoader loader);
}
public sealed record DeclaredDays(int DocumentId, DateOnly From, DateOnly To, string Return);
```

**Example —** the return `2026-Q1`, which goes to 31 March, counted `INV-0023` with 1,000.00 and 50.00. On 2 May
somebody lowers its total to 840.00, and closing refuses: "The return 2026-Q1 counted this invoice. Write a credit memo
instead." The memo falls in the second quarter. For a memo that was counted, the text is: "The return 2026-Q1 counted
this memo. Write a further memo for the difference instead."

**How it compares.** `DeclaredTaxStop<T>`, a public `PostingExtension<T>`, does the work:

1. It asks for the returns once, for all documents of the call.
2. It adds up base and tax, in the functional currency, for each row of `DeclaredDays`, tax code and rate. It takes the
   entries that `Reverse` and `Add` of the plan name (spec 0047 §6.1), each on the day of `TaxPeriods.DayOf` (spec 0048
   §9.3).
3. When a sum changes, it refuses.

- **Refused** are Cancel, another price, and a supply date that moves tax from one range of days to another.
- **Allowed** are another customer, center or wallet, and another item with the same tax code.
- **Such a paper is not final.** It can be opened, changed and closed again, except for what is refused above. The chip
  "Final" (§7.2) is for accepted papers alone.
- **When a distribution answers one range for each tax period,** every amount stays in its period.
- **A return filed while somebody closes the paper** is noticed, because the posting relies on `Tag` as on
  `gl.settings` (spec 0047 §6.4).

**Any other type with tax** may have it too, for the same returns:
`.PostingExtension<PurchaseInvoice, DeclaredTaxStop<PurchaseInvoice>>()`.

**The way out** is the argument `way`, and the text names it:

| Voucher | `way` | Text |
|---|---|---|
| A sales paper | that of §9 | in the words of §9 |
| A voucher of purchases | `supplier` | Enter the supplier's credit note. If the mistake is our own, correct the VAT with a journal voucher of today. |
| Any other | `journal` | Correct the VAT with a second voucher of today. |

## 9. Changing and canceling

The usual way to correct a paper is to open it, change it and close it again. This section says when that is allowed,
and what Tellma tells the user when the customer may hold the paper.

| The voucher | Open, change, close again | Cancel |
|---|---|---|
| Not accepted, whatever its date | allowed | allowed |
| Accepted | files only (§7.2) | refused |
| Paid | allowed; the money finds its place (spec 0052 §7.4) | allowed; all of it goes to the wallet |
| Its month is closed | allowed; the entries go to a later open day (spec 0049 §4.3) | the same |
| Counted in a filed return, when §8 is on | allowed only while the sums that §8 compares stay | refused |

**Later vouchers may rely on this one,** and then limit what can be done with it (spec 0053 §7.3 and §9.2):

| The voucher | Open, change, close again | Cancel |
|---|---|---|
| A credit memo stands on it | allowed, as long as the memo still fits | refused |
| A prepayment invoice that an invoice took off, until credit memos gave all of it back | refused: `Trade.AdvanceTakenOff` | refused with the same code |
| A memo that gave a prepayment back, which another invoice took off since | allowed, not below what that invoice uses, else `Trade.AdvanceTakenOff` | refused with the same code |
| A memo that gave a prepayment back, when the prepayment invoice was lowered or canceled after it | allowed, unless the invoice of the memo would take off more than is left: `Trade.AdvanceTooLarge` | refused with the same code when it would |
| A memo that lowered a price, when later memos credited every unit of the line | allowed, unless an amount would be left on the line: `Trade.CreditStands` | refused with the same code when an amount would be left |
| A delivery of which a part came back since | allowed, not below that part, else `Trade.NothingToReturn` | refused with the same code |

A prepayment invoice that was taken off while it was open can still be closed again, as in spec 0053 §9.2.

**An issued paper changes.** The customer may hold the old version. So Tellma warns with `Trade.IssuedPaperChanged`
(`what`, `way`) when closing again raises `PaperVersion`, and at every Cancel of a paper in force.

**The first sentence** says what changes. `what` is the first row that fits. On a memo the text has "a credit memo" in
place of "an invoice":

| `what` | When | Text |
|---|---|---|
| `canceled` | the paper is canceled | This cancels an invoice already issued. |
| `customer` | the customer differs | This changes the customer of an invoice already issued. |
| `tax` | net or tax of a tax code differs | This changes the VAT of an invoice already issued. |
| `text` | anything else, without a `way` | This changes INV-0023, which may be with the customer already. Send the new version. |

**The second sentence** follows after the first three. It begins "If the customer has received it, " and goes on with
the words of `way`:

| The paper was | `way` | What to do instead |
|---|---|---|
| an invoice, too high, or not due at all | `credit` | write a credit memo instead. |
| an invoice, too low, or for another customer | `replace` | credit all of it with a credit memo, and write the right invoice. |
| a credit memo, too small | `further` | write a further memo for the difference instead. |
| a credit memo, too large, or canceled | `rest` | credit the rest of the invoice, and write the right invoice. |

**Example —** the price on `INV-0023` is lowered: "This changes the VAT of an invoice already issued. If the customer
has received it, write a credit memo instead."

**On an accepted paper** the refusal says what to write:

- `Trade.InvoiceAccepted`: "The tax platform accepted this invoice. Write a credit memo instead."
- `Trade.MemoAccepted`: "The tax platform accepted this credit memo. Write a further memo, or credit the rest and write
  the right invoice."

**One window** asks everything (spec 0042 §5.3). For a paid invoice that is lowered, it first asks where the money stays
(spec 0052 §9.2), and then about the issued paper.

## 10. Pages

The four pages use `tmDocument`, `tm-document-page` and `tm-document-lines` of spec 0042. This section says what each
page adds to that frame. The last total of each paper is "Total".

| List | Columns after number, state and date | A link may set (`createValues`) |
|---|---|---|
| Sales invoices | customer, due date, total, currency | `CustomerId`, `SalesCardId`, `CurrencyId` |
| Prepayment invoices | customer, subject, due date, total, currency | the same, and `AmountsIncludeTax`, `Lines` |
| Credit memos | customer, invoice, reason, total, currency | `CreditedCardId`, `Purpose` |
| Deliveries | customer, sale, as "Office refit and 1 more" (§3.4), reference | `CustomerId`, `DocumentDate`, `Lines` |

- **A tile** of the list has the customer below, and the total at the top end. A delivery has its date there.
- **Filters** are customer, sale and, for the papers, "Accepted".
- **On deliveries** the filter of the column Sale looks at every line. The column states `filterIn: 'Lines'`, so its
  filter writes `any(Lines, SalesCardId in (42))` (spec 0037 Part B).
- **A date that a link sets** stays: `defaults` returns `values.documentDate ?? today` (spec 0037 §P.2).
- **A prepayment line that a link sets** has `Amount` and `SupplyDate`. When it has no tax code, `defaults` returns the
  lines of `propose` in its place (§4.2). When nothing is known, the page waits for the user's pick.
- **Copy** (spec 0042 §4.5) keeps the sale. It leaves out what belongs to one paper: due, supply, service and expected
  dates, `CustomerReference`, `Reference`, `Delivery`, the prepayments taken off and wallet lines, and on a memo
  `TakesBack`, `Wallet` and `CostOn`. These columns and lists have `[NotCopied]`.

**Buttons on a closed voucher,** also an accepted one, open the next voucher filled in, as on purchases (spec 0054
§10):

| Closed | Buttons |
|---|---|
| Invoice | "Credit memo"; "Return goods"; with a line `StillToCome` also "Deliver" |
| Prepayment invoice | "Credit memo"; while something is left to take off also "Final invoice" |
| Credit memo for `InvoiceCanceled` or `Returned` | "Return goods", while something on it stays delivered |
| Delivery of one sale that handed something over | "Sales invoice" |

**"Return goods"** opens a delivery with quantities below zero.

- **Its lines** are the goods that this invoice billed, or this memo credited, and that the customer still has. A
  service is not among them.
- **The button fills `Lines` itself,** from `trade-position/get` with the `documentId` of the voucher (spec 0053 §10.1).
  The answer has one row for each line of goods, by `lineType` and `lineId`, in the order of the lines. `defaults`
  returns no lines then, so these stay.
- **While nothing is left,** it does not show.

### 10.1 An invoice at 1200 px

```text
Sales invoices / INV-0041  [Open for changes]         [Save] [Save and close document] [Cancel]
| Document date * 10 Mar 2026     Customer *  Noor Stores              | Before closing
| Sale       SAL-0042 March …     Currency *  AED                      |  Nothing is missing.
| Due date   9 Apr 2026           Their ref.  PO-118                   | Payment
| Paid into  Main AED             Discount    -                        |  Total         1,050.00
| Remark     -                                                         |  From the wallet 300.00
| Lines 2 | Wallet 1 | Entries | Files 1 | Discussion                  |  Left to pay     750.00
|  #  Item      Quantity  Unit  Price  Disc.     Net  Tax code  Delivery
|  1  A4 paper        40  BOX   23.00      -  920.00  S5        Delivered 10 Mar 2026
|  2  Freight          -        80.00      -   80.00  S5        Delivered 10 Mar 2026
|  3                                                                   |
| [Take over from the sale]                                            | On the paper
|   Before tax 1,000.00   Tax 50.00   Total 1,050.00                   |  Noor Stores LLC, Dubai
```

**The lines**

- **A discount** is one text field, on a line and in the header: `10%`, or an amount such as `50.00`.
- **The amount of tax** always has a column after Delivery. The picture leaves it out.
- **The text** is a column between Delivery and the tax once a line has a text other than the name of its item. The
  center is a column once a line has one. Until then both stand only in the form of the line (spec 0042 §3.4).
- **A tax code** shows its code, with the name as tooltip, and from 1440 px on the name.
- **The pickers.** The unit cell uses `tmGlUnitsFor`, and the center lists `tmGlLowestCenters` (spec 0045 §9).

**The delivery cell** shows the state with its day: "Delivered 10 Mar 2026", "Recorded earlier, 28 Mar 2026" or "Still
to come, 20 Mar 2026". For a service with service dates, the first and the last day stand in place of the one day:
"Delivered 7 to 18 Dec 2026". An empty cell says "Filled in when you save". Its `editor` (spec 0037 §P.3) has the three
choices, supply date, service dates and expected day.

**Beside the lines**

- **The card "Payment",** beside an invoice in force, has the total, each payment and credit memo with a link, what
  came from a wallet, and "Left to pay". The figures are the extra `settlement` (spec 0052 §9.1), as last closed. While
  the invoice is open for changes, a line in the card says "As last closed" «كما في آخر إقفال».
- **The tab Taken off** is hidden while the sale has no prepayment. It has prepayment invoice, tax code, left, net and
  tax, with "Propose again". The totals then have "Taken off" before "Total".
- **The tab Wallet** is that of spec 0052 §9.2.

### 10.2 The other pages

```text
Credit memos / New credit memo                 [Save] [Save and close document] [Cancel]
| Reason *  (o) Invoice canceled  ( ) Goods or services returned  ( ) Lower price
| Invoice *  INV-0060  31 Mar 2026  10,500.00 billed, 0.00 credited
| Document date *  10 Apr 2026   Customer  Noor Stores   Sale  SAL-0042   Currency  AED
| Money not needed goes to  Wallet of the sale v    Remark  -
|  Of line  Item  Billed  Left  Credited  Unit  Before tax     Tax  Delivery taken back
|  1        Work      10    10        10  DAY    10,000.00  500.00  [x] 31 Mar 2026
|   Before tax 10,000.00   Tax 500.00   Total 10,500.00
```

**Credit memo**

- **The label of the purpose** is "Reason" «السبب», on the page and in the list.
- **The invoice** is picked from cards with `Side = Sale` that are not canceled. It brings customer, sale and currency.
- **Lower price** has a field over the grid: "Take off [ 500.00 ] before tax, or [   %], from the whole invoice
  [Spread]". It calls `propose`, and the amounts stay editable.
- **Lower price and Prepayment returned** show Billed, Left and Taken off as amounts before tax, and Tax. They have no
  quantity, unit and delivery. A prepayment line has its tax code in place of the item.
- **Another invoice or another purpose** loads the lines anew, with Undo. This is the exception of spec 0042 §6.2: every
  line of a memo comes from the invoice, and the purpose says how.
- **For `InvoiceCanceled`** only "Delivery taken back" can be changed.
- **"Lines of the invoice"** lists those not on the memo, with what is left, and adds the ones ticked. No line is typed
  by hand (`[add]="false"`, spec 0042 §2.3).
- **"Of line", "Billed" and "Left"** come from the extra `credited-lines`, and for a line just added from `propose`
  (§6.1). "Of line" is the number that the line has on the invoice today.
- **"Delivery taken back"** is a check box with the day. Otherwise the cell says "Stays delivered", "Not delivered yet",
  or before the first Save "Filled in when you save".
- **"Money not needed goes to"** shows in view mode only when money was freed.
- **The tab "Back to prepayments"** has the rows of §6.3 while there are any, and the totals then have them too.
- **The card "What the customer owes"** (aside) shows while the memo can be edited. It has the invoice, and the wallet
  when money goes there, before and after the memo. The figures are those of `propose` and `settlement`.

**Prepayment invoice**

- **The header** is that of the invoice, with Subject in place of the discount, and the switch "Amounts include tax".
- **The columns** are tax code, "Amount before tax" or "Amount with tax", supply date, net while amounts include tax,
  and tax.
- **"Propose lines"** is off until a sale is chosen. It asks for a percent of what is not invoiced yet, or an amount
  before tax. For each tax code it shows what is not invoiced, this invoice and its tax.
- **When lines stand there,** the button is "Replace the lines", and the page offers Undo.
- **The card "Payment"** goes on with each invoice that took the prepayment off, its amount and a link, and with "Left
  to take off 3,000.00 before tax". Both come in the extra `taken-off`, from the rows of spec 0053 §8 that name its
  card, as last closed. The purchase side has it too.

**Delivery**

- **The columns** are sale, item, quantity, unit, price and net. The text is a column after the item once a line has a
  text other than the name of its item. Service dates show once a line has them, and the currency once a line or its
  sale has another than the functional one.
- **In the form of the line** stand text, service dates and currency while they have no column, and always the center.
- **Goods that go back** say "Goes back" under Net, also when closed. Under the lines stands "Total before tax", or
  "Quantity that goes back" while only goods of one unit go back.
- **"Take over what is to come"** is a window like that of §4.1, over all open sales of the customer. It has item, sale,
  what was agreed or invoiced and is to come, and price.
- **The card "Still to come"** (aside) lists for each sale of the lines the items with what is to come and the expected
  day, as the books stand (`trade-position/get`, spec 0053 §10.1).

**On a sales card** (spec 0053 §10.1) "New invoice", "New delivery" and "Prepayment invoice" open these vouchers filled
in.

### 10.3 Widths and states

Widths and states are those of spec 0042 §3.4 and §3.5. "Payment" and then "On the paper" are asides
(`tmDocumentAside`). The pages have these texts of their own:

| Where | Text |
|---|---|
| Due date, empty | "Empty: the document date." |
| Paid into | "Printed on the invoice." |
| Discount | "10% or 50.00" |
| Subject | "Printed on the invoice: what the money is for, in a few words." |
| Reference | "Such as the number of the signed delivery note." |
| Money not needed goes to | "Only if the customer has paid more than is left to pay." |
| The same, for money of the own wallet (spec 0052 §7.4) | "500.00 goes back to the own wallet it came from." |
| No lines on an invoice | "Add an item, or take over from the sale." |
| No lines on a prepayment invoice | "Add a tax code, or propose the lines from the sale." |
| No lines on a delivery | "Add an item, or take over what is to come." |
| No lines on a memo | "Choose the invoice first. Its lines then stand here." Or: "Nothing is left on this invoice. Other memos credited all of it." |
| Nothing to take over | "Everything of this sale is invoiced." On a delivery: "Nothing is to come." |
| Nothing to propose | "Everything on SAL-0042 is invoiced. Choose the tax code yourself." |
| Lines are replaced | "These lines take the place of the ones there now." |
| Notice above the cards (spec 0037 §P.6) after a link, on a prepayment invoice with lines | "Money in the wallet of SAL-0042 pays this invoice when you close it." |
| The same, on a delivery with quantities below zero | "Correct the quantities if less came back." |
| A proposal fails | "The lines could not be proposed", with Try again |

**Below 768 px** a line is one row with two lines of text (`narrow`, spec 0042 §2.3, §3.4). Where lines are typed, the
last row reads "New line", and opens the form of a new line.

| Row of | First line | Second line |
|---|---|---|
| Invoice | text, else item; net | quantity × price, discount, delivery |
| Prepayment invoice | tax code; amount | tax, supply date |
| Credit memo | text, else item or tax code; before tax | credited, left, delivery taken back; for an amount left, tax |
| Delivery | text, else item; net | quantity × price, service dates, sale |
| Taken off | prepayment invoice; net | tax code, left |
| Back to prepayments | prepayment invoice; net | tax code, tax |

## 11. Rights, assistants, refusals

**Rights** are those of spec 0041 §9.

- **Papers that point to others.** An invoice names its credit memos, and a prepayment invoice the invoices that took it
  off, only to whoever may read them. Others see a count and a sum.
- **Both `propose`** need `Save` on their type and have `Mutation = false`. A sale or invoice card that the caller may
  not read counts as missing. `Read` on the card shows what is billed and left, also without a right to the invoice.
  Without it, `credited-lines` leaves these figures out, and the page shows neither column.

**Assistants** (spec 0041 §10) leave `Delivery`, `TakesBack`, wallet lines and prepayments empty for Tellma. They read
these descriptions:

| Described | Text |
|---|---|
| `SalesInvoice` | "Bills one sale. Prices are before tax; tax is worked out." |
| `SalesCreditMemo` | "Corrects one invoice that is in the books. Call propose first." |
| `Delivery`, `TakesBack` | "Leave it empty unless the user says so." |

**Answers with a value** (spec 0037 §I.2). A plain yes takes what is proposed. The right `Post` is enough, except for
another wallet than the proposed one (§6.4):

| Question | Answer | Proposed | What closing does with it |
|---|---|---|---|
| `Trade.PrintedFactsDiffer` (§7.1) | `PrintedFactsAnswer` (§7.1) | the new facts | keeps the old facts, or stores the new ones |
| `Trade.FreedMoney` (§6.4) | `KeepIn` (spec 0052 §11.2) | the `Wallet` of the memo | stores it in `Wallet`, and makes the entries of the wallet |
| `Trade.CostOfEarlierYear` (§6.2) | `CostOfEarlierYearAnswer` (spec 0053 §7.2) | `Delivery`, or what `CostOn` holds already | stores it in `CostOn` |

**Codes**

| Status | Codes |
|---|---|
| 409, a question | `Trade.PrintedFactsDiffer`, `Trade.FreedMoney`, the rows with (?) in §4.4, and `Trade.IssuedPaperChanged` |
| 422 | every other code that this spec defines |

- **A code of another spec** keeps the status it has there. So `Trade.CostOfEarlierYear` (spec 0053 §11),
  `Trade.DepositOrInvoice` (spec 0052 §11.2) and `Gl.Posting.EntriesDiffer` (spec 0049 §11) answer 409.
- **At Save** the codes of §4.4 and §6.4 are listed.

Three questions show a choice or a list, so each has a component for the window (spec 0037 §I.3). The window of
`Trade.FreedMoney` is that of spec 0052 §9.2. All other codes need only their text:

```ts
// in the questions of tmTradeFeature(), spec 0052 §9.2
{ load: () => import('./paper-not-named'), codes: ['Trade.SaleNotNamed', 'Trade.PurchaseNotNamed'] },   // §4.1
{ load: () => import('./delivery-differs'), codes: ['Trade.DeliveryDiffers', 'Trade.ReceiptDiffers'] },   // by line
{ load: () => import('./printed-facts'), codes: ['Trade.PrintedFactsDiffer'] },   // the facts, and the tick of §7.1
```

## 12. Performance, startup, telemetry

The usual steps have time budgets:

| 10 million entries, 1 million invoices; warm caches | Round trips | 95th percentile |
|---|---|---|
| Save a draft of 20 lines, with entries and what is missing | 3 | 150 ms |
| The first changed Save of an open invoice, with a printer | 3, and 1 for the kept PDF | 150 ms, without the time of the printer |
| Close an invoice of 20 lines, with a prepayment and a wallet line; a memo | 3 | 200 ms |
| Close again after a payment | 3 | 200 ms |
| Close 100 invoices of 10 lines, also with §8 on | 3 | 4 s |
| Close 24 invoices of 400 lines, 19,224 entries, close to the limit of spec 0047 §7 | 3 | 8 s; lock held 2.5 s |
| `propose`, 200 lines; `LockAsync` | 1 | 40 ms; 20 ms |

- **What Save and closing read** joins the rounds of the loader (spec 0015 §7.2). `printed-facts`, `taken-off` and
  `credited-lines` join that of the read.
- **Open sales** have an index of their own (spec 0052 §3.3). So the times also hold for an invoice without a sale whose
  customer has 50,000 finished sales that nobody closed.
- **Nothing is printed under the lock** `gl.posting`, for which all other postings wait (spec 0049 §4.2).
- **Startup check `trade.sales`** refuses each of these, naming the type:
  - a `SalesPaperEntity` without `SalesPaper<T>()`, or whose service is no `SalesPaperService<T>`;
  - one that is no `ICreditDocument` and lacks `IInvoiceDocument` or `IDeliveryDocument`;
  - two printers;
  - a class of `StopAfterDeclaration` that is not registered, or whose `Tag` does not exist.
- **Telemetry:** the counter `tellma.trade.papers.locked` by `result`; the histogram `tellma.trade.paper.print` in ms.

## 13. Testing

**Unit**

- **`SalesFigures`:** §4.2; both discounts at 0 and at the whole amount; three lines sharing 100.00; prices with six
  decimals; currencies with 0, 2 and 3 decimals.
- **Moves:** `ToMoves()` of the four types; every row of §4.3 and §6.2; a supply date the day before, on and after
  today.
- **Three memos,** each of one unit, on a line of 3 units for 100.00 plus 5.00: 33.33, 33.34 and 33.33, tax 1.67, 1.67
  and 1.66.
- **The longest details** fit into `SellerDetails`.

**Conformance**

- The four types pass `PostingDocumentConformanceTests<T>`, both invoices `InvoiceDocumentConformanceTests<T>`, and all
  but the prepayment invoice `DeliveryDocumentConformanceTests<T>` (spec 0053 §13).
- Their pages pass `tmDocumentPageSuite` (spec 0042 §14).
- The test kit gains `SalesPaperConformanceTests<T>`, with §7 to §9 for every type of `SalesPaper<T>()`.

**Integration**

- **Every example** of §4 to §6 and §8, and each row of §9: in AED and with three rates in EUR, with March open and
  closed, with tax facts by quarter, on the page and through the API.
- **Each code** in the tables of §4.4 and §6.4, with its text and arguments. A Save lists it, on the page and through
  MCP, and closing refuses or asks. `Trade.WrongCard` stops the Save too, and `Trade.WrongPurpose` comes from a link.
  `Gl.Cards.NamedOneNeeded` comes for a customer that an assistant sends.
- **A correction of an earlier voucher** (examples 3 and 4 of §5.3). Its entries are booked for that voucher and name
  a line of each. What it takes back is a negative amount on its side. The earlier voucher gets no new version. When the
  delivery is canceled, the correction goes back too.
- **The sides of a credit memo.** What it credits and releases to a wallet are never negative entries. When a later
  invoice has corrected the memo (spec 0053 §9.1, example 2) and the memo is closed again, only that correction is taken
  back below zero.
- **The day of the tax**
  - An invoice of 25 May is closed on 8 June, for goods delivered on 5 June: once `RecordedEarlier`, once
    `DeliveredNow` with the supply date 5 June. The tax rate rises on 1 June. The revenue counts on 5 June, and the tax
    on 25 May at the old rate. The tax of a prepayment that the invoice takes off counts on 25 May too.
  - Goods of 10 May and 5 June on that invoice ask nothing. Those of 28 April and 5 June ask `Trade.SupplyInTwoMonths`.
- **The order of lines.** The lines of an open invoice change places. Nothing is posted, `PaperVersion` rises, and a
  credit memo still names the same line.
- **Prepayments**
  - A prepayment at 5% is taken off at another rate, and then a memo follows.
  - A memo is canceled while another invoice takes its prepayment off. The same invoice takes off a prepayment invoice
    that is open at that time, and this prepayment invoice is then closed again and canceled (§9).
  - A sale has 10,000.00 at 5% and 5,000.00 at zero. Prepayments of 20%, of 3,000.00 before tax and of 3,100.00 with tax
    are each proposed as 2,000.00 and 1,000.00 net.
  - A prepayment that was paid is returned. The wallet of the sale asks about a deposit, the own wallet does not.
- **Figures of the books.** `BookTotal`, `BookTax` and `NetBefore` agree with the entries, and stay after a second memo
  and a corrected rate. After a corrected tax rate, "Work out again" and closing without a Save, `Tax` and the entries
  agree.
- **Services**
  - A service for the year with `DeliveredNow`. A delivery of 5 May with services of April and May.
  - Two deliveries of 1,000.00 without a quantity, and then one line of 2,000.00: closing asks with `moreRecorded`. With
    the quantity 2 the revenue is 2,000.00, and nothing stays accrued.
- **A delivery after an invoice with `DeliveredNow`**
  - For a stage of 20,000.00 closing asks with `reportedByInvoice`. When the invoice was changed to `StillToCome`
    before, nothing is asked, and the revenue is 20,000.00.
  - After an invoice that reported March, a delivery of March asks and one of April does not.
  - After a memo with `TakesBack` nothing is asked.
- **Return goods.** Two invoices of 8 and 2 on one sale, all delivered: the button on the later one fills in −2. After
  that return it is not there. A memo that took the units back has no button.
- **An invoice without a sale**
  - A saved one for `SD-0009` gets `Trade.SaleNotNamed`. "Use this sale" and Save turn its line to `RecordedEarlier`,
    and closing leaves nothing accrued.
  - The code also comes for money, for a hidden sale, in a list, and for a delivery of what was invoiced ahead.
  - "Use this sale", from view mode and from "Save and close document", fills in the form and sends nothing. "Close
    anyway" is disabled while nothing is chosen. It gives way to "Use this sale" while a sale is chosen.
  - In a list, and for a user with `Post` and without `Save`, only "A new sale" can be chosen.
  - A finished sale that nobody closed is not counted in the hint, and closing does not ask about it. After a memo that
    credits its whole invoice and leaves the delivery, both find it again.
  - After "A new sale" every member that `OpensInto` names holds the Id of the sale that closing opened.
- **Another sale or item on a saved invoice**
  - The header gets a sale without a delivery. `Delivery` stays `RecordedEarlier`, `DeliveredOn` is empty, and closing
    asks `Trade.DeliveryDiffers`. After the cell is cleared, the next Save fills `Delivery` from the new sale.
  - The header gets a sale with enough goods delivered in another quarter. Nothing is asked. `DeliveredOn` and the tax
    take the day of that delivery, but a typed supply date stays.
  - Another item on a line `RecordedEarlier` empties `Delivery`, on this line alone.
- **Credit memos**
  - `INV-0050` is credited with 2,100.00 and then in full: 3,150.00 goes to the receivable and 5,250.00 to the
    prepayment.
  - Goods come back on a delivery and then a memo, and the other way round.
  - `TakesBack` is changed and saved twice. For goods that came after the Save, closing fills it and warns. On a memo
    that was closed with an empty one and is closed again, it stays empty.
  - A delivery of which 5 came back is lowered, and canceled.
  - A credit memo on `acme.DemoItemInvoice` (spec 0053 §13).
  - One memo of each purpose, with and without quantities.
  - A closed memo shows "Of line", "Billed" and "Left" to a user who has only `Read`, and "Of line" alone without a
    right to the invoice card.
  - Money is freed. The answer "own wallet" stands in `Wallet` after closing, no deposit question follows, and a plain
    yes takes the wallet of the memo. When the rest changes before the answer comes, the question comes again. A user
    with `Post` and without `Save` can say yes, and gets 403 for another wallet.
  - An invoice of 10 March is paid on 20 March, and a memo dated 12 March is closed on 25 March. The wallet has nothing
    on 19 March, and the money from 20 March on (spec 0052 §7.4).
- **Printed facts**
  - A customer moves, and an item is renamed, while an invoice is open. A new reference then brings two questions: about
    the address, and that of §9 with `text`. A center or a file asks neither. Invoice and memo print the old item name.
  - The answer "keep the old one" leaves the old address, and a plain yes takes the new one.
  - While an invoice is open with a new price saved, its print shows the last closed version.
  - `paper` of a draft, also a canceled one, has today's texts on header and lines, and stores nothing.
- **Lists.** A delivery of two sales is found by the second one: with the filter of the column, together with a second
  filter, and in a report.
- **The lock**
  - The extras `document` and `permissions` have the code, on a closed and on an open paper. The closed one has the chip
    "Final".
  - After Open, a change, `LockAsync` and Discard, `LockedAt` stays. Cancel, and Work out again by button and in a list,
    are then refused.
  - A file added after sending gives `Locked`. The same call again gives `AlreadyLocked`, and one with an older version
    `ClosedAgainSince`.
  - The call runs at the same time as the closing of a new price, and as Cancel. When the lock commits first, they
    answer 409 and write nothing. When they commit first, the call answers `ClosedAgainSince` or `Canceled`.
  - It runs at the same time as an Overwrite, which is refused when the lock commits first. Of two calls at once, one
    answers `Locked` and the other `AlreadyLocked`.
- **The printer** of the tests keeps one PDF for each version that is changed, named as in §7.3.
  - The first Save with a new price makes it, from the last closed version. A second Save and the closing after it make
    none. After a Discard the next new price makes it again. A file or a center makes none.
  - After "Work out again" the closing makes it, also when that closing is worked out again.
  - A question stages nothing, and an error writes nothing.
- **Many prints.** One Save of 20 changed papers keeps 20 PDFs, and one of 21 is refused with `Trade.TooManyPrints`.
  Without a printer, 21 are saved.
- **The stop** of §8
  - An invoice gets another center, customer or exchange rate, a date inside and one outside the return, and is
    canceled.
  - One return answers two ranges of days for a paper. A supply date that moves from one to the other is refused, and
    one that moves inside a range is not.
  - A purchase invoice and a journal voucher are stopped too.
  - 100 documents are compared in one call.
  - A return is filed while an invoice is being closed.
- **Rights.** `propose` through the API and MCP, with an invoice card that is hidden from the user. Users who may not
  read entries, parties or credit memos.

**Browser,** in both languages, at 390, 768, 992 and 1440 px, with axe:

- an invoice by keyboard, and one typed at 390 px in the form of its lines;
- the window of §9, and an accepted invoice;
- each kind of memo, with a change of the purpose and Undo, and each button of §10 on a closed voucher.

**Nightly:** the time budgets of §12, also for a customer with 50,000 finished sales.

## 14. Definition of done

- §3 to §12 are built and covered by the tests of §13 on Windows and Linux, with README files and texts in both
  languages.
- The reference distribution has the code of §2, a printed paper, and a sample lock and printer. Its discount plan (spec
  0039 §2) is checked on the sales invoice, whose fields it tracks.
- ARCHITECTURE.md is updated.

## Decisions record

| # | Decision | Reason |
|---|---|---|
| 1 | A closed paper is corrected in place until a tax platform accepts it | One right invoice is easier to follow than three papers |
| 2 | A line says whether it was delivered, and Tellma fills it in | Revenue needs the day, and most invoices deliver at once |
| 3 | Only the deposit question and the stop after a return are switches | Tax laws differ. A changed paper concerns every company |

## Review flags

1. The first changed Save of an open paper fails when its last closed version cannot be printed (§7.3).
2. A paper may change while a platform has not answered yet, unless its module refuses (§7.2).
