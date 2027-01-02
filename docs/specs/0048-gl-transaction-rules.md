# Spec: GL: Transaction rules

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

Debits that equal credits do not prove that a transaction makes sense. Each of these can balance and still be
nonsense:

- a payroll that credits sales;
- 1,000 US dollars booked against 1,000 dirhams;
- a tax without a tax code.

Each posting rule (spec 0049) therefore declares in code what its transactions look like. This declaration is their
*shape*. A second check, which knows nothing of the rule's arithmetic, compares every transaction with its shape. So
a mistake in a rule never reaches the books.

This spec also holds the arithmetic that all documents share: rounding, book values, payments in another currency, and
tax facts. A *builder* applies it for the posting rules.

## Goals / Non-goals

**Goals**

- A shape takes a few lines of code (§2, §3).
- One check serves every document (§4).
- One arithmetic serves every document (§5 to §10).

**Non-goals (explicitly out of scope)**

- **Tables, writing, reversal, date checks, debits = credits** — spec 0047.
- **Which GL account a purpose finds, which details a GL account asks for, tax codes** — spec 0046, which leaves out
  withholding tax and reverse charge.
- **Which document posts what, and when** — spec 0049.
- **The journal's form** — spec 0050.
- **What is open on an invoice, limits, who pays what** — spec 0052. It calls the arithmetic of §7.
- **Tax returns** — they read the facts of §9.

## 1. Placement and vocabulary

Contracts are in `src/module/gl/Tellma.Module.Gl.Abstractions`; implementations are internal to
`src/module/gl/Tellma.Module.Gl`. Both use the namespace `Tellma.Module.Gl.Rules`.

In the C# blocks, names and signatures are normative; documentation comments and cancellation tokens are left out.

**Describing a transaction**

- *Posting rule* — the class that works out the entries of one document type (spec 0049 §3.2).
- *Shape* — what one kind of transaction looks like. Its name is stored in `gl.Transaction.Type`.
- *Slot* — one line of a shape, such as "exactly one credit on the bank".
- *Role* — the slot's name, such as `money`. Each entry stores it in `gl.Entry.Role`.
- *Builder* — what a posting rule calls to add its entries. It completes them with GL accounts, rates and values
  (§10).

**Currencies and values**

- *Functional currency* — the currency the books are kept in (spec 0043 §1).
- *Book value* — what an amount is worth in the functional currency.
- *Day's rate* — the rate that spec 0043 §6 chooses for the document date. A posting rule may ask for the rate of a
  line's own date instead (`OfDay`, §10).
- *Fixed currency* — the functional one, or one that is pegged on that day. Every other one *floats*.
- *Minor unit* — the smallest amount of a currency, 0.01 for AED.

**Payments**

- *Balance* — an amount in a currency, and the book value it carries.
- *Wallet* — money paid that closes no invoice yet, such as a customer's deposit (spec 0052).
- *Money side* — where money leaves or arrives: a bank account, a till, or a wallet that is used.
- *Settled balance* — what the money settles: an invoice, a wallet that is filled, another bank account.
- *Exchange line* — an entry with a kind (§7.1), for a gain or a loss on a currency. Tellma adds it, or a user types it
  in a journal (§7.4).

**Terms of other specs:** transaction, entry, signed value (spec 0047); GL account, section, detail, purpose, movement
type, function, tax code (spec 0046); center, item, value quantity, control quantity (spec 0045); card (spec 0044); peg
(spec 0043).

**In the examples** the functional currency is AED, and a figure without a currency is AED. Dr is a debit and Cr a
credit. "EUR 600 / 2,460.00" is an amount and its book value.

A transaction goes this way from the rule to the user:

```mermaid
flowchart TD
    R["Posting rule"] -->|"roles, amounts, details"| B["Builder (§10)"]
    B -->|"values, exchange lines,<br/>rounding"| L["Checks of the ledger<br/>(spec 0047 §7)"]
    L -->|"entries, with details<br/>filled in"| C["Second check (§4)"]
    C -->|"problems, warnings"| P["Posting service<br/>(spec 0049)"]
```

## 2. What a distribution writes

For a document of its own, a distribution writes a shape and a posting rule that fills it. Acme hires vans, and pays
each hire from the bank at once. Its shape debits the hire and the tax, and credits the bank:

```csharp
public static readonly TransactionShape VanHire = TransactionShape.Named("acme.van-hire")
    .Debit("acme-hire", EntryCount.Many, PostTo.Purposes(AcmePurposes.VanHire), new() { Details = [EntryDetail.Item] })
    .Debit(EntryRoles.Tax, EntryCount.Any, PostTo.Purposes(GlPurposes.InputTax))
    .Credit(EntryRoles.Money, EntryCount.One, PostTo.Purposes(AcmePurposes.Bank));
```

The van hire `VH-0012` of spec 0049 §2 fits this shape:

| Slot | What it admits | Entries of `VH-0012` |
|---|---|---|
| `acme-hire` | one or more debits on van hire, each with an item | Dr 800.00, Dr 200.00 |
| `tax` | any number of debits on recoverable tax | Dr 40.00, Dr 10.00 |
| `money` | exactly one credit on the bank | Cr 1,050.00 |

A second credit on the bank would be refused (§4).

- **Labels.** The shape and its own role have the resources `Shape_acme_van-hire` and `EntryRole_acme-hire`. The GL
  module labels the common roles (§3.2).
- **The rule** is in spec 0049 §2. It gives roles, amounts and details to the builder `t` of §10. It names no GL
  account, rate, book value or rounding line.

Other needs:

| Need | What to write |
|---|---|
| Pay or receive in another currency | `Exchanges()` on the shape, and `t.Settle(money, lines)` (§7, §10) |
| Release a prepayment, clear an accrual | `EntryValue.FromBalance(row)`; `EntryValue.Rest` on the cost (§6.4, §6.5) |
| Say which line of the document an entry comes from | `e => e.Line = line` (§10) |
| A GL account that no purpose finds | `e => e.GLAccountId = line.GLAccountId`; the slot says `PostTo.Sections(StatementSection.Expense)` |
| One more kind of line on a module's voucher | `contribution.ShapeSlot("trade.PaymentVoucher", "trade.payment", slot)` (§4.4) |
| Anything the builder cannot do | `context.Add(transactionDraft)` (spec 0049 §3.2); it passes the same check |

## 3. Shapes

A shape is a list of slots, declared once in code. The second check compares each transaction with its shape (§4).
Shapes also give entries their labels (§3.2), and tell which documents may post to a GL account (§4.4).

### 3.1 The contract

A shape starts with `Named`. Each further call adds a slot or an option.

```csharp
public sealed class TransactionShape   // immutable; each call returns a new one
{
    public static TransactionShape Named(string name);
    public TransactionShape Debit(string role, EntryCount count, PostTo target, SlotOptions? options = null);
    public TransactionShape Credit(string role, EntryCount count, PostTo target, SlotOptions? options = null);
    public TransactionShape Either(string role, EntryCount count, PostTo target, SlotOptions? options = null);
    public TransactionShape Exchanges(ExchangeUse use = ExchangeUse.Worked);   // §6.3; not called = None
    public TransactionShape Balances(QuantityBalance quantities);   // §8
    public TransactionShape AllowsBothSides();   // §4.2, Ledger.SameOnBothSides
    public string Name { get; }
    public IReadOnlyList<ShapeSlot> Slots { get; }   // the declared ones, without those of §3.3
    public ExchangeUse ExchangeUse { get; }          public QuantityBalance QuantityBalance { get; }
    public bool IsOnBothSidesAllowed { get; }
}
public sealed record ShapeSlot(string Role, EntrySide? Side, EntryCount Count, PostTo Target, SlotOptions Options);
public readonly record struct EntryCount(int Min, int? Max)   // Max null = no limit
{
    public static EntryCount One => new(1, 1);       public static EntryCount Optional => new(0, 1);
    public static EntryCount Many => new(1, null);   public static EntryCount Any => new(0, null);
}
public sealed record PostTo(IReadOnlyList<string> PurposeCodes, IReadOnlyList<StatementSection> SectionList)
{
    public static PostTo Purposes(params string[] codes);
    public static PostTo Sections(params StatementSection[] sections);
    public static PostTo Any { get; }   // every section
    public PostTo Or(PostTo other);
}
public sealed record SlotOptions
{
    public IReadOnlyList<EntryDetail> Details { get; init; } = [];   // filled, even where the GL account does not ask
    public bool MayBeNegative { get; init; }    // §3.2; such as money that an invoice releases to a wallet
    public bool MayBeValueOnly { get; init; }   // a book value without an amount (§6.1)
    public bool MayLackTaxFact { get; init; }   // on a tax GL account (§9.4); such as the tax of a booked return
}
public enum ExchangeUse { None, ValueOnly, Worked, Asked }
[Flags] public enum QuantityBalance { None = 0, Value = 1, Control = 2 }
```

### 3.2 Rules

**Which entries fit a slot**

- **Side.** `Debit` and `Credit` fix the side. With `Either`, each entry says its own.
- **Target.** `PostTo` says which GL accounts the entry may name. Any match is enough:
  - A purpose allows each GL account that one of its rows names on the document date, whatever the row's conditions.
    The resolver has already chosen between the rows (spec 0046 §7.5).
  - A section allows every GL account in it.
- **A GL account that no purpose found** passes when the purpose of the slot allows its section (spec 0046 §7.2). This
  concerns two kinds of entries:
  - one that takes from a balance (§6.4). It stands on the GL account of that balance, even when the purpose names
    another one by then;
  - one whose GL account the posting rule gives itself (§10).
- **`Details`** adds to what the GL account asks for (spec 0046 §5). It never allows a detail that the GL account
  forbids.
- **An entry below zero** fits in two cases:
  - in every slot of a transaction that is booked for another document, because what a correction takes back stays on
    its side (spec 0047 §8.3);
  - in a slot with `MayBeNegative`, in any transaction.
- **Debits alone** are lawful, such as 1,000 and (1,000). What must balance is debits less credits (§6.2).

**Names**

| Name of | Pattern | Further rules |
|---|---|---|
| a shape | `^[a-z][a-z0-9]*\.[a-z][a-z0-9-]*$` | starts with the package prefix; at most 64 characters |
| a role | `^[a-z][a-z0-9-]{0,31}$` | unique in its shape |

- **A released name** never changes (spec 0038 §7.1).
- **Common roles.** `EntryRoles` holds them. Any shape may use them, and the GL module labels them: `cost`,
  `revenue`, `tax`, `money`, `payable`, `receivable`, and `closing` for the journal that closes a year (spec 0050
  §5.4).
- **Every other role** starts with the prefix of the package that labels it, such as `acme-hire`. So an upgrade never
  brings a second label for it.
- **One name, one shape.** Several document types may use one shape. Only rules of one document type with different
  `InForceFrom` (spec 0049 §3.2) may have two shapes of one name. Slots added from outside (§4.4) make no difference
  here.

**Labels**

- **Where they stand.** `Type` and `Role` of the entities of spec 0047 take their labels from the value sets
  `gl.TransactionType` and `gl.EntryRole` (spec 0037 Part V).
- **What the value sets hold:** the declared shapes and roles, the common roles, the roles of §3.3, and `load` and
  `loaded` (spec 0047 §9).
- **A retired name** keeps its label through `contribution.RetiredShape(name)` or `.RetiredRole(name)`, because
  posted rows have it.

**A changed shape** applies whenever a document is next saved or closed, and never to what is already posted.

### 3.3 Slots that every shape has

Some lines belong to no document in particular: rounding, and gains or losses on a currency. Their slots are part of
each shape whose `ExchangeUse` (§6.3) stands in the last column. A shape does not declare them, and may not use their
names.

| Role | Label | Side | Count | GL account | Present with |
|---|---|---|---|---|---|
| `rounding` | Rounding | either | 0 to 1 | `gl.rounding` | every `ExchangeUse`, within the limit of §5.2 |
| `exchange-loss` | Exchange loss | debit | any | `gl.exchange-loss` | `ValueOnly`, `Worked` |
| `exchange-gain` | Exchange gain | credit | any | `gl.exchange-gain` | `ValueOnly`, `Worked` |
| `value-change` | Change of value | either | any | where the balance stands (§6.5) | `ValueOnly`, `Worked` |

**Center.** Nobody picks a center for the first three roles. Their entries take the only lowest center that the GL
account admits, else the only one that the company has (spec 0045 §3.2). When several are left, closing is refused with
`Ledger.DetailRequired`, shown at the top (§10). The set-up check lists such a GL account beforehand (spec 0046 §11.2).

### 3.4 Startup check `gl.transaction-shapes`

Startup refuses a wrong declaration, so that nobody meets it while posting. The message names the document type, the
shape and the role. Startup refuses:

- **Names:** a name that breaks §3.2 or is reserved (§3.3); two shapes of one name that §3.2 does not allow; a missing
  label; a retired name that is still declared.
- **Slots:** a slot without a target or with an undeclared purpose; `Max` below `Min` or below 1; a shape without
  slots.
- **Added slots** (§4.4): a slot for a document type or a shape that is not declared, or with a role that the shape
  has already.
- **Rules:** a posting rule without shapes.

## 4. The second check

The second check compares the entries of each transaction with its shape, and with the rules of §5 to §9. It does so
even when something is still missing, such as a rate, and leaves out only what §4.1 names. It does not repeat the
arithmetic of the posting rule, because that would repeat its mistakes.

### 4.1 Where it runs

```csharp
public interface ITransactionRules { Task<RulesAnswer> CheckAsync(IReadOnlyList<DeclaredTarget> targets); }   // scoped

public sealed record DeclaredTarget(DocumentTarget Target, DateOnly DocumentDate,
    IReadOnlyList<TransactionShape> Shapes,   // of the rule in force on the document date, and of the extensions
    IReadOnlyList<BuiltTransaction> Built);   // §10: one for each transaction of Target, in its order
public sealed record RulesAnswer(IReadOnlyList<LedgerProblem> Problems, IReadOnlyList<LedgerProblem> Warnings);
```

- **When.** The posting service (spec 0049 §4.2) calls it after `ILedgerSession.CheckAsync`, which has filled in the
  top center, the function, the locked values and the units (spec 0047 §7). Even then, an entry may lack its GL
  account or its value (§10).
- **What the user sees.** The posting service shows the problems of both checks as one list.
  - A Save puts every problem and every warning on the missing list (spec 0041 §6.2).
  - Closing is refused with a 422, which shows each problem on its document line or at the top.
  - When there is no problem, closing asks about the warnings, in its one window for all questions (spec 0037 Part I).
- **The check never throws,** not even for a defect of the program such as an undeclared shape. The draft can still be
  saved. Closing is refused, and the log names the rule (§11.3).

**What it leaves out**

- **Reversals,** and the transactions of a load (spec 0047 §9), are not checked at all.
- **A loaded transaction that a user corrects** (spec 0047 §9) has the type `load` and no shape. The check looks only at
  the entries that the user changed or added, and only for `Ledger.ZeroEntry`, `Ledger.ValueNotAtRate` and the codes of
  tax facts. These entries have `IsKept` false (spec 0047 §6.1).
- **An unfinished transaction** (§10) is checked, but without the codes that have a star in §4.2. So a missing rate
  does not also show as a wrong total.
- **An entry without a GL account** is checked, but not against the target of its slot.

### 4.2 Codes

A star marks a code that an unfinished transaction does not get (§4.1).

**The shape and its entries**

| Code | When | Arguments |
|---|---|---|
| `Ledger.EntryNotAllowed` | the shape is not declared, the role is not in it, the side is wrong, or the GL account is outside the target | `reason` (`shape`, `role`, `side`, `glAccount`), `shape`, `role`, `side`, `glAccount`, `allowed` |
| `Ledger.EntryCount` * | too few or too many entries of a role | `role`, `count`, `minimum`, `maximum` |
| `Ledger.DetailRequired` | a detail that the slot names is empty | `glAccount`, `detail` |
| `Ledger.ZeroEntry` | no amount, no value, no quantity, no tax fact | `role` |
| `Ledger.NegativeNotAllowed` | an amount, value or quantity below zero that §3.2 does not admit | `role`, `amount` |
| `Ledger.ValueWithoutAmount` | a value on an amount of zero without `MayBeValueOnly` | `role`, `bookValue` |
| `Ledger.SameOnBothSides` | one balance is debited and credited; see below | `glAccount` |

- **Amounts** among the arguments of this section are money with their currency (spec 0037 §P.7), so a text says
  "USD 1,000.00".
- **`allowed`** holds labels of purposes and sections, never the GL accounts behind them.
- **A card that closing will open** counts as filled in. On a draft, `IsOwnInvoice`, `IsOwnPurchase` and `IsOwnSale`
  stand for the invoice, purchase and sales card (spec 0047 §3.3).

**Debit and credit of one balance.** Debiting and crediting the same balance only swells the totals, so
`Ledger.SameOnBothSides` refuses it. A shape that needs it says `AllowsBothSides()`.

- **One balance** has equal GL account, currency, center, movement type, card, invoice, purchase and sales card,
  employee, item, service dates, due date and payment channel.
- **Left out of this comparison** are entries without an amount, with a tax fact or with an exchange kind.

**Values, currencies and quantities**

| Code | When | Arguments |
|---|---|---|
| `Ledger.ValueNotAtRate` | `BookValue`, or `BaseValue` of the tax fact, is not the figure at `RateApplied`, rounded once | `rate`, `value`, `expected` |
| `Ledger.RoundingTooLarge` | the rounding entry is above the limit of §5.2 | `bookValue`, `limit` |
| `Ledger.CurrencyNotBalanced` * | a currency does not balance outside its exchanges (§6.2) | `currency`, `debits`, `credits`, `difference` |
| `Ledger.ExchangeBroken` * | an exchange breaks §6.3 | `reason` (`shape`, `currency`, `value`, `kind`, `count`), `difference` |
| `Ledger.NotADealer` | the card of a dealer's part is not one of §7.5 | `card` |
| `Ledger.QuantityNotBalanced` | the quantities do not balance (§8) | `item`, `unit`, `difference` |
| `Ledger.CurrencyChanged`, a warning (409) | a shape with `ExchangeUse.Asked` changes a currency (§6.3) | `currencies`: debits and credits of each one that does not balance, without gains and losses; `gain`, `loss` |

**Money with several movement types** (§7.7) has several entries, which differ only in amount, value and movement type.
`Ledger.ValueNotAtRate` judges them by their sum.

**Tax facts**

| Code | When | Arguments |
|---|---|---|
| `Ledger.TaxFactMissing`, `.TaxFactNotAllowed` | an entry lacks a fact that it needs, or has one that it may not have (§9.4) | `glAccount` |
| `Ledger.TaxFactIncomplete` | a fact lacks a field that §9.3 requires | `field` |
| `Ledger.TaxCodeNotAllowed` | the code is of the other side, or `OutOfScope` | `taxCode`, `glAccount` |
| `Ledger.TaxRateUnknown` | the rate of the fact is not 0 on `ZeroRated` or `Exempt`, or none of the rates of the `Standard` code | `taxCode`, `rate` |
| `Ledger.TaxNotCharged` | an amount on `ZeroRated`, `Exempt`, or a purchase code that is not recoverable | `taxCode`, `amount` |

### 4.3 What the refusal says

`Ledger.EntryNotAllowed` says what is wrong, what the shape admits, and what to do:

> **Line 2.** "5120 Fuel" cannot be debited as "Hire". A van hire debits here only the GL account of the purpose
> "Van hire cost". If 5120 is right, add it to that purpose.

For a GL account that the role `closing` does not admit, the text is that of spec 0050 §4.3:

> Closing a year takes only income, expense and equity.

`Ledger.TaxFactMissing` on a manual journal names both ways out (§9.4):

> "VAT payable" needs a tax code. If this journal settles or pays a tax return, type the return period instead.

`Ledger.CurrencyNotBalanced` names the currency, the side that has more, and by how much. For the example of §6.2:

> USD does not balance: debit is higher by USD 1,000.00.

`Ledger.CurrencyChanged` asks:

| The journal has | Text |
|---|---|
| a loss | This journal changes USD 1,000.00 into AED 3,660.00, with a loss of AED 12.50. |
| a gain | This journal changes USD 1,000.00 into AED 3,680.00, with a gain of AED 7.50. |
| neither, and several currencies | This journal changes AED 6,610.50 into USD 1,000.00 and SAR 3,000.00. |

- **Before "into"** stand the currencies with more credit, and after it those with more debit. Each has the difference
  between its two sides.
- **The part after the comma** stands only when the journal has a line for a gain or a loss. With both it reads
  "with a gain of AED 7.50 and a loss of AED 12.50".
- **The gain and the loss** are the values of the lines on the GL accounts of `gl.exchange-gain` and
  `gl.exchange-loss`.

### 4.4 Which documents may post here

The declared shapes tell which documents may post to a GL account.

**The operation** `POST gl-accounts/posted-by` takes `glAccountId` and `date` (default: today). It needs
`gl.GLAccount` × `Read`, has `Mutation = false`, and is visible in MCP.

- It answers one row for each document type, shape, role and side that may post to the GL account, with the purpose
  or the section that allows it.
- A caller without `Read` on `gl.Purpose` gets `purpose` empty and `isPurposeHidden`.
- A type that `OnlyFromType` or `ClosedToJournals` keeps out (spec 0046 §4.1) has no row. A GL account that is not
  postable has none at all.
- The page of a GL account shows the answer as the tab **What posts here**. It names types of documents, while "Booked
  by" on an entry names one document (spec 0047 §1). Empty: "No document posts here."

**The register** holds every declared shape:

```csharp
public interface IShapeRegister { IReadOnlyList<DeclaredShape> All { get; } }   // singleton
public sealed record DeclaredShape(string DocumentType, DateOnly? InForceFrom, TransactionShape Shape);
```

- **It feeds** this operation, the startup check (§3.4), the value sets of the labels (§3.2) and, through them, the
  client metadata.
- **It is filled once, at startup,** from the `Shapes` of each posting rule and extension (spec 0049 §3.2).

**A slot from outside.** A distribution may add a line kind of its own to a module's document, such as one on a
payment (spec 0052 §2.1). `contribution.ShapeSlot(documentType, shape, slot)` adds the `ShapeSlot` to the shape, for
that one document type. `All` holds the shape with this slot, and the builder and the second check use that one.

## 5. Rounding

Splitting or converting an amount can leave a small difference, such as 0.01. This section says which share or which
entry takes it.

### 5.1 One function, two ways to split

Only `DecimalMath` of spec 0037 Part N rounds and splits money. It takes the exact result and rounds it **once**,
half away from zero, to the decimals of the currency (spec 0043 §4).

| Method of `Allocate` | Use it for | 100.00 over three equal shares |
|---|---|---|
| `largest-remainder` | shares made at one moment: a cost over centers, a payment over invoices | 33.34, 33.33, 33.33 |
| `running-share` | shares that follow each other: months, part payments. A posted one never changes when the rest is divided again | 33.33, 33.34, 33.33 |

The caller chooses the weights and a stable order for them: by date, or by `Id`. Document lines go by `Id`, so a share
does not change when the user moves a line. A weight of 0 gets 0, and a negative total mirrors the positive one.

**Example —** a fee of 3,000.00 for 9 February to 8 May 2027 is split over its months with `running-share`. A month
weighs the part of it that is covered. Multiplied by 868, which is 28 × 31, the weights are whole numbers:

| Month | Covered | Weight | Share |
|---|---:|---:|---:|
| February | 20/28 | 620 | 720.93 |
| March | 1 | 868 | 1,009.30 |
| April | 1 | 868 | 1,009.30 |
| May | 8/31 | 224 | 260.47 |

A delivery by the month splits its amount in the same way (spec 0053 §7.2).

### 5.2 The rounding entry

Each line is converted by itself, so a document that balances in its own currency may be off by 0.01 in the
functional one. One entry with the role `rounding` takes this difference.

- **Limit.** It takes at most half a minor unit for each entry that a rate valued. Entries inside the exchanges of §7
  do not count, because these balance without rounding.
- **Above the limit** no entry is added, and the ledger answers `Ledger.NotBalanced`.
- **What it holds:** the side that is short, the currency of the converted entries, `Amount` 0, and the difference as
  `BookValue`. When they have several currencies, it takes the one with the lowest id. It has no rate, no kind, no card
  and no line.
- **Who adds it.** The builder does (§10). A transaction that a rule makes without the builder brings its own. The
  second check applies the limit to both.
- **What a payment leaves is no rounding.** When a customer pays AED 0.50 too little, this is a line of the receipt
  voucher (spec 0052 §4.2).

**Example —** Gulf Paper LLC invoices three lines of EUR 10.02 at 4.1250:

| Entry | EUR | Debit AED | Credit AED |
|---|---:|---:|---:|
| Office supplies, three entries | 3 × 10.02 | 3 × 41.33 | |
| Trade payables | 30.06 | | 124.00 |
| Rounding differences | 0.00 | 0.01 | |

A rate valued four entries, so the limit is 4 × 0.005 = 0.02.

## 6. Values, and the balance of each currency

An entry has an amount in its own currency and a book value in the functional one. The ledger checks that the book
values balance (spec 0047 §7), but not that each currency does. This section adds that rule. It also says where a
book value comes from, and which entry takes a difference.

### 6.1 How an entry gets its book value

The first two rows are the usual ones:

| Case | `BookValue` | `RateApplied` | `ExchangeRateId` |
|---|---|---|---|
| Functional currency | the amount | 1 | empty |
| Foreign, at the day's rate | amount × rate | the rate | link to it |
| Foreign, at the rate of the document that a credit memo corrects | amount × that rate | that rate | link to it |
| Takes from a balance (§6.4) | its share of the balance | empty | empty |
| The rest of a currency (§6.5) | what the other entries leave | empty | empty |
| Value only: revaluation, realized gain or loss, rounding | given; `Amount` is 0 and the currency foreign | empty | empty |
| Dealer's part, rate's move (§7.1) | the amount; the currency is the functional one | 1 | link to the day's rate of the settled balance, or of the money when that balance is in the functional currency |
| Quantity only | 0 | empty | empty |

The link keeps a rate from being changed (spec 0043 §5.3). So the dealer's part and the rate's move link to the rate
that they were worked out with, although their own rate is 1. A dealer's part that a user types (§7.4) has no link,
because the foreign lines of its journal link to that rate.

### 6.2 Each currency balances

Outside exchanges (§6.3), the signed amounts of each currency add up to exactly zero, the functional one included.

**Example, refused —** Dr Trade payables USD 1,000.00, Cr Bank AED 3,672.50. Each side is worth 3,672.50, so the books
would balance. But a debt in dollars falls and dirhams leave the bank, and no exchange (§6.3) says that money was
changed. The check answers `Ledger.CurrencyNotBalanced` for USD and for AED. This is how a currency picked by mistake is
found.

### 6.3 Exchanges

An *exchange* is one movement of money and everything it settles, when at least one settled balance is in another
currency than the money. An invoice of USD 1,000 paid from a bank account in AED is one. Only inside an exchange may a
currency stay unbalanced.

- **Its entries share an `ExchangeGroup`,** numbered from 1 inside the transaction.
- **It holds all currencies of the movement,** two or more, and its book values balance exactly.
- **At most 255** exchanges fit in a transaction. One more is `Ledger.ExchangeBroken` (`count`), and leaves the
  transaction unfinished.
- **Kinds (§7.1).** In the functional currency, `DealersPart` and `RateMove` are the only kinds that an entry may have,
  and only inside an exchange. In a foreign currency an entry may have any kind, and its `Amount` is then 0.

With `Exchanges(…)` a shape says which of this it uses. A shape that does not call it has `None`:

| `ExchangeUse` | Meaning |
|---|---|
| `None` | no exchange, no gain, no loss |
| `ValueOnly` | no exchange, but gains and losses with `Amount` 0 (§6.5): foreign invoices, a revaluation |
| `Worked` | the rule makes its exchanges with §7; the gains and losses of `ValueOnly` too |
| `Asked` | for a manual journal: the entries are typed, with their own lines for gain or loss |

**With `Asked`,** nobody can tell from the typed lines whether a change of currency is meant or is a mistake. So the
user is asked:

- When a currency does not balance, the builder puts all entries into one exchange, and the check asks
  `Ledger.CurrencyChanged`.
- This exchange may have a rounding entry (§5.2). A larger difference needs a typed line.

### 6.4 Taking from a balance

An invoice of EUR 1,000 that was booked at 4.00 stands in the books at 4,000.00. When it is paid, exactly this value has
to leave, whatever the rate of the day is. The same holds for a used wallet, a released prepayment and a cleared
accrual: each takes from what stands in the ledger.

- **What the rule passes.** It passes one `BalanceRow` for the whole balance (spec 0047 §11). A rule that read the
  balance by role adds the rows up itself, into one without the role. The builder adds up no rows.
- **Value.** The entry gets its share of the book value (§7.3), so amount and book value reach zero together.
- **A negative entry** on the balance's own side takes from it too, such as money released from an invoice.
- **GL account.** It is the one on which the balance stands, whatever the purpose names today. The other details of
  the row fill those that the rule left empty.
- **One after the other.** Each entry starts from what the ones before it left or added. That holds across lines,
  `Settle` calls and all transactions of one `CompleteAsync` (§10). So a purchase paid on the spot settles its own
  new payable.
- **When several lines take from one balance,** the rule goes through them by `Id`. So their shares stay the same when
  the user moves a line.
- **One balance** here has equal values in the details by which the row was read, GL account and currency among them.

**Example —** a prepayment of EUR 100.00 stands at 412.50 and is released in three parts:

| Release | Book value | What is left |
|---:|---|---:|
| EUR 33.33 | 412.50 × 33.33 / 100.00 = 137.49 | EUR 66.67 / 275.01 |
| EUR 33.34 | 275.01 × 33.34 / 66.67 = 137.53 | EUR 33.33 / 137.48 |
| EUR 33.33 | the rest, 137.48 | nothing |

### 6.5 Differences without an exchange

The amounts of a foreign currency can balance while its book values, taken at different rates, do not. For each
currency, outside exchanges, the first row that applies decides:

| When | What takes the difference |
|---|---|
| an entry has the value `Rest` | that entry; several share it by `Amount`, with `largest-remainder` |
| an entry takes from a balance, and `ExchangeUse` is not `None` | one gain or loss of kind `Realized` |
| otherwise | the rounding entry (§5.2) |

The diagram joins this table with §6.2 and §6.3:

```mermaid
flowchart TD
    A{{"Do the amounts of<br/>the currency balance?"}} -->|"no"| X["Refused; with Asked,<br/>put into one exchange"]
    A -->|"yes"| B{{"Do its book<br/>values balance?"}}
    B -->|"yes"| N["Nothing<br/>to add"]
    B -->|"no"| R{{"Has an entry<br/>the value Rest?"}}
    R -->|"yes"| E["That entry takes<br/>the rest"]
    R -->|"no"| T{{"Does an entry take<br/>from a balance, and is<br/>ExchangeUse not None?"}}
    T -->|"yes"| G["A Realized<br/>gain or loss"]
    T -->|"no"| O["The rounding<br/>entry"]
```

**`Rest`** is for these entries:

- **A cost or revenue that an advance covers.** The covered part takes the value of the advance, and the other part the
  day's rate.
- **An amount that becomes accrued or an advance again,** through a return or a credit memo (spec 0053 §7.5).
- **What is cleared without money,** such as a small difference or a debt that is written off (spec 0052 §4.2). The
  loss takes the value at which the invoice stands. So USD 0.10 that stand at 0.37 become a loss of 0.37.

**Example —** an advance of EUR 400 was billed at 4.00. The final invoice of EUR 1,000 comes at 4.10 and takes the
advance off:

| Entry | Amount | Book value | Where the value comes from |
|---|---:|---:|---|
| Cr Advances to suppliers | EUR 400 | 1,600.00 | the balance of the advance |
| Cr Trade payables | EUR 600 | 2,460.00 | the day's rate, 4.10 |
| Dr Office supplies | EUR 1,000 | 4,060.00 | `Rest`: what the other two leave |

**A foreign invoice on which no amount is owed may still have a book value,** as in these cases:

- **A paid invoice gets another value,** as when its rate was replaced and it is closed again (spec 0043 §5.3).
- **A credit memo** credits the last of the amount of a revalued invoice (spec 0053 §9.1).
- **An unpaid invoice that a journal revalued** is lowered to nothing or canceled (spec 0052 §7.1, §7.4).

The rule of the invoice, or that of the memo, calls `ClearRest` (§10). At a Cancel the extension that frees the money
calls it, in the part `wallet` (spec 0052 §7.4). What it adds stands in the transaction of the same document:

- **No amount is owed, and a value is left:** a `value-change` entry, and a gain or loss.
- **An amount is owed:** nothing. The next payment takes its share of the value.

**The kind of this gain or loss** is `Realized` on a credit memo and at a Cancel, however the invoice was paid. When an
invoice is closed, the kind follows from the currencies of the last payment by another document, as in §7.3. The
payment's exchange lines do not matter: it may have two kinds of them, or none.

| Money of the last payment | The invoice's currency on that day | Kind | Names |
|---|---|---|---|
| in another currency | floats | `RateMove` | nobody |
| in another currency | is pegged | `DealersPart` | the dealer of that payment (§7.5) |
| in the invoice's currency, or from a wallet | either | `Realized` | nobody |
| no payment, as when a journal or a credit memo settled it | either | `Realized` | nobody |

**Example —** an invoice of EUR 1,000 was closed at 4.05 and paid in AED. The payment took 4,050.00 from it. Closed
again at 4.15, the invoice adds 4,150.00, so 100.00 would stay. Its transaction therefore adds Dr Trade payables 100.00
and Cr Gain `RateMove` 100.00, both EUR 0.00. The invoice then stands at zero in both currencies.

## 7. Paying and receiving in another currency

The money that settles a foreign invoice is seldom worth what the invoice stands at in the books. The rate has moved
since the invoice was booked, and the bank or the money changer takes a part. Tellma keeps the two apart, so that a
company sees what the exchange has cost.

**What the money settles is asked first.** The notice of the bank shows two amounts: one in the currency of the invoice,
and one in that of the bank account. Tellma asks for both (spec 0052 §6.2). The first one is what arrived from a
customer, or what was sent to a supplier. Exactly that much is settled, and the rest of the invoice stays owed. Only
when the user does not have this figure does Tellma propose one, within the limits of spec 0052 §5.1.

### 7.1 Four kinds

Each exchange line has a kind, `ExchangeKind`, which says where the gain or the loss comes from:

| `ExchangeKind` | Label | What it is |
|---|---|---|
| `DealersPart` | Exchange variance, dealer's part | what the bank or money changer took or gave, against the day's rate |
| `RateMove` | Exchange variance, rate's move | what the rate has done since the settled balance was booked or last revalued |
| `Realized` | Realized exchange gain or loss | the same move of the rate, when the payment changes no currency |
| `Revaluation` | Revaluation | the new worth of an open balance on a day, without a payment |

The diagram compares two payments of an invoice of EUR 1,000, booked at 4.00, on a day with the rate 4.05. The upper one
is made in AED, the lower one from a bank account in EUR:

```mermaid
flowchart LR
    V1["Booked value<br/>4,000"] -->|"RateMove<br/>loss of 50"| M1["Worth today<br/>4,050"]
    M1 -->|"DealersPart<br/>loss of 10"| K1["Taken by the bank<br/>AED 4,060"]
    V2["Booked value<br/>4,000"] -->|"Realized<br/>loss of 50"| K2["Taken by the bank<br/>EUR 1,000, worth 4,050"]
```

- **A loss** is a debit on the GL account of `gl.exchange-loss`; **a gain** is a credit on that of
  `gl.exchange-gain`. The two are never set off, and a figure of zero makes no entry.
- **On a document** a line of the first two kinds is headed "Exchange variance loss" or "Exchange variance gain".
- **Each settled balance** has an entry of its own for each kind, which names the document line of that balance. So each
  invoice shows its own difference.
- **A pegged balance** that is paid in another currency has no rate's move. The whole difference is the dealer's
  part, even after a change of the peg. When it is paid in its own currency, the difference is `Realized`.

### 7.2 The contract

`ExchangeMath` works out the differences. The builder uses it, and adds the entries (§10).

```csharp
public static class ExchangeMath   // pure: no clock, no database
{
    public static ExchangeOutcome Settle(MoneySide money, IReadOnlyList<SettledBalance> settled, int bookDecimals);
    public static decimal Share(Balance open, decimal amount, int bookDecimals);   // book value that leaves with it
}
public readonly record struct Balance(decimal Amount, decimal BookValue);   // positive = there is something to settle
public readonly record struct DayRate(int CurrencyId, decimal Rate, bool IsFixed)   // functional: 1, fixed
{
    public static DayRate From(RateChoice choice);   // Functional and Pegged are fixed; not for Missing
}
public sealed record MoneySide(DayRate Rate, EntrySide Side, Balance? Carried = null);   // Carried: of a wallet
public sealed record SettledBalance(DayRate Rate, decimal Settled, decimal Money, Balance? Open = null);
public sealed record ExchangeOutcome(bool IsExchange, decimal MoneyValue, IReadOnlyList<SettledPart> Parts);
public sealed record SettledPart(decimal Value, decimal DealersPart, decimal RateMove, decimal Realized);
```

- **`Settled`** is in the currency of the settled balance: what arrived or was sent, as the bank's notice shows.
  **`Money`** is the part of the payment that settles it, in the currency of the money.
- **The part `P`** of §7.3 is `Settled` when the two currencies are equal, whatever `Money` says; else it is `Money`.
- **`Side`** is that of the money entry (spec 0047 §3.2):
  - `Credit`: money goes out, or a supplier's wallet is used.
  - `Debit`: money comes in, or a customer's wallet is used.
- **A wallet settles only its own currency** (spec 0052 §3.5). For a settled balance in another currency, `Carried` is
  ignored.
- **In the outcome** a loss is positive and a gain negative.
- **A figure below zero** in the input is an `ArgumentOutOfRangeException`.

### 7.3 The steps, in this order

For each settled balance `i`, `Settle` compares three figures in the functional currency: `Kᵢ`, `Vᵢ` and `Mᵢ`. See
example 2 of §7.6.

| Letter | Meaning |
|---|---|
| `Pᵢ` | the part of the money that settles this balance, in the currency of the money (§7.2) |
| `Kᵢ` | what this part is worth; `K` is the worth of all the money |
| `Vᵢ` | the book value that leaves the balance |
| `Mᵢ` | what the settled amount is worth today |
| `σ` | 1 when money goes out, −1 when it comes in |

Every multiplication is a `DecimalMath.Multiply`, rounded to the decimals of the functional currency.

1. **Money.** `K` = `ΣPᵢ` at the day's rate; for a wallet, `Share(Carried, ΣPᵢ)` plus the excess (see below).
2. **Each part.** `K` is split into the `Kᵢ` with the weights `Pᵢ` and `largest-remainder`. While every `Pᵢ` is 0, as
   in an unfinished draft, every `Kᵢ` is 0.
3. **What the balance loses.** `Vᵢ` is the first of these that applies:
   - with `Open`, `Share(Open, Settled)` plus the excess;
   - with `Carried`, `Kᵢ`, because moving money between wallets earns nothing;
   - otherwise `Settled` at the day's rate.
4. **What it is worth today.** `Mᵢ` = `Vᵢ` for a fixed currency, else `Settled` at the day's rate.
5. **The differences** follow from these three figures:

| Settled balance | `DealersPart` | `RateMove` | `Realized` |
|---|---|---|---|
| in another currency than the money | `σ(Kᵢ − Mᵢ)` | `σ(Mᵢ − Vᵢ)` | 0 |
| in the money's currency | 0 | 0 | `σ(Kᵢ − Vᵢ)` |

They always add up to `σ(Kᵢ − Vᵢ)`, so the entries balance exactly, without a rounding entry.

**`Share(open, a)`** is the book value that leaves with the amount `a` from a balance of amount `O` and book value
`B`:

| When | `Share` | Why, or how |
|---|---|---|
| `0 ≤ a < O` | `B × a / O`, rounded once | the first share of `Allocate(B, [a, O − a], running-share)` |
| `a ≥ O > 0` | all of `B` | the last payment clears the rest |
| `O ≤ 0` | 0 | `Settle` then works as without `Open` or `Carried` |

**The excess** is what an amount `a` has above a balance with `O > 0`: `a − O`, at the day's rate. `FromBalance` adds it
to `Share` too, and with `O ≤ 0` it takes the whole amount at the day's rate. So a draft shows a figure, but the limits
of spec 0052 §7.5 keep the document from being closed.

**Example —** an invoice of EUR 1,000 stands at 4,000.00, and EUR 1,100 is settled at a day's rate of 4.05. The excess
is 100.00 × 4.05 = 405.00, so `V` = 4,000.00 + 405.00 = 4,405.00.

### 7.4 Money in a foreign currency

Money leaves and enters a foreign bank account or till at the day's rate, not at the value that the balance carries.
So its gain or loss shows when the balance is revalued, not at each payment.

**A revaluation** is a manual journal (spec 0050 §5.3): a line with amount 0 and a book value on the balance, against
gain or loss. See example 3 of §7.6.

**Kinds in a journal.** The builder decides the kind of each typed line on a GL account of `gl.exchange-gain` or
`gl.exchange-loss`:

- **A foreign line with amount 0** is a `Revaluation`.
- **A line in the functional currency** is a `DealersPart` when a foreign currency of the journal does not balance
  (§6.3), such as the loss of AED 12.50 in §4.3. The amounts of a journal stand at the day's rate, so this line is what
  the bank or the money changer took or gave.
- **Any other line** has no kind, such as a loss that moves from one GL account to another.

### 7.5 Which party a line names

A dealer's part names who took it, so that the cost of each dealer can be added up. It names:

1. the money changer of the document;
2. where there is none, the bank account of the money side;
3. where there is neither, nobody.

In a journal, a dealer's part names the card that the user puts on the line, else nobody. Every other exchange line
and the rounding entry name nobody.

- **A till or a wallet is no dealer.** So cash changed at an unnamed money changer has a dealer's part without a
  card.
- **A dealer** is a card of kind `gl.BankAccount`, or one of `gl.OtherParty` whose type has `IsDealer` (spec 0044
  §8.5). Another card is `Ledger.NotADealer`.

### 7.6 Examples

"Loss" and "Gain" are the GL accounts of §7.1.

**1. A pegged currency.** An invoice of USD 1,000 stands at 3,672.50, and the bank takes 3,680.00: Dr Trade payables
3,672.50, Dr Loss `DealersPart` 7.50 naming the bank account, Cr Bank 3,680.00.

**2. A floating currency.** An invoice of EUR 1,000 was booked at 4.00. The day's rate is 4.05, and the bank takes
4,060.00. So `K` = 4,060, `V` = 4,000 and `M` = 4,050.

| GL account | Kind | Currency | Amount | Debit AED | Credit AED |
|---|---|---|---:|---:|---:|
| Trade payables | | EUR | 1,000.00 | 4,000.00 | |
| Loss | `RateMove` | AED | 50.00 | 50.00 | |
| Loss, naming the bank account | `DealersPart` | AED | 10.00 | 10.00 | |
| Bank | | AED | 4,060.00 | | 4,060.00 |

**3. The same after a revaluation.** Before the payment, a journal revalued the invoice at 4.03: Dr Loss 30.00, Cr Trade
payables 30.00, both EUR 0.00. The payment then clears 4,030.00, with `RateMove` 20.00.

**4. A gain.** Noor Stores owes EUR 1,000, booked at 4.00. The day's rate is 4.05, and the bank credits 4,030.00. The
rate has brought 50.00, and the bank has kept 20.00: Dr Bank 4,030.00, Dr Loss `DealersPart` 20.00, Cr Trade receivables
4,000.00, Cr Gain `RateMove` 50.00.

**5. Part payments.** The invoice of example 1 is paid in three parts, by three vouchers or by three lines of one.
The bank takes 1,227.00 for each:

| Settled | Clears | Bank takes | `DealersPart` |
|---:|---:|---:|---:|
| USD 333.33 | 1,224.15 | 1,227.00 | 2.85 |
| USD 333.33 | 1,224.16 | 1,227.00 | 2.84 |
| USD 333.34 | 1,224.19 | 1,227.00 | 2.81 |
| **USD 1,000.00** | 3,672.50 | 3,681.00 | 8.50 |

**6. No currency changes.** The invoice of example 2 is paid from a EUR bank account at 4.05: Dr Trade payables EUR
1,000.00 / 4,000.00, Dr Loss `Realized` EUR 0.00 / 50.00, Cr Bank EUR 1,000.00 / 4,050.00. It is no exchange.

**7. Three currencies in one payment.** The bank takes 8,000.00 once, for the invoices of examples 2 and 1 and one of
AED 260.00. Farah types the parts 4,060 and 3,680; that of the third is what it settles. One exchange has all seven
entries, the six debits below and Cr Bank 8,000.00:

| Settles | Part of the money | Trade payables | Loss `RateMove` | Loss `DealersPart` |
|---|---:|---:|---:|---:|
| EUR 1,000.00 | 4,060.00 | 4,000.00 | 50.00 | 10.00 |
| USD 1,000.00 | 3,680.00 | 3,672.50 | | 7.50 |
| AED 260.00 | 260.00 | 260.00 | | |
| **In all** | 8,000.00 | 7,932.50 | 50.00 | 17.50 |

**8. The customer's bank keeps a fee.** Noor Stores owes USD 1,000, booked at 3,672.50. Acme's bank changes what
arrives into AED. The user enters the two amounts of its notice:

| Arrived | Bank credits | Clears | Loss `DealersPart` | Stays owed |
|---:|---:|---:|---:|---:|
| USD 1,000.00 | 3,650.00 | 3,672.50 | 22.50 | nothing |
| USD 990.00 | 3,613.50 | 3,635.78 | 22.28 | USD 10.00 / 36.72 |

In the second row the customer's bank has kept USD 10.00. Noor Stores still owes them, because they are above the limit
of a small difference (spec 0052 §4.2).

**9. Wallets.** A wallet and an invoice have the same currency, so the difference is `Realized`:

- **A supplier's wallet** of EUR 1,000 carries 4,050 and pays an invoice that stands at 4,000: Dr Trade payables 4,000,
  Dr Loss `Realized` 50, Cr Wallet 4,050.
- **A customer's wallet** that carries 4,000 settles an invoice that stands at 4,050: Dr Wallet 4,000, Dr Loss
  `Realized` 50, Cr Trade receivables 4,050.

### 7.7 One payment, several movement types

The entry on a bank account or a till names a movement type, which says what the money was for (spec 0046 §3.2). One
payment may cover equipment and other things. The money then has one entry for each movement type, so the cash flow
statement is right.

- **What the rule passes.** `Movements` of a `SettledLine` (§10) says how the line's part of the money divides: movement
  types, each with a weight. Without it, the part has the movement type that `Set` of the `MoneyLine` gives.
- **The amounts.** The part of each line is split by its weights, with `largest-remainder` (§5.1). What falls to one
  movement type is added up over all lines, and makes one entry.
- **The book value.** The worth `K` of all the money (§7.3) is split over these entries by their amounts, in the same
  way. So together they are worth what one entry would be.
- **All else is equal.** The entries have the same rate, details and `ExchangeGroup`. The exchange lines are worked out
  from the money as a whole.
- **The slot of the money** admits several entries, as with `EntryCount.Any`.
- **Only the money of a bank account or a till is split.** A wallet names no movement type.

**Example —** an invoice of AED 4,200.00 bills a machine for AED 3,000.00 and spare parts for AED 1,000.00, both with 5%
VAT. Half of it is paid, AED 2,100.00. The rule passes the parts of the whole invoice as weights, 3,150.00 and 1,050.00.
So this payment covers both in proportion:

| Entry | Movement type | Debit | Credit |
|---|---|---:|---:|
| Trade payables | | 2,100.00 | |
| Bank | Purchase of equipment | | 1,575.00 |
| Bank | Payments to suppliers | | 525.00 |

## 8. Quantities that must balance

Usually an entry of a quantity may stand alone, as in a sale. When goods move from one store to another, however,
what leaves must arrive.

Quantities have to balance only where the shape says so, with `Balances`. It names the value quantity, the control
quantity or both. For each item and unit, the signed quantities then add up to zero: `+` on a debit, `−` on a credit.

**Example —** 20 crates of fruit go from one store to another, each a GL account of its own. The shape declares
`Value`: Dr 20 `EA`, 187 `KG`; Cr 20 `EA`, 190 `KG`. The value quantities, 20 and 20, balance. The weight is the
control quantity, and may differ.

## 9. Tax facts

A tax return needs more than the amount of a tax. A *tax fact* says what was taxed, at which rate, on whose paper,
and when. It is one row beside the tax entry (spec 0047 §3.3).

### 9.1 One tax entry for each line and code

Each document line with a tax code makes one tax entry, with its fact. The entry names that line, as the line's revenue
or cost does. It stands on the GL account of `gl.output-tax` for a sale and `gl.input-tax` for a purchase. A zero-rated
or exempt line has one too, with an amount of zero, so that one place holds every tax fact.

| Tax code (spec 0046 §8) | Tax entry | `Rate` of the fact |
|---|---|---|
| `Standard`, sale | the tax charged | that of the supply date |
| `Standard`, purchase, recoverable | the tax claimed | that of the supply date |
| `Standard`, purchase, not recoverable | zero; the tax joins the cost | that of the supply date |
| `ZeroRated`, `Exempt` | zero | 0 |
| `OutOfScope`, or no code | none, and no fact | – |

**Example —** Acme sells stationery for 1,000 with 5% VAT on line 1, and exports paper for 400, zero-rated, on line
2:

| Line | Entry | Debit | Credit | Tax fact |
|---|---|---:|---:|---|
| – | Trade receivables | 1,450.00 | | |
| 1 | Sales | | 1,000.00 | |
| 1 | VAT payable | | 50.00 | base 1,000, rate 0.05 |
| 2 | Sales | | 400.00 | |
| 2 | VAT payable | | 0.00 | base 400, rate 0 |

### 9.2 Rate and amounts

- **The supply date picks the rate** (spec 0046 §8). A `Standard` code without a rate on that day is the problem
  `Dated.NoneInForce`, on the line.
- **A credit memo** takes the tax rate of the supply that it corrects: the rule passes it in `TaxLine.Rate`. Its
  supply date is the date of the memo, and §9.3 says which tax period follows.
- **The amount is the one on the paper.** The document checks how far it is from base × rate (specs 0050 §4.3 and
  0054 §3.2).
- **`BaseValue`** is the base at the rate of exchange of its entry. Every tax entry has such a rate.

**Example —** VAT rises from 5% to 7% on 1 January. A credit memo to a customer with the supply date 10 January corrects
a supply of December. It gives back 5%, and reduces the tax of January.

### 9.3 Who fills what

The posting rule passes what the paper says, and the builder adds what can be worked out from it:

| Field | Filled by | Required |
|---|---|---|
| `TaxCodeId`, `Base`, `SupplyDate` | the rule, from the line | always |
| `Rate`, `BaseValue` | the builder, where they are empty | always |
| `PartyId`, `PartyName`, `PartyTaxNumber` | the rule, from the paper | id or name, when tax is claimed |
| `PaperNumber`, or `IsOwnPaper` | the rule; the poster fills in the company's own number | when tax is charged or claimed |
| `PaperDate`, `ReceivedOn` | the rule | when tax is claimed |
| `ItemId`, `Quantity`, `UnitId`, `ServiceFrom`, `ServiceTo` | the rule, from the line | never |

- **On a manual journal** the user types what the paper says in the tax fields of the line (spec 0050 §5.5). The party
  is one of `gl.Party`, or the name and tax number on the paper.
- **What a country asks for besides,** such as the tax number of a supplier, is checked by the distribution.

**The day that decides the tax period** is worked out, not stored: `TaxPeriods.DayOf(side, supplyDate, receivedOn)`.

- **For a sale** it is the supply date.
- **For a purchase** it is the later of the supply date and the day the paper was in hand.
- **A tax return** takes the entry into the period of that day. When that period is declared already, it takes the
  entry into the first one that is not.

### 9.4 When a tax GL account needs a fact

A tax GL account is one that a purpose for input or output tax names (spec 0046 §7.2). An entry on it usually charges
or claims a tax, and has a fact:

- **On a tax GL account** every entry needs a fact, else `Ledger.TaxFactMissing`.
- **On any other GL account** an entry may not have one, else `Ledger.TaxFactNotAllowed`.

An entry that taxes nothing is the exception. It only moves tax that earlier entries have charged or claimed. A manual
journal (`IsJournal`, spec 0047 §6.1) may leave the facts out in two cases:

- **It settles or pays a tax return.** Each of its entries on a tax GL account has no tax code, and names the period of
  the return in its service dates. Every other entry stands on a GL account of `gl.tax-settlement` or `gl.rounding` (spec
  0046 §7.2), or has a bank account or a till as its card.
- **It only moves tax.** All its entries stand on tax GL accounts, as when a balance moves to a new one.

Any other document type may leave them out in a slot with `MayLackTaxFact` (§3.1), such as a document that books the tax
return of a quarter.

The diagram puts these rules together, for one entry:

```mermaid
flowchart TD
    A{{"Is the entry on a<br/>tax GL account?"}} -->|"no"| N["It may not<br/>have a fact"]
    A -->|"yes"| B{{"Is its journal, or its slot,<br/>one of the exceptions?"}}
    B -->|"yes"| O["It needs no fact"]
    B -->|"no"| F["It needs a fact"]
```

**Where the net tax stands.** A company may keep it on a GL account of its own, such as "VAT due", which
`gl.tax-settlement` names. Or it leaves the net tax on its tax GL accounts, where the service dates tell one return from
another. In both cases each tax GL account needs a rule that asks for service dates (spec 0046 §5.5).

**Example, without a GL account for the net tax —** for the first quarter, VAT payable holds 5,000.03 in credit and
Recoverable VAT 1,800.01 in debit. The tax authority rounds both, so the return says 5,000.00 − 1,800.00 = 3,200.00. One
journal settles the return, and a second one pays it:

| Journal | GL account | Service dates | Debit | Credit |
|---|---|---|---:|---:|
| settles | VAT payable | 1 January to 31 March | 1,800.03 | |
| | Recoverable VAT | 1 January to 31 March | | 1,800.01 |
| | Rounding differences | – | | 0.02 |
| pays | VAT payable | 1 January to 31 March | 3,200.00 | |
| | Bank | – | | 3,200.00 |

After the first journal, VAT payable holds 5,000.03 − 1,800.03 = 3,200.00 in credit for this quarter, and after the
second one nothing.

**Example, with the GL account "VAT due" —** the first journal reads Dr VAT payable 5,000.03, Cr Recoverable VAT
1,800.01, Cr VAT due 3,200.00 and Cr Rounding differences 0.02. The second one debits VAT due and credits the bank. It
has no entry on a tax GL account, so it needs no service dates.

## 10. The builder

A posting rule gives the builder roles, amounts and details. The builder finds the GL accounts and the rates, works
out the book values, and adds the exchange lines, the rounding entry and what the tax facts lack.

```csharp
public interface ITransactionBuilders   // scoped
{
    ValueTask LoadAsync();   // awaited once, before the first rule: the tax codes that AddTax needs, from memory
    TransactionBuilder New(TransactionShape shape, TransactionHead head);
    Task<IReadOnlyList<BuiltTransaction>> CompleteAsync(IReadOnlyList<TransactionBuilder> builders); // in order
}
public sealed record TransactionHead(DateOnly DocumentDate, DateOnly EventDate, DateOnly PostingDate)
{
    public string PartKey { get; init; } = "main"; public bool InAuditorPeriod { get; init; }
    public int? BookedForId { get; init; } public int? EmployeeId { get; init; }
}
public abstract class TransactionBuilder
{
    public abstract void Add(string role, int currencyId, decimal amount, Action<EntryDraft>? set = null,
        EntryValue? value = null, EntrySide? side = null, PurposeAsk? ask = null);
    public abstract decimal AddTax(string role, int currencyId, TaxLine tax, DocumentLineEntity? line = null);
    public abstract void Settle(MoneyLine money, IReadOnlyList<SettledLine> lines);
    public abstract void ClearRest(BalanceRow taken, LastPayment? last = null, DocumentLineEntity? line = null);
}
public sealed record LastPayment(int MoneyCurrencyId, DateOnly DocumentDate, int? DealerCardId = null); // §6.5
public sealed record EntryValue   // null = at the day's rate of the document date
{
    public static EntryValue OfDay(DateOnly date); // the line's own date
    public static EntryValue AtRate(decimal rate, int? exchangeRateId); // of an earlier document
    public static EntryValue FromBalance(BalanceRow balance); // §6.4
    public static EntryValue Rest { get; } // §6.5
    public static EntryValue Given(decimal bookValue); // with an amount of 0
    public ValueBasis Basis { get; } // OfDay, AtRate, FromBalance, Rest, Given
    // and get-only, null when not given: Date, Rate, ExchangeRateId, Balance, BookValue
}
public sealed record TaxLine(int TaxCodeId, decimal Base, decimal Tax, DateOnly SupplyDate) // Tax: as on the paper
{
    public decimal? Rate { get; init; } // of the tax; null = that of the supply date
    public EntryValue? Value { get; init; } // OfDay or AtRate
    // PartyId, PartyName, PartyTaxNumber, PaperNumber, PaperDate, ReceivedOn, IsOwnPaper,
    // ItemId, Quantity, UnitId, ServiceFrom, ServiceTo as in TaxFactDraft
}
public abstract record SettlementPart(string Role, int CurrencyId)
{
    public BalanceRow? Balance { get; init; } // what it takes from: Carried or Open of §7.2
    public DateOnly? RateDate { get; init; } // null = the document date
    public PurposeAsk? Ask { get; init; } public Action<EntryDraft>? Set { get; init; }
}
public sealed record MoneyLine(string Role, int CurrencyId) : SettlementPart(Role, CurrencyId)
{
    public EntrySide? Side { get; init; } public int? DealerCardId { get; init; }
}
public sealed record SettledLine(string Role, int CurrencyId, decimal Settled, decimal Money)
    : SettlementPart(Role, CurrencyId)
{
    public DocumentLineEntity? Line { get; init; }
    public IReadOnlyList<MoneyMovement>? Movements { get; init; } // §7.7; null = the one that Set of the money gives
}
public sealed record MoneyMovement(int MovementTypeId, decimal Weight);
public sealed record BuiltTransaction(TransactionDraft? Draft, bool IsFinished,
    IReadOnlySet<int> GivenGLAccounts, // places in Draft.Entries whose GL account no purpose found (§3.2)
    IReadOnlyList<LedgerProblem> Problems, IReadOnlyList<RateChoice> RatesUsed) // for IRateReader.Guard
{
    public static BuiltTransaction ByHand(TransactionDraft draft);
}
```

**Making a builder.** In a posting rule, `context.New(shape)` gives a builder. It takes the head from the document (spec
0049 §3.2), and the shape of that name from the register, with the slots added to it (§4.4).

**Adding entries**

- **The role gives the rest.** Its slot says the side. When the slot has one purpose, the builder asks that purpose
  for the GL account.
  - `side` is needed for `Either`.
  - `ask` or `GLAccountId` is needed when the slot has no purpose, or several.
- **A `GLAccountId` that `set` fills in holds,** and no purpose is asked. Where the slot has purposes, the GL account
  must stand in a section that one of them allows (§3.2), else the entry is refused with `Ledger.EntryNotAllowed`. So a
  rule may book the cost of work that is not delivered yet on "Work in progress", an asset, and leave that of delivered
  work to the purpose.
- **The line.** A rule names the document line that an entry comes from: `e.Line = line` in `set`, and `line` or `Line`
  in the other calls. In a transaction that is booked for another document, `e.BookedForLine` names the line there (spec
  0047 §6.1).
- **What the purpose is asked with.** Without `ask`, it is the entry's currency, card, center, item and movement
  type. An empty movement type is asked as the function of the center.
- **`AtRate`** takes the rate of an earlier document, as a credit memo takes that of its invoice (§6.1). The rate holds
  even when it was replaced since (spec 0043 §5.3).
- **`AddTax`** gives back the tax that joins the cost: all of it when the code is not recoverable, else 0. It adds
  nothing for `OutOfScope`.
- **A tax fact in `e.TaxFact`** of an entry added with `Add`, as in a journal, gets its empty rate and base value in
  the same way (§9.3).
- **`Settle`** is called once for each movement of money. It adds the money, in one entry or one for each movement type
  (§7.7), each line on the other side, and the exchange lines.
- **`ClearRest`** clears the value of an invoice on which no amount is owed, and works out the kind of the gain or loss
  (§6.5).
  - `taken` is what other documents have on the invoice.
  - `last` is the last payment, with its dealer as in §7.5. It is null when there is none or when it changed no
    currency, and always on a credit memo and at a Cancel. The kind is then `Realized`.

**Finishing.** `CompleteAsync` does the rest, in this order:

1. It reads the day's rates and the tax rates, and asks for all GL accounts in one call per document date.
2. It values the entries one after the other, in the order in which the rule added them, whether by settlement (§7),
   by share of a balance (§6.4) or by rate (§6.1). So a rule adds a new payable before the `Settle` that pays it.
3. It puts a journal that changes a currency into one exchange (§6.3), and gives typed gains and losses their kind
   (§7.4).
4. It gives what is left to the entries that §6.5 names, the rounding entry (§5.2) among them.
5. It drops entries without amount, value, quantity and tax fact. When none is left, `Draft` is null.

**`RatesUsed`** lists the rates that were chosen for a date. The posting service has them compared again under the lock
(spec 0047 §6.4). It also asks the user about an old rate (`Gl.Rates.Stale`), so the builder reports no problem for one.
Two rates are not in the list, so they are neither compared nor asked about:

- **The rate of `AtRate`,** which was chosen when the entries of the earlier document were worked out.
- **The rate on the day of the last payment.** `ClearRest` reads only whether the invoice's currency was pegged then.

**When something is missing or wrong**

- **What is missing** comes back in `Problems`, on its line: a rate (`Gl.Rates.Missing`), a GL account
  (`Gl.Purposes.NotFound`, `Gl.Purposes.Ambiguous`) or the rate of a tax (`Dated.NoneInForce`).
  - For an entry in a role of §3.3, such as an exchange loss, the problem stands on no line, even if the entry names
    one. The problem has neither `Line` nor `Field`, and shows at the top (spec 0049 §4.2). This also holds for the
    second check (§4).
- **The transaction is then *unfinished*:** `IsFinished` is false.
  - The entry stays without a value (spec 0047 §3.3) or without a GL account. A settlement without a rate gets no
    exchange lines.
  - While an entry of a currency lacks its value, step 4 gives nothing in that currency: an entry with `Rest` has no
    value either, and no gain, loss or rounding entry is added.
  - The posting service leaves out its `Ledger.GLAccountMissing` and `Ledger.NotBalanced`, which would only repeat the
    problem.
- **What a user typed never throws.** A tax code of the other side is the problem `Ledger.TaxCodeNotAllowed`, and a
  negative figure in `Settle` is `Ledger.NegativeNotAllowed`. The transaction is unfinished.
- **A defect of the rule throws** `InvalidOperationException`:
  - an unknown role, or a missing `side`;
  - `Settle` or `ClearRest` against the `ExchangeUse`;
  - `AddTax` on a role without a tax purpose;
  - a `BalanceRow` without GL account or currency, or one that was read by role (§6.4).
- **Too many decimals** are not rounded in silence: the ledger refuses them (`Ledger.TooManyDecimals`).

## 11. Performance, telemetry, composition

### 11.1 Performance

Nothing here runs under the ledger lock. The targets are measured with warm caches.

| Operation | Round trips | 10 entries | 70,000 entries |
|---|---|---:|---:|
| `CompleteAsync` of the builder | 0, or 1 for the facts of cards not yet read | 2 ms | 400 ms |
| The second check | 0, or 1 for the facts of cards not yet read | 0.5 ms | 200 ms |

`gl-accounts/posted-by` takes 1 round trip, for the version tags and the GL account under the reader's filter. Its
target is 20 ms p95 in the service.

Charts, purposes, tax rates and currencies are in memory (specs 0043 §9, 0046 §10, 0039 §4). The ledger's first round
brings the facts of cards (spec 0047 §6.3).

### 11.2 Composition

There are no options. `GlFeature` registers the services, the value sets, the labels of `EntryRoles`, the startup
check and `contribution.Confirmation("Ledger.CurrencyChanged")`.

### 11.3 Telemetry

- **Counter** `tellma.gl.rules.problems` of the meter `Tellma.Module.Gl`, with the tag `code`, counted only when a
  document is closed.
- **Log** `GlEntryNotAllowed(documentType, shape, role, reason)` at Warning, except for manual journals. No amount
  and no name is logged.

## 12. Testing

Unit tests are in `test/module/gl/Tellma.Module.Gl.Tests/Rules/`, integration tests in
`test/core/Tellma.Core.IntegrationTests/Gl/`.

**Unit: shapes and the second check**

- Each row of §4.2, refused and passed, with the texts of §4.3, and each refusal of §3.4.
- A loaded transaction with one changed entry: a zero entry or a missing tax fact is refused on the changed one, and not
  on one that the user left as it was.
- A missing rate shows once.
- An added slot holds for its document type only: in the builder, the check, `posted-by` and the labels.
- A purpose with rows for two banks accepts both. It accepts neither a third bank nor one whose row starts the day
  after.
- A purpose with a row for each function finds that of the center.
- A GL account that the rule gives holds, although the purpose has a row for another one. It passes in a section that the
  purpose allows, and is refused in any other.
- An entry below zero in a slot without `MayBeNegative` is refused in a transaction that the document books for itself.
  In one that is booked for another document it passes.
- The second transaction of spec 0047 §8.3, with debits only, passes. With 0.01 more on one entry it is
  `Ledger.CurrencyNotBalanced`.

**Unit: rounding, values and payments**

- Every example of §5 to §9, exactly and through the builder, with sides, kinds, cards, links and lines.
- The rounding entry at its limit, and 0.01 above it.
- `FromBalance` with a negative entry, and with more than the balance holds. A `BalanceRow` read by role throws.
- Two lines that take from one balance, and two that share an amount, are moved: every share stays the same.
- GBP: an invoice of 1,000 is booked at 4.80. At 4.93 the bank takes 4,950.00 for it: `RateMove` 130.00,
  `DealersPart` 20.00.
- USD: an invoice of 1,000 is booked at 3.6725, and the peg changes to 3.70. Paid with AED 3,710.00, it has
  `DealersPart` 37.50. Paid from a bank account in USD, it has `Realized` 27.50.
- Each row of the last table in §6.5, after a payment with two kinds of exchange lines and after one without any.
- USD: an invoice of 1,000 is booked at 3.6725 and paid with AED 3,672.50, without an exchange line. Closed again at
  3.70, the invoice has a gain `DealersPart` of 27.50 that names the bank.
- Example 5 of §7.6, paid from bank and wallet in two `Settle` calls, and for an invoice booked in the same call.
- Example 7 of §7.6 with `Money` 0 on the third line.
- Two invoices with the same two movement types are paid in one call: the money has two entries.
- A payment of USD 1,000.00 from a bank account in USD falls to three movement types, with USD 333.33, 333.33 and
  333.34. The entries are worth 1,224.16, 1,224.15 and 1,224.19, together 3,672.50, and pass the second check.
- USD 0.10 of an invoice, which stand at 0.37, are cleared as a small difference: the loss takes 0.37.
- A wallet of EUR 1,000 that carries 4,000 fills another: 4,000 moves, and there is no gain.
- Trade payables moves to another GL account, by a new row or by a change of the row. A payment clears an older
  invoice where it stands. A new invoice goes to the new GL account.
- A till without a money changer has no card on the dealer's part.

**Unit: journals**

- A journal with Dr 3 × EUR 10.02 at 4.1250 and Cr AED 124.00 asks. After a yes it is one exchange, with 0.01 of
  rounding.
- Each question of §4.3, and one for a journal with both a gain and a loss.
- The loss of AED 12.50 in §4.3 is a `DealersPart`, with the bank account on its line and without a card. A customer on
  that line is `Ledger.NotADealer`. A loss that moves from one GL account to another has no kind.
- A prepaid cost moves from service month May to June on one balance-sheet GL account that asks for service dates. It is
  not `Ledger.SameOnBothSides`.

**Unit: tax**

- A tax code of the other side, or a negative `Settled`, is a problem on its line, not an exception.
- A fact given with `Add` gets its rate and base value. Without a rate on the supply date it is `Dated.NoneInForce`.
- A journal with Dr Bank fees 10.00, Dr Recoverable VAT 0.50, Cr Bank 10.50 passes, but not without a party.
- Both journals of each example of §9.4 pass without a fact. An entry on a tax GL account without its service dates is
  `Ledger.TaxFactMissing`. One more entry on an expense, other than the rounding, makes each of them so.
- A journal whose entries all stand on tax GL accounts passes without facts.
- The same entries of another document type pass only in slots with `MayLackTaxFact`.

**Property tests,** 10,000 cases each with a printed seed, 0 to 4 decimals and amounts up to 12 digits:

- Part payments that end at zero clear exactly the book value, in one transaction or in several.
- `Settle` balances for 1 to 50 balances in 1 to 4 currencies: settled values + `σ` × (losses − gains) = money.
- A receipt is the payment with opposite signs.
- With a fixed currency `RateMove` is 0. In one currency, only `Realized` may differ from 0.
- An invoice of 1 to 200 foreign lines never needs more rounding than the limit.
- What the builder makes from a random shape passes the second check. Another side, role or GL account, an entry left
  out, or 0.01 on one value is refused, here or by the ledger.

**Integration**

- Acme's van hire lists a missing purpose at Save, and can be closed once the purpose has a row.
- A document whose rule credits a GL account outside its shape cannot be closed, and the log event is written.
- An invoice of EUR 1,000 is paid, its rate is replaced, and it is closed again. It ends at 0.00 in both currencies.
- An invoice of EUR 1,000 is closed at 4.05. The rate is replaced by 4.15, and the invoice stays as it is. A credit memo
  of EUR 100 is closed at the first attempt, with 405.00 and a link to the replaced rate.
- A purchase invoice of EUR 1,000 at 4.00 is revalued to 4,030.00, and EUR 500 of it is paid in AED. A credit memo for
  the other EUR 500 leaves it at 0.00 in both currencies, with a gain `Realized` of 15.00 that names nobody.
- A payment settles two invoices, each with an exchange loss, and no center is found for the loss. Closing is refused
  with `Ledger.DetailRequired`, which has neither `Line` nor `Field`.
- Lists show and filter the labels in English and Arabic. The client metadata has those of Acme, a retired one
  included.
- `posted-by`: a row that ends tomorrow, a GL account closed to journals, one that is not readable (404), a hidden
  purpose.
- A reversal of each transaction of §7.6 posts without this check.
- The round trips of §11.1 are counted here. Its times are measured nightly.

## 13. Definition of done

- §2 to §11 are built, registered by `GlFeature`, and pinned by the tests of §12 on Windows and Linux.
- Every code, role of §3 and kind of §7.1 has its English and Arabic text.
- The README of the module shows a shape, a rule and a settlement in another currency.

## Decisions record

1. **Shapes are code, not records** — they describe what the program does; a company configures purposes (§3).
2. **The check knows only the shape and the entries** — repeating the rule's arithmetic would repeat its mistakes
   (§4).
3. **Zero-rated and exempt supplies have a tax entry of zero** — one place holds every tax fact (§9.1).

## Review flags

1. **Gains on foreign money wait for the revaluation** (§7.4). Flips if a company trades much between its own foreign
   bank accounts.
2. **A journal that changes a currency asks once** (§6.3) versus refusing.
3. **The dealer's part of unnamed cash names nobody** (§7.5) versus making the money changer required.
