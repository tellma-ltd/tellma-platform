# Spec: GL: Manual journal

- **Author:** Ahmad Akra
- **Date:** 24 December 2026

**Status:** Proposed. Not implemented yet.

## Context

Most entries come from documents such as invoices and payments. The others are typed by a person:

- an accrual or a correction;
- the auditor's adjustments, and the closing of a year;
- a balance that moves to another GL account.

The document for these is the **manual journal**. One line of it is one entry.

Much of what a journal does comes from other specs. Specs 0041 and 0049 give a document its states, numbers, posting
and correction. Spec 0046 says which details each GL account asks for, and spec 0048 checks the transaction. This spec
adds:

- the fields of a journal, and what Save and Post do with them, also for tax and the closing of a year (§3 to §5);
- the grid and the form in which a person types entries without knowing those rules (§6);
- the stock type Journal voucher, and a base from which a distribution derives further journal types, each with its
  own numbers, rights and page (§2).

## Goals / Non-goals

**Goals**

- A bookkeeper types a journal and is asked only for what each GL account needs, under its own names.
- What is not allowed cannot be picked, and is refused at Save.
- The balance shows while typing.
- A tax typed by hand carries what a tax return asks for.
- The auditor's adjustments and the closing of a year can be posted when all months are closed.
- An assistant can prepare a complete draft.
- A second journal type takes a few short classes and a small page.

**Non-goals (explicitly out of scope)**

- **Recurring journals, and journals that reverse themselves.**
- **Approval steps.**
- **Transfers of money** — spec 0052.
- **Loading journals from an Excel file.**
- **Reports** — spec 0051.

## 1. Placement and vocabulary

A distribution derives its journal types from the base classes, so these stand in the abstractions. The implementation
is in the module itself.

| Piece | Location |
|---|---|
| Entities, base classes, `JournalShapes`, `Journal<…>()` | `Tellma.Module.Gl.Abstractions`, namespace `Tellma.Module.Gl.Journals` |
| Service, checks, the operation `rates`, the seed step, the client metadata of §6.2 | `Tellma.Module.Gl`, the same namespace |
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
- **Listed** — said of a finding that lets a Save pass. It stands under "Before posting" on the page, and holds up
  only the Post (spec 0041 §6.2).
- **Draft entries** — the entries that posting the document would add. Every Save works them out (spec 0049 §4.1).
- **Auditor's period** — the thirteenth period of a fiscal year, beside its twelve months. It has only the year's last
  day, and takes the entries of the audit (spec 0043 §1). That of 2026 has the code `2026-A`.

**Terms of other specs:** posting date and peg (spec 0043); card (spec 0044); center, top center, item, unit, value
quantity and control quantity (spec 0045); purpose, movement type, movement root, function and tax code (spec 0046);
part key (spec 0047); shape, role, slot, minor unit, tax fact and tax GL account (spec 0048); Open and Post again (spec
0049); invoice card and wallet (spec 0052).

**In the examples,** Acme Trading keeps its books in AED. Dr is a debit and Cr a credit, and a figure in parentheses
is negative.

## 2. What a distribution writes

The journal voucher needs no code, only a list of categories. A further journal type needs a few short classes.

**For the journal voucher,** a distribution writes its categories (§3.3) in a seed file (spec 0046 §11.1):

```json
{ "journalCategories": [
    { "code": "ACCRUAL", "name": { "en": "Accrual", "ar": "استحقاق" } },
    { "code": "CORRECTION", "name": { "en": "Correction", "ar": "تصحيح" } } ] }
```

**For a second journal type,** it writes classes that say how the type differs from the common base. Acme keeps the
auditor's adjustments apart, with their own numbers and rights:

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
    protected override void Define()
    {
        base.Define();
        Needed(x => x.AuditorReference); Hidden(x => x.CategoryId);
    }
}

public class AuditAdjustmentPosting : JournalPosting<AuditAdjustment, AuditAdjustmentLine>
{
    protected override void Define() { base.Define(); Ignored(x => x.AuditorReference); }
}

contribution.Journal<AuditAdjustment, AuditAdjustmentLine>(
    j => j.Fields<AuditAdjustmentFields>().Posting<AuditAdjustmentPosting>());
```

- **The two entities** are the tables of the type. `AA` is the prefix of its numbers.
- **`AuditAdjustmentFields`** makes the auditor's reference a needed field, and hides the category.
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
| A field on the stock voucher or its lines | `UseEntity<JournalVoucher, …>()` or `UseEntity<JournalVoucherLine, …>()`, and a place for it on the page (specs 0037 Part K, 0042 §7.3) |
| One more needed or hidden field, also from a date on | `.DocumentFields<JournalVoucher, …>()` (spec 0041 §7) |
| A detail as a column of its own, so that it can be pasted | the place `lines` with `tmGlDetailColumn('Center')` (§6.2) |
| A stop or a warning, for one type or for all journals | an `IDocumentCheck<T>`; for all, an open class `where T : JournalEntity` |
| A type limited to some sections of the chart | in its rule, `Shapes => [JournalShapes.Typed("acme.audit-adjustment", PostTo.Sections(…))]` (§5.1); in its fields, `Hidden(x => x.ClosesYear)` |
| A printed voucher | the `print` of its declaration (§6.1) |
| A GL account that only one journal type may use | `OnlyFromType` on that GL account (spec 0046 §4.1) |
| Entries besides the typed ones | a `PostingExtension<T>` (spec 0049 §8.2) |

## 3. The model

A journal has a header, which says what happened, and lines, which say what to enter in the books. Every journal type
has the columns below, because they stand in common base classes, and may add its own. The diagram shows the records
of a journal voucher, and what it leaves in the ledger:

```mermaid
erDiagram
    JournalCategory |o--o{ JournalVoucher : "gives the kind of"
    JournalVoucher ||--o{ JournalVoucherLine : "has"
    GLAccount |o--o{ JournalVoucherLine : "is named by"
    JournalVoucher ||--o{ Transaction : "generates"
    Transaction ||--o{ Entry : "has"
    JournalVoucherLine |o--o{ Entry : "is the source of"
```

A posted journal has one standing transaction, beside those that a module adds (§5.1). Any others are transactions that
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
four of its own. **Needed to post** means that Save accepts the journal while the field is empty, and Post does not.

| Column | Type | Null | Rules |
|---|---|---|---|
| `CategoryId` | int → `gl.JournalCategory` | yes | `[Tracked]`. Needed to post. |
| `Note` | nvarchar(2000) | yes | `[Tracked]`. What happened, in words. Needed to post. |
| `InAuditorPeriod` | bit | no | `[Tracked]`, default 0. The entries go to the auditor's period of the year (§5.4). |
| `ClosesYear` | bit | no | `[Tracked]`, default 0. The entries move the result of the year to equity (§5.4). |

- **`DocumentDate`** is the day of the event. It picks the rate, the rules and the needed fields.
- **`Remark`,** which every document has, is hidden on journals: `Note` is their one text.
- **The person who prepared the journal** is `CreatedById`.

### 3.2 The line: `gl.JournalVoucherLine` → `gl.JournalVoucherLines`

A line holds one entry as it was typed: a GL account, a side, an amount, and the details that the GL account asks for.
Almost every column may be empty, because an unfinished journal can be saved too (§4).

| Column | Type | Null | Rules |
|---|---|---|---|
| `VoucherId` | int → the journal | no | `[ParentKey]` |
| `GLAccountId` | int → `gl.GLAccount` | yes | Needed to post. |
| `Side` | varchar(8), `EntrySide` | yes | `Debit` or `Credit`. Needed to post. |
| `CurrencyId` | int → `gl.Currency` | yes | Needed to post; filled by Save (§4.1). |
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

- **Every column but `VoucherId`** is `[Tracked]`, so the history shows each value before and after.
- **The detail columns** have the names and types of `gl.Entry` (spec 0047 §3.2).
- **On a tax line,** `ItemId`, `ValueQuantity`, `ValueUnitId`, `ServiceFrom` and `ServiceTo` say what was taxed (§5.5).
- **References have `Index = false`** (spec 0037 Part B), because reports read entries, not lines. So the delete of a
  card or a unit, for example, scans the lines of every journal type (§10).

### 3.3 Categories: `gl.JournalCategory` → `gl.JournalCategories`

A category says what kind of event a journal records, such as an accrual. Its name is also the title of the
transaction in the books (§5.1).

The entity is a `TopLevelEntity` and `IActivatable`, with `[Cacheable]`, `[Temporal]` and `[ShowAsOf]`.

| Column | Type | Null | Rules |
|---|---|---|---|
| `Code` | varchar(30) | no | natural key |
| `Name` | nvarchar(255), one per language | no | |
| `IsActive` | bit | no | server-owned; an inactive one is hidden from pickers |

- **The first categories** come from the list `journalCategories` of the seed files. The step `gl.journal-categories`
  (order 175) writes it, and its `ContentKey` is a hash of the list. It only adds, by the rules of spec 0046 §11.1.
- **Operations.** `Save` adds and renames, `Activate` switches a category off and on, and `Delete` removes one that no
  journal names. One in use answers `Fk.InUse`.
- **The page "Journal categories"** (`administration`, order 39) is a list with Code, Name and Active, and a details
  page with Name, then Code. The menu of a category has "Show as of…", and its aside links to its journal vouchers.

**Without any category** no journal can be posted, unless its type hides the category (§2). So the pages say it early:

- **The picker** says "No category yet.", with the link "Add one" for whoever may.
- **The empty list** says "A journal that asks for a category can't be posted without one." (`emptyKey`, spec 0029 §3).

**To see the journals of a month by kind,** a user filters their list by date and sorts it by Category. The list shows
no amounts, because a journal stores no total.

## 4. What Save does

A journal can be saved at any stage, so that unfinished work is kept: only the document date is required (spec 0041
§6.2). A mistake, though, is refused at once, because it is best corrected where it is typed. So Save does three
things:

1. It fills in what has one answer (§4.1).
2. It refuses wrong data (§4.2, §4.3).
3. It stores the journal with its draft entries, and lists what is missing and all else that holds up the Post (§4.2).

The diagram shows what a Save does with each line:

```mermaid
flowchart TD
    A["Fill in what has one<br/>answer (§4.1)"] --> B{{"Is there a value that<br/>is not allowed?"}}
    B -->|"yes"| C{{"Does this Save<br/>change the line?"}}
    B -->|"no"| D{{"Is there anything that<br/>Post would refuse or ask?"}}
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

What is wrong stops the Save, and what is missing does not. Post accepts neither. A refusal is an answer 422:

| Found on a line | At Save | At Post |
|---|---|---|
| A needed field or a required detail is empty | saved, and listed | 422 |
| A value, currency, amount or tax field that the GL account does not take; a GL account not open to this type | 422 at the cell | 422 |
| The same on a line that this Save does not change, because a rule changed since | saved, and listed | 422 |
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
2. Farah clears it and saves again. The journal is saved, with "Center is missing (line 3)" under "Before posting".
   The function is empty too and is not listed: `HO`, which she picks next, gives Administration.

### 4.3 Checks of the journal itself

Beside the common check of §4.2, a journal has checks of its own. `Journal<…>()` registers them as platform components
(spec 0015 §3.2), so no override loses them.

A check at Save judges the changed lines of §4.2. On an untouched line, what it finds is listed.

| Check | Stage | Answer |
|---|---|---|
| `BookValue` on a line that has an amount (§5.3), or in the functional currency | Save | `Gl.Journals.BookValueNotAllowed` |
| `ServiceTo` before `ServiceFrom` | Save | `Gl.Journals.ServiceDatesReversed` |
| A tax field on a GL account that is not a tax GL account | Save | `Ledger.TaxFactNotAllowed` at the field |
| A tax code of the other side, such as a sales code on Recoverable VAT, or one with the treatment `OutOfScope` | Save | `Ledger.TaxCodeNotAllowed` |
| A GL account outside the target of its role (§5.1) | Save | `Ledger.EntryNotAllowed` at `glAccountId`; for the role `closing`: "Closing a year takes only income, expense and equity." |
| A stored line changed or deleted, whose GL account the user may not read | Save | `Fk.NotFound` at `glAccountId`, or at `lines` |
| A journal without a line | Post | `Gl.Journals.NoLines` at `lines` |
| A line with no amount, no value, no quantity and no tax code | Post | `Document.FieldMissing` on `Amount` |
| `ClosesYear` without `InAuditorPeriod` | Post | `Document.FieldMissing` on `InAuditorPeriod` |
| Only one of the two service dates; on a tax GL account, a tax code without `TaxBase`, or another tax field without a tax code | Post | `Document.FieldMissing` on the empty one |
| On a tax line, a quantity with neither a unit nor an item (§5.5) | Post | `Document.FieldMissing` on `ValueUnitId` |
| A tax amount that differs from base × rate by more than one minor unit | Post | the warning `Gl.Journals.TaxAmountDiffers` |
| The tick of the auditor's period changed alone, while the entries stand in a closed period (§5.4) | Post | `Gl.Journals.PeriodIsClosed` |
| Entries that close a year, to be added or taken back while its auditor's period is closed (§5.4) | Post, Cancel | `Gl.Journals.PeriodIsClosed` |

## 5. Posting

Post turns the lines of a journal into entries. This section says which entry a line makes, what must balance, when a
user types a value, in which period the entries count, and what a tax line needs.

### 5.1 The rule

A journal is one transaction with the part key `main`. Each line makes one entry with its `LineNumber`. Only a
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
        Ignored(x => x.CategoryId); Ignored(x => x.Note);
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

- **Details** are copied from the line. `e.From(line)` copies most of them (spec 0049 §3.3), and the rule copies the
  others. On a tax line, §5.5 says which of them the entry gets.
- **The journal has no draft entries** while a line lacks its GL account, side or currency, or a value that §4.3 calls
  missing (spec 0049 §4.1). An empty category or note does not stop them.
- **A changed category, note or line text** posts nothing: the journal is opened, changed and posted again, and its
  entries stay (spec 0049 §5.2).

**The title of the transaction** is the name of the category, read when it is shown. Without a category it is the
label of the shape, "Journal" for the stock one. `Journal<…>()` registers this title for every journal type, with
`TransactionTitle<T>("Category.Name")` (spec 0049 §7). So the tab Entries, the list of entries and the reports show
the category of a distribution's type too.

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
once before Post: `Ledger.CurrencyChanged` (spec 0048 §6.3, and example 3 of §8).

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

**Example —** Deposits holds EUR 1,000.00, carried at 4,000.00. At the end of the year a euro is worth 4.05. The
company revalues the balance to 4,050.00:

| Line | GL account | EUR | Value |
|---|---|---:|---:|
| 1 | Deposits | 0.00 | Dr 50.00 |
| 2 | Exchange gain | 0.00 | Cr 50.00 |

### 5.4 Posting date and auditor's period

Auditors ask for adjustments when the months of the year are closed. Their entries go into the auditor's period,
which stays open after the last month is closed. A journal says so with a tick, and a second tick marks the journal
that closes the year.

**The posting date,** `PostingDate`, may be empty, which means the document date. When its month is closed, Post asks
for another day (spec 0049 §4.3).

**The tick "Auditor's period"** is `InAuditorPeriod`. With it, the entries count in the auditor's period.

- **The day.** The tick needs a posting date that is the last day of a fiscal year. On any other day Post answers
  `Gl.PostingDate.AuditorDate`: "Only entries of 31 December 2026 go into the auditor's period. Change the posting
  date, or take the tick off."
- **When the auditor's period is closed too,** Post asks for another day as well. The answer takes the tick off, and
  the window says so: "The tick of the auditor's period comes off."
- **Who may post with it** is decided by a filter on the right `Post`, such as `InAuditorPeriod = false` for a
  bookkeeper. It is judged on the journal as posted, and a Post outside it is 403 `forbidden`.
- **Whoever may save a journal may tick the box.** So a bookkeeper prepares the auditor's adjustments, and a manager
  posts them.
- **On a posted journal** the tick cannot change alone once the period of its entries is closed, because they would
  stay there (spec 0047 §6.2). When amounts change too, the difference goes where the tick says.

**Example —** on 20 May 2027 the months up to March 2027 are closed. Sara posts a journal dated 31 December 2026:

| "Auditor's period of 2026" | `2026-A` | What Post does |
|---|---|---|
| ticked | open | posts it on 31 December 2026, in the period `2026-A` |
| ticked | closed | proposes 1 April 2027, the first open day, and takes the tick off |
| not ticked | open or closed | proposes 1 April 2027 |

**The tick "Closes the year"** is `ClosesYear`. It marks the journal that moves the result of a year to equity, in the
auditor's period only. So Post refuses such a journal without the tick "Auditor's period" (§4.3).

- **Its entries** have the role `closing` (§5.1), and the income statement leaves them out (spec 0051 §3.3).
- **It never goes to a later day,** because its year would stay open. While the auditor's period is closed, Post and
  Cancel refuse to add or take back its entries: "The auditor's period of 2026 is closed. Open it first."
- **A line on equity** names every detail that its GL account requires.
- **A line on income or expense** needs its center, and its movement type where the GL account takes one. Any other
  detail that the GL account requires, such as the item or the sales card, may stay empty (spec 0046 §9.3). So one line
  closes all that a GL account holds at one center under one movement type.

**Example —** Service revenue requires the item and the sales card. In 2026 `SHOP-DXB` earned 90,000.00 on it, from 40
sales. One line closes it: Dr Service revenue 90,000.00, with the center alone.

The diagram puts both ticks together:

```mermaid
flowchart TD
    A{{"Auditor's period<br/>ticked?"}} -->|"no"| N{{"Closes the<br/>year ticked?"}}
    N -->|"no"| M["As for any document<br/>(spec 0049 §4.3)"]
    N -->|"yes"| R0["Refused: the tick of the<br/>auditor's period is missing"]
    A -->|"yes"| Y{{"Posting date the last<br/>day of a fiscal year?"}}
    Y -->|"no"| R1["Refused: the auditor's<br/>period takes only that day"]
    Y -->|"yes"| O{{"Auditor's<br/>period open?"}}
    O -->|"yes"| P2["Posted in the<br/>auditor's period"]
    O -->|"no"| C{{"Closes the<br/>year ticked?"}}
    C -->|"no"| Q2["Post asks for another day,<br/>and the tick comes off"]
    C -->|"yes"| R2["Refused: that<br/>period is closed"]
```

**In the code,** these rules are in a posting extension of `Journal<…>()` (spec 0049 §3.2). Its `Answers` names
`InAuditorPeriod`, so the change is stored. `PrepareAsync` takes the tick off, and `JudgeAsync` refuses.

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

**Example —** cleaning in March costs 300.00 plus 15.00 of VAT. On the line of Recoverable VAT, Farah types the tax
code, 300.00 and what the paper says, and also the item Cleaning, 20 `HOUR`, and 1 to 31 March. All of it goes to the
tax fact. The entry holds the 15.00 and none of these details. Example 7 of §8 shows a whole purchase with VAT.

**Without a tax fact.** A journal that settles with the tax authority, or only moves tax balances, needs none (spec 0048
§9.4). Its tax fields may stay empty. The service dates of a line without a tax code can then tell which return was
settled. A rule on the tax GL accounts and on VAT due may require them there, under the label "Return period" (spec
0046 §5.3).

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

On a wide screen the header stands above the grid, and "Before posting" beside it:

```text
Journal vouchers / JV-0012  [Draft]      [Save] [Save and post] [Cancel]
| Document date * [31 Dec 2026]   Category * [Accrual    v]  | Before posting
| Note * [Electricity of December, not billed yet         ]  |  o Center is missing (line 1)
| Posting date [           ]   [ ] Auditor's period of 2026  |
[Lines 2] [Entries] [Files] [Discussion] [History]
 #  GL account              Side       Amount  Currency  Details                  Text
 1  5230 Electricity        Debit    1,200.00  AED       Center?                  December
 2  2190 Accrued expenses   Credit   1,200.00  AED                                December
 .
[Add line] [Swap debit and credit]   AED: Debit 1,200.00 · Credit 1,200.00 · Balanced
```

Below 768 px each line has two lines of text, and a drawer holds the form of one line. Here it stands at the right:

```text
JV-0012  [Draft]  [Save] [Save and post] [x]   Line 1 of 2   (drawer)
Document date * [31 Dec 2026]                  GL account   [5230 Electricity  ]
Category *      [Accrual   v]                  Side         (o) Debit  ( ) Credit
Note *          [Electricity of Dec…]          Amount       [        1,200.00] AED
 1  Electricity             1,200.00 AED       Center *     [SHOP-DXB          ]
    Debit · SHOP-DXB · Selling · December      Function     Selling       locked
 2  Accrued expenses        1,200.00 AED       Text         [December          ]
    Credit · December
[Add line] [Swap debit and credit]             [Previous] [Next]    [Cancel] [Done]
AED: Debit 1,200.00 · Credit 1,200.00 · Balanced
```

- **`tm-gl-journal-fields`** holds the header.
- **"Auditor's period of 2026"** shows only when the posting date, or the document date while that is empty, ends a
  fiscal year (from `TmGlBooks`), or when the box is ticked. Ticked, it shows a second box, "Closes the year 2026".
- **Posting date** has the hint "Empty: the document date." In view mode it shows only when it is filled.
- **Widths and states** are those of spec 0042 §3.4 and §3.5. Of the two lines of text (`narrow`), the first has the
  name of the GL account, amount and currency. The second has side, details, a typed value (§5.3) and the text.
- **A journal without a line** says in edit mode, at every width: "Write the first line, or paste lines from a
  spreadsheet." (`emptyKey`, spec 0042 §3.5).

**A printed journal** (spec 0042 §4.6) has three parts:

- **The header:** number, dates, category, note, the ticks that are set, who prepared it and who posted it.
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

**A GL account that the user may not read** has no form, and shows as "#41" with the figures of its line.

- **The line** is read-only and cannot be deleted: "You may not see this GL account, so you cannot change this line."
- **Swap** is disabled: "One line stands on a GL account that you may not see."
- **In a copy** the line can only be deleted.

### 6.3 The Details cell and its window

The cell sums up the details and tax fields of a line, and opens a small window in which they are typed. It shows the
filled values in the order of the form: "SHOP-DXB · Selling · 40 each".

- **Of the tax fields** it shows the code, the taxed amount as "on 100.00", the party or the name, and the paper
  number.
- **A required detail or tax field that is empty** shows its label with a question mark, in the warning tone. The
  function does so only once the line has a center (§4.2).
- **A detail that may stay empty** in a journal that closes a year (§5.4) has no question mark, and no star in the
  window.
- **A GL account that asks for nothing** leaves the cell empty.

This is the window of a line on Prepaid postage:

```text
1150 Prepaid postage
  Item        Prepaid postage label      locked
  Quantity *  [            40 ] each
                                [Cancel] [Done]
```

**The window**

- **It opens** with Enter, F2, a letter or a click, with the focus in the first empty required field, else in the
  first field. In view mode it shows what is filled, with Close.
- **Done** writes all values in one step, also while a required one is empty. Done and Cancel lead back to the cell.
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
declare function tmGlDetailColumn(detail: TmGlDetail): TmColumnInput<string>;
declare function tmGlJournal<const N extends string>(name: N, type?: TmDocumentDeclaration<N>): TmEntityDeclaration;
```

**`tmGlJournal`** is `tmDocument` with what journals share: the columns Category and Note, the note under the number
of a tile, a filter by category, and the Copy of §7. The type's own columns follow. A type that hides Category at
every date has neither its column nor its filter.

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
- **In view mode** the values are those of the document's entries, by line number (action `entries`, spec 0049 §7).
  They are read only when a line is in a foreign currency.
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
  others. The row of a currency with more credit reads "Changes into USD and SAR. You will be asked at Post.", and one
  with more debit "Comes from AED".
- **On a posted or canceled journal** the row with more credit reads "Changed into USD and SAR".
- **When no line has an amount or a value,** the strip reads "Quantities only", with the sum of each side and unit,
  such as "Credit 12.5 WORKDAY".
- **Screen readers** hear the strip half a second after the last change.

## 7. Copy and correction

A journal is often like that of the month before, so Copy starts a new one from it. A posted journal that is wrong is
corrected in place, under its own number.

- **Copy** follows spec 0042 §4.5. It takes category, note, lines and details, but neither of the two ticks.
- **What belongs to one paper or one month is emptied** on every line: number and date of the paper, received on,
  supply date and service dates. "Before posting" then lists those that the new journal needs.
- **To correct a posted journal:** Open, change, Post again (spec 0049 §5). Both states stand in the history.

**Example —** `JV-0012` accrued 1,200.00 of electricity for December. On 9 January the bill says 1,150.00. Farah opens
it, changes both lines and posts. December is open, so all counts on 31 December 2026:

| Entries of `JV-0012` | Electricity | Accrued expenses |
|---|---:|---:|
| as first posted | Dr 1,200.00 | Cr 1,200.00 |
| reversed | Dr (1,200.00) | Cr (1,200.00) |
| new | Dr 1,150.00 | Cr 1,150.00 |
| Together | Dr 1,150.00 | Cr 1,150.00 |

## 8. Worked examples

Each example is one journal, line by line. USD is pegged at 3.6725.

**1. Accrual,** 31 December 2026, posted on 5 January 2027:

| Line | GL account | Details | Debit | Credit |
|---|---|---|---:|---:|
| 1 | Electricity | center `SHOP-DXB`; function Selling, from the center | 1,200.00 | |
| 2 | Accrued expenses | none, because it asks for nothing | | 1,200.00 |

**2. Foreign currency.** A bill of USD 333.63 is split over three centers. Each line is rounded by itself, so the
values differ by 0.01. The limit is half a minor unit for each of the four lines, 4 × 0.005 = 0.02 (spec 0048 §5.2).
So Tellma adds the rounding entry.

| Line | GL account | USD | Value |
|---|---|---:|---:|
| 1 | Freight, `WH` | Dr 100.10 | Dr 367.62 |
| 2 | Freight, `SHOP-DXB` | Dr 200.20 | Dr 735.23 |
| 3 | Freight, `SHOP-AUH` | Dr 33.33 | Dr 122.40 |
| 4 | Accrued expenses | Cr 333.63 | Cr 1,225.26 |
| – | Rounding differences | | Dr 0.01 |

**3. Money changed at the bank.** USD 1,000.00 leaves one bank account, and AED 3,660.00 arrives in another. Post asks
once whether the journal changes USD into AED (§5.2). Internal cash transfer is a movement type that Acme keeps under
Cash flows, for money between its own banks and tills (spec 0046 §3.2).

| Line | GL account | Amount | Value |
|---|---|---:|---:|
| 1 | Bank, card of the AED bank account, movement type Internal cash transfer | Dr AED 3,660.00 | Dr 3,660.00 |
| 2 | Exchange loss, card of the AED bank account | Dr AED 12.50 | Dr 12.50 |
| 3 | Bank, card of the USD bank account, movement type Internal cash transfer | Cr USD 1,000.00 | Cr 3,672.50 |

Line 2 is the dealer's part (§5.2), and its card says which bank took it.

**4. A balance moves to another GL account and keeps its value.** Deposits holds EUR 1,000.00, carried at 4,000.00.
The rate of the day is 4.05. Lines 3 and 4 have no amount, and their value is typed.

| Line | GL account | EUR | Value |
|---|---|---:|---:|
| 1 | Long-term deposits | Dr 1,000.00 | Dr 4,050.00 |
| 2 | Deposits | Cr 1,000.00 | Cr 4,050.00 |
| 3 | Deposits | 0.00 | Dr 50.00 |
| 4 | Long-term deposits | 0.00 | Cr 50.00 |

Deposits stands at zero in both currencies. Long-term deposits holds EUR 1,000.00 at 4,000.00.

**5. Quantity only.** The journal has one line, without an amount: Dr Leave earned, employee Sara Ahmed, 2.5
`WORKDAY`.

**6. Amount and quantity.** Acme bought 200 labels for 6,000.00, which is 30.00 each, and used 40 of them:

| Line | GL account | Details | Debit | Credit |
|---|---|---|---:|---:|
| 1 | Postage expense | center `WH` | 1,200.00 | |
| 2 | Prepaid postage | 40 labels | | 1,200.00 |

**7. Tax.** The bank takes charges of 100.00 and 5% VAT:

| Line | GL account | Details and tax fields | Debit | Credit |
|---|---|---|---:|---:|
| 1 | Bank charges | center `HO` | 100.00 | |
| 2 | Recoverable VAT | code `S5`, taxed amount 100.00, the bank as party, number and date of its advice, received on | 5.00 | |
| 3 | Bank | its card, movement type Payments to suppliers | | 105.00 |

**8. A set-off.** Noor Stores owes 840.00 on `INV-0040`, and Acme owes 480.00 on bill 91 of Noor Stores:

| Line | GL account | Details | Debit | Credit |
|---|---|---|---:|---:|
| 1 | Trade payables | supplier Noor Stores, invoice 91 | 480.00 | |
| 2 | Trade receivables | customer Noor Stores, `INV-0040` | | 480.00 |

- **Afterwards** bill 91 is settled, and 360.00 stays owed on `INV-0040`.
- **An amount of 500.00** is refused, because bill 91 owes less (`Trade.OverPayment`).
- **Both GL accounts** must be open to journals (spec 0046 §4.1).

## 9. Rights and assistants

A journal has the rights of any document. An assistant may prepare one, but only a person posts it.

- **The rights** are `Read`, `Save` and `Post` on each journal type (spec 0041 §9), and `Read`, `Save`, `Delete` and
  `Activate` on `gl.JournalCategory`.
- **Whoever types a journal** also needs `Read` on `gl.GLAccount`, `gl.JournalCategory` and what is picked. A filter
  on `gl.GLAccount` limits what can be typed. It hides no line (§6.2).
- **Filters on `Post`** may use every column of the header, such as a `PostingDate` that is not too far back (spec
  0043 §8.4).

**An assistant** prepares a journal in four calls:

| Call | For |
|---|---|
| `gl-accounts/details-form` | what each GL account asks for: labels, what may be picked, locked values, tax fields |
| Save | stores the draft, or returns each wrong value at its path |
| `missing` | what is still empty, and what Post would refuse or ask |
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
| `Gl.Journals.NoLines` | 422 | Post of a journal without a line: "Write at least one line." | – |
| `Gl.Journals.BookValueNotAllowed` | 422 | §4.3: a value typed on a line that takes none | `line`, `currency`, `reason` (`amount`, `functionalCurrency`) |
| `Gl.Journals.ServiceDatesReversed` | 422 | §4.3: "The service ends before it begins." | `line`, `from`, `to` |
| `Gl.Journals.PeriodIsClosed` | 422 | §4.3 and §5.4: a tick, or the closing of a year, that a closed period does not admit | `period`, `reason` (`tick`, `closesYear`) |
| `Gl.Journals.TaxAmountDiffers` | 409 | §4.3, a warning: "The tax is 6.00 AED, but 5% of 100.00 AED is 5.00 AED." | per line: `line`, `taxCode`, `rate`, `base`, `amount`, `expected`, `currency` |

Two codes have a text for each `reason`:

| Code | `reason` | Text |
|---|---|---|
| `Gl.Journals.BookValueNotAllowed` | `amount` | "Tellma works this value out. Clear it, or clear the amount." |
| `Gl.Journals.BookValueNotAllowed` | `functionalCurrency` | "This line is in AED. Type the amount and clear the value." |
| `Gl.Journals.PeriodIsClosed` | `tick` | "The entries stand in December 2026, which is closed. Leave the tick as it was, or open that period." |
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
    Action<JournalSetup<T, TLine>>? set = null);   // includes PostingDocument, DocumentFields and TransactionTitle
```

`JournalSetup` has `Fields<TFields>()`, `Posting<TRule>()` and `Service<TService>()`. Each takes a class derived from
the common one, and uses it in place of the common one. A class with an `InForceFrom` is added instead, and the common
one holds before that day.

**Composition.** `GlFeature` registers:

- both stacks, that of the journal voucher and that of the categories;
- `Journal<JournalVoucher, JournalVoucherLine>()`, the seed step, the contributor of `glJournals` and the labels;
- the confirmation `Gl.Journals.TaxAmountDiffers`.

There are no options. Telemetry is that of specs 0049 §12 and 0042 §13, by `document.type`.

**Performance,** 95th percentile, warm caches:

| Operation | Round trips | Target |
|---|---|---|
| Save, 50 lines | 2, or 3 when Save fills in a card or an item | 200 ms |
| Save, 500 lines | the same | 700 ms |
| Post, up to 10 lines | 2 | 150 ms; ledger lock held 15 ms |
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
public class AuditAdjustmentTests(DeploymentFixture<Acme> fixture)
    : JournalConformanceTests<AuditAdjustment, AuditAdjustmentLine>, IClassFixture<DeploymentFixture<Acme>>
{
    protected override IStackConformanceHarness Harness => fixture; // spec 0038 §8
    protected override (string Debit, string Credit) GLAccounts => ("5230", "2190");
    protected override void Complete(AuditAdjustment document) => document.AuditorReference = "ML-14";
}
```

- **The type gives** the codes of two GL accounts, and fills its own needed fields in `Complete(document)`.
- **The suite fills** the note, the category where the type shows it, and every detail that these GL accounts require.
  The details come from `IEntryRules.FormsAsync`, asked again once the center is there: the locked value, else the first
  admitted.
- **It adds these cases:**
  - one entry per line, with its number;
  - note, line text and, where the type shows it, category changed without an entry;
  - a journal without lines;
  - a side, a currency and a detail that are wrong, refused at Save and at Post alike.
- **The page** has `tmDocumentPageSuite` (spec 0042 §14).

**Unit** (`test/module/gl/Tellma.Module.Gl.Tests/Journals/`)

- Each row of the table of §4.1, where Save fills the column and where it leaves it alone. Each check of §4.3, just
  inside and just outside its limit.
- Each row of the table of §5.1; the same with a negative amount; an amount of 0 with a typed value.
- A currency left empty: it becomes USD on Bank with a USD card, and AED on an expense with that card.
- A tax amount of 5.00, 5.01 and 5.02 on a base of 100.00: only the third warns.

**Integration** (`test/core/Tellma.Core.IntegrationTests/Gl/`): figures, Save and refusals

- **To the figure, as files.** Examples 1, 2, 5, 6 and 7 of §8 are files in `Postings/` (spec 0049 §13).
- **To the figure, as C# tests.** Examples 3, 4 and 8, the correction of §7 and the tax settlement of spec 0048 §9.4
  ask a question or start from earlier entries. The loss of example 3 has the kind `DealersPart` and names the bank
  account.
- Where a rule requires the return period, a settlement without it is listed at Save and refused at Post.
- A rule changed after the first Save: an untouched line is listed, a touched one refused. The same with a new locked
  detail, which Save fills on both.
- A line moved from `SHOP-DXB` to `WH` by an assistant, with the old function: that of `WH` is stored.
- A line on Electricity with neither center nor function lists the center only. With a center that has no function, it
  lists the function only.
- 90 `MIN` on an item counted in `HOUR` gives 1.5; 90 `KG` is 422 at the unit. Both at Save and at Post.
- A tax code on Office rent, and a sales code on Recoverable VAT: refused at Save, listed on an untouched line.
- The cleaning of §5.5: item, 20 `HOUR` and both dates stand in the tax fact and not on the entry, also where a rule
  requires the return period.
- The same line without the tax code: the item is refused at Save. With the code, but without item and unit: the
  quantity is refused at Post.
- Each of these is refused with its code and path:
  - a card on Office rent, a center on Accrued expenses;
  - a GL account closed to journals, and one that `OnlyFromType` gives to `acme.AuditAdjustment`;
  - a movement type that only posting rules may write;
  - the record "0" (spec 0044 §9), on a GL account that does not admit it.
- A copy of example 7 is not posted before paper number, date and received on are typed. A line that names the party
  and no name on the paper is posted.

**Integration:** rights, periods and types

- A user whose filter leaves out one GL account: not offered, and `Fk.NotFound` when an assistant sends it, or changes
  or deletes its line. A locked employee is saved without `Read` on `gl.Employee`.
- `InAuditorPeriod` with the posting date 30 December is refused at Post, and with 31 December it is posted. A user with
  the filter on `Post` saves the journal with the tick, and gets 403 at Post.
- With `2026-A` closed: a new journal and one posted again take 1 April and lose the tick; the tick changed alone is
  refused.
- A journal that closes 2026: every entry has the role `closing`. It is refused without the auditor's period, with a
  line on Bank, and with `2026-A` closed. Its Cancel is refused then too.
- The same journal with a line on an income GL account that requires the item and the sales card:
  - with the center alone, it is posted;
  - without the center, it is refused, and so it is when a line on equity lacks a required card;
  - with the tick taken off, `missing` lists the item and the sales card.
- The tab Entries has the name of the category as its title, also after the category of a posted journal was changed.
  An audit adjustment, which has no category, reads "Journal" beside it in the list of entries.
- `rates` without `Read` on the type: 403; with 51 currencies: 413; hidden from assistants.
- The seed step twice, with one code changed and one category deleted in between: neither comes back.
- `acme.AuditAdjustment` beside the journal voucher: own numbers, own rights, category absent. A type limited to
  expenses has that section in `glJournals`, and refuses Bank at Save.

**Browser,** in English and Arabic, at 390, 768 and 1440 px, with axe

- **The examples of §8:**
  - example 1 by keyboard alone, from New to Posted;
  - examples 2 and 3 with the strip after each line, and after Post; one that changes AED into USD and SAR; example 5;
  - example 7 in the window, and at 390 px in the drawer.
- A block of 200 rows from a spreadsheet, with 3 unknown GL accounts and sides in words of both languages; Undo in one
  step; a failed call of the forms.
- A click on "Center is missing (line 1)" puts the focus in Center, in the window and at 390 px in the drawer.
- GL account, center and amount changed on a line with details and a typed value; Undo brings all of them back.
- Another supplier on a line of Trade payables: only its invoices are offered. Another item: only units that convert to
  its own.
- Copy, then Swap debit and credit. A journal of three lines, one of them on a GL account that the user may not read.
- A line typed in the drawer at 390 px, and the two lines of text of its row.
- A type limited to expenses offers Bank only once the document date reaches a rule that also takes assets. With
  "Closes the year" ticked, the journal voucher does not offer it, and a line on income shows no "Item?".

## Definition of done

- §3 to §10 are built and pinned by §11; the figures of §10 are measured each night.
- The reference distribution has two categories, `acme.AuditAdjustment` as in §2, the posting files and the test
  classes.

## Decisions record

| # | Decision | Reason |
|---:|---|---|
| 1 | Category, date and note are fields of the journal. | No second record of the event to keep in step (§3.1). |
| 2 | One text on the header: `Note`. | Two free texts leave people guessing which one is read (§3.1). |
| 3 | A wrong detail stops the Save, an empty one does not. | A mistake is corrected where it is typed, and unfinished work is kept (§4.2). |
| 4 | Save fills what has one answer. | Journals of assistants and of people look the same afterwards (§4.1). |
| 5 | Nobody types a rate on a line. | Every amount follows a recorded rate, and a wrong rate has one place (§5.3). |
| 6 | All details stand in one cell. | GL accounts ask for different things; thirteen mostly empty columns would hide the figures (§6.3). |

## Review flags

1. **One amount with a side** (§6.2) versus two columns, debit and credit. Flips if users mostly paste sheets with two
   columns.
2. **Categories can be added by whoever has `Save`** (§3.3) versus only by a release. Flips if the list must be the
   same in every company.
3. **The tax amount may differ by one minor unit** (§4.3) before the user is asked. Flips if papers round each line.
