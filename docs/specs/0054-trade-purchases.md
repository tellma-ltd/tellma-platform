# Spec: Trade: Purchases

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

A purchase reaches the bookkeeper as papers: an invoice, a bill for an advance, a credit note, a delivery note, or a
receipt that is already paid. What the company owes, and the tax that it may claim back, follow from what these papers
say. A paper that is typed wrong, or entered twice, is also paid wrong or paid twice.

So each kind of paper gets a voucher that looks like it. The voucher fills in what has only one answer, and asks when
something does not fit.

Two other specs do the work behind these vouchers. Spec 0052 knows what is owed on each invoice, and which money waits
in wallets. Spec 0053 compares what was received with what was invoiced, and works out the entries.

## Goals / Non-goals

**Goals**

- Six vouchers take every paper of a purchase, and no paper enters twice.
- The figures are those of the paper, and Tellma asks when they do not add up.
- A closed voucher can be corrected, whatever was paid or received since. An invoice that was too low is followed by one
  for the difference, and one that was too high by a credit memo.
- A distribution adds a field, or a cash voucher of its own, in a few lines.

**Non-goals**

- Purchase orders, stock, reading a scanned paper, reminders of late goods, monthly shares of a service without a
  voucher.
- A supplier's credit that names no invoice: it is a manual journal (spec 0050).

## 1. Placement and vocabulary

There are six document types, one for each kind of paper:

| Document type | Prefix | Page in `purchasing` | The paper |
|---|---|---|---|
| `trade.PurchaseInvoice` | `PI` | 30 Purchase invoices | a supplier's invoice, also a final one |
| `trade.PurchasePrepaymentInvoice` | `PPI` | 31 Prepayment invoices | a bill for an advance |
| `trade.PurchaseCreditMemo` | `PCM` | 32 Credit memos | a supplier's credit note |
| `trade.PurchaseReceipt` | `PR` | 33 Receipts | what came, apart from the invoice |
| `trade.SpotPurchase` | `SP` | 34 Spot purchases | papers that were paid when they were received |
| `trade.PurchaseReturn` | `PRT` | 35 Returns to suppliers | goods that went back |

- **The prefixes** are defaults, and a distribution may set others (§2).
- **Three optional parts** bring four of the types: `trade.prepayment-invoices` the prepayment invoice,
  `trade.spot-purchases` the spot purchase, and `trade.receipts-and-deliveries` the receipt and the return. The purchase
  invoice and the credit memo belong to the feature `trade`. Spec 0053 §1 says what exists without a part.
- **A missing paper.** All but the receipt and the return have `ExpectsPaper = true`. While such a voucher has no file,
  closing warns everybody, and the user may close it all the same (spec 0041 §6.3).

Two kinds of cards hold the vouchers together. A *purchase card* is one purchase from one supplier, and an *invoice
card* is what is owed on one invoice of it. The diagram shows how the vouchers meet there:

```mermaid
flowchart LR
    PI["Purchase invoice"] -->|"opens one"| IC["Invoice card"]
    PPI["Prepayment invoice"] -->|"opens one"| IC
    SP["Spot purchase"] -->|"one per paper of<br/>a named supplier"| IC
    PCM["Credit memo"] -->|"credits one"| IC
    IC -->|"belongs to"| PC["Purchase card"]
    PR["Receipt"] -->|"names it"| PC
    RT["Return to supplier"] -->|"names it"| PC
```

The other words are those of §1 of specs 0052 and 0053. These are used most:

| Term | Meaning |
|---|---|
| In force | Closed, or open for changes: the paper counts (spec 0041 §5). |
| Wallet | Money paid that closes no invoice yet. It waits for one purchase, or for any invoice of the supplier: his *own wallet*. |
| Accrued | Received and not invoiced yet: accrued expense. |
| Supplier advance | Invoiced and not received yet. It names its invoice card. |
| Supplier prepayment | Billed by a prepayment invoice, which names no item. |
| Move | What a line of a paper in force says was received, invoiced or sent back (spec 0053 §7.1). |
| Split row | Who bears the cost of a line: a center, an employee or a sale (spec 0053 §5). |
| Part | One transaction of a voucher, such as `main` (spec 0049 §3.2). |
| Booked for, booked by | The document that a transaction belongs to, and the other document that booked it. "Booked by" is empty when a document books its own entries (spec 0047 §1). |
| Supplier "0" | The record "No one in particular", `GlCardIds.NoSupplier`, for a purchase such as a taxi (spec 0044 §9). |

Closing either *refuses* a voucher, or *asks* about it. The user then says yes, for some questions with a value (spec
0037 Part I). In the examples Dr is a debit, Cr a credit, and an amount in parentheses is negative. An amount without a
currency is in AED, the currency of the books there.

| Piece | Location |
|---|---|
| Entities, base classes, `PurchaseFigures`, `SpotPurchase<T>()` | `Tellma.Module.Trade.Abstractions` |
| Services, rules, checks | `Tellma.Module.Trade` |
| The six pages, `TmSpotPurchaseKit` | `@tellma/module-trade/purchases`, one lazy chunk for each |
| `tmSpotPurchase` (§8.2) | `@tellma/module-trade/purchase-types`, at most 1 KB, read by entity declarations |

- **Tables** have the plural of the entity: `trade.PurchaseInvoiceLine` → `trade.PurchaseInvoiceLines`.
- **C# blocks.** Names and shapes are normative. Documentation comments and cancellation tokens are left out.

## 2. What a distribution writes

**One line for each optional part** that the company wants:

```csharp
tellma.AddFeature<TradePrepaymentInvoicesFeature>();       // trade.prepayment-invoices: §5
tellma.AddFeature<TradeReceiptsAndDeliveriesFeature>();    // trade.receipts-and-deliveries: §7
tellma.AddFeature<TradeSpotPurchasesFeature>();            // trade.spot-purchases: §8
```

- **The base class of §8.1,** its rule and its checks belong to the feature `trade`. So a petty cash voucher of a
  distribution (§11) needs no optional part. The shape `trade.spot-purchase`, the purpose `trade.personal-funds` and the
  route `spot-purchases/propose` come with the first `SpotPurchase<…>()`.
- **The chart** needs rows for the purposes of specs 0052 and 0053, and for `trade.personal-funds` where it exists
  (§8.5). A purpose is the name by which a posting finds its GL account (spec 0046 §7).

Any other code only changes something. A prefix of its own is one line,
`.DocumentType<PurchaseInvoice>(prefix: "PIN", firstNumber: 2051)`. §11 shows the rest, up to a petty cash voucher.

## 3. What the vouchers share

Many columns, the figures, the questions about the paper and the tax facts work alike on several vouchers. They stand
here once. §4 to §8 add what belongs to one voucher.

- **History.** Every column that a user types is `[Tracked]` (spec 0039 §6.1), on headers, lines and rows, except
  `Text`, `ExpectedOn` and `IsProposed` (spec 0052 §7.3).
- **"Save fills"** in this spec names the work of `PurchaseWork<T>`, a validator registered with each type. It runs at
  Save and at closing, after the first round trip, which brings the lines as last saved. The checks and the posting rule
  come after it.
- **Moves.** `ToMoves()` of each type uses the factories of spec 0053 §7.2. When closing opens a card for a line,
  `Opened` writes the id of the card on the voucher.
- **Storing that id.** `static string? IDeliveryDocument.OpensInto` names the member that is then stored:
  `PurchaseCardId` on `SupplierInvoiceEntity`, `Lines` on the receipt. A spot purchase needs neither, because §8.3
  writes the ids on its lines. A return opens no card.
- **No day after tomorrow.** Document date, supply date with `ReceivedNow` and "Received on" end at `LatestDay`, the day
  after today (spec 0043 §8.1). A new voucher still proposes today.

### 3.1 Columns

Two base classes hold the common columns: one for the header of an invoice, one for a line with an item. What a user
types is nullable, so a draft can be saved half filled. *Needed* means that the voucher cannot be closed while the
column is empty (spec 0041 §7).

**`SupplierInvoiceEntity : PostingDocumentEntity`** is the header of the purchase invoice and the prepayment invoice.
It implements `IDeliveryDocument` and `IInvoiceDocument`.

| Column | Type | Null | Rules |
|---|---|---|---|
| `SupplierId` | int → `gl.Supplier` | yes | Needed. A named supplier: "0" is refused with `Gl.Cards.NamedOneNeeded` (spec 0044 §9). |
| `PurchaseCardId` | int → `trade.PurchaseCard` | yes | Of this supplier. Empty = closing opens one (§3.3). |
| `InvoiceCardId` | int → `trade.InvoiceCard` | yes | `[ServerOwned]`. Opened by closing. |
| `PaperNumber` | nvarchar(50) | yes | Needed. As printed, else a reference that the user types. |
| `PartMark` | nvarchar(10) | yes | Tells two vouchers of one paper apart, such as `A` and `B`. |
| `ReceivedOn` | date | yes | Needed. The day the paper was in hand. Proposed: today. A day after `LatestDay` is refused: `Trade.ReceivedInFuture` (`date`, `latestDay`). |
| `DueDate` | date | yes | Proposed from the contract (spec 0053 §4.4). Without one the user types it. Empty = the invoice date. |
| `CurrencyId` | int → `gl.Currency` | yes | Needed. Proposed: that of the purchase card, else that of the contract, else the functional one. |
| `SupplierName`; `SupplierTaxNumber` | nvarchar(255); nvarchar(50) | yes | As printed. Closing fills empty ones from the party (spec 0044 §3.3). |
| `Total` | decimal(19,4) | no | `[Derived]`. With tax. On a purchase invoice, less advances taken off. |

- **`DocumentDate`** has the label "Invoice date".
- **`PaperNumber`** is compared with the earlier papers of the supplier as soon as it is typed (spec 0053 §6). So a
  paper that was entered before is noticed at once.
- **The currency** must be that of the purchase card when the card has one, else `Trade.CurrencyDiffers` (`currency`,
  `expected`).
- **When the supplier changes,** the two printed fields are emptied, unless the same save sends others.

**`PurchaseLineEntity : DocumentLineEntity`** is the *item line*. The lines of the invoice, the receipt and the spot
purchase are built on it. Those of a return are not, because they have no price (§7.2).

| Column | Type | Null | Rules |
|---|---|---|---|
| `ItemId` | int → `gl.Item` | yes | Needed. |
| `Text` | nvarchar(500) | yes | As printed. Feeds no entry, so every rule names it as `Ignored` (spec 0049 §5.2). |
| `Quantity`; `UnitId` | decimal(19,6); int → `gl.Unit` | yes | Needed for goods. A service may have neither (spec 0053 §7.1). |
| `Net` | decimal(19,4) | yes | Needed, except for days that did not come (§7.1). Before tax, after all discounts. |
| `ServiceFrom`, `ServiceTo` | date | yes | Needed for an item `OverTime`, such as rent (spec 0045 §5.1). Proposed: the month of the document date. |
| `MovementTypeId` | int → `gl.MovementType` | yes | Hidden by default. For a cost such as equipment (see below). |
| `SetMark` | nvarchar(10) | yes | `Ignored`. Lines with one mark were bought as one set (§3.5). |
| `IsMerged` | bit | no | `Ignored`, hidden on a receipt. The line stands for several lines of the paper. A credit memo on it then proposes "Lower price" (§6). |

- **For whom.** The rows in `Splits` say who bears the cost. Spec 0053 §5 says when a row is needed.
  - `PurchaseLineEntity<TSplit>` and `SpotPurchaseLineEntity<TSplit>` have the list.
  - Its rows are `trade.PurchaseInvoiceSplit`, `trade.PurchaseReceiptSplit` and `trade.SpotPurchaseSplit`, each a
    `SplitEntity` with `LineId`.
  - An employee on a row is a named one: "0" is refused with `Gl.Cards.NamedOneNeeded` (spec 0044 §9).
- **The movement type** says what an entry was for (spec 0046 §3.2):
  - An expense takes the function of its center at closing (spec 0045 §3.3).
  - Equipment takes the type that is typed, else that of `IMoneyMovementTypes` (spec 0052 §4.1), asked with the shape
    and the role `cost`.
  - For the money that pays, see §4.3 and §8.5.
- **`FillCost(EntryDraft entry)`,** a virtual method of the line, fills the cost entry. A distribution may override it
  (§11). A GL account that it fills in holds, and the purpose `trade.cost` is not asked (spec 0053 §7.2).
- **`Lines` is needed** on every voucher, else `Document.FieldMissing`.

### 3.2 The figures of the paper

The debt and the tax claim are what the paper says, also when the supplier rounds in his own way. So Tellma works the
figures out, lets a typed one stand, and asks when the two differ.

`PurchaseFigures`, a class without services, works out `Net` and `Tax` of a line in the four steps of spec 0055 §4.2:
quantity × price, less the discount of the line, less its share of the discount on the whole invoice, and the tax on
the rest. The page does the same after each value that is typed, and one file of cases tests both.

- **When Save fills `Net` and `Tax`.** It does so while they are empty, and again when a value that feeds them has
  changed since the last Save and they themselves have not. So a new price replaces a `Net` that was typed before.
- **When one Save brings a new price and a new `Net`,** the `Net` stays. On the page the value typed last decides.
- **A discount** is one field on the page: `10%` is a percent, from 0 to 100, and `50.00`, without the sign, an
  amount. With a percent, Save writes the amount too.
- **A discount that the paper prints as a line** goes into this field, never into a line below zero.
- **A discount for paying early** never lowers the invoice, even when the paper has deducted it. Once it is taken, it
  is a credit memo (§6, example 2).
- **The paper counts.** A typed `Net` or `Tax` may differ from the figure worked out, such as a tax that was rounded
  once for all lines. When it is more than one minor unit off (0.01 in AED), closing asks `Trade.FigureDiffers`
  (`lines`: `line`, `property`, `worked`, `typed`).
- **A free line** has `Net` 0. A `Net`, `Tax` or `Total` below zero is refused with `Trade.AmountNegative`
  (`property`). Only a service that did not come has a `Net` below zero, on a receipt (§7.1).

**Example —** a line has 10 `PALLET` at 1,000.00 with 5% tax, and Save fills in 10,000.00 and 500.00. Farah corrects the
price to 1,050.00 and leaves the rest alone, so the next Save writes 10,500.00 and 525.00. If she types a tax of 524.00
instead, it stays, and closing asks about it.

### 3.3 The tax code, and questions about the paper

A wrong tax code claims tax that nobody owes the company, and a wrong supplier or purchase puts the debt or the cost in
the wrong place. So Tellma proposes the tax code, and closing asks when the paper does not fit the rest.

`ITaxCodeProposal` proposes the tax code of a line (spec 0044 §3.2). A line without tax has a code too, one that is
`OutOfScope`. So an empty tax code always means "forgotten".

| Closing asks | When |
|---|---|
| `Trade.SupplierNotRegistered` (`papers`: `number`, `supplier`, `taxState`, `tax`) | A `Standard` code stands on a paper of a party that is not `Registered`, or on a paper of "0" without a typed tax number. |
| `Trade.SupplierDiffers` (`papers`: `number`, `supplier`, `expected`, `printed`) | The printed tax number is not that of the party, compared as in spec 0052 §3.2. A name that differs is only shown. |
| `Trade.PurchaseNotNamed` (`supplier`; `purchases`: `id`, `code`, `name`, `reason`; `more`) | The voucher, or a line of a receipt, names no purchase, and an open one of the supplier has something for it. |
| `Trade.TaxChanged` (`supplier`, `taxes`, before and after) | A voucher is closed again with another supplier, or another base or tax at any tax code. |

**One question for the whole voucher.** A code asks at most once for one voucher (spec 0037 Part I). So `papers` and
`lines` list all that it concerns, such as three papers of a spot purchase, and the window has a sentence for each.

**`Trade.PurchaseNotNamed`** is asked because a new purchase beside an open one could count the cost twice.

- **Which purchases are open** is said in spec 0053 §3. One that was received and invoiced does not count, also while
  its card is not closed.
- **Window, buttons, texts and reasons** are those of `Trade.SaleNotNamed` (spec 0055 §4.1), with "purchase" for
  "sale", `received` for `delivered` and `Receipt` for `Delivery`. The same holds for the texts of the field while it is
  empty.

**`Trade.SupplierNotRegistered`, `Trade.SupplierDiffers` and `Trade.FigureDiffers`** are open checks (spec 0049 §8.1):
each judges every type that implements `IPurchasePapers`.

- **Both invoices and the spot purchase** implement it, and an invoice type of a distribution may.
- **A credit memo** does not, because it is compared with what was billed (§6).

```csharp
public interface IPurchasePapers { IEnumerable<PurchasePaper> GetPapers(); }
public sealed record PurchasePaper(int? SupplierId, string? TaxNumber, int? CurrencyId, DateOnly? Date,
    decimal? DiscountPercent, decimal? DiscountAmount, IReadOnlyList<PaperLine> Lines);
public sealed record PaperLine(DocumentLineEntity Line, decimal? Quantity, decimal? UnitPrice,
    decimal? DiscountPercent, decimal? DiscountAmount, decimal? Net, int? TaxCodeId, DateOnly? SupplyDate,
    decimal? Tax);
```

### 3.4 Tax facts

A *tax fact* is the row beside a tax entry that says what was taxed, on whose paper and when. The tax return is made
from it. Each line makes one tax entry with its fact (spec 0048 §9.1). So does each row of a prepayment that an invoice
takes off (§4.1), or that a credit memo gives back (§6).

Two rules hold for the lines and for the rows of a prepayment alike:

- **A zero-rated or exempt code** gives an entry of 0.00 and a fact. An `OutOfScope` code gives neither of them.
- **Tax that is not recovered** joins the cost, and its entry is 0.00.

**The fact of a line**

| Field | Invoice, prepayment invoice | Credit memo | Spot purchase |
|---|---|---|---|
| Supply date; tax rate | `SupplyDate` of the line, else the invoice date; the rate of that day | the date of the memo; the rate billed | the date of the paper; the rate of that day |
| Paper number and date | `PaperNumber`, without the mark; `DocumentDate` | the same | `Number`, `InvoiceDate` of the line |
| Received on | `ReceivedOn` | `ReceivedOn` | the document date |
| Party | the supplier's party, with name and tax number as printed | as billed | as printed; for "0", name and number alone |

- **As billed** means: as the tax fact of the credited line says. When that line has no fact, the memo has none either.
- **Item, quantity, unit and service dates** are those of the line (spec 0053 §7.2). A line of a prepayment invoice has
  none.

**The fact of a prepayment taken off or given back.** Its tax entry stands on the side opposite to that of the lines.
Its paper is the invoice or the memo that posts the row, never the prepayment invoice:

| Field | Taken off by a purchase invoice | Given back by a credit memo |
|---|---|---|
| Supply date | the latest supply date of the lines with that tax code; the invoice date when there is no such line | the date of the memo |
| Base and tax; tax rate | those of the row; that of the prepayment invoice (`TaxRate`) | the same |
| Paper number and date, received on, party | as on the lines of this invoice | as on the lines of the memo |
| Item, quantity, unit, service dates | none | none |

**A paper that comes late,** of any type here that has tax, counts on its own date while that month is open. So its cost
stays in its month. Only its tax may move: to the period in which the paper was received, or to the next one when the
return of that period is filed already (spec 0048 §9.3).

**Example —** an invoice is dated and received on 28 May, and entered on 12 June. Its goods came on 10 June, which is
their supply date. It bills 10,000.00 plus 500.00, less a prepayment of 5,000.00 plus 250.00. Both the 500.00 and the
250.00 taken off count on 10 June. So a tax return up to 31 May has neither. Entered on 1 June, the goods would be still
to come (§4.2), and both amounts would count on 28 May.

### 3.5 Pieces too cheap to be equipment

A keyboard for AED 90.00 lasts for years, but nobody wants to depreciate it. So a company sets a limit. A cheaper piece
is an expense, and the user picks an item of that kind. A distribution states the limit in one line:

```csharp
contribution.EquipmentLimit("property", 200m);   // the statement line; the limit, in the functional currency
```

Without this line, nothing is judged. With it, closing refuses equipment below the limit with
`Trade.BelowEquipmentLimit` (`lines`: `line`, `item`, `cost`; `limit`), on every voucher that reports goods: invoice,
receipt, spot purchase and a cash voucher of a distribution.

- **Equipment** is a line whose cost stands on a GL account below that statement line (spec 0046 §3.1).
- **The cost of one piece** is the book value of the line divided by its quantity, with tax that is not recovered.
- **A set** is measured as one piece. Lines with the same `SetMark`, such as `A`, are one set, and so is a single line
  with a mark. Its cost is that of all its lines together.
- **Judged is what is new.** A line whose item, mark and cost of one piece are those of the last closing passes. So does
  a cost that another paper lowers later.

| Bought | Cost of one piece | Closing |
|---|---:|---|
| 1 laptop for 200.00 | 200.00 | accepts it |
| 3 keyboards for 450.00 | 150.00 | refuses it |
| 1 screen for USD 50.00, at 3.6725 | 183.63 | refuses it |
| a computer for 900.00 and its screen for 150.00, both with the mark `A` | 1,050.00 for the set | accepts both |

## 4. Purchase invoice

This is the usual voucher: a supplier bills goods or a service. The invoice brings the debt and the tax.

It brings the cost only when it alone reports that the goods or the service came. When a receipt has reported them
before, the cost stands in the books already, and the invoice clears the accrued expense. What is still to come is an
advance to the supplier.

### 4.1 Columns

`trade.PurchaseInvoice` has the header of §3.1. For a discount on the whole invoice it adds `DiscountPercent`
decimal(9,6) and `DiscountAmount` decimal(19,4), both nullable. `trade.PurchaseInvoiceLine`, with the parent
`InvoiceId`, adds to the item line:

| Column | Type | Null | Rules |
|---|---|---|---|
| `UnitPrice` | decimal(19,6) | yes | Before tax. Proposed (spec 0053 §4.4). On a line that raises a price, the whole difference. |
| `DiscountPercent`; `DiscountAmount` | decimal(9,6); decimal(19,4) | yes | Of this line. |
| `TaxCodeId`; `Tax` | int → `gl.TaxCode`; decimal(19,4) | yes | Needed. |
| `SupplyDate` | date | yes | When it differs from the invoice date. With `ReceivedNow`, goods count on this day. |
| `Receipt` | varchar(16) | yes | Needed, but empty on a line that raises a price. `ReceivedNow`, `RecordedEarlier`, `StillToCome` (§4.2). |
| `ExpectedOn` | date | yes | With `StillToCome`. The move of the line has it too, for cards and reports (spec 0053 §7.1). |
| `RaisesLineType`, `RaisesLineId` | varchar(128); int | yes | Only on a line that raises a price (§4.5): the line of the earlier invoice, by its entity name and its Id. |

Two more kinds of rows stand under `InvoiceId`:

- **`trade.PurchaseInvoiceAdvance`** (`AdvanceEntity`, spec 0053 §8): a prepayment that the invoice takes off.
- **`trade.PurchaseInvoiceWalletLine`** (`WalletLineEntity`, spec 0052 §7.3): money that the invoice takes from a
  wallet, or releases to one.

### 4.2 Did it come?

The cost belongs to the day on which something was received, and that is often not the day of the invoice. So each line
says in `Receipt` whether what it bills has come. Nobody matches a line with a receipt, because the books compare
totals for each purchase and item (spec 0053 §7).

| `Receipt` | Meaning | Move (spec 0053 §7.2) |
|---|---|---|
| `ReceivedNow` | This invoice alone reports that it came. | `Invoiced`, with `Delivers` |
| `RecordedEarlier` | A receipt has reported it before. | `Invoiced` |
| `StillToCome` | It is billed ahead, and a receipt follows. | `Invoiced` |

A line that raises a price (§4.5) bills nothing that could come. Its `Receipt` stays empty, and nothing of this section
concerns it.

**Left empty,** the field is filled by Save. As on a sale (spec 0055 §4.3), the first rule that holds decides:

1. `RecordedEarlier`, when all of it is accrued on the purchase.
2. `StillToCome`, when some of it lies ahead: a service that runs into a month after the invoice, or a supply date
   after `LatestDay`, which `ExpectedOn` then takes.
3. `RecordedEarlier`, when some of it is accrued.
4. `ReceivedNow` in every other case, on the days that `DeliveryDay.Of` answers (spec 0053 §7.2).

The same rules as a picture:

```mermaid
flowchart LR
    A{"All of it<br/>accrued?"} -->|"no"| B{"Some of it<br/>lies ahead?"}
    B -->|"no"| C{"Some of it<br/>accrued?"}
    C -->|"no"| N["ReceivedNow"]
    A -->|"yes"| E1["RecordedEarlier"]
    B -->|"yes"| S["StillToCome"]
    C -->|"yes"| E2["RecordedEarlier"]
```

- **Another item on the line** empties the field, unless the same save fills it.
- **Another purchase in the header** leaves the lines as they are (spec 0042 §6.2). Closing asks `Trade.ReceiptDiffers`,
  below, when they do not fit the books of the new purchase. A cell that the user clears is filled anew by the next
  Save.
- **A service that runs on** gets a receipt for each month. With `ReceivedNow` the invoice itself reports the months
  up to its own, and only the later ones need a receipt.
- **While the part for receipts is off** (§2), Save fills in `ReceivedNow`, and the page does not show the column. No
  later voucher could report what is still to come. So closing refuses a line of which some part lies ahead, with
  `Trade.ComesLater`.

**When the answers do not fit the books.** For each card and item, closing compares the lines with what the books hold
without this invoice, and asks `Trade.ReceiptDiffers` (`lines`: `line`, `reason`, `recorded`, `invoiced`, `unit`, as in
spec 0055 §4.4):

| `reason` | When | Text |
|---|---|---|
| `lessRecorded` | More is `RecordedEarlier` than is accrued. | "8 of 10 PALLET were received. The other 2 count as still to come." |
| `alreadyRecorded` | More is accrued than is `RecordedEarlier`. Only for an item with a line `ReceivedNow`. | "8 PALLET were received before and not invoiced yet. Did 10 more come with this invoice?" |
| `moreRecorded` | A line `RecordedEarlier` without a quantity bills fewer units than are accrued, and its amount is above that of the units it clears. | "2 EA were received and not invoiced yet. This line bills 1 of them. If it bills both, type the quantity 2." |

In the last row an empty quantity counts as 1 (spec 0053 §7.1). Any other invoice for a part of what came asks nothing.

**Example —** 8 `PALLET` were received, and an invoice bills 10. Not all of it is accrued, and nothing lies ahead, but
some is accrued. So Save fills in `RecordedEarlier`, and closing asks with `lessRecorded`.

**A receipt may repeat an invoice.** When the invoice reported the goods itself, their cost would count twice. So
closing the receipt asks `Trade.ReceiptDiffers` too, with the reason `reportedByInvoice`: "An invoice has reported 8
PALLET as received. Did 8 more come?" The conditions are those of spec 0055 §4.3, and a paper of a spot purchase counts
as an invoice.

### 4.3 Entries

What a line debits follows from its answer in `Receipt`. `DeliveryDocument<PurchaseInvoice>()` registers the invoice,
and the engine of spec 0053 works its entries out. Their shape is `trade.purchase`. The parts are those of spec 0053
§7.4, and for wallet lines those of spec 0052 §7.3.

| Line, or row | Debit | Credit | The entry names |
|---|---|---|---|
| `ReceivedNow` | `trade.cost`, one for each split row | | item, quantity, purchase card, center, employee, sale, service dates |
| `RecordedEarlier` | `trade.accrued-expense` | | supplier, purchase card, item, quantity |
| `StillToCome` | `trade.supplier-advance` | | supplier, purchase card, item, quantity, invoice card, service dates, and the employee when all split rows name one |
| Raises a price | `trade.supplier-advance`, or `trade.accrued-expense` for units that came (spec 0053 §7.3) | | as above |
| Tax | `gl.input-tax` | | the tax fact |
| Advance taken off | | `trade.supplier-prepayment`, `gl.input-tax` | supplier, purchase card, and the invoice card of the prepayment invoice; on the tax, its own tax fact (§3.4) |
| `Total` | | `trade.payable` | supplier, invoice card |

- **The line.** Each entry names the line that it comes from (`Line = line`, spec 0049 §3.3). `Total` is owed for the
  whole paper, so `trade.payable` names no line.
- **A cost on the balance sheet,** such as equipment, takes the top center (spec 0053 §5).
- **`Text`, `ExpectedOn` and `IsProposed`** are `Ignored` (spec 0049 §5.2): a change to them alone moves no entry.

**An invoice that corrects a receipt.** The price on a receipt is agreed or estimated. When the invoice then has another
price, the cost of the receipt changes, on the day of the receipt (spec 0053 §7.4):

- **The transaction** is booked by the invoice, for the receipt. The receipt is neither opened nor reversed. Its page
  shows the correction too (spec 0047 §8.3).
- **Each entry names two lines:** that of the receipt, and that of the invoice.
- **What is taken back** stays on its side as a negative amount, as in example 4. What is added is an ordinary entry.

**The movement type of its payment.** The invoice is paid later, by a voucher that does not say what was bought. So
the invoice prepares the movement type of the money:

- Each line proposes a type as in §8.5, also when its cost came before or is still to come. The default is that of a
  payment voucher (spec 0052 §4.1).
- The invoice card keeps the amount with tax of each type (`Parts`, spec 0052 §3.1). So equipment bought on credit is
  an investing cash flow when it is paid.
- A payment is split in proportion to these amounts (spec 0052 §4.1).

**Example —** an invoice has a printer for 1,500.00 plus 75.00 and printing paper for 200.00 plus 10.00. A payment of
892.50, half of the 1,785.00, leaves the bank as 787.50 for equipment and 105.00 to suppliers.

**Example 1, received with the invoice —** `PI-0044` is invoice 5107 of 8 April 2026 from Gulf Paper LLC. It has 10
`PALLET` of printing paper at 1,000.00 with 5% tax, half for `SHOP-DXB` and half for `WH`, and freight of 500.00,
zero-rated, for `WH`. The discount on the whole invoice is 5%, or 525.00: 500.00 of it falls on the printing paper, and
25.00 on the freight.

| GL account | Center | Debit | Credit |
|---|---|---:|---:|
| Paper cost | `SHOP-DXB` | 4,750.00 | |
| Paper cost | `WH` | 4,750.00 | |
| Freight | `WH` | 475.00 | |
| VAT on the printing paper | | 475.00 | |
| VAT on the freight | | 0.00 | |
| Trade payables | | | 10,450.00 |

**Example 2, a service of the last months —** telephone from 15 March to 14 April, 944.00 plus 47.20, is invoiced on
14 April. March has 17 of 31 days, and April 14 of 30. Nothing was accrued before, so the line is `ReceivedNow`, and
the invoice reports both months itself.

| Day, part | Debit | Credit |
|---|---|---|
| 31 March, `delivered:20260331` | Telephone 510.00 | Accrued expense 510.00 |
| 14 April, `main` | Accrued expense 510.00, Telephone 434.00, VAT 47.20 | Trade payables 991.20 |

**Example 3, a service paid ahead, for two centers —** insurance for 2026, 12 `MONTH` at 1,000.00 plus 600.00 tax, is
invoiced on 1 January, and the line is `StillToCome`. Its split rows are `HO` 9,000.00 and `SHOP-DXB` 3,000.00, and
from 1 July 6,000.00 each.

| Paper | Debit | Credit |
|---|---|---|
| Invoice | Supplier advance 12,000.00, VAT 600.00 | Trade payables 12,600.00 |
| Receipt of 1 `MONTH`, each month to June | Insurance: `HO` 750.00, `SHOP-DXB` 250.00 | Supplier advance 1,000.00 |
| Receipt of 1 `MONTH`, from July | Insurance: `HO` 500.00, `SHOP-DXB` 500.00 | Supplier advance 1,000.00 |

With `ReceivedNow` the invoice reports January itself: Dr Insurance 1,000.00, Supplier advance 11,000.00, VAT 600.00;
Cr Trade payables 12,600.00.

**Example 4, received before at a higher price —** 8 `PALLET` came on 20 March at an agreed 1,000.00. The invoice of 10
April bills them at 950.00, plus 380.00 tax. So the cost of the receipt falls by 400.00:

| Day | Booked for | Booked by | Debit | Credit |
|---|---|---|---|---|
| 20 March | the receipt | – | Paper cost 8,000.00 | Accrued expense 8,000.00 |
| 20 March | the receipt | the invoice | Paper cost (400.00) | Accrued expense (400.00) |
| 10 April | the invoice | – | Accrued expense 7,600.00, VAT 380.00 | Trade payables 7,980.00 |

At 1,050.00 the second transaction would be an ordinary one: Dr Paper cost 400.00, Cr Accrued expense 400.00.

**A private share** of a bill is a line of the invoice itself, because the company pays it and then gets it back. No
journal is needed.

- **The line** has the share with its tax as `Net`, and an `OutOfScope` code. So none of this tax is claimed back.
- **An employee,** as for private calls, stands on the split row. A purpose row leads the item of the line to a GL
  account such as "Due from employees".
- **Another related party,** such as a shareholder, stands in a column that the distribution adds, and `FillCost` puts
  this party's card on the entry (§11). The GL account is then one such as "Due from related parties".

**Example —** a telephone bill of 1,000.00 plus 50.00 has private calls of Omar for 100.00 plus 5.00. One line has
900.00 plus 45.00. The other has 105.00 and names Omar. The entries are Dr Telephone 900.00, VAT 45.00, Due from
employees 105.00; Cr Trade payables 1,050.00.

### 4.4 The page

This is a draft on a wide screen. The card "Before closing" names what is still missing.

```text
Purchase invoices / PI-0044  [Draft]    [Save] [Save and close document] [Cancel]
  Saved 12 minutes ago by Farah · Assigned to Omar
| Supplier *        S0007 Gulf Paper LLC Invoice number *        5107       | Before closing
| Invoice date *    8 Apr 2026           Invoice received on *   9 Apr 2026 |  For whom is missing (line 2)
| Purchase          -                    Due date                8 May 2026 | Assigned to
| Currency *        AED                  Discount                5%         |  Omar
| Name on the paper -                    Tax number on the paper -          | Activity
| Lines 2 | Wallet | Entries | Files 1                                      |  Write a comment…
| # Item           Quantity Unit      Price      Net Tax code    Tax …      |  Farah saved it, 12 minutes ago
| 1 Printing paper       10 PALLET 1,000.00 9,500.00 S5       475.00 …      |
| 2 Freight                          500.00   475.00 Z0         0.00 …      |
| 3                                                                         |
| [Take over from the purchase]                                             |
|   Before tax 9,975.00 · Tax 475.00 · Total 10,450.00                      |
```

Right of Tax the grid has the columns Receipt, such as "Received 8 Apr", and For whom, such as "SHOP-DXB 5, WH 5".

- **An invoice opens with the next payment of the contract.** When its purchase has a contract that expects payments,
  the lines and the due date are those of the next one that no invoice has billed yet (spec 0053 §4.4). The user may
  change both, because a contract limits nothing.
  - **Example —** cleaning for a year costs 12,000.00 plus 5% tax. The contract expects 6,300.00 with tax on 15 January,
    and 6,300.00 on 15 July. The January invoice opens with 6,000.00 plus 300.00, due on 15 January, and not with the
    whole year.
- **Take over from the purchase** works as from a sale (spec 0055 §4.1): the user ticks what was received or agreed
  and is not invoiced yet, and each becomes a line.
- **A new line** starts with the center of the line above it (`defaults(rows)`, spec 0037 §P.3).
- **The cell Receipt** says "Filled in when you save" while it is empty. Its small window (`editor`, spec 0037 §P.3)
  has the three choices, the supply date, the service dates and the expected day.
- **A button beside the supply date** fills in the day on which the invoice was received: "9 Apr 2026, with the
  invoice". Goods often come together with their paper, and their cost then counts on that day.
- **"For whom"** is `tm-split-editor` (spec 0053 §10.4). Other cells, and the tab Taken off, are those of spec 0055
  §10.1.
- **Discount and text** are columns once a line has one. Else they are only fields in the form of the line (spec 0042
  §3.4).
- **The movement type** is not on the page, because Tellma fills it in (§3.1). Where a distribution shows it (§11), it
  stands only in the form of the line.
- **When columns do not fit,** here and on a spot purchase, supplier and item shrink first. Then the lines scroll
  sideways.
- **The form of a line** also has the field "Set", for the mark of §3.5, and the tick "Several lines of the paper" for
  `IsMerged`.
- **"Name on the paper" and "Tax number on the paper"** are the last fields of the header. Their hint is "Empty: as on
  the supplier's page." In view mode they show only when they are filled.
- **The card "Payment"** (spec 0055 §10.1) stands in the aside above Activity, on an invoice in force. What is still to
  pay is only there, as "Left to pay". While the invoice is open for changes, it has the line "As last closed".

### 4.5 A further invoice that raises a price

When a supplier billed too little, a second invoice of his bills the difference. Such an invoice brings no goods and no
service. So each of its lines names a line of the earlier invoice and raises the price of that line.

**Example, goods —** the invoice of example 4 in §4.3 billed 8 `PALLET` at 950.00, but 1,000.00 was agreed. A further
invoice of 2 May bills the missing 400.00 plus 20.00. The company owes 420.00 more, and has 8 pallets as before. Their
cost is 8,000.00 again, on 20 March.

**Example, months —** cleaning for 2026 was billed at 1,000.00 a month. From 1 May the price is 1,100.00. One further
invoice bills 800.00 plus 40.00, for the 8 months from May to December. Each of these months then costs 1,100.00, and
January to April keep 1,000.00 each.

- **What such a line holds,** and what it does, is as on a sale (spec 0055 §4.5), with the same refusals
  `Trade.RaisedLineWrong` and `Trade.RaisedDaysOutside`. `UnitPrice` is the whole difference before tax, and the service
  dates are the days to which the new price applies. Save fills in item, tax code and split rows from the line that it
  raises.
- **Its move** is `Invoiced` with `PriceOnly`, and names the line that it raises (spec 0053 §7.3). So Tellma waits for
  no receipt.
- **`POST purchase-invoices/propose-raise`** finds the lines that can be raised, as `sales-invoices/propose-raise` does,
  with `purchaseCardId` for `salesCardId`. The page offers them under "Raise a price…", beside "Take over from the
  purchase".

## 5. Purchase prepayment invoice

A supplier bills part of a purchase ahead. The tax counts at once, but the bill brings no cost: the amount before tax
waits as a prepayment until the final invoice takes it off. A bill that names its items is a purchase invoice with
`StillToCome` instead.

The type comes with the optional part `trade.prepayment-invoices` (§2).

`trade.PurchasePrepaymentInvoice` has the header of §3.1, and `IsPrepayment => true`. Its rows have the parent
`InvoiceId`: `trade.PurchasePrepaymentInvoiceWalletLine` (spec 0052 §7.3), and `trade.PurchasePrepaymentInvoiceLine`
with:

| Column | Type | Null | Rules |
|---|---|---|---|
| `TaxCodeId` | int → `gl.TaxCode` | yes | Needed. One line for each code, else `Trade.TaxCodeTwice` (`taxCode`). |
| `Net` | decimal(19,4) | yes | Needed. The part billed ahead. Above zero, else `Trade.AmountNotPositive`. |
| `Tax` | decimal(19,4) | yes | Needed. Filled by Save (§3.2). |

- **It opens an invoice card** and is paid like any invoice, also from a wallet.
- **The movement type of its payment** is `MovementTypeId` of the header: int → `gl.MovementType`, nullable. Save
  proposes Purchase of equipment when the contract of the purchase has only equipment. The user may choose another one.
  Empty means the default of a payment voucher (spec 0052 §4.1). On the page it stands just before the name and the tax
  number of the paper (§4.4).
- **Each line is a `Prepaid` move.** `DeliveryDocument<PurchasePrepaymentInvoice>()` registers the type, with the
  shape `trade.purchase`.
- **The final invoice** is a purchase invoice with the full price, even when the paper prints only the rest. Its tab
  Taken off proposes what the prepayment invoices have left. A final invoice may owe nothing.

**Example —** a report for 10,000.00 plus 5% is billed half ahead, and delivered with the final invoice.

| Day | Paper | Debit | Credit |
|---|---|---|---|
| 12 January | `PPI-0003` | Supplier prepayment 5,000.00, VAT 250.00 | Trade payables 5,250.00 |
| 3 April | `PI-0047` | Cost 10,000.00, VAT 500.00 | Supplier prepayment 5,000.00, VAT 250.00, Trade payables 5,250.00 |

**The page** is that of §4.4 without discount, "Take over" and Taken off. Its columns are tax code, net and tax.

- **The card "Payment"** is that of spec 0055 §10.2, with each invoice that took the prepayment off and "Left to take
  off". The page reads them from the extra `taken-off`, which this type has too. The line "As last closed" stands there
  as on a purchase invoice.
- **The button "Final invoice"** shows while something is left to take off.

## 6. Credit memo

A supplier sends a credit note when goods went back, a service did not come in full, a price was too high, or an
advance is returned. `trade.PurchaseCreditMemo` enters it. The invoice stays as it is, and the memo lowers what is owed
on it.

The memo is an `ICreditDocument` (spec 0053 §7.2). It credits one paper of any purchase type whose lines have moves
(spec 0053 §9.1). This may also be a paper on a spot purchase, or a loaded invoice whose load stated its moves (spec
0053 §7.1).

| Column | Type | Null | Rules |
|---|---|---|---|
| `CreditedCardId` | int → `trade.InvoiceCard` | yes | Needed. The one invoice that it credits. |
| `Purpose` | varchar(16) | yes | Needed. `CreditPurpose`, below. |
| `PaperNumber`; `PartMark`; `ReceivedOn` | as in §3.1 | yes | Of the credit note. Number and day are needed. The mark of the invoice is proposed. |
| `Wallet` | varchar(12) | yes | `WalletKind`, for money that the invoice does not need. Filled by Save. |
| `CostOn` | varchar(8) | yes | `CostDay`, from the answer to `Trade.CostOfEarlierYear` (spec 0053 §9.1). |
| `CurrencyId` | int → `gl.Currency` | yes | `[Derived]`. That of the invoice. |
| `Total` | decimal(19,4) | no | `[Derived]`. With tax, less what goes back to prepayments. |
| `SupplierId`; `NumberKey` | int → `gl.Supplier`; nvarchar(50) | yes | `[ServerOwned]`. Written at closing, emptied at Cancel. |

**One credit note, once.** A credit note that is entered twice lowers the debt twice, so its number is compared too:

- **`NumberKey`** is the number in the form in which numbers are compared (spec 0052 §3.2). A second memo with the same
  supplier, key and mark is refused with `Trade.CreditNumberTaken` (`number`, `documents`, `more`, `nextMark`). The
  words are those of spec 0053 §6.
- **When two are closed at once,** the unique index (`SupplierId`, `NumberKey`, `PartMark`) with
  `Where = "NumberKey is not null"` refuses the second, and names no paper.
- **The number is that of the supplier's credit note.** In one case the number of the invoice takes its place: when the
  supplier's own invoice shows a discount for paying early, and no credit note follows (example 2).

`trade.PurchaseCreditMemoLine`, with the parent `MemoId`, credits one line of the invoice:

| Column | Type | Null | Rules |
|---|---|---|---|
| `InvoiceLineType`, `InvoiceLineId` | varchar(128); int | yes | Needed. The line of the invoice, by its entity name and its Id. Once in a memo. |
| `Quantity`; `UnitId` | decimal(19,6); int → `gl.Unit` | yes | With `Returned`, needed where the invoice line has one. |
| `Net`; `Tax` | decimal(19,4) | yes | Needed. `Net` above zero. With a quantity, Save writes its share of what is left on the line. |

`trade.PurchaseCreditMemoAdvance`, a `DocumentLineEntity`, says what goes back to prepayment invoices. It has `MemoId`,
`PrepaymentCardId` → `trade.InvoiceCard`, `TaxCodeId`, `TaxRate`, `Net` and `Tax`. The rows are `[Derived]`, and the
entries that give a prepayment back name them.

**The purpose** says why the supplier credits, and so what the user types:

| `CreditPurpose` | Credits | The user types | What it does |
|---|---|---|---|
| `Returned` | an invoice | quantities; amounts where a line has none | units went back, do not come, or were not done |
| `PriceReduced` | an invoice | amounts, or one figure for the whole | the quantity stays, and the cost falls |
| `AdvanceReturned` | a prepayment invoice | amounts, up to what was billed, less what was credited or taken off | takes the prepayment back, with its tax |

- **What is proposed.** On a prepayment invoice it is `AdvanceReturned`. On an invoice with a merged line (`IsMerged`,
  §3.1) it is `PriceReduced`, because Tellma cannot tell how many units of such a line went back. On any other invoice
  it is `Returned`. The user may choose the other one. A distribution with a rule of its own overrides
  `ProposePurpose(invoice, lines)` of `PurchaseCreditMemoService`.
- **While the part for receipts and returns is off** (§2), a memo on an invoice is always `PriceReduced`. No voucher
  could report what went back or did not come, and a lower price lowers the cost as well (spec 0053 §9.1).
- **A line that raised a price** (§4.5) has no units. A memo credits an amount on it, whichever purpose the memo has
  (spec 0055 §6.1).
- **Any other pair** of purpose and invoice is refused with `Trade.WrongPurpose`. So is `InvoiceCanceled`, which is for
  sales (spec 0055 §6.1).
- **A credit for all, although the goods stay,** is `PriceReduced` by 100%.
- **A rebate on three invoices** is three memos with one number and the marks `A`, `B` and `C`.
- **An invoice sent by mistake** is canceled, without a memo.

**What the memo posts.** `DeliveryDocument<PurchaseCreditMemo>()` registers it, with the shape
`trade.purchase-credit`. The debit of `trade.payable` has the role `trade-credited`.

- **A memo is a document of its own.** So what it credits and releases are ordinary entries, also where it lowers a cost
  or puts money into a wallet. Only what a later paper has corrected on the memo is taken back below zero, when the memo
  is closed again (spec 0053 §7.4).
- **A memo takes nothing back by itself.** Goods go back on a return to the supplier (§7.2). Days of a service that did
  not come are taken back on a receipt (§7.1), also when the invoice had reported the service.
- **Either voucher may be closed first.** Until the return or the receipt is there, the units that the memo credited
  count as received and not invoiced: an accrued expense (example 4).
- **An invoice that took off a prepayment:** at each tax code the memo first lowers what the invoice itself billed.
  The rest goes back to the prepayment invoices, last one first (spec 0055 §6.3).
- **Money that the invoice does not need** goes back first to the wallet that it came from (spec 0052 §7.4). For the
  rest Save proposes the wallet of the purchase, or for a paper of a spot purchase the supplier's own. The user may
  choose the other one.
- **Two questions may set a value** of the memo: `Trade.FreedMoney` sets `Wallet` (spec 0055 §6.4), and
  `Trade.CostOfEarlierYear` sets `CostOn` (spec 0053 §9.1).

**`POST purchase-credit-memos/propose`** (right `Save`, `Mutation = false`) gives the page and assistants the lines of
a new memo:

- **It takes** `creditedCardId`, `purpose`, `documentId` and, for a figure on the whole invoice, `percent` or
  `amountBeforeTax`.
- **It answers** what the invoice owes, and the lines with something left. Each has entity name, Id and `Ordinal` of the
  invoice line, its item, text, unit and tax code, the quantity and amount billed, the quantity, amount and tax left,
  and the share of that figure.
- **The quantity of `Returned`** is what a return or a receipt took back and no memo has credited yet. Else it stays
  empty. A line without quantities gets an amount in the same way.
- **For the lines of a stored memo** the details extra `credited-lines` brings the same facts (spec 0055 §6.1). The page
  takes item, text and tax code from there too, because a line of this memo does not store them.

**Example 1, a paid invoice —** `PI-0050` of 2 March: 10 `PALLET` at 1,000.00 plus 5% are received, invoiced and paid.
One pallet goes back on 20 March. Credit note CN-77 of 25 March is `PCM-0003`. The invoice owes nothing, so the
1,050.00 goes to the wallet of the purchase.

| Day | Paper, part | Debit | Credit |
|---|---|---|---|
| 20 March | Return `PRT-0002` of 1 | Supplier advance 1,000.00 | Paper cost 1,000.00 |
| 25 March | `PCM-0003`, `main` | Trade payables 1,050.00 | Supplier advance 1,000.00, VAT 50.00 |
| 25 March | `PCM-0003`, `wallet` | Supplier wallets 1,050.00 | Trade payables 1,050.00 |

**Example 2, paid early —** invoice 310 is 10,000.00 plus 500.00, and shows "less 2% within ten days". 10,290.00 is
paid on day 8. A memo with the number 310, `PriceReduced`, credits 200.00 plus 10.00. The invoice then owes nothing.

**Example 3, a prepayment taken off —** a memo of 20 April credits all of `PI-0047` (§5), a report. Of the 10,500.00,
the invoice itself billed 5,250.00, and the rest goes back to the prepayment. The report came, so its cost stands until
a receipt takes it back:

| Debit | Credit |
|---|---|
| Trade payables 5,250.00, Supplier prepayment 5,000.00, VAT 250.00 | Accrued expense 10,000.00, VAT 500.00 |

**Example 4, days on which nobody came —** the cleaning of March was billed on 31 March at 10,000.00 plus 500.00, and
the invoice itself reported it. The supplier credits 2,000.00 plus 100.00 for days on which nobody came. The memo of 8
April is closed first, and the receipt with the 2,000.00 below zero follows (§7.1):

| Day | Booked for | Booked by | Debit | Credit |
|---|---|---|---|---|
| 31 March | the invoice | – | Cleaning 10,000.00, VAT 500.00 | Trade payables 10,500.00 |
| 8 April | the memo | – | Trade payables 2,100.00 | Accrued expense 2,000.00, VAT 100.00 |
| 31 March | the receipt | – | Supplier advance 2,000.00 | Cleaning 2,000.00 |
| 8 April | the memo | the receipt | | Accrued expense (2,000.00), Supplier advance 2,000.00 |

After the memo alone, 2,000.00 stand as an accrued expense. After the receipt, the cost of March is 8,000.00, and
nothing is accrued or advanced. When the receipt is closed first, it has the same entry of 31 March, and the memo posts
Dr Trade payables 2,100.00; Cr Supplier advance 2,000.00, VAT 100.00.

**The page** is that of spec 0055 §10.2, without "Delivery taken back" and without the card of what is owed.

- **Dates and number.** The dates are "Credit note date" and "Credit note received on". The number has the hint "As
  printed on the supplier's credit note. Only for a discount for paying early: the number of the invoice."
- **The purpose** has the label "Reason" «السبب», as on a sale. It is "Goods or services returned", "Lower price" or,
  alone for a prepayment invoice, "Prepayment returned".
- **After a memo with `Returned`** whose units did not go back yet, the button "Return goods" leads on (§10).
- **A refusal** (spec 0055 §6.4) names the invoice by the supplier's number on the paper, as in "310 is canceled." On a
  sale the same text has our own number.
- **The text** of the invoice line is a column once a line has one.
- **A proposed line** whose quantity, or net, stayed empty is taken out at Save, like an empty line (spec 0042 §6.4).
  "Lines of the invoice" brings it back.
- **The last row** (`settlement`, spec 0052 §9.1) says what the memo does to the debt: "Total 1,050.00 · Owed before
  0.00 · Owed after 0.00 · To the wallet 1,050.00".
- **The wallet** is chosen in one place, the field "Money not needed goes to", with the hint "Only if more was paid
  than is left to pay." For money of the supplier's own wallet (spec 0052 §7.4) the hint is "AED 500.00 goes back to
  the own wallet it came from."

## 7. Purchase receipt and return to supplier

Two vouchers report what goods and services did, apart from the invoice. The receipt says what came. The return says
which goods went back. Neither touches money or tax. Both come with the optional part `trade.receipts-and-deliveries`
(§2).

### 7.1 Purchase receipt

`trade.PurchaseReceipt` reports what came before or after its invoice. It also reports each month of a service that was
invoiced ahead. So the cost stands on the right day, even when the invoice comes weeks later.

**Its header** has `SupplierId`, as in §3.1, and `Reference`, nvarchar(100), nullable: the number of the delivery
note. This number and the `Text` of a line are `Ignored`, because they feed no entry (spec 0049 §5.2).

**For the list** it has two `[Derived]` columns, worked out at Save and at closing:

- **`PurchaseCardId`,** nullable, is the purchase of the first line.
- **`MorePurchases`,** an int, not null, says how many others there are.

The list filters `PurchaseCardId` by the purchase of any line. Its column is
`{ path: 'PurchaseCard', filterIn: 'Lines' }`, which writes `any(Lines, PurchaseCardId in (102))` (spec 0037 Part B).

`trade.PurchaseReceiptLine`, with the parent `ReceiptId`, adds to the item line:

| Column | Type | Null | Rules |
|---|---|---|---|
| `PurchaseCardId` | int → `trade.PurchaseCard` | yes | Of this supplier. Lines without one share a card that closing opens (§3.3). |
| `CurrencyId` | int → `gl.Currency` | yes | Needed. Proposed: that of the contract, else that of the card, else the functional one. |
| `UnitPrice` | decimal(19,6) | yes | From the contract, or typed. The invoice replaces it. |

**On which day a line counts**

- **The day** is `DocumentDate`, with the label "Received on".
- **A service whose last day lies in an earlier month** counts on that day, in the part `delivered:<day>`.
- **Days of an earlier month that did not come** (below) count on the last day of that month instead, because what they
  take back may have been reported as late as that.
- **Service dates in two months** are refused with `Trade.ServiceInTwoMonths`. A receipt of 5 May reports April and
  May on two lines.

**What came**

- **The value.** The line needs a `Net`, filled from quantity × price. Without a contract this is an estimate.
- **Goods that were invoiced before** take the price of the invoice, whatever is typed (spec 0053 §7.3).

**Days of a service that did not come.** An invoice or an earlier receipt may have reported a service in full, although
on some days nobody came. A line below zero takes these days back:

| The line has | Quantity | `Net` | Service dates |
|---|---|---:|---|
| days of a service by the month | such as −0.2 `MONTH` | | the days that did not come, such as 10 to 15 April |
| days of a service in another unit, such as a van hired by the day | such as −2 `WORKDAY` | | those of the line that reported the service, such as 1 to 31 March |
| an amount | | such as −300.00 | those of the line that reported the service, such as 1 to 30 April |

- **With a quantity** the days leave at the value at which they came.
- **By the month** the service dates give the exact quantity (spec 0053 §7.1): 10 to 15 April are 6 of 30 days. Days
  that are not in one run need one line for each run.
- **With an amount** the line takes back its share of what came. −2,000.00 of a cleaning that came for 10,000.00 is 0.2
  of it.
- **The cost of the month in which the days lie** falls, and not that of a later one. When that month is closed, Tellma
  proposes the first open day (spec 0049 §4.3).
- **More than came** is refused with `Trade.NothingToReturn` (spec 0053 §7.3).
- **Goods are refused** on such a line with `Trade.GoodsOnReturn` (`line`), because they have a voucher of their own
  (§7.2).

**Example —** an internet line was billed for all of 2026 at 18,000.00 plus tax. A receipt reports each month, which
costs 1,500.00. From 10 to 15 April the line was down. On 5 May Farah enters a receipt of −0.2 `MONTH` with these
service dates:

| Day | Booked for | Booked by | Debit | Credit |
|---|---|---|---|---|
| 30 April | the receipt | – | Supplier advance 300.00 | Internet 300.00 |

The cost of April falls to 1,200.00. The 300.00 stays as an advance, until a credit memo of the supplier takes it back.
Example 4 of §6 shows such a receipt together with its credit memo.

**Entries.** `DeliveryDocument<PurchaseReceipt>()` registers it, with the shape `trade.purchase-delivery`. The details
are those of §4.3.

| Line | Debit | Credit |
|---|---|---|
| It came, and was invoiced before | `trade.cost` | `trade.supplier-advance` |
| It came, and is not invoiced yet | `trade.cost` | `trade.accrued-expense` |
| It did not come, and was invoiced | `trade.supplier-advance` | `trade.cost` |
| It did not come, and is not invoiced, or a memo has credited it | `trade.accrued-expense` | `trade.cost` |

**A receipt that comes late.** Sometimes a receipt is entered after the invoice, although the goods came before it. It
then corrects the invoice, as an invoice corrects a receipt (§4.3): the transaction is booked by the receipt, for the
invoice, and names a line of each.

**Example —** goods of 1,000.00 came on 10 March. Their invoice of 20 March said `StillToCome`, so it posted Dr Supplier
advance 1,000.00. The receipt is closed on 5 April:

| Day | Booked for | Booked by | Debit | Credit |
|---|---|---|---|---|
| 10 March | the receipt | – | Cost 1,000.00 | Accrued expense 1,000.00 |
| 20 March | the invoice | the receipt | Accrued expense 1,000.00, Supplier advance (1,000.00) | |

Had the goods really come on 5 April, nothing would be corrected. The receipt would post one ordinary transaction: Dr
Cost 1,000.00, Cr Supplier advance 1,000.00.

**The page** has supplier, date and delivery note above the grid. The columns of the grid are purchase, item, text,
service dates, to come, quantity, unit, price, net, currency and for whom.

- **Text and service dates** are columns once a line has them, and the currency once a line is not in the functional
  one.
- **"To come"** is the state of today, so it shows only while the receipt can be edited.
- **A line below zero** with a quantity says "Did not come" under Net, also when the receipt is closed.
- **Take over what is to come** opens the window of a delivery (spec 0055 §10.2), over all open purchases of the
  supplier, and adds price and split rows too.

### 7.2 Return to supplier

`trade.PurchaseReturn` reports goods that went back to a supplier, because they were broken, wrong or too many. The
company no longer has them, so their cost falls on the day on which they left. What the supplier credits for them comes
later, with his credit note (§6).

**Its header** has `SupplierId`, as in §3.1, and the columns of a receipt: `Reference`, here the number of the paper
that went with the goods, and for the list `PurchaseCardId` and `MorePurchases`. Its `DocumentDate` has the label
"Returned on", and every line counts on that day.

`trade.PurchaseReturnLine`, a `DocumentLineEntity` with the parent `ReturnId`, has:

| Column | Type | Null | Rules |
|---|---|---|---|
| `PurchaseCardId` | int → `trade.PurchaseCard` | yes | Needed. The purchase with which the goods came, of this supplier. |
| `ItemId` | int → `gl.Item` | yes | Needed. Goods. A service is refused with `Trade.ServiceOnReturn` (`line`). |
| `Quantity`; `UnitId` | decimal(19,6); int → `gl.Unit` | yes | Needed. What went back, as a figure above zero, else `Trade.AmountNotPositive`. |
| `CurrencyId` | int → `gl.Currency` | yes | Needed. The currency in which the goods came. Save fills it in when there is only one. |
| `Text` | nvarchar(500) | yes | Such as "Two pallets were wet". `Ignored`. |

- **No price, tax or split row.** The goods leave at the value at which they came. They leave the centers and persons
  that bore their cost.
- **Which units.** Those that came last go back first (spec 0053 §7.3).
- **Never more than came.** Else closing refuses with `Trade.NothingToReturn` (`item`, `left`): "Only 4 can go back."
- **A closed card** still takes a return (spec 0053 §3). A return never opens a card.

**Entries.** `DeliveryDocument<PurchaseReturn>()` registers it, with the shape `trade.purchase-delivery`. `ToMoves()`
answers a `Delivered` move for each line, with its quantity below zero (spec 0053 §7.2).

| The goods | Debit | Credit |
|---|---|---|
| were invoiced | `trade.supplier-advance` | `trade.cost` |
| are not invoiced, or a memo has credited them | `trade.accrued-expense` | `trade.cost` |

**How the credit memo follows**

- **Goods that were invoiced** are a claim on the supplier after the return. His credit memo with `Returned` clears it
  and lowers what is owed (§6, example 1).
- **The memo may come first.** What it credits is then accrued, and the return clears that.
- **Goods that were never invoiced** need no memo.
- **New goods in place of the old ones** are an ordinary receipt. No memo is needed then, because the receipt takes them
  out of the advance.

**Example —** 8 `PALLET` came on 20 March at an agreed 1,000.00, not invoiced, and two go back. An invoice for 6 then
clears the other 6,000.00.

| Day | Paper | Debit | Credit |
|---|---|---|---|
| 20 March | Receipt of 8 | Cost 8,000.00 | Accrued expense 8,000.00 |
| 22 March | `PRT-0001` of 2 | Accrued expense 2,000.00 | Cost 2,000.00 |

**The page**

```text
Returns to suppliers / PRT-0002  [Closed]                        [Credit memo] [Open for changes]
  Closed on 20 March 2026 by Farah
| Supplier *     S0007 Gulf Paper LLC    Returned on * 20 Mar 2026      | Still to be credited
| Delivery note  GP-118                  Remark        -                |  5230: 1 PALLET
| Lines 1 | Entries | Files 1                                           | Activity
| # Purchase                           Item            Quantity Unit    |  Write a comment…
| 1 PUR-0046 Paper for the print shop  Printing paper         1 PALLET  |  Farah closed it, 20 March
```

- **The column "Can go back"** is the state of today, so it shows only while the return can be edited.
- **Take over what can go back** lists the goods of all purchases of the supplier that came and did not go back, closed
  purchases included. The user ticks lines and lowers quantities.
- **The card "Still to be credited"** stands on a return in force. It names each invoice with goods that went back and
  that no memo has credited, by the supplier's number, with a button "Credit memo" for each. Without such an invoice the
  card is not there. The page reads them from the extra `to-credit`.
- **Text and currency** are columns once a line has a text, or a currency other than the functional one.

## 8. Spot purchase

Somebody comes back from the shops with a handful of receipts, all paid already: by card, from a till, or out of his
own pocket. `trade.SpotPurchase` enters them together, from any suppliers and sources of money. One list holds what
was bought, the other how it was paid. The type comes with the optional part `trade.spot-purchases` (§2).

### 8.1 The base class

The voucher stands on a base class, because a distribution may want one of its own, such as petty cash (§11).

```csharp
public abstract class SpotPurchaseEntity : PostingDocumentEntity, IDeliveryDocument, IPurchasePapers
{
    public abstract IReadOnlyList<SpotPurchaseLineEntity> GetLines();
    public abstract IReadOnlyList<SpotPayment> GetPayments();
    protected IReadOnlyList<SpotPayment> PaidFrom(SpotSource source, int? moneyCardId);   // every paper in full
}
public abstract class SpotPurchaseEntity<TLine> : SpotPurchaseEntity where TLine : SpotPurchaseLineEntity
{
    [NotMapped] public List<TLine>? Lines { get; set; }   // GetLines() answers them
}
public enum SpotSource { Bank, Till, SupplierWallet, PersonalFunds }
public sealed record SpotPayment(int? SupplierId, string? Number, string? PartMark, SpotSource? Source,
    int? MoneyCardId, decimal? Amount)   // and the other columns of §8.2
{
    public DocumentLineEntity? Row { get; init; }   // where an error stands; empty = the paper's first line
}
contribution.SpotPurchase<SpotPurchase>();   // with the rule SpotPurchasePosting<T>, or <T, TRule>
```

- **`SpotPurchase<…>()`** in the last line calls `DeliveryDocument<T, TRule>()`, and registers the cards of §8.3 and the
  checks of §8.4.
- **`PaidFrom`** is for a voucher whose papers are all paid from one source. It answers a payment for each paper, so
  the user types none.
- **`SpotPurchaseFields<T, TLine>`** lists the needed fields.

### 8.2 Lines and payments

`trade.SpotPurchaseLine` is an item line (§3.1) with the paper on it, because each line may come from another shop.
Lines and payments have the parent `PurchaseId`, on the leaf class.

| Column | Type | Null | Rules |
|---|---|---|---|
| `SupplierId` | int → `gl.Supplier` | yes | Needed. May be "0", as for a taxi, so its cell has `pickerFilter: false` (spec 0037 Part O). |
| `Number`; `PartMark` | nvarchar(50); nvarchar(10) | yes | The number is needed when tax is claimed. |
| `InvoiceDate` | date | yes | Needed. Proposed: the document date. |
| `CurrencyId` | int → `gl.Currency` | yes | Needed. The currency of the paper. Save fills an empty one: with `PaidFrom` that of the money card, else the functional one. |
| `TaxCodeId`; `Tax` | int → `gl.TaxCode`; decimal(19,4) | yes | Needed. |
| `SupplierName`; `SupplierTaxNumber` | nvarchar(255); nvarchar(50) | yes | As printed. With "0", the name is needed when tax is claimed. |
| `PurchaseCardId`; `InvoiceCardId` | int → their cards | yes | `[ServerOwned]`. Opened by closing. |

`trade.SpotPurchasePayment` says from where a paper was paid. It is a `DocumentLineEntity`, because an entry of money
may name it (§8.5):

| Column | Type | Null | Rules |
|---|---|---|---|
| `SupplierId`; `Number`; `PartMark` | as on the line | yes | The paper that it pays. |
| `Source` | varchar(14) | yes | Needed. `SpotSource`. |
| `MoneyCardId` | int → `gl.Card` | yes | `Bank`: a `gl.BankAccount`. `Till`: a `gl.Till`. `PersonalFunds`: the `gl.Employee` or `gl.OtherParty` who paid. `SupplierWallet`: empty. |
| `Amount` | decimal(19,4) | yes | Needed. In the currency of the paper. Below zero only for a wallet. |
| `MoneyAmount` | decimal(19,4) | yes | Its label is "Taken from the source". Needed when the money is in another currency than the paper. |
| `Reference` | nvarchar(100) | yes | Of the card slip or transfer. |
| `MovementTypeId` | int → `gl.MovementType` | yes | Only of a bank or a till. Empty = what the paper bought decides (§8.5). |
| `PaymentChannelId` | int → `gl.PaymentChannel` | yes | Only of a person, where his GL account asks for one. Hidden by default. |

- **A card of another kind** than the source needs is refused with `Trade.SourceMismatch` (`source`, `card`).
- **Money of a person** is in the functional currency.
- **A change of the source** empties what does not belong to the new one.

**For lists,** `SpotPurchaseEntity` has four `[Derived]` columns:

- **`SupplierId`,** nullable, is the supplier of the first line.
- **`MoreSuppliers`,** an int, not null, says how many others there are.
- **`Total` and `CurrencyId`** are empty when the papers have several currencies.

**`tmSpotPurchase(name, type)`** declares the list of every type on this base. It is `tmDocument` (spec 0042 §2.3)
with what they share:

- **The column `Supplier`** says "Gulf Paper LLC and 2 more". It has `filterIn: 'Lines'` (spec 0037 Part B), so its
  filter finds the supplier of any line.
- **Copy** leaves out what §10 says of a spot purchase. A `clone` that the type states runs last.

### 8.3 Papers and their cards

A *paper* is one receipt or invoice from one supplier. Tellma finds the papers from the lines, and gives those of
named suppliers their cards. So their numbers are compared, and a credit memo or a return can name them, as for any
invoice. The diagram shows this for `SP-0006`, example 1 of §8.5:

```mermaid
flowchart LR
    L1["Line 1<br/>5 chairs"] --> P1["Paper 5512 of<br/>Gulf Paper LLC"]
    W["Payment<br/>wallet 200.00"] --> P1
    B["Payment<br/>bank 325.00"] --> P1
    L2["Line 2<br/>taxi"] --> P2["Paper of<br/>supplier 0"]
    O["Payment<br/>Omar Haddad 60.00"] --> P2
    P1 --> PC["Purchase card,<br/>IsSpot"]
    P1 --> IC["Invoice card"]
    P2 --> N["No card"]
```

**Which lines are one paper**

- **A paper** is the lines with one supplier, number (as compared in spec 0052 §3.2) and mark. They agree on currency,
  date and printed supplier, else `Trade.PaperMixed` (`number`, `property`).
- **Slips of a named supplier without a number** differ by the mark. The page and `propose` set the next one.
- **Lines of "0" without a number** have to agree on the currency only. So two taxi rides of different days can stand
  together, and each line keeps its own date and name.

**Which cards it opens**

- **Each paper of a named supplier** opens a purchase card with `IsSpot` and an invoice card. Without a number the
  invoice card takes that of the voucher.
- **A paper of "0"** opens no card, uses no payable and makes no move: the spot rule adds its cost and tax.

**How closing opens them.** The extension `SpotPurchaseCards<T>` opens both kinds in `PrepareAsync` (spec 0049 §3.2). It
is the writer that two services take:

- **`ITradeCards.OpenAsync`** (spec 0053 §3) asks for `IEnlists<PurchaseCard>` and `IEnlists<SalesCard>`. So the class
  implements both, although it never opens a sales card.
- **`OpenInvoiceCardAsync`** (spec 0052 §7.1) asks for `IEnlists<InvoiceCard>`.

Closing writes in this order, also when a new voucher is saved and closed in one step:

1. the purchase cards, because the lines refer to them (spec 0053 §3);
2. the voucher and its lines, each with its purchase card. A new invoice card is not on them yet;
3. the number of the voucher;
4. the invoice cards, which refer to the voucher;
5. one `UPDATE` of `InvoiceCardId` on the lines;
6. the entries.

`SpotPurchaseCards<T>` has `Writes => ["Lines"]`, because closing stores only the members that a step names (spec 0049
§3.2).

An error about a card is shown at `Number` or `PartMark` of the first line of the paper.

**When the voucher is closed again,** a paper keeps the cards of the first of its lines that has them, also under a
corrected number.

- **Of two papers that claim one card,** the one with the number of the card keeps it. Otherwise the paper that stands
  first does. The other opens new cards.
- **Another supplier or currency** opens new cards too.
- **A card that no line has any more** is canceled.

**A known supplier under "0".** The paper of a supplier on file belongs to that supplier:

- **Closing refuses** a paper of "0" that shows the tax number of a supplier on file: "This number belongs to S0007 Gulf
  Paper LLC." The code is `Trade.SupplierKnown` (`number`, `partMark`; `suppliers`: `id`, `code`, `name`; `hidden`). It
  comes once for each such paper, which `number` and `partMark` name.
- **On the page in edit mode** the window of this refusal has the button "Use S0007" (a component for a refusal, spec
  0037 §I.3). It closes the window, puts the supplier on the lines and payments of the paper, and sends nothing. The
  user then saves again. With several such papers, the window names each and has a button for each.
- **Elsewhere** the supplier is only named: in view mode, in a list, and beside other errors.
- **Members of a tax group** share a number (spec 0044 §4.1). Then each has its own button.
- **A supplier that the user may not read** is never named. It is not in `suppliers`, and `hidden` is true. When there
  is none to name, the text is "This number belongs to a supplier that you may not see. Ask the person who looks after
  suppliers.", without a button.

**A paper seen before.** A paper of "0" opens no card, so nothing compares its number (spec 0053 §6). Instead closing
asks `Trade.PaperSeenBefore` (`papers`: `number`, `date`) when another document has the same paper in the books: a tax
fact without a party, with the same tax number and paper number.

- **A fact counts** while its transaction stands. A transaction that was reversed does not count, and neither does a
  reversal.
- **So nothing is asked** when the same voucher is closed again, or when a paper is entered anew after its voucher was
  canceled.

**When it counts as received.** A paper is received at once, on the document date. For a service this day stands for the
invoice date.

- **A service that ends in a later month** is refused with `Trade.ServiceNotOver` (`line`, `serviceTo`): "Enter a
  purchase invoice and pay it, so that the cost falls in its months."
- **When a person paid such a service with their own money,** a manual journal moves the debt from the supplier to that
  person, in place of the payment voucher.

### 8.4 Paid in full

A spot purchase leaves nothing owed, so the payments of each paper must equal what it costs.

- **The rows of a paper add up to its total exactly,** else `Trade.NotPaidInFull` (`papers`: `supplierId`, `supplier`,
  `number`, `partMark`, `total`, `paid`, `fromWallet`). `fromWallet` is the amount of its wallet row, and null when it
  has none.
- **Each row names a paper that the lines have,** else `Trade.NoSuchPaper`, as when the line of that paper was removed.
- **The supplier's wallet** is his own wallet, never that of a purchase. It pays only his papers, in its own currency.
- **A paper has one wallet row at most.** Below zero, it says that part of the money paid goes into the wallet.
- **A paper of "0",** and every paper with `PaidFrom`, is in the currency of its money, else `Trade.CurrencyDiffers`.
- **A paper of another month** than the voucher asks `Trade.PaperOfAnotherMonth` (`papers`: `number`, `date`), because
  the cost counts on the day of the voucher.

**`POST spot-purchases/propose`** (`Mutation = false`) proposes the payments that are missing:

- **It takes** `documentType`, the lines, the rows typed so far, `source` and `moneyCardId`. The caller needs the right
  `Save` on that type.
- **It answers** the missing rows, and what each wallet holds. For a supplier with `UsesWalletAutomatically` it takes
  from his wallet first.

**When a paper is not paid exactly,** closing asks `Trade.NotPaidInFull` of a user who may `Save` the voucher, because
the answer changes payments. Everybody else is refused with the same code (spec 0037 Part I). The question is one for
the whole voucher, and lists each such paper with what it costs, what is paid, and the difference. What the window
offers depends on the paper:

```mermaid
flowchart LR
    A{"Too little<br/>or too much?"} -->|"too little"| L["Asks what paid<br/>the rest"]
    A -->|"too much"| S{"Named<br/>supplier?"}
    S -->|"no"| N["Asks for<br/>the supplier"]
    S -->|"yes"| W{"A wallet<br/>row there?"}
    W -->|"yes"| X["Lowers<br/>that row"]
    W -->|"no"| Y["Adds one<br/>below zero"]
```

- **Too little.** The window asks "What was the rest paid with?", with fields for source, from and reference.
- **Too much.** It says "More was paid than the paper costs." Then it lowers the wallet row: "The wallet of Gulf Paper
  LLC pays AED 95.00 instead of AED 200.00." Or it adds one below zero: "AED 105.00 too much was paid. It goes into the
  wallet of Gulf Paper LLC."
- **A wallet row smaller than the difference** goes below zero, so 50.00 less 105.00 is (55.00): "The wallet of Gulf
  Paper LLC pays nothing, and AED 55.00 goes into it." A row that comes to 0.00 is taken out.
- **Too much for "0".** It says "AED 15.00 too much was paid, and only a named supplier has a wallet.", and asks for the
  supplier. The paper then belongs to that supplier.
- **All other rows** stay as they are, because that money has left its bank, its till or its person.
- **Back** changes nothing, so that a mistyped amount can be corrected in its cell.
- **The button** waits until every field is filled in (`ready`, spec 0037 §I.3). The window works in a list too.

**The answer** holds only what Tellma cannot know. The server works out the amounts and writes the rows:

```csharp
public sealed record PaidInFullAnswer(IReadOnlyList<PaperAnswer> Papers);
public sealed record PaperAnswer(int? SupplierId, string? Number, string? PartMark)   // the paper, as on its lines
{
    public SpotSource? Source { get; init; }   // too little: what paid the rest; with the three below, as in §8.2
    public int? MoneyCardId { get; init; }
    public decimal? MoneyAmount { get; init; }
    public string? Reference { get; init; }
    public int? NamedSupplierId { get; init; }   // too much for "0": whose paper it is
}
// the check PaidInFull<T> asks: document.Require("Trade.NotPaidInFull", new { papers }, new PaidInFullAnswer([]))
```

- **Too much for a named supplier** needs no `PaperAnswer`. So a yes without a value puts every such amount into the
  wallets.
- **The supplier's wallet as source** raises the wallet row that the paper has already, because it has one at most.
- **The new rows are judged** like typed ones. A paper that is still not paid exactly is refused with the same code, as
  when the answer leaves it out.

**Example —** paper 5512 costs 525.00, and 325.00 is paid. Farah answers with source `Bank`, card "Main AED" and
reference "card 4417". The server adds a payment of 200.00 with these values.

**A check asks, not the posting rule.** The answer may name the supplier of a paper, and closing then opens cards for
it. Cards are opened in `PrepareAsync`, before the rule works anything out (spec 0049 §3.2).

- **`PaidInFull<T>`** is an `IDocumentCheck<T>` with `Stages = Close`. It asks, applies the answer, and refuses what is
  still not paid exactly.
- **On `trade.SpotPurchase`** it has `Writes => ["Lines", "Payments"]`. So it runs before all other checks (spec 0041
  §6.2), and before the cards are opened and the entries worked out (spec 0049 §3.4).
- **On a type of a distribution** with a list of payments of its own it only refuses.
- **The posting rule** leaves out a paper that is not paid exactly. So no error about its entries hides the question.

**When another code refuses the voucher,** such as `Trade.NoSuchPaper`, nothing is asked yet (spec 0041 §6.2). A type
with `PaidFrom` raises neither code.

### 8.5 Entries

A spot purchase bills each paper of a named supplier, and pays it at once through the payable. So its shape,
`trade.spot-purchase`, has `.Exchanges()` and `.AllowsBothSides()`. `TradeShapes.WithDivision` adds the slots of spec
0053 §7.6. Each role may stand any number of times, and posts to the purpose of its name, such as `trade.cost`.

| Role | Side | Entries |
|---|---|---|
| `cost` | debit | one for each split row. With "0" it names supplier, item, center, employee, sale, and service dates that lie inside the month |
| `tax` (`gl.input-tax`) | debit | the tax of each line |
| `payable` | credit | each paper of a named supplier, naming its invoice card |
| `trade-settled` (`trade.payable`) | debit | its payment |
| `money` | credit | bank accounts and tills |
| `trade-personal-funds` | credit | the persons who paid |
| `trade-supplier-wallet` | either | the wallet; debit for a row below zero |

- **The lines.** Cost and tax name the line of the paper that they come from. The payable is owed and paid for the whole
  paper, so its entries name no line. An entry of money names its payment when it comes from a single one.
- **The cost** follows §3.1 and §4.3, also on a paper of "0".
- **The rate of exchange** is that of the document date, on which the paper counts as received (§8.3). Cost, tax and
  payable take it. The `InvoiceDate` of a line picks its tax rate, and never a rate of exchange (example 6).

**One movement, one entry.** The books show a movement of money once, as the bank does. So rows of one till are one
entry, and so are rows of one bank account with the same filled `Reference`. In both cases movement type and payment
channel must be equal too. So money for equipment and for other things makes two entries. How a movement becomes entries
depends on its currency:

- **In the currency of all its papers,** money of a bank, a till or a person is added with `Add` (spec 0048 §10). The
  payables that it settles are added too, with the value `FromBalance` (spec 0048 §6.4). Papers of "0" share the entry
  of the money.
- **In another currency than one of its papers,** the movement is one `Settle` (spec 0048 §7). What the bank takes
  beyond the day's rate is the dealer's part, a loss that names the bank account (example 3).
- **Papers of "0" in such a movement** have no payable that the `Settle` could pay. As the one exception, the money for
  them is an entry of its own, outside the exchange (example 5).
- **Money from a wallet** is one `Settle` too.

**The movement type of the money**

- **A type typed on the row** stands, for the whole row.
- **While it is empty,** each line of the paper proposes a type: what `IMoneyMovementTypes.OfPurchase` answers for the
  type of its cost, else the default, which `Of` answers for this shape and the role `money`.
- **When the lines propose several types,** the money of the row is split in proportion to the totals of these lines,
  tax included. Each part is an entry of its own (example 4). The rounding follows `running-share` (spec 0053 §7.2).

**Money of a person.** `trade.personal-funds` is what the company owes to the person who paid. It is paid back with a
manual journal, or with a kind of line that a distribution adds to the payment voucher (spec 0052 §2.1).

| Purpose | Label | Conditions | Section |
|---|---|---|---|
| `trade.personal-funds` | Owed to persons who paid for the company «مستحق لأشخاص دفعوا عن الشركة» | card | Liability, Asset |

- **The key of the label** is as in spec 0046 §2: `Purpose_trade_personal-funds`.
- **The purpose** is asked with the card of that person, also of an employee. The entry names the card in the detail
  of its kind (spec 0044 §6.1).
- **Where the GL account admits them,** the entry has the payment channel of its row and, as due date, the date of the
  voucher.

**Example 1, several sources —** `SP-0006`. Paper 5512 of Gulf Paper LLC has 5 office chairs, 500.00 plus 25.00, paid
with 200.00 from his wallet and 325.00 by card from "Main AED". A taxi, 60.00, was paid by Omar Haddad.

| Entry | Debit | Credit |
|---|---:|---:|
| Office supplies | 500.00 | |
| VAT | 25.00 | |
| Taxi | 60.00 | |
| Trade payables: paper 5512 is billed | | 525.00 |
| Trade payables: paper 5512 is paid | 525.00 | |
| Supplier wallets | | 200.00 |
| Bank | | 325.00 |
| Paid by staff, Omar Haddad | | 60.00 |

**Example 2, corrected —** the chairs of example 1 turn out to cost 400.00 plus 20.00, so 105.00 too much was paid.
After the question of §8.4 the wallet row is 95.00. Had the bank paid all 525.00, there would be no such row, and one of
(105.00) would be added:

| What happens | Debit | Credit |
|---|---|---|
| Paper 5512 is billed | Office supplies 400.00, VAT 20.00 | Trade payables 420.00 |
| Paper 5512 is paid | Trade payables 420.00, Supplier wallets 105.00 | Bank 525.00 |

**Example 3, another currency —** software for USD 100.00 is paid by card. At the day's rate of 3.6725 it costs AED
367.25, but the bank takes AED 374.60. The other 7.35 are the dealer's part, and that entry names Main AED:

| What happens | Debit | Credit |
|---|---|---|
| The software is billed | Software 367.25 | Trade payables 367.25 |
| It is paid | Trade payables 367.25, Exchange loss 7.35 | Bank 374.60 |

**Example 4, equipment —** a receipt has a printer for 1,500.00 plus 75.00, and printing paper for 200.00 plus 10.00.
It is paid by card. The bank has two entries: 1,575.00 is Purchase of equipment, and 210.00 is Payments to suppliers.

**Example 5, one till and three papers —** a till in AED pays paper 5512 of 525.00, a paper of USD 100.00 with 368.00,
and a taxi of "0" for 60.00. The loss names nobody, because a till is no dealer (spec 0048 §7.5):

| What happens | Debit | Credit |
|---|---|---|
| The two named suppliers are paid, in one exchange | Trade payables 525.00 and 367.25, Exchange loss 0.75 | Till 893.00 |
| The taxi is paid | Taxi 60.00 | Till 60.00 |

**Example 6, a paper older than the voucher —** a paper of EUR 100.00 without tax is dated 3 June, when the rate was
4.10. The voucher is dated 14 June, at 4.20, and the bank takes AED 425.00. The paper costs 420.00, and 5.00 are the
dealer's part.

### 8.6 The page

This is example 1 of §8.5 as a draft, on a wide screen:

```text
Spot purchases / SP-0006  [Draft]    [Save] [Save and close document] [Cancel]
  Saved 2 minutes ago by Farah
| Document date * 14 Apr 2026    Remark
| Papers 2 | Entries | Files 2
| # Supplier             Number Dated  Item         Quantity    Net Tax code   Tax For whom
| 1 S0007 Gulf Paper LLC 5512   14 Apr Office chair 5 EA     500.00 S5       25.00 HO
| 2 0 No one in partic…  -      14 Apr Taxi                   60.00 OUT       0.00 HO
| 3
|   Net 560.00 · Tax 25.00 · Total 585.00
| Paid with
|   Paper                Source            From         Amount Reference
|   Gulf Paper LLC 5512  Supplier's wallet holds 200.00 200.00
|   Gulf Paper LLC 5512  Bank              Main AED     325.00 card 4417
|   No one in particular Personal funds    Omar Haddad   60.00
| [Pay the rest from…]   Gulf Paper LLC 5512: 525.00 paid · No one in particular: 60.00 paid
```

The cards beside it are Before closing, Assigned to and Activity.

- **`tm-spot-lines` and `tm-spot-payments`** of `TmSpotPurchaseKit` have the inputs of `tm-document-lines` (spec 0042
  §2.3), with defaults for `columns`, `totals`, `count`, `defaults` and `narrow` (§10), and the places `lines` and
  `payments`.
- **One tab holds both.** The layout writes the payments inside the lines:
  `<tm-spot-lines><tm-spot-payments /></tm-spot-lines>`. So they have no tab of their own, and stand under the totals of
  the lines (spec 0042 §7.1). The address of a payment, such as `?child=Payments:8812`, and an error at one lead to the
  tab Papers.
- **A new line** starts with supplier, number, mark, date and currency of the line above it (`repeat: true`, spec 0037
  §P.3).
- **The cell Paper** of a payment changes with supplier, number and mark of its paper in the lines above.
- **The number** shows its mark: `5512-B`.
- **"Pay the rest from…"** asks for source, from and reference, and adds a row for each paper not paid in full.
  Without one it is disabled: "Every paper is paid."
- **More columns** are the text once a line has one, the service dates once a line has or needs them, the currency once
  a paper is not in the functional one, `MoneyAmount` while a row needs it, and a field hidden by default where a type
  shows it. The rest stands in the form of the line (spec 0042 §3.4).

**Counts and totals**

- **The tab** counts papers, not lines.
- **Under the lines** stand Net, Tax and Total, for each currency.
- **Under the payments** stands what is paid of each paper. With more than six papers, only those not paid in full
  stand there. An amount that is not in the functional currency names its own.

## 9. Open, close again, cancel

A closed voucher can still be corrected: the user opens it, changes it and closes it again, or cancels it. Other
vouchers may stand on it by then, and some of them set a limit. After a payment, for example, all of this is still
possible, but an invoice with a credit memo cannot be canceled. The rules are those of specs 0052 §7 and 0053 §9.2. For
purchases they mean:

| Voucher | What stands on it | Close again | Cancel |
|---|---|---|---|
| Invoice, prepayment invoice | a payment, or wallet money | what it does not need goes to a wallet (spec 0052 §7.4) | all of it goes to one |
| Invoice, prepayment invoice, paper of a spot purchase | a credit memo | `Trade.CreditStands` when it would not fit | refused |
| Invoice | a receipt | the comparison follows | what came is accrued again |
| Prepayment invoice | a final invoice that took it off, until credit memos gave all of it back | not even opened: `Trade.AdvanceTakenOff` | refused |
| Credit memo, spot purchase | money that it put into a wallet | `Trade.WalletUsed` when a later voucher used it | the same |
| Credit memo | a later invoice that took off what it gave back | `Trade.AdvanceTakenOff` when too little is left | the same |
| Credit memo that gave a prepayment back | the prepayment invoice was lowered or canceled after it | `Trade.AdvanceTooLarge` when the invoice of the memo would take off more than is left | the same |
| Credit memo that lowered a price | later memos that credited every unit of the line | `Trade.CreditStands` when an amount would be left on the line | the same |
| Receipt | an invoice | the comparison follows | the goods are an advance again |
| Any voucher that reported goods or a service | a return, or a receipt below zero | `Trade.NothingToReturn` when more went back than came | the same |
| Return, or a receipt below zero | a credit memo | the comparison follows | what the memo credited is accrued again |
| Invoice | a further invoice that raised its price | the comparison follows | what the further invoice billed stays an advance |

- **"The comparison follows"** means that the engine of spec 0053 works out again what is accrued and what is an
  advance.
- **`Trade.CreditStands` with a figure** is shown at the quantity, or else the net, of the line that became too small.
- **A closed month** refuses nothing. Tellma proposes the first open day, and the user may choose another open day.
  Whoever may open the month is offered that too (spec 0049 §4.3).
- **For tax returns that were filed** a distribution registers `DeclaredTaxStop<T>` (spec 0055 §8) for each type with
  tax, also its own. A voucher that such a return counted is not final: it can be opened, changed and closed again. Only
  a change of its tax, and Cancel, are refused.

## 10. Rights, assistants, refusals, lists

What follows works alike on all six types, so it stands here once.

**Rights.** Each type has `Read`, `Save` and `Post`.

- **What the user may not read** stands in no picker. A refusal shows only how many there are, and their sum.
- **The `propose` actions** answer 404 for a card or supplier that the caller may not read, as for an unknown one. What
  an invoice owes, or a wallet holds, needs no further right (spec 0052 §11.1).
- **An answer that changes the voucher** needs `Save` beside `Post`. So whoever may only close accepts the wallet that
  `Trade.FreedMoney` proposes. Another wallet is refused with 403, which names `Save` (spec 0052 §7.3).

**Assistants** read, propose and save drafts; people close, open and cancel (spec 0041 §10). An assistant also attaches
the paper: it gets an address from `tellma_upload`, sends the file there, and names the file in the Save (spec 0037 Part
X).

**Example —** Farah gives an assistant five supplier invoices as PDF files. It saves five drafts, each with its PDF, and
answers with a link to each. Farah compares each draft with its paper and closes it.

The description of each type tells an assistant which paper it takes:

- **Purchase invoice:** "A supplier's invoice that is not paid yet, or bills something still to come. If it is not
  stated, ask whether it is paid, and from what."
- **Prepayment invoice:** "A supplier's bill for an advance that names no items. The final invoice takes it off."
- **Credit memo:** "A supplier's credit note for one paper that is in the books. Call propose first."
- **Receipt:** "What came apart from its invoice, also a month of a service, or days of a service that did not come. It
  has no tax and no payment."
- **Return to supplier:** "Goods that went back to the supplier. Quantities are above zero. The supplier's credit note
  is a credit memo."
- **Spot purchase:** "Papers paid already, whose goods came and whose services end by the month of the voucher. If it is
  not stated, ask from what each was paid."

Each text ends with: "Copy numbers, dates and amounts as the paper shows them. Leave empty what you are not sure of."

**`ReceivedOn`** has a description too, on both invoices and the credit memo: "The day the paper was in hand. The paper
does not show it: ask the user. The tax period depends on it."

**Codes.** What closing *asks* answers 409. Every other code here is a refusal, 422. All are found at closing, and a
Save lists them (spec 0041 §6.2).

- **`Trade.NotPaidInFull`** is asked or refused, as §8.4 says.
- **An amount among the arguments,** such as `worked`, `cost` or `total`, is money with its currency (spec 0037 §P.7).
- **`Gl.Cards.NamedOneNeeded`** says "Choose a named supplier." It stands at the supplier of both invoices, of the
  receipt and of the return (§3.1).
- **The codes of specs 0049, 0052 and 0053** hold too, and what they ask stands in the same window. The same is true of
  `Trade.FreedMoney` (spec 0055 §6.4).
- **The checks of spec 0055 §4.4 and §6.4** hold for the same kinds of voucher, but not `Trade.SupplyInTwoMonths`.
- **Two of them have another code here:** `Trade.PurchaseNotNamed` (§3.3) stands for `Trade.SaleNotNamed`, and
  `Trade.ReceiptDiffers` (§4.2) for `Trade.DeliveryDiffers`. Each shares the component of the other (spec 0055 §11).
- **The warning about a missing file** is `Document.NoPaper` (§1). It stands in the same window as the questions.

Three codes need more than a text, so each has a component for the window (spec 0037 §I.3). All others need only their
text:

```ts
// in the questions of tmTradeFeature(), spec 0052 §9.2
{ load: () => import('./paid-in-full'), codes: ['Trade.NotPaidInFull'] },   // §8.4
{ load: () => import('./tax-changed'), codes: ['Trade.TaxChanged'] },   // its table, see the texts below
{ load: () => import('./supplier-known'), codes: ['Trade.SupplierKnown'], refusal: true },   // "Use S0007", §8.3
```

The codes whose text does not stand in an earlier section say:

| Code | Text |
|---|---|
| `Trade.ReceivedInFuture` | Choose a day up to 2 January 2027. |
| `Trade.FigureDiffers` | The tax typed is AED 104.50. Worked out it is AED 104.00. |
| `Trade.SupplierNotRegistered` | Gulf Paper LLC is not registered for tax, and AED 25.00 of tax is claimed back on 5512. |
| `Trade.SupplierDiffers` | 5512 shows the tax number …. That of Gulf Paper LLC is …. Is it the right supplier? |
| `Trade.BelowEquipmentLimit` | One piece of Keyboard costs AED 150.00. Equipment starts at AED 200.00. Choose an item that is an expense. If several pieces were bought as one set, give them the same mark in the field "Set". |
| `Trade.ComesLater` | Part of this comes later. Enter the invoice once it has come. |
| `Trade.GoodsOnReturn` | Goods that go back are entered on a return to supplier. |
| `Trade.ServiceOnReturn` | Only goods can go back. Enter days of a service that did not come on a receipt. |
| `Trade.TaxChanged` | The tax of this invoice changes. Below it a table: before tax and tax, in the books and now, for each tax code. |
| `Trade.SourceMismatch` | Main AED is not a till. |
| `Trade.PaperMixed` | The lines of 5512 have two dates. |
| `Trade.NotPaidInFull` | Gulf Paper LLC 5512: the paper costs AED 525.00, and AED 325.00 is paid. |
| `Trade.NoSuchPaper` | No line has this paper. Choose another one, or remove this payment. |
| `Trade.CurrencyDiffers` on a spot purchase | Enter this paper in AED, the currency of the money. |
| `Trade.PaperOfAnotherMonth` | 5512 is dated 27 March 2026. Its cost counts in April. |
| `Trade.PaperSeenBefore` | A paper with the number 881 and the same tax number was entered on 16 April 2026. |

`Trade.NotPaidInFull` has one text for too little and too much. It names the paper as the cell Paper does (§8.6), so for
a taxi it says "No one in particular: the paper costs AED 60.00, and AED 75.00 is paid."

`Trade.SupplierNotRegistered` has two more texts:

- **While the tax state of the party is not known:** "It is not known yet whether Gulf Paper LLC is registered for tax."
- **For supplier "0",** where `taxState` is empty: "881 has AED 10.55 of tax, and no tax number of the supplier is
  typed."

**Lists.** A link to a new voucher may fill in the values of the last column (spec 0037 §P.2):

| List | Columns after number, state and date | A link may set (`createValues`) |
|---|---|---|
| Purchase invoices; prepayment invoices | supplier, invoice number, due date, total, currency | `SupplierId`, `PurchaseCardId` |
| Credit memos | supplier (that of the invoice), invoice, reason, total, currency | `CreditedCardId`, `Purpose` |
| Receipts; returns to suppliers | supplier, purchase, as "Paper for the print shop and 1 more" (§7.1), delivery note | `SupplierId`, `Lines` |
| Spot purchases | supplier (§8.2), remark, total, currency | – |

- **Filters** are supplier and purchase. On receipts and returns the purchase may be that of any line (§7.1). Spot
  purchases have only the supplier, which may be that of any line (§8.2).
- **A tile** has the supplier below and the total at the top end. A spot purchase shows the supplier of its first line.
  A receipt and a return have their date in place of the total.

**Buttons.** A closed voucher offers the vouchers that usually follow, filled in:

| Closed | Buttons |
|---|---|
| Purchase invoice | "Credit memo"; "Return goods"; with a line `StillToCome` also "Receive" |
| Prepayment invoice | "Credit memo"; "Final invoice" (§5) |
| Credit memo with `Returned` | "Return goods" |
| Return to supplier | "Credit memo", for each invoice that it still waits for (§7.2) |
| Receipt of one purchase that took something in | "Purchase invoice" |
| Any type of §8 | in the menu of a line whose paper has a named supplier: "Credit memo", "Return goods". They come with `tm-spot-lines` (`extraMenuItems`, spec 0037 §P.3) |

**The lines of the new voucher.** `defaults` sees the values of the link, and what it returns has the last word (spec
0037 §P.2):

- **For a credit memo** it returns the lines of the `propose` of §6. From a return they have the quantities that went
  back.
- **For "Receive"** the link gives one line that holds only the purchase. In its place `defaults` returns the lines
  still to come, as "Take over" loads them from `trade-terms/propose`.
- **For "Purchase invoice" and "Final invoice"** it loads the lines in the same way.
- **For lines that name an item** it returns none, so those of the link stay, as for "Return goods".

**"Return goods"** opens a return to the supplier (§7.2). It has one line for each line of this invoice, paper or memo
whose goods came and can still go back. The line has purchase, item, unit, currency and that quantity.

- **The rows** come from `trade-position/get` with the `documentId` of the voucher (spec 0053 §10.1): one for each line
  of goods, by `lineType` and `lineId`, in the order of the lines. On a spot purchase only the rows with the purchase
  card of the paper count.
- **The button fills `Lines` itself,** so they stay as they are.
- **While nothing can go back,** or without the part for returns (§2), the button does not show.
- **A service** is not among the lines. Its days that did not come are typed on a receipt (§7.1).
- **The return** says "What can still go back stands here. Lower the quantity to what went back."

**Example —** two invoices of one purchase bill 8 and 2 `PALLET`, and all 10 came. "Return goods" on the second invoice
fills in 2, not 10.

**Copy** (spec 0042 §4.5) leaves out what belongs to one paper: number, mark, reference, dates, printed supplier,
movement types, `Receipt`, the line whose price is raised, the prepayments taken off and wallet lines, and on a memo
`Wallet` and `CostOn`. These columns and lists have `[NotCopied]`. The `clone` of a spot purchase also takes out the
payments from a wallet.

**Print templates.** The platform registers none for the six types, because the papers are the supplier's. A
distribution may add one, such as a note that travels with returned goods. Its files are not kept (spec 0041 §8.3):

```csharp
contribution.Print<PurchaseReturn, AcmeReturnNote>("return-note", p => p.Languages("en", "ar"));
```

**Texts** of empty fields, empty lines and failures are those of spec 0055 §10.3, with "purchase" for "sale" and
"supplier" for "customer".

- **An empty due date** says "Empty: the invoice date."
- **Without lines** a prepayment invoice says "Add an amount for each tax code on the paper." A receipt says "Add an
  item, or take over what is to come.", and a return "Add an item, or take over what can go back."

**Widths** are those of spec 0042 §3.4 and §3.5. The credit memo and the tab Taken off have those of spec 0055 §10.3,
the memo without "delivery taken back". Below 768 px a line becomes two lines of text, which `narrow` names (spec 0042
§2.3), and the last row, "New line", opens the form of a new line:

| Row of | First line | Second line |
|---|---|---|
| Purchase invoice | text, else item; net | quantity × price, discount, whether it came |
| Prepayment invoice | tax code; net | tax |
| Receipt | text, else item; net | quantity × price, service dates, purchase |
| Return to supplier | item; quantity | purchase, text |
| Spot purchase, petty cash | text, else item; net | supplier, number, quantity |
| Payment of a spot purchase | source, from; amount | paper, reference |

On a line that is split, the second line of text also has the shares, because `narrow` names "For whom" there. What a
line still lacks before closing stands in its two lines of text too (spec 0042 §3.4).

## 11. What a distribution writes, voucher by voucher

Most changes are declarations. The two examples below show the larger ones: a column of its own, and a whole voucher.

- **On every voucher** a distribution may set prefix and first number (spec 0041 §2.3), and the needed and hidden
  fields (spec 0041 §7). It may add a question or a stop on the entries (spec 0049 §8), and a column, as below.
- **On invoice, receipt and spot purchase** `Lines(x => x.Lines).Shown(l => l.MovementTypeId)` shows the movement type,
  for a company whose users choose it themselves for equipment.

**A column of its own.** Acme wants a project number on each line of an invoice.

```csharp
public class AcmePurchaseInvoiceLine : PurchaseInvoiceLine
{
    [Tracked, FeedsNoEntry, MaxLength(20)] public string? DistroProjectNumber { get; set; }   // spec 0049 §5.2
}
tellma.UseEntity<PurchaseInvoiceLine, AcmePurchaseInvoiceLine>();   // spec 0037 Part K
```

The name of a member that a distribution adds to a class of the platform starts with `Distro` (spec 0038 §2.1).

```ts
// in the overrides of the feature
tmEntity('trade.PurchaseInvoice', { places: { lines: [{ path: 'DistroProjectNumber', after: 'Item' }] } })
```

- **What else it needs** is a label and a migration. To make the field needed for closing, `DocumentFields` names it by
  a cast to the class of Acme (spec 0041 §7).
- **The places** for a column (spec 0042 §7.3) are `lines`, `advances` and `payments`. With `repeat: true` a new line
  starts with the value of the line above (spec 0037 §P.3).
- **The number stays on the line.** Each entry names its line by Id (spec 0047 §3.2), and so leads to the number.
- **A column that an entry should have** goes there in an override of `FillCost`. It may fill in every detail that an
  entry has, and the GL account (§3.1).
  - **Example, the share of a shareholder** (§4.3) — the line gets `DistroOtherPartyId`, int → `gl.OtherParty`. The
    override says `entry.CardId = DistroOtherPartyId ?? entry.CardId`. The item of the line leads to "Due from related
    parties".
- **One more entry** is added by a posting extension (spec 0049 §8.2). The entry has a role of its own (spec 0053 §7.4).

**A petty cash voucher** has many small papers, paid from one till.

```csharp
[Table("PettyCashVouchers", Schema = "acme"), DocumentType("PCV", ExpectsPaper = true)]
[ApiResource(Description = "Small purchases paid in cash from one till.")]
public class PettyCashVoucher : SpotPurchaseEntity<PettyCashLine>
{
    [References(typeof(Till)), Tracked] public int? TillId { get; set; }
    public override IReadOnlyList<SpotPayment> GetPayments() => PaidFrom(SpotSource.Till, TillId);
}
[Table("PettyCashLines", Schema = "acme")]
public class PettyCashLine : SpotPurchaseLineEntity<PettyCashSplit> { [ParentKey] public int VoucherId { get; set; } }
[Table("PettyCashSplits", Schema = "acme")]
public class PettyCashSplit : SplitEntity { [ParentKey] public int LineId { get; set; } }

public class PettyCashFields : SpotPurchaseFields<PettyCashVoucher, PettyCashLine>
{
    protected override void Define() { base.Define(); Needed(x => x.TillId); }
}
contribution.SpotPurchase<PettyCashVoucher>().DocumentFields<PettyCashVoucher, PettyCashFields>();
```

- **It has all of §8** but the list of payments. With `ExpectsPaper`, closing warns about a missing paper here too (§1).
- **Its members need no prefix,** because the class is Acme's own.
- **Its page** is three fields and `<tm-spot-lines />` in `<tm-document-page>`.
- **Its list** is `tmSpotPurchase('acme.PettyCashVoucher', { columns: ['Till', 'Supplier', 'Total', 'Currency'] })`.

## 12. Performance, startup, telemetry

The figures hold for 10 million entries and 500,000 invoices, with warm caches.

| Operation | Round trips | 95th percentile |
|---|---|---|
| Save a draft of 20 lines, with entries | 3 | 150 ms |
| Close an invoice of 20 lines with wallet lines, first and again | 3 | 200 ms |
| Close a spot purchase of 20 papers and 40 rows | 3 | 300 ms |
| Each `propose` | 1 | 40 ms |

**Indexes.** These come beside those of spec 0041. Other references have none (spec 0037 Part B).

| Table | Index |
|---|---|
| Purchase invoice, prepayment invoice, receipt, return | (`SupplierId`, `DocumentDate`) |
| Purchase invoice, prepayment invoice | (`PurchaseCardId`); unique (`InvoiceCardId`) where filled |
| Credit memo | (`CreditedCardId`); the key of §6 |
| Receipt lines, return lines | (`PurchaseCardId`) where filled |
| Spot lines | (`InvoiceCardId`) and (`SupplierId`), each where filled |

- **Startup check `trade.purchases`** refuses a `SpotPurchaseEntity` without `SpotPurchase<…>()`, and a shape that
  lacks a slot of §8.5.
- **Telemetry:** the counter `tellma.trade.questions` by `code`, at closing.

## 13. Testing

The suites below run in the two layers of spec 0038 §8. The platform runs them in full on Acme, for the six types and
for `acme.PettyCashVoucher`. Unit tests and the integration tests of this section run in every pull request of the
platform.

**Unit**

- The figures of `PI-0044`; a typed figure one and two minor units off; a price changed after a typed net, in the next
  Save and in the same one.
- Each rule of §4.2, with two lines of one item.
- Two cases that ask nothing: 10 received and 6 invoiced, and a year invoiced after its first month was reported.
- Two receipts of 1,000.00 without a quantity, and then one line of 2,000.00: closing asks with `moreRecorded`. With the
  quantity 2 the cost is 2,000.00, and nothing stays accrued.
- The equipment limit: each row of §3.5; the same voucher closed again after a change to another line; a price that a
  credit memo lowers below the limit; a set on two lines and on one; without the declaration, nothing.
- A bank amount of 892.50 split by the types of its invoice, and the last cent of a split in three parts.
- `PaidFrom`: one payment for each paper, in full, from the one source.

**Integration**

- **Every example:** entries with all details, tax facts, moves, and balances of cards and wallets.
- **Corrections of an earlier paper:**
  - the invoice of §4.3, example 4, at 950.00 and at 1,050.00, and the late receipt of §7.1. Each correction is booked
    for the earlier paper, which keeps its version, and names a line of each paper;
  - only what is taken back is a negative amount, and it stays on its side;
  - goods dated after the invoice credit the advance;
  - no entry on `trade.payable` names a line;
  - the receipt that the invoice corrected gets a new `Text` on its line, with its month closed: closing it again posts
    nothing and asks nothing.
- **Every row of §9,** in an open and in a closed month, and in EUR.
- **Late papers.** An invoice, a credit memo and a spot purchase of March are entered in April, after the return of the
  first quarter was filed. With March open, the cost counts in March and the tax in the second quarter. With March
  closed, 1 April is proposed, and 7 April can be chosen.
- **Optional parts.** Without `trade.receipts-and-deliveries`, Save fills in `ReceivedNow`, a service that runs into a
  later month is refused with `Trade.ComesLater`, and the buttons "Receive" and "Return goods" do not show. A memo on an
  invoice is then `PriceReduced`, and one with `Returned` is refused with `Trade.WrongPurpose`. Without
  `trade.spot-purchases`, `acme.PettyCashVoucher` still works.
- **Entered once.** One paper on a spot purchase and again on an invoice is refused, and passes after Cancel. One credit
  note, closed by two users at once, is entered once.
- **Nothing later than tomorrow:** the document date, "Received on" and a supply date with `ReceivedNow` are accepted
  for tomorrow, and refused for the day after.
- **Contract and price:**
  - the two invoices of the contract of §4.4 open with 6,300.00 each, due on 15 January and 15 July; another amount is
    closed without a question;
  - both examples of §4.5, before and after some of the months came; a raised line of another purchase, and days outside
    the line, are refused.
- **A missing paper.** Each of the four types with `ExpectsPaper` warns without a file, whether a person or an assistant
  wrote it, and a yes closes it. The receipt and the return do not warn.
- **A private share:** the telephone bill of §4.3, and the same share in `DistroOtherPartyId`.
- **A GL account from `FillCost`.** An override names the GL account of a cost. The entry stands on it, and the purpose
  is not asked. One outside the sections of `trade.cost` is refused.
- **Invoices and receipts:**
  - an invoice that was wholly billed ahead has a total of 0.00 and no payable entry;
  - a receipt of 5 May has services of April and May;
  - a saved invoice gets another item on a line, which empties `Receipt` there, and then another purchase in the header,
    which changes no line;
  - a receipt after an invoice with `ReceivedNow` asks with `reportedByInvoice`. When the invoice was changed to
    `StillToCome` before, nothing is asked.
- **Tax facts of a prepayment.** The invoice of §3.4, saved on 12 June, has a second line with the same tax code and no
  supply date, and the tax rate rises on 1 June. The row taken off has the supply date 10 June and the old rate. When
  the invoice is saved on 28 May, the row has the supply date 28 May. A memo on the whole invoice gives the prepayment
  back with its own date, number and `ReceivedOn`.
- **Returns to a supplier:**
  - goods that were invoiced, and goods that were not; the return before the memo and after it; on a closed card;
  - more than came, a service, a quantity of 0 and below zero, and a purchase of another supplier are refused;
  - goods with two split rows leave both centers; equipment leaves its GL account at its cost;
  - a return is canceled after its memo, and the goods are accrued again;
  - new goods in place of returned ones leave nothing accrued and no advance;
  - "Still to be credited" names an invoice until its memo is closed.
- **Days that did not come.** Example 4 of §6, in both orders, in an open and in a closed March. The internet line of
  §7.1, with −0.2 `MONTH` and with −300.00: April falls to 1,200.00 both times. Days in two runs, on two lines. −2
  `WORKDAY` of a hired van. Goods below zero on a receipt are refused.
- **"Return goods":**
  - two invoices of 8 and 2 on one purchase, all received: on the later one the button fills in 2, and after that
    return it does not show there;
  - an invoice of 10 units and freight, of which 8 units came, fills in 8 and no freight;
  - an invoice of 100 lines fills in all of them;
  - a memo on 1 unit fills in 1 before the unit goes back, and has no button after it;
  - each paper of a spot purchase fills in its own lines.
- **Credit memos.** Of 5,000.00 billed ahead, 4,000.00 are taken off, so 1,000.00 plus 50.00 are left. Invoice 310 is
  tested with a paper that prints 10,290.00 (§6, example 2). A memo without a number is refused. On an invoice with a
  merged line "Lower price" is proposed. On any other it is "Goods or services returned", and after a return its
  quantity is filled in. What the user chooses stays. A memo credits an `acme.DemoItemInvoice` (spec 0053 §13). A closed
  memo shows number, item, text and tax code of each invoice line to a user who has only `Read`.
- **Supplier "0"** on an invoice, a prepayment invoice, a receipt and a return is refused with
  `Gl.Cards.NamedOneNeeded`. Their pickers do not offer it, and that of a spot purchase does. Employee "0" on a split
  row is refused with the same code.
- **Spot purchases:**
  - each source; bank rows with one reference and two movement types; a changed number, supplier and currency;
  - two taxi rides of different days in petty cash; two papers that claim one card; forty closed at once;
  - a new voucher, saved and closed in one step: each line of a named supplier has both its cards, and a taxi has none;
  - the papers of example 5 from a till, and from a bank with one reference; with the USD paper changed to AED, one
    entry;
  - a paper whose number changed on its line and not on its payment: closing answers `Trade.NoSuchPaper` and asks
    nothing;
  - the answer to `Trade.NotPaidInFull`: the rest from a bank and from the wallet; a paper of "0" that gets a supplier;
    a yes without a value, which pays 105.00 into the wallet and refuses a paper with too little; an amount changed
    after the question, which is asked again. The paper that gets a supplier has a purchase card and an invoice card in
    the same closing;
  - the tax number of a supplier on file under "0": in edit mode "Use S0007" changes the lines and the payments of the
    paper and sends nothing. In view mode and in a list there is no such button. For two members of a tax group there
    are two, and for two such papers one each;
  - a paper of "0" with a tax number, on two vouchers: the second one asks `Trade.PaperSeenBefore`. Closing a voucher
    again asks nothing, and neither does the paper on a new voucher after the first one was canceled;
  - three papers of suppliers that are not registered, on one voucher: one question with three rows.
- **Movement types:**
  - with none typed: a till, a bank account, equipment, an expense;
  - the money of a paper of equipment alone, of a mixed one, which makes two entries, and of each with a typed type,
    which makes one;
  - two such papers paid from one till make two entries on it.
- **Equipment on an invoice.** An invoice of equipment alone gives a payment voucher its type, whether the equipment
  came, is accrued or is still to come. With paper on the invoice too, a full and a half payment are split as in §4.3.
  Closed again without the paper, the invoice changes no earlier payment. A prepayment invoice whose contract has only
  equipment proposes that type.
- **Details.** Equipment for an employee, from a supplier and from "0", names no employee. Personal funds of an
  employee and of another party stand on two GL accounts, with due date and channel.
- **Drafts.** A petty cash draft without a currency gets that of the till. The copy of an invoice, and that of a spot
  purchase, has what §10 says. A proposed line of a memo without a quantity is gone after Save.
- **Lists:**
  - a spot purchase of two suppliers, found by the second one, and one in two currencies;
  - a receipt whose purchase was opened by closing it, and one of two purchases, found by the second one, also together
    with a filter on the date;
  - two suppliers also on `acme.PettyCashVoucher`, with Copy, and "Credit memo" in the menu of a line, by keyboard.
- **Each code,** with each of its texts, from the page and through MCP. "Use this purchase" and Save turn a line to
  `RecordedEarlier`. When the user names the purchase in the header instead, the line stays, and closing asks
  `Trade.ReceiptDiffers`.
- **Descriptions.** `tellma_describe` answers the text of §10 for each type, and that of `ReceivedOn`.
- **Limited users.** A user who may not read the other document sees a count, and 404 from each `propose`. For a tax
  number of a supplier that the user may not read, `Trade.SupplierKnown` has no code, name or button. One who has
  `Post` and not `Save` is refused with `Trade.NotPaidInFull`, and one with both is asked. To `Trade.FreedMoney` the
  first can say yes, and gets 403 for another wallet.
- **Bulk.** Two invoices of one purchase are closed in one call, after its receipt.

**Conformance.** Every type passes the suite of its kind:

| Suite | Types |
|---|---|
| `PostingDocumentConformanceTests<T>` | all six |
| `InvoiceDocumentConformanceTests<T>` | both invoices |
| `DeliveryDocumentConformanceTests<T>` | all but the prepayment invoice |
| `SpotPurchaseConformanceTests<T>`, which runs §8.3 to §8.5 | every type on the base class of §8.1 |

**Browser,** in both languages, at 390, 768, 992 and 1440 px, with axe:

- `tmDocumentPageMounts` and `tmDocumentPageSuite` (spec 0042 §14) for the six pages and `acme.PettyCashVoucher`;
- an invoice by keyboard;
- the name and the tax number on the paper, typed in the header of both invoices. In view mode they do not show while
  they are empty;
- from a closed invoice "Return goods", then "Credit memo" from the return;
- an invoice and a spot purchase typed at 390 px in the form of their lines;
- a payment of a spot purchase, reached by its address and by an error at its amount;
- the window of `Trade.NotPaidInFull`: too little; 105.00 too much with a wallet row of 200.00, 105.00 and 50.00, and
  without one; too much for "0".

**Nightly:** the figures of §12.

## 14. Definition of done

- §3 to §12 are built and pinned by §13 on Windows and Linux, with READMEs and texts in both languages.
- The reference distribution switches on the three optional parts of §2. It has the code of §11, a limit for equipment,
  and a chart row for `trade.personal-funds`.
- ARCHITECTURE.md is updated.

## Decisions record

| # | Decision | Reason |
|---|---|---|
| 1 | The figures of the paper stand, and a difference is asked | The debt and the tax claim are what the paper says |
| 2 | One statement on each line says whether it came | Often the invoice is the only paper |
| 3 | Goods that go back have a voucher of their own | It has no price, no tax and no split row, and its figures are what the user counts |
| 4 | A spot purchase goes through the payable | Corrections and credit memos work as for any invoice |
| 5 | The answer about a paper not paid in full names only the source or the supplier | The server works out the rows, so no other payment can change unseen |
| 6 | A credit memo takes nothing back by itself | It does not say which units went back, or which days did not come. So the cost falls on the right day |

## Review flags

1. **Two cards for each small paper** of a named supplier (§8.3). 50,000 papers a year make 100,000 rows, hidden from
   pickers. Without the cards the number of such a paper is not compared, and no credit memo can name it. Are they worth
   the rows?
