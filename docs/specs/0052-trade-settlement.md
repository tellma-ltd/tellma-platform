# Spec: Trade: Settlement

- **Author:** Ahmad Akra
- **Date:** 29 December 2026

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
- Nobody pays more than is owed, and no wallet falls below zero, however many users close documents at once (§7.5).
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
| Counterparty | The supplier or the customer of a document: a card of kind `gl.Supplier` or `gl.Customer`. |
| Side | `Purchase` for a supplier, `Sale` for a customer. |
| Invoice card | What is owed on one invoice. |
| Trade card | One purchase (purchase card) or one sale (sales card). |
| Wallet | Money paid that closes no invoice yet. It is a balance, not a record. |
| Card's wallet, own wallet | The wallet of one trade card; the wallet of the counterparty itself. |
| Share | The part of the money at the bank or till that one line of a voucher moves (§4.3). |
| Release | To move money from an invoice to a wallet, because the invoice does not need it (§7.4). |
| Return | To bring released money back to the invoice, because its payment changed (§8). |
| Margin | How far a payment in another currency may be off and still count as payment in full (§5.1). |

**Terms of other specs**

- States of a document (spec 0041 §5.1): *draft*, never closed; *open for changes*; *closed*; *in force*, which is
  closed or open for changes.
- Card (spec 0044); GL account, purpose, movement type (spec 0046); entry (spec 0047).
- Shape, slot, role, functional currency, book value, day's rate, dealer's part (spec 0048 §1, §7.1).
- Posting rule, extension, part, standing entries (spec 0049 §1).
- *Booked by*, *booked for*: the document that made a transaction, and the one whose entries it belongs to (spec 0047
  §1).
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

Acme lends money to its employees, and one bank transfer may pay several of these loans. It is one entry at the bank, so
the loans have to stand on one payment voucher. Its header names one supplier or customer, and no employee. Acme
therefore adds a kind of line that names the employee itself, with a tab for it. The voucher of the platform has no such
tab. `StaffLoanLine` is a `DocumentLineEntity` with `VoucherId`, `EmployeeId` and `Amount`.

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
        { Line = line, Set = e => e.EmployeeId = line.EmployeeId };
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
tmEntity('trade.PaymentVoucher', { places: { tabs: [{ id: 'staff-loans', labelKey: 'Acme_StaffLoans',
  collection: 'StaffLoans', create: true, load: () => import('./staff-loan-tab') }] } })
```

The new kind of line also needs a `DocumentFields` class, texts and a migration.

- **Such a line counts** in the checks of §4.3 on amount, money, shares and number of lines.
- **It may stand alone:** a voucher may have no other lines. The supplier or customer in the header then stays empty.
- **It names its own party,** here the employee. So one voucher holds the loans of several employees, also beside the
  invoices of one supplier.
- **It needs no** `From` and no `To`. It moves the money that `ToSettled` states.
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
    [NotMapped, NotCopied] public List<DemoInvoiceWalletLine>? WalletLines { get; set; }   // a copy starts without them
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
| `PartMark` | nvarchar(10) | yes | Tells two cards of one supplier's paper apart. |
| `InvoiceDate`; `DueDate` | date | no; yes | An empty `DueDate` means due on the invoice date. |
| `IsPrepayment`, `IsCanceled` | bit | no | The first is `[WriteOnce]`, the second `[ServerOwned]`. |
| `DocumentId` | int → `core.Document` | no | `[WriteOnce]`. The voucher that opened it. |
| `MovementTypeId` | int → `gl.MovementType` | yes | `[ServerOwned]`, no index. The movement type of its payment (§7.2). |

Indexes: (`CounterpartyId`, `DueDate`), (`TradeCardId`), (`DocumentId`), (`CurrencyId`), and for the list of §9.3
(`IsCanceled`, `Side`, `InvoiceDate`).

### 3.2 Comparing supplier numbers

A supplier's paper that is entered twice is paid twice. So the numbers of one supplier are compared, and two ways to
type the same number count as one. `InvoiceNumberKey.Of(number)` makes the key that is compared:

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
| `SupplierId`; `CustomerId` | int → `gl.Supplier`; `gl.Customer` | no | `[WriteOnce]`. A named one, else `Gl.Cards.NamedOneNeeded` (spec 0044 §9). |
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
- **It may change** while the new currency fits every invoice card that is not canceled, every contract of the card that
  is in force (spec 0053 §4.2), and every wallet balance that is not zero. Else the save is refused with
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

Both vouchers have the same form. The header says which money moved, and with which supplier or customer. Each line says
where money comes from and where it goes. A line may also move money from a wallet to an invoice or to another wallet,
while nothing moves at the bank.

### 4.1 Columns

`trade.PaymentVoucher` and `trade.ReceiptVoucher` derive from `SettlementVoucherEntity : PostingDocumentEntity`.
All columns below are `[Tracked]`, but for `Text` and `IsProposed`.

| Header | Type | Null | Rules |
|---|---|---|---|
| `CounterpartyId` | int → `gl.Card` | yes | The supplier or customer of all lines in `Lines`. A named one, else `Gl.Cards.NamedOneNeeded` (spec 0044 §9). |
| `MoneyCardId` | int → `gl.Card` | yes | The bank account or till. Empty when no money moves. |
| `MoneyAmount` | decimal(19,4) | yes | What it paid or received, in the currency of its card. |
| `DealerId` | int → `gl.Card` | yes | Who changed the currency. Empty = the bank (spec 0048 §7.5). |
| `Reference` | nvarchar(100) | yes | `[NotCopied]`. The cheque or transfer number. |
| `MovementTypeId` | int → `gl.MovementType` | yes | `[NotCopied]`. The type of the money entry, where its GL account asks for one. It stands last on the page. |

`trade.PaymentVoucherLine` and `trade.ReceiptVoucherLine` derive from `SettlementLineEntity : DocumentLineEntity`.
They stand in `Lines` of their voucher, with its `VoucherId` and an index on `InvoiceCardId` where it is filled.

| Line | Type | Null | Rules |
|---|---|---|---|
| `From` | varchar(12) | yes | `SettlementEnd`: `Money`, `CardWallet`, `OwnWallet` |
| `To` | varchar(12) | yes | The same, or `Invoice`. |
| `FromTradeCardId`, `ToTradeCardId` | int → `gl.Card` | yes | Beside a `CardWallet`: whose wallet. |
| `InvoiceCardId` | int → `trade.InvoiceCard` | yes | Beside `Invoice`. |
| `CurrencyId` | int → `gl.Currency` | yes | Of the invoice or the wallet. |
| `Amount` | decimal(19,4) | yes | What is settled, filled or moved, in that currency. |
| `MoneyAmount` | decimal(19,4) | yes | Its share of the money, when the two currencies differ. |
| `Text`; `IsProposed` | nvarchar(255); bit | yes; no | `IsProposed`: Tellma filled the line, and nobody changed it since. |

**Needed to close:**

- at least one line, of any kind;
- `CounterpartyId`, when a line stands in `Lines`. On a voucher that holds only other kinds of line, such as staff loans
  (§2.1), it stays empty;
- on each line in `Lines`: `From`, `To`, `CurrencyId` and `Amount`;
- when a line moves money, `MoneyCardId` and `MoneyAmount` of the header;
- the `MoneyAmount` of the line itself, when the two currencies differ. Save may fill it in (§6.2).

**One supplier or customer for each voucher.** The header names it, and every line in `Lines` settles its invoices, or
fills and empties its wallets.

- **To pay two suppliers,** the user enters two vouchers, one for each. The same holds for two customers, and for a
  supplier and a customer.
- **When the header gets another supplier or customer,** the lines stay as they are. The next Save lists each line that
  still names an invoice, a purchase or a sale of the old one (`Trade.WrongCard`, §4.3), and closing refuses them.

**Example —** `PV-0019` pays invoices 88 and 91 of Gulf Paper LLC. Farah sees that the money went to the supplier S0012,
and changes the header. "Before closing" then says: "88 belongs to another supplier, customer, purchase or sale." on
line 1, and the same for 91 on line 2. She takes both lines off, and chooses invoices of S0012.

**The movement type** says what the money was for, such as "Payments to suppliers" (spec 0046 §3.2). The user may pick
it. It fills itself in when a distribution registers `IMoneyMovementTypes`:

- **`string? Of(string shape, string role)`** answers a code, or null, for an entry whose GL account asks for a type,
  when the user gave none. A code that nobody could pick counts as null.
- **`string? OfPurchase(string costType) => null`** is for the money of a purchase (spec 0054 §8.5).
- **`IReadOnlyList<string> OthersOf(string shape, string role) => []`** answers other codes that fit such an entry just
  as well. Tellma never fills them in, and closing does not warn of them (§4.3).

**On a voucher** a line has the type that its invoice card keeps (§7.2). Without one, it has the type that `Of` answers
for the role of what the money settles, such as `trade-settled`. At each Save the field in the header follows the lines:

| Lines that move money | The field |
|---|---|
| all have one type | takes that type |
| their types differ | stays as it is |
| there are none | is emptied |

- **What the user picked stays.** No mark is stored for it. At each Save Tellma works out which type it would give to
  the voucher as it was stored before. When the field is empty or holds that type, Tellma may change it. Any other value
  was picked, and stays.
- **Example —** the stored voucher pays an invoice for goods. Tellma gives such a voucher Payments to suppliers, and
  the field holds just that, so it counts as filled by Tellma. Farah puts an invoice for equipment in its place, and the
  next Save changes the field to Purchase of equipment. Had the field held Loans made, she must have picked it, and it
  would stay.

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

**The card in the header decides which kinds are possible:**

| Voucher | With a supplier | With a customer |
|---|---|---|
| Payment | P1 to P5 | P6 |
| Receipt | R6 | R1 to R5 |

**The tab follows `To`** (`rows`, spec 0042 §6.7):

| Tab | Lines whose `To` is | A new line there |
|---|---|---|
| Invoices | `Invoice`, or empty | `Money` → `Invoice` |
| Wallets | `CardWallet`, `OwnWallet` | `Money` → `CardWallet` |
| Paid back | `Money` | `OwnWallet` → `Money` |

- **The page shows the tabs that fit the card in the header.** A payment to a supplier has Invoices and Wallets, and one
  to a customer has Paid back. On a receipt it is the other way round. While the header names nobody, all three stand
  there.
- **A tab that still holds lines** always shows, so that nobody loses sight of them.

**The pickers of invoices, purchases and sales** list only those of the supplier or customer in the header. While it is
empty, they say "Choose the supplier or customer first."

**"Create…"** in the picker of trade cards opens the window "New purchase" or "New sale", for users with `Save` on the
card. It asks for the name in each language and for the currency, which stays empty for a card that takes any. The
supplier or customer is that of the voucher and is locked. Save takes the next code and puts the card on the line.

### 4.3 Checks

These checks refuse to close the voucher, but for the two that may ask (below). A Save goes through, and lists what they
find (spec 0041 §6.2). In the arguments, an `amount` always comes with its `currency`.

| What must hold | Else | Arguments | The user reads |
|---|---|---|---|
| The kind fits the voucher and the card in its header (§4.2), the two ends differ, and each has its card | `Trade.KindNotAllowed` | `from`, `to` | Choose where the money comes from and where it goes. |
| `Amount` is above zero | `Trade.AmountNotPositive` | | It must be above zero. |
| All lines to one invoice together are at most what it owes | `Trade.OverPayment`, may ask | `invoice`, `open`, `amount` | 123-A owes 9,000.00, and the lines settle 10,000.00. |
| All lines that leave one wallet are at most what it holds, on the posting date and every later day | `Trade.WalletTooLow` | `held`, `amount`, `date` | On 12 Mar 2026 this wallet holds 1,000.00, and the lines take 1,575.00. |
| No wallet is both filled and emptied | `Trade.WalletBothWays` | `wallet`, `direct`, `rest` | Pay 300.00 directly to the invoice and 700.00 to the wallet. |
| Invoice and trade cards belong to the supplier or customer in the header; a card's wallet pays only that card's invoices | `Trade.WrongCard` | `card` | 123-A belongs to another supplier, customer, purchase or sale. |
| Wallet money keeps its currency, and a trade card with a currency takes only that one | `Trade.WalletCurrency` | `currency`, `expected` | Only EUR can be used here. |
| Without a line in `Lines`, the header names no supplier or customer | `Trade.NoCounterpartyNeeded` | | No line needs a supplier or customer, so leave this empty. |
| Without a line that moves money, the header names none | `Trade.NoMoneyMoves` | | No line moves money, so leave this empty. |
| The shares of the money add up to `MoneyAmount` | `Trade.MoneyDiffers` | `amount`, `shares` | The lines take 500.00, and the amount is 4,000.00. |
| An invoice that is paid stands in the books on the posting date | `Trade.PaidBeforeInvoice`, may ask | `invoice`, `from` | 123-A counts from 10 Mar 2026, and the money moved on 1 Mar 2026. |
| The invoice card is not canceled | `Trade.InvoiceCanceled` | `invoice` | 123-A is canceled. |
| There are at most `MaxLines` lines (§12.2) | `Trade.TooManyLines` | `limit` | A voucher takes at most 500 lines. |

- **The share of a line** is `Amount` when its currency is that of the money, else its `MoneyAmount`.
- **An older payment is not judged again.** `PaidBeforeInvoice` and `InvoiceCanceled` judge only a line that is new, or
  whose invoice, amount or posting date differs from the last closed version. So the payment of a canceled invoice can
  get a file or another bank.
- **An invoice that gets a later date than its payment** is only a warning, `Trade.InvoiceAfterPayment` (§11.2). The
  payment stands already, often matched with the bank, so correcting a date on the invoice must not depend on it.
- **Not barred:** an inactive counterparty, a closed trade card, a bank account or till below zero.
- **Drafts reserve nothing.** The page shows "4,000.00 also in PV-0021 (draft)". The first voucher that is closed wins.

**Example, `Trade.WalletBothWays` —** one line puts 1,000.00 into a wallet, and another takes 300.00 from it for an
invoice. The text names the direct way to the same result.

**Two checks may ask instead of refusing.** Money that an invoice does not take can wait in a wallet. So for
`Trade.OverPayment` and `Trade.PaidBeforeInvoice` the server asks where to keep it, and then changes the lines itself
(spec 0037 §I.2):

| Question | The window says | With the answer, the server |
|---|---|---|
| `Trade.OverPayment` | "123-A owes 9,000.00 AED, and the lines settle 10,000.00 AED. Keep the other 1,000.00 AED in: [Wallet of PUR-0046 v]" | lowers the line to 9,000.00, and adds one that puts 1,000.00 into the wallet |
| `Trade.PaidBeforeInvoice` | "123-A counts from 10 Mar 2026, and the money moved on 1 Mar 2026. Until the invoice counts, keep the money in: [Wallet of PUR-0046 v]" | sends the whole line to the wallet |

**The answer** is `KeepIn` (§11.2). It names the wallet of the purchase or sale of the invoice, which is proposed, or
the own wallet of the supplier or customer. One answer holds for all invoices of the voucher that the question lists.

**When it asks, and when it refuses**

- **It asks only a user who may save the voucher,** because the answer changes its lines. Everybody else reads the
  refusal.
- **It asks only about money that moves.** Money that a line takes from a wallet lies in a wallet already, so such a
  line is refused.
- **On any other document the code is a refusal,** such as on a journal that settles more than is owed (§7.5).
- **An invoice that does not count yet** is asked about once, by `Trade.PaidBeforeInvoice`. What it owes does not matter
  then.

**What the server changes**

- **The lines that the request brings.** After "Save and close document" these are the lines on the page, with what the
  user has typed and not saved. Otherwise they are the stored ones.
- **The last line first,** when several lines pay the same invoice. A line that comes to 0.00 is taken out.
- **A line in another currency than the money** is split with its share: of 1,000.00 USD for 3,680.00 AED, a rest of
  100.00 USD has 368.00 AED. Both lines keep the currency of the invoice.

**What follows from an answer** stands in the same window. The posting rule asks (§6.2), and goes on at once as if the
proposal had been accepted. So the question "Deposit or prepayment invoice?" (§7.6) comes beside the first one.

**Which checks see the changed lines**

- **Those of §4.3 and §8 do.** They run in the rule after the answer, or in `JudgeAsync`.
- **An `IDocumentCheck` does not** (spec 0041 §6.1). It runs before the rule, and judges the lines as they were sent.
- **A check that must see what an answer adds** is a posting extension with `JudgeAsync` (spec 0049 §8.2).

**"Before closing"** lists both with the triangle of a question and the text of the first table, because a Save asks
nothing (spec 0042 §5.1).

**After the answer to `Trade.PaidBeforeInvoice`** the result notice has the link "Settle the invoice 123-A", one for
each invoice. It opens a voucher of the day from which the invoice counts, 10 March, with the supplier and the line P4
filled in.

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
2. **Candidates** are the invoices owed by or to the supplier or customer in the header, or only those of the trade card
   given. They must stand in the books on the day of the voucher. For others the page says "1 later invoice is left
   out."
3. **One currency.** The proposal takes the currency of the money when an invoice is owed in it, else the only one
   owed. When several others are owed, the page asks for one.
4. **Order.** The earliest due date comes first, an empty one counting as the invoice date. Then the invoice date
   decides, then the number.
5. **Each invoice takes what it owes** until the money is used up. The last one may get only a part.
6. **The rest** goes to one wallet: that of the trade card given, else the counterparty's own. It is in the currency of
   the money. For a trade card with another currency it is converted at the day's rate: 367.25 AED fills a wallet in USD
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
| 3,650.00 | 1,000.00 USD, worth 3,672.50 | 22.50 short: within both limits | in full |
| 36,000.00 | 10,000.00 USD, worth 36,725.00 | 725.00 short: 1.97%, but above 100.00 | a part, 9,802.59 USD |
| 3,900.00 | 1,000.00 USD, worth 3,672.50 | 227.50 over: above both | in full, and 227.50 for the wallet |
| 18,262.50 | five of 1,000.00 USD, each worth 3,672.50 | the fifth is 100.00 short: 2.72% of its value | four in full, and 972.77 USD of the fifth |
| 18,462.50 | the same five, worth 18,362.50 together | 100.00 over: 0.54%, within both limits | all five in full |

### 5.2 Wallet money for an invoice

A new invoice should first use the money that waits for it. `ProposeWallet` proposes what the invoice owes, in its
currency, from two wallets in this order:

1. **The wallet of its trade card,** also when an older invoice of the card is owed. The tab Wallet (§9.2) then names
   the older one.
2. **The own wallet,** when the counterparty has `UsesWalletAutomatically` (spec 0044 §8.1).

It works in memory, document by document (spec 0049 §4.2, point 3). So two invoices closed together never take the same
money.

**Example —** a new invoice of `SAL-0042` owes 420.00. The wallet of the sale holds 300.00, and the own wallet of Noor
Stores 500.00. Tellma proposes 300.00 from the first and, when Noor Stores has `UsesWalletAutomatically`, 120.00 from
the second.

## 6. Posting

### 6.1 Purposes and shapes

**Purposes.** A row of each of the five may have the conditions card and currency (spec 0046 §7.2).

| Purpose | Label | Section | The GL account asks for |
|---|---|---|---|
| `trade.payable` | Trade payables «ذمم الموردين» | Liability | `Card` of kind `gl.Supplier`, `InvoiceCard` |
| `trade.receivable` | Trade receivables «ذمم العملاء» | Asset | `Card` of kind `gl.Customer`, `InvoiceCard` |
| `trade.supplier-wallet` | Suppliers' wallets «محافظ الموردين» | Asset | `Card` of kind `gl.Supplier`; `PurchaseCard`, optional, splits the balance |
| `trade.customer-wallet` | Customers' wallets «محافظ العملاء» | Liability | `Card` of kind `gl.Customer`; `SalesCard`, optional, splits the balance |
| `trade.money` | Cash and bank «النقد والبنوك» | Asset, Liability | `Card` of kind `gl.BankAccount` or `gl.Till` |

The key of a label is `Purpose_` and the code, with `_` in place of the dot, such as `Purpose_trade_payable` (spec 0046
§2).

**Shapes.** The first two are those of the vouchers. The last two move money between an invoice and a wallet where no
voucher line does it: for the wallet lines of an invoice (§7.3), for any other release, as under a credit memo (§7.4),
and for money that returns (§8). The brackets name the purpose where the role does not: (payable) is `trade.payable`.

| Shape | Debit | Credit | On either side |
|---|---|---|---|
| `trade.payment` | `trade-settled` (payable), `trade-customer-wallet` | `money`, optional | `trade-supplier-wallet` |
| `trade.receipt` | `money`, optional | `trade-settled` (receivable), `trade-supplier-wallet` | `trade-customer-wallet` |
| `trade.supplier-wallet` | `trade-settled`, `trade-returned` (payable) | – | `trade-supplier-wallet`, `trade-released` (payable) |
| `trade.customer-wallet` | – | `trade-settled`, `trade-returned` (receivable) | `trade-customer-wallet`, `trade-released` (receivable) |

- **All four** have `.Exchanges()`.
- **Under the invoice itself** `trade-released` takes back what was settled. So it stays on the side of `trade-settled`
  as a negative amount (§7.3), and its slot has `MayBeNegative`.
- **Under a credit memo,** which is a document of its own, `trade-released` is an ordinary entry on the other side
  (§7.4).
- **Money that returns** (§8) is booked for another document, where every slot admits a negative amount (spec 0048
  §3.2).
- **In the last two** every slot may stay empty, because such a transaction may also only clear a value (§7.4).

**What an invoice card owes** is its balance on the GL accounts of `trade.payable` or `trade.receivable`, whichever
document booked it. It is billed − credited − settled, and the role of an entry says to which part the entry belongs:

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

- **Reading.** `Load` calls `ISettlement.Ask` (§7.1). The posting relies on every balance that it reads, so a change by
  somebody else is noticed (spec 0047 §6.4). A wallet is asked with `DaysFrom` the posting date, so that every later day
  is known (spec 0047 §11).
- **Money.** All lines that move money make one call of `Settle` (spec 0048 §10), with one entry for the whole
  `MoneyAmount`. Each wallet that money leaves has a call of its own.
- **What is settled** passes its balance as one `BalanceRow`: the rule adds up the rows of the roles (spec 0048 §6.4).
  So a part payment takes its share of the book value, and the last one the rest (spec 0048 §7.3).
- **A wallet that is filled** takes the day's rate, or the value of the wallet it comes from.
- **The answers of §4.3** are asked for and applied here, before the entries are worked out. So both rules have
  `Writes => ["Lines"]` (spec 0049 §3.2).
- **Lines.** An entry that settles an invoice, or fills or empties a wallet, names the line that it comes from
  (`Line = line`, spec 0047 §3.2). The entry of the money names none, because it belongs to all of them.
- **Each voucher** makes one transaction, the part `main`. `Reference`, `Text` and `IsProposed` are `Ignored` (spec 0049
  §5.2), so a change of them alone makes no entries.
- **Exchange.** The user types what the bank moved and what it settles, never a rate. Tellma adds the exchange lines at
  Save (spec 0048 §7).

**An empty share** (`MoneyAmount` of a line, §4.1) is filled in at Save:

- **The only empty share of the voucher** takes the money less all other shares, when the result differs from the value
  of the line's `Amount` by no more than the margin of §5.1. The other shares may be typed, in any currency.
- **Any other empty share** is filled at the day's rate, as when two are empty.

**Example —** `PV-0019` pays Gulf Paper LLC 4,160.00 from the bank account "Main AED". It settles invoice 88 of
1,000.00 USD, which stands in the books at 3,672.50, and invoice 91 of 480.00. The share of invoice 88 is left empty, so
Save fills in 4,160.00 − 480.00 = 3,680.00. That is 7.50 off its value, within the margin:

| Entry | Role | Debit | Credit |
|---|---|---:|---:|
| Trade payables, invoice 88, 1,000.00 USD | `trade-settled` | 3,672.50 | |
| Trade payables, invoice 91 | `trade-settled` | 480.00 | |
| Exchange loss, dealer's part, naming "Main AED" | `exchange-loss` | 7.50 | |
| Bank, "Main AED" | `money` | | 4,160.00 |

## 7. An invoice and its money

The vouchers of §4 are one way to settle. An invoice also settles by itself: when it is closed, it takes money that
waits in a wallet. When it is changed after it was paid, the money has to go somewhere. Every type of invoice gets this
behavior from the contracts below.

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

`FreedMoney<T>` has `Writes => ["WalletLines"]`. It proposes or changes wallet lines only while
`PostingContext.MayPropose` holds (spec 0049 §3.2), else it uses the stored ones. At Cancel it also clears a value that
is left without an amount (§7.4).

**What `Ask` reads,** all in one round:

- the balances of the invoice cards `By` GL account, currency and role;
- the balances of all wallets of the counterparty `By` trade card, GL account and currency. Each scope names the
  counterparty and one GL account of the wallets (§3.5), so the entries on its invoices are not read (spec 0047 §5);
- the rows of the cards;
- what the parts `wallet`, `own-wallet` and `returned` (§7.3, §7.4, §8) of each invoice hold, where, and from which day;
- the day and document of the first payment of each invoice;
- for `ClearRest` (below), which needs the kind of the gain or loss: the last payment of each invoice by another
  document. It is the one with the latest posting date and, among those of one day, the one posted last. When its entry
  `trade-settled` stands in an exchange, also:
  - the document date;
  - the currency of the entry `money` of that exchange;
  - the dealer: the card on the dealer's part of the exchange, else that of `money` when it is a bank account.

**The rule of an invoice,** `InvoicePostingRule<T> : PostingRule<T>`, calls `Ask` in its `Load`.

- **`Owe(TransactionBuilder, T, PostingContext)`** bills the card. Until the first closing opens the card, the draft
  entry has `IsOwnInvoice` (spec 0047 §3.3).
- **A value without an amount.** An invoice in a foreign currency can end with nothing owed in that currency, while a
  book value is left. `Owe` then calls `ClearRest` (spec 0048 §6.5), which books this value as an exchange gain or loss.
  - **Example —** an invoice of 1,000.00 EUR was closed at 4.05, and a payment took 4,050.00 from it. Its rate is
    replaced, and it is closed again at 4.15, which makes 4,150.00. No EUR is owed, but 100.00 would stay. `ClearRest`
    clears it with Dr Trade payables 100.00 and Cr Exchange gain 100.00, both 0.00 EUR.
  - **The same happens** when a journal revalued an unpaid invoice, and the invoice is then lowered to nothing.
  - **What it gets.** `Owe` passes the sum of what other documents have on the invoice, payments and credit memos among
    them, less what is released. As `last` it passes the last payment, or null when that one changed no currency. From
    it the builder works out the kind of the gain or loss.
- **`Owe` and `FreeExcess`** pass what they take as one `BalanceRow` too, added up over the roles (§6.2).

### 7.2 The card follows its voucher

An invoice is corrected in place (spec 0049 §5), so its card has to follow. `OwnInvoiceCard<T>`, an
`IEnlists<InvoiceCard>`, writes the card in `PrepareAsync` (spec 0049 §3.2).

| When | The card |
|---|---|
| The invoice is closed for the first time | is opened |
| It is closed again, with the same counterparty, trade card and currency | takes the new number, mark and dates |
| It is closed again, and one of these has changed | is canceled, and a new one opened |
| It is canceled | is canceled |

**The order of writing** is the same when a new invoice is saved and closed in one step:

1. a trade card that the invoice opens, because the invoice refers to it (spec 0053 §3);
2. the invoice, with `InvoiceCardId` empty;
3. its number;
4. the invoice card, which refers to the invoice;
5. one `UPDATE` of `InvoiceCardId`;
6. the entries.

**How the card gets its values**

- **The number of a sale** is drawn in the transaction. One statement copies it to `Number`, `NumberKey` and `Code`,
  followed by `batch.Relist<InvoiceCard>(ids)` (spec 0037 §C.3).
- **Server-owned columns.** `OwnInvoiceCard<T>` supplies `Code` and `IsCanceled`.
- **Errors.** `MapPath` leads an error at `Number` or `PartMark` to `PaperNumber` or `PartMark` of the invoice.
- **`MovementTypeId`** is the type that all lines of a purchase invoice propose for its payment (spec 0054 §4.3). It is
  empty when they differ, or when it is the default of a payment voucher (§4.1). Sales and prepayment invoices have
  none.
  - `BilledPosting<T>` writes it with the entries (`AddRows`).
  - A payment that was closed before keeps its type.

**Refused** are a new invoice on a closed trade card (`Trade.CardClosed`), and what spec 0053 §9.2 refuses.

**When a paid invoice gets** another counterparty, currency or trade card, its money goes one of two ways:

- **Another counterparty or currency:** the money stays behind, with the counterparty and in the currency of the old
  invoice card. When `INV-0023` moves to another customer, the 1,050.00 that Noor Stores paid goes to the wallet of the
  old sale, in the part `wallet:<id of the old card>`.
- **Another trade card of the same counterparty:** the money follows. The 1,050.00 goes to the wallet of the new sale
  and, in the same step, to the invoice. It stays paid, and the window of `Trade.WalletLines` shows it (§7.3).

### 7.3 Wallet lines on an invoice

An invoice has wallet lines of its own. Each says that the invoice takes money from a wallet, or releases money to it.
The entries stand under the invoice, so nobody has to enter a payment or a receipt voucher.

`WalletLineEntity : DocumentLineEntity` has `Wallet` varchar(12), `Amount` decimal(19,4) and `IsProposed` bit, all
required.

| Amount | Sale | Purchase | Part |
|---|---|---|---|
| 300: takes from the wallet | Dr Customer wallets 300, Cr Trade receivables 300 | Dr Trade payables 300, Cr Supplier wallets 300 | `wallet`; `own-wallet` for the own one |
| −210: releases to it | Cr Trade receivables (210), Cr Customer wallets 210 | Dr Trade payables (210), Dr Supplier wallets 210 | the same |

**Who fills them in**

- **Tellma proposes them** (§5.2, §7.4) whenever a draft is saved or closed.
- **On an invoice that is open for changes** it does so only when total, counterparty, trade card or currency differs
  from the last closed version, or on "Propose again". So a file added to an old unpaid invoice takes no money from a
  wallet.
- **What the user typed or changed stays.** Taking a line off leaves one with amount 0 and `IsProposed = false`. It
  makes no entry, and only "Propose again" replaces it.
- **One line per wallet,** all of one sign. A change of counterparty, trade card or currency drops them all.
- **A copy starts without them** (`[NotCopied]`, §2.2).

**What the entries say.** Each entry of a wallet line names that line (`Line = line`).

**On which day they count**

- **A line that takes** counts on the first day from which the wallet always holds the amount, but never before the
  posting date of the invoice. A deposit of 3 April pays an invoice of 28 March on 3 April.
- **A line that releases** counts on the later of the posting date of the invoice and the last payment on it.
- **A closed month** moves either day to the next open one, after the user agrees (spec 0049 §4.3).
- **The event date** (spec 0047 §1) is the document date or the day of the money, whichever is later: 3 April in the
  example. A closed month does not move it. The same holds for money that a credit memo frees (§7.4), and for money that
  returns (§8).

**What Tellma asks.** No money moves between an invoice and a wallet before the user has seen it. A Save shows it in the
tab Wallet. Where no Save has, a question does (spec 0037 §I.2):

| Question | It comes | The answer |
|---|---|---|
| `Trade.WalletLines`: the invoice takes money from wallets | on closing, when the amounts are not those that the last Save showed | `TakeFromWallets`: an amount for each of the two wallets, where 0 takes nothing |
| `Trade.FreedMoney`: the invoice releases money of payments | on closing, when the amount is not the one that the last Save showed; on Cancel always | `KeepIn`: the wallet of the card, or the own one |

- **The server makes the lines** from the answer. A line left as proposed keeps `IsProposed`, and a changed one counts
  as typed. So the books always tell what Tellma did by itself. A yes without a value takes the proposal.
- **What is proposed.** `Trade.WalletLines` proposes the amounts of §5.2, and `Trade.FreedMoney` the wallet of the trade
  card. Whoever may close or cancel the invoice may accept the proposal.
- **Another answer changes the invoice,** so it needs the right to save it: other amounts in `Trade.WalletLines`, or
  another wallet in `Trade.FreedMoney`. The argument `mayChange` tells the window whether the user has this right.
  Without it, the window shows the proposal as text, and the user says yes or goes back. A request that sends another
  answer all the same is refused with 403, which names `Save`.
- **On Cancel** `Trade.FreedMoney` has other words than on closing (§9.2), and its argument `onCancel` says so.
- **"Before closing"** lists neither question, because the Save that brings the list has just shown the lines.

**Example —** `INV-0023` of 1,050.00 is paid. Farah lowers it to 840.00, and presses "Save and close document" at once.
No Save has shown her where the 210.00 goes, so she is asked:

```mermaid
sequenceDiagram
    participant P as Page
    participant S as Server
    participant D as Database
    P->>S: save and close, 840 in place of 1,050
    S->>D: read what is owed and held
    S-->>P: 409, keep 210 in the wallet of SAL-0042?
    P->>S: the same, with the wallet that she chose
    S->>S: make the wallet line of (210)
    S->>D: lock, compare
    alt somebody else moved a figure
        S->>D: start again with the new figures
    else nothing moved
        S->>D: write invoice, lines, entries
        S-->>P: closed
    end
```

### 7.4 A paid invoice is lowered, credited or canceled

The payment stays as it is, so it keeps its match with the bank. What the invoice does not need goes to a wallet. The
entries stand under the invoice and are made in the same step, in this order:

1. **Wallet money** goes back first, as far as the invoice does not need it: to the own wallet before the card's,
   whatever is chosen for the rest. Typed lines are lowered too.
2. **Money of payments** goes then: **released** = payments − (billed − credited), when above zero. §6.1 says what
   counts as billed and as credited.

In both steps, what another document has released already, such as a credit memo, is taken off.

**Example —** 1,050.00 is paid with 300.00 from the own wallet and 750.00 by bank. When the invoice is lowered to
900.00, 150.00 goes back to the own wallet, and nothing is released. When it is lowered to 600.00, all 300.00 goes back,
and 150.00 is released to the wallet of the sale.

- **Money that goes back to the own wallet.** The page says: "500.00 goes back to the own wallet it came from." A
  voucher can move it to another wallet afterwards (P5, R5).
- **When another document frees the money,** such as a credit memo, it books the entries for itself, in the same order.
  `FreeExcess` puts what goes back to the own wallet into the part `own-wallet`. All else goes into the part that
  `partKey` names, also money of payments for which the own wallet is chosen.
  - **Both parts have ordinary entries,** with the role `trade-released` on the invoice: on a sale Dr Trade receivables,
    Cr Customer wallets; on a purchase Dr Supplier wallets, Cr Trade payables.
  - **Both parts count** on the posting date of the memo, or on the day of the last money on the invoice, from a payment
    or a wallet, when that is later. For a closed month and the event date see §7.3.
  - **Example —** an invoice of 10 March is paid on 20 March. A memo dated 12 March is closed on 25 March. The money
    that it frees lies in the wallet from 20 March on, because on 12 March it had not come yet.

**Example —** `INV-0023` of 10 March 2026, 1,050.00, is paid the same day with `RV-0007`, and later lowered to 840.00.
Released are 1,050.00 − 840.00 = 210.00:

| Transaction | Trade receivables | Customer wallets |
|---|---:|---:|
| `INV-0023`, part `main`: closed, then taken back and booked anew | Dr 1,050, (1,050), 840 | |
| `RV-0007` | Cr 1,050 | |
| `INV-0023`, part `wallet` | Cr (210) | Cr 210 |
| **Balance** | **0** | **Cr 210** |

**Other cases**

- **Canceled instead.** `main` and the lines that took money are taken back. `wallet` releases the whole payment: Cr
  Trade receivables (1,050), Cr Customer wallets 1,050.
- **Credited instead.** An invoice of 10,000 with 9,600 paid gets a credit memo of 1,000. It needs 9,000, so 600 goes to
  the wallet, under the memo: Dr Trade receivables 600, Cr Customer wallets 600.
- **Raised again** to 1,050. The release, typed or not, goes back as far as the wallet holds it. The invoice owes the
  rest.
- **Paid from both, and credited.** The invoice of the first example, paid with 300 from the own wallet and 750 by bank,
  gets a credit memo of 450. So it needs 600. Under the memo the part `own-wallet` gives back 300: Dr Trade receivables
  300, Cr Customer wallets 300. The part `wallet` releases 150 in the same way.
- **In a foreign currency** the amount leaves at its value on the invoice. 1,000.00 EUR at 4.00 is paid and lowered to
  800.00 EUR: 200.00 EUR with 800.00 AED goes to the wallet.
- **Revalued and then canceled.** An unpaid invoice of 1,000.00 EUR at 4.00 was revalued to 4,030.00 by a journal.
  Cancel takes back its own 4,000.00, so 30.00 without an amount would stay. The part `wallet` clears it with
  `ClearRest`: Dr Trade payables 30.00, Cr Exchange gain `Realized` 30.00, both 0.00 EUR.

### 7.5 One limit for every document

The checks of §4.3 run on the two vouchers. But a credit memo, a purchase paid on the spot or a manual journal may name
an invoice card or a wallet too. So the extension `SettlementLimits<T>` runs at Save, Close and Cancel of every
`PostingDocumentEntity`. A Save only lists what it finds. The limit has two parts:

1. An invoice card never owes less than zero, and what is settled on it is never less than zero either. Both are judged
   on the sum of all its entries, whatever their dates.
2. A wallet is judged day by day: it is never below zero at the end of a day, from the first day that the document
   changes.

- **What it checks:** the invoice cards and wallets that the new and the standing entries name. It asks for a wallet by
  counterparty and GL account, as `Ask` does (§7.1).
- **How it refuses:** in `JudgeAsync`, with the code of §4.3 or §8. It never asks. On the two vouchers the rule has
  asked before it runs (§6.2).
- **All balances are relied on,** so the later of two users is worked out again (spec 0047 §6.4).

**Example —** forty journals of 10.00 on an invoice of 100.00 are closed at once. Ten succeed, and thirty are refused.
Of forty payment vouchers, ten succeed too. The users of the other thirty are asked to keep the money in a wallet
(§4.3).

**The extension also writes the mark `ExpectsMore`** (§3.3) of each trade card that the document touches, in `AddRows`,
at Close and at Cancel.

### 7.6 Deposit or prepayment invoice

Money that a customer pays ahead for a sale can wait in the wallet as a *deposit*, or get a *prepayment invoice*, with
tax. Which one is right depends on the tax law, so the user is asked.

The question is off, until a type is registered with `InvoiceDocument<T, TRule>(prepayment: TradeSide.Sale)` (spec 0055
§8). Then closing asks `Trade.DepositOrInvoice`: "Deposit or prepayment invoice? 8,418.00 AED for SAL-0042 of Noor
Stores."

**When it comes**

- **More money for a sale:** a document puts more into the wallet of a sale than its last closed version did, by a line
  R2 or R5, or by a release under an invoice or a credit memo. The question never comes for an own wallet or a supplier.
- **It goes away** while an answer above it in the window keeps the money in the own wallet: that to
  `Trade.OverPayment`, `Trade.PaidBeforeInvoice` or `Trade.FreedMoney`. The server judges the lines as answered, so it
  does not ask then either.
- **A Save lists it** under "Before closing", with the text above.

**What the user may choose**

- **"Deposit"** is proposed. Under it stands the text `Trade_DepositNote`. It is empty until a distribution fills it
  (`Rewordings`, spec 0037 Part V) with what its tax law asks.
- **"Prepayment invoice"** closes the document too. The result notice then has the link "Prepayment invoice for
  SAL-0042". It opens a new prepayment invoice with sale, currency, day of the money and the whole amount, tax included.
  The user may lower it. When that invoice is closed, it takes the money from the wallet (§5.2); a rest is a deposit.
- **Several sales** in one operation have a choice each, and each prepayment invoice has its link.

**To the server it is a plain warning:** either choice says yes to the sales and amounts that it names. Which one it was
is neither sent nor stored. The window alone knows it, and adds the link once the document is closed (`addLink`, spec
0037 §I.3).

## 8. A payment is changed or canceled

An invoice that loses its payment is owed again, with its old due date. The window of Cancel says so, in the place
`cancel.note` (spec 0042 §7.3): "The invoices are owed again." But the money may have moved on since: released to a
wallet, and used for another invoice. So the outcome depends on where it is:

| The money | The payment is closed again, or canceled |
|---|---|
| pays an invoice that has released none of it, or lies in a wallet that holds enough without it on every day from then on | goes through |
| lies in a wallet that would fall below zero without it on some day from then on | refused with `Trade.WalletUsed`, naming the documents that took money from the wallet from that day on |
| paid an invoice that has released part of it since | what is needed returns from the wallet; refused in the same way when the wallet holds too little |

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
- **Booked for the invoice.** The payment corrects what the invoice released. So `RV-0007` books the transaction for
  `INV-0023` (spec 0049 §6), which is neither opened nor reversed. The invoice shows it in its tab Entries, under "By
  other documents". It is the same when a credit memo released the money, because the money comes back to the invoice.
- **On the same side.** What is taken back from the wallet is a negative amount: Cr Customer wallets (210). What the
  invoice gets is an ordinary entry: Cr Trade receivables 210. On a purchase both are debits.
- **Its part** is `returned:<id of the invoice card>`. It names no line, because it may take back several releases. The
  extension `ReturnedMoney<T>` makes it, with `Adjusts => [typeof(PostingDocumentEntity)]`. Every type that opens no
  invoice card has this extension.

**One payment.** `RV-0007` is canceled:

| Transaction | Bank | Trade receivables | Customer wallets |
|---|---:|---:|---:|
| `RV-0007`, part `main`, taken back | Dr (1,050) | Cr (1,050) | |
| booked by `RV-0007` for `INV-0023`, part `returned:…` | | Cr 210 | Cr (210) |

The wallet is empty, and `INV-0023` owes 840.

**Two payments.** 1,050 is paid on 12 March and on 20 March, and lowered to 840. The 210 is released on 20 March, the
day of the last payment (§7.3). Then one of the two payments is canceled:

| Paid on 12 and 20 March | Canceled | Remaining money | More than the 840 | Returned | Owed |
|---|---|---:|---:|---:|---:|
| 600 and 450 | the 450 | 600 | 0 | 210 | 240 |
| 600 and 450 | the 600 | 450 | 0 | 210 | 390 |
| 900 and 150 | the 150 | 900 | 60 | 210 − 60 = 150 | 0 |

- **In the second row** the 600 is taken back on 12 March. But the 210 returns on 20 March, because the wallet holds it
  only from that day on.
- **In the last row** the remaining 900 is still 60 more than the invoice needs. So 60 stays in the wallet, and nothing
  is owed.

**Used money.** `INV-0035` took 300.00 of the 500.00 of `RV-0009`. Farah cancels the receipt: "INV-0035 uses 300.00 of
this money. Take the wallet line out of it first."

**Credit memos.** When an invoice loses its payment, `Trade.CreditMemosOnInvoice` warns: "INV-0023 is owed again. Check
its credit memo SCM-0004." Tellma does not change the memo.

## 9. Pages

| Page | Section, order | Notes |
|---|---|---|
| Payment vouchers; Receipt vouchers | `financials` 12; 13 | columns and filters: supplier/customer, bank or till; column Amount. The filter Invoice finds a voucher by any of its lines, as in `any(Lines, InvoiceCardId = 812)` (spec 0037 §B.3). |
| Invoice cards | `financials` 14 | §9.3; no New |
| Customer ageing; Supplier ageing | `financials` 70; 71 | §10 |
| Purchase cards; Sales cards | `purchasing` 10; `selling` 10 | spec 0053 §10.1 |

### 9.1 A voucher at 1200 px

The payment of the example in §6.2:

```text
Payment vouchers / PV-0019  [Draft]  [Save] [Save and close document] [Cancel]
| Document date * 12 Mar 2026  Supplier/customer S0007 …  | Before closing: ready
| Paid from Main AED           Amount paid 4,160.00 AED   | Wallets: Own 200.00 AED
| Changed by -                 Reference -                |
| Movement type Payments to suppliers                     |
| Invoices 2 | Wallets | Entries | Files | …
|  #  From   Invoice  Due          Owed          Settled       Share, AED
|  1  Money  88       20 Mar 2026  1,000.00 USD  1,000.00 USD    3,680.00
|  2  Money  91       31 Mar 2026    480.00 AED    480.00 AED      480.00
|            Credited 200.00 by PCM-0004
|  3  …
| [Propose] [Choose invoices…]                 Shares 4,160.00  Left 0.00
|  Made by Tellma: Exchange variance loss, dealer's part · Main AED  7.50
```

**Header and lines**

- **A receipt** has "Received in" and "Amount received". Without money in a wallet the aside says "No money is waiting."
- **The supplier or customer** stands in the header alone, and decides which tabs show (§4.2). A payment to a supplier
  has no tab Paid back.
- **`Text` has no column.** It stands in the form of the line (spec 0042 §3.4).
- **The tab Wallets** has the columns From, Into the wallet, Amount, Share. **Paid back** has From the wallet, It holds,
  Amount, Share. Share shows while a line has another currency than the money.
- **Owed** does not count this voucher, even when it is closed.
- **Choose invoices…** lists the invoices of the supplier or customer: invoice, date, due and owed in the order of §5.1,
  200 at a time, with a search by number. Without any it says "Nothing is owed."
- **The empty tab** says "Choose the invoices that this money pays." (spec 0042 §3.5).

**Totals under the lines** stand in every tab, also in one that a distribution adds (§2.1):

- **Shares** is the sum of the shares of all lines of the voucher that move money. **Left** is the money less Shares.
  While no line moves money, both are left out.
- **The dealer's part** follows in the tab of its line, loss and gain apart, under the heading of its kind (spec 0048
  §7.1). It is an entry and no line. The difference that a change of the rate made stands only in the tab Entries, which
  names the GL account.
- **`injectTmSettlementTotals()`** of `@tellma/module-trade/payments` returns the function for `totals` that works all
  this out. It answers with the rows of `TmChildTotal` (spec 0037 §P.3).
- **When they change.** Shares and Left follow each edit. The dealer's part is that of the last Save, read from the
  entries of the voucher (spec 0049 §7) by the line that each names.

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
the right to entries (§11.1).

**Below 768 px** a line is one row with two lines of text, and the last row, "New line", opens the form of a new one
(spec 0042 §3.4).

| Row of | First line | Second line |
|---|---|---|
| Invoices | from, invoice; settled | due, owed, share |
| Wallets | wallet that is filled; amount | from, share |
| Paid back | wallet; amount | what it holds, share |
| Tab Wallet of an invoice | wallet; taken | it holds, left in it |

### 9.2 The tab Wallet of an invoice

The tab shows the wallet lines of §7.3. It fills the place `tabs` (spec 0042 §7.3) of every type that has wallet lines,
those of a distribution included. The five questions on where money waits (§11.2) share one component, `wallet-money`,
because the answer to one may settle another:

```ts
// in tmTradeFeature()
places: [{ place: 'tabs', on: (type) => type.children.some((child) => child.name === 'WalletLines'), id: 'wallet',
  order: 5, labelKey: 'Trade_Wallet', collection: 'WalletLines', create: true, load: () => import('./wallet-tab') }],
questions: tmQuestions([{ load: () => import('./wallet-money'), codes: ['Trade.OverPayment', 'Trade.PaidBeforeInvoice',
  'Trade.WalletLines', 'Trade.FreedMoney', 'Trade.DepositOrInvoice'] }]),
```

The same list has the windows of the codes of specs 0053 to 0055, such as those of spec 0053 §11.

**The tab**

- **A row for each wallet that holds money** has Wallet, It holds, Taken and Left in it, with the mark "Proposed".
- **Below** stand "Taken from wallets", "Left to pay" and "Propose again".
- **Empty:** "Noor Stores has no money waiting in AED."

**The window** shows what the server asks, from top to bottom: where to keep money, what an invoice takes, and last
"Deposit or prepayment invoice?". The questions on an invoice have their own words for a purchase:

| Question | On a sale | On a purchase |
|---|---|---|
| `Trade.FreedMoney`, on closing | Noor Stores has paid 210.00 AED more than INV-0023 needs. Keep it in: [Wallet of SAL-0042 v] | Gulf Paper LLC was paid 210.00 AED more than PI-0044 needs. Keep it in: [Wallet of PUR-0046 v] |
| The same, on Cancel (`onCancel`) | 1,050.00 AED was paid on INV-0023. Where should it wait? [Wallet of SAL-0042 v] | 1,050.00 AED was paid on PI-0044. Where should it wait? [Wallet of PUR-0046 v] |
| The same, when the user may not change the wallet (`mayChange` is false) | 210.00 AED of the money paid on INV-0023 will wait in this wallet: Wallet of SAL-0042 | 210.00 AED of the money paid on PI-0044 will wait in this wallet: Wallet of PUR-0046 |
| `Trade.WalletLines` | INV-0041 takes this money of Noor Stores: | PI-0044 takes this money that waits at Gulf Paper LLC: |

- **Where to keep money** is one choice: the wallet of the card, or the own one. To split an amount, the user goes back
  and types two lines in the tab.
- **What an invoice takes** is a table of its wallets: Wallet, It holds, and Taken, which can be changed.
- **Without the right to save the document** (`mayChange`, §7.3) the wallet and the amounts are text. For
  `Trade.FreedMoney` the third text of the table then stands on closing and on Cancel alike.
- **In Arabic** the second text of `Trade.FreedMoney` is «سُدّد 1,050.00 AED عن INV-0023. أين يُحفظ؟», and the third
  «سيُحفظ 210.00 AED مما سُدّد عن INV-0023 في هذه المحفظة:».
- **While the own wallet is chosen,** the component leaves out "Deposit or prepayment invoice?" for that money (§7.6).
- **Links.** Once the operation has succeeded, the component adds "Settle the invoice 123-A" (§4.3) and "Prepayment
  invoice for SAL-0042" (§7.6) to the result notice (`addLink`, spec 0037 §I.3). After closing from a list they stand in
  the window with the result.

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
- **Each document** with day and kind, its amount under Billed, Credited or Settled, and what was owed after it. Below
  them stand the documents with pending changes, under "Pending changes, not counted".
- **Its facts:** counterparty, trade card, number, part mark, both dates, currency, prepayment invoice or not, and the
  document, with links to its statement (spec 0051 §6.3) and to the ageing.
- **A notice** when it applies: "This invoice is canceled. Nothing is owed on it." or "The invoice is open for changes.
  The amounts are those of its last closed version."

**The list of invoice cards** has the tabs Purchases, Sales and Canceled, the latest invoice date first. It shows no
amount and no state (spec 0044 §13.1).

- **Columns:** code, counterparty, invoice date, due date, currency, trade card and document. Sales has the mark
  "Prepayment" in place of the document, Canceled the kind in place of the trade card.
- **Filters:** counterparty, trade card, invoice date, due up to, currency, prepayment invoices only.
- **Below 768 px:** code and counterparty; trade card and due date; currency.
- **Empty,** below "Nothing here yet" (spec 0030 §5.3): "Closing an invoice opens its card."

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
- **What a button does.** It opens a voucher of today, with the supplier or customer and a first line filled in. On both
  vouchers a link may set `CounterpartyId`, `DocumentDate` and `Lines` (`createValues`, spec 0037 §P.2). "Settle the
  invoice" (§4.3) sets the date, and the `defaults` of the vouchers keep it:
  `documentDate: values.documentDate ?? today`.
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
| `settlement-position/get` | `gl.LedgerLine` × `Read`, and `Read` on the card | a counterparty or a trade card → the box of §9.3, `isPartial`, `someHidden` |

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
// IsDraft: a pending change, read from the draft entries of the document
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
| `ShowPending` | false | the switch "Show pending changes": splits Owed into three columns (below) |

**Classes** count the days from the due date to `AsOf`, or from the invoice date when there is no due date: not yet due
(0 or less), 1–30, 31–60, 61–90, over 90.

**The columns** stand in this order:

1. the customer or supplier, and by invoice also its invoices, each in a row below it;
2. by invoice, Due and Days late, and for a single counterparty the invoice date before them;
3. the classes;
4. Owed. With `ShowPending` three columns stand in its place: In the books, Pending changes, With pending changes;
5. In wallets, and "Value in AED", which is the book value of Owed.

**Example —** Noor Stores owes two invoices on 31 October 2026:

| Invoice | Due | Owed | Days late | Class |
|---|---|---:|---:|---|
| `INV-0127` | 10 October | 1,050.00 | 21 | 1–30 |
| `INV-0102` | 2 July | 2,100.00 | 121 | over 90 |

Its row has 1,050.00 in 1–30, 2,100.00 in over 90, and 3,150.00 in Owed.

**Rows and totals**

- **Per currency** each counterparty has a row, even when it has only pending changes or only money in wallets. A report
  without rows says "Nothing is owed on this day." in a line of the table.
- **Totals come first:** the total of a currency above its counterparties, and above everything "Value in AED" of all
  currencies, the only figure added across them. Money in wallets has no age and is not taken off.
- **An invoice that is paid, but dated after `AsOf`,** is left out, with the notice "INV-0131 is paid ahead: 1,050.00."
- **Order:** currency, the functional one first; name and id of the counterparty; due date; id of the invoice card.
- **Below 768 px** the first line has name or invoice and Owed, the second Due and Days late (`Narrow`, spec 0037 §M.2).

**Pending changes** are what the draft entries would change in Owed (spec 0051 §3.4). Without the switch the report
counts the books alone.

| Invoice | In the books | Pending changes | With pending changes |
|---|---:|---:|---:|
| a new draft of 2,100.00 | 0.00 | 2,100.00 | 2,100.00 |
| 1,050.00, open for changes and not changed yet | 1,050.00 | 0.00 | 1,050.00 |
| the same, lowered to 840.00 | 1,050.00 | (210.00) | 840.00 |

- **The draft of a receipt** is negative, on the row of its invoice.
- **An invoice that was never closed** has no card. By invoice, its pending changes stand in one row "Not closed yet"
  for each counterparty.
- **The classes and "Value in AED"** count the books alone, also with the switch.
- **The books count, never the state.** An invoice that is open for changes is owed as before, until it is closed again.
- **The notices** come from `IPendingChanges.Notices` (spec 0051 §3.7), in the batch of the report:
  - "Includes 1 document open for changes", whatever the switch, when the report counts entries that such a document
    booked;
  - with the switch, how many documents have pending changes, and how many have unfinished entries that are not counted.
    This last number is that of the whole company, also in the report of a single counterparty.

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

- **Figures follow the right to entries,** `gl.LedgerLine` × `Read` (spec 0047 §12). The box, the standing of an invoice
  card and the ageing (`batch.Where<LedgerLine>`, spec 0037 §M.4) count only entries that the reader may see, with the
  notice "… covers only the entries you may see." Without that right they are not there.
- **One exception:** whoever may save a voucher, an invoice or a credit memo sees there what its invoices owe, what its
  counterparty's wallets hold, and the answers of `propose` and `invoices-owed`.
- **Hidden cards** are left out everywhere, with "Some invoices are hidden from you."
- **A document** is named only to a user who may read it. The others are a count and a sum:
  "2 documents that you may not open use 700.00."
- **Assistants** propose, save drafts and read both reports. Only people close, open and cancel (spec 0041 §10).

### 11.2 Other codes

These come beside the table of §4.3. The codes there are 422, also when they come from the wallet lines of an invoice,
but for the two that may ask.

**Refusals, 422**

| Code | When | Arguments | The user reads |
|---|---|---|---|
| `Trade.WalletUsed` | §8 | `documents`, `more`, `amount` | §8, §11.1 |
| `Trade.InvoiceNumberTaken` | §3.2; spec 0053 §6 | `number`, `documents`, `more`, `nextMark`; when the index refuses, only `properties` | spec 0053 §6 |
| `Trade.CardCurrencyInUse` | §3.4 | `currencies` | This card already has invoices, contracts or money in EUR. |
| `Trade.CardClosed` | §7.2; spec 0053 §3 | `card` | SAL-0042 is closed. Reopen it, or choose another one. |
| `Trade.WalletLinesMixed` | lines of both signs | | Take money from wallets or return it, not both. |
| `Trade.ReleaseTooSmall` | typed lines release less than §7.4 needs | `needed`, `amount` | At least 210.00 must go back to a wallet. The lines have 150.00. |

**Asked first, 409.** Four are questions with a typed answer (spec 0037 §I.2), and the others plain warnings.

| Code | When | Arguments | Answer | The user reads |
|---|---|---|---|---|
| `Trade.OverPayment`; `Trade.PaidBeforeInvoice` | §4.3, once for a voucher | `side`, `counterparty`, `invoices`: of each `invoice`, `tradeCard`, `currency`, `amount`, and `open` or `from` | `KeepIn` | §4.3 |
| `Trade.WalletLines` | §7.3 | `side`, `counterparty`, `tradeCard`, `invoice`, `currency`, `wallets`: of each `wallet` and `held`, `mayChange` | `TakeFromWallets` | §9.2 |
| `Trade.FreedMoney` | §7.3; spec 0055 §6.4 | `side`, `counterparty`, `tradeCard`, `invoice`, `currency`, `amount`, `mayChange`, `onCancel` | `KeepIn` | §9.2 |
| `Trade.DepositOrInvoice` | §7.6 | `counterparty`, `tradeCard`, `currency`, `amount`, `date` | a yes | §7.6 |
| `Trade.InvoiceAfterPayment` | an invoice is dated after a payment on it | `invoice`, `date`, `paidOn`, `document` | a yes | PV-0014 paid this invoice on 2 Dec 2026. Its date is now 10 Dec 2026, which is later. Is the date right? |
| `Trade.CreditMemosOnInvoice` | §8 | `invoice`, `documents`, `more` | a yes | §8 |
| `Trade.MovementTypesDiffer` | §4.3; spec 0054 §8.5 | `type`, `currency`, `amount`, `lines` | a yes | §4.3 |

```csharp
// where money waits: in the wallet of the purchase or sale, or in the own one
public sealed record KeepIn([property: Required] WalletKind? Wallet);
// what an invoice takes from each of its two wallets; 0 = nothing
public sealed record TakeFromWallets([property: Required, Range(0, 1e15)] decimal? CardWallet,
    [property: Required, Range(0, 1e15)] decimal? OwnWallet);
```

- **The first five codes have all that their window needs** for its words and links. In a list it has no page to read
  from (spec 0037 §I.3).
  - `side` chooses the words for a sale or a purchase (§9.2), and the voucher that "Settle the invoice" opens.
  - `counterparty`, `tradeCard` and `invoice` each hold `id`, `code` and `name`.
  - What closing is still to create has neither `id` nor `code`. The text then says "This invoice", or names the new
    trade card.
- **`amount` in `Trade.FreedMoney`** is the money of payments, step 2 of §7.4. For what goes back to the wallet it came
  from there is nothing to choose.
- **`onCancel` in `Trade.FreedMoney`** is true when the invoice is being canceled, and false when a document is closed.
- **`Trade.InvoiceAfterPayment`** says "A voucher" in place of a code that is hidden from the user.
- **`date` in `Trade.DepositOrInvoice`** is the day of the money, for the supply date of the prepayment invoice behind
  the link.

## 12. Performance, options, startup

### 12.1 Performance

Measured with 10 million entries, 3 million of them on 1 million invoice cards, and with warm caches. Targets are the
95th percentile.

| Operation | Round trips | Target |
|---|---|---|
| Each operation of §9.4 and the extra `settlement`: a counterparty with 5,000 invoices owed, 100,000 entries | 1 | 150 ms |
| Close a voucher of 1 line, or an invoice with wallet lines | 3 | 150 ms |
| The same two, for a counterparty with 2 million entries on invoices, such as one customer card for all counter sales | 3 | 150 ms |
| Close a voucher of 20 lines | 3 | 250 ms |
| Close 100 vouchers | 3 | 3 s |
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

**Counter** of the meter `Tellma.Module.Trade`: `tellma.trade.refusals` by `code`, at Close.

## 13. Testing

**Unit**

- The keys of §3.2, and every kind on both vouchers, with a supplier and with a customer in the header.
- The classes of the ageing at 0, 1, 30, 31, 60, 61, 90 and 91 days.
- §5.1 with equal due dates, a later invoice, two currencies, a wallet as source, and typed lines.
- The margins: 1.9% and 2.1% of 1,000.00 USD, and 100.00 and 100.01 AED on 10,000.00 USD, short and over, on both
  vouchers; 100.00 AED short and over on five invoices of 1,000.00 USD.
- An empty share (§6.2): one beside a typed share in another currency, one whose rest is beyond the margin, and two.

**Conformance:** both vouchers and `acme.DemoInvoice` pass `PostingDocumentConformanceTests<T>` (spec 0049 §13), and
their pages `tmDocumentPageSuite` (spec 0042 §14). `InvoiceDocumentConformanceTests<T>` adds §7.2, §7.4 and §8 for every
type of `InvoiceDocument`, and:

- A new invoice is saved and closed in one step, and `Trade.WalletLines` is answered in it: a line left as proposed is
  stored with `IsProposed`, a changed one without, and an amount of 0 stays off.
- Two new invoices are closed together, with a wallet that covers the first.
- A paid invoice is lowered, and `Trade.FreedMoney` is answered with the own wallet, with a yes alone, and once more
  after another user moved a figure.
- `Trade.FreedMoney` has `onCancel` when a paid invoice is canceled, and not when it is lowered. The window has the
  three texts of §9.2, for a sale and for a purchase.
- A loaded invoice is paid. An invoice that a journal cleared cannot be paid, and is then lowered.
- An old unpaid invoice is opened, gets a file and is closed again, with 500 in the wallet: no line, no question, no
  entry.

**Integration,** with `acme.DemoInvoice` on both sides

- Every example, each code and each row of §8, in AED and EUR, in an open and a closed month.
- A line taken off stays off, and its money pays an older invoice. Then the receipt behind it is canceled.
- 1,050 paid with 900 and 150 and lowered to 840: canceling the 150 returns 150.
- The money that returns (§8) is booked for the invoice, as negative amounts on the side of the wallet, on a sale and on
  a purchase. The invoice keeps its version, and lists the entries under "By other documents".
- A wallet gets 500 on 1 and 5 March, and 300 is used on 10 March: the first receipt is canceled, or gets another bank.
- An invoice gets a later date than its payment: it warns, is closed, and the ageing says "paid ahead".
- A credit memo releases money, and the invoice is raised and takes it back: canceling the payment is refused, and goes
  through once the wallet line is taken out.
- A payment of a canceled invoice gets a file and another bank. A credit memo is canceled after its money was used.
- 840 billed with 210 released is told apart from 1,050 billed.
- A journal revalues an unpaid invoice in EUR. Canceled, or lowered to nothing, it stands at zero in both currencies.
- An invoice paid from both wallet and bank is credited, and then lowered: the own wallet gets its money back once.
- A credit memo frees money, on a sale and on a purchase: no entry of the memo is below zero (§7.4). With the days of
  the example there, the wallet holds nothing on 19 March and the money on 20 March. An invoice of 28 March that took a
  deposit of 3 April gets a memo of 30 March: the own wallet has its money back on 3 April.
- The purpose of a wallet moves to another GL account, and the money on the old one is used.
- **One supplier or customer.** A voucher on supplier "0" is refused. So is one without a supplier or customer that has
  a line in `Lines`, and one that names a supplier beside staff loans alone. After the supplier in the header is
  changed, a Save lists each line with an invoice or purchase of the old one, closing refuses them, and nothing on the
  lines has changed.
- **Staff loans.** A voucher with loans to three employees alone is closed as one entry at the bank, and its print names
  all three. Another has loans beside the invoices of a supplier.
- **Movement type.** Another invoice, or a customer in place of the supplier, changes what Tellma gave, not what the
  user picked (§4.1). A voucher that pays an invoice for equipment and one for hosting asks. One with staff loans does
  not ask with a type of `OthersOf`, and asks with any third one.
- **Races.** Forty documents of 10 are closed at once, on a wallet and on an invoice of 100: ten succeed. On the
  invoice, the other journals are refused, and the other payments are asked. A trade card changes its currency while an
  invoice, or a wallet line, is closed: one is refused.
- **Readers with limited rights,** on the page and through MCP, wherever a figure or document shows.
- **`Post` without `Save`.** Such a user cancels a paid invoice with a yes to the proposed wallet, and closes a new
  invoice that takes money with a yes to the amounts. The window shows both as text. A request that names another wallet
  or other amounts gets 403, and nothing is written. `Trade.OverPayment` and `Trade.PaidBeforeInvoice` are refusals for
  this user.
- **`Trade.OverPayment` and `Trade.PaidBeforeInvoice`.** Two lines pay one invoice too much. A rest of a line in USD
  takes its share. A line comes to 0.00. A line from a wallet is refused. One voucher gets both questions, for two
  invoices. An invoice that does not count yet, and is paid too much, brings only the second.
- **The extra `settlement`** of an invoice card has the figures of its invoice, and is missing without a right to
  entries.
- **Ageing** equals a plain sum of all entries, and its pages equal its export, also when a page starts inside a
  currency. It is read for a counterparty with only a deposit, and with the draft of a receipt on a closed invoice.
- **Pending changes in the ageing:** the three rows of the example in §10, and the notice of an invoice that is open for
  changes, with the switch off and on. The notice on pending changes comes only with the switch.
- **An assistant** finds `customer-ageing` and `supplier-ageing` with their descriptions under `trade-reports`. It reads
  the invoices of all customers with `byInvoice`, and those of one customer without it.

**Browser,** in both languages, at 390, 768, 992 and 1440 px, with axe

- A payment by keyboard, each question in the window, the box, each state of an invoice card.
- The copy of an invoice with a typed wallet line.
- The tabs of a voucher follow the card in the header: a supplier, a customer, nobody. A tab with lines stays after a
  change.
- The questions of §4.3 after "Save and close document", with a second line typed and not saved: it is stored as typed,
  and the first line is changed as answered. From the list, the stored lines are changed. On a journal the same code is
  a refusal.
- "Settle the invoice" opens a voucher of 10 March, not of today, with the supplier in the header.
- With money above what is owed on a sale, "Deposit or prepayment invoice?" stands below the first question in one
  window. It goes away while the own wallet is chosen, and comes back with the wallet of the sale.
- Two receipts closed from the list, both with "Prepayment invoice": the window with the result has two links.
- Closed from the list, a purchase invoice brings `Trade.WalletLines`, and a sales invoice `Trade.FreedMoney`. The
  window names the supplier or customer, the wallet and the currency, in the words of its side.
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
| 2 | The limit of §7.5 holds for every type that posts entries | A journal could otherwise pay an invoice twice. |
| 3 | Money that an invoice took from a wallet goes back to that wallet (§7.4) | The wallet then holds what it held before the invoice. |
| 4 | A voucher has one supplier or customer, in the header alone (§4.1) | Header, lines, print and lists cannot name different ones. |
| 5 | An answer names a wallet or two amounts, never lines (§11.2) | The server alone makes the lines, so an answer cannot rewrite a document. |
| 6 | Money that returns to an invoice is booked for that invoice (§8) | Its tab Entries shows where the money went, and that it came back. |

## Review flags

1. A payment dated before its invoice does not settle it. Closing asks in which wallet the money waits. An invoice that
   gets a later date than its payment only warns (§4.3).
2. In another currency, a difference within the margin of 2% and 100.00 is proposed as the dealer's part. What a
   customer pays beyond that is proposed for the wallet (§5.1).
3. Money follows an invoice to another sale or purchase, never to another customer or supplier (§7.2).
4. A transfer that pays two suppliers at once is entered as two vouchers, so it is two entries at the bank (§4.1).
