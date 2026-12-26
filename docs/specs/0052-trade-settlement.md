# Spec: Trade: Settlement

- **Author:** Ahmad Akra
- **Date:** 24 December 2026

**Status:** Proposed. Not implemented yet.

## Context

An invoice says what is owed. A payment says what money moved. *Settlement* joins the two: it says which money paid
which invoice. Without it a supplier is paid twice, an advance is forgotten, and a customer who has paid is chased.

This spec creates the module `Tellma.Module.Trade`. It holds:

- a card for each invoice, purchase and sale, which the ledger entries name (§3);
- the payment voucher and the receipt voucher (§4 to §6, §8);
- the *wallet*, where money waits that closes no invoice yet, such as a deposit (§3.5);
- the contracts by which every type of invoice takes money from a wallet, and releases money to one when it was paid
  more than it needs (§7);
- the pages and reports that show what is owed (§9, §10).

## Goals / Non-goals

**Goals**

- One line shape serves the twelve ways in which money meets an invoice or a wallet (§4).
- Nobody pays more than is owed, and no wallet falls below zero, however many users post at once (§7.5).
- When a paid invoice is lowered, canceled or credited, the money that it does not need goes to a wallet (§7).
- One round trip answers what is owed, held and overdue (§9, §10).

**Non-goals**

- Contracts, the closing of a trade card, and the vouchers that bring in an invoice (specs 0053 to 0055).
- Transfers between own bank accounts, fees on a payment, credit limits, write-offs, returned payments, bank matching.
- Setting off a customer's wallet against a supplier invoice, when customer and supplier are the same company. A manual
  journal does it.

## 1. Placement and vocabulary

| Piece | Location |
|---|---|
| Entities, contracts, base classes, `TradeModule`, `TradePurposes`, `TradeShapes` | `Tellma.Module.Trade.Abstractions`, in `src/module/trade/` |
| Services, posting rules, extensions, reports, `TradeFeature` | `Tellma.Module.Trade`, in the same folder |
| Pages, `tmTradeFeature()` | `@tellma/module-trade`; entries `.`, `/payments`, `/cards`, `/testing` |

- **Names.** The schema and `TradeModule.FeatureName` are `trade`.
- **References.** The module references `Tellma.Module.Gl.Abstractions`, never `Tellma.Module.Gl`.
- **Order.** `Trade` joins `taxonomy.json`. A distribution adds `TradeFeature` and `tmTradeFeature()` after those of the
  ledger.
- **C# blocks.** Names and shapes are normative. Documentation comments and cancellation tokens are left out.

**Terms of this spec**

| Term | Meaning |
|---|---|
| Counterparty | A supplier or a customer: a card of kind `gl.Supplier` or `gl.Customer`. |
| Side | `Purchase` for a supplier, `Sale` for a customer. |
| Invoice card | What is owed on one invoice. |
| Trade card | One purchase (purchase card) or one sale (sales card). |
| Wallet | Money paid that closes no invoice yet. It is a balance, not a record. |
| Card's wallet, own wallet | The wallet of one trade card; the wallet of the counterparty itself. |
| Release | To move money from an invoice to a wallet, because the invoice does not need it (§7.4). |
| Return | To bring released money back to the invoice, because its payment changed (§8). |
| Margin | How far a payment in another currency may be off and still count as payment in full (§5.1). |

**Terms of other specs**

- Card (spec 0044); GL account, purpose, movement type (spec 0046); entry (spec 0047).
- Shape, slot, role, functional currency, book value, day's rate, dealer's part (spec 0048 §1, §7.1).
- Posting rule, extension, part, standing entries (spec 0049 §1).
- *Moved*: a figure has changed since it was read, so the request is worked out again (spec 0037 §F.2).

**In the examples** Acme Trading keeps its books in AED, and a figure without a currency is AED. USD is pegged at
3.6725. Farah keeps the books, Gulf Paper LLC is a supplier, and Noor Stores is a customer. Dr is a debit and Cr a
credit. A figure in brackets is below zero, so Cr (210) lowers the credits by 210.

## 2. What a distribution writes

The two vouchers need no code. They work once the chart has rows for the five purposes of §6.1, which say on which GL
accounts invoices, wallets and money stand.

**Prefixes.** The vouchers are numbered with `PV` and `RV`. Another prefix is one call:
`.DocumentType<PaymentVoucher>(prefix: "PAY", firstNumber: 501)` (spec 0041 §2.3).

### 2.1 A line kind of its own on a payment

One bank transfer may pay two suppliers and a loan to an employee. It is one entry at the bank, so the loan has to stand
on the payment voucher too. Acme therefore adds a kind of line. `StaffLoanLine` is a `DocumentLineEntity` with
`VoucherId`, `EmployeeId` and `Amount`.

```csharp
public class AcmePaymentVoucher : PaymentVoucher
{
    [NotMapped] public List<StaffLoanLine>? StaffLoans { get; set; }
}
public sealed class StaffLoans : SettlementLines<AcmePaymentVoucher, StaffLoanLine>
{
    public override string Role => "acme-staff-loan";   // its slot stands opposite the money
    public override PostTo Target => PostTo.Purposes(AcmePurposes.StaffLoan);
    public override List<StaffLoanLine>? LinesOf(AcmePaymentVoucher voucher) => voucher.StaffLoans;
    public override SettledLine ToSettled(StaffLoanLine line, int moneyCurrencyId) =>
        new(Role, moneyCurrencyId, line.Amount!.Value, line.Amount.Value)
        { LineNumber = line.LineNumber, Set = e => e.EmployeeId = line.EmployeeId };
}

tellma.UseEntity<PaymentVoucher, AcmePaymentVoucher>();
contribution.SettlementLines<AcmePaymentVoucher, StaffLoanLine, StaffLoans>();   // with its slot, spec 0048 §4.4
```

A loan is in the currency of the money. So `ToSettled` gives the amount twice: as what is settled, and as its share of
the money.

The tab of these lines goes into the place `tabs` (spec 0042 §7.3). It shows the same totals as the other tabs (§9.1):

```ts
// staff-loan-tab.ts
@Component({ selector: 'acme-staff-loan-tab', imports: [TmDocumentKit], template: `
  <tm-document-lines collection="StaffLoans" [columns]="['Employee', 'Amount']" [totals]="totals" />` })
export default class StaffLoanTab {
  readonly totals = injectTmSettlementTotals();   // of '@tellma/module-trade/payments'
}

// in the overrides of the feature
tmDocument('trade.PaymentVoucher', { places: { tabs: () => import('./staff-loan-tab') } })
```

The new kind of line also needs a `DocumentFields` class, texts and a migration.

- **Such a line counts** in the checks of §4.3 on amount, money, shares and number of lines.
- **It may stand alone:** a voucher may have no other lines.
- **It needs no** `From`, `To` or counterparty. It moves the money that `ToSettled` states.
- **Its columns for money** are named `Amount`, `CurrencyId` and `MoneyAmount`, as in §4.1, because the page works out
  the shares by these names. The last two are optional. A line without a currency is in that of the money.

### 2.2 An invoice type of its own

A type of document that posts can be an invoice, when each of its documents opens one invoice card. Once it is
registered as one, the two vouchers pay it, and it takes money from wallets (§7). Acme's `DemoInvoice` serves both
sides, purchase and sale:

```csharp
[Table("DemoInvoices", Schema = "acme"), DocumentType("DIN")]   // and [ApiResource(Description = "…")] as usual
public class DemoInvoice : PostingDocumentEntity, IInvoiceDocument<DemoInvoiceWalletLine>
{
    [MaxLength(8)] public TradeSide Side { get; set; }
    [References(typeof(InvoiceCard)), ServerOwned] public int? InvoiceCardId { get; set; }
    // and the other columns of §7.1, Net, Tax, TaxCodeId and CenterId, all nullable
    [NotMapped] public List<DemoInvoiceWalletLine>? WalletLines { get; set; }
    [NotMapped] public decimal Total => (Net ?? 0) + (Tax ?? 0);
}
public class DemoInvoiceWalletLine : WalletLineEntity { [ParentKey] public int InvoiceId { get; set; } }

contribution.InvoiceDocument<DemoInvoice, DemoInvoicePosting>();   // a third argument names its own service
```

- **The rule** derives from `InvoicePostingRule<DemoInvoice>`:
  - It calls `Owe(t, doc, context)` for Dr Trade receivables or Cr Trade payables, naming the invoice card.
  - It adds the tax and the revenue or cost as in spec 0049 §2.
  - An override of `Load` calls the base.
- **Its two shapes,** one for each side, have `.Exchanges(ExchangeUse.ValueOnly)`.
- **Its page** declares `clone: (copy) => ({ ...copy, walletLines: [] })` (§7.3).

| When this is not enough | What the distribution writes |
|---|---|
| Another proposal | a class derived from `Settlement`, as `ISettlement` |
| Other entries | a rule derived from `PaymentPosting` or `ReceiptPosting`, with a later `InForceFrom` |
| A movement type for money, filled in | `IMoneyMovementTypes`, registered as a singleton (§4.1) |

## 3. Cards and wallets

What is owed and what is held are balances in the ledger, not columns of a table. So that each balance can be found, the
entries name cards: the counterparty, an invoice card, a trade card.

The diagram shows how they relate, for a sale to Noor Stores:

```mermaid
flowchart TD
    C["Customer<br/>Noor Stores"] -->|"has"| T["Sales card<br/>SAL-0042"]
    C -->|"may hold money in"| OW["Own wallet"]
    T -->|"may hold money in"| CW["Card's wallet"]
    T -->|"has"| I["Invoice card<br/>INV-0023"]
    CW -->|"pays"| I
    OW -->|"pays"| I
```

### 3.1 `trade.InvoiceCard` → `trade.InvoiceCards`

An invoice card stands for one invoice. It keeps the number and the dates, but no amount: what it owes is read from the
ledger (§6.1). It is a `CardEntity` with Query, Details and Enlist. Only the voucher of the invoice writes it (§7.2).

```csharp
[CardKind(Detail = EntryDetail.InvoiceCard, Owner = nameof(CounterpartyId))]
[Listed(As = nameof(Card.Name1), Expression = "Code")]
[RelatedSelect("Id,Code,Number,CurrencyId,InvoiceDate,DueDate,IsCanceled")]
[UniqueIndex(nameof(CounterpartyId), nameof(NumberKey), nameof(PartMark),
    Where = "Side = 'Purchase' and IsCanceled = false", Code = "Trade.InvoiceNumberTaken", ErrorOn = nameof(Number))]
```

| Column | Type | Null | Rules |
|---|---|---|---|
| `Code` | nvarchar(80) | no | `[ServerOwned]`. Number and mark, `123-A`. May repeat (spec 0044 §6). |
| `Side` | varchar(8) | no | `[WriteOnce]`. `Purchase`, `Sale` |
| `CounterpartyId`, `TradeCardId` | int → `gl.Card` | no | `[WriteOnce]` |
| `CurrencyId` | int → `gl.Currency` | no | `[WriteOnce, Listed]` |
| `Number`, `NumberKey` | nvarchar(50) | no | `Number` is as printed; on a sale, it is the number of its document. `NumberKey` is derived from it (§3.2). |
| `PartMark` | nvarchar(10) | yes | Tells two cards of one paper apart. |
| `InvoiceDate`; `DueDate` | date | no; yes | An empty `DueDate` means due on the invoice date. |
| `IsPrepayment`, `IsCanceled` | bit | no | The first is `[WriteOnce]`, the second `[ServerOwned]`. |
| `DocumentId` | int → `core.Document` | no | `[WriteOnce]`. The voucher that opened it. |
| `MovementTypeId` | int → `gl.MovementType` | yes | `[ServerOwned]`, no index. The movement type of its payment (§7.2). |

Indexes: (`CounterpartyId`, `DueDate`), (`TradeCardId`), (`DocumentId`), (`CurrencyId`), and for the list of §9.3
(`IsCanceled`, `Side`, `InvoiceDate`).

### 3.2 Comparing supplier numbers

A paper that is entered twice is paid twice. So the numbers of one supplier are compared, and two ways to type the same
number count as one. `InvoiceNumberKey.Of(number)` makes the key that is compared:

1. It keeps the letters and digits of any script.
2. It drops the zeros at the left of each run of digits.
3. It turns letters into capitals.

| Number | Key | Why |
|---|---|---|
| `0123` | `123` | the zero stands at the left of the run |
| `CN-2026-0078` | `CN20260078` | the signs are dropped first, so the zeros of 0078 stand inside a run |

- **Two cards of one supplier with one key** need different marks, else `Trade.InvoiceNumberTaken`.
- **A canceled card** blocks nothing.
- **Sales** are not compared.

### 3.3 `trade.PurchaseCard` and `trade.SalesCard`

A trade card holds one purchase or one sale together: its invoices, its payments and its wallet. Spec 0053 §3 says when
cards are opened and closed.

Both are `CardEntity`, `IActivatable` and `ICommentable`, with
`[CardKind(Detail = EntryDetail.PurchaseCard, Owner = nameof(SupplierId))]` and the same for sales.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Code` | nvarchar(30) | no | `[NaturalKey, Tracked]`. `next-code` proposes it (spec 0044 §7.3). |
| `Name` | nvarchar(255) ×3 | first: no | `[Multilingual, Tracked, Listed]` |
| `SupplierId`; `CustomerId` | int → `gl.Supplier`; `gl.Customer` | no | `[WriteOnce]` |
| `CurrencyId` | int → `gl.Currency` | yes | `[Tracked, Listed]` (§3.4) |
| `IsActive` | bit | no | When off, the card is hidden from lists and pickers. It bars nothing. |
| `IsClosed` | bit | no | `[ServerOwned]`, set by spec 0053 §3, which lists the vouchers that a closed card refuses. Payments go on. |
| `ExpectsMore` | bit | no | `[ServerOwned]`. On while something is left on the card, such as wallet money (spec 0053 §3). Postings write it (§7.5). |
| `IsSpot` | bit | no | `[ServerOwned]`, purchase card only. Opened by a purchase paid on the spot. Not in pickers. |

**Index** for the open cards of a counterparty:
`[TableIndex(nameof(SupplierId), nameof(IsClosed), Where = "ExpectsMore = true")]`, on a sales card with `CustomerId`.

### 3.4 The currency of a trade card

A trade card may be tied to one currency, so that nothing in another currency gets onto it by mistake.

- **A card with a currency** takes only invoices and wallet money in it, whatever the currency of the bank account that
  pays. A card without one takes any.
- **It may change** while the new currency fits every invoice card that is not canceled, every posted contract of the
  card (spec 0053 §4.2), and every wallet balance that is not zero. Else the save is refused with
  `Trade.CardCurrencyInUse`.
- **The save of a new currency** takes the lock `gl.posting`, and compares again under it.
- **Every posting that names a trade card** compares the card's `CurrencyId` under this lock with what it read. A
  voucher that a closed card refuses (spec 0053 §3) compares `IsClosed` too. A difference counts as *moved* (spec 0037
  §F.2).

**Example —** `SAL-0042` has no currency, and one invoice in AED. It may be tied to AED. EUR is refused: "This card
already has invoices, contracts or money in AED."

### 3.5 The four wallets

A deposit, an advance or an overpayment waits in a wallet until an invoice takes it. There are four kinds:

| Wallet of | Purpose | The entry names |
|---|---|---|
| a purchase | `trade.supplier-wallet` | the supplier and the purchase card |
| a supplier | `trade.supplier-wallet` | the supplier |
| a sale | `trade.customer-wallet` | the customer and the sales card |
| a customer | `trade.customer-wallet` | the customer |

- **What it pays.** A card's wallet pays only invoices of that card. An own wallet pays any invoice of that
  counterparty.
- **Its currency.** Each wallet has one balance per currency, and pays only in it.
- **Where it stands.** The company may give a purpose another GL account, and older money stays on the old one. So a
  wallet is read on every GL account that rows of the purpose name or ever named (`NamedAsync`, spec 0046 §7.5). They
  are used in the order of their codes.

## 4. The two vouchers

Both vouchers have the same form. The header says which money moved. Each line says where money comes from and where it
goes. A line may also move money from a wallet to an invoice or to another wallet, while nothing moves at the bank.

### 4.1 Columns

`trade.PaymentVoucher` and `trade.ReceiptVoucher` derive from `SettlementVoucherEntity : PostingDocumentEntity`.
All columns below are `[Tracked]`, but for `Text` and `IsProposed`.

| Header | Type | Null | Rules |
|---|---|---|---|
| `CounterpartyId` | int → `gl.Card` | yes | The supplier or customer. New lines take it. |
| `MoneyCardId` | int → `gl.Card` | yes | The bank account or till. Empty when no money moves. |
| `MoneyAmount` | decimal(19,4) | yes | What it paid or received, in the currency of its card. |
| `DealerId` | int → `gl.Card` | yes | Who changed the currency. Empty = the bank (spec 0048 §7.5). |
| `Reference` | nvarchar(100) | yes | The cheque or transfer number. A copy starts empty. |
| `MovementTypeId` | int → `gl.MovementType` | yes | The type of the money entry, where its GL account asks for one. It stands last on the page. |

`trade.PaymentVoucherLine` and `trade.ReceiptVoucherLine` derive from `SettlementLineEntity : DocumentLineEntity`.
They stand in `Lines` of their voucher, with its `VoucherId` and an index on `InvoiceCardId` where it is filled.

| Line | Type | Null | Rules |
|---|---|---|---|
| `From` | varchar(12) | yes | `SettlementEnd`: `Money`, `CardWallet`, `OwnWallet` |
| `To` | varchar(12) | yes | The same, or `Invoice`. |
| `CounterpartyId` | int → `gl.Card` | yes | One voucher may have several. |
| `FromTradeCardId`, `ToTradeCardId` | int → `gl.Card` | yes | Beside a `CardWallet`: whose wallet. |
| `InvoiceCardId` | int → `trade.InvoiceCard` | yes | Beside `Invoice`. |
| `CurrencyId` | int → `gl.Currency` | yes | Of the invoice or the wallet. |
| `Amount` | decimal(19,4) | yes | What is settled, filled or moved, in that currency. |
| `MoneyAmount` | decimal(19,4) | yes | Its share of the money, when the two currencies differ. |
| `Text`; `IsProposed` | nvarchar(255); bit | yes; no | `IsProposed`: Tellma filled the line, and nobody changed it since. |

**Needed to post:**

- at least one line;
- on each line `From`, `To`, `CounterpartyId`, `CurrencyId` and `Amount`;
- when a line moves money, `MoneyCardId` and `MoneyAmount` of the header;
- the `MoneyAmount` of the line itself, when the two currencies differ. Save may fill it in (§6.2).

**The movement type** says what the money was for, such as "Payments to suppliers" (spec 0046 §3.2). The user may pick
it. It fills itself in when a distribution registers `IMoneyMovementTypes`:

- **`string? Of(string shape, string role)`** answers a code, or null, for an entry whose GL account asks for a type,
  when the user gave none. A code that nobody could pick counts as null.
- **`string? OfPurchase(string costType) => null`** is for the money of a purchase (spec 0054 §8.5).
- **`IReadOnlyList<string> OthersOf(string shape, string role) => []`** answers other codes that fit such an entry just
  as well. Tellma never fills them in, and Post does not warn of them (§4.3).

**On a voucher** a line has the type that its invoice card keeps (§7.2). Without one, it has the type that `Of` answers
for the role of what the money settles, such as `trade-settled`. At each Save the field in the header follows the lines:

| Lines that move money | The field |
|---|---|
| all have one type | takes that type |
| their types differ | stays as it is |
| there are none | is emptied |

- **What the user picked stays.** The field takes a type, or is emptied, only while it is empty or holds a value that
  Tellma gave. To tell, Tellma works out the type of the stored voucher: a field with this type counts as Tellma's. So
  when Farah changes the supplier to a customer, a value of Tellma's follows, and a picked one stays.
- **A copy** starts empty.

### 4.2 The twelve kinds

The two ends of a line give twelve kinds. P stands on the payment voucher, R on the receipt voucher. The kind is not
stored: it follows from `From`, `To` and the side.

| Kind | From → To | Debit | Credit |
|---|---|---|---|
| P1 | money → purchase invoice | Trade payables | Money |
| P2 | money → wallet of a purchase | Supplier wallets | Money |
| P3 | money → supplier's own wallet | Supplier wallets | Money |
| P4 | wallet → purchase invoice | Trade payables | Supplier wallets |
| P5 | wallet → other wallet of the supplier | Supplier wallets | Supplier wallets |
| P6 | customer's wallet → money | Customer wallets | Money |
| R1 | money → sales invoice | Money | Trade receivables |
| R2 | money → wallet of a sale | Money | Customer wallets |
| R3 | money → customer's own wallet | Money | Customer wallets |
| R4 | wallet → sales invoice | Customer wallets | Trade receivables |
| R5 | wallet → other wallet of the customer | Customer wallets | Customer wallets |
| R6 | supplier's wallet → money | Money | Supplier wallets |

R6 and P6 are the way back, from a wallet to money. The diagram shows P1 to P5, the kinds of a purchase. R1 to R5 mirror
them for a sale:

```mermaid
flowchart LR
    M["Money"] -->|"P1"| I["Purchase<br/>invoice"]
    M -->|"P2"| C["Wallet of<br/>a purchase"]
    M -->|"P3"| O["Supplier's<br/>own wallet"]
    C -->|"P4"| I
    C <-->|"P5"| O
    O -->|"P4"| I
```

**One rule gives the sides.** A purchase debits `To` and credits `From`. A sale debits `From` and credits `To`.

**The tab follows `To`** (`rows`, spec 0042 §6.7):

| Tab | Lines whose `To` is | A new line there |
|---|---|---|
| Invoices | `Invoice`, or empty | `Money` → `Invoice` |
| Wallets | `CardWallet`, `OwnWallet` | `Money` → `CardWallet` |
| Paid back | `Money` | `OwnWallet` → `Money` |

**"Create…"** in the picker of trade cards opens the window "New purchase" or "New sale", for users with `Save` on the
card. It asks for the name in each language and for the currency, which stays empty for a card that takes any. The
counterparty is that of the line and is locked. Save takes the next code and puts the card on the line.

### 4.3 Checks

These checks refuse a Post. A Save goes through, and lists what they find (spec 0041 §6.2). In the arguments, an
`amount` always comes with its `currency`.

| What must hold | Else | Arguments | The user reads |
|---|---|---|---|
| The kind belongs to this voucher, the two ends differ, and each has its card | `Trade.KindNotAllowed` | `from`, `to` | Choose where the money comes from and where it goes. |
| `Amount` is above zero | `Trade.AmountNotPositive` | | It must be above zero. |
| All lines to one invoice together are at most what it owes | `Trade.OverPayment` | `invoice`, `open`, `amount` | 123-A owes 9,000.00, and the lines settle 10,000.00. |
| All lines that leave one wallet are at most what it holds, on the posting date and every later day | `Trade.WalletTooLow` | `held`, `amount`, `date` | On 12 Mar 2026 this wallet holds 1,000.00, and the lines take 1,575.00. |
| No wallet is both filled and emptied | `Trade.WalletBothWays` | `wallet`, `direct`, `rest` | Pay 300.00 directly to the invoice and 700.00 to the wallet. |
| Invoice and trade cards belong to the counterparty of the line; a card's wallet pays only that card's invoices | `Trade.WrongCard` | `card` | 123-A belongs to another supplier, customer, purchase or sale. |
| Wallet money keeps its currency, and a trade card with a currency takes only that one | `Trade.WalletCurrency` | `currency`, `expected` | Only EUR can be used here. |
| Without a line that moves money, the header names none | `Trade.NoMoneyMoves` | | No line moves money, so leave this empty. |
| The shares of the money add up to `MoneyAmount` | `Trade.MoneyDiffers` | `amount`, `shares` | The lines take 500.00, and the amount is 4,000.00. |
| An invoice that is paid stands in the books on the posting date | `Trade.PaidBeforeInvoice` | `invoice`, `from` | 123-A counts from 10 Mar 2026, and the money moved on 1 Mar 2026. |
| The invoice card is not canceled | `Trade.InvoiceCanceled` | `invoice` | 123-A is canceled. |
| There are at most `MaxLines` lines (§12.2) | `Trade.TooManyLines` | `limit` | A voucher takes at most 500 lines. |

- **The share of a line** is `Amount` when its currency is that of the money, else its `MoneyAmount`.
- **An older payment is not judged again.** `PaidBeforeInvoice` and `InvoiceCanceled` judge only a line that is new, or
  whose invoice, amount or posting date has changed since the last Post. So the payment of a canceled invoice can get a
  file or another bank.
- **An invoice that gets a later date than its payment** is only a warning, `Trade.InvoiceAfterPayment` (§11.2). The
  payment stands already, often matched with the bank, so correcting a date on the invoice must not depend on it.
- **Not barred:** an inactive counterparty, a closed trade card, a bank account or till below zero.
- **Drafts reserve nothing.** The page shows "4,000.00 also in PV-0021 (draft)". The first Post wins.

**Example, `Trade.WalletBothWays` —** one line puts 1,000.00 into a wallet, and another takes 300.00 from it for an
invoice. The text names the direct way to the same result.

**Two refusals offer a way out.** Each has a window that changes the lines and answers with the whole list (spec 0037
§I.3). So both posting rules have `Answers => ["Lines"]`.

| Window of | Title | It adds to the text | Post then |
|---|---|---|---|
| `Trade.OverPayment` | "123-A owes less than that" | "The rest goes into the wallet of PUR-0046." and a small table of both amounts | lowers the line and adds a P2 |
| `Trade.PaidBeforeInvoice` | "Paid before the invoice" | "The money goes into the wallet of PUR-0046, and a later voucher settles the invoice with it." | makes the line a P2 |

- **They start from the lines as they were sent.** After "Save and post" these are the lines on the page, with what the
  user has typed and not saved. From the list they are the stored ones. The answer changes only what the table says.
- **When a voucher has both refusals,** the window of `Trade.OverPayment` comes first. The other one leaves this voucher
  out while that answer stands, and shows it when the changed lines are refused in turn.
- **They open** only on the two vouchers and, because they change the lines, only for users who may save (`needsSave`).
  Everybody else reads the refusal without a window. So does everybody on another document, such as a journal that
  settles more than is owed (§7.5).

**After a Post from the window of `Trade.PaidBeforeInvoice`** the page says "123-A counts from 10 Mar 2026. Its money
waits in the wallet of PUR-0046.", with the button "Settle the invoice" (`next`, spec 0037 §I.3). It opens a voucher of
the day from which the invoice counts, 10 March, with the line P4 filled in.

**A warning on the movement type.** `Trade.MovementTypesDiffer` comes when a line that moves money has another type
(§4.1) than the voucher: "The whole 1,500.00 AED counts as Payments to suppliers, but line 2 is Purchase of equipment."

- **It does not come** for a line whose further types (`OthersOf`) hold the type of the voucher.
- **Example —** for a staff loan (§2.1), `Of` may answer Loans made and `OthersOf` Payments to employees. The user may
  pick either.

## 5. Proposals

Nobody should have to search for the invoices that an amount pays. Tellma proposes them for a voucher (§5.1), and
proposes wallet money for an invoice (§5.2). The user may change every proposal.

### 5.1 Invoices for an amount

The button **Propose** fills in the lines of a voucher. It replaces proposed lines and stores nothing. Lines that the
user typed or changed stay and count first.

**The steps**

1. **Source.** The amount is money, or comes from a card's wallet or an own wallet. A wallet gives what it holds, and
   keeps what no invoice needs.
2. **Candidates** are the invoices owed by or to the counterparty, or only those of the trade card given. They must
   stand in the books on the day of the voucher. For others the page says "1 later invoice is left out."
3. **One currency.** The proposal takes the currency of the money when an invoice is owed in it, else the only one
   owed. When several others are owed, the page asks for one.
4. **Order.** The earliest due date comes first, an empty one counting as the invoice date. Then the invoice date
   decides, then the number.
5. **Each invoice takes what it owes** until the money is used up. The last one may get only a part.
6. **The rest** goes to one wallet: that of the trade card given, else the counterparty's own. It is in the currency of
   the money. For a trade card with another currency it is converted at the day's rate: AED 367.25 fills a wallet in USD
   with 100.00.
7. **While another currency is owed,** the rest is not proposed. The page asks: "10,000.00 USD is also owed. What is the
   rest of 36,725.00 AED for?" The buttons are:
   - "Pay invoices in USD", on a receipt "Settle invoices in USD", one for each such currency;
   - "Put it in the wallet".

**Example —** Gulf Paper LLC is paid 6,000.00 on 22 March:

| Invoice | Due | Owed | Takes |
|---|---|---:|---:|
| 215 | none, so its invoice date counts: 15 March | 800.00 | 800.00 |
| 207 | 20 March | 5,000.00 | 5,000.00 |
| 201 | 31 March | 10,000.00 | 200.00 |

When the user picks a later invoice first, the page says "Invoice 215 is still owed."

**Invoices in another currency than the money.** A bank or a money changer seldom pays exactly at the day's rate. So a
small difference is taken as the dealer's part (spec 0048 §7.1), and the invoice counts as paid in full. Three more
steps say how:

8. **The money left is compared with the value** of the next invoice at the day's rate. The invoice is taken whole when
   the money covers this value, or falls short of it within the *margin*. Both limits of the margin must hold:
   `DealerMargin` of the value, and `DealerMarginAmount` in the functional currency (§12.2).
9. **A rest within the margin** of the value of all invoices taken is the dealer's too. Either difference is spread over
   the shares by value. A larger rest goes whole to the next invoice, or to the wallet (step 6), never to a gain or a
   loss.
10. **The page gives the reason** (`Value`, `Margin`):
    - "123-A is paid in full. The difference of 22.50 from its value at the rate of the day, 3,672.50, is the part of
      the bank."
    - "123-A is paid in part: 36,000.00 is 725.00 less than its value of 36,725.00 at the rate of the day. Up to 100.00
      less counts as paid in full."

**A shortfall is measured on the next invoice alone,** so that a small invoice never counts as paid when hardly any
money is left for it. **A rest is measured on all invoices taken,** because the dealer changed the whole amount at one
rate.

The diagram puts steps 8 and 9 together:

```mermaid
flowchart TD
    A{{"Does the money left<br/>cover the next invoice?"}} -->|"no"| B{{"Is it short within<br/>the margin?"}}
    A -->|"yes, in full"| R{{"Is the rest within<br/>the margin?"}}
    B -->|"no, in part"| U["All the money<br/>is used"]
    B -->|"yes, in full"| D["The difference is<br/>the dealer's part"]
    R -->|"yes"| D
    R -->|"no"| N{{"Is another<br/>invoice owed?"}}
    N -->|"no"| W["The rest goes<br/>to the wallet"]
    N -->|"yes"| A
```

With a margin of 2% and 100.00:

| The money, in AED | For an invoice of | Difference | Proposed |
|---:|---|---|---|
| 3,650.00 | USD 1,000, worth 3,672.50 | 22.50 short: within both limits | in full |
| 36,000.00 | USD 10,000, worth 36,725.00 | 725.00 short: 1.97%, but above 100.00 | a part, USD 9,802.59 |
| 3,900.00 | USD 1,000, worth 3,672.50 | 227.50 over: above both | in full, and 227.50 for the wallet |
| 18,262.50 | five of USD 1,000, each worth 3,672.50 | the fifth is 100.00 short: 2.72% of its value | four in full, and USD 972.77 of the fifth |
| 18,462.50 | the same five, worth 18,362.50 together | 100.00 over: 0.54%, within both limits | all five in full |

### 5.2 Wallet money for an invoice

A new invoice should first use the money that waits for it. `ProposeWallet` proposes what the invoice owes, in its
currency, from two wallets in this order:

1. **The wallet of its trade card,** also when an older invoice of the card is owed. The tab Wallet (§9.2) then names
   the older one.
2. **The own wallet,** when the counterparty has `UsesWalletAutomatically` (spec 0044 §8.1).

It works in memory, document by document (spec 0049 §4.2, step 3). So two invoices posted together never take the same
money.

**Example —** a new invoice of `SAL-0042` owes 420.00. The wallet of the sale holds 300.00, and the own wallet of Noor
Stores 500.00. Tellma proposes 300.00 from the first and, when Noor Stores has `UsesWalletAutomatically`, 120.00 from
the second.

## 6. Posting

### 6.1 Purposes and shapes

**Purposes.** A row of each of the five may have the conditions card and currency (spec 0046 §7.2).

| Purpose | Section | The GL account asks for |
|---|---|---|
| `trade.payable` | Liability | `Card` of kind `gl.Supplier`, `InvoiceCard` |
| `trade.receivable` | Asset | `Card` of kind `gl.Customer`, `InvoiceCard` |
| `trade.supplier-wallet` | Asset | `Card` of kind `gl.Supplier`; `PurchaseCard`, optional, splits the balance |
| `trade.customer-wallet` | Liability | `Card` of kind `gl.Customer`; `SalesCard`, optional, splits the balance |
| `trade.money` | Asset, Liability | `Card` of kind `gl.BankAccount` or `gl.Till` |

**Shapes.** The first two are those of the vouchers. The last two move money between an invoice and a wallet where no
voucher line does it: for the wallet lines of an invoice (§7.3), for any other release, as under a credit memo (§7.4),
and for money that returns (§8). The brackets name the purpose where the role does not: (payable) is `trade.payable`.

| Shape | Debit | Credit |
|---|---|---|
| `trade.payment` | `trade-settled` (payable), `trade-customer-wallet` | `money`, optional |
| | `trade-supplier-wallet`, either side | |
| `trade.receipt` | `money`, optional | `trade-settled` (receivable), `trade-supplier-wallet` |
| | `trade-customer-wallet`, either side | |
| `trade.supplier-wallet` | `trade-settled`, `trade-released`, `trade-returned` (payable) | `trade-supplier-wallet`, either side |
| `trade.customer-wallet` | `trade-customer-wallet`, either side | `trade-settled`, `trade-released`, `trade-returned` (receivable) |

All four have `.Exchanges()`. `trade-released` has `MayBeNegative` and is always negative (§7.3). In the last two every
slot may stay empty, because such a transaction may also only clear a value (§7.4).

**What an invoice card owes** is its balance on the GL accounts of `trade.payable` or `trade.receivable`, whoever posted
there. It is billed − credited − settled, and the role of an entry says to which part the entry belongs:

| Part | Roles |
|---|---|
| **billed** | `payable`, `receivable` |
| **credited** | `trade-credited` (specs 0054, 0055) |
| **settled** | `trade-settled`, `trade-released`, `trade-returned` |

**An entry in any other role,** such as that of a journal or of loaded data, counts as billed when it stands on the side
of the bill: debit on a sale, credit on a purchase. Else it counts as settled. So a loaded invoice can be paid, and one
that a journal cleared cannot be paid again.

### 6.2 The rule

`PaymentPosting` and `ReceiptPosting` work alike:

- **Reading.** `Load` calls `ISettlement.Ask` (§7.1). All balances are `Relied`, so a change by somebody else is
  noticed (spec 0047 §6.4). A wallet is asked with `DaysFrom` the posting date, so that every later day is known (spec
  0047 §11).
- **Money.** All lines that move money make one call of `Settle` (spec 0048 §10), with one entry for the whole
  `MoneyAmount`. Each wallet that money leaves has a call of its own.
- **What is settled** passes its balance as one `BalanceRow`: the rule adds up the rows of the roles (spec 0048 §6.4).
  So a part payment takes its share of the book value, and the last one the rest (spec 0048 §7.3).
- **A wallet that is filled** takes the day's rate, or the value of the wallet it comes from.
- **Each voucher** makes one transaction, the part `main`. `Reference`, `Text` and `IsProposed` are `Ignored` (spec 0049
  §5.2), so a change of them alone makes no entries.
- **Exchange.** The user types what the bank moved and what it settles, never a rate. Tellma adds the exchange lines at
  Save (spec 0048 §7).

**An empty share** (`MoneyAmount` of a line, §4.1) is filled in at Save:

- **The only empty share of the voucher** takes the money less all other shares, when the result differs from the value
  of the line's `Amount` by no more than the margin of §5.1. The other shares may be typed, in any currency.
- **Any other empty share** is filled at the day's rate, as when two are empty.

**Example —** `PV-0019` pays Gulf Paper LLC 4,160.00 from the bank account "Main AED". It settles invoice 88 of USD
1,000.00, which stands in the books at 3,672.50, and invoice 91 of 480.00. The share of invoice 88 is left empty, so
Save fills in 4,160.00 − 480.00 = 3,680.00. That is 7.50 off its value, within the margin:

| Entry | Role | Debit | Credit |
|---|---|---:|---:|
| Trade payables, invoice 88, USD 1,000.00 | `trade-settled` | 3,672.50 | |
| Trade payables, invoice 91 | `trade-settled` | 480.00 | |
| Exchange loss, dealer's part, naming "Main AED" | `exchange-loss` | 7.50 | |
| Bank, "Main AED" | `money` | | 4,160.00 |

## 7. An invoice and its money

The vouchers of §4 are one way to settle. An invoice also settles by itself: at its Post it takes money that waits in a
wallet. When it is changed after it was paid, the money has to go somewhere. Every type of invoice gets this behavior
from the contracts below.

### 7.1 Contracts

`IInvoiceDocument` is what settlement reads from an invoice. `ISettlement` is the service that posting rules and pages
call: `FreeExcess` releases what an invoice does not need (§7.4), and `StandingOnAsync` answers what invoice cards owe
(§6.1). `InvoiceOpening` describes an invoice card to open.

```csharp
public enum TradeSide { Purchase, Sale }
public enum WalletKind { CardWallet, OwnWallet }

public interface IInvoiceDocument   // on a PostingDocumentEntity that opens one invoice card
{
    TradeSide Side { get; } int? CounterpartyId { get; } int? TradeCardId { get; }
    int? CurrencyId { get; } decimal Total { get; }   // with tax, less advances taken off
    string? PaperNumber { get; } string? PartMark { get; }   // read on a purchase only
    DateOnly? DueDate { get; } bool IsPrepayment => false;
    int? InvoiceCardId { get; set; }
    WalletKind ReleaseTo => WalletKind.CardWallet;   // proposed for released money
}
// what a type of invoice implements
public interface IInvoiceDocument<TWallet> : IInvoiceDocument where TWallet : WalletLineEntity
{ List<TWallet>? WalletLines { get; set; } }

public interface ISettlement   // scoped
{
    Task<IReadOnlyList<InvoiceCard>> OpenInvoiceCardAsync(   // for a type that opens its cards in a step of its own
        IEnlists<InvoiceCard> writer, IWriteHost host, IReadOnlyList<InvoiceOpening> invoices);
    void Ask(PostingLoad load, PostingDocumentEntity document, TradeSide side, int counterpartyId,
        IReadOnlyCollection<int> invoiceCardIds);
    // §7.4. ownAmount: that of the document which frees the money; negative for a credit
    FreedAmounts FreeExcess(PostingContext context, int invoiceCardId, decimal ownAmount,
        WalletKind wallet = WalletKind.CardWallet, string partKey = "wallet");
    IReadOnlyList<(WalletKind Wallet, decimal Amount)> ProposeWallet(PostingContext context, IInvoiceDocument invoice);
    Task<InvoiceProposal> ProposeInvoicesAsync(InvoiceProposalRequest request);   // §9.4
    Task<IReadOnlyList<CardStanding>> StandingOnAsync(IReadOnlyList<int> invoiceCardIds);
}
public sealed record InvoiceOpening(int DocumentId, TradeSide Side, int CounterpartyId, int TradeCardId, int CurrencyId,
    string? Number, string? PartMark, DateOnly InvoiceDate, DateOnly? DueDate, bool IsPrepayment,
    int? PresentCardId);   // Number null = the document's own number
// what the steps of §7.4 free. All: both steps. Rest: step 2, the money of payments, for which the wallet is chosen
public sealed record FreedAmounts(decimal All, decimal Rest);
```

**What the registration adds.** `InvoiceDocument<T, TRule>()` registers:

- `PostingDocument<T, TRule>()` (spec 0049 §3.4);
- the extension `OwnInvoiceCard<T>`, which opens and changes the card (§7.2);
- the extension `FreedMoney<T>`, which proposes the wallet lines and makes their entries (§7.3, §7.4);
- the extra `settlement` (§9.1).

`FreedMoney<T>` has `Answers => ["WalletLines"]`. It proposes or changes wallet lines only while
`PostingContext.MayPropose` holds (spec 0049 §3.2), else it uses the stored ones. At Cancel it also clears a value that
is left without an amount (§7.4).

**What `Ask` reads,** all in one round:

- the balances of the invoice cards `By` GL account, currency and role;
- the balances of all wallets of the counterparty `By` trade card, GL account and currency. Each scope names the
  counterparty and one GL account of the wallets (§3.5), so the entries on its invoices are not read (spec 0047 §5);
- the rows of the cards;
- what the parts `wallet`, `own-wallet` and `returned` of each invoice hold, and where;
- the day and document of the first payment of each invoice;
- the last payment of each invoice by another document: the one with the latest posting date and, among those of one
  day, the one posted last. When its entry `trade-settled` stands in an exchange, also:
  - the document date;
  - the currency of the entry `money` of that exchange;
  - the dealer: the card on the dealer's part of the exchange, else that of `money` when it is a bank account.

**The rule of an invoice,** `InvoicePostingRule<T> : PostingRule<T>`, calls `Ask` in its `Load`.

- **`Owe(TransactionBuilder, T, PostingContext)`** bills the card. Until Post opens the card, the draft entry has
  `IsOwnInvoice` (spec 0047 §3.3).
- **For an invoice in a foreign currency** `Owe` also calls `ClearRest` (spec 0048 §6.5). An entry comes only when no
  amount is owed and a value is left: on a paid invoice that got another value, or on one that a journal revalued and
  that is lowered to nothing.
  - `Owe` passes what other documents have on the invoice, payments and credit memos among them, less what is released.
  - As `last` it passes the last payment, or null when that one changed no currency. From it the builder works out the
    kind of the gain or loss.
- **`Owe` and `FreeExcess`** pass what they take as one `BalanceRow` too, added up over the roles (§6.2).

### 7.2 The card follows its voucher

An invoice is corrected in place (spec 0049 §5), so its card has to follow. `OwnInvoiceCard<T>`, an
`IEnlists<InvoiceCard>`, writes the card in `PrepareAsync` (spec 0049 §3.2).

| When | The card |
|---|---|
| First Post | is opened |
| Post again; same counterparty, trade card, currency | takes the new number, mark and dates |
| Post again; one of these has changed | is canceled, and a new one opened |
| Cancel | is canceled |

**The order of writing** is the same when a new invoice is saved and posted in one step:

1. the invoice, with `InvoiceCardId` empty;
2. its number;
3. the card;
4. one `UPDATE` of `InvoiceCardId`;
5. the entries.

**How the card gets its values**

- **The number of a sale** is drawn in the transaction. One statement copies it to `Number`, `NumberKey` and `Code`,
  followed by `batch.Relist<InvoiceCard>(ids)` (spec 0037 §C.3).
- **Server-owned columns.** `OwnInvoiceCard<T>` supplies `Code` and `IsCanceled`.
- **Errors.** `MapPath` leads an error at `Number` or `PartMark` to `PaperNumber` or `PartMark` of the invoice.
- **`MovementTypeId`** is the type that all lines of a purchase invoice propose for its payment (spec 0054 §4.3). It is
  empty when they differ, or when it is the default of a payment voucher (§4.1). Sales and prepayment invoices have
  none.
  - `BilledPosting<T>` writes it with the entries (`AddRows`).
  - A payment posted before keeps its type.

**Refused** are a new invoice on a closed trade card (`Trade.CardClosed`), and what spec 0053 §9.2 refuses.

**When a paid invoice gets** another counterparty, currency or trade card, its money goes one of two ways:

- **Another counterparty or currency:** the money stays behind, with the counterparty and in the currency of the old
  invoice card. When `INV-0023` moves to another customer, the 1,050.00 that Noor Stores paid goes to the wallet of the
  old sale, in the part `wallet:<id of the old card>`.
- **Another trade card of the same counterparty:** the money follows. The 1,050.00 goes to the wallet of the new sale
  and, in the same step, to the invoice. It stays paid, and the window of `Trade.WalletLines` shows it.

### 7.3 Wallet lines on an invoice

An invoice has wallet lines of its own. Each says that the invoice takes money from a wallet, or releases money to it.
The entries stand under the invoice, so nobody has to enter a payment or a receipt voucher.

`WalletLineEntity : ChildEntity` has `Wallet` varchar(12), `Amount` decimal(19,4) and `IsProposed` bit, all required.

| Amount | Sale | Purchase | Part |
|---|---|---|---|
| 300: takes from the wallet | Dr Customer wallets 300, Cr Trade receivables 300 | Dr Trade payables 300, Cr Supplier wallets 300 | `wallet`; `own-wallet` for the own one |
| −210: releases to it | Cr Trade receivables (210), Cr Customer wallets 210 | Dr Trade payables (210), Dr Supplier wallets 210 | the same |

**Who fills them in**

- **Tellma proposes them** (§5.2, §7.4) at each Save and Post of a draft.
- **On an open invoice** it does so only when total, counterparty, trade card or currency has changed since the last
  Post, or on "Propose again". So a file added to an old unpaid invoice takes no money from a wallet.
- **What the user typed or changed stays.** Taking a line off leaves one with amount 0 and `IsProposed = false`. It
  makes no entry, and only "Propose again" replaces it.
- **One line per wallet,** all of one sign. A change of counterparty, trade card or currency drops them all.
- **A copy starts without them** (`clone`, §2.2).

**On which day they count**

- **A line that takes** counts on the first day from which the wallet always holds the amount, but never before the
  posting date of the invoice. A deposit of 3 April pays an invoice of 28 March on 3 April.
- **A line that releases** counts on the later of the posting date of the invoice and the last payment on it.
- **A closed month** moves either day to the next open one, after the user agrees (spec 0049 §4.3).
- **The event date** (spec 0047 §1) is the document date or the day of the money, whichever is later: 3 April in the
  example. A closed month does not move it. The same holds for the money that returns (§8).

**When the user is asked.** The question `Trade.WalletLines` shows the lines in the window of §9.2, and takes the whole
list as its answer (spec 0037 §I.2).

- **Post asks** when the lines are not those that the last Save showed.
- **Cancel asks** whenever it releases money.
- **After the answer** this Post or Cancel uses the lines as they were sent. Only a line that the user changed or added
  counts as typed. One left as proposed keeps `IsProposed`, so the books always tell what Tellma did by itself.

**Example —** `INV-0023` of 1,050.00 is paid. Farah lowers it to 840.00, and presses "Save and post again" at once. No
Save has shown her where the 210.00 goes, so she is asked:

```mermaid
sequenceDiagram
    participant P as Page
    participant S as Server
    participant D as Database
    P->>S: save and post, 840 in place of 1,050
    S->>D: read what is owed and held
    S-->>P: 409, 210 to the wallet of SAL-0042
    P->>S: the same, with the lines of the window
    S->>D: read again, lock, compare
    alt somebody else moved a figure
        S->>D: start again with the new figures
    else nothing moved
        S->>D: write invoice, lines, entries
        S-->>P: posted
    end
```

### 7.4 A paid invoice is lowered, credited or canceled

The payment stays as it is, so it keeps its match with the bank. What the invoice does not need goes to a wallet. The
entries stand under the invoice and are made in the same step, in this order:

1. **What it took from wallets** goes back first, to the own wallet before the card's, whatever is chosen for the rest.
   Typed lines are lowered too.
2. **Money of payments** goes then: **released** = payments − (billed − credited), when above zero.

In both steps, what another document has released already, such as a credit memo, is taken off.

- **Money that goes back to the own wallet.** The page says: "500.00 goes back to the own wallet it came from." A
  voucher can move it to another wallet afterwards (P5, R5).
- **When another document frees the money,** such as a credit memo, the entries stand under it, in the same order.
  `FreeExcess` puts what goes back to the own wallet into the part `own-wallet`. All else goes into the part that
  `partKey` names, also money of payments for which the own wallet is chosen.

**Example —** `INV-0023` of 10 March 2026, 1,050.00, is paid the same day with `RV-0007`, and later lowered to 840.00.
Released are 1,050.00 − 840.00 = 210.00:

| Transaction | Trade receivables | Customer wallets |
|---|---:|---:|
| `INV-0023`, part `main`: posted, taken back, posted anew | Dr 1,050, (1,050), 840 | |
| `RV-0007` | Cr 1,050 | |
| `INV-0023`, part `wallet` | Cr (210) | Cr 210 |
| **Balance** | **0** | **Cr 210** |

**Other cases**

- **Canceled instead.** `main` and the lines that took money are taken back. `wallet` releases the whole payment: Cr
  Trade receivables (1,050), Cr Customer wallets 1,050.
- **Credited instead.** An invoice of 10,000 with 9,600 paid gets a credit memo of 1,000. It needs 9,000, so 600 goes to
  the wallet, under the memo.
- **Raised again** to 1,050. The release, typed or not, goes back as far as the wallet holds it. The invoice owes the
  rest.
- **Paid from both.** 1,050 is paid with 300 from the own wallet and 750 by bank, and lowered to 600. The 300 goes back
  to the own wallet, and 750 − 600 = 150 is released to the wallet of the sale. A credit memo of 450 does the same under
  the memo: the part `own-wallet` gives back 300, and the part `wallet` releases 150.
- **In a foreign currency** the amount leaves at its value on the invoice. EUR 1,000 at 4.00 is paid and lowered to EUR
  800: EUR 200 with AED 800 goes to the wallet.
- **Revalued and then canceled.** An unpaid invoice of EUR 1,000 at 4.00 was revalued to 4,030.00 by a journal. Cancel
  takes back its own 4,000.00, so 30.00 without an amount would stay. The part `wallet` clears it with `ClearRest`: Dr
  Trade payables 30.00, Cr Exchange gain `Realized` 30.00, both EUR 0.00.

### 7.5 One limit for every posting

The checks of §4.3 run on the two vouchers. But a credit memo, a purchase paid on the spot or a manual journal may name
an invoice card or a wallet too. So the extension `SettlementLimits<T>` runs at Save, Post and Cancel of every
`PostingDocumentEntity`. A Save only lists what it finds. The limit has two parts:

1. What an invoice card owes, all days together, never passes to the other side, and what is settled on it never falls
   below zero.
2. No wallet is below zero at the end of any day, from the first day that the posting changes.

- **What it checks:** the invoice cards and wallets that the new and the standing entries name. It asks for a wallet by
  counterparty and GL account, as `Ask` does (§7.1).
- **How it refuses:** in `JudgeAsync`, with the code of §4.3 or §8.
- **All balances are relied on,** so the later of two users is worked out again (spec 0047 §6.4).

**Example —** forty payments of 10.00 on an invoice of 100.00 are posted at once. Ten succeed, and thirty are refused.

**The extension also writes the mark `ExpectsMore`** (§3.3) of each trade card that the posting touches, in `AddRows`,
at Post and at Cancel.

### 7.6 Deposit or prepayment invoice

Money that a customer pays ahead for a sale can wait in the wallet as a *deposit*, or get a *prepayment invoice*, with
tax. Which one is right depends on the tax law, so the user is asked.

The question is off, until a type is registered with `InvoiceDocument<T, TRule>(prepayment: TradeSide.Sale)` (spec 0055
§8). Then Post asks `Trade.DepositOrInvoice`: "Deposit or prepayment invoice? 8,418.00 AED for SAL-0042 of Noor Stores."

**When it comes**

- **More money for a sale:** a document puts more into the wallet of a sale than its last posted version did, by a line
  R2 or R5, or by a release under an invoice or a credit memo. The question never comes for an own wallet or a supplier.
- **It goes away** while an answer above it, to `Trade.WalletLines` or `Trade.FreedMoney` (spec 0055 §6.4), keeps the
  money in the own wallet. The server judges the lines as answered, so it does not ask then either.
- **After a window of §4.3** it comes in a second one, since only the changed lines say which wallet is filled.

**What the user may choose**

- **"Deposit"** is proposed. Under it stands the text `Trade_DepositNote`. It is empty until a distribution fills it
  (`Rewordings`, spec 0037 Part V) with what its tax law asks.
- **"Prepayment invoice"** posts too, and then opens that document with sale, currency, day of the money and the whole
  amount, tax included. The user may lower it. Its Post takes the money from the wallet (§5.2); a rest is a deposit.
- **Several sales** in one Post have a choice each. Several prepayment invoices do not open by themselves. After Post
  the page says "Two prepayment invoices are ready to fill in.", with a button for each, "For SAL-0042".

**To the server it is a warning** (spec 0037 Part I), and either choice says yes to the sales and amounts that it names.
Which one it was is neither sent nor stored. The window leaves the page a link to the prepayment invoice (`next` with
`open`, spec 0037 §I.3), and the page follows it after the Post.

## 8. A payment is changed or canceled

An invoice that loses its payment is owed again, with its old due date. The window of Cancel says so: "The invoices are
owed again." But the money may have moved on since: released to a wallet, and used for another invoice. So the outcome
depends on where it is:

| The money | Post again or Cancel |
|---|---|
| closes an invoice, or the wallet holds enough without it on every later day | goes through |
| is missed: the wallet would fall below zero on some day | refused with `Trade.WalletUsed`, naming the documents that took money from it from that day on |
| closed an invoice that released part of it since | what is needed returns from the wallet; refused in the same way when it holds too little |

**Money that returns.** The last row is the way back of a release (§7.4). The diagram shows both ways, with the figures
of that section:

```mermaid
flowchart LR
    P["RV-0007 pays<br/>1,050"] -->|"settles 1,050"| I["INV-0023 is<br/>lowered to 840"]
    I -->|"releases 210"| W["Wallet of<br/>SAL-0042"]
    W -->|"returns 210 when<br/>RV-0007 is canceled"| I
```

- **How much.** **Returned** = released − max(0, remaining money − (billed − credited)). Here *released* is what has
  left the invoice and not come back yet. *Remaining money* is that of the other payments and of the invoice's wallet
  lines.
- **Wallet money that the invoice took after the release,** as when it was raised after a credit memo, stays on it. When
  the wallet then holds too little to return, `Trade.WalletUsed` names this invoice like any other document.
- **Which day.** The first one from which the wallet always holds the amount, but never before the day of the reversal.
- **Where it stands.** In the part `returned:<id of the invoice card>`. The extension `ReturnedMoney<T>` makes it. Every
  type that opens no invoice card has this extension.

**One payment.** `RV-0007` is canceled: Dr Bank (1,050) and Cr Trade receivables (1,050) take it back. `returned` has Dr
Customer wallets 210, Cr Trade receivables 210. The wallet is empty, and `INV-0023` owes 840.

**Two payments.** 1,050 is paid with 600 on 12 March and 450 on 20 March, and lowered to 840. The 210 is released on 20
March, the day of the last payment (§7.3). Then one of the two is canceled. The 600 is taken back on 12 March, but the
wallet holds the 210 only from 20 March on:

| Canceled | Remaining money | Returned | Owed |
|---|---:|---|---:|
| the 450 | 600 | 210 | 240 |
| the 600 | 450 | 210, on 20 March | 390 |

**Used money.** `INV-0035` took 300.00 of the 500.00 of `RV-0009`. Farah cancels the receipt: "INV-0035 uses 300.00 of
this money. Take the wallet line out of it first."

**Credit memos.** When an invoice loses its payment, `Trade.CreditMemosOnInvoice` warns: "INV-0023 is owed again. Check
its credit memo SCM-0004." Tellma does not change the memo.

## 9. Pages

| Page | Section, order | Notes |
|---|---|---|
| Payment vouchers; Receipt vouchers | `financials` 12; 13 | columns and filters: counterparty, bank or till; column Amount |
| Invoice cards | `financials` 14 | §9.3; no New |
| Customer ageing; Supplier ageing | `financials` 70; 71 | §10 |
| Purchase cards; Sales cards | `purchasing` 10; `selling` 10 | spec 0053 §10.1 |

### 9.1 A voucher at 1200 px

The payment of the example in §6.2:

```text
Payment vouchers / PV-0019  [Draft]    [Save] [Save and post] [Cancel]
| Document date * 12 Mar 2026  Supplier/customer S0007 …  | Before posting: ready
| Paid from Main AED           Amount paid 4,160.00 AED   | Wallets: Own 200.00 AED
| Changed by -                 Reference -                |
| Movement type Payments to suppliers                     |
| Invoices 2 | Wallets | Paid back | Entries | Files | …
|  #  From   Invoice  Due          Owed          Settled       Share, AED
|  1  Money  88       20 Mar 2026  1,000.00 USD  1,000.00 USD    3,680.00
|  2  Money  91       31 Mar 2026    480.00 AED    480.00 AED      480.00
|            Credited 200.00 by PCM-0004
| [Add line] [Propose] [Choose invoices…]      Shares 4,160.00  Left 0.00
|  Made by Tellma: Exchange variance loss, dealer's part · Main AED  7.50
```

**Header and lines**

- **A receipt** has "Received in" and "Amount received". Without money in a wallet the aside says "No money is waiting."
- **Lines follow the counterparty** above them (`follows`, spec 0042 §6.2). On a line the counterparty has no column,
  nor has `Text`: both stand in the form of the line (spec 0042 §3.4).
- **The tab Wallets** has the columns From, Into the wallet, Amount, Share. **Paid back** has From the wallet, It holds,
  Amount, Share. Share shows while a line has another currency than the money.
- **Owed** does not count this voucher, even when it is posted.
- **Choose invoices…** lists invoice, date, due and owed in the order of §5.1, 200 at a time, with a search by number.
  Without any it says "Nothing is owed."
- **The empty tab** says "Choose the invoices that this money pays." (spec 0042 §3.5).

**Totals under the lines** stand in every tab, also in one that a distribution adds (§2.1):

- **Shares** is the sum of the shares of all lines of the voucher that move money. **Left** is the money less Shares.
  While no line moves money, both are left out.
- **The dealer's part** follows in the tab of its line, loss and gain apart, under the heading of its kind (spec 0048
  §7.1). It is an entry and no line. The difference that a change of the rate made stands only in the tab Entries, which
  names the GL account.
- **`injectTmSettlementTotals()`** of `@tellma/module-trade/payments` returns the function for `totals` (spec 0037 §P.3)
  that works all this out.
- **When they change.** Shares and Left follow each edit. The dealer's part is that of the last Save, read from the
  entries of the voucher (spec 0049 §7) by `LineNumber`.

**Print** (spec 0042 §4.6) gives number, date, supplier or customer, bank or till, amount, reference, and each line with
its invoice or wallet, but no entries and no exchange difference. A line of a kind that a distribution adds (§2.1)
stands under the label of its collection. It shows the records that it names, its amount and currency (by default that
of the money), and its text.

**The extra `settlement`** brings the figures of a page, for one record at a time (`include: ["settlement"]`). Both
vouchers, every invoice type, every credit memo and `trade.InvoiceCard` have it. Invoices show it on the card "Payment"
(specs 0054 §4.4, 0055 §10.1). It holds:

- a `CardStanding` for each invoice on the page, credit memos and other drafts included;
- what each wallet holds;
- on an editable voucher, older invoices owed; on an editable invoice, only those of its trade card (§5.2);
- `isPartial`, true when only the entries that the reader may see are counted (§11.1).

**On an invoice card** the extra holds only the `CardStanding` of that card and `isPartial`, and only for a reader with
`gl.Entry` × `Read` (§11.1).

**Below 768 px** a line is one row with two lines of text (spec 0042 §3.4).

| Row of | First line | Second line |
|---|---|---|
| Invoices | from, invoice; settled | due, owed, share |
| Wallets | wallet that is filled; amount | from, share |
| Paid back | wallet; amount | what it holds, share |
| Tab Wallet of an invoice | wallet; taken | it holds, left in it |

### 9.2 The tab Wallet of an invoice

The tab shows the wallet lines of §7.3. Every type whose metadata has `walletLines` gets it as a panel (spec 0042 §7.2).

- **A row for each wallet that holds money** has Wallet, It holds, Taken and Left in it, with the mark "Proposed".
- **Below** stand "Taken from wallets", "Left to pay" and "Propose again".
- **Empty:** "Noor Stores has no money waiting in AED."

**The window of `Trade.WalletLines`** (§7.3) has two forms, each with its own words for a purchase:

| Form | On a sale | On a purchase |
|---|---|---|
| Money released | Noor Stores has paid 210.00 more than INV-0023 needs. Keep it in: [Wallet of SAL-0042 v] | Gulf Paper LLC was paid 210.00 more than PI-0044 needs. Keep it in: [Wallet of PUR-0046 v] |
| Money taken | INV-0041 takes this money of Noor Stores: | PI-0044 takes this money that waits at Gulf Paper LLC: |

- **Money released:** the choice is the card's wallet or the own one. The tab can split the amount.
- **Money taken:** the lines of the tab follow, where wallet and amount can be changed.
- **For a user without `Save` on the invoice** the lines are fixed (spec 0037 §I.2). The window shows wallet and amount
  as text, and the user says yes or goes back.

### 9.3 The pages of cards

**An invoice card** answers "what happened to this invoice?" Its page is read-only, and its figures are the extra
`settlement` (§9.1). The page shows, from the top:

- **One state,** worked out. It is the first that holds:
  - Canceled;
  - Paid, when nothing is owed;
  - Overdue, when the due date, else the invoice date, is before today;
  - Partly paid, when money settled a part;
  - Unpaid.
- **Billed, Credited, Settled, Owed,** the last with "overdue by 6 days", "due on 30 Mar 2026" or "Nothing is left".
- **Each document** with day and kind, its amount under Billed, Credited or Settled, and what was owed after it. Drafts
  follow under "Drafts, not counted".
- **Its facts:** counterparty, trade card, number, part mark, both dates, currency, prepayment invoice or not, and the
  document, with links to its statement (spec 0051 §6.3) and to the ageing.
- **A notice** when it applies: "This invoice is canceled. Nothing is owed on it." or "The invoice is open for changes.
  The amounts are those last posted."

**The list of invoice cards** has the tabs Purchases, Sales and Canceled, the latest invoice date first. It shows no
amount and no state (spec 0044 §13.1).

- **Columns:** code, counterparty, invoice date, due date, currency, trade card and document. Sales has the mark
  "Prepayment" in place of the document, Canceled the kind in place of the trade card.
- **Filters:** counterparty, trade card, invoice date, due up to, currency, prepayment invoices only.
- **Below 768 px:** code and counterparty; trade card and due date; currency.
- **Empty,** below "Nothing here yet" (spec 0030 §5.3): "Posting an invoice opens its card."

**The box "Owed and held"** stands on customers and suppliers (place `card.end`, spec 0044 §13.3) and on trade cards.
Per currency it has these figures, and leaves out the last three when they are nothing:

- **Owed,** with the number of invoices;
- **Overdue,** "since 12 Dec 2026";
- **Held,** the wallet of the card, or of all cards of the customer or supplier;
- **Own wallet.**

Its buttons lead to the next step:

- **While something is owed:** "Receive money" or "Pay", on an invoice card too.
- **While a wallet holds money:** "Use wallet money", which also runs the proposal of §5.1 from it, and "Pay back". The
  card's wallet goes first.
- **What a button does.** It opens a voucher of today with its first line filled in. On both vouchers a link may set
  `CounterpartyId`, `DocumentDate` and `Lines` (`createValues`, spec 0037 §P.2). "Settle the invoice" (§4.3) sets the
  date.
- **When a button is hidden:** without `Save` on the voucher, and while the amounts load, could not be read or are
  hidden from the user.
- **States of the box.** Loading: two grey rows. Empty: "Nothing is owed, and no money is held." Error: Try again. Below
  992 px boxes stand above the tabs; below 768 px each currency is a small card.

### 9.4 Operations

These three operations have `Mutation = false` and are tools for assistants. The first two are on both vouchers.

| Route | Right | Request → answer |
|---|---|---|
| `payment-vouchers/propose` | `Save` on the voucher | `InvoiceProposalRequest` → `InvoiceProposal` |
| `payment-vouchers/invoices-owed` | `Save` on the voucher | side, date, counterparty, trade card, currency, `number`, `cursor` → rows of `CardStanding`, `nextCursor`, `someHidden` |
| `settlement-position/get` | `gl.Entry` × `Read`, and `Read` on the card | a counterparty or a trade card → the box of §9.3, `isPartial`, `someHidden` |

```csharp
// public sealed records
record InvoiceProposalRequest(TradeSide Side, DateOnly Date, int CounterpartyId, int? TradeCardId, SettlementEnd From,
    int CurrencyId, decimal? Amount,   // of the source; null = all that the wallet holds
    int? OwedCurrencyId, int? VoucherId, IReadOnlyList<SettledAmount> Typed);
// LeftOut: invoices beyond MaxLines. Later: invoices after the day of the voucher. StillOwed: by currency
record InvoiceProposal(IReadOnlyList<SettledAmount> Lines, int LeftOut, int Later,
    IReadOnlyDictionary<int, decimal> StillOwed, bool SomeHidden);
// Value and Margin: step 10 of §5.1, in the currency of the money
record SettledAmount(SettlementEnd To, int? InvoiceCardId, int? TradeCardId, int CurrencyId, decimal Amount,
    decimal? MoneyAmount, decimal? Value, decimal? Margin);
record CardStanding(int InvoiceCardId, decimal Billed, decimal Credited, decimal Settled, decimal Owed,
    IReadOnlyList<StandingDocument> Documents, int Hidden, decimal HiddenAmount);
record StandingDocument(int DocumentId, string Type, string Code, string Role,
    DateOnly PostingDate, decimal Amount, bool IsDraft);   // PostingDate: of its last entry in the role
```

## 10. Ageing

The ageing shows who owes money, or is owed it, and for how long. There are two coded reports, `trade-customer-ageing`
and `trade-supplier-ageing`, both `Paged` (spec 0037 Part M). They are the actions `customer-ageing` and
`supplier-ageing` of the route `trade-reports`:

```csharp
[ApiRoute("trade-reports")]
public sealed class TradeReports   // supplier-ageing is alike; spec 0053 §10.3 has two more actions
{
    [ApiAction("customer-ageing", Resource = "trade.CustomerAgeing", Action = "Read",
        Mutation = false, Idempotent = true, Long = true, Description =
        "Who owes the company money on a day, for each customer and currency, by days overdue. To get each invoice, " +
        "set byInvoice to true, or counterparty to one customer. Money in wallets is paid but settles no invoice " +
        "yet. It has a column of its own and is not taken off what is owed, so name both when you answer.")]
    [CodedReport("trade-customer-ageing", "Trade_Report_CustomerAgeing", ReportKind.List, Paged = true)]
    public Task<ReportResult> CustomerAgeingAsync(CustomerAgeingArguments arguments);
}
```

The description is for assistants. That of `supplier-ageing` begins "Whom the company owes money on a day, for each
supplier and currency", and says "one supplier". The rest is the same.

| Parameter | Default | Meaning |
|---|---|---|
| `AsOf` | today | counts entries with a posting date up to this day |
| `Counterparty`, `Currency` | all | one of each |
| `ByInvoice` | false | adds a row for each invoice; for a single counterparty always true, and echoed so |
| `WithDrafts` | false | adds the columns Drafts and With drafts |

**Classes** count the days from the due date to `AsOf`, or from the invoice date when there is no due date: not yet due
(0 or less), 1–30, 31–60, 61–90, over 90.

**The columns** stand in this order:

1. the customer or supplier, and by invoice also its invoices, each in a row below it;
2. by invoice, Due and Days late, and for a single counterparty the invoice date before them;
3. the classes;
4. Owed, In wallets and "Value in AED", which is the book value of Owed;
5. with `WithDrafts`, Drafts and With drafts.

**Example —** Noor Stores owes two invoices on 31 October 2026:

| Invoice | Due | Owed | Days late | Class |
|---|---|---:|---:|---|
| `INV-0127` | 10 October | 1,050.00 | 21 | 1–30 |
| `INV-0102` | 2 July | 2,100.00 | 121 | over 90 |

Its row has 1,050.00 in 1–30, 2,100.00 in over 90, and 3,150.00 in Owed.

**Rows and totals**

- **Per currency** each counterparty has a row, even when it has only drafts or only money in wallets. A report without
  rows says "Nothing is owed on this day." in a line of the table.
- **Totals come first:** the total of a currency above its counterparties, and above everything "Value in AED" of all
  currencies, the only figure added across them. Money in wallets has no age and is not taken off.
- **An invoice that is paid, but dated after `AsOf`,** is left out, with the notice "INV-0131 is paid ahead: 1,050.00."
- **Order:** currency, the functional one first; name and id of the counterparty; due date; id of the invoice card.
- **Below 768 px** the first line has name or invoice and Owed, the second Due and Days late (`Narrow`, spec 0037 §M.2).

**Drafts** have a column of their own, with what they change in Owed.

- **The draft of a receipt** is negative, on the row of its invoice.
- **An invoice never posted** has no card. By invoice, the draft entries without a card make one row "Not posted yet"
  per counterparty.
- **The notice** is `Gl.Reports.DraftsIncluded` (spec 0051 §3.7).

**Links**

- **A counterparty** opens its invoices, an invoice its card.
- **The total of a currency,** with a single counterparty, opens its statement in that currency up to `AsOf` (spec 0051
  §6.3).
- **"More actions"** opens the other report (`related`, spec 0037 §M.2) with the same day, currency and switches. The
  counterparty is not passed on, because one report takes a `gl.Customer` and the other a `gl.Supplier`.

## 11. Rights, assistants, refusals

### 11.1 Rights

| Resource | Rights |
|---|---|
| `trade.PaymentVoucher`, `trade.ReceiptVoucher` | `Read`, `Save`, `Post` |
| `trade.PurchaseCard`, `trade.SalesCard` | `Read`, `Save`, `Delete`, `Activate` |
| `trade.InvoiceCard`, `trade.CustomerAgeing`, `trade.SupplierAgeing` | `Read` |

- **Figures follow the right to entries.** The box, the standing of an invoice card and the ageing
  (`batch.Where<Entry>`, spec 0037 §M.4) count only entries that the reader may see, with the notice "… covers only
  the entries you may see." Without `gl.Entry` × `Read` they are not there.
- **One exception:** whoever may save a voucher, an invoice or a credit memo sees there what its invoices owe, what its
  counterparty's wallets hold, and the answers of `propose` and `invoices-owed`.
- **Hidden cards** are left out everywhere, with "Some invoices are hidden from you."
- **A document** is named only to a user who may read it. The others are a count and a sum:
  "2 documents that you may not open use 700.00."
- **Assistants** propose, save drafts and read both reports. Only people post, open and cancel (spec 0041 §10).

### 11.2 Other codes

These come beside the table of §4.3. The codes there are 422, also when they come from the wallet lines of an invoice.

**Refusals, 422**

| Code | When | Arguments | The user reads |
|---|---|---|---|
| `Trade.WalletUsed` | §8 | `documents`, `more`, `amount` | §8, §11.1 |
| `Trade.InvoiceNumberTaken` | §3.2; spec 0053 §6 | `number`, `documents`, `more`, `nextMark`; when the index refuses, only `properties` | spec 0053 §6 |
| `Trade.CardCurrencyInUse` | §3.4 | `currencies` | This card already has invoices, contracts or money in EUR. |
| `Trade.CardClosed` | §7.2; spec 0053 §3 | `card` | SAL-0042 is closed. Reopen it, or choose another one. |
| `Trade.WalletLinesMixed` | lines of both signs | | Take money from wallets or return it, not both. |
| `Trade.ReleaseTooSmall` | typed lines release less than §7.4 needs | `needed`, `amount` | At least 210.00 must go back to a wallet. The lines have 150.00. |

**Asked first, 409.** `Trade.WalletLines` is a question, and the others are warnings.

| Code | When | Arguments | The user reads |
|---|---|---|---|
| `Trade.WalletLines` | §7.3 | `invoice`, `amount` | §9.2 |
| `Trade.DepositOrInvoice` | §7.6 | `customer`, `sale`, `amount`, `date` | §7.6 |
| `Trade.InvoiceAfterPayment` | an invoice is dated after a payment on it | `invoice`, `date`, `paidOn`, `document` | PV-0014 paid this invoice on 2 Dec 2026. Its date is now 10 Dec 2026, which is later. Is the date right? |
| `Trade.CreditMemosOnInvoice` | §8 | `invoice`, `documents`, `more` | §8 |
| `Trade.MovementTypesDiffer` | §4.3; spec 0054 §8.5 | `type`, `amount`, `lines` | §4.3 |

- **`Trade.InvoiceAfterPayment`** says "A voucher" in place of a code that is hidden from the user.
- **`date` in `Trade.DepositOrInvoice`** is the day of the money, for the supply date of the prepayment invoice that the
  window opens. In a list the window does not see the voucher.

## 12. Performance, options, startup

### 12.1 Performance

Measured with 10 million entries, 3 million of them on 1 million invoice cards, and with warm caches. Targets are the
95th percentile.

| Operation | Round trips | Target |
|---|---|---|
| Each operation of §9.4 and the extra `settlement`: a counterparty with 5,000 invoices owed, 100,000 entries | 1 | 150 ms |
| Post a voucher of 1 line, or an invoice with wallet lines | 3 | 150 ms |
| The same two, for a counterparty with 2 million entries on invoices, such as one customer card for all counter sales | 3 | 150 ms |
| Post a voucher of 20 lines | 3 | 250 ms |
| Post 100 vouchers | 3 | 3 s |
| A journal on an invoice card or a wallet; the documents of `Trade.WalletUsed` | 1 more | 30 ms more |
| List of invoice cards, first page of each tab | 1 | 150 ms |
| Ageing of all customers, page 1 with totals | 1 | 2 s |
| Ageing of all customers, a later page | 1 | 300 ms |
| Ageing of one customer | 1 | 200 ms |
| Export of 300,000 invoices owed, as a job | 1 for each page | 3 min |

**Indexes** (spec 0047 §5)

| Read | Index |
|---|---|
| The first row of the targets | `IX_Entries (CardId, PostingDate)`; slower for a card with more entries |
| The drafts of an invoice in that row | `IX_DraftEntries (InvoiceCardId)` |
| Wallets of one counterparty | `IX_Entries (CardId, GLAccountId, PostingDate)` |
| Ageing: invoices; wallets | `IX_Entries (InvoiceCardId, PostingDate)`; `(GLAccountId, PostingDate)` |
| List of invoice cards | that of §3.1 |

**A later page** of the ageing sums only what comes after its cursor. The cursor carries the totals and the highest
entry id of page 1, and a later page leaves out newer entries (spec 0037 §M.3).

### 12.2 Options, `Tellma:Trade`

| Option | Default | Range | Meaning |
|---|---:|---|---|
| `MaxLines` | 500 | 50 to 2,000 | the lines of one voucher |
| `DealerMargin` | 0.02 | 0 to 0.10 | the margin of §5.1, as a part of the value |
| `DealerMarginAmount` | 100 | 0 to 1,000,000 | the margin of §5.1, as an amount in the functional currency |

### 12.3 Startup check `trade.settlement`, telemetry

**Startup refuses:**

- a type that implements `IInvoiceDocument` and is not registered with `InvoiceDocument<…>()`;
- an invoice type whose rule has no shape with `payable` or `receivable`, or has one without an `ExchangeUse`;
- `SettlementLines` whose role the shape of the voucher has already, or whose line has no `Amount`.

**Counter** of the meter `Tellma.Module.Trade`: `tellma.trade.refusals` by `code`, at Post.

## 13. Testing

**Unit**

- The keys of §3.2, and every kind on both vouchers.
- The classes of the ageing at 0, 1, 30, 31, 60, 61, 90 and 91 days.
- §5.1 with equal due dates, a later invoice, two currencies, a wallet as source, and typed lines.
- The margins: 1.9% and 2.1% of USD 1,000, AED 100.00 and 100.01 of USD 10,000, short and over, on both vouchers; AED
  100.00 short and over on five invoices of USD 1,000.
- An empty share (§6.2): one beside a typed share in another currency, one whose rest is beyond the margin, and two.

**Conformance:** both vouchers and `acme.DemoInvoice` pass `PostingDocumentConformanceTests<T>` (spec 0049 §13), and
their pages `tmDocumentPageSuite` (spec 0042 §14). `InvoiceDocumentConformanceTests<T>` adds §7.2, §7.4 and §8 for every
type of `InvoiceDocument`, and:

- A new invoice is saved and posted in one step, and the window of `Trade.WalletLines` is confirmed in it: a line left
  as proposed is stored with `IsProposed`, a changed one without.
- Two new invoices are posted together, with a wallet that covers the first.
- A loaded invoice is paid. An invoice that a journal cleared cannot be paid, and is then lowered.
- A file on an old unpaid invoice, with 500 in the wallet: no line, no question, no entry.

**Integration,** with `acme.DemoInvoice` on both sides

- Every example, each code and each row of §8, in AED and EUR, in an open and a closed month.
- A line taken off stays off, and its money pays an older invoice. Then the receipt behind it is canceled.
- 1,050 paid with 900 and 150 and lowered to 840: canceling the 150 returns 150.
- A wallet gets 500 on 1 and 5 March, and 300 is used on 10 March: the first receipt is canceled, or gets another bank.
- An invoice gets a later date than its payment: it warns, is posted, and the ageing says "paid ahead".
- A credit memo releases money, and the invoice is raised and takes it back: canceling the payment is refused, and goes
  through once the wallet line is taken out.
- A payment of a canceled invoice gets a file and another bank. A credit memo is canceled after its money was used.
- 840 billed with 210 released is told apart from 1,050 billed.
- A journal revalues an unpaid invoice in EUR. Canceled, or lowered to nothing, it stands at zero in both currencies.
- An invoice paid from both wallet and bank is credited, and then lowered: the own wallet gets its money back once.
- The purpose of a wallet moves to another GL account, and the money on the old one is used.
- **Movement type.** A supplier changed to a customer changes what Tellma gave, not what the user picked. A voucher with
  a supplier and a customer asks. One with a staff loan alone is posted, and its print names the employee. It does not
  ask with a type of `OthersOf`, and asks with any third one.
- **Races.** Forty postings of 10, journals among them, on a wallet and on an invoice of 100: ten succeed. A trade card
  changes its currency while an invoice, or a wallet line, is posted: one is refused.
- **Readers with limited rights,** on the page and through MCP, wherever a figure or document shows.
- **`Post` without `Save`.** Such a user cancels a paid invoice with a yes to lines that the window shows as text. Both
  refusals of §4.3 that have a window come without it.
- **The extra `settlement`** of an invoice card has the figures of its invoice, and is missing without a right to
  entries.
- **Ageing** equals a plain sum of all entries, and its pages equal its export, also when a page starts inside a
  currency. It is read for a counterparty with only a deposit, and with the draft of a receipt on a posted invoice.
- **An assistant** finds `customer-ageing` and `supplier-ageing` with their descriptions under `trade-reports`. It reads
  the invoices of all customers with `byInvoice`, and those of one customer without it.

**Browser,** in both languages, at 390, 768, 992 and 1440 px, with axe

- A payment by keyboard, each window in each form, the box, each state of an invoice card.
- The copy of an invoice with a typed wallet line.
- The windows of §4.3 after "Save and post", with a second line typed and not saved: it is posted as typed. From the
  list, the window changes the stored lines of the refused voucher. A voucher with both refusals is posted after both
  windows. On a journal the same refusal has no window.
- "Settle the invoice" opens a voucher of 10 March, not of today.
- The question of §7.6 goes away when the own wallet is chosen, and comes after a receipt of more than is owed.
- With an invoice in USD and a staff loan on one voucher, both tabs show the same Shares and Left, before the Save too,
  and only the tab Invoices the dealer's part.

**Nightly:** the targets of §12.1, and the index that each query plan uses.

## 14. Definition of done

§1 to §12 are built and pinned by §13. The reference distribution has the code of §2 and rows for the five purposes.
READMEs and ARCHITECTURE.md are updated.

## Decisions record

| # | Decision | Reason |
|---|---|---|
| 1 | Released money stands under the invoice, not under the payment | The payment keeps its match with the bank. |
| 2 | The limit of §7.5 holds for every posting type | A journal could otherwise pay an invoice twice. |
| 3 | Money that an invoice took from a wallet goes back to that wallet (§7.4) | The wallet then holds what it held before the invoice. |

## Review flags

1. A payment dated before its invoice is refused; the money goes to a wallet first. An invoice that gets a later date
   than its payment only warns (§4.3).
2. In another currency, a difference within the margin of 2% and 100.00 is proposed as the dealer's part. What a
   customer pays beyond that is proposed for the wallet (§5.1).
3. Money follows an invoice to another sale or purchase, never to another customer or supplier (§7.2).
