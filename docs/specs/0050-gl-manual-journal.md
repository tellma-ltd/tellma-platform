# Spec: GL: Manual journal

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

Most entries come from documents such as invoices and payments. The others are typed by a person:

- an accrual or a correction;
- the auditor's adjustments, and the closing of a year;
- a balance that moves to another GL account.

The document for these is the **manual journal**. One line of it is one entry. What has a document of its own does not
go into a journal. So a small difference, an amount that is written off and money that an owner takes out go on a
payment or receipt voucher (spec 0052).

Much of what a journal does comes from other specs. Specs 0041 and 0049 give a document its states, numbers, posting
and correction. Spec 0046 says which details each GL account asks for, and spec 0048 checks the transaction. This spec
adds:

- the fields of a journal, and what Save and Close do with them, also for tax and the closing of a year (§3 to §5);
- the grid and the form in which a person types entries without knowing those rules (§6);
- the stock type Journal voucher, and a base from which a distribution derives further journal types, each with its
  own numbers, rights and page (§2).

## Goals / Non-goals

**Goals**

- A bookkeeper types a journal and is asked only for what each GL account needs, under its own names.
- What is not allowed cannot be picked, and is refused at Save.
- The balance shows while typing.
- A tax typed by hand carries what a tax return asks for.
- The auditor's adjustments and the closing entries of a year can be posted when all months are closed.
- An assistant can prepare a complete draft.
- A second journal type takes a few short classes and a small page.

**Non-goals (explicitly out of scope)**

- **Recurring journals, and journals that reverse themselves.**
- **Approval steps.**
- **Payments and receipts** — spec 0052.
- **Loading journals from an Excel file.**
- **Reports** — spec 0051.

## 1. Placement and vocabulary

A distribution derives its journal types from the base classes, so these stand in the abstractions. The implementation
is in the module itself.

| Piece | Location |
|---|---|
| Entities, base classes, `JournalShapes`, `Journal<…>()` | `Tellma.Module.Gl.Abstractions`, namespace `Tellma.Module.Gl.Journals` |
| Service, checks, the operation `rates`, the client metadata of §6.2 | `Tellma.Module.Gl`, the same namespace |
| `tmGlJournal`, `tmGlDetailColumn` and their types | `@tellma/module-gl/journal-types`, at most 1 KB, read by entity declarations |
| `TmGlJournalKit`: `tm-gl-journal-fields`, `tm-gl-journal-lines` | `@tellma/module-gl/journals`, a lazy chunk |
| The window of the Details cell, with the form of spec 0046 §9.4 | a chunk of its own, loaded when it or the form of a line first opens |
| `JournalConformanceTests<T, TLine>` (§11) | `Tellma.Testing.Distribution` (spec 0038 §8) |

Code blocks are sketches with normative names. Documentation comments and cancellation tokens are left out.

- **Journal** — a document whose user types its entries: any type derived from `JournalEntity`.
- **Journal voucher** — the stock journal type `gl.JournalVoucher`, with the prefix `JV`.
- **Detail** — one of the thirteen facts of an entry beside its GL account and amount, such as center or card (spec
  0046 §5.1).
- **Tax line** — a line with a tax code (§5.5).
- **Locked** — said of a detail with one possible value, which Tellma fills in.
- **Value** — the amount of a line in the functional currency, in which the books are kept.
- **Closed** — a closed journal is final, and its entries stand in the books (spec 0041 §5.1). A closed month or
  auditor's period takes no more entries (spec 0043 §7).
- **Listed** — said of a finding that lets a Save pass. It stands under "Before closing" on the page, and only holds
  up the closing of the journal (spec 0041 §6.2).
- **Draft entries** — the entries that closing the journal would add. Every Save works them out (spec 0049 §4.1).
- **Auditor's period** — the thirteenth period of a fiscal year, beside its twelve months. It has only the year's last
  day, and takes the entries of the audit (spec 0043 §1). That of 2026 has the code `2026-A`.

**Terms of other specs:** posting date and peg (spec 0043); card (spec 0044); center, top center, item, unit, value
quantity and control quantity (spec 0045); purpose, movement type, movement root, function and tax code (spec 0046);
part key (spec 0047); shape, role, slot, minor unit, tax fact and tax GL account (spec 0048); open for changes (spec
0041); invoice card and wallet (spec 0052).

**In the examples,** Acme Trading keeps its books in AED. Dr is a debit and Cr a credit, and a figure in parentheses
is negative.

## 2. What a distribution writes

The journal voucher is ready to use. For a further journal type, a distribution writes a few short classes, which say
how the type differs from the common base. Acme keeps the auditor's adjustments apart, with their own numbers and
rights:

```csharp
[Table("AuditAdjustments", Schema = "acme"), DocumentType("AA")]
[ApiResource(Description = "Adjustments that the auditor asks for.")]
public class AuditAdjustment : JournalEntity<AuditAdjustmentLine>
{
    [Tracked, MaxLength(30)] public string? AuditorReference { get; set; }
}
[Table("AuditAdjustmentLines", Schema = "acme")]
public class AuditAdjustmentLine : JournalLineEntity;

public class AuditAdjustmentFields : JournalFields<AuditAdjustment, AuditAdjustmentLine>
{
    protected override void Define() { base.Define(); Needed(x => x.AuditorReference); }
}

public class AuditAdjustmentPosting : JournalPosting<AuditAdjustment, AuditAdjustmentLine>
{
    protected override void Define() { base.Define(); Ignored(x => x.AuditorReference); }
}

contribution.Journal<AuditAdjustment, AuditAdjustmentLine>(
    j => j.Fields<AuditAdjustmentFields>().Posting<AuditAdjustmentPosting>());
```

- **The two entities** are the tables of the type. `AA` is the prefix of its numbers.
- **`AuditAdjustmentFields`** makes the auditor's reference a needed field.
- **`AuditAdjustmentPosting`** says that a change of the reference changes no entry. Any field that a type adds feeds
  the entries, unless the rule names it with `Ignored` or it has `[FeedsNoEntry]` (spec 0049 §5.2).
- **`Journal<…>()`** registers the type (§10).

In the browser, the type has a declaration, a list and a page:

```ts
// audit-adjustment.ts
export const auditAdjustments = tmEntity('acme.AuditAdjustment', { section: 'financials', order: 11,
  icon: 'stamp', details: () => import('./audit-adjustment-page'), lazy: () => import('./audit-adjustment-list') });
// audit-adjustment-list.ts, with tmGlJournal from '@tellma/module-gl/journal-types'
export default tmGlJournal('acme.AuditAdjustment', { columns: ['AuditorReference'] });
// audit-adjustment-page.ts
@Component({ selector: 'acme-audit-adjustment-page',
  imports: [TmDetailsKit, TmDocumentKit, TmGlJournalKit], template: `
  <tm-document-page>
    <tm-gl-journal-fields />
    <tm-field path="AuditorReference" />
    <tm-gl-journal-lines />
  </tm-document-page>` })
export default class AuditAdjustmentPage {}
```

The rest is texts, a migration and two test classes (§11). Everything in §3 to §9 comes with the base.

Some needs go beyond that:

| When this is not enough | What the distribution writes |
|---|---|
| A field on the stock voucher or its lines | `UseEntity<JournalVoucher, …>()` or `UseEntity<JournalVoucherLine, …>()`, with a name that starts with `Distro`, and a place for it on the page (specs 0037 Part K, 0042 §7.3) |
| One more needed or hidden field, also from a date on | `.DocumentFields<JournalVoucher, …>()` (spec 0041 §7) |
| A detail as a column of its own, so that it can be pasted | the place `lines` with `tmGlDetailColumn('Center')` (§6.2) |
| A stop or a warning, for one type or for all journals | an `IDocumentCheck<T>`; for all, an open class `where T : JournalEntity` |
| A type limited to some sections of the chart | in its rule, `Shapes => [JournalShapes.Typed("acme.audit-adjustment", PostTo.Sections(…))]` (§5.1); in its fields, `Hidden(x => x.ClosesYear)` |
| Another printed paper, or a further one | `.Print<JournalVoucher, AcmeJournalPrint>(…)` (§6.1) |
| A GL account that only one journal type may use | `OnlyFromType` on that GL account (spec 0046 §4.1) |
| Entries besides the typed ones | a `PostingExtension<T>` (spec 0049 §8.2) |

## 3. The model

A journal has a header, which says what happened, and lines, which say what to enter in the books. Every journal type
has the columns below, because they stand in common base classes, and may add its own. The diagram shows the records
of a journal voucher, and what it leaves in the ledger:

```mermaid
erDiagram
    JournalVoucher ||--o{ JournalVoucherLine : "has"
    GLAccount |o--o{ JournalVoucherLine : "is named by"
    JournalVoucher ||--o{ Transaction : "books"
    Transaction ||--o{ Entry : "has"
    JournalVoucherLine |o--o{ Entry : "is named by"
```

A closed journal has one standing transaction, beside those that a module adds (§5.1). Any others are transactions that
a correction took back, and the reversals that did so.

These are the base classes, and the journal voucher that derives from them:

```csharp
public abstract class JournalEntity : PostingDocumentEntity, IJournalDocument   // spec 0049 §3.1
{
    // the columns of §3.1
    public abstract IReadOnlyList<JournalLineEntity> GetLines();   // for code that serves every journal type
}
public abstract class JournalEntity<TLine> : JournalEntity where TLine : JournalLineEntity
{
    [NotMapped] public List<TLine>? Lines { get; set; }   // GetLines returns them
}
public abstract class JournalLineEntity : DocumentLineEntity;   // the columns of §3.2; [TableType] is inherited

// the needed and hidden fields named in §3.1 and §3.2
public class JournalFields<T, TLine> : DocumentFields<T>;
// the operation rates (§6.4)
public class JournalService<T>(…) : PostingDocumentService<T>(…) where T : JournalEntity, new();

[Table("JournalVouchers", Schema = "gl"), DocumentType("JV")]
public class JournalVoucher : JournalEntity<JournalVoucherLine>;
[Table("JournalVoucherLines", Schema = "gl")]
public class JournalVoucherLine : JournalLineEntity;
```

### 3.1 The header: `gl.JournalVoucher` → `gl.JournalVouchers`

The header has the columns of `DocumentEntity` (spec 0041 §3.1) and of `PostingDocumentEntity` (spec 0049 §3.1), and
three of its own. **Needed to close** means that Save accepts the journal while the field is empty, and Close does not.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Description` | nvarchar(2000) | yes | `[Tracked, Searchable]`. What happened, in words. Needed to close. |
| `InAuditorPeriod` | bit | no | `[NotCopied]`, default 0. The entries go to the auditor's period of the year (§5.4). |
| `ClosesYear` | bit | no | `[NotCopied]`, default 0. The entries move the result of the year to equity (§5.4). |

- **`DocumentDate`** is the day on which the thing happened. It picks the rate, the rules and the needed fields.
- **`PostingDate`** is the day on which the entries count, when that is a later one (§5.4).
- **`Remark`,** which every document has, is hidden on journals and stays empty: `Description` is their one text.
- **The person who prepared the journal** is `CreatedById`.

**The history of a journal** (spec 0039 §6) follows three fields: `DocumentDate`, `PostingDate` and `Description`. The
base classes mark all three as tracked. For each change, the history shows the old value, the new value, who and when.

- **Ticks and lines are not tracked.** What a changed line did to the books stands on the tab Entries (§7).
- **A further type** may track a field of its own, as Acme does with the auditor's reference.

### 3.2 The line: `gl.JournalVoucherLine` → `gl.JournalVoucherLines`

A line holds one entry as it was typed: a GL account, a side, an amount, and the details that the GL account asks for.
Almost every column may be empty, because an unfinished journal can be saved too (§4).

| Column | Type | Null | Rules |
|---|---|---|---|
| `VoucherId` | int → the journal | no | `[ParentKey]` |
| `GLAccountId` | int → `gl.GLAccount` | yes | Needed to close. |
| `Side` | varchar(8), `EntrySide` | yes | `Debit` or `Credit`. Needed to close. |
| `CurrencyId` | int → `gl.Currency` | yes | Needed to close; filled by Save (§4.1). |
| `Amount` | decimal(19,4) | yes | In the currency of the line. May be negative. |
| `BookValue` | decimal(19,4) | yes | The value, typed only where no amount gives it (§5.3). |
| `ValueQuantity`, `ValueUnitId` | decimal(19,6), int → `gl.Unit` | yes | As typed, in the unit that the user chose. When the unit is empty, the one that spec 0045 §6 gives is meant. |
| `ControlQuantity`, `ControlUnitId` | decimal(19,6), int → `gl.Unit` | yes | The same rules. This quantity only checks the first one. |
| `CenterId`, `MovementTypeId`, `ItemId`, `PaymentChannelId` | int → their tables | yes | details |
| `CardId`, `InvoiceCardId`, `PurchaseCardId`, `SalesCardId`, `EmployeeId` | int → `gl.Card` | yes | details |
| `ServiceFrom`, `ServiceTo`, `DueDate` | date | yes | details |
| `TaxCodeId` | int → `gl.TaxCode` | yes | makes the line a tax line |
| `TaxBase` | decimal(19,4) | yes | amount taxed, in the currency of the line |
| `SupplyDate` | date | yes | empty means the document date |
| `PartyId` | int → `gl.Party` | yes | who issued or received the paper |
| `PartyName` | nvarchar(255) | yes | as printed on the paper |
| `PartyTaxNumber`, `PaperNumber` | nvarchar(50) | yes | as printed on the paper |
| `PaperDate`, `ReceivedOn` | date | yes | date on the paper; day the paper was in hand |
| `Text` | nvarchar(255) | yes | Stays on the journal, never on an entry. |

- **The detail columns** have the names and types of those of an entry (spec 0047 §3.2).
- **On a tax line,** `ItemId`, `ValueQuantity`, `ValueUnitId`, `ServiceFrom` and `ServiceTo` say what was taxed (§5.5).
- **References have `Index = false`** (spec 0037 Part B), because reports read entries, not lines. So the delete of a
  card or a unit, for example, scans the lines of every journal type (§10).
- **`[NotCopied]`** stands on what belongs to one paper or one month: `PaperNumber`, `PaperDate`, `ReceivedOn`,
  `SupplyDate`, `ServiceFrom` and `ServiceTo` (§7).

## 4. What Save does

A journal can be saved at any stage, so that unfinished work is kept: only the document date is required (spec 0041
§6.2). A mistake, though, is refused at once, because it is best corrected where it is typed. So Save does three
things:

1. It fills in what has one answer (§4.1).
2. It refuses wrong data (§4.2, §4.3).
3. It stores the journal with its draft entries, and lists what is missing and all else that Close would refuse or ask
   (§4.2).

The diagram shows what a Save does with each line:

```mermaid
flowchart TD
    A["Fill in what has one<br/>answer (§4.1)"] --> B{{"Is there a value that<br/>is not allowed?"}}
    B -->|"yes"| C{{"Does this Save<br/>change the line?"}}
    B -->|"no"| D{{"Is there anything that<br/>Close would refuse or ask?"}}
    C -->|"yes"| R["The Save is refused<br/>with 422, at the cell"]
    C -->|"no"| L["Saved, and listed"]
    D -->|"yes"| L
    D -->|"no"| S["Saved, with<br/>nothing listed"]
```

### 4.1 What Save fills in

Nobody has to type what has only one answer, so journals of assistants and of people look the same afterwards. On each
line with a GL account, Save fills these columns while they are empty:

| Column | Filled with |
|---|---|
| `CurrencyId` | the only currency of the GL account; else, on the balance sheet, that of the card; else the functional currency |
| `CenterId` | the locked center; on income and expense only (spec 0045 §3.2) |
| `MovementTypeId` | the function of the center, where it stands under the movement root of the GL account's line (spec 0046 §3.2); else the locked movement type |
| `CardId`, `EmployeeId`, `ItemId` | the locked value |

- **The currency is never replaced,** because the amount is in it.
- **The user's rights** are not checked for what is filled in here, only for a reference that was sent (§4.2).
- **The top center** stands on the entry only. A line on the balance sheet has no center.
- **Where it runs.** A validator that `Journal<…>()` registers fills the columns. It runs after the first round trip,
  which brings the lines as last saved, and before the rule works out the entries.

**An older locked value gives way.** When the GL account, the center, the item or the card of a line changed since the
last Save, another value may be locked. A detail left as it was then takes the newly locked value.

**Example —** Farah moves a line on Freight from `SHOP-DXB` to `WH` and leaves the function as it was, Selling. Save
stores the function of `WH`, which is Cost of sales.

### 4.2 What Save refuses, and what it lists

What is wrong stops the Save, and what is missing does not. Close accepts neither. A refusal is an answer 422:

| Found | At Save | At Close |
|---|---|---|
| A needed field or a required detail is empty | saved, and listed | 422 |
| A value, currency, amount or tax field that the GL account does not take; a GL account not open to this type | 422 at the cell | 422 |
| The same on a line that this Save does not change, because a rule changed since | saved, and listed | 422 |
| A posting date before the document date (§5.4) | 422 at the field | 422 |
| The journal does not balance; a missing rate; a closed month; every other finding of specs 0047 to 0049 | saved, and listed | 422, or asked (409) |

The third row lets the user save other lines without first mending one that was right when it was typed.

- **The check** is `IEntryRules.CompleteAsync` (spec 0046 §9.3), called with one `EntryGroup` for the journal. Every
  code that it returns refuses the Save, except `Ledger.DetailRequired`.
- **An empty function is not listed while the center is empty too,** because the center may give it (spec 0046 §9.3).
  Once the line has a center that gives none, the function is listed.
- **The entries to check** are built as in §5.1. A quantity that cannot be converted is 422 at its unit, with the code
  of spec 0045 §4.3.
- **A changed line** is a new one, or one whose GL account, currency, amount, value, quantity, detail or tax field
  differs from the previous Save. The values are compared as sent, before §4.1 fills or replaces any.
- **References** that the user may not read, a GL account too, are `Fk.NotFound` (spec 0015 §7.4).

**Example —** line 3 debits Office rent and names Noor Stores, but Office rent forbids a card and requires a center.

1. Save answers 422 `Ledger.DetailForbidden` at `lines[2].cardId`: "Office rent takes no card. Clear it."
2. Farah clears it and saves again. The journal is saved, with "Center is missing (line 3)" under "Before closing".
   The function is empty too and is not listed: `HO`, which she picks next, gives Administration.

### 4.3 Checks of the journal itself

Beside the common check of §4.2, a journal has checks of its own. `Journal<…>()` registers them as platform components
(spec 0015 §3.2), so no override loses them. The last two rows of the table come from the extensions of §5.4.

A check at Save judges the changed lines of §4.2. On an untouched line, what it finds is listed.

| Check | Stage | Answer |
|---|---|---|
| `BookValue` on a line that has an amount (§5.3), or in the functional currency | Save | `Gl.Journals.BookValueNotAllowed` |
| `ServiceTo` before `ServiceFrom` | Save | `Gl.Journals.ServiceDatesReversed` |
| A tax field on a GL account that is not a tax GL account | Save | `Ledger.TaxFactNotAllowed` at the field |
| A tax code of the other side, such as a sales code on Recoverable VAT, or one with the treatment `OutOfScope` | Save | `Ledger.TaxCodeNotAllowed` |
| A GL account outside the target of its role (§5.1) | Save | `Ledger.EntryNotAllowed` at `glAccountId`; for the role `closing`: "Closing a year takes only income, expense and equity." |
| A stored line changed or deleted, whose GL account the user may not read | Save | `Fk.NotFound` at `glAccountId`, or at `lines` |
| A journal without a line | Close | `Gl.Journals.NoLines` at `lines` |
| A line with no amount, no value, no quantity and no tax code | Close | `Document.FieldMissing` on `Amount` |
| `ClosesYear` without `InAuditorPeriod` | Close | `Document.FieldMissing` on `InAuditorPeriod` |
| Only one of the two service dates; on a tax GL account, a tax code without `TaxBase`, or another tax field without a tax code | Close | `Document.FieldMissing` on the empty one |
| On a tax line, a quantity with neither a unit nor an item (§5.5) | Close | `Document.FieldMissing` on `ValueUnitId` |
| A tax amount that differs from base × rate by more than one minor unit | Close | the warning `Gl.Journals.TaxAmountDiffers` |
| The tick of the auditor's period changed alone, while the entries stand in a closed period (§5.4) | Close | `Gl.Journals.PeriodIsClosed` |
| Entries that close a year, to be added or taken back while its auditor's period is closed (§5.4) | Close, Cancel | `Gl.Journals.PeriodIsClosed` |

## 5. Posting

Closing a journal turns its lines into entries. This section says which entry a line makes, what must balance, when a
user types a value, in which period the entries count, and what a tax line needs.

### 5.1 The rule

A journal is one transaction with the part key `main`. Each line makes one entry, and the entry names its line. Only a
rounding entry may join them (spec 0048 §5.2). What a module adds, such as money that returns from a wallet to an
invoice (spec 0052 §8), is a transaction of its own.

The shape and the rule are common to all journal types. One type may derive its own:

```csharp
public static class JournalShapes
{
    public const string LineRole = "gl-line";
    public static TransactionShape Journal { get; } = Typed("gl.journal", PostTo.Any)
        .Either(EntryRoles.Closing, EntryCount.Any, Result, Free);   // the role of all lines, with ClosesYear
    public static TransactionShape Typed(string name, PostTo target) => TransactionShape.Named(name)
        .Either(LineRole, EntryCount.Any, target, Free).Exchanges(ExchangeUse.Asked);
    private static PostTo Result => PostTo.Sections(
        StatementSection.Income, StatementSection.Expense, StatementSection.Equity);
    private static SlotOptions Free => new() { MayBeNegative = true, MayBeValueOnly = true };
}
public class JournalPosting<T, TLine> : PostingRule<T>
    where T : JournalEntity<TLine> where TLine : JournalLineEntity
{
    public override IReadOnlyList<TransactionShape> Shapes => [JournalShapes.Journal];
    protected override void Define()
    {
        Ignored(x => x.Description);
        Lines(x => x.Lines).Ignored(l => l.Text);
    }
    protected override Task WorkOutAsync(T document, PostingContext context);   // the table below, into Shapes[0]
}
```

The shape `gl.journal` says what a journal may hold (spec 0048 §3):

- **`gl-line`** is the role of a typed line: any number of them, on either side, on any GL account.
- **`closing`** is the role of all lines when the journal closes a year (§5.4). It takes GL accounts of income,
  expense and equity only.
- **In both roles** a line may have a negative amount, or a value without an amount.
- **With `ExchangeUse.Asked`** a journal may change one currency into another, once the user has said yes (§5.2).

What a line holds decides what its entry gets:

| Line has | Entry |
|---|---|
| An amount | side, currency and amount of the line; value at the day's rate of the document date |
| A `BookValue` | `Amount` 0 in the foreign currency, `EntryValue.Given(BookValue)` |
| A quantity | the quantity, beside the amount or alone; `context.Units` converts those of all lines in one call |
| A quantity alone, and no tax code | `Amount` and value 0, in the functional currency, whatever the line's currency |
| A tax code | the amount, which may be 0, and a tax fact, to which the quantity goes too (§5.5) |

- **`e.From(line)`** names the line on the entry and copies most of its details (spec 0049 §3.3). The rule copies the
  others. On a tax line, §5.5 says which of them the entry gets.
- **The journal has no draft entries** while a line lacks its GL account, side or currency, or a value that §4.3 calls
  missing (spec 0049 §4.1). An empty description does not stop them.
- **A changed description or line text** posts nothing: the journal is opened, changed and closed again, and its
  entries stay (spec 0049 §5.2).

**The title of the transaction** is the label of its shape: "Journal" for the stock one. The books do not show the
description, because whoever may read an entry may not always read its journal.

**A rule derived for one type** adds to `Define`, and may override `Shapes`. Two things follow from a shape made with
`Typed`:

- Its lines have the stock role, labelled "Journal line" (spec 0048 §2).
- It has no role `closing`. So the type closes no year, and its fields hide that tick (§2).

### 5.2 Balance

- **Each currency balances** by itself, and the values balance exactly. The rounding of converted lines is taken by
  one entry on the GL account of `gl.rounding`.
- **Quantities need not balance.** A line with a quantity alone may be the only one.
- **A journal that debits and credits the same balance,** that is, one GL account in one currency with equal details,
  is refused (`Ledger.SameOnBothSides`). Spec 0048 §4.2 names the entries that are left out of this check.

**A journal that changes one currency into another** is the exception to the first rule. The user is asked about it
once when the journal is closed: `Ledger.CurrencyChanged` (spec 0048 §6.3, and example 3 of §8).

- **The gain or loss** is a line in the functional currency that the user types. It counts as the dealer's part: what
  the bank or the money changer took or gave, against the day's rate (spec 0048 §7.4).
- **The dealer** is named only when the user puts its card on that line (spec 0048 §7.5).

**A journal that names an invoice card or a wallet** obeys the limits of every other document (spec 0052 §7.5):

- Nobody settles more than is owed (`Trade.OverPayment`, example 8 of §8).
- No wallet falls below zero (`Trade.WalletTooLow`, `Trade.WalletUsed`).

### 5.3 When the value is typed

The value follows from amount and rate, and nobody types a rate. A wrong rate is corrected where rates are kept (spec
0043 §5.3), so every amount follows a recorded rate.

`BookValue` is typed only where there is no amount to convert: on a line in a foreign currency whose amount is empty
or 0. Such a line changes what a balance is worth, not how much of the currency it holds. There are two uses:

- **A revaluation,** by the company or by the auditor. Its line on gain or loss gets the kind `Revaluation` (spec 0048
  §7.4).
- **A balance that moves to another GL account** and keeps the value it was carried at (§8, example 4).

Every line with a typed value names the foreign currency, also a line on gain or loss.

**Example —** Deposits holds EUR 1,000.00, carried at AED 4,000.00. At the end of the year a euro is worth 4.05. The
company revalues the balance to AED 4,050.00:

| Line | GL account | EUR | Value |
|---|---|---:|---:|
| 1 | Deposits | 0.00 | Dr 50.00 |
| 2 | Exchange gain | 0.00 | Cr 50.00 |

### 5.4 Posting date and auditor's period

Auditors ask for adjustments when the months of the year are closed. Their entries go into the auditor's period,
which stays open after the last month is closed. A journal says so with a tick, and a second tick marks the journal
that closes the year.

**The posting date,** `PostingDate`, is the day on which the entries count. Empty, it means the document date. When its
month is closed, closing the journal asks for another day, or opens the month for whoever may do so (spec 0049 §4.3).

**It is never before the document date,** because nothing counts in the books before it happened. This holds for every
document, and the refusal is `Gl.PostingDate.BeforeDocument` (spec 0043 §8.1). It comes:

- **at Save,** when both dates are typed;
- **at Close,** when the posting date comes from the answer about a closed month.

**The tick "Auditor's period"** is `InAuditorPeriod`. With it, the entries count in the auditor's period.

- **The day.** The tick needs a posting date that is the last day of a fiscal year. On any other day Close answers
  `Gl.PostingDate.AuditorDate`: "Only entries of 31 December 2026 go into the auditor's period. Change the posting
  date, or take the tick off."
- **The document date** may be earlier. When the auditor corrects the cost of a repair of 15 November 2026, the journal
  has this document date, and the posting date 31 December 2026. What happened in January 2027 cannot go into the
  auditor's period of 2026.
- **When the auditor's period is closed too,** closing the journal asks in the same way:
  - Another day takes the tick off, and the window says so: "The tick of the auditor's period comes off."
  - Whoever may open the period also finds "Open the auditor's period of 2026". With this choice the tick stays.
- **When a journal with the tick is canceled,** the tick stays, whatever day is chosen for the reversal.
- **A filter on the right `Post`** decides who may close a journal with the tick, such as `InAuditorPeriod = false` for a
  bookkeeper. The filter is judged on the journal as the action leaves it (spec 0041 §9). So this bookkeeper can
  neither close a journal that keeps the tick, nor open or cancel one: the answer is 403 `forbidden`.
- **Whoever may save a journal may tick the box.** So a bookkeeper prepares the auditor's adjustments and forwards them
  to a manager, who closes them (spec 0042 §4.2).
- **On a journal that is open for changes** the tick cannot change alone once the period of its entries is closed,
  because they would stay there (spec 0047 §6.2). When amounts change too, the difference goes where the tick says.

**Example —** on 20 May 2027 the months up to March 2027 are closed. Sara closes a journal dated 31 December 2026:

| "Auditor's period of 2026" | `2026-A` | What Tellma does |
|---|---|---|
| ticked | open | posts it on 31 December 2026, in the period `2026-A` |
| ticked | closed | proposes 1 April 2027, the first open day. With this day or a later one the tick comes off |
| ticked | closed, and Sara opens it in the window | posts it on 31 December 2026, in the period `2026-A` |
| not ticked | open or closed | proposes 1 April 2027 |

**The tick "Closes the year"** is `ClosesYear`. It marks the journal that moves the result of a year to equity, in the
auditor's period only. So Close refuses such a journal without the tick "Auditor's period" (§4.3).

- **Its entries** have the role `closing` (§5.1), and the income statement leaves them out (spec 0051 §3.3).
- **It never goes to a later day,** because its year would stay open. While the auditor's period is closed, Close and
  Cancel refuse to add or take back its entries: "The auditor's period of 2026 is closed. Open it first."
- **A line on equity** names every detail that its GL account requires.
- **A line on income or expense** needs its center, and its movement type where the GL account takes one. Any other
  detail that the GL account requires, such as the item or the sales card, may stay empty (spec 0046 §9.3). So one line
  closes all that a GL account holds at one center under one movement type.

**Example —** Service revenue requires the item and the sales card. In 2026 `SHOP-DXB` earned AED 90,000.00 on it, from
40 sales. One line closes it: Dr Service revenue AED 90,000.00, with the center alone.

The diagram puts both ticks together:

```mermaid
flowchart TD
    A{{"Auditor's period<br/>ticked?"}} -->|"no"| N{{"Closes the<br/>year ticked?"}}
    N -->|"no"| M["As for any document<br/>(spec 0049 §4.3)"]
    N -->|"yes"| R0["Refused: the tick of the<br/>auditor's period is missing"]
    A -->|"yes"| Y{{"Posting date the last<br/>day of a fiscal year?"}}
    Y -->|"no"| R1["Refused: the auditor's<br/>period takes only that day"]
    Y -->|"yes"| O{{"Auditor's<br/>period open?"}}
    O -->|"yes"| P2["The entries stand in the<br/>auditor's period"]
    O -->|"no"| C{{"Closes the<br/>year ticked?"}}
    C -->|"no"| Q2["The user is asked"]
    C -->|"yes"| R2["Refused: that<br/>period is closed"]
    Q2 -->|"another day"| D1["The entries count on that<br/>day, and the tick comes off"]
    Q2 -->|"open the period"| P2
```

**In the code,** two posting extensions (spec 0049 §8.2) hold these rules, because not only journals need them:

- **The tick "Auditor's period"** has its extension on every type that implements `IAuditorPeriodDocument` (spec 0049
  §3.1). So a document for the corporate tax of a year, which is no journal, gets the same rules, question and texts.
  `Writes` names `InAuditorPeriod`, so a change is stored. At Close, `PrepareAsync` takes the tick off when another day
  was chosen. `JudgeAsync` refuses a tick that changed alone. All this holds for loaded documents too, because the
  extension has `ServesLoaded` (spec 0049 §5.6).
- **The closing of a year** has its extension on every type with the role `closing` in its shape. `JudgeAsync` refuses
  entries of this role while the auditor's period is closed. The column `ClosesYear` belongs to journals alone.

### 5.5 Tax lines

A tax return needs more than an amount: it asks what was taxed, at which rate and on whose paper. The tax fact beside
an entry holds the answers (spec 0048 §9). So a line on a tax GL account has tax fields, in which the user types what
was taxed and what stands on the paper. Nobody types the rate, because it follows from the tax code and the supply date.

Which of these fields a line with a tax fact needs depends on what the line does:

| Field | Needed |
|---|---|
| Tax code, taxed amount | always |
| Supply date | never; empty means the document date |
| Party | never; a chosen one fills in the name and the tax number |
| Paper number | when tax is charged or claimed |
| Name on the paper, unless a party is named; date of the paper; received on | when tax is claimed |
| Item, quantity with its unit, service dates | never; they say what was taxed |

**What was taxed.** Nothing links a tax line to the line that carries the cost. So with a tax code, item, quantity with
its unit, and service dates are tax fields of the line too. A report on tax then finds them in the tax fact, as it does
for every other document (spec 0047 §3.3).

- **The tax fact** gets them as typed, so the quantity is not converted.
- **The entry** gets the item and the quantity only where its GL account takes them, and never the service dates.
- **The unit,** when left empty, is that of the item. Another one must convert to it, as on any line (§4.2). Without an
  item, the user may pick any unit.
- **The center** stands on the cost line only.

**Example —** cleaning in March costs AED 300.00 plus AED 15.00 of VAT. On the line of Recoverable VAT, Farah types the
tax code, the taxed amount of AED 300.00 and what the paper says, and also the item Cleaning, 20 `HOUR`, and 1 to 31
March. All of it goes to the tax fact. The entry holds the AED 15.00 and none of these details. Example 7 of §8 shows a
whole purchase with VAT.

**Without a tax fact.** A journal that settles or pays a tax return, or only moves tax, needs none (spec 0048 §9.4). Its
tax fields then stay empty. When it settles or pays a return, the service dates of each line on a tax GL account name
the period of that return. They stand there under the label that the rule of the GL account gives them, such as "Return
period" (spec 0046 §5.5).

**In the code,** the rule adds the entry with `t.Add`, and turns the tax columns of the line into `e.TaxFact`. The
builder adds the rate of the supply date and the value of the base. A standard code without a rate on that day is
`Dated.NoneInForce` on the line.

## 6. The page

GL accounts ask for different things, and the user need not know which. The grid has few columns, and one cell,
Details, asks for just what the GL account of its line needs.

The stock layout is that of §2 without the auditor's reference. Journal vouchers stand in `financials`, order 10. What
stands inside `tm-gl-journal-fields` and `tm-gl-journal-lines` registers with the frame like plain fields and lines
(spec 0042 §2.3).

### 6.1 Wide and narrow

On a wide screen the main card holds the header and the tabs. The aside beside it begins with "Before closing" (spec
0042 §3):

```text
Journal vouchers / JV-0012  [Draft]                            [Save] [Save and close document] [Cancel]
Saved 12 minutes ago by Farah
| Document date * [31 Dec 2026]   Posting date [          ]                     | Before closing  [Check again]
| Description * [Electricity of December, not billed yet  ]                     |  o Center is missing (line 1)
| [ ] Auditor's period of 2026                                                  |
|                                                                               | Activity              [All v]
| [Lines 2] [Entries] [Files]                                                   |  [ Write a comment...       ]
|  #  GL account             Side      Amount  Currency  Details   Text         |  Farah created it
|  1  5230 Electricity       Debit   1,200.00  AED       Center?   December     |  12 minutes ago
|  2  2190 Accrued expenses  Credit  1,200.00  AED                 December     |
|  .                                                                            |
| [Swap debit and credit]    AED: Debit 1,200.00 · Credit 1,200.00 · Balanced   |
```

Below 768 px each line has two lines of text, and a drawer holds the form of one line. Here it stands at the right:

```text
JV-0012  [Draft]                                    Line 1 of 2   (drawer)
[Save] [Save and close document] [x]                GL account   [5230 Electricity  ]
Saved 12 minutes ago by Farah                       Side         (o) Debit  ( ) Credit
Document date * [31 Dec 2026]                       Amount       AED [      1,200.00]
Posting date    [           ]                       Center *     [SHOP-DXB          ]
Description *   [Electricity of Dec…]               Function     Selling       locked
[Lines 2] [Entries] [Files]                         Text         [December          ]
 1  Electricity             AED 1,200.00
    Debit · SHOP-DXB · Selling · December
 2  Accrued expenses        AED 1,200.00
    Credit · December
    New line
[Swap debit and credit]                             [Previous] [Next]    [Cancel] [Done]
AED: Debit 1,200.00 · Credit 1,200.00 · Balanced
```

- **In the form of a line** Done keeps what was typed, and Cancel puts back what the line had when the form opened (spec
  0042 §3.4).
- **`tm-gl-journal-fields`** holds the header: the two dates, the description and the ticks.
- **"Auditor's period of 2026"** shows only when the posting date, or the document date while that is empty, ends a
  fiscal year (from `TmGlBooks`), or when the box is ticked. Ticked, it shows a second box, "Closes the year 2026".
- **Posting date** has the hint "Empty: the document date." In view mode it shows only when it is filled.
- **Widths and states** are those of spec 0042 §3.4 and §3.5. Of the two lines of text (`narrow`), the first has the
  name of the GL account and the amount with its currency. The second has side, details, a typed value (§5.3) and the
  text.
- **A journal without a line** says in edit mode, at every width: "Write the first line, or paste lines from a
  spreadsheet." (`emptyKey`, spec 0042 §3.5).

**A printed journal.** `Journal<…>()` registers one print template for every journal type (spec 0041 §8.3):

```csharp
contribution.Print<T, JournalPrint<T, TLine>>("journal", p => p.Languages("en", "ar"));
```

Its label is "journal" «قيد اليومية», so the button of the page reads "Print journal" (spec 0042 §4.6). Its files are
not kept, and several journals print into one file. Each journal has three parts:

- **The header:** number, dates, description, the ticks that are set, who prepared it and who closed it.
- **The lines:** GL account, details with the text, currency, debit, credit, and "Value in AED" when a currency is
  foreign.
- **The totals** of each currency.

### 6.2 The grid: `tm-gl-journal-lines`

The grid is `tm-document-lines` for the collection `Lines`, so its place is `lines` (spec 0042 §7.3). It has these
columns:

| Column | Behavior |
|---|---|
| GL account | Finds by code or name. `tmGlJournalGLAccounts` (spec 0046 §9.4) offers what is postable, open to this type and in its sections on the document date. |
| Side | Typing the first letter of its label picks it. Its `parse` takes the labels in both languages, and `Dr`, `Cr`, `D`, `C`. |
| Amount | Takes the decimals of the line's currency. Read-only on a GL account that holds quantities only. |
| Currency | Set when the GL account, or on the balance sheet its card, holds one currency only. Read-only then, once the line has an amount. |
| Details | One cell for all details and tax fields (§6.3). |
| Value in AED | Shown while a line is in a foreign currency (§6.4). |
| Text | Free text (§3.2). |

On a line with a quantity alone, the cell Currency stays blank, although Save fills in a currency (§4.1).

**When a GL account is typed,** the page asks the server what it needs. This example is a line on Electricity:

```mermaid
sequenceDiagram
    participant U as Farah
    participant P as Page
    participant S as Server
    U->>P: types 5230 as GL account
    P->>S: gl-accounts/details-form
    Note over P: the line is pending, and Save waits
    S-->>P: the details that 5230 asks for
    P-->>U: Details asks for the center
    U->>P: picks SHOP-DXB
    P->>S: the same call, with the center
    S-->>P: function Selling, locked
    P-->>U: Details reads "SHOP-DXB · Selling"
```

- **The call** `gl-accounts/details-form` takes at most 200 GL accounts. While a journal is edited, the page makes it:
  - for all lines, when editing starts, also on a copy, and when "Closes the year" changes;
  - for each line on which the GL account, the center, the item or the card changes. A paste makes one call.
- **Until the answer comes,** these lines are pending and Save waits.
- **While "Closes the year" is ticked,** the request says `ClosesYear`, and the details that may stay empty then
  (§5.4) come back as optional.
- **A change of GL account** clears the details that the new one does not take. After a paste, this is in the same
  step of Undo as the paste.
- **A change of center** sets the function that it locks (§4.1), also in a column of its own (`tmGlCenterFunction`,
  spec 0049 §7). It is one step of Undo, as is a change of GL account.
- **A locked value shows at once,** but the property of the line stays empty until Save writes it (§4.1). So nobody
  needs the right to read a locked card.
- **If the call fails,** all values stay, and Save decides.

**Which GL accounts are offered**

- **The sections of the chart that a type takes** come from the client metadata. The GL module writes the list
  `glJournals` into the Core chunk (spec 0024 §3.2), with one `{ type, rules: { from, sections }[] }` for each journal
  type.
- **Each rule** has the day from which it holds, and the sections of its slot `gl-line` (§5.1).
- **An empty `sections`** means every section: for `PostTo.Any`, and for a target that names a purpose, which only the
  server judges.
- **While "Closes the year" is ticked,** the grid passes `closesYear` to `tmGlJournalGLAccounts` (spec 0046 §9.4). So
  the picker offers only GL accounts of income, expense and equity.

**Help with the balance**

- **A new line** starts with the side that is short in the currency of the line above, and with that currency. The
  first one starts with Debit and the functional currency.
- **No amount is proposed,** so a forgotten line cannot look balanced.
- **Balance with this line,** in the menu of a row, writes the side and the amount that make its currency balance.
- **Swap debit and credit,** a button under the grid in edit mode (`tmLinesButton`, spec 0042 §3.1), turns the sides
  of all lines. After Copy, this takes back an accrual.

**Paste, and details in columns of their own**

- **Paste.** GL account, Side, Amount and Currency stand side by side, so a block from a spreadsheet fills them. A
  pasted GL account is found by its code, its name or both (spec 0046 §4.1). Pasted text that falls on Details is
  skipped.
- **`tmGlDetailColumn(detail)`** gives one detail a column of its own, with its picker, lock and paste. It is
  read-only on a line whose GL account does not take it, unless it is a tax field there (§5.5). The Details cell leaves
  out every detail that has a column.
- **The picker of such a column** offers what the form offers, the record "0" (spec 0044 §9) only where the GL account
  admits it. The filter that the server sends for the line says all of this. So the column has `pickerFilter: false`
  (spec 0037 Part O), as the form has (spec 0046 §9.2).

**A GL account that the user may not read** has no form, and shows as "#41" with the figures of its line.

- **The line** is read-only and cannot be deleted: "You may not see this GL account, so you cannot change this line."
- **Swap** is disabled: "One line stands on a GL account that you may not see."
- **In a copy** the line can only be deleted.

### 6.3 The Details cell and its window

The cell sums up the details and tax fields of a line, and opens a small window in which they are typed. It shows the
filled values in the order of the form: "SHOP-DXB · Selling · 40 EA".

- **Of the tax fields** it shows the code, the taxed amount as "on AED 100.00", the party or the name, and the paper
  number.
- **A required detail or tax field that is empty** shows its label with a question mark, in the warning tone. The
  function does so only once the line has a center (§4.2).
- **A detail that may stay empty** has no question mark, and no star in the window. That is so in a journal that closes a
  year (§5.4), and on a line of a loaded journal that the user has not changed (§7).
- **A GL account that asks for nothing** leaves the cell empty.

This is the window of a line on Prepaid postage:

```text
1150 Prepaid postage
  Item        Prepaid postage label      locked
  Quantity *  [            40 ] EA
                                [Cancel] [Done]
```

**The window**

- **It opens** with Enter, F2, a letter or a click, with the focus in the first empty required field, else in the
  first field. In view mode it shows what is filled, with Done.
- **Its size.** With more than six fields it has two columns. It is never higher than the screen: its middle scrolls,
  and its buttons stay in view.
- **Done** writes all values in one step, also while a required one is empty. Cancel changes nothing. Both lead back to
  the cell.
- **An error or a missing detail** of a line, such as `lines[0].centerId`, belongs to this cell. `goTo` opens the
  window at that field, and below 768 px the form of the line (spec 0042 §3.4). There the same rules hold.

**Its content** is drawn by `tm-gl-details-form` (spec 0046 §9.4):

- **Order.** The details that the GL account states come first, other optional ones stand under "More details", and
  locked ones are text with a lock. Labels are those of the GL account, such as "Shareholder".
- **Pickers offer only what is admitted,** and inactive cards with a tag (`inactive: 'mark'`, spec 0037 Part O). After
  a card is chosen, the invoices offered are only its own.
- **A quantity** offers the units that convert to the item's unit (`tmGlUnitsFor`). An item counted in pieces or
  shares shows its unit as text.
- **A stored value that the GL account does not take** stands on top, with its message and "Clear Noor Stores".
- **An older locked value** is cleared when the window opens in edit mode, so the next Save writes the present one.
- **The tax fields** stand below the details on a tax GL account, in the order of §3.2. When a name is needed, the star
  stands on Name on the paper, not on Party, whose hint reads "Fills in the name and the tax number."
- **Once a tax code is picked,** Item, Quantity and Service dates join the tax fields as the last ones, under these
  names and without a star. An item or a quantity that the GL account takes stays among the details.
- **The label "Return period"** (§5.5) shows only while there is no tax code.

The form, the detail columns and the declaration of a journal type use these types:

```ts
// @tellma/module-gl/journal-types
type TmGlDetail = 'Center' | 'Card' | 'InvoiceCard' | 'PurchaseCard' | 'SalesCard' | 'Employee' | 'Item' |
  'MovementType' | 'ValueQuantity' | 'ControlQuantity' | 'ServicePeriod' | 'DueDate' | 'PaymentChannel';
type TmGlDetails =   // the model of tm-gl-details-form: keys as in the JSON of a line, dates in ISO form
  Record<'centerId' | 'movementTypeId' | 'cardId' | 'invoiceCardId' | 'purchaseCardId' | 'salesCardId' |
    'employeeId' | 'itemId' | 'valueUnitId' | 'controlUnitId' | 'paymentChannelId' | 'taxCodeId' | 'partyId',
    TmId | null> &
  Record<'valueQuantity' | 'controlQuantity' | 'taxBase', TmDecimal | null> &
  Record<'serviceFrom' | 'serviceTo' | 'dueDate' | 'supplyDate' | 'paperDate' | 'receivedOn' | 'partyName' |
    'partyTaxNumber' | 'paperNumber', string | null>;
declare function tmGlDetailColumn(detail: TmGlDetail): TmPlaceColumn;   // for a place or a layout
declare function tmGlJournal<const N extends string>(name: N, type?: TmDocumentDeclaration<N>): TmEntityDeclaration;
```

**`tmGlJournal`** is `tmDocument` with what the lists of all journals share:

- **The column Description** follows the date, then come the type's own columns. A tile has the description under the
  number.
- **The search box** finds a journal by its number, or by words of its description.
- **There is no amount,** because a journal stores no total.

### 6.4 Values and the balance strip

While a user types, the page works out what each foreign line is worth, and a strip under the grid shows whether the
journal balances.

**The column "Value in AED"**

- **In edit mode** it is amount × rate of the document date, rounded once to the decimals of the functional currency,
  with `TmDecimalMath`. A tooltip names the rate and its date.
- **The rates** come from the operation `rates` of the type, one `RateChoice` for each currency (spec 0043 §6.3). The
  page calls it when the date changes and when a new foreign currency appears. More than 50 currencies are 413
  `limit-exceeded`.
- **Without a rate** the cell reads "No rate", with the tooltip "No rate of JPY was entered for this day or any day
  before it." The strip then has no row "Value".
- **In view mode** the value of a line is that of the entry that names it (action `entries`, spec 0049 §7). The page
  asks for the entries only when a line is in a foreign currency.
- **The cell is editable** only where §5.3 lets the value be typed. Typing an amount, or choosing the functional
  currency, empties a typed value in the same step. Undo brings it back.

This is the operation `rates`:

```csharp
[ApiAction("rates", Action = "Read", Mutation = false, Idempotent = true, Mcp = McpExposure.Hidden)]
public Task<IReadOnlyList<RateChoice>> RatesAsync(RatesRequest request);
public sealed record RatesRequest(DateOnly Date, IReadOnlyList<int> CurrencyIds);
```

**The strip** is the function form of `totals` (spec 0037 §P.3). It has one row per currency, and a row "Value" when a
foreign currency is present. These are the rows of example 2 of §8:

```text
USD:    Debit 333.63 · Credit 333.63 · Balanced
Value:  Debit 1,225.25 · Credit 1,225.26 · Difference 0.01, taken by a rounding entry
```

- **Difference** is in the warning tone. "Taken by a rounding entry" shows while it is within the limit of spec 0048
  §5.2.
- **When currencies do not balance but the value does,** within that limit, the journal changes one currency into
  others. The row of a currency with more credit reads "Changes into USD and SAR. You will be asked before the document
  is closed.", and one with more debit "Comes from AED".
- **On a closed or canceled journal** the row with more credit reads "Changed into USD and SAR".
- **When no line has an amount or a value,** the strip reads "Quantities only", with the sum of each side and unit,
  such as "Credit 12.5 WORKDAY".
- **Screen readers** hear the strip half a second after the last change.

## 7. Copy and correction

A journal is often like that of the month before, so Copy starts a new one from it. A closed journal that is wrong is
corrected in place, under its own number.

**Copy** (spec 0042 §4.5) takes description, lines and details.

- **Left out of the header** are the posting date and the two ticks.
- **Left out of every line** is what belongs to one paper or one month: number and date of the paper, received on,
  supply date and service dates. "Before closing" then lists those that the new journal needs.

**To correct a closed journal,** also one with a wrong date, the user opens it for changes, changes it and closes it
again (spec 0049 §5). Both versions stay visible: the history has the old and the new dates and descriptions, and the
tab Entries has the old and the new entries.

**Example —** `JV-0012` accrued AED 1,200.00 of electricity for December. On 9 January the bill says AED 1,150.00. Farah
opens it, changes both lines and closes it. December is not closed yet, so all counts on 31 December 2026:

| Entries of `JV-0012` | Electricity | Accrued expenses |
|---|---:|---:|
| as first posted | Dr 1,200.00 | Cr 1,200.00 |
| reversed | Dr (1,200.00) | Cr (1,200.00) |
| new | Dr 1,150.00 | Cr 1,150.00 |
| Together | Dr 1,150.00 | Cr 1,150.00 |

**A loaded journal** came from an earlier system together with its entries (spec 0049 §5.6). Each of its lines is one of
these entries, so the user corrects it on its lines, as any journal.

- **The entry of a line without a change** is posted again as it was loaded, also when it lacks a detail that its GL
  account requires today (spec 0047 §9).
- **A changed or added line** passes every check. In a foreign currency it keeps its value while its amount and its
  currency stay the same. Otherwise the recorded rate gives the value, as on any journal.
- **A loaded journal that closed a year** keeps the role `closing` on its entries, also on one that the user changes or
  adds (spec 0047 §9).

## 8. Worked examples

Each example is one journal, line by line. USD is pegged at 3.6725.

**1. Accrual,** 31 December 2026, closed on 5 January 2027:

| Line | GL account | Details | Debit | Credit |
|---|---|---|---:|---:|
| 1 | Electricity | center `SHOP-DXB`; function Selling, from the center | 1,200.00 | |
| 2 | Accrued expenses | none, because it asks for nothing | | 1,200.00 |

**2. Foreign currency.** A bill of USD 333.63 is split over three centers. Each line is rounded by itself, so the
values differ by AED 0.01. The limit is half a minor unit for each of the four lines, 4 × 0.005 = 0.02 (spec 0048 §5.2).
So Tellma adds the rounding entry.

| Line | GL account | USD | Value |
|---|---|---:|---:|
| 1 | Freight, `WH` | Dr 100.10 | Dr 367.62 |
| 2 | Freight, `SHOP-DXB` | Dr 200.20 | Dr 735.23 |
| 3 | Freight, `SHOP-AUH` | Dr 33.33 | Dr 122.40 |
| 4 | Accrued expenses | Cr 333.63 | Cr 1,225.26 |
| – | Rounding differences | | Dr 0.01 |

**3. Money changed at the bank.** USD 1,000.00 leaves one bank account, and AED 3,660.00 arrives in another. At Close
the user is asked once whether the journal changes USD into AED (§5.2). Internal cash transfer is a movement type that
Acme keeps under Cash flows, for money between its own banks and tills (spec 0046 §3.2).

| Line | GL account | Amount | Value |
|---|---|---:|---:|
| 1 | Bank, card of the AED bank account, movement type Internal cash transfer | Dr AED 3,660.00 | Dr 3,660.00 |
| 2 | Exchange loss, card of the AED bank account | Dr AED 12.50 | Dr 12.50 |
| 3 | Bank, card of the USD bank account, movement type Internal cash transfer | Cr USD 1,000.00 | Cr 3,672.50 |

Line 2 is the dealer's part (§5.2), and its card says which bank took it.

**4. A balance moves to another GL account and keeps its value.** Deposits holds EUR 1,000.00, carried at AED 4,000.00.
The rate of the day is 4.05. Lines 3 and 4 have no amount, and their value is typed.

| Line | GL account | EUR | Value |
|---|---|---:|---:|
| 1 | Long-term deposits | Dr 1,000.00 | Dr 4,050.00 |
| 2 | Deposits | Cr 1,000.00 | Cr 4,050.00 |
| 3 | Deposits | 0.00 | Dr 50.00 |
| 4 | Long-term deposits | 0.00 | Cr 50.00 |

Deposits stands at zero in both currencies. Long-term deposits holds EUR 1,000.00 at AED 4,000.00.

**5. Quantity only.** The journal has one line, without an amount: Dr Leave earned, employee Sara Ahmed, 2.5
`WORKDAY`.

**6. Amount and quantity.** Acme bought 200 labels for AED 6,000.00, which is AED 30.00 each, and used 40 of them:

| Line | GL account | Details | Debit | Credit |
|---|---|---|---:|---:|
| 1 | Postage expense | center `WH` | 1,200.00 | |
| 2 | Prepaid postage | 40 labels | | 1,200.00 |

**7. Tax.** The bank takes charges of AED 100.00 and 5% VAT:

| Line | GL account | Details and tax fields | Debit | Credit |
|---|---|---|---:|---:|
| 1 | Bank charges | center `HO` | 100.00 | |
| 2 | Recoverable VAT | code `S5`, taxed amount 100.00, the bank as party, number and date of its advice, received on | 5.00 | |
| 3 | Bank | its card, movement type Payments to suppliers | | 105.00 |

**8. A set-off.** Noor Stores owes AED 840.00 on `INV-0040`, and Acme owes AED 480.00 on bill 91 of Noor Stores:

| Line | GL account | Details | Debit | Credit |
|---|---|---|---:|---:|
| 1 | Trade payables | supplier Noor Stores, invoice 91 | 480.00 | |
| 2 | Trade receivables | customer Noor Stores, `INV-0040` | | 480.00 |

- **Afterwards** bill 91 is settled, and AED 360.00 stays owed on `INV-0040`.
- **An amount of AED 500.00** is refused, because less is owed on bill 91 (`Trade.OverPayment`).
- **Both GL accounts** must be open to journals (spec 0046 §4.1).

## 9. Rights and assistants

A journal has the rights of any document. An assistant may prepare one, but only a person closes it.

- **The rights** are `Read`, `Save` and `Post` on each journal type (spec 0041 §9).
- **Whoever types a journal** also needs `Read` on `gl.GLAccount` and on what is picked. A filter on `gl.GLAccount`
  limits what can be typed. It hides no line (§6.2).
- **A filter** on these rights may use every column of the header, such as `InAuditorPeriod` (§5.4).

**An assistant** prepares a journal in four calls:

| Call | For |
|---|---|
| `gl-accounts/details-form` | what each GL account asks for: labels, what may be picked, locked values, tax fields |
| Save | stores the draft, or returns each wrong value at its path |
| `missing` | what is still empty, and what Close would refuse or ask |
| `entries` | the draft entries with values, to compare with the paper |

The text for Save that `tellma_describe` returns (`[SaveDescription]` on `JournalEntity`, spec 0037 Part V) tells the
assistant four things:

- One line is one entry.
- Each currency balances.
- Do not send a value or a rate.
- Leave a detail out rather than guess, because it is then listed as missing.

## 10. Errors, startup, performance

Journals have a few error codes of their own, one startup check, and a time budget for what a user waits for.

**The codes.** Their texts exist in English and Arabic, and say what to do.

| Code | HTTP | When | Arguments |
|---|---|---|---|
| `Gl.Journals.NoLines` | 422 | Close of a journal without a line: "Write at least one line." | – |
| `Gl.Journals.BookValueNotAllowed` | 422 | §4.3: a value typed on a line that takes none | `line`, `currency`, `reason` (`amount`, `functionalCurrency`) |
| `Gl.Journals.ServiceDatesReversed` | 422 | §4.3: "The service ends before it begins." | `line`, `from`, `to` |
| `Gl.Journals.PeriodIsClosed` | 422 | §4.3 and §5.4: a tick, or the closing of a year, that a closed period does not admit | `period`, `reason` (`tick`, `closesYear`) |
| `Gl.Journals.TaxAmountDiffers` | 409 | §4.3, a warning: "The tax is AED 6.00, but 5% of AED 100.00 is AED 5.00." | per line: `line`, `taxCode`, `rate`; and as money, each with its currency (spec 0037 §P.7): `base`, `amount`, `expected` |

Two codes have a text for each `reason`. That of `tick` names the month or the auditor's period in which the entries
stand:

| Code | `reason` | Text |
|---|---|---|
| `Gl.Journals.BookValueNotAllowed` | `amount` | "Tellma works this value out. Clear it, or clear the amount." |
| `Gl.Journals.BookValueNotAllowed` | `functionalCurrency` | "This line is in AED. Type the amount and clear the value." |
| `Gl.Journals.PeriodIsClosed` | `tick`, in a month | "The entries stand in December 2026, which is closed. Leave the tick as it was, or open that period." |
| `Gl.Journals.PeriodIsClosed` | `tick`, in an auditor's period | "The entries stand in the auditor's period of 2026, which is closed. Leave the tick as it was, or open that period." |
| `Gl.Journals.PeriodIsClosed` | `closesYear` | "The auditor's period of 2026 is closed. Open it first." |

Codes of specs 0041 §11, 0043 §10, 0045 §10, 0047 §7, 0048 §4.2 and 0049 §11 cover the rest.

**Startup check `gl.journals`** names the type, and refuses:

- a mapped `JournalEntity` without `Journal<…>()`;
- a service that does not derive from `JournalService<T>`;
- a rule whose first shape lacks the role `gl-line`;
- a missing label.

**Registration.** A journal type is registered with one call:

```csharp
public static FeatureContribution Journal<T, TLine>(this FeatureContribution contribution,
    Action<JournalSetup<T, TLine>>? set = null);   // includes PostingDocument, DocumentFields and the print of §6.1
```

`JournalSetup` has `Fields<TFields>()`, `Posting<TRule>()` and `Service<TService>()`. Each takes a class derived from
the common one, and uses it in place of the common one. A class with an `InForceFrom` is added instead, and the common
one holds before that day.

**Composition.** `GlFeature` registers:

- the stack of the journal voucher, and `Journal<JournalVoucher, JournalVoucherLine>()`;
- the two extensions of §5.4, for every type that they serve;
- the contributor of `glJournals`, and the labels;
- the confirmation `Gl.Journals.TaxAmountDiffers`.

There are no options. Telemetry is that of specs 0049 §12 and 0042 §13, by `document.type`.

**Performance,** 95th percentile, warm caches:

| Operation | Round trips | Target |
|---|---|---|
| Save, 50 lines | 2, or 3 when Save fills in a card or an item | 200 ms |
| Save, 500 lines | the same | 700 ms |
| Close, up to 10 lines | 2 | 150 ms; ledger lock held 15 ms |
| `rates`, 5 currencies | 0, or 1 when the rates are not in memory | 30 ms |
| Edit pressed with 50 GL accounts | one call of `gl-accounts/details-form` | 50 ms in the service |
| Delete of a card, with 1 million lines of journals | – | 1 s |
| `@tellma/module-gl/journals` | – | 4 KB gzip, counted in `documentRoute` (spec 0042 §12) |
| Window of Details with its form, at the first open | – | 12 KB gzip |

The chart is in memory. The facts of cards and items are read once for §4.1, §4.2 and the ledger (spec 0046 §10).

## 11. Testing

Every journal type is tested by one common suite. The tests of the GL module then cover the rules of this spec, with
the figures of §7 and §8.

**Conformance.** `JournalConformanceTests<T, TLine>` extends `PostingDocumentConformanceTests<T>` (spec 0049 §13), so
a new journal type is tested with a few lines:

```csharp
public class AuditAdjustmentTests(DeploymentFixture<Acme> fixture) // the one fixture of the assembly
    : JournalConformanceTests<AuditAdjustment, AuditAdjustmentLine>
{
    protected override IStackConformanceHarness Harness => fixture; // spec 0038 §8
    protected override (string Debit, string Credit) GLAccounts => ("5230", "2190");
    protected override void Complete(AuditAdjustment document) => document.AuditorReference = "ML-14";
}
```

- **The type gives** the codes of two GL accounts, and fills its own needed fields in `Complete(document)`.
- **The suite fills** the description, and every detail that these GL accounts require. The details come from
  `IEntryRules.FormsAsync`, asked again once the center is there: the locked value, else the first admitted.
- **When they run.** In every pull request a journal type goes through the short life of spec 0049 §13. The deep cases
  of that section and those below run once a week, and every night on the level `strict`.
- **It adds these cases:**
  - one entry per line, which names that line;
  - description and line text changed without an entry;
  - each date and the description changed on a closed journal: the history has the old and the new value;
  - a journal without lines, and one without a description;
  - a posting date before the document date, refused at Save;
  - a side, a currency and a detail that are wrong, refused at Save and at Close alike;
  - the template `journal`, made of a draft and of a closed journal in both languages, and stored in neither case.
- **The page** has the two suites of every document page (spec 0042 §14): `tmDocumentPageMounts` in every pull request,
  and `tmDocumentPageSuite` together with the deep cases.

**Unit** (`test/module/gl/Tellma.Module.Gl.Tests/Journals/`)

- Each row of the table of §4.1, where Save fills the column and where it leaves it alone. Each check of §4.3, just
  inside and just outside its limit.
- Each row of the table of §5.1; the same with a negative amount; an amount of 0 with a typed value.
- A currency left empty: it becomes USD on Bank with a USD card, and AED on an expense with that card.
- A tax amount of 5.00, 5.01 and 5.02 on a base of 100.00: only the third warns.

**Integration** (`test/core/Tellma.Core.IntegrationTests/Gl/`): figures, Save and refusals

- **To the figure, as files.** Examples 1, 2, 5, 6 and 7 of §8 are files in `Postings/` (spec 0049 §13).
- **To the figure, as C# tests.** Examples 3, 4 and 8, the correction of §7 and the two journals of each example of spec
  0048 §9.4 ask a question or start from earlier entries. The loss of example 3 has the kind `DealersPart` and names the
  bank account.
- A journal that settles a return, and one that pays it, without the return period on a line: `Ledger.TaxFactMissing` is
  listed at Save and refuses the closing.
- A rule changed after the first Save: an untouched line is listed, a touched one refused. The same with a new locked
  detail, which Save fills on both.
- A line moved from `SHOP-DXB` to `WH` by an assistant, with the old function: that of `WH` is stored.
- A line on Electricity with neither center nor function lists the center only. With a center that has no function, it
  lists the function only.
- 90 `MIN` on an item counted in `HOUR` gives 1.5; 90 `KG` is 422 at the unit. Both at Save and at Close.
- A tax code on Office rent, and a sales code on Recoverable VAT: refused at Save, listed on an untouched line.
- The cleaning of §5.5: item, 20 `HOUR` and both dates stand in the tax fact and not on the entry, also where a rule
  requires the return period.
- The same line without the tax code: the item is refused at Save. With the code, but without item and unit: the
  quantity is refused at Close.
- Each of these is refused with its code and path:
  - a card on Office rent, a center on Accrued expenses;
  - a GL account closed to journals, and one that `OnlyFromType` gives to `acme.AuditAdjustment`;
  - a movement type that only posting rules may write;
  - the record "0" (spec 0044 §9), on a GL account that does not admit it.
- A copy of example 7 is not closed before paper number, date and received on are typed. A line that names the party
  and no name on the paper is accepted.

**Integration:** rights, periods and types

- A user whose filter leaves out one GL account: not offered, and `Fk.NotFound` when an assistant sends it, or changes
  or deletes its line. A locked employee is saved without `Read` on `gl.Employee`.
- **Two dates.** The document date is 8 January 2027:
  - with the posting date 5 January, Save is refused with `Gl.PostingDate.BeforeDocument`, and with nothing else;
  - with 5 January as the answer about a closed month, Close is refused with the same code;
  - when only the document date moves past the posting date, Save empties the posting date (spec 0049 §3.1).
- **The auditor's period:**
  - with the posting date 30 December, the tick is refused at Close;
  - with 31 December and the document date 15 November 2026, the entries stand in `2026-A`, at the rate of 15 November;
  - with 31 December and the document date 10 January 2027, Save is refused.
- A user with the filter `InAuditorPeriod = false` on `Post` saves a journal with the tick, and gets 403 at Close. The
  same user can neither open nor cancel a closed one.
- With `2026-A` closed:
  - a new journal and one that is closed again take 1 April, or the later day that was chosen, and lose the tick;
  - a user who may open `2026-A` does so in the window: the entries stand in it, and the tick stays;
  - a journal with the tick is canceled on 1 April, and keeps the tick;
  - the tick changed alone is refused, with the text that names the auditor's period of 2026.
- A test type that implements `IAuditorPeriodDocument` and is no journal passes the same cases. A GL account with
  `ClosedToJournals` takes its entries in `2026-A`, and refuses those of a journal.
- A loaded journal has three lines, and one lacks a required detail. Another line gets another center, and the journal
  is closed: the entries of the other two are posted again as they were loaded.
  - The line with the gap is changed: Close asks for the detail.
  - A foreign line gets another center: its value stays. It gets another amount: the recorded rate gives the value.
- A journal that closes 2026: every entry has the role `closing`. It is refused without the auditor's period, with a
  line on Bank, and with `2026-A` closed. Its Cancel is refused then too.
- The same journal with a line on an income GL account that requires the item and the sales card:
  - with the center alone, it is closed;
  - without the center, it is refused, and so it is when a line on equity lacks a required card;
  - with the tick taken off, `missing` lists the item and the sales card.
- The title "Journal" stands on the tab Entries and in the list of entries, for draft entries too. A reader of entries
  without `Read` on the journal never sees its description.
- The history of an open journal whose amounts, details and ticks were changed shows no value of them.
- `rates` without `Read` on the type: 403; with 51 currencies: 413; hidden from assistants.
- `acme.AuditAdjustment` beside the journal voucher: own numbers, own rights, own needed field. A type limited to
  expenses has that section in `glJournals`, and refuses Bank at Save.

**Browser,** in English and Arabic, at 390, 768 and 1440 px, with axe

- **The examples of §8:**
  - example 1 by keyboard alone, from New to Closed;
  - examples 2 and 3 with the strip after each line, and after Close; one that changes AED into USD and SAR; example 5;
  - example 7 in the window, and at 390 px in the drawer.
- A block of 200 rows from a spreadsheet, with 3 unknown GL accounts and sides in words of both languages; Undo in one
  step; a failed call of the forms.
- A click on "Center is missing (line 1)" puts the focus in Center, in the window and at 390 px in the drawer.
- GL account, center and amount changed on a line with details and a typed value; Undo brings all of them back.
- Another supplier on a line of Trade payables: only its invoices are offered. Another item: only units that convert to
  its own.
- Copy, then Swap debit and credit. The copy has neither the posting date nor the ticks.
- A journal of three lines, one of them on a GL account that the user may not read.
- At 390 px, a line added with "New line" and typed in the drawer, and the two lines of text of its row. Another line is
  changed there, and Cancel brings back what it had.
- In the list, a journal found by a word of its description.
- A type limited to expenses offers Bank only once the document date reaches a rule that also takes assets. With
  "Closes the year" ticked, the journal voucher does not offer it, and a line on income shows no "Item?".

## Definition of done

- §3 to §10 are built and pinned by §11; the figures of §10 are measured each night.
- The reference distribution has `acme.AuditAdjustment` as in §2, the posting files and the test classes.

## Decisions record

| # | Decision | Reason |
|---:|---|---|
| 1 | The journal itself says what happened and when. | There is no second record to keep in step, and the history shows each change of its dates and its description (§3.1). |
| 2 | One text on the header: `Description`. | Two free texts leave people guessing which one is read (§3.1). |
| 3 | A wrong detail stops the Save, an empty one does not. | A mistake is corrected where it is typed, and unfinished work is kept (§4.2). |
| 4 | Save fills what has one answer. | Journals of assistants and of people look the same afterwards (§4.1). |
| 5 | Nobody types a rate on a line. | Every amount follows a recorded rate, and a wrong rate has one place (§5.3). |
| 6 | All details stand in one cell. | GL accounts ask for different things; thirteen mostly empty columns would hide the figures (§6.3). |
| 7 | In the books, a journal has the title "Journal". | Whoever may read an entry may not always read its journal (§5.1). |

## Review flags

1. **One amount with a side** (§6.2) versus two columns, debit and credit. Flips if users mostly paste sheets with two
   columns.
2. **The tax amount may differ by one minor unit** (§4.3) before the user is asked. Flips if papers round each line.
